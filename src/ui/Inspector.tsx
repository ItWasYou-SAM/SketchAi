'use client';
import Link from 'next/link';
import type { Provenance } from '../engine/catalog';
import { REGISTRY } from '../engine/registry';
import { CATEGORY_COLOR, type ComponentDef, type ParamDef, type Params } from '../engine/types';
import { kindHue } from './kindColor';
import { X } from 'lucide-react';
import { IN_ID, OUT_ID } from '../engine/stageDesign';
import { parseVariantType as tplOf } from '../engine/templateModel';
import { editorHref } from '../templates';
import { useStore } from '../store';
import { TypeIcon } from './icons';
import { fmtMs, fmtNum, fmtUsd } from './format';

const PROV_LABEL: Record<Provenance, string> = {
  doc: 'documented',
  formula: 'exact formula',
  benchmark: 'published benchmark',
  estimate: 'estimate',
};

export function ProvBadge({ p }: { p?: Provenance }) {
  if (!p) return null;
  return (
    <span className={`prov prov-${p}`} title={`Source type: ${PROV_LABEL[p]}`}>
      {PROV_LABEL[p]}
    </span>
  );
}

function ParamField({ def, value, onChange }: { def: ParamDef; value: Params[string]; onChange: (v: Params[string]) => void }) {
  if (def.kind === 'group') return <div className="param-group">{def.label}</div>;
  return (
    <label className="param">
      <div className="param-top">
        <span className="param-label">{def.label}</span>
        <ProvBadge p={def.prov} />
      </div>
      {def.kind === 'select' && (
        <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {def.kind === 'toggle' && (
        <button type="button" className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
          <span />
          {value ? 'On' : 'Off'}
        </button>
      )}
      {def.kind === 'number' && <NumberField def={def} value={Number(value)} onChange={onChange} />}
      {def.help && <div className="param-help">{def.help}</div>}
    </label>
  );
}

function NumberField({ def, value, onChange }: { def: Extract<ParamDef, { kind: 'number' }>; value: number; onChange: (v: number) => void }) {
  const toSlider = (v: number) => (def.log ? Math.log(Math.max(v, def.min || 1e-6) / Math.max(def.min, 1e-6)) / Math.log(def.max / Math.max(def.min, 1e-6)) : (v - def.min) / (def.max - def.min));
  const fromSlider = (f: number) => {
    const raw = def.log ? Math.max(def.min, 1e-6) * Math.pow(def.max / Math.max(def.min, 1e-6), f) : def.min + f * (def.max - def.min);
    const snapped = Math.round(raw / def.step) * def.step;
    return +Math.min(def.max, Math.max(def.min, snapped)).toPrecision(6);
  };
  return (
    <div className="num-field">
      <input type="range" min={0} max={1000} value={Math.round(toSlider(value) * 1000)} onChange={(e) => onChange(fromSlider(Number(e.target.value) / 1000))} />
      <input
        type="number"
        value={value}
        step={def.step}
        min={def.min}
        max={def.max}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!Number.isNaN(v)) onChange(Math.min(def.max, Math.max(def.min, v)));
        }}
      />
      {def.unit && <span className="unit">{def.unit}</span>}
    </div>
  );
}

export function ComponentDoc({ def }: { def: ComponentDef }) {
  return (
    <div className="doc">
      <p className="doc-blurb">{def.blurb}</p>
      <h5>How it is simulated</h5>
      <p>{def.model}</p>
      {def.failureModes.length > 0 && (
        <>
          <h5>Where it fails</h5>
          <ul>
            {def.failureModes.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      )}
      {def.sources.length > 0 && (
        <>
          <h5>Grounded in</h5>
          <ul className="sources">
            {def.sources.map((s) => (
              <li key={s.label}>
                <ProvBadge p={s.kind} />{' '}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.label}
                  </a>
                ) : (
                  s.label
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function Inspector() {
  const selected = useStore((s) => s.selected);
  const node = useStore((s) => s.nodes.find((n) => n.id === s.selected));
  const updateParams = useStore((s) => s.updateParams);
  const setLabel = useStore((s) => s.setLabel);
  const remove = useStore((s) => s.remove);
  const stat = useStore((s) => (s.selected ? s.result?.nodeStats[s.selected] : undefined));
  const select = useStore((s) => s.select);
  const live = useStore((s) => (s.selected ? s.snapshot?.nodes[s.selected] : undefined));
  const mode = useStore((s) => s.mode);

  if (selected?.startsWith('lib:')) {
    const def = REGISTRY[selected.slice(4)];
    if (!def) return null;
    return (
      <aside className="float sketch-card inspector">
        <Header def={def} title={def.name} onClose={() => select(null)} />
        <ComponentDoc def={def} />
        <p className="muted">Drag it from the palette onto the paper to use it.</p>
      </aside>
    );
  }
  if (!node) return null;
  const def = REGISTRY[node.data.type];
  if (!def) return null;
  const locked = mode === 'stage' && (node.id === IN_ID || node.id === OUT_ID);
  return (
    <aside className="float sketch-card inspector">
      <Header def={def} title={node.data.label ?? def.name} onClose={() => select(null)} />
      <input className="label-input" placeholder="Custom label" value={node.data.label ?? ''} onChange={(e) => setLabel(node.id, e.target.value)} />
      {live && (
        <div className="node-live">
          <div>
            <b className={`t-${live.headline.tone}`}>{live.headline.value}</b>
            <span>{live.headline.label}</span>
          </div>
          <div>
            <b>{live.rate >= 10 ? live.rate.toFixed(0) : live.rate.toFixed(1)}/s</b>
            <span>in</span>
          </div>
          <div>
            <b>{live.rate > 0 ? fmtMs(live.p99) : '—'}</b>
            <span>p99 here</span>
          </div>
          <div>
            <b>{live.sub.value || '—'}</b>
            <span>{live.sub.label}</span>
          </div>
        </div>
      )}
      {stat && stat.visits > 0 && (
        <div className="node-run">
          <h5>From the full report</h5>
          <div className="kv">
            <span>Requests</span>
            <b>{stat.visits.toLocaleString()}</b>
            <span>Avg latency added</span>
            <b>{fmtMs(stat.avgMs)}</b>
            <span>Cost (run)</span>
            <b>{fmtUsd(stat.costUsd)}</b>
            {Object.entries(stat.counters).map(([k, v]) => (
              <Frag key={k} k={k} v={fmtNum(v)} />
            ))}
            {Object.entries(stat.info)
              .filter(([k]) => !k.startsWith('_'))
              .map(([k, v]) => (
                <Frag key={k} k={k} v={typeof v === 'number' ? fmtNum(v) : v} />
              ))}
          </div>
        </div>
      )}
      {locked ? (
        <div className="locked-note">
          {node.id === IN_ID ? 'This stage’s traffic scenario is fixed so everyone is measured against the same load.' : 'Everything between the stage input and this marker becomes your saved component.'}
          {node.id === IN_ID && (
            <div className="kv">
              {Object.entries(node.data.params)
                .filter(([k]) => ['rps', 'turns', 'knowledgeShare', 'hardShare', 'injection', 'pii', 'pattern', 'outageModel'].includes(k))
                .map(([k, v]) => (
                  <Frag key={k} k={k} v={String(v)} />
                ))}
            </div>
          )}
        </div>
      ) : (
        <div className="params">
          {def.params.map((p) => (
            <ParamField key={p.key} def={p} value={node.data.params[p.key]} onChange={(v) => updateParams(node.id, { [p.key]: v })} />
          ))}
          {def.stageId && <p className="muted small">Saved components are frozen. To change one, rebuild it in its stage and save a new version.</p>}
          {tplOf(def.type) && (
            <p className="muted small">
              Your template. Swap its variant on the node, or{' '}
              <Link href={editorHref(tplOf(def.type)!.tid, tplOf(def.type)!.vid)}>open this variant</Link> to change it — every design using it updates.
            </p>
          )}
        </div>
      )}
      <details className="doc-details" open={def.params.length === 0}>
        <summary>How it is simulated · where it fails · sources</summary>
        <ComponentDoc def={def} />
      </details>
      {!locked && (
        <button className="btn btn-danger" onClick={() => remove(node.id)}>
          Remove from design
        </button>
      )}
    </aside>
  );
}

function Frag({ k, v }: { k: string; v: string }) {
  return (
    <>
      <span>{k}</span>
      <b>{v}</b>
    </>
  );
}

function Header({ def, title, onClose }: { def: ComponentDef; title: string; onClose: () => void }) {
  return (
    <div className="insp-head" style={{ ['--c' as string]: CATEGORY_COLOR[def.category], ['--h' as string]: kindHue(def.type, def.category) }}>
      <span className="insp-glyph">
        <TypeIcon type={def.type} stageId={def.stageId} size={20} />
      </span>
      <div>
        <div className="insp-title">{title}</div>
        <div className="insp-cat">{def.category === 'Saved' ? 'Your component' : def.category}</div>
      </div>
      <button className="icon-btn" onClick={onClose} aria-label="Close inspector">
        <X size={18} />
      </button>
    </div>
  );
}
