'use client';
import type { Edge } from '@xyflow/react';
import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { registerComposite, unregisterComposite, type SavedComponent } from './engine/composite';
import { STAGES } from './engine/curriculum';
import type { FlowNode } from './store';
import { hydrateTemplates, type VariantDraft } from './templates';

export interface StageResult {
  at: number;
  values: Record<string, number>;
  passed: boolean;
}

/** The sandbox's autosave: an edited copy per example (or 'file' for an opened design), and which was open last. */
export interface SandboxSaves {
  last: string | null;
  drafts: Record<string, { name?: string; design: VariantDraft }>;
}

interface Progress {
  hydrated: boolean;
  saved: SavedComponent[];
  cleared: string[];
  drafts: Record<string, { nodes: FlowNode[]; edges: Edge[] }>;
  results: Record<string, StageResult>;
  sandbox: SandboxSaves;
  addSaved: (c: SavedComponent) => void;
  removeSaved: (id: string) => void;
  clear: (stageId: string) => void;
  saveDraft: (stageId: string, nodes: FlowNode[], edges: Edge[]) => void;
  dropDraft: (stageId: string) => void;
  setResult: (stageId: string, r: StageResult) => void;
  /** Remember which sandbox example is open; with a design, keep its edits (null drops them). */
  saveSandbox: (id: string, design?: VariantDraft | null, name?: string) => void;
  reset: () => void;
}

export const useProgress = create<Progress>()(
  persist(
    (set, get) => ({
      hydrated: false,
      saved: [],
      cleared: [],
      drafts: {},
      results: {},
      sandbox: { last: null, drafts: {} },
      addSaved: (c) => {
        registerComposite(c);
        set({ saved: [...get().saved, c] });
      },
      removeSaved: (id) => {
        unregisterComposite(id);
        set({ saved: get().saved.filter((s) => s.id !== id) });
      },
      clear: (stageId) => {
        if (!get().cleared.includes(stageId)) set({ cleared: [...get().cleared, stageId] });
      },
      saveDraft: (stageId, nodes, edges) => set({ drafts: { ...get().drafts, [stageId]: { nodes, edges } } }),
      dropDraft: (stageId) => {
        const d = { ...get().drafts };
        delete d[stageId];
        set({ drafts: d });
      },
      setResult: (stageId, r) => set({ results: { ...get().results, [stageId]: r } }),
      saveSandbox: (id, design, name) => {
        const drafts = { ...get().sandbox.drafts };
        if (design) drafts[id] = { design, ...(name ? { name } : {}) };
        else if (design === null) delete drafts[id];
        set({ sandbox: { last: id, drafts } });
      },
      reset: () => {
        for (const s of get().saved) unregisterComposite(s.id);
        set({ saved: [], cleared: [], drafts: {}, results: {}, sandbox: { last: null, drafts: {} } });
      },
    }),
    {
      name: 'aisd-progress-v1',
      skipHydration: true,
      partialize: (s) => ({ saved: s.saved, cleared: s.cleared, drafts: s.drafts, results: s.results, sandbox: s.sandbox }),
      // saves from before the sandbox autosave, or hand-edited ones, get a valid sandbox entry
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Progress>;
        const sb = p.sandbox && typeof p.sandbox === 'object' && p.sandbox.drafts && typeof p.sandbox.drafts === 'object' ? p.sandbox : current.sandbox;
        return { ...current, ...p, sandbox: { last: typeof sb.last === 'string' ? sb.last : null, drafts: sb.drafts } };
      },
    },
  ),
);

/** Rehydrate from localStorage once on the client and register saved components with the engine. */
export function useHydrateProgress() {
  const hydrated = useProgress((s) => s.hydrated);
  useEffect(() => {
    if (useProgress.getState().hydrated) return;
    Promise.resolve(useProgress.persist.rehydrate()).then(async () => {
      const saved = [...useProgress.getState().saved].sort((a, b) => a.createdAt - b.createdAt);
      for (const s of saved) {
        try {
          registerComposite(s);
        } catch {
          /* ignore corrupt entries */
        }
      }
      await hydrateTemplates(useProgress.getState().saved); // never throws: a template problem must not block the app
      useProgress.setState({ hydrated: true });
    });
  }, []);
  return hydrated;
}

export function stageUnlocked(stageId: string, cleared: string[]): boolean {
  const i = STAGES.findIndex((s) => s.id === stageId);
  if (i <= 0) return true;
  return cleared.includes(STAGES[i - 1].id);
}
