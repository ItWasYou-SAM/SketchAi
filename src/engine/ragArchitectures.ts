import type { Template, TemplateNode } from './templates';

/**
 * The eight common RAG architectures as runnable starters, simplest first:
 * Naive → Hybrid → Reranked → Multi-Query → Hierarchical → Graph → Corrective → Agentic.
 * Each one changes one idea from the one before, so loading them in order shows
 * what each idea buys (accuracy) and what it costs (latency, $).
 */
const X = 360; // same column width as the other starters

/** A knowledge-heavy workload; each architecture tilts the question mix toward what it is built for. */
const traffic = (params: TemplateNode['params'] = {}): TemplateNode => ({
  id: 'traffic',
  type: 'traffic',
  x: 0,
  y: 0,
  params: { rps: 6, knowledgeShare: 85, multiHopShare: 10, globalShare: 5, freshShare: 5, ...params },
});
const docs = (col: number, docType: 'prose' | 'mixed' | 'technical' = 'mixed'): TemplateNode => ({ id: 'docs', type: 'docs', x: col * X, y: 0, params: { docType } });
const llm = (col: number, model = 'claude-sonnet-5-5'): TemplateNode => ({ id: 'llm', type: 'api-llm', x: col * X, y: 0, params: { model } });
const resp = (col: number): TemplateNode => ({ id: 'resp', type: 'response', x: col * X, y: 0 });
const chain = (...ids: string[]) => ids.slice(1).map((id, i) => [ids[i], id] as [string, string]);
const note = (text: string) => [{ x: 0, y: 130, text }];

export const RAG_ARCHITECTURES: Template[] = [
  {
    id: 'rag8-naive',
    name: 'RAG 1/8 · Naive RAG',
    blurb: 'Embed the question, take the top-5 chunks from a vector store, paste them into the prompt.',
    theme: 'RAG',
    level: 'Intro',
    lesson: 'Fast and simple — and where single-shot vector search starts to miss.',
    nodes: [
      traffic(),
      docs(1),
      { id: 'ret', type: 'retriever', x: 2 * X, y: 0, params: { chunking: 'fixed', chunkSize: 512, topK: 5, hybrid: false } },
      llm(3),
      resp(4),
    ],
    edges: chain('traffic', 'docs', 'ret', 'llm', 'resp'),
    notes: note('Fixed 512-token chunks, one dense search, top-5 straight into the prompt. No keyword search, no reranking, no second chance: whatever the vector store returns is what the model sees.'),
    tour: [
      { title: 'The baseline', body: 'One embedding call and one ANN lookup: retrieval adds only tens of milliseconds. Check accuracy and the "retrieval MISS" count on the retriever.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect the retriever', select: 'ret' } },
      { title: 'Exact terms break it', body: 'Switch the documents to technical (error codes, SKUs, API names). Embeddings blur exact identifiers, so misses jump.', watch: ['accuracy'], action: { label: 'Docs → technical', patch: { node: 'docs', params: { docType: 'technical' } } } },
      { title: 'Next: Hybrid RAG', body: 'Keyword search catches exact identifiers that vectors miss. Load "RAG 2/8 · Hybrid RAG" to see it fixed.', action: { label: 'Docs → mixed', patch: { node: 'docs', params: { docType: 'mixed' } } } },
    ],
  },
  {
    id: 'rag8-hybrid',
    name: 'RAG 2/8 · Hybrid RAG',
    blurb: 'Keyword (BM25) and vector search run in parallel and are fused with reciprocal rank fusion.',
    theme: 'RAG',
    level: 'Intro',
    lesson: 'Why exact terms need keyword search and meaning needs vectors — and you usually want both.',
    nodes: [
      traffic(),
      docs(1, 'technical'),
      { id: 'ret', type: 'retriever', x: 2 * X, y: 0, params: { chunking: 'recursive', topK: 10, hybrid: true }, label: 'BM25 + vector (RRF)' },
      llm(3),
      resp(4),
    ],
    edges: chain('traffic', 'docs', 'ret', 'llm', 'resp'),
    notes: note('Technical documents full of error codes and SKUs. BM25 matches the exact strings, dense search matches paraphrases, and RRF merges both ranked lists. The two searches run in parallel, so latency barely moves.'),
    tour: [
      { title: 'Both searches at once', body: 'BM25 and vector search run side by side and their rankings are fused. Note the retriever latency: it is the slower of the two, not the sum.', watch: ['accuracy', 'p99'], action: { label: 'Inspect the retriever', select: 'ret' } },
      { title: 'Turn keyword search off', body: 'Dense-only on technical docs: identifiers stop matching and accuracy drops.', watch: ['accuracy'], action: { label: 'Hybrid off', patch: { node: 'ret', params: { hybrid: false } } } },
      { title: 'Back on', body: 'Hybrid is the cheapest accuracy win in RAG. Next, "RAG 3/8 · Reranked RAG" makes the top of the list better.', action: { label: 'Hybrid on', patch: { node: 'ret', params: { hybrid: true } } } },
    ],
  },
  {
    id: 'rag8-reranked',
    name: 'RAG 3/8 · Reranked RAG',
    blurb: 'Retrieve a wide candidate set (top-50), then a cross-encoder re-scores and keeps the best 5.',
    theme: 'RAG',
    level: 'Intermediate',
    lesson: 'Retrieve wide, prompt narrow: recall from search, precision from the reranker.',
    nodes: [
      traffic(),
      docs(1),
      { id: 'ret', type: 'retriever', x: 2 * X, y: 0, params: { chunking: 'recursive', topK: 50, hybrid: true }, label: 'Wide search: top-50' },
      { id: 'rr', type: 'reranker', x: 3 * X, y: 0, params: { model: 'cross-large', topN: 5 } },
      llm(4),
      resp(5),
    ],
    edges: chain('traffic', 'docs', 'ret', 'rr', 'llm', 'resp'),
    notes: note('Fifty candidates give the relevant chunk room to show up; a cross-encoder reads each one against the question and keeps five. The prompt stays short, and the model is not distracted by 45 near-misses.'),
    tour: [
      { title: 'Wide then narrow', body: 'The reranker adds ~150 ms but the prompt carries 5 chunks, not 50. Check "kept relevant" vs "relevant chunk dropped" on the reranker.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect the reranker', select: 'rr' } },
      { title: 'A narrow search cannot be rescued', body: 'Cut retrieval to top-6. The reranker can only reorder what search returned, so misses come back.', watch: ['accuracy'], action: { label: 'Top-K → 6', patch: { node: 'ret', params: { topK: 6 } } } },
      { title: 'Restore', body: 'Back to top-50. Next, "RAG 4/8 · Multi-Query RAG" attacks the question itself.', action: { label: 'Top-K → 50', patch: { node: 'ret', params: { topK: 50 } } } },
    ],
  },
  {
    id: 'rag8-multiquery',
    name: 'RAG 4/8 · Multi-Query RAG',
    blurb: 'A small model rewrites one question into several phrasings; all are searched and the results merged.',
    theme: 'RAG',
    level: 'Intermediate',
    lesson: 'How query rewriting buys recall across phrasings — and what the extra model call costs.',
    nodes: [
      traffic({ turns: 4 }),
      docs(1),
      { id: 'mq', type: 'query-rewrite', x: 2 * X, y: 0, params: { mode: 'multi' }, label: 'Multi-query (3 variants)' },
      { id: 'ret', type: 'retriever', x: 3 * X, y: 0, params: { chunking: 'recursive', topK: 20, hybrid: true } },
      { id: 'rr', type: 'reranker', x: 4 * X, y: 0, params: { topN: 6 } },
      llm(5),
      resp(6),
    ],
    edges: chain('traffic', 'docs', 'mq', 'ret', 'rr', 'llm', 'resp'),
    notes: note('Four-turn chats, so many questions are follow-ups ("and what about the EU plan?"). A small model turns each into three standalone queries; the union of their results is reranked. One extra small-model call per question.'),
    tour: [
      { title: 'Three ways to ask', body: 'Different phrasings match different documents. Watch accuracy, then the rewriter’s added latency on p99.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect the rewriter', select: 'mq' } },
      { title: 'One rewrite only', body: 'Switch to a single standalone rewrite: still fixes follow-ups, but less recall on unusual phrasings.', watch: ['accuracy', 'p99'], action: { label: 'Mode → rewrite', patch: { node: 'mq', params: { mode: 'rewrite' } } } },
      { title: 'Or a hypothetical answer', body: 'HyDE embeds a made-up answer instead of the question — it looks more like the documents. Then compare with "RAG 5/8 · Hierarchical RAG".', watch: ['accuracy', 'p99'], action: { label: 'Mode → HyDE', patch: { node: 'mq', params: { mode: 'hyde' } } } },
    ],
  },
  {
    id: 'rag8-hierarchical',
    name: 'RAG 5/8 · Hierarchical RAG',
    blurb: 'Search section summaries first, then only the chunks inside the best sections.',
    theme: 'RAG',
    level: 'Intermediate',
    lesson: 'Coarse-to-fine search: precise small chunks without losing the document’s structure.',
    nodes: [
      traffic({ globalShare: 15 }),
      docs(1, 'prose'),
      { id: 'ret', type: 'retriever', x: 2 * X, y: 0, params: { chunking: 'hierarchical', chunkSize: 256, topK: 12, hybrid: true }, label: 'Sections → chunks' },
      { id: 'rr', type: 'reranker', x: 3 * X, y: 0, params: { topN: 6 } },
      llm(4),
      resp(5),
    ],
    edges: chain('traffic', 'docs', 'ret', 'rr', 'llm', 'resp'),
    notes: note('Long policy documents. Level 1: summaries of whole sections are searched to pick the right chapters. Level 2: small 256-token chunks are searched only inside those chapters. Small chunks stay precise because the section already set the context.'),
    tour: [
      { title: 'Two searches, better aim', body: 'The retriever now searches twice (sections, then chunks), so it is a little slower. Broad questions do better because whole sections were summarised.', watch: ['accuracy', 'p99'], action: { label: 'Inspect the retriever', select: 'ret' } },
      { title: 'Flatten it', body: 'Switch to flat recursive chunks of the same size: the index loses its structure and small chunks lose their context.', watch: ['accuracy', 'p99'], action: { label: 'Chunking → recursive', patch: { node: 'ret', params: { chunking: 'recursive' } } } },
      { title: 'Restore', body: 'Hierarchy helps with long, structured documents. When answers depend on facts spread across many documents, see "RAG 6/8 · Graph RAG".', action: { label: 'Chunking → hierarchical', patch: { node: 'ret', params: { chunking: 'hierarchical' } } } },
    ],
  },
  {
    id: 'rag8-graph',
    name: 'RAG 6/8 · Graph RAG',
    blurb: 'Entities and relationships in a knowledge graph; multi-hop walks plus community summaries for global questions.',
    theme: 'RAG',
    level: 'Advanced',
    lesson: 'When the answer is a chain of connected facts, store the connections.',
    nodes: [
      traffic({ rps: 4, multiHopShare: 40, globalShare: 20 }),
      docs(1),
      { id: 'kg', type: 'kg-build', x: 2 * X, y: 0, params: { extractor: 'large' } },
      { id: 'gq', type: 'graph-query', x: 3 * X, y: 0, params: { hops: 2 } },
      { id: 'comm', type: 'communities', x: 4 * X, y: 0 },
      { id: 'ret', type: 'retriever', x: 5 * X, y: 0, params: { chunking: 'recursive', topK: 20, hybrid: true }, label: 'Passage search' },
      { id: 'rr', type: 'reranker', x: 6 * X, y: 0, params: { topN: 8 } },
      llm(7, 'claude-opus-5-5'),
      resp(8),
    ],
    edges: chain('traffic', 'docs', 'kg', 'gq', 'comm', 'ret', 'rr', 'llm', 'resp'),
    notes: note('At ingestion an LLM extracts entities and relations into a graph. At query time: a 2-hop graph walk for "who manages the team that owns X?", community summaries for "what are the main themes?", and hybrid passage search for plain lookups.'),
    tour: [
      { title: 'Connected facts', body: '40% of questions hop across documents. Top-K chunk search rarely returns every link in the chain; the graph walk does.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect graph query', select: 'gq' } },
      { title: 'One hop is not enough', body: 'Limit the walk to 1 hop: two-step questions stop resolving.', watch: ['accuracy'], action: { label: 'Hops → 1', patch: { node: 'gq', params: { hops: 1 } } } },
      { title: 'A cheaper extractor', body: 'Back to 2 hops, but extract the graph with a small model. Facts it misses at ingestion can never be found later.', watch: ['accuracy'], action: { label: 'Small extractor', patch: { node: 'kg', params: { extractor: 'small' } } } },
    ],
  },
  {
    id: 'rag8-corrective',
    name: 'RAG 7/8 · Corrective RAG',
    blurb: 'A grader scores what was retrieved; weak results trigger a rewrite and a web search before answering.',
    theme: 'RAG',
    level: 'Advanced',
    lesson: 'Self-checking retrieval: catch a bad search before the model answers from it.',
    nodes: [
      traffic({ freshShare: 25 }),
      docs(1),
      { id: 'crag', type: 'rag-corrective', x: 2 * X, y: 0, label: 'Retrieve + grade' },
      { id: 'web', type: 'web-search', x: 3 * X, y: 0, params: { only: 'fresh' }, label: 'Fallback: web search' },
      llm(4),
      { id: 'og', type: 'output-guard', x: 5 * X, y: 0, params: { grounding: 'classifier' } },
      resp(6),
    ],
    edges: chain('traffic', 'docs', 'crag', 'web', 'llm', 'og', 'resp'),
    notes: note('Hybrid retrieval, then a small model grades each passage: correct, ambiguous or wrong. Wrong or ambiguous → rewrite the query and search the web. A quarter of questions are newer than the documents, so the corpus alone cannot answer them.'),
    tour: [
      { title: 'Grade before you answer', body: 'The grader adds ~300 ms to every question but recovers about half of the misses. Fresh questions go to the web.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect CRAG', select: 'crag' } },
      { title: 'Search the web every time', body: 'Calling the web on every query costs ~$10 per 1,000 searches and a second of latency — for questions the corpus already answers.', watch: ['spend', 'p99'], action: { label: 'Web → always', patch: { node: 'web', params: { only: 'always' } } } },
      { title: 'Only when needed', body: 'Corrective RAG’s point is conditional fallback. Next: "RAG 8/8 · Agentic RAG" lets the model drive the whole search.', action: { label: 'Web → fresh only', patch: { node: 'web', params: { only: 'fresh' } } } },
    ],
  },
  {
    id: 'rag8-agentic',
    name: 'RAG 8/8 · Agentic RAG',
    blurb: 'The model plans its searches, picks sources (docs or web), reads, and searches again until it has enough.',
    theme: 'RAG',
    level: 'Advanced',
    lesson: 'Autonomous retrieval: the best answers on hard questions, at the most calls and latency.',
    nodes: [
      traffic({ rps: 3, multiHopShare: 35, freshShare: 15, hardShare: 50 }),
      docs(1),
      { id: 'agent', type: 'rag-agentic', x: 2 * X, y: 0, label: 'Plan → search → reflect' },
      { id: 'web', type: 'web-search', x: 3 * X, y: 0, params: { only: 'fresh' }, label: 'Tool: web search' },
      { id: 'pc', type: 'prompt-cache', x: 4 * X, y: 0 },
      llm(5, 'claude-opus-5-5'),
      resp(6),
    ],
    edges: chain('traffic', 'docs', 'agent', 'web', 'pc', 'llm', 'resp'),
    notes: note('The model is in the loop: it decides what to search, which source to use (your documents or the web), reads the results and searches again if something is missing. Multi-hop questions resolve without a graph; each one costs ~2 extra model calls. Prompt caching keeps the repeated tool context cheap.'),
    tour: [
      { title: 'The model drives retrieval', body: 'Hard and multi-hop questions resolve over several rounds. Watch accuracy — then the latency and spend it took.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Inspect the agent', select: 'agent' } },
      { title: 'A smaller brain', body: 'Swap Opus for Haiku: each round is cheaper and faster, but planning and reflection get weaker.', watch: ['accuracy', 'spend', 'p99'], action: { label: 'Model → Haiku 5.5', patch: { node: 'llm', params: { model: 'claude-haiku-5-5' } } } },
      { title: 'Pick the simplest that works', body: 'Back to Opus. Mental model: Naive = fast; Hybrid + Reranked = precision; Multi-Query + Hierarchical = coverage; Graph = connected facts; Corrective = self-checking; Agentic = autonomous reasoning.', action: { label: 'Model → Opus 5.5', patch: { node: 'llm', params: { model: 'claude-opus-5-5' } } } },
    ],
  },
];
