// Browser check for four-sided connections: drag from any side of a part to any side of another, the line keeps
// the sides it was drawn between, traffic flows through it, nonsense connections are refused, and it survives a reload.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/ports-e2e.ts
import { chromium, type Page } from 'playwright-core';

type E = { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null };
type St = {
  loadDesign: (d: object, name: string) => void;
  setPaletteOpen?: (v: boolean) => void;
  setTourStep: (n: number | null) => void;
  setLoad: (r: number) => void;
  edges: E[];
  snapshot: { nodes: Record<string, { rate: number }>; edges: Record<string, { rate: number }> } | null;
};
type W = { __aisd: { useStore: { getState: () => St } }; __aisdRf: { fitView: (o?: object) => void } };
const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript('window.__name = (f) => f');
await page.goto(`${BASE}/sandbox`);
await page.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});

// traffic on top, a rate limiter under it, an LLM to the right of that, the response under the LLM: nothing wired
await page.evaluate(() => {
  const s = (window as unknown as W).__aisd.useStore.getState();
  s.loadDesign(
    {
      nodes: [
        { id: 'src', type: 'traffic', x: 0, y: 0, params: {} },
        { id: 'rl', type: 'rate-limit', x: 0, y: 360, params: {} },
        { id: 'llm', type: 'api-llm', x: 420, y: 360, params: {} },
        { id: 'out', type: 'response', x: 420, y: 760, params: {} },
      ],
      edges: [],
    },
    'Ports',
  );
  s.setTourStep(null);
  s.setPaletteOpen?.(false);
  s.setLoad(20);
});
await page.waitForTimeout(1500);
await page.evaluate(() => (window as unknown as W).__aisdRf.fitView({ padding: 0.15 }));
await page.waitForTimeout(800);

const edges = () => page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null })));
async function drag(from: string, fromSide: string, to: string, toSide: string) {
  const h = (id: string, side: string) => page.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle-${side}:not(.handle-legacy)`).first();
  await page.locator(`.react-flow__node[data-id="${from}"]`).hover();
  const a = (await h(from, fromSide).boundingBox())!;
  const b = (await h(to, toSide).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 12, a.y + a.height / 2 + ((b.y - a.y) * i) / 12);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
}
const find = (es: E[], s: string, t: string) => es.find((e) => e.source === s && e.target === t);

await drag('src', 'bottom', 'rl', 'top');
let es = await edges();
const down = find(es, 'src', 'rl');
check('bottom of one part to the top of another connects', !!down && down.sourceHandle === 'bottom' && down.targetHandle === 'top', JSON.stringify(es));

await drag('rl', 'right', 'llm', 'left');
await drag('llm', 'bottom', 'out', 'top');
es = await edges();
check('right to left still connects', !!find(es, 'rl', 'llm'), JSON.stringify(es));
const toOut = find(es, 'llm', 'out');
check('an LLM card connects from its bottom into the response top', !!toOut && toOut.sourceHandle === 'bottom' && toOut.targetHandle === 'top', JSON.stringify(es));

// dragging out of a part that takes nothing in, back into the traffic source, is refused
const before = (await edges()).length;
await drag('llm', 'top', 'src', 'right');
check('the traffic source takes no connections in', (await edges()).length === before, JSON.stringify(await edges()));

// the line between parts in one column runs straight down, its arrow pointing down into the top of the next part
const d = await page.locator(`.react-flow__edge[data-id="${down!.id}"] .flow-edge`).getAttribute('d');
check('a column connects in a straight vertical line', !!d && /^M\s*([-\d.]+)[ ,]([-\d.]+)\s*L\s*\1[ ,]([-\d.]+)\s*$/.test(d.trim()), d ?? '');

// traffic reaches the response through the side ports
await page.waitForTimeout(4000);
const snap = await page.evaluate(() => {
  const s = (window as unknown as W).__aisd.useStore.getState();
  return s.edges.map((e) => s.snapshot?.edges[e.id]?.rate ?? 0);
});
check('traffic flows down every new line', snap.length === 3 && snap.every((r) => r > 0), JSON.stringify(snap));

// sides survive the autosave and a reload
await page.waitForTimeout(1500);
await page.reload();
await page.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
await page.waitForTimeout(1500);
es = await edges();
const again = find(es, 'src', 'rl');
check('the sides are kept after a reload', !!again && again.sourceHandle === 'bottom' && again.targetHandle === 'top', JSON.stringify(es));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall port checks passed');
process.exit(failed ? 1 : 0);
