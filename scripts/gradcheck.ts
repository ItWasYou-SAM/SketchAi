// Finite-difference gradient check for the Model Lab network + a pre/post-LN profile.
import { analyze, ARCH_PRESETS } from '../src/lab/analytic';
import { TinyNet, type ExpConfig } from '../src/lab/nn';
import { Rng } from '../src/engine/rng';

const base: ExpConfig = { depth: 3, width: 8, batch: 4, steps: 0, lr: 1e-3, warmup: 1, norm: 'layernorm', placement: 'pre', act: 'gelu', seed: 1 };
let worst = 0;
for (const norm of ['layernorm', 'rmsnorm', 'none'] as const)
  for (const placement of ['pre', 'post', 'sandwich', 'deepnorm'] as const)
    for (const act of ['gelu', 'relu', 'swiglu'] as const) {
      const net = new TinyNet({ ...base, norm, placement, act });
      // promote to float64-ish check: use moderately sized eps
      const r = new Rng(5);
      const X = Float32Array.from({ length: 4 * 8 }, () => r.normal());
      const Y = Float32Array.from({ length: 4 * 8 }, () => r.normal());
      net.forwardBackward(X, Y);
      const checks: [number, number][] = [];
      for (const p of net.params.slice(0, 6)) {
        const analytic = Float32Array.from(p.g);
        for (const i of [0, Math.floor(p.w.length / 2)]) {
          const o = p.w[i];
          const eps = act === "relu" ? 1e-3 : 3e-3;
          p.w[i] = o + eps;
          const lp = net.forwardBackward(X, Y);
          p.w[i] = o - eps;
          const lm = net.forwardBackward(X, Y);
          p.w[i] = o;
          const num = (lp - lm) / (2 * eps);
          checks.push([analytic[i], num]);
        }
      }
      const err = Math.max(...checks.map(([a, n]) => Math.abs(a - n) / Math.max(1e-3, Math.abs(a) + Math.abs(n))));
      worst = Math.max(worst, err);
      if (err > 0.05) console.log('FAIL', norm, placement, act, err.toFixed(3), checks.slice(0, 4));
    }
console.log('worst relative grad error:', worst.toFixed(4));

for (const placement of ['pre', 'post'] as const) {
  const net = new TinyNet({ ...base, depth: 12, width: 32, batch: 16, placement });
  const rep = net.initReport();
  console.log(placement, 'grad norms first→last:', rep.gradNorms.map((g) => g.toFixed(3)).join(' '));
}

for (const p of ARCH_PRESETS) {
  const a = analyze(p.cfg);
  console.log(p.name.padEnd(14), 'total', (a.total / 1e9).toFixed(3) + 'B', 'active', (a.active / 1e9).toFixed(3) + 'B', ' published', p.published);
}
