import { benchNorms, TinyNet, type ExpConfig } from './nn';

export type WorkerIn = { kind: 'run'; runs: { id: string; cfg: ExpConfig }[] } | { kind: 'bench' };
export type WorkerOut =
  | { kind: 'init'; id: string; gradNorms: number[]; actRms: number[] }
  | { kind: 'progress'; id: string; losses: number[]; diverged: boolean; done: boolean; msPerStep: number }
  | { kind: 'bench'; result: Record<string, number> }
  | { kind: 'finished' };

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.kind === 'bench') {
    (self as unknown as Worker).postMessage({ kind: 'bench', result: benchNorms() } satisfies WorkerOut);
    return;
  }
  for (const { id, cfg } of msg.runs) {
    const probe = new TinyNet(cfg);
    const init = probe.initReport();
    post({ kind: 'init', id, gradNorms: init.gradNorms, actRms: init.actRms });
    const net = new TinyNet(cfg);
    const losses: number[] = [];
    let diverged = false;
    const t0 = performance.now();
    for (let s = 0; s < cfg.steps; s++) {
      const r = net.step();
      losses.push(Math.min(r.loss, 1e6));
      if (r.diverged) {
        diverged = true;
        break;
      }
      if (s % 4 === 3) post({ kind: 'progress', id, losses: [...losses], diverged, done: false, msPerStep: (performance.now() - t0) / losses.length });
    }
    post({ kind: 'progress', id, losses, diverged, done: true, msPerStep: (performance.now() - t0) / Math.max(1, losses.length) });
  }
  post({ kind: 'finished' });
};

function post(m: WorkerOut) {
  (self as unknown as Worker).postMessage(m);
}
