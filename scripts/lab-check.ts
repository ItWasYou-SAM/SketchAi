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

console.log(failed ? `\n${failed} LAB CHECK(S) FAILED` : '\nALL LAB CHECKS PASS');
process.exit(failed ? 1 : 0);
