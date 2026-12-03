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
  check('validate: kv heads must divide heads (llm)', S.validate('llm', { ...ARCH_PRESETS[1].cfg, kvHeads: 7 }).length > 0 && S.validate('llm', ARCH_PRESETS[1].cfg).length === 0);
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

console.log(failed ? `\n${failed} LAB CHECK(S) FAILED` : '\nALL LAB CHECKS PASS');
process.exit(failed ? 1 : 0);
