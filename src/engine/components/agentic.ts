// Agentic building blocks: loop strategies, tools, execution sandboxes and agent runtimes.
// Agent outcomes are resolved when the model runs (see util.resolveAgent), so every part placed
// between the loop and the model can change step latency, context growth and step reliability.
import { SRC, type Source } from '../catalog';
import type { ComponentDef, NodeInstance, ParamDef, RunCtx, SimRequest } from '../types';
import { bool, bump, nodeState, num, spend } from '../util';
import { agentLoop } from './control';
import { ragOf } from './primitives';

const REACT: Source = { label: 'Yao et al. 2022, ReAct: reasoning + acting', url: 'https://arxiv.org/abs/2210.03629', kind: 'benchmark' };
const REFLEXION: Source = { label: 'Shinn et al. 2023, Reflexion: verbal self-feedback', url: 'https://arxiv.org/abs/2303.11366', kind: 'benchmark' };
const PLAN: Source = { label: 'Wang et al. 2023, Plan-and-Solve prompting', url: 'https://arxiv.org/abs/2305.04091', kind: 'benchmark' };
const FIRECRACKER: Source = { label: 'Agache et al. 2020, Firecracker: ~125 ms microVM boot, <5 MiB overhead', url: 'https://www.usenix.org/conference/nsdi20/presentation/agache', kind: 'benchmark' };
const GVISOR: Source = { label: 'gVisor: user-space kernel; syscall interception overhead', url: 'https://gvisor.dev/docs/architecture_guide/performance/', kind: 'doc' };
const TOOLS_DOC: Source = { label: 'Anthropic tool-use docs: tool definitions & browser toolset (~6,600 input tokens)', url: 'https://platform.claude.com/docs/en/about-claude/pricing', kind: 'doc' };
const K8S: Source = { label: 'Kubernetes Horizontal Pod Autoscaler (15 s metrics loop)', url: 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/', kind: 'doc' };
const FAAS: Source = { label: 'Typical FaaS pricing: ~$0.0000167 per GB-second (estimate)', kind: 'estimate' };
const lat = (base: number, ctx: RunCtx, cv = 0.3) => base * Math.max(0.4, ctx.rng.lognormal(1, cv));
const totalSteps = (req: SimRequest) => (req.agentPlan ? req.agentPlan.steps.reduce((a, b) => a + b, 0) : 0);

// ===================================================================================== loop strategies
const LOOP_PARAMS: ParamDef[] = agentLoop.params.filter((p) => !['topology', 'agents'].includes(p.key));

function loop(type: string, name: string, glyph: string, blurb: string, model: string, sources: Source[], tweak: (req: SimRequest, node: NodeInstance, ctx: RunCtx) => void, defaults: Record<string, number | string | boolean> = {}): ComponentDef {
  return {
    ...agentLoop,
    type,
    family: 'agent',
    name,
    glyph,
    blurb,
    model,
    sources,
    params: LOOP_PARAMS,
    defaults: { ...agentLoop.defaults, topology: 'single', agents: 1, framework: 'raw', ...defaults },
    subtitle: (p) => `~${p.steps} steps · max ${p.maxIter}`,
    process(req, node, ctx) {
      const o = agentLoop.process!(req, { ...node, params: { ...node.params, topology: 'single', agents: 1 } }, ctx);
      tweak(req, node, ctx);
      return o;
    },
  };
}

export const agentReact = loop(
  'agent-react',
  'ReAct Loop',
  '⟳',
  'Think → act (call a tool) → observe, repeated until the model answers. The default agent pattern.',
  'Each step is one model call plus one tool call; the context grows by every tool result. Steps per task are log-normal around the average and capped at max iterations. Success compounds: p_step^steps.',
  [REACT, SRC.aisdGuide],
  () => {},
);
export const agentPlan = loop(
  'agent-plan',
  'Plan-and-Execute',
  '☰',
  'Write a plan first, then execute its steps (tools can run in parallel), re-planning only on failure.',
  'One extra planning call up front; executing a fixed plan drifts less (+1 point per-step reliability, estimate) and independent steps run in parallel. Adds latency before the first tool call.',
  [PLAN, SRC.estimate],
  (req) => {
    req.llmCalls += 1;
    if (req.agentPlan) req.agentPlan.pStep = Math.min(0.999, req.agentPlan.pStep + 0.01);
  },
  { parallelTools: true },
);
export const agentReflexion = loop(
  'agent-reflexion',
  'Reflexion (self-critique)',
  '↺',
  'After acting, the model critiques its own work and retries — slower, but catches its own mistakes.',
  'Adds a critique call for every two steps and lets a failed step be retried once (+2 points per-step reliability, estimate). Roughly 1.5× the model calls of ReAct.',
  [REFLEXION, SRC.estimate],
  (req) => {
    const s = totalSteps(req);
    req.llmCalls += Math.ceil(s / 2);
    if (req.agentPlan) {
      req.agentPlan.pStep = Math.min(0.999, req.agentPlan.pStep + 0.02);
      req.agentPlan.retries += 1;
    }
  },
);
export const toolCall: ComponentDef = {
  type: 'tool-call',
  family: 'agent',
  name: 'Single Function Call',
  category: 'Agents',
  glyph: 'ƒ',
  blurb: 'No loop: the model calls one tool with structured arguments, then answers. Cheapest way to use tools.',
  model: 'Exactly two model calls (decide + answer) around one tool call. Most "agent" features are really this — use a loop only when the task genuinely needs several steps.',
  failureModes: ['Cannot recover if the tool result is not enough'],
  sources: [TOOLS_DOC],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'pStep', label: 'Tool-call reliability', kind: 'number', min: 80, max: 100, step: 0.1, unit: '%', prov: 'estimate' }],
  defaults: { pStep: 98 },
  process(req, node, ctx) {
    req.llmCalls = 2;
    req.agentPlan = { steps: [1], pStep: num(node.params, 'pStep') / 100, retries: 0, hitMax: false, resolved: false };
    req.toolResultTokensPerStep = Math.max(req.toolResultTokensPerStep, 400);
    req.toolMsPerStep = Math.max(req.toolMsPerStep, 200);
    spend(req, ctx, node, 1);
    bump(ctx, node.id, 'calls');
    return { kind: 'next' };
  },
};

// ===================================================================================== tools
interface ToolSpec {
  type: string;
  name: string;
  glyph: string;
  blurb: string;
  model: string;
  sources: Source[];
  ms: number;
  tokens: number; // result tokens per call
  schemaTokens: number; // tool definitions added to every call
  usd: number; // per call
  reliability: number;
  execCode?: boolean;
  web?: boolean;
  riskMul?: number;
  failureModes: string[];
}
function tool(t: ToolSpec): ComponentDef {
  return {
    type: t.type,
    family: 'tools',
    attach: 'tools',
    name: t.name,
    category: 'Agents',
    glyph: t.glyph,
    blurb: t.blurb,
    model: t.model,
    failureModes: t.failureModes,
    sources: t.sources,
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [{ key: 'reliability', label: 'Call success rate', kind: 'number', min: 50, max: 100, step: 0.5, unit: '%', prov: 'estimate' }],
    defaults: { reliability: t.reliability * 100 },
    subtitle: () => `~${t.ms >= 1000 ? `${(t.ms / 1000).toFixed(1)} s` : `${t.ms} ms`} · ${t.tokens} tok/call`,
    process(req, node, ctx) {
      if (!req.agentPlan) {
        // used without a loop: behaves like a single function call
        req.agentPlan = { steps: [1], pStep: 0.98, retries: 0, hitMax: false, resolved: false };
        req.llmCalls = Math.max(req.llmCalls, 2);
      }
      const steps = Math.max(1, totalSteps(req));
      req.agentPlan.pStep *= num(node.params, 'reliability') / 100;
      req.toolMsPerStep += lat(t.ms, ctx, 0.5);
      req.toolResultTokensPerStep += t.tokens;
      req.extraInputTokens += t.schemaTokens;
      if (t.execCode) req.execCode = true;
      if (t.web) ragOf(req).web = true;
      if (t.riskMul) req.riskMul = (req.riskMul ?? 1) * t.riskMul;
      spend(req, ctx, node, 0, t.usd * steps);
      bump(ctx, node.id, 'tool calls', steps);
      return { kind: 'next' };
    },
  };
}

export const toolMcp = tool({
  type: 'tool-mcp', name: 'MCP Tool Server', glyph: '⧉',
  blurb: 'Your APIs exposed over the Model Context Protocol: a remote server the agent can call.',
  model: 'Network round-trip per call (~120 ms) and tool definitions in every prompt (~1.2k tokens for a handful of tools). Results are usually compact JSON.',
  sources: [SRC.aisdGuide, TOOLS_DOC], ms: 120, tokens: 500, schemaTokens: 1200, usd: 0, reliability: 0.99,
  failureModes: ['Every tool definition costs prompt tokens on every call', 'Remote server outages fail steps'],
});
export const toolCode = tool({
  type: 'tool-code', name: 'Code Interpreter', glyph: '⌨',
  blurb: 'Lets the agent write and run code. Powerful — and the reason you need a sandbox.',
  model: 'Each call runs code (~0.8 s typical) and returns output (~800 tokens). Code that a hijacked agent writes runs too: without a sandbox, a successful prompt injection becomes a breach.',
  sources: [TOOLS_DOC, SRC.estimate], ms: 800, tokens: 800, schemaTokens: 400, usd: 0, reliability: 0.96, execCode: true,
  failureModes: ['Runs whatever the model writes', 'Long-running code blocks the loop'],
});
export const toolWeb = tool({
  type: 'tool-web', name: 'Web Search Tool', glyph: '◍',
  blurb: 'The agent can search the web mid-task: fresh information, untrusted content.',
  model: '~1 s and $10 per 1,000 searches (Anthropic pricing) per call, ~2.5k tokens of results that stay in context for every later step.',
  sources: [{ label: 'Anthropic web search pricing', url: 'https://platform.claude.com/docs/en/about-claude/pricing', kind: 'doc' }], ms: 1000, tokens: 2500, schemaTokens: 300, usd: 0.01, reliability: 0.98, web: true, riskMul: 1.5,
  failureModes: ['Search results can carry prompt injections', 'Large results bloat every later step'],
});
export const toolBrowser = tool({
  type: 'tool-browser', name: 'Browser / Computer Use', glyph: '▢',
  blurb: 'The agent drives a real browser with screenshots and clicks — for sites with no API.',
  model: 'Slow (~3 s per action), the toolset costs ~6.6k input tokens per call and each screenshot adds ~1.5k. GUI agents are the least reliable and the most exposed to injection (Haiku 5.5: 24.4% on GUI vs 7.1% overall, Gray Swan).',
  sources: [TOOLS_DOC, SRC.grayswan], ms: 3000, tokens: 1500, schemaTokens: 6600, usd: 0, reliability: 0.9, riskMul: 3,
  failureModes: ['Flaky clicks and page changes', 'Highest prompt-injection exposure'],
});
export const toolSql = tool({
  type: 'tool-sql', name: 'SQL Database Tool', glyph: '⊞',
  blurb: 'The agent writes SQL against your database: exact answers for structured questions.',
  model: 'Fast (~150 ms) but text-to-SQL is error-prone on real schemas (~95% per call, estimate). Results are small.',
  sources: [SRC.estimate], ms: 150, tokens: 600, schemaTokens: 900, usd: 0, reliability: 0.95,
  failureModes: ['Wrong joins return confident wrong answers', 'Unbounded queries can hurt the database'],
});

// ===================================================================================== sandboxes
interface SandboxSpec {
  type: string;
  name: string;
  glyph: string;
  blurb: string;
  model: string;
  sources: Source[];
  coldMs: number;
  stepMs: number;
  isolation: number;
  usdPerSec: number;
  codeReliability?: number;
}
function sandbox(s: SandboxSpec): ComponentDef {
  return {
    type: s.type,
    family: 'sandbox',
    name: s.name,
    category: 'Harness',
    glyph: s.glyph,
    blurb: s.blurb,
    model: s.model + ' Only matters when a code-executing tool is in the loop.',
    failureModes: ['Cold starts on every new task unless a warm pool is kept', 'Isolation is probabilistic, not absolute'],
    sources: s.sources,
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [{ key: 'warm', label: 'Keep a warm pool', kind: 'toggle', help: 'Pre-started sandboxes: almost no cold starts, but you pay for idle capacity.' }],
    defaults: { warm: false },
    subtitle: (p) => `${s.coldMs} ms cold · ${p.warm ? 'warm pool' : 'on demand'}`,
    process(req, node, ctx) {
      req.sandboxIsolation = s.isolation;
      if (!req.execCode) return { kind: 'next' };
      const cold = !bool(node.params, 'warm') || ctx.rng.chance(0.05);
      const steps = Math.max(1, totalSteps(req));
      const coldMs = cold ? lat(s.coldMs, ctx, 0.25) : 5;
      req.toolMsPerStep += s.stepMs;
      if (s.codeReliability && req.agentPlan) req.agentPlan.pStep *= s.codeReliability;
      const busyS = (coldMs + steps * (s.stepMs + 800)) / 1000;
      spend(req, ctx, node, coldMs, s.usdPerSec * busyS * (bool(node.params, 'warm') ? 1.6 : 1));
      bump(ctx, node.id, cold ? 'cold starts' : 'warm starts');
      return { kind: 'next' };
    },
  };
}
export const sbDocker = sandbox({
  type: 'sb-docker', name: 'Docker Container', glyph: '▣',
  blurb: 'A plain container: fast to set up, but shares the host kernel.',
  model: 'Cold start ~0.8 s, small per-call overhead. Containers share the kernel, so kernel exploits escape — containment ~85% against a determined payload (estimate).',
  sources: [SRC.estimate], coldMs: 800, stepMs: 40, isolation: 0.85, usdPerSec: 0.00001,
});
export const sbGvisor = sandbox({
  type: 'sb-gvisor', name: 'gVisor', glyph: '▤',
  blurb: 'Containers with a user-space kernel that intercepts every syscall.',
  model: 'Similar start-up to Docker, extra syscall overhead per call (~60 ms on I/O-heavy code). Much smaller kernel attack surface (~97% containment, estimate).',
  sources: [GVISOR, SRC.estimate], coldMs: 900, stepMs: 60, isolation: 0.97, usdPerSec: 0.000012,
});
export const sbFirecracker = sandbox({
  type: 'sb-firecracker', name: 'Firecracker microVM', glyph: '◆',
  blurb: 'A lightweight VM per task — the isolation behind AWS Lambda.',
  model: 'Boots in ~125 ms with <5 MiB overhead (Firecracker paper); hardware virtualisation gives the strongest practical isolation here (~99.5%, estimate).',
  sources: [FIRECRACKER], coldMs: 150, stepMs: 30, isolation: 0.995, usdPerSec: 0.000014,
});
export const sbWasm = sandbox({
  type: 'sb-wasm', name: 'WebAssembly Sandbox', glyph: '◇',
  blurb: 'Runs code in a WASM runtime: near-instant and memory-safe, but limited libraries.',
  model: 'Starts in milliseconds and isolates well (~99%, estimate), but many packages do not run under WASM, so some code tasks fail (−3% per-step reliability, estimate).',
  sources: [SRC.estimate], coldMs: 5, stepMs: 10, isolation: 0.99, usdPerSec: 0.000004, codeReliability: 0.97,
});
export const sbHosted = sandbox({
  type: 'sb-hosted', name: 'Hosted Sandbox API', glyph: '☁',
  blurb: 'A managed code-execution service (microVMs behind an API).',
  model: 'Strong isolation without running it yourself, but every call crosses the network (~120 ms) and cold starts include provisioning (~400 ms).',
  sources: [SRC.estimate], coldMs: 400, stepMs: 120, isolation: 0.995, usdPerSec: 0.00005,
});

// ===================================================================================== runtimes
interface K8sState {
  pods: number;
  pending: number;
  readyAt: number;
  lowSince: number;
  lastT: number;
  work: number;
  lambda: number;
  svc: number;
  podSeconds: number;
}
const entered = new WeakMap<SimRequest, Map<string, number>>();

export const rtK8s: ComponentDef = {
  type: 'rt-k8s',
  family: 'runtime',
  name: 'Kubernetes Agent Workers',
  category: 'Infra',
  glyph: '☸',
  blurb: 'Agent runs execute on worker pods behind a queue; the Horizontal Pod Autoscaler adds pods as load grows.',
  model:
    'Each pod runs N agent tasks at once. Tasks wait in a queue when every slot is busy (simulated request by request). The HPA targets a utilisation; new pods only help after the metrics loop + scheduling + image pull + start-up delay, so sudden spikes queue first. Scale-down waits the default 5-minute stabilization window. Pods are billed while they exist, busy or idle.',
  failureModes: ['Scale-up lag: spikes queue before new pods are ready', 'maxPods caps throughput', 'Idle minimum pods still cost money'],
  sources: [K8S, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'minPods', label: 'Min pods', kind: 'number', min: 1, max: 200, step: 1 },
    { key: 'maxPods', label: 'Max pods', kind: 'number', min: 1, max: 500, step: 1 },
    { key: 'concurrency', label: 'Tasks per pod', kind: 'number', min: 1, max: 64, step: 1 },
    { key: 'targetUtil', label: 'HPA target utilisation', kind: 'number', min: 20, max: 95, step: 5, unit: '%' },
    { key: 'scaleDelayS', label: 'Scale-up delay (metrics + schedule + start)', kind: 'number', min: 5, max: 300, step: 5, unit: 's', prov: 'estimate' },
    { key: 'podPerHr', label: 'Pod cost', kind: 'number', min: 0.01, max: 5, step: 0.01, unit: '$/h', prov: 'estimate' },
  ],
  defaults: { minPods: 2, maxPods: 20, concurrency: 4, targetUtil: 70, scaleDelayS: 45, podPerHr: 0.12 },
  subtitle: (p) => `${p.minPods}–${p.maxPods} pods × ${p.concurrency}`,
  process(req, node, ctx) {
    const p = node.params;
    const now = req.t + req.latencyMs / 1000;
    const st = nodeState<K8sState>(ctx, node.id, () => ({ pods: num(p, 'minPods'), pending: 0, readyAt: Infinity, lowSince: -1, lastT: now, work: 0, lambda: 0, svc: 8, podSeconds: 0 }));
    const dt = Math.max(0, now - st.lastT);
    st.lastT = Math.max(st.lastT, now); // arrivals can reach this node slightly out of order: keep the clock monotonic
    // billing for the pods that existed since the last arrival
    const cost = (st.pods * num(p, 'podPerHr') * dt) / 3600;
    st.podSeconds += st.pods * dt;
    st.lambda = st.lambda * Math.exp(-dt / 10) + (req.weight * 1) / 10; // ~10 s EWMA arrival rate
    if (now >= st.readyAt) {
      // queued work is now shared by more workers
      st.work *= st.pods / Math.max(1, st.pending);
      st.pods = st.pending;
      st.readyAt = Infinity;
    }
    const conc = num(p, 'concurrency');
    const desired = Math.min(num(p, 'maxPods'), Math.max(num(p, 'minPods'), Math.ceil((st.lambda * st.svc) / (conc * (num(p, 'targetUtil') / 100)))));
    if (desired > st.pods && st.readyAt === Infinity) {
      st.pending = desired;
      st.readyAt = now + num(p, 'scaleDelayS');
      bump(ctx, node.id, 'scale-ups');
    } else if (desired > st.pending && st.readyAt !== Infinity) {
      st.pending = desired; // HPA keeps re-evaluating while pods are starting
    } else if (desired < st.pods) {
      if (st.lowSince < 0) st.lowSince = now;
      if (now - st.lowSince > 300) { // HPA default downscale stabilization window: 5 minutes
        st.work *= st.pods / Math.max(1, desired);
        st.pods = desired;
        st.lowSince = -1;
      }
    } else st.lowSince = -1;
    const slots = st.pods * conc;
    st.work = Math.max(0, st.work - dt);
    const waitS = st.work;
    if (waitS * 1000 > ctx.timeoutMs) {
      spend(req, ctx, node, ctx.timeoutMs, cost);
      bump(ctx, node.id, 'queue timeout');
      return { kind: 'error', reason: 'agent worker queue timeout', retryable: false };
    }
    st.work += (st.svc * req.weight) / slots;
    spend(req, ctx, node, waitS * 1000 + 5, cost);
    let m = entered.get(req);
    if (!m) entered.set(req, (m = new Map()));
    m.set(node.id, req.latencyMs);
    ctx.stats.get(node.id)!.info['Pods'] = st.pods;
    ctx.stats.get(node.id)!.info['_util'] = Math.min(9.99, (st.lambda * st.svc) / Math.max(1, slots));
    return { kind: 'next' };
  },
  onComplete(req, node, ctx) {
    const at = entered.get(req)?.get(node.id);
    const st = ctx.state.get(node.id) as K8sState | undefined;
    if (at === undefined || !st) return;
    const held = Math.max(0.05, (req.latencyMs - at) / 1000);
    st.svc = st.svc * 0.95 + held * 0.05;
  },
};

interface FaasState {
  warm: number;
  lastT: number;
  lambda: number;
  svc: number;
}
export const rtServerless: ComponentDef = {
  type: 'rt-serverless',
  family: 'runtime',
  name: 'Serverless Functions',
  category: 'Infra',
  glyph: 'λ',
  blurb: 'Each task runs in a function instance that scales from zero — pay per use, suffer cold starts.',
  model:
    'Concurrency = arrival rate × task duration. When concurrency rises above the warm instances, new instances cold start (~0.3–2 s). Above the account concurrency limit, requests are throttled. Billed per GB-second of execution only.',
  failureModes: ['Cold starts after idle periods and during spikes', 'Concurrency limit throttles bursts', 'Max execution time kills long agent runs'],
  sources: [FAAS, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'coldMs', label: 'Cold start', kind: 'number', min: 50, max: 5000, step: 50, unit: 'ms', prov: 'estimate' },
    { key: 'limit', label: 'Concurrency limit', kind: 'number', min: 1, max: 10000, step: 1, log: true },
    { key: 'memGB', label: 'Memory', kind: 'number', min: 0.125, max: 10, step: 0.125, unit: 'GB' },
    { key: 'maxS', label: 'Max execution time', kind: 'number', min: 10, max: 900, step: 10, unit: 's' },
  ],
  defaults: { coldMs: 700, limit: 1000, memGB: 1, maxS: 900 },
  subtitle: (p) => `${p.coldMs} ms cold · limit ${p.limit}`,
  process(req, node, ctx) {
    const p = node.params;
    const now = req.t + req.latencyMs / 1000;
    const st = nodeState<FaasState>(ctx, node.id, () => ({ warm: 0, lastT: now, lambda: 0, svc: 5 }));
    const dt = Math.max(0, now - st.lastT);
    st.lastT = Math.max(st.lastT, now); // arrivals can reach this node slightly out of order: keep the clock monotonic
    st.lambda = st.lambda * Math.exp(-dt / 10) + req.weight / 10;
    st.warm *= Math.exp(-dt / 600); // idle instances are reclaimed after ~10 minutes
    const conc = st.lambda * st.svc;
    if (conc > num(p, 'limit') && ctx.rng.chance(1 - num(p, 'limit') / conc)) {
      spend(req, ctx, node, 20);
      bump(ctx, node.id, 'throttled');
      return { kind: 'error', reason: '429 function concurrency limit', retryable: true };
    }
    const cold = conc > st.warm ? Math.min(1, (conc - st.warm) / Math.max(1, conc)) : 0;
    st.warm = Math.max(st.warm, conc);
    const usd = num(p, 'memGB') * st.svc * 0.0000166667;
    if (ctx.rng.chance(cold)) {
      spend(req, ctx, node, lat(num(p, 'coldMs'), ctx, 0.35), usd);
      bump(ctx, node.id, 'cold starts');
    } else spend(req, ctx, node, 3, usd);
    if (st.svc > num(p, 'maxS')) ctx.warnings.add(`${node.id}: average task (${st.svc.toFixed(0)} s) exceeds the function time limit.`);
    let m = entered.get(req);
    if (!m) entered.set(req, (m = new Map()));
    m.set(node.id, req.latencyMs);
    return { kind: 'next' };
  },
  onComplete(req, node, ctx) {
    const at = entered.get(req)?.get(node.id);
    const st = ctx.state.get(node.id) as FaasState | undefined;
    if (at === undefined || !st) return;
    st.svc = st.svc * 0.95 + Math.max(0.05, (req.latencyMs - at) / 1000) * 0.05;
  },
};

export const rtDurable: ComponentDef = {
  type: 'rt-durable',
  family: 'runtime',
  name: 'Durable Workflow (Temporal-style)',
  category: 'Harness',
  glyph: '⛓',
  blurb: 'Checkpoints every agent step so failures resume where they left off instead of starting over.',
  model: 'Persisting each step costs ~15 ms. A failed step is retried from its checkpoint (up to 2 extra attempts), so long agent runs stop failing on a single flaky tool call. Transient downstream errors are retried with short backoff.',
  failureModes: ['Adds latency to every step', 'Retries cannot fix deterministic failures'],
  sources: [SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'retries', label: 'Step retries', kind: 'number', min: 0, max: 5, step: 1 }],
  defaults: { retries: 2 },
  subtitle: (p) => `${p.retries} retries per step`,
  process(req, node, ctx) {
    req.durableRetries = num(node.params, 'retries');
    req.agentStepOverheadMs += 15;
    spend(req, ctx, node, 4);
    return { kind: 'next' };
  },
  handleError(req, node, ctx, attempt, _reason, retryable) {
    if (retryable && attempt < num(node.params, 'retries')) {
      bump(ctx, node.id, 'resumed');
      return { kind: 'retry', backoffMs: 200 * (attempt + 1) };
    }
    void req;
    return { kind: 'fail' };
  },
};

export const AGENTIC: ComponentDef[] = [agentReact, agentPlan, agentReflexion, toolCall, toolMcp, toolCode, toolWeb, toolBrowser, toolSql, sbDocker, sbGvisor, sbFirecracker, sbWasm, sbHosted, rtK8s, rtServerless, rtDurable];
