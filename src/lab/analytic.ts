// Exact architecture arithmetic for a decoder-only transformer.
export type NormType = 'layernorm' | 'rmsnorm' | 'none';
export type NormPlacement = 'pre' | 'post' | 'sandwich' | 'deepnorm';
export type FfnType = 'gelu' | 'swiglu' | 'moe-swiglu';
export type PosType = 'learned' | 'rope' | 'alibi' | 'sinusoidal';

export interface ArchConfig {
  vocab: number;
  dModel: number;
  layers: number;
  heads: number;
  kvHeads: number;
  headDim: number;
  ffnType: FfnType;
  ffnDim: number;
  experts: number;
  topK: number;
  norm: NormType;
  placement: NormPlacement;
  qkNorm: boolean;
  pos: PosType;
  ctx: number;
  tied: boolean;
  bias: boolean;
  bytes: number; // weight bytes (2 = bf16)
}

export const ARCH_PRESETS: { id: string; name: string; published: string; cfg: ArchConfig }[] = [
  {
    id: 'gpt2', name: 'GPT-2 small', published: '124M',
    cfg: { vocab: 50257, dModel: 768, layers: 12, heads: 12, kvHeads: 12, headDim: 64, ffnType: 'gelu', ffnDim: 3072, experts: 1, topK: 1, norm: 'layernorm', placement: 'pre', qkNorm: false, pos: 'learned', ctx: 1024, tied: true, bias: true, bytes: 2 },
  },
  {
    id: 'qwen05b', name: 'Qwen2.5 0.5B', published: '0.49B',
    cfg: { vocab: 151936, dModel: 896, layers: 24, heads: 14, kvHeads: 2, headDim: 64, ffnType: 'swiglu', ffnDim: 4864, experts: 1, topK: 1, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 32768, tied: true, bias: true, bytes: 2 },
  },
  {
    id: 'llama32-1b', name: 'Llama 3.2 1B', published: '1.24B',
    cfg: { vocab: 128256, dModel: 2048, layers: 16, heads: 32, kvHeads: 8, headDim: 64, ffnType: 'swiglu', ffnDim: 8192, experts: 1, topK: 1, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 131072, tied: true, bias: false, bytes: 2 },
  },
  {
    id: 'llama8b', name: 'Llama 3.1 8B', published: '8.03B',
    cfg: { vocab: 128256, dModel: 4096, layers: 32, heads: 32, kvHeads: 8, headDim: 128, ffnType: 'swiglu', ffnDim: 14336, experts: 1, topK: 1, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 131072, tied: false, bias: false, bytes: 2 },
  },
  {
    id: 'llama70b', name: 'Llama 3.1 70B', published: '70.6B',
    cfg: { vocab: 128256, dModel: 8192, layers: 80, heads: 64, kvHeads: 8, headDim: 128, ffnType: 'swiglu', ffnDim: 28672, experts: 1, topK: 1, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 131072, tied: false, bias: false, bytes: 2 },
  },
  {
    id: 'mixtral', name: 'Mixtral 8x7B', published: '46.7B total / 12.9B active',
    cfg: { vocab: 32000, dModel: 4096, layers: 32, heads: 32, kvHeads: 8, headDim: 128, ffnType: 'moe-swiglu', ffnDim: 14336, experts: 8, topK: 2, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 32768, tied: false, bias: false, bytes: 2 },
  },
  {
    id: 'qwen7b', name: 'Qwen2.5 7B', published: '7.62B',
    cfg: { vocab: 152064, dModel: 3584, layers: 28, heads: 28, kvHeads: 4, headDim: 128, ffnType: 'swiglu', ffnDim: 18944, experts: 1, topK: 1, norm: 'rmsnorm', placement: 'pre', qkNorm: false, pos: 'rope', ctx: 131072, tied: false, bias: true, bytes: 2 },
  },
];

export interface ArchReport {
  embed: number;
  attnPerLayer: number;
  ffnPerLayer: number; // total (all experts)
  ffnActivePerLayer: number;
  normPerLayer: number;
  total: number;
  active: number;
  nonEmbedActive: number;
  flopsPerToken: number;
  kvBytesPerToken: number;
  kvBytesAtCtx: number;
  weightsBytes: number;
  trainBytes: number;
  normFlopsPerToken: number;
  normsPerLayer: number;
}

export function analyze(c: ArchConfig): ArchReport {
  const d = c.dModel;
  const qDim = c.heads * c.headDim;
  const kvDim = c.kvHeads * c.headDim;
  const embed = c.vocab * d * (c.tied ? 1 : 2) + (c.pos === 'learned' ? c.ctx * d : 0);
  const attn = d * qDim + 2 * d * kvDim + qDim * d + (c.bias ? qDim + 2 * kvDim + d : 0) + (c.qkNorm ? 2 * c.headDim : 0);
  const oneFfn = c.ffnType === 'gelu' ? 2 * d * c.ffnDim + (c.bias ? c.ffnDim + d : 0) : 3 * d * c.ffnDim;
  const experts = c.ffnType === 'moe-swiglu' ? c.experts : 1;
  const router = c.ffnType === 'moe-swiglu' ? d * c.experts : 0;
  const ffn = oneFfn * experts + router;
  const ffnActive = oneFfn * (c.ffnType === 'moe-swiglu' ? c.topK : 1) + router;
  const normsPerLayer = c.norm === 'none' ? 0 : c.placement === 'sandwich' ? 4 : 2;
  const perNorm = c.norm === 'layernorm' ? 2 * d : c.norm === 'rmsnorm' ? d : 0;
  const normPerLayer = normsPerLayer * perNorm;
  const finalNorm = c.norm === 'none' || c.placement === 'post' || c.placement === 'deepnorm' ? 0 : perNorm;
  const perLayer = attn + ffn + normPerLayer;
  const total = embed + c.layers * perLayer + finalNorm;
  const active = embed + c.layers * (attn + ffnActive + normPerLayer) + finalNorm;
  const nonEmbedActive = c.layers * (attn + ffnActive + normPerLayer);
  // Kaplan et al.: forward FLOPs/token ≈ 2·N_nonembed + 2·n_layer·n_ctx·d_attn, plus the unembedding matmul
  const flopsPerToken = 2 * nonEmbedActive + 2 * c.layers * c.ctx * qDim + 2 * c.vocab * d;
  const kvBytesPerToken = 2 * c.layers * kvDim * c.bytes;
  const normFlops = c.norm === 'layernorm' ? 7 * d : c.norm === 'rmsnorm' ? 4 * d : 0; // LN: mean, var, sub, div, scale, shift; RMS: square-sum, div, scale
  return {
    embed,
    attnPerLayer: attn,
    ffnPerLayer: ffn,
    ffnActivePerLayer: ffnActive,
    normPerLayer,
    total,
    active,
    nonEmbedActive,
    flopsPerToken,
    kvBytesPerToken,
    kvBytesAtCtx: kvBytesPerToken * c.ctx,
    weightsBytes: total * c.bytes,
    trainBytes: total * 16, // bf16 weights+grads, fp32 master + Adam m,v (mixed precision)
    normFlopsPerToken: normFlops * (normsPerLayer * c.layers + 1),
    normsPerLayer,
  };
}
