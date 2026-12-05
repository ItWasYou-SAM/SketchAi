'use client';
import { useRef, useState, type ReactNode } from 'react';
import { fmtMs } from './format';

// Dark-surface palette from the dataviz reference instance (validated steps).
export const VIZ = {
  s1: '#257de0', // blue (light-surface step)
  s2: '#f47230', // orange
  good: '#0aac23',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
  // theme colours, so charts follow light and dark
  grid: 'var(--faint)',
  ink2: 'var(--ink-2)',
  ink: 'var(--ink)',
};

function Tooltip({ xPct, y, children }: { xPct: number; y: number; children: ReactNode }) {
  const flip = xPct > 60;
  return (
    <div className="viz-tip" style={{ left: `${xPct}%`, top: y, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ latency histogram (log x)
export function LatencyHistogram({ hist, marks }: { hist: { bucket: number; count: number }[]; marks: { label: string; v: number }[] }) {
  const W = 520;
  const H = 188;
  const pad = { l: 36, r: 10, t: 40, b: 24 };
  const [hover, setHover] = useState<number | null>(null);
  if (!hist.length) return <div className="viz-empty">No successful requests</div>;
  const lo = hist[0].bucket;
  const ratio = hist.length > 1 ? hist[1].bucket / hist[0].bucket : 2;
  const hi = hist[hist.length - 1].bucket * ratio;
  const max = Math.max(...hist.map((h) => h.count));
  const x = (v: number) => pad.l + (Math.log(v / lo) / Math.log(hi / lo)) * (W - pad.l - pad.r);
  const y = (c: number) => H - pad.b - (c / max) * (H - pad.t - pad.b);
  const bw = (W - pad.l - pad.r) / hist.length;
  const ticks: number[] = [];
  for (let p = Math.floor(Math.log10(lo)); p <= Math.ceil(Math.log10(hi)); p++) for (const m of [1, 3]) {
    const v = m * Math.pow(10, p);
    if (v >= lo && v <= hi) ticks.push(v);
  }
  return (
    <div className="viz" style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onPointerLeave={() => setHover(null)}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke={VIZ.grid} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={pad.t} y2={H - pad.b} stroke={VIZ.grid} strokeDasharray="2 3" />
            <text x={x(t)} y={H - 8} fill={VIZ.ink2} fontSize="10" textAnchor="middle">
              {fmtMs(t)}
            </text>
          </g>
        ))}
        {hist.map((h, i) => {
          const top = y(h.count);
          const hgt = H - pad.b - top;
          return (
            <g key={i} onPointerEnter={() => setHover(i)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              {h.count > 0 && <path d={roundTop(pad.l + i * bw + 1, top, Math.max(1, bw - 2), hgt, Math.min(3, bw / 2 - 1))} fill={VIZ.s1} opacity={hover === null || hover === i ? 1 : 0.55} />}
            </g>
          );
        })}
        {marks.map((m, i) => (
          <g key={m.label}>
            <line x1={x(Math.max(lo, m.v))} x2={x(Math.max(lo, m.v))} y1={pad.t - 38 + i * 11} y2={H - pad.b} stroke={VIZ.ink} strokeWidth={1} strokeDasharray="3 2" opacity={0.7} />
            <text x={x(Math.max(lo, m.v)) + 3} y={pad.t - 30 + i * 11} fill={VIZ.ink} fontSize="10" textAnchor="start">
              {m.label} {fmtMs(m.v)}
            </text>
          </g>
        ))}
      </svg>
      {hover !== null && (
        <Tooltip xPct={(x(hist[hover].bucket) / W) * 100} y={20}>
          <b>{hist[hover].count.toLocaleString()} requests</b>
          <span>
            {fmtMs(hist[hover].bucket)} – {fmtMs(hist[hover].bucket * ratio)}
          </span>
        </Tooltip>
      )}
    </div>
  );
}

function roundTop(x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, h, w / 2));
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

// ------------------------------------------------------------------ latency over time (two lines, one axis)
export function TimelineChart({ data, windowS }: { data: { t: number; p50: number; p95: number; errors: number; n: number }[]; windowS: number }) {
  const W = 520;
  const H = 150;
  const pad = { l: 44, r: 12, t: 12, b: 22 };
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.p95)) * 1.1;
  const x = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const line = (k: 'p50' | 'p95') => data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d[k])}`).join(' ');
  const yt = [0, max / 2, max];
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const maxErr = Math.max(1, ...data.map((d) => d.errors));
  const EH = 46;
  return (
    <div className="viz" style={{ position: 'relative' }}>
      <div className="legend">
        <span>
          <i style={{ background: VIZ.s1 }} /> p50 latency
        </span>
        <span>
          <i style={{ background: VIZ.s2 }} /> p95 latency
        </span>
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {yt.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={VIZ.grid} />
            <text x={pad.l - 6} y={y(t) + 3} fill={VIZ.ink2} fontSize="10" textAnchor="end">
              {fmtMs(t)}
            </text>
          </g>
        ))}
        <path d={line('p50')} fill="none" stroke={VIZ.s1} strokeWidth={2} />
        <path d={line('p95')} fill="none" stroke={VIZ.s2} strokeWidth={2} />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke={VIZ.ink2} />
            <circle cx={x(hover)} cy={y(data[hover].p50)} r={4} fill={VIZ.s1} stroke="var(--card)" strokeWidth={2} />
            <circle cx={x(hover)} cy={y(data[hover].p95)} r={4} fill={VIZ.s2} stroke="var(--card)" strokeWidth={2} />
          </>
        )}
        <text x={pad.l} y={H - 6} fill={VIZ.ink2} fontSize="10">
          0 s
        </text>
        <text x={W - pad.r} y={H - 6} fill={VIZ.ink2} fontSize="10" textAnchor="end">
          {windowS.toFixed(0)} s (simulated time)
        </text>
      </svg>
      <div className="viz-sub">Failed requests per interval</div>
      <svg viewBox={`0 0 ${W} ${EH}`} width="100%">
        <line x1={pad.l} x2={W - pad.r} y1={EH - 2} y2={EH - 2} stroke={VIZ.grid} />
        {data.map((d, i) => {
          const bw = (W - pad.l - pad.r) / data.length;
          const h = (d.errors / maxErr) * (EH - 8);
          return d.errors > 0 ? <path key={i} d={roundTop(pad.l + i * bw + 1, EH - 2 - h, bw - 2, h, 2)} fill={VIZ.critical} opacity={hover === null || hover === i ? 1 : 0.5} /> : null;
        })}
        <text x={pad.l - 6} y={10} fill={VIZ.ink2} fontSize="10" textAnchor="end">
          {maxErr}
        </text>
      </svg>
      {hover !== null && (
        <Tooltip xPct={(x(hover) / W) * 100} y={30}>
          <span className="tip-t">t = {data[hover].t.toFixed(0)} s</span>
          <span>
            <i style={{ background: VIZ.s1 }} /> p50 <b>{fmtMs(data[hover].p50)}</b>
          </span>
          <span>
            <i style={{ background: VIZ.s2 }} /> p95 <b>{fmtMs(data[hover].p95)}</b>
          </span>
          <span>
            {data[hover].errors} failed of {data[hover].n}
          </span>
        </Tooltip>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ horizontal bars (single hue)
export function HBars({ rows, format }: { rows: { label: string; value: number; sub?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1e-12, ...rows.map((r) => r.value));
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.label} className="hbar-row" title={`${r.label}: ${format(r.value)}${r.sub ? ' · ' + r.sub : ''}`}>
          <span className="hbar-label">{r.label}</span>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <span className="hbar-val">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ outcome stacked bar (status colors + labels)
export function OutcomeBar({ segments }: { segments: { label: string; value: number; color: string; icon: string }[] }) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  return (
    <div>
      <div className="stack">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <div key={s.label} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} title={`${s.label}: ${s.value.toLocaleString()} (${((s.value / total) * 100).toFixed(1)}%)`} />
          ))}
      </div>
      <div className="legend wrap">
        {segments.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} />
            {s.icon} {s.label} <b>{((s.value / total) * 100).toFixed(1)}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}
