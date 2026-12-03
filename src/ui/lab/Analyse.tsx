'use client';
import { useState } from 'react';
import { GPUS } from '../../engine/catalog';
import { ARCH_PRESETS, analyze } from '../../lab/analytic';
import { parseHfConfig } from '../../lab/hfConfig';
import { runAsr, runLlm, runTts } from '../../lab/perf';
import { ASR_PRESETS, TTS_PRESETS, analyzeAsr, analyzeTts, validate } from '../../lab/speech';
import { bytesFmt, KIND_LABEL, msFmt, paramsFmt, type Design } from './fmt';
import { Field } from './shared';

const SAMPLES: { label: string; json: object }[] = [
  {
    label: 'Llama 3.1 8B',
    json: { architectures: ['LlamaForCausalLM'], hidden_size: 4096, intermediate_size: 14336, max_position_embeddings: 131072, model_type: 'llama', num_attention_heads: 32, num_hidden_layers: 32, num_key_value_heads: 8, rms_norm_eps: 1e-5, rope_theta: 500000, tie_word_embeddings: false, torch_dtype: 'bfloat16', vocab_size: 128256 },
  },
  {
    label: 'Mixtral 8x7B',
    json: { model_type: 'mixtral', hidden_size: 4096, intermediate_size: 14336, num_attention_heads: 32, num_hidden_layers: 32, num_key_value_heads: 8, num_local_experts: 8, num_experts_per_tok: 2, vocab_size: 32000, max_position_embeddings: 32768, tie_word_embeddings: false, torch_dtype: 'bfloat16' },
  },
  {
    label: 'Whisper small',
    json: { model_type: 'whisper', d_model: 768, encoder_layers: 12, decoder_layers: 12, encoder_attention_heads: 12, encoder_ffn_dim: 3072, num_mel_bins: 80, vocab_size: 51865, max_source_positions: 1500, max_target_positions: 448, torch_dtype: 'float32' },
  },
];

const CATALOG: { key: string; label: string; d: Design }[] = [
  ...ARCH_PRESETS.map((p) => ({ key: `llm:${p.id}`, label: `${p.name} — ${p.published}`, d: { kind: 'llm', cfg: p.cfg, source: p.name } as Design })),
  ...ASR_PRESETS.map((p) => ({ key: `asr:${p.id}`, label: `${p.name} — ${p.published}`, d: { kind: 'asr', cfg: p.cfg, source: p.name } as Design })),
  ...TTS_PRESETS.map((p) => ({ key: `tts:${p.id}`, label: `${p.name} — ${p.published}`, d: { kind: 'tts', cfg: p.cfg, source: p.name } as Design })),
];

export function Analyse({ open }: { open: (d: Design) => void }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Design | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const analyseText = (t: string) => {
    const r = parseHfConfig(t);
    if ('error' in r) {
      setError(r.error);
      setPicked(null);
      return;
    }
    setError(null);
    setNotes(r.notes);
    setPicked({ kind: r.kind, cfg: r.cfg, source: r.name === 'unknown' ? 'Pasted config' : r.name } as Design);
  };

  return (
    <div className="lab-analyse">
      <p className="lede">Analyse any model whose architecture is published. Paste its Hugging Face config.json, or pick one from the catalog.</p>
      <div className="lab-top analyse-top">
        <aside className="panel lab-left">
          <Field label="From the catalog">
            <select
              value=""
              onChange={(e) => {
                const c = CATALOG.find((x) => x.key === e.target.value);
                if (c) {
                  setPicked(c.d);
                  setNotes([]);
                  setError(null);
                }
              }}
            >
              <option value="" disabled>
                Pick a model…
              </option>
              {CATALOG.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="…or paste a config.json">
            <textarea className="config-paste" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "model_type": "llama", "hidden_size": 4096, … }' spellCheck={false} />
          </Field>
          <div className="sp-actions">
            <button className="btn btn-primary" onClick={() => analyseText(text)} disabled={!text.trim()}>
              Analyse
            </button>
            {SAMPLES.map((s) => (
              <button
                key={s.label}
                className="link"
                onClick={() => {
                  const t = JSON.stringify(s.json, null, 2);
                  setText(t);
                  analyseText(t);
                }}
              >
                Try {s.label}
              </button>
            ))}
          </div>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </aside>
        <div className="panel lab-report">{picked ? <Report d={picked} notes={notes} open={open} /> : <p className="muted">Nothing analysed yet.</p>}</div>
      </div>
    </div>
  );
}

function Report({ d, notes, open }: { d: Design; notes: string[]; open: (d: Design) => void }) {
  const problems = d.kind === 'llm' ? validate('llm', d.cfg) : d.kind === 'asr' ? validate('asr', d.cfg) : validate('tts', d.cfg);
  if (problems.length)
    return (
      <div className="lab-problems" role="alert">
        <h3>This config can’t be analysed as-is</h3>
        <ul>
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    );
  const summary =
    d.kind === 'llm'
      ? (() => {
          const r = analyze(d.cfg);
          return [`${paramsFmt(r.total)} parameters${r.active !== r.total ? ` (${paramsFmt(r.active)} active)` : ''}`, `${bytesFmt(r.weightsBytes)} of weights`, `${bytesFmt(r.kvBytesPerToken)} KV cache per token`, `${d.cfg.layers} layers · d ${d.cfg.dModel} · ${d.cfg.heads}q/${d.cfg.kvHeads}kv heads`];
        })()
      : d.kind === 'asr'
        ? (() => {
            const r = analyzeAsr(d.cfg);
            return [`${paramsFmt(r.total)} parameters`, `${paramsFmt(r.encoder)} encoder · ${paramsFmt(r.decoder)} decoder`, `${bytesFmt(r.weightsBytes)} of weights`, `${d.cfg.encLayers}+${d.cfg.decLayers} layers · d ${d.cfg.dModel}`];
          })()
        : (() => {
            const r = analyzeTts(d.cfg);
            return [`${paramsFmt(r.total)} parameters`, `${r.tokensPerAudioSecond} LM steps per second of audio`, `${bytesFmt(r.weightsBytes)} of weights`];
          })();
  return (
    <div>
      <h3>
        {d.source} <span className="muted">· {KIND_LABEL[d.kind]}</span>
      </h3>
      <ul className="analyse-summary">
        {summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {notes.length > 0 && (
        <div className="analyse-notes">
          {notes.map((n) => (
            <p key={n} className="muted small">
              ⚠ {n}
            </p>
          ))}
        </div>
      )}
      <h3>On every GPU</h3>
      <div className="table-wrap">
        <table className="gpu-table">
          <thead>
            <tr>
              <th scope="col">GPU</th>
              <th scope="col">Fits?</th>
              {d.kind === 'llm' ? (
                <>
                  <th scope="col">First token (1k prompt)</th>
                  <th scope="col">Decode tok/s</th>
                  <th scope="col">Max concurrent</th>
                </>
              ) : (
                <>
                  <th scope="col">{d.kind === 'asr' ? '60 s of audio' : 'First audio'}</th>
                  <th scope="col">Real-time factor</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {GPUS.map((g) => {
              if (d.kind === 'llm') {
                const r = runLlm(d.cfg, g.id, 1, { promptTokens: 1000, outputTokens: 300, thinkingTokens: 0, batch: 1 });
                return (
                  <tr key={g.id} className={r.fits ? '' : 'no-fit'}>
                    <th scope="row">{g.name}</th>
                    <td>{r.fits ? 'yes' : 'no'}</td>
                    <td>{r.fits ? msFmt(r.ttftMs) : '—'}</td>
                    <td>{r.fits ? r.tokPerS.toFixed(0) : '—'}</td>
                    <td>{r.fits ? r.maxBatch : '—'}</td>
                  </tr>
                );
              }
              const r = d.kind === 'asr' ? runAsr(d.cfg, g.id, { audioSeconds: 60, tokensPerSecond: 3.3 }) : runTts(d.cfg, g.id, { audioSeconds: 10 });
              return (
                <tr key={g.id} className={r.fits ? '' : 'no-fit'}>
                  <th scope="row">{g.name}</th>
                  <td>{r.fits ? 'yes' : 'no'}</td>
                  <td>{r.fits ? msFmt('totalMs' in r && d.kind === 'asr' ? r.totalMs : 'firstAudioMs' in r ? r.firstAudioMs : 0) : '—'}</td>
                  <td>{r.fits ? r.rtf.toFixed(3) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Roofline estimates: 50% of peak FLOP/s while reading, 80% of peak bandwidth while writing. Change them in the designer.</p>
      <button className="btn btn-primary" onClick={() => open(d)}>
        Open in the designer →
      </button>
    </div>
  );
}
