'use client';
import { useReactFlow } from '@xyflow/react';
import { ChevronDown, ChevronLeft, ChevronRight, PanelLeftOpen, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { STAGES } from '../engine/curriculum';
import { CATEGORIES, COMPONENTS, FAMILIES } from '../engine/registry';
import { CATEGORY_COLOR, LAYER_LABEL, type ComponentDef } from '../engine/types';
import { useProgress } from '../progress';
import { useStore } from '../store';
import { TypeIcon } from './icons';

const HIDDEN_IN_SANDBOX = new Set(['stage-out']);

/** Which components the palette offers in the current mode. */
export function useAvailable(): ComponentDef[] {
  const mode = useStore((s) => s.mode);
  const stageId = useStore((s) => s.stageId);
  const saved = useProgress((s) => s.saved);
  return useMemo(() => {
    void saved; // re-evaluate when components are saved
    if (mode === 'stage') {
      const stage = STAGES.find((s) => s.id === stageId);
      if (!stage) return [];
      return COMPONENTS.filter((c) => stage.palette.includes(c.type) || (c.stageId && stage.usesSaved.includes(c.stageId)));
    }
    return COMPONENTS.filter((c) => !HIDDEN_IN_SANDBOX.has(c.type));
  }, [mode, stageId, saved]);
}

/** Variants of the same family that are available right now (for the in-node switcher). */
export function useSiblings(def: ComponentDef | undefined): ComponentDef[] {
  const available = useAvailable();
  return useMemo(() => (def?.family && def.family !== 'io' && def.family !== 'reliability' ? available.filter((c) => c.family === def.family && c.category === def.category && c.category !== 'Saved') : []), [available, def]);
}

interface Group {
  key: string;
  name: string;
  blurb: string;
  items: ComponentDef[];
}

export function Library() {
  const [q, setQ] = useState('');
  const [open, setOpenFam] = useState<Record<string, boolean>>({});
  const select = useStore((s) => s.select);
  const paletteOpen = useStore((s) => s.paletteOpen);
  const setOpen = useStore((s) => s.setPaletteOpen);
  const mode = useStore((s) => s.mode);
  const available = useAvailable();
  const append = useStore((s) => s.appendComponent);
  const { screenToFlowPosition, setCenter, getZoom } = useReactFlow();
  const add = (type: string) => {
    append(type, screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }));
    // follow the build: glide the camera to the part just added
    const st = useStore.getState();
    const n = st.nodes.find((x) => x.id === st.selected);
    if (n) setCenter(n.position.x + 136, n.position.y + 60, { zoom: Math.max(0.7, getZoom()), duration: 450 });
  };
  const searching = q.trim().length > 0;

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const hit = (c: ComponentDef) => !s || `${c.name} ${c.blurb} ${c.category} ${c.family ? FAMILIES[c.family]?.name : ''}`.toLowerCase().includes(s);
    const out: { cat: (typeof CATEGORIES)[number]; groups: Group[] }[] = [];
    for (const cat of CATEGORIES) {
      const items = available.filter((c) => c.category === cat && hit(c));
      if (!items.length) continue;
      const byFam = new Map<string, Group>();
      for (const c of items) {
        const key = cat === 'Saved' ? `saved-${c.stageId}` : `${cat}:${c.family ?? c.type}`;
        const fam = c.family ? FAMILIES[c.family] : undefined;
        if (!byFam.has(key)) byFam.set(key, { key, name: cat === 'Saved' ? 'Saved' : fam?.name ?? c.name, blurb: fam?.blurb ?? c.blurb, items: [] });
        byFam.get(key)!.items.push(c);
      }
      out.push({ cat, groups: [...byFam.values()] });
    }
    return out;
  }, [q, available]);

  if (!paletteOpen)
    return (
      <button className="float sketch-card palette-toggle" onClick={() => setOpen(true)}>
        <PanelLeftOpen size={18} aria-hidden="true" /> Parts
      </button>
    );

  const item = (c: ComponentDef) => (
    <div
      key={c.type}
      className={`lib-item ${c.category === 'Saved' ? 'is-saved' : ''}`}
      draggable
      tabIndex={0}
      role="button"
      aria-label={`${c.name}: drag onto the canvas or press Enter to add it`}
      style={{ ['--c' as string]: CATEGORY_COLOR[c.category] }}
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
          {mode === 'stage' ? 'Parts for this stage' : 'All parts'} <em>{available.length}</em>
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
              g.items.length === 1 && cat !== 'Saved' ? (
                item(g.items[0])
              ) : (
                <div key={g.key} className={`fam ${open[g.key] || searching || cat === 'Saved' ? 'open' : ''}`}>
                  {cat !== 'Saved' && (
                    <button className="fam-head" aria-expanded={!!(open[g.key] || searching)} onClick={() => setOpenFam({ ...open, [g.key]: !open[g.key] })} title={g.blurb}>
                      {open[g.key] || searching ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                      <span className="fam-name">{g.name}</span>
                      <span className="fam-count">{g.items.length} variants</span>
                      <span className="fam-icons" aria-hidden="true">
                        {g.items.slice(0, 5).map((c) => (
                          <TypeIcon key={c.type} type={c.type} size={14} />
                        ))}
                      </span>
                    </button>
                  )}
                  {(open[g.key] || searching || cat === 'Saved') && <div className="fam-items">{g.items.map(item)}</div>}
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
