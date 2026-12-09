// Builds the T3 Code (open-source control plane for coding agents) end-to-end architecture as an .aisd file and a
// /sandbox share link, then simulates it.  Sources: github.com/pingdotgg/t3code README, AGENTS.md, docs/internals.
// `node_modules/.bin/tsx scripts/t3code-design.ts` → media/t3code.aisd + media/t3code.url.txt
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
    title: '① Clients & remote access — web, desktop and phone drive the machine that owns the code',
    color: 'grey',
    parts: [
      { id: 'traffic', type: 'traffic', label: 'Developers starting agent turns', params: { rps: 0.5, requests: 1500, turns: 6, toolTaskShare: 80, knowledgeShare: 20, multiHopShare: 10, hardShare: 55, outputTokens: 900, timeoutS: 900, injection: 3, jailbreak: 0, pii: 2 } },
      { id: 'clients', type: 'chat-ui', label: 'Web · Electron desktop · mobile' },
      { id: 'remote', type: 'remote-access', label: 'LAN / Tailscale / relay tunnel' },
      { id: 'auth', type: 'auth', label: 'Environment auth + pairing links' },
      { id: 'ws', type: 'api-ws', label: 'Authenticated RPC over WebSocket' },
      { id: 'contracts', type: 'schema-validate', label: 'Typed wire contracts (Effect Schema)' },
    ],
  },
  {
    title: '② Event-sourced orchestration — decide, commit, then act',
    color: 'amber',
    parts: [
      { id: 'orch', type: 'event-orchestrator', label: 'Orchestrator → EventSink' },
      { id: 'outbox', type: 'outbox-worker', label: 'EffectWorker (outbox, spawn-id claims)', params: { claims: 'spawn-id' } },
      { id: 'proj', type: 'session-store', label: 'SQLite projections (state of threads)' },
    ],
  },
  {
    title: '③ Workspace isolation',
    color: 'blue',
    parts: [
      { id: 'worktree', type: 'git-worktree' },
      { id: 'ckpt', type: 'git-checkpoint' },
      { id: 'rules', type: 'rules-files', label: 'AGENTS.md / CLAUDE.md' },
    ],
  },
  {
    title: '④ Providers — one interface, many agent CLIs, native approvals',
    color: 'purple',
    parts: [
      { id: 'adapter', type: 'provider-adapter', label: 'Claude Code · Codex · OpenCode · ACP' },
      { id: 'handoff', type: 'handoff', label: 'Hand a task from Claude to Codex' },
      { id: 'perm', type: 'permissions', label: 'Provider permission modes' },
      { id: 'approve', type: 'hitl', label: 'Approve / decline each request' },
    ],
  },
  {
    title: '⑤ Agent turn — the provider runs its own loop on your machine',
    color: 'green',
    parts: [
      { id: 'loop', type: 'agent-react', label: 'Provider agent loop', params: { steps: 6, maxIter: 25, pStep: 98, parallelTools: true } },
      { id: 'mcp', type: 'tool-mcp', label: 'T3 MCP server (injected per thread)' },
      { id: 'pty', type: 'terminal-pty' },
      { id: 'fs', type: 'filesystem', label: 'Project files (stay on the host)' },
      { id: 'settle', type: 'stop-criteria', label: 'Settle open calls on every exit' },
    ],
  },
  {
    title: '⑥ Model — on the plan you already pay for',
    color: 'grey',
    parts: [
      { id: 'pcache', type: 'prompt-cache' },
      { id: 'think', type: 'reasoning', label: 'Effort / model switch per thread' },
      { id: 'llm', type: 'api-llm', label: 'Claude / GPT via your own login', params: { model: 'claude-opus-5-5' } },
    ],
  },
  {
    title: '⑦ Review & ship',
    color: 'green',
    parts: [
      { id: 'gates', type: 'verify-gates', label: 'Agent runs tests · lint · types' },
      { id: 'pr', type: 'git-pr', label: 'Diff → commit → push → PR' },
      { id: 'resp', type: 'response', label: 'Turn settled in every client' },
    ],
  },
  {
    title: '⑧ Operations — sidecars that keep it debuggable and safe',
    color: 'grey',
    wired: false,
    short: true,
    parts: [
      { id: 'transcripts', type: 'transcripts', label: 'Thread transcripts' },
      { id: 'logs', type: 'logging' },
      { id: 'audit', type: 'audit-trail', label: 'Event log = audit trail' },
      { id: 'usage', type: 'cost-monitor', label: 'Usage limits per provider' },
      { id: 'evals', type: 'agent-evals', label: 'Evals on agent-facing text' },
      { id: 'manifest', type: 'model-registry', label: 'Model manifest (remote updates)' },
      { id: 'settings', type: 'feature-flags', label: 'Env defaults + project overrides' },
      { id: 'secrets', type: 'secrets-mgmt', label: 'Provider logins stay on the host' },
      { id: 'notify', type: 'notifications', label: 'Thread finished / needs approval' },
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
  text: 'T3 Code — one Node server on the machine that owns the code drives Claude Code, Codex and any ACP agent for web, desktop and phone clients. Every command becomes events committed with an outbox in one transaction; effects (provider turns, checkpoints, git) run after commit. Each thread gets its own worktree and hidden-ref checkpoints; approvals pass through untouched; the diff ships as a PR.',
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

const name = 'T3 Code — end-to-end production architecture';
const opened = checkDesign({ nodes, edges, annotations }, name);
if (!opened.ok) throw new Error(opened.error);
const file = { format: 'sketch-ai-design', version: 1, name, savedAt: new Date().toISOString(), design: opened.design };
const text = JSON.stringify(file, null, 2);
mkdirSync('media', { recursive: true });
writeFileSync('media/t3code.aisd', text);
const code = await encodeShare(text);
const url = `http://localhost:3000/sandbox#d=${code}`;
writeFileSync('media/t3code.url.txt', url + '\n');

const r = simulate({ nodes: nodes.map((n) => ({ id: n.id, type: n.type, params: n.params })), edges } as Design, 42);
console.log(`parts ${nodes.length}, wires ${edges.length}, share URL ${url.length} chars → media/t3code.url.txt`);
console.log(JSON.stringify({ counts: r.counts, p50s: +(r.latency.p50 / 1000).toFixed(1), p99s: +(r.latency.p99 / 1000).toFixed(1), costPer1k: +r.costPer1k.toFixed(2), accuracy: +r.quality.accuracy.toFixed(3), safety: r.safety }));
const errs: Record<string, number> = {};
for (const p of r.samplePaths) if (p.status !== "ok") errs[p.nodes.at(-1) ?? "?"] = (errs[p.nodes.at(-1) ?? "?"] ?? 0) + 1;
console.log("non-ok sample paths end at:", errs);
