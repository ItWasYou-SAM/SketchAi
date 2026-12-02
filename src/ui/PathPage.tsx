'use client';
import { ArrowRight, Check, FlaskConical, Lock, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { STAGES } from '../engine/curriculum';
import { stageUnlocked, useHydrateProgress, useProgress } from '../progress';
import { STAGE_ICON } from './icons';
import { PageBar } from './TopBar';

export function PathPage() {
  const hydrated = useHydrateProgress();
  const cleared = useProgress((s) => s.cleared);
  const saved = useProgress((s) => s.saved);
  const results = useProgress((s) => s.results);
  const removeSaved = useProgress((s) => s.removeSaved);
  const reset = useProgress((s) => s.reset);
  const next = STAGES.find((s) => !cleared.includes(s.id)) ?? STAGES[STAGES.length - 1];

  return (
    <div className="page paper">
      <PageBar />
      <main className="path">
        <section className="cover">
          <div className="cover-text">
            <p className="kicker">An interactive notebook for AI system design</p>
            <h1>
              From <span className="scribble-under">scratch</span> to <span className="hl">production</span>.
            </h1>
            <p className="lede">
              Six stages. In each one you wire real building blocks, run them against live traffic, hit the targets, and <b>save what you built</b>. Your retriever becomes a part of your RAG; your RAG
              becomes a part of your assistant; and on and on until you ship.
            </p>
            <div className="cover-cta">
              {hydrated && (
                <Link className="btn btn-primary btn-lg" href={`/stage/${next.id}`}>
                  {cleared.length === 0 ? 'Start stage 1' : cleared.length === STAGES.length ? 'Revisit production' : `Continue: stage ${next.n}`} <ArrowRight size={18} aria-hidden="true" />
                </Link>
              )}
              <Link className="btn btn-lg" href="/sandbox">
                <FlaskConical size={18} aria-hidden="true" /> Open the sandbox
              </Link>
            </div>
            <p className="muted small">
              Every number comes from published prices, exact formulas or cited benchmarks — and says which. Progress is stored in this browser.
            </p>
          </div>
          <div className="cover-art" aria-hidden="true">
            <div className="speech">
              “Why is p99 <b>40 seconds</b>?!”
            </div>
            <svg viewBox="0 0 260 170" className="doodle">
              <rect x="10" y="60" width="62" height="40" rx="6" />
              <rect x="100" y="20" width="62" height="40" rx="6" />
              <rect x="100" y="100" width="62" height="40" rx="6" />
              <rect x="190" y="60" width="62" height="40" rx="6" />
              <path d="M72 80 C 86 80, 86 40, 100 40 M72 80 C 86 80, 86 120, 100 120 M162 40 C 176 40, 176 80, 190 80 M162 120 C 176 120, 176 80, 190 80" />
              <text x="41" y="85">users</text>
              <text x="131" y="45">RAG</text>
              <text x="131" y="125">cache</text>
              <text x="221" y="85">LLM</text>
            </svg>
          </div>
        </section>

        <section aria-labelledby="stages-h">
          <h2 id="stages-h" className="section-title">
            The path <span className="muted">{hydrated ? `${cleared.length} of ${STAGES.length} cleared` : ''}</span>
          </h2>
          <ol className="strip">
            {STAGES.map((s, i) => {
              const open = hydrated && stageUnlocked(s.id, cleared);
              const done = cleared.includes(s.id);
              const Icon = STAGE_ICON[s.id];
              const r = results[s.id];
              const inner = (
                <>
                  <div className="panel-top">
                    <span className="panel-n">{s.n}</span>
                    <span className="panel-state">{done ? <><Check size={14} strokeWidth={3} aria-hidden="true" /> cleared</> : open ? 'open' : <><Lock size={13} aria-hidden="true" /> locked</>}</span>
                  </div>
                  <Icon className="panel-icon" size={34} strokeWidth={1.8} aria-hidden="true" />
                  <h3>{s.title}</h3>
                  <p className="panel-kicker">{s.kicker}</p>
                  <p className="panel-story">{s.story}</p>
                  <ul className="panel-learn">
                    {s.learn.slice(0, 3).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                  <div className="panel-save">
                    Builds <b>{s.save.name}</b>
                    {r && !done && <span className="panel-try"> · last check: {Object.keys(r.values).length} targets measured</span>}
                  </div>
                </>
              );
              return (
                <li key={s.id} className={`comic-panel ${done ? 'done' : ''} ${open ? 'open' : 'locked'}`} style={{ ['--tilt' as string]: `${i % 2 ? 0.6 : -0.6}deg` }}>
                  {open ? (
                    <Link href={`/stage/${s.id}`} className="panel-link" aria-label={`Stage ${s.n}: ${s.title}${done ? ' (cleared)' : ''}`}>
                      {inner}
                    </Link>
                  ) : (
                    <div className="panel-link" aria-disabled="true" title={`Clear stage ${s.n - 1} to unlock`}>
                      {inner}
                    </div>
                  )}
                  {done && <span className="stamp" aria-hidden="true">DONE</span>}
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="toolbox-h" className="toolbox">
          <h2 id="toolbox-h" className="section-title">Your toolbox</h2>
          {!hydrated ? null : saved.length === 0 ? (
            <p className="muted">Nothing yet. Clear stage 1 and your retriever will live here.</p>
          ) : (
            <div className="tool-grid">
              {saved.map((c) => {
                const Icon = STAGE_ICON[c.stageId];
                const st = STAGES.find((s) => s.id === c.stageId);
                return (
                  <article key={c.id} className="tool-card sketch-card">
                    <header>
                      <Icon size={20} aria-hidden="true" />
                      <h3>{c.name}</h3>
                      <button className="icon-btn" aria-label={`Delete ${c.name}`} title="Delete" onClick={() => removeSaved(c.id)}>
                        <Trash2 size={16} />
                      </button>
                    </header>
                    <p className="muted small">
                      Stage {st?.n} · {c.nodes.filter((n) => n.type !== 'stage-out').length} parts
                    </p>
                    <ul>
                      {c.metrics.map((m) => (
                        <li key={m.label}>
                          {m.label}: <b>{m.value}</b>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          )}
          {hydrated && (cleared.length > 0 || saved.length > 0) && (
            <button className="link danger-link" onClick={() => reset()}>
              Reset all progress
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
