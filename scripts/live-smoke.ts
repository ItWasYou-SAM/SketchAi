// Headless check of the streaming engine: healthy load, then overload, then recovery.
import { LiveSim } from '../src/engine/live';
import { TEMPLATES, materialize } from '../src/engine/templates';

const tpl = process.argv[2] ?? 'selfhost';
const m = materialize(TEMPLATES.find((t) => t.id === tpl)!);
const design = { nodes: m.nodes.map((n) => ({ id: n.id, type: n.type, params: { ...n.params }, label: n.label })), edges: m.edges };
const sim = new LiveSim(design, 42);
const src = design.nodes.find((n) => n.type === 'traffic')!;
const phases: [number, number][] = [[Number(src.params.rps), 30], [Number(src.params.rps) * 3.5, 40], [Number(src.params.rps), 40]];
const t0 = performance.now();
for (const [rps, secs] of phases) {
  src.params.rps = rps;
  sim.setDesign(design);
  for (let i = 0; i < secs * 10; i++) {
    sim.tick(0.1);
    if (i % 50 === 49) {
      const s = sim.snapshot();
      sim.sample(s);
      const ns = Object.entries(s.nodes).map(([id, n]) => `${id}:${n.headline.value}${n.headline.label}`).join(' ');
      console.log(`t=${s.system.t.toFixed(0).padStart(4)} load=${rps.toFixed(0).padStart(4)} goodput=${s.system.goodput.toFixed(1).padStart(6)} p99=${(s.system.p99 / 1000).toFixed(2).padStart(6)}s fail=${(s.system.failing * 100).toFixed(1).padStart(5)}% $/h=${s.system.spendPerHr.toFixed(1).padStart(7)} acc=${(s.system.accuracy * 100).toFixed(0)}% bn=${s.bottleneck?.nodeId ?? '-'} | ${ns}`);
    }
  }
}
console.log('wall ms', (performance.now() - t0).toFixed(0));
