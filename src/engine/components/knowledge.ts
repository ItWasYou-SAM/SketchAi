// More ways to find knowledge: alternative search engines, graph knowledge (GraphRAG building
// blocks), live web search, and complete RAG patterns as single parts for quick comparison.
import { SRC, type Source } from '../catalog';
import type { ComponentDef, ParamDef } from '../types';
import { SERVICE_FAULT_DEFAULTS, serviceFault, serviceFaultParams, serviceSlowdown } from '../faults';
import { bump, num, spend, str } from '../util';
import { ragOf } from './primitives';

const GRAPHRAG: Source = { label: 'Edge et al. 2024, From Local to Global: GraphRAG (global sensemaking)', url: 'https://arxiv.org/abs/2404.16130', kind: 'benchmark' };
const HIPPO: Source = { label: 'Gutiérrez et al. 2024, HippoRAG: multi-hop retrieval via knowledge graphs', url: 'https://arxiv.org/abs/2405.14831', kind: 'benchmark' };
const COLBERT: Source = { label: 'Khattab & Zaharia 2020, ColBERT late interaction', url: 'https://arxiv.org/abs/2004.12832', kind: 'benchmark' };
const SPLADE: Source = { label: 'Formal et al. 2021, SPLADE learned sparse retrieval', url: 'https://arxiv.org/abs/2107.05720', kind: 'benchmark' };
const CRAG: Source = { label: 'Yan et al. 2024, Corrective RAG (CRAG)', url: 'https://arxiv.org/abs/2401.15884', kind: 'benchmark' };
const WEB: Source = { label: 'Anthropic web search tool: $10 per 1,000 searches', url: 'https://platform.claude.com/docs/en/about-claude/pricing', kind: 'doc' };
const lat = (base: number, ctx: { rng: { lognormal: (m: number, cv: number) => number } }, cv = 0.3) => base * Math.max(0.4, ctx.rng.lognormal(1, cv));
const TOPK: ParamDef = { key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 200, step: 1, log: true };

// ===================================================================================== search family
export const semanticSearch: ComponentDef = {
  type: 'semantic-search',
  family: 'search',
  name: 'Semantic Search (managed)',
  category: 'Retrieval',
  glyph: '≈',
  blurb: 'A hosted semantic index that embeds the query for you — one call, no separate embedder.',
  model: 'Embeds and searches in one managed call (~60–90 ms including network). Behaves like dense search: strong on paraphrases, weak on exact identifiers. Billed per query.',
  failureModes: ['Network hop on every query', 'Misses exact identifiers like any dense search'],
  sources: [SRC.aisdGuide, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [TOPK, { key: 'quality', label: 'Embedding tier', kind: 'select', options: [{ value: 'std', label: 'Standard' }, { value: 'pro', label: 'Large model' }] }, ...serviceFaultParams()],
  defaults: { topK: 10, quality: 'std', ...SERVICE_FAULT_DEFAULTS },
  subtitle: (p) => `top-${p.topK} · ${p.quality === 'pro' ? 'large' : 'standard'}`,
  process(req, node, ctx) {
    if (req.rag?.down) return { kind: 'next' }; // search already failed open
    const fault = serviceFault(req, node, ctx, 'search API');
    if (fault) return fault;
    const r = ragOf(req);
    const ms = lat(70, ctx);
    spend(req, ctx, node, ms, 0.0004);
    serviceSlowdown(req, node, ctx, ms);
    r.embedded = true;
    r.embedFailMul = str(node.params, 'quality') === 'pro' ? 0.85 : 1;
    r.dense = { ms, annRecall: 0.985, k: num(node.params, 'topK') };
    return { kind: 'next' };
  },
};

export const splade: ComponentDef = {
  type: 'splade',
  family: 'search',
  name: 'SPLADE (learned sparse)',
  category: 'Retrieval',
  glyph: '⁂',
  blurb: 'A sparse index whose terms are expanded by a model: keyword precision with some semantic recall.',
  model: 'Runs like BM25 on an inverted index (~30–45 ms) but expands queries and documents with related terms, so paraphrases hurt far less than with BM25. Can replace BM25 inside a hybrid setup.',
  failureModes: ['Bigger index than BM25', 'Still weaker than dense on pure paraphrase'],
  sources: [SPLADE, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [TOPK],
  defaults: { topK: 20 },
  subtitle: (p) => `top-${p.topK}`,
  process(req, node, ctx) {
    const r = ragOf(req);
    const ms = lat(36, ctx);
    spend(req, ctx, node, r.dense ? Math.max(0, ms - r.dense.ms) : ms);
    r.sparse = { ms, k: num(node.params, 'topK') };
    r.sparseSemantic = true;
    return { kind: 'next' };
  },
};

export const colbert: ComponentDef = {
  type: 'colbert',
  family: 'search',
  name: 'ColBERT (late interaction)',
  category: 'Retrieval',
  glyph: '⋮',
  blurb: 'Token-level matching between query and passage: the most accurate dense search, at higher cost.',
  model: 'Stores one vector per token and scores with MaxSim. Cuts dense retrieval failure by ~20% (estimate) at 3–5× the latency and an index many times larger. Needs an Embedder-free path: it encodes the query itself.',
  failureModes: ['Index size grows with every token', 'Slower than single-vector search'],
  sources: [COLBERT, SRC.aisdGuide],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [TOPK],
  defaults: { topK: 20 },
  subtitle: (p) => `top-${p.topK} · token-level`,
  process(req, node, ctx) {
    const r = ragOf(req);
    const ms = lat(55, ctx);
    spend(req, ctx, node, ms);
    r.embedded = true;
    r.denseBoost = 0.8;
    r.dense = { ms, annRecall: 0.99, k: num(node.params, 'topK') };
    return { kind: 'next' };
  },
};

export const webSearch: ComponentDef = {
  type: 'web-search',
  family: 'search',
  name: 'Web Search',
  category: 'Retrieval',
  glyph: '◍',
  blurb: 'Searches the live web. The only way to answer questions newer than your documents.',
  model: 'Adds ~0.8–1.5 s and $10 per 1,000 searches (Anthropic web search pricing) plus ~2–3k tokens of results. Answers "fresh" questions your corpus cannot; on its own it knows nothing about your private documents.',
  failureModes: ['Slow and paid per search', 'Brings untrusted text into the prompt (indirect injection risk)'],
  sources: [WEB, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'only', label: 'Search', kind: 'select', options: [{ value: 'fresh', label: 'Only when the question is about recent events' }, { value: 'always', label: 'On every query' }] }],
  defaults: { only: 'fresh' },
  subtitle: (p) => (p.only === 'fresh' ? 'recent questions only' : 'every query'),
  process(req, node, ctx) {
    const r = ragOf(req);
    r.web = true;
    if (str(node.params, 'only') === 'always' || req.qkind === 'fresh') {
      spend(req, ctx, node, lat(1000, ctx, 0.4), 0.01);
      req.retrievedTokens += 2500;
      bump(ctx, node.id, 'searches');
    }
    return { kind: 'next' };
  },
};

// ===================================================================================== graph knowledge
export const kgBuild: ComponentDef = {
  type: 'kg-build',
  family: 'graph',
  name: 'Knowledge Graph Builder',
  category: 'Retrieval',
  glyph: '⬡',
  blurb: 'At ingestion, an LLM extracts entities and relationships from your documents into a graph database.',
  model: 'Ingestion-time (no query latency). Extraction quality sets how much of the corpus the graph captures (~85% with a small model, ~93% with a large one; estimates). Without it, Graph Query and Community Summaries have nothing to search.',
  failureModes: ['Extraction misses facts silently', 'Re-indexing cost on every document change'],
  sources: [GRAPHRAG, HIPPO],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'extractor', label: 'Extraction model', kind: 'select', options: [{ value: 'small', label: 'Small LLM (cheap, ~85% recall)' }, { value: 'large', label: 'Large LLM (~93% recall)' }], prov: 'estimate' }],
  defaults: { extractor: 'small' },
  subtitle: (p) => `${p.extractor} extractor`,
  process(req, node) {
    ragOf(req).kg = { recall: str(node.params, 'extractor') === 'large' ? 0.93 : 0.85 };
    void node;
    return { kind: 'next' };
  },
};

export const graphQuery: ComponentDef = {
  type: 'graph-query',
  family: 'graph',
  name: 'Graph Query (Cypher)',
  category: 'Retrieval',
  glyph: '⟁',
  blurb: 'Translates the question into a graph-database query and walks relationships — built for multi-hop questions.',
  model: 'A small LLM writes the Cypher/Gremlin query (~300 ms) and the graph DB walks N hops (~20–80 ms). Multi-hop questions ("who manages the team that owns X?") succeed when the knowledge graph captured the facts; plain lookups do worse than passage search because graphs hold relations, not text.',
  failureModes: ['Needs a Knowledge Graph Builder upstream', 'Text-to-query errors', 'One hop cannot answer two-hop questions'],
  sources: [HIPPO, GRAPHRAG],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [{ key: 'hops', label: 'Max hops', kind: 'number', min: 1, max: 4, step: 1 }],
  defaults: { hops: 2 },
  subtitle: (p) => `${p.hops}-hop traversal`,
  process(req, node, ctx) {
    const r = ragOf(req);
    const hops = num(node.params, 'hops');
    spend(req, ctx, node, lat(300, ctx) + hops * lat(20, ctx), 0.00005);
    if (!r.kg) ctx.warnings.add(`${node.id}: Graph Query needs a Knowledge Graph Builder upstream.`);
    r.graphQuery = { hops };
    return { kind: 'next' };
  },
};

export const communities: ComponentDef = {
  type: 'communities',
  family: 'graph',
  name: 'Community Summaries (global)',
  category: 'Retrieval',
  glyph: '◎',
  blurb: 'GraphRAG global search: pre-summarised clusters of the graph answer "what are the main themes?" questions.',
  model: 'At query time, global questions map over community summaries with an LLM (~2–4 s, ~20k tokens at small-model prices) and reduce to an answer. Microsoft reports large comprehensiveness and diversity wins over naive RAG on such questions. Other question types pass straight through.',
  failureModes: ['Slow and costly per global question', 'Summaries go stale as documents change'],
  sources: [GRAPHRAG],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [],
  defaults: {},
  process(req, node, ctx) {
    const r = ragOf(req);
    r.community = true;
    if (!r.kg) ctx.warnings.add(`${node.id}: Community Summaries need a Knowledge Graph Builder upstream.`);
    if (req.qkind === 'global') {
      spend(req, ctx, node, lat(2800, ctx, 0.35), (20000 * 0.1 + 1500 * 0.5) / 1e6);
      bump(ctx, node.id, 'global searches');
    }
    return { kind: 'next' };
  },
};

// ===================================================================================== RAG patterns (single parts)
interface Pattern {
  type: string;
  name: string;
  glyph: string;
  blurb: string;
  model: string;
  failureModes: string[];
  sources: Source[];
  ms: number;
  usd: number;
  extraCalls?: number;
  setup: (r: ReturnType<typeof ragOf>) => void;
}
function pattern(p: Pattern): ComponentDef {
  return {
    type: p.type,
    family: 'rag',
    name: p.name,
    category: 'Retrieval',
    glyph: p.glyph,
    blurb: p.blurb,
    model: p.model,
    failureModes: p.failureModes,
    sources: p.sources,
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [],
    defaults: {},
    process(req, node, ctx) {
      const r = ragOf(req);
      p.setup(r);
      spend(req, ctx, node, lat(p.ms, ctx), p.usd);
      if (p.extraCalls) {
        req.llmCalls += p.extraCalls;
        req.toolResultTokensPerStep = Math.max(req.toolResultTokensPerStep, 1500);
      }
      bump(ctx, node.id, 'queries');
      return { kind: 'next' };
    },
  };
}
const chunks = (r: ReturnType<typeof ragOf>, strategy: number, size = 512) => {
  r.chunked = true;
  r.chunkFailMul = strategy;
  r.chunkTokens = size;
};

export const ragNaive = pattern({
  type: 'rag-naive', name: 'Naive RAG', glyph: '①',
  blurb: 'Fixed-size chunks, one embedding search, top-5 into the prompt. The tutorial version.',
  model: 'Fixed 512-token chunks, small embedding, dense top-5. Fast and cheap; misses on identifiers, multi-hop and global questions.',
  failureModes: ['High miss rate on anything but direct lookups'], sources: [SRC.contextualRetrieval], ms: 45, usd: 0.000003,
  setup: (r) => { chunks(r, 1.15); r.embedded = true; r.dense = { ms: 10, annRecall: 0.985, k: 5 }; },
});
export const ragHybrid = pattern({
  type: 'rag-hybrid', name: 'Hybrid RAG + rerank', glyph: '②',
  blurb: 'Dense + BM25 fused with RRF, top-50 reranked to 6.',
  model: 'Recursive chunks, hybrid search (50+50), RRF fusion and a small cross-encoder keeping 6. The production default for lookups.',
  failureModes: ['Still single-shot: multi-hop and global questions fail'], sources: [SRC.contextualRetrieval, SRC.aisdGuide], ms: 140, usd: 0.000003,
  setup: (r) => { chunks(r, 1.0); r.embedded = true; r.dense = { ms: 12, annRecall: 0.99, k: 50 }; r.sparse = { ms: 25, k: 50 }; r.fused = true; r.rerank = { miss: 0.03, n: 6 }; },
});
export const ragContextual = pattern({
  type: 'rag-contextual', name: 'Contextual RAG', glyph: '③',
  blurb: "Anthropic's contextual retrieval: chunks prefixed with LLM-written context, hybrid search, reranking.",
  model: 'Contextual chunks + contextual BM25 + reranking: Anthropic measured top-20 failure 5.7% → 1.9%. Costs an LLM pass over the corpus at ingestion (cheap with prompt caching).',
  failureModes: ['Ingestion cost scales with corpus size', 'Still single-shot'], sources: [SRC.contextualRetrieval], ms: 150, usd: 0.000003,
  setup: (r) => { chunks(r, 0.649); r.embedded = true; r.embedFailMul = 0.85; r.dense = { ms: 12, annRecall: 0.99, k: 50 }; r.sparse = { ms: 25, k: 50 }; r.fused = true; r.rerank = { miss: 0.02, n: 6 }; },
});
export const ragGraph = pattern({
  type: 'rag-graph', name: 'GraphRAG', glyph: '④',
  blurb: 'Knowledge graph + community summaries + local passage search (Microsoft GraphRAG).',
  model: 'Combines a large-LLM knowledge graph, graph traversal for multi-hop, community summaries for global questions, and hybrid passage search for lookups. Best coverage of question types; global queries cost a map-reduce over communities.',
  failureModes: ['Expensive ingestion', 'Global queries take seconds'], sources: [GRAPHRAG, HIPPO], ms: 520, usd: 0.0006,
  setup: (r) => { chunks(r, 1.0); r.embedded = true; r.dense = { ms: 12, annRecall: 0.99, k: 30 }; r.sparse = { ms: 25, k: 30 }; r.fused = true; r.kg = { recall: 0.93 }; r.graphQuery = { hops: 2 }; r.community = true; r.rerank = { miss: 0.02, n: 8 }; },
});
export const ragAgentic = pattern({
  type: 'rag-agentic', name: 'Agentic RAG', glyph: '⑤',
  blurb: 'The model decides what to search, reads, and searches again until it has enough.',
  model: 'Hybrid search inside a loop: ~2 extra model calls that plan and refine queries. Fixes many multi-hop questions without a graph, at the price of latency and tokens.',
  failureModes: ['More model calls per question', 'Can loop on unanswerable questions'], sources: [SRC.aisdGuide, SRC.estimate], ms: 160, usd: 0.000006, extraCalls: 2,
  setup: (r) => { chunks(r, 1.0); r.embedded = true; r.dense = { ms: 12, annRecall: 0.99, k: 20 }; r.sparse = { ms: 25, k: 20 }; r.fused = true; r.iterative = true; r.rerank = { miss: 0.025, n: 8 }; },
});
export const ragCorrective = pattern({
  type: 'rag-corrective', name: 'Corrective RAG (CRAG)', glyph: '⑥',
  blurb: 'A grader checks retrieved passages; weak results trigger a rewrite and a web search.',
  model: 'Hybrid retrieval + a small-model relevance grader (~300 ms). When the grader rejects the results it retries with web search, recovering roughly half of the misses (estimate) and answering fresh questions.',
  failureModes: ['Grader latency on every query', 'Web fallback brings untrusted content'], sources: [CRAG, WEB], ms: 460, usd: 0.0012,
  setup: (r) => { chunks(r, 1.0); r.embedded = true; r.dense = { ms: 12, annRecall: 0.99, k: 20 }; r.sparse = { ms: 25, k: 20 }; r.fused = true; r.corrective = true; r.web = true; r.rerank = { miss: 0.025, n: 8 }; },
});
