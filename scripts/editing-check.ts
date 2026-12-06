// Canvas editing: undo/redo history, copy/cut/paste, select all, duplicate.
//   npx tsx scripts/editing-check.ts
export {};
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const { useStore } = await import('../src/store');
const ed = await import('../src/editing');
const S = () => useStore.getState();
const settle = () => ed.flushHistory();
const comps = () => S().nodes.filter((n) => n.type === 'component');

ed.initHistory();
S().loadTemplate('rag');
settle();
const start = comps().length;
const startEdges = S().edges.length;

// ------------------------------------------------------------------ history
const victim = comps().find((n) => n.deletable !== false)!;
useStore.setState({ nodes: S().nodes.filter((n) => n.id !== victim.id), edges: S().edges.filter((e) => e.source !== victim.id && e.target !== victim.id) });
settle();
check('deleting a part removes it', comps().length === start - 1);
ed.undo();
check('undo brings the part and its wires back', comps().length === start && S().edges.length === startEdges);
ed.redo();
check('redo deletes it again', comps().length === start - 1);
ed.undo();

// a drag is many position changes: one undo step
const mover = comps()[1];
const x0 = mover.position.x;
for (let i = 1; i <= 20; i++) {
  useStore.setState({ nodes: S().nodes.map((n) => (n.id === mover.id ? { ...n, position: { x: x0 + i * 5, y: n.position.y }, dragging: i < 20 } : n)) });
}
settle();
ed.undo();
check('a whole drag undoes in one step', S().nodes.find((n) => n.id === mover.id)!.position.x === x0);
ed.redo();
check('selection changes are not history steps', (() => {
  const before = ed.historySize();
  useStore.setState({ nodes: S().nodes.map((n) => ({ ...n, selected: !n.selected })) });
  settle();
  return ed.historySize() === before;
})());
S().loadTemplate('rag');
settle();
ed.undo();
check('opening another design starts a fresh history', comps().length === start);

// ------------------------------------------------------------------ select all, copy, paste, cut, duplicate
ed.selectAll();
check('select all selects every part', S().nodes.every((n) => n.selected));
useStore.setState({ nodes: S().nodes.map((n, i) => ({ ...n, selected: i === 1 || i === 2 })) });
const picked = S().nodes.filter((n) => n.selected).map((n) => n.id);
const between = S().edges.filter((e) => picked.includes(e.source) && picked.includes(e.target)).length;
await ed.copySelection();
ed.paste();
settle();
const added = S().nodes.filter((n) => n.selected);
check('paste adds copies of the selected parts, selected, with new ids', added.length === picked.length && added.every((n) => !picked.includes(n.id)) && comps().length === start + picked.length);
check('paste brings the wires between them', S().edges.filter((e) => added.some((n) => n.id === e.source) && added.some((n) => n.id === e.target)).length === between);
check('pasted parts are offset so they are visible', added.every((n) => S().nodes.some((o) => picked.includes(o.id) && o.position.x + 40 === n.position.x && o.position.y + 40 === n.position.y)));
ed.undo();
check('undo removes a paste in one step', comps().length === start);
useStore.setState({ nodes: S().nodes.map((n, i) => ({ ...n, selected: i === 1 })) });
const cutId = S().nodes[1].id;
ed.cutSelection();
settle();
check('cut removes the selection', !S().nodes.some((n) => n.id === cutId));
ed.paste();
settle();
check('paste after cut puts it back', comps().length === start);
useStore.setState({ nodes: S().nodes.map((n, i) => ({ ...n, selected: i === 1 })) });
ed.duplicate();
settle();
check('duplicate copies in one go', comps().length === start + 1);
const locked = S().nodes.filter((n) => n.deletable === false).map((n) => n.id);
S().loadStage('retrieval', true);
settle();
ed.selectAll();
await ed.copySelection();
ed.paste();
settle();
check('In and Out of a stage are never copied', S().nodes.filter((n) => n.deletable === false).length === 2, String(locked.length));

// writing a note is one undo step: undo removes it, redo brings the text back
S().loadTemplate('rag');
settle();
const nid = S().addNote({ x: 10, y: 10 });
settle();
S().setNoteText(nid, 'hello');
settle();
ed.undo();
check('undo after writing a note removes the note', !S().nodes.some((n) => n.id === nid), JSON.stringify(S().nodes.find((n) => n.id === nid)?.data));
ed.redo();
check('redo brings the written note back', S().nodes.find((n) => n.id === nid)?.data.text === 'hello');

// pasting text from the system clipboard: parts copied in another tab win over an older copy here
useStore.setState({ nodes: S().nodes.map((n, i) => ({ ...n, selected: i === 1 })) });
await ed.copySelection();
const other = { format: 'aisd/parts', nodes: [{ ...S().nodes.find((n) => n.type === 'component' && n.id !== S().nodes[1].id)!, id: 'from-other-tab', selected: false }], edges: [] };
const n1 = comps().length;
check('text with parts from another tab pastes those parts', ed.pasteText(JSON.stringify(other)) && comps().length === n1 + 1 && S().nodes.some((n) => n.selected && n.data.type === other.nodes[0].data.type));
check('other text pastes what was copied here', ed.pasteText('just some words') && comps().length === n1 + 2);
check('with nothing copied anywhere, paste does nothing', (() => { ed.clearClip(); return !ed.pasteText('words'); })());

console.log(failed ? `\n${failed} EDITING CHECK(S) FAILED` : '\nALL EDITING CHECKS PASS');
process.exit(failed ? 1 : 0);
