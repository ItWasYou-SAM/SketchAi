// Exact architecture arithmetic for speech models.
// ASR / STT (the same task: speech → text): Whisper-style encoder-decoder, or encoder-only + CTC head.
// TTS (text → speech): a decoder-only LM over neural-codec tokens, plus a vocoder / codec decoder.
import type { ArchConfig } from './analytic';

export interface AsrConfig {
  melBins: number;
  /** Encoder positions after the stride-2 conv stem (Whisper: 30 s → 3000 mel frames → 1500). */
  audioCtx: number;
  dModel: number;
  encLayers: number;
  /** 0 = encoder-only with a CTC head (no autoregressive decoder). */
  decLayers: number;
  heads: number;
  ffnDim: number;
  vocab: number;
  textCtx: number;
  bytes: number;
}

export interface AsrReport {
  encoder: number;
  decoder: number;
  total: number;
  encFlopsPerWindow: number;
  decFlopsPerToken: number;
  weightsBytes: number;
  encWeightsBytes: number;
  decWeightsBytes: number;
  secondsPerWindow: number;
}

type Prov = 'doc' | 'estimate';
const whisper = (melBins: number, dModel: number, layers: number, heads: number, vocab = 51865, decLayers = layers): AsrConfig => ({
  melBins,
  audioCtx: 1500,
  dModel,
  encLayers: layers,
  decLayers,
  heads,
  ffnDim: 4 * dModel,
  vocab,
  textCtx: 448,
  bytes: 2,
});

/** OpenAI Whisper sizes (Radford et al. 2022, model card); HF parameter counts. */
export const ASR_PRESETS: { id: string; name: string; published: string; prov: Prov; cfg: AsrConfig }[] = [
  { id: 'whisper-tiny', name: 'Whisper tiny', published: '39M', prov: 'doc', cfg: whisper(80, 384, 4, 6) },
  { id: 'whisper-base', name: 'Whisper base', published: '74M', prov: 'doc', cfg: whisper(80, 512, 6, 8) },
  { id: 'whisper-small', name: 'Whisper small', published: '244M', prov: 'doc', cfg: whisper(80, 768, 12, 12) },
  { id: 'whisper-medium', name: 'Whisper medium', published: '769M', prov: 'doc', cfg: whisper(80, 1024, 24, 16) },
  { id: 'whisper-large-v3', name: 'Whisper large-v3', published: '1550M', prov: 'doc', cfg: whisper(128, 1280, 32, 20, 51866) },
  { id: 'whisper-large-v3-turbo', name: 'Whisper large-v3-turbo', published: '809M', prov: 'doc', cfg: whisper(128, 1280, 32, 20, 51866, 4) },
];

export function analyzeAsr(c: AsrConfig): AsrReport {
  const d = c.dModel;
  const attn = 4 * d * d + 3 * d; // q, v, o have bias; k has none
  const mlp = 2 * d * c.ffnDim + c.ffnDim + d;
  const ln = 2 * d;
  const conv = c.melBins * d * 3 + d + 3 * d * d + d;
  const encLayer = attn + mlp + 2 * ln;
  const encoder = conv + c.audioCtx * d + c.encLayers * encLayer + ln;
  const decLayer = 2 * attn + mlp + 3 * ln;
  const decoder = c.decLayers > 0 ? c.vocab * d + c.textCtx * d + c.decLayers * decLayer + ln : c.vocab * d + c.vocab; // CTC: linear head
  const frames = 2 * c.audioCtx; // mel frames before the stride-2 conv
  const encFlopsPerWindow = 2 * c.melBins * d * 3 * frames + 2 * 3 * d * d * c.audioCtx + 2 * c.encLayers * encLayer * c.audioCtx + 4 * c.encLayers * c.audioCtx * c.audioCtx * d;
  const decFlopsPerToken = c.decLayers > 0 ? 2 * c.decLayers * decLayer + 2 * c.vocab * d + 4 * c.decLayers * c.audioCtx * d + 4 * c.decLayers * (c.textCtx / 2) * d : 2 * c.vocab * d;
  const total = encoder + decoder;
  return {
    encoder,
    decoder,
    total,
    encFlopsPerWindow,
    decFlopsPerToken,
    weightsBytes: total * c.bytes,
    encWeightsBytes: encoder * c.bytes,
    decWeightsBytes: decoder * c.bytes,
    secondsPerWindow: frames * 0.01, // 10 ms mel hop
  };
}

// ---------------------------------------------------------------- TTS

export interface TtsConfig {
  textVocab: number;
  /** Residual codebooks of the neural audio codec. */
  codebooks: number;
  codebookSize: number;
  /** Codec frames per second of audio. */
  frameRate: number;
  /** true: every code is its own LM step (frameRate × codebooks tokens/s); false: one step predicts all codebooks (delay pattern / parallel heads). */
  flattened: boolean;
  dModel: number;
  layers: number;
  heads: number;
  kvHeads: number;
  ffnDim: number;
  /** Codec decoder / vocoder that turns codes into a waveform. */
  vocoderParams: number;
  bytes: number;
  ctx: number;
}

export interface TtsReport {
  lm: number;
  vocoder: number;
  total: number;
  tokensPerAudioSecond: number;
  flopsPerToken: number;
  kvBytesPerToken: number;
  weightsBytes: number;
  lmWeightsBytes: number;
}

/** Illustrative codec-LM designs: shapes typical of open TTS models, not a specific product's published config. */
export const TTS_PRESETS: { id: string; name: string; published: string; prov: Prov; cfg: TtsConfig }[] = [
  {
    id: 'codec-lm-1b',
    name: 'Codec LM · 1B backbone',
    published: 'illustrative',
    prov: 'estimate',
    cfg: { textVocab: 128256, codebooks: 7, codebookSize: 4096, frameRate: 12, flattened: true, dModel: 2048, layers: 16, heads: 32, kvHeads: 8, ffnDim: 8192, vocoderParams: 20e6, bytes: 2, ctx: 8192 },
  },
  {
    id: 'codec-lm-small',
    name: 'Codec LM · small, parallel codebooks',
    published: 'illustrative',
    prov: 'estimate',
    cfg: { textVocab: 32000, codebooks: 8, codebookSize: 1024, frameRate: 75, flattened: false, dModel: 1024, layers: 12, heads: 16, kvHeads: 4, ffnDim: 4096, vocoderParams: 15e6, bytes: 2, ctx: 4096 },
  },
];

export function analyzeTts(c: TtsConfig): TtsReport {
  const d = c.dModel;
  const headDim = d / c.heads;
  const kvDim = c.kvHeads * headDim;
  const audioVocab = c.codebooks * c.codebookSize;
  const embed = (c.textVocab + audioVocab) * d;
  const layer = 2 * d * d + 2 * d * kvDim + 3 * d * c.ffnDim + 2 * d; // GQA attention, SwiGLU, 2 RMSNorm
  const head = audioVocab * d; // one projection per codebook (flattened: one shared softmax over all codes)
  const lm = embed + c.layers * layer + d + head;
  const tokensPerAudioSecond = c.flattened ? c.frameRate * c.codebooks : c.frameRate;
  return {
    lm,
    vocoder: c.vocoderParams,
    total: lm + c.vocoderParams,
    tokensPerAudioSecond,
    flopsPerToken: 2 * (c.layers * layer + head) + 4 * c.layers * (c.ctx / 2) * d,
    kvBytesPerToken: 2 * c.layers * kvDim * c.bytes,
    weightsBytes: (lm + c.vocoderParams) * c.bytes,
    lmWeightsBytes: lm * c.bytes,
  };
}

// ---------------------------------------------------------------- validation

const pos = (v: number, label: string, out: string[]) => {
  if (!(Number.isFinite(v) && v > 0)) out.push(`${label} must be a positive number.`);
};

/** Human-readable problems with a design; empty when it can be analysed. */
export function validate(kind: 'llm', c: ArchConfig): string[];
export function validate(kind: 'asr', c: AsrConfig): string[];
export function validate(kind: 'tts', c: TtsConfig): string[];
export function validate(kind: 'llm' | 'asr' | 'tts', c: ArchConfig | AsrConfig | TtsConfig): string[] {
  const out: string[] = [];
  if (kind === 'llm') {
    const x = c as ArchConfig;
    for (const [k, label] of [['vocab', 'Vocabulary'], ['dModel', 'Model width'], ['layers', 'Layers'], ['heads', 'Query heads'], ['kvHeads', 'KV heads'], ['headDim', 'Head size'], ['ffnDim', 'FFN width'], ['ctx', 'Context']] as const) pos(x[k], label, out);
    if (x.kvHeads > 0 && x.heads % x.kvHeads !== 0) out.push('KV heads must divide the query heads evenly (each KV head serves a group of query heads).');
    if (x.ffnType === 'moe-swiglu' && x.topK > x.experts) out.push('Experts per token cannot exceed the number of experts.');
  } else if (kind === 'asr') {
    const x = c as AsrConfig;
    for (const [k, label] of [['melBins', 'Mel bins'], ['audioCtx', 'Audio positions'], ['dModel', 'Model width'], ['encLayers', 'Encoder layers'], ['heads', 'Heads'], ['ffnDim', 'FFN width'], ['vocab', 'Vocabulary'], ['textCtx', 'Text context']] as const) pos(x[k], label, out);
    if (x.decLayers < 0) out.push('Decoder layers cannot be negative (0 means a CTC head).');
    if (x.heads > 0 && x.dModel % x.heads !== 0) out.push('Heads must divide the model width evenly.');
  } else {
    const x = c as TtsConfig;
    for (const [k, label] of [['textVocab', 'Text vocabulary'], ['codebooks', 'Codebooks'], ['codebookSize', 'Codebook size'], ['frameRate', 'Frame rate'], ['dModel', 'Model width'], ['layers', 'Layers'], ['heads', 'Heads'], ['kvHeads', 'KV heads'], ['ffnDim', 'FFN width'], ['ctx', 'Context']] as const) pos(x[k], label, out);
    if (x.heads > 0 && x.dModel % x.heads !== 0) out.push('Heads must divide the model width evenly.');
    if (x.kvHeads > 0 && x.heads % x.kvHeads !== 0) out.push('KV heads must divide the heads evenly.');
  }
  return out;
}
