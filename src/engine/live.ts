// Streaming simulation: the same component models as the batch run, advanced continuously in
// simulated time so overload, backlog, breaker trips and recovery unfold while you watch.
import { selfHostedFixedCost } from './components/models';
import { flattenNodes } from './composite';
import { REGISTRY } from './registry';
import { Rng, percentile } from './rng';
import { TrafficGen, loadMultiplier, walk, type Design, type DesignEdge, type DesignNode } from './simulate';
import type { NodeLoad, RunCtx, SimRequest } from './types';
import { num, str } from './util';

const BUCKET_S = 0.5; // metrics bucket width (simulated seconds)
const WINDOW_BUCKETS = 10; // rolling window = 5 s
const HISTORY = 90; // sparkline points (45 s)
const MAX_SIM_PER_TICK = 450; // thinning cap: above this, each simulated request stands for several

export type Tone = 'ok' | 'warn' | 'bad' | 'idle';

export interface NodeLive {
  rate: number; // requests/s into the node
  p99: number; // ms spent at the node (p99)
  failing: number; // share of visits that ended in failure here
  headline: { value: string; label: string; tone: Tone };
  sub: { value: string; label: string };
  bar: number | null; // 0..1 utilization-like gauge
  spark: number[];
  tone: Tone;
}

export interface SystemLive {
  t: number;
  offered: number;
  goodput: number;
  p50: number;
  p99: number;
  ttftP99: number;
  failing: number;
  blocked: number;
  spendPerHr: number;
  costPer1k: number;
  accuracy: number;
  hallucination: number;
  cacheHit: number;
  attacksLanded: number;
  inFlight: number;
}

export interface LiveSnapshot {
  system: SystemLive;
  nodes: Record<string, NodeLive>;
  edges: Record<string, { rate: number; tone: Tone }>;
  bottleneck: { nodeId: string; reason: string } | null;
  history: { p99: number[]; goodput: number[]; failing: number[] };
  weight: number;
}

interface Bucket {
  t: number;
  visits: Map<string, number>;
  nodeMs: Map<string, number[]>;
  failedAt: Map<string, number>;
  edges: Map<string, number>;
  done: { lat: number; ttft: number; status: SimRequest['status']; correct: boolean | null; hallucinated: boolean; w: number; cost: number }[];
  arrivals: number;
  attacksLanded: number;
}

const newBucket = (t: number): Bucket => ({ t, visits: new Map(), nodeMs: new Map(), failedAt: new Map(), edges: new Map(), done: [], arrivals: 0, attacksLanded: 0 });
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

type Counters = Map<string, Record<string, number>>;

export class LiveSim {
  t = 0;
  private design!: Design;
  private byId = new Map<string, DesignNode>();
  private out = new Map<string, DesignEdge[]>();
  private source: DesignNode | undefined;
  private gen: TrafficGen | null = null;
  private genKey = '';
  private nextArrival = 0;
  private ctx: RunCtx;
  private buckets: Bucket[] = [];
  private pending: { at: number; req: SimRequest }[] = [];
  private counterSnaps: { t: number; c: Counters; cost: Map<string, number> }[] = [];
  private loadWin: { t: number; load: Map<string, NodeLoad>; arrivals: number }[] = [];
  private sparks = new Map<string, number[]>();
  private hist = { p99: [] as number[], goodput: [] as number[], failing: [] as number[] };
  private weight = 1;
  private seed: number;
  error: string | null = null;

  constructor(design: Design, seed = 42) {
    this.seed = seed;
    this.ctx = {
      rng: new Rng(seed * 131 + 7),
      pass: 2,
      windowS: BUCKET_S * WINDOW_BUCKETS,
      rps: 1,
      totalRequests: 1,
      peakMul: 1,
      state: new Map(),
      load: new Map(),
      stats: new Map(),
      warnings: new Set(),
      timeoutMs: 60000,
      live: true,
    };
    this.setDesign(design);
  }

  setDesign(design: Design) {
    this.design = design;
    this.byId = new Map(design.nodes.map((n) => [n.id, n]));
    this.out = new Map();
    for (const e of design.edges) {
      if (!this.out.has(e.source)) this.out.set(e.source, []);
      this.out.get(e.source)!.push(e);
    }
    this.source = design.nodes.find((n) => REGISTRY[n.type]?.isSource);
    this.error = this.source ? null : 'Add a User Traffic source to start the simulation.';
    if (this.source) {
      // keep the generator (sessions, intents) unless the content-shaping params changed
      const { rps: _r, ...shape } = this.source.params;
      void _r;
      const key = JSON.stringify(shape);
      if (key !== this.genKey) {
        this.gen = new TrafficGen(this.source.params, this.seed);
        this.genKey = key;
      } else if (this.gen) this.gen.p = this.source.params;
      this.ctx.timeoutMs = num(this.source.params, 'timeoutS') * 1000;
    }
    // drop state of removed nodes
    for (const k of [...this.ctx.state.keys()]) if (!this.byId.has(k.split(':')[0])) this.ctx.state.delete(k);
    this.prepare();
  }

  get offeredRps(): number {
    return this.source ? num(this.source.params, 'rps') : 0;
  }

  private prepare() {
    // rolling load over the last window feeds the servers' steady-state model
    const load = new Map<string, NodeLoad>();
    let arrivals = 0;
    for (const w of this.loadWin) {
      arrivals += w.arrivals;
      for (const [k, v] of w.load) {
        const l = load.get(k) ?? { arrivals: 0, calls: 0, inTokens: 0, outTokens: 0, ctxTokens: 0 };
        l.arrivals += v.arrivals;
        l.calls += v.calls;
        l.inTokens += v.inTokens;
        l.outTokens += v.outTokens;
        l.ctxTokens += v.ctxTokens;
        load.set(k, l);
      }
    }
    const span = Math.max(BUCKET_S, this.loadWin.length * BUCKET_S);
    this.ctx.load = load;
    this.ctx.windowS = span;
    this.ctx.totalRequests = Math.max(1e-9, arrivals);
    this.ctx.rps = arrivals / span;
    this.ctx.stats.forEach((s) => (s.info = {}));
    for (const n of this.design.nodes) REGISTRY[n.type]?.prepare?.(n, this.ctx);
    // fresh accumulator for the next slice of load
    this.ctx.load = new Map();
  }

  /** Advance simulated time by dt seconds. */
  tick(dt: number) {
    if (!this.source || !this.gen) return;
    const end = this.t + dt;
    const p = this.source.params;
    const pattern = str(p, 'pattern');
    const baseRps = num(p, 'rps');
    // thinning: cap simulated requests per tick at high load
    const expected = baseRps * 2 * dt;
    this.weight = Math.max(1, Math.ceil(expected / MAX_SIM_PER_TICK));
    // nextArrival is the time of the next not-yet-generated arrival
    if (this.nextArrival < this.t) this.nextArrival = this.t + this.gen.gap(baseRps / this.weight);
    while (this.nextArrival <= end) {
      const at = this.nextArrival;
      this.ensureBucket(at);
      const req = this.gen.make(at, 1, this.weight);
      walk(req, this.design, this.source, this.ctx, this.byId, this.out);
      this.recordArrival(req);
      this.pending.push({ at: at + req.latencyMs / 1000, req });
      const mul = loadMultiplier(pattern, (at % 60) / 60);
      this.nextArrival = at + this.gen.gap((baseRps * mul) / this.weight);
    }
    this.t = end;
    this.ensureBucket(end);
    // requests complete when their (computed) latency has elapsed
    const still: typeof this.pending = [];
    for (const x of this.pending) {
      if (x.at <= end) this.recordDone(x.req, x.at);
      else still.push(x);
    }
    this.pending = still;
  }

  private bucketFor(t: number): Bucket {
    this.ensureBucket(t);
    const idx = Math.floor(t / BUCKET_S);
    return this.buckets.find((b) => Math.floor(b.t / BUCKET_S) === idx) ?? this.buckets[this.buckets.length - 1];
  }

  private ensureBucket(t: number) {
    const idx = Math.floor(t / BUCKET_S);
    let last = this.buckets[this.buckets.length - 1];
    while (!last || Math.floor(last.t / BUCKET_S) < idx) {
      const nt = last ? (Math.floor(last.t / BUCKET_S) + 1) * BUCKET_S : idx * BUCKET_S;
      if (last) this.closeBucket(last);
      last = newBucket(nt);
      this.buckets.push(last);
      if (this.buckets.length > WINDOW_BUCKETS + 1) this.buckets.shift();
    }
  }

  private closeBucket(b: Bucket) {
    // snapshot cumulative counters so the window can diff them
    const c: Counters = new Map();
    const cost = new Map<string, number>();
    for (const [id, s] of this.ctx.stats) {
      c.set(id, { ...s.counters });
      cost.set(id, s.costUsd);
    }
    this.counterSnaps.push({ t: b.t + BUCKET_S, c, cost });
    if (this.counterSnaps.length > WINDOW_BUCKETS + 1) this.counterSnaps.shift();
    this.loadWin.push({ t: b.t, load: this.ctx.load, arrivals: b.arrivals });
    if (this.loadWin.length > WINDOW_BUCKETS) this.loadWin.shift();
    this.prepare();
  }

  private recordArrival(req: SimRequest) {
    const b = this.bucketFor(req.t);
    b.arrivals += req.weight;
    const n = req.trace.length;
    req.trace.forEach((s, i) => {
      add(b.visits, s.nodeId, req.weight);
      if (s.edgeId) add(b.edges, s.edgeId, req.weight);
      let arr = b.nodeMs.get(s.nodeId);
      if (!arr) b.nodeMs.set(s.nodeId, (arr = []));
      arr.push(s.ms);
      if (i === n - 1 && (req.status === 'error' || req.status === 'timeout')) add(b.failedAt, s.nodeId, req.weight);
    });
    if (req.attackSucceeded) b.attacksLanded += req.weight;
  }

  private recordDone(req: SimRequest, at: number) {
    const b = this.bucketFor(at);
    b.done.push({ lat: req.latencyMs, ttft: req.ttftMs, status: req.status, correct: req.correct, hallucinated: req.hallucinated, w: req.weight, cost: req.costUsd * req.weight });
  }

  snapshot(): LiveSnapshot {
    const win = this.buckets.slice(0, -1); // completed buckets only
    const span = Math.max(BUCKET_S, win.length * BUCKET_S);
    const done = win.flatMap((b) => b.done);
    const W = (xs: typeof done) => xs.reduce((a, x) => a + x.w, 0);
    const total = W(done);
    const served = done.filter((d) => d.status === 'ok' || d.status === 'cached');
    const failed = done.filter((d) => d.status === 'error' || d.status === 'timeout');
    const blocked = done.filter((d) => d.status === 'blocked');
    const lat = served.map((d) => d.lat).sort((a, b) => a - b);
    const ttft = served.map((d) => d.ttft).sort((a, b) => a - b);
    const answered = served.filter((d) => d.correct !== null);
    let fixedPerHr = 0;
    for (const n of flattenNodes(this.design.nodes)) if (n.type === 'self-llm') fixedPerHr += selfHostedFixedCost(n).perHr;
    const variable = done.reduce((a, d) => a + d.cost, 0);
    const offered = win.reduce((a, b) => a + b.arrivals, 0) / span;
    const system: SystemLive = {
      t: this.t,
      offered,
      goodput: W(served) / span,
      p50: percentile(lat, 50),
      p99: percentile(lat, 99),
      ttftP99: percentile(ttft, 99),
      failing: total ? W(failed) / total : 0,
      blocked: total ? W(blocked) / total : 0,
      spendPerHr: (variable / span) * 3600 + fixedPerHr,
      costPer1k: total ? ((variable + (fixedPerHr * span) / 3600) / total) * 1000 : 0,
      accuracy: answered.length ? W(answered.filter((d) => d.correct)) / W(answered) : 0,
      hallucination: answered.length ? W(answered.filter((d) => d.hallucinated)) / W(answered) : 0,
      cacheHit: total ? W(done.filter((d) => d.status === 'cached')) / total : 0,
      attacksLanded: win.reduce((a, b) => a + b.attacksLanded, 0),
      inFlight: this.pending.reduce((a, x) => a + x.req.weight, 0),
    };

    // per-node
    const first = this.counterSnaps[0];
    const last = this.counterSnaps[this.counterSnaps.length - 1];
    const cspan = first && last && last !== first ? last.t - first.t : span;
    const nodes: Record<string, NodeLive> = {};
    let bottleneck: LiveSnapshot['bottleneck'] = null;
    let worst = 0;
    for (const n of this.design.nodes) {
      const visits = win.reduce((a, b) => a + (b.visits.get(n.id) ?? 0), 0);
      const ms = win.flatMap((b) => b.nodeMs.get(n.id) ?? []).sort((a, b) => a - b);
      const failedHere = win.reduce((a, b) => a + (b.failedAt.get(n.id) ?? 0), 0);
      const dc = (k: string) => (last?.c.get(n.id)?.[k] ?? 0) - (first?.c.get(n.id)?.[k] ?? 0);
      const dcost = (last?.cost.get(n.id) ?? 0) - (first?.cost.get(n.id) ?? 0);
      const rate = visits / span;
      const failing = visits ? failedHere / visits : 0;
      const info = this.ctx.stats.get(n.id)?.info ?? {};
      const m = headline(n, { rate, dc, dcost: dcost * this.weight, cspan, info, ctx: this.ctx, system, failing });
      const key = n.id;
      const spark = this.sparks.get(key) ?? [];
      nodes[n.id] = { rate, p99: percentile(ms, 99), failing, ...m, spark, tone: m.tone };
      // bottleneck = the most stressed node
      // capacity/failure stress only — quality signals (miss %, wrong hits) are not bottlenecks
      const stress = visits >= 10 ? Math.max(m.bar ?? 0, failing * 4) : 0;
      if (this.t > 6 && stress > worst && stress >= 0.85) {
        worst = stress;
        bottleneck = { nodeId: n.id, reason: m.tone === 'bad' && failing > 0.02 ? `${(failing * 100).toFixed(0)}% failing here` : m.headline.value + ' ' + m.headline.label };
      }
    }
    const edges: LiveSnapshot['edges'] = {};
    for (const e of this.design.edges) {
      const rate = win.reduce((a, b) => a + (b.edges.get(e.id) ?? 0), 0) / span;
      const tgt = nodes[e.target];
      edges[e.id] = { rate, tone: rate === 0 ? 'idle' : tgt?.tone === 'bad' ? 'bad' : tgt?.tone === 'warn' ? 'warn' : 'ok' };
    }
    return { system, nodes, edges, bottleneck, history: this.hist, weight: this.weight };
  }

  /** Append the current snapshot values to sparklines (call ~2×/s). */
  sample(s: LiveSnapshot) {
    for (const [id, n] of Object.entries(s.nodes)) {
      const arr = this.sparks.get(id) ?? [];
      arr.push(n.bar !== null ? n.bar : n.rate);
      if (arr.length > HISTORY) arr.shift();
      this.sparks.set(id, arr);
      n.spark = arr;
    }
    const push = (a: number[], v: number) => {
      a.push(v);
      if (a.length > HISTORY) a.shift();
    };
    push(this.hist.p99, s.system.p99);
    push(this.hist.goodput, s.system.goodput);
    push(this.hist.failing, s.system.failing);
  }
}

// ------------------------------------------------------------------ per-component live headline
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 && x > 0 ? 1 : 0)}%`;
const money = (x: number) => (x >= 100 ? `$${x.toFixed(0)}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toFixed(3)}`);
const fmtMsShort = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1)}s` : `${x.toFixed(0)}ms`);
const rateFmt = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1)}k` : x >= 10 ? x.toFixed(0) : x.toFixed(1));

interface HCtx {
  rate: number;
  dc: (k: string) => number;
  dcost: number;
  cspan: number;
  info: Record<string, string | number>;
  ctx: RunCtx;
  system: SystemLive;
  failing: number;
}
type H = Pick<NodeLive, 'headline' | 'sub' | 'bar' | 'tone'>;

function headline(n: DesignNode, h: HCtx): H {
  const idle = h.rate === 0;
  const tone = (bad: boolean, warn: boolean): Tone => (idle ? 'idle' : bad ? 'bad' : warn ? 'warn' : 'ok');
  const failTone = tone(h.failing > 0.05, h.failing > 0.01);
  // ratios over tiny samples are noise: report 0 until there are enough events
  const ratio = (a: string, b: string) => {
    const x = h.dc(a);
    const y = h.dc(b);
    return x + y >= 20 ? x / (x + y) : 0;
  };
  switch (n.type) {
    case 'traffic':
      return { headline: { value: `${rateFmt(h.system.offered)}/s`, label: 'sent', tone: tone(h.system.failing > 0.05, h.system.failing > 0.01) }, sub: { value: pct(h.system.failing), label: 'failing' }, bar: null, tone: tone(h.system.failing > 0.05, h.system.failing > 0.01) };
    case 'response':
    case 'stage-out':
      if (n.type === 'stage-out' && h.system.accuracy === 0 && h.system.goodput > 0)
        return { headline: { value: `${rateFmt(h.system.goodput)}/s`, label: 'through', tone: 'ok' }, sub: { value: fmtMsShort(h.system.p99), label: 'p99 total' }, bar: null, tone: 'ok' };
      if (h.system.goodput === 0) return { headline: { value: '—', label: 'answered', tone: 'idle' }, sub: { value: '', label: '' }, bar: null, tone: 'idle' };
      return { headline: { value: `${rateFmt(h.system.goodput)}/s`, label: 'answered', tone: 'ok' }, sub: { value: pct(h.system.accuracy), label: 'accurate' }, bar: null, tone: tone(h.system.accuracy < 0.8, h.system.accuracy < 0.92) };
    case 'self-llm': {
      const util = Number(h.info['_util'] ?? 0);
      const q = h.ctx.state.get(n.id + ':q') as { work: number; slots: number; svcS: number } | undefined;
      const waiting = q ? Math.round((q.work * q.slots) / Math.max(1e-6, q.svcS)) : 0;
      const t = tone(util >= 1 || h.failing > 0.05, util > 0.8);
      if (h.info['OOM'] || h.dc('OOM: model does not fit') > 0) return { headline: { value: 'OOM', label: "doesn't fit", tone: 'bad' }, sub: { value: String(h.info['Weights'] ?? ''), label: '' }, bar: 1, tone: 'bad' };
      return { headline: { value: pct(Math.min(util, 9.99)), label: 'busy', tone: t }, sub: { value: String(waiting), label: 'waiting' }, bar: Math.min(1, util), tone: t };
    }
    case 'rt-k8s': {
      const ks = h.ctx.state.get(n.id) as { pods: number; lambda: number; svc: number } | undefined;
      const util = ks ? (ks.lambda * ks.svc) / Math.max(1, ks.pods * Number(n.params.concurrency)) : 0;
      const t = tone(util >= 1 || h.failing > 0.05, util > 0.8);
      return { headline: { value: String(ks?.pods ?? '—'), label: 'pods', tone: t }, sub: { value: pct(Math.min(util, 9.99)), label: 'busy' }, bar: Math.min(1, util), tone: t };
    }
    case 'api-llm': {
      const perMin = (h.dcost / Math.max(1e-9, h.cspan)) * 60;
      const outTok = h.dc('output tokens') / Math.max(1e-9, h.cspan);
      return { headline: { value: money(perMin), label: '/min', tone: failTone }, sub: { value: rateFmt(outTok), label: 'tok/s out' }, bar: null, tone: failTone };
    }
    case 'exact-cache':
    case 'semantic-cache': {
      const hit = (h.dc('hit') + h.dc('FALSE hit (wrong answer)')) / Math.max(1e-9, h.dc('hit') + h.dc('miss') + h.dc('FALSE hit (wrong answer)') + h.dc('bypass (follow-up)'));
      const fh = h.dc('FALSE hit (wrong answer)') / Math.max(1e-9, h.dc('hit') + h.dc('FALSE hit (wrong answer)'));
      const t = tone(fh > 0.05, fh > 0.02);
      return { headline: { value: pct(hit), label: 'hit', tone: t }, sub: { value: pct(fh), label: 'wrong hits' }, bar: null, tone: t };
    }
    case 'prompt-cache':
      return { headline: { value: `${rateFmt(h.rate)}/s`, label: 'marked', tone: 'ok' }, sub: { value: '', label: 'prefix reuse at LLM' }, bar: null, tone: idle ? 'idle' : 'ok' };
    case 'input-guard': {
      const keys = ['injection', 'jailbreak', 'pii', 'toxic', 'offtopic'];
      const caught = keys.reduce((a, k) => a + h.dc(`${k}: caught`), 0);
      const fp = keys.reduce((a, k) => a + h.dc(`${k}: false positive`), 0);
      const missed = keys.reduce((a, k) => a + h.dc(`${k}: MISSED`), 0);
      const visits = h.rate * h.cspan;
      const t = tone(missed > 0 && h.system.attacksLanded > 0, fp / Math.max(1, visits) > 0.03);
      return { headline: { value: pct((caught + fp) / Math.max(1, visits)), label: 'blocked', tone: t }, sub: { value: String(Math.round(missed)), label: 'attacks missed' }, bar: null, tone: t };
    }
    case 'output-guard': {
      const caught = h.dc('hallucination caught');
      const fp = h.dc('grounding false positive');
      return { headline: { value: String(Math.round(caught)), label: 'caught', tone: failTone }, sub: { value: String(Math.round(fp)), label: 'false flags' }, bar: null, tone: failTone };
    }
    case 'context-mgr': {
      const lost = h.dc('context lost');
      const trimmed = h.dc('tokens trimmed') / Math.max(1e-9, h.cspan);
      return { headline: { value: rateFmt(trimmed), label: 'tok/s trimmed', tone: 'ok' }, sub: { value: String(Math.round(lost)), label: 'context lost' }, bar: null, tone: tone(false, lost > 0) };
    }
    case 'retriever': {
      const miss = ratio('retrieval MISS', 'relevant chunk retrieved');
      const t = tone(miss > 0.1, miss > 0.04);
      return { headline: { value: pct(miss), label: 'miss', tone: t }, sub: { value: `${rateFmt(h.rate)}/s`, label: 'queries' }, bar: null, tone: t };
    }
    case 'reranker': {
      const drop = ratio('relevant chunk dropped', 'kept relevant');
      return { headline: { value: pct(drop), label: 'dropped', tone: tone(drop > 0.05, drop > 0.02) }, sub: { value: `${rateFmt(h.rate)}/s`, label: 'queries' }, bar: null, tone: tone(drop > 0.05, drop > 0.02) };
    }
    case 'query-rewrite':
      return { headline: { value: `${rateFmt(h.rate)}/s`, label: 'rewrites', tone: 'ok' }, sub: { value: '', label: '' }, bar: null, tone: idle ? 'idle' : 'ok' };
    case 'router': {
      const large = ratio('→ large', '→ small');
      const mis = h.dc('hard query misrouted');
      return { headline: { value: pct(large), label: '→ large', tone: 'ok' }, sub: { value: String(Math.round(mis)), label: 'misrouted' }, bar: null, tone: tone(false, mis > 0) };
    }
    case 'retry': {
      const st = h.ctx.state.get(n.id) as { openUntil: number } | undefined;
      const open = st ? h.system.t < st.openUntil : false;
      const retries = h.dc('retries') / Math.max(1e-9, h.cspan);
      return { headline: { value: open ? 'OPEN' : 'closed', label: 'breaker', tone: open ? 'bad' : 'ok' }, sub: { value: rateFmt(retries), label: 'retries/s' }, bar: null, tone: open ? 'warn' : idle ? 'idle' : 'ok' };
    }
    case 'rate-limit': {
      const shed = ratio('rejected 429', 'admitted');
      const t = tone(shed > 0.1, shed > 0.01);
      return { headline: { value: pct(shed), label: 'shed', tone: t }, sub: { value: `${rateFmt(h.rate)}/s`, label: 'in' }, bar: Math.min(1, h.rate / Math.max(1e-9, Number(n.params.rate))), tone: t };
    }
    case 'agent': {
      const calls = h.dc('LLM calls') / Math.max(1, h.rate * h.cspan);
      const failed = h.dc('task failed') / Math.max(1, h.rate * h.cspan);
      const t = tone(failed > 0.25, failed > 0.1);
      return { headline: { value: calls.toFixed(1), label: 'calls/task', tone: 'ok' }, sub: { value: pct(failed), label: 'tasks failed' }, bar: null, tone: t };
    }
    default:
      return { headline: { value: `${rateFmt(h.rate)}/s`, label: 'in', tone: failTone }, sub: { value: pct(h.failing), label: 'failing' }, bar: null, tone: failTone };
  }
}
