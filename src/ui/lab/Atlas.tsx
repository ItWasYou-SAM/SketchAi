'use client';
import { ARCH_PRESETS } from '../../lab/analytic';
import { ASR_PRESETS, TTS_PRESETS } from '../../lab/speech';
import type { Design } from './fmt';
import { Flow, type FlowStep } from './shared';

interface Family {
  id: string;
  title: string;
  tag: string;
  steps: FlowStep[];
  how: string[];
  cost: string;
  examples: string;
  open: Design;
}

const llm = (id: string) => ARCH_PRESETS.find((p) => p.id === id)!;
const asr = (id: string) => ASR_PRESETS.find((p) => p.id === id)!;

const FAMILIES: Family[] = [
  {
    id: 'dense',
    title: 'Language model (dense transformer)',
    tag: 'LLM',
    steps: [
      { label: 'Text → tokens', sub: 'tokenizer (BPE)', kind: 'io' },
      { label: 'Token embeddings', sub: 'vocab × d_model', kind: 'ffn' },
      { label: 'Self-attention', sub: 'each token looks back at all earlier ones', kind: 'attn', times: '× L' },
      { label: 'Feed-forward (SwiGLU)', sub: 'per-token MLP, most of the weights', kind: 'ffn', times: '× L' },
      { label: 'Final norm → LM head', sub: 'scores for every vocab entry', kind: 'norm' },
      { label: 'Sample next token, repeat', kind: 'io' },
    ],
    how: [
      'Generation is a loop: the whole network runs once per output token.',
      'Attention keeps a KV cache of every earlier token, so each step only computes the newest one.',
      'Reading the prompt (prefill) is one big parallel pass; writing the answer is one token at a time.',
    ],
    cost: 'Prefill is limited by compute (≈ 2 × parameters FLOPs per token). Decoding is limited by memory bandwidth: every token re-reads all the weights.',
    examples: 'Llama 3.1, Qwen2.5, Mistral, GPT-2',
    open: { kind: 'llm', cfg: llm('llama8b').cfg, source: 'Llama 3.1 8B' },
  },
  {
    id: 'moe',
    title: 'Mixture-of-experts language model',
    tag: 'LLM · MoE',
    steps: [
      { label: 'Tokens → embeddings', kind: 'io' },
      { label: 'Self-attention', kind: 'attn', times: '× L' },
      { label: 'Router', sub: 'scores the experts for this token', kind: 'norm', times: '× L' },
      { label: 'Top-k of N experts', sub: 'only k FFNs run per token', kind: 'ffn', times: '× L' },
      { label: 'LM head → next token', kind: 'io' },
    ],
    how: ['Many feed-forward “experts” per layer; a small router picks k of them for each token.', 'Knowledge scales with total parameters; compute per token scales only with the active ones.'],
    cost: 'You pay memory for all experts but bandwidth and FLOPs only for the active ones, so it decodes like a much smaller dense model.',
    examples: 'Mixtral 8x7B, DeepSeek-V3, Qwen MoE',
    open: { kind: 'llm', cfg: llm('mixtral').cfg, source: 'Mixtral 8x7B' },
  },
  {
    id: 'system',
    title: 'System 1 vs System 2 models',
    tag: 'Fast vs reasoning',
    steps: [
      { label: 'Prompt', kind: 'io' },
      { label: 'System 1: answer straight away', sub: 'small / fast model, no hidden steps', kind: 'ffn' },
      { label: 'System 2: think first', sub: 'hundreds–thousands of hidden reasoning tokens', kind: 'think' },
      { label: 'Answer tokens', kind: 'io' },
    ],
    how: [
      'Same transformer architecture. A System 2 (reasoning) model is trained, often with reinforcement learning, to write out reasoning before it answers.',
      'System 1 models answer immediately: ideal for routing, extraction, autocomplete and voice, where latency matters most.',
      'Many products route: a fast System 1 model for easy requests, a System 2 model for hard ones.',
    ],
    cost: 'Thinking tokens are decoded like any other token, so time to answer grows linearly with the thinking budget. Time to first token stays the same.',
    examples: 'System 1: Llama 3.2 1B, Qwen2.5 0.5B, Claude Haiku. System 2: reasoning modes with a thinking budget.',
    open: { kind: 'llm', cfg: llm('llama32-1b').cfg, source: 'Llama 3.2 1B' },
  },
  {
    id: 'asr',
    title: 'Speech → text (ASR, also called STT)',
    tag: 'Encoder-decoder',
    steps: [
      { label: 'Audio (16 kHz)', sub: 'chunked into 30 s windows', kind: 'io' },
      { label: 'Log-mel spectrogram', sub: '80–128 bins, 10 ms hop → 3000 frames', kind: 'audio' },
      { label: 'Conv stem', sub: 'stride 2 → 1500 positions', kind: 'norm' },
      { label: 'Encoder (bidirectional)', sub: 'sees the whole window at once', kind: 'attn', times: '× L' },
      { label: 'Decoder + cross-attention', sub: 'writes text tokens, attends to the audio', kind: 'ffn', times: '× L' },
      { label: 'Text', kind: 'io' },
    ],
    how: ['The encoder turns sound into a sequence of vectors in one parallel pass.', 'The decoder is a small language model that writes the transcript one token at a time, looking at the audio through cross-attention.'],
    cost: 'Encoding is compute-bound and fixed per 30 s window; decoding is bandwidth-bound per text token. Fewer decoder layers (large-v3-turbo) cut latency sharply.',
    examples: 'Whisper tiny → large-v3, large-v3-turbo',
    open: { kind: 'asr', cfg: asr('whisper-large-v3-turbo').cfg, source: 'Whisper large-v3-turbo' },
  },
  {
    id: 'ctc',
    title: 'Speech → text with a CTC head',
    tag: 'Encoder-only',
    steps: [
      { label: 'Audio → features', kind: 'io' },
      { label: 'Encoder', sub: 'one vector per audio frame', kind: 'attn', times: '× L' },
      { label: 'CTC head', sub: 'a letter / sub-word or “blank” per frame', kind: 'ffn' },
      { label: 'Collapse repeats & blanks', sub: 'h h _ e l l _ o → hello', kind: 'norm' },
      { label: 'Text', kind: 'io' },
    ],
    how: ['No autoregressive decoder: every frame is labelled in parallel, then repeats and blanks are collapsed.', 'Great for streaming and low latency; weaker at punctuation and long-range context than encoder-decoder models.'],
    cost: 'One parallel pass — no per-token loop — so latency is almost independent of how much was said.',
    examples: 'wav2vec 2.0, Conformer-CTC, Parakeet-style models',
    open: { kind: 'asr', cfg: { ...asr('whisper-small').cfg, decLayers: 0, vocab: 1024 }, source: 'CTC encoder (illustrative)' },
  },
  {
    id: 'tts',
    title: 'Text → speech (codec language model + vocoder)',
    tag: 'TTS',
    steps: [
      { label: 'Text → tokens', kind: 'io' },
      { label: 'Language model over audio codes', sub: 'predicts codec tokens, frame by frame', kind: 'attn', times: '× L' },
      { label: 'Codebooks per frame', sub: 'flattened, or predicted in parallel', kind: 'norm' },
      { label: 'Codec decoder / vocoder', sub: 'codes → waveform', kind: 'audio' },
      { label: 'Audio (streams as it is made)', kind: 'io' },
    ],
    how: [
      'A neural audio codec compresses speech into a few discrete codes per frame (e.g. 12–75 frames/s, several codebooks).',
      'A decoder-only transformer generates those codes like text tokens; the vocoder turns them back into sound.',
    ],
    cost: 'Real-time needs tokens/s ≥ frame rate × codebooks (if flattened). Predicting codebooks in parallel divides the steps needed per second of audio.',
    examples: 'Codec-LM TTS such as VALL-E-style and Llama-backbone voice models',
    open: { kind: 'tts', cfg: TTS_PRESETS[0].cfg, source: TTS_PRESETS[0].name },
  },
];

export function Atlas({ open }: { open: (d: Design) => void }) {
  return (
    <div className="atlas">
      <p className="lede">
        Six families cover most models you will deploy. Each card shows the data path and what makes it fast or slow. Open any of them in the designer to change the shape and see the numbers move.
      </p>
      <div className="atlas-grid">
        {FAMILIES.map((f) => (
          <article key={f.id} className="panel atlas-card" aria-labelledby={`fam-${f.id}`}>
            <header>
              <span className="sp-badge">{f.tag}</span>
              <h2 id={`fam-${f.id}`}>{f.title}</h2>
            </header>
            <Flow steps={f.steps} title={f.title} />
            <h3>How it works</h3>
            <ul>
              {f.how.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
            <h3>What decides speed and cost</h3>
            <p>{f.cost}</p>
            <p className="muted small">Examples: {f.examples}</p>
            <button className="btn btn-primary" onClick={() => open(f.open)}>
              Open {f.open.source} in the designer →
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
