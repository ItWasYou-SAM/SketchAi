// Parts that work beside a step, not after it. An agent calls its tools (MCP servers, code, web, SQL) and
// gets the results back; prompt caching is a setting of the model call. Drawn in a chain they would read as
// stages a request passes through one by one, so they plug into a host instead: a line from the host's top or
// bottom to the part's attach handle. When a request reaches the host, every part attached to it applies at once:
// tools right after the agent has planned its steps, prompt caching just before the model runs.
import { ROW } from './layout';
import { ATTACH, isAttachEdge, portOf, type Side } from './ports';
import { REGISTRY } from './registry';
import type { NodeInstance, Outcome, RunCtx, SimRequest } from './types';
import { stats } from './util';

type E = { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null };

/** Can a part of type `part` plug into a part of type `host`? */
export function canHost(part: string, host: string): boolean {
  const p = REGISTRY[part];
  const h = REGISTRY[host];
  if (!p?.attach || !h || h.attach || h.sidecar) return false;
  if (p.attach === 'model') return !!h.isModel;
  return !!h.isModel || h.type === 'agent' || h.family === 'agent';
}

/** The side of the host an attachment hangs from: tools below their agent, prompt caching above its model. */
export const attachSide = (part: string): Side => (REGISTRY[part]?.attach === 'model' ? 'top' : 'bottom');

/** Edges a request travels along, by source (attachments left out), with side handles read as the first output. */
export function flowOut<T extends E>(edges: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const e of edges) {
    if (isAttachEdge(e)) continue;
    if (!out.has(e.source)) out.set(e.source, []);
    out.get(e.source)!.push({ ...e, sourceHandle: portOf(e.sourceHandle) });
  }
  return out;
}

/** Attachment edges by host. */
export function attachedTo<T extends E>(edges: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const e of edges) {
    if (!isAttachEdge(e)) continue;
    if (!m.has(e.source)) m.set(e.source, []);
    m.get(e.source)!.push(e);
  }
  return m;
}

/** Does the host run its attachments before itself (a model: caching must be set up before the call) or after
 *  (an agent: its tools shape the steps it just planned)? */
export const attachFirst = (host: string) => !!REGISTRY[host]?.isModel;

/**
 * Apply every part attached to `host`. Tools are called side by side: with parallel tool calls on the host, a step
 * waits for the slowest tool, not the sum of them. Returns the attached parts that ran (for onComplete) and the
 * first outcome that was not `next`.
 */
export function runAttached(req: SimRequest, host: NodeInstance, list: { node: NodeInstance; edgeId?: string }[], ctx: RunCtx): { ran: NodeInstance[]; outcome: Outcome } {
  const ran: NodeInstance[] = [];
  let sum = 0;
  let slowest = 0;
  let tools = 0;
  for (const { node, edgeId } of list) {
    const def = REGISTRY[node.type];
    if (!def?.process) continue;
    req.trace.push({ nodeId: node.id, edgeId, ms: 0 });
    stats(ctx, node.id).visits++;
    ran.push(node);
    const before = req.toolMsPerStep;
    const o = def.process(req, node, ctx);
    const d = req.toolMsPerStep - before;
    if (def.attach === 'tools') {
      tools++;
      sum += d;
      slowest = Math.max(slowest, d);
    }
    if (o.kind !== 'next') return { ran, outcome: o };
  }
  if (tools > 1 && host.params.parallelTools) req.toolMsPerStep -= sum - slowest;
  return { ran, outcome: { kind: 'next' } };
}

// ---------------------------------------------------------------------------------- older designs

type P = { id: string; type: string; x: number; y: number };

/**
 * Older designs (and every template drawn before attachments) chain tools and prompt caching between steps.
 * Take each such part out of the chain, join its neighbours, and plug it into the nearest host: an agent upstream
 * for tools (the one that calls them), else a model downstream. Caches that answer on a hit get their hit line
 * drawn to the response, so the bypass around the model is visible. With `move` (examples laid out by us, not by
 * hand), the gap a part leaves is closed and attachments are set out in a row beside their host, side by side as
 * they run; without it every part stays where it was put and only the wiring changes. Returns null when nothing
 * changed.
 */
export function parallelize<T extends E>(nodes: P[], edges: T[], mk: (e: E) => T, opts: { move: boolean } = { move: true }): { edges: T[]; at: Map<string, { x: number; y: number }>; shifts: { fromX: number; by: number }[] } | null {
  const byId = new Map(nodes.map((n) => [n.id, { ...n }]));
  let es = [...edges];
  const shifts: { fromX: number; by: number }[] = [];
  const attachedNow = new Set<string>();
  const stuck = new Set<string>(); // chained parts with no host to plug into
  let changed = false;

  const flowIn = (id: string) => es.filter((e) => e.target === id && !isAttachEdge(e));
  const flowOutOf = (id: string) => es.filter((e) => e.source === id && !isAttachEdge(e));
  const search = (part: string, from: string | undefined, dir: 'up' | 'down') => {
    const seen = new Set<string>();
    let cur = from;
    for (let i = 0; cur && i < 16 && !seen.has(cur); i++) {
      seen.add(cur);
      const n = byId.get(cur);
      if (n && canHost(part, n.type)) return cur;
      const next = dir === 'up' ? flowIn(cur) : flowOutOf(cur);
      cur = next.length === 1 ? (dir === 'up' ? next[0].source : next[0].target) : undefined;
    }
    return undefined;
  };

  for (let guard = 0; guard < 64; guard++) {
    const n = nodes.map((x) => byId.get(x.id)!).find((x) => REGISTRY[x.type]?.attach && !stuck.has(x.id) && !es.some((e) => isAttachEdge(e) && e.target === x.id) && flowIn(x.id).length === 1 && flowOutOf(x.id).length <= 1);
    if (!n) break;
    const into = flowIn(n.id)[0];
    const onward = flowOutOf(n.id)[0];
    const kind = REGISTRY[n.type]!.attach;
    const host = kind === 'tools' ? search(n.type, into.source, 'up') ?? search(n.type, onward?.target, 'down') : search(n.type, onward?.target, 'down') ?? search(n.type, into.source, 'up');
    if (!host) {
      stuck.add(n.id); // nowhere to plug it in: it stays in the chain
      continue;
    }
    changed = true;
    es = es.filter((e) => e !== into && e !== onward);
    if (onward && !es.some((e) => e.source === into.source && e.target === onward.target && portOf(e.sourceHandle) === portOf(into.sourceHandle)))
      es.push(mk({ id: `${into.id}~${onward.target}`, source: into.source, sourceHandle: into.sourceHandle ?? null, target: onward.target, targetHandle: onward.targetHandle ?? null }));
    es.push(mk({ id: `att-${host}-${n.id}`, source: host, sourceHandle: attachSide(n.type), target: n.id, targetHandle: ATTACH }));
    attachedNow.add(n.id);
    // close the gap it leaves in the row
    const a = byId.get(into.source);
    const b = onward ? byId.get(onward.target) : undefined;
    if (opts.move && a && b && a.x < n.x && n.x < b.x) {
      const by = b.x - n.x;
      shifts.push({ fromX: b.x - 5, by });
      for (const m of byId.values()) if (m.x >= b.x - 5 && !attachedNow.has(m.id)) m.x -= by;
    }
  }

  // a cache's hit goes straight to the response
  const sink = nodes.find((n) => REGISTRY[n.type]?.isSink);
  for (const n of nodes) {
    if (!sink || !REGISTRY[n.type]?.outputs.some((o) => o.id === 'hit')) continue;
    if (es.some((e) => e.source === n.id && portOf(e.sourceHandle) === 'hit')) continue;
    if (!es.some((e) => e.source === n.id)) continue; // not wired in at all yet
    // into the response from below, so the bypass runs under the parts it skips rather than through them
    es.push(mk({ id: `hit-${n.id}-${sink.id}`, source: n.id, sourceHandle: 'hit', target: sink.id, targetHandle: 'bottom' }));
    changed = true;
  }
  if (!changed) return null;

  // set attachments out in a row beside their host (side by side, as they run), clear of the parts already there
  if (opts.move) {
    const CARD = 300; // a card plus a gap
    const hostOf = new Map<string, string[]>();
    for (const e of es) if (isAttachEdge(e) && attachedNow.has(e.target)) hostOf.set(e.source, [...(hostOf.get(e.source) ?? []), e.target]);
    const placed = new Set<string>();
    const fixed = (id: string) => !attachedNow.has(id) || placed.has(id);
    for (const [h, parts] of hostOf) {
      const host = byId.get(h);
      if (!host) continue;
      for (const side of ['top', 'bottom'] as Side[]) {
        const row = parts.filter((p) => attachSide(byId.get(p)?.type ?? '') === side);
        if (!row.length) continue;
        const sign = side === 'top' ? -1 : 1;
        const xs = row.map((_, i) => host.x + (i - (row.length - 1) / 2) * CARD);
        const clash = (y: number) => [...byId.values()].some((o) => o.id !== h && fixed(o.id) && !row.includes(o.id) && Math.abs(o.y - y) < ROW * 0.75 && o.x > xs[0] - CARD + 20 && o.x < xs[xs.length - 1] + CARD - 20);
        let y = host.y + sign * ROW;
        for (let k = 0; k < 40 && clash(y); k++) y += sign * ROW;
        row.forEach((id, i) => {
          const p = byId.get(id)!;
          p.x = Math.round(xs[i] / 10) * 10;
          p.y = y;
          placed.add(id);
        });
      }
    }
  }
  return { edges: es, at: new Map([...byId].map(([id, n]) => [id, { x: n.x, y: n.y }])), shifts };
}
