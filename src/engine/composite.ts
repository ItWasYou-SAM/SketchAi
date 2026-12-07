// User-built components: a saved sub-graph that runs as a single node. Inner nodes keep their
// own state and stats under a namespaced id (`<outerId>/<innerId>`), so two copies never share a cache.
import { COMPONENTS, REGISTRY } from './registry';
import type { Category, ComponentDef, NodeInstance, Outcome, Params, RunCtx, SimRequest } from './types';
import { breakerOpenWithoutFallback, creditCompleted, enforceCallTimeout, enteredNode, failOpen, noCreditFor } from './step';
import { stats } from './util';
import { attachFirst, attachedTo, flowOut, runAttached } from './attach';

export interface SavedNode {
  id: string;
  type: string;
  params: Params;
  label?: string;
  x: number;
  y: number;
}
export interface SavedComponent {
  id: string;
  name: string;
  stageId: string;
  category: Category;
  glyph: string;
  createdAt: number;
  nodes: SavedNode[];
  edges: { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }[];
  entry: string; // first inner node after the stage input
  metrics: { label: string; value: string }[];
  /** Override the engine type (default `my:<id>`) — templates use `tpl:<tid>:<vid>`. */
  type?: string;
  /** Variant family, so the in-node switcher can swap between siblings. */
  family?: string;
}

const graphs = new Map<string, SavedComponent>();
type Flat = { id: string; type: string; params: Params };

/** The inner nodes of a registered composite type. */
export function innerNodes(type: string): Flat[] | undefined {
  return graphs.get(type)?.nodes;
}

/** These nodes plus every nested template's inner nodes (ids namespaced `<outer>/<inner>`), recursively. */
export function flattenNodes(nodes: Flat[], depth = 0): Flat[] {
  const out: Flat[] = [];
  for (const n of nodes) {
    out.push(n);
    // only templates roll nested parts up; Learn-path saves keep the accounting their stages were measured with
    const inner = depth < 32 && n.type.startsWith('tpl:') ? innerNodes(n.type) : undefined;
    if (inner) out.push(...flattenNodes(inner.map((x) => ({ id: `${n.id}/${x.id}`, type: x.type, params: x.params })), depth + 1));
  }
  return out;
}

const visitedBy = new WeakMap<SimRequest, Map<string, NodeInstance[]>>();

export function compositeType(sc: SavedComponent) {
  return sc.type ?? `my:${sc.id}`;
}

export function compositeDef(sc: SavedComponent): ComponentDef {
  const byId = new Map(sc.nodes.map((n) => [n.id, n]));
  const out = flowOut(sc.edges);
  const att = attachedTo(sc.edges);
  const ns = (outer: NodeInstance, n: SavedNode): NodeInstance => ({ id: `${outer.id}/${n.id}`, type: n.type, params: n.params });

  return {
    type: compositeType(sc),
    composite: true,
    family: sc.family,
    name: sc.name,
    category: sc.category,
    glyph: sc.glyph,
    stageId: sc.stageId,
    ready: [...new Set(sc.nodes.flatMap((n) => REGISTRY[n.type]?.ready ?? []))],
    blurb: `Your ${sc.name}: ${sc.nodes.filter((n) => n.type !== 'stage-out').length} parts you wired and tested. ${sc.metrics.map((m) => `${m.label} ${m.value}`).join(' · ')}`,
    model: `Runs the exact graph you built: ${sc.nodes
      .filter((n) => n.type !== 'stage-out')
      .map((n) => REGISTRY[n.type]?.name ?? n.type)
      .join(' → ')}. Each inner part keeps its own state (caches, queues, breakers). An error no inner part handles leaves the template, so a retry placed before it re-runs the whole template.`,
    failureModes: ['Inherits every failure mode of its parts'],
    sources: [],
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [],
    defaults: {},
    subtitle: () => sc.metrics.slice(0, 2).map((m) => `${m.label} ${m.value}`).join(' · '),
    prepare(node, ctx) {
      for (const n of sc.nodes) REGISTRY[n.type]?.prepare?.(ns(node, n), ctx);
    },
    process(req, node, ctx): Outcome {
      const start = req.latencyMs;
      const outerStep = req.trace[req.trace.length - 1];
      let cur = byId.get(sc.entry);
      const visited: NodeInstance[] = [];
      const attempts = new Map<string, number>();
      let hops = 0;
      const finish = (o: Outcome): Outcome => {
        if (outerStep) outerStep.ms = req.latencyMs - start + (outerStep.ms > 0 ? 0 : 0);
        let m = visitedBy.get(req);
        if (!m) visitedBy.set(req, (m = new Map()));
        m.set(node.id, visited);
        return o;
      };
      while (cur && hops++ < 64) {
        if (cur.type === 'stage-out') return finish({ kind: 'next' });
        const def = REGISTRY[cur.type];
        if (!def) break;
        const here = cur; // `cur` may be reassigned by a fallback below
        const inst = ns(node, cur);
        stats(ctx, inst.id).visits++;
        // inner spend() attributes ms to the outer trace step; keep the outer step as the owner
        const mark = req.trace.length;
        req.trace.push({ nodeId: inst.id, ms: 0 });
        visited.push(inst);
        enteredNode(req, ctx, visited);
        // parts plugged into this one apply side by side (see attach.ts)
        const plugged = (att.get(here.id) ?? []).flatMap((e) => (byId.get(e.target) ? [{ node: ns(node, byId.get(e.target)!) }] : []));
        const first = attachFirst(here.type);
        const plug = (): Outcome => {
          const r = runAttached(req, inst, plugged, ctx);
          visited.splice(visited.indexOf(inst) + (first ? 0 : 1), 0, ...r.ran);
          return r.outcome;
        };
        let o: Outcome = plugged.length && first ? plug() : { kind: 'next' };
        req.trace.length = mark + 1;
        const startedAt = req.latencyMs;
        if (o.kind === 'next') {
          o = def.process ? def.process(req, inst, ctx) : ({ kind: 'next' } as Outcome);
          o = enforceCallTimeout(req, ctx, inst, def, startedAt, o);
          if (o.kind === 'next' && plugged.length && !first) {
            const port = o.port;
            const p = plug();
            o = p.kind === 'next' ? { kind: 'next', port } : p;
          }
        }
        req.trace.length = mark;
        if (o.kind === 'stop') return finish(o);
        if (o.kind === 'error') {
          // inner reliability nodes (retry / fallback) get the first chance
          let handled = false;
          for (let i = visited.length - 2; i >= 0; i--) {
            const h = visited[i];
            const hd = REGISTRY[h.type];
            if (!hd?.handleError) continue;
            const a = attempts.get(h.id) ?? 0;
            const d = hd.handleError(req, h, ctx, a, o.reason, o.retryable);
            if (d.kind === 'retry') {
              attempts.set(h.id, a + 1);
              req.latencyMs += d.backoffMs;
              handled = true;
            } else if (d.kind === 'fallback') {
              const innerId = h.id.slice(node.id.length + 1);
              const e = (out.get(innerId) ?? []).find((x) => (x.sourceHandle ?? 'out') === d.port);
              if (e) {
                cur = byId.get(e.target);
                attempts.set(h.id, 99);
                handled = true;
                hops++;
              }
            }
            break;
          }
          if (handled && req.latencyMs <= ctx.timeoutMs) continue;
          if (handled || !o.degrade) return finish(o);
          noCreditFor(req, ctx, visited, visited.length - 1);
          o = failOpen(req, ctx, inst.id); // same rule as the inline walk
        }
        const edges = out.get(here.id) ?? [];
        let e = o.port ? edges.find((x) => (x.sourceHandle ?? def.outputs[0]?.id) === o.port) ?? (def.outputs.length <= 1 ? edges[0] : undefined) : edges[0];
        if (!e && o.port === 'fallback' && def.handleError) {
          // breaker open and nothing wired to the fallback port: same rule as the inline walk
          const primary = edges.find((x) => x.sourceHandle === 'primary');
          const target = primary ? byId.get(primary.target) : undefined;
          const b = breakerOpenWithoutFallback(req, ctx, inst.id, target && ns(node, target));
          if (b.kind === 'error') return finish(b);
          noCreditFor(req, ctx, visited, visited.length - 1);
          e = primary;
        }
        if (!e) {
          // dangling output: same rule as the inline walk
          if (def.isSink || def.isModel || req.servedBy !== undefined || req.status === 'cached') return finish({ kind: 'stop', status: 'ok' });
          return finish({ kind: 'error', reason: `no path from ${here.label ?? def.name} to a model`, retryable: false });
        }
        cur = byId.get(e.target);
      }
      return finish({ kind: 'next' });
    },
    onComplete(req, node, ctx) {
      const inner = visitedBy.get(req)?.get(node.id) ?? [];
      creditCompleted(req, ctx, inner);
      for (const inst of inner) REGISTRY[inst.type]?.onComplete?.(req, inst, ctx);
    },
  };
}

export function registerComposite(sc: SavedComponent) {
  const def = compositeDef(sc);
  graphs.set(def.type, sc);
  REGISTRY[def.type] = def;
  const i = COMPONENTS.findIndex((c) => c.type === def.type);
  if (i >= 0) COMPONENTS[i] = def;
  else COMPONENTS.push(def);
  return def;
}

export function unregisterComposite(id: string, type = `my:${id}`) {
  const t = type;
  graphs.delete(t);
  delete REGISTRY[t];
  const i = COMPONENTS.findIndex((c) => c.type === t);
  if (i >= 0) COMPONENTS.splice(i, 1);
}

export type { RunCtx };
