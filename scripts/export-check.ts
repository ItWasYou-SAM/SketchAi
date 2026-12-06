// .aisd design files and share links: round trip, compact links, and safe rejection of bad input.
//   npx tsx scripts/export-check.ts
export {};
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const { useStore, canvasToVariant } = await import('../src/store');
const { toFile, fromFile, encodeShare, decodeShare, FILE_EXT } = await import('../src/designFile');
const S = () => useStore.getState();
const snapshot = () => JSON.stringify(canvasToVariant(S().nodes, S().edges));

S().loadTemplate('rag');
S().addNote({ x: 40, y: 700 });
S().setNoteText(S().nodes.find((n) => n.type === 'note' && !n.data.text)!.id, 'Rerank to 5');
S().setLoad(42);
const before = snapshot();
const parts = S().nodes.filter((n) => n.type === 'component').length;

// ------------------------------------------------------------------ the .aisd file
check('the file extension is .aisd', FILE_EXT === '.aisd');
const text = toFile(S().nodes, S().edges, 'My RAG');
const raw = JSON.parse(text);
check('a file says what it is, its version and its name', raw.format === 'sketch-ai-design' && raw.version === 1 && raw.name === 'My RAG');
const back = fromFile(text);
check('reading a file gives back the same design (parts, wires, notes, sections)', back.ok && JSON.stringify(back.design) === before, back.ok ? '' : back.error);
check('and its name', back.ok && back.name === 'My RAG');
S().loadTemplate('selfhost');
S().loadDesign(back.ok ? back.design : { nodes: [], edges: [] }, 'My RAG');
check('opening it puts the same design on the canvas', snapshot() === before && S().nodes.filter((n) => n.type === 'component').length === parts);
const rps = S().nodes.find((n) => n.data.type === 'traffic')?.data.params.rps;
check('in the sandbox, under its own name, at its saved load', S().mode === 'sandbox' && S().templateId === 'file' && S().designName === 'My RAG' && rps === 42, String(rps));

// a file from another tab can hold ids this tab's counter will hand out next
S().loadDesign({ nodes: [], edges: [], annotations: Array.from({ length: 400 }, (_, i) => ({ x: i, y: 0, text: `n${i}` })) }, 'ids');
const taken = S().nodes.map((n) => n.id);
S().loadDesign({ nodes: [], edges: [], annotations: [] }, 'ids');
useStore.setState({ nodes: taken.map((id, i) => ({ id: `note${i + 1}`, type: 'note', position: { x: i, y: 0 }, data: { type: 'note', params: {}, text: id } })) });
const fresh = S().addNote({ x: 0, y: 0 });
check('a part added after opening a file never reuses an id already on the canvas', S().nodes.filter((n) => n.id === fresh).length === 1, fresh);

const bad = (t: string) => { const r = fromFile(t); return r.ok ? '' : r.error; };
check('not JSON is refused with a reason', /isn.t a Sketch-AI design/i.test(bad('hello')));
check('some other JSON is refused', /isn.t a Sketch-AI design/i.test(bad('{"a":1}')));
check('a newer file version is refused', /newer version/i.test(bad(JSON.stringify({ ...raw, version: 99 }))));
const unknown = JSON.parse(text);
unknown.design.nodes[1].type = 'my:only-in-their-browser';
check('parts this browser doesn’t have are named', /only-in-their-browser/.test(bad(JSON.stringify(unknown))));
const dangling = JSON.parse(text);
dangling.design.edges.push({ id: 'x', source: 'ghost', target: dangling.design.nodes[0].id, sourceHandle: null });
const d2 = fromFile(JSON.stringify(dangling));
check('wires to missing parts are dropped, the rest opens', d2.ok && d2.design.edges.length === raw.design.edges.length);
const huge = JSON.parse(text);
huge.design.nodes = Array.from({ length: 2001 }, (_, i) => ({ ...raw.design.nodes[0], id: `n${i}` }));
check('absurdly large files are refused', /too large/i.test(bad(JSON.stringify(huge))));

// ------------------------------------------------------------------ share links
const code = await encodeShare(text);
check('a share code is URL-safe', /^[A-Za-z0-9_-]+$/.test(code), code.slice(0, 40));
check('and much shorter than the file', code.length < text.length / 2, `${code.length} vs ${text.length}`);
const decoded = await decodeShare(code);
check('decoding a share code gives the same file', decoded === text);
check('a damaged share code is refused, not crashed on', (await decodeShare('not-a-real-code')) === null && (await decodeShare(code.slice(0, 30))) === null);

console.log(failed ? `\n${failed} EXPORT CHECK(S) FAILED` : '\nALL EXPORT CHECKS PASS');
process.exit(failed ? 1 : 0);
