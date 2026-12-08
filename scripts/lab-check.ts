// Model Lab engine: architecture arithmetic, performance model, config analyser, pipeline.
// `npx tsx scripts/lab-check.ts`
export {};
let failed = 0;
function check(name: string, cond: boolean, detail = '') {
  console.log(`${cond ? '✓' : '✗'} ${name}${!cond && detail ? `  — ${detail}` : ''}`);
  if (!cond) failed++;
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) / b <= tol;
const M = (n: number) => `${(n / 1e6).toFixed(3)}M`;

// ---------------------------------------------------------------- Task 1: speech & TTS arithmetic
{
  const S = await import('../src/lab/speech');
  const p = (id: string) => S.ASR_PRESETS.find((x) => x.id === id)!.cfg;
  const tiny = S.analyzeAsr(p('whisper-tiny'));
  check('whisper tiny = 37.76M (HF param count)', near(tiny.total, 37_760_640, 0.003), M(tiny.total));
  const large = S.analyzeAsr(p('whisper-large-v3'));
  check('whisper large-v3 ≈ 1.55B', near(large.total, 1.55e9, 0.01), M(large.total));
  const turbo = S.analyzeAsr(p('whisper-large-v3-turbo'));
  check('whisper large-v3-turbo ≈ 809M', near(turbo.total, 809e6, 0.02), M(turbo.total));
  const ctc = S.analyzeAsr({ ...p('whisper-small'), decLayers: 0 });
  check('CTC (no decoder layers): decoder is just the linear vocab head', ctc.decoder === p('whisper-small').vocab * 768 + p('whisper-small').vocab && ctc.decoder < S.analyzeAsr(p('whisper-small')).decoder, M(ctc.decoder));
  check('encoder FLOPs scale with the 1500-position window', tiny.encFlopsPerWindow > 2 * tiny.encoder * 1500 * 0.9);

  const t = S.TTS_PRESETS[0].cfg;
  const flat = S.analyzeTts({ ...t, flattened: true });
  const par = S.analyzeTts({ ...t, flattened: false });
  check('tts tokens per audio second: flattened = frameRate × codebooks', flat.tokensPerAudioSecond === t.frameRate * t.codebooks && par.tokensPerAudioSecond === t.frameRate);
  check('tts total = LM + vocoder', flat.total === flat.lm + flat.vocoder && flat.vocoder === t.vocoderParams);

  check('validate: heads must divide d (asr)', S.validate('asr', { ...p('whisper-tiny'), heads: 5 }).length > 0);
  check('validate: zero layers rejected (tts)', S.validate('tts', { ...t, layers: 0 }).length > 0);
  check('validate: presets are clean', S.ASR_PRESETS.every((x) => S.validate('asr', x.cfg).length === 0) && S.TTS_PRESETS.every((x) => S.validate('tts', x.cfg).length === 0));
  const { ARCH_PRESETS } = await import('../src/lab/analytic');
  check('validate: kv heads must divide heads (llm)', S.validate('llm', { ...ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg, kvHeads: 7 }).length > 0 && S.validate('llm', ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg).length === 0);
}

// ---------------------------------------------------------------- Task 2: performance model
{
  const P = await import('../src/lab/perf');
  const { ARCH_PRESETS, analyze } = await import('../src/lab/analytic');
  const { ASR_PRESETS, TTS_PRESETS } = await import('../src/lab/speech');
  const { GPUS } = await import('../src/engine/catalog');
  const llm = (id: string) => ARCH_PRESETS.find((x) => x.id === id)!.cfg;
  const w = { promptTokens: 1000, outputTokens: 200, thinkingTokens: 0, batch: 1 };
  const big = P.runLlm(llm('llama70b'), 'l4', 1, w);
  check('70B on one L4 does not fit, numbers stay finite', !big.fits && Object.values(big).every((v) => typeof v !== 'number' || Number.isFinite(v)), JSON.stringify(big));
  const s1 = P.runLlm(llm('llama8b'), 'h100', 1, w);
  check('System 2 with 0 thinking tokens equals System 1', s1.thinkMs === 0 && s1.totalMs === s1.ttftMs + s1.answerMs);
  const s2 = P.runLlm(llm('llama8b'), 'h100', 1, { ...w, thinkingTokens: 2000 });
  check('thinking tokens lengthen the answer, not time to first token', s2.ttftMs === s1.ttftMs && s2.totalMs > s1.totalMs * 5, `${s1.totalMs} → ${s2.totalMs}`);
  const h100 = GPUS.find((g) => g.id === 'h100')!;
  const ideal = (h100.bwTBs * 1e12 * 0.8) / analyze(llm('llama8b')).weightsBytes;
  check('decode is bandwidth-bound: 8B on H100 ≈ bandwidth / weight bytes', near(s1.tokPerS, ideal, 0.03), `${s1.tokPerS.toFixed(1)} vs ${ideal.toFixed(1)}`);
  check('fits on H100 with room for a batch', s1.fits && s1.maxBatch > 1);
  const asr = P.runAsr(ASR_PRESETS[0].cfg, 'h100', { audioSeconds: 30, tokensPerSecond: 3.3 });
  check('whisper tiny runs far faster than real time on H100', asr.rtf < 0.1 && asr.rtf > 0, String(asr.rtf));
  const ctc = P.runAsr({ ...ASR_PRESETS[2].cfg, decLayers: 0 }, 'h100', { audioSeconds: 30, tokensPerSecond: 3.3 });
  const encdec = P.runAsr(ASR_PRESETS[2].cfg, 'h100', { audioSeconds: 30, tokensPerSecond: 3.3 });
  check('CTC skips token-by-token decoding', ctc.decodeMs < encdec.decodeMs / 5);
  const tts = P.runTts(TTS_PRESETS[0].cfg, 'h100', { audioSeconds: 10 });
  check('tts: first audio before the whole clip, finite RTF', tts.firstAudioMs > 0 && tts.firstAudioMs < tts.rtf * 10_000 && Number.isFinite(tts.rtf));
  const ttsSlow = P.runTts({ ...TTS_PRESETS[0].cfg, flattened: true }, 't4', { audioSeconds: 10 });
  const ttsPar = P.runTts({ ...TTS_PRESETS[0].cfg, flattened: false }, 't4', { audioSeconds: 10 });
  check('parallel codebooks generate faster than flattened', ttsPar.rtf < ttsSlow.rtf);
}

// ---------------------------------------------------------------- Task 3: Hugging Face config analyser
{
  const H = await import('../src/lab/hfConfig');
  const { analyze } = await import('../src/lab/analytic');
  const { analyzeAsr, ASR_PRESETS } = await import('../src/lab/speech');
  const llama = JSON.stringify({ architectures: ['LlamaForCausalLM'], hidden_size: 4096, intermediate_size: 14336, max_position_embeddings: 131072, model_type: 'llama', num_attention_heads: 32, num_hidden_layers: 32, num_key_value_heads: 8, rms_norm_eps: 1e-5, rope_theta: 500000, tie_word_embeddings: false, torch_dtype: 'bfloat16', vocab_size: 128256 });
  const a = H.parseHfConfig(llama);
  check('llama 3.1 8B config → 8.03B', 'kind' in a && a.kind === 'llm' && near(analyze(a.cfg).total, 8.03e9, 0.005), JSON.stringify(a).slice(0, 200));
  const mix = H.parseHfConfig(JSON.stringify({ model_type: 'mixtral', hidden_size: 4096, intermediate_size: 14336, num_attention_heads: 32, num_hidden_layers: 32, num_key_value_heads: 8, num_local_experts: 8, num_experts_per_tok: 2, vocab_size: 32000, max_position_embeddings: 32768, tie_word_embeddings: false }));
  check('mixtral config → MoE 8 experts, top-2, ≈46.7B', 'kind' in mix && mix.kind === 'llm' && mix.cfg.ffnType === 'moe-swiglu' && mix.cfg.experts === 8 && mix.cfg.topK === 2 && near(analyze(mix.cfg).total, 46.7e9, 0.01));
  const wh = H.parseHfConfig(JSON.stringify({ model_type: 'whisper', d_model: 384, encoder_layers: 4, decoder_layers: 4, encoder_attention_heads: 6, encoder_ffn_dim: 1536, num_mel_bins: 80, vocab_size: 51865, max_source_positions: 1500, max_target_positions: 448 }));
  check('whisper config → same as the tiny preset', 'kind' in wh && wh.kind === 'asr' && analyzeAsr(wh.cfg).total === analyzeAsr(ASR_PRESETS[0].cfg).total);
  const nested = H.parseHfConfig(JSON.stringify({ model_type: 'llava', text_config: JSON.parse(llama) }));
  check('multimodal config: analyses its text model', 'kind' in nested && nested.kind === 'llm' && nested.notes.some((n) => /text_config/.test(n)));
  const bad = H.parseHfConfig('{ not json');
  check('not JSON → clear error', 'error' in bad && /JSON/.test(bad.error));
  const unknown = H.parseHfConfig(JSON.stringify({ model_type: 'mystery', foo: 1 }));
  check('unknown shape → error naming what is missing', 'error' in unknown && /hidden_size/.test(unknown.error));
  const fp32 = H.parseHfConfig(JSON.stringify({ ...JSON.parse(llama), torch_dtype: 'float32' }));
  check('dtype sets bytes per weight', 'kind' in fp32 && fp32.kind === 'llm' && fp32.cfg.bytes === 4);
  const pythia = H.parseHfConfig(JSON.stringify({ model_type: 'gpt_neox', hidden_act: 'gelu', hidden_size: 2048, intermediate_size: 8192, num_attention_heads: 16, num_hidden_layers: 24, vocab_size: 50304, max_position_embeddings: 2048, tie_word_embeddings: false, torch_dtype: 'float16' }));
  check('plain-GELU model (Pythia 1.4B) is not treated as gated → 1.41B', 'kind' in pythia && pythia.kind === 'llm' && pythia.cfg.ffnType === 'gelu' && near(analyze(pythia.cfg).total, 1.414e9, 0.01), 'kind' in pythia ? `${pythia.kind} ${'cfg' in pythia ? JSON.stringify(pythia.cfg).slice(0, 80) : ''}` : pythia.error);
  const gemma = H.parseHfConfig(JSON.stringify({ model_type: 'gemma2', hidden_activation: 'gelu_pytorch_tanh', hidden_size: 2304, intermediate_size: 9216, num_attention_heads: 8, num_key_value_heads: 4, head_dim: 256, num_hidden_layers: 26, vocab_size: 256000 }));
  check('Gemma (gated GELU) stays gated', 'kind' in gemma && gemma.kind === 'llm' && gemma.cfg.ffnType === 'swiglu');
  const falcon = H.parseHfConfig(JSON.stringify({ model_type: 'falcon', hidden_size: 4544, num_attention_heads: 71, num_hidden_layers: 32, multi_query: true, parallel_attn: true, bias: false, alibi: false, vocab_size: 65024, torch_dtype: 'bfloat16' }));
  check('Falcon 7B: multi-query (1 KV head), plain GELU, ≈6.92B', 'kind' in falcon && falcon.kind === 'llm' && falcon.cfg.kvHeads === 1 && falcon.cfg.ffnType === 'gelu' && near(analyze(falcon.cfg).total, 6.92e9, 0.01), 'kind' in falcon && falcon.kind === 'llm' ? `${falcon.cfg.kvHeads} ${falcon.cfg.ffnType} ${M(analyze(falcon.cfg).total)}` : '');
  const star = H.parseHfConfig(JSON.stringify({ model_type: 'gpt_bigcode', n_embd: 6144, n_layer: 40, n_head: 48, n_inner: 24576, n_positions: 8192, vocab_size: 49152, multi_query: true, activation_function: 'gelu_pytorch_tanh' }));
  check('StarCoder: multi-query, learned positions, LayerNorm, ≈15.5B', 'kind' in star && star.kind === 'llm' && star.cfg.kvHeads === 1 && star.cfg.pos === 'learned' && star.cfg.norm === 'layernorm' && star.cfg.ffnType === 'gelu' && near(analyze(star.cfg).total, 15.5e9, 0.02), 'kind' in star && star.kind === 'llm' ? `${star.cfg.kvHeads} ${star.cfg.pos} ${M(analyze(star.cfg).total)}` : '');
  const newDtype = H.parseHfConfig(JSON.stringify({ ...JSON.parse(llama), torch_dtype: undefined, dtype: 'float32' }));
  check('newer configs: `dtype` sets bytes per weight', 'kind' in newDtype && newDtype.kind === 'llm' && newDtype.cfg.bytes === 4);
  const qwen = H.parseHfConfig(JSON.stringify({ ...JSON.parse(llama), model_type: 'qwen2', sliding_window: 131072, use_sliding_window: false }));
  check('no sliding-window warning when use_sliding_window is false', 'kind' in qwen && !qwen.notes.some((x) => /sliding/i.test(x)));
  const bart = H.parseHfConfig(JSON.stringify({ model_type: 'bart', is_encoder_decoder: true, d_model: 768, encoder_layers: 6, decoder_layers: 6, encoder_attention_heads: 12, decoder_attention_heads: 12, encoder_ffn_dim: 3072, num_hidden_layers: 6, vocab_size: 50265 }));
  check('text encoder-decoder (BART) → clear “not supported”, not a speech model', 'error' in bart && /encoder-decoder/i.test(bart.error), JSON.stringify(bart).slice(0, 120));
}

// ---------------------------------------------------------------- Task 4: voice pipeline + saved designs
{
  const V = await import('../src/lab/pipeline');
  const { ARCH_PRESETS } = await import('../src/lab/analytic');
  const { ASR_PRESETS, TTS_PRESETS } = await import('../src/lab/speech');
  const base = { asr: ASR_PRESETS[2].cfg, llm: ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg, tts: TTS_PRESETS[1].cfg, gpu: 'h100', utteranceS: 4, promptTokens: 1500, thinkingTokens: 0, firstSentenceTokens: 15 };
  const r = V.runVoicePipeline(base);
  const seq = r.stages.every((s, i) => i === 0 || Math.abs(s.startMs - (r.stages[i - 1].startMs + r.stages[i - 1].ms)) < 1e-9);
  const last = r.stages[r.stages.length - 1];
  check('waterfall stages are back to back and end at first audio', seq && Math.abs(last.startMs + last.ms - r.firstAudioMs) < 1e-9 && r.stages.length === 4, JSON.stringify(r.stages));
  const think = V.runVoicePipeline({ ...base, thinkingTokens: 500 });
  const thinkStage = think.stages.find((s) => /think/i.test(s.name));
  const added = think.firstAudioMs - r.firstAudioMs;
  check('System 2: thinking adds its own stage (plus a slightly longer context after it)', !!thinkStage && added >= thinkStage.ms && added < thinkStage.ms * 1.01, `${added} vs ${thinkStage?.ms}`);
  check('pipeline memory = sum of the three models', r.memGB > 16 && Number.isFinite(r.memGB) && typeof r.fitsOneGpu === 'boolean');

  const { useModels } = await import('../src/lab/myModels');
  const m = useModels.getState().save({ name: 'Mine', kind: 'asr', cfg: ASR_PRESETS[0].cfg });
  check('saved designs: save and remove', useModels.getState().models.some((x) => x.id === m.id) && (useModels.getState().remove(m.id), !useModels.getState().models.some((x) => x.id === m.id)));
}

// ---------------------------------------------------------------- small "System 1" presets match published sizes
{
  const { ARCH_PRESETS, analyze } = await import('../src/lab/analytic');
  const tot = (id: string) => analyze(ARCH_PRESETS.find((x) => x.id === id)?.cfg ?? ARCH_PRESETS[0].cfg).total;
  check('Llama 3.2 1B preset = 1.24B', !!ARCH_PRESETS.find((x) => x.id === 'llama32-1b') && near(tot('llama32-1b'), 1.236e9, 0.005), M(tot('llama32-1b')));
  check('Qwen2.5 0.5B preset = 0.49B', !!ARCH_PRESETS.find((x) => x.id === 'qwen05b') && near(tot('qwen05b'), 0.494e9, 0.01), M(tot('qwen05b')));
}

// ---------------------------------------------------------------- review fixes: perf
{
  const P = await import('../src/lab/perf');
  const { ARCH_PRESETS } = await import('../src/lab/analytic');
  const cfg = ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg;
  const one = P.runLlm(cfg, 'h100', 1, { promptTokens: 1000, outputTokens: 1, thinkingTokens: 0, batch: 1 });
  check('one output token: the first token is not decoded twice', Math.abs(one.totalMs - one.ttftMs) < 1e-9, `${one.totalMs} vs ${one.ttftMs}`);
  const th = P.runLlm(cfg, 'h100', 1, { promptTokens: 1000, outputTokens: 1, thinkingTokens: 1, batch: 1 });
  check('first thinking token comes with the first-token time', Math.abs(th.thinkMs) < 1e-9 && th.answerMs > 0);
}

// ---------------------------------------------------------------- choice explainer + baseline compare
{
  const E = await import('../src/lab/explain');
  const { ARCH_PRESETS, analyze } = await import('../src/lab/analytic');
  const llama = ARCH_PRESETS.find((x) => x.id === 'llama8b')!.cfg;
  const notes = E.explainChoices(llama);
  const att = notes.find((n) => n.id === 'attention')!;
  check('explain: GQA vs MHA KV cache is the head ratio (32/8 = 4×)', near(att.measure!.alt / att.measure!.mine, llama.heads / llama.kvHeads, 1e-9), `${att.measure!.alt / att.measure!.mine}`);
  check('explain: attention measure matches analyze()', att.measure!.mine === analyze(llama).kvBytesAtCtx && att.measure!.alt === analyze({ ...llama, ...att.alt!.patch }).kvBytesAtCtx);
  check('explain: every measure is finite and positive', notes.every((n) => !n.measure || (n.measure.mine > 0 && n.measure.alt > 0 && Number.isFinite(n.measure.mine + n.measure.alt))));
  check('explain: every alternative actually changes the config', notes.every((n) => !n.alt || E.configDiff(llama, { ...llama, ...n.alt.patch }).length > 0));
  const moe = E.explainChoices(ARCH_PRESETS.find((x) => x.id === 'mixtral')!.cfg).find((n) => n.id === 'ffn')!;
  check('explain: MoE shows active < stored parameters', moe.measure!.mine < moe.measure!.alt);
  const tied = E.explainChoices({ ...llama, tied: true }).find((n) => n.id === 'tied')!;
  check('explain: untying adds exactly vocab × d_model', tied.measure!.alt - tied.measure!.mine === llama.vocab * llama.dModel);
  check('explain: no placement card without a norm', !E.explainChoices({ ...llama, norm: 'none' }).some((n) => n.id === 'placement'));
  const presetsOk = ARCH_PRESETS.every((p) => E.explainChoices(p.cfg).every((n) => !n.measure || Number.isFinite(n.measure.mine)));
  check('explain: all presets explain cleanly', presetsOk);

  check('diff: one changed key', JSON.stringify(E.configDiff(llama, { ...llama, kvHeads: 1 })) === JSON.stringify([{ key: 'kvHeads', from: 8, to: 1 }]));
  check('delta: equal → same', E.delta(5, 5, true).tone === 'same');
  check('delta: lower is better', E.delta(1, 4, true).tone === 'better' && E.delta(1, 4, true).text === '4.0× less');
  check('delta: higher is better', E.delta(4, 1, false).tone === 'better' && E.delta(4, 1, false).text === '4.0×');
  check('delta: neutral and small changes still show', E.delta(101, 100, null).tone === 'neutral' && E.delta(1001, 1000, true).text === '+0.1%');
}

console.log(failed ? `\n${failed} LAB CHECK(S) FAILED` : '\nALL LAB CHECKS PASS');
process.exit(failed ? 1 : 0);
