'use client';
import type { ReactNode } from 'react';
import { GPUS } from '../../engine/catalog';
import { ProvBadge } from '../Inspector';

export function Field({ label, children, prov, help }: { label: string; children: ReactNode; prov?: 'formula' | 'doc' | 'estimate'; help?: string }) {
  return (
    <label className="param" title={help}>
      <div className="param-top">
        <span className="param-label">{label}</span>
        <ProvBadge p={prov} />
      </div>
      {children}
    </label>
  );
}

export function NumInput({ value, onChange, min = 0, step }: { value: number; onChange: (v: number) => void; min?: number; step?: number }) {
  return <input type="number" value={value} min={min} step={step} onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))} />;
}

export function GpuSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {GPUS.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name} · {g.bwTBs} TB/s · {g.tflops16} TFLOP/s
        </option>
      ))}
    </select>
  );
}

export interface KpiDelta {
  text: string;
  tone: 'better' | 'worse' | 'same' | 'neutral';
  /** The baseline's value, already formatted. */
  base: string;
}

export function Kpi({ label, value, sub, prov, tone, delta }: { label: string; value: string; sub?: string; prov?: 'formula' | 'doc' | 'estimate'; tone?: 'bad' | 'warn'; delta?: KpiDelta }) {
  return (
    <div className={`kpi ${tone ? `tone-${tone}` : ''}`}>
      <div className="kpi-label">
        {label} <ProvBadge p={prov} />
      </div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {delta && (
        <div className={`kpi-delta d-${delta.tone}`}>
          <b>{delta.text}</b>
          <span> vs {delta.base}</span>
          {(delta.tone === 'better' || delta.tone === 'worse') && <em>{delta.tone}</em>}
        </div>
      )}
    </div>
  );
}

export interface FlowStep {
  label: string;
  sub?: string;
  kind?: 'io' | 'attn' | 'ffn' | 'norm' | 'audio' | 'think';
  /** Repeat marker shown beside the step, e.g. "× 32". */
  times?: string;
}

/** A model drawn as a top-to-bottom flow of stages. */
export function Flow({ steps, title }: { steps: FlowStep[]; title: string }) {
  const H = 46;
  const height = steps.length * H + 8;
  return (
    <svg viewBox={`0 0 320 ${height}`} className="block-diagram lab-flow" role="img" aria-label={`${title}: ${steps.map((s) => s.label).join(' → ')}`}>
      {steps.map((s, i) => {
        const y = 4 + i * H;
        return (
          <g key={i} className={`bd-box bd-${s.kind === 'audio' ? 'attn' : s.kind === 'think' ? 'norm' : s.kind ?? 'ffn'} ${s.kind === 'io' ? 'flow-io' : ''}`}>
            {i > 0 && <path d={`M150,${y - 12} V${y}`} className="bd-wire" />}
            <rect x={40} y={y} width={220} height={32} rx={8} />
            <text x={150} y={y + (s.sub ? 14 : 21)} textAnchor="middle">
              {s.label}
            </text>
            {s.sub && (
              <text x={150} y={y + 27} textAnchor="middle" className="flow-sub">
                {s.sub}
              </text>
            )}
            {s.times && (
              <text x={268} y={y + 21} className="flow-times">
                {s.times}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
