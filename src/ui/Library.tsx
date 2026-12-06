'use client';
import { useReactFlow } from '@xyflow/react';
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { STAGES } from '../engine/curriculum';
import { CATEGORIES, COMPONENTS, FAMILIES } from '../engine/registry';
import { CATEGORY_COLOR, LAYER_LABEL, type ComponentDef } from '../engine/types';
import { kindHue } from './kindColor';
import { useProgress } from '../progress';
import { parseVariantType, wouldCycle } from '../engine/templateModel';
import { useStore } from '../store';
import { useTemplates } from '../templates';
import { TypeIcon } from './icons';

const HIDDEN_IN_SANDBOX = new Set(['stage-out']);

/** Which components the palette offers in the current mode. */
export function useAvailable(): ComponentDef[] {
  const mode = useStore((s) => s.mode);
  const stageId = useStore((s) => s.stageId);
  const editing = useStore((s) => s.editing);
  const saved = useProgress((s) => s.saved);
  const templates = useTemplates((s) => s.templates);
  return useMemo(() => {
    void saved; // re-evaluate when components are saved
    if (mode === 'stage') {
      const stage = STAGES.find((s) => s.id === stageId);
      if (!stage) return [];
      return COMPONENTS.filter((c) => stage.palette.includes(c.type) || (c.stageId && stage.usesSaved.includes(c.stageId)));
    }
    // legacy stage saves live on as templates; they stay in stages only
    const base = COMPONENTS.filter((c) => !HIDDEN_IN_SANDBOX.has(c.type) && !c.type.startsWith('my:'));
    if (mode !== 'template' || !editing) return base;
    // a template may not contain itself, directly or through another template
    return base.filter((c) => {
      const p = parseVariantType(c.type);
      return !p || (p.tid !== editing.tid && !wouldCycle(templates, editing.tid, { id: '', name: '', nodes: [{ id: 'x', type: c.type, params: {}, x: 0, y: 0 }], edges: [], metrics: [], updatedAt: 0 }));
    });
  }, [mode, stageId, saved, editing, templates]);
}

/** Adds a part to the design (after the selected part, else before the output) and glides the camera to it. */
export function useAddPart() {
  const append = useStore((s) => s.appendComponent);
  const { screenToFlowPosition, setCenter, getZoom } = useReactFlow();
  return (type: string) => {
    append(type, screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }));
    // follow the build: glide the camera to the part just added
    const st = useStore.getState();
    const n = st.nodes.find((x) => x.id === st.selected);
    if (n) setCenter(n.position.x + 125, n.position.y + 60, { zoom: Math.max(0.75, getZoom()), duration: 450 });
  };
}

export const isTemplatePart = (c: ComponentDef) => !!c.family?.startsWith('tpl:');

/** Variants of the same family that are available right now (for the in-node switcher). */
export function useSiblings(def: ComponentDef | undefined): ComponentDef[] {
  const available = useAvailable();
  return useMemo(() => (def?.family && def.family !== 'io' && def.family !== 'reliability' ? available.filter((c) => c.family === def.family && c.category === def.category && (c.category !== 'Saved' || isTemplatePart(c))) : []), [available, def]);
}

interface Group {
  key: string;
  name: string;
  blurb: string;
  items: ComponentDef[];
  /** Legacy stage saves: no family header, always open. */
  flat?: boolean;
}

export function Library() {
  const [q, setQ] = useState('');
  const [open, setOpenFam] = useState<Record<string, boolean>>({});
  const select = useStore((s) => s.select);
  const paletteOpen = useStore((s) => s.paletteOpen);
  const setOpen = useStore((s) => s.setPaletteOpen);
  const mode = useStore((s) => s.mode);
  const available = useAvailable();
  const add = useAddPart();
  const searching = q.trim().length > 0;
  // your own templates start open; built-in families start closed
  const isOpen = (g: Group) => searching || !!g.flat || (open[g.key] ?? isTemplatePart(g.items[0]));

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const hit = (c: ComponentDef) => !s || `${c.name} ${c.blurb} ${c.category} ${c.family ? FAMILIES[c.family]?.name : ''}`.toLowerCase().includes(s);
    const out: { cat: (typeof CATEGORIES)[number]; groups: Group[] }[] = [];
    for (const cat of CATEGORIES) {
      const items = available.filter((c) => c.category === cat && hit(c));
      if (!items.length) continue;
      const byFam = new Map<string, Group>();
      for (const c of items) {
        const flat = cat === 'Saved' && !isTemplatePart(c);
        const key = flat ? `saved-${c.stageId}` : `${cat}:${c.family ?? c.type}`;
        const fam = c.family ? FAMILIES[c.family] : undefined;
        if (!byFam.has(key)) byFam.set(key, { key, name: flat ? 'Saved' : fam?.name ?? c.name, blurb: fam?.blurb ?? c.blurb, items: [], flat });
        byFam.get(key)!.items.push(c);
      }
      out.push({ cat, groups: [...byFam.values()] });
    }
    return out;
  }, [q, available]);

  // the toggle lives in the canvas breadcrumb
  if (!paletteOpen) return null;

  const item = (c: ComponentDef) => (
    <div
      key={c.type}
      className={`lib-item ${c.category === 'Saved' ? 'is-saved' : ''}`}
      draggable
      tabIndex={0}
      role="button"
      aria-label={`${c.name}: drag onto the canvas or press Enter to add it`}
      style={{ ['--c' as string]: CATEGORY_COLOR[c.category], ['--h' as string]: kindHue(c.type, c.category) }}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/aisd', c.type);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => select(`lib:${c.type}`)}
      onKeyDown={(e) => e.key === 'Enter' && add(c.type)}
    >
      <span className="lib-glyph">
        <TypeIcon type={c.type} stageId={c.stageId} />
      </span>
      <div>
        <div className="lib-name">{c.name}</div>
        <div className="lib-blurb">{c.blurb}</div>
      </div>
      <button
        className="lib-add"
        aria-label={`Add ${c.name}`}
        title="Add to the design"
        onClick={(e) => {
          e.stopPropagation();
          add(c.type);
        }}
      >
        <Plus size={18} strokeWidth={2.6} />
      </button>
    </div>
  );

  return (
    <aside className="float sketch-card library" aria-label="Component palette">
      <div className="lib-head">
        <span>
          {mode === 'stage' ? 'Parts for this stage' : 'All parts & templates'} <em>{available.length}</em>
        </span>
        <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Hide palette">
          <ChevronLeft size={18} />
        </button>
      </div>
      <div className="lib-search">
        <Search size={16} aria-hidden="true" />
        <input placeholder="Search parts…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parts" />
      </div>
      <div className="lib-scroll">
        {groups.map(({ cat, groups: gs }) => (
          <section key={cat} className="lib-cat">
            <h4>
              <span className="marker" style={{ ['--c' as string]: CATEGORY_COLOR[cat] }}>
                {LAYER_LABEL[cat]}
              </span>
            </h4>
            {gs.map((g) =>
              g.items.length === 1 && !g.flat && !isTemplatePart(g.items[0]) ? (
                item(g.items[0])
              ) : (
                <div key={g.key} className={`fam ${isOpen(g) ? 'open' : ''}`}>
                  {!g.flat && (
                    <button className="fam-head" aria-expanded={isOpen(g)} onClick={() => setOpenFam({ ...open, [g.key]: !isOpen(g) })} title={g.blurb}>
                      {isOpen(g) ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                      <span className="fam-name">{g.name}</span>
                      <span className="fam-count">
                        {g.items.length} variant{g.items.length === 1 ? '' : 's'}
                      </span>
                      <span className="fam-icons" aria-hidden="true">
                        {g.items.slice(0, 5).map((c) => (
                          <TypeIcon key={c.type} type={c.type} size={14} />
                        ))}
                      </span>
                    </button>
                  )}
                  {isOpen(g) && <div className="fam-items">{g.items.map(item)}</div>}
                </div>
              ),
            )}
          </section>
        ))}
        {groups.length === 0 && <p className="muted small">Nothing matches “{q}”.</p>}
      </div>
      <div className="lib-hint">+ inserts after the selected part (or before the output). Swap variants on the node itself.</div>
    </aside>
  );
}
