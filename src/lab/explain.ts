// Why each LLM architecture choice matters, measured on the design itself.
// Pure: every number comes from analyze() on the current config and one alternative.
import { analyze, type ArchConfig } from './analytic';

export type MeasureUnit = 'bytes' | 'params' | 'flops' | 'count';

export interface ChoiceNote {
  id: string;
  /** What is being chosen, e.g. "Attention". */
  topic: string;
  /** The current choice, e.g. "GQA · 8 KV heads". */
  choice: string;
  why: string;
  tradeoff: string;
  /** This design vs one alternative, both from analyze(). */
  measure?: { what: string; unit: MeasureUnit; mine: number; alt: number; altLabel: string };
  /** The alternative as a config patch, so the UI can try it. */
  alt?: { label: string; patch: Partial<ArchConfig> };
}

const gqaKv = (c: ArchConfig) => Math.max(1, Math.round(c.heads / 8));

export function explainChoices(c: ArchConfig): ChoiceNote[] {
  const r = analyze(c);
  const with_ = (patch: Partial<ArchConfig>) => analyze({ ...c, ...patch });
  const notes: ChoiceNote[] = [];

  // ---- attention sharing
  {
    const kind = c.kvHeads === c.heads ? 'mha' : c.kvHeads === 1 ? 'mqa' : 'gqa';
    const altPatch: Partial<ArchConfig> = kind === 'mha' ? { kvHeads: gqaKv(c) } : { kvHeads: c.heads };
    const altLabel = kind === 'mha' ? `GQA (${gqaKv(c)} KV heads)` : `MHA (${c.heads} KV heads)`;
    notes.push({
      id: 'attention',
      topic: 'Attention',
      choice: kind === 'mha' ? `MHA · ${c.heads} KV heads` : kind === 'mqa' ? 'MQA · 1 KV head' : `GQA · ${c.heads}q / ${c.kvHeads}kv`,
      why:
        kind === 'mha'
          ? 'Every query head keeps its own keys and values: the most expressive option, and the biggest KV cache.'
          : 'Groups of query heads share one set of keys and values. The KV cache, which every generated token re-reads, shrinks by the group size (Ainslie et al. 2023).',
      tradeoff:
        kind === 'mqa'
          ? 'One shared K/V is the smallest cache but can cost quality; GQA is the usual middle ground.'
          : kind === 'gqa'
            ? 'Quality stays close to MHA. Decoding gets faster and more requests fit per GPU.'
            : 'Long contexts and many concurrent users get expensive: the cache grows with heads × layers × tokens.',
      measure: { what: `KV cache, one ${c.ctx.toLocaleString('en-US')}-token sequence`, unit: 'bytes', mine: r.kvBytesAtCtx, alt: with_(altPatch).kvBytesAtCtx, altLabel },
      alt: { label: altLabel, patch: altPatch },
    });
  }

  // ---- feed-forward
  {
    if (c.ffnType === 'moe-swiglu') {
      notes.push({
        id: 'ffn',
        topic: 'Feed-forward',
        choice: `MoE · top-${c.topK} of ${c.experts}`,
        why: 'A router sends each token to a few expert FFNs. Knowledge scales with all experts; compute per token only with the active ones (Shazeer et al. 2017, Mixtral).',
        tradeoff: 'You pay GPU memory for every expert but FLOPs and bandwidth only for the active ones. Routing adds load-balancing work in training.',
        measure: { what: 'Parameters used per token', unit: 'params', mine: r.active, alt: r.total, altLabel: 'all parameters (stored)' },
        alt: { label: 'Dense SwiGLU', patch: { ffnType: 'swiglu' } },
      });
    } else {
      const swiglu = c.ffnType === 'swiglu';
      const altPatch: Partial<ArchConfig> = { ffnType: swiglu ? 'gelu' : 'swiglu' };
      notes.push({
        id: 'ffn',
        topic: 'Feed-forward',
        choice: swiglu ? `SwiGLU · hidden ${c.ffnDim.toLocaleString('en-US')}` : `GELU MLP · hidden ${c.ffnDim.toLocaleString('en-US')}`,
        why: swiglu
          ? 'A gated MLP: one projection decides how much of another passes through. Better quality per FLOP than a plain MLP (Shazeer 2020); used by Llama, Qwen, Mistral.'
          : 'The classic two-matrix MLP with a GELU in between (GPT-2, BERT). Simple and well understood.',
        tradeoff: swiglu ? 'Three matrices instead of two, so the hidden size is usually cut to about 8/3 × d_model to keep the parameter count level.' : 'Gated variants usually train to a lower loss for the same compute.',
        measure: { what: 'FFN parameters, all layers', unit: 'params', mine: r.ffnPerLayer * c.layers, alt: with_(altPatch).ffnPerLayer * c.layers, altLabel: swiglu ? 'GELU MLP, same hidden' : 'SwiGLU, same hidden' },
        alt: { label: swiglu ? 'GELU MLP' : 'SwiGLU', patch: altPatch },
      });
    }
  }

  // ---- normalization type
  {
    const altPatch: Partial<ArchConfig> = { norm: c.norm === 'layernorm' ? 'rmsnorm' : 'layernorm' };
    notes.push({
      id: 'norm',
      topic: 'Normalization',
      choice: c.norm === 'rmsnorm' ? 'RMSNorm' : c.norm === 'layernorm' ? 'LayerNorm' : 'None',
      why:
        c.norm === 'none'
          ? 'Nothing rescales the residual stream, so it can grow with every block. Deep networks without normalization need special initialisation to train at all.'
          : c.norm === 'rmsnorm'
            ? 'Divides by the root-mean-square only: no mean subtraction, no bias. Same stability as LayerNorm in practice, with fewer reductions (Zhang & Sennrich 2019).'
            : 'Centres and rescales each token vector, then applies a learned scale and shift (Ba et al. 2016).',
      tradeoff: 'A tiny share of parameters and FLOPs, but it decides whether training is stable. Run it in the Train tab to watch.',
      measure: { what: 'Norm FLOPs per token', unit: 'flops', mine: r.normFlopsPerToken, alt: with_(altPatch).normFlopsPerToken, altLabel: c.norm === 'layernorm' ? 'RMSNorm' : 'LayerNorm' },
      alt: { label: c.norm === 'layernorm' ? 'RMSNorm' : 'LayerNorm', patch: altPatch },
    });
  }

  // ---- norm placement
  if (c.norm !== 'none') {
    const why: Record<ArchConfig['placement'], string> = {
      pre: 'Normalizes the input of each sublayer and leaves the residual path untouched, so gradients have a clean identity route back to the input. The default since GPT-2.',
      post: 'Normalizes after adding the sublayer output (the original Transformer). The norm sits on the residual path, which makes deep stacks need learning-rate warm-up (Xiong et al. 2020).',
      sandwich: 'Normalizes both the input and the output of each sublayer. Extra insurance against activation blow-ups at the cost of more norms.',
      deepnorm: 'Post-norm with the residual scaled up by α and the init scaled down by β, which lets post-norm train at hundreds of layers (Wang et al. 2022).',
    };
    notes.push({
      id: 'placement',
      topic: 'Norm placement',
      choice: { pre: 'Pre-norm', post: 'Post-norm', sandwich: 'Sandwich', deepnorm: 'DeepNorm' }[c.placement],
      why: why[c.placement],
      tradeoff: c.placement === 'pre' ? 'Very stable, though the final layers can contribute less as the stream grows.' : 'Compare it against pre-norm at depth in the Train tab.',
      measure: { what: 'Norm layers in the whole model', unit: 'count', mine: r.normsPerLayer * c.layers, alt: with_({ placement: c.placement === 'pre' ? 'sandwich' : 'pre' }).normsPerLayer * c.layers, altLabel: c.placement === 'pre' ? 'Sandwich' : 'Pre-norm' },
      alt: c.placement === 'pre' ? undefined : { label: 'Pre-norm', patch: { placement: 'pre' } },
    });
  }

  // ---- positions
  {
    const learned = c.pos === 'learned';
    const altPatch: Partial<ArchConfig> = { pos: learned ? 'rope' : 'learned' };
    const why: Record<ArchConfig['pos'], string> = {
      rope: 'Rotates queries and keys by an angle that depends on position, so attention scores depend on relative distance. No parameters; context can be stretched later by rescaling the angles.',
      alibi: 'Adds a penalty to attention scores that grows with distance. No parameters, and it extrapolates to longer inputs than it was trained on (Press et al. 2022).',
      learned: 'A trained vector per position, added to the token embedding (GPT-2). The model cannot read positions past the table.',
      sinusoidal: 'Fixed sine waves per position, added to the embedding (original Transformer). No parameters, weak at extrapolating.',
    };
    notes.push({
      id: 'pos',
      topic: 'Positions',
      choice: { rope: 'RoPE', alibi: 'ALiBi', learned: 'Learned absolute', sinusoidal: 'Sinusoidal' }[c.pos],
      why: why[c.pos],
      tradeoff: learned ? `Costs context × d_model parameters and hard-caps the context at ${c.ctx.toLocaleString('en-US')}.` : 'Relative schemes are why long-context models can be extended after training.',
      measure: { what: 'Embedding parameters', unit: 'params', mine: r.embed, alt: with_(altPatch).embed, altLabel: learned ? 'RoPE' : 'learned table' },
      alt: { label: learned ? 'RoPE' : 'Learned', patch: altPatch },
    });
  }

  // ---- context length
  {
    const attnFlops = 2 * c.layers * c.ctx * c.heads * c.headDim;
    const half = Math.max(16, Math.round(c.ctx / 2));
    notes.push({
      id: 'ctx',
      topic: 'Context',
      choice: `${c.ctx.toLocaleString('en-US')} tokens`,
      why: 'How many earlier tokens attention can look back at. Weights do not grow with it, but the KV cache and the attention part of the work grow linearly per token.',
      tradeoff: `At full context, attention is ${((attnFlops / r.flopsPerToken) * 100).toFixed(0)}% of the FLOPs for each new token.`,
      measure: { what: 'KV cache, one full sequence', unit: 'bytes', mine: r.kvBytesAtCtx, alt: with_({ ctx: half }).kvBytesAtCtx, altLabel: `${half.toLocaleString('en-US')} tokens` },
      alt: { label: `${half.toLocaleString('en-US')} tokens`, patch: { ctx: half } },
    });
  }

  // ---- precision
  {
    const name = (b: number) => (b === 4 ? 'FP32' : b === 2 ? 'BF16' : b === 1 ? 'FP8' : 'INT4');
    const altBytes = c.bytes === 2 ? 0.5 : 2;
    notes.push({
      id: 'bytes',
      topic: 'Weight precision',
      choice: name(c.bytes),
      why: 'Bytes per stored weight. Decoding re-reads every weight per token, so smaller weights mean proportionally less memory traffic and faster tokens.',
      tradeoff: c.bytes >= 2 ? 'BF16 is the lossless default for inference. 8- and 4-bit quantization trade a little quality for ~2–4× less memory.' : 'Quantized weights lose some accuracy, more so at 4 bits and on small models.',
      measure: { what: 'Weight memory', unit: 'bytes', mine: r.weightsBytes, alt: with_({ bytes: altBytes }).weightsBytes, altLabel: name(altBytes) },
      alt: { label: name(altBytes), patch: { bytes: altBytes } },
    });
  }

  // ---- tied embeddings
  {
    const altPatch: Partial<ArchConfig> = { tied: !c.tied };
    notes.push({
      id: 'tied',
      topic: 'Embeddings',
      choice: c.tied ? 'Tied' : 'Separate LM head',
      why: c.tied ? 'The input embedding table is reused as the output layer. Saves vocab × d_model parameters, which matters most for small models.' : 'The output layer has its own weights. Common in large models, where the table is a small share of the total.',
      tradeoff: 'Tying couples what a token means on the way in and on the way out; untied gives the output layer more freedom.',
      measure: { what: 'Embedding parameters', unit: 'params', mine: r.embed, alt: with_(altPatch).embed, altLabel: c.tied ? 'untied' : 'tied' },
      alt: { label: c.tied ? 'Untie' : 'Tie', patch: altPatch },
    });
  }

  // ---- QK-norm
  notes.push({
    id: 'qknorm',
    topic: 'QK-norm',
    choice: c.qkNorm ? 'On' : 'Off',
    why: 'Normalizes queries and keys before the dot product, which keeps attention logits from growing until softmax saturates (Dehghani et al. 2023; OLMo 2, Qwen3).',
    tradeoff: c.qkNorm ? 'Costs almost nothing and removes a common source of loss spikes at scale.' : 'Usually fine at small scale; large runs often add it after seeing loss spikes.',
    alt: { label: c.qkNorm ? 'Turn off' : 'Turn on', patch: { qkNorm: !c.qkNorm } },
  });

  return notes;
}

/** Keys whose values differ between two configs of the same kind. */
export function configDiff<T extends object>(base: T, cur: T): { key: keyof T; from: T[keyof T]; to: T[keyof T] }[] {
  return (Object.keys(cur) as (keyof T)[]).filter((k) => base[k] !== cur[k]).map((k) => ({ key: k, from: base[k], to: cur[k] }));
}

/** Change from a baseline value as a short label and a direction. lowerIsBetter = null → neutral. */
export function delta(cur: number, base: number, lowerIsBetter: boolean | null): { text: string; tone: 'better' | 'worse' | 'same' | 'neutral' } {
  if (!Number.isFinite(cur) || !Number.isFinite(base)) return { text: 'not comparable', tone: 'neutral' };
  if (base === 0) return cur === 0 ? { text: 'same', tone: 'same' } : { text: 'new', tone: 'neutral' };
  const r = cur / base;
  if (Math.abs(r - 1) < 5e-4) return { text: 'same', tone: 'same' };
  const pct = Math.abs((r - 1) * 100);
  const text = r >= 2 ? `${r.toFixed(1)}×` : r <= 0.5 ? `${(1 / r).toFixed(1)}× less` : `${r > 1 ? '+' : '−'}${pct.toFixed(pct < 1 ? 1 : 0)}%`;
  const tone = lowerIsBetter === null ? 'neutral' : r < 1 === lowerIsBetter ? 'better' : 'worse';
  return { text, tone };
}
