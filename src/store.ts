'use client';
import type { Connection, Edge, EdgeChangeset, Node, NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import type { LiveSnapshot } from './engine/live';
import { REGISTRY } from './engine/registry';
import { STAGES, evaluate } from './engine/curriculum';
import { simulate, type Design } from './engine/simulate';
import { IN_ID, OUT_ID, buildStageGraph } from './engine/stageDesign';
import { layoutColumns } from './engine/layout';
import { alignBoxes, distributeBoxes, snapBox, type AlignHow, type Box, type Guide } from './align';

/** Phone or tablet (the 900px touch-layout breakpoint in globals.css): panels start closed so the canvas gets the screen. */
export const isCompact = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
/** Set while Alt is held: a dragged part does not snap. */
export const dragMods = { free: false };
/** A part's box on the canvas, using its measured size once React Flow has measured it. */
const boxOf = (n: FlowNode): Box => ({ id: n.id, x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 272, h: n.measured?.height ?? n.height ?? 120 });
import { useProgress } from './progress';
import { TEMPLATES, Y_SCALE, materialize, type TourStep } from './engine/templates';
import { variantType, type Annotation } from './engine/templateModel';
import { useTemplates, type VariantDraft } from './templates';
import { fmtMs, fmtPct, fmtUsd } from './ui/format';
import type { Params, RunResult } from './engine/types';
import { ATTACH, isAttachEdge, isSide, portOf } from './engine/ports';
import { attachSide, canHost, parallelize } from './engine/attach';

/** text: a note's words or a section's name; editing: a note open for typing; color: a section's tint. */
export type NodeData = { type: string; params: Params; label?: string; text?: string; editing?: boolean; color?: string };
export type FlowNode = Node<NodeData, 'component' | 'note' | 'section'>;
/** Section tints (names map to colours in globals.css). */
export const SECTION_COLORS = ['grey', 'blue', 'green', 'amber', 'red', 'purple'] as const;

export type Mode = 'sandbox' | 'stage' | 'template';

interface State {
  mode: Mode;
  stageId: string | null;
  /** The template variant on the canvas in template mode. */
  editing: { tid: string; vid: string } | null;
  nodes: FlowNode[];
  edges: Edge[];
  selected: string | null;
  templateId: string;
  /** Name of a design opened from a file or share link (templateId is then 'file'). */
  designName: string;
  baselineRps: number;
  // live simulation
  playing: boolean;
  speed: number;
  snapshot: LiveSnapshot | null;
  resetToken: number;
  stepToken: number;
  // batch report
  result: RunResult | null;
  reportOpen: boolean;
  reporting: boolean;
  error: string | null;
  seed: number;
  // ui
  paletteOpen: boolean;
  /** Snapping guides shown while a part is dragged into line with others. */
  guides: Guide[];
  tourStep: number | null;
  // actions
  onNodesChange: (c: NodeChangeset<FlowNode>) => void;
  onEdgesChange: (c: EdgeChangeset<Edge>) => void;
  /** Add a note at a canvas point, open for typing; returns its id. */
  addNote: (pos: { x: number; y: number }, text?: string) => string;
  /** Set a note's words and close it for typing; a note left empty is removed. */
  setNoteText: (id: string, text: string) => void;
  /** Add a labelled area drawn behind the parts; returns its id. */
  addSection: (rect: { x: number; y: number; w: number; h: number }) => string;
  setSection: (id: string, patch: { text?: string; color?: string }) => void;
  /** Line up (or space evenly) the selected parts. */
  arrange: (how: AlignHow | 'spread-x' | 'spread-y') => void;
  onConnect: (c: Connection) => void;
  addComponent: (type: string, pos: { x: number; y: number }) => void;
  /** Add a part without dragging; in stage mode it is appended just before the stage output. */
  appendComponent: (type: string, fallbackPos: { x: number; y: number }) => void;
  updateParams: (id: string, patch: Params) => void;
  /** Swap a node to another variant of the same family, keeping its connections. */
  swapType: (id: string, type: string) => void;
  setLabel: (id: string, label: string) => void;
  remove: (id: string) => void;
  select: (id: string | null) => void;
  loadTemplate: (id: string) => void;
  /** Open a design from an .aisd file or a share link in the sandbox. */
  loadDesign: (design: VariantDraft, name: string, templateId?: string) => void;
  loadStage: (stageId: string, fresh?: boolean) => void;
  /** Open a template variant (its unsaved draft if there is one, unless `fresh`). */
  loadVariant: (tid: string, vid: string, fresh?: boolean) => void;
  setLoad: (rps: number) => void;
  setPlaying: (v: boolean) => void;
  setSpeed: (v: number) => void;
  reset: () => void;
  step: () => void;
  setSnapshot: (s: LiveSnapshot) => void;
  runReport: (open?: boolean) => void;
  setReportOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setTourStep: (v: number | null) => void;
  applyTour: (s: TourStep) => void;
}

let idCounter = 1;
/** A fresh node id. The counter restarts with each page load, so skip ids a loaded design (file, link, template) already uses. */
export const nextId = (type: string): string => {
  const taken = new Set(useStore.getState().nodes.map((n) => n.id));
  let id: string;
  do id = `${type.split('-')[0]}${idCounter++}`;
  while (taken.has(id));
  return id;
};

function fromTemplate(id: string) {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[0];
  const m = materialize(t);
  const nodes: FlowNode[] = m.nodes.map((n) => ({ id: n.id, type: 'component', position: n.position, data: { type: n.type, params: n.params, label: n.label } }));
  for (const [i, note] of (t.notes ?? []).entries())
    nodes.push({ id: `note-${i}`, type: 'note', position: { x: note.x, y: note.y * Y_SCALE }, data: { type: 'note', params: {}, text: note.text }, selectable: false, connectable: false });
  const traffic = m.nodes.find((n) => n.type === 'traffic');
  return {
    ...plugIn(nodes, m.edges.map<Edge>((e) => ({ ...e, type: 'flow' })), true),
    baselineRps: Number(traffic?.params.rps ?? 1),
  };
}

/** A sandbox example as it ships, in saved-design form (to tell an edited copy from the original). */
export function exampleVariant(id: string): VariantDraft {
  const t = fromTemplate(id);
  return canvasToVariant(t.nodes, t.edges);
}

export function toDesign(nodes: FlowNode[], edges: Edge[]): Design {
  return {
    nodes: nodes.filter((n) => n.type === 'component').map((n) => ({ id: n.id, type: n.data.type, params: n.data.params, label: n.data.label })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
  };
}

/** Designs saved before attachments chain tools and prompt caching between steps: plug them into their host and
 *  give caches their hit branch (see attach.ts). `move` (our own examples, not hand-laid designs) also closes the
 *  gaps and sets attachments out beside their host; notes and sections follow. */
function plugIn(nodes: FlowNode[], edges: Edge[], move = false): { nodes: FlowNode[]; edges: Edge[] } {
  const parts = nodes.filter((n) => n.type === 'component').map((n) => ({ id: n.id, type: n.data.type, x: n.position.x, y: n.position.y }));
  const r = parallelize(parts, edges, (e) => ({ ...e, type: 'flow' }) as Edge, { move });
  if (!r) return { nodes, edges };
  const moved = nodes.map((n) => {
    const at = r.at.get(n.id);
    if (at) return { ...n, position: at };
    let { x } = n.position;
    let w = n.width;
    for (const s of r.shifts) {
      if (x >= s.fromX) x -= s.by;
      else if (w !== undefined && x + w > s.fromX) w = Math.max(200, w - s.by); // a section the gap ran through
    }
    return x === n.position.x && w === n.width ? n : { ...n, position: { x, y: n.position.y }, width: w };
  });
  return { nodes: moved, edges: r.edges };
}

function fromStage(stageId: string, fresh = false) {
  const stage = STAGES.find((s) => s.id === stageId)!;
  const draft = fresh ? undefined : useProgress.getState().drafts[stageId];
  if (draft) {
    // drafts may reference saved components that were deleted since
    const ok = draft.nodes.every((n) => n.type !== 'component' || REGISTRY[n.data.type]);
    if (ok) return { ...plugIn(draft.nodes.map((n) => lock(n.data.editing ? { ...n, data: { ...n.data, editing: false } } : n)).filter((n) => n.type !== 'note' || (n.data.text ?? '').trim()), draft.edges), baselineRps: Number(stage.traffic.rps) };
  }
  const g = buildStageGraph(stage, stage.starter, stage.starterEdges, () => undefined);
  // the curriculum's hand-set positions are too close for readable connections: lay the starter out in columns
  const at = layoutColumns(g.nodes.map((n) => n.id), g.edges.map(([s, t]) => [s, t]), { last: OUT_ID });
  const nodes: FlowNode[] = g.nodes.map((n) => lock({ id: n.id, type: 'component', position: at.get(n.id) ?? { x: n.x, y: n.y }, data: { type: n.type, params: { ...(REGISTRY[n.type]?.defaults ?? {}), ...(n.params ?? {}) } } }));
  const edges: Edge[] = g.edges.map(([s, t, h], i) => ({ id: `e${i}-${s}-${t}`, source: s, target: t, sourceHandle: h ?? REGISTRY[g.nodes.find((n) => n.id === s)!.type]?.outputs[0]?.id, type: 'flow' }));
  return { ...plugIn(nodes, edges, true), baselineRps: Number(stage.traffic.rps) };
}

/** Template variant (or its draft) → canvas nodes; In/Out boundary nodes cannot be deleted. */
export function fromVariant(tid: string, vid: string, fresh = false) {
  const ts = useTemplates.getState();
  const v = ts.templates.find((t) => t.id === tid)?.variants.find((x) => x.id === vid);
  if (!v) return null;
  return fromVariantDraft((!fresh && ts.drafts[variantType(tid, vid)]) || v);
}

/** A saved variant (or draft) → canvas nodes and edges. */
export function fromVariantDraft(src: VariantDraft) {
  const parts: FlowNode[] = src.nodes.map((n) => lock({ id: n.id, type: 'component', position: { x: n.x, y: n.y }, data: { type: n.type, params: { ...(REGISTRY[n.type]?.defaults ?? {}), ...n.params }, label: n.label } }));
  const sections: FlowNode[] = [];
  const notes: FlowNode[] = [];
  for (const [i, a] of (src.annotations ?? []).entries()) {
    if (a.kind === 'section') sections.push({ id: `section-${i}`, type: 'section', position: { x: a.x, y: a.y }, width: a.w ?? 400, height: a.h ?? 300, zIndex: -1, connectable: false, data: { type: 'section', params: {}, text: a.text, color: a.color } });
    else if (a.text.trim()) notes.push({ id: `note-${i}`, type: 'note', position: { x: a.x, y: a.y }, data: { type: 'note', params: {}, text: a.text }, connectable: false });
  }
  // sections first, in saved order, so later ones draw over earlier ones and parts draw over all of them
  const nodes = [...sections, ...parts, ...notes];
  const edges: Edge[] = src.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? REGISTRY[src.nodes.find((n) => n.id === e.source)?.type ?? '']?.outputs[0]?.id, targetHandle: e.targetHandle ?? null, type: 'flow' }));
  const traffic = src.nodes.find((n) => REGISTRY[n.type]?.isSource);
  return { ...plugIn(nodes, edges), baselineRps: Number(traffic?.params.rps ?? REGISTRY.traffic.defaults.rps ?? 1) };
}

/** The canvas as a template variant: nodes, edges, notes. */
export function canvasToVariant(nodes: FlowNode[], edges: Edge[]): VariantDraft {
  return {
    nodes: nodes.filter((n) => n.type === 'component').map((n) => ({ id: n.id, type: n.data.type, params: n.data.params, label: n.data.label, x: n.position.x, y: n.position.y })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}) })),
    annotations: nodes.flatMap((n): Annotation[] =>
      n.type === 'note'
        ? (n.data.text ?? '').trim()
          ? [{ x: n.position.x, y: n.position.y, text: n.data.text ?? '' }]
          : []
        : n.type === 'section'
          ? [{ kind: 'section', x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 400, h: n.measured?.height ?? n.height ?? 300, text: n.data.text ?? '', ...(n.data.color ? { color: n.data.color } : {}) }]
          : [],
    ),
  };
}

/** Headline live numbers saved with a variant. */
export function liveMetrics(snap: LiveSnapshot | null): { label: string; value: string }[] {
  if (!snap) return [];
  const s = snap.system;
  const out = [
    { label: 'p99', value: fmtMs(s.p99) },
    { label: '$/hour', value: fmtUsd(s.spendPerHr) },
    { label: 'failing', value: fmtPct(s.failing) },
  ];
  if (s.accuracy > 0) out.unshift({ label: 'accuracy', value: fmtPct(s.accuracy) });
  return out;
}

const lock = (n: FlowNode): FlowNode => (n.id === IN_ID || n.id === OUT_ID ? { ...n, deletable: false } : n);

export const useStore = create<State>((set, get) => ({
  ...fromTemplate('selfhost'),
  mode: 'sandbox',
  stageId: null,
  editing: null,
  selected: null,
  templateId: 'selfhost',
  designName: '',
  playing: true,
  speed: 1,
  snapshot: null,
  resetToken: 0,
  stepToken: 0,
  result: null,
  reportOpen: false,
  reporting: false,
  error: null,
  seed: 42,
  paletteOpen: !isCompact(),
  tourStep: isCompact() ? null : 0,

  guides: [],
  onNodesChange: (c) => {
    const prevNodes = get().nodes;
    let nodes = c.applyTo(prevNodes);
    // a dragged section carries along every part, note and smaller section that sits wholly inside it
    // only real drags carry contents: resizing from the left or top edge also sends position changes, without `dragging`
    const secMoves = c.getByType('position').filter((p) => p.position && typeof p.dragging === 'boolean' && prevNodes.find((n) => n.id === p.id)?.type === 'section');
    for (const m of secMoves) {
      const sec = prevNodes.find((n) => n.id === m.id)!;
      const dx = m.position!.x - sec.position.x, dy = m.position!.y - sec.position.y;
      if (!dx && !dy) continue;
      const r = boxOf(sec);
      const moved = new Set(c.getByType('position').map((p) => p.id));
      const inside = new Set(prevNodes.filter((n) => n.id !== sec.id && !moved.has(n.id) && (() => { const b = boxOf(n); return b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h; })()).map((n) => n.id));
      if (inside.size) nodes = nodes.map((n) => (inside.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n));
    }
    if (secMoves.length) {
      set({ nodes, ...(get().guides.length ? { guides: [] } : {}) });
      return;
    }
    // drag moves carry dragging: true, and the drop itself dragging: false; keyboard nudges carry neither
    const drags = c.getByType('position').filter((p) => typeof p.dragging === 'boolean' && p.position);
    // a single part being dragged snaps into line with the others; hold Alt to place it freely
    if (drags.length === 1 && !dragMods.free) {
      const id = drags[0].id;
      const moving = nodes.find((n) => n.id === id);
      if (moving) {
        const s = snapBox(boxOf(moving), nodes.filter((n) => n.id !== id && n.type === 'component').map(boxOf));
        if (s.x !== moving.position.x || s.y !== moving.position.y) nodes = nodes.map((n) => (n.id === id ? { ...n, position: { x: s.x, y: s.y } } : n));
        set({ nodes, guides: drags[0].dragging ? s.guides : [] });
        return;
      }
    }
    set({ nodes, ...(get().guides.length ? { guides: [] } : {}) });
  },
  addNote: (pos, text = '') => {
    const id = nextId('note');
    const nodes = get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
    set({ nodes: [...nodes, { id, type: 'note', position: pos, data: { type: 'note', params: {}, text, editing: true }, selected: true, connectable: false }], selected: null });
    return id;
  },
  setNoteText: (id, text) => {
    const t = text.trim();
    if (!t) set({ nodes: get().nodes.filter((n) => n.id !== id) });
    else set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, text: t, editing: false } } : n)) });
  },
  addSection: ({ x, y, w, h }) => {
    const id = nextId('section');
    const count = get().nodes.filter((n) => n.type === 'section').length;
    const nodes = get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
    const sec: FlowNode = { id, type: 'section', position: { x, y }, width: w, height: h, zIndex: -1, connectable: false, selected: true, data: { type: 'section', params: {}, text: `Section ${count + 1}`, color: SECTION_COLORS[count % SECTION_COLORS.length] } };
    // sections go first so parts draw on top of them
    set({ nodes: [sec, ...nodes], selected: null });
    return id;
  },
  setSection: (id, patch) => set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }),
  arrange: (how) => {
    const picked = get().nodes.filter((n) => n.selected && n.type === 'component');
    const boxes = picked.map(boxOf);
    const at = how === 'spread-x' ? distributeBoxes(boxes, 'x') : how === 'spread-y' ? distributeBoxes(boxes, 'y') : alignBoxes(boxes, how);
    if (at.size) set({ nodes: get().nodes.map((n) => (at.has(n.id) ? { ...n, position: at.get(n.id)! } : n)) });
  },
  onEdgesChange: (c) => set({ edges: c.applyTo(get().edges) }),
  onConnect: (c) => {
    if (c.source === c.target) return;
    const typeOf = (id: string) => get().nodes.find((n) => n.id === id)?.data.type ?? '';
    // a tool or prompt cache plugs into its host, whichever end the line was dragged from; one host per part
    const plugs = canHost(typeOf(c.target), typeOf(c.source)) ? true : canHost(typeOf(c.source), typeOf(c.target)) ? false : null;
    if (plugs !== null) {
      const [host, part, hostHandle] = plugs ? [c.source, c.target, c.sourceHandle] : [c.target, c.source, c.targetHandle];
      const side = hostHandle === 'top' || hostHandle === 'bottom' ? hostHandle : attachSide(typeOf(part));
      const kept = get().edges.filter((e) => !(e.target === part && isAttachEdge(e)));
      set({ edges: [...kept, { id: `att-${host}-${part}-${Date.now()}`, source: host, sourceHandle: side, target: part, targetHandle: ATTACH, type: 'flow' }] });
      return;
    }
    // one edge per output port, whichever side it leaves from: replace existing
    const first = REGISTRY[typeOf(c.source)]?.outputs[0]?.id ?? null;
    const port = (h: string | null | undefined) => portOf(h) ?? first;
    const edges = get().edges.filter((e) => isAttachEdge(e) || !(e.source === c.source && port(e.sourceHandle) === port(c.sourceHandle)));
    set({ edges: [...edges, { ...c, type: 'flow', id: `e-${c.source}-${c.sourceHandle}-${c.target}-${Date.now()}` }] });
  },
  addComponent: (type, pos) => {
    const def = REGISTRY[type];
    if (!def) return;
    if (get().mode === 'stage' && (def.isSource || def.isSink)) {
      set({ error: 'This stage already has its input and output.' });
      return;
    }
    // templates: one input and one output each; a deleted response (system templates) can be put back
    if (get().mode === 'template' && def.isSink && get().nodes.some((n) => n.type === 'component' && REGISTRY[n.data.type]?.isSink)) {
      set({ error: 'This template already has its output.' });
      return;
    }
    if (def.isSource && get().nodes.some((n) => n.type === 'component' && REGISTRY[n.data.type]?.isSource)) {
      set({ error: 'Only one traffic source per design (for now).' });
      return;
    }
    const id = nextId(type);
    set({ nodes: [...get().nodes, { id, type: 'component', position: pos, data: { type, params: { ...def.defaults } } }], selected: id });
  },
  appendComponent: (type, fallbackPos) => {
    const def = REGISTRY[type];
    if (!def) return;
    const { nodes, edges, selected } = get();
    const comps = nodes.filter((n) => n.type === 'component');
    // sidecars sit beside the request path: park them in a row under the design
    if (def.sidecar) {
      const path = comps.filter((n) => !REGISTRY[n.data.type]?.sidecar);
      const side = comps.filter((n) => REGISTRY[n.data.type]?.sidecar);
      const minX = Math.min(0, ...path.map((n) => n.position.x));
      const maxY = Math.max(0, ...path.map((n) => n.position.y));
      return get().addComponent(type, { x: minX + (side.length % 8) * 250, y: maxY + 240 + Math.floor(side.length / 8) * 120 });
    }
    // tools and prompt caching plug into a host (the selected one if it fits, else the first that does)
    if (def.attach) {
      const host = comps.find((n) => n.id === selected && canHost(type, n.data.type)) ?? comps.find((n) => canHost(type, n.data.type) && REGISTRY[n.data.type]?.attach === undefined && (def.attach === 'model' || !REGISTRY[n.data.type]?.isModel)) ?? comps.find((n) => canHost(type, n.data.type));
      if (!host) return get().addComponent(type, fallbackPos);
      const side = attachSide(type);
      const already = edges.filter((e) => e.source === host.id && isAttachEdge(e) && e.sourceHandle === side).length;
      const before = new Set(nodes.map((n) => n.id));
      get().addComponent(type, { x: host.position.x + already * 40, y: host.position.y + (side === 'top' ? -1 : 1) * 240 * (already + 1) });
      const added = get().nodes.find((n) => !before.has(n.id));
      if (added) set({ edges: [...get().edges, { id: `att-${host.id}-${added.id}-${Date.now()}`, source: host.id, sourceHandle: side, target: added.id, targetHandle: ATTACH, type: 'flow' }] });
      return;
    }
    // insert after the selected part, otherwise just before the output
    const isSink = (id: string) => !!REGISTRY[nodes.find((n) => n.id === id)?.data.type ?? '']?.isSink;
    const into = (selected && edges.find((e) => e.source === selected)) || edges.find((e) => isSink(e.target));
    const src = into ? nodes.find((n) => n.id === into.source) : undefined;
    if (!into || !src || !def.inputs) return get().addComponent(type, fallbackPos);
    const before = new Set(nodes.map((n) => n.id));
    const at = { x: src.position.x + 400, y: src.position.y };
    get().addComponent(type, at);
    const added = get().nodes.find((n) => !before.has(n.id));
    if (!added) return;
    const outPort = def.outputs[0]?.id;
    set({
      // make room: everything to the right on the same row slides over one slot
      nodes: get().nodes.map((n) =>
        n.id !== added.id && n.type === 'component' && !REGISTRY[n.data.type]?.sidecar && n.position.x > src.position.x + 5 && Math.abs(n.position.y - src.position.y) < 200
          ? { ...n, position: { x: n.position.x + 400, y: n.position.y } }
          : n,
      ),
      edges: [
        ...get().edges.filter((e) => e.id !== into.id),
        { id: `e-${into.source}-${added.id}-${Date.now()}`, source: into.source, sourceHandle: into.sourceHandle, target: added.id, type: 'flow' },
        ...(outPort ? [{ id: `e-${added.id}-${into.target}-${Date.now()}`, source: added.id, sourceHandle: outPort, target: into.target, targetHandle: into.targetHandle, type: 'flow' }] : []),
      ],
    });
  },
  swapType: (id, type) => {
    const def = REGISTRY[type];
    if (!def) return;
    const keys = new Set(def.params.map((p) => p.key));
    const outs = def.outputs.map((o) => o.id);
    set({
      nodes: get().nodes.map((n) => {
        if (n.id !== id) return n;
        const kept = Object.fromEntries(Object.entries(n.data.params).filter(([k]) => keys.has(k)));
        return { ...n, data: { ...n.data, type, label: undefined, params: { ...def.defaults, ...kept } } };
      }),
      edges: get()
        .edges.filter((e) => e.source !== id || outs.length === 1 || outs.includes(e.sourceHandle ?? ''))
        .filter((e) => e.target !== id || def.inputs)
        // a line on a side stays on that side; one on the old part's right-hand port moves to the new one's
        .map((e) => (e.source === id && outs.length === 1 && !isSide(e.sourceHandle) ? { ...e, sourceHandle: outs[0] } : e))
        .map((e) => (e.target === id && e.targetHandle && !isSide(e.targetHandle) && !isAttachEdge(e) ? { ...e, targetHandle: outs.length === 1 ? outs[0] : outs.length === 0 ? 'right' : null } : e)),
    });
  },
  updateParams: (id, patch) => set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, params: { ...n.data.params, ...patch } } } : n)) }),
  setLabel: (id, label) => set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, label: label || undefined } } : n)) }),
  remove: (id) => (get().mode !== 'sandbox' && (id === IN_ID || id === OUT_ID) ? undefined : set({ nodes: get().nodes.filter((n) => n.id !== id), edges: get().edges.filter((e) => e.source !== id && e.target !== id), selected: null })),
  select: (id) => set({ selected: id }),
  loadVariant: (tid, vid, fresh) => {
    const g = fromVariant(tid, vid, fresh);
    if (!g) return set({ error: 'That template variant no longer exists.' });
    set({ ...g, mode: 'template', stageId: null, editing: { tid, vid }, selected: null, result: null, reportOpen: false, tourStep: null, resetToken: get().resetToken + 1, playing: true });
  },
  loadStage: (stageId, fresh) => set({ ...fromStage(stageId, fresh), mode: 'stage', editing: null, stageId, selected: null, result: null, reportOpen: false, tourStep: null, resetToken: get().resetToken + 1, playing: true }),
  loadTemplate: (id) => set({ ...fromTemplate(id), mode: 'sandbox', editing: null, stageId: null, templateId: id, selected: null, result: null, reportOpen: false, tourStep: TEMPLATES.find((t) => t.id === id)?.tour?.length && !isCompact() ? 0 : null, resetToken: get().resetToken + 1, playing: true }),
  loadDesign: (design, name, templateId = 'file') => set({ ...fromVariantDraft(design), mode: 'sandbox', editing: null, stageId: null, templateId, designName: name, selected: null, result: null, reportOpen: false, tourStep: null, resetToken: get().resetToken + 1, playing: true }),
  setLoad: (rps) => {
    const src = get().nodes.find((n) => n.type === 'component' && REGISTRY[n.data.type]?.isSource);
    if (src) get().updateParams(src.id, { rps: +rps.toPrecision(3) });
  },
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  reset: () => set({ resetToken: get().resetToken + 1, snapshot: null }),
  step: () => set({ stepToken: get().stepToken + 1, playing: false }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setReportOpen: (reportOpen) => set({ reportOpen }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setTourStep: (tourStep) => set({ tourStep }),
  applyTour: (s) => {
    const a = s.action;
    if (!a) return;
    if (a.load !== undefined) get().setLoad(a.load);
    if (a.patch) get().updateParams(a.patch.node, a.patch.params);
    if (a.select) set({ selected: a.select });
  },

  runReport: (open = true) => {
    const { nodes, edges, seed } = get();
    set({ reporting: true, error: null, reportOpen: open || get().reportOpen });
    setTimeout(() => {
      try {
        const result = simulate(toDesign(nodes, edges), seed);
        set({ result, reporting: false });
        const { mode, stageId } = get();
        const stage = stageId ? STAGES.find((x) => x.id === stageId) : undefined;
        if (mode === 'stage' && stage) {
          const ev = evaluate(stage, result);
          useProgress.getState().setResult(stage.id, { at: Date.now(), passed: ev.every((e) => e.pass), values: Object.fromEntries(ev.map((e) => [e.target.id, e.value])) });
        }
      } catch (err) {
        set({ error: (err as Error).message, reporting: false, reportOpen: false });
        return;
      }
    }, 30);
  },
}));

// Development-only handle for automated UI testing.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  (window as unknown as { __aisd: unknown }).__aisd = { useStore };
}
