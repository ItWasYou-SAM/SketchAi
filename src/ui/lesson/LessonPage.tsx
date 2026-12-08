'use client';
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronRight, Clock, FlaskConical, Lightbulb, Lock, Sigma, Sparkles, Target as TargetIcon, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { STAGES } from '../../engine/curriculum';
import { LESSONS, type QuizItem } from '../../engine/lessons';
import { useFun, useHydrateFun } from '../../fun';
import { stageUnlocked, useHydrateProgress, useProgress } from '../../progress';
import { STAGE_ICON } from '../icons';
import { PageBar } from '../TopBar';
import { Explainer } from './Explainers';

const STAGE_HUE: Record<string, number> = { retrieval: 188, context: 322, rag: 68, harness: 12, gateway: 268, production: 145 };

const SECTIONS = [
  { id: 'problem', label: 'The problem' },
  { id: 'concepts', label: 'Key concepts' },
  { id: 'theory', label: 'Theory' },
  { id: 'explainer', label: 'See it move' },
  { id: 'tradeoffs', label: 'Trade-offs' },
  { id: 'mistakes', label: 'Common mistakes' },
  { id: 'hints', label: 'Hints' },
  { id: 'quiz', label: 'Check yourself' },
  { id: 'build', label: 'Build it' },
];

function useActiveSection() {
  const [active, setActive] = useState(SECTIONS[0].id);
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: '-20% 0px -65% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return active;
}

export function LessonPage({ id }: { id: string }) {
  const stage = STAGES.find((s) => s.id === id)!;
  const lesson = LESSONS[id];
  const hydrated = useHydrateProgress();
  const cleared = useProgress((s) => s.cleared);
  const open = hydrated && stageUnlocked(id, cleared);
  const done = cleared.includes(id);
  const active = useActiveSection();
  const Icon = STAGE_ICON[id];
  const prev = STAGES[stage.n - 2];
  const next = STAGES[stage.n];

  return (
    <div className="page paper">
      <PageBar />
      <main className="path templates-home lesson" style={{ ['--h' as string]: STAGE_HUE[id] }}>
        <nav className="ls-crumbs" aria-label="Breadcrumb">
          <Link href="/learn">Learn</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span aria-current="page">
            Lesson {stage.n} · {stage.title}
          </span>
        </nav>

        <header className="ls-hero">
          <div className="ls-hero-text">
            <p className="ls-eyebrow">
              <span className="ls-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              Lesson {stage.n} of {STAGES.length}
              <span className="ls-dot" aria-hidden="true" />
              <Clock size={14} aria-hidden="true" /> {lesson.minutes} min read
            </p>
            <h1>{stage.title}</h1>
            <p className="ls-kicker">{stage.kicker}</p>
            <p className="lede">{lesson.goal}</p>
            <div className="cover-cta">
              <a className="btn btn-primary btn-lg" href="#problem">
                <BookOpen size={18} aria-hidden="true" /> Start the lesson
              </a>
              <BuildButton id={id} n={stage.n} open={open} done={done} hydrated={hydrated} />
            </div>
          </div>
          <aside className="ls-outcomes" aria-label="By the end you can">
            <h2>
              <Sparkles size={15} aria-hidden="true" /> By the end you can
            </h2>
            <ul>
              {lesson.outcomes.map((o) => (
                <li key={o}>
                  <Check size={15} strokeWidth={2.5} aria-hidden="true" /> {o}
                </li>
              ))}
            </ul>
            <div className="ls-topics">
              {stage.learn.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </div>
          </aside>
        </header>

        <div className="ls-layout">
          <nav className="ls-toc" aria-label="In this lesson">
            <p className="ls-toc-h">In this lesson</p>
            <ol>
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} aria-current={active === s.id ? 'true' : undefined}>
                    <span className="ls-toc-n">{String(i + 1).padStart(2, '0')}</span> {s.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <article className="ls-article">
            <Section id="problem" n={1} title="The problem">
              {lesson.problem.map((p) => (
                <p key={p} className="ls-prose">
                  {p}
                </p>
              ))}
              <blockquote className="ls-story">
                <span>The stage brief</span>
                {stage.story}
              </blockquote>
            </Section>

            <Section id="concepts" n={2} title="Key concepts">
              <dl className="ls-concepts">
                {lesson.concepts.map((c) => (
                  <div key={c.term} className="ls-concept">
                    <dt>{c.term}</dt>
                    <dd>
                      {c.def}
                      {c.example && <span className="ls-example">e.g. {c.example}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>

            <Section id="theory" n={3} title="Theory">
              <div className="ls-theory">
                {lesson.theory.map((t, i) => (
                  <div key={t.title} className="ls-tblock">
                    <h3>
                      <span className="ls-tn">{i + 1}</span> {t.title}
                    </h3>
                    <p className="ls-prose">{t.body}</p>
                    {t.formula && (
                      <figure className="ls-formula">
                        <Sigma size={15} aria-hidden="true" />
                        <code>{t.formula}</code>
                        {t.where && <figcaption>{t.where}</figcaption>}
                      </figure>
                    )}
                  </div>
                ))}
              </div>
            </Section>

            <Section id="explainer" n={4} title="See it move">
              <div className="ls-explainer">
                <div className="ls-explainer-head">
                  <h3>{lesson.explainer.title}</h3>
                  <p>{lesson.explainer.caption}</p>
                </div>
                <Explainer id={id} />
              </div>
            </Section>

            <Section id="tradeoffs" n={5} title="Trade-offs">
              <div className="ls-table-wrap">
                <table className="ls-table">
                  <caption>{lesson.tradeoffs.title}</caption>
                  <thead>
                    <tr>
                      {lesson.tradeoffs.columns.map((c) => (
                        <th key={c} scope="col">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lesson.tradeoffs.rows.map((r) => (
                      <tr key={r[0]}>
                        {r.map((c, i) => (i === 0 ? <th key={i} scope="row">{c}</th> : <td key={i}>{c}</td>))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            <Section id="mistakes" n={6} title="Common mistakes">
              <ul className="ls-mistakes">
                {lesson.mistakes.map((m) => (
                  <li key={m.mistake}>
                    <p className="ls-bad">
                      <AlertTriangle size={15} aria-hidden="true" /> {m.mistake}
                    </p>
                    <p className="ls-fix">
                      <CheckCircle2 size={15} aria-hidden="true" /> {m.fix}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="hints" n={7} title="Hints for the stage">
              <HintLadder hints={stage.hints} />
            </Section>

            <Section id="quiz" n={8} title="Check yourself">
              <Quiz id={id} items={lesson.quiz} />
            </Section>

            <Section id="build" n={9} title="Build it">
              <div className="ls-build">
                <div>
                  <h3>
                    <TargetIcon size={16} aria-hidden="true" /> Targets to hit
                  </h3>
                  <ul className="lp-targets">
                    {stage.targets.map((t) => (
                      <li key={t.id} title={t.why}>
                        <span className="lp-t-label">{t.label}</span>
                        <span className="lp-t-goal">
                          {t.op === '<=' ? '≤' : '≥'} {t.fmt(t.value)}
                        </span>
                        <span className="lp-t-you ls-why">{t.why}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3>
                    <CheckCircle2 size={16} aria-hidden="true" /> Design checklist
                  </h3>
                  <ul className="ls-checklist">
                    {lesson.checklist.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                  <p className="muted small">
                    Clearing the stage saves <b>{stage.save.name}</b>
                    {next ? <> — you will use it in stage {next.n}, {next.title}.</> : '.'}
                  </p>
                  <BuildButton id={id} n={stage.n} open={open} done={done} hydrated={hydrated} primary />
                </div>
              </div>
            </Section>

            <nav className="ls-pager" aria-label="Other lessons">
              {prev ? (
                <Link href={`/learn/${prev.id}`} className="ls-page prev">
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>
                    <small>Previous lesson</small>
                    {prev.n} · {prev.title}
                  </span>
                </Link>
              ) : (
                <Link href="/learn" className="ls-page prev">
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>
                    <small>Back to</small>
                    The path
                  </span>
                </Link>
              )}
              {next ? (
                <Link href={`/learn/${next.id}`} className="ls-page next">
                  <span>
                    <small>Next lesson</small>
                    {next.n} · {next.title}
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ) : (
                <Link href="/sandbox" className="ls-page next">
                  <span>
                    <small>Keep going</small>
                    Open the sandbox
                  </span>
                  <FlaskConical size={16} aria-hidden="true" />
                </Link>
              )}
            </nav>
          </article>
        </div>
      </main>
    </div>
  );
}

function Section({ id, n, title, children }: { id: string; n: number; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="ls-section" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>
        <span className="ls-sn">{String(n).padStart(2, '0')}</span> {title}
      </h2>
      {children}
    </section>
  );
}

function BuildButton({ id, n, open, done, hydrated, primary }: { id: string; n: number; open: boolean; done: boolean; hydrated: boolean; primary?: boolean }) {
  if (!hydrated) return null;
  if (!open)
    return (
      <span className="btn btn-lg ls-locked" aria-disabled="true">
        <Lock size={16} aria-hidden="true" /> Clear stage {n - 1} to build this
      </span>
    );
  return (
    <Link className={`btn btn-lg ${primary ? 'btn-primary' : ''}`} href={`/stage/${id}`}>
      {done ? 'Revisit' : 'Build it in'} stage {n} <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

const HINT_LEVEL = ['Nudge', 'Direction', 'Approach', 'Detail', 'Close to the answer', 'Final tip'];
function HintLadder({ hints }: { hints: string[] }) {
  const [shown, setShown] = useState(0);
  return (
    <div className="ls-hints">
      <p className="ls-prose muted">Try the stage first. If you get stuck, reveal hints one at a time — each one gives away a little more.</p>
      <ol>
        {hints.map((h, i) => (
          <li key={i} className={i < shown ? 'open' : ''}>
            <span className="ls-hint-n">{i + 1}</span>
            <div>
              <span className="ls-hint-level">{HINT_LEVEL[i] ?? `Hint ${i + 1}`}</span>
              {i < shown ? (
                <p>
                  <Lightbulb size={15} aria-hidden="true" /> {h}
                </p>
              ) : (
                <p className="ls-hint-hidden" aria-hidden="true">
                  {h.replace(/\S/g, '•').slice(0, 90)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="ls-hint-actions">
        {shown < hints.length ? (
          <button className="btn" onClick={() => setShown(shown + 1)}>
            <Lightbulb size={16} aria-hidden="true" /> {shown === 0 ? 'Show the first hint' : 'Show the next hint'}
          </button>
        ) : (
          <span className="muted small">All hints shown.</span>
        )}
        {shown > 0 && (
          <button className="link" onClick={() => setShown(0)}>
            Hide hints
          </button>
        )}
      </div>
    </div>
  );
}

function Quiz({ id, items }: { id: string; items: QuizItem[] }) {
  const [picked, setPicked] = useState<(number | null)[]>(() => items.map(() => null));
  const answered = picked.filter((p) => p !== null).length;
  const right = picked.filter((p, i) => p === items[i].answer).length;
  const funReady = useHydrateFun();
  // keep the best score, for XP and badges on the Learn page
  useEffect(() => {
    if (funReady && answered === items.length) useFun.getState().recordQuiz(id, right, items.length);
  }, [funReady, answered, right, id, items.length]);
  return (
    <div className="ls-quiz">
      {items.map((q, qi) => {
        const p = picked[qi];
        return (
          <fieldset key={q.q} className="ls-q">
            <legend>
              <span className="ls-qn">Q{qi + 1}</span> {q.q}
            </legend>
            <div className="ls-options">
              {q.options.map((o, oi) => {
                const state = p === null ? '' : oi === q.answer ? 'right' : oi === p ? 'wrong' : 'dim';
                return (
                  <button key={o} className={`ls-opt ${state}`} disabled={p !== null} aria-pressed={p === oi} onClick={() => setPicked(picked.map((x, i) => (i === qi ? oi : x)))}>
                    <span className="ls-opt-mark" aria-hidden="true">
                      {state === 'right' ? <Check size={14} strokeWidth={3} /> : state === 'wrong' ? <X size={14} strokeWidth={3} /> : String.fromCharCode(65 + oi)}
                    </span>
                    {o}
                  </button>
                );
              })}
            </div>
            {p !== null && (
              <p className={`ls-why-box ${p === q.answer ? 'right' : 'wrong'}`} role="status">
                <b>{p === q.answer ? 'Correct.' : 'Not quite.'}</b> {q.why}
              </p>
            )}
          </fieldset>
        );
      })}
      <div className="ls-score" role="status">
        {answered === items.length ? (
          <>
            You got <b>{right}</b> of {items.length}.{' '}
            {right === items.length ? 'Ready to build.' : 'Re-read the theory above, then try again.'}{' '}
            <button className="link" onClick={() => setPicked(items.map(() => null))}>
              Try again
            </button>
          </>
        ) : (
          <>
            {answered} of {items.length} answered
          </>
        )}
      </div>
    </div>
  );
}
