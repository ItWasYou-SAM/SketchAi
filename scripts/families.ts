// Compare variants inside a family on identical traffic: the numbers each family is meant to teach.
import { REGISTRY } from '../src/engine/registry';
import { simulate, type Design } from '../src/engine/simulate';
import { LiveSim } from '../src/engine/live';

const traffic = (p: Record<string, unknown>) => ({ id: 'in', type: 'traffic', params: { ...REGISTRY.traffic.defaults, requests: 2500, knowledgeShare: 80, multiHopShare: 15, globalShare: 10, freshShare: 10, injection: 3, ...p } });
const chain = (parts: [string, Record<string, unknown>?][], tp: Record<string, unknown> = {}) => {
  const nodes = [traffic(tp), ...parts.map(([type, params], i) => ({ id: `n${i}`, type, params: { ...REGISTRY[type].defaults, ...(params ?? {}) } })), { id: 'out', type: 'response', params: {} }];
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, source: nodes[i].id, target: n.id, sourceHandle: REGISTRY[nodes[i].type].outputs[0]?.id }));
  return { nodes, edges } as unknown as Design;
};
const f = (x: number) => (x * 100).toFixed(1) + '%';
const s = (x: number) => (x >= 1000 ? (x / 1000).toFixed(2) + 's' : x.toFixed(0) + 'ms');

console.log('RAG patterns (80% knowledge Qs: 15% multi-hop, 10% global, 10% fresh) → Sonnet 5.5');
for (const t of ['rag-naive', 'rag-hybrid', 'rag-contextual', 'rag-agentic', 'rag-corrective', 'rag-graph']) {
  const r = simulate(chain([[t], ['prompt-cache'], ['api-llm']]), 7);
  console.log(`  ${REGISTRY[t].name.padEnd(24)} acc ${f(r.quality.accuracy).padStart(6)}  miss ${f(r.quality.retrievalFailureRate ?? 0).padStart(6)}  p50 ${s(r.latency.p50).padStart(7)}  $/1k ${r.costPer1k.toFixed(2)}`);
}
console.log('\nAgent + code interpreter, 6% injections, by sandbox');
for (const sb of [null, 'sb-docker', 'sb-gvisor', 'sb-firecracker', 'sb-wasm', 'sb-hosted']) {
  const parts: [string, Record<string, unknown>?][] = [['agent-react'], ['tool-code']];
  if (sb) parts.push([sb]);
  parts.push(['api-llm', { model: 'claude-haiku-5-5' }]);
  const r = simulate(chain(parts, { toolTaskShare: 60, injection: 6, knowledgeShare: 0 }), 7);
  console.log(`  ${(sb ? REGISTRY[sb].name : 'no sandbox').padEnd(24)} breaches ${String(r.safety.breaches).padStart(3)}  p50 ${s(r.latency.p50).padStart(7)}  acc ${f(r.quality.accuracy)}`);
}
console.log('\nKubernetes agent workers under a 5× spike (live)');
const k8s = chain([['rt-k8s', { minPods: 2, maxPods: 30, concurrency: 4, scaleDelayS: 45 }], ['agent-react', { steps: 3 }], ['tool-mcp'], ['api-llm', { model: 'claude-haiku-5-5' }]], { rps: 2, toolTaskShare: 60, pattern: 'spike', knowledgeShare: 0 });
const sim = new LiveSim(k8s, 3);
for (let i = 0; i < 1200; i++) {
  sim.tick(0.1);
  if (i % 100 === 99) {
    const sn = sim.snapshot();
    sim.sample(sn);
    const n = sn.nodes['n0'];
    console.log(`  t=${sn.system.t.toFixed(0).padStart(4)}s load ${sn.system.offered.toFixed(1).padStart(5)}/s  pods ${n.headline.value.padStart(3)}  busy ${n.sub.value.padStart(5)}  p99 ${s(sn.system.p99).padStart(7)}  failing ${f(sn.system.failing)}`);
  }
}
