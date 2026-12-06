'use client';
// Search parts: a compact pill beside the breadcrumb opens a command-palette panel to find a part, read what it does
// and add it to the design. Layout and look ported from VengeanceUI's Search Modal (MIT, © Ashutoshx7,
// github.com/Ashutoshx7/VengeanceUI) into this project's own CSS, wired to Sketch-AI's parts.
import { useReactFlow } from '@xyflow/react';
import { Maximize, PanelLeftOpen, Plus, Search, StickyNote, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CATEGORIES, FAMILIES } from '../engine/registry';
import { LAYER_LABEL, type Category, type ComponentDef } from '../engine/types';
import { useStore } from '../store';
import { TypeIcon } from './icons';
import { kindHue } from './kindColor';
import { useAddPart, useAvailable } from './Library';

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Variants that share a family with this part (shown as "7 variants"). */
const familySize = (c: ComponentDef, all: ComponentDef[]) => (c.family ? all.filter((x) => x.family === c.family && x.category === c.category).length : 1);

export function PartSearch() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Ctrl/⌘K anywhere toggles the panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <>
      <button ref={trigger} className="search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label="Search parts" title="Search parts, read what they do, add them to your design">
        <Search size={16} aria-hidden="true" />
        <span>Search parts</span>
        <kbd>{isMac() ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      {open && <SearchPanel onClose={close} />}
    </>
  );
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const available = useAvailable();
  const add = useAddPart();
  const { screenToFlowPosition, fitView } = useReactFlow();
  const setPaletteOpen = useStore((s) => s.setPaletteOpen);
  const [q, setQ] = useState('');
  const [layers, setLayers] = useState<Category[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  // layers that have parts here, in the palette's order
  const present = useMemo(() => CATEGORIES.filter((c) => available.some((p) => p.category === c)), [available]);
  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (c: ComponentDef) => `${c.name} ${c.blurb} ${c.category} ${LAYER_LABEL[c.category] ?? ''} ${c.family ? FAMILIES[c.family]?.name ?? '' : ''}`.toLowerCase();
    const hits = available.filter((c) => (!layers.length || layers.includes(c.category)) && words.every((w) => hay(c).includes(w)));
    // names that start with the query first
    const first = words[0] ?? '';
    return first ? [...hits].sort((a, b) => Number(!a.name.toLowerCase().startsWith(first)) - Number(!b.name.toLowerCase().startsWith(first))) : hits;
  }, [available, q, layers]);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (c: ComponentDef) => {
    add(c.type);
    onClose();
  };
  const centre = () => {
    const r = document.querySelector('.canvas-card')?.getBoundingClientRect();
    return screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 });
  };
  const quick: { label: string; icon: ReactNode; run: () => void }[] = [
    { label: 'Add a note to the canvas', icon: <StickyNote size={15} />, run: () => { const c = centre(); useStore.getState().addNote({ x: c.x - 80, y: c.y - 20 }); } },
    { label: 'Browse every part in the side drawer', icon: <PanelLeftOpen size={15} />, run: () => setPaletteOpen(true) },
    { label: 'Fit the whole design in view', icon: <Maximize size={15} />, run: () => void fitView({ duration: 350, padding: 0.15, maxZoom: 1 }) },
  ];

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      pick(results[active]);
    }
  };
  const toggleLayer = (c: Category) => {
    setLayers((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]));
    setActive(0);
  };

  return (
    <div className="ps-overlay" onMouseDown={onClose}>
      <div className="ps-panel" role="dialog" aria-modal="true" aria-label="Search parts" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="ps-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            placeholder="Search parts: “reranker”, “cache”, “guardrails”…"
            aria-label="Search parts"
            role="combobox"
            aria-expanded="true"
            aria-controls="ps-results"
            aria-activedescendant={results[active] ? `ps-${results[active].type}` : undefined}
          />
          <kbd>Esc</kbd>
        </div>

        <div className="ps-section ps-tags">
          <span className="ps-label">I’m looking for…</span>
          <div className="ps-chips">
            {present.map((c) => {
              const on = layers.includes(c);
              return (
                <button key={c} className={`ps-chip ${on ? 'on' : ''}`} onClick={() => toggleLayer(c)} aria-pressed={on}>
                  {LAYER_LABEL[c] ?? c}
                  {on && <X size={13} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ps-section ps-results-wrap">
          <p className="ps-label">
            Parts <span className="ps-count">{results.length}</span>
          </p>
          {results.length ? (
            <ul className="ps-results" id="ps-results" role="listbox" ref={list} aria-label="Matching parts">
              {results.map((c, i) => (
                <li
                  key={c.type}
                  id={`ps-${c.type}`}
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active}
                  className="ps-row"
                  style={{ ['--h' as string]: kindHue(c.type, c.category) }}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => pick(c)}
                >
                  <span className="ps-glyph" aria-hidden="true">
                    <TypeIcon type={c.type} stageId={c.stageId} size={16} />
                  </span>
                  <span className="ps-text">
                    <span className="ps-name">
                      {c.name}
                      <span className="ps-meta">
                        {LAYER_LABEL[c.category] ?? c.category}
                        {familySize(c, available) > 1 ? ` · ${familySize(c, available)} variants` : ''}
                      </span>
                    </span>
                    <span className="ps-blurb">{c.blurb}</span>
                  </span>
                  <button
                    className="ps-add"
                    onClick={(e) => {
                      e.stopPropagation();
                      pick(c);
                    }}
                    aria-label={`Add ${c.name} to the design`}
                    title="Add to the design (Enter)"
                    tabIndex={-1}
                  >
                    <Plus size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ps-empty">No part matches “{q}”. Try another word, or clear the layer filters.</p>
          )}
        </div>

        <div className="ps-section ps-quick">
          <p className="ps-label">Quick actions</p>
          {quick.map((a) => (
            <button
              key={a.label}
              className="ps-action"
              onClick={() => {
                a.run();
                onClose();
              }}
            >
              <span className="ps-action-icon" aria-hidden="true">
                {a.icon}
              </span>
              {a.label}
            </button>
          ))}
        </div>

        <div className="ps-foot" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>Enter</kbd> add</span>
          <span><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
