// The sandbox's autosave in the browser (localStorage, through the progress store): each example keeps its own
// edited copy, an opened file or link is kept as 'file', and the sandbox reopens on whichever was open last.
import { checkDesign } from './designFile';
import { TEMPLATES } from './engine/templates';
import { useProgress } from './progress';
import { canvasToVariant, exampleVariant, useStore } from './store';

export const OPENED = 'file';

/** Opens an example (or the opened design) with its saved edits, if any. False if there was nothing to open. */
export function openSandbox(id: string): boolean {
  const p = useProgress.getState();
  const saved = p.sandbox.drafts[id];
  const r = saved ? checkDesign(saved.design, saved.name ?? '') : null;
  if (r?.ok) {
    useStore.getState().loadDesign(r.design, id === OPENED ? r.name : '', id);
    p.saveSandbox(id);
    return true;
  }
  // a save that no longer opens (say, it uses a part deleted since) is dropped, never shown half-broken
  if (saved) p.saveSandbox(id, null);
  if (id === OPENED || !TEMPLATES.some((t) => t.id === id)) return false;
  useStore.getState().loadTemplate(id);
  useProgress.getState().saveSandbox(id);
  return true;
}

/** Back to the example as it ships: its saved edits are dropped. */
export function resetSandbox(id: string) {
  useProgress.getState().saveSandbox(id, null);
  useStore.getState().loadTemplate(id);
}

/** Saves the canvas now: an example only while it differs from the original. */
export function saveSandboxNow() {
  const st = useStore.getState();
  if (st.mode !== 'sandbox') return;
  const id = st.templateId;
  const now = canvasToVariant(st.nodes.map((n) => ({ ...n, selected: false })), st.edges);
  if (id === OPENED) useProgress.getState().saveSandbox(id, now, st.designName);
  else useProgress.getState().saveSandbox(id, JSON.stringify(now) === JSON.stringify(exampleVariant(id)) ? null : now);
}

/** Autosave while the sandbox is open: after each pause in editing. Returns the unsubscribe. */
export function autosaveSandbox(): () => void {
  let t = 0;
  const unsub = useStore.subscribe((s, prev) => {
    if (s.nodes === prev.nodes && s.edges === prev.edges && s.templateId === prev.templateId) return;
    clearTimeout(t);
    t = window.setTimeout(() => {
      t = 0;
      saveSandboxNow();
    }, 500);
  });
  // leaving the page mid-pause still saves
  const flush = () => {
    if (t) saveSandboxNow();
  };
  window.addEventListener('pagehide', flush);
  return () => {
    unsub();
    clearTimeout(t);
    window.removeEventListener('pagehide', flush);
  };
}
