// Builds the "Agentic harness" reference design as an .aisd file and a /sandbox share link, then simulates it.
// `node_modules/.bin/tsx scripts/harness-design.ts` → media/agentic-harness.aisd + prints the share URL and run metrics.
import { writeFileSync, mkdirSync } from 'node:fs';
import { checkDesign, encodeShare } from '../src/designFile';
import { REGISTRY } from '../src/engine/registry';
import { simulate, type Design } from '../src/engine/simulate';

type P = Record<string, number | string | boolean>;
type Part = { id: string; type: string; params?: P; label?: string; handle?: string };
type Section = { title: string; color: string; parts: Part[]; wired?: boolean; short?: boolean };

// The request path runs through these sections in order; the last one is a side panel with no wires.
const SECTIONS: Section[] = [
  {
    title: '① Entry & trust boundary — who is asking, and is the input safe to read?',
    color: 'grey',
    parts: [
      { id: 'traffic', type: 'traffic', params: { rps: 2, requests: 2000, toolTaskShare: 60, knowledgeShare: 40, multiHopShare: 15, injection: 6, jailbreak: 3, pii: 5, turns: 4, hardShare: 45, timeoutS: 600 } },
      { id: 'sse', type: 'api-sse', label: 'Streaming API (events)' },
      { id: 'auth', type: 'auth' },
      { id: 'ig', type: 'input-guard', handle: 'pass', params: { injection: 'llm', jailbreak: 'llm', pii: 'llm', toxic: 'regex', offtopic: 'off', exec: 'par' } },
      { id: 'spot', type: 'spotlighting', label: 'Spotlight untrusted tool/web text' },
    ],
  },
  {
    title: '② Context delivery — hand the model the files, logs and tests it needs (no more)',
    color: 'blue',
    parts: [
      { id: 'rules', type: 'rules-files', label: 'AGENTS.md / rules files' },
      { id: 'upload', type: 'file-upload', label: 'Files, logs & failing tests' },
      { id: 'assemble', type: 'context-assembly' },
    ],
  },
  {
    title: '③ Context management — retrieve, rank, compact, cache',
    color: 'blue',
    parts: [
      { id: 'rag', type: 'rag-hybrid', label: 'Code/doc search (hybrid + rerank)' },
      { id: 'compact', type: 'ctx-compaction' },
      { id: 'lim', type: 'lim-mitigation' },
      { id: 'pcache', type: 'prompt-cache' },
    ],
  },
  {
    title: '④ Orchestration — durable workflow, hooks, approval gates',
    color: 'amber',
    parts: [
      { id: 'durable', type: 'rt-durable', params: { retries: 2 } },
      { id: 'hooks', type: 'hooks', label: 'Hooks (pre/post tool)' },
      { id: 'perm', type: 'permissions' },
      { id: 'hitl', type: 'hitl', label: 'Approval gate (risky actions)' },
    ],
  },
  {
    title: '⑤ Agent loop — think → act → observe until done or budget spent',
    color: 'purple',
    parts: [
      { id: 'loop', type: 'agent-react', label: 'Agent loop (ReAct)', params: { steps: 6, maxIter: 25, pStep: 98, parallelTools: true } },
      { id: 'stop', type: 'stop-criteria' },
      { id: 'todo', type: 'planning-artifacts', label: 'Plan / to-do scratchpad' },
      { id: 'think', type: 'reasoning' },
    ],
  },
  {
    title: '⑥ Sub-agents & ⑦ skills — split the work, reuse procedures',
    color: 'purple',
    parts: [
      { id: 'skills', type: 'skills', label: 'Skills / playbooks' },
      { id: 'subs', type: 'subagents', label: 'Sub-agents (explore, test, review)' },
      { id: 'handoff', type: 'handoff' },
      { id: 'a2a', type: 'a2a', label: 'Agent-to-agent calls' },
    ],
  },
  {
    title: '⑧ Tool interface — typed, validated, allow-listed, idempotent calls',
    color: 'green',
    parts: [
      { id: 'reg', type: 'tool-registry' },
      { id: 'args', type: 'arg-validation' },
      { id: 'allow', type: 'tool-allowlist' },
      { id: 'par', type: 'parallel-tools' },
      { id: 'tretry', type: 'tool-retry' },
      { id: 'trunc', type: 'tool-truncation' },
    ],
  },
  {
    title: '⑨ Tools — MCP, shell, browser, web, APIs, SQL',
    color: 'green',
    parts: [
      { id: 'mcp', type: 'tool-mcp', label: 'MCP servers (git, issues, CI)' },
      { id: 'code', type: 'tool-code', label: 'Shell / code runner' },
      { id: 'browser', type: 'tool-browser', label: 'Browser interaction' },
      { id: 'web', type: 'tool-web' },
      { id: 'api', type: 'tool-api', label: 'REST / GraphQL APIs' },
      { id: 'sql', type: 'tool-sql' },
    ],
  },
  {
    title: '⑩ Execution environment — isolated, least-privilege sandbox',
    color: 'red',
    parts: [
      { id: 'creds', type: 'least-privilege' },
      { id: 'sandbox', type: 'sb-firecracker', params: { warm: true } },
      { id: 'fs', type: 'filesystem', label: 'Workspace filesystem (artifacts)' },
    ],
  },
  {
    title: '⑪ Durable state — progress lives outside the context window',
    color: 'amber',
    parts: [
      { id: 'session', type: 'session-store', label: 'Checkpoints & session recovery' },
      { id: 'episodic', type: 'mem-episodic', label: 'Episodic memory (past runs)' },
    ],
  },
  {
    title: '⑫ Model',
    color: 'grey',
    parts: [
      { id: 'llm', type: 'api-llm', params: { model: 'claude-opus-5-5' } },
      { id: 'parse', type: 'output-parser' },
    ],
  },
  {
    title: '⑬ Verification — tests, review, self-correction, output checks',
    color: 'green',
    parts: [
      { id: 'gates', type: 'verify-gates', label: 'Tests · lint · types' },
      { id: 'review', type: 'review-agent' },
      { id: 'fix', type: 'self-correct' },
      { id: 'og', type: 'output-guard', params: { onFail: 'regen' } },
      { id: 'resp', type: 'response' },
    ],
  },
  {
    title: '⑭ Observability & evals — see every step, learn from failures',
    color: 'grey',
    wired: false,
    short: true, // these cards have no metrics, so the section is shorter
    parts: [
      { id: 'transcripts', type: 'transcripts' },
      { id: 'logs', type: 'logging' },
      { id: 'audit', type: 'audit-trail' },
      { id: 'cost', type: 'cost-monitor' },
      { id: 'evals', type: 'agent-evals' },
      { id: 'replay', type: 'replay-env' },
      { id: 'regress', type: 'regression-suite' },
      { id: 'dash', type: 'dashboards' },
      { id: 'alerts', type: 'alerting' },
      { id: 'judge', type: 'llm-judge-eval' },
      { id: 'golden', type: 'golden-set' },
      { id: 'feedback', type: 'feedback-capture' },
    ],
  },
];

// ------------------------------------------------------------------ layout: a strict 12-column grid
// Every part sits on a column (x = col × COL) and every row is exactly 12 parts wide, so columns line up down the
// whole canvas, every row starts and ends at the same x, and wires run straight. Sections hug their columns.
const COL = 360; // matches layout.ts COLUMN: a 248px part + 112px for the wire
const PART_W = 248;
const PER_ROW = 12;
const INSET = 34; // section padding left/right of its parts (leaves a 44px gutter between neighbouring sections)
const TITLE_H = 64; // section title band above the parts
const PART_H = 176; // room for the tallest part card
const SEC_H = TITLE_H + PART_H + 26;
const ROW_GAP = 110; // the return wire to the next row runs through this gutter
const ROW_PITCH = SEC_H + ROW_GAP;
const FULL_W = (PER_ROW - 1) * COL + PART_W + INSET * 2;
const BANNER_H = 64;

const nodes: Design['nodes'] & { x: number; y: number; label?: string }[] = [] as never;
const annotations: { x: number; y: number; text: string; kind: 'section'; w: number; h: number; color: string }[] = [];
const spine: Part[] = [];

// banner across the top: what this design is, in one breath
annotations.push({
  kind: 'section',
  x: -INSET,
  y: -(BANNER_H + ROW_GAP / 2),
  w: FULL_W,
  h: BANNER_H,
  color: 'purple',
  text: 'Agentic harness — a request crosses the trust boundary and gets just-enough context; a durable workflow runs the agent loop; every tool call is typed, validated, allow-listed, retried idempotently and run in a sandbox; progress is checkpointed outside the context window; nothing ships until tests, review and output checks pass; every step lands in traces that feed evals and replay.',
});

let slot = 0; // running column count across rows
for (const s of SECTIONS) {
  const row = Math.floor(slot / PER_ROW);
  const col = slot % PER_ROW;
  if (col + s.parts.length > PER_ROW) throw new Error(`section "${s.title}" would cross a row boundary at slot ${slot}`);
  const y = row * ROW_PITCH;
  annotations.push({ kind: 'section', x: col * COL - INSET, y, w: (s.parts.length - 1) * COL + PART_W + INSET * 2, h: s.short ? TITLE_H + 96 : SEC_H, text: s.title, color: s.color });
  s.parts.forEach((p, i) => {
    if (!REGISTRY[p.type]) throw new Error(`unknown part type ${p.type}`);
    nodes.push({ id: p.id, type: p.type, params: { ...(REGISTRY[p.type].defaults ?? {}), ...(p.params ?? {}) }, ...(p.label ? { label: p.label } : {}), x: (col + i) * COL, y: y + TITLE_H } as never);
    if (s.wired !== false) spine.push(p);
  });
  slot += s.parts.length;
}
if (slot % PER_ROW) throw new Error(`last row is ${slot % PER_ROW} of ${PER_ROW} parts; rows must be full`);
const edges = spine.slice(0, -1).map((p, i) => ({ id: `e-${p.id}-${spine[i + 1].id}`, source: p.id, target: spine[i + 1].id, sourceHandle: p.handle ?? REGISTRY[p.type].outputs[0]?.id ?? null }));

const name = 'Agentic harness — reference design';
const opened = checkDesign({ nodes, edges, annotations }, name);
if (!opened.ok) throw new Error(opened.error);
const file = { format: 'sketch-ai-design', version: 1, name, savedAt: new Date().toISOString(), design: opened.design };
const text = JSON.stringify(file, null, 2);
mkdirSync('media', { recursive: true });
writeFileSync('media/agentic-harness.aisd', text);
const code = await encodeShare(text);
const url = `http://localhost:3000/sandbox#d=${code}`;
writeFileSync('media/agentic-harness.url.txt', url + '\n');

const r = simulate({ nodes: nodes.map((n) => ({ id: n.id, type: n.type, params: n.params })), edges } as Design, 42);
console.log(`parts ${nodes.length}, wires ${edges.length}, share URL ${url.length} chars → media/agentic-harness.url.txt`);
console.log(JSON.stringify({ counts: r.counts, p50s: +(r.latency.p50 / 1000).toFixed(1), p99s: +(r.latency.p99 / 1000).toFixed(1), costPer1k: +r.costPer1k.toFixed(2), accuracy: +r.quality.accuracy.toFixed(3), safety: r.safety }));
const errs: Record<string, number> = {};
for (const p of r.samplePaths) if (p.status !== "ok") errs[p.nodes.at(-1) ?? "?"] = (errs[p.nodes.at(-1) ?? "?"] ?? 0) + 1;
console.log("non-ok sample paths end at:", errs);
