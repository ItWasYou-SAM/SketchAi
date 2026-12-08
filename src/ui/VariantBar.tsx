'use client';
import { ChevronDown, ChevronUp, Copy, FilePlus, Pencil, RotateCcw, Save, Star, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { simulate } from '../engine/simulate';
import { metricsOf, variantType } from '../engine/templateModel';
import { canvasToVariant, liveMetrics, toDesign, useStore } from '../store';
import { editorHref, useTemplates } from '../templates';

/** Right-hand panel in template mode: the template's variants, and save / add / rename / delete. */
export function VariantBar() {
  const editing = useStore((s) => s.editing);
  const loadVariant = useStore((s) => s.loadVariant);
  const t = useTemplates((s) => s.templates.find((x) => x.id === editing?.tid));
  const drafts = useTemplates((s) => s.drafts);
  const live = useStore((s) => s.snapshot);
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!editing || !t) return null;
  const v = t.variants.find((x) => x.id === editing.vid);
  if (!v) return null;
  const T = useTemplates.getState();
  const dirty = (vid: string) => !!drafts[variantType(t.id, vid)];
  const go = (vid: string) => router.replace(editorHref(t.id, vid));
  const flash = (m: string) => {
    setNote(m);
    window.setTimeout(() => setNote(null), 2400);
  };

  /** Numbers saved with a variant come from the seeded report — the live window may still hold an earlier design. */
  const measure = () => {
    const { nodes, edges, seed } = useStore.getState();
    try {
      return metricsOf(simulate(toDesign(nodes, edges), seed));
    } catch {
      return [];
    }
  };
  const save = () => {
    const { nodes, edges } = useStore.getState();
    try {
      T.saveVariant(t.id, v.id, { ...canvasToVariant(nodes, edges), metrics: measure() });
      flash(`Saved “${v.name}”.`);
    } catch (e) {
      useStore.setState({ error: (e as Error).message });
    }
  };
  const addVariant = (copy: boolean) => {
    const { nodes, edges } = useStore.getState();
    const from = copy ? { ...v, ...canvasToVariant(nodes, edges), metrics: measure() } : undefined;
    const nv = T.addVariant(t.id, from, copy ? `${v.name} copy` : undefined);
    if (nv) go(nv.id);
  };
  const remove = () => {
    const rest = t.variants.filter((x) => x.id !== v.id);
    T.removeVariant(t.id, v.id);
    setConfirmDelete(false);
    go(rest.find((x) => x.id === t.defaultVariant)?.id ?? rest[0].id);
  };

  return (
    <aside className={`float sketch-card stage-panel variant-bar ${collapsed ? 'collapsed' : ''}`} aria-label="Template variants">
      <div className="sp-head">
        <Link href="/templates" className="sp-badge" title="Back to all templates">
          {t.kind === 'system' ? 'System template' : 'Component template'}
        </Link>
        <button className="icon-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand variants' : 'Collapse variants'}>
          {collapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>
      <h2 className="sp-title">{t.name}</h2>
      {!collapsed && (
        <>
          <h3 className="sp-h">Variants</h3>
          <ul className="vb-list">
            {t.variants.map((x) => (
              <li key={x.id} className={x.id === v.id ? 'on' : ''}>
                {renaming === x.id ? (
                  <input
                    className="vb-rename"
                    autoFocus
                    defaultValue={x.name}
                    maxLength={40}
                    aria-label="Variant name"
                    onBlur={(e) => {
                      if (e.target.value.trim()) T.renameVariant(t.id, x.id, e.target.value.trim());
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <button className="vb-pick" onClick={() => x.id !== v.id && go(x.id)} aria-current={x.id === v.id ? 'true' : undefined}>
                    <span className="vb-name">
                      {x.name}
                      {dirty(x.id) && <i className="vb-dirty" title="Unsaved changes" aria-label="unsaved changes" />}
                    </span>
                    <span className="vb-metrics">{x.metrics.length ? x.metrics.map((m) => `${m.label} ${m.value}`).join(' · ') : 'not saved yet'}</span>
                  </button>
                )}
                {t.defaultVariant === x.id ? (
                  <span className="vb-default" title="Used when you drop this template onto a canvas">
                    <Star size={14} aria-hidden="true" /> default
                  </span>
                ) : (
                  <button className="icon-btn" onClick={() => T.setDefault(t.id, x.id)} aria-label={`Make ${x.name} the default variant`} title="Make default">
                    <Star size={15} />
                  </button>
                )}
                <button className="icon-btn" onClick={() => setRenaming(x.id)} aria-label={`Rename ${x.name}`} title="Rename">
                  <Pencil size={15} />
                </button>
              </li>
            ))}
          </ul>
          <div className="sp-actions">
            <button className="btn btn-primary" onClick={save} title="Store this canvas and its live numbers in the variant">
              <Save size={16} aria-hidden="true" /> Save {dirty(v.id) ? '•' : ''}
            </button>
            <button className="btn" onClick={() => addVariant(true)} title="New variant starting from this canvas">
              <Copy size={16} aria-hidden="true" /> Duplicate
            </button>
            <button className="btn" onClick={() => addVariant(false)} title="New empty variant">
              <FilePlus size={16} aria-hidden="true" /> Blank
            </button>
          </div>
          <div className="sp-actions vb-secondary">
            {dirty(v.id) && (
              <button
                className="link"
                onClick={() => {
                  T.setDraft(t.id, v.id, null);
                  loadVariant(t.id, v.id, true);
                }}
              >
                <RotateCcw size={14} aria-hidden="true" /> Discard changes
              </button>
            )}
            {t.variants.length > 1 &&
              (confirmDelete ? (
                <span className="vb-confirm" role="alert">
                  Delete “{v.name}”?{' '}
                  <button className="link danger-link" onClick={remove}>
                    Delete
                  </button>{' '}
                  <button className="link" onClick={() => setConfirmDelete(false)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button className="link danger-link" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={14} aria-hidden="true" /> Delete variant
                </button>
              ))}
          </div>
          {note && (
            <p className="vb-note" role="status">
              {note}
            </p>
          )}
          <p className="muted small">
            {t.kind === 'component'
              ? 'Everything between In and Out is the component. In carries test traffic while you build; when used inside a bigger design, real traffic flows in instead.'
              : 'A whole system, from traffic to response. Used inside a bigger design, it ends the request there.'}{' '}
            Live now: {liveMetrics(live).map((m) => `${m.label} ${m.value}`).join(' · ') || '—'}
          </p>
        </>
      )}
    </aside>
  );
}
