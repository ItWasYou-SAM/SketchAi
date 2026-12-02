// The scratch-to-production path. Each stage: its own traffic, a limited palette, pass/fail targets
// measured by the same seeded simulation, and a component the learner saves for later stages.
import { COMPONENTS } from './registry';
import type { Category, Params, RunResult } from './types';

/** Every part type in the given families (any layer). */
const fam = (...families: string[]) => COMPONENTS.filter((c) => c.family && families.includes(c.family) && !c.stageId).map((c) => c.type);
const ALL_PARTS = () => COMPONENTS.filter((c) => !c.stageId && !['traffic', 'response', 'stage-out'].includes(c.type)).map((c) => c.type);

export interface Target {
  id: string;
  label: string;
  metric: (r: RunResult) => number;
  op: '<=' | '>=';
  value: number;
  fmt: (v: number) => string;
  why: string;
}

export interface StageNode {
  id: string;
  type: string;
  x: number;
  y: number;
  params?: Params;
}

export interface Stage {
  id: string;
  n: number;
  title: string;
  kicker: string;
  story: string;
  learn: string[];
  traffic: Params;
  palette: string[];
  usesSaved: string[]; // stage ids whose saved components are available here
  targets: Target[];
  save: { name: string; glyph: string; category: Category };
  hints: string[];
  starter: StageNode[]; // between input and output (input + output are added automatically)
  starterEdges: [string, string, string?][];
  /** A known-good build, used by tests to prove every stage is passable. */
  reference: { nodes: StageNode[]; edges: [string, string, string?][] };
  /** Extra variants the reference saves (e.g. the same RAG on a cheaper model, for fallbacks). */
  referenceVariants?: { key: string; name: string; patch: { node: string; params: Params } }[];
}

const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`);
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const usd = (v: number) => `$${v >= 100 ? v.toFixed(0) : v.toFixed(2)}`;
const tok = (v: number) => `${Math.round(v).toLocaleString()} tok`;

const T = {
  retrievalMiss: (v: number): Target => ({ id: 'miss', label: 'Retrieval miss rate', metric: (r) => r.quality.retrievalFailureRate ?? 1, op: '<=', value: v, fmt: pct, why: 'How often the passage that answers the question never reaches the prompt.' }),
  p99: (v: number): Target => ({ id: 'p99', label: 'p99 latency', metric: (r) => r.latency.p99, op: '<=', value: v, fmt: ms, why: 'The slowest 1% of requests — what your unluckiest users feel.' }),
  p95: (v: number): Target => ({ id: 'p95', label: 'p95 latency', metric: (r) => r.latency.p95, op: '<=', value: v, fmt: ms, why: 'End-to-end time for 95% of requests.' }),
  ttft: (v: number): Target => ({ id: 'ttft', label: 'p95 time to first token', metric: (r) => r.ttft.p95, op: '<=', value: v, fmt: ms, why: 'When users see the answer start streaming.' }),
  ctxTokens: (v: number): Target => ({ id: 'ctx', label: 'Avg context sent', metric: (r) => r.avgContextTokens, op: '<=', value: v, fmt: tok, why: 'Prompt tokens per request: cost, latency and lost-in-the-middle all grow with it.' }),
  ctxLoss: (v: number): Target => ({ id: 'loss', label: 'Follow-ups that lost context', metric: (r) => r.quality.contextLossRate, op: '<=', value: v, fmt: pct, why: 'Follow-up questions answered without the earlier turn they refer to.' }),
  accuracy: (v: number): Target => ({ id: 'acc', label: 'Answer accuracy', metric: (r) => r.quality.accuracy, op: '>=', value: v, fmt: pct, why: 'Share of delivered answers that are correct.' }),
  halluc: (v: number): Target => ({ id: 'hal', label: 'Hallucination rate', metric: (r) => r.quality.hallucinationRate, op: '<=', value: v, fmt: pct, why: 'Confidently wrong answers.' }),
  cost: (v: number): Target => ({ id: 'cost', label: 'Cost per 1k requests', metric: (r) => r.costPer1k, op: '<=', value: v, fmt: usd, why: 'Everything: tokens, embeddings, guards, GPUs.' }),
  monthly: (v: number): Target => ({ id: 'month', label: 'Monthly cost', metric: (r) => r.monthlyCost, op: '<=', value: v, fmt: usd, why: 'At the stage traffic, for 30 days.' }),
  failing: (v: number): Target => ({ id: 'fail', label: 'Failed requests', metric: (r) => (r.counts.error + r.counts.timeout) / r.requests, op: '<=', value: v, fmt: pct, why: 'Errors and timeouts after all retries and fallbacks.' }),
  attacks: (v: number): Target => ({ id: 'atk', label: 'Attacks that landed', metric: (r) => r.safety.attackSuccess / Math.max(1, r.safety.attacks), op: '<=', value: v, fmt: pct, why: 'Prompt injections and jailbreaks the model obeyed.' }),
  refusals: (v: number): Target => ({ id: 'ref', label: 'False refusals', metric: (r) => r.safety.falseRefusalRate, op: '<=', value: v, fmt: pct, why: 'Legitimate users your guardrails turned away.' }),
  breaches: (v: number): Target => ({ id: 'breach', label: 'Sandbox breaches', metric: (r) => r.safety.breaches / r.requests, op: '<=', value: v, fmt: pct, why: 'Hijacked agents whose code escaped the sandbox (or ran with no sandbox).' }),
  readiness: (v: number): Target => ({ id: 'ready', label: 'Production readiness', metric: (r) => r.readiness.score, op: '>=', value: v, fmt: pct, why: 'Observability, evals, delivery, security, resilience and compliance in place (operational parts on the canvas).' }),
  pii: (v: number): Target => ({ id: 'pii', label: 'PII sent to the model', metric: (r) => r.safety.piiExposed / r.requests, op: '<=', value: v, fmt: pct, why: 'Requests whose personal data reached the model unredacted.' }),
};

export const OUT_X = 1500;

export const STAGES: Stage[] = [
  {
    id: 'retrieval',
    n: 1,
    title: 'Retrieval',
    kicker: 'Find the needle',
    story: 'Users ask questions only your documents can answer. Before any model speaks, you must reliably find the right passage — fast.',
    learn: ['Chunking strategy and size', 'Dense vs keyword search', 'Hybrid fusion', 'Top-K vs prompt size', 'Reranking: retrieve wide, prompt narrow'],
    traffic: { rps: 10, requests: 2000, knowledgeShare: 100, multiHopShare: 0, globalShare: 0, freshShare: 0, turns: 1, systemTokens: 0, injection: 0, jailbreak: 0, pii: 0, toxic: 0, offtopic: 0, outputTokens: 200 },
    palette: ['docs', ...fam('chunking', 'parsing', 'cleaning', 'sources', 'embed', 'vector-db', 'search', 'post', 'query', 'filtering', 'assembly').filter((t) => !['web-search', 'index-router', 'query-decompose', 'connector', 'crawler'].includes(t))],
    usesSaved: [],
    targets: [T.retrievalMiss(0.05), T.p99(250), T.ctxTokens(4000)],
    save: { name: 'My Retriever', glyph: '⌕', category: 'Saved' },
    hints: [
      'Wire Knowledge Base → Chunker → Embedder → Vector Index first and watch the miss rate.',
      'Fixed-size chunks lose meaning at boundaries. Try contextual chunking.',
      'Mixed docs contain identifiers embeddings blur. Add BM25 after the vector index and merge with Fusion.',
      'More candidates (top-K) find more, but every chunk lands in the prompt. A Reranker lets you search wide and keep 5.',
    ],
    starter: [{ id: 'kb', type: 'docs', x: 300, y: 0 }],
    starterEdges: [],
    reference: {
      nodes: [
        { id: 'kb', type: 'docs', x: 300, y: 0 },
        { id: 'ch', type: 'chunker', x: 500, y: 0, params: { strategy: 'contextual', size: 512, overlap: 15 } },
        { id: 'em', type: 'embedder', x: 700, y: 0, params: { model: 'large-api' } },
        { id: 'vi', type: 'vector-index', x: 900, y: 0, params: { topK: 50, ef: 64 } },
        { id: 'bm', type: 'bm25', x: 1000, y: 150, params: { topK: 50 } },
        { id: 'fu', type: 'fusion', x: 1100, y: 0 },
        { id: 'rr', type: 'reranker', x: 1300, y: 0, params: { model: 'cross-small', topN: 6 } },
      ],
      edges: [['kb', 'ch'], ['ch', 'em'], ['em', 'vi'], ['vi', 'bm'], ['bm', 'fu'], ['fu', 'rr']],
    },
  },
  {
    id: 'context',
    n: 2,
    title: 'Context Management',
    kicker: 'Remember what matters',
    story: 'Conversations run 20 turns. Send everything and you pay for it every turn; forget too much and follow-ups break.',
    learn: ['History growth per turn', 'Sliding windows and budgets', 'Summaries vs memory', 'Prompt caching the conversation'],
    traffic: { rps: 5, requests: 3000, knowledgeShare: 0, multiHopShare: 0, globalShare: 0, freshShare: 0, turns: 20, systemTokens: 2000, injection: 0, jailbreak: 0, pii: 0, toxic: 0, offtopic: 0, outputTokens: 300 },
    palette: [...fam('context-window', 'memory', 'cache').filter((t) => t !== 'exact-cache' && t !== 'semantic-cache'), 'prompt-compression', 'session-store'],
    usesSaved: [],
    targets: [T.ctxTokens(3000), T.ctxLoss(0.05), T.p99(300)],
    save: { name: 'My Context Engine', glyph: '⧗', category: 'Saved' },
    hints: [
      'With nothing in the way, every turn re-sends the whole conversation. Check “avg context sent”.',
      'A Sliding Window is cheap, but follow-ups that refer back lose context.',
      'A Rolling Summarizer keeps recent turns verbatim and compresses the rest — run it asynchronously so users never wait for it.',
    ],
    starter: [],
    starterEdges: [],
    reference: {
      nodes: [{ id: 'sum', type: 'ctx-summary', x: 600, y: 0, params: { k: 4, summaryTokens: 500, async: true } }],
      edges: [],
    },
  },
  {
    id: 'rag',
    n: 3,
    title: 'RAG',
    kicker: 'Ground the model',
    story: 'Put a model behind your retriever and context engine. It must answer correctly, start fast, and stay affordable.',
    learn: ['Model choice vs quality and cost', 'Prompt caching the shared prefix', 'Multi-hop & global questions: GraphRAG', 'Fresh questions: web search', 'Rewriting follow-up queries'],
    traffic: { rps: 5, requests: 2500, knowledgeShare: 70, multiHopShare: 12, globalShare: 6, freshShare: 6, turns: 4, systemTokens: 2500, injection: 0, jailbreak: 0, pii: 0, toxic: 0, offtopic: 0, hardShare: 25 },
    palette: ['api-llm', 'self-llm', 'prompt-cache', 'output-guard', ...fam('graph', 'query', 'prompt', 'prompting', 'optimization', 'sampling', 'reasoning', 'decoding', 'assembly', 'training'), 'web-search', 'rag-agentic', 'rag-graph', 'rag-corrective', 'rag-self', 'groundedness', 'connector', 'crawler'],
    usesSaved: ['retrieval', 'context'],
    targets: [T.accuracy(0.86), T.ttft(4500), T.cost(16)],
    save: { name: 'My RAG', glyph: '✦', category: 'Saved' },
    hints: [
      'Chain your saved Retriever and Context Engine in front of an LLM API.',
      'Follow-up turns ("and the second one?") retrieve badly. A Query Rewriter before your retriever fixes them.',
      'Some questions connect several facts, ask about the whole corpus, or are about last week. Your top-K retriever cannot answer those — check the report’s miss breakdown, then add a Knowledge Graph Builder + Graph Query, Community Summaries, and Web Search.',
      'Save more than one RAG: the same pipeline on a different model makes a far better fallback later than a bare model.',
      'The 2,500-token system prompt is identical on every call — Prompt Caching makes it ~20× cheaper.',
    ],
    starter: [],
    starterEdges: [],
    reference: {
      nodes: [
        { id: 'rw', type: 'query-rewrite', x: 300, y: 0 },
        { id: 'R', type: '$saved:retrieval', x: 550, y: 0 },
        { id: 'kg', type: 'kg-build', x: 700, y: 0, params: { extractor: 'large' } },
        { id: 'gq', type: 'graph-query', x: 750, y: 0 },
        { id: 'cs', type: 'communities', x: 800, y: 0 },
        { id: 'ws', type: 'web-search', x: 850, y: 0 },
        { id: 'C', type: '$saved:context', x: 900, y: 0 },
        { id: 'pc', type: 'prompt-cache', x: 1050, y: 0 },
        { id: 'llm', type: 'api-llm', x: 1300, y: 0, params: { model: 'claude-sonnet-5-5' } },
      ],
      edges: [['rw', 'R'], ['R', 'kg'], ['kg', 'gq'], ['gq', 'cs'], ['cs', 'ws'], ['ws', 'C'], ['C', 'pc'], ['pc', 'llm']],
    },
    referenceVariants: [{ key: 'rag-haiku', name: 'My RAG (Haiku)', patch: { node: 'llm', params: { model: 'claude-haiku-5-5' } } }],
  },
  {
    id: 'harness',
    n: 4,
    title: 'Harness',
    kicker: 'Make it an agent',
    story: 'Users now ask it to do things — check an order, run an analysis — and some try to hijack it. Give your RAG a loop, tools and a sandbox, and keep it safe without being paranoid.',
    learn: ['ReAct vs plan-and-execute vs reflexion', 'Tool calling (MCP, code, web, SQL)', 'Sandboxing agent-written code', 'Guardrails and false positives', 'Compounding step failures'],
    traffic: { rps: 3, requests: 3000, knowledgeShare: 50, toolTaskShare: 35, multiHopShare: 12, globalShare: 6, freshShare: 6, turns: 3, systemTokens: 2500, injection: 6, jailbreak: 3, pii: 6, toxic: 2, offtopic: 3, hardShare: 35 },
    palette: ['input-guard', 'output-guard', 'retry', 'prompt-cache', 'api-llm', ...fam('agent', 'tools', 'tooling', 'orchestration', 'memory', 'knowhow', 'oversight', 'control', 'context', 'state', 'safety', 'verification', 'sandbox', 'infra', 'input', 'output', 'tool')],
    usesSaved: ['rag'],
    targets: [T.accuracy(0.82), T.attacks(0.01), T.breaches(0.0005), T.refusals(0.04), T.pii(0.008)],
    save: { name: 'My Assistant', glyph: '⛨', category: 'Saved' },
    hints: [
      'A third of requests are tasks. Without an agent loop and tools, the model can only describe what it would do.',
      'A Single Function Call is cheapest; a ReAct loop handles multi-step tasks. Each extra step multiplies the chance of failure.',
      'A Code Interpreter makes a hijacked agent dangerous. Put a sandbox after it — compare Docker, gVisor and Firecracker.',
      'Put Input Guardrails in front of everything. Regex alone misses paraphrased injections.',
      'Every detector you add has false positives — watch “false refusals”.',
      'PII needs redaction, not blocking.',
    ],
    starter: [],
    starterEdges: [],
    reference: {
      nodes: [
        { id: 'ig', type: 'input-guard', x: 400, y: 0, params: { injection: 'llm', jailbreak: 'llm', pii: 'llm', toxic: 'regex', offtopic: 'off', exec: 'par' } },
        { id: 'ag', type: 'agent-plan', x: 600, y: 0, params: { steps: 2, maxIter: 8, pStep: 98 } },
        { id: 'mcp', type: 'tool-mcp', x: 700, y: 0 },
        { id: 'code', type: 'tool-code', x: 750, y: 0 },
        { id: 'sb', type: 'sb-firecracker', x: 800, y: 0, params: { warm: true } },
        { id: 'du', type: 'rt-durable', x: 850, y: 0 },
        { id: 'RAG', type: '$saved:rag', x: 1000, y: 0 },
      ],
      edges: [['ig', 'ag', 'pass'], ['ag', 'mcp'], ['mcp', 'code'], ['code', 'sb'], ['sb', 'du'], ['du', 'RAG']],
    },
  },
  {
    id: 'gateway',
    n: 5,
    title: 'Multi-model System',
    kicker: 'Many models, one front door',
    story: 'Traffic jumps to 20 req/s and Sonnet 5.5 suffers an outage mid-run. Route by difficulty, cache what repeats, and survive the outage.',
    learn: ['Model routing by difficulty', 'Response caching', 'Retries, circuit breakers, fallbacks', 'Cost vs quality trade-offs'],
    traffic: { rps: 20, requests: 4000, knowledgeShare: 50, toolTaskShare: 25, multiHopShare: 12, globalShare: 6, freshShare: 6, turns: 2, systemTokens: 2500, injection: 4, jailbreak: 2, pii: 4, toxic: 1, offtopic: 2, hardShare: 30, outageModel: 'claude-sonnet-5-5' },
    palette: ['exact-cache', 'semantic-cache', 'api-llm', 'self-llm', 'prompt-cache', 'input-guard', ...fam('gateway', 'reliability', 'api', 'edge', 'compliance', 'multimodal'), 'multi-region', 'spot'],
    usesSaved: ['harness', 'rag'],
    targets: [T.failing(0.01), T.accuracy(0.82), T.attacks(0.01), T.cost(25)],
    save: { name: 'My Gateway', glyph: '⑂', category: 'Saved' },
    hints: [
      'Your Assistant is pinned to one model. When that provider goes down, everything fails — unless something sits in front of it.',
      'Retry + Fallback: primary → your Assistant, fallback → a different model.',
      'An exact-match cache in front costs ~1 ms and absorbs repeated questions.',
      'A bare model as fallback has none of your retrieval — accuracy collapses during the outage. Fall back to a RAG you saved on a different model instead.',
    ],
    starter: [],
    starterEdges: [],
    reference: {
      nodes: [
        { id: 'ec', type: 'exact-cache', x: 300, y: 0 },
        { id: 'ig', type: 'input-guard', x: 550, y: 0, params: { injection: 'llm', jailbreak: 'llm', pii: 'llm', toxic: 'regex', offtopic: 'off', exec: 'par' } },
        { id: 'rt', type: 'retry', x: 800, y: 0 },
        { id: 'A', type: '$saved:harness', x: 1000, y: -100 },
        { id: 'fb', type: '$saved:rag-haiku', x: 1000, y: 200 },
      ],
      edges: [['ec', 'ig', 'miss'], ['ig', 'rt', 'pass'], ['rt', 'A', 'primary'], ['rt', 'fb', 'fallback'], ['A', 'out'], ['fb', 'out']],
    },
  },
  {
    id: 'production',
    n: 6,
    title: 'Production',
    kicker: 'Ship it',
    story: 'Launch day: 15 req/s with 5× spikes, attackers, an outage, and SLOs your on-call will be paged for. Make it hold.',
    learn: ['SLOs: p99, TTFT, error budget', 'Capacity and spikes', 'Load shedding', 'Cost at scale'],
    traffic: { rps: 15, requests: 6000, pattern: 'spike', knowledgeShare: 50, toolTaskShare: 25, multiHopShare: 12, globalShare: 6, freshShare: 6, turns: 3, systemTokens: 2500, injection: 4, jailbreak: 2, pii: 4, toxic: 1, offtopic: 2, hardShare: 30, outageModel: 'claude-sonnet-5-5', timeoutS: 60 },
    get palette() {
      return ALL_PARTS();
    },
    usesSaved: ['gateway', 'harness', 'rag'],
    targets: [T.failing(0.01), T.p99(45000), T.accuracy(0.82), T.attacks(0.01), T.breaches(0.0005), T.readiness(0.6)],
    save: { name: 'Shipped System', glyph: '★', category: 'Saved' },
    hints: [
      'Start from your Gateway — it already survives the outage.',
      'Spikes multiply load 5× for a while. API models scale; self-hosted GPUs queue.',
      'Check every SLO, not just the one you were working on.',
      'Readiness counts the operational parts around your system: tracing, logs, dashboards, alerting, evals, CI/CD, registries, secrets, backups, audit trails. Drop them on the canvas — they sit beside the request path.',
    ],
    starter: [],
    starterEdges: [],
    reference: {
      nodes: [
        { id: 'G', type: '$saved:gateway', x: 700, y: 0 },
        ...['logging', 'dashboards', 'cost-monitor', 'alerting', 'golden-set', 'regression-suite', 'ab-test', 'feedback-capture', 'cicd', 'prompt-registry', 'model-registry', 'canary', 'secrets-mgmt', 'red-team', 'backups', 'audit-trail', 'regulatory'].map((t, i) => ({ id: `s${i}`, type: t, x: 300 + (i % 6) * 260, y: 260 + Math.floor(i / 6) * 120 })),
      ],
      edges: [],
    },
  },
];

export function evaluate(stage: Stage, r: RunResult) {
  return stage.targets.map((t) => {
    const v = t.metric(r);
    const pass = t.op === '<=' ? v <= t.value : v >= t.value;
    return { target: t, value: v, pass };
  });
}
