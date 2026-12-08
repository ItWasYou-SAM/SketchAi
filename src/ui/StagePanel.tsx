'use client';
import { BookOpen, Check, ChevronDown, ChevronUp, Lightbulb, Lock, Save, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { STAGES, evaluate } from '../engine/curriculum';
import { packageComponent } from '../engine/stageDesign';
import { useProgress } from '../progress';
import { isCompact, toDesign, useStore } from '../store';
import { useTemplates } from '../templates';
import { STAGE_ICON } from './icons';

export function StagePanel() {
  const stageId = useStore((s) => s.stageId);
  const result = useStore((s) => s.result);
  const reporting = useStore((s) => s.reporting);
  const runReport = useStore((s) => s.runReport);
  const cleared = useProgress((s) => s.cleared);
  const saved = useProgress((s) => s.saved);
  const [hints, setHints] = useState(0);
  // on a phone the brief starts folded so the canvas is visible
  const [collapsed, setCollapsed] = useState(isCompact);
  const [saving, setSaving] = useState(false);
  const stage = STAGES.find((s) => s.id === stageId);
  if (!stage) return null;
  const ev = result ? evaluate(stage, result) : null;
  const allPass = !!ev && ev.every((e) => e.pass);
  const isCleared = cleared.includes(stage.id);
  const mine = saved.filter((s) => s.stageId === stage.id);
  const Icon = STAGE_ICON[stage.id];
  const next = STAGES[stage.n];

  return (
    <aside className={`float sketch-card stage-panel ${collapsed ? 'collapsed' : ''}`} aria-label="Stage objectives">
      <div className="sp-head">
        <span className="sp-badge">
          <Icon size={18} aria-hidden="true" /> Stage {stage.n}
        </span>
        <button className="icon-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand objectives' : 'Collapse objectives'}>
          {collapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>
      <h2 className="sp-title">{stage.title}</h2>
      <Link href={`/learn/${stage.id}`} className="sp-lesson">
        <BookOpen size={14} aria-hidden="true" /> Read the lesson: theory, an explainer and a quiz
      </Link>
      {!collapsed && (
        <>
          <div className="bubble">{stage.story}</div>
          <h3 className="sp-h">Targets</h3>
          <ul className="targets">
            {stage.targets.map((t, i) => {
              const e = ev?.[i];
              return (
                <li key={t.id} className={e ? (e.pass ? 'pass' : 'fail') : ''} title={t.why}>
                  <span className="t-mark" aria-hidden="true">
                    {e ? e.pass ? <Check size={16} strokeWidth={3} /> : <X size={16} strokeWidth={3} /> : '○'}
                  </span>
                  <span className="t-label">{t.label}</span>
                  <span className="t-val">
                    {e ? <b>{t.fmt(e.value)}</b> : <b>—</b>} <em>{t.op === '<=' ? '≤' : '≥'} {t.fmt(t.value)}</em>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="sp-actions">
            <button className="btn btn-primary" onClick={() => runReport(false)} disabled={reporting}>
              {reporting ? 'Checking…' : 'Check targets'}
            </button>
            <button className="btn" onClick={() => setSaving(true)} disabled={!allPass && !isCleared} title={allPass || isCleared ? 'Save this build as a reusable component' : 'Meet every target to save'}>
              {allPass || isCleared ? <Save size={16} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />} {isCleared && !allPass ? 'Save variant' : 'Save component'}
            </button>
          </div>
          {ev && !allPass && <p className="sp-note">Not there yet — adjust the design; the live view updates as you go. Re-check when ready.</p>}
          <div className="sp-hints">
            {stage.hints.slice(0, hints).map((h, i) => (
              <p key={i} className="hint">
                <Lightbulb size={15} aria-hidden="true" /> {h}
              </p>
            ))}
            {hints < stage.hints.length && (
              <button className="link" onClick={() => setHints(hints + 1)}>
                {hints === 0 ? 'Need a hint?' : 'Another hint'}
              </button>
            )}
          </div>
          {mine.length > 0 && (
            <div className="sp-saved">
              <h3 className="sp-h">Saved from this stage</h3>
              {mine.map((m) => (
                <div key={m.id} className="chip-saved">
                  {m.name}
                </div>
              ))}
              {isCleared && next && (
                <Link className="btn btn-primary next-btn" href={`/stage/${next.id}`}>
                  On to stage {next.n}: {next.title} →
                </Link>
              )}
              {isCleared && !next && (
                <Link className="btn btn-primary next-btn" href="/learn">
                  You shipped it. Back to the path →
                </Link>
              )}
            </div>
          )}
        </>
      )}
      {saving && <SaveDialog stageId={stage.id} variant={!allPass} onClose={() => setSaving(false)} />}
    </aside>
  );
}

function SaveDialog({ stageId, variant, onClose }: { stageId: string; variant: boolean; onClose: () => void }) {
  const stage = STAGES.find((s) => s.id === stageId)!;
  const count = useProgress((s) => s.saved.filter((x) => x.stageId === stageId).length);
  const [name, setName] = useState(count ? `${stage.save.name} ${count + 1}` : stage.save.name);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = () => {
    const { nodes, edges, result } = useStore.getState();
    try {
      const design = toDesign(nodes, edges);
      const positions = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
      const ev = result ? evaluate(stage, result) : [];
      const sc = packageComponent(stage, design, positions, name.trim() || stage.save.name, ev.map((e) => ({ label: e.target.label, value: e.target.fmt(e.value) })));
      const p = useProgress.getState();
      p.addSaved(sc);
      useTemplates.getState().addStageTemplate(stageId, sc.name, sc);
      const first = !p.cleared.includes(stageId);
      p.clear(stageId);
      if (first) setDone(true);
      else onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (done) return <Celebrate stageId={stageId} name={name} onClose={onClose} />;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="save-title" onClick={onClose}>
      <div className="modal sketch-card" onClick={(e) => e.stopPropagation()}>
        <h2 id="save-title">{variant ? 'Save a variant' : 'Save your component'}</h2>
        <p className="muted">
          Everything between the stage input and output becomes one reusable part{stage.n < 6 ? ' you can drop into later stages' : ''}.
          {variant && ' This build does not meet every target — it is saved as a variant (handy as a fallback).'}
        </p>
        <label className="field">
          <span>Name</span>
          <input ref={input} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} maxLength={40} />
        </label>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            <Save size={16} aria-hidden="true" /> Save
          </button>
        </div>
      </div>
    </div>
  );
}

function Celebrate({ stageId, name, onClose }: { stageId: string; name: string; onClose: () => void }) {
  const stage = STAGES.find((s) => s.id === stageId)!;
  const next = STAGES[stage.n];
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="win-title" onClick={onClose}>
      <div className="celebrate" onClick={(e) => e.stopPropagation()}>
        <svg className="burst" viewBox="0 0 200 200" aria-hidden="true">
          <polygon points="100,4 118,62 176,30 142,82 198,100 142,118 176,170 118,138 100,196 82,138 24,170 58,118 2,100 58,82 24,30 82,62" />
        </svg>
        <div className="burst-text">{stage.n === 6 ? 'SHIPPED!' : 'CLEARED!'}</div>
        <div className="celebrate-card sketch-card">
          <h2 id="win-title">
            Stage {stage.n}: {stage.title}
          </h2>
          <p>
            <b>{name}</b> is in your toolbox, and saved as a variant in your templates.{next ? ` Stage ${next.n} (${next.title}) is unlocked.` : ' You built an AI system from scratch to production.'}
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>
              Keep tinkering
            </button>
            {next ? (
              <Link className="btn btn-primary" href={`/stage/${next.id}`}>
                Stage {next.n} →
              </Link>
            ) : (
              <Link className="btn btn-primary" href="/learn">
                Back to the path
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
