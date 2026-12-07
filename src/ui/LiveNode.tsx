'use client';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { REGISTRY } from '../engine/registry';
import { attachSide } from '../engine/attach';
import { ATTACH, isAttachEdge } from '../engine/ports';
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

const SIDE_POS = { left: Position.Left, top: Position.Top, bottom: Position.Bottom } as const;

/** Connection points on all four sides. A part with one output can send it from any side, and any side takes
 *  connections in (drag from a part to another: the line flows the way you drag). On a part with several labelled
 *  outputs those stay on the right and the other sides are inputs. */
function SideHandles({ outs, inputs }: { outs: { id: string }[]; inputs: boolean }) {
  if (outs.length === 1)
    return (
      <>
        {/* older saved lines name no input handle; this one, under the left point, is where they land */}
        {inputs && <Handle type="target" position={Position.Left} className="handle handle-legacy" isConnectableStart={false} />}
        {/* the right-hand point first: a line that names no output handle leaves from it */}
        <Handle id={outs[0].id} type="source" position={Position.Right} className="handle" />
        {(['left', 'top', 'bottom'] as const).map((s) => (
          <Handle key={s} id={s} type="source" position={SIDE_POS[s]} className="handle" />
        ))}
      </>
    );
  if (!inputs) return null;
  return (
    <>
      <Handle type="target" position={Position.Left} className="handle" />
      <Handle id="top" type="target" position={Position.Top} className="handle" />
      <Handle id="bottom" type="target" position={Position.Bottom} className="handle" />
      {outs.length === 0 && <Handle id="right" type="target" position={Position.Right} className="handle" />}
    </>
  );
}

/** A tool or prompt cache has one connection point, facing its host: on top when it hangs under an agent, at the
 *  bottom when it sits over a model. A part still chained from an older design keeps its chain points too. */
function AttachHandle({ id, type }: { id: string; type: string }) {
  const hostSide = useStore((s) => s.edges.find((e) => e.target === id && isAttachEdge(e))?.sourceHandle ?? attachSide(type));
  return <Handle id={ATTACH} type="target" position={hostSide === 'top' ? Position.Bottom : Position.Top} className="handle handle-attach" title="Plug into an agent or model" />;
}

function LiveNodeImpl({ id, data, selected }: NodeProps<FlowNode>) {
  const def = REGISTRY[data.type];
  const live = useStore((s) => s.snapshot?.nodes[id]);
  const bottleneck = useStore((s) => s.snapshot?.bottleneck?.nodeId === id ? s.snapshot.bottleneck : null);
  const swapType = useStore((s) => s.swapType);
  const siblings = useSiblings(REGISTRY[data.type]);
  const chained = useStore((s) => !!REGISTRY[data.type]?.attach && s.edges.some((e) => (e.source === id || e.target === id) && !isAttachEdge(e)));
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
    <div className={`lnode ${def.attach ? 'is-attached' : ''} ${def.category === 'Saved' ? 'is-saved' : ''} tone-${tone} ${selected ? 'selected' : ''} ${bottleneck ? 'is-bottleneck' : ''}`} style={hue}>
      {bottleneck && (
        <div className="bottleneck-tag">
          Bottleneck <span>{bottleneck.reason}</span>
        </div>
      )}
      {def.attach && <AttachHandle id={id} type={def.type} />}
      {(!def.attach || chained) && <SideHandles outs={outs} inputs={!!def.inputs} />}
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
      {outs.length > 1 &&
        outs.map((o, i) => (
          <Handle key={o.id} id={o.id} type="source" position={Position.Right} className="handle" style={{ top: `${((i + 1) / (outs.length + 1)) * 100}%` }}>
            {o.label && <span className="handle-label">{o.label}</span>}
          </Handle>
        ))}
    </div>
  );
}
export const LiveNode = memo(LiveNodeImpl);

