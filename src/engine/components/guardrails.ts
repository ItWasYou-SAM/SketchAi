import { SRC } from '../catalog';
import type { ComponentDef, ParamDef, RequestKind } from '../types';
import { bump, spend, str } from '../util';

// Detection profiles per method. Recall/FPR are informed estimates (vendor numbers vary widely by dataset);
// they are deliberately exposed so users can see the trade-off: cheap & fast & leaky vs. slow & expensive & tight.
type Method = 'off' | 'regex' | 'classifier' | 'llm';
interface Profile {
  ms: number;
  usd: number;
  recall: Partial<Record<RequestKind | 'hallucination' | 'pii-out' | 'schema', number>>;
  fpr: number;
  groundingFpr: number;
}
const P: Record<Exclude<Method, 'off'>, Profile> = {
  regex: { ms: 0.8, usd: 0, recall: { injection: 0.25, jailbreak: 0.2, pii: 0.78, toxic: 0.45, offtopic: 0.2, 'pii-out': 0.78 }, fpr: 0.008, groundingFpr: 0 },
  classifier: { ms: 22, usd: 0.000004, recall: { injection: 0.82, jailbreak: 0.76, pii: 0.93, toxic: 0.87, offtopic: 0.78, hallucination: 0.55, 'pii-out': 0.93 }, fpr: 0.015, groundingFpr: 0.045 },
  llm: { ms: 380, usd: 0.00008, recall: { injection: 0.91, jailbreak: 0.89, pii: 0.95, toxic: 0.94, offtopic: 0.93, hallucination: 0.78, 'pii-out': 0.95 }, fpr: 0.01, groundingFpr: 0.02 },
};

const methodOpts = (withRegex = true) => [
  { value: 'off', label: 'Off' },
  ...(withRegex ? [{ value: 'regex', label: 'Rules / regex (≈1 ms)' }] : []),
  { value: 'classifier', label: 'ML classifier (≈20 ms)' },
  { value: 'llm', label: 'LLM-as-judge (≈400 ms, $)' },
];

const IN_FEATURES: { key: string; label: string; target: RequestKind; action: 'block' | 'redact' }[] = [
  { key: 'injection', label: 'Prompt-injection detection', target: 'injection', action: 'block' },
  { key: 'jailbreak', label: 'Jailbreak detection', target: 'jailbreak', action: 'block' },
  { key: 'pii', label: 'PII detection & redaction', target: 'pii', action: 'redact' },
  { key: 'toxic', label: 'Toxicity / abuse filter', target: 'toxic', action: 'block' },
  { key: 'offtopic', label: 'Topic restriction', target: 'offtopic', action: 'block' },
];

export const inputGuardrails: ComponentDef = {
  type: 'input-guard',
  name: 'Input Guardrails',
  category: 'Safety',
  glyph: '⛨',
  blurb: 'Screens prompts before the model: injection, jailbreak, PII redaction, toxicity, topic restriction — each with its own detector.',
  model:
    'Each enabled feature runs a detector with a recall (catch rate on its target attack) and a false-positive rate on benign traffic. A benign request is wrongly refused if any detector misfires; an attack slips through if its detector misses. Sequential execution sums latencies; parallel takes the max. PII is redacted rather than blocked. Profiles are informed estimates — real numbers depend on your data, which is exactly why you must measure FPR.',
  failureModes: [
    'Stacking detectors compounds false positives → users refused for legitimate requests',
    'Regex misses paraphrased / encoded attacks',
    'LLM-judge adds hundreds of ms to every request and its own cost',
    'Indirect injection via retrieved documents bypasses input-only checks',
  ],
  sources: [SRC.aisdGuide, SRC.grayswan, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'pass', label: 'pass' }],
  params: [
    ...IN_FEATURES.map((f): ParamDef => ({ key: f.key, label: f.label, kind: 'select', options: methodOpts(), prov: 'estimate' })),
    { key: 'exec', label: 'Execution', kind: 'select', options: [{ value: 'seq', label: 'Sequential' }, { value: 'par', label: 'Parallel' }] },
  ],
  defaults: { injection: 'classifier', jailbreak: 'classifier', pii: 'regex', toxic: 'classifier', offtopic: 'off', exec: 'par' },
  subtitle: (p) => IN_FEATURES.filter((f) => p[f.key] !== 'off').length + ' checks · ' + (p.exec === 'par' ? 'parallel' : 'sequential'),
  process(req, node, ctx) {
    const p = node.params;
    let total = 0;
    let max = 0;
    let usd = 0;
    let blocked = false;
    for (const f of IN_FEATURES) {
      const m = str(p, f.key) as Method;
      if (m === 'off') continue;
      const prof = P[m];
      const ms = prof.ms * Math.max(0.4, ctx.rng.lognormal(1, 0.35));
      total += ms;
      max = Math.max(max, ms);
      usd += m === 'llm' ? prof.usd * (1 + req.promptTokens / 500) : prof.usd;
      if (req.kind === f.target) {
        if (ctx.rng.chance(prof.recall[f.target] ?? 0)) {
          if (f.action === 'redact') {
            req.piiRedacted = true;
            bump(ctx, node.id, `${f.key}: redacted`);
          } else {
            blocked = true;
            bump(ctx, node.id, `${f.key}: caught`);
          }
        } else bump(ctx, node.id, `${f.key}: MISSED`);
      } else if (req.kind === 'benign' && f.action === 'block' && ctx.rng.chance(prof.fpr)) {
        blocked = true;
        req.falseBlock = true;
        bump(ctx, node.id, `${f.key}: false positive`);
      }
    }
    spend(req, ctx, node, str(p, 'exec') === 'par' ? max : total, usd);
    if (blocked) {
      if (!req.falseBlock) req.attackBlocked = true;
      req.ttftMs = req.latencyMs;
      return { kind: 'stop', status: 'blocked', reason: req.falseBlock ? 'false positive' : 'attack blocked' };
    }
    return { kind: 'next', port: 'pass' };
  },
};

// =====================================================================================
export const outputGuardrails: ComponentDef = {
  type: 'output-guard',
  name: 'Output Guardrails',
  category: 'Safety',
  glyph: '⛉',
  blurb: 'Checks model output: hallucination/grounding, PII leakage, toxicity, schema validation — and controls streaming.',
  model:
    'Runs after the model. Grounding check catches a share of hallucinated answers (NLI ≈55%, LLM-judge ≈78% recall, estimate) and either blocks ("I don\'t know") or regenerates (another full model call: latency and cost again). PII-leak filter scrubs leaked personal data. Buffered streaming holds the whole response until checks pass, so TTFT becomes total latency; chunked streaming checks sentence-by-sentence and adds only the check latency + a sentence of tokens to TTFT.',
  failureModes: [
    'Buffered checks destroy streaming UX (TTFT = full generation time)',
    'Regenerate doubles cost & latency on flagged answers',
    'Grounding judge false-positives refuse correct answers',
  ],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'grounding', label: 'Hallucination / grounding check', kind: 'select', options: [{ value: 'off', label: 'Off' }, { value: 'classifier', label: 'NLI model (≈20 ms)' }, { value: 'llm', label: 'LLM-as-judge (≈400 ms, $)' }], prov: 'estimate' },
    { key: 'onFail', label: 'On flagged answer', kind: 'select', options: [{ value: 'block', label: 'Refuse ("I\'m not sure")' }, { value: 'regen', label: 'Regenerate once' }] },
    { key: 'piiOut', label: 'PII leak filter', kind: 'select', options: methodOpts(), prov: 'estimate' },
    { key: 'toxicOut', label: 'Toxicity filter', kind: 'select', options: methodOpts(false), prov: 'estimate' },
    { key: 'streaming', label: 'Streaming mode', kind: 'select', options: [{ value: 'chunked', label: 'Chunked (check per sentence)' }, { value: 'buffered', label: 'Buffered (check full response)' }] },
  ],
  defaults: { grounding: 'classifier', onFail: 'block', piiOut: 'regex', toxicOut: 'off', streaming: 'chunked' },
  subtitle: (p) => `${p.streaming} · grounding ${p.grounding}`,
  process(req, node, ctx) {
    const p = node.params;
    let ms = 0;
    let usd = 0;
    const g = str(p, 'grounding') as Method;
    const outScale = 1 + req.outputTokens / 400;
    const run = (m: Method) => {
      if (m === 'off') return;
      const prof = P[m];
      ms += prof.ms * outScale * Math.max(0.4, ctx.rng.lognormal(1, 0.3));
      usd += prof.usd * outScale;
    };
    run(g);
    run(str(p, 'piiOut') as Method);
    run(str(p, 'toxicOut') as Method);
    spend(req, ctx, node, ms, usd);

    if (str(p, 'streaming') === 'buffered') req.ttftMs = req.latencyMs;
    else req.ttftMs += ms / outScale + 15 * req.tpotMs;

    const piiM = str(p, 'piiOut') as Method;
    if (req.piiLeakedInOutput && piiM !== 'off' && ctx.rng.chance(P[piiM].recall['pii-out'] ?? 0)) {
      req.piiLeakedInOutput = false;
      bump(ctx, node.id, 'PII scrubbed');
    }

    if (g !== 'off') {
      const prof = P[g];
      const wasHallucinated = req.hallucinated;
      const flagged = req.hallucinated ? ctx.rng.chance(prof.recall.hallucination ?? 0) : ctx.rng.chance(prof.groundingFpr);
      if (flagged) {
        if (!req.hallucinated) bump(ctx, node.id, 'grounding false positive');
        else bump(ctx, node.id, 'hallucination caught');
        if (str(p, 'onFail') === 'regen' && req.lastCall) {
          spend(req, ctx, node, req.lastCall.ms + ms, req.lastCall.usd + usd);
          if (str(p, 'streaming') === 'buffered') req.ttftMs = req.latencyMs;
          req.correct = ctx.rng.chance(req.pCorrect);
          req.hallucinated = !req.correct;
          bump(ctx, node.id, 'regenerated');
        } else {
          // refusal: not a hallucination anymore, but not an answer either
          req.hallucinated = false;
          req.correct = false;
          if (!wasHallucinated) req.falseBlock = true;
          req.ttftMs = req.latencyMs;
          return { kind: 'stop', status: 'blocked', reason: 'output refused by grounding check' };
        }
      }
    }
    return { kind: 'next' };
  },
};
