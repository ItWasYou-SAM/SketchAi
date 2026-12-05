// Column layout for a design: each part sits one column after the farthest part feeding it, parts in a column
// are stacked and centred, and a part fed by one input lines up with it, so connections run straight.

/** Distance between columns: a 272px part plus room for a readable connection with its arrow. */
export const COLUMN = 400;
/** Distance between parts stacked in one column. */
export const ROW = 240;

type Pos = { x: number; y: number };

export function layoutColumns(ids: string[], edges: [string, string][], opts: { last?: string } = {}): Map<string, Pos> {
  const known = new Set(ids);
  const es = edges.filter(([a, b]) => known.has(a) && known.has(b) && a !== b);
  const ins = new Map(ids.map((id) => [id, [] as string[]]));
  const outs = new Map(ids.map((id) => [id, [] as string[]]));
  for (const [a, b] of es) {
    outs.get(a)!.push(b);
    ins.get(b)!.push(a);
  }

  // drop edges that close a cycle (found by depth-first search in input order), so the rest is a DAG
  const back = new Set<string>();
  const state = new Map<string, 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const t of outs.get(id)!) {
      if (state.get(t) === 1) back.add(`${id}>${t}`);
      else if (!state.has(t)) visit(t);
    }
    state.set(id, 2);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const fwdIns = (id: string) => ins.get(id)!.filter((a) => !back.has(`${a}>${id}`));

  // column = longest path from a source; parts with no wires at all go in column 1, after the input
  const col = new Map<string, number>();
  const colOf = (id: string): number => {
    if (col.has(id)) return col.get(id)!;
    col.set(id, 0); // guards against any cycle the pass above missed
    const f = fwdIns(id);
    const lonely = !f.length && !outs.get(id)!.length && ids.length > 1;
    const c = f.length ? Math.max(...f.map(colOf)) + 1 : lonely ? 1 : 0;
    col.set(id, c);
    return c;
  };
  for (const id of ids) colOf(id);
  if (opts.last && col.has(opts.last)) {
    const others = ids.filter((id) => id !== opts.last).map((id) => col.get(id)!);
    col.set(opts.last, Math.max(col.get(opts.last)!, ...others.map((c) => c + 1)));
  }

  // rows: walk columns left to right; a part sits at the mean height of its inputs, then a column is spread
  // so no two parts are closer than ROW (keeping input order)
  const pos = new Map<string, Pos>();
  const maxCol = Math.max(0, ...col.values());
  for (let c = 0; c <= maxCol; c++) {
    const here = ids.filter((id) => col.get(id) === c);
    const want = here.map((id, i) => {
      const placed = fwdIns(id).map((a) => pos.get(a)?.y).filter((y): y is number => y !== undefined);
      return { id, y: placed.length ? placed.reduce((s, y) => s + y, 0) / placed.length : i * ROW, i };
    });
    want.sort((a, b) => a.y - b.y || a.i - b.i);
    // spread, then shift the block back so its centre stays where the inputs wanted it
    const ys = want.map((w) => w.y);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + ROW);
    const shift = want.reduce((s, w, i) => s + (w.y - ys[i]), 0) / (want.length || 1);
    const snapped = (y: number) => Math.round(y / 10) * 10;
    want.forEach((w, i) => pos.set(w.id, { x: c * COLUMN, y: snapped(ys[i] + shift) }));
  }
  // unwired parts go below the main line of their column
  for (const id of ids) {
    if (fwdIns(id).length || outs.get(id)!.length || ids.length === 1) continue;
    const c = col.get(id)!;
    const lowest = Math.max(...ids.filter((o) => o !== id && col.get(o) === c).map((o) => pos.get(o)!.y), -ROW);
    pos.set(id, { x: c * COLUMN, y: lowest + ROW });
  }
  return pos;
}
