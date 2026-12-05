// Notes and sections on the canvas: add, edit, remove, move a section with its parts, save and reload.
//   npx tsx scripts/notes-check.ts
export {};
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const { useStore, canvasToVariant, toDesign } = await import('../src/store');
const { importTemplates } = await import('../src/engine/templateModel');
const S = () => useStore.getState();
const byId = (id: string) => S().nodes.find((n) => n.id === id);

S().loadTemplate('rag');
const parts = S().nodes.filter((n) => n.type === 'component').length;
const designBefore = JSON.stringify(toDesign(S().nodes, S().edges));

// ------------------------------------------------------------------ notes
const note = S().addNote({ x: 100, y: 600 });
check('a new note is added where asked, selected, and opens for typing', byId(note)?.type === 'note' && byId(note)!.position.x === 100 && !!byId(note)!.selected && byId(note)!.data.editing === true);
S().setNoteText(note, 'Cache hit rate drives cost here');
check('a note keeps what was typed and leaves typing mode', byId(note)?.data.text === 'Cache hit rate drives cost here' && !byId(note)!.data.editing);
check('notes are not parts: the simulation ignores them', JSON.stringify(toDesign(S().nodes, S().edges)) === designBefore && S().nodes.filter((n) => n.type === 'component').length === parts);
const empty = S().addNote({ x: 0, y: 0 });
S().setNoteText(empty, '   ');
check('a note left empty disappears', !byId(empty));

// ------------------------------------------------------------------ sections
const comps = S().nodes.filter((n) => n.type === 'component');
const inside = comps[1];
const r = { x: inside.position.x - 40, y: inside.position.y - 60, w: 400, h: 320 };
const sec = S().addSection(r);
const s = byId(sec)!;
check('a section is added with its size and a default name', s.type === 'section' && s.width === 400 && s.height === 320 && (s.data.text ?? '').length > 0);
check('a section sits behind the parts', (s.zIndex ?? 0) < 0);
S().setSection(sec, { text: 'Retrieval', color: 'blue' });
check('a section can be renamed and recoloured', byId(sec)!.data.text === 'Retrieval' && byId(sec)!.data.color === 'blue');

// drag the section by 50,30: the part inside comes along, others stay
const outside = comps.find((n) => n.id !== inside.id && (n.position.x > r.x + r.w || n.position.x + 272 < r.x))!;
const o0 = { ...outside.position };
const i0 = { ...inside.position };
const { NodeChangeset } = await import('@xyflow/react');
for (let k = 1; k <= 5; k++) S().onNodesChange(new NodeChangeset([{ id: sec, type: 'position', position: { x: r.x + 10 * k, y: r.y + 6 * k }, dragging: k < 5 }]) as never);
check('moving a section moves the parts inside it', byId(inside.id)!.position.x === i0.x + 50 && byId(inside.id)!.position.y === i0.y + 30, JSON.stringify(byId(inside.id)!.position));
check('parts outside a section stay put', byId(outside.id)!.position.x === o0.x && byId(outside.id)!.position.y === o0.y);

// ------------------------------------------------------------------ saving with a template variant
const v = canvasToVariant(S().nodes, S().edges);
const savedNote = v.annotations?.find((a) => a.text === 'Cache hit rate drives cost here');
const savedSec = v.annotations?.find((a) => a.kind === 'section');
check('a variant saves notes', !!savedNote && (savedNote.kind ?? 'note') === 'note');
check('a variant saves sections with size, name and colour', !!savedSec && savedSec.w === 400 && savedSec.h === 320 && savedSec.text === 'Retrieval' && savedSec.color === 'blue');
{
  const file = { version: 1, templates: [{ id: 'notes-t', name: 'T', kind: 'system', variants: [{ id: 'v', name: 'v', nodes: [], edges: [], annotations: [savedSec, savedNote] }] }] };
  const { added, skipped } = importTemplates(JSON.stringify(file), []);
  const back = added[0]?.variants[0]?.annotations;
  check('an imported file keeps sections and notes', !!back && back.some((a) => a.kind === 'section' && a.w === 400 && a.color === 'blue') && back.some((a) => a.text === savedNote?.text), JSON.stringify({ back, skipped }));
}

console.log(failed ? `\n${failed} NOTES CHECK(S) FAILED` : '\nALL NOTES CHECKS PASS');
process.exit(failed ? 1 : 0);
