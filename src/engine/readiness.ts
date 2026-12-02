// Production readiness: capabilities that do not change any single request but decide whether a
// system can be operated safely. Measured by coverage, not simulated effects.
import { REGISTRY } from './registry';
import type { RunResult } from './types';

export const READINESS: { id: string; name: string; needs: Record<string, string> }[] = [
  { id: 'obs', name: 'Observability', needs: { tracing: 'Tracing', logging: 'Logs & transcripts', dashboards: 'Dashboards', 'cost-monitoring': 'Cost & token monitoring', alerting: 'Alerting & incident response' } },
  { id: 'eval', name: 'Evaluation', needs: { 'offline-evals': 'Offline evals (golden sets)', 'online-evals': 'Online evals / A-B', regression: 'Regression suites', feedback: 'User feedback capture', 'agent-evals': 'Agent / trajectory evals' } },
  { id: 'delivery', name: 'Delivery', needs: { 'ci-cd': 'CI/CD for prompts, models & indexes', 'prompt-registry': 'Prompt versioning', 'model-registry': 'Model registry & cards', canary: 'Canary / shadow deploys', 'feature-flags': 'Feature flags & config' } },
  { id: 'security', name: 'Security', needs: { secrets: 'Secrets management', permissions: 'Least privilege & approvals', 'red-team': 'Red-teaming', dlp: 'Data loss prevention', network: 'Private networking' } },
  { id: 'resilience', name: 'Resilience', needs: { autoscaling: 'Autoscaling', backups: 'Backups & DR', 'multi-region': 'Multi-region failover', durable: 'Durable execution', fallback: 'Fallbacks & retries' } },
  { id: 'compliance', name: 'Compliance', needs: { audit: 'Audit trails', residency: 'Data residency', regulatory: 'Regulatory mapping', retention: 'Retention & deletion', 'risk-docs': 'Model risk & bias docs' } },
];

export function readinessOf(design: { nodes: { type: string }[] }): RunResult['readiness'] {
  const have = new Set<string>();
  for (const n of design.nodes) for (const t of REGISTRY[n.type]?.ready ?? []) have.add(t);
  let total = 0;
  let got = 0;
  const pillars = READINESS.map((p) => {
    const keys = Object.keys(p.needs);
    total += keys.length;
    const h = keys.filter((k) => have.has(k));
    got += h.length;
    return { id: p.id, name: p.name, have: h.map((k) => p.needs[k]), missing: keys.filter((k) => !have.has(k)).map((k) => p.needs[k]) };
  });
  return { score: total ? got / total : 0, pillars };
}
