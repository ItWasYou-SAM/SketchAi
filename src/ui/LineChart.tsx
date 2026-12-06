'use client';
import { useRef, useState } from 'react';
import { VIZ } from './Charts';

// Categorical slots (dark steps) in fixed order — validated adjacent-pair order from the dataviz reference.
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

export interface Series {
  name: string;
  color: string;
  values: number[];
  note?: string;
}

export function LineChart({ series, xLabel, yLabel, log = false, height = 200, xMax, fmt = (v) => v.toPrecision(3) }: { series: Series[]; xLabel: string; yLabel: string; log?: boolean; height?: number; xMax?: number; fmt?: (v: number) => string }) {
  const W = 560;
  const H = height;
  const pad = { l: 52, r: 96, t: 10, b: 30 };
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values).filter((v) => isFinite(v) && (!log || v > 0));
  if (!all.length) return <div className="viz-empty">Run the experiment to see data</div>;
  const n = xMax ?? Math.max(...series.map((s) => s.values.length));
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (log) {
    lo = Math.pow(10, Math.floor(Math.log10(lo)));
    hi = Math.pow(10, Math.ceil(Math.log10(hi)));
  } else {
    lo = Math.min(0, lo);
    hi = hi * 1.08 || 1;
  }
  const tx = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const ty = (v: number) => {
    const f = log ? Math.log10(Math.max(v, lo) / lo) / Math.log10(hi / lo) : (v - lo) / (hi - lo);
    return H - pad.b - f * (H - pad.t - pad.b);
  };
  const ticks = log
    ? Array.from({ length: Math.round(Math.log10(hi / lo)) + 1 }, (_, i) => lo * Math.pow(10, i))
    : [lo, lo + (hi - lo) / 2, hi];
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1)))));
  };
  // direct labels at line ends, nudged apart
  const ends = series
    .filter((s) => s.values.length)
    .map((s) => ({ s, y: ty(s.values[s.values.length - 1]), x: tx(s.values.length - 1) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;

  return (
    <div className="viz" style={{ position: 'relative' }}>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
            {s.note && <em className="series-note"> {s.note}</em>}
          </span>
        ))}
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={ty(t)} y2={ty(t)} stroke={VIZ.grid} />
            <text x={pad.l - 6} y={ty(t) + 3} fill={VIZ.ink2} fontSize="10" textAnchor="end">
              {fmt(t)}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 6} fill={VIZ.ink2} fontSize="10">
          {xLabel} →
        </text>
        <text x={12} y={pad.t + 4} fill={VIZ.ink2} fontSize="10" transform={`rotate(-90 12 ${pad.t + 4})`} textAnchor="end">
          {yLabel}
        </text>
        {series.map((s) => (
          <path key={s.name} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${tx(i)},${ty(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {ends.map((e) => (
          <g key={e.s.name}>
            <circle cx={e.x} cy={ty(e.s.values[e.s.values.length - 1])} r={3} fill={e.s.color} />
            <text x={W - pad.r + 6} y={e.y + 3} fill={VIZ.ink} fontSize="10">
              {e.s.name.length > 15 ? e.s.name.slice(0, 14) + '…' : e.s.name}
            </text>
          </g>
        ))}
        {hover !== null && (
          <>
            <line x1={tx(hover)} x2={tx(hover)} y1={pad.t} y2={H - pad.b} stroke={VIZ.ink2} />
            {series.map((s) => (s.values[hover] !== undefined ? <circle key={s.name} cx={tx(hover)} cy={ty(s.values[hover])} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} /> : null))}
          </>
        )}
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: `${(tx(hover) / W) * 100}%`, top: 24, transform: tx(hover) / W > 0.55 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
          <span className="tip-t">
            {xLabel} {hover + 1}
          </span>
          {series.map((s) =>
            s.values[hover] !== undefined ? (
              <span key={s.name}>
                <i style={{ background: s.color }} />
                <b>{fmt(s.values[hover])}</b> {s.name}
              </span>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
