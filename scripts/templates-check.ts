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

// ---------------------------------------------------------------- Task 2: template model
{
  const M = await import('../src/engine/templateModel');
  const { FAMILIES } = await import('../src/engine/registry');
  type T = import('../src/engine/templateModel').Template;
  type V = import('../src/engine/templateModel').TemplateVariant;
  const sn = (id: string, type: string, params = {}, x = 0) => ({ id, type, params: { ...defaults(type), ...params }, x, y: 0 });
  const se = (s: string, t: string, h?: string) => ({ id: `e-${s}-${t}`, source: s, target: t, sourceHandle: h ?? null });
  const variant = (id: string, nodes: V['nodes'], edges: V['edges']): V => ({ id, name: id, nodes, edges, metrics: [], updatedAt: 0 });
  const tpl = (id: string, kind: T['kind'], variants: V[], name = id): T => ({ id, name, kind, category: 'Saved', glyph: '★', createdAt: 0, updatedAt: 0, defaultVariant: variants[0].id, variants });
  const comp = (id: string, inner: V['nodes'], chain: string[]) =>
    variant(id, [sn('in', 'traffic'), ...inner, sn('out', 'stage-out')], ['in', ...chain, 'out'].slice(0, -1).map((s, i) => se(s, ['in', ...chain, 'out'][i + 1])));

  check('variant type round-trip', JSON.stringify(M.parseVariantType(M.variantType('a', 'b'))) === '{"tid":"a","vid":"b"}' && M.parseVariantType('my:x') === null);
  check('blank component has In and Out', JSON.stringify(M.blankVariant('component', 'v').nodes.map((n) => n.id)) === '["in","out"]');
  check('blank variants come pre-wired so + inserts in between', M.blankVariant('component', 'v').edges.some((e) => e.source === 'in' && e.target === 'out') && M.blankVariant('system', 'v').edges.some((e) => e.source === 'in' && e.target === 'resp'));

  const retA = comp('hybrid', [sn('ch', 'chunker')], ['ch']);
  const retT = tpl('ret', 'component', [retA]);
  const sc = M.toSaved(retT, retA);
  check('toSaved: entry is first part, In dropped', sc.entry === 'ch' && !sc.nodes.some((n) => n.id === 'in') && sc.type === 'tpl:ret:hybrid' && sc.family === 'tpl:ret');
  let msg = '';
  try {
    M.toSaved(retT, variant('x', [sn('in', 'traffic'), sn('out', 'stage-out')], []));
  } catch (e) {
    msg = (e as Error).message;
  }
  check('no entry gives a clear message', msg === 'Connect In to your first part.', msg);

  // system template: traffic → api-llm → response, embedded after traffic in a design
  const sysV = variant('main', [sn('in', 'traffic'), sn('llm', 'api-llm'), sn('resp', 'response')], [se('in', 'llm'), se('llm', 'resp')]);
  const sysT = tpl('sys', 'system', [sysV]);
  // nesting: A (llm) inside B inside C
  const aT = tpl('A', 'component', [comp('v1', [sn('llm', 'api-llm')], ['llm'])]);
  const bT = tpl('B', 'component', [comp('v1', [sn('a', 'tpl:A:v1')], ['a'])]);
  const cT = tpl('C', 'component', [comp('v1', [sn('b', 'tpl:B:v1')], ['b'])]);
  const all = [cT, sysT, bT, retT, aT]; // shuffled on purpose: registration must order dependencies
  const reg = M.registerAll(all);
  check('registerAll shuffled order registers all', reg.broken.length === 0 && !!REGISTRY['tpl:C:v1'] && !!REGISTRY['tpl:A:v1'], JSON.stringify(reg));
  const run = (type: string) => simulate(design([node('in', 'traffic'), node('t', type), node('resp', 'response')], [['in', 't'], ['t', 'resp']]), 42);
  check('system template runs embedded', run('tpl:sys:main').counts.ok > 0);
  const rc = run('tpl:C:v1');
  const ri = simulate(design([node('in', 'traffic'), node('llm', 'api-llm'), node('resp', 'response')], [['in', 'llm'], ['llm', 'resp']]), 42);
  check('nested A in B in C runs like inline', rc.counts.ok > 0 && JSON.stringify(rc.counts) === JSON.stringify(ri.counts) && JSON.stringify(rc.errorsByReason) === JSON.stringify(ri.errorsByReason), `${JSON.stringify(rc.counts)} vs ${JSON.stringify(ri.counts)}`);

  check('cycle direct', M.wouldCycle(all, 'A', comp('v2', [sn('x', 'tpl:A:v1')], ['x'])));
  check('cycle via B', M.wouldCycle(all, 'A', comp('v2', [sn('x', 'tpl:C:v1')], ['x'])));
  check('no cycle for unrelated', !M.wouldCycle(all, 'C', comp('v2', [sn('x', 'tpl:A:v1')], ['x'])));

  const retB = comp('bm25', [sn('bm', 'bm25')], ['bm']);
  retT.variants.push(retB);
  const twin = tpl('ret2', 'component', [comp('v1', [sn('ch', 'chunker')], ['ch'])], 'ret');
  M.registerAll([...all, twin]);
  check('variants share one family', REGISTRY['tpl:ret:hybrid'].family === REGISTRY['tpl:ret:bm25'].family && FAMILIES['tpl:ret']?.name === 'ret');
  check('same-name templates get distinct families', REGISTRY['tpl:ret2:v1'].family !== REGISTRY['tpl:ret:hybrid'].family);

  const orphan = tpl('O', 'component', [comp('v1', [sn('g', 'tpl:GONE:v1')], ['g'])]);
  const r2 = M.registerAll([...all, orphan]);
  let threw = false;
  let r3: ReturnType<typeof simulate> | null = null;
  try {
    r3 = run('tpl:O:v1');
  } catch {
    threw = true;
  }
  check('missing dependency is listed as broken and does not crash', r2.broken.includes('tpl:O:v1') && !threw && (r3?.counts.error ?? 0) > 0, JSON.stringify(r2));

  // saved numbers come from the seeded run, not the live rolling window
  const sysRun = simulate(design([node('in', 'traffic'), node('t', 'tpl:sys:main'), node('resp', 'response')], [['in', 't'], ['t', 'resp']]), 42);
  const ms = M.metricsOf(sysRun);
  const failing = ms.find((m) => m.label === 'failing');
  check('metricsOf: accuracy, p99, $/1k, failing from a report', ['accuracy', 'p99', '$/1k req', 'failing'].every((l) => ms.some((m) => m.label === l)) && failing?.value === `${(((sysRun.counts.error + sysRun.counts.timeout) / sysRun.requests) * 100).toFixed(1)}%`, JSON.stringify(ms));
  const retRun = simulate(toRunnable(buildStageGraph(STAGES[0], STAGES[0].reference.nodes, STAGES[0].reference.edges, () => undefined)), 42);
  check('metricsOf: retrieval components report miss rate, not accuracy', M.metricsOf(retRun).some((m) => m.label === 'retrieval miss') && !M.metricsOf(retRun).some((m) => m.label === 'accuracy'), JSON.stringify(M.metricsOf(retRun)));

  // legacy migration: retriever save + a RAG save that contains it
  const legacyRet: SavedComponent = { id: 'retrieval-1', name: 'My Retriever', stageId: 'retrieval', category: 'Retrieval', glyph: 'R', createdAt: 1, nodes: [{ id: 'ch', type: 'chunker', params: {}, x: 0, y: 0 }, { id: 'out', type: 'stage-out', params: {}, x: 0, y: 0 }], edges: [se('ch', 'out')], entry: 'ch', metrics: [] };
  const legacyRag: SavedComponent = { id: 'rag-1', name: 'My RAG', stageId: 'rag', category: 'Retrieval', glyph: 'G', createdAt: 2, nodes: [{ id: 'r', type: 'my:retrieval-1', params: {}, x: 0, y: 0 }, { id: 'llm', type: 'api-llm', params: {}, x: 0, y: 0 }, { id: 'out', type: 'stage-out', params: {}, x: 0, y: 0 }], edges: [se('r', 'llm'), se('llm', 'out')], entry: 'r', metrics: [] };
  const mig = M.migrateLegacy([legacyRag, legacyRet]);
  const ragT = mig.find((t) => t.origin === 'rag');
  const retTpl = mig.find((t) => t.origin === 'retrieval');
  check('migrate legacy: one template per stage, refs rewritten', mig.length === 2 && !!ragT && !!retTpl && ragT.variants[0].nodes.some((n) => n.type === `tpl:${retTpl.id}:retrieval-1`) && !ragT.variants[0].nodes.some((n) => n.type.startsWith('my:')));
  check('migrated variant has In wired to entry', !!retTpl && retTpl.variants[0].edges.some((e) => e.source === 'in' && e.target === 'ch'));
  const appended = M.appendStageVariant(mig, 'retrieval', 'My Retriever 2', { ...legacyRet, id: 'retrieval-2' });
  const appended2 = M.appendStageVariant([], 'retrieval', 'My Retriever', legacyRet);
  check('stage clear appends a variant, or creates the template', appended.find((t) => t.origin === 'retrieval')!.variants.length === 2 && appended2.length === 1);

  // export / import
  const json = M.exportTemplates(all, ['C']);
  const parsed = JSON.parse(json) as { version: number; templates: T[] };
  check('export includes referenced templates', parsed.version === 1 && ['A', 'B', 'C'].every((id) => parsed.templates.some((t) => t.id === id)) && !parsed.templates.some((t) => t.id === 'sys'));
  const fresh = M.importTemplates(json, []);
  const strip = (ts: T[]) => JSON.stringify(ts.map((t) => ({ ...t, id: 0, variants: t.variants.map((v) => ({ ...v, nodes: v.nodes.map((n) => ({ ...n, type: n.type.replace(/^tpl:[^:]+:/, 'tpl:') })) })) })));
  check('export → import round-trips', fresh.skipped.length === 0 && strip(fresh.added) === strip(parsed.templates), JSON.stringify(fresh.skipped));
  const clash = M.importTemplates(json, all);
  const newC = clash.added.find((t) => t.name === 'C')!;
  const newB = clash.added.find((t) => t.name === 'B')!;
  check('import id collision: fresh ids and remapped refs', clash.added.every((t) => !all.some((x) => x.id === t.id)) && newC.variants[0].nodes.some((n) => n.type === `tpl:${newB.id}:v1`));
  const bad = M.importTemplates(JSON.stringify({ version: 1, templates: [tpl('Z', 'component', [comp('v1', [sn('q', 'no-such-part')], ['q'])])] }), []);
  check('import skips unknown parts', bad.added.length === 0 && bad.skipped.length === 1, JSON.stringify(bad));
}

// ---------------------------------------------------------------- Task 3: store
{
  const { useTemplates } = await import('../src/templates');
  const S = () => useTemplates.getState();
  const t = S().create({ name: 'My Retriever', kind: 'component', category: 'Retrieval' });
  const v1 = t.variants[0];
  let err = '';
  try {
    S().saveVariant(t.id, v1.id, { nodes: v1.nodes, edges: [], metrics: [] });
  } catch (e) {
    err = (e as Error).message;
  }
  check('store: saving an unwired component explains why', err === 'Connect In to your first part.', err);
  const wired = { nodes: [...v1.nodes, { id: 'ch', type: 'chunker', params: {}, x: 300, y: 0 }], edges: [{ id: 'a', source: 'in', target: 'ch', sourceHandle: 'out' }, { id: 'b', source: 'ch', target: 'out', sourceHandle: 'out' }], metrics: [{ label: 'p99', value: '1 ms' }] };
  S().saveVariant(t.id, v1.id, wired);
  const v2 = S().addVariant(t.id, S().templates[0].variants[0], 'copy')!;
  check('store: variants register as engine types', !!REGISTRY[`tpl:${t.id}:${v1.id}`] && !!REGISTRY[`tpl:${t.id}:${v2.id}`]);
  err = '';
  try {
    S().saveVariant(t.id, v2.id, { ...wired, nodes: [...wired.nodes, { id: 'me', type: `tpl:${t.id}:${v1.id}`, params: {}, x: 0, y: 0 }] });
  } catch (e) {
    err = (e as Error).message;
  }
  check('store: refuses a template that contains itself', err === 'A template cannot contain itself.', err);
  S().removeVariant(t.id, v1.id);
  S().removeVariant(t.id, v2.id);
  const left = S().templates.find((x) => x.id === t.id)!;
  check('store: keeps the last variant and moves the default', left.variants.length === 1 && left.defaultVariant === v2.id);
  S().remove(t.id);
  check('store: delete unregisters', !REGISTRY[`tpl:${t.id}:${v2.id}`] && S().templates.length === 0);
}

console.log(failed ? `\n${failed} TEMPLATE CHECK(S) FAILED` : '\nALL TEMPLATE CHECKS PASS');
process.exit(failed ? 1 : 0);
