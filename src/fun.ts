'use client';
// The playful side of Learn: quiz scores per lesson, the warm-up game's best streak, and which wins have already had
// their confetti. Kept apart from progress so a corrupt entry here can never block the stages.
import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StageResult } from './progress';
import { STAGES } from './engine/curriculum';
import type { SavedComponent } from './engine/composite';

interface Fun {
  hydrated: boolean;
  /** best quiz score per lesson */
  quiz: Record<string, { right: number; total: number }>;
  bestStreak: number;
  celebrated: string[];
  recordQuiz: (id: string, right: number, total: number) => void;
  recordStreak: (n: number) => void;
  celebrate: (key: string) => void;
}

export const useFun = create<Fun>()(
  persist(
    (set, get) => ({
      hydrated: false,
      quiz: {},
      bestStreak: 0,
      celebrated: [],
      recordQuiz: (id, right, total) => {
        const prev = get().quiz[id];
        if (!prev || right > prev.right) set({ quiz: { ...get().quiz, [id]: { right, total } } });
      },
      recordStreak: (n) => n > get().bestStreak && set({ bestStreak: n }),
      celebrate: (key) => !get().celebrated.includes(key) && set({ celebrated: [...get().celebrated, key] }),
    }),
    {
      name: 'aisd-fun-v1',
      skipHydration: true,
      partialize: (s) => ({ quiz: s.quiz, bestStreak: s.bestStreak, celebrated: s.celebrated }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Fun>;
        return {
          ...current,
          quiz: p.quiz && typeof p.quiz === 'object' ? p.quiz : {},
          bestStreak: typeof p.bestStreak === 'number' ? p.bestStreak : 0,
          celebrated: Array.isArray(p.celebrated) ? p.celebrated.filter((x) => typeof x === 'string') : [],
        };
      },
    },
  ),
);

export function useHydrateFun() {
  const hydrated = useFun((s) => s.hydrated);
  useEffect(() => {
    if (useFun.getState().hydrated) return;
    Promise.resolve(useFun.persist.rehydrate())
      .catch(() => undefined)
      .then(() => useFun.setState({ hydrated: true }));
  }, []);
  return hydrated;
}

/* ------------------------------------------------------------------ XP, ranks and badges */
export const RANKS = [
  { name: 'Intern', xp: 0 },
  { name: 'Builder', xp: 150 },
  { name: 'Engineer', xp: 400 },
  { name: 'Architect', xp: 750 },
  { name: 'Principal', xp: 1100 },
];

export function xpOf(cleared: string[], results: Record<string, StageResult>, saved: SavedComponent[], quiz: Fun['quiz'], bestStreak: number) {
  const stageXp = cleared.length * 120;
  const targetXp = STAGES.reduce((n, s) => {
    const r = results[s.id];
    if (!r) return n;
    return n + s.targets.filter((t) => r.values[t.id] !== undefined && (t.op === '<=' ? r.values[t.id] <= t.value : r.values[t.id] >= t.value)).length * 10;
  }, 0);
  const quizXp = Object.values(quiz).reduce((n, q) => n + q.right * 15, 0);
  const savedXp = saved.length * 20;
  const gameXp = Math.min(bestStreak, 10) * 5;
  return { total: stageXp + targetXp + quizXp + savedXp + gameXp, parts: { stageXp, targetXp, quizXp, savedXp, gameXp } };
}

export function rankOf(xp: number) {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  const cur = RANKS[i];
  const next = RANKS[i + 1];
  return { index: i, cur, next, pct: next ? (xp - cur.xp) / (next.xp - cur.xp) : 1 };
}

export interface Badge {
  id: string;
  name: string;
  how: string;
  got: boolean;
}

export function badgesOf(cleared: string[], saved: SavedComponent[], quiz: Fun['quiz'], bestStreak: number): Badge[] {
  const has = (id: string) => cleared.includes(id);
  const perfect = Object.values(quiz).filter((q) => q.right === q.total).length;
  return [
    { id: 'first', name: 'First steps', how: 'Clear any stage', got: cleared.length > 0 },
    { id: 'needle', name: 'Needle finder', how: 'Clear Retrieval', got: has('retrieval') },
    { id: 'memory', name: 'Memory keeper', how: 'Clear Context Management', got: has('context') },
    { id: 'grounded', name: 'Grounded', how: 'Clear RAG', got: has('rag') },
    { id: 'wrangler', name: 'Agent wrangler', how: 'Clear Harness', got: has('harness') },
    { id: 'outage', name: 'Outage survivor', how: 'Clear Multi-model System', got: has('gateway') },
    { id: 'shipped', name: 'Shipped it', how: 'Clear Production', got: has('production') },
    { id: 'scholar', name: 'Scholar', how: 'Ace any lesson quiz', got: perfect > 0 },
    { id: 'professor', name: 'Professor', how: 'Ace all six quizzes', got: perfect >= STAGES.length },
    { id: 'collector', name: 'Collector', how: 'Save three parts', got: saved.length >= 3 },
    { id: 'sharp', name: 'Sharp eye', how: 'Spot 5 bottlenecks in a row', got: bestStreak >= 5 },
  ];
}
