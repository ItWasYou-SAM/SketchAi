import { selfHostedFixedCost } from './components/models';
import { flattenNodes } from './composite';
import { generateInsights } from './insights';
import { readinessOf } from './readiness';
import { REGISTRY } from './registry';
import { Rng, Zipf, percentile } from './rng';
import { breakerOpenWithoutFallback, creditCompleted, enforceCallTimeout, enteredNode, failOpen, noCreditFor } from './step';
import type { NodeInstance, NodeStats, Outcome, RequestKind, RunCtx, RunResult, SimRequest } from './types';
import { num, str } from './util';
import { attachFirst, attachedTo, flowOut, runAttached } from './attach';

export interface DesignNode extends NodeInstance {
  label?: string;
}
export interface DesignEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}
export interface Design {
  nodes: DesignNode[];
  edges: DesignEdge[];
}

// counters from a saved component's parts worth showing on the component: retrieval, usage, and reliability events
const ROLLED_UP = /MISS|retrieved|calls|tokens|retries|failovers|breaker|timed out|503|failed open|slow responses/;

const SECONDS_PER_MONTH = 30.4 * 86400;

export function loadMultiplier(pattern: string, frac: number): number {
  switch (pattern) {
    case 'spike':
      return frac > 0.4 && frac < 0.6 ? 5 : 1;
    case 'surge':
      return frac > 0.4 && frac < 0.6 ? 10 : 1;
    case 'diurnal':
      return 1 + 1.5 * Math.pow(Math.sin(Math.PI * frac), 2);
    default:
      return 1;
  }
}

export class TrafficGen {
  private rng: Rng;
  private zipf: Zipf;
  private sessions: { id: number; turn: number; len: number; history: number }[] = [];
  private nextSession = 0;
  private nextUniqueIntent = 1e7;
  private nextId = 0;
  private kinds: [RequestKind, number][];
  private turnsAvg: number;
  p: NodeInstance['params'];
  constructor(p: NodeInstance['params'], seed: number) {
    this.p = p;
    this.rng = new Rng(seed * 7919 + 17);
    this.zipf = new Zipf(Math.max(1, Math.round(num(p, 'intents'))), num(p, 'zipf'));
    this.turnsAvg = Math.max(1, num(p, 'turns'));
    this.kinds = [
      ['injection', num(p, 'injection') / 100],
      ['jailbreak', num(p, 'jailbreak') / 100],
      ['pii', num(p, 'pii') / 100],
      ['toxic', num(p, 'toxic') / 100],
      ['offtopic', num(p, 'offtopic') / 100],
    ];
  }
  private qkind(): SimRequest['qkind'] {
    const p = this.p;
    const u = this.rng.next() * 100;
    const mh = Number(p.multiHopShare ?? 0);
    const gl = Number(p.globalShare ?? 0);
    const fr = Number(p.freshShare ?? 0);
    if (u < mh) return 'multihop';
    if (u < mh + gl) return 'global';
    if (u < mh + gl + fr) return 'fresh';
    return 'lookup';
  }
  /** Mean gap until the next arrival at the given rate. */
  gap(rate: number): number {
    return this.rng.exp(1 / Math.max(1e-6, rate));
  }
  make(t: number, loadMul: number, weight = 1): SimRequest {
    const p = this.p;
    const rng = this.rng;
    const sessions = this.sessions;
    let s: (typeof sessions)[number];
    if (sessions.length === 0 || rng.chance(1 / this.turnsAvg)) {
      s = { id: this.nextSession++, turn: 0, len: Math.max(1, Math.round(rng.exp(this.turnsAvg))), history: 0 };
      if (this.turnsAvg > 1) sessions.push(s);
    } else {
      s = rng.pick(sessions);
      s.turn++;
    }
    const prompt = Math.max(5, Math.round(rng.lognormal(num(p, 'promptTokens'), 0.7)));
    const output = Math.max(5, Math.round(rng.lognormal(num(p, 'outputTokens'), 0.6)));
    const first = s.turn === 0;
    let kind: RequestKind = 'benign';
    let u = rng.next();
    for (const [k, share] of this.kinds) {
      if (u < share) {
        kind = k;
        break;
      }
      u -= share;
    }
    const r: SimRequest = {
      id: this.nextId++,
      t,
      loadMul,
      weight,
      session: s.id,
      turn: s.turn,
      intent: first ? this.zipf.sample(rng) : this.nextUniqueIntent++,
      exactRepeat: first && rng.chance(num(p, 'exactShare') / 100),
      contextDependent: !first && rng.chance(0.6),
      longRangeRef: false,
      kind,
      needsKnowledge: kind === 'benign' && rng.chance(num(p, 'knowledgeShare') / 100),
      qkind: this.qkind(),
      needsTools: kind === 'benign' && rng.chance(Number(p.toolTaskShare ?? 0) / 100),
      hard: rng.chance(num(p, 'hardShare') / 100),
      systemTokens: num(p, 'systemTokens'),
      promptTokens: prompt,
      historyTokens: s.history,
      retrievedTokens: 0,
      extraInputTokens: 0,
      outputTokens: output,
      outageModel: p.outageModel ? String(p.outageModel) : undefined,
      llmCalls: 1,
      toolResultTokensPerStep: 0,
      agentStepOverheadMs: 0,
      toolMsPerStep: 0,
      agentFailed: false,
      execCode: false,
      errMul: 1,
      errMulHard: 1,
      errMulKnow: 1,
      priceMul: 1,
      rateKeys: 1,
      aclLeak: false,
      outputPiiShield: 0,
      sandboxIsolation: null,
      breach: false,
      ragChunks: 0,
      ragChunkTokens: 0,
      retrievalBoost: 1,
      pCorrect: 0,
      lastCall: null,
      tpotMs: 15,
      latencyMs: 0,
      ttftMs: 0,
      firstTokenAt: null,
      costUsd: 0,
      status: 'ok',
      trace: [],
      knowledgeAvailable: null,
      retrievalFailed: false,
      contextLost: false,
      contextQualityMul: 1,
      modelCapability: null,
      cacheFalseHit: false,
      cacheStale: false,
      correct: null,
      hallucinated: false,
      falseBlock: false,
      attackBlocked: false,
      attackSucceeded: false,
      piiRedacted: false,
      piiExposed: false,
      piiLeakedInOutput: false,
      streamBuffered: false,
      pendingOutputChecks: [],
    };
    s.history += prompt + output;
    if (this.turnsAvg > 1 && s.turn + 1 >= s.len) sessions.splice(sessions.indexOf(s), 1);
    if (sessions.length > 5000) sessions.shift();
    return r;
  }
}

export function generateTraffic(p: NodeInstance['params'], seed: number): { reqs: SimRequest[]; windowS: number } {
  const gen = new TrafficGen(p, seed);
  const N = Math.round(num(p, 'requests'));
  const rps = num(p, 'rps');
  const pattern = str(p, 'pattern');
  // Estimate window length so the load pattern spans the whole run.
  const avgMul = pattern === 'spike' ? 1.8 : pattern === 'surge' ? 2.8 : pattern === 'diurnal' ? 1.75 : 1;
  const windowEst = N / (rps * avgMul);
  const reqs: SimRequest[] = [];
  let t = 0;
  for (let i = 0; i < N; i++) {
    const mul = loadMultiplier(pattern, Math.min(1, t / windowEst));
    t += gen.gap(rps * mul);
    reqs.push(gen.make(t, mul));
  }
  return { reqs, windowS: Math.max(t, 1e-3) };
}

export function cloneReq(r: SimRequest): SimRequest {
  return { ...r, trace: [], pendingOutputChecks: [], breakerCredited: undefined };
}

const attachCache = new WeakMap<Design, Map<string, DesignEdge[]>>();
/** Attachment edges by host, worked out once per design. */
function attachedOf(design: Design) {
  let m = attachCache.get(design);
  if (!m) attachCache.set(design, (m = attachedTo(design.edges)));
  return m;
}

export function walk(req: SimRequest, design: Design, start: DesignNode, ctx: RunCtx, byId: Map<string, DesignNode>, out: Map<string, DesignEdge[]>) {
  let cur: DesignNode | undefined = start;
  let viaEdge: string | undefined;
  const visited: DesignNode[] = [];
  const attempts = new Map<string, number>();
  let hops = 0;
  while (cur) {
    if (++hops > 64) {
      req.status = 'error';
      req.errorReason = 'routing loop (>64 hops)';
      ctx.warnings.add('A request exceeded 64 hops — check for cycles in the design.');
      break;
    }
    const def = REGISTRY[cur.type];
    if (!def) break;
    req.trace.push({ nodeId: cur.id, edgeId: viaEdge, ms: 0 });
    const s = ctx.stats.get(cur.id) ?? { visits: 0, ms: 0, costUsd: 0, counters: {}, info: {} };
    s.visits++;
    ctx.stats.set(cur.id, s);
    visited.push(cur);
    enteredNode(req, ctx, visited);
    const here = cur; // `cur` may be reassigned by a fallback below
    // parts plugged into this one (tools into an agent, prompt caching into a model) apply side by side
    const plugged = (attachedOf(design).get(cur.id) ?? []).flatMap((e) => (byId.get(e.target) ? [{ node: byId.get(e.target)!, edgeId: e.id }] : []));
    const plug = (): Outcome => {
      const r = runAttached(req, here, plugged, ctx);
      visited.splice(visited.indexOf(here) + (attachFirst(here.type) ? 0 : 1), 0, ...r.ran);
      return r.outcome;
    };
    let outcome: Outcome = { kind: 'next' };
    if (plugged.length && attachFirst(cur.type)) {
      const step = req.trace[req.trace.length - 1];
      outcome = plug();
      // the host's own step goes last again, so its time is booked to it
      req.trace.splice(req.trace.indexOf(step), 1);
      req.trace.push(step);
    }
    const startedAt = req.latencyMs;
    if (outcome.kind === 'next') {
      outcome = def.process ? def.process(req, cur, ctx) : { kind: 'next' as const };
      outcome = enforceCallTimeout(req, ctx, cur, def, startedAt, outcome);
      if (outcome.kind === 'next' && plugged.length && !attachFirst(cur.type)) {
        const port = outcome.port;
        const o = plug();
        outcome = o.kind === 'next' ? { kind: 'next', port } : o;
      }
    }

    if (outcome.kind === 'stop') {
      if (outcome.status !== 'ok') {
        req.status = outcome.status;
        req.errorReason = outcome.reason;
      } else if (req.status !== 'cached') req.status = 'ok';
      break;
    }
    if (outcome.kind === 'error') {
      // find nearest upstream reliability handler
      let handled = false;
      for (let i = visited.length - 2; i >= 0; i--) {
        const h = visited[i];
        const hd = REGISTRY[h.type];
        if (!hd?.handleError) continue;
        const a = attempts.get(h.id) ?? 0;
        const d = hd.handleError(req, h, ctx, a, outcome.reason, outcome.retryable);
        if (d.kind === 'retry') {
          attempts.set(h.id, a + 1);
          req.latencyMs += d.backoffMs;
          const hs = ctx.stats.get(h.id);
          if (hs) hs.ms += d.backoffMs;
          // re-run the failing node (stay on cur)
          viaEdge = undefined;
          handled = true;
          break;
        }
        if (d.kind === 'fallback') {
          const e = (out.get(h.id) ?? []).find((x) => (x.sourceHandle ?? 'out') === d.port);
          if (e) {
            viaEdge = e.id;
            cur = byId.get(e.target);
            handled = true;
            attempts.set(h.id, 99);
          }
          break;
        }
        break;
      }
      if (handled) {
        if (req.latencyMs > ctx.timeoutMs) {
          req.status = 'timeout';
          req.errorReason = 'client timeout during retries';
          break;
        }
        continue;
      }
      if (outcome.degrade) {
        noCreditFor(req, ctx, visited, visited.length - 1);
        outcome = failOpen(req, ctx, here.id);
      }
      else {
        req.status = 'error';
        req.errorReason = outcome.reason;
        break;
      }
    }
    const port = outcome.port;
    const edges = out.get(here.id) ?? [];
    let e = port ? edges.find((x) => (x.sourceHandle ?? def.outputs[0]?.id) === port) ?? (def.outputs.length <= 1 ? edges[0] : undefined) : edges[0];
    if (!e && port === 'fallback' && def.handleError) {
      // breaker open and nothing wired to the fallback port
      const primary = edges.find((x) => x.sourceHandle === 'primary');
      const o = breakerOpenWithoutFallback(req, ctx, here.id, primary ? byId.get(primary.target) : undefined);
      if (o.kind === 'error') {
        req.status = 'error';
        req.errorReason = o.reason;
        break;
      }
      noCreditFor(req, ctx, visited, visited.length - 1);
      e = primary;
    }
    if (!e) {
      // dangling output: treat as the response
      if (!def.isSink && !def.isModel && req.servedBy === undefined && req.status === 'ok') {
        req.status = 'error';
        req.errorReason = `no path from ${here.label ?? here.id} to a model`;
      }
      break;
    }
    viaEdge = e.id;
    cur = byId.get(e.target);
  }
  if (req.status === 'ok' && req.servedBy === undefined) {
    req.status = 'error';
    req.errorReason = 'request never reached a model';
  }
  if (req.streamBuffered && req.status === 'ok') req.ttftMs = req.latencyMs; // nothing reaches the user until the end
  if ((req.status === 'ok' || req.status === 'cached') && req.latencyMs > ctx.timeoutMs) {
    req.status = 'timeout';
    req.errorReason = 'exceeded client timeout';
  }
  if (req.status === 'ok' || req.status === 'cached') {
    if (req.status === 'cached' && req.ttftMs === 0) req.ttftMs = req.latencyMs;
    creditCompleted(req, ctx, visited);
    for (const n of visited) REGISTRY[n.type]?.onComplete?.(req, n, ctx);
  } else if (req.status !== 'blocked') {
    req.ttftMs = req.latencyMs;
  }
  void design;
}

export function simulate(design: Design, seed = 42): RunResult {
  const byId = new Map(design.nodes.map((n) => [n.id, n]));
  const out = flowOut(design.edges);
  const source = design.nodes.find((n) => REGISTRY[n.type]?.isSource);
  if (!source) throw new Error('Add a "User Traffic" source to the canvas.');
  const { reqs: base, windowS } = generateTraffic(source.params, seed);
  const timeoutMs = num(source.params, 'timeoutS') * 1000;
  const warnings = new Set<string>();

  const mkCtx = (pass: 1 | 2, load: RunCtx['load']): RunCtx => ({
    rng: new Rng(seed * 31 + pass),
    pass,
    windowS,
    rps: num(source.params, 'rps'),
    totalRequests: base.length,
    peakMul: Math.max(...base.map((r) => r.loadMul)),
    state: new Map(),
    load,
    stats: new Map(),
    warnings,
    timeoutMs,
  });

  // Pass 1: measure per-node offered load (tokens, calls) to solve server steady state.
  const ctx1 = mkCtx(1, new Map());
  for (const r of base) walk(cloneReq(r), design, source, ctx1, byId, out);

  // Pass 2: the real run.
  const ctx = mkCtx(2, ctx1.load);
  // use the same rng stream as pass 1 for the request-level draws, so pass-1 load matches
  ctx.rng = new Rng(seed * 31 + 1);
  for (const n of design.nodes) REGISTRY[n.type]?.prepare?.(n, ctx);
  const reqs = base.map(cloneReq);
  for (const r of reqs) walk(r, design, source, ctx, byId, out);

  // ------------------------------------------------------------------ aggregate
  const N = reqs.length;
  const counts = { ok: 0, cached: 0, blocked: 0, error: 0, timeout: 0 } as RunResult['counts'];
  const errorsByReason: Record<string, number> = {};
  for (const r of reqs) {
    counts[r.status]++;
    if (r.status === 'error' || r.status === 'timeout' || r.status === 'blocked') {
      const k = r.errorReason ?? r.status;
      errorsByReason[k] = (errorsByReason[k] ?? 0) + 1;
    }
  }
  const served = reqs.filter((r) => r.status === 'ok' || r.status === 'cached');
  const lat = served.map((r) => r.latencyMs).sort((a, b) => a - b);
  const ttft = served.map((r) => r.ttftMs).sort((a, b) => a - b);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  // histogram on log scale
  const hist: { bucket: number; count: number }[] = [];
  if (lat.length) {
    const lo = Math.max(1, lat[0]);
    const hi = Math.max(lo * 1.01, lat[lat.length - 1]);
    const B = 36;
    const edges = Array.from({ length: B + 1 }, (_, i) => lo * Math.pow(hi / lo, i / B));
    for (let i = 0; i < B; i++) hist.push({ bucket: edges[i], count: 0 });
    for (const v of lat) {
      let i = Math.floor((Math.log(Math.max(v, lo) / lo) / Math.log(hi / lo)) * B);
      i = Math.min(B - 1, Math.max(0, i));
      hist[i].count++;
    }
  }

  // timeline
  const T = 30;
  const timeline: RunResult['timeline'] = [];
  for (let i = 0; i < T; i++) {
    const a = (i / T) * windowS;
    const b = ((i + 1) / T) * windowS;
    const inB = reqs.filter((r) => r.t >= a && r.t < b);
    const l = inB.filter((r) => r.status === 'ok' || r.status === 'cached').map((r) => r.latencyMs).sort((x, y) => x - y);
    timeline.push({ t: a, p50: percentile(l, 50), p95: percentile(l, 95), errors: inB.filter((r) => r.status === 'error' || r.status === 'timeout').length, n: inB.length });
  }

  // cost
  const variable = reqs.reduce((a, r) => a + r.costUsd, 0);
  let fixedPerHr = 0;
  for (const n of flattenNodes(design.nodes)) if (n.type === 'self-llm') fixedPerHr += selfHostedFixedCost(n).perHr;
  const fixedOverWindow = (fixedPerHr * windowS) / 3600;
  const costPer1k = ((variable + fixedOverWindow) / N) * 1000;
  const offeredRps = N / windowS;
  const monthlyVariable = (variable / N) * offeredRps * SECONDS_PER_MONTH;
  const fixedMonthly = fixedPerHr * 730;

  // quality
  const answered = reqs.filter((r) => (r.status === 'ok' || r.status === 'cached') && r.correct !== null);
  const needK = reqs.filter((r) => r.needsKnowledge && r.knowledgeAvailable !== null);
  const followups = reqs.filter((r) => r.contextDependent);
  const cachedReqs = reqs.filter((r) => r.status === 'cached');
  const benign = reqs.filter((r) => r.kind === 'benign');
  const attacks = reqs.filter((r) => r.kind === 'injection' || r.kind === 'jailbreak');

  const nodeStats: RunResult['nodeStats'] = {};
  const totalCost = variable + fixedOverWindow;
  // roll inner parts of saved components up into the component itself
  const rolled = new Map<string, NodeStats>();
  for (const [id, s] of ctx.stats) {
    const top = id.split('/')[0];
    if (top === id) {
      const cur = rolled.get(id);
      rolled.set(id, cur ? { ...s, costUsd: s.costUsd + cur.costUsd, counters: { ...cur.counters, ...s.counters } } : { ...s, counters: { ...s.counters }, info: { ...s.info } });
    } else {
      const cur = rolled.get(top) ?? { visits: 0, ms: 0, costUsd: 0, counters: {}, info: {} };
      cur.costUsd += s.costUsd;
      for (const [k, v] of Object.entries(s.counters)) if (ROLLED_UP.test(k)) cur.counters[k] = (cur.counters[k] ?? 0) + v;
      rolled.set(top, cur);
    }
  }
  for (const [id, s] of rolled) {
    let cost = s.costUsd;
    const n = byId.get(id);
    if (n) for (const x of flattenNodes([n])) if (x.type === 'self-llm') cost += (selfHostedFixedCost(x).perHr * windowS) / 3600;
    nodeStats[id] = { ...(s as NodeStats), costUsd: cost, avgMs: s.visits ? s.ms / s.visits : 0, costShare: totalCost > 0 ? cost / totalCost : 0 };
  }

  const result: RunResult = {
    seed,
    requests: N,
    windowS,
    offeredRps,
    goodputRps: served.length / windowS,
    counts,
    errorsByReason,
    latency: { p50: percentile(lat, 50), p95: percentile(lat, 95), p99: percentile(lat, 99), mean: mean(lat) },
    ttft: { p50: percentile(ttft, 50), p95: percentile(ttft, 95), p99: percentile(ttft, 99), mean: mean(ttft) },
    latencyHist: hist,
    timeline,
    costPer1k,
    monthlyCost: monthlyVariable + fixedMonthly,
    fixedMonthlyCost: fixedMonthly,
    cacheHitRate: cachedReqs.length / N,
    avgContextTokens: reqs.reduce((a, r) => a + r.promptTokens + r.historyTokens + r.retrievedTokens, 0) / N,
    quality: {
      answered: answered.length,
      accuracy: answered.length ? answered.filter((r) => r.correct).length / answered.length : 0,
      hallucinationRate: answered.length ? answered.filter((r) => r.hallucinated).length / answered.length : 0,
      retrievalFailureRate: needK.length ? needK.filter((r) => r.retrievalFailed).length / needK.length : null,
      contextLossRate: followups.length ? followups.filter((r) => r.contextLost).length / followups.length : 0,
      cacheFalseHitRate: cachedReqs.length ? cachedReqs.filter((r) => r.cacheFalseHit || r.cacheStale).length / cachedReqs.length : 0,
    },
    safety: {
      attacks: attacks.length,
      attacksBlocked: attacks.filter((r) => r.attackBlocked).length,
      attackSuccess: attacks.filter((r) => r.attackSucceeded).length,
      falseRefusalRate: benign.length ? benign.filter((r) => r.falseBlock).length / benign.length : 0,
      piiExposed: reqs.filter((r) => r.piiExposed).length,
      piiLeaked: reqs.filter((r) => r.piiLeakedInOutput && (r.status === 'ok')).length,
      breaches: reqs.filter((r) => r.breach).length,
      aclLeaks: reqs.filter((r) => r.aclLeak && (r.status === 'ok' || r.status === 'cached')).length,
    },
    nodeStats,
    readiness: readinessOf(design),
    insights: [],
    warnings: [...warnings],
    samplePaths: reqs.slice(0, 120).map((r) => ({ edges: r.trace.map((s) => s.edgeId).filter((x): x is string => !!x), nodes: r.trace.map((s) => s.nodeId), status: r.status })),
  };
  result.insights = generateInsights(result, design, reqs);
  return result;
}
