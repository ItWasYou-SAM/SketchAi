// Canvas alignment, in flow coordinates: snapping guides while a part is dragged, and align / distribute
// for a selection of parts.

export type Box = { id: string; x: number; y: number; w: number; h: number };
/** A guide line: vertical (axis 'x', at a given x) or horizontal (axis 'y'), drawn between from and to. */
export type Guide = { axis: 'x' | 'y'; at: number; from: number; to: number };
export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** How close (in flow px) an edge or centre must come before it snaps. */
export const SNAP = 6;

// the three lines of a box along an axis: start, centre, end
const lines = (b: Box, axis: 'x' | 'y') => (axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]);

/** Where a dragged box should sit: each axis snaps to the nearest line of another box within SNAP. */
export function snapBox(moving: Box, others: Box[], threshold = SNAP): { x: number; y: number; guides: Guide[] } {
  const rest = others.filter((o) => o.id !== moving.id);
  const out = { x: moving.x, y: moving.y, guides: [] as Guide[] };
  for (const axis of ['x', 'y'] as const) {
    // start-to-start (tops, left edges) wins over any closer match: parts connect from their title rows
    let best = null as { d: number; shift: number; at: number; start: boolean } | null;
    const mine = lines(moving, axis);
    for (const o of rest)
      lines(o, axis).forEach((t, ti) =>
        mine.forEach((m, mi) => {
          const d = Math.abs(t - m);
          const start = ti === 0 && mi === 0;
          if (d > threshold) return;
          if (!best || (start && !best.start) || (start === best.start && d < best.d)) best = { d, shift: t - m, at: t, start };
        }),
      );
    if (!best) continue;
    out[axis] += best.shift;
    const placed = { ...moving, x: out.x, y: out.y };
    // span the guide across every box that touches this line, so it shows what lined up with what
    const cross = axis === 'x' ? 'y' : 'x';
    const size = cross === 'x' ? 'w' : 'h';
    const touching = [placed, ...rest.filter((o) => lines(o, axis).some((v) => Math.abs(v - best!.at) < 0.5))];
    out.guides.push({ axis, at: best.at, from: Math.min(...touching.map((b) => b[cross])), to: Math.max(...touching.map((b) => b[cross] + b[size])) });
  }
  return out;
}

/** New positions that line the boxes up on one edge or centre. */
export function alignBoxes(boxes: Box[], how: AlignHow): Map<string, { x: number; y: number }> {
  const res = new Map<string, { x: number; y: number }>();
  if (boxes.length < 2) return res;
  const minX = Math.min(...boxes.map((b) => b.x)), maxR = Math.max(...boxes.map((b) => b.x + b.w));
  const minY = Math.min(...boxes.map((b) => b.y)), maxB = Math.max(...boxes.map((b) => b.y + b.h));
  // centres line up on the centre of the first selected part, so it stays put
  const cx = boxes[0].x + boxes[0].w / 2, cy = boxes[0].y + boxes[0].h / 2;
  for (const b of boxes) {
    const p = { x: b.x, y: b.y };
    if (how === 'left') p.x = minX;
    if (how === 'right') p.x = maxR - b.w;
    if (how === 'center') p.x = cx - b.w / 2;
    if (how === 'top') p.y = minY;
    if (how === 'bottom') p.y = maxB - b.h;
    if (how === 'middle') p.y = cy - b.h / 2;
    res.set(b.id, p);
  }
  return res;
}

/** New positions with equal gaps between consecutive boxes along an axis; the two outer boxes stay put. */
export function distributeBoxes(boxes: Box[], axis: 'x' | 'y'): Map<string, { x: number; y: number }> {
  const res = new Map<string, { x: number; y: number }>();
  if (boxes.length < 3) return res;
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...boxes].sort((a, b) => a[axis] - b[axis]);
  const first = sorted[0], last = sorted[sorted.length - 1];
  const span = last[axis] + last[size] - first[axis];
  const gap = (span - sorted.reduce((s, b) => s + b[size], 0)) / (sorted.length - 1);
  let at = first[axis];
  for (const b of sorted) {
    res.set(b.id, { x: b.x, y: b.y, [axis]: Math.round(at) } as { x: number; y: number });
    at += b[size] + gap;
  }
  return res;
}
