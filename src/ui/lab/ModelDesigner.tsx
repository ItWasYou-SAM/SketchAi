'use client';
import { Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ARCH_PRESETS, analyze, type ArchConfig } from '../../lab/analytic';
import { useModels } from '../../lab/myModels';
import { DEFAULT_ASSUMPTIONS, runAsr, runLlm, runTts, type PerfAssumptions } from '../../lab/perf';
import { ASR_PRESETS, TTS_PRESETS, analyzeAsr, analyzeTts, validate, type AsrConfig, type TtsConfig } from '../../lab/speech';
import { HBars } from '../Charts';
import { fmtNum } from '../format';
import { ArchBuilder, ArchReportView, BlockDiagram } from '../ModelLab';
import { KIND_LABEL, bytesFmt, gflopFmt, msFmt, paramsFmt, type Design } from './fmt';
import { Field, Flow, GpuSelect, Kpi, NumInput } from './shared';

const DEFAULTS: Record<Design['kind'], Design> = {
  llm: { kind: 'llm', cfg: ARCH_PRESETS.find((p) => p.id === 'llama8b')!.cfg, source: 'Llama 3.1 8B' },
  asr: { kind: 'asr', cfg: ASR_PRESETS[2].cfg, source: ASR_PRESETS[2].name },
  tts: { kind: 'tts', cfg: TTS_PRESETS[0].cfg, source: TTS_PRESETS[0].name },
};

/** Saved designs live in localStorage: read them only after mount so the server render matches. */
function useSavedModels() {
  const models = useModels((s) => s.models);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.resolve(useModels.persist.rehydrate()).then(() => setReady(true));
  }, []);
  return ready ? models : [];
}

export function ModelDesigner({ design, setDesign }: { design: Design; setDesign: (d: Design) => void }) {
  const saved = useSavedModels();
  const problems = design.kind === 'llm' ? validate('llm', design.cfg) : design.kind === 'asr' ? validate('asr', design.cfg) : validate('tts', design.cfg);
  const presets: { key: string; label: string; d: Design }[] = [
    ...(design.kind === 'llm' ? ARCH_PRESETS.map((p) => ({ key: p.id, label: `${p.name} (${p.published})`, d: { kind: 'llm', cfg: p.cfg, source: p.name } as Design })) : []),
    ...(design.kind === 'asr' ? ASR_PRESETS.map((p) => ({ key: p.id, label: `${p.name} (${p.published})`, d: { kind: 'asr', cfg: p.cfg, source: p.name } as Design })) : []),
    ...(design.kind === 'tts' ? TTS_PRESETS.map((p) => ({ key: p.id, label: `${p.name} (${p.published})`, d: { kind: 'tts', cfg: p.cfg, source: p.name } as Design })) : []),
    ...saved.filter((m) => m.kind === design.kind).map((m) => ({ key: m.id, label: `★ ${m.name} (yours)`, d: { ...m, source: m.name } as Design })),
  ];

  return (
    <div className="lab-designer">
      <div className="kind-switch" role="radiogroup" aria-label="Model kind">
        {(['llm', 'asr', 'tts'] as const).map((k) => (
          <button key={k} role="radio" aria-checked={design.kind === k} className={design.kind === k ? 'on' : ''} onClick={() => design.kind !== k && setDesign(DEFAULTS[k])}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="lab-top">
        <aside className="panel lab-left">
          <h3>Build it</h3>
          <Field label="Start from">
            <select
              value={presets.find((p) => p.d.source === design.source && JSON.stringify(p.d.cfg) === JSON.stringify(design.cfg))?.key ?? ''}
              onChange={(e) => {
                const p = presets.find((x) => x.key === e.target.value);
                if (p) setDesign(p.d);
              }}
            >
              <option value="" disabled>
                {design.source} (modified)
              </option>
              {presets.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          {design.kind === 'llm' && <ArchBuilder cfg={design.cfg} set={(cfg) => setDesign({ ...design, cfg })} />}
          {design.kind === 'asr' && <AsrBuilder cfg={design.cfg} set={(cfg) => setDesign({ ...design, cfg })} />}
          {design.kind === 'tts' && <TtsBuilder cfg={design.cfg} set={(cfg) => setDesign({ ...design, cfg })} />}
          <SaveBox design={design} />
        </aside>
        <div className="panel lab-diagram">
          <h3>How data flows</h3>
          {design.kind === 'llm' && <BlockDiagram cfg={design.cfg} />}
          {design.kind === 'asr' && <Flow title="Speech to text" steps={asrSteps(design.cfg)} />}
          {design.kind === 'tts' && <Flow title="Text to speech" steps={ttsSteps(design.cfg)} />}
        </div>
        <div className="panel lab-report">
          {problems.length > 0 ? (
            <div className="lab-problems" role="alert">
              <h3>Fix these to see the numbers</h3>
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              {design.kind === 'llm' && <ArchReportView cfg={design.cfg} presetId={ARCH_PRESETS.find((p) => p.name === design.source)?.id} />}
              {design.kind === 'asr' && <AsrReportView cfg={design.cfg} />}
              {design.kind === 'tts' && <TtsReportView cfg={design.cfg} />}
              <RunPanel design={design} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- builders

function AsrBuilder({ cfg, set }: { cfg: AsrConfig; set: (c: AsrConfig) => void }) {
  const f = (k: keyof AsrConfig, label: string, min = 1, help?: string) => (
    <Field label={label} help={help}>
      <NumInput value={cfg[k]} min={min} onChange={(v) => set({ ...cfg, [k]: v })} />
    </Field>
  );
  return (
    <div className="arch-builder">
      <div className="param-group">Audio front end</div>
      <div className="grid2">
        {f('melBins', 'Mel bins', 1, 'Frequency bands in the spectrogram')}
        {f('audioCtx', 'Audio positions', 1, 'Encoder positions per window after the stride-2 conv (1500 = 30 s)')}
      </div>
      <div className="param-group">Transformer</div>
      <div className="grid2">
        {f('dModel', 'd_model', 16)}
        {f('heads', 'Heads')}
        {f('encLayers', 'Encoder layers')}
        {f('decLayers', 'Decoder layers', 0, '0 = encoder-only with a CTC head')}
        {f('ffnDim', 'FFN hidden')}
        {f('vocab', 'Text vocab', 2)}
        {f('textCtx', 'Text context')}
        <Field label="Weight bytes">
          <select value={cfg.bytes} onChange={(e) => set({ ...cfg, bytes: Number(e.target.value) })}>
            <option value={4}>FP32</option>
            <option value={2}>FP16 / BF16</option>
            <option value={1}>INT8 / FP8</option>
          </select>
        </Field>
      </div>
    </div>
  );
}

function TtsBuilder({ cfg, set }: { cfg: TtsConfig; set: (c: TtsConfig) => void }) {
  const f = (k: keyof TtsConfig, label: string, min = 1, help?: string) => (
    <Field label={label} help={help}>
      <NumInput value={cfg[k] as number} min={min} onChange={(v) => set({ ...cfg, [k]: v })} />
    </Field>
  );
  return (
    <div className="arch-builder">
      <div className="param-group">Audio codec</div>
      <div className="grid2">
        {f('frameRate', 'Frames / second', 1, 'Codec frames per second of audio')}
        {f('codebooks', 'Codebooks', 1, 'Residual codebooks per frame')}
        {f('codebookSize', 'Codebook size', 2)}
        <Field label="Codebook order" help="Flattened: one LM step per code. Parallel: one step predicts every codebook of a frame.">
          <select value={String(cfg.flattened)} onChange={(e) => set({ ...cfg, flattened: e.target.value === 'true' })}>
            <option value="true">Flattened (one per step)</option>
            <option value="false">Parallel heads</option>
          </select>
        </Field>
        {f('vocoderParams', 'Vocoder params', 0)}
      </div>
      <div className="param-group">Language model</div>
      <div className="grid2">
        {f('dModel', 'd_model', 16)}
        {f('layers', 'Layers')}
        {f('heads', 'Heads')}
        {f('kvHeads', 'KV heads')}
        {f('ffnDim', 'FFN hidden')}
        {f('textVocab', 'Text vocab', 2)}
        {f('ctx', 'Context')}
      </div>
    </div>
  );
}

const asrSteps = (c: AsrConfig) => [
  { label: 'Audio', sub: `${(c.audioCtx * 0.02).toFixed(0)} s per window`, kind: 'io' as const },
  { label: 'Log-mel spectrogram', sub: `${c.melBins} bins × ${2 * c.audioCtx} frames`, kind: 'audio' as const },
  { label: 'Conv stem (stride 2)', sub: `→ ${c.audioCtx} positions × ${c.dModel}`, kind: 'norm' as const },
  { label: 'Encoder block', sub: `${c.heads} heads · FFN ${c.ffnDim}`, kind: 'attn' as const, times: `× ${c.encLayers}` },
  ...(c.decLayers > 0
    ? [{ label: 'Decoder block + cross-attn', sub: 'writes one text token per step', kind: 'ffn' as const, times: `× ${c.decLayers}` }]
    : [{ label: 'CTC head', sub: `${fmtNum(c.vocab)} labels + blank per frame`, kind: 'ffn' as const }]),
  { label: 'Text', kind: 'io' as const },
];

const ttsSteps = (c: TtsConfig) => [
  { label: 'Text tokens', sub: `${fmtNum(c.textVocab)}-token vocab`, kind: 'io' as const },
  { label: 'Transformer block', sub: `${c.heads} heads / ${c.kvHeads} KV · FFN ${c.ffnDim}`, kind: 'attn' as const, times: `× ${c.layers}` },
  { label: c.flattened ? 'One code per step' : `${c.codebooks} codes per step`, sub: `${c.codebooks} codebooks × ${fmtNum(c.codebookSize)}`, kind: 'norm' as const },
  { label: 'Vocoder', sub: `${paramsFmt(c.vocoderParams)} params`, kind: 'audio' as const },
  { label: 'Waveform', sub: `${c.frameRate} frames/s of audio`, kind: 'io' as const },
];

// ---------------------------------------------------------------- reports

function AsrReportView({ cfg }: { cfg: AsrConfig }) {
  const r = analyzeAsr(cfg);
  const preset = ASR_PRESETS.find((p) => JSON.stringify(p.cfg) === JSON.stringify(cfg));
  return (
    <div className="arch-report">
      <div className="kpis">
        <Kpi label="Parameters" prov="formula" value={paramsFmt(r.total)} sub={preset ? `published: ${preset.published} ✓` : `${paramsFmt(r.encoder)} encoder · ${paramsFmt(r.decoder)} decoder`} />
        <Kpi label={`Encoder / ${r.secondsPerWindow.toFixed(0)} s window`} prov="formula" value={gflopFmt(r.encFlopsPerWindow)} sub="one parallel pass per window" />
        <Kpi label={cfg.decLayers ? 'Decoder / text token' : 'CTC head / frame'} prov="formula" value={gflopFmt(r.decFlopsPerToken)} sub={cfg.decLayers ? 'incl. cross-attention to the audio' : 'labels every frame in parallel'} />
        <Kpi label="Weights" prov="formula" value={bytesFmt(r.weightsBytes)} />
      </div>
      <h3>Where the parameters live</h3>
      <HBars
        rows={[
          { label: `Encoder (${cfg.encLayers} layers + conv stem)`, value: r.encoder },
          { label: cfg.decLayers ? `Decoder (${cfg.decLayers} layers + embeddings)` : 'CTC head', value: r.decoder },
        ]}
        format={paramsFmt}
      />
    </div>
  );
}

function TtsReportView({ cfg }: { cfg: TtsConfig }) {
  const r = analyzeTts(cfg);
  return (
    <div className="arch-report">
      <div className="kpis">
        <Kpi label="Parameters" prov="formula" value={paramsFmt(r.total)} sub={`${paramsFmt(r.lm)} LM · ${paramsFmt(r.vocoder)} vocoder`} />
        <Kpi label="Steps per second of audio" prov="formula" value={fmtNum(r.tokensPerAudioSecond)} sub={cfg.flattened ? `${cfg.frameRate} frames × ${cfg.codebooks} codebooks` : `${cfg.frameRate} frames, all codebooks at once`} />
        <Kpi label="KV cache" prov="formula" value={`${bytesFmt(r.kvBytesPerToken)}/step`} />
        <Kpi label="Weights" prov="formula" value={bytesFmt(r.weightsBytes)} />
      </div>
      <p className="muted small">Shapes in the presets are illustrative of open codec-LM TTS models, not a specific product’s published config.</p>
    </div>
  );
}

// ---------------------------------------------------------------- run

function RunPanel({ design }: { design: Design }) {
  const [gpu, setGpu] = useState('h100');
  const [nGpu, setNGpu] = useState(1);
  const [prompt, setPrompt] = useState(1000);
  const [output, setOutput] = useState(300);
  const [system2, setSystem2] = useState(false);
  const [thinking, setThinking] = useState(2000);
  const [batch, setBatch] = useState(1);
  const [audio, setAudio] = useState(10);
  const [a, setA] = useState<PerfAssumptions>(DEFAULT_ASSUMPTIONS);
  return (
    <section className="run-panel" aria-labelledby="run-h">
      <h3 id="run-h">Run it</h3>
      <div className="grid-run">
        <Field label="GPU" prov="doc">
          <GpuSelect value={gpu} onChange={setGpu} />
        </Field>
        {design.kind === 'llm' ? (
          <>
            <Field label="GPUs (tensor parallel)">
              <NumInput value={nGpu} min={1} onChange={(v) => setNGpu(Math.max(1, Math.round(v)))} />
            </Field>
            <Field label="Prompt tokens">
              <NumInput value={prompt} min={1} onChange={setPrompt} />
            </Field>
            <Field label="Answer tokens">
              <NumInput value={output} min={1} onChange={setOutput} />
            </Field>
            <Field label="Concurrent requests">
              <NumInput value={batch} min={1} onChange={(v) => setBatch(Math.max(1, Math.round(v)))} />
            </Field>
            <Field label="Mode" help="System 2 writes hidden reasoning tokens before answering">
              <select value={String(system2)} onChange={(e) => setSystem2(e.target.value === 'true')}>
                <option value="false">System 1 — answer directly</option>
                <option value="true">System 2 — think first</option>
              </select>
            </Field>
            {system2 && (
              <Field label="Thinking tokens">
                <NumInput value={thinking} min={0} onChange={setThinking} />
              </Field>
            )}
          </>
        ) : (
          <Field label={design.kind === 'asr' ? 'Audio to transcribe (s)' : 'Audio to speak (s)'}>
            <NumInput value={audio} min={1} onChange={setAudio} />
          </Field>
        )}
        <Field label="Prefill efficiency (MFU)" prov="estimate">
          <NumInput value={a.mfu} min={0.05} step={0.05} onChange={(v) => setA({ ...a, mfu: Math.min(1, Math.max(0.05, v)) })} />
        </Field>
        <Field label="Bandwidth efficiency" prov="estimate">
          <NumInput value={a.bwEff} min={0.05} step={0.05} onChange={(v) => setA({ ...a, bwEff: Math.min(1, Math.max(0.05, v)) })} />
        </Field>
      </div>
      {design.kind === 'llm' && <LlmRunView cfg={design.cfg} gpu={gpu} nGpu={nGpu} w={{ promptTokens: prompt, outputTokens: output, thinkingTokens: system2 ? thinking : 0, batch }} a={a} />}
      {design.kind === 'asr' && <AsrRunView cfg={design.cfg} gpu={gpu} seconds={audio} a={a} />}
      {design.kind === 'tts' && <TtsRunView cfg={design.cfg} gpu={gpu} seconds={audio} a={a} />}
    </section>
  );
}

function LlmRunView({ cfg, gpu, nGpu, w, a }: { cfg: ArchConfig; gpu: string; nGpu: number; w: Parameters<typeof runLlm>[3]; a: PerfAssumptions }) {
  const r = runLlm(cfg, gpu, nGpu, w, a);
  const params = analyze(cfg);
  return (
    <div className="kpis">
      <Kpi label="Fits in memory" prov="formula" tone={r.fits ? undefined : 'bad'} value={r.fits ? 'Yes' : 'No'} sub={`needs ${r.memGB.toFixed(1)} GB (weights ${bytesFmt(params.weightsBytes)} + KV)`} />
      <Kpi label="Time to first token" prov="estimate" value={msFmt(r.ttftMs)} sub="prefill is compute-bound" />
      <Kpi label="Decode speed" prov="estimate" value={`${r.tokPerS.toFixed(0)} tok/s`} sub="per request; bandwidth-bound" />
      {w.thinkingTokens > 0 && <Kpi label="Thinking" prov="estimate" value={msFmt(r.thinkMs)} sub={`${fmtNum(w.thinkingTokens)} hidden tokens before the answer`} tone="warn" />}
      <Kpi label="Full answer" prov="estimate" value={msFmt(r.totalMs)} sub={`${fmtNum(w.outputTokens)} answer tokens`} />
      <Kpi label="Max concurrent" prov="formula" value={fmtNum(r.maxBatch)} sub="requests whose KV cache fits" tone={r.maxBatch < 1 ? 'bad' : undefined} />
    </div>
  );
}

function AsrRunView({ cfg, gpu, seconds, a }: { cfg: AsrConfig; gpu: string; seconds: number; a: PerfAssumptions }) {
  const r = runAsr(cfg, gpu, { audioSeconds: seconds, tokensPerSecond: 3.3 }, a);
  const win = analyzeAsr(cfg).secondsPerWindow;
  return (
    <div className="kpis">
      <Kpi label="Fits in memory" prov="formula" tone={r.fits ? undefined : 'bad'} value={r.fits ? 'Yes' : 'No'} sub={`${r.memGB.toFixed(2)} GB of weights`} />
      <Kpi label="Encode" prov="estimate" value={msFmt(r.encodeMs)} sub={`${Math.ceil(seconds / win)} × ${win.toFixed(0)} s window`} />
      <Kpi label={cfg.decLayers ? 'Decode transcript' : 'CTC labelling'} prov="estimate" value={msFmt(r.decodeMs)} sub={cfg.decLayers ? `≈ ${Math.round(seconds * 3.3)} tokens` : 'parallel'} />
      <Kpi label="Real-time factor" prov="estimate" value={r.rtf.toFixed(3)} sub={`${(1 / r.rtf).toFixed(0)}× faster than real time`} tone={r.rtf > 1 ? 'bad' : undefined} />
    </div>
  );
}

function TtsRunView({ cfg, gpu, seconds, a }: { cfg: TtsConfig; gpu: string; seconds: number; a: PerfAssumptions }) {
  const r = runTts(cfg, gpu, { audioSeconds: seconds }, a);
  return (
    <div className="kpis">
      <Kpi label="Fits in memory" prov="formula" tone={r.fits ? undefined : 'bad'} value={r.fits ? 'Yes' : 'No'} sub={`${r.memGB.toFixed(2)} GB`} />
      <Kpi label="First audio" prov="estimate" value={msFmt(r.firstAudioMs)} sub="first 0.5 s ready to play" />
      <Kpi label="Whole clip" prov="estimate" value={msFmt(r.totalMs)} sub={`${seconds} s of speech`} />
      <Kpi label="Real-time factor" prov="estimate" value={r.rtf.toFixed(3)} sub={r.rtf < 1 ? 'can stream without gaps' : 'slower than real time: playback would stall'} tone={r.rtf >= 1 ? 'bad' : undefined} />
    </div>
  );
}

// ---------------------------------------------------------------- save

function SaveBox({ design }: { design: Design }) {
  const save = useModels((s) => s.save);
  const remove = useModels((s) => s.remove);
  const saved = useSavedModels();
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const mine = saved.filter((m) => m.kind === design.kind);
  return (
    <div className="save-box">
      <div className="param-group">Save this design</div>
      <div className="save-row">
        <input value={name} placeholder={`My ${design.kind.toUpperCase()}`} maxLength={40} aria-label="Design name" onChange={(e) => setName(e.target.value)} />
        <button
          className="btn"
          onClick={() => {
            const m = save({ ...design, name: name.trim() || `My ${design.kind.toUpperCase()}` } as Parameters<typeof save>[0]);
            setNote(`Saved “${m.name}”. Use it in Connect, or pick it from “Start from”.`);
            setName('');
          }}
        >
          <Save size={16} aria-hidden="true" /> Save
        </button>
      </div>
      {note && (
        <p className="vb-note" role="status">
          {note}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="saved-models">
          {mine.map((m) => (
            <li key={m.id}>
              <span>★ {m.name}</span>
              <button className="icon-btn" aria-label={`Delete ${m.name}`} title="Delete" onClick={() => remove(m.id)}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
