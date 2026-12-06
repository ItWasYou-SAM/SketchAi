import { REGISTRY } from './registry';
import type { Params } from './types';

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
export interface Template {
  id: string;
  name: string;
  blurb: string;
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
