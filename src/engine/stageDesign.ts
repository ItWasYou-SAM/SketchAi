import { compositeType, type SavedComponent, type SavedNode } from './composite';
import { OUT_X, type Stage, type StageNode } from './curriculum';
import { REGISTRY } from './registry';
import type { Design } from './simulate';
import type { Params } from './types';

export const IN_ID = 'in';
export const OUT_ID = 'out';

/** Traffic params for the stage input: component defaults overridden by the stage scenario. */
export function stageTraffic(stage: Stage): Params {
  return { ...REGISTRY.traffic.defaults, ...stage.traffic };
}

/**
 * Turn a list of stage nodes into a runnable design: adds the locked input and output and, when the
 * learner left the chain open, connects input → first node and last node → output.
 */
export function buildStageGraph(stage: Stage, nodes: StageNode[], edges: [string, string, string?][], savedFor: (stageId: string) => SavedComponent | undefined) {
  const resolved = nodes.map((n) => {
    if (n.type.startsWith('$saved:')) {
      const sc = savedFor(n.type.slice(7));
      if (!sc) throw new Error(`No saved component for stage ${n.type.slice(7)}`);
      return { ...n, type: compositeType(sc) };
    }
    return n;
  });
  const all: StageNode[] = [{ id: IN_ID, type: 'traffic', x: 0, y: 0, params: stageTraffic(stage) }, ...resolved, { id: OUT_ID, type: 'stage-out', x: OUT_X, y: 0 }];
  const e = [...edges];
  const hasIn = e.some(([s]) => s === IN_ID);
  const hasOut = e.some(([, t]) => t === OUT_ID);
  const inPath = resolved.filter((n) => !REGISTRY[n.type]?.sidecar);
  const chain = inPath.filter((n) => !e.some(([, t]) => t === n.id));
  if (!hasIn) e.unshift([IN_ID, chain[0]?.id ?? OUT_ID]);
  if (!hasOut && inPath.length) {
    const sinks = inPath.filter((n) => !e.some(([s]) => s === n.id));
    for (const s of sinks) e.push([s.id, OUT_ID]);
  }
  return { nodes: all, edges: e };
}

export function toRunnable(g: { nodes: StageNode[]; edges: [string, string, string?][] }): Design {
  return {
    nodes: g.nodes.map((n) => ({ id: n.id, type: n.type, params: { ...(REGISTRY[n.type]?.defaults ?? {}), ...(n.params ?? {}) } })),
    edges: g.edges.map(([s, t, h], i) => ({ id: `e${i}-${s}-${t}`, source: s, target: t, sourceHandle: h ?? REGISTRY[g.nodes.find((n) => n.id === s)!.type]?.outputs[0]?.id })),
  };
}

/** Package everything between the stage input and output as a saved component. */
export function packageComponent(stage: Stage, design: Design, positions: Record<string, { x: number; y: number }>, name: string, metrics: SavedComponent['metrics']): SavedComponent {
  const entryEdge = design.edges.find((e) => e.source === IN_ID);
  if (!entryEdge) throw new Error('Connect the stage input to your first component.');
  const inner: SavedNode[] = design.nodes
    .filter((n) => n.id !== IN_ID)
    .map((n) => ({ id: n.id, type: n.type, params: n.params, x: positions[n.id]?.x ?? 0, y: positions[n.id]?.y ?? 0 }));
  return {
    id: `${stage.id}-${Date.now().toString(36)}`,
    name,
    stageId: stage.id,
    category: stage.save.category,
    glyph: stage.save.glyph,
    createdAt: Date.now(),
    nodes: inner,
    edges: design.edges.filter((e) => e.source !== IN_ID).map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
    entry: entryEdge.target,
    metrics,
  };
}
