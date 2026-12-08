'use client';
// Bottom of the canvas: the guide, folded into a bar. The bar shows numbered steps (the example's tour in the
// sandbox, the six stages in Learn) and a Guide button; the brief opens above it only when asked for.
import { BookOpen, ChevronDown, ChevronRight, ChevronUp, Compass } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { STAGES } from '../engine/curriculum';
import { TEMPLATES } from '../engine/templates';
import { useProgress } from '../progress';
import { useStore } from '../store';
import { StagePanel } from './StagePanel';
import { Tour } from './Tour';
import { VariantBar } from './VariantBar';

export function Stepper() {
  const { mode, templateId, tourStep, setTourStep, stageId } = useStore();
  const cleared = useProgress((s) => s.cleared);
  // the template editor's variants panel is where you save, so it starts open; guides start folded
  const [open, setOpen] = useState(mode === 'template');
  const row = useRef<HTMLOListElement>(null);
  const tour = TEMPLATES.find((t) => t.id === templateId)?.tour ?? [];
  const items =
    mode === 'stage'
      ? STAGES.map((s, i) => ({ key: s.id, label: s.title, active: s.id === stageId, done: cleared.includes(s.id), open: i === 0 || cleared.includes(STAGES[i - 1].id), href: `/stage/${s.id}` }))
      : mode === 'sandbox'
        ? tour.map((t, i) => ({ key: String(i), label: t.title, active: open && tourStep === i, done: tourStep !== null && i < tourStep, open: true, href: undefined as string | undefined }))
        : [];
  // keep the active step in view
  useEffect(() => {
    row.current?.querySelector('.step.active')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [tourStep, stageId, open]);
  // a fresh design starts with the guide folded (the variants panel open)
  useEffect(() => setOpen(mode === 'template'), [templateId, stageId, mode]);
  // the tour's own Close folds the drawer too
  useEffect(() => {
    if (mode === 'sandbox' && tourStep === null) setOpen(false);
  }, [mode, tourStep]);
  const hasGuide = mode === 'stage' || mode === 'template' || tour.length > 0;
  if (!hasGuide) return null;
  const toggle = () => {
    if (!open && mode === 'sandbox' && tourStep === null) setTourStep(0);
    setOpen(!open);
  };
  const next = () => {
    if (mode === 'sandbox') {
      setTourStep(tourStep === null ? 0 : Math.min(tour.length - 1, tourStep + 1));
      setOpen(true);
    }
    row.current?.scrollBy({ left: 240, behavior: 'smooth' });
  };
  return (
    <>
      {open && (
        <div className="guide-drawer" role="region" aria-label="Guide">
          {mode === 'stage' ? <StagePanel /> : mode === 'template' ? <VariantBar /> : <Tour />}
        </div>
      )}
      <div className="stepper" aria-label={mode === 'stage' ? 'Stages' : mode === 'template' ? 'Template' : 'Guided tour'}>
        <button className={`guide-toggle ${open ? 'on' : ''}`} onClick={toggle} aria-expanded={open} aria-label={open ? 'Hide the guide' : 'Show the guide'} title={open ? 'Hide the guide' : 'Show the guide'}>
          <Compass size={16} aria-hidden="true" />
          <span className="gt-label">{mode === 'stage' ? 'Brief' : mode === 'template' ? 'Variants' : 'Guide'}</span>
          {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
        </button>
        {mode === 'stage' && stageId && (
          <Link href={`/learn/${stageId}`} className="guide-toggle guide-lesson" title="Read the lesson for this stage">
            <BookOpen size={16} aria-hidden="true" />
            <span className="gt-label">Lesson</span>
          </Link>
        )}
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
                  <button
                    className={cls}
                    onClick={() => {
                      setTourStep(i);
                      setOpen(true);
                    }}
                    aria-current={it.active ? 'step' : undefined}
                  >
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        {items.length > 0 && (
          <button className="icon-btn step-next" onClick={next} aria-label={mode === 'sandbox' ? 'Next step' : 'More stages'}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}
