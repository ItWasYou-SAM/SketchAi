'use client';
import { useEffect, useState } from 'react';
import { ARCH_PRESETS, type ArchConfig } from '../../lab/analytic';
import { useModels } from '../../lab/myModels';
import { runVoicePipeline } from '../../lab/pipeline';
import { ASR_PRESETS, TTS_PRESETS, validate, type AsrConfig, type TtsConfig } from '../../lab/speech';
import { msFmt } from './fmt';
import { Field, GpuSelect, Kpi, NumInput } from './shared';

type Choice<C> = { key: string; label: string; cfg: C };

function useChoices() {
  const models = useModels((s) => s.models);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.resolve(useModels.persist.rehydrate()).then(() => setReady(true));
  }, []);
  const mine = ready ? models : [];
  return {
    asr: [...ASR_PRESETS.map((p) => ({ key: p.id, label: p.name, cfg: p.cfg })), ...mine.flatMap((m) => (m.kind === 'asr' ? [{ key: m.id, label: `★ ${m.name}`, cfg: m.cfg }] : []))] as Choice<AsrConfig>[],
    llm: [...ARCH_PRESETS.map((p) => ({ key: p.id, label: p.name, cfg: p.cfg })), ...mine.flatMap((m) => (m.kind === 'llm' ? [{ key: m.id, label: `★ ${m.name}`, cfg: m.cfg }] : []))] as Choice<ArchConfig>[],
    tts: [...TTS_PRESETS.map((p) => ({ key: p.id, label: p.name, cfg: p.cfg })), ...mine.flatMap((m) => (m.kind === 'tts' ? [{ key: m.id, label: `★ ${m.name}`, cfg: m.cfg }] : []))] as Choice<TtsConfig>[],
  };
}

function Pick<C>({ label, choices, value, onChange }: { label: string; choices: Choice<C>[]; value: string; onChange: (k: string) => void }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

const COLORS = { asr: 'var(--blue)', llm: 'var(--red)', tts: 'var(--good)' };

export function Connect() {
  const ch = useChoices();
  const [asrKey, setAsr] = useState('whisper-large-v3-turbo');
  const [llmKey, setLlm] = useState('llama8b');
  const [ttsKey, setTts] = useState('codec-lm-small');
  const [gpu, setGpu] = useState('h100');
  const [utterance, setUtterance] = useState(4);
  const [prompt, setPrompt] = useState(1500);
  const [thinking, setThinking] = useState(0);
  const [sentence, setSentence] = useState(15);
  // a saved design that was deleted falls back to the first preset
  const pick = <C,>(list: Choice<C>[], key: string) => list.find((c) => c.key === key) ?? list[0];
  const a = pick(ch.asr, asrKey);
  const l = pick(ch.llm, llmKey);
  const t = pick(ch.tts, ttsKey);
  const fellBack = [a.key !== asrKey && 'speech-to-text', l.key !== llmKey && 'language model', t.key !== ttsKey && 'text-to-speech'].filter(Boolean);
  const problems = [...validate('asr', a.cfg).map((m) => `Speech → text: ${m}`), ...validate('llm', l.cfg).map((m) => `Language model: ${m}`), ...validate('tts', t.cfg).map((m) => `Text → speech: ${m}`)];
  const r = problems.length ? null : runVoicePipeline({ asr: a.cfg, llm: l.cfg, tts: t.cfg, gpu, utteranceS: utterance, promptTokens: prompt, thinkingTokens: thinking, firstSentenceTokens: sentence });
  const max = r ? Math.max(1, r.firstAudioMs) : 1;

  return (
    <div className="lab-connect">
      <p className="lede">
        A voice agent chains three models. What the user feels is the gap between finishing their sentence and hearing the first word back — under ~800 ms feels conversational. Pick each model (presets or
        your saved designs) and see where the time goes.
      </p>
      <div className="lab-top connect-top">
        <aside className="panel lab-left">
          <h3>The chain</h3>
          <Pick label="1 · Speech → text" choices={ch.asr} value={a.key} onChange={setAsr} />
          <Pick label="2 · Language model" choices={ch.llm} value={l.key} onChange={setLlm} />
          <Pick label="3 · Text → speech" choices={ch.tts} value={t.key} onChange={setTts} />
          <Field label="All on one GPU" prov="doc">
            <GpuSelect value={gpu} onChange={setGpu} />
          </Field>
          <div className="param-group">The conversation</div>
          <div className="grid2">
            <Field label="User spoke (s)">
              <NumInput value={utterance} min={0.5} step={0.5} onChange={setUtterance} />
            </Field>
            <Field label="Prompt tokens" help="System prompt + history + transcript">
              <NumInput value={prompt} min={1} onChange={setPrompt} />
            </Field>
            <Field label="Thinking tokens" help="0 = System 1 (answer directly); more = System 2 reasoning first">
              <NumInput value={thinking} min={0} onChange={setThinking} />
            </Field>
            <Field label="First sentence (tokens)" help="TTS starts speaking once the first sentence is written">
              <NumInput value={sentence} min={1} onChange={setSentence} />
            </Field>
          </div>
          {fellBack.length > 0 && <p className="muted small">A saved {fellBack.join(', ')} design was deleted; using the first preset instead.</p>}
        </aside>
        <div className="panel lab-report">
          {!r ? (
            <div className="lab-problems" role="alert">
              <h3>Fix the designs first</h3>
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <div className="kpis">
                <Kpi label="Silence before the reply" prov="estimate" value={msFmt(r.firstAudioMs)} tone={r.firstAudioMs > 1500 ? 'bad' : r.firstAudioMs > 800 ? 'warn' : undefined} sub={r.firstAudioMs <= 800 ? 'feels conversational' : r.firstAudioMs <= 1500 ? 'noticeable pause' : 'feels broken'} />
                <Kpi label="GPU memory, all three" prov="formula" value={`${r.memGB.toFixed(1)} GB`} tone={r.fitsOneGpu ? undefined : 'bad'} sub={r.fitsOneGpu ? 'fits on one GPU' : 'does not fit on one GPU'} />
                <Kpi label="Slowest stage" prov="estimate" value={[...r.stages].sort((x, y) => y.ms - x.ms)[0].name} />
              </div>
              <h3>Where the time goes (after the user stops talking)</h3>
              <ol className="waterfall">
                {r.stages.map((s) => (
                  <li key={s.name}>
                    <span className="wf-label">{s.name}</span>
                    <span className="wf-track">
                      <span className="wf-bar" style={{ left: `${(s.startMs / max) * 100}%`, width: `${Math.max(0.6, (s.ms / max) * 100)}%`, background: COLORS[s.model] }} />
                    </span>
                    <span className="wf-ms">{msFmt(s.ms)}</span>
                  </li>
                ))}
              </ol>
              <p className="muted small">
                Sequential, one request, models sharing one GPU. Real systems overlap stages (streaming ASR while the user talks, TTS while the LLM is still writing), which this treats as the
                best-case starting point.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
