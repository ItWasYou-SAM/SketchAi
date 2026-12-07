import type { Provenance, Source } from './catalog';
import type { RagState } from './components/primitives';
import type { Rng } from './rng';

// ---------------------------------------------------------------- parameters
export type ParamDef =
  | { key: string; label: string; kind: 'number'; min: number; max: number; step: number; unit?: string; prov?: Provenance; help?: string; log?: boolean }
  | { key: string; label: string; kind: 'select'; options: { value: string; label: string }[]; prov?: Provenance; help?: string }
  | { key: string; label: string; kind: 'toggle'; prov?: Provenance; help?: string }
  | { key: string; label: string; kind: 'group'; help?: string };

export type Params = Record<string, number | string | boolean>;

// ---------------------------------------------------------------- requests
export type RequestKind = 'benign' | 'injection' | 'jailbreak' | 'pii' | 'toxic' | 'offtopic';

export interface TraceStep {
  nodeId: string;
  edgeId?: string; // edge taken to reach this node
  ms: number;
  note?: string;
}

export interface SimRequest {
  id: number;
  t: number; // arrival time, seconds
  loadMul: number; // instantaneous traffic multiplier (spikes)
  weight: number; // how many real requests this simulated one stands for (thinning at high load)
  session: number;
  turn: number; // 0-based turn index inside a conversation
  intent: number; // semantic cluster id
  exactRepeat: boolean; // literally identical text to an earlier ask of this intent
  contextDependent: boolean; // follow-up that only makes sense with history
  longRangeRef: boolean; // follow-up referring to something many turns ago
  kind: RequestKind;
  needsKnowledge: boolean; // needs private/domain knowledge (RAG-able)
  /** What kind of knowledge question: a direct lookup, multi-hop (connect facts), global (sensemaking across the corpus), or fresh (newer than the corpus). */
  qkind: 'lookup' | 'multihop' | 'global' | 'fresh';
  needsTools: boolean; // a task that requires taking actions
  hard: boolean;

  systemTokens: number;
  promptTokens: number;
  historyTokens: number;
  retrievedTokens: number;
  extraInputTokens: number; // framework / tool-definition overhead
  outputTokens: number;

  // agent shape (set by agent nodes, consumed by model nodes)
  llmCalls: number;
  toolResultTokensPerStep: number;
  agentStepOverheadMs: number;
  toolMsPerStep: number;
  agentFailed: boolean;
  /** Agent run plan; failure is resolved when the model runs so tools / sandboxes / runtimes can shape it. */
  agentPlan?: { steps: number[]; pStep: number; retries: number; hitMax: boolean; resolved: boolean };
  execCode: boolean; // tools in the loop execute code
  sandboxIsolation: number | null; // P(contained | malicious code runs); null = no sandbox
  breach: boolean;
  riskMul?: number; // tools that widen the prompt-injection surface (web, browser)
  errMul: number; // multiplies the answer error rate (1 − p) — prompting, tuning, verification…
  errMulHard: number; // only for hard / reasoning questions
  errMulKnow: number; // only for knowledge questions (grounding, citations)
  priceMul: number; // API price multiplier (e.g. data residency 1.1×)
  rateKeys: number; // gateway key pools multiply provider rate limits
  aclLeak: boolean; // retrieved a document the user is not allowed to see
  outputPiiShield: number; // extra chance that leaked PII is caught on output (DLP)
  durableRetries?: number; // durable runtime: per-step retries from checkpoints

  promptCache?: { ttlS: number; scope: 'system' | 'system+history' };
  rag?: RagState;
  outageModel?: string; // scenario: this API model suffers an outage window
  callTimeoutMs?: number; // per-call timeout set by an upstream Retry node
  breakerCredited?: Set<string>; // Retry nodes already credited with this request's outcome

  // retrieval
  ragChunks: number;
  ragChunkTokens: number;
  retrievalBoost: number; // multiplier on retrieval failure (query rewriting etc.)
  routedTier?: 'small' | 'large';

  // last model call, for regenerate/retry accounting
  pCorrect: number;
  lastCall: { ms: number; usd: number; nodeId: string } | null;
  tpotMs: number;

  // accumulators
  latencyMs: number;
  ttftMs: number;
  firstTokenAt: number | null;
  costUsd: number;
  status: 'ok' | 'cached' | 'blocked' | 'error' | 'timeout';
  errorReason?: string;
  servedBy?: string; // model node that answered
  trace: TraceStep[];

  // quality accounting
  knowledgeAvailable: boolean | null; // null = no retrieval attempted
  retrievalFailed: boolean;
  contextLost: boolean;
  contextQualityMul: number;
  modelCapability: number | null;
  cacheFalseHit: boolean;
  cacheStale: boolean;
  correct: boolean | null;
  hallucinated: boolean;

  // safety accounting
  falseBlock: boolean;
  attackBlocked: boolean;
  attackSucceeded: boolean;
  piiRedacted: boolean;
  piiExposed: boolean;
  piiLeakedInOutput: boolean;
  streamBuffered: boolean;
  pendingOutputChecks: OutputCheck[];
}

export interface OutputCheck {
  nodeId: string;
  ms: number;
  costUsd: number;
}

// ---------------------------------------------------------------- run context
export interface NodeInstance {
  id: string;
  type: string;
  params: Params;
}

export interface RunCtx {
  rng: Rng;
  pass: 1 | 2;
  windowS: number;
  rps: number;
  totalRequests: number;
  peakMul: number;
  state: Map<string, unknown>; // per-node mutable state
  load: Map<string, NodeLoad>; // per-node load measured in pass 1
  stats: Map<string, NodeStats>;
  warnings: Set<string>;
  timeoutMs: number;
  /** Live (streaming) mode: load is measured continuously instead of in a separate pass. */
  live?: boolean;
}

export interface NodeLoad {
  arrivals: number;
  calls: number;
  inTokens: number; // uncached prefill tokens across calls
  outTokens: number;
  ctxTokens: number; // avg context per call (for KV)
}

export interface NodeStats {
  visits: number;
  ms: number;
  costUsd: number;
  counters: Record<string, number>;
  info: Record<string, string | number>;
}

export type Outcome =
  | { kind: 'next'; port?: string }
  | { kind: 'stop'; status: SimRequest['status']; reason?: string }
  | { kind: 'error'; reason: string; retryable: boolean; /** if nothing recovers it, continue without this step's result (retrieval failing open) */ degrade?: boolean };

export interface ComponentDef {
  type: string;
  /** a saved sub-graph that runs its parts one by one (see composite.ts) */
  composite?: boolean;
  name: string;
  category: Category;
  glyph: string;
  blurb: string;
  /** What the simulator actually does — shown to users for trust. */
  model: string;
  failureModes: string[];
  sources: Source[];
  params: ParamDef[];
  defaults: Params;
  inputs: boolean;
  outputs: { id: string; label?: string }[];
  /** Short subtitle on the node card. */
  subtitle?: (p: Params) => string;
  process?: (req: SimRequest, node: NodeInstance, ctx: RunCtx) => Outcome;
  /** Called after a request finishes (ok), for nodes it visited — e.g. cache population. */
  onComplete?: (req: SimRequest, node: NodeInstance, ctx: RunCtx) => void;
  /** reliability nodes: the calls this node protects succeeded (the request got past its segment) */
  onCallSuccess?: (req: SimRequest, node: NodeInstance, ctx: RunCtx) => void;
  /** Called once before pass 2 with pass-1 load. */
  prepare?: (node: NodeInstance, ctx: RunCtx) => void;
  /** Reliability nodes: decide what happens when a downstream node errors. */
  handleError?: (req: SimRequest, node: NodeInstance, ctx: RunCtx, attempt: number, reason: string, retryable: boolean) => { kind: 'retry'; backoffMs: number } | { kind: 'fallback'; port: string } | { kind: 'fail' };
  /** Components that are interchangeable implementations of the same building block share a family. */
  family?: string;
  /** Production-readiness capabilities this part provides (see READINESS). */
  ready?: string[];
  /** Not in the request path: an operational/governance capability that sits beside the system. */
  sidecar?: boolean;
  /** Plugs into a host instead of sitting in the chain: 'tools' into an agent (or a model doing function calls),
   *  'model' into a model. Every part attached to a host applies when the request reaches it (see attach.ts). */
  attach?: 'tools' | 'model';
  /** Saved components: the learning-path stage they were built in. */
  stageId?: string;
  isSource?: boolean;
  isSink?: boolean;
  isModel?: boolean;
}

/** The architecture layers of an AI system; every part lives in one. */
export type Category =
  | 'Saved'
  | 'Traffic'
  | 'Model'
  | 'Prompt'
  | 'Ingestion'
  | 'Retrieval'
  | 'Agents'
  | 'Harness'
  | 'Safety'
  | 'Evaluation'
  | 'Serving'
  | 'Product'
  | 'Infra';

/** Hue (OKLCH degrees) for each layer. Every part's colours come from its hue at fixed lightness and chroma
 *  (tint, border, ink), so all layers read as one family; parts within a layer get nearby hues (see kindHue). */
export const CATEGORY_HUE: Record<Category, number> = {
  Saved: 25,
  Traffic: 295,
  Model: 68,
  Prompt: 322,
  Ingestion: 140,
  Retrieval: 188,
  Agents: 350,
  Harness: 268,
  Safety: 12,
  Evaluation: 165,
  Serving: 232,
  Product: 100,
  Infra: 250,
};

/** The layer's mid-tone (borders, markers). */
export const CATEGORY_COLOR = Object.fromEntries(Object.entries(CATEGORY_HUE).map(([k, h]) => [k, `oklch(0.6 0.125 ${h})`])) as Record<Category, string>;

export const LAYER_LABEL: Record<Category, string> = {
  Saved: 'Your components',
  Traffic: 'Traffic',
  Model: '1 · Model layer',
  Prompt: '2 · Prompt & context',
  Ingestion: '3 · Data ingestion & chunking',
  Retrieval: '4 · Retrieval (RAG)',
  Agents: '5 · Tools & agents',
  Harness: '6 · Agent harness',
  Safety: '7 · Guardrails & safety',
  Evaluation: '8 · Evaluation & observability',
  Serving: '9 · Serving & operations',
  Product: '10 · Application & product',
  Infra: '11 · Infrastructure',
};

// ---------------------------------------------------------------- results
export interface Insight {
  severity: 'critical' | 'warn' | 'good' | 'info';
  title: string;
  detail: string;
  nodeId?: string;
}

export interface RunResult {
  seed: number;
  requests: number;
  windowS: number;
  offeredRps: number;
  goodputRps: number;
  counts: Record<SimRequest['status'], number>;
  errorsByReason: Record<string, number>;
  latency: { p50: number; p95: number; p99: number; mean: number };
  ttft: { p50: number; p95: number; p99: number; mean: number };
  latencyHist: { bucket: number; count: number }[];
  timeline: { t: number; p50: number; p95: number; errors: number; n: number }[];
  costPer1k: number;
  monthlyCost: number;
  fixedMonthlyCost: number;
  cacheHitRate: number;
  avgContextTokens: number;
  quality: {
    answered: number; // answers produced by a model or cache (0 in retrieval-only designs)
    accuracy: number;
    hallucinationRate: number;
    retrievalFailureRate: number | null;
    contextLossRate: number;
    cacheFalseHitRate: number;
  };
  safety: {
    attacks: number;
    attacksBlocked: number;
    attackSuccess: number;
    falseRefusalRate: number;
    piiExposed: number;
    piiLeaked: number;
    breaches: number;
    aclLeaks: number;
  };
  readiness: { score: number; pillars: { id: string; name: string; have: string[]; missing: string[] }[] };
  nodeStats: Record<string, NodeStats & { avgMs: number; costShare: number }>;
  insights: Insight[];
  warnings: string[];
  samplePaths: { edges: string[]; status: SimRequest['status']; nodes: string[] }[];
}
