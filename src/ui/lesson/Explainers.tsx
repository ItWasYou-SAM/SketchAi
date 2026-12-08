'use client';
// Interactive, animated explainers: one per lesson. Each is a small model of the idea with a control or two, not a
// simulation of the full system. Motion pauses for users who prefer reduced motion.
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

function prefersReduced() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Advances a counter on an interval while playing. */
function useTicker(ms: number, max: number, loop = true) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReduced());
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setT((x) => (x + 1 > max ? (loop ? 0 : x) : x + 1)), ms);
    return () => clearInterval(id);
  }, [playing, ms, max, loop]);
  return { t, setT, playing, setPlaying };
}

function PlayControls({ playing, setPlaying, reset }: { playing: boolean; setPlaying: (p: boolean) => void; reset?: () => void }) {
  return (
    <span className="ex-play">
      <button className="icon-btn" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause animation' : 'Play animation'}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      {reset && (
        <button className="icon-btn" onClick={reset} aria-label="Restart animation">
          <RotateCcw size={16} />
        </button>
      )}
    </span>
  );
}

function Slider({ label, value, min, max, step = 1, onChange, fmt }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="ex-slider">
      <span>
        {label} <b>{fmt ? fmt(value) : value}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className="ex-toggle" aria-pressed={on} onClick={() => onChange(!on)}>
      <span className="ex-switch" aria-hidden="true" />
      {label}
    </button>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="ex-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

function Readout({ items }: { items: { label: string; value: ReactNode; tone?: 'good' | 'bad' | 'warn' }[] }) {
  return (
    <dl className="ex-readout" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((i) => (
        <div key={i.label} className={i.tone ? `t-${i.tone}` : undefined}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ 1 · retrieval */
// deterministic pseudo-random points in three topic clusters
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const POINTS = (() => {
  const r = rand(7);
  const centers = [
    [90, 80],
    [250, 150],
    [120, 210],
  ];
  return Array.from({ length: 54 }, (_, i) => {
    const [cx, cy] = centers[i % 3];
    return { x: cx + (r() - 0.5) * 120, y: cy + (r() - 0.5) * 90 };
  });
})();
const QUERY = { x: 238, y: 140 };
const NEEDLE = { x: 330, y: 56 }; // the passage with the exact ID: embeddings place it far from the query

function RetrievalExplainer() {
  const [k, setK] = useState(5);
  const [hybrid, setHybrid] = useState(false);
  const ranked = useMemo(() => [...POINTS, NEEDLE].map((p) => ({ ...p, d: Math.hypot(p.x - QUERY.x, p.y - QUERY.y) })).sort((a, b) => a.d - b.d), []);
  const needleRank = ranked.findIndex((p) => p.x === NEEDLE.x && p.y === NEEDLE.y);
  const kept = ranked.slice(0, k);
  const found = needleRank < k || hybrid;
  const tokens = (k + (hybrid && needleRank >= k ? 1 : 0)) * 500;
  return (
    <div className="ex">
      <svg viewBox="0 0 380 280" className="ex-svg" role="img" aria-label={`Embedding space with ${POINTS.length + 1} chunks. Top ${k} nearest to the query are highlighted. The answering passage is ${found ? 'found' : 'missed'}.`}>
        {kept.map((p, i) => (
          <line key={`${p.x}-${p.y}`} className="ex-ray" x1={QUERY.x} y1={QUERY.y} x2={p.x} y2={p.y} style={{ animationDelay: `${i * 40}ms` }} />
        ))}
        {hybrid && <path className="ex-ray kw" d={`M${QUERY.x},${QUERY.y} Q ${QUERY.x + 90},${QUERY.y - 10} ${NEEDLE.x},${NEEDLE.y}`} />}
        <circle className="ex-radius" cx={QUERY.x} cy={QUERY.y} r={kept[kept.length - 1].d} />
        {POINTS.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={4.5} className={`ex-pt ${kept.some((q) => q.x === p.x && q.y === p.y) ? 'on' : ''}`} />
        ))}
        <g transform={`translate(${NEEDLE.x} ${NEEDLE.y})`}>
          <rect x={-7} y={-7} width={14} height={14} rx={3} className={`ex-needle ${found ? 'found' : ''}`} />
          <text x={-12} y={4} className="ex-label" textAnchor="end">
            “E-4471”
          </text>
        </g>
        <g transform={`translate(${QUERY.x} ${QUERY.y})`}>
          <circle r={8} className="ex-query" />
          <text x={0} y={-14} className="ex-label strong" textAnchor="middle">
            query
          </text>
        </g>
      </svg>
      <div className="ex-controls">
        <Slider label="Top-k" value={k} min={1} max={20} onChange={setK} />
        <Toggle label="Add keyword search (BM25)" on={hybrid} onChange={setHybrid} />
        <Readout
          items={[
            { label: 'Answer passage', value: found ? 'found' : 'missed', tone: found ? 'good' : 'bad' },
            { label: 'Rank by meaning', value: `#${needleRank + 1}` },
            { label: 'Context sent', value: `${tokens.toLocaleString()} tok`, tone: tokens > 4000 ? 'warn' : undefined },
          ]}
        />
        <p className="ex-note">The question mentions an exact error code. By meaning, its passage ranks #{needleRank + 1}, so dense search alone needs a very wide net — keyword search finds it directly.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 2 · context */
type CtxMode = 'full' | 'window' | 'summary';
const SYS = 2000;
const PER_TURN = 350;
const K = 4;
const SUMMARY = 500;
function ctxTokens(mode: CtxMode, turn: number) {
  const history = turn - 1;
  if (mode === 'full') return { sys: SYS, summary: 0, verbatim: history * PER_TURN };
  if (mode === 'window') return { sys: SYS, summary: 0, verbatim: Math.min(history, K) * PER_TURN };
  return { sys: SYS, summary: history > K ? SUMMARY : 0, verbatim: Math.min(history, K) * PER_TURN };
}
function ContextExplainer() {
  const [mode, setMode] = useState<CtxMode>('full');
  const { t, setT, playing, setPlaying } = useTicker(550, 20);
  const turn = Math.max(1, t);
  const max = SYS + 19 * PER_TURN;
  const now = ctxTokens(mode, turn);
  const avg = Math.round(Array.from({ length: turn }, (_, i) => ctxTokens(mode, i + 1)).reduce((n, c) => n + c.sys + c.summary + c.verbatim, 0) / turn);
  const recalls = mode === 'full' || turn - 1 <= K + 2 ? 'yes' : mode === 'summary' ? 'the gist' : 'no';
  return (
    <div className="ex">
      <svg viewBox="0 0 380 230" className="ex-svg" role="img" aria-label={`Tokens sent on each of ${turn} turns with the ${mode} strategy.`}>
        <line x1={20} y1={200} x2={370} y2={200} className="ex-axis" />
        {Array.from({ length: 20 }, (_, i) => {
          const c = ctxTokens(mode, i + 1);
          const h = (v: number) => (v / max) * 180;
          const x = 24 + i * 17;
          const shown = i < turn;
          return (
            <g key={i} className={`ex-bar ${shown ? 'on' : ''}`}>
              <rect x={x} y={200 - h(c.sys)} width={12} height={h(c.sys)} className="seg-sys" />
              <rect x={x} y={200 - h(c.sys + c.summary)} width={12} height={h(c.summary)} className="seg-sum" />
              <rect x={x} y={200 - h(c.sys + c.summary + c.verbatim)} width={12} height={h(c.verbatim)} className="seg-hist" />
            </g>
          );
        })}
        <text x={24} y={218} className="ex-label">
          turn 1
        </text>
        <text x={330} y={218} className="ex-label">
          turn 20
        </text>
      </svg>
      <div className="ex-controls">
        <div className="ex-row">
          <Segmented
            label="Strategy"
            value={mode}
            onChange={setMode}
            options={[
              { v: 'full', l: 'Full history' },
              { v: 'window', l: `Window K=${K}` },
              { v: 'summary', l: 'Summary + K' },
            ]}
          />
          <PlayControls playing={playing} setPlaying={setPlaying} reset={() => setT(0)} />
        </div>
        <div className="ex-legend">
          <span className="seg-sys">system prompt</span>
          <span className="seg-sum">summary</span>
          <span className="seg-hist">verbatim history</span>
        </div>
        <Readout
          items={[
            { label: 'Turn', value: `${turn} / 20` },
            { label: 'Sent this turn', value: `${(now.sys + now.summary + now.verbatim).toLocaleString()} tok` },
            { label: 'Average so far', value: `${avg.toLocaleString()} tok`, tone: avg > 3000 ? 'warn' : undefined },
            { label: 'Recalls turn 3?', value: recalls, tone: recalls === 'no' ? 'bad' : 'good' },
          ]}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 3 · rag */
function RagExplainer() {
  const [rewrite, setRewrite] = useState(true);
  const [rerank, setRerank] = useState(true);
  const [cache, setCache] = useState(false);
  const { t, playing, setPlaying } = useTicker(40, 100);
  const chunks = rerank ? 5 : 30;
  const promptTok = 2500 + chunks * 400 + 600;
  const cachedTok = cache ? 2500 : 0;
  // illustrative: prefill ~0.12 ms per uncached token, ~0.012 ms per cached token
  const prefill = Math.round((promptTok - cachedTok) * 0.12 + cachedTok * 0.012);
  const steps = [
    { name: 'Rewrite', ms: rewrite ? 300 : 0 },
    { name: 'Retrieve', ms: 120 },
    { name: 'Rerank', ms: rerank ? 150 : 0 },
    { name: 'Prefill', ms: prefill },
  ].filter((s) => s.ms > 0);
  const ttft = steps.reduce((n, s) => n + s.ms, 0);
  const scale = 250 / 2400;
  const X0 = 118;
  // illustrative prices: $3 / M input, $0.30 / M cached input, $15 / M output, 300 output tokens
  const cost = ((promptTok - cachedTok) * 3 + cachedTok * 0.3 + 300 * 15) / 1e6;
  const cursor = (t / 100) * ttft;
  let x = 0;
  return (
    <div className="ex">
      <svg viewBox="0 0 380 200" className="ex-svg" role="img" aria-label={`Waterfall: time to first token about ${ttft} milliseconds.`}>
        {steps.map((s, i) => {
          const x0 = x;
          x += s.ms;
          return (
            <g key={s.name}>
              <text x={6} y={35 + i * 34} className="ex-label">
                {s.name} · {s.ms} ms
              </text>
              <rect x={X0 + x0 * scale} y={20 + i * 34} width={Math.max(3, s.ms * scale)} height={22} rx={5} className={`ex-wf wf-${i}`} />
            </g>
          );
        })}
        <line x1={X0 + cursor * scale} x2={X0 + cursor * scale} y1={10} y2={170} className="ex-cursor" />
        <line x1={X0 + ttft * scale} x2={X0 + ttft * scale} y1={10} y2={185} className="ex-ttft" />
        <text x={Math.min(300, X0 + 4 + ttft * scale)} y={196} className="ex-label strong">
          first token
        </text>
      </svg>
      <div className="ex-controls">
        <div className="ex-row wrap">
          <Toggle label="Query rewriter" on={rewrite} onChange={setRewrite} />
          <Toggle label="Reranker (keep 5)" on={rerank} onChange={setRerank} />
          <Toggle label="Prompt caching" on={cache} onChange={setCache} />
          <PlayControls playing={playing} setPlaying={setPlaying} />
        </div>
        <Readout
          items={[
            { label: 'Time to first token', value: `${(ttft / 1000).toFixed(2)} s` },
            { label: 'Prompt', value: `${promptTok.toLocaleString()} tok` },
            { label: 'Cost / 1k requests', value: `$${(cost * 1000).toFixed(2)}` },
          ]}
        />
        <p className="ex-note">The rewriter costs time but fixes follow-ups; the reranker adds a step yet shrinks the prompt; caching makes the shared 2,500-token prefix nearly free to prefill.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 4 · harness */
const LOOP = ['Think', 'Act (tool)', 'Observe'];
function HarnessExplainer() {
  const [n, setN] = useState(15);
  const [p, setP] = useState(97);
  const { t, playing, setPlaying } = useTicker(700, 2);
  const success = Math.pow(p / 100, n);
  const pts = Array.from({ length: 30 }, (_, i) => `${(160 + i * 7).toFixed(1)},${(150 - Math.pow(p / 100, i + 1) * 120).toFixed(1)}`).join(' ');
  return (
    <div className="ex">
      <svg viewBox="0 0 380 190" className="ex-svg" role="img" aria-label={`Agent loop. With ${n} steps at ${p}% each, the task succeeds ${(success * 100).toFixed(0)}% of the time.`}>
        <g transform="translate(72 100)">
          <circle r={48} className="ex-ring" />
          {LOOP.map((l, i) => {
            const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
            return (
              <g key={l} transform={`translate(${(Math.cos(a) * 48).toFixed(1)} ${(Math.sin(a) * 48).toFixed(1)})`}>
                <circle r={i === t ? 11 : 8} className={`ex-loop-dot ${i === t ? 'on' : ''}`} />
                <text y={i === 0 ? -16 : 24} className={`ex-label mid ${i === t ? 'strong' : ''}`}>
                  {l}
                </text>
              </g>
            );
          })}
        </g>
        <g>
          <line x1={160} y1={150} x2={370} y2={150} className="ex-axis" />
          <line x1={160} y1={30} x2={160} y2={150} className="ex-axis" />
          <polyline points={pts} className="ex-curve" />
          <circle cx={160 + (n - 1) * 7} cy={+(150 - success * 120).toFixed(1)} r={5} className="ex-mark" />
          <text x={160} y={166} className="ex-label">
            1 step
          </text>
          <text x={370} y={166} className="ex-label" textAnchor="end">
            30 steps
          </text>
          <text x={166} y={26} className="ex-label">
            P(task succeeds)
          </text>
        </g>
      </svg>
      <div className="ex-controls">
        <Slider label="Steps per task" value={n} min={1} max={30} onChange={setN} />
        <Slider label="Each step succeeds" value={p} min={90} max={99.5} step={0.5} onChange={setP} fmt={(v) => `${v}%`} />
        <div className="ex-row">
          <Readout items={[{ label: 'Task succeeds', value: `${(success * 100).toFixed(0)}%`, tone: success >= 0.82 ? 'good' : success >= 0.6 ? 'warn' : 'bad' }]} />
          <PlayControls playing={playing} setPlaying={setPlaying} />
        </div>
        <p className="ex-note">
          {p}%<sup>{n}</sup> = {(success * 100).toFixed(1)}%. Halving the steps does more for reliability than a slightly better model.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 5 · gateway */
const SLOTS = 40;
const DOWN_FROM = 12;
const DOWN_TO = 28;
const GX = 60; // bars start after the row labels
const GS = 7.6; // slot width
function GatewayExplainer() {
  const [breaker, setBreaker] = useState(true);
  const { t, setT, playing, setPlaying } = useTicker(260, SLOTS);
  // per slot: where the request went and how it ended
  const slots = useMemo(() => {
    const out: { route: 'primary' | 'fallback' | 'probe'; slow: boolean; state: 'closed' | 'open' | 'half' }[] = [];
    let fails = 0;
    let openUntil = -1;
    for (let i = 0; i < SLOTS; i++) {
      const down = i >= DOWN_FROM && i < DOWN_TO;
      if (breaker && i < openUntil) {
        out.push({ route: 'fallback', slow: false, state: 'open' });
        continue;
      }
      const half = breaker && openUntil > 0 && i === openUntil;
      if (down) {
        fails++;
        // without a breaker, each request burns retries + backoff before failing over
        out.push({ route: half ? 'probe' : 'fallback', slow: true, state: half ? 'half' : 'closed' });
        // a failed half-open probe re-opens the breaker at once; otherwise three failures in a row open it
        if (breaker && (half || fails >= 3)) {
          openUntil = i + 6;
          fails = 0;
        }
      } else {
        fails = 0;
        out.push({ route: half ? 'probe' : 'primary', slow: false, state: half ? 'half' : 'closed' });
        openUntil = -1;
      }
    }
    return out;
  }, [breaker]);
  const cur = slots[Math.min(t, SLOTS - 1)];
  const seen = slots.slice(0, t + 1);
  const slow = seen.filter((s) => s.slow).length;
  return (
    <div className="ex">
      <svg viewBox="0 0 380 170" className="ex-svg" role="img" aria-label={`Requests over time through an outage, circuit breaker ${breaker ? 'on' : 'off'}. ${slow} requests waited on retries.`}>
        <rect x={GX + DOWN_FROM * GS - 2} y={18} width={(DOWN_TO - DOWN_FROM) * GS + 2} height={112} rx={6} className="ex-outage" />
        <text x={GX + DOWN_FROM * GS} y={14} className="ex-label bad">
          primary outage
        </text>
        <text x={6} y={52} className="ex-label">
          primary
        </text>
        <text x={6} y={112} className="ex-label">
          fallback
        </text>
        {slots.map((s, i) => {
          const y = s.route === 'fallback' ? 100 : 40;
          return i <= t ? <rect key={i} x={GX + i * GS} y={y} width={GS - 2} height={s.slow ? 26 : 14} rx={2} className={`ex-req ${s.route} ${s.slow ? 'slow' : ''}`} /> : null;
        })}
        <g transform="translate(12 150)">
          {(['closed', 'open', 'half'] as const).map((st, i) => (
            <g key={st} transform={`translate(${i * 120} 0)`}>
              <circle r={6} cx={6} cy={0} className={`ex-state ${st} ${cur.state === st ? 'on' : ''}`} />
              <text x={18} y={4} className={`ex-label ${cur.state === st ? 'strong' : ''}`}>
                {st === 'half' ? 'half-open' : st}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <div className="ex-controls">
        <div className="ex-row">
          <Toggle label="Circuit breaker" on={breaker} onChange={setBreaker} />
          <PlayControls playing={playing} setPlaying={setPlaying} reset={() => setT(0)} />
        </div>
        <Readout
          items={[
            { label: 'Breaker', value: !breaker ? 'none' : cur.state === 'half' ? 'half-open' : cur.state, tone: cur.state === 'open' ? 'warn' : undefined },
            { label: 'Slowed by retries', value: `${slow} requests`, tone: slow > 6 ? 'bad' : slow ? 'warn' : 'good' },
          ]}
        />
        <div className="ex-legend">
          <span className="lg-primary">primary</span>
          <span className="lg-fallback">fallback</span>
          <span className="lg-probe">half-open probe</span>
          <span className="lg-slow">waited on retries</span>
        </div>
        <p className="ex-note">Tall bars waited on retries and backoff before failing over. With a breaker, three failures open it and later requests go straight to the fallback until a half-open probe succeeds.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 6 · production */
function ProductionExplainer() {
  const [load, setLoad] = useState(60);
  const [spike, setSpike] = useState(false);
  const rho = Math.min(0.99, ((spike ? load * 1.6 : load) / 100));
  const wait = 1 / (1 - rho); // in units of service time
  const queue = Math.min(18, Math.round(rho * rho / (1 - rho))); // M/M/1 mean queue length
  const curve = Array.from({ length: 50 }, (_, i) => {
    const r = (i / 50) * 0.98;
    return `${(30 + r * 320).toFixed(1)},${(150 - Math.min(120, (1 / (1 - r)) * 6)).toFixed(1)}`;
  }).join(' ');
  return (
    <div className="ex">
      <svg viewBox="0 0 380 210" className="ex-svg" role="img" aria-label={`Utilisation ${(rho * 100).toFixed(0)}%, time in system ${wait.toFixed(1)} times the service time.`}>
        <line x1={30} y1={150} x2={360} y2={150} className="ex-axis" />
        <line x1={30} y1={20} x2={30} y2={150} className="ex-axis" />
        <polyline points={curve} className="ex-curve" />
        <circle cx={+(30 + rho * 320).toFixed(1)} cy={+(150 - Math.min(120, wait * 6)).toFixed(1)} r={6} className={`ex-mark ${rho > 0.85 ? 'bad' : ''}`} />
        <text x={34} y={166} className="ex-label">
          0%
        </text>
        <text x={320} y={166} className="ex-label">
          100%
        </text>
        <text x={36} y={16} className="ex-label">
          time in system
        </text>
        <g transform="translate(30 186)">
          {Array.from({ length: queue }, (_, i) => (
            <circle key={i} cx={256 - i * 14} cy={0} r={5} className="ex-q" style={{ animationDelay: `${i * 60}ms` }} />
          ))}
          <rect x={270} y={-11} width={44} height={22} rx={6} className={`ex-server ${rho > 0.85 ? 'hot' : ''}`} style={{ animationDuration: `${Math.max(0.25, 1.6 * (1 - rho))}s` }} />
          <text x={278} y={4} className="ex-label">
            server
          </text>
        </g>
      </svg>
      <div className="ex-controls">
        <Slider label="Average load" value={load} min={10} max={95} onChange={setLoad} fmt={(v) => `${v}% of capacity`} />
        <Toggle label="Traffic spike (×1.6)" on={spike} onChange={setSpike} />
        <Readout
          items={[
            { label: 'Utilisation', value: `${(rho * 100).toFixed(0)}%`, tone: rho > 0.85 ? 'bad' : rho > 0.7 ? 'warn' : 'good' },
            { label: 'Time in system (× service)', value: `${wait.toFixed(1)}×`, tone: wait > 6 ? 'bad' : undefined },
            { label: 'Waiting', value: queue },
          ]}
        />
        <p className="ex-note">{spike && rho >= 0.99 ? 'Arrivals exceed capacity: the queue grows without limit until requests time out. Shed load or add capacity.' : 'W = 1/(1−ρ) in units of service time. The last 20% of utilisation costs more latency than the first 80%.'}</p>
      </div>
    </div>
  );
}

const BY_STAGE: Record<string, () => ReactNode> = {
  retrieval: RetrievalExplainer,
  context: ContextExplainer,
  rag: RagExplainer,
  harness: HarnessExplainer,
  gateway: GatewayExplainer,
  production: ProductionExplainer,
};

/** The animated explainer for a lesson. */
export function Explainer({ id }: { id: string }) {
  const E = BY_STAGE[id];
  return E ? <E /> : null;
}
