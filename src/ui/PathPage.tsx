'use client';
import { ArrowDown, ArrowRight, BookOpen, ChevronDown, Check, Crosshair, FlaskConical, Lock, Package, Puzzle, Sparkles, Target as TargetIcon, Trash2, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { STAGES, type Stage } from '../engine/curriculum';
import { LESSONS } from '../engine/lessons';
import { useFun, useHydrateFun } from '../fun';
import { stageUnlocked, useHydrateProgress, useProgress } from '../progress';
import { BottleneckGame, Journey, RankCard } from './learn/Cinematic';
import { useConfetti, useReveal, useScrollFill, useSpotlight } from './learn/motion';
import { STAGE_ICON } from './icons';
import { MiniDiagram, type MiniEdge, type MiniNode } from './MiniDiagram';
import { PageBar } from './TopBar';

const TARGET_COUNT = STAGES.reduce((n, s) => n + s.targets.length, 0);
const TOPIC_COUNT = STAGES.reduce((n, s) => n + s.learn.length, 0);
const byId = Object.fromEntries(STAGES.map((s) => [s.id, s]));
/** One hue per stage, so a stage and the part it saves read as the same colour everywhere on the page. */
const STAGE_HUE: Record<string, number> = { retrieval: 188, context: 322, rag: 68, harness: 12, gateway: 268, production: 145 };
const hueStyle = (id: string) => ({ ['--h' as string]: STAGE_HUE[id] ?? 25 });

export function PathPage() {
  const hydrated = useHydrateProgress();
  const cleared = useProgress((s) => s.cleared);
  const saved = useProgress((s) => s.saved);
  const results = useProgress((s) => s.results);
  const removeSaved = useProgress((s) => s.removeSaved);
  const reset = useProgress((s) => s.reset);
  const next = STAGES.find((s) => !cleared.includes(s.id)) ?? STAGES[STAGES.length - 1];
  const doneCount = hydrated ? cleared.length : 0;
  const funReady = useHydrateFun();
  const quiz = useFun((s) => s.quiz);
  const main = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const fill = useScrollFill(list);
  const confetti = useConfetti();
  useReveal(main, [hydrated]);
  useSpotlight(main);
  // a stage cleared since the last visit gets its confetti once
  useEffect(() => {
    if (!hydrated || !funReady) return;
    const fresh = cleared.filter((id) => !useFun.getState().celebrated.includes(id));
    if (!fresh.length) return;
    fresh.forEach((id) => useFun.getState().celebrate(id));
    const t = setTimeout(() => confetti.fire(), 500);
    return () => clearTimeout(t);
  }, [hydrated, funReady, cleared, confetti]);
  const stateOf = (id: string): StageState => {
    if (!hydrated) return id === STAGES[0].id ? 'up next' : 'locked';
    if (cleared.includes(id)) return 'cleared';
    if (id === next.id) return 'up next';
    return stageUnlocked(id, cleared) ? 'open' : 'locked';
  };
  const ctaLabel = cleared.length === 0 ? 'Start stage 1' : cleared.length === STAGES.length ? 'Revisit production' : `Continue: stage ${next.n}`;

  return (
    <div className="page paper">
      <PageBar />
      <main className="path templates-home learn-home" ref={main}>
        <section className="tg-hero" aria-labelledby="lp-title">
          <div className="tg-hero-text">
            <p className="tg-eyebrow">
              <Sparkles size={14} aria-hidden="true" /> An interactive notebook for AI system design
            </p>
            <h1 id="lp-title">
              From <span className="scribble-under">scratch</span> to <span className="hl">production</span>.
            </h1>
            <p className="lede">
              Six stages. In each one you wire real building blocks, run them against live traffic, hit the targets, and <b>save what you built</b>. Your retriever becomes a part of your RAG; your RAG
              becomes a part of your assistant; and on and on until you ship.
            </p>
            <div className="cover-cta">
              {/* hidden (not removed) until progress loads, so the row never shifts and never shows the wrong stage */}
              <Link className="btn btn-primary btn-lg" href={`/stage/${next.id}`} style={hydrated ? undefined : { visibility: 'hidden' }}>
                {ctaLabel} <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <a className="btn btn-lg" href="#path">
                See the six stages <ArrowDown size={18} aria-hidden="true" />
              </a>
            </div>
            <p className="lp-alt small">
              Rather explore freely?{' '}
              <Link href="/sandbox" className="lp-alt-link">
                <FlaskConical size={14} aria-hidden="true" /> Open the sandbox
              </Link>
            </p>
            <dl className="tg-stats">
              <div>
                <dt>Stages</dt>
                <dd>{STAGES.length}</dd>
              </div>
              <div>
                <dt>Targets to hit</dt>
                <dd>{TARGET_COUNT}</dd>
              </div>
              <div>
                <dt>Topics covered</dt>
                <dd>{TOPIC_COUNT}</dd>
              </div>
              <div>
                <dt>Cleared</dt>
                <dd>{hydrated ? `${cleared.length}/${STAGES.length}` : '–'}</dd>
              </div>
            </dl>
            <p className="muted small lp-trust">Every number comes from published prices, exact formulas or cited benchmarks — and says which. Progress is stored in this browser.</p>
          </div>
          <NestArt cleared={hydrated ? cleared : []} />
        </section>

        <ol className="tg-steps" aria-label="How a stage works">
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <Workflow size={18} />
            </span>
            <div>
              <h3>Wire real parts</h3>
              <p>Each stage opens a canvas with a palette of parts for that layer, plus everything you saved in earlier stages.</p>
            </div>
          </li>
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <Crosshair size={18} />
            </span>
            <div>
              <h3>Hit the targets</h3>
              <p>Live traffic runs through your design. Latency, accuracy, cost and safety are checked against the stage’s targets.</p>
            </div>
          </li>
          <li className="tg-step">
            <span className="tg-step-icon" aria-hidden="true">
              <Package size={18} />
            </span>
            <div>
              <h3>Save it as a part</h3>
              <p>Clear the stage and your design becomes a single part in the toolbox, ready to drop into the next stage.</p>
            </div>
          </li>
        </ol>

        <section aria-labelledby="stages-h" className="tg-section lp-path" id="path">
          <div className="lp-path-head">
            <div>
              <h2 id="stages-h" className="section-title">
                The path
              </h2>
              <p className="muted small tg-sub">Six stages, in order. Each one unlocks when you clear the one before it; lessons are always open.</p>
            </div>
            <div className="lp-meter">
              <span className="lp-meter-text">
                <b>{doneCount}</b> of {STAGES.length} cleared
              </span>
              <span className="lp-meter-bar" role="progressbar" aria-label="Stages cleared" aria-valuemin={0} aria-valuemax={STAGES.length} aria-valuenow={doneCount} aria-valuetext={`${doneCount} of ${STAGES.length} stages cleared`}>
                <span style={{ width: `${(doneCount / STAGES.length) * 100}%` }} />
              </span>
            </div>
          </div>
          <nav aria-label="Jump to a stage">
            <ol className="lp-index">
              {STAGES.map((s) => {
                const st = stateOf(s.id);
                return (
                  <li key={s.id} style={hueStyle(s.id)}>
                    <a href={`#stage-${s.id}`} className={`lp-index-link is-${st.replace(' ', '-')}`} aria-current={st === 'up next' ? 'step' : undefined}>
                      <span className="lp-index-n" aria-hidden="true">
                        {st === 'cleared' ? <Check size={13} strokeWidth={3} /> : s.n}
                      </span>
                      <span className="lp-index-text">
                        <b>
                          <span className="sr-only">Stage {s.n}: </span>
                          {s.title}
                        </b>
                        <span className="lp-index-state">
                          {st === 'locked' && <Lock size={11} aria-hidden="true" />}
                          {st}
                        </span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className="lp-stages-wrap" ref={list}>
            <span className="lp-rail-fill" aria-hidden="true" style={{ transform: `scaleY(${fill})` }} />
            <ol className="lp-stages">
              {STAGES.map((s) => (
                <StageCard key={s.id} s={s} state={stateOf(s.id)} values={hydrated ? results[s.id]?.values : undefined} quiz={funReady ? quiz[s.id] : undefined} />
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="toolbox-h" className="tg-section">
          <div className="tpl-bar">
            <div>
              <h2 id="toolbox-h" className="section-title">
                Your toolbox <span className="tg-count">{hydrated ? `${saved.length} saved` : ''}</span>
              </h2>
              <p className="muted small tg-sub">Every stage you clear leaves a part here. Later stages, the sandbox and your templates can all use them.</p>
            </div>
          </div>
          {!hydrated ? (
            <div className="tg-grid" aria-hidden="true">
              <div className="tg-card tg-skeleton" />
              <div className="tg-card tg-skeleton" />
            </div>
          ) : (
            <div className="tg-grid lp-tools">
              {saved.map((c) => {
                const Icon = STAGE_ICON[c.stageId] ?? Puzzle;
                const st = byId[c.stageId];
                const nodes: MiniNode[] = c.nodes.map((n) => ({ id: n.id, type: n.type, x: n.x, y: n.y, label: n.label }));
                const edges: MiniEdge[] = c.edges.map((e) => ({ source: e.source, target: e.target }));
                return (
                  <article key={c.id} className="tg-card tg-mine depth-1 lp-tool" style={hueStyle(c.stageId)} aria-labelledby={`tool-${c.id}`}>
                    <div className="tg-preview">
                      <MiniDiagram nodes={nodes} edges={edges} />
                      <div className="tg-badges">{st && <span className="tg-badge">Stage {st.n}</span>}</div>
                    </div>
                    <div className="tg-body">
                      <header className="tg-head">
                        <span className="tpl-glyph tg-glyph" aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <h3 id={`tool-${c.id}`}>{c.name}</h3>
                      </header>
                      <p className="tg-meta-row">
                        <span>{st?.title ?? 'Saved part'}</span>
                        <span>{c.nodes.filter((n) => n.type !== 'stage-out').length} parts</span>
                      </p>
                      <span className="tg-metrics">
                        {c.metrics.length ? (
                          c.metrics.map((m) => (
                            <span key={m.label} className="tg-metric">
                              <span>{m.label}</span> <b>{m.value}</b>
                            </span>
                          ))
                        ) : (
                          <span className="tg-unmeasured">no measurements saved</span>
                        )}
                      </span>
                    </div>
                    <footer className="tg-foot">
                      <span className="tg-meta">Saved {new Date(c.createdAt).toLocaleDateString()}</span>
                      <span className="tg-tools">
                        <button className="icon-btn" aria-label={`Delete ${c.name}`} title="Delete" onClick={() => removeSaved(c.id)}>
                          <Trash2 size={16} />
                        </button>
                      </span>
                    </footer>
                  </article>
                );
              })}
              {STAGES.filter((s) => !saved.some((c) => c.stageId === s.id)).map((s) => (
                <div key={s.id} className="tg-card lp-slot" style={hueStyle(s.id)}>
                  <span className="lp-slot-glyph" aria-hidden="true">
                    {s.save.glyph}
                  </span>
                  <b>{s.save.name}</b>
                  <span className="muted small">Clear stage {s.n} · {s.title} to save it here</span>
                </div>
              ))}
            </div>
          )}
          {hydrated && (cleared.length > 0 || saved.length > 0) && (
            <button className="link danger-link" onClick={() => reset()}>
              Reset all progress
            </button>
          )}
        </section>

        <section aria-labelledby="extras-h" className="tg-section lp-extras">
          <h2 id="extras-h" className="section-title">
            Warm up and keep score
          </h2>
          <p className="muted small tg-sub">Watch one request travel the whole path, spot a bottleneck, and see the rank your cleared stages have earned.</p>
          <Journey cleared={hydrated ? cleared : []} nextId={next.id} hydrated={hydrated} unlocked={(id) => stageUnlocked(id, cleared)} />
          <div className="lp-play">
            <RankCard cleared={hydrated ? cleared : []} results={results} saved={hydrated ? saved : []} hydrated={hydrated && funReady} />
            <BottleneckGame onWin={(x, y) => confetti.fire(x, y)} />
          </div>
        </section>
      </main>
      {confetti.node}
    </div>
  );
}

type StageState = 'cleared' | 'up next' | 'open' | 'locked';

function StageCard({ s, state, values, quiz }: { s: Stage; state: StageState; values?: Record<string, number>; quiz?: { right: number; total: number } }) {
  const Icon = STAGE_ICON[s.id] ?? Puzzle;
  const uses = s.usesSaved.map((id) => byId[id]?.save.name).filter(Boolean);
  const done = state === 'cleared';
  const open = state !== 'locked';
  const current = state === 'up next';
  const passed = s.targets.filter((t) => {
    const v = values?.[t.id];
    return v !== undefined && (t.op === '<=' ? v <= t.value : v >= t.value);
  }).length;
  const measured = s.targets.some((t) => values?.[t.id] !== undefined);
  const lesson = LESSONS[s.id];
  return (
    <li id={`stage-${s.id}`} className={`lp-stage is-${state.replace(' ', '-')}${open ? ' open' : ' locked'}${done ? ' done' : ''}${current ? ' current' : ''}`} style={hueStyle(s.id)} data-reveal>
      <span className="lp-rail" aria-hidden="true">
        <span className="lp-dot">{done ? <Check size={14} strokeWidth={3} /> : s.n}</span>
      </span>
      <article className="lp-scard spot" aria-labelledby={`stage-${s.id}-h`}>
        <header className="lp-top">
          <span className="lp-icon" aria-hidden="true">
            <Icon size={20} strokeWidth={1.9} />
          </span>
          <div className="lp-title">
            <span className="lp-num">Stage {s.n}</span>
            <h3 id={`stage-${s.id}-h`}>{s.title}</h3>
          </div>
          <span className={`lp-state ${state.replace(' ', '-')}`}>
            {done ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : state === 'locked' ? <Lock size={12} aria-hidden="true" /> : null} {state}
          </span>
        </header>
        <p className="lp-kicker">{s.kicker}</p>
        <p className="lp-story">{s.story}</p>

        <div className="lp-body">
          <div className="lp-learn">
            <h4 className="lp-label" id={`stage-${s.id}-learn`}>
              <BookOpen size={13} aria-hidden="true" /> You’ll learn
            </h4>
            <ul className="lp-topics" aria-labelledby={`stage-${s.id}-learn`}>
              {s.learn.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
          <div className="lp-flow">
            <h4 className="lp-label">
              <Package size={13} aria-hidden="true" /> You’ll build
            </h4>
            <p className="lp-builds">
              <span className="lp-builds-glyph" aria-hidden="true">
                {s.save.glyph}
              </span>
              <b>{s.save.name}</b>
            </p>
            <p className="lp-uses">{uses.length ? <>From {uses.map((u, k) => <span key={u}>{k ? ', ' : ''}<b>{u}</b></span>)}</> : 'From scratch'}</p>
          </div>
        </div>

        <details className="lp-targets-d" open={current || undefined}>
          <summary>
            <TargetIcon size={14} aria-hidden="true" />
            <span>
              {s.targets.length} targets to hit
              {measured && (
                <span className={`lp-tally ${passed === s.targets.length ? 'pass' : ''}`}>
                  {' '}
                  · your best run passes {passed}
                </span>
              )}
            </span>
            <ChevronDown size={16} className="lp-chev" aria-hidden="true" />
          </summary>
          <ul className="lp-targets">
            {s.targets.map((t) => {
              const v = values?.[t.id];
              const pass = v === undefined ? null : t.op === '<=' ? v <= t.value : v >= t.value;
              return (
                <li key={t.id} className={pass === null ? undefined : pass ? 'pass' : 'fail'}>
                  <span className="lp-t-label">{t.label}</span>
                  <span className="lp-t-goal">
                    <span className="sr-only">{t.op === '<=' ? 'at most' : 'at least'} </span>
                    <span aria-hidden="true">{t.op === '<=' ? '≤' : '≥'}</span> {t.fmt(t.value)}
                  </span>
                  <span className="lp-t-why">{t.why}</span>
                  {v !== undefined && (
                    <span className="lp-t-you">
                      You: {t.fmt(v)} — {pass ? 'passed' : 'not yet'}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </details>

        <footer className="lp-actions">
          <Link href={`/learn/${s.id}`} className="btn lp-lesson" aria-label={`Read the lesson for stage ${s.n}: ${s.title}${lesson ? `, ${lesson.minutes} minutes` : ''}`}>
            <BookOpen size={16} aria-hidden="true" /> Read the lesson
            {lesson && <span className="lp-mins">{lesson.minutes} min</span>}
          </Link>
          {quiz && (
            <span className={`lp-quiz ${quiz.right === quiz.total ? 'ace' : ''}`}>
              Best quiz {quiz.right}/{quiz.total}
            </span>
          )}
          {open ? (
            <Link href={`/stage/${s.id}`} className={`btn ${done ? '' : 'btn-primary'}`} aria-label={`${done ? 'Revisit' : 'Start'} stage ${s.n}: ${s.title}`}>
              {done ? 'Revisit stage' : 'Start stage'} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <span className="lp-locked-note">
              <Lock size={13} aria-hidden="true" /> Build unlocks after stage {s.n - 1}
            </span>
          )}
        </footer>
      </article>
    </li>
  );
}

const Topics = ({ id }: { id: string }) => (
  <span className="lp-nest-topics">
    {byId[id].learn.slice(0, 3).map((l) => (
      <i key={l}>{l}</i>
    ))}
  </span>
);

/** What the path builds: each stage's part nested inside the next, the way they are composed. */
function NestArt({ cleared }: { cleared: string[] }) {
  const box = (id: string, children?: React.ReactNode) => {
    const s = byId[id];
    return (
      <div className={`lp-nest${cleared.includes(id) ? ' done' : ''}`} style={hueStyle(id)}>
        <span className="lp-nest-tag">
          <span className="lp-nest-n">{s.n}</span> {s.save.name}
          {cleared.includes(id) && <Check size={12} strokeWidth={3} />}
        </span>
        {children}
      </div>
    );
  };
  return (
    <div className="tg-art lp-art" aria-hidden="true">
      <div className="tg-sheet back-2" />
      <div className="tg-sheet back-1" />
      <div className="tg-sheet front">
        <div className="tg-sheet-bar">
          <span className="tg-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="tg-sheet-title">What you will ship</span>
          <span className="tg-tabs">
            <span className="on">
              {cleared.length}/{STAGES.length}
            </span>
          </span>
        </div>
        <div className="tg-sheet-canvas lp-nest-canvas">
          {box(
            'production',
            box(
              'gateway',
              box(
                'harness',
                box(
                  'rag',
                  <div className="lp-nest-row">
                    {box('retrieval', <Topics id="retrieval" />)}
                    {box('context', <Topics id="context" />)}
                  </div>,
                ),
              ),
            ),
          )}
        </div>
      </div>
    </div>
  );
}
