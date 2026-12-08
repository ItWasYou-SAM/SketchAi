import { REGISTRY } from '../engine/registry';
export const fmtMs = (x: number) => {
  if (!isFinite(x)) return '—';
  if (x >= 60000) return `${(x / 60000).toFixed(1)} min`;
  if (x >= 1000) return `${(x / 1000).toFixed(x >= 10000 ? 1 : 2)} s`;
  if (x >= 10) return `${x.toFixed(0)} ms`;
  return `${x.toFixed(1)} ms`;
};

export const fmtUsd = (x: number) => {
  if (x === 0) return '$0';
  if (x >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
  if (x >= 1e4) return `$${(x / 1e3).toFixed(1)}k`;
  if (x >= 100) return `$${x.toFixed(0)}`;
  if (x >= 1) return `$${x.toFixed(2)}`;
  if (x >= 0.01) return `$${x.toFixed(3)}`;
  return `$${x.toPrecision(2)}`;
};

export const fmtPct = (x: number, digits = 1) => `${(x * 100).toFixed(x > 0 && x < 0.001 ? 3 : x < 0.01 && x > 0 ? 2 : digits)}%`;

export const fmtNum = (x: number) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e4 ? `${(x / 1e3).toFixed(1)}k` : Number.isInteger(x) ? x.toLocaleString() : x.toFixed(2));

/** A part's display name: its own label, else its kind's name. */
export const partName = (n: { type: string; label?: string }) => n.label ?? REGISTRY[n.type]?.name ?? (n.type.startsWith('tpl:') ? 'Template' : n.type === 'stage-out' ? 'Out' : n.type);
