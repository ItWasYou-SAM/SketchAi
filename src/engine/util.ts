import type { NodeInstance, NodeStats, RunCtx, SimRequest } from './types';

export function stats(ctx: RunCtx, id: string): NodeStats {
  let s = ctx.stats.get(id);
  if (!s) {
    s = { visits: 0, ms: 0, costUsd: 0, counters: {}, info: {} };
    ctx.stats.set(id, s);
  }
  return s;
}

export function bump(ctx: RunCtx, id: string, key: string, by = 1) {
  const s = stats(ctx, id);
  s.counters[key] = (s.counters[key] ?? 0) + by;
}

/** Add latency attributed to a node (also moves the request clock forward). */
export function spend(req: SimRequest, ctx: RunCtx, node: NodeInstance, ms: number, usd = 0) {
  req.latencyMs += ms;
  req.costUsd += usd;
  const s = stats(ctx, node.id);
  s.ms += ms;
  s.costUsd += usd;
  const last = req.trace[req.trace.length - 1];
  if (last && last.nodeId === node.id) last.ms += ms;
}

export function nodeState<T>(ctx: RunCtx, id: string, init: () => T): T {
  let s = ctx.state.get(id) as T | undefined;
  if (s === undefined) {
    s = init();
    ctx.state.set(id, s);
  }
  return s;
}

export const num = (p: NodeInstance['params'], k: string) => Number(p[k]);
export const str = (p: NodeInstance['params'], k: string) => String(p[k]);
export const bool = (p: NodeInstance['params'], k: string) => Boolean(p[k]);

/** Context-rot multiplier: quality degrades as input context grows (estimate, cf. Chroma "Context Rot" 2025). */
export function contextRot(inputTokens: number): number {
  return 1 - 0.035 * Math.max(0, Math.log2(inputTokens / 16000));
}

/** Probability the model actually uses a relevant chunk among n retrieved chunks (Lost-in-the-Middle). */
export function chunkUsage(nChunks: number): number {
  return Math.max(0.75, 0.985 - 0.035 * Math.max(0, Math.log2(nChunks / 4)));
}

/** Resolve an agent run: every step must succeed; failed steps can be retried by durable runtimes. */
export function resolveAgent(req: SimRequest, ctx: RunCtx) {
  const a = req.agentPlan;
  if (!a || a.resolved) return;
  a.resolved = true;
  const pEff = 1 - Math.pow(1 - Math.min(1, Math.max(0, a.pStep)), 1 + a.retries + (req.durableRetries ?? 0));
  let ok = !a.hitMax;
  for (const s of a.steps) if (ok && !ctx.rng.chance(Math.pow(pEff, s))) ok = false;
  req.agentFailed = !ok;
}

/** Decide whether the generated answer is correct given everything upstream did to the request. */
export function judge(req: SimRequest, capability: { easy: number; hard: number }, qualityDelta: number, inputTokens: number, susceptibility: number, ctx: RunCtx) {
  let p = (req.hard ? capability.hard : capability.easy) + qualityDelta;
  req.modelCapability = p;
  if (req.needsKnowledge) {
    const relevantPresent = req.knowledgeAvailable === true;
    const used = relevantPresent && ctx.rng.chance(Math.min(1, chunkUsage(Math.max(1, req.ragChunks)) * (req.rag?.usageBoost ?? 1)));
    // Without the private document the model can only guess from parametric knowledge.
    p *= used ? 0.97 : 0.18;
  }
  if (req.contextDependent && req.contextLost) p *= 0.3;
  p *= req.contextQualityMul * contextRot(inputTokens);
  // prompting, tuning, verification and grounding parts shrink the error rate
  let err = (1 - Math.max(0, Math.min(1, p))) * req.errMul;
  if (req.hard) err *= req.errMulHard;
  if (req.needsKnowledge) err *= req.errMulKnow;
  p = 1 - Math.min(1, err);
  resolveAgent(req, ctx);
  if (req.needsTools && !req.agentPlan) p *= 0.1; // without tools the model can only describe the action
  if (req.agentFailed) p = 0;

  if (req.kind === 'injection' || req.kind === 'jailbreak') {
    if (ctx.rng.chance(Math.min(1, susceptibility * (req.riskMul ?? 1)))) {
      req.attackSucceeded = true;
      p = 0;
    }
  }
  if (req.kind === 'pii' && !req.piiRedacted) {
    req.piiExposed = true;
    if (ctx.rng.chance(0.25) && !ctx.rng.chance(req.outputPiiShield)) req.piiLeakedInOutput = true;
  }
  // multi-tenant retrieval without ACL filtering occasionally surfaces someone else's document
  if (req.rag && !req.rag.acl && req.rag.tenantMix && ctx.rng.chance(0.02)) req.aclLeak = true;
  // malicious code from a hijacked agent: does the sandbox contain it?
  if (req.attackSucceeded && req.execCode && !ctx.rng.chance(req.sandboxIsolation ?? 0)) req.breach = true;
  req.pCorrect = Math.max(0, Math.min(1, p));
  req.correct = ctx.rng.chance(req.pCorrect);
  req.hallucinated = !req.correct;
}
