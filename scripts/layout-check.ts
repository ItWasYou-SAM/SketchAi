// Column layout: each part sits one 400px column after the parts that feed it, so connections run straight and show their arrows.
//   npx tsx scripts/layout-check.ts
import { layoutColumns, COLUMN } from '../src/engine/layout';
import { STAGES } from '../src/engine/curriculum';
import { buildStageGraph, OUT_ID } from '../src/engine/stageDesign';

let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const at = (pos: Map<string, { x: number; y: number }>, id: string) => pos.get(id)!;

const chain = layoutColumns(['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]);
check('a chain runs left to right, one column apart', at(chain, 'a').x === 0 && at(chain, 'b').x === COLUMN && at(chain, 'c').x === 2 * COLUMN);
check('a chain sits on one line', at(chain, 'a').y === at(chain, 'b').y && at(chain, 'b').y === at(chain, 'c').y);
check('the column leaves a ~110px gap between 248px parts for the arrow and rate', COLUMN === 360);

const fork = layoutColumns(['in', 'x', 'y', 'out'], [['in', 'x'], ['in', 'y'], ['x', 'out'], ['y', 'out']]);
check('parallel parts share a column', at(fork, 'x').x === at(fork, 'y').x);
check('parallel parts never overlap', Math.abs(at(fork, 'x').y - at(fork, 'y').y) >= 200);
check('a join sits after its longest input', at(fork, 'out').x === 2 * COLUMN);
check('a join is centred on its inputs', at(fork, 'out').y === (at(fork, 'x').y + at(fork, 'y').y) / 2);

const skip = layoutColumns(['in', 'a', 'b', 'out'], [['in', 'a'], ['a', 'b'], ['b', 'out'], ['in', 'out']]);
check('a part goes after its farthest input', at(skip, 'out').x === 3 * COLUMN);

const loop = layoutColumns(['a', 'b'], [['a', 'b'], ['b', 'a']]);
check('a cycle still gets a layout', loop.size === 2 && at(loop, 'a').x !== at(loop, 'b').x);

const lone = layoutColumns(['in', 'a', 'side'], [['in', 'a']]);
check('an unconnected part gets its own spot', !(at(lone, 'side').x === at(lone, 'in').x && at(lone, 'side').y === at(lone, 'in').y) && !(at(lone, 'side').x === at(lone, 'a').x && at(lone, 'side').y === at(lone, 'a').y));

const pin = layoutColumns(['in', 'a', 'out'], [['in', 'a']], { last: 'out' });
check('the output can be pinned to the last column', at(pin, 'out').x === 2 * COLUMN);

for (const s of STAGES) {
  const g = buildStageGraph(s, s.starter, s.starterEdges, () => undefined);
  const pos = layoutColumns(g.nodes.map((n) => n.id), g.edges.map(([a, b]) => [a, b]), { last: OUT_ID });
  const ps = [...pos.values()];
  const clash = ps.some((p, i) => ps.some((q, j) => j > i && Math.abs(p.x - q.x) < 300 && Math.abs(p.y - q.y) < 200));
  if (clash) check(`stage ${s.id}: no two parts overlap`, false);
}
check('no stage starter has overlapping parts', failed === 0);

console.log(failed ? `\n${failed} LAYOUT CHECK(S) FAILED` : '\nALL LAYOUT CHECKS PASS');
process.exit(failed ? 1 : 0);
