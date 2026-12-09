import { exactCache, promptCache, semanticCache } from './components/caching';
import { contextManager } from './components/context';
import { agentLoop, modelRouter, rateLimiter, retryFallback } from './components/control';
import { inputGuardrails, outputGuardrails } from './components/guardrails';
import { apiLlm, selfHostedLlm } from './components/models';
import { queryRewriter, reranker, retriever } from './components/retrieval';
import { bm25, chunker, ctxBudget, ctxCompaction, ctxMemory, ctxSummary, ctxWindow, docs, embedder, fusion, stageOut, vectorIndex } from './components/primitives';
import { AGENTIC } from './components/agentic';
import { colbert, communities, graphQuery, kgBuild, ragAgentic, ragContextual, ragCorrective, ragGraph, ragHybrid, ragNaive, semanticSearch, splade, webSearch } from './components/knowledge';
import { LAYER_PARTS } from './components/layers';
import { response, trafficSource } from './components/traffic';
import type { Category, ComponentDef } from './types';

export const COMPONENTS: ComponentDef[] = [
  trafficSource,
  response,
  stageOut,
  docs,
  chunker,
  embedder,
  vectorIndex,
  bm25,
  fusion,
  ctxWindow,
  ctxBudget,
  ctxSummary,
  ctxMemory,
  ctxCompaction,
  apiLlm,
  selfHostedLlm,
  promptCache,
  exactCache,
  semanticCache,
  inputGuardrails,
  outputGuardrails,
  contextManager,
  queryRewriter,
  retriever,
  reranker,
  modelRouter,
  retryFallback,
  rateLimiter,
  agentLoop,
  semanticSearch,
  splade,
  colbert,
  webSearch,
  kgBuild,
  graphQuery,
  communities,
  ragNaive,
  ragHybrid,
  ragContextual,
  ragGraph,
  ragAgentic,
  ragCorrective,
  ...AGENTIC,
  ...LAYER_PARTS,
];

/** Interchangeable implementations of the same building block (scoped to a layer). */
export const FAMILIES: Record<string, { name: string; blurb: string }> = {
  io: { name: 'Inputs & outputs', blurb: 'Where traffic enters and answers leave.' },
  model: { name: 'Foundation models', blurb: 'Hosted APIs or open-weight models on your own GPUs (engines, quantisation, batching, KV cache inside).' },
  sampling: { name: 'Sampling & tokenization', blurb: 'Temperature, top-p, max tokens, stop sequences, tokenizer.' },
  reasoning: { name: 'Reasoning controls', blurb: 'Thinking budget and effort.' },
  decoding: { name: 'Decoding', blurb: 'Constrained / grammar-guided generation.' },
  multimodal: { name: 'Multimodal models', blurb: 'Speech, vision, image and video.' },
  training: { name: 'Fine-tuning & training', blurb: 'SFT, LoRA, preference tuning, distillation, RL, merging, pruning.' },
  data: { name: 'Data curation', blurb: 'Synthetic data, labeling, versioning.' },
  lifecycle: { name: 'Model lifecycle', blurb: 'Registry, model cards, licensing.' },
  gateway: { name: 'Routing & gateways', blurb: 'Model routers, gateways, edge inference.' },
  prompt: { name: 'Prompts', blurb: 'System prompts, templates, registry.' },
  prompting: { name: 'Prompting techniques', blurb: 'Few-shot, chain-of-thought, structured output, parsers, personas.' },
  optimization: { name: 'Prompt optimization', blurb: 'Compression, DSPy-style optimisation, meta-prompts.' },
  'context-window': { name: 'Context window management', blurb: 'Truncation, windows, summaries, budgets, lost-in-the-middle, citations.' },
  cache: { name: 'Caches', blurb: 'Prefix caching and response caches.' },
  sources: { name: 'Sources & connectors', blurb: 'Where documents come from.' },
  parsing: { name: 'Parsing & OCR', blurb: 'Turning files into clean text.' },
  cleaning: { name: 'Cleaning & metadata', blurb: 'Dedup, boilerplate removal, metadata extraction.' },
  governance: { name: 'Data & AI governance', blurb: 'PII, access control, retention, policy and compliance.' },
  chunking: { name: 'Chunking', blurb: 'Fixed, recursive, semantic, structure-aware, sliding, parent-child, late, proposition, contextual.' },
  embed: { name: 'Embedding', blurb: 'API, local, Matryoshka, binary, fine-tuned.' },
  'vector-db': { name: 'Vector databases', blurb: 'Pinecone, Qdrant, Weaviate, pgvector, FAISS, Milvus — ANN indexes.' },
  search: { name: 'Search methods', blurb: 'Dense, semantic, BM25, SPLADE, ColBERT, web.' },
  graph: { name: 'Graph knowledge', blurb: 'Knowledge graphs, graph traversal, community summaries (GraphRAG).' },
  filtering: { name: 'Filtering & access', blurb: 'Metadata filters, namespaces, ACL-aware retrieval.' },
  post: { name: 'Fuse, rerank & select', blurb: 'RRF, weighted fusion, rerankers, thresholds, MMR, dedup.' },
  query: { name: 'Query transformation', blurb: 'Rewrite, HyDE, expansion, decomposition, routing.' },
  assembly: { name: 'Context assembly', blurb: 'Ordering, compression, formatting of retrieved passages.' },
  rag: { name: 'RAG patterns', blurb: 'Complete pipelines: naive, hybrid, contextual, GraphRAG, agentic, corrective, self, multimodal.' },
  stores: { name: 'Other stores', blurb: 'SQL, feature stores, eval sets.' },
  agent: { name: 'Agent loops', blurb: 'ReAct, plan-and-execute, reflexion, function calling, crews.' },
  tools: { name: 'Tools', blurb: 'MCP, APIs, code, web, browser, SQL.' },
  tooling: { name: 'Tool plumbing', blurb: 'Registries, validation, truncation, parallel calls, retries.' },
  orchestration: { name: 'Multi-agent orchestration', blurb: 'Sub-agents, handoffs, workflow graphs, A2A.' },
  memory: { name: 'Memory', blurb: 'Short-term, long-term vector, episodic.' },
  knowhow: { name: 'Skills & planning', blurb: 'Playbooks, to-do lists, scratchpads.' },
  oversight: { name: 'Oversight & identity', blurb: 'Human approval, triggers, credentials.' },
  control: { name: 'Control loop', blurb: 'Step scheduling, stopping criteria, hooks.' },
  context: { name: 'Context injection', blurb: 'Rules files and project context.' },
  state: { name: 'State & durability', blurb: 'Session recovery, durable execution.' },
  safety: { name: 'Permissions', blurb: 'Scoped permissions and approval tiers.' },
  verification: { name: 'Verification', blurb: 'Tests, linters, review agents, self-correction.' },
  sandbox: { name: 'Execution sandboxes', blurb: 'Docker, gVisor, Firecracker, WASM, hosted.' },
  infra: { name: 'Harness infrastructure', blurb: 'Filesystem, transcripts.' },
  'control-plane': { name: 'Agent control plane', blurb: 'Event-sourced orchestration, outbox effects, provider adapters for many agent CLIs.' },
  workspace: { name: 'Git workspace', blurb: 'Worktree per thread, checkpoints, server-owned terminals, PR automation.' },
  input: { name: 'Input guardrails', blurb: 'Injection, jailbreak, PII, moderation, isolation, abuse.' },
  output: { name: 'Output guardrails', blurb: 'Grounding, DLP, schema, policy, rendering safety.' },
  tool: { name: 'Tool guardrails', blurb: 'Allow-lists, least privilege.' },
  offline: { name: 'Offline evaluation', blurb: 'Golden sets, judges, RAG and agent metrics, regression.' },
  online: { name: 'Online evaluation', blurb: 'A/B tests, feedback, review queues, groundedness, canaries.' },
  monitoring: { name: 'Monitoring', blurb: 'Tracing, logs, dashboards, cost, drift, alerting.' },
  api: { name: 'API layer', blurb: 'REST, SSE, WebSocket, async jobs.' },
  edge: { name: 'Edge services', blurb: 'Auth, quotas, queues.' },
  compliance: { name: 'Compliance', blurb: 'Data residency.' },
  delivery: { name: 'Delivery', blurb: 'CI/CD and feature flags.' },
  reliability: { name: 'Reliability', blurb: 'Retries, fallbacks, load shedding.' },
  frontend: { name: 'Front end', blurb: 'Chat, voice, uploads, citations, feedback.' },
  distribution: { name: 'Distribution', blurb: 'SDKs, integrations, notifications.' },
  business: { name: 'Business', blurb: 'Billing and admin.' },
  runtime: { name: 'Agent runtimes', blurb: 'Kubernetes workers, serverless functions.' },
  compute: { name: 'Compute', blurb: 'GPU scheduling, spot capacity.' },
  network: { name: 'Network', blurb: 'VPC, private links, CDN, remote access.' },
  storage: { name: 'Storage & pipelines', blurb: 'Object storage, batch workflows.' },
  resilience: { name: 'Resilience', blurb: 'Backups, DR, multi-region.' },
  ops: { name: 'Ops', blurb: 'IaC, cost optimisation.' },
};

const FAMILY_OF: Record<string, string> = {
  traffic: 'io', response: 'io', 'stage-out': 'io',
  docs: 'sources', chunker: 'chunking', 'kg-build': 'graph',
  embedder: 'embed', 'vector-index': 'vector-db',
  bm25: 'search', retriever: 'rag',
  fusion: 'post', reranker: 'post', 'query-rewrite': 'query',
  'ctx-window': 'context-window', 'ctx-budget': 'context-window', 'ctx-summary': 'context-window', 'ctx-memory': 'memory', 'ctx-compaction': 'context-window', 'context-mgr': 'context-window',
  'api-llm': 'model', 'self-llm': 'model',
  'prompt-cache': 'cache', 'exact-cache': 'cache', 'semantic-cache': 'cache',
  'input-guard': 'input', 'output-guard': 'output',
  router: 'gateway', retry: 'reliability', 'rate-limit': 'reliability', agent: 'agent',
  'rt-durable': 'state',
};
const CATEGORY_OF: Partial<Record<string, ComponentDef['category']>> = { 'ctx-memory': 'Agents' };
for (const c of COMPONENTS) {
  if (FAMILY_OF[c.type]) c.family = FAMILY_OF[c.type];
  if (CATEGORY_OF[c.type]) c.category = CATEGORY_OF[c.type]!;
}
for (const t of ['retry', 'rate-limit']) {
  const c = COMPONENTS.find((x) => x.type === t);
  if (c) c.ready = t === 'retry' ? ['fallback'] : ['permissions'];
}
for (const [t, r] of [['rt-k8s', ['autoscaling']], ['rt-serverless', ['autoscaling']], ['rt-durable', ['durable']], ['input-guard', []]] as [string, string[]][]) {
  const c = COMPONENTS.find((x) => x.type === t);
  if (c && r.length) c.ready = r;
}




export const CATEGORIES: Category[] = ['Saved', 'Traffic', 'Model', 'Prompt', 'Ingestion', 'Retrieval', 'Agents', 'Harness', 'Safety', 'Evaluation', 'Serving', 'Product', 'Infra'];

export const REGISTRY: Record<string, ComponentDef> = Object.fromEntries(COMPONENTS.map((c) => [c.type, c]));

/** Library items that exist in the curriculum but are not simulated yet — shown honestly as "coming". */
export const ROADMAP: { category: string; items: string[] }[] = [
  { category: 'Retrieval', items: ['GraphRAG', 'ColBERT late interaction', 'Agentic RAG', 'Multimodal RAG'] },
  { category: 'Serving', items: ['Prefill/decode disaggregation', 'Chunked prefill tuning', 'KV-cache compression', 'Autoscaler'] },
  { category: 'Agents', items: ['Human-in-the-loop approval', 'Durable execution', 'MCP tool servers', 'Sandboxed code execution'] },
  { category: 'Classic ML', items: ['Feature store', 'Model registry', 'Two-tower retrieval + ranker', 'Canary / shadow deploys', 'Drift monitor'] },
  { category: 'Evaluation', items: ['LLM-as-judge eval gate', 'Tracing (LangSmith / Langfuse)'] },
];
