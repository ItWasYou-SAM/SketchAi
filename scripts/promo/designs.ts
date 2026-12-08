// Three large showcase designs for the promo film, built from real parts and laid out in columns.
// Each column is a list of parts; neighbouring columns of equal width wire lane to lane, otherwise they fan out / in.
import type { VariantDraft } from '../../src/templates';

type Col = (string | [type: string, params: Record<string, unknown>])[];
const COLUMN = 360, ROW = 210;
/** Parts that really split traffic, and their ports in lane order. */
const PORTS: Record<string, string[]> = { router: ['small', 'large'], retry: ['primary', 'fallback'] };

function build(cols: Col[], extraEdges: [number, number, number, number][] = []): VariantDraft {
  const nodes: VariantDraft['nodes'] = [];
  const ids: string[][] = [];
  cols.forEach((col, c) => {
    ids.push([]);
    col.forEach((p, r) => {
      const [type, params] = typeof p === 'string' ? [p, {}] : p;
      const id = `${type.replace(/[^a-z0-9]/g, '')}_${c}_${r}`;
      ids[c].push(id);
      nodes.push({ id, type, params: params as never, x: c * COLUMN, y: (r - (col.length - 1) / 2) * ROW });
    });
  });
  const edges: VariantDraft['edges'] = [];
  const wire = (a: string, b: string, h: string | null = null) => edges.push({ id: `e-${a}-${b}`, source: a, target: b, sourceHandle: h });
  const typeOf = (id: string) => nodes.find((n) => n.id === id)!.type;
  for (let c = 0; c + 1 < ids.length; c++) {
    const [A, B] = [ids[c], ids[c + 1]];
    const ports = A.length === 1 ? PORTS[typeOf(A[0])] : undefined;
    if (ports && B.length === ports.length) B.forEach((b, i) => wire(A[0], b, ports[i]));
    else if (A.length === B.length) A.forEach((a, i) => wire(a, B[i]));
    else for (const a of A) for (const b of B) wire(a, b);
  }
  for (const [c1, r1, c2, r2] of extraEdges) wire(ids[c1][r1], ids[c2][r2]);
  return { nodes, edges, annotations: [] };
}

export const SHOWCASE: { name: string; design: VariantDraft }[] = [
  {
    name: 'Coding agent harness',
    design: build([
      [['traffic', { rps: 2, outputTokens: 900, knowledgeShare: 0, hardShare: 50, timeoutS: 600 }]],
      ['api-sse'],
      ['auth'],
      ['input-guard'],
      ['context-mgr'],
      ['agent-react'],
      ['tool-registry'],
      ['arg-validation'],
      ['permissions'],
      ['sb-firecracker'],
      ['tool-code'],
      ['tool-web'],
      ['verify-gates'],
      ['self-correct'],
      ['prompt-cache'],
      ['router'],
      [['api-llm', { model: 'claude-haiku-5-5' }], ['api-llm', { model: 'claude-opus-5-5' }]],
      ['output-guard'],
      ['response'],
    ]),
  },
  {
    name: 'Production RAG, end to end',
    design: build([
      [['traffic', { rps: 8, knowledgeShare: 70 }]],
      ['auth'],
      ['rate-limit'],
      [['input-guard', { jailbreak: 'off', toxic: 'regex' }]],
      ['semantic-cache'],
      ['query-rewrite'],
      [['retriever', { topK: 40, hybrid: true, chunking: 'contextual' }]],
      ['acl-filter'],
      ['reranker'],
      ['prompt-cache'],
      ['router'],
      [['api-llm', { model: 'claude-haiku-5-5' }], ['api-llm', { model: 'claude-sonnet-5-5' }]],
      ['citations'],
      [['output-guard', { grounding: 'llm' }]],
      ['response'],
    ]),
  },
  {
    name: 'Multi-agent research crew',
    design: build([
      [['traffic', { rps: 0.5, requests: 400, outputTokens: 900, knowledgeShare: 0, hardShare: 60, timeoutS: 600 }]],
      ['workflow-graph'],
      ['agent-plan'],
      ['subagents'],
      ['agent-react'],
      ['tool-web'],
      ['agent-reflexion'],
      ['rag-hybrid'],
      ['handoff'],
      ['mem-episodic'],
      ['review-agent'],
      ['prompt-cache'],
      ['router'],
      [['api-llm', { model: 'claude-sonnet-5-5' }], ['api-llm', { model: 'claude-opus-5-5' }]],
      ['output-guard'],
      ['response'],
    ]),
  },
];
