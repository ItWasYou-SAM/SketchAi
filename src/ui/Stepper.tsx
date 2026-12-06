'use client';
// Bottom of the canvas: numbered steps. In the sandbox, the example's guided tour; in Learn, the six stages.
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { STAGES } from '../engine/curriculum';
import { TEMPLATES } from '../engine/templates';
import { useProgress } from '../progress';
import { useStore } from '../store';

export function Stepper() {
  const { mode, templateId, tourStep, setTourStep, stageId } = useStore();
  const cleared = useProgress((s) => s.cleared);
  const row = useRef<HTMLOListElement>(null);
  const tour = TEMPLATES.find((t) => t.id === templateId)?.tour ?? [];
  const items =
    mode === 'stage'
      ? STAGES.map((s, i) => ({ key: s.id, label: s.title, active: s.id === stageId, done: cleared.includes(s.id), open: i === 0 || cleared.includes(STAGES[i - 1].id), href: `/stage/${s.id}` }))
      : mode === 'sandbox'
        ? tour.map((t, i) => ({ key: String(i), label: t.title, active: tourStep === i, done: tourStep !== null && i < tourStep, open: true, href: undefined as string | undefined }))
        : [];
  // keep the active step in view
  useEffect(() => {
    row.current?.querySelector('.step.active')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [tourStep, stageId]);
  if (!items.length) return null;
  const next = () => {
    if (mode === 'sandbox') setTourStep(tourStep === null ? 0 : Math.min(tour.length - 1, tourStep + 1));
    row.current?.scrollBy({ left: 240, behavior: 'smooth' });
  };
  return (
    <div className="stepper" aria-label={mode === 'stage' ? 'Stages' : 'Guided tour'}>
      <ol ref={row}>
        {items.map((it, i) => {
          const inner = (
            <>
              <span className="step-n">{i + 1}</span>
              <span className="step-label">{it.label}</span>
            </>
          );
          const cls = `step ${it.active ? 'active' : ''} ${it.done ? 'done' : ''}`;
          return (
            <li key={it.key}>
              {i > 0 && <span className="step-line" aria-hidden="true" />}
              {it.href ? (
                it.open ? (
                  <Link href={it.href} className={cls} aria-current={it.active ? 'step' : undefined}>
                    {inner}
                  </Link>
                ) : (
                  <span className={`${cls} locked`} title="Clear the stage before to unlock">
                    {inner}
                  </span>
                )
              ) : (
                <button className={cls} onClick={() => setTourStep(i)} aria-current={it.active ? 'step' : undefined}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <button className="icon-btn step-next" onClick={next} aria-label={mode === 'sandbox' ? 'Next step' : 'More stages'}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
