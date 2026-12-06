// Canvas editing: undo/redo history, copy/cut/paste, select all, duplicate.
// History watches the store: any change to the design (parts, positions, sizes, wires) becomes one step once
// things settle; a drag is a single step; selection alone is not a step; opening a design starts afresh.
import type { Edge } from '@xyflow/react';
import { nextId, useStore, type FlowNode } from './store';

type Snap = { nodes: FlowNode[]; edges: Edge[] };
const LIMIT = 100;
const SETTLE_MS = 300;

let undoStack: Snap[] = [];
let redoStack: Snap[] = [];
let committed: Snap | null = null;
let committedKey = '';
let applying = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let token = -1;

/** What counts as the design for history: not selection, not measuring, not dragging flags. */
// a note still empty (being written) is not part of the design yet; `editing` is a view state, not history
const isBlankNote = (n: FlowNode) => n.type === 'note' && !(n.data.text ?? '').trim();
function keyOf(s: Snap): string {
  return JSON.stringify([
    s.nodes.filter((n) => !isBlankNote(n)).map((n) => [n.id, n.type, Math.round(n.position.x), Math.round(n.position.y), n.width, n.height, { ...n.data, editing: undefined }]),
    s.edges.map((e) => [e.id, e.source, e.target, e.sourceHandle, e.targetHandle]),
  ]);
}
// selection is kept with each step (so a redo leaves the redone parts selected) but never makes a step itself
const clean = (s: Snap): Snap => ({ nodes: s.nodes.filter((n) => !isBlankNote(n)).map((n) => (n.dragging || n.data.editing ? { ...n, dragging: false, data: { ...n.data, editing: false } } : n)), edges: s.edges });
const current = (): Snap => ({ nodes: useStore.getState().nodes, edges: useStore.getState().edges });

function reset() {
  undoStack = [];
  redoStack = [];
  committed = clean(current());
  committedKey = keyOf(committed);
}

/** Record the change since the last step, if the design changed and nothing is mid-drag. */
export function flushHistory() {
  clearTimeout(timer);
  const st = useStore.getState();
  if (st.resetToken !== token) {
    token = st.resetToken;
    reset();
    return;
  }
  if (st.nodes.some((n) => n.dragging)) return;
  const now = current();
  const k = keyOf(now);
  if (k === committedKey) return;
  if (committed) undoStack.push(committed);
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack = [];
  committed = clean(now);
  committedKey = k;
}

/** Start watching the store. Returns a function that stops it. */
export function initHistory(): () => void {
  token = useStore.getState().resetToken;
  reset();
  const unsub = useStore.subscribe((s, prev) => {
    if (applying) return;
    if (s.resetToken !== token) return flushHistory();
    if (s.nodes === prev.nodes && s.edges === prev.edges) return;
    clearTimeout(timer);
    timer = setTimeout(flushHistory, SETTLE_MS);
  });
  return () => {
    unsub();
    clearTimeout(timer);
  };
}

function apply(s: Snap) {
  applying = true;
  useStore.setState({ nodes: s.nodes, edges: s.edges, selected: null });
  applying = false;
  committed = clean(s);
  committedKey = keyOf(s);
}
export function undo() {
  flushHistory();
  const prev = undoStack.pop();
  if (!prev || !committed) return;
  redoStack.push(committed);
  apply(prev);
}
export function redo() {
  flushHistory();
  const next = redoStack.pop();
  if (!next || !committed) return;
  undoStack.push(committed);
  apply(next);
}
export const historySize = () => undoStack.length;

// ------------------------------------------------------------------ clipboard
const MIME = 'aisd/parts';
let clip: Snap | null = null;
let pasteCount = 0;

/** The selected parts that may be copied (never a stage's In and Out), and the wires between them. */
function selection(): Snap {
  const { nodes, edges } = useStore.getState();
  const picked = nodes.filter((n) => n.selected && n.deletable !== false);
  const ids = new Set(picked.map((n) => n.id));
  return { nodes: picked, edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}

export function selectAll() {
  const { nodes, edges } = useStore.getState();
  useStore.setState({ nodes: nodes.map((n) => ({ ...n, selected: true })), edges: edges.map((e) => ({ ...e, selected: true })) });
}

export async function copySelection() {
  const s = selection();
  if (!s.nodes.length) return;
  clip = JSON.parse(JSON.stringify(s)) as Snap;
  pasteCount = 0;
  // other tabs can paste too; failing to reach the system clipboard is fine
  try {
    await navigator.clipboard?.writeText(JSON.stringify({ format: MIME, ...clip }));
  } catch {
    /* no clipboard permission */
  }
}

function insert(src: Snap, offset: number) {
  const { nodes, edges } = useStore.getState();
  const map = new Map<string, string>();
  const added = src.nodes.map((n) => {
    const id = nextId(n.type === 'component' ? n.data.type : (n.type ?? 'note'));
    map.set(n.id, id);
    return { ...n, id, selected: true, dragging: false, deletable: undefined, position: { x: n.position.x + offset, y: n.position.y + offset } } as FlowNode;
  });
  const wires = src.edges.map((e) => ({ ...e, id: `e-${map.get(e.source)}-${map.get(e.target)}-${Math.random().toString(36).slice(2, 7)}`, source: map.get(e.source)!, target: map.get(e.target)!, selected: false }));
  useStore.setState({ nodes: [...nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...added], edges: [...edges.map((e) => (e.selected ? { ...e, selected: false } : e)), ...wires] });
}

export function cutSelection() {
  const s = selection();
  if (!s.nodes.length) return;
  void copySelection();
  pasteCount = -1; // a cut pastes back in place
  const ids = new Set(s.nodes.map((n) => n.id));
  const { nodes, edges } = useStore.getState();
  useStore.setState({ nodes: nodes.filter((n) => !ids.has(n.id)), edges: edges.filter((e) => !ids.has(e.source) && !ids.has(e.target)), selected: null });
}

export const hasClip = () => !!clip?.nodes.length;
export const clearClip = () => {
  clip = null;
};

/**
 * Paste what the browser's paste event carries: parts copied in any tab (our JSON on the clipboard) win;
 * otherwise what was copied in this tab. Returns whether anything was pasted.
 */
export function pasteText(text: string | null | undefined): boolean {
  try {
    const data = text ? JSON.parse(text) : null;
    if (data?.format === MIME && Array.isArray(data.nodes) && data.nodes.length) {
      if (JSON.stringify(data.nodes) !== JSON.stringify(clip?.nodes)) {
        clip = { nodes: data.nodes, edges: data.edges ?? [] };
        pasteCount = 0;
      }
      paste();
      return true;
    }
  } catch {
    /* not our JSON: fall back to this tab's copy */
  }
  if (!hasClip()) return false;
  paste();
  return true;
}

export function paste() {
  if (!clip?.nodes.length) return;
  pasteCount++;
  insert(clip, 40 * pasteCount);
}

export function duplicate() {
  const s = selection();
  if (s.nodes.length) insert(s, 40);
}
