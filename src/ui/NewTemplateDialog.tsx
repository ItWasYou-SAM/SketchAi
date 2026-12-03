'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CATEGORIES } from '../engine/registry';
import { TEMPLATES } from '../engine/templates';
import { starterVariant, type Template } from '../engine/templateModel';
import { LAYER_LABEL, type Category } from '../engine/types';
import { editorHref, useTemplates } from '../templates';

type Start = { kind: 'blank' } | { kind: 'starter'; id: string } | { kind: 'variant'; tid: string; vid: string };

export function NewTemplateDialog({ onClose, initial }: { onClose: () => void; initial?: Start }) {
  const templates = useTemplates((s) => s.templates);
  const create = useTemplates((s) => s.create);
  const router = useRouter();
  const starter = initial?.kind === 'starter' ? TEMPLATES.find((t) => t.id === initial.id) : undefined;
  const [name, setName] = useState(starter ? starter.name : '');
  const [kind, setKind] = useState<Template['kind']>(starter ? 'system' : 'component');
  const [category, setCategory] = useState<Category>('Saved');
  const [start, setStart] = useState<Start>(initial ?? { kind: 'blank' });
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const startKey = start.kind === 'blank' ? 'blank' : start.kind === 'starter' ? `starter:${start.id}` : `variant:${start.tid}:${start.vid}`;
  const parseStart = (k: string): Start => {
    const [a, b, c] = k.split(':');
    if (a === 'starter') return { kind: 'starter', id: b };
    if (a === 'variant') return { kind: 'variant', tid: b, vid: c };
    return { kind: 'blank' };
  };
  const pickStart = (k: string) => {
    const s = parseStart(k);
    setStart(s);
    if (s.kind === 'starter') setKind('system');
    if (s.kind === 'variant') setKind(templates.find((t) => t.id === s.tid)?.kind ?? 'component');
  };

  const submit = () => {
    if (!name.trim()) return setError('Give it a name.');
    const from = start.kind === 'starter' ? starterVariant(start.id) : start.kind === 'variant' ? templates.find((t) => t.id === start.tid)?.variants.find((v) => v.id === start.vid) : undefined;
    const t = create({ name: name.trim(), kind, category, from });
    onClose();
    router.push(editorHref(t.id, t.defaultVariant));
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="nt-title" onClick={onClose}>
      <div className="modal sketch-card" onClick={(e) => e.stopPropagation()}>
        <h2 id="nt-title">New template</h2>
        <p className="muted">Design one part, a sub-system or a whole AI system. You can keep as many variants of it as you like.</p>
        <label className="field">
          <span>Name</span>
          <input ref={input} value={name} placeholder="My Retriever" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} maxLength={40} />
        </label>
        <fieldset className="field nt-kind">
          <legend>What is it?</legend>
          <label>
            <input type="radio" name="kind" checked={kind === 'component'} onChange={() => setKind('component')} disabled={start.kind !== 'blank'} />
            <span>
              <b>Component</b> — a part of a bigger system, between In and Out (a retriever, a context manager, a harness…)
            </span>
          </label>
          <label>
            <input type="radio" name="kind" checked={kind === 'system'} onChange={() => setKind('system')} disabled={start.kind !== 'blank'} />
            <span>
              <b>Whole system</b> — from user traffic to the response
            </span>
          </label>
        </fieldset>
        <label className="field">
          <span>Show it in the palette under</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.filter((c) => c !== 'Traffic').map((c) => (
              <option key={c} value={c}>
                {c === 'Saved' ? 'Your templates' : LAYER_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Start from</span>
          <select value={startKey} onChange={(e) => pickStart(e.target.value)}>
            <option value="blank">A blank page</option>
            <optgroup label="Starters">
              {TEMPLATES.map((t) => (
                <option key={t.id} value={`starter:${t.id}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
            {templates.length > 0 && (
              <optgroup label="A copy of one of yours">
                {templates.flatMap((t) =>
                  t.variants.map((v) => (
                    <option key={`${t.id}:${v.id}`} value={`variant:${t.id}:${v.id}`}>
                      {t.name} · {v.name}
                    </option>
                  )),
                )}
              </optgroup>
            )}
          </select>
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
          <button className="btn btn-primary" onClick={submit}>
            Create &amp; open
          </button>
        </div>
      </div>
    </div>
  );
}
