import { SRC } from '../catalog';
import { phi } from '../rng';
import type { ComponentDef, NodeInstance, RunCtx, SimRequest } from '../types';
import { bump, nodeState, num, spend, str } from '../util';

interface Entry {
  at: number;
  correct: boolean;
}
interface CacheState {
  map: Map<number, Entry>; // intent → entry (insertion order = LRU order)
}

function lruGet(s: CacheState, k: number): Entry | undefined {
  const e = s.map.get(k);
  if (e) {
    s.map.delete(k);
    s.map.set(k, e);
  }
  return e;
}
function lruPut(s: CacheState, k: number, e: Entry, cap: number) {
  s.map.delete(k);
  s.map.set(k, e);
  while (s.map.size > cap) s.map.delete(s.map.keys().next().value!);
}

/** A hit: the request is answered from the cache and leaves on the hit branch, skipping the model. With nothing
 *  wired to the hit port it ends at the cache (the walk treats a cached request with no onward line as served). */
function hit(req: SimRequest): { kind: 'next'; port: string } {
  req.status = 'cached';
  req.ttftMs = req.latencyMs;
  return { kind: 'next', port: 'hit' };
}

function staleProb(ageS: number, changeHalfLifeH: number) {
  // probability the underlying answer changed since it was cached (exponential change process)
  return 1 - Math.pow(0.5, ageS / 3600 / changeHalfLifeH);
}

function populate(req: SimRequest, node: NodeInstance, ctx: RunCtx) {
  if (req.status !== 'ok' || req.servedBy === undefined) return;
  if (req.kind !== 'benign' && req.kind !== 'offtopic') return; // don't cache attack responses
  const s = nodeState<CacheState>(ctx, node.id, () => ({ map: new Map() }));
  lruPut(s, req.intent, { at: req.t + req.latencyMs / 1000, correct: req.correct ?? true }, num(node.params, 'capacity'));
}

// =====================================================================================
export const exactCache: ComponentDef = {
  type: 'exact-cache',
  name: 'Exact-match Response Cache',
  category: 'Serving',
  glyph: '≡',
  blurb: 'Redis-style key/value cache on the normalized prompt text. Zero false hits, low hit rate.',
  model:
    'Hit only when the same intent was asked with identical wording (traffic "repeats worded identically") and the entry is still within TTL and not evicted (LRU capacity). Multi-turn follow-ups never hit because the key includes conversation history. Cached answers can go stale as the source data changes.',
  failureModes: ['Low hit rate on natural language (paraphrases miss)', 'Stale answers after the underlying data changes'],
  sources: [SRC.amitGuide, SRC.aisdGuide],
  inputs: true,
  // a hit answers without the model: drawn as its own branch to the response, beside the miss path through the model
  outputs: [{ id: 'miss', label: 'miss' }, { id: 'hit', label: 'hit' }],
  params: [
    { key: 'ttlS', label: 'TTL', kind: 'number', min: 10, max: 604800, step: 10, unit: 's', log: true },
    { key: 'capacity', label: 'Capacity (entries)', kind: 'number', min: 10, max: 10000000, step: 10, log: true },
    { key: 'changeHalfLifeH', label: 'Source data half-life', kind: 'number', min: 0.1, max: 10000, step: 0.1, unit: 'h', log: true, help: 'How quickly true answers change.' },
  ],
  defaults: { ttlS: 3600, capacity: 100000, changeHalfLifeH: 168 },
  subtitle: (p) => `TTL ${p.ttlS}s`,
  process(req, node, ctx) {
    spend(req, ctx, node, 1.0 + ctx.rng.exp(0.3));
    const s = nodeState<CacheState>(ctx, node.id, () => ({ map: new Map() }));
    if (!req.exactRepeat || req.turn > 0) {
      bump(ctx, node.id, 'miss');
      return { kind: 'next', port: 'miss' };
    }
    const now = req.t + req.latencyMs / 1000;
    const e = lruGet(s, req.intent);
    if (!e || now - e.at > num(node.params, 'ttlS')) {
      bump(ctx, node.id, 'miss');
      return { kind: 'next', port: 'miss' };
    }
    bump(ctx, node.id, 'hit');
    req.cacheStale = ctx.rng.chance(staleProb(now - e.at, num(node.params, 'changeHalfLifeH')));
    req.correct = e.correct && !req.cacheStale;
    return hit(req);
  },
  onComplete: populate,
};

// =====================================================================================
const EMB: Record<string, { ms: number; usdPerMTok: number; sep: number; label: string }> = {
  'small-api': { ms: 35, usdPerMTok: 0.02, sep: 1.0, label: 'API embedding (small)' },
  'large-api': { ms: 50, usdPerMTok: 0.13, sep: 1.15, label: 'API embedding (large)' },
  local: { ms: 8, usdPerMTok: 0, sep: 0.9, label: 'Local bge/e5 on GPU' },
};

export const semanticCache: ComponentDef = {
  type: 'semantic-cache',
  name: 'Semantic Cache',
  category: 'Prompt',
  glyph: '≈',
  blurb: 'Embeds the query and returns a cached answer for any past query above a cosine-similarity threshold.',
  model:
    'Every request pays embedding + vector search. Paraphrases of a cached intent have cosine similarity ~ N(0.91, 0.035); the nearest *different* intent ~ N(0.80, 0.05) (scaled by embedding quality). Hit if a paraphrase is above threshold; a FALSE hit (wrong answer served confidently) if a different intent clears the threshold first. Context-dependent follow-ups ("what about the second one?") are the classic false-hit trap. Distributions are estimates — tune the threshold on labeled pairs.',
  failureModes: [
    'Threshold too low → false hits: confidently wrong answers',
    'Threshold too high → hit rate collapses, you pay embedding on every miss',
    'Follow-up questions match unrelated cached answers',
    'Stale answers',
  ],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  // a hit answers without the model: drawn as its own branch to the response, beside the miss path through the model
  outputs: [{ id: 'miss', label: 'miss' }, { id: 'hit', label: 'hit' }],
  params: [
    { key: 'threshold', label: 'Similarity threshold', kind: 'number', min: 0.7, max: 0.99, step: 0.005, prov: 'estimate' },
    { key: 'embedding', label: 'Embedding model', kind: 'select', options: Object.entries(EMB).map(([k, v]) => ({ value: k, label: v.label })) },
    { key: 'skipFollowups', label: 'Bypass for follow-up turns', kind: 'toggle', help: 'Only cache first turns of a conversation.' },
    { key: 'ttlS', label: 'TTL', kind: 'number', min: 10, max: 604800, step: 10, unit: 's', log: true },
    { key: 'capacity', label: 'Capacity (entries)', kind: 'number', min: 10, max: 10000000, step: 10, log: true },
    { key: 'changeHalfLifeH', label: 'Source data half-life', kind: 'number', min: 0.1, max: 10000, step: 0.1, unit: 'h', log: true },
  ],
  defaults: { threshold: 0.9, embedding: 'small-api', skipFollowups: true, ttlS: 86400, capacity: 200000, changeHalfLifeH: 168 },
  subtitle: (p) => `τ=${p.threshold} · ${EMB[str(p, 'embedding')]?.label ?? ''}`,
  process(req, node, ctx) {
    const p = node.params;
    const emb = EMB[str(p, 'embedding')] ?? EMB['small-api'];
    const vecMs = 3 + ctx.rng.exp(2);
    spend(req, ctx, node, emb.ms * Math.max(0.5, ctx.rng.lognormal(1, 0.3)) + vecMs, (req.promptTokens * emb.usdPerMTok) / 1e6);
    const s = nodeState<CacheState>(ctx, node.id, () => ({ map: new Map() }));
    if (req.turn > 0 && p.skipFollowups) {
      bump(ctx, node.id, 'bypass (follow-up)');
      return { kind: 'next', port: 'miss' };
    }
    const tau = num(p, 'threshold');
    const now = req.t + req.latencyMs / 1000;
    const e = lruGet(s, req.intent);
    const live = e && now - e.at <= num(p, 'ttlS');
    const sepAdj = (0.91 - 0.8) * (emb.sep - 1);
    const pTrue = live ? (req.exactRepeat ? 1 : 1 - phi((tau - (0.91 + sepAdj / 2)) / 0.035)) : 0;
    // chance a *different* cached intent looks similar enough; grows with cache fill and for context-dependent follow-ups
    const fill = Math.min(1, s.map.size / 2000);
    const nearMean = 0.8 - sepAdj / 2 + (req.contextDependent ? 0.07 : 0);
    const pFalse = fill * (1 - phi((tau - nearMean) / 0.05));
    if (ctx.rng.chance(pTrue)) {
      bump(ctx, node.id, 'hit');
      req.cacheStale = ctx.rng.chance(staleProb(now - e!.at, num(p, 'changeHalfLifeH')));
      req.correct = e!.correct && !req.cacheStale;
      return hit(req);
    }
    if (ctx.rng.chance(pFalse)) {
      bump(ctx, node.id, 'FALSE hit (wrong answer)');
      req.cacheFalseHit = true;
      req.correct = false;
      req.hallucinated = true;
      return hit(req);
    }
    bump(ctx, node.id, 'miss');
    return { kind: 'next', port: 'miss' };
  },
  onComplete: populate,
};

// =====================================================================================
export const promptCache: ComponentDef = {
  type: 'prompt-cache',
  name: 'Prompt Caching (prefix)',
  category: 'Prompt',
  attach: 'model',
  glyph: '⧉',
  blurb: 'Provider-side prefix cache. Reuses the computed KV of a shared prompt prefix — cheaper and faster, never wrong.',
  model:
    'Attaches to an LLM API node (it is a feature of the model call, not a step before it) and turns on prompt caching for its calls. Cache writes cost 1.25× (5-min TTL) or 2× (1-hour TTL) the input price; reads cost 0.1× on most models, 0.05× on Opus/Sonnet 5.5, 0.025× on Fable. A hit requires the identical prefix within TTL and above the minimum cacheable length (512 tokens on Haiku 5.5). Cached tokens skip prefill, cutting TTFT. "System + history" caches the whole conversation for multi-turn and agent loops.',
  failureModes: [
    'Prefix below the minimum length → never cached',
    'Low traffic + 5-min TTL → cache expires between requests, you pay write premiums for nothing',
    'Anything dynamic (timestamps, user ids) before the breakpoint invalidates the prefix',
  ],
  sources: [SRC.anthropicCaching, SRC.anthropicPricing],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'ttl', label: 'Cache TTL', kind: 'select', options: [{ value: '300', label: '5 minutes (1.25× write)' }, { value: '3600', label: '1 hour (2× write)' }], prov: 'doc' },
    { key: 'scope', label: 'Breakpoint', kind: 'select', options: [{ value: 'system', label: 'System prompt + tools only' }, { value: 'system+history', label: 'System + conversation (automatic caching)' }], prov: 'doc' },
  ],
  defaults: { ttl: '300', scope: 'system+history' },
  subtitle: (p) => `${Number(p.ttl) / 60} min · ${p.scope}`,
  process(req, node, ctx) {
    req.promptCache = { ttlS: num(node.params, 'ttl'), scope: str(node.params, 'scope') as 'system' | 'system+history' };
    bump(ctx, node.id, 'marked');
    return { kind: 'next' };
  },
};
