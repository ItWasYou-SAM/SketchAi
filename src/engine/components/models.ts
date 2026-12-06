import { API_MODELS, GPUS, OPEN_MODELS, PRECISION, SRC, type Precision } from '../catalog';
import { engineStatic, engineSteadyState, prefillSeconds, type EngineConfig, type EngineState, type EngineStatic } from '../serving';
import type { ComponentDef, NodeInstance, RunCtx, SimRequest } from '../types';
import { bool, bump, judge, nodeState, num, spend, stats, str } from '../util';
import { INCIDENT_LABELS, incidentErrorRate, slowdownMs, type Incident } from '../faults';
import { finalizeRetrieval } from './primitives';

const INTERMEDIATE_OUT = 120; // tokens emitted per tool-calling step (estimate)

interface CallPlan {
  inTokens: number; // full input per call
  cachedTokens: number; // prefix served from cache
  writeTokens: number; // tokens written to cache (billed at write price)
  outTokens: number;
  final: boolean;
}

/** Shared token accounting for one request at one model, including agent multi-call loops. */
function planCalls(req: SimRequest, cacheState: { sysWrittenAt: number; sessions: Map<number, number> }, now: number, opts: { cacheEnabled: boolean; ttlS: number; scope: 'system' | 'system+history'; minCache: number; historyHitProb: number }, rngChance: (p: number) => boolean): CallPlan[] {
  const base = req.systemTokens + req.extraInputTokens;
  const convo = req.historyTokens + req.promptTokens + req.retrievedTokens;
  const plans: CallPlan[] = [];
  const calls = Math.max(1, req.llmCalls);
  let sysHit = false;
  if (opts.cacheEnabled && base >= opts.minCache) {
    sysHit = now - cacheState.sysWrittenAt <= opts.ttlS;
    cacheState.sysWrittenAt = now; // hit refreshes, miss writes
  }
  let histHit = false;
  if (opts.cacheEnabled && opts.scope === 'system+history' && req.turn > 0) {
    const last = cacheState.sessions.get(req.session);
    histHit = last !== undefined && now - last <= opts.ttlS && rngChance(opts.historyHitProb);
  }
  if (opts.cacheEnabled && opts.scope === 'system+history') cacheState.sessions.set(req.session, now);

  for (let i = 0; i < calls; i++) {
    const final = i === calls - 1;
    const stepCtx = i * (req.toolResultTokensPerStep + INTERMEDIATE_OUT);
    const inTokens = base + convo + stepCtx;
    let cached = 0;
    let write = 0;
    if (opts.cacheEnabled) {
      if (sysHit || (i > 0 && base >= opts.minCache)) cached += base;
      else if (base >= opts.minCache) write += base;
      if (opts.scope === 'system+history') {
        if (i === 0) {
          if (histHit) cached += req.historyTokens;
          write += inTokens - base - (histHit ? req.historyTokens : 0);
        } else {
          // within an agent loop the previous call's whole context is a cached prefix
          const prev = base + convo + (i - 1) * (req.toolResultTokensPerStep + INTERMEDIATE_OUT);
          cached += prev - base;
          write += inTokens - prev;
        }
      }
    }
    plans.push({ inTokens, cachedTokens: Math.min(cached, inTokens), writeTokens: Math.max(0, write), outTokens: final ? req.outputTokens : INTERMEDIATE_OUT, final });
  }
  return plans;
}

function incidentActive(p: NodeInstance['params'], req: SimRequest, ctx: RunCtx): number {
  if (p.incident === 'scenario') {
    // stage scenarios: a provider outage late in the run (70–90%), separate from traffic spikes (40–60%)
    const f = ctx.live ? (req.t % 120) / 120 : req.t / ctx.windowS;
    return f > 0.7 && f < 0.9 ? 1 : 0;
  }
  // live mode: incidents recur on a 2-minute cycle; batch mode: middle of the run
  return incidentErrorRate(str(p, 'incident'), req, ctx);
}

// =====================================================================================
export const apiLlm: ComponentDef = {
  type: 'api-llm',
  name: 'LLM API',
  category: 'Model',
  glyph: '✦',
  blurb: 'A hosted model behind an API (Claude, DeepSeek). Exact published token pricing, prompt caching, rate limits and provider incidents.',
  model:
    'Cost uses Anthropic\'s published per-MTok prices including cache write (1.25× / 2×) and model-specific cache-read multipliers, and Haiku 5.5\'s >100K long-context tier. Latency = TTFT base + uncached prefill tokens ÷ prefill speed + output tokens ÷ decode speed (latency profile is an estimate — providers do not publish it). Agent loops make multiple calls whose context grows each step. Input over the context window is a hard 400 error. Rate limits are enforced on input-tokens-per-minute (cache reads excluded).',
  failureModes: [
    'Context overflow → hard error',
    'Rate limit (429) when input tokens/min exceed your tier',
    'Provider overload/outage (529/5xx) — needs retries + fallback',
    'Prompt injection succeeds at the model\'s measured susceptibility',
  ],
  sources: [SRC.anthropicPricing, SRC.anthropicCaching, SRC.grayswan, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  isModel: true,
  params: [
    { key: 'model', label: 'Model', kind: 'select', options: API_MODELS.map((m) => ({ value: m.id, label: `${m.name} — $${m.inPrice}/$${m.outPrice}` })), prov: 'doc' },
    { key: 'fast', label: 'Fast mode (up to 2.5× output speed, premium price)', kind: 'toggle', prov: 'doc', help: 'Available on Fable 5.2 and Opus 5.5.' },
    { key: 'batch', label: 'Batch API (−50%, async: hours not seconds)', kind: 'toggle', prov: 'doc' },
    { key: 'itpm', label: 'Rate limit: input tokens / min', kind: 'number', min: 10000, max: 100000000, step: 10000, log: true, prov: 'estimate', help: 'Depends on your usage tier. Cache reads do not count.' },
    { key: 'errorRate', label: 'Baseline transient error rate', kind: 'number', min: 0, max: 20, step: 0.1, unit: '%', prov: 'estimate' },
    {
      key: 'incident', label: 'Incident simulation', kind: 'select',
      options: (Object.keys(INCIDENT_LABELS) as Incident[]).map((k) => ({ value: k, label: k === 'degraded' ? 'Degraded: 8% overloaded errors' : INCIDENT_LABELS[k] })),
      help: 'Slowdown makes calls slow rather than failing: add a per-call timeout on a Retry node to turn them into retries.',
    },
  ],
  defaults: { model: 'claude-sonnet-5-5', fast: false, batch: false, itpm: 8000000, errorRate: 0.3, incident: 'none' },
  subtitle: (p) => (API_MODELS.find((m) => m.id === p.model)?.name ?? '') + (p.fast ? ' · fast' : '') + (p.batch ? ' · batch' : ''),

  prepare(node, ctx) {
    const load = ctx.load.get(node.id);
    const itpm = num(node.params, 'itpm');
    const minutes = ctx.windowS / 60;
    const used = load ? load.inTokens / Math.max(1e-9, minutes) : 0;
    const over = used > itpm ? 1 - itpm / used : 0;
    ctx.state.set(node.id + ':rl', { over });
    stats(ctx, node.id).info['Input tokens/min (uncached)'] = Math.round(used);
    if (over > 0) ctx.warnings.add(`${node.id}: rate limit exceeded — ${(over * 100).toFixed(0)}% of calls get 429`);
  },

  process(req, node, ctx) {
    const p = node.params;
    const m = API_MODELS.find((x) => x.id === str(p, 'model')) ?? API_MODELS[2];
    finalizeRetrieval(req, ctx, node.id); // retrieved passages are part of this call's prompt
    const fast = bool(p, 'fast') && !!m.fastMode;
    const batch = bool(p, 'batch') && !fast;
    const now = req.t + req.latencyMs / 1000;

    // provider failures
    const incident = incidentActive(p, req, ctx);
    const rl = ctx.pass === 2 || ctx.live ? (ctx.state.get(node.id + ':rl') as { over: number } | undefined) : undefined;
    const over = rl ? Math.max(0, 1 - (1 - rl.over) * req.rateKeys) : 0;
    if (over > 0 && ctx.rng.chance(over)) {
      spend(req, ctx, node, 80);
      bump(ctx, node.id, '429 rate limited');
      return { kind: 'error', reason: '429 rate limited', retryable: true };
    }
    const scenarioOutage = req.outageModel === m.id && incidentActive({ incident: 'scenario' }, req, ctx) >= 1 ? 1 : 0;
    if (ctx.rng.chance(num(p, 'errorRate') / 100 + incident + scenarioOutage)) {
      spend(req, ctx, node, incident + scenarioOutage >= 1 ? 30 : 400 + ctx.rng.exp(800));
      bump(ctx, node.id, '529 overloaded / 5xx');
      return { kind: 'error', reason: '529 overloaded', retryable: true };
    }

    const cacheState = nodeState(ctx, node.id + ':pc', () => ({ sysWrittenAt: -1e9, sessions: new Map<number, number>() }));
    const pc = req.promptCache;
    const plans = planCalls(req, cacheState, now, {
      cacheEnabled: !!pc,
      ttlS: pc?.ttlS ?? 0,
      scope: pc?.scope ?? 'system',
      minCache: m.minCacheTokens ?? 1024,
      historyHitProb: 1,
    }, (x) => ctx.rng.chance(x));

    const maxIn = Math.max(...plans.map((c) => c.inTokens));
    if (maxIn > m.ctx) {
      spend(req, ctx, node, 150);
      bump(ctx, node.id, 'context overflow');
      return { kind: 'error', reason: 'context window exceeded', retryable: false };
    }

    let usd = 0;
    let ms = 0;
    let ttftAt = 0;
    const speedJitter = Math.max(0.5, ctx.rng.normal(1, 0.15));
    for (const c of plans) {
      const lc = m.longContext && c.inTokens > m.longContext.thresholdTokens ? m.longContext : null;
      let inP = lc ? lc.inPrice : m.inPrice;
      let outP = lc ? lc.outPrice : m.outPrice;
      const readP = lc ? lc.cacheRead : m.cacheRead;
      const w5 = lc ? lc.cacheWrite5m : m.cacheWrite5m;
      const w1h = lc ? lc.cacheWrite1h : m.cacheWrite1h;
      let mult = 1;
      if (fast && m.fastMode) {
        mult = m.fastMode.inPrice / m.inPrice;
        inP = m.fastMode.inPrice;
        outP = m.fastMode.outPrice;
      }
      if (batch) mult = 0.5;
      const writeP = ((pc?.ttlS ?? 300) > 300 ? w1h : w5) * (fast ? mult : 1);
      const uncached = c.inTokens - c.cachedTokens - c.writeTokens;
      usd += ((batch ? inP * 0.5 : inP) * uncached + writeP * c.writeTokens * (batch ? 0.5 : 1) + readP * mult * c.cachedTokens + (batch ? outP * 0.5 : outP) * c.outTokens) / 1e6;

      const prefillMs = ((c.inTokens - c.cachedTokens) / m.prefillTokPerS + c.cachedTokens / (m.prefillTokPerS * 25)) * 1000;
      const ttft = m.ttftBaseMs * Math.max(0.4, ctx.rng.lognormal(1, 0.25)) + prefillMs;
      const outRate = m.outTokPerS * (fast && m.fastMode ? m.fastMode.speedup : 1) * speedJitter;
      const decode = (c.outTokens / outRate) * 1000;
      if (c.final) ttftAt = ms + ttft + req.agentStepOverheadMs;
      ms += ttft + decode;
      if (!c.final) ms += req.toolMsPerStep + req.agentStepOverheadMs;
      bump(ctx, node.id, 'calls');
      bump(ctx, node.id, 'input tokens', c.inTokens);
      bump(ctx, node.id, 'cache-read tokens', c.cachedTokens);
      bump(ctx, node.id, 'cache-write tokens', c.writeTokens);
      bump(ctx, node.id, 'output tokens', c.outTokens);
    }
    // slowdown incident: the provider answers, just much later (TTFT and decode both stretch)
    const slow = batch ? 0 : slowdownMs(str(p, 'incident'), ms, req, ctx, 8000);
    if (slow > 0) {
      ttftAt += slow * (ttftAt / Math.max(1, ms));
      ms += slow;
      bump(ctx, node.id, 'slow responses');
    }
    if (batch) {
      ms += 30 * 60 * 1000 * Math.max(0.1, ctx.rng.lognormal(1, 0.8)); // batch results arrive in minutes–hours
      ctx.warnings.add('Batch API: responses arrive asynchronously (typically < 24h). Latency shown reflects that.');
    }
    if (ctx.pass === 1 || ctx.live) {
      const w = req.weight;
      const l = ctx.load.get(node.id) ?? { arrivals: 0, calls: 0, inTokens: 0, outTokens: 0, ctxTokens: 0 };
      l.arrivals += w;
      l.calls += plans.length * w;
      l.inTokens += plans.reduce((a, c) => a + c.inTokens - c.cachedTokens, 0) * w;
      ctx.load.set(node.id, l);
    }
    usd *= req.priceMul;
    req.ttftMs = req.latencyMs + ttftAt;
    spend(req, ctx, node, ms, usd);
    req.tpotMs = 1000 / m.outTokPerS;
    req.lastCall = { ms, usd, nodeId: node.id };
    req.servedBy = node.id;
    judge(req, m.capability, 0, maxIn, m.injectionSusceptibility, ctx);
    return { kind: 'next' };
  },
};

// =====================================================================================
const engineCache = new WeakMap<RunCtx, Map<string, { s: EngineStatic; c: EngineConfig; states: Map<number, EngineState>; base: { avgPrefill: number; avgCached: number; avgOut: number; avgCtx: number; callsPerS: number } }>>();

function cfgOf(p: NodeInstance['params']): EngineConfig {
  const engine = String(p.engine ?? 'vllm');
  const cpp = engine === 'llamacpp';
  return {
    engineSpeed: engine === 'trtllm' ? 1.15 : engine === 'tgi' ? 0.95 : cpp ? 0.8 : 1,
    modelId: str(p, 'model'),
    gpuId: str(p, 'gpu'),
    precision: str(p, 'precision') as Precision,
    tp: num(p, 'tp'),
    replicas: num(p, 'replicas'),
    continuousBatching: bool(p, 'continuousBatching') && !cpp,
    pagedAttention: bool(p, 'pagedAttention') && !cpp,
    prefixCaching: bool(p, 'prefixCaching'),
    specDecoding: str(p, 'specDecoding') as EngineConfig['specDecoding'],
    maxNumSeqs: cpp ? Math.min(4, num(p, 'maxNumSeqs')) : num(p, 'maxNumSeqs'),
    maxModelLen: num(p, 'maxModelLen'),
  };
}

function stateAt(node: NodeInstance, ctx: RunCtx, loadMul: number): EngineState {
  const e = engineCache.get(ctx)!.get(node.id)!;
  const key = Math.round(loadMul * 100);
  let st = e.states.get(key);
  if (!st) {
    st = engineSteadyState(e.s, e.c, {
      callsPerS: e.base.callsPerS * loadMul,
      avgPrefillTokens: e.base.avgPrefill,
      avgCachedTokens: e.base.avgCached,
      avgOutTokens: e.base.avgOut,
      avgCtxTokens: e.base.avgCtx,
    });
    e.states.set(key, st);
  }
  return st;
}

export const selfHostedLlm: ComponentDef = {
  type: 'self-llm',
  name: 'Self-hosted LLM (vLLM-style)',
  category: 'Model',
  glyph: '▣',
  blurb: 'Open-weight model on your own GPUs. Memory, batching, KV cache, queueing and cost derived from first principles.',
  model:
    'Weights = params × bytes/param; KV per token = 2 × layers × kv_heads × head_dim × bytes (MLA for DeepSeek). KV budget = 90% of GPU memory − weights − overhead; PagedAttention reserves actual length (+4% waste) vs. max_model_len otherwise. Decode step time is the roofline max of (weights + KV bytes read)/bandwidth and FLOPs/compute; prefill is compute-bound. Concurrency is solved with Little\'s law; queue wait is simulated request-by-request with a Lindley recursion, so spikes build real backlogs. Prefix caching skips prefill of shared prefixes; round-robin routing splits per-session history caches across replicas.',
  failureModes: [
    'Model does not fit in GPU memory (OOM) → nothing serves',
    'Without PagedAttention, KV over-reservation caps the batch → low throughput',
    'Utilization → 100%: queue grows without bound, p99 explodes, timeouts',
    'Round-robin load balancing destroys prefix-cache hit rate for multi-turn chats',
  ],
  sources: [SRC.roofline, SRC.vllm, SRC.amitGuide, SRC.specDecoding, SRC.erlang],
  inputs: true,
  outputs: [{ id: 'out' }],
  isModel: true,
  params: [
    { key: 'g1', label: 'Model', kind: 'group' },
    { key: 'model', label: 'Model', kind: 'select', options: OPEN_MODELS.map((m) => ({ value: m.id, label: `${m.name} (${m.paramsB}B${m.activeB < m.paramsB ? `, ${m.activeB}B active` : ''})` })), prov: 'doc' },
    { key: 'precision', label: 'Precision', kind: 'select', options: (Object.keys(PRECISION) as Precision[]).map((k) => ({ value: k, label: PRECISION[k].label })), prov: 'formula' },
    { key: 'g2', label: 'Hardware', kind: 'group' },
    { key: 'gpu', label: 'GPU', kind: 'select', options: GPUS.map((g) => ({ value: g.id, label: `${g.name} · ~$${g.pricePerHr}/h` })), prov: 'doc' },
    { key: 'tp', label: 'Tensor parallel (GPUs / replica)', kind: 'select', options: [1, 2, 4, 8].map((n) => ({ value: String(n), label: String(n) })) },
    { key: 'replicas', label: 'Replicas', kind: 'number', min: 1, max: 64, step: 1 },
    { key: 'g3', label: 'Engine', kind: 'group' },
    { key: 'engine', label: 'Inference engine', kind: 'select', options: [{ value: 'vllm', label: 'vLLM (PagedAttention, continuous batching)' }, { value: 'tgi', label: 'TGI (Hugging Face)' }, { value: 'trtllm', label: 'TensorRT-LLM (~+15% throughput)' }, { value: 'llamacpp', label: 'llama.cpp (single-stream, no paging)' }], prov: 'estimate' },
    { key: 'continuousBatching', label: 'Continuous batching', kind: 'toggle', prov: 'formula' },
    { key: 'pagedAttention', label: 'PagedAttention (paged KV cache)', kind: 'toggle', prov: 'benchmark' },
    { key: 'prefixCaching', label: 'Automatic prefix caching', kind: 'toggle', prov: 'formula' },
    { key: 'specDecoding', label: 'Speculative decoding', kind: 'select', options: [{ value: 'off', label: 'Off' }, { value: 'draft', label: 'Draft model (~2× at low batch)' }, { value: 'eagle', label: 'EAGLE-3 head (~2.8× at low batch)' }], prov: 'benchmark' },
    { key: 'maxNumSeqs', label: 'max_num_seqs', kind: 'number', min: 1, max: 1024, step: 1 },
    { key: 'maxModelLen', label: 'max_model_len', kind: 'number', min: 1024, max: 131072, step: 1024, unit: 'tok' },
    { key: 'lb', label: 'Load balancing', kind: 'select', options: [{ value: 'rr', label: 'Round robin' }, { value: 'lot', label: 'Least outstanding tokens' }, { value: 'prefix', label: 'Prefix-aware / sticky sessions' }] },
  ],
  defaults: {
    model: 'llama31-70b', precision: 'fp8', gpu: 'h100', tp: '2', replicas: 2,
    continuousBatching: true, pagedAttention: true, prefixCaching: true, specDecoding: 'off',
    maxNumSeqs: 256, maxModelLen: 32768, lb: 'lot', engine: 'vllm',
  },
  subtitle: (p) => {
    const m = OPEN_MODELS.find((x) => x.id === p.model);
    const g = GPUS.find((x) => x.id === p.gpu);
    return `${m?.name ?? ''} · ${Number(p.tp) * Number(p.replicas)}× ${g?.name.replace('NVIDIA ', '').split(' ')[0] ?? ''}`;
  },

  prepare(node, ctx) {
    const c = cfgOf(node.params);
    const s = engineStatic(c);
    const l = ctx.load.get(node.id);
    const calls = l?.calls ?? 0;
    const base = {
      callsPerS: (calls / Math.max(1, ctx.totalRequests)) * ctx.rps, // rate at load multiplier 1
      avgPrefill: calls ? l!.inTokens / calls : 500,
      avgCached: 0,
      avgOut: calls ? l!.outTokens / calls : 300,
      avgCtx: calls ? l!.ctxTokens / calls : 1000,
    };
    let m = engineCache.get(ctx);
    if (!m) engineCache.set(ctx, (m = new Map()));
    m.set(node.id, { s, c, states: new Map(), base });
    const st = stats(ctx, node.id);
    st.info['Weights'] = `${s.weightsGB.toFixed(1)} GB (${s.perGpuWeightsGB.toFixed(1)} GB/GPU)`;
    st.info['KV cache / token'] = `${(s.kvBytesPerToken / 1024).toFixed(0)} KB`;
    st.info['KV budget'] = `${s.kvBudgetGB.toFixed(1)} GB`;
    st.info['GPUs'] = s.totalGpus;
    st.info['Fixed cost'] = `$${s.costPerHr.toFixed(2)}/h`;
    if (!s.fits) {
      ctx.warnings.add(`${node.id}: ${s.model.name} @ ${c.precision} needs ${s.perGpuWeightsGB.toFixed(0)} GB/GPU — does not fit on ${s.gpu.name}. Increase tensor parallelism or quantize.`);
      return;
    }
    const ss = stateAt(node, ctx, 1);
    st.info['Max concurrent seqs / replica'] = ss.maxConcurrent;
    st.info['Avg batch / replica'] = ss.concurrency.toFixed(1);
    st.info['TPOT'] = `${(ss.tpot * 1000).toFixed(1)} ms`;
    st.info['Decode tok/s (cluster)'] = Math.round(ss.tokensPerS);
    st.info['Capacity'] = `${ss.capacityRps.toFixed(2)} calls/s`;
    const peak = stateAt(node, ctx, ctx.peakMul);
    st.info['GPU utilization'] = `${Math.min(100, ss.utilization * 100).toFixed(0)}%` + (ctx.peakMul > 1.01 ? ` (peak ${Math.min(999, peak.utilization * 100).toFixed(0)}%)` : '');
    st.info['KV cache in use'] = `${(ss.kvUsedFrac * 100).toFixed(0)}%`;
    st.info['_util'] = peak.utilization;
    st.info['_maxConc'] = ss.maxConcurrent;
  },

  process(req, node, ctx) {
    const p = node.params;
    const c = cfgOf(p);
    const m = OPEN_MODELS.find((x) => x.id === c.modelId) ?? OPEN_MODELS[0];
    finalizeRetrieval(req, ctx, node.id);
    const now = req.t + req.latencyMs / 1000;
    const lb = str(p, 'lb');
    const cacheState = nodeState(ctx, node.id + ':pc', () => ({ sysWrittenAt: -1e9, sessions: new Map<number, number>() }));
    const plans = planCalls(req, cacheState, now, {
      cacheEnabled: c.prefixCaching,
      ttlS: 600, // effective residency under LRU eviction (estimate)
      scope: 'system+history',
      minCache: 16, // one KV block
      historyHitProb: lb === 'prefix' ? 1 : 1 / c.replicas,
    }, (x) => ctx.rng.chance(x));

    const maxIn = Math.max(...plans.map((x) => x.inTokens));
    if (maxIn + req.outputTokens > Math.min(c.maxModelLen, m.ctx)) {
      spend(req, ctx, node, 20);
      bump(ctx, node.id, 'context overflow');
      return { kind: 'error', reason: 'exceeds max_model_len', retryable: false };
    }

    if (ctx.pass === 1 || ctx.live) {
      const w = req.weight;
      const l = ctx.load.get(node.id) ?? { arrivals: 0, calls: 0, inTokens: 0, outTokens: 0, ctxTokens: 0 };
      l.arrivals += w;
      for (const x of plans) {
        l.calls += w;
        l.inTokens += (x.inTokens - x.cachedTokens) * w;
        l.outTokens += x.outTokens * w;
        l.ctxTokens += x.inTokens * w;
      }
      ctx.load.set(node.id, l);
    }
    if (ctx.pass === 1 && !ctx.live) {
      // rough latency so downstream timing in pass 1 is sane
      spend(req, ctx, node, 500);
      req.ttftMs = req.latencyMs;
      return { kind: 'next' };
    }

    const e = engineCache.get(ctx)!.get(node.id)!;
    if (!e.s.fits) {
      spend(req, ctx, node, 5);
      bump(ctx, node.id, 'OOM: model does not fit');
      return { kind: 'error', reason: 'model OOM — does not fit GPU memory', retryable: false };
    }
    const st = stateAt(node, ctx, req.loadMul);

    // Lindley recursion on work per server slot → real backlog dynamics under spikes.
    const q = nodeState(ctx, node.id + ':q', () => ({ lastArrival: 0, work: 0, slots: 1, svcS: 1 }));
    const slots = st.maxConcurrent * c.replicas;
    const svcS = st.serviceS * plans.length;
    const dt = Math.max(0, now - q.lastArrival);
    q.work = Math.max(0, q.work - dt);
    let waitS = q.work;
    if (lb === 'rr') waitS *= 1 + 0.15 * ctx.rng.next(); // RR ignores queue depth → extra tail
    q.lastArrival = Math.max(q.lastArrival, now); // monotonic clock: out-of-order arrivals must not re-drain work
    q.slots = slots;
    q.svcS = st.serviceS;
    if (waitS * 1000 > ctx.timeoutMs) {
      // the client gives up and leaves the queue, so it adds no work
      spend(req, ctx, node, ctx.timeoutMs);
      bump(ctx, node.id, 'queue timeout');
      return { kind: 'error', reason: 'queue timeout (server saturated)', retryable: false };
    }
    q.work += (svcS * req.weight) / slots;

    let ms = waitS * 1000;
    let ttftAt = 0;
    const jitter = Math.max(0.6, ctx.rng.normal(1, 0.08));
    for (const x of plans) {
      const pre = prefillSeconds(e.s, x.inTokens - x.cachedTokens, x.cachedTokens) * 1000 * jitter;
      const dec = x.outTokens * st.tpot * 1000 * jitter;
      if (x.final) ttftAt = ms + pre + req.agentStepOverheadMs;
      ms += pre + dec;
      if (!x.final) ms += req.toolMsPerStep + req.agentStepOverheadMs;
      bump(ctx, node.id, 'calls');
      bump(ctx, node.id, 'prefix-cached tokens', x.cachedTokens);
      bump(ctx, node.id, 'prefilled tokens', x.inTokens - x.cachedTokens);
    }
    bump(ctx, node.id, 'total queue wait (ms)', Math.round(waitS * 1000));
    req.ttftMs = req.latencyMs + ttftAt;
    spend(req, ctx, node, ms, 0);
    req.tpotMs = st.tpot * 1000;
    req.lastCall = { ms: ms - waitS * 1000, usd: 0, nodeId: node.id };
    req.servedBy = node.id;
    judge(req, m.capability, PRECISION[c.precision].qualityDelta, maxIn, m.injectionSusceptibility, ctx);
    return { kind: 'next' };
  },
};

export function selfHostedFixedCost(node: NodeInstance): { perHr: number } {
  return { perHr: engineStatic(cfgOf(node.params)).costPerHr };
}
