// Analyse any model whose config is published: paste a Hugging Face `config.json`.
// Decoder-only LLMs (Llama, Mistral, Qwen, Mixtral, Gemma, Phi…) and Whisper-style ASR are modelled exactly;
// fields that change nothing in the arithmetic are listed as notes rather than silently dropped.
import type { ArchConfig } from './analytic';
import type { AsrConfig } from './speech';

export type Parsed = { kind: 'llm'; cfg: ArchConfig; name: string; notes: string[] } | { kind: 'asr'; cfg: AsrConfig; name: string; notes: string[] } | { error: string };

type J = Record<string, unknown>;
const n = (o: J, ...keys: string[]): number | undefined => {
  for (const k of keys) if (typeof o[k] === 'number' && Number.isFinite(o[k])) return o[k] as number;
  return undefined;
};
const bytesOf = (dtype: unknown) => (dtype === 'float32' ? 4 : dtype === 'int8' || dtype === 'float8_e4m3fn' ? 1 : 2);
const LEARNED_POS = new Set(['gpt2', 'gpt_neo', 'opt', 'gpt_bigcode']);
/** LayerNorm (not RMSNorm) families; learned-position models are LayerNorm too. */
const LAYERNORM = new Set([...LEARNED_POS, 'phi', 'gpt_neox', 'falcon', 'bloom', 'stablelm']);
const BIAS_BY_TYPE = new Set([...LEARNED_POS, 'qwen2', 'qwen2_moe', 'phi', 'gpt_neox', 'bloom']);
/** Families whose MLP is gated (SwiGLU / GeGLU) even when the config names no activation. */
const GATED_BY_TYPE = /^(llama|mistral|mixtral|qwen|phi3|gemma|olmo|deepseek|internlm|yi|cohere|granite|starcoder2)/;
const TIED_BY_DEFAULT = new Set([...LEARNED_POS, 'falcon']);

export function parseHfConfig(text: string): Parsed {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'That is not valid JSON. Paste the full contents of the model’s config.json.' };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'Expected a JSON object (the contents of config.json).' };
  let o = raw as J;
  const notes: string[] = [];
  const type = String(o.model_type ?? 'unknown');

  const speech = type === 'whisper' || n(o, 'num_mel_bins') !== undefined;
  if (!speech && (o.is_encoder_decoder === true || n(o, 'encoder_layers') !== undefined))
    return { error: `${type} is a text encoder-decoder model (like T5 or BART). Only decoder-only LLMs and Whisper-style speech models are supported so far.` };
  if (speech) {
    const d = n(o, 'd_model');
    const enc = n(o, 'encoder_layers');
    const heads = n(o, 'encoder_attention_heads');
    if (!d || !enc || !heads) return { error: 'Speech config is missing d_model, encoder_layers or encoder_attention_heads.' };
    return {
      kind: 'asr',
      name: String(o._name_or_path ?? type),
      notes,
      cfg: {
        melBins: n(o, 'num_mel_bins') ?? 80,
        audioCtx: n(o, 'max_source_positions') ?? 1500,
        dModel: d,
        encLayers: enc,
        decLayers: n(o, 'decoder_layers') ?? 0,
        heads,
        ffnDim: n(o, 'encoder_ffn_dim') ?? 4 * d,
        vocab: n(o, 'vocab_size') ?? 51865,
        textCtx: n(o, 'max_target_positions') ?? 448,
        bytes: bytesOf(o.torch_dtype ?? o.dtype),
      },
    };
  }

  if (n(o, 'hidden_size', 'n_embd', 'd_model') === undefined && typeof o.text_config === 'object' && o.text_config) {
    notes.push(`This is a ${type} model: analysing its language model (text_config). Vision / audio towers are not counted.`);
    o = { ...(o.text_config as J), torch_dtype: (o.text_config as J).torch_dtype ?? (o.text_config as J).dtype ?? o.torch_dtype ?? o.dtype };
  }
  const d = n(o, 'hidden_size', 'n_embd', 'd_model');
  const layers = n(o, 'num_hidden_layers', 'n_layer', 'num_layers');
  const heads = n(o, 'num_attention_heads', 'n_head');
  const vocab = n(o, 'vocab_size');
  const missing = [!d && 'hidden_size', !layers && 'num_hidden_layers', !heads && 'num_attention_heads', !vocab && 'vocab_size'].filter(Boolean);
  if (missing.length) return { error: `Can’t analyse this config: missing ${missing.join(', ')}. Decoder-only LLM and Whisper configs are supported.` };

  const kvHeads = n(o, 'num_key_value_heads', 'num_kv_heads') ?? (o.multi_query === true ? 1 : heads!);
  const headDim = n(o, 'head_dim') ?? Math.round(d! / heads!);
  const experts = n(o, 'num_local_experts', 'num_experts', 'n_routed_experts') ?? 1;
  const topK = n(o, 'num_experts_per_tok', 'moe_top_k') ?? 1;
  const ffnDim = (experts > 1 ? n(o, 'moe_intermediate_size') : undefined) ?? n(o, 'intermediate_size', 'n_inner', 'ffn_dim') ?? 4 * d!;
  // SwiGLU-style (gated) MLPs use SiLU; Gemma's is gated GELU. Plain GELU / ReLU MLPs (GPT-2, Pythia, Falcon, StarCoder) are not gated.
  const actRaw = o.hidden_act ?? o.hidden_activation ?? o.activation_function ?? o.activation;
  const learned = LEARNED_POS.has(type);
  const gated = !learned && (type.startsWith('gemma') || (actRaw === undefined ? GATED_BY_TYPE.test(type) : /silu|swish|swiglu/.test(String(actRaw))));
  if (n(o, 'n_shared_experts', 'shared_expert_intermediate_size')) notes.push('Shared experts are not modelled separately (counted as routed experts).');
  if (n(o, 'kv_lora_rank', 'q_lora_rank')) notes.push('Multi-head latent attention (kv_lora_rank) is modelled as standard GQA — KV cache will be overstated.');
  if (o.sliding_window && o.use_sliding_window !== false) notes.push(`Sliding-window attention (${o.sliding_window}) is not modelled: KV cache shown for full context.`);
  if (o.quantization_config) notes.push('Quantized checkpoint: weight bytes from torch_dtype, not the quantization scheme.');

  return {
    kind: 'llm',
    name: String(o._name_or_path ?? type),
    notes,
    cfg: {
      vocab: vocab!,
      dModel: d!,
      layers: layers!,
      heads: heads!,
      kvHeads,
      headDim,
      ffnType: experts > 1 ? 'moe-swiglu' : gated ? 'swiglu' : 'gelu',
      ffnDim,
      experts,
      topK: Math.min(topK, experts),
      norm: LAYERNORM.has(type) ? 'layernorm' : 'rmsnorm',
      placement: 'pre',
      qkNorm: type === 'qwen3' || type === 'olmo2',
      pos: learned ? 'learned' : 'rope',
      ctx: n(o, 'max_position_embeddings', 'n_positions', 'seq_length') ?? 4096,
      tied: o.tie_word_embeddings === true || (o.tie_word_embeddings === undefined && (TIED_BY_DEFAULT.has(type) || type.startsWith('gemma'))),
      bias: o.attention_bias === true || o.bias === true || BIAS_BY_TYPE.has(type),
      bytes: bytesOf(o.torch_dtype ?? o.dtype),
    },
  };
}
