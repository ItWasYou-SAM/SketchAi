// "Run" a model design on real GPUs: a roofline performance model.
// Prefill is compute-bound (FLOPs ÷ achieved FLOP/s); decoding is bandwidth-bound (every step re-reads
// the active weights and the KV cache). Efficiencies are assumptions you can change.
import { GPUS } from '../engine/catalog';
import { analyze, type ArchConfig } from './analytic';
import { analyzeAsr, analyzeTts, type AsrConfig, type TtsConfig } from './speech';

export interface PerfAssumptions {
  /** Model FLOPs utilisation during prefill / encoding. */
  mfu: number;
  /** Achieved fraction of peak memory bandwidth while decoding. */
  bwEff: number;
}
export const DEFAULT_ASSUMPTIONS: PerfAssumptions = { mfu: 0.5, bwEff: 0.8 };
/** Share of GPU memory usable for weights + KV (the rest: activations, runtime, fragmentation). */
const USABLE = 0.9;

const gpuOf = (id: string) => GPUS.find((g) => g.id === id) ?? GPUS[0];
const hw = (gpuId: string, n: number, a: PerfAssumptions) => {
  const g = gpuOf(gpuId);
  return { flops: g.tflops16 * 1e12 * n * a.mfu, bw: g.bwTBs * 1e12 * n * a.bwEff, mem: g.memGB * 1e9 * n * USABLE, g };
};

export interface LlmRun {
  fits: boolean;
  memGB: number;
  ttftMs: number;
  tokPerS: number;
  thinkMs: number;
  answerMs: number;
  totalMs: number;
  maxBatch: number;
}

export function runLlm(cfg: ArchConfig, gpuId: string, nGpu: number, w: { promptTokens: number; outputTokens: number; thinkingTokens: number; batch: number }, a: PerfAssumptions = DEFAULT_ASSUMPTIONS): LlmRun {
  const r = analyze(cfg);
  const H = hw(gpuId, Math.max(1, nGpu), a);
  const batch = Math.max(1, w.batch);
  const seq = w.promptTokens + w.thinkingTokens + w.outputTokens;
  const memBytes = r.weightsBytes + batch * seq * r.kvBytesPerToken;
  const qDim = cfg.heads * cfg.headDim;
  const prefillFlops = batch * w.promptTokens * (2 * r.active + 2 * cfg.layers * w.promptTokens * qDim);
  const activeBytes = r.active * cfg.bytes;
  const step = (ctx: number) => Math.max((activeBytes + batch * ctx * r.kvBytesPerToken) / H.bw, (batch * 2 * r.active) / H.flops);
  const avgThinkCtx = w.promptTokens + w.thinkingTokens / 2;
  const avgAnswerCtx = w.promptTokens + w.thinkingTokens + w.outputTokens / 2;
  const ttftMs = (prefillFlops / H.flops + step(w.promptTokens)) * 1000;
  // ttft already includes the step that produces the first token (a thinking token if there are any)
  const thinkSteps = Math.max(0, w.thinkingTokens - 1);
  const answerSteps = w.thinkingTokens > 0 ? w.outputTokens : Math.max(0, w.outputTokens - 1);
  const thinkMs = thinkSteps * step(avgThinkCtx) * 1000;
  const answerMs = answerSteps * step(avgAnswerCtx) * 1000;
  const free = H.mem - r.weightsBytes;
  return {
    fits: memBytes <= H.mem,
    memGB: memBytes / 1e9,
    ttftMs,
    tokPerS: 1 / step(w.promptTokens),
    thinkMs,
    answerMs,
    totalMs: ttftMs + thinkMs + answerMs,
    maxBatch: free > 0 ? Math.floor(free / Math.max(1, seq * r.kvBytesPerToken)) : 0,
  };
}

export interface AsrRun {
  fits: boolean;
  memGB: number;
  encodeMs: number;
  decodeMs: number;
  totalMs: number;
  /** Real-time factor: processing time ÷ audio duration (< 1 is faster than real time). */
  rtf: number;
}

export function runAsr(cfg: AsrConfig, gpuId: string, w: { audioSeconds: number; tokensPerSecond: number }, a: PerfAssumptions = DEFAULT_ASSUMPTIONS): AsrRun {
  const r = analyzeAsr(cfg);
  const H = hw(gpuId, 1, a);
  const windows = Math.max(1, Math.ceil(w.audioSeconds / r.secondsPerWindow));
  const encodeMs = windows * Math.max(r.encFlopsPerWindow / H.flops, r.encWeightsBytes / H.bw) * 1000;
  const tokens = w.audioSeconds * w.tokensPerSecond;
  // CTC reads every encoder position through the head in one parallel pass; enc-dec decodes token by token
  const decodeMs =
    cfg.decLayers > 0
      ? tokens * Math.max(r.decWeightsBytes / H.bw, r.decFlopsPerToken / H.flops) * 1000
      : windows * Math.max((cfg.audioCtx * r.decFlopsPerToken) / H.flops, r.decWeightsBytes / H.bw) * 1000;
  const totalMs = encodeMs + decodeMs;
  return { fits: r.weightsBytes <= H.mem, memGB: r.weightsBytes / 1e9, encodeMs, decodeMs, totalMs, rtf: totalMs / (Math.max(0.001, w.audioSeconds) * 1000) };
}

export interface TtsRun {
  fits: boolean;
  memGB: number;
  /** Time until the first 0.5 s of audio can play. */
  firstAudioMs: number;
  totalMs: number;
  rtf: number;
}

/** Text tokens in a typical sentence prompt (estimate). */
const TTS_PROMPT_TOKENS = 40;
/** Audio buffered before playback starts. */
const FIRST_CHUNK_S = 0.5;

export function runTts(cfg: TtsConfig, gpuId: string, w: { audioSeconds: number }, a: PerfAssumptions = DEFAULT_ASSUMPTIONS): TtsRun {
  const r = analyzeTts(cfg);
  const H = hw(gpuId, 1, a);
  const step = Math.max(r.lmWeightsBytes / H.bw, r.flopsPerToken / H.flops);
  const prefill = (TTS_PROMPT_TOKENS * r.flopsPerToken) / H.flops;
  // vocoder: ~2 FLOPs per parameter per codec frame (estimate), parallel over the chunk
  const vocoder = (s: number) => Math.max((2 * cfg.vocoderParams * cfg.frameRate * s) / H.flops, (cfg.vocoderParams * cfg.bytes) / H.bw);
  const gen = (s: number) => s * r.tokensPerAudioSecond * step;
  const totalMs = (prefill + gen(w.audioSeconds) + vocoder(w.audioSeconds)) * 1000;
  const memBytes = r.weightsBytes + cfg.ctx * r.kvBytesPerToken;
  return {
    fits: memBytes <= H.mem,
    memGB: memBytes / 1e9,
    firstAudioMs: (prefill + gen(FIRST_CHUNK_S) + vocoder(FIRST_CHUNK_S)) * 1000,
    totalMs,
    rtf: totalMs / (Math.max(0.001, w.audioSeconds) * 1000),
  };
}
