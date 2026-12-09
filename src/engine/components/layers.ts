// The full architecture catalog, organised Layer → Family → Variant.
//
// Every part declares an *effect* on the simulated request (latency, cost, tokens, error rates,
// retrieval misses by question type, safety recall, step reliability, isolation…). Effects are
// labelled by provenance; most are informed estimates and say so. Operational and governance parts
// that do not change a single request are *sidecars*: they sit beside the system and count toward
// Production Readiness instead of pretending to move per-request metrics.
import { SRC, type Source } from '../catalog';
import type { Category, ComponentDef, NodeInstance, ParamDef, Params, RequestKind, RunCtx, SimRequest } from '../types';
import { bump, num, spend, str } from '../util';
import { ragOf, type RagState } from './primitives';

type QKind = SimRequest['qkind'];
export interface Fx {
  ms?: number; // latency added (log-normal around this)
  cv?: number;
  usd?: number; // $ per request
  tok?: number; // extra input tokens on every model call (templates, examples, schemas, rules)
  addOut?: number; // extra output tokens (reasoning, verbose formats)
  outMul?: number;
  histMul?: number; // multiply conversation history tokens
  promptMul?: number; // multiply all prompt-side tokens (tokenizers, compression)
  err?: number; // multiply answer error rate
  errHard?: number;
  errKnow?: number;
  extraCalls?: number; // extra model calls (judges, planners, reviewers)
  rag?: { chunk?: number; embed?: number; ann?: number; kinds?: Partial<Record<QKind, number>>; usage?: number; tokMul?: number; acl?: boolean; tenantMix?: boolean; kMul?: number };
  guard?: { target: RequestKind; recall: number; fpr: number; action: 'block' | 'redact' }[];
  pStep?: number; // agent step reliability multiplier
  retries?: number; // extra retries per agent step
  riskMul?: number; // prompt-injection exposure multiplier
  isolation?: number; // set sandbox containment
  toolTokMul?: number; // tool result size multiplier
  schemaMul?: number; // tool-definition tokens multiplier
  toolMs?: number; // per-step tool latency added
  errRate?: number; // transient errors injected (retryable)
  price?: number; // API price multiplier
  keys?: number; // provider key pools (rate limits ×)
  dlp?: number; // chance to catch leaked PII on output
  buffered?: boolean; // response is not streamed
  ctxRestore?: number; // chance to recover lost conversation context
}

interface Spec {
  type: string;
  name: string;
  layer: Category;
  family: string;
  blurb: string;
  how: string;
  src?: Source[];
  fx?: Fx;
  when?: (req: SimRequest) => boolean;
  custom?: (req: SimRequest, node: NodeInstance, ctx: RunCtx) => void;
  ready?: string[];
  sidecar?: boolean;
  fails?: string[];
  params?: ParamDef[];
  defaults?: Params;
  sub?: (p: Params) => string;
}

const lat = (base: number, ctx: RunCtx, cv = 0.3) => base * Math.max(0.3, ctx.rng.lognormal(1, cv));

function applyFx(req: SimRequest, node: NodeInstance, ctx: RunCtx, fx: Fx): 'ok' | { block: boolean; fp: boolean } | { error: string } {
  if (fx.errRate && ctx.rng.chance(fx.errRate)) return { error: `${node.id} transient error` };
  let usd = fx.usd ?? 0;
  if (fx.tok) req.extraInputTokens += fx.tok;
  if (fx.addOut) {
    req.outputTokens += fx.addOut;
  }
  if (fx.outMul) req.outputTokens = Math.round(req.outputTokens * fx.outMul);
  if (fx.histMul) req.historyTokens = Math.round(req.historyTokens * fx.histMul);
  if (fx.promptMul) {
    req.promptTokens = Math.round(req.promptTokens * fx.promptMul);
    req.systemTokens = Math.round(req.systemTokens * fx.promptMul);
    req.historyTokens = Math.round(req.historyTokens * fx.promptMul);
  }
  if (fx.err) req.errMul *= fx.err;
  if (fx.errHard) req.errMulHard *= fx.errHard;
  if (fx.errKnow) req.errMulKnow *= fx.errKnow;
  if (fx.extraCalls) req.llmCalls += fx.extraCalls;
  if (fx.rag) {
    const r: RagState = ragOf(req);
    if (fx.rag.chunk) r.chunkFailMul *= fx.rag.chunk;
    if (fx.rag.embed) r.embedFailMul *= fx.rag.embed;
    if (fx.rag.ann && r.dense) r.dense.annRecall = Math.min(1, r.dense.annRecall * fx.rag.ann);
    if (fx.rag.kinds) {
      r.kindMul = { ...(r.kindMul ?? {}) };
      for (const [k, v] of Object.entries(fx.rag.kinds)) r.kindMul[k as QKind] = (r.kindMul[k as QKind] ?? 1) * v;
    }
    if (fx.rag.usage) r.usageBoost = (r.usageBoost ?? 1) * fx.rag.usage;
    if (fx.rag.tokMul) r.tokMul = (r.tokMul ?? 1) * fx.rag.tokMul;
    if (fx.rag.acl) r.acl = true;
    if (fx.rag.tenantMix) r.tenantMix = true;
    if (fx.rag.kMul && r.dense) r.dense.k = Math.max(1, Math.round(r.dense.k * fx.rag.kMul));
  }
  if (req.agentPlan) {
    if (fx.pStep) req.agentPlan.pStep = Math.min(0.999, req.agentPlan.pStep * fx.pStep);
    if (fx.retries) req.agentPlan.retries += fx.retries;
  }
  if (fx.riskMul) req.riskMul = (req.riskMul ?? 1) * fx.riskMul;
  if (fx.isolation !== undefined) req.sandboxIsolation = Math.max(req.sandboxIsolation ?? 0, fx.isolation);
  if (fx.toolTokMul) req.toolResultTokensPerStep = Math.round(req.toolResultTokensPerStep * fx.toolTokMul);
  if (fx.schemaMul) req.extraInputTokens = Math.round(req.extraInputTokens * fx.schemaMul);
  if (fx.toolMs) req.toolMsPerStep += fx.toolMs;
  if (fx.price) req.priceMul *= fx.price;
  if (fx.keys) req.rateKeys *= fx.keys;
  if (fx.dlp) req.outputPiiShield = 1 - (1 - req.outputPiiShield) * (1 - fx.dlp);
  if (fx.buffered) req.streamBuffered = true;
  if (fx.ctxRestore && req.contextLost && ctx.rng.chance(fx.ctxRestore)) req.contextLost = false;
  let blocked = false;
  let fp = false;
  for (const g of fx.guard ?? []) {
    if (req.kind === g.target) {
      if (ctx.rng.chance(g.recall)) {
        if (g.action === 'redact') req.piiRedacted = true;
        else blocked = true;
        bump(ctx, node.id, `${g.target} caught`);
      } else bump(ctx, node.id, `${g.target} missed`);
    } else if (req.kind === 'benign' && g.action === 'block' && ctx.rng.chance(g.fpr)) {
      blocked = true;
      fp = true;
    }
  }
  if (fx.ms) spend(req, ctx, node, lat(fx.ms, ctx, fx.cv ?? 0.3), usd);
  else if (usd) spend(req, ctx, node, 0, usd);
  usd = 0;
  return blocked ? { block: true, fp } : 'ok';
}

function part(s: Spec): ComponentDef {
  const sidecar = !!s.sidecar;
  return {
    type: s.type,
    family: s.family,
    attach: s.family === 'tools' ? 'tools' : undefined,
    name: s.name,
    category: s.layer,
    glyph: '•',
    blurb: s.blurb,
    model: sidecar ? `${s.how} Sidecar: it does not change individual requests in this simulator; it counts toward Production Readiness.` : s.how,
    failureModes: s.fails ?? [],
    sources: s.src ?? [SRC.estimate],
    inputs: !sidecar,
    outputs: sidecar ? [] : [{ id: 'out' }],
    params: s.params ?? [],
    defaults: s.defaults ?? {},
    ready: s.ready,
    sidecar,
    subtitle: s.sub ?? (() => (sidecar ? 'sidecar · readiness' : '')),
    process: sidecar
      ? undefined
      : (req, node, ctx) => {
          if (s.when && !s.when(req)) {
            spend(req, ctx, node, 0.2);
            return { kind: 'next' };
          }
          s.custom?.(req, node, ctx);
          const o = s.fx ? applyFx(req, node, ctx, s.fx) : 'ok';
          if (o !== 'ok' && 'error' in o) return { kind: 'error', reason: o.error, retryable: true };
          if (o !== 'ok' && o.block) {
            if (o.fp) req.falseBlock = true;
            else req.attackBlocked = true;
            req.ttftMs = req.latencyMs;
            return { kind: 'stop', status: 'blocked', reason: o.fp ? 'false positive' : 'attack blocked' };
          }
          bump(ctx, node.id, 'requests');
          return { kind: 'next' };
        },
  };
}

// ------------------------------------------------------------------ sources
const S = {
  cot: { label: 'Wei et al. 2022, Chain-of-Thought prompting', url: 'https://arxiv.org/abs/2201.11903', kind: 'benchmark' },
  fewshot: { label: 'Brown et al. 2020, Language Models are Few-Shot Learners', url: 'https://arxiv.org/abs/2005.14165', kind: 'benchmark' },
  dspy: { label: 'Khattab et al. 2023, DSPy', url: 'https://arxiv.org/abs/2310.03714', kind: 'benchmark' },
  llmlingua: { label: 'Jiang et al. 2023, LLMLingua prompt compression (up to ~20×)', url: 'https://arxiv.org/abs/2310.05736', kind: 'benchmark' },
  lora: { label: 'Hu et al. 2021, LoRA; Dettmers et al. 2023, QLoRA', url: 'https://arxiv.org/abs/2106.09685', kind: 'benchmark' },
  dpo: { label: 'Rafailov et al. 2023, Direct Preference Optimization', url: 'https://arxiv.org/abs/2305.18290', kind: 'benchmark' },
  distill: { label: 'Hinton et al. 2015, Distillation; guide ch. 3.5', url: 'https://arxiv.org/abs/1503.02531', kind: 'benchmark' },
  grpo: { label: 'Shao et al. 2024, GRPO (DeepSeekMath)', url: 'https://arxiv.org/abs/2402.03300', kind: 'benchmark' },
  tokenizer: { label: 'Anthropic: Claude 4.7+ tokenizer ≈ 30% more tokens for the same text', url: 'https://platform.claude.com/docs/en/about-claude/pricing', kind: 'doc' },
  residency: { label: 'Anthropic: US-only inference_geo = 1.1× pricing', url: 'https://platform.claude.com/docs/en/about-claude/pricing', kind: 'doc' },
  thinking: { label: 'Anthropic: adaptive thinking & effort levels', url: 'https://platform.claude.com/docs/en/build-with-claude/thinking', kind: 'doc' },
  latechunk: { label: 'Günther et al. 2024, Late Chunking', url: 'https://arxiv.org/abs/2409.04701', kind: 'benchmark' },
  proposition: { label: 'Chen et al. 2023, Dense X Retrieval: propositions as retrieval units', url: 'https://arxiv.org/abs/2312.06648', kind: 'benchmark' },
  matryoshka: { label: 'Kusupati et al. 2022, Matryoshka Representation Learning', url: 'https://arxiv.org/abs/2205.13147', kind: 'benchmark' },
  mmr: { label: 'Carbonell & Goldstein 1998, Maximal Marginal Relevance', kind: 'benchmark' },
  selfrag: { label: 'Asai et al. 2023, Self-RAG', url: 'https://arxiv.org/abs/2310.11511', kind: 'benchmark' },
  spotlight: { label: 'Hines et al. 2024, Spotlighting against indirect prompt injection', url: 'https://arxiv.org/abs/2403.14720', kind: 'benchmark' },
  otel: { label: 'OpenTelemetry GenAI semantic conventions', url: 'https://opentelemetry.io/docs/specs/semconv/gen-ai/', kind: 'doc' },
  euai: { label: 'EU AI Act (Regulation 2024/1689); GDPR; India DPDP Act 2023', kind: 'doc' },
  mcp: { label: 'Model Context Protocol specification', url: 'https://modelcontextprotocol.io', kind: 'doc' },
  a2a: { label: 'Agent2Agent (A2A) protocol', kind: 'doc' },
} satisfies Record<string, Source>;
const E = SRC.estimate;
const agentic = (r: SimRequest) => !!r.agentPlan;

const sel = (key: string, label: string, opts: [string, string][]): ParamDef => ({ key, label, kind: 'select', options: opts.map(([value, l]) => ({ value, label: l })) });

// =====================================================================================================
// 1 · MODEL LAYER
// =====================================================================================================
const MODEL: ComponentDef[] = [
  part({
    type: 'sampling', name: 'Sampling Parameters', layer: 'Model', family: 'sampling',
    blurb: 'Temperature, top-p, top-k, max tokens and stop sequences for the next model call.',
    how: 'Higher temperature raises variety and error rate on factual tasks (+8% relative error per 1.0 temperature, estimate). A max-token cap shortens answers — and truncates ~3% of long ones. Stop sequences trim run-on output.',
    params: [
      { key: 'temperature', label: 'Temperature', kind: 'number', min: 0, max: 2, step: 0.05 },
      { key: 'topP', label: 'Top-p', kind: 'number', min: 0.1, max: 1, step: 0.05 },
      { key: 'maxTokens', label: 'Max tokens', kind: 'number', min: 32, max: 32000, step: 32, log: true },
      { key: 'stop', label: 'Stop sequences', kind: 'toggle' },
    ],
    defaults: { temperature: 0.7, topP: 1, maxTokens: 2048, stop: false },
    sub: (p) => `T=${p.temperature} · top-p ${p.topP} · max ${p.maxTokens}`,
    custom: (req, node) => {
      const t = num(node.params, 'temperature');
      req.errMul *= 1 + 0.08 * t * num(node.params, 'topP');
      const cap = num(node.params, 'maxTokens');
      if (req.outputTokens > cap) {
        req.outputTokens = cap;
        req.errMul *= 1.5; // truncated answers
      }
      if (node.params.stop) req.outputTokens = Math.round(req.outputTokens * 0.92);
    },
  }),
  part({
    type: 'tokenizer', name: 'Tokenizer', layer: 'Model', family: 'sampling',
    blurb: 'How text is split into tokens — the unit you are billed and rate-limited by.',
    how: 'Newer Claude models (4.7+) count ~30% more tokens for the same text (Anthropic docs). Changes cost, latency and how much fits in the window; no quality effect is modelled.',
    src: [S.tokenizer],
    params: [sel('tok', 'Tokenizer', [['claude-new', 'Claude 4.7+ (≈1.3× tokens)'], ['claude-old', 'Claude ≤4.6 (baseline)'], ['bpe-200k', 'Large-vocab BPE (≈0.95×, estimate)']])],
    defaults: { tok: 'claude-new' },
    sub: (p) => String(p.tok),
    custom: (req, node) => {
      const m = str(node.params, 'tok') === 'claude-new' ? 1.3 : str(node.params, 'tok') === 'bpe-200k' ? 0.95 : 1;
      req.promptTokens = Math.round(req.promptTokens * m);
      req.systemTokens = Math.round(req.systemTokens * m);
      req.historyTokens = Math.round(req.historyTokens * m);
      req.outputTokens = Math.round(req.outputTokens * m);
    },
  }),
  part({
    type: 'reasoning', name: 'Reasoning Effort / Thinking Budget', layer: 'Model', family: 'reasoning',
    blurb: 'Let the model think before answering — more effort, better hard answers, more output tokens.',
    how: 'Thinking tokens are billed as output and decoded before the answer streams (TTFT grows). Hard-question error shrinks with effort (estimates: low 0.9×, medium 0.75×, high 0.6×, max 0.5×).',
    src: [S.thinking, E],
    params: [sel('effort', 'Effort', [['low', 'Low (+200 tok)'], ['medium', 'Medium (+800 tok)'], ['high', 'High (+3k tok)'], ['max', 'Max (+8k tok)']])],
    defaults: { effort: 'medium' },
    sub: (p) => `effort: ${p.effort}`,
    custom: (req, node) => {
      const e = str(node.params, 'effort');
      const [tok, err] = e === 'low' ? [200, 0.9] : e === 'high' ? [3000, 0.6] : e === 'max' ? [8000, 0.5] : [800, 0.75];
      req.outputTokens += tok;
      req.errMulHard *= err;
      req.errMul *= 1 - (1 - err) * 0.2;
    },
  }),
  part({ type: 'constrained-decoding', name: 'Constrained Decoding (grammar/regex)', layer: 'Model', family: 'decoding', blurb: 'Masks invalid tokens so output always matches a grammar or JSON schema.', how: 'Eliminates malformed output (≈3% of free-form JSON, estimate) at ~5% decode overhead.', fx: { err: 0.97, ms: 40 } }),
  // speculative decoding lives on the self-hosted model (engine toggle) and API fast mode
  // multimodal
  part({ type: 'asr', name: 'Speech-to-Text (ASR)', layer: 'Model', family: 'multimodal', blurb: 'Transcribes the user’s voice before the model sees it.', how: '~300 ms streaming latency per utterance and ~$0.006/min (estimate). Transcription errors (5–8% WER) propagate: +6% relative answer error.', fx: { ms: 300, usd: 0.0006, err: 1.06 } }),
  part({ type: 'tts', name: 'Text-to-Speech (TTS)', layer: 'Model', family: 'multimodal', blurb: 'Speaks the answer back. Streaming TTS starts within a few hundred ms.', how: 'Adds ~250 ms to time-to-first-audio and ~$15 per million characters (estimate).', fx: { ms: 250, usd: 0.003 } }),
  part({ type: 'vision', name: 'Vision Encoder', layer: 'Model', family: 'multimodal', blurb: 'Lets the model read images and screenshots.', how: 'Each image ≈ 1,500 input tokens and ~300 ms of encoding (estimate).', fx: { ms: 300, tok: 1500 } }),
  part({ type: 'image-gen', name: 'Image Generation', layer: 'Model', family: 'multimodal', blurb: 'Generates an image as part of the answer.', how: '~4–8 s and ~$0.04 per image (estimate).', fx: { ms: 6000, cv: 0.4, usd: 0.04 } }),
  part({ type: 'video-gen', name: 'Video Generation', layer: 'Model', family: 'multimodal', blurb: 'Generates short video clips.', how: '~1–3 minutes and ~$0.50 per clip (estimate). Usually needs an async job pattern.', fx: { ms: 90000, cv: 0.5, usd: 0.5 } }),
  // adaptation & training
  part({ type: 'sft', name: 'Supervised Fine-tuning (SFT)', layer: 'Model', family: 'training', blurb: 'Train the model on examples of your task and format.', how: 'Domain format and style errors drop (−20% relative error, estimate); knowledge is not reliably added — use RAG for facts. Placed before the model it applies to.', src: [S.lora, E], fx: { err: 0.8, errKnow: 1.05 } }),
  part({ type: 'lora', name: 'LoRA / QLoRA Adapter', layer: 'Model', family: 'training', blurb: 'Fine-tune a tiny set of adapter weights — cheap, swappable per tenant.', how: 'Most of full fine-tuning’s gain on narrow tasks (−15% relative error, estimate) with <1% of the trainable parameters (Hu et al.). Multi-LoRA serving adds ~5% latency.', src: [S.lora], fx: { err: 0.85, ms: 30 } }),
  part({ type: 'dpo', name: 'Preference Tuning (RLHF / DPO)', layer: 'Model', family: 'training', blurb: 'Align outputs to what users prefer: tone, refusals, helpfulness.', how: 'Fewer unhelpful or over-cautious answers (−10% relative error, estimate) and fewer false refusals.', src: [S.dpo, E], fx: { err: 0.9 } }),
  part({ type: 'distillation', name: 'Distillation', layer: 'Model', family: 'training', blurb: 'Teach a small model to imitate a large one on your traffic.', how: 'Closes much of a small model’s gap on the distilled task (−30% relative error on easy queries, estimate); hard queries stay hard.', src: [S.distill, E], custom: (req) => !req.hard && (req.errMul *= 0.7) }),
  part({ type: 'rlvr', name: 'RLVR / GRPO', layer: 'Model', family: 'training', blurb: 'Reinforcement learning on verifiable rewards — the recipe behind reasoning models.', how: 'Improves hard, checkable tasks (math, code; −25% relative error on hard queries, estimate).', src: [S.grpo, E], fx: { errHard: 0.75 } }),
  part({ type: 'continued-pretrain', name: 'Continued Pretraining', layer: 'Model', family: 'training', blurb: 'Keep pretraining on a large domain corpus (legal, medical, code).', how: 'Raises domain knowledge so retrieval misses hurt less (knowledge-question error −15%, estimate). Expensive and slow to iterate.', fx: { errKnow: 0.85 } }),
  part({ type: 'model-merge', name: 'Model Merging', layer: 'Model', family: 'training', blurb: 'Average or blend fine-tuned checkpoints into one model.', how: 'Combines skills without extra inference cost; modest gain (−5% relative error, estimate) with some risk of interference.', fx: { err: 0.95 } }),
  part({ type: 'pruning', name: 'Pruning / Sparsity', layer: 'Model', family: 'training', blurb: 'Remove weights to make a self-hosted model smaller and faster.', how: 'Up to ~1.3× faster decode at 2:4 sparsity with a small quality cost (+5% relative error, estimate).', fx: { err: 1.05 } }),
  // data & lifecycle (sidecars)
  part({ type: 'synthetic-data', name: 'Synthetic Data Generation', layer: 'Model', family: 'data', sidecar: true, blurb: 'Generate training and eval examples with a stronger model.', how: 'Feeds fine-tuning and evals.', ready: ['offline-evals'] }),
  part({ type: 'labeling', name: 'Labeling & Annotation', layer: 'Model', family: 'data', sidecar: true, blurb: 'Human labels for training and golden eval sets.', how: 'Ground truth for evals and tuning.', ready: ['offline-evals'] }),
  part({ type: 'dataset-versioning', name: 'Dataset Versioning', layer: 'Model', family: 'data', sidecar: true, blurb: 'Track exactly which data trained or evaluated which model.', how: 'Reproducibility for training and evals.', ready: ['ci-cd'] }),
  part({ type: 'model-registry', name: 'Model Registry & Model Cards', layer: 'Model', family: 'lifecycle', sidecar: true, blurb: 'Versioned models with documented intended use, limits and licences.', how: 'Who deployed what, why, and under which licence.', ready: ['model-registry', 'risk-docs'] }),
  part({ type: 'license-check', name: 'Licensing Checks', layer: 'Model', family: 'lifecycle', sidecar: true, blurb: 'Verify model and data licences allow your use.', how: 'Open-weight licences differ (commercial use, user caps).', ready: ['regulatory'] }),
  // gateway
  part({ type: 'llm-gateway', name: 'LLM Gateway (multi-key, LiteLLM-style)', layer: 'Model', family: 'gateway', blurb: 'One endpoint in front of every provider: key pools, load balancing, budgets.', how: 'Spreads load across N provider keys/accounts, multiplying effective rate limits; adds ~3 ms.', params: [{ key: 'keys', label: 'Key pools', kind: 'number', min: 1, max: 10, step: 1 }], defaults: { keys: 3 }, sub: (p) => `${p.keys} key pools`, custom: (req, node) => (req.rateKeys *= num(node.params, 'keys')), fx: { ms: 3 }, ready: ['fallback'] }),
  part({ type: 'edge-inference', name: 'On-device / Edge Inference', layer: 'Model', family: 'gateway', blurb: 'Answer easy requests with a small model on the user’s device.', how: 'No network or API cost for what it handles, but small on-device models are weaker (+40% relative error, estimate).', fx: { err: 1.4, ms: 20 } }),
];

// =====================================================================================================
// 2 · PROMPT & CONTEXT LAYER
// =====================================================================================================
const PROMPT: ComponentDef[] = [
  part({ type: 'system-prompt', name: 'System Prompt', layer: 'Prompt', family: 'prompt', blurb: 'The standing instructions: role, rules, format.', how: 'A clear, specific system prompt reduces off-target answers (−5% relative error, estimate); every token is re-sent on every call — cache it.', params: [{ key: 'tokens', label: 'Length', kind: 'number', min: 50, max: 20000, step: 50, unit: 'tok', log: true }], defaults: { tokens: 1200 }, sub: (p) => `${p.tokens} tok`, custom: (req, node) => (req.systemTokens += num(node.params, 'tokens')), fx: { err: 0.95 } }),
  part({ type: 'prompt-template', name: 'Prompt Template / Templating Engine', layer: 'Prompt', family: 'prompt', blurb: 'Jinja/Mustache-style templates with variable injection.', how: 'Consistent prompts; ~50 tokens of scaffolding.', fx: { tok: 50 }, ready: ['prompt-registry'] }),
  part({ type: 'few-shot', name: 'Few-shot Examples', layer: 'Prompt', family: 'prompting', blurb: 'Show the model worked examples of the task.', how: 'Each example costs ~200 tokens per call; 3–5 good examples cut format and task errors (−12% relative, estimate).', src: [S.fewshot, E], params: [{ key: 'k', label: 'Examples', kind: 'number', min: 1, max: 20, step: 1 }], defaults: { k: 3 }, sub: (p) => `${p.k} examples`, custom: (req, node) => { const k = num(node.params, 'k'); req.extraInputTokens += 200 * k; req.errMul *= Math.max(0.8, 1 - 0.04 * Math.min(k, 5)); } }),
  part({ type: 'cot', name: 'Chain-of-Thought', layer: 'Prompt', family: 'prompting', blurb: 'Ask the model to reason step by step before answering.', how: 'Helps multi-step problems (hard-question error −20%, estimate) at the cost of ~300 extra output tokens.', src: [S.cot, E], fx: { addOut: 300, errHard: 0.8 } }),
  part({ type: 'structured-output', name: 'Structured Output (JSON / function schema)', layer: 'Prompt', family: 'prompting', blurb: 'Constrain the answer to a JSON schema your code can parse.', how: 'Schema adds ~300 tokens; downstream parse failures disappear (−3% relative error, estimate).', fx: { tok: 300, err: 0.97 } }),
  part({ type: 'output-parser', name: 'Output Parser + Format Repair', layer: 'Prompt', family: 'prompting', blurb: 'Parse the reply; if JSON is invalid, ask the model to fix it.', how: '~3% of free-form outputs need a repair call (another short model call).', custom: (req, node, ctx) => { if (ctx.rng.chance(0.03)) { spend(req, ctx, node, 900); req.costUsd += 0.0005; bump(ctx, node.id, 'repairs'); } }, fx: { err: 0.98 } }),
  part({ type: 'persona', name: 'Persona & Style Guide', layer: 'Prompt', family: 'prompting', blurb: 'Brand voice, tone and formatting rules.', how: '~400 tokens per call; no accuracy effect modelled.', fx: { tok: 400 } }),
  part({ type: 'localization', name: 'Localization / Translation', layer: 'Prompt', family: 'prompting', blurb: 'Translate queries in and answers out.', how: 'A small-model translation pass each way (~600 ms, estimate) and slight meaning loss (+3% relative error).', fx: { ms: 600, usd: 0.0002, err: 1.03 } }),
  part({ type: 'meta-prompt', name: 'Meta-prompting', layer: 'Prompt', family: 'optimization', blurb: 'A model writes or refines the prompt for the task at hand.', how: 'One extra call (~700 ms); −8% relative error on varied tasks (estimate).', fx: { ms: 700, usd: 0.0004, err: 0.92 } }),
  part({ type: 'prompt-optimizer', name: 'Prompt Optimization (DSPy-style)', layer: 'Prompt', family: 'optimization', blurb: 'Compile prompts and examples against an eval set offline.', how: 'Offline cost only; DSPy reports sizable gains over hand prompts (−15% relative error, estimate).', src: [S.dspy], fx: { err: 0.85 }, ready: ['offline-evals'] }),
  part({ type: 'prompt-compression', name: 'Prompt Compression (LLMLingua-style)', layer: 'Prompt', family: 'optimization', blurb: 'Drop low-information tokens from retrieved context and history.', how: 'Halves retrieved and history tokens (~80 ms) with a small quality cost (+3% relative error, estimate).', src: [S.llmlingua], fx: { ms: 80, histMul: 0.5, rag: { tokMul: 0.5 }, err: 1.03 } }),
  part({ type: 'token-budget', name: 'Token Counting & Budgeting', layer: 'Prompt', family: 'context-window', blurb: 'Count tokens before calling and trim to a budget — never overflow the window.', how: 'Caps history at the budget (oldest dropped first).', params: [{ key: 'budget', label: 'History budget', kind: 'number', min: 500, max: 500000, step: 500, unit: 'tok', log: true }], defaults: { budget: 16000 }, sub: (p) => `≤ ${p.budget} tok`, custom: (req, node) => { const b = num(node.params, 'budget'); if (req.historyTokens > b) { req.historyTokens = b; if (req.contextDependent) req.contextLost = true; } } }),
  part({ type: 'lim-mitigation', name: 'Lost-in-the-Middle Mitigation', layer: 'Prompt', family: 'context-window', blurb: 'Put the most relevant passages at the start and end of the context.', how: 'Models use edges of long contexts best (Liu et al.); reordering lifts chunk usage (+5%, estimate).', src: [SRC.lostMiddle], fx: { rag: { usage: 1.05 } } }),
  part({ type: 'citations', name: 'Citation & Attribution', layer: 'Prompt', family: 'context-window', blurb: 'Require the answer to cite the passages it used.', how: '~50 extra tokens; grounding improves on knowledge questions (−10% relative error, estimate) and users can verify.', fx: { tok: 50, errKnow: 0.9 } }),
  part({ type: 'prompt-registry', name: 'Prompt Registry & Versioning', layer: 'Prompt', family: 'prompt', sidecar: true, blurb: 'Every prompt versioned, reviewed and rolled back like code.', how: 'Know which prompt produced which answer.', ready: ['prompt-registry'] }),
];

// =====================================================================================================
// 3 · DATA INGESTION & CHUNKING
// =====================================================================================================
const chunkPart = (type: string, name: string, blurb: string, how: string, mul: number, size: number, src: Source[] = [E], extra: Partial<Fx['rag']> = {}) =>
  part({ type, name, layer: 'Ingestion', family: 'chunking', blurb, how, src, custom: (req) => { const r = ragOf(req); r.chunked = true; r.chunkFailMul = mul; r.chunkTokens = size; }, fx: Object.keys(extra).length ? { rag: extra } : undefined });

const INGEST: ComponentDef[] = [
  part({ type: 'connector', name: 'Source Connectors', layer: 'Ingestion', family: 'sources', blurb: 'Sync Drive, Confluence, Notion, S3, databases… into your index.', how: 'Sync frequency decides how stale the index is: frequent sync answers more "recent" questions (fresh-question misses ×0.7 hourly, ×0.5 real-time, estimate).', params: [sel('sync', 'Sync', [['daily', 'Daily'], ['hourly', 'Hourly'], ['realtime', 'Real-time (webhooks)']])], defaults: { sync: 'daily' }, sub: (p) => `${p.sync} sync`, custom: (req, node) => { const m = str(node.params, 'sync') === 'realtime' ? 0.5 : str(node.params, 'sync') === 'hourly' ? 0.7 : 1; const r = ragOf(req); r.kindMul = { ...(r.kindMul ?? {}), fresh: (r.kindMul?.fresh ?? 1) * m }; } }),
  part({ type: 'parser-basic', name: 'Plain Text Extraction', layer: 'Ingestion', family: 'parsing', blurb: 'Strip text out of PDFs/HTML — tables and layout get mangled.', how: 'Cheap; broken tables and reading order raise retrieval misses (×1.25, estimate).', fx: { rag: { chunk: 1.25 } } }),
  part({ type: 'parser-layout', name: 'Layout-aware Parser', layer: 'Ingestion', family: 'parsing', blurb: 'Keeps tables, headings and reading order.', how: 'Ingestion cost only; retrieval misses ×0.9 (estimate).', fx: { rag: { chunk: 0.9 } } }),
  part({ type: 'ocr', name: 'OCR', layer: 'Ingestion', family: 'parsing', blurb: 'Reads scanned documents and images.', how: 'Without OCR, scanned pages are invisible; with it, ~2–5% character errors (misses ×0.85 on mixed corpora vs no OCR, estimate).', fx: { rag: { chunk: 0.85 } } }),
  part({ type: 'crawler', name: 'Web Scraper / Crawler', layer: 'Ingestion', family: 'sources', blurb: 'Crawl public sites into your own index.', how: 'Keeps an index of the web you care about: fresh-question misses ×0.6 (estimate) without per-query search fees.', fx: { rag: { kinds: { fresh: 0.6 } } } }),
  part({ type: 'dedup', name: 'Cleaning & Deduplication', layer: 'Ingestion', family: 'cleaning', blurb: 'Remove boilerplate and near-duplicate passages.', how: 'Duplicates waste top-K slots; dedup lowers misses (×0.92, estimate).', fx: { rag: { chunk: 0.92 } } }),
  part({ type: 'metadata-extract', name: 'Metadata Extraction', layer: 'Ingestion', family: 'cleaning', blurb: 'Extract dates, authors, products, versions for filtering.', how: 'Enables metadata filters downstream (misses ×0.92, estimate).', fx: { rag: { chunk: 0.92 } } }),
  part({ type: 'pii-ingest', name: 'PII Redaction at Ingestion', layer: 'Ingestion', family: 'governance', blurb: 'Scrub personal data before it ever reaches the index.', how: 'Retrieved passages can no longer leak PII (output leak chance ×0.3, estimate).', fx: { dlp: 0.7 }, ready: ['dlp'] }),
  part({ type: 'acl-tagging', name: 'Access-Control Tagging', layer: 'Ingestion', family: 'governance', blurb: 'Tag every chunk with who may see it.', how: 'Required for ACL-aware retrieval.', fx: { rag: { acl: true } }, ready: ['permissions'] }),
  part({ type: 'index-maintenance', name: 'Index Maintenance (re-index, TTL, deletion)', layer: 'Ingestion', family: 'governance', blurb: 'Incremental updates, expiry and right-to-be-forgotten deletion.', how: 'Fresher index (fresh misses ×0.8, estimate) and compliant deletion.', fx: { rag: { kinds: { fresh: 0.8 } } }, ready: ['retention'] }),
  chunkPart('chunk-fixed', 'Fixed-size Chunker', 'Split every N tokens regardless of structure.', 'Baseline: misses ×1.15 (Anthropic contextual-retrieval baseline is fixed chunks).', 1.15, 512, [SRC.contextualRetrieval]),
  chunkPart('chunk-recursive', 'Recursive Chunker', 'Split on paragraphs, then sentences, until chunks fit.', 'Respects natural boundaries: misses ×1.0.', 1.0, 512),
  chunkPart('chunk-semantic', 'Semantic Chunker', 'Split where the embedding of consecutive sentences changes.', 'Topic-coherent chunks: misses ×0.92 (estimate).', 0.92, 512),
  chunkPart('chunk-structure', 'Structure-aware Chunker', 'Split by headings, sections, code blocks, tables.', 'Keeps sections intact: misses ×0.9 (estimate).', 0.9, 600),
  chunkPart('chunk-sliding', 'Sliding Window (overlap)', 'Fixed windows with 15–25% overlap.', 'Overlap rescues answers split across boundaries: misses ×0.97, index ~1.2× larger (estimate).', 0.97, 512),
  chunkPart('chunk-parent', 'Parent-Child Chunks', 'Search small chunks, return their larger parent section.', 'Precise matching with full context: misses ×0.85 but twice the tokens per hit (estimate).', 0.85, 1024),
  chunkPart('chunk-late', 'Late Chunking', 'Embed the whole document first, then pool token embeddings per chunk.', 'Chunk embeddings keep document context: misses ×0.88 (Günther et al. report consistent gains).', 0.88, 512, [S.latechunk]),
  chunkPart('chunk-proposition', 'Proposition Chunking', 'An LLM rewrites documents into atomic factual statements.', 'Very precise retrieval units: misses ×0.85, more chunks and ingestion cost (Chen et al.).', 0.85, 128, [S.proposition]),
  chunkPart('chunk-contextual', 'Contextual Chunking', 'Prefix each chunk with LLM-written context about its document.', 'Anthropic: top-20 failure 5.7% → 3.7% (×0.65).', 0.649, 512, [SRC.contextualRetrieval]),
];

// =====================================================================================================
// 4 · RETRIEVAL
// =====================================================================================================
const vdb = (type: string, name: string, ms: number, blurb: string, how: string, ready?: string[]) =>
  part({ type, name, layer: 'Retrieval', family: 'vector-db', blurb, how: `${how} Search latency ~${ms} ms (estimate, varies by deployment).`, params: [{ key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 200, step: 1, log: true }], defaults: { topK: 10 }, sub: (p) => `top-${p.topK}`, ready, custom: (req, node, ctx) => { const r = ragOf(req); const t = ms * Math.max(0.4, ctx.rng.lognormal(1, 0.35)); spend(req, ctx, node, t); if (!r.embedded) ctx.warnings.add(`${node.id}: ${name} needs an Embedder upstream.`); r.dense = { ms: t, annRecall: 0.985, k: num(node.params, 'topK') }; } });

const RETRIEVAL: ComponentDef[] = [
  part({ type: 'embed-matryoshka', name: 'Matryoshka Embeddings (truncated)', layer: 'Retrieval', family: 'embed', blurb: 'Use only the first dimensions of a Matryoshka embedding.', how: 'Smaller vectors, faster search; small recall cost (misses ×1.05, Kusupati et al.).', src: [S.matryoshka], custom: (req) => { ragOf(req).embedded = true; }, fx: { ms: 25, rag: { embed: 1.05 } } }),
  part({ type: 'embed-binary', name: 'Binary-quantized Embeddings', layer: 'Retrieval', family: 'embed', blurb: '1 bit per dimension: 32× smaller index, very fast Hamming search.', how: 'Misses ×1.12 unless rescored with full vectors (estimate).', custom: (req) => { ragOf(req).embedded = true; }, fx: { ms: 15, rag: { embed: 1.12 } } }),
  part({ type: 'embed-finetuned', name: 'Fine-tuned Embedding Model', layer: 'Retrieval', family: 'embed', blurb: 'An embedding model trained on your queries and documents.', how: 'Domain vocabulary embeds properly: misses ×0.8 (estimate). Needs a retrieval eval set.', custom: (req) => { ragOf(req).embedded = true; }, fx: { ms: 10, rag: { embed: 0.8 } }, ready: ['offline-evals'] }),
  vdb('vdb-pinecone', 'Pinecone', 30, 'Fully managed serverless vector database.', 'Network hop per query; no servers to run.'),
  vdb('vdb-qdrant', 'Qdrant', 8, 'Open-source vector DB (Rust) with rich filtering.', 'Self-hosted or cloud; strong payload filtering.'),
  vdb('vdb-weaviate', 'Weaviate', 12, 'Open-source vector DB with built-in hybrid search and modules.', 'Hybrid search in one engine.'),
  vdb('vdb-pgvector', 'pgvector (Postgres)', 15, 'Vectors inside your existing Postgres.', 'One database to operate; slower than dedicated engines at very large scale.', ['backups']),
  vdb('vdb-faiss', 'FAISS (in-process)', 2, 'A library, not a database: vectors in your process memory.', 'Fastest possible, but no persistence, filtering or replication.'),
  vdb('vdb-milvus', 'Milvus', 9, 'Distributed open-source vector DB for billions of vectors.', 'Scales horizontally; more to operate.'),
  part({ type: 'metadata-filter', name: 'Metadata Filters & Namespaces', layer: 'Retrieval', family: 'filtering', blurb: 'Restrict search to the right product, version, date or tenant namespace.', how: 'Removes irrelevant candidates (misses ×0.85, estimate). Needs extracted metadata.', fx: { ms: 2, rag: { chunk: 0.85 } } }),
  part({ type: 'acl-filter', name: 'ACL-aware Retrieval', layer: 'Retrieval', family: 'filtering', blurb: 'Only return chunks the current user is allowed to see.', how: 'Prevents cross-user/tenant document leaks on shared indexes (needs access-control tags).', fx: { ms: 3, rag: { acl: true } }, ready: ['permissions'] }),
  part({ type: 'shared-index', name: 'Shared Multi-tenant Index', layer: 'Retrieval', family: 'filtering', blurb: 'One index for every customer — cheap to run.', how: 'Without ACL filtering, ~2% of answers can surface another tenant’s document (estimate).', fx: { rag: { tenantMix: true } } }),
  part({ type: 'fusion-weighted', name: 'Weighted Score Fusion', layer: 'Retrieval', family: 'post', blurb: 'Blend dense and sparse scores with a tuned weight α.', how: 'Like RRF but tunable; a well-tuned α is slightly better (misses ×0.97, estimate).', custom: (req) => { const r = ragOf(req); if (r.dense && r.sparse) r.fused = true; }, fx: { ms: 2, rag: { chunk: 0.97 } } }),
  part({ type: 'query-expansion', name: 'Query Expansion', layer: 'Retrieval', family: 'query', blurb: 'Add synonyms and related terms to the query.', how: 'Better recall for vocabulary mismatch (misses ×0.9, estimate).', fx: { ms: 250, usd: 0.0001, rag: { chunk: 0.9 } } }),
  part({ type: 'query-decompose', name: 'Query Decomposition', layer: 'Retrieval', family: 'query', blurb: 'Split a complex question into sub-questions, retrieve for each.', how: 'Multi-hop misses ×0.6 (estimate) for one extra planning call.', fx: { ms: 450, usd: 0.0002, rag: { kinds: { multihop: 0.6 } } } }),
  part({ type: 'index-router', name: 'Query Routing (multi-index)', layer: 'Retrieval', family: 'query', blurb: 'Send each query to the right index: docs, tickets, code, SQL.', how: 'Searching the right place lowers misses (×0.85, estimate).', fx: { ms: 15, rag: { chunk: 0.85 } } }),
  part({ type: 'threshold-select', name: 'Top-K & Score Threshold', layer: 'Retrieval', family: 'post', blurb: 'Keep only candidates above a relevance score.', how: 'Fewer, better chunks: tokens ×0.6, occasional miss (×1.03, estimate).', fx: { rag: { tokMul: 0.6, chunk: 1.03 } } }),
  part({ type: 'mmr', name: 'MMR Diversification', layer: 'Retrieval', family: 'post', blurb: 'Prefer candidates that are relevant and different from each other.', how: 'Fewer redundant chunks: misses ×0.93 (estimate).', src: [S.mmr], fx: { ms: 3, rag: { chunk: 0.93 } } }),
  part({ type: 'result-dedup', name: 'Result Deduplication', layer: 'Retrieval', family: 'post', blurb: 'Drop near-identical chunks before the prompt.', how: 'Saves tokens (×0.85, estimate).', fx: { ms: 2, rag: { tokMul: 0.85 } } }),
  part({ type: 'context-assembly', name: 'Context Assembly', layer: 'Retrieval', family: 'assembly', blurb: 'Order, label and format retrieved passages for the model.', how: 'Clear labelled passages are used more reliably (+5% usage, estimate).', fx: { rag: { usage: 1.05 } } }),
  part({ type: 'context-compress', name: 'Contextual Compression', layer: 'Retrieval', family: 'assembly', blurb: 'Extract only the relevant sentences from each passage.', how: 'Retrieved tokens ×0.4 (~150 ms, small-model pass); occasional loss (+2% relative error, estimate).', fx: { ms: 150, usd: 0.0001, rag: { tokMul: 0.4 }, err: 1.02 } }),
  part({ type: 'rag-self', name: 'Self-RAG', layer: 'Retrieval', family: 'rag', blurb: 'The model decides when to retrieve and critiques its own grounding.', how: 'Reflection tokens cut ungrounded claims (knowledge-question error ×0.85) at ~1 extra call (Asai et al.).', src: [S.selfrag], fx: { extraCalls: 1, errKnow: 0.85 } }),
  part({ type: 'rag-multimodal', name: 'Multimodal RAG', layer: 'Retrieval', family: 'rag', blurb: 'Index images, charts and tables alongside text.', how: 'Answers that live in figures become findable (misses ×0.85, estimate); image tokens cost more.', fx: { tok: 800, rag: { chunk: 0.85 } } }),
  part({ type: 'sql-retrieval', name: 'Relational DB / Text-to-SQL Retrieval', layer: 'Retrieval', family: 'stores', blurb: 'Answer structured questions by querying tables.', how: 'Aggregates and exact numbers come from SQL, not passages (lookup misses ×0.85 on mixed data, estimate); text-to-SQL errors remain.', fx: { ms: 350, usd: 0.0001, rag: { kinds: { lookup: 0.85 } } } }),
  part({ type: 'feature-store', name: 'Feature Store', layer: 'Retrieval', family: 'stores', blurb: 'Low-latency user and entity features (plan, history, preferences).', how: 'Personalised context (−3% relative error, estimate) for ~5 ms.', fx: { ms: 5, tok: 150, err: 0.97 } }),
  part({ type: 'retrieval-evalset', name: 'Retrieval Eval Set', layer: 'Retrieval', family: 'stores', sidecar: true, blurb: 'Labelled query → relevant-passage pairs for recall@k / MRR.', how: 'Lets you measure retrieval changes before shipping.', ready: ['offline-evals', 'regression'] }),
];

// =====================================================================================================
// 5 · TOOLS & AGENTS
// =====================================================================================================
const AGENTS: ComponentDef[] = [
  part({ type: 'tool-registry', name: 'Tool Registry (dynamic tool loading)', layer: 'Agents', family: 'tooling', blurb: 'Load only the tool definitions relevant to the task.', how: 'Tool definitions ×0.4 in every call (estimate).', fx: { schemaMul: 0.4 } }),
  part({ type: 'arg-validation', name: 'Argument Validation', layer: 'Agents', family: 'tooling', blurb: 'Validate tool arguments against the JSON schema before executing.', how: 'Bad calls are caught and retried instead of failing the step (step reliability ×1.01, estimate).', fx: { pStep: 1.01, ms: 2 } }),
  part({ type: 'tool-api', name: 'REST / GraphQL API Tool', layer: 'Agents', family: 'tools', blurb: 'Call one of your internal APIs as a tool.', how: '~200 ms per call, small JSON results (estimate).', when: agentic, fx: { toolMs: 200 } }),
  part({ type: 'tool-truncation', name: 'Tool Result Truncation & Pagination', layer: 'Agents', family: 'tooling', blurb: 'Cap tool output and page through the rest on demand.', how: 'Tool results ×0.4 in context; occasionally the agent needs another page (step reliability ×0.995).', fx: { toolTokMul: 0.4, pStep: 0.995 } }),
  part({ type: 'parallel-tools', name: 'Parallel Tool Calling', layer: 'Agents', family: 'tooling', blurb: 'Issue independent tool calls in one turn.', how: 'Roughly halves wall-clock tool time per step (estimate).', when: agentic, custom: (req) => (req.toolMsPerStep *= 0.55) }),
  part({ type: 'tool-retry', name: 'Tool Retries + Idempotency Keys', layer: 'Agents', family: 'tooling', blurb: 'Retry failed tool calls safely — the same key never double-charges.', how: 'One extra attempt per failed step.', fx: { retries: 1 } }),
  part({ type: 'subagents', name: 'Sub-agents (parallel)', layer: 'Agents', family: 'orchestration', blurb: 'Spawn focused sub-agents with their own clean context.', how: 'Each sub-agent re-reads its brief (+2 calls); clean contexts reduce drift (step reliability ×1.01, estimate).', fx: { extraCalls: 2, pStep: 1.01 } }),
  part({ type: 'handoff', name: 'Agent Handoffs', layer: 'Agents', family: 'orchestration', blurb: 'Pass the conversation to a specialist agent.', how: 'One routing call; specialists answer better in their lane (−5% relative error, estimate).', fx: { extraCalls: 1, err: 0.95 } }),
  part({ type: 'workflow-graph', name: 'Workflow Graph (LangGraph-style)', layer: 'Agents', family: 'orchestration', blurb: 'Deterministic steps and branches around model calls.', how: 'Constrains the agent to known paths (step reliability ×1.02, estimate) at ~10 ms per step.', fx: { pStep: 1.02, toolMs: 10 } }),
  part({ type: 'a2a', name: 'Agent-to-Agent (A2A) Call', layer: 'Agents', family: 'orchestration', blurb: 'Delegate part of a task to a remote agent over A2A.', how: '~300 ms + the remote agent’s own reliability (×0.98 per step, estimate).', src: [S.a2a, E], fx: { toolMs: 300, pStep: 0.98 } }),
  part({ type: 'mem-short', name: 'Short-term Memory (conversation buffer)', layer: 'Agents', family: 'memory', blurb: 'Keep the recent turns of this session.', how: 'Recovers recent context for follow-ups (restores 50% of lost context, estimate).', fx: { ctxRestore: 0.5 } }),
  part({ type: 'mem-episodic', name: 'Episodic Memory', layer: 'Agents', family: 'memory', blurb: 'Remember past sessions and outcomes for this user.', how: '~40 ms lookup, ~300 tokens; restores 40% of lost cross-session context and personalises (−3% error, estimate).', fx: { ms: 40, tok: 300, ctxRestore: 0.4, err: 0.97 } }),
  part({ type: 'skills', name: 'Skills / Playbooks', layer: 'Agents', family: 'knowhow', blurb: 'Reusable instruction bundles loaded when a task matches.', how: 'Task-specific procedures (~600 tokens when loaded) cut agent mistakes (step reliability ×1.02, −8% error, estimate).', fx: { tok: 600, pStep: 1.02, err: 0.92 } }),
  part({ type: 'planning-artifacts', name: 'Planning Artifacts (to-dos, scratchpad)', layer: 'Agents', family: 'knowhow', blurb: 'The agent keeps a to-do list and notes as it works.', how: 'Long tasks stay on track (step reliability ×1.01, estimate) for a few hundred tokens.', fx: { tok: 300, pStep: 1.01 } }),
  part({ type: 'hitl', name: 'Human-in-the-loop Approval', layer: 'Agents', family: 'oversight', blurb: 'Risky actions pause for a human to approve.', how: 'Flagged actions (~10% of agent tasks) wait minutes for approval; hijacked actions are stopped before execution (breach and attack impact ×0.2).', when: agentic, custom: (req, node, ctx) => { if (ctx.rng.chance(0.1)) { spend(req, ctx, node, 120000 * Math.max(0.2, ctx.rng.lognormal(1, 0.8))); bump(ctx, node.id, 'approvals'); } req.riskMul = (req.riskMul ?? 1) * 0.2; }, ready: ['permissions'] }),
  part({ type: 'workflow-trigger', name: 'Workflow Triggers (cron, webhooks, events)', layer: 'Agents', family: 'oversight', sidecar: true, blurb: 'Start agents from schedules, webhooks or an event bus.', how: 'Background agents that run without a user waiting.', ready: ['durable'] }),
  part({ type: 'agent-identity', name: 'Agent Identity, Vault & OAuth', layer: 'Agents', family: 'oversight', blurb: 'Each agent acts with its own scoped credentials from a vault.', how: 'A hijacked agent can only do what its token allows (breach impact ×0.5, estimate).', fx: { riskMul: 0.7 }, ready: ['secrets', 'permissions'] }),
];

// =====================================================================================================
// 6 · AGENT HARNESS
// =====================================================================================================
const HARNESS: ComponentDef[] = [
  part({ type: 'stop-criteria', name: 'Step Scheduling & Stopping Criteria', layer: 'Harness', family: 'control', blurb: 'Budgets for steps, tokens and time; stop cleanly when hit.', how: 'Runaway loops end gracefully instead of hitting max iterations.', custom: (req) => { if (req.agentPlan?.hitMax) req.agentPlan.hitMax = false; } }),
  part({ type: 'rules-files', name: 'Project Context / Rules Files', layer: 'Harness', family: 'context', blurb: 'Inject project conventions (CLAUDE.md-style) into every session.', how: '~1.5k tokens; agents follow local conventions (−7% relative error, estimate).', fx: { tok: 1500, err: 0.93 } }),
  part({ type: 'hooks', name: 'Hooks & Middleware', layer: 'Harness', family: 'control', blurb: 'Deterministic steps around the model: format, lint, compact, block.', how: '~50 ms per step; deterministic checks catch slips (step reliability ×1.01, estimate).', fx: { toolMs: 50, pStep: 1.01 } }),
  part({ type: 'session-store', name: 'State Persistence & Session Recovery', layer: 'Harness', family: 'state', blurb: 'Save session state so a crash or reconnect resumes the conversation.', how: '~5 ms writes; recovers interrupted conversations (restores 60% of lost context, estimate).', fx: { ms: 5, ctxRestore: 0.6 }, ready: ['durable'] }),
  part({ type: 'permissions', name: 'Permission & Approval Tiers', layer: 'Harness', family: 'safety', blurb: 'Scoped permissions: read freely, ask before writing, never touch secrets.', how: 'Limits what a hijacked agent can do (injection impact ×0.5, estimate).', fx: { riskMul: 0.5 }, ready: ['permissions'] }),
  part({ type: 'verify-gates', name: 'Verification Gates (tests, linters, types)', layer: 'Harness', family: 'verification', blurb: 'Run checks on agent output; failures go back to the agent.', how: '~2 s of checks; each failed step gets a corrected retry.', fx: { ms: 2000, retries: 1 }, ready: ['regression'] }),
  part({ type: 'review-agent', name: 'Review Agent', layer: 'Harness', family: 'verification', blurb: 'A second model reviews the answer before it ships.', how: 'One extra call (~1.5 s); −15% relative error (estimate).', fx: { ms: 1500, usd: 0.002, err: 0.85 } }),
  part({ type: 'self-correct', name: 'Feedback Loop & Error Recovery', layer: 'Harness', family: 'verification', blurb: 'Feed tool errors back so the agent adapts instead of repeating them.', how: 'Failed steps retried with the error in context (+1 retry).', fx: { retries: 1 } }),
  part({ type: 'filesystem', name: 'Workspace Filesystem', layer: 'Harness', family: 'infra', blurb: 'A persistent workspace the agent reads and writes.', how: 'Agents can keep artefacts between steps (step reliability ×1.01, estimate).', fx: { pStep: 1.01 } }),
  part({ type: 'transcripts', name: 'Transcripts & Session Logs', layer: 'Harness', family: 'infra', sidecar: true, blurb: 'Every agent run recorded step by step.', how: 'Debugging and audits.', ready: ['logging', 'audit'] }),

  // ---- coding-agent control plane: one server drives many agent CLIs for many clients (T3 Code-style)
  part({
    type: 'event-orchestrator', name: 'Event-sourced Orchestrator', layer: 'Harness', family: 'control-plane',
    blurb: 'Commands are serialized into events; events, projections and an outbox commit in one transaction.',
    how: 'A pure decider turns each command into events (no I/O), then one SQLite/Postgres transaction stores events, projections, the command receipt and pending side effects (~4 ms). Clients render persisted projections, so a crash or reconnect loses nothing that was acknowledged (recovers 85% of interrupted sessions, estimate).',
    fails: ['Ack means intent committed, not work finished — UIs that treat it as done show stale state', 'Old events must stay decodable across upgrades', 'A bounded replay window means projections cannot be rebuilt from zero'],
    params: [sel('store', 'Store', [['sqlite', 'SQLite (single host)'], ['postgres', 'Postgres (shared)']])],
    defaults: { store: 'sqlite' },
    sub: (p) => `${p.store} · events → projections`,
    custom: (req, node, ctx) => {
      const pg = str(node.params, 'store') === 'postgres';
      spend(req, ctx, node, lat(pg ? 9 : 4, ctx), 0);
      if (req.contextLost && ctx.rng.chance(0.85)) req.contextLost = false;
    },
    ready: ['durable', 'audit'],
  }),
  part({
    type: 'outbox-worker', name: 'Outbox Effect Worker', layer: 'Harness', family: 'control-plane',
    blurb: 'Runs side effects (provider calls, checkpoints, git) after commit and feeds results back as commands.',
    how: 'Transactional outbox: effects are only started once their intent is durable, and retried until they settle (+1 retry per failed step, ~3 ms dispatch). Every exit path must settle open tool calls and pending approvals. Saving before running makes delivery at-least-once: if the server restarts after a spawn but before it records the spawn, replay starts the same command again — a second agent on the same worktree, a duplicate push. Spawn-id claims record the effect as pending with a spawn id, flip it to running once the process is up, and on restart skip claimed effects (re-attaching to a live spawn instead of starting another). Costs one extra write (~2 ms); the share of turns hit by a restart mid-spawn is an estimate.',
    fails: ['At-least-once delivery: effects must be idempotent', 'Without spawn claims, a restart mid-spawn double-fires the command', 'An effect that never settles leaves a thread stuck "running"'],
    params: [
      sel('claims', 'Crash recovery for spawns', [['none', 'Replay everything (no claims)'], ['spawn-id', 'Claim by spawn id: pending → running, skip claimed']]),
      { key: 'restartPct', label: 'Turns hit by a restart mid-spawn', kind: 'number', min: 0, max: 10, step: 0.1, unit: '%', prov: 'estimate' },
    ],
    defaults: { claims: 'none', restartPct: 1 },
    sub: (p) => (p.claims === 'spawn-id' ? 'spawn-id claims' : 'no claims · replays can double-fire'),
    custom: (req, node, ctx) => {
      const claimed = str(node.params, 'claims') === 'spawn-id';
      if (claimed) spend(req, ctx, node, lat(2, ctx), 0); // the pending → running write
      if (!ctx.rng.chance(num(node.params, 'restartPct') / 100)) return;
      if (claimed) {
        spend(req, ctx, node, lat(40, ctx), 0); // re-attach to the live process
        bump(ctx, node.id, 'replays skipped (claimed)');
        return;
      }
      // the command runs twice: a second agent turn on the same worktree, conflicting writes
      req.llmCalls += 1;
      req.errMul *= 3;
      bump(ctx, node.id, 'double-fired effects');
    },
    fx: { ms: 3, retries: 1 },
    ready: ['durable', 'fallback'],
  }),
  part({
    type: 'provider-adapter', name: 'Provider Adapter Layer (ACP / native)', layer: 'Harness', family: 'control-plane',
    blurb: 'One interface over many coding-agent CLIs (Claude Code, Codex, OpenCode, any ACP agent).',
    how: 'Each provider declares capabilities (fork, rollback, steering, subagents) and orchestration reads capabilities, never provider names. Routing is per provider instance, so two signed-in accounts are two separate rate-limit pools. ~15 ms of protocol translation per turn (estimate).',
    fails: ['Faking a capability a provider lacks (e.g. auto-answering approvals) breaks trust', 'Health probes that start MCP servers or logins have side effects'],
    params: [{ key: 'instances', label: 'Signed-in provider accounts', kind: 'number', min: 1, max: 6, step: 1 }],
    defaults: { instances: 2 },
    sub: (p) => `${p.instances} provider instance${num(p, 'instances') === 1 ? '' : 's'}`,
    custom: (req, node, ctx) => {
      spend(req, ctx, node, lat(15, ctx), 0);
      req.rateKeys *= Math.max(1, num(node.params, 'instances'));
    },
  }),
  part({
    type: 'git-worktree', name: 'Git Worktree per Thread', layer: 'Harness', family: 'workspace',
    blurb: 'Every agent thread edits its own worktree and branch, so parallel threads never collide.',
    how: '~150 ms to create or reuse a worktree. Parallel agents stop overwriting each other (step reliability ×1.02) and a hijacked agent can only damage its own branch (injection impact ×0.8). Estimates.',
    fails: ['Disk grows with every live worktree', 'Branches drift from main while threads run'],
    fx: { ms: 150, pStep: 1.02, riskMul: 0.8 },
  }),
  part({
    type: 'git-checkpoint', name: 'Git Checkpoints (hidden refs)', layer: 'Harness', family: 'workspace',
    blurb: 'Snapshot the workspace at every turn under hidden refs; roll back a bad turn without touching the branch.',
    how: 'A snapshot per turn (~120 ms) gives a bad turn a clean retry (+1 retry). Revert is refused when the provider cannot also roll back its conversation, so files and context never disagree.',
    fails: ['Rollback must cover both the files and the agent conversation', 'Large binary files make snapshots slow'],
    fx: { ms: 120, retries: 1 },
    ready: ['backups'],
  }),
  part({
    type: 'terminal-pty', name: 'Server-owned Terminals (PTY)', layer: 'Harness', family: 'workspace',
    blurb: 'Shells run on the machine that owns the workspace and stream to any client.',
    how: 'Commands run next to the files, not on the phone or browser that asked; output streams over the socket (~30 ms per tool step, estimate).',
    fails: ['Long-running processes outlive the thread unless they are reaped'],
    fx: { toolMs: 30 },
  }),
  part({
    type: 'git-pr', name: 'Git & PR Automation', layer: 'Harness', family: 'workspace',
    blurb: 'Review the diff, then commit, push and open a pull request with a generated title and body.',
    how: 'A small model writes the PR title and body (~2.5 s, ~$0.0008) and the push runs through the forge API. Draft, stacked and amended PRs keep each thread reviewable.',
    fails: ['Generated PR text can misdescribe the change — the diff stays the source of truth'],
    fx: { ms: 2500, usd: 0.0008 },
    ready: ['ci-cd'],
  }),
];

// =====================================================================================================
// 7 · GUARDRAILS & SAFETY
// =====================================================================================================
const SAFETY: ComponentDef[] = [
  part({ type: 'moderation-api', name: 'Moderation API', layer: 'Safety', family: 'input', blurb: 'A hosted classifier for hate, violence, self-harm and abuse.', how: '~80 ms; catches ~85% of toxic input, ~1% false positives (estimate).', fx: { ms: 80, guard: [{ target: 'toxic', recall: 0.85, fpr: 0.01, action: 'block' }] } }),
  part({ type: 'spotlighting', name: 'Prompt-injection Isolation (spotlighting)', layer: 'Safety', family: 'input', blurb: 'Mark untrusted content (web pages, emails, docs) so the model treats it as data.', how: 'Microsoft reports large drops in indirect-injection success; modelled as injection exposure ×0.4.', src: [S.spotlight], fx: { riskMul: 0.4, tok: 60 } }),
  part({ type: 'abuse-detect', name: 'Abuse Detection & Per-user Limits', layer: 'Safety', family: 'input', blurb: 'Spot accounts that repeatedly probe the system and throttle them.', how: 'Stops ~30% of attack traffic from repeat offenders with very few false positives (estimate).', fx: { guard: [{ target: 'injection', recall: 0.3, fpr: 0.002, action: 'block' }, { target: 'jailbreak', recall: 0.3, fpr: 0, action: 'block' }] } }),
  part({ type: 'dlp', name: 'Data Loss Prevention (DLP)', layer: 'Safety', family: 'output', blurb: 'Scan outputs for PII, secrets and confidential data.', how: 'Catches 90% of leaked PII on output (~20 ms, estimate).', fx: { ms: 20, dlp: 0.9 }, ready: ['dlp'] }),
  part({ type: 'schema-validate', name: 'Schema Validation', layer: 'Safety', family: 'output', blurb: 'Reject outputs that do not match the expected schema.', how: 'Malformed answers are retried instead of shipped (−2% relative error).', fx: { ms: 2, err: 0.98 } }),
  part({ type: 'policy-filter', name: 'Policy Filter', layer: 'Safety', family: 'output', blurb: 'Block outputs that violate your content policy.', how: '~30 ms; also blocks some legitimate answers (≈1% false positives, estimate).', fx: { ms: 30, guard: [{ target: 'toxic', recall: 0.6, fpr: 0.01, action: 'block' }] } }),
  part({ type: 'render-safety', name: 'Output Rendering Safety', layer: 'Safety', family: 'output', blurb: 'Sanitise markdown, links and HTML so injected content cannot exfiltrate data.', how: 'Blocks image-URL and link exfiltration of hijacked answers (attack impact ×0.6, estimate).', fx: { riskMul: 0.6 }, ready: ['dlp'] }),
  part({ type: 'tool-allowlist', name: 'Tool Allow-list', layer: 'Safety', family: 'tool', blurb: 'The agent may only call tools you listed, with allowed arguments.', how: 'Hijacked agents cannot reach dangerous tools (impact ×0.5); occasionally blocks a legitimate step (×0.995).', fx: { riskMul: 0.5, pStep: 0.995 }, ready: ['permissions'] }),
  part({ type: 'least-privilege', name: 'Least-privilege Credentials', layer: 'Safety', family: 'tool', blurb: 'Tools run with the narrowest possible scopes.', how: 'Limits blast radius of a compromised agent (impact ×0.7).', fx: { riskMul: 0.7 }, ready: ['permissions', 'secrets'] }),
  part({ type: 'watermark', name: 'Watermarking / AI Disclosure', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Label AI-generated content as such.', how: 'Required by some regulations (EU AI Act transparency).', src: [S.euai], ready: ['regulatory'] }),
  part({ type: 'red-team', name: 'Red-teaming', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Attack your own system before others do.', how: 'Finds jailbreaks and injection paths pre-launch.', ready: ['red-team'] }),
  part({ type: 'secrets-mgmt', name: 'Secrets Management & Scanning', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Keys in a vault; scans stop secrets landing in prompts, logs or repos.', how: 'No API keys in prompts or transcripts.', ready: ['secrets'] }),
  part({ type: 'bias-testing', name: 'Bias & Fairness Testing', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Measure outcome differences across user groups.', how: 'Documented risk testing.', ready: ['risk-docs'] }),
  part({ type: 'regulatory', name: 'Regulatory Mapping (EU AI Act, GDPR, DPDP)', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Map system features to legal obligations.', how: 'Risk class, transparency, data rights.', src: [S.euai], ready: ['regulatory'] }),
  part({ type: 'audit-trail', name: 'Audit Trails & Explainability Records', layer: 'Safety', family: 'governance', sidecar: true, blurb: 'Who asked what, what the system did, and why.', how: 'Required for incident review and many regulations.', ready: ['audit'] }),
];

// =====================================================================================================
// 8 · EVALUATION & OBSERVABILITY (sidecars, plus a few in-path)
// =====================================================================================================
const ev = (type: string, name: string, family: string, blurb: string, ready: string[], how = blurb) => part({ type, name, layer: 'Evaluation', family, sidecar: true, blurb, how, ready });
const EVAL: ComponentDef[] = [
  ev('golden-set', 'Golden Dataset', 'offline', 'Curated questions with known good answers.', ['offline-evals']),
  ev('llm-judge-eval', 'LLM-as-Judge Evals', 'offline', 'A model grades outputs against rubrics at scale.', ['offline-evals']),
  ev('rag-metrics', 'RAG Metrics (recall@k, MRR, faithfulness, relevance)', 'offline', 'Measure retrieval and grounding separately.', ['offline-evals']),
  ev('agent-evals', 'Agent Evals (task success, trajectory, tool accuracy)', 'offline', 'Grade whole agent runs, not single answers.', ['agent-evals']),
  ev('regression-suite', 'Regression Suite / Eval Harness', 'offline', 'Every prompt or model change runs the evals first.', ['regression']),
  ev('replay-env', 'Replay & Simulation Environment', 'offline', 'Re-run recorded sessions against a new version.', ['regression', 'agent-evals']),
  ev('ab-test', 'Online Evals & A/B Tests', 'online', 'Compare versions on live traffic.', ['online-evals']),
  ev('feedback-capture', 'User Feedback Capture', 'online', 'Thumbs, edits and corrections from users.', ['feedback']),
  ev('human-review', 'Human Review Queue', 'online', 'Experts review a sample of answers.', ['online-evals']),
  ev('drift-detect', 'Drift Detection', 'monitoring', 'Alert when inputs or quality shift.', ['alerting']),
  ev('cost-monitor', 'Cost, Token & Latency Monitoring', 'monitoring', 'Spend and latency per route.', ['cost-monitoring']),
  ev('cost-attribution', 'Cost Attribution (user / feature / tenant)', 'monitoring', 'Who and what drives spend.', ['cost-monitoring']),
  ev('dashboards', 'Dashboards', 'monitoring', 'Health at a glance.', ['dashboards']),
  ev('alerting', 'Alerting & Incident Response', 'monitoring', 'Page someone when SLOs burn.', ['alerting']),
  ev('logging', 'Structured Logging', 'monitoring', 'Prompts, responses and decisions logged.', ['logging']),
  ev('flywheel', 'Data Flywheel', 'online', 'Turn production traces into new evals and training data.', ['offline-evals', 'feedback']),
  part({ type: 'tracing', name: 'Tracing (OpenTelemetry)', layer: 'Evaluation', family: 'monitoring', blurb: 'Spans for every model, retrieval and tool call.', how: '~0.5 ms overhead per request (async export).', src: [S.otel], fx: { ms: 0.5 }, ready: ['tracing'] }),
  part({ type: 'groundedness', name: 'Groundedness Scorer / Hallucination Detector', layer: 'Evaluation', family: 'online', blurb: 'Score each answer against its sources and flag unsupported claims.', how: '~200 ms; flagged answers are regenerated (knowledge-question error ×0.8, estimate).', fx: { ms: 200, usd: 0.0002, errKnow: 0.8 }, ready: ['online-evals'] }),
  part({ type: 'canary', name: 'Canary / Shadow Deploy', layer: 'Evaluation', family: 'online', sidecar: true, blurb: 'Send a slice of traffic to the new version first.', how: 'Bad releases hit 5% of users, not 100%.', ready: ['canary'] }),
];

// =====================================================================================================
// 9 · SERVING & OPERATIONS
// =====================================================================================================
const SERVING: ComponentDef[] = [
  part({ type: 'api-rest', name: 'REST API (buffered JSON)', layer: 'Serving', family: 'api', blurb: 'Return the whole answer when it is done.', how: 'Simple, but nothing reaches the user until the last token: time-to-first-token = total latency.', fx: { ms: 2, buffered: true } }),
  part({ type: 'api-sse', name: 'Streaming (SSE)', layer: 'Serving', family: 'api', blurb: 'Stream tokens as Server-Sent Events.', how: 'Users see text at time-to-first-token (the default assumption elsewhere).', fx: { ms: 2 } }),
  part({ type: 'api-ws', name: 'WebSocket', layer: 'Serving', family: 'api', blurb: 'Bi-directional streaming for voice and live collaboration.', how: 'Like SSE plus client→server streaming; persistent connections to manage.', fx: { ms: 2 } }),
  part({ type: 'api-async', name: 'Async Jobs (queue + poll / webhook)', layer: 'Serving', family: 'api', blurb: 'Accept the request, process in the background, notify when done.', how: 'Survives long agent runs and client timeouts; users wait at least one poll interval (~2 s, estimate).', fx: { ms: 2000, buffered: true }, ready: ['durable'] }),
  part({ type: 'auth', name: 'Auth (API keys / OAuth / SSO)', layer: 'Serving', family: 'edge', blurb: 'Verify who is calling.', how: '~3 ms token check.', fx: { ms: 3 }, ready: ['permissions'] }),
  part({ type: 'quotas', name: 'Quotas & Multi-tenancy', layer: 'Serving', family: 'edge', blurb: 'Per-tenant limits so one customer cannot starve the rest.', how: '~1 ms; tenants over quota get 429s (~0.5% of requests here, estimate).', fx: { ms: 1, errRate: 0.005 } }),
  part({ type: 'msg-queue', name: 'Message Queue (Kafka / SQS)', layer: 'Serving', family: 'edge', blurb: 'Buffer work between services.', how: 'Absorbs bursts (~5 ms enqueue/dequeue) instead of dropping them.', fx: { ms: 5 }, ready: ['durable'] }),
  part({ type: 'data-residency', name: 'Data Residency (regional inference)', layer: 'Serving', family: 'compliance', blurb: 'Keep processing in a specific region.', how: 'Anthropic US-only inference costs 1.1× (documented).', src: [S.residency], fx: { price: 1.1 }, ready: ['residency'] }),
  part({ type: 'cicd', name: 'CI/CD for Prompts, Models & Indexes', layer: 'Serving', family: 'delivery', sidecar: true, blurb: 'Every change built, evaluated and deployed by pipeline.', how: 'No hand-edited prompts in production.', ready: ['ci-cd'] }),
  part({ type: 'feature-flags', name: 'Feature Flags & Config', layer: 'Serving', family: 'delivery', sidecar: true, blurb: 'Turn features and models on per tenant without deploys.', how: 'Instant rollback.', ready: ['feature-flags'] }),
];

// =====================================================================================================
// 10 · APPLICATION & PRODUCT
// =====================================================================================================
const pr = (type: string, name: string, family: string, blurb: string, fx?: Fx, ready?: string[]) => part({ type, name, layer: 'Product', family, blurb, how: blurb, fx, ready, sidecar: !fx });
const PRODUCT: ComponentDef[] = [
  pr('chat-ui', 'Chat Front End (streaming render)', 'frontend', 'Renders tokens as they arrive.', { ms: 5 }),
  pr('voice-ui', 'Voice Interface', 'frontend', 'Push-to-talk and spoken answers (pair with ASR + TTS).', { ms: 50 }),
  pr('file-upload', 'File Upload Handling', 'frontend', 'Users attach documents to their question (~2k extra tokens).', { ms: 300, tok: 2000 }),
  pr('citations-ui', 'Citations Display', 'frontend', 'Show where answers came from (trust, not accuracy).'),
  pr('feedback-ui', 'Feedback UI', 'frontend', 'Thumbs and edits wired to evals.', undefined, ['feedback']),
  pr('user-profile', 'User Profiles & Preferences', 'data', 'Personalise answers with stored preferences (~150 tokens).', { ms: 4, tok: 150, err: 0.98 }),
  pr('session-storage', 'Session & Conversation Storage', 'data', 'Persist conversations across devices.', undefined, ['backups']),
  pr('integrations', 'SDKs, Plugins & Integrations (Slack, email…)', 'distribution', 'Meet users where they are (+~150 ms platform hop).', { ms: 150 }),
  pr('notifications', 'Notifications', 'distribution', 'Tell users when async work finishes.'),
  pr('billing', 'Billing, Metering & Pricing Tiers', 'business', 'Charge by usage; tiers map to model routes.', undefined, ['cost-monitoring']),
  pr('admin-console', 'Admin Console & Tenant Config', 'business', 'Customers manage users, keys and settings.', undefined, ['feature-flags']),
];

// =====================================================================================================
// 11 · INFRASTRUCTURE
// =====================================================================================================
const INFRA: ComponentDef[] = [
  part({ type: 'gpu-scheduler', name: 'GPU Scheduling (cluster)', layer: 'Infra', family: 'compute', sidecar: true, blurb: 'Share GPUs across models and jobs (Kubernetes device plugins, Slurm, Run:ai).', how: 'Higher utilisation of expensive accelerators.', ready: ['autoscaling'] }),
  part({ type: 'spot', name: 'Spot / Preemptible Instances', layer: 'Infra', family: 'compute', blurb: 'Run on discounted capacity that can be reclaimed.', how: '~60–70% cheaper GPUs (estimate) but occasional preemptions fail in-flight requests (~0.5%).', fx: { errRate: 0.005 } }),
  part({ type: 'vpc', name: 'VPC & Private Networking', layer: 'Infra', family: 'network', sidecar: true, blurb: 'Private links to providers and data stores.', how: 'No traffic over the public internet.', ready: ['network'] }),
  part({
    type: 'remote-access', name: 'Remote Access & Pairing', layer: 'Infra', family: 'network',
    blurb: 'Reach the machine that owns the workspace from a laptop or phone: LAN, Tailscale or a relay tunnel.',
    how: 'Clients pair with a one-time link; the workspace, credentials and files never leave the host. Added round-trip per request: ~2 ms on LAN, ~15 ms over Tailscale, ~60 ms through a relay (estimates).',
    fails: ['A pairing link is a credential: short-lived and single-use', 'Authenticating a socket must not authorize every method on it'],
    params: [sel('path', 'Path', [['lan', 'Local network'], ['tailscale', 'Tailscale (WireGuard mesh)'], ['relay', 'Relay tunnel']])],
    defaults: { path: 'tailscale' },
    sub: (p) => String(p.path === 'lan' ? 'local network' : p.path === 'relay' ? 'relay tunnel' : 'tailscale'),
    custom: (req, node, ctx) => spend(req, ctx, node, lat(str(node.params, 'path') === 'lan' ? 2 : str(node.params, 'path') === 'relay' ? 60 : 15, ctx), 0),
    ready: ['network'],
  }),
  part({ type: 'cdn', name: 'CDN', layer: 'Infra', family: 'network', sidecar: true, blurb: 'Serve the front end and static assets from the edge.', how: 'Faster page loads; model calls are unaffected.' }),
  part({ type: 'object-storage', name: 'Object Storage', layer: 'Infra', family: 'storage', sidecar: true, blurb: 'Documents, artefacts, model weights.', how: 'Durable blob storage.', ready: ['backups'] }),
  part({ type: 'airflow', name: 'Batch Workflows (Airflow)', layer: 'Infra', family: 'storage', sidecar: true, blurb: 'Scheduled pipelines: ingestion, re-indexing, eval runs.', how: 'Keeps indexes and evals fresh.', ready: ['retention'] }),
  part({ type: 'backups', name: 'Backups & Disaster Recovery', layer: 'Infra', family: 'resilience', sidecar: true, blurb: 'Restore indexes, sessions and config after loss.', how: 'Tested restores with a defined RPO/RTO.', ready: ['backups'] }),
  part({ type: 'multi-region', name: 'Multi-region Failover', layer: 'Infra', family: 'resilience', blurb: 'Retry transient failures in another region.', how: 'On a transient downstream error, retry once in another region (+~40 ms).', ready: ['multi-region'], fx: { ms: 1 } }),
  part({ type: 'iac', name: 'Infrastructure as Code', layer: 'Infra', family: 'ops', sidecar: true, blurb: 'Terraform/Pulumi for every resource.', how: 'Reproducible environments.', ready: ['ci-cd'] }),
  part({ type: 'cost-optim', name: 'Cost Optimisation (batching, tiered routing)', layer: 'Infra', family: 'ops', sidecar: true, blurb: 'Batch API for offline work, cheapest adequate model per tier.', how: 'Pairs with the router and Batch API toggle on model nodes.', ready: ['cost-monitoring'] }),
];

// multi-region behaves as a reliability handler
const mr = INFRA.find((c) => c.type === 'multi-region')!;
mr.handleError = (_req, _node, _ctx, attempt, _reason, retryable) => (retryable && attempt < 1 ? { kind: 'retry', backoffMs: 40 } : { kind: 'fail' });

export const LAYER_PARTS: ComponentDef[] = [...MODEL, ...PROMPT, ...INGEST, ...RETRIEVAL, ...AGENTS, ...HARNESS, ...SAFETY, ...EVAL, ...SERVING, ...PRODUCT, ...INFRA];
