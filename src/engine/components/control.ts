import { SRC } from '../catalog';
import type { ComponentDef } from '../types';
import { bool, bump, nodeState, num, spend, str } from '../util';

// ===================================================================================== routing
const ROUTER: Record<string, { ms: number; usd: number; acc: number; label: string }> = {
  rule: { ms: 0.5, usd: 0, acc: 0.62, label: 'Rules / keywords (<1 ms)' },
  semantic: { ms: 15, usd: 0.000001, acc: 0.8, label: 'Embedding similarity (5–50 ms)' },
  trained: { ms: 6, usd: 0, acc: 0.86, label: 'Trained router (RouteLLM-style)' },
  llm: { ms: 80, usd: 0.00004, acc: 0.91, label: 'LLM-as-router (50–100 ms)' },
};

export const modelRouter: ComponentDef = {
  type: 'router',
  name: 'Model Router',
  category: 'Model',
  glyph: '⑂',
  blurb: 'Sends easy queries to a small cheap model and hard ones to a frontier model.',
  model:
    'The router classifies each request as easy/hard with the method\'s accuracy. Hard queries misrouted to the small model are answered at the small model\'s (lower) hard-query capability; easy queries misrouted to the large model just cost more. Overheads from the guide\'s routing ladder (rule <1 ms, semantic 5–50 ms, LLM 50–100 ms). RouteLLM reports ~95% of frontier quality at a fraction of frontier calls.',
  failureModes: ['Misrouted hard queries silently lose quality', 'LLM-router adds its own latency, cost and failure surface'],
  sources: [SRC.routeLLM, SRC.aisdGuide],
  inputs: true,
  outputs: [
    { id: 'small', label: 'easy → small' },
    { id: 'large', label: 'hard → large' },
  ],
  params: [
    { key: 'method', label: 'Method', kind: 'select', options: Object.entries(ROUTER).map(([k, v]) => ({ value: k, label: v.label })), prov: 'benchmark' },
    { key: 'bias', label: 'Bias toward large model', kind: 'number', min: 0, max: 100, step: 1, unit: '%', help: 'Extra share of "easy" traffic sent to the large model for safety.' },
  ],
  defaults: { method: 'trained', bias: 10 },
  subtitle: (p) => ROUTER[str(p, 'method')]?.label.split(' (')[0] ?? '',
  process(req, node, ctx) {
    const r = ROUTER[str(node.params, 'method')] ?? ROUTER.trained;
    spend(req, ctx, node, r.ms * Math.max(0.5, ctx.rng.lognormal(1, 0.3)), r.usd);
    const correct = ctx.rng.chance(r.acc);
    let large = req.hard ? correct : !correct;
    if (!large && ctx.rng.chance(num(node.params, 'bias') / 100)) large = true;
    req.routedTier = large ? 'large' : 'small';
    bump(ctx, node.id, large ? '→ large' : '→ small');
    if (req.hard && !large) bump(ctx, node.id, 'hard query misrouted');
    return { kind: 'next', port: large ? 'large' : 'small' };
  },
};

// ===================================================================================== reliability
export const retryFallback: ComponentDef = {
  type: 'retry',
  name: 'Retry + Fallback + Circuit Breaker',
  category: 'Serving',
  glyph: '↻',
  blurb: 'Retries transient failures with exponential backoff, trips a circuit breaker under sustained failure, and fails over to a fallback model.',
  model:
    'When a downstream node returns a retryable error (429, 529, 5xx), wait base × 2^attempt ± jitter and retry. After max retries — or immediately when the circuit is open — the request is sent out the fallback port. The breaker opens when ≥50% of the last 20 primary calls failed and stays open for the cool-down, failing fast instead of burning seconds on doomed retries.',
  failureModes: ['Retries without a fallback just add latency during an outage', 'Retry storms amplify load on a struggling provider', 'Fallback model has lower quality'],
  sources: [SRC.aisdGuide],
  inputs: true,
  outputs: [
    { id: 'primary', label: 'primary' },
    { id: 'fallback', label: 'fallback' },
  ],
  params: [
    { key: 'maxRetries', label: 'Max retries', kind: 'number', min: 0, max: 8, step: 1 },
    { key: 'backoffMs', label: 'Base backoff', kind: 'number', min: 50, max: 10000, step: 50, unit: 'ms', log: true },
    { key: 'breaker', label: 'Circuit breaker', kind: 'toggle' },
    { key: 'cooldownS', label: 'Breaker cool-down', kind: 'number', min: 1, max: 300, step: 1, unit: 's' },
    { key: 'callTimeoutS', label: 'Per-call timeout', kind: 'number', min: 0, max: 120, step: 0.5, unit: 's', help: 'Abandon any call behind this node that takes longer, and retry it. 0 = wait forever (slow calls only hit the client timeout).' },
  ],
  defaults: { maxRetries: 2, backoffMs: 500, breaker: true, cooldownS: 30, callTimeoutS: 0 },
  subtitle: (p) => `${p.maxRetries} retries${p.breaker ? ' · breaker' : ''}${Number(p.callTimeoutS) > 0 ? ` · ${p.callTimeoutS}s timeout` : ''}`,
  process(req, node, ctx) {
    const st = nodeState(ctx, node.id, () => ({ recent: [] as boolean[], openUntil: -1 }));
    const now = req.t + req.latencyMs / 1000;
    req.callTimeoutMs = undefined; // the fallback path is not bound by the primary's timeout
    if (bool(node.params, 'breaker') && now < st.openUntil) {
      bump(ctx, node.id, 'breaker open → fallback');
      return { kind: 'next', port: 'fallback' };
    }
    const t = Number(node.params.callTimeoutS) || 0;
    if (t > 0) req.callTimeoutMs = t * 1000;
    return { kind: 'next', port: 'primary' };
  },
  handleError(req, node, ctx, attempt, reason, retryable) {
    const p = node.params;
    const st = nodeState(ctx, node.id, () => ({ recent: [] as boolean[], openUntil: -1 }));
    st.recent.push(false);
    if (st.recent.length > 20) st.recent.shift();
    const now = req.t + req.latencyMs / 1000;
    if (bool(p, 'breaker') && st.recent.length >= 10 && st.recent.filter((x) => !x).length / st.recent.length >= 0.5) {
      if (now >= st.openUntil) bump(ctx, node.id, 'breaker tripped');
      st.openUntil = now + num(p, 'cooldownS');
      st.recent = [];
    }
    void reason;
    if (retryable && attempt < num(p, 'maxRetries') && now >= st.openUntil) {
      bump(ctx, node.id, 'retries');
      const backoff = num(p, 'backoffMs') * Math.pow(2, attempt) * (0.5 + ctx.rng.next());
      return { kind: 'retry', backoffMs: backoff };
    }
    bump(ctx, node.id, 'failovers');
    req.callTimeoutMs = undefined;
    return { kind: 'fallback', port: 'fallback' };
  },
  onCallSuccess(req, node, ctx) {
    const st = nodeState(ctx, node.id, () => ({ recent: [] as boolean[], openUntil: -1 }));
    st.recent.push(true);
    if (st.recent.length > 20) st.recent.shift();
    void req;
  },
};

export const rateLimiter: ComponentDef = {
  type: 'rate-limit',
  name: 'Rate Limiter (token bucket)',
  category: 'Serving',
  glyph: '⧖',
  blurb: 'Admits up to R requests/s with a burst allowance; sheds the rest with 429 to protect the backend.',
  model: 'Token bucket refilled at rate R up to burst B. A request that finds the bucket empty is rejected immediately (counted as an error for the user, but protects tail latency for everyone else).',
  failureModes: ['Too low → legitimate users rejected', 'Too high → no protection during spikes'],
  sources: [SRC.amitGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'rate', label: 'Rate', kind: 'number', min: 0.1, max: 5000, step: 0.1, unit: 'req/s', log: true },
    { key: 'burst', label: 'Burst', kind: 'number', min: 1, max: 10000, step: 1, log: true },
  ],
  defaults: { rate: 20, burst: 40 },
  subtitle: (p) => `${p.rate}/s burst ${p.burst}`,
  process(req, node, ctx) {
    const st = nodeState(ctx, node.id, () => ({ tokens: num(node.params, 'burst'), last: 0 }));
    const now = req.t;
    st.tokens = Math.min(num(node.params, 'burst'), st.tokens + (now - st.last) * num(node.params, 'rate'));
    st.last = now;
    spend(req, ctx, node, 0.3);
    if (st.tokens < req.weight) {
      bump(ctx, node.id, 'rejected 429');
      return { kind: 'stop', status: 'error', reason: '429 shed by rate limiter' };
    }
    st.tokens -= req.weight;
    bump(ctx, node.id, 'admitted');
    return { kind: 'next' };
  },
};

// ===================================================================================== agents & frameworks
interface Framework {
  label: string;
  tokens: number; // extra prompt tokens per call (templates, role prompts, tool schemas formatting)
  msPerStep: number; // framework overhead per step (python orchestration, state, serialization)
  callMul: (n: number, topology: string) => number; // extra calls from orchestration
}
const FRAMEWORKS: Record<string, Framework> = {
  raw: { label: 'Raw SDK loop', tokens: 0, msPerStep: 2, callMul: () => 1 },
  langchain: { label: 'LangChain AgentExecutor', tokens: 650, msPerStep: 18, callMul: () => 1 },
  langgraph: { label: 'LangGraph (checkpointed)', tokens: 250, msPerStep: 12, callMul: () => 1 },
  crewai: { label: 'CrewAI', tokens: 900, msPerStep: 22, callMul: (n, t) => (t === 'hierarchical' ? 1 + 2 / Math.max(1, n) : 1) },
  autogen: { label: 'AutoGen / MS Agent Framework', tokens: 450, msPerStep: 15, callMul: (_n, t) => (t === 'groupchat' ? 2 : 1) },
  llamaindex: { label: 'LlamaIndex agent', tokens: 400, msPerStep: 12, callMul: () => 1 },
  dspy: { label: 'DSPy ReAct (compiled)', tokens: 300, msPerStep: 6, callMul: () => 1 },
  pydantic: { label: 'Pydantic AI', tokens: 150, msPerStep: 4, callMul: () => 1 },
};

export const agentLoop: ComponentDef = {
  type: 'agent',
  name: 'Multi-agent Crew (frameworks)',
  category: 'Agents',
  glyph: '⟳',
  blurb: 'A tool-using agent loop (ReAct) or a crew of agents, emulating the call patterns and overheads of LangChain, LangGraph, CrewAI, AutoGen, LlamaIndex, DSPy and more.',
  model:
    'Turns one user request into many model calls. Each step = 1 LLM call + 1 tool call; context grows by the tool result every step (so prompt caching matters enormously). Steps per task are log-normal around the average, capped at max iterations. Task success compounds: P(success) = p_step^steps — a 97%-reliable step over 10 steps succeeds only 74% of the time. Multi-agent topologies multiply calls (sequential crew: every agent runs its own loop; hierarchical adds manager delegation; group chat adds a speaker-selection call per turn). Framework token/ms overheads are estimates from typical prompt templates and orchestration cost.',
  failureModes: [
    'Compounding error: long chains fail even when each step is reliable',
    'Hitting max iterations → wasted cost, no answer',
    'Context growth makes later steps slow and expensive',
    'Multi-agent chatter multiplies cost 3–10×',
  ],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'framework', label: 'Framework', kind: 'select', options: Object.entries(FRAMEWORKS).map(([k, v]) => ({ value: k, label: v.label })), prov: 'estimate' },
    { key: 'topology', label: 'Topology', kind: 'select', options: [{ value: 'single', label: 'Single agent' }, { value: 'sequential', label: 'Sequential crew' }, { value: 'hierarchical', label: 'Hierarchical (manager + workers)' }, { value: 'groupchat', label: 'Group chat' }] },
    { key: 'agents', label: 'Agents in crew', kind: 'number', min: 1, max: 12, step: 1 },
    { key: 'steps', label: 'Avg tool steps per agent', kind: 'number', min: 0, max: 50, step: 1 },
    { key: 'maxIter', label: 'Max iterations', kind: 'number', min: 1, max: 100, step: 1 },
    { key: 'pStep', label: 'Per-step reliability', kind: 'number', min: 80, max: 100, step: 0.1, unit: '%', prov: 'estimate' },
    { key: 'toolMs', label: 'Avg tool latency', kind: 'number', min: 1, max: 30000, step: 1, unit: 'ms', log: true },
    { key: 'toolTokens', label: 'Tool result size', kind: 'number', min: 10, max: 20000, step: 10, unit: 'tok', log: true },
    { key: 'parallelTools', label: 'Parallel tool calls', kind: 'toggle' },
  ],
  defaults: { framework: 'langgraph', topology: 'single', agents: 3, steps: 4, maxIter: 15, pStep: 97, toolMs: 400, toolTokens: 600, parallelTools: false },
  subtitle: (p) => `${FRAMEWORKS[str(p, 'framework')]?.label ?? ''} · ${p.topology === 'single' ? '' : p.agents + ' agents · '}~${p.steps} steps`,
  process(req, node, ctx) {
    const p = node.params;
    const fw = FRAMEWORKS[str(p, 'framework')] ?? FRAMEWORKS.raw;
    const topology = str(p, 'topology');
    const nAgents = topology === 'single' ? 1 : num(p, 'agents');
    const maxIter = num(p, 'maxIter');
    const avg = num(p, 'steps');
    let totalSteps = 0;
    let hitMax = false;
    const steps: number[] = [];
    for (let a = 0; a < nAgents; a++) {
      let s = avg > 0 ? Math.max(0, Math.round(ctx.rng.lognormal(avg, 0.6))) : 0;
      if (s >= maxIter) {
        s = maxIter;
        hitMax = true;
      }
      steps.push(s);
      totalSteps += s;
    }
    req.agentPlan = { steps, pStep: num(p, 'pStep') / 100, retries: 0, hitMax, resolved: false };
    const parallel = bool(p, 'parallelTools');
    const effSteps = parallel ? Math.ceil(totalSteps / 2) : totalSteps;
    const baseCalls = effSteps + nAgents; // a final answer call per agent
    req.llmCalls = Math.max(1, Math.round(baseCalls * fw.callMul(nAgents, topology)));
    req.toolResultTokensPerStep = num(p, 'toolTokens') * (parallel ? 2 : 1);
    req.toolMsPerStep = num(p, 'toolMs') * Math.max(0.3, ctx.rng.lognormal(1, 0.5)) * (effSteps / Math.max(1, req.llmCalls - 1 || 1));
    req.agentStepOverheadMs = fw.msPerStep;
    req.extraInputTokens += fw.tokens + (topology === 'single' ? 0 : 300);
    spend(req, ctx, node, 1);
    bump(ctx, node.id, 'LLM calls', req.llmCalls);
    bump(ctx, node.id, 'tool calls', totalSteps);
    if (hitMax) bump(ctx, node.id, 'hit max iterations');
    return { kind: 'next' };
  },
};
