'use client';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { REGISTRY } from '../engine/registry';
import { useStore, type FlowNode } from '../store';
import { fmtMs } from './format';
import { TypeIcon } from './icons';
import { kindHue } from './kindColor';
import { useSiblings } from './Library';

export function Sparkline({ values, color, w = 92, h = 26, base }: { values: number[]; color: string; w?: number; h?: number; base?: string }) {
  const floor = h - 1.5;
  if (values.length < 2)
    return (
      <svg width={w} height={h} className="spark">
        {base && <line x1={0} y1={floor} x2={w} y2={floor} stroke={base} strokeWidth={1} />}
      </svg>
    );
  const max = Math.max(1e-9, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - (v / max) * (h - 4)}`).join(' ');
  return (
    <svg width={w} height={h} className="spark">
      {base && <line x1={0} y1={floor} x2={w} y2={floor} stroke={base} strokeWidth={1} />}
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const TONE_LABEL: Record<string, string> = { ok: 'healthy', warn: 'under strain', bad: 'failing', idle: 'idle' };

/** Three window dots in the title bar; with a tone, the first one shows the part's health. */
function WindowDots({ tone }: { tone?: string }) {
  return (
    <span className="win-dots" title={tone ? TONE_LABEL[tone] : undefined}>
      <i className={tone ? `status-dot dot-${tone}` : ''} />
      <i />
      <i />
    </span>
  );
}

function LiveNodeImpl({ id, data, selected }: NodeProps<FlowNode>) {
  const def = REGISTRY[data.type];
  const live = useStore((s) => s.snapshot?.nodes[id]);
  const bottleneck = useStore((s) => s.snapshot?.bottleneck?.nodeId === id ? s.snapshot.bottleneck : null);
  const swapType = useStore((s) => s.swapType);
  const siblings = useSiblings(REGISTRY[data.type]);
  if (!def) return null;
  const hue = { ['--h' as string]: kindHue(def.type, def.category) };
  const outs = def.outputs;
  const tone = live?.tone ?? 'idle';
  if (def.sidecar)
    return (
      <div className={`lnode sidecar ${selected ? 'selected' : ''}`} style={hue}>
        <div className="lnode-head">
          <WindowDots />
          <div className="lnode-name">{data.label ?? def.name}</div>
          <span className="lnode-glyph" aria-hidden="true">
            <TypeIcon type={def.type} size={18} />
          </span>
        </div>
        <div className="sidecar-tags">
          {(def.ready ?? []).map((t) => (
            <span key={t}>✓ {t}</span>
          ))}
          {!def.ready?.length && <span className="muted">sidecar</span>}
        </div>
      </div>
    );
  return (
    <div className={`lnode ${def.category === 'Saved' ? 'is-saved' : ''} tone-${tone} ${selected ? 'selected' : ''} ${bottleneck ? 'is-bottleneck' : ''}`} style={hue}>
      {bottleneck && (
        <div className="bottleneck-tag">
          Bottleneck <span>{bottleneck.reason}</span>
        </div>
      )}
      {def.inputs && <Handle type="target" position={Position.Left} className="handle" />}
      <div className="lnode-head">
        <WindowDots tone={tone} />
        <div className="lnode-name">{data.label ?? def.name}</div>
        <span className="lnode-glyph" aria-hidden="true">
          <TypeIcon type={def.type} stageId={def.stageId} size={18} />
        </span>
      </div>
      {siblings.length > 1 ? (
        <label className="variant nodrag" title="Swap to another variant — connections are kept">
          <span aria-hidden="true">⇄</span>
          <select className="nodrag" value={data.type} onChange={(e) => swapType(id, e.target.value)} aria-label={`Variant of ${def.name}`}>
            {siblings.map((c) => (
              <option key={c.type} value={c.type}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="lnode-sub">{def.subtitle?.(data.params)}</div>
      <div className="lnode-body">
        <div className="lnode-metrics">
          <div className="lnode-big">
            <b className={`t-${live?.headline.tone ?? 'idle'}`}>{live?.headline.value ?? '—'}</b> <span>{live?.headline.label ?? ''}</span>
          </div>
          <div className="lnode-line">
            <span>
              <b>{live && live.rate > 0 ? fmtMs(live.p99) : '—'}</b> p99
            </span>
            {live?.sub.label && (
              <span>
                <b>{live.sub.value}</b> {live.sub.label}
              </span>
            )}
          </div>
        </div>
        <Sparkline values={live?.spark ?? []} w={72} h={24} base="var(--k-line)" color={tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--k-ink)'} />
      </div>
      <div className="lnode-bar">{live?.bar !== null && live?.bar !== undefined && <span style={{ width: `${Math.min(100, live.bar * 100)}%` }} />}</div>
      {outs.map((o, i) => (
        <Handle key={o.id} id={o.id} type="source" position={Position.Right} className="handle" style={outs.length > 1 ? { top: `${((i + 1) / (outs.length + 1)) * 100}%` } : undefined}>
          {o.label && outs.length > 1 && <span className="handle-label">{o.label}</span>}
        </Handle>
      ))}
    </div>
  );
}
export const LiveNode = memo(LiveNodeImpl);

