// Low-level building blocks for the learning path. Retrieval is assembled from parts that each
// contribute latency and a measured effect on retrieval failure; the failure is resolved once,
// when the retrieved context is first consumed (reranker, model, or stage output).
import { SRC } from '../catalog';
import type { ComponentDef, NodeInstance, RunCtx, SimRequest } from '../types';
import { SERVICE_FAULT_DEFAULTS, serviceFault, serviceFaultParams, serviceSlowdown } from '../faults';
import { bool, bump, num, spend, str } from '../util';
import { contextManager } from './context';

export interface RagState {
  docType: 'prose' | 'technical' | 'mixed';
  chunkTokens: number;
  chunkFailMul: number;
  embedFailMul: number;
  embedded: boolean;
  dense: { ms: number; annRecall: number; k: number } | null;
  sparse: { ms: number; k: number } | null;
  fused: boolean;
  finalized: boolean;
  chunked: boolean;
  /** Knowledge graph built at ingestion (entity/relation extraction): share of facts captured. */
  kg: { recall: number } | null;
  graphQuery: { hops: number } | null;
  community: boolean; // GraphRAG community summaries for global questions
  web: boolean; // live web search for questions newer than the corpus
  iterative: boolean; // agentic multi-round retrieval
  corrective: boolean; // CRAG: grade results, fall back to web on a miss
  denseBoost: number; // extra multiplier on failure from the dense method (ColBERT < 1)
  rerank?: { miss: number; n: number };
  kindMul?: Partial<Record<'lookup' | 'multihop' | 'global' | 'fresh', number>>; // extra failure multipliers per question type
  usageBoost?: number; // context assembly: better use of retrieved chunks
  tokMul?: number; // context compression of retrieved passages
  acl?: boolean; // ACL-aware retrieval
  tenantMix?: boolean; // index shared across users/tenants
  sparseSemantic: boolean; // learned sparse (SPLADE) handles paraphrases
  down?: boolean; // a retrieval service failed and the request carried on without context
}

export function candidatesK(r: RagState): number {
  const d = r.dense && r.embedded ? r.dense.k : 0;
  const s = r.sparse ? r.sparse.k : 0;
  return d && s && r.fused ? Math.max(d, s, Math.round((d + s) * 0.75)) : Math.max(d, s);
}

export function ragOf(req: SimRequest): RagState {
  if (!req.rag)
    req.rag = {
      docType: 'mixed', chunkTokens: 512, chunkFailMul: 1.15, embedFailMul: 1, embedded: false, dense: null, sparse: null, fused: false, finalized: false, chunked: false,
      kg: null, graphQuery: null, community: false, web: false, iterative: false, corrective: false, denseBoost: 1, sparseSemantic: false,
    };
  return req.rag;
}

/**
 * Resolve whether the relevant chunk made it into the candidate set. Anchored on Anthropic's
 * Contextual Retrieval numbers (top-20 failure 5.7% → 3.7% contextual → 2.9% + BM25 hybrid).
 */
export function finalizeRetrieval(req: SimRequest, ctx: RunCtx, nodeId: string) {
  const r = req.rag;
  if (!r || r.finalized) return;
  r.finalized = true;
  const useDense = !!r.dense && r.embedded;
  const useSparse = !!r.sparse && (r.fused || !useDense);
  let k = 0;
  let fail = 1;
  if (useDense || useSparse) {
    let f20 = 0.057 * r.chunkFailMul;
    if (useDense && useSparse) {
      f20 *= r.chunkFailMul < 0.7 ? 2.9 / 3.7 : 0.85; // hybrid
    } else if (useDense) {
      f20 *= r.embedFailMul * r.denseBoost;
      if (r.docType === 'technical') f20 *= 1.6; // dense misses exact identifiers
      else if (r.docType === 'mixed') f20 *= 1.2;
    } else if (r.sparseSemantic) {
      f20 *= r.docType === 'prose' ? 1.15 : r.docType === 'mixed' ? 1.05 : 0.9; // learned sparse expands terms
    } else {
      f20 *= r.docType === 'prose' ? 1.9 : r.docType === 'mixed' ? 1.4 : 0.95; // keyword-only misses paraphrases
    }
    if (useDense && useSparse) f20 *= Math.min(1, r.embedFailMul);
    f20 *= 1 + 0.35 * Math.pow(Math.log2(r.chunkTokens / 512), 2);
    if (req.contextDependent) f20 *= 3;
    f20 *= req.retrievalBoost;
    k = Math.max(r.dense?.k ?? 0, r.sparse?.k ?? 0);
    if (useDense && useSparse) k = Math.max(k, Math.round(((r.dense?.k ?? 0) + (r.sparse?.k ?? 0)) * 0.75));
    const fK = Math.min(0.95, f20 * Math.pow(20 / Math.max(1, k), 0.55));
    const ann = useDense ? r.dense!.annRecall : 1;
    fail = 1 - (1 - fK) * (0.5 + 0.5 * ann);
  }
  if (!r.chunked && (useDense || useSparse)) {
    fail = Math.min(1, fail * 2.2 + 0.05); // indexing whole documents: relevant passage drowned in noise
    r.chunkTokens = 3000;
  }
  // the reranker keeps N of K candidates and occasionally drops the relevant one
  if (r.rerank && (useDense || useSparse)) {
    fail = 1 - (1 - fail) * (1 - r.rerank.miss);
    k = r.rerank.n;
  }
  const chunkSearch = useDense || useSparse;
  // ---- question type: what a single top-K chunk lookup can and cannot answer (estimates; see sources)
  const graphFail = r.kg && r.graphQuery ? 1 - r.kg.recall * (r.graphQuery.hops >= 2 ? 0.92 : 0.6) : 1;
  switch (req.qkind) {
    case 'lookup':
      if (!chunkSearch && r.kg && r.graphQuery) fail = 0.35; // graphs hold entities and relations, not passages
      break;
    case 'multihop': {
      // one retrieval round rarely brings back every fact in the chain
      let mh = chunkSearch ? Math.min(0.95, fail * 2.5 + 0.3) : 1;
      if (r.iterative) mh *= 0.45;
      fail = Math.min(mh, graphFail);
      break;
    }
    case 'global': {
      // "what are the main themes across all docs?" — top-K chunks cannot summarise a corpus
      let g = chunkSearch ? 0.8 : 1;
      if (r.iterative) g = Math.min(g, 0.6);
      if (r.community && r.kg) g = Math.min(g, 0.12 + (1 - r.kg.recall) * 0.5);
      fail = g;
      break;
    }
    case 'fresh':
      fail = r.web ? 0.08 : chunkSearch ? 0.9 : 1; // the corpus predates the question
      break;
  }
  if (r.kindMul?.[req.qkind] !== undefined) fail *= r.kindMul[req.qkind]!;
  if (r.corrective && fail < 1) fail *= r.web ? 0.45 : 0.75; // grader catches misses and retries / goes to web
  if (r.web && req.qkind === 'fresh') k = Math.max(k, 5);
  if (r.down) k = 0; // a search service failed open: nothing reached the prompt
  const ok = !r.down && (chunkSearch || (r.kg && r.graphQuery) || r.web) && !ctx.rng.chance(Math.min(1, fail));
  req.ragChunks = r.down ? 0 : Math.max(k, r.graphQuery ? 4 : 0);
  req.ragChunkTokens = r.chunkTokens;
  req.retrievedTokens = Math.round(k * r.chunkTokens * (r.tokMul ?? 1));
  if (req.needsKnowledge) {
    req.knowledgeAvailable = !!ok;
    req.retrievalFailed = !ok;
    bump(ctx, nodeId, ok ? 'relevant chunk retrieved' : 'retrieval MISS');
    if (!ok) bump(ctx, nodeId, `miss: ${req.qkind}`);
  }
}

// ===================================================================================== retrieval parts
export const docs: ComponentDef = {
  type: 'docs',
  name: 'Knowledge Base',
  category: 'Ingestion',
  glyph: '▤',
  blurb: 'Your private documents. Their shape decides which retrieval methods work.',
  model: 'Marks the request as searching this corpus. Technical docs (APIs, error codes, SKUs) defeat dense-only search — exact identifiers embed poorly — while prose defeats keyword-only search, which misses paraphrases.',
  failureModes: ['Dense-only search on technical docs misses exact identifiers', 'BM25-only search on prose misses paraphrases'],
  sources: [SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'docType', label: 'Document type', kind: 'select', options: [{ value: 'prose', label: 'Prose (policies, articles)' }, { value: 'mixed', label: 'Mixed' }, { value: 'technical', label: 'Technical (APIs, error codes, SKUs)' }] }],
  defaults: { docType: 'mixed' },
  subtitle: (p) => `${p.docType} documents`,
  process(req, node, ctx) {
    ragOf(req).docType = str(node.params, 'docType') as RagState['docType'];
    bump(ctx, node.id, 'queries');
    return { kind: 'next' };
  },
};

const CHUNK: Record<string, { mul: number; label: string }> = {
  fixed: { mul: 1.15, label: 'Fixed-size' },
  recursive: { mul: 1.0, label: 'Recursive (structure-aware)' },
  semantic: { mul: 0.92, label: 'Semantic boundaries' },
  contextual: { mul: 0.649, label: 'Contextual (LLM-written chunk context)' },
};

export const chunker: ComponentDef = {
  type: 'chunker',
  name: 'Chunker',
  category: 'Ingestion',
  glyph: '✂',
  blurb: 'Splits documents into passages at ingestion time. The single biggest lever on retrieval quality.',
  model:
    'Ingestion-time, so it adds no query latency. Strategy multiplies retrieval failure: fixed 1.15×, recursive 1.0×, semantic 0.92×, contextual 0.65× (Anthropic: 5.7% → 3.7%). Size is U-shaped around ~512 tokens: small chunks lose context, large ones dilute the match and bloat the prompt. Overlap reduces boundary splits.',
  failureModes: ['No chunker: whole documents are indexed and the answer drowns', 'Tiny chunks lose meaning; huge chunks blow up prompt cost'],
  sources: [SRC.contextualRetrieval, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'strategy', label: 'Strategy', kind: 'select', options: Object.entries(CHUNK).map(([k, v]) => ({ value: k, label: v.label })), prov: 'benchmark' },
    { key: 'size', label: 'Chunk size', kind: 'number', min: 64, max: 4096, step: 64, unit: 'tok', log: true, prov: 'estimate' },
    { key: 'overlap', label: 'Overlap', kind: 'number', min: 0, max: 50, step: 5, unit: '%', prov: 'estimate' },
  ],
  defaults: { strategy: 'fixed', size: 512, overlap: 0 },
  subtitle: (p) => `${p.strategy} · ${p.size} tok · ${p.overlap}% overlap`,
  process(req, node) {
    const r = ragOf(req);
    const ov = Math.min(25, num(node.params, 'overlap'));
    r.chunked = true;
    r.chunkTokens = num(node.params, 'size');
    r.chunkFailMul = (CHUNK[str(node.params, 'strategy')]?.mul ?? 1) * (1 - 0.12 * (ov / 25));
    return { kind: 'next' };
  },
};

const EMB: Record<string, { ms: number; usdPerMTok: number; failMul: number; label: string }> = {
  'small-api': { ms: 35, usdPerMTok: 0.02, failMul: 1.0, label: 'API embedding (small)' },
  'large-api': { ms: 50, usdPerMTok: 0.13, failMul: 0.85, label: 'API embedding (large)' },
  local: { ms: 8, usdPerMTok: 0, failMul: 1.1, label: 'Local bge/e5 on GPU' },
};

export const embedder: ComponentDef = {
  type: 'embedder',
  name: 'Embedder',
  category: 'Retrieval',
  glyph: '⌬',
  blurb: 'Turns the query into a vector. Required before a vector index can search.',
  model: 'Adds query-embedding latency and cost per request. Better embedding models separate relevant from irrelevant passages better (lower failure). An embedding cache skips the call for identical repeated queries.',
  failureModes: ['Vector index without an embedder cannot search', 'Bigger models cost latency on every query'],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'model', label: 'Model', kind: 'select', options: Object.entries(EMB).map(([k, v]) => ({ value: k, label: v.label })), prov: 'estimate' },
    { key: 'cache', label: 'Embedding cache', kind: 'toggle' },
    ...serviceFaultParams(),
  ],
  defaults: { model: 'small-api', cache: false, ...SERVICE_FAULT_DEFAULTS },
  subtitle: (p) => EMB[str(p, 'model')]?.label ?? '',
  process(req, node, ctx) {
    const e = EMB[str(node.params, 'model')] ?? EMB['small-api'];
    const r = ragOf(req);
    if (r.down) return { kind: 'next' }; // search already failed open
    if (bool(node.params, 'cache') && req.exactRepeat) {
      spend(req, ctx, node, 0.8);
      bump(ctx, node.id, 'cache hit');
    } else {
      const fault = serviceFault(req, node, ctx, 'embedding API');
      if (fault) return fault;
      const ms = e.ms * Math.max(0.5, ctx.rng.lognormal(1, 0.3));
      spend(req, ctx, node, ms, (req.promptTokens * e.usdPerMTok) / 1e6);
      serviceSlowdown(req, node, ctx, ms);
    }
    r.embedded = true;
    r.embedFailMul = e.failMul;
    return { kind: 'next' };
  },
};

export const vectorIndex: ComponentDef = {
  type: 'vector-index',
  name: 'Vector Index',
  category: 'Retrieval',
  glyph: '⌕',
  blurb: 'Approximate nearest-neighbour search over chunk embeddings (HNSW / IVF / flat).',
  model: 'Search latency scales with corpus size and index type; HNSW recall rises with ef_search at the cost of latency. Returns top-K candidates — retrieval failure falls as (20/K)^0.55, but every extra chunk lands in the prompt.',
  failureModes: ['Needs an Embedder upstream', 'Low ef → silent recall loss', 'Flat index is exact but linear in corpus size'],
  sources: [SRC.contextualRetrieval, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    { key: 'index', label: 'Index', kind: 'select', options: [{ value: 'hnsw', label: 'HNSW' }, { value: 'ivf', label: 'IVF-PQ' }, { value: 'flat', label: 'Flat (exact)' }] },
    { key: 'ef', label: 'HNSW ef_search', kind: 'number', min: 8, max: 512, step: 8, log: true },
    { key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 200, step: 1, log: true },
    { key: 'corpus', label: 'Corpus size (chunks)', kind: 'number', min: 1000, max: 1000000000, step: 1000, log: true },
    ...serviceFaultParams(),
  ],
  defaults: { index: 'hnsw', ef: 32, topK: 5, corpus: 2000000, ...SERVICE_FAULT_DEFAULTS },
  subtitle: (p) => `${String(p.index).toUpperCase()} · top-${p.topK}`,
  process(req, node, ctx) {
    const r = ragOf(req);
    const p = node.params;
    const corpus = num(p, 'corpus');
    const ef = num(p, 'ef');
    const idx = str(p, 'index');
    let ms: number;
    let ann: number;
    if (idx === 'flat') {
      ms = 2 + (corpus / 1e6) * 45;
      ann = 1;
    } else if (idx === 'ivf') {
      ms = 4 + Math.log10(corpus) * 1.5;
      ann = 0.93;
    } else {
      ms = 1 + Math.log2(corpus) * 0.12 * Math.sqrt(ef / 16);
      ann = 1 - 0.06 * Math.pow(16 / ef, 1.2);
    }
    if (r.down) return { kind: 'next' }; // an earlier search step already failed open
    if (!r.embedded) {
      ctx.warnings.add(`${node.id}: Vector Index has no Embedder upstream — it cannot search.`);
      bump(ctx, node.id, 'no query vector');
      return { kind: 'next' };
    }
    const fault = serviceFault(req, node, ctx, 'vector DB');
    if (fault) return fault;
    ms *= Math.max(0.5, ctx.rng.lognormal(1, 0.3));
    spend(req, ctx, node, ms);
    serviceSlowdown(req, node, ctx, Math.max(ms, 20));
    r.dense = { ms, annRecall: ann, k: num(p, 'topK') };
    bump(ctx, node.id, 'searches');
    return { kind: 'next' };
  },
};

export const bm25: ComponentDef = {
  type: 'bm25',
  name: 'BM25 Keyword Index',
  category: 'Retrieval',
  glyph: '#',
  blurb: 'Classic inverted-index keyword search. Catches exact identifiers that embeddings blur.',
  model: 'Runs in parallel with the vector index when both are used (latency = the slower of the two). On its own it misses paraphrases; combined through Fusion it reduces failure (Anthropic: 3.7% → 2.9% with contextual chunks). Without a Fusion node after both indexes, its results are discarded.',
  failureModes: ['Keyword-only search misses synonyms and paraphrases', 'Without Fusion, hybrid results are thrown away'],
  sources: [SRC.contextualRetrieval, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 200, step: 1, log: true }],
  defaults: { topK: 20 },
  subtitle: (p) => `top-${p.topK}`,
  process(req, node, ctx) {
    const r = ragOf(req);
    const ms = (22 + ctx.rng.exp(8)) * 1;
    // parallel with dense search: only pay the difference
    spend(req, ctx, node, r.dense ? Math.max(0, ms - r.dense.ms) : ms);
    r.sparse = { ms, k: num(node.params, 'topK') };
    bump(ctx, node.id, 'searches');
    return { kind: 'next' };
  },
};

export const fusion: ComponentDef = {
  type: 'fusion',
  name: 'Fusion (RRF)',
  category: 'Retrieval',
  glyph: '⋈',
  blurb: 'Merges dense and keyword results with Reciprocal Rank Fusion.',
  model: 'Combines both candidate lists (≈1–5 ms). Only useful after both a Vector Index and a BM25 index.',
  failureModes: ['Pointless with a single index'],
  sources: [SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [],
  defaults: {},
  process(req, node, ctx) {
    const r = ragOf(req);
    spend(req, ctx, node, 2 + ctx.rng.exp(1));
    if (r.dense && r.sparse) {
      r.fused = true;
      bump(ctx, node.id, 'fused');
    } else {
      ctx.warnings.add(`${node.id}: Fusion needs both a Vector Index and a BM25 index upstream.`);
      bump(ctx, node.id, 'nothing to fuse');
    }
    return { kind: 'next' };
  },
};

// ===================================================================================== context parts
function ctxPart(type: string, name: string, glyph: string, strategy: string, blurb: string, params: ComponentDef['params'], defaults: ComponentDef['defaults'], failureModes: string[]): ComponentDef {
  return {
    type,
    name,
    category: 'Prompt',
    glyph,
    blurb,
    model: contextManager.model,
    failureModes,
    sources: contextManager.sources,
    inputs: true,
    outputs: [{ id: 'out' }],
    params,
    defaults,
    subtitle: (p) => Object.entries(p).filter(([k]) => k !== 'longRange').map(([k, v]) => `${k} ${v}`).join(' · '),
    process: (req, node: NodeInstance, ctx) => contextManager.process!(req, { ...node, params: { ...contextManager.defaults, ...node.params, strategy } }, ctx),
  };
}
const LR = { key: 'longRange', label: 'Follow-ups referencing old turns', kind: 'number' as const, min: 0, max: 100, step: 1, unit: '%', prov: 'estimate' as const };

export const ctxWindow = ctxPart('ctx-window', 'Sliding Window', '▭', 'window', 'Keeps only the last K turns of conversation.', [{ key: 'k', label: 'Turns kept (K)', kind: 'number', min: 1, max: 50, step: 1 }, LR], { k: 6, longRange: 20 }, ['Forgets constraints set early in the chat']);
export const ctxBudget = ctxPart('ctx-budget', 'Token Budget', '⊟', 'budget', 'Truncates history to a fixed token budget, newest first.', [{ key: 'budget', label: 'Budget', kind: 'number', min: 500, max: 900000, step: 500, unit: 'tok', log: true }, LR], { budget: 8000, longRange: 20 }, ['Hard cut-offs drop whatever is oldest']);
export const ctxSummary = ctxPart('ctx-summary', 'Rolling Summarizer', '≋', 'summary', 'Keeps recent turns verbatim and compresses older ones into a summary (extra small-model call).', [{ key: 'k', label: 'Recent turns kept', kind: 'number', min: 1, max: 50, step: 1 }, { key: 'summaryTokens', label: 'Summary size', kind: 'number', min: 100, max: 8000, step: 50, unit: 'tok' }, { key: 'async', label: 'Summarize off the request path', kind: 'toggle' }, LR], { k: 6, summaryTokens: 600, async: true, longRange: 20 }, ['Summaries drop specifics', 'Synchronous summarization spikes latency']);
export const ctxMemory = ctxPart('ctx-memory', 'Vector Memory', '◈', 'memory', 'Stores facts from past turns and retrieves the relevant ones (mem0-style).', [{ key: 'summaryTokens', label: 'Memory tokens injected', kind: 'number', min: 100, max: 8000, step: 50, unit: 'tok' }, LR], { summaryTokens: 600, longRange: 20 }, ['Retrieval misses ~15% of old facts']);
export const ctxCompaction = ctxPart('ctx-compaction', 'Compaction', '⇲', 'compaction', 'When history crosses a threshold, summarizes it all in one go.', [{ key: 'budget', label: 'Trigger at', kind: 'number', min: 500, max: 900000, step: 500, unit: 'tok', log: true }, { key: 'summaryTokens', label: 'Summary size', kind: 'number', min: 100, max: 8000, step: 50, unit: 'tok' }, { key: 'async', label: 'Compact off the request path', kind: 'toggle' }, LR], { budget: 12000, summaryTokens: 800, async: false, longRange: 20 }, ['Turn that triggers it pays the latency']);

// ===================================================================================== stage sink
export const stageOut: ComponentDef = {
  type: 'stage-out',
  name: 'Stage Output',
  category: 'Traffic',
  glyph: '⚑',
  blurb: "The end of the sub-system you are building. Everything between the input and here becomes your saved component.",
  model: 'Measures what reaches it. Retrieval stages resolve whether the relevant passage was found here.',
  failureModes: [],
  sources: [],
  inputs: true,
  outputs: [],
  isSink: true,
  params: [],
  defaults: {},
  process(req, node, ctx) {
    if (req.status === 'cached') return { kind: 'stop', status: 'ok' }; // answered on a cache's hit branch
    finalizeRetrieval(req, ctx, node.id);
    if (req.servedBy === undefined) req.servedBy = node.id;
    return { kind: 'stop', status: 'ok' };
  },
};
