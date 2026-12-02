// Headless sanity run of every template: `npx tsx scripts/smoke.ts`
import { simulate } from '../src/engine/simulate';
import { TEMPLATES, materialize } from '../src/engine/templates';

for (const t of TEMPLATES) {
  const m = materialize(t);
  const t0 = performance.now();
  const r = simulate({ nodes: m.nodes.map((n) => ({ id: n.id, type: n.type, params: n.params, label: n.label })), edges: m.edges });
  const f = (x: number) => (x >= 1000 ? (x / 1000).toFixed(2) + 's' : x.toFixed(0) + 'ms');
  console.log(`\n=== ${t.name}  (${(performance.now() - t0).toFixed(0)} ms)`);
  console.log(`  counts ${JSON.stringify(r.counts)}  window ${r.windowS.toFixed(0)}s  rps ${r.offeredRps.toFixed(2)}`);
  console.log(`  latency p50 ${f(r.latency.p50)} p95 ${f(r.latency.p95)} p99 ${f(r.latency.p99)} | ttft p50 ${f(r.ttft.p50)} p95 ${f(r.ttft.p95)}`);
  console.log(`  $/1k ${r.costPer1k.toFixed(3)}  monthly $${r.monthlyCost.toFixed(0)}  cacheHit ${(r.cacheHitRate * 100).toFixed(1)}%`);
  console.log(`  quality ${JSON.stringify(Object.fromEntries(Object.entries(r.quality).map(([k, v]) => [k, v === null ? null : +(v * 100).toFixed(1)])))}`);
  console.log(`  safety ${JSON.stringify({ ...r.safety, falseRefusalRate: +(r.safety.falseRefusalRate * 100).toFixed(2) })}`);
  console.log(`  errors ${JSON.stringify(r.errorsByReason)}`);
  for (const [id, s] of Object.entries(r.nodeStats)) {
    const info = Object.entries(s.info).filter(([k]) => !k.startsWith('_'));
    console.log(`   · ${id.padEnd(9)} avg ${f(s.avgMs).padStart(7)} cost ${(s.costShare * 100).toFixed(0).padStart(3)}%  ${JSON.stringify(s.counters).slice(0, 160)} ${info.length ? JSON.stringify(Object.fromEntries(info)) : ''}`);
  }
  for (const i of r.insights) console.log(`  [${i.severity}] ${i.title}`);
  for (const w of r.warnings) console.log(`  ! ${w}`);
}
