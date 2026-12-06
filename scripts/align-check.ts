// Canvas alignment: snapping guides while dragging, align and distribute for a selection.
//   npx tsx scripts/align-check.ts
import { alignBoxes, distributeBoxes, snapBox, SNAP, type Box } from '../src/align';

let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const box = (id: string, x: number, y: number, w = 272, h = 120): Box => ({ id, x, y, w, h });

// ------------------------------------------------------------------ snapping while dragging
const a = box('a', 0, 0);
const near = snapBox(box('m', 400, 4), [a]);
check('a part dragged near another part’s top snaps level with it', near.y === 0 && near.x === 400, JSON.stringify(near));
check('a horizontal guide shows where it snapped', near.guides.some((g) => g.axis === 'y' && g.at === 0));
const far = snapBox(box('m', 400, 4 + SNAP + 2), [a]);
check('a part dragged further than the snap distance moves freely', far.y === 4 + SNAP + 2 && far.guides.length === 0, JSON.stringify(far));
const col = snapBox(box('m', 3, 300), [a]);
check('a part dragged under another lines up its left edge', col.x === 0 && col.guides.some((g) => g.axis === 'x' && g.at === 0));
const mid = snapBox(box('m', 500, 300, 272, 60), [box('b', 500 - 2, 0, 272, 200)]);
check('centres line up too', mid.x === 498 && mid.guides.some((g) => g.axis === 'x'));
const both = snapBox(box('m', 2, 3), [box('b', 0, 300), box('c', 400, 0)]);
check('it can snap on both axes at once', both.x === 0 && both.y === 0 && both.guides.length >= 2);
const tall = snapBox(box('m', 400, 4, 272, 118), [box('b', 0, 0, 272, 120)]);
check('tops win over a closer bottom match, so connections stay straight', tall.y === 0, String(tall.y));
const nearest = snapBox(box('m', 400, 5), [box('b', 0, 0), box('c', 900, 8)]);
check('the nearest line wins', nearest.y === 8, String(nearest.y));
check('a guide spans from the dragged part to the part it lines up with', (() => {
  const g = snapBox(box('m', 600, 2), [box('b', 0, 0)]).guides.find((x) => x.axis === 'y')!;
  return g && g.from <= 0 && g.to >= 600 + 272;
})());
check('a part never snaps to itself', snapBox(box('m', 3, 3), [box('m', 0, 0)]).guides.length === 0);

// ------------------------------------------------------------------ align and distribute
const sel = [box('p', 10, 40), box('q', 400, 0, 272, 200), box('r', 820, 90, 272, 60)];
const top = alignBoxes(sel, 'top');
check('align top moves every part to the highest top', [...top.values()].every((p) => p.y === 0));
check('align top keeps x', top.get('p')!.x === 10 && top.get('r')!.x === 820);
const left = alignBoxes(sel, 'left');
check('align left uses the leftmost edge', [...left.values()].every((p) => p.x === 10));
const right = alignBoxes(sel, 'right');
check('align right lines up right edges', [...right.entries()].every(([id, p]) => p.x + sel.find((b) => b.id === id)!.w === 820 + 272));
const middle = alignBoxes(sel, 'middle');
check('align middle lines up vertical centres on the middle of the selection', [...middle.entries()].every(([id, p]) => p.y + sel.find((b) => b.id === id)!.h / 2 === 100));
const centre = alignBoxes([box('p', 0, 0, 100), box('q', 300, 200, 300)], 'center');
check('align centre lines up horizontal centres on the middle of the selection', centre.get('p')!.x + 50 === 300 && centre.get('q')!.x + 150 === 300);
const bottom = alignBoxes(sel, 'bottom');
check('align bottom lines up bottom edges', [...bottom.entries()].every(([id, p]) => p.y + sel.find((b) => b.id === id)!.h === 200));

const row = [box('p', 0, 0), box('q', 300, 0), box('r', 1000, 0)];
const dx = distributeBoxes(row, 'x');
const gaps = [dx.get('q')!.x - (dx.get('p')!.x + 272), dx.get('r')!.x - (dx.get('q')!.x + 272)];
check('distribute across spaces gaps evenly', gaps[0] === gaps[1], gaps.join(','));
check('distribute keeps the outer parts in place', dx.get('p')!.x === 0 && dx.get('r')!.x === 1000);
const stack = distributeBoxes([box('p', 0, 500, 272, 100), box('q', 0, 0, 272, 100), box('r', 0, 150, 272, 100)], 'y');
check('distribute down sorts by position first', stack.get('q')!.y === 0 && stack.get('r')!.y === 250 && stack.get('p')!.y === 500, JSON.stringify([...stack]));
check('distribute needs three parts', distributeBoxes(row.slice(0, 2), 'x').size === 0);

console.log(failed ? `\n${failed} ALIGN CHECK(S) FAILED` : '\nALL ALIGN CHECKS PASS');
process.exit(failed ? 1 : 0);
