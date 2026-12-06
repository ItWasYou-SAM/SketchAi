// Rules applied around every node step, shared by the main walk and the inner loop of composite
// parts (saved components, templates) so both behave the same under injected faults.
import { ragOf } from './components/primitives';
import { REGISTRY } from './registry';
import type { ComponentDef, NodeInstance, Outcome, RunCtx, SimRequest } from './types';
import { bump, stats } from './util';

/**
 * A call slower than the per-call timeout set by an upstream Retry node is abandoned: the request
 * waits only until the timeout, then gets a retryable error. Retry nodes and composite parts are
 * not calls themselves (the parts inside a composite are timed one by one).
 */
export function enforceCallTimeout(req: SimRequest, ctx: RunCtx, node: NodeInstance, def: ComponentDef, startedAt: number, o: Outcome): Outcome {
  const limit = req.callTimeoutMs;
  const took = req.latencyMs - startedAt;
  if (o.kind !== 'next' || !limit || def.handleError || def.composite || took <= limit) return o;
  const over = took - limit;
  req.latencyMs -= over;
  stats(ctx, node.id).ms -= over;
  const last = req.trace[req.trace.length - 1];
  if (last) last.ms -= over;
  bump(ctx, node.id, 'call timed out');
  return { kind: 'error', reason: `call timed out after ${+(limit / 1000).toFixed(1)} s`, retryable: true };
}

/** Fail open: carry on without this search step's result; knowledge questions are answered blind. */
export function failOpen(req: SimRequest, ctx: RunCtx, nodeId: string, counter = 'failed open (no context)'): Extract<Outcome, { kind: 'next' }> {
  ragOf(req).down = true;
  bump(ctx, nodeId, counter);
  return { kind: 'next' };
}

/**
 * A Retry node routed to its fallback port but nothing is wired there (breaker open). If the
 * protected step fails open, skip it and continue on the primary edge (`next`); otherwise fail fast.
 */
export function breakerOpenWithoutFallback(req: SimRequest, ctx: RunCtx, handlerId: string, primaryTarget: NodeInstance | undefined): Outcome {
  if (primaryTarget?.params.faultOnFail === 'degrade') return failOpen(req, ctx, handlerId, 'breaker open → answered without context');
  return { kind: 'error', reason: 'circuit breaker open — no fallback wired', retryable: false };
}

// ---- breaker bookkeeping: a Retry node judges only the calls it protects (its segment, up to the
// next Retry node or the end), so a failing model does not trip the breaker in front of retrieval.

function nearestHandler(visited: NodeInstance[], before: number): NodeInstance | undefined {
  for (let i = before - 1; i >= 0; i--) if (REGISTRY[visited[i].type]?.handleError) return visited[i];
  return undefined;
}

function credit(req: SimRequest, ctx: RunCtx, h: NodeInstance, success: boolean) {
  const done = (req.breakerCredited ??= new Set());
  if (done.has(h.id)) return;
  done.add(h.id);
  if (success) REGISTRY[h.type]?.onCallSuccess?.(req, h, ctx);
}

/** Call after pushing a node onto `visited`: entering a Retry node means the previous segment succeeded. */
export function enteredNode(req: SimRequest, ctx: RunCtx, visited: NodeInstance[]) {
  const n = visited[visited.length - 1];
  if (!REGISTRY[n.type]?.handleError) return;
  const h = nearestHandler(visited, visited.length - 1);
  if (h) credit(req, ctx, h, true);
}

/** The step at `visited[i]` failed open: its protecting Retry node gets no success for this request. */
export function noCreditFor(req: SimRequest, ctx: RunCtx, visited: NodeInstance[], i: number) {
  const h = REGISTRY[visited[i].type]?.handleError ? visited[i] : nearestHandler(visited, i);
  if (h) credit(req, ctx, h, false);
}

/** The request succeeded: credit every Retry node it passed that has not been settled yet. */
export function creditCompleted(req: SimRequest, ctx: RunCtx, visited: NodeInstance[]) {
  for (const n of visited) if (REGISTRY[n.type]?.handleError) credit(req, ctx, n, true);
}
