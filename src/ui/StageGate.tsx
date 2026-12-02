'use client';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { STAGES } from '../engine/curriculum';
import { stageUnlocked, useHydrateProgress, useProgress } from '../progress';
import { Designer } from './Designer';
import { PageBar } from './TopBar';

export function StageGate({ id }: { id: string }) {
  const hydrated = useHydrateProgress();
  const cleared = useProgress((s) => s.cleared);
  if (!hydrated) return <div className="loading-screen">Sharpening pencils…</div>;
  if (!stageUnlocked(id, cleared)) {
    const i = STAGES.findIndex((s) => s.id === id);
    const prev = STAGES[i - 1];
    return (
      <div className="page paper">
        <PageBar />
        <main className="locked-page sketch-card">
          <Lock size={40} aria-hidden="true" />
          <h1>Stage {STAGES[i].n} is locked</h1>
          <p>
            It is built from the component you save in stage {prev.n} ({prev.title}). Clear that first.
          </p>
          <Link className="btn btn-primary" href={`/stage/${prev.id}`}>
            Go to stage {prev.n}
          </Link>
        </main>
      </div>
    );
  }
  return <Designer mode="stage" stageId={id} />;
}
