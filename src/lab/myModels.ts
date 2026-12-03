'use client';
// Model designs you saved in the Lab, kept in this browser.
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ArchConfig } from './analytic';
import type { AsrConfig, TtsConfig } from './speech';

export type SavedModel = { id: string; name: string; createdAt: number } & ({ kind: 'llm'; cfg: ArchConfig } | { kind: 'asr'; cfg: AsrConfig } | { kind: 'tts'; cfg: TtsConfig });
type NewModel = { name: string } & ({ kind: 'llm'; cfg: ArchConfig } | { kind: 'asr'; cfg: AsrConfig } | { kind: 'tts'; cfg: TtsConfig });

interface ModelsState {
  models: SavedModel[];
  save: (m: NewModel) => SavedModel;
  remove: (id: string) => void;
}

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

export const useModels = create<ModelsState>()(
  persist(
    (set, get) => ({
      models: [],
      save: (m) => {
        const saved = { ...m, id: `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, createdAt: Date.now() } as SavedModel;
        set({ models: [...get().models, saved] });
        return saved;
      },
      remove: (id) => set({ models: get().models.filter((x) => x.id !== id) }),
    }),
    {
      name: 'aisd-models-v1',
      storage: createJSONStorage(() => (typeof localStorage !== 'undefined' ? localStorage : memory())),
      // stored data could be anything: keep only well-formed designs
      merge: (persisted, current) => {
        const raw = (persisted as { models?: unknown })?.models;
        const models = Array.isArray(raw) ? raw.filter((x): x is SavedModel => !!x && typeof x === 'object' && typeof x.id === 'string' && ['llm', 'asr', 'tts'].includes(x.kind) && typeof x.cfg === 'object' && x.cfg !== null) : [];
        return { ...current, models };
      },
    },
  ),
);
