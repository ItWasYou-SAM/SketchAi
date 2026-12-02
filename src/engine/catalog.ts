// Reference data. Every value carries a provenance tag so the UI can show users what to trust.
//   doc       = taken from official documentation / spec sheet
//   formula   = derived exactly from architecture math
//   benchmark = published measurement (paper or vendor report)
//   estimate  = informed default; editable, treat as an assumption

export type Provenance = 'doc' | 'formula' | 'benchmark' | 'estimate';

export interface Source {
  label: string;
  url?: string;
  kind: Provenance;
}

export const SRC = {
  anthropicPricing: {
    label: 'Anthropic pricing docs (Dec 2026)',
    url: 'https://platform.claude.com/docs/en/about-claude/pricing',
    kind: 'doc',
  },
  anthropicCaching: {
    label: 'Anthropic prompt caching docs',
    url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-caching',
    kind: 'doc',
  },
  vllm: {
    label: 'Kwon et al. 2023, vLLM / PagedAttention: 60–80% KV waste → <4%',
    url: 'https://arxiv.org/abs/2309.06180',
    kind: 'benchmark',
  },
  contextualRetrieval: {
    label: 'Anthropic Contextual Retrieval: top-20 failure 5.7% → 3.7% → 2.9% → 1.9%',
    url: 'https://www.anthropic.com/news/contextual-retrieval',
    kind: 'benchmark',
  },
  lostMiddle: {
    label: 'Liu et al. 2023, Lost in the Middle',
    url: 'https://arxiv.org/abs/2307.03172',
    kind: 'benchmark',
  },
  xiong: {
    label: 'Xiong et al. 2020, On Layer Normalization in the Transformer',
    url: 'https://arxiv.org/abs/2002.04745',
    kind: 'benchmark',
  },
  rmsnorm: {
    label: 'Zhang & Sennrich 2019, Root Mean Square Layer Normalization',
    url: 'https://arxiv.org/abs/1910.07467',
    kind: 'benchmark',
  },
  gqa: { label: 'Ainslie et al. 2023, GQA', url: 'https://arxiv.org/abs/2305.13245', kind: 'benchmark' },
  routeLLM: {
    label: 'RouteLLM (ICLR 2025): ~95% of frontier quality at a fraction of calls',
    url: 'https://arxiv.org/abs/2406.18665',
    kind: 'benchmark',
  },
  specDecoding: {
    label: 'Leviathan et al. 2023 / EAGLE-3: 2–3× decode speedup at low concurrency',
    url: 'https://arxiv.org/abs/2211.17192',
    kind: 'benchmark',
  },
  grayswan: {
    label: 'Gray Swan IPI benchmark (vendor-reported): Opus 5.5 1.0%, Haiku 5.5 7.1%',
    kind: 'benchmark',
  },
  aisdGuide: {
    label: 'ombharatiya/ai-system-design-guide',
    url: 'https://github.com/ombharatiya/ai-system-design-guide',
    kind: 'benchmark',
  },
  amitGuide: {
    label: 'amitshekhariitbhu/ai-system-design',
    url: 'https://github.com/amitshekhariitbhu/ai-system-design',
    kind: 'formula',
  },
  erlang: { label: 'Erlang-C queueing (M/M/c)', kind: 'formula' },
  roofline: { label: 'Roofline model: decode is memory-bandwidth bound', kind: 'formula' },
  estimate: { label: 'Informed estimate — editable assumption', kind: 'estimate' },
} satisfies Record<string, Source>;

// ---------------------------------------------------------------- GPUs
export interface Gpu {
  id: string;
  name: string;
  memGB: number;
  bwTBs: number; // HBM bandwidth
  tflops16: number; // dense BF16/FP16
  fp8: boolean;
  pricePerHr: number; // typical on-demand cloud price (estimate)
}

export const GPUS: Gpu[] = [
  { id: 'b200', name: 'NVIDIA B200 192GB', memGB: 192, bwTBs: 8.0, tflops16: 2250, fp8: true, pricePerHr: 5.5 },
  { id: 'h200', name: 'NVIDIA H200 141GB', memGB: 141, bwTBs: 4.8, tflops16: 989, fp8: true, pricePerHr: 3.8 },
  { id: 'h100', name: 'NVIDIA H100 SXM 80GB', memGB: 80, bwTBs: 3.35, tflops16: 989, fp8: true, pricePerHr: 3.0 },
  { id: 'a100', name: 'NVIDIA A100 SXM 80GB', memGB: 80, bwTBs: 2.04, tflops16: 312, fp8: false, pricePerHr: 1.8 },
  { id: 'l4', name: 'NVIDIA L4 24GB', memGB: 24, bwTBs: 0.3, tflops16: 121, fp8: true, pricePerHr: 0.8 },
  { id: 't4', name: 'NVIDIA T4 16GB', memGB: 16, bwTBs: 0.32, tflops16: 65, fp8: false, pricePerHr: 0.4 },
];

// ---------------------------------------------------------------- open-weight models (exact configs)
export interface OpenModel {
  id: string;
  name: string;
  paramsB: number;
  activeB: number; // = paramsB for dense
  layers: number;
  dModel: number;
  heads: number;
  kvHeads: number;
  headDim: number;
  ctx: number;
  /** MLA latent dims per layer (DeepSeek); replaces 2*kvHeads*headDim when set. */
  mlaDim?: number;
  capability: { easy: number; hard: number }; // illustrative quality index (estimate)
  injectionSusceptibility: number; // P(attack succeeds | reaches model) — estimate
}

export const OPEN_MODELS: OpenModel[] = [
  { id: 'llama31-8b', name: 'Llama 3.1 8B', paramsB: 8.03, activeB: 8.03, layers: 32, dModel: 4096, heads: 32, kvHeads: 8, headDim: 128, ctx: 131072, capability: { easy: 0.86, hard: 0.42 }, injectionSusceptibility: 0.4 },
  { id: 'qwen25-7b', name: 'Qwen2.5 7B', paramsB: 7.62, activeB: 7.62, layers: 28, dModel: 3584, heads: 28, kvHeads: 4, headDim: 128, ctx: 131072, capability: { easy: 0.87, hard: 0.45 }, injectionSusceptibility: 0.4 },
  { id: 'mistral-7b', name: 'Mistral 7B v0.3', paramsB: 7.25, activeB: 7.25, layers: 32, dModel: 4096, heads: 32, kvHeads: 8, headDim: 128, ctx: 32768, capability: { easy: 0.82, hard: 0.36 }, injectionSusceptibility: 0.45 },
  { id: 'mixtral-8x7b', name: 'Mixtral 8x7B (MoE)', paramsB: 46.7, activeB: 12.9, layers: 32, dModel: 4096, heads: 32, kvHeads: 8, headDim: 128, ctx: 32768, capability: { easy: 0.9, hard: 0.5 }, injectionSusceptibility: 0.38 },
  { id: 'llama31-70b', name: 'Llama 3.1 70B', paramsB: 70.6, activeB: 70.6, layers: 80, dModel: 8192, heads: 64, kvHeads: 8, headDim: 128, ctx: 131072, capability: { easy: 0.95, hard: 0.66 }, injectionSusceptibility: 0.28 },
  { id: 'qwen25-72b', name: 'Qwen2.5 72B', paramsB: 72.7, activeB: 72.7, layers: 80, dModel: 8192, heads: 64, kvHeads: 8, headDim: 128, ctx: 131072, capability: { easy: 0.95, hard: 0.68 }, injectionSusceptibility: 0.28 },
  { id: 'llama31-405b', name: 'Llama 3.1 405B', paramsB: 405, activeB: 405, layers: 126, dModel: 16384, heads: 128, kvHeads: 8, headDim: 128, ctx: 131072, capability: { easy: 0.97, hard: 0.75 }, injectionSusceptibility: 0.22 },
  { id: 'deepseek-v3', name: 'DeepSeek-V3 (MoE, MLA)', paramsB: 671, activeB: 37, layers: 61, dModel: 7168, heads: 128, kvHeads: 128, headDim: 128, ctx: 131072, mlaDim: 576, capability: { easy: 0.97, hard: 0.78 }, injectionSusceptibility: 0.22 },
];

export type Precision = 'fp16' | 'fp8' | 'int4';
export const PRECISION: Record<Precision, { bytes: number; kvBytes: number; qualityDelta: number; label: string }> = {
  fp16: { bytes: 2, kvBytes: 2, qualityDelta: 0, label: 'BF16/FP16' },
  fp8: { bytes: 1, kvBytes: 1, qualityDelta: -0.005, label: 'FP8 (W8A8, FP8 KV)' },
  int4: { bytes: 0.5, kvBytes: 2, qualityDelta: -0.02, label: 'INT4 weight-only (AWQ/GPTQ)' },
};

export function kvBytesPerToken(m: OpenModel, kvBytes: number): number {
  if (m.mlaDim) return m.layers * m.mlaDim * kvBytes;
  return 2 * m.layers * m.kvHeads * m.headDim * kvBytes;
}

// ---------------------------------------------------------------- hosted API models
export interface ApiModel {
  id: string;
  name: string;
  inPrice: number; // $/MTok
  outPrice: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  ctx: number;
  /** Latency profile — estimates; providers do not publish these. */
  ttftBaseMs: number;
  prefillTokPerS: number;
  outTokPerS: number;
  fastMode?: { inPrice: number; outPrice: number; speedup: number };
  longContext?: { thresholdTokens: number; inPrice: number; outPrice: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number };
  /** Minimum cacheable prefix (doc for Haiku 5.5 = 512; others assumed 1024). */
  minCacheTokens?: number;
  capability: { easy: number; hard: number };
  injectionSusceptibility: number;
}

export const API_MODELS: ApiModel[] = [
  {
    id: 'claude-fable-5-2', name: 'Claude Fable 5.2', inPrice: 8, outPrice: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2, ctx: 1_000_000,
    ttftBaseMs: 1400, prefillTokPerS: 9000, outTokPerS: 45, fastMode: { inPrice: 16, outPrice: 80, speedup: 2.5 },
    capability: { easy: 0.995, hard: 0.95 }, injectionSusceptibility: 0.01,
  },
  {
    id: 'claude-opus-5-5', name: 'Claude Opus 5.5', inPrice: 4, outPrice: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, ctx: 1_000_000,
    ttftBaseMs: 1100, prefillTokPerS: 11000, outTokPerS: 55, fastMode: { inPrice: 8, outPrice: 40, speedup: 2.5 },
    capability: { easy: 0.99, hard: 0.92 }, injectionSusceptibility: 0.01,
  },
  {
    id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', inPrice: 2, outPrice: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, ctx: 1_000_000,
    ttftBaseMs: 750, prefillTokPerS: 16000, outTokPerS: 75,
    capability: { easy: 0.985, hard: 0.87 }, injectionSusceptibility: 0.03,
  },
  {
    id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', inPrice: 0.1, outPrice: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, ctx: 1_000_000, minCacheTokens: 512,
    ttftBaseMs: 400, prefillTokPerS: 30000, outTokPerS: 150,
    longContext: { thresholdTokens: 100_000, inPrice: 0.5, outPrice: 2.5, cacheRead: 0.05, cacheWrite5m: 0.625, cacheWrite1h: 1 },
    capability: { easy: 0.96, hard: 0.74 }, injectionSusceptibility: 0.071,
  },
];

// DeepSeek V4.1 Flash — prices from https://api-docs.deepseek.com/quick_start/pricing (peak rates;
// off-peak is half), 1M context from the official model card. Cache writes bill as cache-miss input.
// Latency and capability are estimates.
API_MODELS.push({
  id: 'deepseek-v4-1-flash', name: 'DeepSeek V4.1 Flash', inPrice: 0.3, outPrice: 1.2, cacheWrite5m: 0.3, cacheWrite1h: 0.3, cacheRead: 0.006, ctx: 1_048_576, minCacheTokens: 64,
  ttftBaseMs: 900, prefillTokPerS: 20000, outTokPerS: 60,
  capability: { easy: 0.975, hard: 0.84 }, injectionSusceptibility: 0.06,
});

export const ALL_MODEL_CAPS = {
  ...Object.fromEntries(API_MODELS.map((m) => [m.id, m.capability])),
  ...Object.fromEntries(OPEN_MODELS.map((m) => [m.id, m.capability])),
};
