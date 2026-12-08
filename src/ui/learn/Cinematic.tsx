'use client';
// Cinematic and playful pieces of the Learn page: the request's journey through the six stages, a rank card with
// badges, a find-the-bottleneck warm-up, confetti, scroll reveals and a cursor spotlight. All motion stops for users
// who prefer reduced motion, and everything is readable before scripts run.
import { ArrowRight, Award, BookOpen, Check, Flame, Lock, RotateCcw, Sparkles, Trophy, Zap } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { STAGES } from '../../engine/curriculum';
import { badgesOf, rankOf, RANKS, useFun, xpOf } from '../../fun';
import type { StageResult } from '../../progress';
import type { SavedComponent } from '../../engine/composite';
import { STAGE_ICON } from '../icons';
import { reducedMotion, STAGE_HUE } from './motion';

const subscribeReduced = (cb: () => void) => {
  const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  m?.addEventListener('change', cb);
  return () => m?.removeEventListener('change', cb);
};

/* ------------------------------------------------------------------ the journey */
const W = 1000;
const H = 260;
// a wave through six stations
const STATIONS = STAGES.map((s, i) => ({ id: s.id, x: 80 + i * 168, y: i % 2 ? 175 : 85 }));
const PATH = (() => {
  const p = [`M 0 ${H / 2}`, `C 40 ${H / 2}, 40 ${STATIONS[0].y}, ${STATIONS[0].x} ${STATIONS[0].y}`];
  for (let i = 1; i < STATIONS.length; i++) {
    const a = STATIONS[i - 1];
    const b = STATIONS[i];
    const mx = (a.x + b.x) / 2;
    p.push(`C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`);
  }
  const last = STATIONS[STATIONS.length - 1];
  p.push(`C ${last.x + 50} ${last.y}, ${W - 40} ${H / 2}, ${W} ${H / 2}`);
  return p.join(' ');
})();

export function Journey({ cleared, nextId, hydrated, unlocked }: { cleared: string[]; nextId: string; hydrated: boolean; unlocked: (id: string) => boolean }) {
  const pathRef = useRef<SVGPathElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [at, setAt] = useState(0); // index of the station the packet last passed
  const [picked, setPicked] = useState<string | null>(null);
  const reduced = useSyncExternalStore(subscribeReduced, reducedMotion, () => false);
  const [chosen, setPlaying] = useState<boolean | null>(null);
  const playing = chosen ?? !reduced;
  const stops = useRef<number[]>([]);

  // length along the path at which each station sits
  useEffect(() => {
    const p = pathRef.current;
    if (!p) return;
    const L = p.getTotalLength();
    stops.current = STATIONS.map((s) => {
      let best = 0;
      let bestD = Infinity;
      for (let l = 0; l <= L; l += 4) {
        const q = p.getPointAtLength(l);
        const d = Math.hypot(q.x - s.x, q.y - s.y);
        if (d < bestD) {
          bestD = d;
          best = l;
        }
      }
      return best;
    });
  }, []);

  useEffect(() => {
    const p = pathRef.current;
    if (!p || !playing) return;
    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    if (wrap.current) io.observe(wrap.current);
    const L = p.getTotalLength();
    const start = performance.now();
    const DUR = 12000;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const l = (((now - start) % DUR) / DUR) * L;
      const q = p.getPointAtLength(l);
      setPos({ x: q.x, y: q.y });
      let idx = -1;
      stops.current.forEach((s, i) => l >= s - 6 && (idx = i));
      setAt(idx);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [playing]);

  const focus = picked ?? (at >= 0 ? STAGES[at].id : STAGES[0].id);
  const fs = STAGES.find((s) => s.id === focus)!;
  const open = hydrated && unlocked(fs.id);
  return (
    <section className="jr" aria-labelledby="jr-h" ref={wrap} data-reveal>
      <div className="jr-head">
        <div>
          <p className="jr-kicker">
            <Sparkles size={14} aria-hidden="true" /> The journey of one request
          </p>
          <h2 id="jr-h">Six stops between a question and a shipped answer</h2>
        </div>
        <button className="jr-play" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
      <div className="jr-stage">
        <svg viewBox={`0 0 ${W} ${H}`} className="jr-svg" role="img" aria-label="A request travels through the six stages: Retrieval, Context Management, RAG, Harness, Multi-model System and Production.">
          <defs>
            <linearGradient id="jr-grad" x1="0" x2="1">
              {STAGES.map((s, i) => (
                <stop key={s.id} offset={`${(i / (STAGES.length - 1)) * 100}%`} stopColor={`oklch(0.72 0.14 ${STAGE_HUE[s.id]})`} />
              ))}
            </linearGradient>
            <radialGradient id="jr-glow">
              <stop offset="0%" stopColor="#fff" stopOpacity="1" />
              <stop offset="35%" stopColor="#ffd9a8" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#ff8a50" stopOpacity="0" />
            </radialGradient>
          </defs>
          <path d={PATH} className="jr-path-bg" />
          <path d={PATH} ref={pathRef} className="jr-path" stroke="url(#jr-grad)" />
          {STATIONS.map((st, i) => {
            const s = STAGES[i];
            const done = cleared.includes(s.id);
            const lit = i <= at;
            return (
              <g key={st.id} onClick={() => { setPicked(s.id); setPlaying(false); }} transform={`translate(${st.x} ${st.y})`} style={{ ['--h' as string]: STAGE_HUE[s.id] }} className={`jr-station${lit ? ' lit' : ''}${focus === s.id ? ' focus' : ''}${done ? ' done' : ''}${s.id === nextId && hydrated ? ' next' : ''}`}>
                <circle r={34} className="jr-halo" />
                <circle r={22} className="jr-node" />
                <text y={5} className="jr-n">
                  {done ? '✓' : s.n}
                </text>
                <text y={i % 2 ? 50 : -36} className="jr-name">
                  {s.title}
                </text>
              </g>
            );
          })}
          {pos && (
            <g transform={`translate(${pos.x} ${pos.y})`} className="jr-packet">
              <circle r={22} fill="url(#jr-glow)" />
              <circle r={5} className="jr-core" />
            </g>
          )}
        </svg>
        <div className="jr-stations" role="group" aria-label="Show a stage">
          {STAGES.map((s) => {
            const Icon = STAGE_ICON[s.id];
            return (
              <button key={s.id} aria-pressed={focus === s.id} aria-controls="jr-caption" className="jr-tab" style={{ ['--h' as string]: STAGE_HUE[s.id] }} onClick={() => { setPicked(s.id); setPlaying(false); }}>
                <Icon size={15} aria-hidden="true" /> <span>{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="jr-caption" id="jr-caption" aria-live={playing ? 'off' : 'polite'} style={{ ['--h' as string]: STAGE_HUE[fs.id] }} key={fs.id}>
        <span className="jr-cap-n">Stage {fs.n}</span>
        <div className="jr-cap-text">
          <b>
            {fs.title} — {fs.kicker}
          </b>
          <span>{fs.story}</span>
        </div>
        <div className="jr-cap-actions">
          <Link href={`/learn/${fs.id}`} className="jr-btn">
            <BookOpen size={15} aria-hidden="true" /> Lesson
          </Link>
          {open ? (
            <Link href={`/stage/${fs.id}`} className="jr-btn primary">
              {cleared.includes(fs.id) ? 'Revisit' : 'Play'} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : (
            <span className="jr-btn locked">
              <Lock size={14} aria-hidden="true" /> Locked
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ rank and badges */
export function RankCard({ cleared, results, saved, hydrated }: { cleared: string[]; results: Record<string, StageResult>; saved: SavedComponent[]; hydrated: boolean }) {
  const quiz = useFun((s) => s.quiz);
  const bestStreak = useFun((s) => s.bestStreak);
  const xp = xpOf(cleared, results, saved, quiz, bestStreak);
  const rank = rankOf(xp.total);
  const badges = badgesOf(cleared, saved, quiz, bestStreak);
  const got = badges.filter((b) => b.got).length;
  const C = 2 * Math.PI * 42;
  return (
    <section className="rk" aria-labelledby="rk-h" data-reveal>
      <div className="rk-main">
        <div className="rk-ring" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <circle cx={50} cy={50} r={42} className="rk-track" />
            <circle cx={50} cy={50} r={42} className="rk-fill" strokeDasharray={C} strokeDashoffset={hydrated ? C * (1 - rank.pct) : C} />
          </svg>
          <Trophy size={26} />
        </div>
        <div className="rk-text">
          <p className="rk-kicker">Your rank</p>
          <h2 id="rk-h">{hydrated ? rank.cur.name : '—'}</h2>
          <p className="rk-xp">
            <Zap size={14} aria-hidden="true" /> <b>{hydrated ? xp.total : 0}</b> XP
            {rank.next && hydrated && (
              <span>
                · {rank.next.xp - xp.total} to {rank.next.name}
              </span>
            )}
          </p>
          <ol className="rk-ladder" aria-label="Ranks">
            {RANKS.map((r, i) => (
              <li key={r.name} className={hydrated && i <= rank.index ? 'on' : ''}>
                {r.name}
              </li>
            ))}
          </ol>
          <p className="rk-how">Earn XP by clearing stages (120), hitting targets (10 each), saving parts (20), answering lesson quizzes (15 per right answer) and the warm-up game.</p>
        </div>
      </div>
      <div className="rk-badges">
        <p className="rk-kicker">
          <Award size={14} aria-hidden="true" /> Badges {hydrated ? `${got}/${badges.length}` : ''}
        </p>
        <ul>
          {badges.map((b) => (
            <li key={b.id} className={hydrated && b.got ? 'got' : ''} title={b.how}>
              <span className="rk-medal" aria-hidden="true">
                {hydrated && b.got ? <Check size={14} strokeWidth={3} /> : <Lock size={12} />}
              </span>
              <span>
                <b>{b.name}</b>
                <small>{b.how}</small>
              </span>
              <span className="sr-only">{hydrated && b.got ? '(earned)' : '(locked)'}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ warm-up game */
interface Round {
  title: string;
  parts: { name: string; ms: number }[];
  why: string;
}
const ROUNDS: Round[] = [
  { title: 'A support bot answers in 6 seconds', parts: [{ name: 'Input guard (regex)', ms: 2 }, { name: 'Vector search', ms: 40 }, { name: 'LLM, 12k-token prompt', ms: 5400 }, { name: 'Output check', ms: 25 }], why: 'Prefill time grows with prompt length. 12k tokens of context dominates; rerank to fewer chunks or cache the prefix.' },
  { title: 'Search results take 2 seconds before the model even starts', parts: [{ name: 'Query rewrite (small model)', ms: 280 }, { name: 'Embed the query', ms: 30 }, { name: 'Rerank 200 candidates', ms: 1500 }, { name: 'Vector index', ms: 35 }], why: 'A cross-encoder reranker reads every candidate with the query. Rerank 40, not 200.' },
  { title: 'An agent takes a minute per task', parts: [{ name: 'Planner call', ms: 2200 }, { name: '14 tool steps, one at a time', ms: 48000 }, { name: 'Final answer', ms: 3500 }, { name: 'Guardrails', ms: 60 }], why: 'Sequential steps add up. Fewer steps, parallel tool calls, or plan-and-execute cut most of it.' },
  { title: 'p99 hits 40 s at launch, p50 is fine', parts: [{ name: 'Rate limiter', ms: 1 }, { name: 'Queue at 97% GPU utilisation', ms: 36000 }, { name: 'Decode 300 tokens', ms: 3000 }, { name: 'Cache lookup', ms: 2 }], why: 'Near full utilisation, waiting time explodes. Add replicas, shed load, or overflow to an API model.' },
  { title: 'Every chat turn gets slower as the conversation grows', parts: [{ name: 'Re-sending 19 turns of history', ms: 3100 }, { name: 'Retrieval', ms: 120 }, { name: 'Safety classifier', ms: 22 }, { name: 'Streaming the reply', ms: 900 }], why: 'Full history grows every turn. A window plus a rolling summary keeps the prompt flat.' },
  { title: 'Requests stall for 30 s during a provider outage', parts: [{ name: 'Retries + backoff against a dead provider', ms: 28000 }, { name: 'Fallback model', ms: 1800 }, { name: 'Exact cache', ms: 1 }, { name: 'Auth', ms: 4 }], why: 'Without a circuit breaker every request burns its retries first. Trip the breaker and fail over fast.' },
];
const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)} s` : `${ms} ms`);

export function BottleneckGame({ onWin }: { onWin: (x: number, y: number) => void }) {
  const [order] = useState(() => ROUNDS.map((_, i) => i));
  const [round, setRound] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [streak, setStreak] = useState(0);
  const recordStreak = useFun((s) => s.recordStreak);
  const best = useFun((s) => s.bestStreak);
  const r = ROUNDS[order[round % order.length]];
  // show the parts in a stable shuffled order so the slowest is not always third
  const shown = useMemo(() => r.parts.map((p, i) => ({ ...p, i })).sort((a, b) => ((a.name.length * 7 + round) % 5) - ((b.name.length * 7 + round) % 5)), [r, round]);
  const max = Math.max(...r.parts.map((p) => p.ms));
  const slowest = r.parts.findIndex((p) => p.ms === max);
  const correct = pick !== null && pick === slowest;
  const choose = (i: number, e: React.MouseEvent) => {
    if (pick !== null) return;
    setPick(i);
    if (i === slowest) {
      const n = streak + 1;
      setStreak(n);
      recordStreak(n);
      onWin(e.clientX, e.clientY);
    } else setStreak(0);
  };
  return (
    <section className="bg" aria-labelledby="bg-h" data-reveal>
      <div className="bg-head">
        <div>
          <p className="jr-kicker dark">
            <Flame size={14} aria-hidden="true" /> 30-second warm-up
          </p>
          <h2 id="bg-h">Find the bottleneck</h2>
          <p className="muted small">Click the part you think is slowest. Every stage on the path is about spotting this.</p>
        </div>
        <div className="bg-score" aria-live="polite">
          <span>
            <b>{streak}</b> streak
          </span>
          <span>
            <b>{best}</b> best
          </span>
        </div>
      </div>
      <p className="bg-title">
        <span className="bg-round">Round {(round % ROUNDS.length) + 1}</span> {r.title}
      </p>
      <ul className="bg-parts">
        {shown.map((p) => {
          const state = pick === null ? '' : p.i === slowest ? 'slow' : p.i === pick ? 'wrong' : 'rest';
          return (
            <li key={p.name}>
              <button className={`bg-part ${state}`} onClick={(e) => choose(p.i, e)} disabled={pick !== null} aria-label={pick === null ? `Pick ${p.name}` : `${p.name}: ${fmt(p.ms)}`}>
                <span className="bg-name">{p.name}</span>
                <span className="bg-bar" aria-hidden="true">
                  <span style={{ width: pick === null ? '0%' : `${Math.max(1.5, (p.ms / max) * 100)}%` }} />
                </span>
                <span className="bg-ms">{pick === null ? '?' : fmt(p.ms)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {pick !== null && (
        <div className={`bg-result ${correct ? 'right' : 'wrong'}`} role="status">
          <b>{correct ? (streak >= 3 ? `On fire — ${streak} in a row!` : 'Spot on.') : 'Not this time.'}</b> {r.why}
          <button className="btn btn-primary" onClick={() => { setPick(null); setRound(round + 1); }}>
            Next round <ArrowRight size={15} aria-hidden="true" />
          </button>
          {!correct && (
            <button className="link" onClick={() => setPick(null)}>
              <RotateCcw size={13} aria-hidden="true" /> Try this one again
            </button>
          )}
        </div>
      )}
    </section>
  );
}
