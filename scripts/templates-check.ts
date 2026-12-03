// Templates: composites must run like the same graph inline, nest, swap variants, migrate and round-trip.
// `npx tsx scripts/templates-check.ts`
import { registerComposite, type SavedComponent } from '../src/engine/composite';
import { STAGES } from '../src/engine/curriculum';
import { readinessOf } from '../src/engine/readiness';
import { REGISTRY } from '../src/engine/registry';
import { simulate, type Design } from '../src/engine/simulate';
import { buildStageGraph, packageComponent, toRunnable } from '../src/engine/stageDesign';

let failed = 0;
export function check(name: string, cond: boolean, detail = '') {
  console.log(`${cond ? '✓' : '✗'} ${name}${!cond && detail ? `  — ${detail}` : ''}`);
  if (!cond) failed++;
}
const defaults = (type: string) => ({ ...(REGISTRY[type]?.defaults ?? {}) });
const node = (id: string, type: string, params = {}) => ({ id, type, params: { ...defaults(type), ...params } });
const edge = (s: string, t: string, h?: string) => ({ id: `e-${s}-${t}`, source: s, target: t, sourceHandle: h ?? REGISTRY[s]?.outputs[0]?.id });
const design = (nodes: ReturnType<typeof node>[], edges: [string, string, string?][]): Design => ({
  nodes,
  edges: edges.map(([s, t, h]) => ({ ...edge(s, t, h), sourceHandle: h ?? REGISTRY[nodes.find((n) => n.id === s)!.type].outputs[0]?.id })),
});
const sig = (d: Design) => {
  const r = simulate(d, 42);
  return { r, key: JSON.stringify({ counts: r.counts, p99: r.latency.p99.toFixed(3), c: r.costPer1k.toFixed(6), q: r.quality, fixed: r.fixedMonthlyCost.toFixed(2) }) };
};
let uid = 0;
/** Package a design whose source is `in` and terminator is `stage-out` as a composite. */
export function pack(d: Design, name = 'part'): SavedComponent {
  const entry = d.edges.find((e) => e.source === 'in')!.target;
  const sc: SavedComponent = {
    id: `t${++uid}`,
    name,
    stageId: '',
    category: 'Saved',
    glyph: '★',
    createdAt: uid,
    nodes: d.nodes.filter((n) => n.id !== 'in').map((n) => ({ ...n, x: 0, y: 0 })),
    edges: d.edges.filter((e) => e.source !== 'in'),
    entry,
    metrics: [],
  };
  registerComposite(sc);
  return sc;
}

// ---------------------------------------------------------------- Task 1: fidelity
{
  const stage = STAGES.find((s) => s.id === 'retrieval')!;
  const inline = toRunnable(buildStageGraph(stage, stage.reference.nodes, stage.reference.edges, () => undefined));
  const sc = packageComponent(stage, inline, {}, 'ret', []);
  sc.id = 'fid-ret';
  registerComposite(sc);
  const traffic = inline.nodes.find((n) => n.id === 'in')!;
  const embedded: Design = { nodes: [traffic, node('c', `my:${sc.id}`), node('out', 'stage-out')], edges: [edge('in', 'c'), edge('c', 'out')] };
  const a = sig(inline);
  const b = sig(embedded);
  check('embedded equals inline (retrieval reference)', a.key === b.key, `${a.key}\n  vs ${b.key}`);
}
{
  const t = { rps: 5, knowledgeShare: 0 };
  const inline = design([node('in', 'traffic', t), node('llm', 'self-llm'), node('resp', 'response')], [['in', 'llm'], ['llm', 'resp']]);
  const sc = pack(design([node('in', 'traffic', t), node('llm', 'self-llm'), node('out', 'stage-out')], [['in', 'llm'], ['llm', 'out']]));
  const embedded = design([node('in', 'traffic', t), node('c', `my:${sc.id}`), node('resp', 'response')], [['in', 'c'], ['c', 'resp']]);
  const a = sig(inline);
  const b = sig(embedded);
  check('self-hosted fixed cost counted when nested', b.r.fixedMonthlyCost > 0 && a.key === b.key, `${a.key}\n  vs ${b.key}`);
  check('nested self-hosted cost shows on the composite node', (b.r.nodeStats['c']?.costShare ?? 0) > 0.5, JSON.stringify(b.r.nodeStats['c']?.costShare));
}
{
  const sc = pack(design([node('in', 'traffic'), node('ch', 'chunker')], [['in', 'ch']]));
  const d = design([node('in', 'traffic'), node('c', `my:${sc.id}`), node('llm', 'api-llm'), node('resp', 'response')], [['in', 'c'], ['c', 'llm'], ['llm', 'resp']]);
  const r = simulate(d, 42);
  check('dangling inner output errors like inline', Object.keys(r.errorsByReason).some((k) => k.startsWith('no path from')), JSON.stringify(r.errorsByReason));
}
{
  const sc = pack(design([node('in', 'traffic'), node('rt', 'retry'), node('out', 'stage-out')], [['in', 'rt'], ['rt', 'out']]));
  const inner = pack(design([node('in', 'traffic'), node('c', `my:${sc.id}`), node('out', 'stage-out')], [['in', 'c'], ['c', 'out']]));
  const rd = readinessOf({ nodes: [{ type: `my:${inner.id}` }] });
  check('readiness sees parts nested two deep', rd.pillars.some((p) => p.have.includes('Fallbacks & retries')));
}

const extra = (globalThis as { __templateChecks?: () => void }).__templateChecks;
extra?.();
console.log(failed ? `\n${failed} TEMPLATE CHECK(S) FAILED` : '\nALL TEMPLATE CHECKS PASS');
process.exit(failed ? 1 : 0);
