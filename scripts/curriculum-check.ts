// Proves every stage is passable with its reference build (saved components chained stage to stage),
// and that the naive starter fails — so the targets actually teach something.
import { registerComposite, type SavedComponent } from '../src/engine/composite';
import { STAGES, evaluate } from '../src/engine/curriculum';
import { simulate } from '../src/engine/simulate';
import { buildStageGraph, packageComponent, toRunnable } from '../src/engine/stageDesign';

const saved = new Map<string, SavedComponent>();
// Ablations: removing these parts from the reference build must make the named target fail.
const LESSONS: Record<string, { drop: string[]; fails: string; why: string }[]> = {
  rag: [{ drop: ['kg', 'gq', 'cs', 'ws'], fails: 'acc', why: 'multi-hop / global / fresh questions need graph + web' }],
  harness: [
    { drop: ['sb'], fails: 'breach', why: 'a code interpreter without a sandbox turns hijacks into breaches' },
    { drop: ['ag', 'mcp', 'code', 'sb', 'du'], fails: 'acc', why: 'tasks need an agent with tools' },
  ],
};
let ok = true;
for (const stage of STAGES) {
  const naive = toRunnable(buildStageGraph(stage, stage.starter, stage.starterEdges, (id) => saved.get(id)));
  const ref = toRunnable(buildStageGraph(stage, stage.reference.nodes, stage.reference.edges, (id) => saved.get(id)));
  const show = (label: string, d: typeof ref) => {
    const r = simulate(d, 42);
    const ev = evaluate(stage, r);
    console.log(`  ${label.padEnd(9)} ${ev.map((e) => `${e.pass ? '✓' : '✗'} ${e.target.label} ${e.target.fmt(e.value)} (${e.target.op} ${e.target.fmt(e.target.value)})`).join(' | ')}`);
    return { r, ev };
  };
  console.log(`\n${stage.n}. ${stage.title}`);
  let n: ReturnType<typeof show> | null = null;
  try {
    n = show('starter', naive);
  } catch (e) {
    console.log('  starter   (cannot run)', (e as Error).message);
  }
  const { ev } = show('reference', ref);
  for (const l of LESSONS[stage.id] ?? []) {
    const nodes = stage.reference.nodes.filter((n) => !l.drop.includes(n.id));
    // reconnect the chain around removed parts
    const order = stage.reference.nodes.map((n) => n.id);
    const kept = order.filter((id) => !l.drop.includes(id));
    const edges = stage.reference.edges.filter(([a, b]) => !l.drop.includes(a) && !l.drop.includes(b));
    for (let i = 0; i + 1 < kept.length; i++) if (!edges.some(([a]) => a === kept[i])) edges.push([kept[i], kept[i + 1], kept[i] === 'ig' ? 'pass' : undefined]);
    const d = toRunnable(buildStageGraph(stage, nodes, edges, (id) => saved.get(id)));
    const e = evaluate(stage, simulate(d, 42)).find((x) => x.target.id === l.fails)!;
    const okLesson = !e.pass;
    if (!okLesson) ok = false;
    console.log(`  lesson ${okLesson ? '✓' : '✗'} without ${l.drop.join('+')}: ${e.target.label} ${e.target.fmt(e.value)} — ${l.why}`);
  }
  if (!ev.every((e) => e.pass)) ok = false;
  if (n && n.ev.every((e) => e.pass)) console.log('  ⚠ starter already passes — targets too loose');
  const sc = packageComponent(stage, ref, {}, stage.save.name, ev.map((e) => ({ label: e.target.label, value: e.target.fmt(e.value) })));
  registerComposite(sc);
  saved.set(stage.id, sc);
  for (const v of stage.referenceVariants ?? []) {
    const nodes = stage.reference.nodes.map((n) => (n.id === v.patch.node ? { ...n, params: { ...n.params, ...v.patch.params } } : n));
    const d = toRunnable(buildStageGraph(stage, nodes, stage.reference.edges, (id) => saved.get(id)));
    const r = simulate(d, 42);
    console.log(`  variant ${v.key}: ${evaluate(stage, r).map((e) => `${e.pass ? '✓' : '✗'} ${e.target.label} ${e.target.fmt(e.value)}`).join(' | ')}`);
    const vc = packageComponent(stage, d, {}, v.name, []);
    vc.id += '-' + v.key;
    registerComposite(vc);
    saved.set(v.key, vc);
  }
}
console.log(ok ? '\nALL STAGES PASSABLE' : '\nSOME REFERENCE BUILDS FAIL');
process.exit(ok ? 0 : 1);
