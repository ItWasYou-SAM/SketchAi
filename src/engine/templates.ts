import { REGISTRY } from './registry';
import type { Params } from './types';
import { RAG_ARCHITECTURES } from './ragArchitectures';

export interface TemplateNode {
  id: string;
  type: string;
  x: number;
  y: number;
  params?: Params;
  label?: string;
}
export interface TourStep {
  title: string;
  body: string;
  watch?: ('p99' | 'ttft' | 'goodput' | 'failing' | 'spend' | 'accuracy' | 'cacheHit')[];
  action?: { label: string; load?: number; patch?: { node: string; params: Params }; select?: string };
}
export type StarterTheme = 'Basics' | 'RAG' | 'Cost' | 'Reliability' | 'Serving' | 'Agents' | 'Memory' | 'Safety';
export type StarterLevel = 'Intro' | 'Intermediate' | 'Advanced';
export interface Template {
  id: string;
  name: string;
  blurb: string;
  /** What the starter is mostly about: groups it on the templates page. */
  theme?: StarterTheme;
  level?: StarterLevel;
  /** One line on what you learn by running it. */
  lesson?: string;
  nodes: TemplateNode[];
  edges: [string, string, string?][]; // source, target, sourceHandle
  notes?: { x: number; y: number; text: string }[];
  tour?: TourStep[];
}

const X = 360; // column: a 248px part plus room for a readable connection (matches layout.ts COLUMN)
export const Y_SCALE = 1.6;

export const TEMPLATES: Template[] = [
  {
    id: 'naive',
    name: 'Naive chatbot',
    blurb: 'One API call per message. The baseline everything else improves on.',
    theme: 'Basics',
    level: 'Intro',
    lesson: 'Why a bare model call is wrong, slow to fix and expensive at scale.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0 },
      { id: 'llm', type: 'api-llm', x: X, y: 0 },
      { id: 'resp', type: 'response', x: 2 * X, y: 0 },
    ],
    edges: [['traffic', 'llm'], ['llm', 'resp']],
    notes: [{ x: 0, y: 120, text: 'Every message goes straight to Sonnet 5.5. Half the questions need your private documents, which the model has never seen, so it guesses. Nothing screens attacks or personal data.' }],
    tour: [
      { title: 'Confidently wrong', body: 'About 4 in 10 answers are wrong: questions about your own docs reach a model that cannot know them. Watch accuracy in the top bar.', watch: ['accuracy', 'spend'] },
      { title: 'Spend scales with load', body: 'Each request re-pays the 2,500-token system prompt at full price. Push load to 50/s and watch $/hour.', watch: ['spend', 'p99'], action: { label: 'Set load to 50/s', load: 50 } },
      { title: 'Fix it', body: 'Load the "Production RAG assistant" template to see retrieval, caching and guardrails fix these — or drag them in from the palette yourself.' },
    ],
  },
  {
    id: 'rag',
    name: 'Production RAG assistant',
    blurb: 'Guardrails → semantic cache → rewrite → hybrid retrieval → rerank → cached-prefix LLM → output checks.',
    theme: 'RAG',
    level: 'Advanced',
    lesson: 'How each stage of a production RAG pipeline earns its latency.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 120, params: { rps: 8, knowledgeShare: 70 } },
      { id: 'guard', type: 'input-guard', x: X, y: 120, params: { jailbreak: 'off', toxic: 'regex' } },
      { id: 'scache', type: 'semantic-cache', x: 2 * X, y: 120 },
      { id: 'rewrite', type: 'query-rewrite', x: 3 * X, y: 0 },
      { id: 'ret', type: 'retriever', x: 4 * X, y: 0, params: { topK: 40, hybrid: true, chunking: 'contextual' } },
      { id: 'rr', type: 'reranker', x: 5 * X, y: 0 },
      { id: 'pc', type: 'prompt-cache', x: 5 * X, y: 220 },
      { id: 'llm', type: 'api-llm', x: 6 * X, y: 120 },
      { id: 'og', type: 'output-guard', x: 7 * X, y: 120, params: { grounding: 'llm' } },
      { id: 'resp', type: 'response', x: 8 * X, y: 120 },
    ],
    edges: [['traffic', 'guard'], ['guard', 'scache', 'pass'], ['scache', 'rewrite', 'miss'], ['rewrite', 'ret'], ['ret', 'rr'], ['rr', 'pc'], ['pc', 'llm'], ['llm', 'og'], ['og', 'resp']],
    notes: [{ x: 0, y: 300, text: 'Retrieve wide (top-40, hybrid, contextual chunks), rerank to 5, cache the shared prefix. Semantic cache answers repeats; guardrails screen both directions.' }],
    tour: [
      { title: 'Half the traffic never hits the model', body: 'The semantic cache answers repeated questions in ~40 ms for almost nothing. Check its hit rate on the node.', watch: ['cacheHit', 'p99', 'spend'] },
      { title: 'Now get greedy', body: 'Lower the similarity threshold to 0.82 to squeeze out more hits. Watch the "wrong hits" on the cache node and accuracy up top.', watch: ['cacheHit', 'accuracy'], action: { label: 'Threshold → 0.82', patch: { node: 'scache', params: { threshold: 0.82 } } } },
      { title: 'Put it back', body: 'A cache that answers the wrong question is worse than no cache. Restore 0.90.', action: { label: 'Threshold → 0.90', patch: { node: 'scache', params: { threshold: 0.9 } } } },
    ],
  },
  {
    id: 'selfhost',
    name: 'Self-hosted Llama 3.1 70B',
    blurb: 'Your own GPUs: watch utilization, KV cache and queueing. Try the spike pattern.',
    theme: 'Serving',
    level: 'Intermediate',
    lesson: 'Where GPU capacity runs out, and what KV cache has to do with it.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0, params: { rps: 20, systemTokens: 1500, knowledgeShare: 0 } },
      { id: 'rl', type: 'rate-limit', x: X, y: 0, params: { rate: 400, burst: 800 } },
      { id: 'llm', type: 'self-llm', x: 2 * X, y: 0 },
      { id: 'resp', type: 'response', x: 3 * X, y: 0 },
    ],
    edges: [['traffic', 'rl'], ['rl', 'llm'], ['llm', 'resp']],
    notes: [{ x: 0, y: 130, text: 'Llama 3.1 70B in FP8 on 2 replicas × 2 H100s. Decode is bandwidth-bound: every step re-reads 66 GB of weights. The cluster tops out near 46 calls/s; past that, requests queue.' }],
    tour: [
      { title: 'Find the capacity ceiling', body: 'The offered-load slider sets requests per second. Raise it past the cluster’s capacity (~46 calls/s) and follow the queue.', watch: ['p99', 'failing'], action: { label: 'Set load to 70/s', load: 70 } },
      { title: 'Saturation', body: 'Utilization pins at 100%, the queue grows every second, p99 climbs to the 60 s timeout and clients give up. The node shows how many are waiting.', watch: ['p99', 'failing', 'goodput'], action: { label: 'Inspect the LLM', select: 'llm' } },
      { title: 'Scale out', body: 'Double the replicas. Cost doubles too — check $/hour.', watch: ['p99', 'spend'], action: { label: 'Replicas → 4', patch: { node: 'llm', params: { replicas: 4 } } } },
      { title: 'Now break memory instead', body: 'Turn off PagedAttention: each sequence reserves max_model_len of KV cache, the batch collapses, and the same GPUs serve far less.', watch: ['p99', 'goodput'], action: { label: 'PagedAttention off', patch: { node: 'llm', params: { pagedAttention: false } } } },
    ],
  },
  {
    id: 'resilient',
    name: 'Resilient gateway (outage drill)',
    blurb: 'Primary provider goes down mid-run. Retries + breaker + fallback keep you up.',
    theme: 'Reliability',
    level: 'Intermediate',
    lesson: 'How breakers and fallbacks turn a provider outage into a blip.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 80, params: { rps: 10, knowledgeShare: 0 } },
      { id: 'retry', type: 'retry', x: X, y: 80 },
      { id: 'pc', type: 'prompt-cache', x: 2 * X, y: 0 },
      { id: 'primary', type: 'api-llm', x: 3 * X, y: 0, params: { model: 'claude-sonnet-5-5', incident: 'outage' }, label: 'Primary: Sonnet 5.5' },
      { id: 'fallback', type: 'self-llm', x: 2.5 * X, y: 190, params: { model: 'llama31-8b', gpu: 'l4', tp: '1', replicas: 4, precision: 'fp8' }, label: 'Fallback: Llama 8B' },
      { id: 'resp', type: 'response', x: 4 * X, y: 80 },
    ],
    edges: [['traffic', 'retry'], ['retry', 'pc', 'primary'], ['pc', 'primary'], ['retry', 'fallback', 'fallback'], ['primary', 'resp'], ['fallback', 'resp']],
    notes: [{ x: 0, y: 240, text: 'Sonnet 5.5 suffers a full outage for 24 s every 2 minutes (simulated). Retries back off, the breaker trips, and traffic fails over to a self-hosted Llama 8B.' }],
    tour: [
      { title: 'Wait for the outage', body: 'Around 48 s into each 2-minute cycle the primary returns 529s. Watch the breaker on the retry node flip OPEN and traffic swing to the fallback edge.', watch: ['failing', 'p99', 'accuracy'] },
      { title: 'Without a breaker', body: 'Disable the circuit breaker: every request now burns retries + backoff against a dead provider before failing over.', watch: ['p99', 'failing'], action: { label: 'Breaker off', patch: { node: 'retry', params: { breaker: false } } } },
      { title: 'Restore it', body: 'Fail fast, fail over. Accuracy dips during the outage because Llama 8B is weaker — the price of staying up.', action: { label: 'Breaker on', patch: { node: 'retry', params: { breaker: true } } } },
    ],
  },
  {
    id: 'router',
    name: 'Cost-optimized router',
    blurb: 'Exact cache + router: easy traffic to Haiku 5.5, hard to Opus 5.5.',
    theme: 'Cost',
    level: 'Intro',
    lesson: 'Why routing by difficulty cuts spend without hurting accuracy.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 80, params: { rps: 20, hardShare: 30, knowledgeShare: 0 } },
      { id: 'cache', type: 'exact-cache', x: X, y: 80 },
      { id: 'router', type: 'router', x: 2 * X, y: 80 },
      { id: 'small', type: 'api-llm', x: 3 * X, y: 0, params: { model: 'claude-haiku-5-5' }, label: 'Haiku 5.5' },
      { id: 'large', type: 'api-llm', x: 3 * X, y: 180, params: { model: 'claude-opus-5-5' }, label: 'Opus 5.5' },
      { id: 'resp', type: 'response', x: 4 * X, y: 80 },
    ],
    edges: [['traffic', 'cache'], ['cache', 'router', 'miss'], ['router', 'small', 'small'], ['router', 'large', 'large'], ['small', 'resp'], ['large', 'resp']],
    notes: [{ x: 0, y: 220, text: 'Exact-match cache first, then a trained router: easy questions to Haiku 5.5 ($0.10/$0.50), hard ones to Opus 5.5 ($4/$20).' }],
    tour: [
      { title: 'Where the money goes', body: 'Opus handles ~a third of traffic but nearly all the spend. Check $/min on each model node.', watch: ['spend', 'accuracy'] },
      { title: 'Play it safe?', body: 'Send everything to Opus by maxing the router\'s bias toward the large model. Accuracy barely moves; spend jumps.', watch: ['spend', 'accuracy'], action: { label: 'Bias → 100%', patch: { node: 'router', params: { bias: 100 } } } },
      { title: 'Back to routing', body: 'Restore 10% bias.', action: { label: 'Bias → 10%', patch: { node: 'router', params: { bias: 10 } } } },
    ],
  },
  {
    id: 'crew',
    name: 'CrewAI research crew',
    blurb: 'Three agents in sequence, each looping over tools. See how calls and context multiply.',
    theme: 'Agents',
    level: 'Advanced',
    lesson: 'How agent steps compound failure, latency and cost.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0, params: { rps: 0.3, requests: 400, outputTokens: 900, knowledgeShare: 0, hardShare: 60, timeoutS: 600 } },
      { id: 'agent', type: 'agent', x: X, y: 0, params: { framework: 'crewai', topology: 'sequential', agents: 3, steps: 5 } },
      { id: 'pc', type: 'prompt-cache', x: 2 * X, y: 0 },
      { id: 'llm', type: 'api-llm', x: 3 * X, y: 0, params: { model: 'claude-opus-5-5' } },
      { id: 'resp', type: 'response', x: 4 * X, y: 0 },
    ],
    edges: [['traffic', 'agent'], ['agent', 'pc'], ['pc', 'llm'], ['llm', 'resp']],
    notes: [{ x: 0, y: 130, text: 'A CrewAI crew of 3 agents, each looping ~5 tool steps on Opus 5.5. One user request becomes ~17 LLM calls with growing context.' }],
    tour: [
      { title: 'Compounding failure', body: '15 steps at 97% each succeed only ~63% of the time. Look at "tasks failed" on the agent node and accuracy up top.', watch: ['accuracy', 'spend', 'p99'] },
      { title: 'Shorter chains', body: 'Cut each agent to 2 steps. Reliability, latency and cost all improve together.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Steps → 2', patch: { node: 'agent', params: { steps: 2 } } } },
      { title: 'Drop the framework tax', body: 'Switch to a raw SDK loop: no role prompts or orchestration overhead.', action: { label: 'Framework → raw', patch: { node: 'agent', params: { framework: 'raw' } } } },
    ],
  },
  {
    id: 'longchat',
    name: 'Long conversation assistant',
    blurb: '20-turn chats. Compare full history vs. window vs. summary vs. memory.',
    theme: 'Memory',
    level: 'Intermediate',
    lesson: 'The cost and accuracy trade-off of every context strategy.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0, params: { turns: 20, rps: 6, knowledgeShare: 0 } },
      { id: 'ctx', type: 'context-mgr', x: X, y: 0, params: { strategy: 'summary' } },
      { id: 'pc', type: 'prompt-cache', x: 2 * X, y: 0 },
      { id: 'llm', type: 'api-llm', x: 3 * X, y: 0 },
      { id: 'resp', type: 'response', x: 4 * X, y: 0 },
    ],
    edges: [['traffic', 'ctx'], ['ctx', 'pc'], ['pc', 'llm'], ['llm', 'resp']],
    notes: [{ x: 0, y: 130, text: '20-turn conversations. History grows every turn; a rolling summary keeps the recent turns verbatim and compresses the rest.' }],
    tour: [
      { title: 'Send everything', body: 'Switch to full history: every turn re-sends the whole conversation, so tokens per request keep growing.', watch: ['spend', 'p99'], action: { label: 'Strategy → full', patch: { node: 'ctx', params: { strategy: 'full' } } } },
      { title: 'Forget aggressively', body: 'A 2-turn sliding window is cheap, but follow-ups that refer back lose their context.', watch: ['accuracy', 'spend'], action: { label: 'Window K=2', patch: { node: 'ctx', params: { strategy: 'window', k: 2 } } } },
      { title: 'Balance', body: 'Back to rolling summary + 6 recent turns.', action: { label: 'Summary, K=6', patch: { node: 'ctx', params: { strategy: 'summary', k: 6 } } } },
    ],
  },
  {
    id: 'graphrag',
    name: 'GraphRAG research assistant',
    blurb: 'Questions that connect many facts: a knowledge graph answers what vector search cannot.',
    theme: 'RAG',
    level: 'Advanced',
    lesson: 'When multi-hop and "main themes" questions need a graph instead of top-k chunks.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 60, params: { rps: 4, knowledgeShare: 85, multiHopShare: 40, globalShare: 20 } },
      { id: 'guard', type: 'input-guard', x: X, y: 60 },
      { id: 'rag', type: 'rag-graph', x: 2 * X, y: 0 },
      { id: 'pc', type: 'prompt-cache', x: 2 * X, y: 170 },
      { id: 'llm', type: 'api-llm', x: 3 * X, y: 60, params: { model: 'claude-opus-5-5' } },
      { id: 'og', type: 'output-guard', x: 4 * X, y: 60, params: { grounding: 'llm' } },
      { id: 'resp', type: 'response', x: 5 * X, y: 60 },
    ],
    edges: [['traffic', 'guard'], ['guard', 'rag', 'pass'], ['rag', 'pc'], ['pc', 'llm'], ['llm', 'og'], ['og', 'resp']],
    notes: [{ x: 0, y: 250, text: '40% of questions hop across several documents and 20% ask about themes across the whole corpus. A graph of entities and community summaries answers both.' }],
    tour: [
      { title: 'Multi-hop answers', body: 'Check accuracy up top: the graph follows links between entities that top-k chunk search would split apart.', watch: ['accuracy', 'p99'] },
      { title: 'Grounding costs time', body: 'The LLM judge on the output adds ~400 ms but catches unsupported claims. Turn it off and compare.', watch: ['p99', 'accuracy'], action: { label: 'Grounding off', patch: { node: 'og', params: { grounding: 'off' } } } },
      { title: 'Put it back', body: 'A research assistant that invents citations is worse than a slow one.', action: { label: 'Grounding → judge', patch: { node: 'og', params: { grounding: 'llm' } } } },
    ],
  },
  {
    id: 'crag',
    name: 'Corrective RAG with web fallback',
    blurb: 'Grade what was retrieved; when it is stale or off-topic, search the web instead.',
    theme: 'RAG',
    level: 'Intermediate',
    lesson: 'How grading retrieval rescues questions your documents cannot answer.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0, params: { rps: 6, knowledgeShare: 80, freshShare: 30 } },
      { id: 'rewrite', type: 'query-rewrite', x: X, y: 0 },
      { id: 'rag', type: 'rag-corrective', x: 2 * X, y: 0 },
      { id: 'rr', type: 'reranker', x: 3 * X, y: 0 },
      { id: 'llm', type: 'api-llm', x: 4 * X, y: 0 },
      { id: 'og', type: 'output-guard', x: 5 * X, y: 0, params: { grounding: 'classifier' } },
      { id: 'resp', type: 'response', x: 6 * X, y: 0 },
    ],
    edges: [['traffic', 'rewrite'], ['rewrite', 'rag'], ['rag', 'rr'], ['rr', 'llm'], ['llm', 'og'], ['og', 'resp']],
    notes: [{ x: 0, y: 130, text: 'Almost a third of questions are about things newer than your documents. The corrective step grades each retrieval and falls back to web search when it is poor.' }],
    tour: [
      { title: 'Fresh questions', body: 'Watch accuracy: stale documents would answer 30% of these wrongly; the web fallback catches most of them.', watch: ['accuracy', 'p99', 'spend'] },
      { title: 'Rewrite differently', body: 'Switch the rewriter to HyDE: it drafts a hypothetical answer and searches with that. Compare recall, latency and spend.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Rewriter → HyDE', patch: { node: 'rewrite', params: { mode: 'hyde' } } } },
    ],
  },
  {
    id: 'support',
    name: 'Safe customer-support bot',
    blurb: 'Guardrails both ways, cached FAQs, summarized history and contextual retrieval on Haiku.',
    theme: 'Safety',
    level: 'Advanced',
    lesson: 'How to keep a public bot cheap, grounded and hard to attack — all at once.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 120, params: { rps: 12, turns: 6, knowledgeShare: 75 } },
      { id: 'guard', type: 'input-guard', x: X, y: 120, params: { offtopic: 'classifier' } },
      { id: 'scache', type: 'semantic-cache', x: 2 * X, y: 120 },
      { id: 'ctx', type: 'context-mgr', x: 3 * X, y: 0, params: { strategy: 'summary' } },
      { id: 'rag', type: 'rag-contextual', x: 4 * X, y: 0 },
      { id: 'pc', type: 'prompt-cache', x: 4 * X, y: 220 },
      { id: 'llm', type: 'api-llm', x: 5 * X, y: 120, params: { model: 'claude-haiku-5-5' } },
      { id: 'og', type: 'output-guard', x: 6 * X, y: 120 },
      { id: 'resp', type: 'response', x: 7 * X, y: 120 },
    ],
    edges: [['traffic', 'guard'], ['guard', 'scache', 'pass'], ['scache', 'ctx', 'miss'], ['ctx', 'rag'], ['rag', 'pc'], ['pc', 'llm'], ['llm', 'og'], ['og', 'resp']],
    notes: [{ x: 0, y: 320, text: 'Six-turn support chats on Haiku 5.5. Off-topic and attack traffic is screened before it costs anything; repeated FAQs come from the semantic cache.' }],
    tour: [
      { title: 'Cheap by design', body: 'Haiku plus a semantic cache keeps $/hour low. Check the cache hit rate and spend.', watch: ['spend', 'cacheHit', 'accuracy'] },
      { title: 'Drop the input screen', body: 'Turn off jailbreak detection and watch the failing column: attacks now reach the model.', watch: ['failing', 'accuracy'], action: { label: 'Jailbreak → off', patch: { node: 'guard', params: { jailbreak: 'off' } } } },
      { title: 'Restore it', body: 'A 22 ms classifier is cheap insurance for a public bot.', action: { label: 'Jailbreak → classifier', patch: { node: 'guard', params: { jailbreak: 'classifier' } } } },
    ],
  },
  {
    id: 'coder',
    name: 'Coding agent harness',
    blurb: 'A ReAct loop that edits code in a microVM, checked by tests before anything ships.',
    theme: 'Agents',
    level: 'Advanced',
    lesson: 'What a harness adds around the model: rules, sandboxes and verification gates.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 60, params: { rps: 0.4, requests: 300, outputTokens: 900, knowledgeShare: 0, hardShare: 60, toolTaskShare: 80, timeoutS: 600 } },
      { id: 'rules', type: 'rules-files', x: X, y: 60 },
      { id: 'agent', type: 'agent-react', x: 2 * X, y: 60 },
      { id: 'code', type: 'tool-code', x: 3 * X, y: 0 },
      { id: 'sb', type: 'sb-firecracker', x: 3 * X, y: 170 },
      { id: 'gate', type: 'verify-gates', x: 4 * X, y: 60 },
      { id: 'pc', type: 'prompt-cache', x: 5 * X, y: 60 },
      { id: 'llm', type: 'api-llm', x: 6 * X, y: 60, params: { model: 'claude-opus-5-5' } },
      { id: 'resp', type: 'response', x: 7 * X, y: 60 },
    ],
    edges: [['traffic', 'rules'], ['rules', 'agent'], ['agent', 'code'], ['code', 'sb'], ['sb', 'gate'], ['gate', 'pc'], ['pc', 'llm'], ['llm', 'resp']],
    notes: [{ x: 0, y: 250, text: 'Each task loops through tool calls that run code inside a Firecracker microVM. Tests and type checks gate the result before it reaches the user.' }],
    tour: [
      { title: 'Long, expensive tasks', body: 'One request is a whole agent run. Look at p99 and spend per task on the agent node.', watch: ['p99', 'spend', 'accuracy'], action: { label: 'Inspect the agent', select: 'agent' } },
      { title: 'Fewer steps', body: 'Cap the loop at 3 steps: faster and cheaper, but harder tasks stop short.', watch: ['accuracy', 'p99', 'spend'], action: { label: 'Steps → 3', patch: { node: 'agent', params: { steps: 3 } } } },
    ],
  },
  {
    id: 'gateway',
    name: 'Multi-provider LLM gateway',
    blurb: 'Auth, quotas, a shared response cache and failover between two models behind one endpoint.',
    theme: 'Reliability',
    level: 'Intermediate',
    lesson: 'How a gateway centralises limits, caching and failover for every app.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 90, params: { rps: 30, knowledgeShare: 0 } },
      { id: 'auth', type: 'auth', x: X, y: 90 },
      { id: 'rl', type: 'rate-limit', x: 2 * X, y: 90, params: { rate: 40, burst: 80 } },
      { id: 'gw', type: 'llm-gateway', x: 3 * X, y: 90 },
      { id: 'cache', type: 'exact-cache', x: 4 * X, y: 90 },
      { id: 'retry', type: 'retry', x: 5 * X, y: 90 },
      { id: 'primary', type: 'api-llm', x: 6 * X, y: 0, params: { model: 'claude-sonnet-5-5' }, label: 'Primary: Sonnet 5.5' },
      { id: 'fallback', type: 'api-llm', x: 6 * X, y: 190, params: { model: 'claude-haiku-5-5' }, label: 'Fallback: Haiku 5.5' },
      { id: 'resp', type: 'response', x: 7 * X, y: 90 },
    ],
    edges: [['traffic', 'auth'], ['auth', 'rl'], ['rl', 'gw'], ['gw', 'cache'], ['cache', 'retry', 'miss'], ['retry', 'primary', 'primary'], ['retry', 'fallback', 'fallback'], ['primary', 'resp'], ['fallback', 'resp']],
    notes: [{ x: 0, y: 290, text: 'Every app in the company calls one endpoint. The gateway authenticates, throttles, caches identical calls and fails over to Haiku when Sonnet errors.' }],
    tour: [
      { title: 'Throttled at the door', body: 'The token bucket admits 40/s. Push load past it and watch what gets rejected before it costs money.', watch: ['failing', 'spend'], action: { label: 'Set load to 60/s', load: 60 } },
      { title: 'Open the gate', body: 'Raise the limit. Nothing is rejected now, but spend follows load.', watch: ['spend', 'p99'], action: { label: 'Rate → 100/s', patch: { node: 'rl', params: { rate: 100, burst: 200 } } } },
    ],
  },
  {
    id: 'voice',
    name: 'Realtime voice assistant',
    blurb: 'Speech in, speech out: every millisecond of ASR, model and TTS adds to the pause.',
    theme: 'Serving',
    level: 'Intro',
    lesson: 'Why voice needs a small fast model and a short context window.',
    nodes: [
      { id: 'traffic', type: 'traffic', x: 0, y: 0, params: { rps: 5, turns: 10, knowledgeShare: 0, outputTokens: 120 } },
      { id: 'asr', type: 'asr', x: X, y: 0 },
      { id: 'ctx', type: 'context-mgr', x: 2 * X, y: 0, params: { strategy: 'window', k: 4 } },
      { id: 'llm', type: 'api-llm', x: 3 * X, y: 0, params: { model: 'claude-haiku-5-5' } },
      { id: 'tts', type: 'tts', x: 4 * X, y: 0 },
      { id: 'resp', type: 'response', x: 5 * X, y: 0 },
    ],
    edges: [['traffic', 'asr'], ['asr', 'ctx'], ['ctx', 'llm'], ['llm', 'tts'], ['tts', 'resp']],
    notes: [{ x: 0, y: 130, text: 'Ten-turn spoken conversations. Users notice a pause above ~800 ms, so the model is Haiku 5.5 and only the last four turns are sent.' }],
    tour: [
      { title: 'Time to first word', body: 'Watch time to first token: it is what the caller hears as a pause.', watch: ['ttft', 'p99'] },
      { title: 'A bigger model', body: 'Swap in Opus 5.5. Answers improve a little; the pause grows a lot.', watch: ['ttft', 'accuracy', 'spend'], action: { label: 'Model → Opus 5.5', patch: { node: 'llm', params: { model: 'claude-opus-5-5' } } } },
      { title: 'Back to Haiku', body: 'For voice, speed is the feature.', action: { label: 'Model → Haiku 5.5', patch: { node: 'llm', params: { model: 'claude-haiku-5-5' } } } },
    ],
  },
  ...RAG_ARCHITECTURES,
];

export function materialize(t: Template) {
  return {
    nodes: t.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
      position: { x: n.x, y: n.y * Y_SCALE },
      params: { ...REGISTRY[n.type].defaults, ...(n.params ?? {}) },
    })),
    edges: t.edges.map(([s, tg, h], i) => ({ id: `e${i}-${s}-${tg}`, source: s, target: tg, sourceHandle: h ?? REGISTRY[t.nodes.find((n) => n.id === s)!.type].outputs[0]?.id })),
  };
}
