// A tiny, real neural network with hand-written backprop, used to *measure* how normalization
// choices change training dynamics. Residual MLP blocks (attention sublayers omitted for speed —
// the residual-stream / normalization mechanics under test are identical).
import { Rng } from '../engine/rng';

export type ExpNorm = 'layernorm' | 'rmsnorm' | 'none';
export type ExpPlacement = 'pre' | 'post' | 'sandwich' | 'deepnorm';
export type ExpAct = 'gelu' | 'relu' | 'swiglu';

export interface ExpConfig {
  depth: number;
  width: number;
  batch: number;
  steps: number;
  lr: number;
  warmup: number;
  norm: ExpNorm;
  placement: ExpPlacement;
  act: ExpAct;
  seed: number;
}

export interface StepReport {
  step: number;
  loss: number;
  diverged: boolean;
}
export interface InitReport {
  gradNorms: number[]; // per block, ‖∂L/∂W1‖ at initialization
  actRms: number[]; // residual stream RMS after each block
}

type Mat = Float32Array; // row-major

class Param {
  w: Mat;
  g: Mat;
  m: Mat;
  v: Mat;
  rows: number;
  cols: number;
  constructor(rows: number, cols: number, init: (i: number) => number) {
    this.rows = rows;
    this.cols = cols;
    const n = rows * cols;
    this.w = new Float32Array(n);
    for (let i = 0; i < n; i++) this.w[i] = init(i);
    this.g = new Float32Array(n);
    this.m = new Float32Array(n);
    this.v = new Float32Array(n);
  }
}

function matmul(A: Mat, B: number, n: number, W: Param): Mat {
  const m = W.cols;
  const Y = new Float32Array(B * m);
  const w = W.w;
  for (let b = 0; b < B; b++) {
    const ao = b * n;
    const yo = b * m;
    for (let k = 0; k < n; k++) {
      const a = A[ao + k];
      if (a === 0) continue;
      const wo = k * m;
      for (let j = 0; j < m; j++) Y[yo + j] += a * w[wo + j];
    }
  }
  return Y;
}
function matmulBack(A: Mat, dY: Mat, B: number, n: number, W: Param): Mat {
  const m = W.cols;
  const dA = new Float32Array(B * n);
  const w = W.w;
  const g = W.g;
  for (let b = 0; b < B; b++) {
    const ao = b * n;
    const yo = b * m;
    for (let k = 0; k < n; k++) {
      const wo = k * m;
      const a = A[ao + k];
      let s = 0;
      for (let j = 0; j < m; j++) {
        const dy = dY[yo + j];
        s += dy * w[wo + j];
        g[wo + j] += a * dy;
      }
      dA[ao + k] = s;
    }
  }
  return dA;
}

interface NormCache {
  xhat: Mat;
  inv: Float32Array;
}
function normFwd(kind: ExpNorm, X: Mat, B: number, d: number, gain: Param, cache: NormCache[]): Mat {
  if (kind === 'none') return X;
  const Y = new Float32Array(B * d);
  const xhat = new Float32Array(B * d);
  const inv = new Float32Array(B);
  for (let b = 0; b < B; b++) {
    const o = b * d;
    let mu = 0;
    if (kind === 'layernorm') {
      for (let i = 0; i < d; i++) mu += X[o + i];
      mu /= d;
    }
    let v = 0;
    for (let i = 0; i < d; i++) v += (X[o + i] - mu) ** 2;
    const iv = 1 / Math.sqrt(v / d + 1e-5);
    inv[b] = iv;
    for (let i = 0; i < d; i++) {
      xhat[o + i] = (X[o + i] - mu) * iv;
      Y[o + i] = xhat[o + i] * gain.w[i];
    }
  }
  cache.push({ xhat, inv });
  return Y;
}
function normBack(kind: ExpNorm, dY: Mat, B: number, d: number, gain: Param, c: NormCache | undefined): Mat {
  if (kind === 'none' || !c) return dY;
  const dX = new Float32Array(B * d);
  for (let b = 0; b < B; b++) {
    const o = b * d;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < d; i++) {
      const dxh = dY[o + i] * gain.w[i];
      gain.g[i] += dY[o + i] * c.xhat[o + i];
      s1 += dxh;
      s2 += dxh * c.xhat[o + i];
    }
    for (let i = 0; i < d; i++) {
      const dxh = dY[o + i] * gain.w[i];
      dX[o + i] = kind === 'layernorm' ? (c.inv[b] / d) * (d * dxh - s1 - c.xhat[o + i] * s2) : (c.inv[b] / d) * (d * dxh - c.xhat[o + i] * s2);
    }
  }
  return dX;
}

const gelu = (x: number) => 0.5 * x * (1 + Math.tanh(0.7978845608 * (x + 0.044715 * x * x * x)));
const geluD = (x: number) => {
  const t = Math.tanh(0.7978845608 * (x + 0.044715 * x * x * x));
  return 0.5 * (1 + t) + 0.5 * x * (1 - t * t) * 0.7978845608 * (1 + 3 * 0.044715 * x * x);
};
const silu = (x: number) => x / (1 + Math.exp(-x));
const siluD = (x: number) => {
  const s = 1 / (1 + Math.exp(-x));
  return s * (1 + x * (1 - s));
};

interface Block {
  n1: Param;
  n2: Param;
  W1: Param;
  W3?: Param;
  W2: Param;
}

export class TinyNet {
  blocks: Block[] = [];
  nf: Param;
  Wout: Param;
  hidden: number;
  alpha: number;
  params: Param[] = [];
  private teacher: { A: Float32Array; Bm: Float32Array };
  private rng: Rng;
  private t = 0;
  cfg: ExpConfig;
  constructor(cfg: ExpConfig) {
    this.cfg = cfg;
    const { width: d, depth: L, act } = cfg;
    this.rng = new Rng(cfg.seed);
    const r = this.rng;
    this.hidden = act === 'swiglu' ? Math.round((8 * d) / 3) : 4 * d;
    const H = this.hidden;
    // DeepNet (Wang et al. 2022): x ← LN(α·x + F(x)), α=(2L)^¼, F weights scaled by β=(8L)^-¼
    this.alpha = cfg.placement === 'deepnorm' ? Math.pow(2 * L, 0.25) : 1;
    const beta = cfg.placement === 'deepnorm' ? Math.pow(8 * L, -0.25) : 1;
    const gauss = (std: number) => () => r.normal(0, std);
    for (let l = 0; l < L; l++) {
      const b: Block = {
        n1: new Param(1, d, () => 1),
        n2: new Param(1, d, () => 1),
        W1: new Param(d, H, gauss(Math.sqrt(2 / d))),
        W2: new Param(H, d, gauss(beta * Math.sqrt(1 / H))),
      };
      if (act === 'swiglu') b.W3 = new Param(d, H, gauss(Math.sqrt(1 / d)));
      this.blocks.push(b);
      this.params.push(b.n1, b.n2, b.W1, b.W2, ...(b.W3 ? [b.W3] : []));
    }
    this.nf = new Param(1, d, () => 1);
    this.Wout = new Param(d, 8, gauss(Math.sqrt(1 / d)));
    this.params.push(this.nf, this.Wout);
    // fixed random teacher: y = tanh(x·A)·B
    const tr = new Rng(cfg.seed + 999);
    this.teacher = {
      A: Float32Array.from({ length: d * d }, () => tr.normal(0, Math.sqrt(2 / d))),
      Bm: Float32Array.from({ length: d * 8 }, () => tr.normal(0, Math.sqrt(1 / d))),
    };
  }

  private batch(): { X: Mat; Y: Mat } {
    const { width: d, batch: B } = this.cfg;
    const X = Float32Array.from({ length: B * d }, () => this.rng.normal());
    const Y = new Float32Array(B * 8);
    for (let b = 0; b < B; b++) {
      const h = new Float32Array(d);
      for (let k = 0; k < d; k++) {
        let s = 0;
        for (let i = 0; i < d; i++) s += X[b * d + i] * this.teacher.A[i * d + k];
        h[k] = Math.tanh(s);
      }
      for (let j = 0; j < 8; j++) {
        let s = 0;
        for (let k = 0; k < d; k++) s += h[k] * this.teacher.Bm[k * 8 + j];
        Y[b * 8 + j] = s;
      }
    }
    return { X, Y };
  }

  /** One forward+backward pass. Returns loss; grads accumulated in params. */
  forwardBackward(X: Mat, Yt: Mat, record?: InitReport): number {
    const { width: d, batch: B, norm, placement, act } = this.cfg;
    const H = this.hidden;
    for (const p of this.params) p.g.fill(0);
    type Cache = { xIn: Mat; nIn: Mat; h1: Mat; h3?: Mat; a: Mat; f: Mat; preN?: Mat; normC: NormCache[] };
    const caches: Cache[] = [];
    let x = X;
    for (const b of this.blocks) {
      const normC: NormCache[] = [];
      const xIn = x;
      const nIn = placement === 'pre' || placement === 'sandwich' ? normFwd(norm, x, B, d, b.n1, normC) : x;
      const h1 = matmul(nIn, B, d, b.W1);
      let a: Mat;
      let h3: Mat | undefined;
      if (act === 'swiglu') {
        h3 = matmul(nIn, B, d, b.W3!);
        a = new Float32Array(B * H);
        for (let i = 0; i < a.length; i++) a[i] = silu(h3[i]) * h1[i];
      } else {
        a = new Float32Array(B * H);
        for (let i = 0; i < a.length; i++) a[i] = act === 'gelu' ? gelu(h1[i]) : Math.max(0, h1[i]);
      }
      let f = matmul(a, B, H, b.W2);
      if (placement === 'sandwich') f = normFwd(norm, f, B, d, b.n2, normC);
      const sum = new Float32Array(B * d);
      for (let i = 0; i < sum.length; i++) sum[i] = this.alpha * xIn[i] + f[i];
      let preN: Mat | undefined;
      if (placement === 'post' || placement === 'deepnorm') {
        preN = sum;
        x = normFwd(norm, sum, B, d, b.n1, normC);
      } else x = sum;
      caches.push({ xIn, nIn, h1, h3, a, f, preN, normC });
      if (record) {
        let s = 0;
        for (let i = 0; i < x.length; i++) s += x[i] * x[i];
        record.actRms.push(Math.sqrt(s / x.length));
      }
    }
    const fc: NormCache[] = [];
    const xf = placement === 'pre' || placement === 'sandwich' ? normFwd(norm, x, B, d, this.nf, fc) : x;
    const out = matmul(xf, B, d, this.Wout);
    let loss = 0;
    const dOut = new Float32Array(out.length);
    for (let i = 0; i < out.length; i++) {
      const e = out[i] - Yt[i];
      loss += e * e;
      dOut[i] = (2 * e) / out.length;
    }
    loss /= out.length;

    let dx = matmulBack(xf, dOut, B, d, this.Wout);
    if (placement === 'pre' || placement === 'sandwich') dx = normBack(norm, dx, B, d, this.nf, fc[0]);
    for (let l = this.blocks.length - 1; l >= 0; l--) {
      const b = this.blocks[l];
      const c = caches[l];
      let dSum = dx;
      if (placement === 'post' || placement === 'deepnorm') dSum = normBack(norm, dx, B, d, b.n1, c.normC[c.normC.length - 1]);
      let df = dSum;
      if (placement === 'sandwich') df = normBack(norm, dSum, B, d, b.n2, c.normC[1]);
      const da = matmulBack(c.a, df, B, H, b.W2);
      let dnIn: Mat;
      if (act === 'swiglu') {
        const dh1 = new Float32Array(da.length);
        const dh3 = new Float32Array(da.length);
        for (let i = 0; i < da.length; i++) {
          dh1[i] = da[i] * silu(c.h3![i]);
          dh3[i] = da[i] * c.h1[i] * siluD(c.h3![i]);
        }
        dnIn = matmulBack(c.nIn, dh1, B, d, b.W1);
        const d3 = matmulBack(c.nIn, dh3, B, d, b.W3!);
        for (let i = 0; i < dnIn.length; i++) dnIn[i] += d3[i];
      } else {
        const dh = new Float32Array(da.length);
        for (let i = 0; i < da.length; i++) dh[i] = da[i] * (act === 'gelu' ? geluD(c.h1[i]) : c.h1[i] > 0 ? 1 : 0);
        dnIn = matmulBack(c.nIn, dh, B, d, b.W1);
      }
      const dxIn = placement === 'pre' || placement === 'sandwich' ? normBack(norm, dnIn, B, d, b.n1, c.normC[0]) : dnIn;
      const nx = new Float32Array(B * d);
      for (let i = 0; i < nx.length; i++) nx[i] = this.alpha * dSum[i] + dxIn[i];
      dx = nx;
      if (record) {
        let s = 0;
        for (const g of b.W1.g) s += g * g;
        record.gradNorms[l] = Math.sqrt(s);
      }
    }
    return loss;
  }

  step(): StepReport {
    const { X, Y } = this.batch();
    const loss = this.forwardBackward(X, Y);
    this.t++;
    const { lr, warmup } = this.cfg;
    const eta = lr * Math.min(1, this.t / Math.max(1, warmup));
    const b1 = 0.9;
    const b2 = 0.999;
    for (const p of this.params) {
      for (let i = 0; i < p.w.length; i++) {
        const g = p.g[i];
        p.m[i] = b1 * p.m[i] + (1 - b1) * g;
        p.v[i] = b2 * p.v[i] + (1 - b2) * g * g;
        const mh = p.m[i] / (1 - Math.pow(b1, this.t));
        const vh = p.v[i] / (1 - Math.pow(b2, this.t));
        p.w[i] -= (eta * mh) / (Math.sqrt(vh) + 1e-8);
      }
    }
    return { step: this.t, loss, diverged: !isFinite(loss) || loss > 1e4 };
  }

  initReport(): InitReport {
    const { X, Y } = this.batch();
    const rep: InitReport = { gradNorms: new Array(this.blocks.length).fill(0), actRms: [] };
    this.forwardBackward(X, Y, rep);
    return rep;
  }
}

/** Real micro-benchmark of normalization forward cost in this browser. */
export function benchNorms(d = 512, B = 64, iters = 300): Record<ExpNorm, number> {
  const r = new Rng(3);
  const X = Float32Array.from({ length: B * d }, () => r.normal());
  const g = new Param(1, d, () => 1);
  const out: Record<ExpNorm, number> = { layernorm: 0, rmsnorm: 0, none: 0 };
  for (const k of ['layernorm', 'rmsnorm'] as ExpNorm[]) {
    for (let i = 0; i < 30; i++) normFwd(k, X, B, d, g, []); // warm-up JIT
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) normFwd(k, X, B, d, g, []);
    out[k] = ((performance.now() - t0) / iters) * 1000; // µs per call
  }
  return out;
}
