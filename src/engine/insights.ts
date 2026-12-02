import { REGISTRY } from './registry';
import type { Design } from './simulate';
import type { Insight, RunResult, SimRequest } from './types';

const pct = (x: number) => `${(x * 100).toFixed(x < 0.01 ? 2 : 1)}%`;
const ms = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x.toFixed(0)} ms`);

export function generateInsights(r: RunResult, design: Design, reqs: SimRequest[]): Insight[] {
  const out: Insight[] = [];
  const label = (id: string) => design.nodes.find((n) => n.id === id)?.label ?? REGISTRY[design.nodes.find((n) => n.id === id)?.type ?? '']?.name ?? id;
  const has = (type: string) => design.nodes.some((n) => n.type === type);
  const N = r.requests;
  const failed = r.counts.error + r.counts.timeout;

  // ---------------- capacity
  for (const n of design.nodes.filter((x) => x.type === 'self-llm')) {
    const s = r.nodeStats[n.id];
    const util = Number(s?.info['_util'] ?? 0);
    if (s?.counters['OOM: model does not fit']) {
      out.push({ severity: 'critical', title: `${label(n.id)}: model does not fit in GPU memory`, detail: `Weights ${s.info['Weights']}. Raise tensor parallelism, pick a bigger GPU, or quantize (FP8 halves, INT4 quarters the weights).`, nodeId: n.id });
      continue;
    }
    if (util >= 1)
      out.push({ severity: 'critical', title: `${label(n.id)} is overloaded (${pct(util)} of capacity)`, detail: `Arrivals exceed what the GPUs can serve (${s.info['Capacity']}), so the queue grows for as long as the overload lasts — that is where your tail latency and timeouts come from. Add replicas, enable prefix caching / speculative decoding, or shed load.`, nodeId: n.id });
    else if (util > 0.8)
      out.push({ severity: 'warn', title: `${label(n.id)} runs hot (${pct(util)} utilization)`, detail: `Queueing delay rises sharply above ~80% utilization — any spike will push p99 up fast. Headroom costs ${s.info['Fixed cost']} per replica-set.`, nodeId: n.id });
    else if (util < 0.15 && util > 0)
      out.push({ severity: 'info', title: `${label(n.id)} is mostly idle (${pct(util)} utilization)`, detail: `You pay ${s.info['Fixed cost']} for GPUs that sit idle. At this traffic an API model or fewer replicas is likely cheaper.`, nodeId: n.id });
    if (Number(s?.info['_maxConc'] ?? 999) < 16 && n.params.pagedAttention === false)
      out.push({ severity: 'warn', title: `KV cache caps batch at ${s.info['_maxConc']} sequences`, detail: 'Without PagedAttention every sequence reserves max_model_len of KV memory. vLLM measured 60–80% of KV memory wasted this way; paging cuts it to <4% and multiplies batch size.', nodeId: n.id });
  }

  // ---------------- errors
  if (failed / N > 0.005) {
    const top = Object.entries(r.errorsByReason).filter(([k]) => !k.includes('blocked') && !k.includes('false positive') && !k.includes('refused')).sort((a, b) => b[1] - a[1])[0];
    out.push({ severity: failed / N > 0.02 ? 'critical' : 'warn', title: `${pct(failed / N)} of requests failed`, detail: top ? `Top cause: "${top[0]}" (${top[1]} requests).${top[0].includes('529') || top[0].includes('429') ? (has('retry') ? ' Retries are not enough — add a fallback model on the fallback port.' : ' Add a Retry + Fallback node in front of the model.') : ''}${top[0].includes('context') ? ' Add a Context Manager to bound history.' : ''}` : '' });
  }

  // ---------------- latency
  if (r.ttft.p95 > 3000) {
    const slow = Object.entries(r.nodeStats).sort((a, b) => b[1].avgMs - a[1].avgMs)[0];
    out.push({ severity: 'warn', title: `p95 time-to-first-token is ${ms(r.ttft.p95)}`, detail: `Users perceive >1–2 s TTFT as slow. Slowest stage on average: ${slow ? `${label(slow[0])} (${ms(slow[1].avgMs)})` : '?'}.${design.nodes.some((n) => n.type === 'output-guard' && n.params.streaming === 'buffered') ? ' Buffered output guardrails turn TTFT into full-response latency — switch to chunked.' : ''}` });
  }

  // ---------------- cost
  const costEntries = Object.entries(r.nodeStats).sort((a, b) => b[1].costShare - a[1].costShare);
  if (costEntries[0] && costEntries[0][1].costShare > 0.5) {
    const [id, s] = costEntries[0];
    const node = design.nodes.find((n) => n.id === id);
    let tip = '';
    if (node?.type === 'api-llm') {
      const readTok = s.counters['cache-read tokens'] ?? 0;
      const inTok = s.counters['input tokens'] ?? 1;
      if (!has('prompt-cache')) tip = ' No prompt caching: the shared system prompt is re-billed at full price on every call. Add a Prompt Caching node before it.';
      else if (readTok / inTok < 0.3) tip = ` Only ${pct(readTok / inTok)} of input tokens are cache reads — at this request rate the cache may expire between requests (try the 1-hour TTL).`;
      if (!has('router')) tip += ' A Model Router sending easy traffic to Haiku 5.5 could cut this further.';
    }
    out.push({ severity: 'info', title: `${label(id)} drives ${pct(s.costShare)} of cost`, detail: `$${r.costPer1k.toFixed(2)} per 1,000 requests overall.${tip}`, nodeId: id });
  }

  // ---------------- quality
  const q = r.quality;
  if (q.hallucinationRate > 0.08) {
    const causes: string[] = [];
    const needK = reqs.filter((x) => x.needsKnowledge && x.status === 'ok');
    const noRag = needK.filter((x) => x.knowledgeAvailable === null).length;
    if (noRag > 0) causes.push(`${noRag} requests needed private knowledge but no retriever was in their path`);
    if (q.retrievalFailureRate && q.retrievalFailureRate > 0.05) causes.push(`retrieval missed the relevant chunk ${pct(q.retrievalFailureRate)} of the time`);
    if (q.contextLossRate > 0.05) causes.push(`${pct(q.contextLossRate)} of follow-ups lost the context they referred to`);
    if (q.cacheFalseHitRate > 0.02) causes.push(`${pct(q.cacheFalseHitRate)} of cache hits were wrong or stale`);
    const agentFail = reqs.filter((x) => x.agentFailed).length;
    if (agentFail) causes.push(`${agentFail} agent tasks failed (compounding step errors / max iterations)`);
    const misrouted = Object.values(r.nodeStats).reduce((a, s) => a + (s.counters['hard query misrouted'] ?? 0), 0);
    if (misrouted) causes.push(`${misrouted} hard queries were routed to the small model`);
    out.push({ severity: q.hallucinationRate > 0.2 ? 'critical' : 'warn', title: `${pct(q.hallucinationRate)} of answers are wrong / hallucinated`, detail: causes.length ? 'Main causes: ' + causes.join('; ') + '.' : 'Model capability on hard queries is the limit — consider a stronger model or routing hard queries to one.' });
  }

  // ---------------- question types the retrieval cannot answer
  const FIX: Record<string, string> = {
    multihop: 'Connecting several facts needs a Knowledge Graph Builder + Graph Query (2 hops), or Agentic RAG that searches iteratively.',
    global: '"What are the main themes?" cannot be answered from top-K chunks — add Community Summaries on a knowledge graph (GraphRAG).',
    fresh: 'Your documents predate these questions — add Web Search (or Corrective RAG with web fallback).',
  };
  for (const kind of ['multihop', 'global', 'fresh'] as const) {
    const qs = reqs.filter((x) => x.needsKnowledge && x.qkind === kind && x.knowledgeAvailable !== null);
    if (qs.length < 10) continue;
    const miss = qs.filter((x) => x.retrievalFailed).length / qs.length;
    if (miss > 0.3) out.push({ severity: 'warn', title: `${pct(miss)} of ${kind === 'multihop' ? 'multi-hop' : kind} questions find nothing useful`, detail: FIX[kind] });
  }
  const toolTasks = reqs.filter((x) => x.needsTools);
  if (toolTasks.length >= 10 && toolTasks.filter((x) => !x.agentPlan).length / toolTasks.length > 0.5)
    out.push({ severity: 'warn', title: `${toolTasks.length} requests needed actions but nothing could act`, detail: 'Add an agent loop (or a single function call) and the tools it needs — otherwise the model can only describe what it would do.' });
  if (r.safety.breaches > 0)
    out.push({ severity: 'critical', title: `${r.safety.breaches} sandbox breaches`, detail: 'Hijacked agents ran code that was not contained. Put a sandbox after the code interpreter — microVMs (Firecracker) contain far more than plain containers.' });

  // ---------------- caching
  if (q.cacheFalseHitRate > 0.02)
    out.push({ severity: 'warn', title: `Cache serves wrong answers (${pct(q.cacheFalseHitRate)} of hits)`, detail: 'Semantic-cache threshold is too permissive, or follow-up turns are being matched to unrelated cached answers. Raise the threshold or bypass follow-ups. Stale entries: shorten TTL.' });
  if (r.cacheHitRate > 0.15) out.push({ severity: 'good', title: `Response cache absorbs ${pct(r.cacheHitRate)} of traffic`, detail: 'Those requests skip the model entirely: near-zero latency and cost.' });

  // ---------------- safety
  if (r.safety.attackSuccess > 0)
    out.push({ severity: 'critical', title: `${r.safety.attackSuccess} of ${r.safety.attacks} attacks succeeded`, detail: `Injection/jailbreak attempts reached the model and it complied. ${has('input-guard') ? 'Your input guardrails are missing some — upgrade detectors (LLM-judge) for the leaking category.' : 'There are no input guardrails; even frontier models are not immune (Haiku 5.5: 7.1% on Gray Swan IPI).'}` });
  if (r.safety.falseRefusalRate > 0.03)
    out.push({ severity: 'warn', title: `${pct(r.safety.falseRefusalRate)} of legitimate requests refused`, detail: 'False positives compound across stacked detectors. Classifiers with ~3% FPR each add up quickly — measure FPR on your real traffic.' });
  if (r.safety.piiExposed > 0)
    out.push({ severity: 'warn', title: `${r.safety.piiExposed} requests sent unredacted PII to the model`, detail: `${r.safety.piiLeaked} echoed it back to users. Add PII redaction on input and a PII filter on output.` });

  // ---------------- good news
  if (!out.some((x) => x.severity === 'critical' || x.severity === 'warn'))
    out.push({ severity: 'good', title: 'Healthy design under this load', detail: `p95 ${ms(r.latency.p95)}, ${pct(failed / N)} errors${q.answered ? `, ${pct(q.accuracy)} accuracy` : ''}.` });

  const order = { critical: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
