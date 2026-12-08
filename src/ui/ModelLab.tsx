'use client';
import { useEffect, useRef, useState } from 'react';
import { analyze, ARCH_PRESETS, type ArchConfig } from '../lab/analytic';
import type { ExpAct, ExpConfig, ExpNorm, ExpPlacement } from '../lab/nn';
import type { WorkerOut } from '../lab/worker';
import { HBars } from './Charts';
import { fmtNum } from './format';
import { Analyse } from './lab/Analyse';
import { Atlas } from './lab/Atlas';
import { Connect } from './lab/Connect';
import { ModelDesigner } from './lab/ModelDesigner';
import { bytesFmt, gflopFmt, kd, paramsFmt, type Design } from './lab/fmt';
import { Field, Kpi } from './lab/shared';
import { LineChart, SERIES } from './LineChart';
import { PageBar } from './TopBar';

// ===================================================================== LLM block builder
export function ArchBuilder({ cfg, set }: { cfg: ArchConfig; set: (c: ArchConfig) => void }) {
  const num = (k: keyof ArchConfig, min = 1) => (
    <input type="number" value={cfg[k] as number} min={min} onChange={(e) => set({ ...cfg, [k]: Math.max(min, Number(e.target.value) || min) })} />
  );
  const sel = <K extends keyof ArchConfig>(k: K, opts: [string, string][]) => (
    <select value={String(cfg[k])} onChange={(e) => set({ ...cfg, [k]: (typeof cfg[k] === 'boolean' ? e.target.value === 'true' : e.target.value) as ArchConfig[K] })}>
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
  return (
    <div className="arch-builder">
      <div className="param-group">Shape</div>
      <div className="grid2">
        <Field label="d_model" help="Width of the residual stream: the size of every token vector. Most weight matrices are d_model × something.">{num('dModel', 16)}</Field>
        <Field label="Layers" help="Transformer blocks stacked on the residual stream. Parameters, FLOPs and KV cache all grow linearly with depth.">{num('layers')}</Field>
        <Field label="Query heads" help="Parallel attention heads. Each looks at the context with its own query projection.">{num('heads')}</Field>
        <Field label="KV heads" help="Sets of keys/values. Fewer than query heads = GQA (heads share K/V); 1 = MQA. Shrinks the KV cache.">{num('kvHeads')}</Field>
        <Field label="Head dim" help="Size of each head. Usually d_model ÷ query heads.">{num('headDim', 8)}</Field>
        <Field label="Vocab" help="Distinct tokens the tokenizer can produce. Sets the size of the embedding table and LM head.">{num('vocab', 2)}</Field>
        <Field label="Context" help="Longest sequence the model attends over. Drives KV-cache size and attention FLOPs, not weights.">{num('ctx', 16)}</Field>
        <Field label="Weight bytes" help="Bytes per stored weight. Halving it halves weight memory and the bandwidth each decoded token needs.">{sel('bytes', [['4', 'FP32'], ['2', 'BF16'], ['1', 'FP8'], ['0.5', 'INT4']])}</Field>
      </div>
      <div className="param-group">Blocks</div>
      <Field label="Attention" help="How query heads share keys and values. This choice sets the size of the KV cache.">
        <select
          value={cfg.kvHeads === cfg.heads ? 'mha' : cfg.kvHeads === 1 ? 'mqa' : 'gqa'}
          onChange={(e) => set({ ...cfg, kvHeads: e.target.value === 'mha' ? cfg.heads : e.target.value === 'mqa' ? 1 : Math.max(1, Math.round(cfg.heads / 8)) })}
        >
          <option value="mha">MHA — every head has its own K/V</option>
          <option value="gqa">GQA — groups of heads share K/V</option>
          <option value="mqa">MQA — one K/V for all heads</option>
        </select>
      </Field>
      <div className="grid2">
        <Field label="FFN" help="The per-token MLP that holds most weights. SwiGLU adds a gate; MoE splits it into experts and routes each token to a few.">{sel('ffnType', [['gelu', 'GELU MLP'], ['swiglu', 'SwiGLU'], ['moe-swiglu', 'MoE (SwiGLU experts)']])}</Field>
        <Field label="FFN hidden" help="Inner width of the MLP. SwiGLU models use about 8/3 × d_model to match a 4 × d_model GELU MLP in parameters.">{num('ffnDim')}</Field>
        {cfg.ffnType === 'moe-swiglu' && (
          <>
            <Field label="Experts" help="Expert FFNs per layer. All are stored in memory.">{num('experts')}</Field>
            <Field label="Top-k active" help="Experts each token is routed to. Compute per token scales with this, not with the expert count.">{num('topK')}</Field>
          </>
        )}
        <Field label="Normalization" help="Rescales token vectors so the residual stream does not blow up with depth.">{sel('norm', [['layernorm', 'LayerNorm'], ['rmsnorm', 'RMSNorm'], ['none', 'None']])}</Field>
        <Field label="Placement" help="Where the norm sits relative to the residual add. Pre-norm keeps a clean gradient path and is the modern default.">{sel('placement', [['pre', 'Pre-norm'], ['post', 'Post-norm'], ['sandwich', 'Sandwich'], ['deepnorm', 'DeepNorm']])}</Field>
        <Field label="Positions" help="How the model knows token order. RoPE and ALiBi are relative and extend to longer contexts; learned tables cannot.">{sel('pos', [['rope', 'RoPE'], ['alibi', 'ALiBi'], ['learned', 'Learned absolute'], ['sinusoidal', 'Sinusoidal']])}</Field>
        <Field label="QK-norm" help="Normalizes queries and keys before attention to stop logit growth and loss spikes in large runs.">{sel('qkNorm', [['false', 'Off'], ['true', 'On']])}</Field>
        <Field label="Tied embeddings" help="Reuse the input embedding table as the output layer. Saves vocab × d_model parameters.">{sel('tied', [['false', 'No'], ['true', 'Yes']])}</Field>
        <Field label="Biases" help="Additive bias vectors in linear layers. Modern LLMs drop them: tiny savings, slightly more stable training.">{sel('bias', [['false', 'No'], ['true', 'Yes']])}</Field>
      </div>
    </div>
  );
}

export function BlockDiagram({ cfg }: { cfg: ArchConfig }) {
  const nm = cfg.norm === 'none' ? null : cfg.norm === 'rmsnorm' ? 'RMSNorm' : 'LayerNorm';
  const p = cfg.placement;
  const attn = cfg.kvHeads === cfg.heads ? 'MHA' : cfg.kvHeads === 1 ? 'MQA' : `GQA ${cfg.heads}q/${cfg.kvHeads}kv`;
  const ffn = cfg.ffnType === 'gelu' ? 'MLP (GELU)' : cfg.ffnType === 'swiglu' ? 'SwiGLU FFN' : `MoE ${cfg.topK}/${cfg.experts}`;
  // Layout: residual stream runs bottom→top on the left; sublayers branch right.
  const Box = ({ y, label, kind }: { y: number; label: string; kind: 'norm' | 'attn' | 'ffn' }) => (
    <g className={`bd-box bd-${kind}`}>
      <rect x={110} y={y} width={150} height={30} rx={7} />
      <text x={185} y={y + 19} textAnchor="middle">
        {label}
      </text>
    </g>
  );
  const sub = (y0: number, label: string, kind: 'attn' | 'ffn') => {
    const items: { label: string; kind: 'norm' | 'attn' | 'ffn' }[] = [];
    if (nm && (p === 'pre' || p === 'sandwich')) items.push({ label: nm, kind: 'norm' });
    items.push({ label, kind });
    if (nm && p === 'sandwich') items.push({ label: nm, kind: 'norm' });
    return (
      <g>
        <path d={`M60,${y0 + 4} H110`} className="bd-wire" />
        {items.map((it, i) => (
          <g key={i}>
            <Box y={y0 - 12 - i * 40} label={it.label} kind={it.kind} />
            {i > 0 && <path d={`M185,${y0 - 12 - (i - 1) * 40} V${y0 - 12 - i * 40 + 30}`} className="bd-wire" />}
          </g>
        ))}
        <path d={`M260,${y0 + 3 - (items.length - 1) * 40} H290 V${y0 - items.length * 40 - 6} H60`} className="bd-wire" />
        <circle cx={60} cy={y0 - items.length * 40 - 6} r={9} className="bd-add" />
        <text x={60} y={y0 - items.length * 40 - 2} textAnchor="middle" className="bd-plus">
          {p === 'deepnorm' ? 'α·' : '+'}
        </text>
        {nm && (p === 'post' || p === 'deepnorm') && (
          <g className="bd-box bd-norm">
            <rect x={10} y={y0 - items.length * 40 - 50} width={100} height={26} rx={7} />
            <text x={60} y={y0 - items.length * 40 - 33} textAnchor="middle">
              {nm}
            </text>
          </g>
        )}
      </g>
    );
  };
  const postExtra = nm && (p === 'post' || p === 'deepnorm') ? 40 : 0;
  const per = (p === 'sandwich' ? 3 : p === 'pre' && nm ? 2 : 1) * 40 + 24 + postExtra;
  const H = 2 * per + 90;
  return (
    <svg viewBox={`0 0 320 ${H}`} className="block-diagram">
      <path d={`M60,${H - 10} V20`} className="bd-residual" />
      <text x={60} y={14} textAnchor="middle" className="bd-label">
        residual stream ↑ ×{cfg.layers}
      </text>
      {sub(H - 40, attn + (cfg.qkNorm ? ' +QK-norm' : ''), 'attn')}
      {sub(H - 40 - per, ffn, 'ffn')}
      {nm && (p === 'pre' || p === 'sandwich') && (
        <g className="bd-box bd-norm">
          <rect x={10} y={22} width={100} height={22} rx={6} />
          <text x={60} y={37} textAnchor="middle">
            final {nm}
          </text>
        </g>
      )}
    </svg>
  );
}

export function ArchReportView({ cfg, presetId, base }: { cfg: ArchConfig; presetId?: string; base?: ArchConfig }) {
  const r = analyze(cfg);
  const b = base ? analyze(base) : undefined;
  const preset = ARCH_PRESETS.find((p) => p.id === presetId);
  const unchanged = preset && JSON.stringify(preset.cfg) === JSON.stringify(cfg);
  const kvVariants = [
    { label: `MHA (${cfg.heads} KV heads)`, kv: cfg.heads },
    { label: `GQA (${Math.max(1, Math.round(cfg.heads / 8))} KV heads)`, kv: Math.max(1, Math.round(cfg.heads / 8)) },
    { label: 'MQA (1 KV head)', kv: 1 },
  ].map((v) => ({ label: v.label, value: 2 * cfg.layers * v.kv * cfg.headDim * cfg.bytes * cfg.ctx }));
  return (
    <div className="arch-report">
      <div className="kpis">
        <Kpi
          label="Parameters"
          prov="formula"
          value={paramsFmt(r.total)}
          sub={`${r.active !== r.total ? `${paramsFmt(r.active)} active per token` : 'dense'}${unchanged ? ` · published: ${preset!.published} ✓` : ''}`}
          delta={kd(r.total, b?.total, null, paramsFmt)}
        />
        <Kpi label="Forward FLOPs / token" prov="formula" value={`${(r.flopsPerToken / 1e9).toFixed(2)} GFLOP`} sub="2·N + 2·L·ctx·d_attn (Kaplan) at full context" delta={kd(r.flopsPerToken, b?.flopsPerToken, true, gflopFmt)} />
        <Kpi label="KV cache" prov="formula" value={`${bytesFmt(r.kvBytesPerToken)}/tok`} sub={`${bytesFmt(r.kvBytesAtCtx)} for one ${fmtNum(cfg.ctx)}-token sequence`} delta={kd(r.kvBytesPerToken, b?.kvBytesPerToken, true, (x) => `${bytesFmt(x)}/tok`)} />
        <Kpi label="Memory" prov="formula" value={bytesFmt(r.weightsBytes)} sub={`weights · training w/ Adam ≈ ${bytesFmt(r.trainBytes)} + activations`} delta={kd(r.weightsBytes, b?.weightsBytes, true, bytesFmt)} />
      </div>
      <h3>Where the parameters live</h3>
      <HBars
        rows={[
          { label: 'Embeddings' + (cfg.tied ? ' (tied)' : ' + LM head'), value: r.embed },
          { label: `Attention ×${cfg.layers}`, value: r.attnPerLayer * cfg.layers },
          { label: `FFN ×${cfg.layers}` + (cfg.ffnType === 'moe-swiglu' ? ' (all experts)' : ''), value: r.ffnPerLayer * cfg.layers },
          { label: `Norms ×${r.normsPerLayer * cfg.layers + (cfg.norm === 'none' ? 0 : 1)}`, value: r.normPerLayer * cfg.layers },
        ]}
        format={paramsFmt}
      />
      <h3>KV cache for one {fmtNum(cfg.ctx)}-token sequence: MHA vs GQA vs MQA</h3>
      <HBars rows={kvVariants} format={bytesFmt} />
      <p className="muted small">
        Norm parameters are {((r.normPerLayer * cfg.layers) / r.total * 100).toFixed(4)}% of the model and ~{((r.normFlopsPerToken / r.flopsPerToken) * 100).toFixed(3)}% of FLOPs — yet they decide whether training is stable at all. That is what the experiment below measures.
        {cfg.norm === 'rmsnorm' && ' RMSNorm drops the mean-centering and bias of LayerNorm: fewer reductions per token (Zhang & Sennrich 2019).'}
      </p>
    </div>
  );
}

// ===================================================================== live normalization experiment
const VARIANTS: { id: string; label: string; norm: ExpNorm; placement: ExpPlacement }[] = [
  { id: 'pre-ln', label: 'Pre-LN', norm: 'layernorm', placement: 'pre' },
  { id: 'post-ln', label: 'Post-LN', norm: 'layernorm', placement: 'post' },
  { id: 'pre-rms', label: 'Pre-RMSNorm', norm: 'rmsnorm', placement: 'pre' },
  { id: 'sandwich', label: 'Sandwich-LN', norm: 'layernorm', placement: 'sandwich' },
  { id: 'deepnorm', label: 'DeepNorm', norm: 'layernorm', placement: 'deepnorm' },
  { id: 'none', label: 'No norm', norm: 'none', placement: 'pre' },
];

interface RunState {
  losses: number[];
  diverged: boolean;
  done: boolean;
  gradNorms: number[];
  actRms: number[];
  msPerStep: number;
}

export function Experiment() {
  const [picked, setPicked] = useState<string[]>(['pre-ln', 'post-ln', 'pre-rms', 'deepnorm', 'none']);
  const [depth, setDepth] = useState(24);
  const [lr, setLr] = useState(0.01);
  const [warmup, setWarmup] = useState(0);
  const [steps, setSteps] = useState(120);
  const [act, setAct] = useState<ExpAct>('gelu');
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [running, setRunning] = useState(false);
  const [bench, setBench] = useState<Record<string, number> | null>(null);
  const worker = useRef<Worker | null>(null);

  useEffect(() => () => worker.current?.terminate(), []);

  const start = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../lab/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setRuns({});
    setRunning(true);
    w.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.kind === 'init') setRuns((r) => ({ ...r, [m.id]: { losses: [], diverged: false, done: false, gradNorms: m.gradNorms, actRms: m.actRms, msPerStep: 0 } }));
      else if (m.kind === 'progress') setRuns((r) => ({ ...r, [m.id]: { ...r[m.id], losses: m.losses, diverged: m.diverged, done: m.done, msPerStep: m.msPerStep } }));
      else if (m.kind === 'bench') setBench(m.result);
      else if (m.kind === 'finished') {
        setRunning(false);
        w.postMessage({ kind: 'bench' });
      }
    };
    const cfgFor = (v: (typeof VARIANTS)[number]): ExpConfig => ({ depth, width: 32, batch: 16, steps, lr, warmup, norm: v.norm, placement: v.placement, act, seed: 7 });
    w.postMessage({ kind: 'run', runs: VARIANTS.filter((v) => picked.includes(v.id)).map((v) => ({ id: v.id, cfg: cfgFor(v) })) });
  };

  const series = (key: 'losses' | 'gradNorms' | 'actRms') => {
    const shown = VARIANTS.filter((v) => picked.includes(v.id) && runs[v.id]);
    // keep a diverged run from flattening the healthy curves: clip it just above them
    const healthyMax = Math.max(1e-9, ...shown.filter((v) => !runs[v.id].diverged).flatMap((v) => runs[v.id].losses));
    return shown.map((v) => ({
      name: v.label,
      color: SERIES[VARIANTS.indexOf(v)],
      values: key === 'losses' && runs[v.id].diverged ? runs[v.id].losses.map((x) => Math.min(x, healthyMax * 20)) : runs[v.id][key],
      note: key === 'losses' && runs[v.id].diverged ? `diverged @${runs[v.id].losses.length} (clipped)` : undefined,
    }));
  };

  const finalRows = VARIANTS.filter((v) => runs[v.id]?.done).map((v) => {
    const r = runs[v.id];
    const tail = r.losses.slice(-10);
    return { v, final: r.diverged ? Infinity : tail.reduce((a, b) => a + b, 0) / tail.length, first: r.losses[0], ms: r.msPerStep };
  });

  return (
    <section className="experiment panel">
      <div className="exp-head">
        <div>
          <h2>Live experiment: normalization under stress</h2>
          <p className="muted">
            Trains a real {depth}-block residual network (width 32, batch 16, Adam) in your browser on a fixed teacher task — once per variant, same seed, same data. Gradients are hand-derived and verified against finite differences. Attention sublayers are omitted for speed;
            the residual-stream mechanics being tested are the same. Nothing here is precomputed.
          </p>
        </div>
        <button className="run-btn" onClick={start} disabled={running || picked.length === 0}>
          {running ? 'Training…' : '▶ Train variants'}
        </button>
      </div>
      <div className="exp-controls">
        <div className="chips">
          {VARIANTS.map((v, i) => (
            <button key={v.id} className={`chip ${picked.includes(v.id) ? 'on' : ''}`} onClick={() => setPicked((p) => (p.includes(v.id) ? p.filter((x) => x !== v.id) : [...p, v.id]))}>
              <i style={{ background: SERIES[i] }} />
              {v.label}
            </button>
          ))}
        </div>
        <label>
          Depth <input type="number" min={2} max={64} value={depth} onChange={(e) => setDepth(Math.max(2, Math.min(64, Number(e.target.value))))} />
        </label>
        <label>
          Learning rate
          <select value={lr} onChange={(e) => setLr(Number(e.target.value))}>
            {[0.0003, 0.001, 0.003, 0.01, 0.03, 0.1].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label>
          Warm-up steps <input type="number" min={0} max={500} value={warmup} onChange={(e) => setWarmup(Math.max(0, Number(e.target.value)))} />
        </label>
        <label>
          Steps <input type="number" min={10} max={600} value={steps} onChange={(e) => setSteps(Math.max(10, Math.min(600, Number(e.target.value))))} />
        </label>
        <label>
          Activation
          <select value={act} onChange={(e) => setAct(e.target.value as ExpAct)}>
            <option value="gelu">GELU</option>
            <option value="relu">ReLU</option>
            <option value="swiglu">SwiGLU</option>
          </select>
        </label>
      </div>
      <div className="exp-grid">
        <div>
          <h3>Training loss (log scale)</h3>
          <LineChart series={series('losses')} xLabel="step" yLabel="MSE loss" log xMax={steps} fmt={(v) => (v >= 100 ? v.toExponential(0) : v.toPrecision(2))} />
        </div>
        <div>
          <h3>Gradient norm per block at initialization</h3>
          <LineChart series={series('gradNorms')} xLabel="block" yLabel="‖∂L/∂W₁‖" log fmt={(v) => v.toExponential(0)} />
        </div>
        <div>
          <h3>Residual-stream RMS after each block</h3>
          <LineChart series={series('actRms')} xLabel="block" yLabel="RMS" log fmt={(v) => v.toExponential(0)} />
        </div>
        <div>
          <h3>Results</h3>
          {finalRows.length === 0 ? (
            <div className="viz-empty">{running ? 'Training…' : 'Pick variants and press Train.'}</div>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Variant</th>
                  <th>Start loss</th>
                  <th>Final loss</th>
                  <th>ms / step</th>
                </tr>
              </thead>
              <tbody>
                {finalRows
                  .sort((a, b) => a.final - b.final)
                  .map((r) => (
                    <tr key={r.v.id}>
                      <td>
                        <i className="dot" style={{ background: SERIES[VARIANTS.indexOf(r.v)] }} />
                        {r.v.label}
                      </td>
                      <td>{r.first > 1e4 ? r.first.toExponential(1) : r.first.toFixed(3)}</td>
                      <td className={r.final === Infinity ? 'bad' : ''}>{r.final === Infinity ? '✕ diverged' : r.final.toFixed(4)}</td>
                      <td>{r.ms.toFixed(1)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          {bench && (
            <p className="muted small">
              Measured in this browser: LayerNorm forward {bench.layernorm.toFixed(0)} µs vs RMSNorm {bench.rmsnorm.toFixed(0)} µs on a 64×512 batch ({((1 - bench.rmsnorm / bench.layernorm) * 100).toFixed(0)}% faster).
            </p>
          )}
          <div className="lessons">
            <b>What to look for</b>
            <ul>
              <li>No norm: the residual stream grows every block until it overflows — deep nets need normalization (or special init like Fixup).</li>
              <li>Post-LN puts the norm on the residual path itself; it trains worse here and needs warm-up at high learning rates (Xiong et al. 2020) — raise the LR and add warm-up to compare.</li>
              <li>Pre-LN / RMSNorm keep an identity path from output to input — which is why GPT-2 onward and Llama use pre-norm.</li>
              <li>DeepNorm rescales the residual (α) and init (β) to make post-norm trainable at depth.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

const TABS = [
  { id: 'atlas', label: 'Atlas', blurb: 'How each kind of model is built and why' },
  { id: 'design', label: 'Design & run', blurb: 'Build your own model, see its cost, run it on a GPU' },
  { id: 'connect', label: 'Connect', blurb: 'Chain speech → LLM → speech and time the whole thing' },
  { id: 'analyse', label: 'Analyse', blurb: 'Any model whose config is published' },
  { id: 'train', label: 'Train (in browser)', blurb: 'A tiny transformer block, trained live' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export function ModelLab() {
  const [tab, setTab] = useState<Tab>('atlas');
  const [design, setDesign] = useState<Design>({ kind: 'llm', cfg: ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg, source: 'Llama 3.1 8B' });
  const open = (d: Design) => {
    setDesign(d);
    setTab('design');
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="page">
      <PageBar />
      <div className="lab">
        <header className="lab-head">
          <h1>Model Lab</h1>
          <p className="muted">Language models (fast “System 1” and reasoning “System 2”), speech-to-text and text-to-speech: see how they work, design your own, run them on real GPUs, and wire them together.</p>
          <nav className="lab-tabs" role="tablist" aria-label="Model Lab sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} title={t.blurb}>
                {t.label}
              </button>
            ))}
          </nav>
        </header>
        <div role="tabpanel">
          {tab === 'atlas' && <Atlas open={open} />}
          {tab === 'design' && <ModelDesigner design={design} setDesign={setDesign} />}
          {tab === 'connect' && <Connect />}
          {tab === 'analyse' && <Analyse open={open} />}
          {tab === 'train' && <Experiment />}
        </div>
      </div>
    </div>
  );
}
