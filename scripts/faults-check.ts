// Fault injection: slow models, failing retrieval, retries, timeouts and failing open.
// `npx tsx scripts/faults-check.ts`
import { registerComposite, type SavedComponent } from '../src/engine/composite';
import { REGISTRY } from '../src/engine/registry';
import { simulate } from '../src/engine/simulate';
import { enforceCallTimeout } from '../src/engine/step';
import type { RunResult } from '../src/engine/types';

let failed = 0;
function check(name: string, cond: boolean, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  — ${detail}`}`);
  if (!cond) failed++;
}

type P = Record<string, number | string | boolean>;
const node = (id: string, type: string, params: P = {}) => ({ id, type, params: { ...REGISTRY[type].defaults, ...params } });
const edge = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}-${target}`, source, target, sourceHandle });

/** traffic → [Retry →] Retriever → [Retry →] LLM */
function run(o: { llm?: P; ret?: P; retRetry?: P; llmRetry?: P }): RunResult {
  const nodes = [node('src', 'traffic', { knowledgeShare: 60, requests: 3000 }), node('ret', 'retriever', o.ret), node('llm', 'api-llm', { errorRate: 0, ...o.llm })];
  const edges = [];
  if (o.retRetry) {
    nodes.push(node('rt1', 'retry', o.retRetry));
    edges.push(edge('src', 'rt1'), edge('rt1', 'ret', 'primary'));
  } else edges.push(edge('src', 'ret'));
  if (o.llmRetry) {
    nodes.push(node('rt2', 'retry', o.llmRetry));
    edges.push(edge('ret', 'rt2'), edge('rt2', 'llm', 'primary'));
  } else edges.push(edge('ret', 'llm'));
  return simulate({ nodes, edges });
}
const errors = (r: RunResult) => r.counts.error + r.counts.timeout;
const c = (r: RunResult, id: string, k: string) => r.nodeStats[id]?.counters[k] ?? 0;

const base = run({});
check('baseline has no errors', errors(base) === 0, JSON.stringify(base.errorsByReason));

const slow = run({ llm: { incident: 'slow' } });
check('LLM slowdown stretches the tail', slow.latency.p99 > base.latency.p99 * 2, `${slow.latency.p99} vs ${base.latency.p99}`);
check('LLM slowdown counts slow responses', c(slow, 'llm', 'slow responses') > 0);
check('LLM slowdown alone does not error the calls', !Object.keys(slow.errorsByReason).some((k) => k.includes('overloaded')));

const slowT = run({ llm: { incident: 'slow' }, llmRetry: { callTimeoutS: 20 } });
check('per-call timeout turns slow calls into retries', c(slowT, 'llm', 'call timed out') > 0 && c(slowT, 'rt2', 'retries') > 0, JSON.stringify(slowT.nodeStats.rt2?.counters));

const flaky = run({ ret: { faultRate: 10 } });
check('vector DB errors fail requests without a Retry node', (flaky.errorsByReason['vector DB 503 unavailable'] ?? 0) > 200, JSON.stringify(flaky.errorsByReason));

const flakyR = run({ ret: { faultRate: 10 }, retRetry: {} });
check('a Retry node recovers transient vector DB errors', errors(flakyR) < 10 && c(flakyR, 'rt1', 'retries') > 200, JSON.stringify(flakyR.errorsByReason));
check('retries add latency', flakyR.latency.mean > base.latency.mean, `${flakyR.latency.mean} vs ${base.latency.mean}`);

const down = run({ ret: { faultIncident: 'outage' }, retRetry: {} });
check('vector DB outage trips the breaker', c(down, 'rt1', 'breaker tripped') > 0);
check('open breaker with no fallback fails fast with a clear reason', (down.errorsByReason['circuit breaker open — no fallback wired'] ?? 0) > 0, JSON.stringify(down.errorsByReason));

const open = run({ ret: { faultIncident: 'outage', faultOnFail: 'degrade' }, retRetry: {} });
check('failing open keeps every request served', errors(open) === 0, JSON.stringify(open.errorsByReason));
check('failing open costs answer quality', open.quality.accuracy < base.quality.accuracy - 0.02, `${open.quality.accuracy} vs ${base.quality.accuracy}`);

const openNoRetry = run({ ret: { faultRate: 20, faultOnFail: 'degrade' } });
check('failing open works without a Retry node', errors(openNoRetry) === 0 && c(openNoRetry, 'ret', 'failed open (no context)') > 0, JSON.stringify(openNoRetry.errorsByReason));

const stall = run({ ret: { faultIncident: 'slow' }, retRetry: { callTimeoutS: 0.5 }, llmRetry: {} });
check('a slow vector DB is retried under a tight timeout', c(stall, 'ret', 'call timed out') > 0 && c(stall, 'rt1', 'retries') > 0);
check('the LLM is not bound by the retrieval timeout', c(stall, 'llm', 'call timed out') === 0);

const embed = simulate({
  nodes: [node('src', 'traffic', { knowledgeShare: 60, requests: 1500 }), node('emb', 'embedder', { faultIncident: 'outage', faultOnFail: 'degrade' }), node('vi', 'vector-index'), node('llm', 'api-llm', { errorRate: 0 })],
  edges: [edge('src', 'emb'), edge('emb', 'vi'), edge('vi', 'llm')],
});
check('a failed-open embedder skips the index quietly', errors(embed) === 0 && !embed.warnings.some((w) => w.includes('no Embedder')), JSON.stringify(embed.warnings));

// a breaker judges only the calls it protects: an LLM outage must not trip the retrieval breaker
{
  const r = run({ ret: { faultRate: 5 }, llm: { incident: 'outage' }, retRetry: {}, llmRetry: {} });
  check('LLM outage trips the LLM breaker', c(r, 'rt2', 'breaker tripped') > 0, JSON.stringify(r.nodeStats.rt2?.counters));
  check('LLM outage does not trip the retrieval breaker', c(r, 'rt1', 'breaker tripped') === 0, JSON.stringify(r.nodeStats.rt1?.counters));
}

// ---- the same behaviour inside a composite part (saved components and templates run an inner loop)
function composite(id: string, o: { ret?: P; retry?: P }) {
  const inner = [node('rt', 'retry', o.retry), node('ret', 'retriever', o.ret), node('llm', 'api-llm', { errorRate: 0 })];
  const sc: SavedComponent = {
    id, name: id, type: `tpl:${id}`, stageId: 'x', category: 'Retrieval', glyph: '*', createdAt: 0, metrics: [], entry: 'rt',
    nodes: inner.map((n, i) => ({ ...n, x: i * 100, y: 0 })),
    edges: [edge('rt', 'ret', 'primary'), edge('ret', 'llm')],
  };
  const def = registerComposite(sc);
  return simulate({ nodes: [node('src', 'traffic', { knowledgeShare: 60, requests: 3000 }), { id: 'cmp', type: def.type, params: {} }], edges: [edge('src', 'cmp')] });
}

const cOpen = composite('c-open', { ret: { faultIncident: 'outage', faultOnFail: 'degrade' } });
check('composite: failing open still reaches the inner model', errors(cOpen) === 0, JSON.stringify(cOpen.errorsByReason));

const cDown = composite('c-down', { ret: { faultIncident: 'outage' } });
check('composite: open breaker with no fallback has a clear reason', (cDown.errorsByReason['circuit breaker open — no fallback wired'] ?? 0) > 0, JSON.stringify(cDown.errorsByReason));
check('composite: inner breaker trips show on the part', c(cDown, 'cmp', 'breaker tripped') > 0, JSON.stringify(cDown.nodeStats.cmp?.counters));

const cStall = composite('c-stall', { ret: { faultIncident: 'slow' }, retry: { callTimeoutS: 8 } });
check('composite: inner per-call timeout retries the slow call', c(cStall, 'cmp', 'call timed out') > 0 && c(cStall, 'cmp', 'retries') > 0, JSON.stringify(cStall.nodeStats.cmp?.counters));

// a composite is timed part by part, never as one call
{
  const req = { latencyMs: 30000, callTimeoutMs: 10000, trace: [] } as unknown as Parameters<typeof enforceCallTimeout>[0];
  const ctx = { stats: new Map() } as unknown as Parameters<typeof enforceCallTimeout>[1];
  const n = { id: 'x', type: 'x', params: {} };
  const asComposite = enforceCallTimeout(req, ctx, n, { composite: true } as never, 0, { kind: 'next' });
  const asCall = enforceCallTimeout(req, ctx, n, {} as never, 0, { kind: 'next' });
  check('composite: the whole part is not timed out as one call', asComposite.kind === 'next', JSON.stringify(asComposite));
  check('a plain call over the limit times out at the limit', asCall.kind === 'error' && req.latencyMs === 10000, `${JSON.stringify(asCall)} ${req.latencyMs}`);
}

console.log(failed ? `\n${failed} FAULT CHECK(S) FAILED` : '\nALL FAULT CHECKS PASS');
process.exit(failed ? 1 : 0);
