// Fault injection shared by models and retrieval parts: transient errors, a degraded period,
// a slowdown and a full outage, so learners can watch retries, breakers, timeouts and latency react.
import type { NodeInstance, Outcome, ParamDef, RunCtx, SimRequest } from './types';
import { bump, spend, str } from './util';

export type Incident = 'none' | 'degraded' | 'slow' | 'outage';

/** Incidents hit the middle 20% of a batch run; in live mode they recur on a 2-minute cycle. */
export function inIncidentWindow(req: SimRequest, ctx: RunCtx): boolean {
  const frac = ctx.live ? (req.t % 120) / 120 : req.t / ctx.windowS;
  return frac > 0.4 && frac < 0.6;
}

/** Extra error probability from an incident (1 = every call fails). */
export function incidentErrorRate(mode: string, req: SimRequest, ctx: RunCtx): number {
  if (mode === 'outage') return inIncidentWindow(req, ctx) ? 1 : 0;
  if (mode === 'degraded') return 0.08;
  return 0;
}

/**
 * Slowdown during the incident window: every call is ~4× slower and about one in five
 * stalls for several more seconds (a long tail, as in a real provider brownout).
 */
export function slowdownMs(mode: string, baseMs: number, req: SimRequest, ctx: RunCtx, stallScaleMs: number): number {
  if (mode !== 'slow' || !inIncidentWindow(req, ctx)) return 0;
  let extra = baseMs * 3 * Math.max(0.5, ctx.rng.lognormal(1, 0.3));
  if (ctx.rng.chance(0.2)) extra += stallScaleMs * (0.5 + ctx.rng.exp(1));
  return extra;
}

export const INCIDENT_LABELS: Record<Incident, string> = {
  none: 'None',
  degraded: 'Degraded: 8% errors',
  slow: 'Slowdown: ~4× slower + stalls during middle 20% of run',
  outage: 'Full outage during middle 20% of run',
};

/** Fault-injection params for a retrieval service (embedder, index, search API). */
export function serviceFaultParams(): ParamDef[] {
  return [
    { key: 'gFault', label: 'Fault injection', kind: 'group', help: 'Make this step fail or slow down to see retries, timeouts and latency react.' },
    { key: 'faultRate', label: 'Transient error rate', kind: 'number', min: 0, max: 50, step: 0.5, unit: '%', help: 'Share of calls that return a retryable 503.' },
    { key: 'faultIncident', label: 'Incident simulation', kind: 'select', options: (Object.keys(INCIDENT_LABELS) as Incident[]).map((k) => ({ value: k, label: INCIDENT_LABELS[k] })) },
    {
      key: 'faultOnFail', label: 'When it fails (after retries)', kind: 'select',
      options: [
        { value: 'error', label: 'Fail the request' },
        { value: 'degrade', label: 'Answer without retrieved context' },
      ],
      help: 'Failing open keeps users served, but knowledge questions lose their context and are more likely wrong.',
    },
  ];
}

export const SERVICE_FAULT_DEFAULTS = { faultRate: 0, faultIncident: 'none', faultOnFail: 'error' } as const;

/**
 * Roll for a retrieval-service failure. Returns an error outcome (retryable, and degradable
 * when the node fails open) or null when the call goes through.
 */
export function serviceFault(req: SimRequest, node: NodeInstance, ctx: RunCtx, service: string): Outcome | null {
  const p = node.params;
  const mode = str(p, 'faultIncident');
  const rate = (Number(p.faultRate) || 0) / 100;
  const incident = incidentErrorRate(mode, req, ctx);
  const pFail = Math.min(1, rate + incident);
  if (pFail <= 0 || !ctx.rng.chance(pFail)) return null; // no draw when nothing is injected: seeded runs stay identical
  // outages fail fast (connection refused); transient errors usually come after a partial wait
  spend(req, ctx, node, incident >= 1 ? 20 : 150 + ctx.rng.exp(250));
  bump(ctx, node.id, `${service} 503`);
  return { kind: 'error', reason: `${service} 503 unavailable`, retryable: true, degrade: str(p, 'faultOnFail') === 'degrade' };
}

/** Extra latency for a retrieval service in a slowdown incident. */
export function serviceSlowdown(req: SimRequest, node: NodeInstance, ctx: RunCtx, baseMs: number) {
  const extra = slowdownMs(str(node.params, 'faultIncident'), baseMs, req, ctx, 1500);
  if (extra > 0) {
    spend(req, ctx, node, extra);
    bump(ctx, node.id, 'slow calls');
  }
}
