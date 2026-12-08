'use client';
import { AlertTriangle, ArrowRight, Boxes, Clock, Copy, Download, FlaskConical, GitBranch, GraduationCap, Layers, Pencil, Plus, Route, Sparkles, Star, Trash2, Upload, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { COMPONENTS, REGISTRY } from '../engine/registry';
import { TEMPLATES, materialize, type StarterTheme, type Template as Starter } from '../engine/templates';
import { exportTemplates, referencedTemplates, type Template } from '../engine/templateModel';
import { CATEGORY_HUE, LAYER_LABEL, type Category } from '../engine/types';
import { useHydrateProgress } from '../progress';
import { editorHref, useTemplates } from '../templates';
import { partName as nameOf } from './format';
import { MiniDiagram, type MiniEdge, type MiniNode } from './MiniDiagram';
import { NewTemplateDialog } from './NewTemplateDialog';
import { PageBar } from './TopBar';

function download(name: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'template';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** A starter's parts as a picture, plus the layers it touches. */
function starterShape(s: Starter) {
  const m = materialize(s);
  const nodes: MiniNode[] = m.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: n.position.x, y: n.position.y }));
  const edges: MiniEdge[] = m.edges.map((e) => ({ source: e.source, target: e.target }));
  const parts = nodes.filter((n) => n.type !== 'traffic' && n.type !== 'response');
  const layers = [...new Set(parts.map((n) => REGISTRY[n.type]?.category).filter((c): c is Category => !!c && c !== 'Traffic'))];
  const pipeline = [...parts].sort((a, b) => a.x - b.x || a.y - b.y).map(nameOf);
  return { nodes, edges, parts, layers, pipeline };
}
const SHAPES = Object.fromEntries(TEMPLATES.map((s) => [s.id, starterShape(s)]));
const THEMES = [...new Set(TEMPLATES.map((s) => s.theme).filter((t): t is StarterTheme => !!t))];
const LAYER_COUNT = Object.keys(LAYER_LABEL).filter((c) => c !== 'Saved' && c !== 'Traffic').length;
const PART_COUNT = COMPONENTS.filter((c) => c.category !== 'Traffic').length;
const FEATURED = 'rag';

const layerName = (c: Category) => LAYER_LABEL[c].replace(/^\d+ · /, '');

export function TemplatesPage() {
  const hydrated = useHydrateProgress();
  const templates = useTemplates((s) => s.templates);
  const broken = useTemplates((s) => s.broken);
  const [creating, setCreating] = useState<null | { starter?: string }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [theme, setTheme] = useState<StarterTheme | 'All'>('All');
  const file = useRef<HTMLInputElement>(null);
  const sorted = [...templates].sort((a, b) => b.updatedAt - a.updatedAt);
  const variantCount = templates.reduce((n, t) => n + t.variants.length, 0);
  const starters = useMemo(() => (theme === 'All' ? TEMPLATES : TEMPLATES.filter((s) => s.theme === theme)), [theme]);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = useTemplates.getState().importJson(await f.text());
      setNotice(`Imported ${plural(r.added, 'template')}.${r.skipped.length ? ` Skipped: ${r.skipped.join('; ')}` : ''}`);
    } catch (e) {
      setNotice(`Could not import that file: ${(e as Error).message}`);
    }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="page paper">
      <PageBar />
      <main className="path templates-home">
        <section className="tg-hero" aria-labelledby="tg-title">
          <div className="tg-hero-text">
            <p className="tg-eyebrow">
              <Sparkles size={14} aria-hidden="true" /> Your AI system design notebook
            </p>
            <h1 id="tg-title">
              Design <span className="scribble-under">any part</span>. Keep <span className="hl">every variant</span>.
            </h1>
            <p className="lede">
              Build a retriever, a context manager, a harness or a whole AI system from real parts, run live traffic through it, and save it as a <b>template</b>. Keep as many variants as you like, then drop
              a template into a bigger design as a single part and swap its variant right on the node.
            </p>
            <div className="cover-cta">
              <button className="btn btn-primary btn-lg" onClick={() => setCreating({})} disabled={!hydrated}>
                <Plus size={18} aria-hidden="true" /> New template
              </button>
              <Link className="btn btn-lg" href="/sandbox">
                <FlaskConical size={18} aria-hidden="true" /> Open the sandbox
              </Link>
              <Link className="btn btn-lg btn-quiet" href="/learn">
                <GraduationCap size={18} aria-hidden="true" /> Learn step by step
              </Link>
            </div>
            <dl className="tg-stats">
              <div>
                <dt>Starters</dt>
                <dd>{TEMPLATES.length}</dd>
              </div>
              <div>
                <dt>Parts to build with</dt>
                <dd>{PART_COUNT}</dd>
              </div>
              <div>
                <dt>System layers</dt>
                <dd>{LAYER_COUNT}</dd>
              </div>
              <div>
                <dt>Your variants</dt>
                <dd>{hydrated ? variantCount : '–'}</dd>
              </div>
            </dl>
          </div>
          <HeroArt />
        </section>

        <ol className="tg-steps" aria-label="How templates work">
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <Workflow size={18} />
            </span>
            <div>
              <h3>Design from real parts</h3>
              <p>Wire models, caches, retrievers and guardrails on a canvas. Every part is simulated with real latency, cost and failure modes.</p>
            </div>
          </li>
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <GitBranch size={18} />
            </span>
            <div>
              <h3>Measure each variant</h3>
              <p>Fork the design, change one thing, run traffic again. Each variant keeps its own numbers so you can compare them side by side.</p>
            </div>
          </li>
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <Boxes size={18} />
            </span>
            <div>
              <h3>Reuse it as one part</h3>
              <p>Drop a template into a bigger system. It shows up as a single node, and its variant can be switched right on the node.</p>
            </div>
          </li>
        </ol>

        <section aria-labelledby="mine-h" className="tg-section">
          <div className="tpl-bar">
            <div>
              <h2 id="mine-h" className="section-title">
                Your templates <span className="tg-count">{hydrated ? templates.length : ''}</span>
              </h2>
              <p className="muted small tg-sub">Saved in this browser. Export to keep a copy or share with a teammate.</p>
            </div>
            <div className="tpl-bar-actions">
              <button className="btn" onClick={() => file.current?.click()} disabled={!hydrated}>
                <Upload size={16} aria-hidden="true" /> Import
              </button>
              <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} aria-label="Import templates file" />
              <button className="btn" onClick={() => download('aisd-templates.json', exportTemplates(templates))} disabled={!templates.length}>
                <Download size={16} aria-hidden="true" /> Export all
              </button>
            </div>
          </div>
          {notice && (
            <p className="tpl-notice" role="status">
              {notice}{' '}
              <button className="link" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </p>
          )}
          {!hydrated ? (
            <div className="tg-grid" aria-hidden="true">
              <div className="tg-card tg-skeleton" />
              <div className="tg-card tg-skeleton" />
            </div>
          ) : sorted.length === 0 ? (
            <div className="tg-empty">
              <div className="tg-empty-art" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div>
                <h3>Nothing here yet</h3>
                <p className="muted">Start from a blank canvas, or pick one of the starters below and make it yours. Your templates and every variant stay in this browser.</p>
                <button className="btn btn-primary" onClick={() => setCreating({})}>
                  <Plus size={16} aria-hidden="true" /> New template
                </button>
              </div>
            </div>
          ) : (
            <div className="tg-grid">
              {sorted.map((t) => (
                <TemplateCard key={t.id} t={t} all={templates} broken={broken} />
              ))}
              <button className="tg-card tg-new" onClick={() => setCreating({})}>
                <span className="tg-new-icon" aria-hidden="true">
                  <Plus size={22} />
                </span>
                <b>New template</b>
                <span className="muted small">Blank, from a starter, or from one of your variants</span>
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="starters-h" className="tg-section">
          <div className="tpl-bar">
            <div>
              <h2 id="starters-h" className="section-title">
                Starters <span className="tg-count">{TEMPLATES.length}</span>
              </h2>
              <p className="muted small tg-sub">Built-in designs with a guided tour. Copy one into your templates and change anything.</p>
            </div>
          </div>
          <div className="tg-filters" role="group" aria-label="Filter starters by topic">
            {(['All', ...THEMES] as const).map((th) => {
              const n = th === 'All' ? TEMPLATES.length : TEMPLATES.filter((s) => s.theme === th).length;
              return (
                <button key={th} className="tg-chip" aria-pressed={theme === th} onClick={() => setTheme(th)}>
                  {th} <span className="tg-chip-n">{n}</span>
                </button>
              );
            })}
          </div>
          <div className="tg-grid starters">
            {starters.map((s) => (
              <StarterCard key={s.id} s={s} featured={theme === 'All' && s.id === FEATURED} disabled={!hydrated} onUse={() => setCreating({ starter: s.id })} />
            ))}
          </div>
        </section>
      </main>
      {creating && <NewTemplateDialog onClose={() => setCreating(null)} initial={creating.starter ? { kind: 'starter', id: creating.starter } : undefined} />}
    </div>
  );
}

/** Three stacked variant sheets of the RAG starter, with the template collapsed into one part beside it. */
function HeroArt() {
  const shape = SHAPES[FEATURED];
  return (
    <div className="tg-art" aria-hidden="true">
      <div className="tg-sheet back-2" />
      <div className="tg-sheet back-1" />
      <div className="tg-sheet front">
        <div className="tg-sheet-bar">
          <span className="tg-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="tg-sheet-title">Production RAG</span>
          <span className="tg-tabs">
            <span>v1</span>
            <span>v2</span>
            <span className="on">v3 ★</span>
          </span>
        </div>
        <div className="tg-sheet-canvas">
          <MiniDiagram nodes={shape.nodes} edges={shape.edges} />
        </div>
        <div className="tg-sheet-foot">
          {shape.layers.slice(0, 4).map((c) => (
            <span key={c} className="tg-layer" style={{ ['--h' as string]: CATEGORY_HUE[c] }}>
              {layerName(c)}
            </span>
          ))}
        </div>
      </div>
      <div className="tg-part">
        <div className="tg-part-head">
          <span className="tg-part-glyph">R</span>
          <b>Production RAG</b>
        </div>
        <div className="tg-part-variant">
          variant <span>v3 ★</span>
        </div>
        <div className="tg-part-bar">
          <span />
        </div>
      </div>
    </div>
  );
}

function StarterCard({ s, featured, disabled, onUse }: { s: Starter; featured: boolean; disabled: boolean; onUse: () => void }) {
  const shape = SHAPES[s.id];
  return (
    <article className={`tg-card tg-starter${featured ? ' featured' : ''}`} aria-labelledby={`st-${s.id}`}>
      <div className="tg-preview">
        <MiniDiagram nodes={shape.nodes} edges={shape.edges} />
        <div className="tg-badges">
          {s.theme && <span className="tg-badge">{s.theme}</span>}
          {s.level && <span className={`tg-badge level ${s.level.toLowerCase()}`}>{s.level}</span>}
        </div>
      </div>
      <div className="tg-body">
        <h3 id={`st-${s.id}`}>{s.name}</h3>
        <p className="tg-blurb">{s.blurb}</p>
        {s.lesson && (
          <p className="tg-lesson">
            <GraduationCap size={15} aria-hidden="true" /> <span>{s.lesson}</span>
          </p>
        )}
        {featured && (
          <ol className="tg-pipeline" aria-label="Request path">
            {shape.pipeline.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ol>
        )}
        <ul className="tg-layers" aria-label="Layers used">
          {shape.layers.map((c) => (
            <li key={c} className="tg-layer" style={{ ['--h' as string]: CATEGORY_HUE[c] }}>
              {layerName(c)}
            </li>
          ))}
        </ul>
      </div>
      <footer className="tg-foot">
        <span className="tg-meta">
          <Layers size={14} aria-hidden="true" /> {plural(shape.parts.length, 'part')}
        </span>
        {s.tour?.length ? (
          <span className="tg-meta">
            <Route size={14} aria-hidden="true" /> {s.tour.length}-step tour
          </span>
        ) : null}
        <button className="btn btn-primary tg-use" onClick={onUse} disabled={disabled}>
          Use this <ArrowRight size={16} aria-hidden="true" />
        </button>
      </footer>
    </article>
  );
}

function TemplateCard({ t, all, broken }: { t: Template; all: Template[]; broken: string[] }) {
  const T = useTemplates.getState();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const def = t.variants.find((v) => v.id === t.defaultVariant) ?? t.variants[0];
  const isBroken = broken.some((b) => b.startsWith(`tpl:${t.id}:`));
  const usedBy = all.filter((o) => o.id !== t.id && o.variants.some((v) => referencedTemplates(v).has(t.id)));
  const nodes: MiniNode[] = def.nodes.map((n) => ({ id: n.id, type: n.type, x: n.x, y: n.y, label: n.label }));
  const edges: MiniEdge[] = def.edges.map((e) => ({ source: e.source, target: e.target }));
  const hue = CATEGORY_HUE[t.category] ?? CATEGORY_HUE.Saved;
  const depth = Math.min(t.variants.length, 3);
  return (
    <article className={`tg-card tg-mine depth-${depth}`} style={{ ['--h' as string]: hue }} aria-labelledby={`tp-${t.id}`}>
      <div className="tg-preview">
        <Link href={editorHref(t.id, def.id)} tabIndex={-1} aria-hidden="true" className="tg-preview-link">
          <MiniDiagram nodes={nodes} edges={edges} />
        </Link>
        <div className="tg-badges">
          <span className="tg-badge">{t.kind === 'system' ? 'Whole system' : 'Component'}</span>
        </div>
      </div>
      <div className="tg-body">
        <header className="tg-head">
          <span className="tpl-glyph tg-glyph" aria-hidden="true">
            {t.glyph}
          </span>
          {renaming ? (
            <input
              className="vb-rename"
              autoFocus
              defaultValue={t.name}
              maxLength={40}
              aria-label="Template name"
              onBlur={(e) => {
                if (e.target.value.trim()) T.rename(t.id, e.target.value.trim());
                setRenaming(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setRenaming(false);
              }}
            />
          ) : (
            <h3 id={`tp-${t.id}`}>
              <Link href={editorHref(t.id, def.id)}>{t.name}</Link>
            </h3>
          )}
        </header>
        <p className="tg-meta-row">
          <span>{t.category === 'Saved' ? 'Your components' : layerName(t.category)}</span>
          <span>
            <Clock size={13} aria-hidden="true" /> {new Date(t.updatedAt).toLocaleDateString()}
          </span>
        </p>
        {t.description && <p className="tg-blurb">{t.description}</p>}
        {isBroken && (
          <p className="tpl-broken">
            <AlertTriangle size={14} aria-hidden="true" /> A variant uses a part that is missing
          </p>
        )}
        <div className="tg-variants-head">
          <GitBranch size={14} aria-hidden="true" /> {plural(t.variants.length, 'variant')}
        </div>
        <ul className="tg-variants">
          {t.variants.map((v) => (
            <li key={v.id} className={v.id === t.defaultVariant ? 'default' : undefined}>
              <Link href={editorHref(t.id, v.id)} className="tg-variant-name">
                {v.id === t.defaultVariant && <Star size={13} aria-label="Default variant" className="tg-star" />}
                {v.name}
              </Link>
              <span className="tg-metrics">
                {v.metrics.length ? (
                  v.metrics.slice(0, 3).map((m) => (
                    <span key={m.label} className="tg-metric">
                      <span>{m.label}</span> <b>{m.value}</b>
                    </span>
                  ))
                ) : (
                  <span className="tg-unmeasured">not measured yet</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <footer className="tg-foot">
        <Link className="btn btn-primary" href={editorHref(t.id, def.id)}>
          Open
        </Link>
        <span className="tg-tools">
          <button className="icon-btn" onClick={() => setRenaming(true)} aria-label={`Rename ${t.name}`} title="Rename">
            <Pencil size={16} />
          </button>
          <button className="icon-btn" onClick={() => T.duplicate(t.id)} aria-label={`Duplicate ${t.name}`} title="Duplicate">
            <Copy size={16} />
          </button>
          <button className="icon-btn" onClick={() => download(`${slug(t.name)}.aisd.json`, exportTemplates(all, [t.id]))} aria-label={`Export ${t.name}`} title="Export (includes templates it uses)">
            <Download size={16} />
          </button>
          <button className="icon-btn" onClick={() => setConfirm(true)} aria-label={`Delete ${t.name}`} title="Delete">
            <Trash2 size={16} />
          </button>
        </span>
      </footer>
      {confirm && (
        <div className="vb-confirm tg-confirm" role="alert">
          Delete “{t.name}” and its {plural(t.variants.length, 'variant')}?
          {usedBy.length > 0 && <> {usedBy.map((u) => u.name).join(', ')} use{usedBy.length === 1 ? 's' : ''} it and will show a missing part.</>}{' '}
          <button
            className="link danger-link"
            onClick={() => {
              setConfirm(false);
              T.remove(t.id);
            }}
          >
            Delete
          </button>{' '}
          <button className="link" onClick={() => setConfirm(false)}>
            Keep
          </button>
        </div>
      )}
    </article>
  );
}
