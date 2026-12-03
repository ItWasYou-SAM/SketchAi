'use client';
import { AlertTriangle, Copy, Download, FlaskConical, GraduationCap, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { TEMPLATES } from '../engine/templates';
import { exportTemplates, referencedTemplates, type Template } from '../engine/templateModel';
import { LAYER_LABEL } from '../engine/types';
import { useHydrateProgress } from '../progress';
import { editorHref, useTemplates } from '../templates';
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

export function TemplatesPage() {
  const hydrated = useHydrateProgress();
  const templates = useTemplates((s) => s.templates);
  const broken = useTemplates((s) => s.broken);
  const [creating, setCreating] = useState<null | { starter?: string }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const sorted = [...templates].sort((a, b) => b.updatedAt - a.updatedAt);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = useTemplates.getState().importJson(await f.text());
      setNotice(`Imported ${r.added} template${r.added === 1 ? '' : 's'}.${r.skipped.length ? ` Skipped: ${r.skipped.join('; ')}` : ''}`);
    } catch (e) {
      setNotice(`Could not import that file: ${(e as Error).message}`);
    }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="page paper">
      <PageBar />
      <main className="path templates-home">
        <section className="cover tpl-cover">
          <div className="cover-text">
            <p className="kicker">Your AI system design notebook</p>
            <h1>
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
              <Link className="btn btn-lg" href="/learn">
                <GraduationCap size={18} aria-hidden="true" /> Learn step by step
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="mine-h">
          <div className="tpl-bar">
            <h2 id="mine-h" className="section-title">
              Your templates <span className="muted">{hydrated ? templates.length : ''}</span>
            </h2>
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
          {!hydrated ? null : sorted.length === 0 ? (
            <div className="tpl-empty sketch-card">
              <h3>Nothing here yet</h3>
              <p className="muted">Start with a blank page, or pick a starter below and make it yours.</p>
              <button className="btn btn-primary" onClick={() => setCreating({})}>
                <Plus size={16} aria-hidden="true" /> New template
              </button>
            </div>
          ) : (
            <div className="tpl-grid">
              {sorted.map((t) => (
                <TemplateCard key={t.id} t={t} all={templates} broken={broken} />
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="starters-h" className="toolbox">
          <h2 id="starters-h" className="section-title">
            Starters <span className="muted">built-in designs to begin from</span>
          </h2>
          <div className="tpl-grid">
            {TEMPLATES.map((s) => (
              <article key={s.id} className="tool-card sketch-card tpl-card starter">
                <header>
                  <h3>{s.name}</h3>
                </header>
                <p className="muted small">{s.blurb}</p>
                <div className="tpl-actions">
                  <button className="btn" onClick={() => setCreating({ starter: s.id })} disabled={!hydrated}>
                    Use as a starting point
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
      {creating && <NewTemplateDialog onClose={() => setCreating(null)} initial={creating.starter ? { kind: 'starter', id: creating.starter } : undefined} />}
    </div>
  );
}

function TemplateCard({ t, all, broken }: { t: Template; all: Template[]; broken: string[] }) {
  const T = useTemplates.getState();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const def = t.variants.find((v) => v.id === t.defaultVariant) ?? t.variants[0];
  const isBroken = broken.some((b) => b.startsWith(`tpl:${t.id}:`));
  const usedBy = all.filter((o) => o.id !== t.id && o.variants.some((v) => referencedTemplates(v).has(t.id)));
  return (
    <article className="tool-card sketch-card tpl-card">
      <header>
        <span className="tpl-glyph" aria-hidden="true">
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
          <h3>
            <Link href={editorHref(t.id, def.id)}>{t.name}</Link>
          </h3>
        )}
      </header>
      <p className="muted small">
        {t.kind === 'system' ? 'Whole system' : 'Component'} · {t.category === 'Saved' ? 'Your templates' : LAYER_LABEL[t.category]} · {t.variants.length} variant{t.variants.length === 1 ? '' : 's'} · edited{' '}
        {new Date(t.updatedAt).toLocaleDateString()}
      </p>
      {isBroken && (
        <p className="tpl-broken">
          <AlertTriangle size={14} aria-hidden="true" /> A variant uses a part that is missing
        </p>
      )}
      <ul className="tpl-variants">
        {t.variants.map((v) => (
          <li key={v.id}>
            <Link href={editorHref(t.id, v.id)}>
              {v.name}
              {v.id === t.defaultVariant ? ' ★' : ''}
            </Link>
            <span className="muted small">{v.metrics.length ? v.metrics.map((m) => `${m.label} ${m.value}`).join(' · ') : 'not measured yet'}</span>
          </li>
        ))}
      </ul>
      <div className="tpl-actions">
        <Link className="btn btn-primary" href={editorHref(t.id, def.id)}>
          Open
        </Link>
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
      </div>
      {confirm && (
        <div className="vb-confirm" role="alert">
          Delete “{t.name}” and its {t.variants.length} variant{t.variants.length === 1 ? '' : 's'}?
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
