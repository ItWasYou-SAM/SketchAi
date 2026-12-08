'use client';
import { useReactFlow } from '@xyflow/react';
import { Check, ChevronRight, FileBarChart, Lock, Maximize, Minus, PanelLeftClose, PanelLeftOpen, Pause, Play, Plus, RotateCcw, SkipForward } from 'lucide-react';
import Link from 'next/link';
import { CanvasTools } from './CanvasNotes';
import { STAGES } from '../engine/curriculum';
import { CATEGORIES, REGISTRY } from '../engine/registry';
import { useProgress } from '../progress';
import { TEMPLATES } from '../engine/templates';
import { useStore } from '../store';
import { OPENED, openSandbox, resetSandbox } from '../sandboxSaves';
import { fmtMs, fmtUsd } from './format';

const MIN = 0.1;
const MAX = 5000;
const toSlider = (r: number) => (Math.log(Math.max(MIN, r) / MIN) / Math.log(MAX / MIN)) * 1000;
const fromSlider = (v: number) => MIN * Math.pow(MAX / MIN, v / 1000);
const TICKS = [1, 10, 100, 1000];
const SPEEDS = [1, 2, 5, 10];

function Metric({ label, value, tone, big }: { label: string; value: string; tone?: 'ok' | 'warn' | 'bad'; big?: boolean }) {
  return (
    <div className={`hud-metric ${big ? 'big' : ''}`}>
      <span>{label}</span>
      <b className={tone ? `t-${tone}` : ''}>{value}</b>
    </div>
  );
}

/** Bar under the app bar: offered load, the live numbers, a one-line status and the report button. */
export function LiveCard() {
  const rps = useStore((s) => {
    const src = s.nodes.find((n) => n.type === 'component' && REGISTRY[n.data.type]?.isSource);
    return src ? Number(src.data.params.rps) : 0;
  });
  const baseline = useStore((s) => s.baselineRps);
  const sys = useStore((s) => s.snapshot?.system);
  const weight = useStore((s) => s.snapshot?.weight ?? 1);
  const { setLoad, mode, runReport, reporting } = useStore();
  const locked = mode === 'stage';
  const p99Tone = !sys ? undefined : sys.p99 > 20000 ? 'bad' : sys.p99 > 8000 ? 'warn' : 'ok';
  const failTone = !sys ? undefined : sys.failing > 0.05 ? 'bad' : sys.failing > 0.01 ? 'warn' : 'ok';
  const accTone = !sys ? undefined : sys.accuracy < 0.8 ? 'bad' : sys.accuracy < 0.92 ? 'warn' : 'ok';
  return (
    <section className="livebar" aria-label="Live numbers">
      <div className="lb-load">
        <span className="lb-label">Offered load {locked && <Lock size={11} aria-label="fixed by the stage" />}</span>
        <span className="lb-rps">
          <b className="hud-rps">{rps >= 100 ? rps.toFixed(0) : rps.toPrecision(2)}</b> <span className="muted">req/s</span>
          <span className="mult" title="relative to the template's baseline">{(rps / Math.max(1e-9, baseline)).toFixed(1)}×</span>
        </span>
      </div>
      <div className="hud-slider">
        <input type="range" min={0} max={1000} value={toSlider(rps)} onChange={(e) => setLoad(fromSlider(Number(e.target.value)))} aria-label="Offered load" disabled={locked} title={locked ? 'Stage scenarios use fixed traffic — try any load in the Sandbox' : undefined} />
        <div className="hud-ticks">
          {TICKS.map((t) => (
            <span key={t} style={{ left: `${toSlider(t) / 10}%` }}>
              {t >= 1000 ? `${t / 1000}k` : t}
            </span>
          ))}
        </div>
      </div>
      <div className="hud-metrics">
        <Metric big label="p99 latency" value={sys && sys.goodput > 0 ? fmtMs(sys.p99) : '—'} tone={p99Tone} />
        <Metric label="TTFT p99" value={sys && sys.goodput > 0 ? fmtMs(sys.ttftP99) : '—'} />
        <Metric label="Goodput" value={sys ? `${sys.goodput >= 100 ? sys.goodput.toFixed(0) : sys.goodput.toFixed(1)}/s` : '—'} />
        <Metric label="Failing" value={sys ? `${(sys.failing * 100).toFixed(0)}%` : '—'} tone={failTone} />
        <Metric label="Spend" value={sys ? `${fmtUsd(sys.spendPerHr)}/h` : '—'} />
        <Metric label="Accuracy" value={sys && sys.accuracy > 0 ? `${(sys.accuracy * 100).toFixed(0)}%` : '—'} tone={accTone} />
      </div>
      <div className="lb-end">
        <StatusLine />
        {weight > 1 && (
          <span className="hud-note" title="At very high load each simulated request stands for several real ones; queueing, cost and rates are weighted accordingly.">
            1 sim = {weight} req
          </span>
        )}
        <button className="btn btn-primary btn-sm" onClick={() => runReport(true)} disabled={reporting} title="Run a seeded Monte-Carlo and open the full analysis" aria-label={mode === 'stage' ? 'Report' : 'Full report'}>
          <FileBarChart size={15} aria-hidden="true" /> <span className="btn-label">{reporting ? 'Analyzing…' : mode === 'stage' ? 'Report' : 'Full report'}</span>
        </button>
      </div>
    </section>
  );
}

function StatusLine() {
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const t = useStore((s) => s.snapshot?.system.t ?? 0);
  const inFlight = useStore((s) => s.snapshot?.system.inFlight ?? 0);
  const comps = nodes.filter((n) => n.type === 'component');
  const byCat = CATEGORIES.map((c) => [c, comps.filter((n) => REGISTRY[n.data.type]?.category === c).length] as const).filter(([, n]) => n > 0);
  return (
    <div className="statusbar" title={byCat.map(([c, n]) => `${n} ${c.toLowerCase()}`).join(', ')}>
      <span>{comps.length} parts</span>
      <span>{edges.length} connections</span>
      <span>{Math.round(inFlight)} in flight</span>
      <span>
        t <b>{t.toFixed(1)}s</b>
      </span>
    </div>
  );
}

/** Bottom-right of the canvas: run controls, adding notes and sections, zoom. */
export function ControlPill() {
  const { playing, setPlaying, step, reset, speed, setSpeed } = useStore();
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <div className="control-pill sketch-card" role="toolbar" aria-label="Simulation and view">
      <button className={`icon-btn ${playing ? 'on' : ''}`} onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause simulation' : 'Play simulation'} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
        {playing ? <Pause size={17} /> : <Play size={17} />}
      </button>
      <button className="icon-btn" onClick={step} aria-label="Step one simulated second" title="Step 1 simulated second">
        <SkipForward size={17} />
      </button>
      <button className="icon-btn" onClick={reset} aria-label="Reset simulation" title="Reset simulation">
        <RotateCcw size={17} />
      </button>
      <button className="icon-btn speed" aria-label={`Simulation speed ${speed}x`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} title="Simulation speed">
        {speed}×
      </button>
      <span className="pill-sep" aria-hidden="true" />
      <CanvasTools />
      <span className="pill-sep" aria-hidden="true" />
      <button className="icon-btn" onClick={() => zoomOut({ duration: 200 })} aria-label="Zoom out" title="Zoom out">
        <Minus size={17} />
      </button>
      <button className="icon-btn" onClick={() => fitView({ duration: 300, padding: 0.15, maxZoom: 1 })} aria-label="Fit the design" title="Fit the design">
        <Maximize size={16} />
      </button>
      <button className="icon-btn" onClick={() => zoomIn({ duration: 200 })} aria-label="Zoom in" title="Zoom in">
        <Plus size={17} />
      </button>
    </div>
  );
}

/** Top-left of the canvas: the parts drawer toggle and where you are (with the example picker in the sandbox). */
export function Crumb() {
  const { templateId, designName, mode, stageId, loadStage, paletteOpen, setPaletteOpen, editing } = useStore();
  const dropDraft = useProgress((s) => s.dropDraft);
  const hasSave = useProgress((s) => mode === 'sandbox' && !!s.sandbox.drafts[templateId]);
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  const stage = STAGES.find((s) => s.id === stageId);
  return (
    <nav className="crumb sketch-card" aria-label="Where you are">
      <button className={`icon-btn crumb-parts ${paletteOpen ? 'on' : ''}`} onClick={() => setPaletteOpen(!paletteOpen)} aria-label={paletteOpen ? 'Hide parts' : 'Show parts'} title={paletteOpen ? 'Hide parts' : 'Show parts'} aria-expanded={paletteOpen}>
        {paletteOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
      </button>
      {mode === 'stage' && stage ? (
        <>
          <span className="crumb-num">{String(stage.n).padStart(2, '0')}</span>
          <Link href="/learn" className="crumb-up">
            Learn
          </Link>
          <ChevronRight size={14} aria-hidden="true" className="crumb-sep" />
          <b className="crumb-here stage-chip">{stage.title}</b>
          <button
            className="icon-btn"
            onClick={() => {
              if (!stageId) return;
              dropDraft(stageId);
              loadStage(stageId, true);
            }}
            title="Start this stage over from the starter design"
            aria-label="Start over"
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        </>
      ) : mode === 'template' ? (
        <>
          <Link href="/templates" className="crumb-up">
            Templates
          </Link>
          <ChevronRight size={14} aria-hidden="true" className="crumb-sep" />
          <b className="crumb-here">{editing?.tid ?? 'Template'}</b>
        </>
      ) : (
        <>
          <span className="crumb-up">Sandbox</span>
          <ChevronRight size={14} aria-hidden="true" className="crumb-sep" />
          <select
            value={templateId}
            onChange={(e) => {
              // picking an example leaves the shared or opened design: drop its link from the address
              if (window.location.hash) history.replaceState(null, '', window.location.pathname);
              openSandbox(e.target.value);
            }}
            title={templateId === 'file' ? 'Opened from a file or share link' : tpl?.blurb}
            aria-label="Example design"
            className="crumb-select"
          >
            {templateId === 'file' && <option value="file">{designName || 'Opened design'}</option>}
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {hasSave && (
            <span className="crumb-saved" title="Your changes are saved in this browser and come back when you return">
              <Check size={13} aria-hidden="true" />
              Saved
            </span>
          )}
          {hasSave && templateId !== OPENED && (
            <button className="icon-btn" onClick={() => resetSandbox(templateId)} title="Reset to the original example (your changes to it are dropped)" aria-label="Reset to the original example">
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </nav>
  );
}
