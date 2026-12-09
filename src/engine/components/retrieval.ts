import { SRC } from '../catalog';
import type { ComponentDef } from '../types';
import { SERVICE_FAULT_DEFAULTS, serviceFault, serviceFaultParams, serviceSlowdown } from '../faults';
import { bool, bump, num, spend, str } from '../util';
import { candidatesK, finalizeRetrieval, ragOf } from './primitives';

const EMB: Record<string, { ms: number; usdPerMTok: number; failMul: number; label: string }> = {
  'small-api': { ms: 35, usdPerMTok: 0.02, failMul: 1.0, label: 'API embedding (small)' },
  'large-api': { ms: 50, usdPerMTok: 0.13, failMul: 0.85, label: 'API embedding (large)' },
  local: { ms: 8, usdPerMTok: 0, failMul: 1.1, label: 'Local bge/e5 on GPU' },
};

const CHUNKING: Record<string, { failMul: number; label: string }> = {
  fixed: { failMul: 1.15, label: 'Fixed-size' },
  recursive: { failMul: 1.0, label: 'Recursive (structure-aware)' },
  semantic: { failMul: 0.92, label: 'Semantic boundaries' },
  contextual: { failMul: 0.649, label: 'Contextual (Anthropic): chunk + LLM context' }, // 5.7% → 3.7%
  hierarchical: { failMul: 0.85, label: 'Hierarchical: section summaries → chunks' }, // estimate (RAPTOR-style)
};
/** Hierarchical search narrows to the best sections first: a second search, and better odds on broad questions (estimate). */
const HIER_GLOBAL_MUL = 0.75;

export const retriever: ComponentDef = {
  type: 'retriever',
  name: 'Configurable Retriever',
  category: 'Retrieval',
  glyph: '⌕',
  blurb: 'Embeds the query and fetches top-K chunks from a vector index (HNSW / IVF / flat), optionally fused with BM25.',
  model:
    'Retrieval failure (relevant chunk not in top-K) is anchored on Anthropic\'s Contextual Retrieval measurements: 5.7% at top-20 with standard chunks, 3.7% with contextual chunks, 2.9% adding BM25 hybrid. Hierarchical chunking searches section summaries first, then chunks inside the best sections: a second search (~1.5× search latency), ~15% fewer misses and some help on broad questions (estimates, RAPTOR-style). It scales with K as (20/K)^0.55, with chunk size (U-shaped around ~512 tokens), embedding quality and ANN recall (HNSW ef). Retrieved chunks are added to the prompt (cost + latency), and the model\'s chance of actually using the relevant chunk drops as more chunks are stuffed in (Lost in the Middle).',
  failureModes: [
    'Small K → relevant chunk missing → model guesses (hallucination)',
    'Large K → long prompts: cost, latency and lost-in-the-middle',
    'Dense-only search misses exact identifiers (SKUs, error codes) — add BM25',
    'Low HNSW ef → ANN recall loss you never see in logs',
  ],
  sources: [SRC.contextualRetrieval, SRC.lostMiddle, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'embedding', label: 'Embedding model', kind: 'select', options: Object.entries(EMB).map(([k, v]) => ({ value: k, label: v.label })) },
    { key: 'chunking', label: 'Chunking', kind: 'select', options: Object.entries(CHUNKING).map(([k, v]) => ({ value: k, label: v.label })), prov: 'benchmark' },
    { key: 'chunkSize', label: 'Chunk size', kind: 'number', min: 64, max: 4096, step: 64, unit: 'tok', log: true },
    { key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 200, step: 1, log: true },
    { key: 'hybrid', label: 'Hybrid search (BM25 + vector, RRF)', kind: 'toggle', prov: 'benchmark' },
    { key: 'index', label: 'Index', kind: 'select', options: [{ value: 'hnsw', label: 'HNSW' }, { value: 'ivf', label: 'IVF-PQ' }, { value: 'flat', label: 'Flat (exact)' }] },
    { key: 'ef', label: 'HNSW ef_search', kind: 'number', min: 8, max: 512, step: 8, log: true },
    { key: 'corpus', label: 'Corpus size (chunks)', kind: 'number', min: 1000, max: 1000000000, step: 1000, log: true },
    ...serviceFaultParams(),
  ],
  defaults: { embedding: 'small-api', chunking: 'recursive', chunkSize: 512, topK: 8, hybrid: false, index: 'hnsw', ef: 64, corpus: 2000000, ...SERVICE_FAULT_DEFAULTS },
  subtitle: (p) => `top-${p.topK} · ${p.chunkSize} tok · ${p.hybrid ? 'hybrid' : 'dense'}`,
  process(req, node, ctx) {
    const p = node.params;
    if (req.rag?.down) return { kind: 'next' }; // search already failed open
    const fault = serviceFault(req, node, ctx, 'vector DB');
    if (fault) return fault;
    const emb = EMB[str(p, 'embedding')] ?? EMB['small-api'];
    const corpus = num(p, 'corpus');
    const idx = str(p, 'index');
    const ef = num(p, 'ef');
    let searchMs: number;
    let annRecall: number;
    if (idx === 'flat') {
      searchMs = 2 + (corpus / 1e6) * 45;
      annRecall = 1;
    } else if (idx === 'ivf') {
      searchMs = 4 + Math.log10(corpus) * 1.5;
      annRecall = 0.93;
    } else {
      searchMs = 1 + Math.log2(corpus) * 0.12 * Math.sqrt(ef / 16);
      annRecall = 1 - 0.1 * Math.pow(16 / ef, 1.2) * 0.6;
    }
    let ms = emb.ms * Math.max(0.5, ctx.rng.lognormal(1, 0.3)) + searchMs * Math.max(0.5, ctx.rng.lognormal(1, 0.3));
    const hybrid = bool(p, 'hybrid');
    if (hybrid) ms = Math.max(ms, 25 + ctx.rng.exp(8)) + 3; // BM25 in parallel + RRF fusion
    const hier = str(p, 'chunking') === 'hierarchical';
    if (hier) ms += searchMs * Math.max(0.5, ctx.rng.lognormal(1, 0.3)) + 4; // pick sections, then search chunks inside them
    spend(req, ctx, node, ms, (req.promptTokens * emb.usdPerMTok) / 1e6);
    serviceSlowdown(req, node, ctx, ms);

    const r = ragOf(req);
    r.chunked = true;
    r.chunkTokens = num(p, 'chunkSize');
    r.chunkFailMul = CHUNKING[str(p, 'chunking')]?.failMul ?? 1;
    r.embedded = true;
    r.embedFailMul = emb.failMul;
    if (hier) r.kindMul = { ...r.kindMul, global: (r.kindMul?.global ?? 1) * HIER_GLOBAL_MUL };
    r.dense = { ms, annRecall, k: num(p, 'topK') };
    if (hybrid) {
      r.sparse = { ms: 25, k: num(p, 'topK') };
      r.fused = true;
    }
    finalizeRetrieval(req, ctx, node.id);
    return { kind: 'next' };
  },
};

// =====================================================================================
const RERANK: Record<string, { baseMs: number; perDocMs: number; usd: number; miss: number; label: string }> = {
  'cross-small': { baseMs: 15, perDocMs: 0.8, usd: 0, miss: 0.035, label: 'MiniLM cross-encoder (self-hosted)' },
  'cross-large': { baseMs: 40, perDocMs: 2.2, usd: 0, miss: 0.02, label: 'bge-reranker-large (self-hosted)' },
  api: { baseMs: 90, perDocMs: 1.2, usd: 0.002, miss: 0.016, label: 'Rerank API (~$2 / 1k searches)' },
  llm: { baseMs: 700, perDocMs: 6, usd: 0.0004, miss: 0.012, label: 'LLM listwise reranker' },
};

export const reranker: ComponentDef = {
  type: 'reranker',
  name: 'Reranker',
  category: 'Retrieval',
  glyph: '⇅',
  blurb: 'Re-scores retrieved candidates with a cross-encoder and keeps the best N — retrieve wide, prompt narrow.',
  model:
    'Takes the K candidates from the retriever and keeps top-N. Latency grows linearly with candidates (guide: K=20 ≈120 ms, K=50 ≈180 ms, K=100 ≈280 ms for cross-encoders incl. retrieval). The chance the relevant chunk survives the cut is high but not perfect and improves with better rerankers. Fewer, better chunks in the prompt cut cost and lift lost-in-the-middle usage — Anthropic measured top-20 failure dropping from 2.9% to 1.9% with reranking.',
  failureModes: ['Reranking a tiny K cannot recover what retrieval missed', 'LLM rerankers add ~1 s', 'N too small drops relevant context'],
  sources: [SRC.contextualRetrieval, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'model', label: 'Reranker', kind: 'select', options: Object.entries(RERANK).map(([k, v]) => ({ value: k, label: v.label })), prov: 'benchmark' },
    { key: 'topN', label: 'Keep top-N', kind: 'number', min: 1, max: 50, step: 1 },
  ],
  defaults: { model: 'cross-large', topN: 5 },
  subtitle: (p) => `${RERANK[str(p, 'model')]?.label.split(' (')[0]} → top-${p.topN}`,
  process(req, node, ctx) {
    const r = RERANK[str(node.params, 'model')] ?? RERANK['cross-large'];
    const st = req.rag;
    if (st?.down) return { kind: 'next' }; // search failed open: nothing to rerank
    if (st && !st.finalized) {
      // part-by-part pipeline: record the cut; the outcome is resolved when the context is consumed
      const K = candidatesK(st);
      if (K === 0) {
        ctx.warnings.add(`${node.id}: reranker has no search upstream`);
        return { kind: 'next' };
      }
      const N = Math.min(K, num(node.params, 'topN'));
      spend(req, ctx, node, (r.baseMs + r.perDocMs * K) * Math.max(0.5, ctx.rng.lognormal(1, 0.25)), r.usd);
      st.rerank = { miss: Math.min(0.9, r.miss * Math.pow(5 / N, 0.8)), n: N };
      bump(ctx, node.id, 'reranked');
      return { kind: 'next' };
    }
    finalizeRetrieval(req, ctx, node.id);
    const K = Math.max(1, req.ragChunks);
    const N = Math.min(K, num(node.params, 'topN'));
    if (req.ragChunks === 0) {
      ctx.warnings.add(`${node.id}: reranker has no retriever upstream`);
      return { kind: 'next' };
    }
    spend(req, ctx, node, (r.baseMs + r.perDocMs * K) * Math.max(0.5, ctx.rng.lognormal(1, 0.25)), r.usd);
    if (req.knowledgeAvailable === true) {
      const miss = r.miss * Math.pow(5 / N, 0.8);
      if (ctx.rng.chance(Math.min(0.9, miss))) {
        req.knowledgeAvailable = false;
        req.retrievalFailed = true;
        bump(ctx, node.id, 'relevant chunk dropped');
      } else bump(ctx, node.id, 'kept relevant');
    }
    req.ragChunks = N;
    req.retrievedTokens = N * req.ragChunkTokens;
    return { kind: 'next' };
  },
};

// =====================================================================================
export const queryRewriter: ComponentDef = {
  type: 'query-rewrite',
  name: 'Query Rewriter / HyDE',
  category: 'Retrieval',
  glyph: '✎',
  blurb: 'A small LLM rewrites the query (resolving follow-ups, adding a hypothetical answer) before retrieval.',
  model:
    'One extra small-model call (~0.3–0.6 s, Haiku-class pricing). Resolves context-dependent follow-ups into standalone queries (removes the 3× retrieval-failure penalty for follow-ups) and reduces retrieval failure by ~20% overall (estimate; HyDE/multi-query gains vary by corpus).',
  failureModes: ['Adds latency to every request', 'Rewrites can drift from user intent'],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'mode', label: 'Mode', kind: 'select', options: [{ value: 'rewrite', label: 'Standalone rewrite' }, { value: 'hyde', label: 'HyDE (hypothetical document)' }, { value: 'multi', label: 'Multi-query (3 variants)' }] }],
  defaults: { mode: 'rewrite' },
  subtitle: (p) => String(p.mode),
  process(req, node, ctx) {
    const mode = str(node.params, 'mode');
    const out = mode === 'hyde' ? 200 : mode === 'multi' ? 90 : 40;
    const ms = 350 + (out / 150) * 1000;
    const usd = ((req.promptTokens + req.historyTokens * 0.3 + 300) * 0.1 + out * 0.5) / 1e6;
    spend(req, ctx, node, ms * Math.max(0.5, ctx.rng.lognormal(1, 0.25)), usd);
    let boost = mode === 'hyde' ? 0.78 : mode === 'multi' ? 0.72 : 0.85;
    if (req.contextDependent) boost /= 3; // follow-up becomes standalone
    req.retrievalBoost *= boost;
    bump(ctx, node.id, 'rewrites');
    return { kind: 'next' };
  },
};
