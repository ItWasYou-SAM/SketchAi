'use client';
import { FileBarChart, Lock, Pause, Play, RotateCcw, SkipForward, Zap } from 'lucide-react';
import { STAGES } from '../engine/curriculum';
import { REGISTRY } from '../engine/registry';
import { useProgress } from '../progress';
import { TEMPLATES } from '../engine/templates';
import { useStore } from '../store';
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

export function Hud() {
  const rps = useStore((s) => {
    const src = s.nodes.find((n) => n.type === 'component' && REGISTRY[n.data.type]?.isSource);
    return src ? Number(src.data.params.rps) : 0;
  });
  const baseline = useStore((s) => s.baselineRps);
  const sys = useStore((s) => s.snapshot?.system);
  const weight = useStore((s) => s.snapshot?.weight ?? 1);
  const { setLoad, playing, setPlaying, step, reset, speed, setSpeed, mode } = useStore();
  const locked = mode === 'stage';
  const p99Tone = !sys ? undefined : sys.p99 > 20000 ? 'bad' : sys.p99 > 8000 ? 'warn' : 'ok';
  const failTone = !sys ? undefined : sys.failing > 0.05 ? 'bad' : sys.failing > 0.01 ? 'warn' : 'ok';
  const accTone = !sys ? undefined : sys.accuracy < 0.8 ? 'bad' : sys.accuracy < 0.92 ? 'warn' : 'ok';
  return (
    <div className="float sketch-card hud">
      <div className="hud-load">
        <div className="hud-load-top">
          <span>Offered load {locked && <Lock size={12} aria-label="fixed by the stage" />}</span>
        </div>
        <div className="hud-load-row">
          <b className="hud-rps">{rps >= 100 ? rps.toFixed(0) : rps.toPrecision(2)}</b>
          <span className="muted">req/s</span>
          <span className="mult" title="relative to the template's baseline">{(rps / Math.max(1e-9, baseline)).toFixed(1)}×</span>
        </div>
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
      <div className="hud-controls">
        <button className={`icon ${playing ? 'on' : ''}`} onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause simulation' : 'Play simulation'} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="icon" onClick={step} aria-label="Step one simulated second" title="Step 1 simulated second">
          <SkipForward size={16} />
        </button>
        <button className="icon" onClick={reset} aria-label="Reset simulation" title="Reset simulation">
          <RotateCcw size={16} />
        </button>
        <button className="icon speed" aria-label={`Simulation speed ${speed}x`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} title="Simulation speed">
          {speed}×
        </button>
      </div>
      {weight > 1 && (
        <div className="hud-note" title="At very high load each simulated request stands for several real ones; queueing, cost and rates are weighted accordingly.">
          1 sim = {weight} req
        </div>
      )}
    </div>
  );
}

export function RightActions() {
  const { templateId, loadTemplate, runReport, reporting, setTourStep, tourStep, mode, stageId, loadStage } = useStore();
  const dropDraft = useProgress((s) => s.dropDraft);
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  if (mode === 'stage') {
    const stage = STAGES.find((s) => s.id === stageId);
    return (
      <div className="float sketch-card right-actions">
        <span className="stage-chip">
          Stage {stage?.n} · {stage?.title}
        </span>
        <button
          className="btn"
          onClick={() => {
            if (!stageId) return;
            dropDraft(stageId);
            loadStage(stageId, true);
          }}
          title="Start this stage over from the starter design"
          aria-label="Start over"
        >
          <RotateCcw size={16} aria-hidden="true" /> <span className="btn-label">Start over</span>
        </button>
        <button className="btn" onClick={() => runReport(true)} disabled={reporting} title="Seeded Monte-Carlo with every percentile and failure cause" aria-label="Report">
          <FileBarChart size={16} aria-hidden="true" /> <span className="btn-label">{reporting ? 'Analyzing…' : 'Report'}</span>
        </button>
      </div>
    );
  }
  if (mode === 'template')
    return (
      <div className="float sketch-card right-actions">
        <button className="btn btn-primary" onClick={() => runReport(true)} disabled={reporting} title="Run a seeded Monte-Carlo and open the full analysis" aria-label="Full report">
          <FileBarChart size={16} aria-hidden="true" /> <span className="btn-label">{reporting ? 'Analyzing…' : 'Full report'}</span>
        </button>
      </div>
    );
  return (
    <div className="float sketch-card right-actions">
      <select value={templateId} onChange={(e) => loadTemplate(e.target.value)} title={tpl?.blurb} aria-label="Example design">
        {TEMPLATES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {tpl?.tour?.length ? (
        <button className="btn" onClick={() => setTourStep(tourStep === null ? 0 : null)} aria-label="Guided tour" title="Guided tour">
          <Zap size={16} aria-hidden="true" /> <span className="btn-label">Guided tour</span>
        </button>
      ) : null}
      <button className="btn btn-primary" onClick={() => runReport(true)} disabled={reporting} title="Run a seeded Monte-Carlo and open the full analysis" aria-label="Full report">
        <FileBarChart size={16} aria-hidden="true" /> <span className="btn-label">{reporting ? 'Analyzing…' : 'Full report'}</span>
      </button>
    </div>
  );
}
