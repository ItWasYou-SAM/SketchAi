// Browser check for how the canvas feels: trackpad gestures, grid, connections, dot motion.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/canvas-feel-e2e.ts
import { chromium, type Page } from 'playwright-core';

type St = { setPaletteOpen?: (v: boolean) => void; setPlaying: (v: boolean) => void; setLoad: (r: number) => void; edges: { id: string }[] };
type W = { __aisd: { useStore: { getState: () => St } }; __aisdRf: { getViewport: () => { x: number; y: number; zoom: number }; setViewport: (v: object) => Promise<void> } };
const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 950 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript('window.__name = (f) => f');
await page.goto(`${BASE}/sandbox`);
await page.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().setPaletteOpen?.(false));
await page.waitForTimeout(1200);
const vp = () => page.evaluate(() => (window as unknown as W).__aisdRf.getViewport());

// ------------------------------------------------------------------ gestures
await page.mouse.move(800, 780);
let a = await vp();
await page.mouse.wheel(0, 120);
await page.waitForTimeout(300);
let b = await vp();
check('two-finger scroll (wheel) pans and keeps the zoom', b.zoom === a.zoom && b.y < a.y - 20, JSON.stringify({ a, b }));
a = b;
await page.keyboard.down('Shift');
await page.mouse.wheel(0, 120);
await page.keyboard.up('Shift');
await page.waitForTimeout(300);
b = await vp();
check('shift+wheel pans sideways', b.zoom === a.zoom && Math.abs(b.x - a.x) > 20, JSON.stringify({ a, b }));
a = b;
await page.keyboard.down('Control');
await page.mouse.wheel(0, -200);
await page.keyboard.up('Control');
await page.waitForTimeout(400);
b = await vp();
check('pinch / ctrl+wheel zooms', b.zoom > a.zoom * 1.05, JSON.stringify({ a, b }));
const hints = await page.locator('.hints').innerText();
check('the hints explain the gestures', /scroll to pan/i.test(hints) && /pinch/i.test(hints), hints);

// ------------------------------------------------------------------ grid
check('the canvas background is a faint square grid', (await page.locator('.react-flow__background pattern path, .react-flow__background pattern line').count()) > 0 && (await page.locator('.react-flow__background circle').count()) === 0);

// ------------------------------------------------------------------ connections
await page.evaluate(() => (window as unknown as W).__aisdRf.setViewport({ x: 100, y: 200, zoom: 0.8 }));
await page.waitForTimeout(400);
const paths = await page.locator('.react-flow__edge .flow-edge').evaluateAll((els) => els.map((e) => e.getAttribute('d') ?? ''));
const straight = (d: string) => /^M\s*[-\d.]+[ ,][-\d.]+\s*L\s*[-\d.]+[ ,][-\d.]+\s*$/.test(d.trim());
check('no connection is a loose curve', paths.length > 0 && paths.every((d) => !/C/.test(d)), paths[0]);
check('parts in a row connect in straight lines', paths.every(straight), paths.find((d) => !straight(d)));
check('each connection has an arrowhead', (await page.locator('.react-flow__edge .flow-arrow').count()) === paths.length);
check('rate labels are monospaced', /mono|Menlo|Consolas/i.test(await page.locator('.edge-rate text').first().evaluate((e) => getComputedStyle(e).fontFamily)));
check('connections are a light line, not ink', await page.locator('.flow-edge').first().evaluate((e) => getComputedStyle(e).stroke !== 'rgb(45, 45, 45)' && getComputedStyle(e).filter === 'none'));

// dot motion: one steady animation whose speed follows the rate
const firstId = await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().edges[0].id);
const dots = page.locator(`.react-flow__edge[data-id="${firstId}"] .flow-dots`);
const motion = () => dots.evaluate((e) => { const a = e.getAnimations()[0]; return { rate: a?.playbackRate ?? 0, t: Number(a?.currentTime ?? 0), dur: getComputedStyle(e).animationDuration }; });
const m0 = await motion();
const durs = new Set<string>();
for (let i = 0; i < 6; i++) { durs.add((await motion()).dur); await page.waitForTimeout(150); }
check('dot animation keeps one duration (speed changes never jump the dots)', durs.size === 1, [...durs].join(','));
await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().setLoad(400));
await page.waitForTimeout(2500);
const m1 = await motion();
check('dots speed up with more traffic', m1.rate > m0.rate * 1.2, JSON.stringify({ m0, m1 }));
await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().setPlaying(false));
await page.waitForTimeout(300);
const p0 = await motion();
await page.waitForTimeout(400);
check('dots stop when paused', (await motion()).t === p0.t);
await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().setPlaying(true));

// ------------------------------------------------------------------ keys: Ctrl+C / V / X / Z / Y / A / D
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const count = () => page.locator('.react-flow__node-component').count();
await page.mouse.click(1300, 820);
const n0 = await count();
await page.locator('.react-flow__node-component').nth(1).click({ position: { x: 60, y: 14 } });
await page.keyboard.press(`${mod}+c`);
await page.keyboard.press(`${mod}+v`);
await page.waitForTimeout(500);
check('Ctrl+C then Ctrl+V pastes a copy', (await count()) === n0 + 1);
await page.waitForTimeout(400);
await page.keyboard.press(`${mod}+z`);
await page.waitForTimeout(400);
check('Ctrl+Z undoes the paste', (await count()) === n0);
await page.keyboard.press(`${mod}+y`);
await page.waitForTimeout(400);
check('Ctrl+Y redoes it', (await count()) === n0 + 1);
await page.keyboard.press(`${mod}+x`);
await page.waitForTimeout(400);
check('Ctrl+X cuts the selection', (await count()) === n0);
await page.keyboard.press(`${mod}+Shift+z`);
await page.waitForTimeout(400);
await page.keyboard.press(`${mod}+z`);
await page.waitForTimeout(400);
check('Ctrl+Shift+Z redoes and Ctrl+Z undoes again', (await count()) === n0 + 1);
await page.keyboard.press(`${mod}+a`);
await page.waitForTimeout(200);
check('Ctrl+A selects every part', (await page.locator('.react-flow__node-component.selected').count()) === (await count()));
await page.mouse.click(1300, 820);
await page.evaluate(() => (window as unknown as W).__aisd.useStore.getState().setPaletteOpen?.(true));
await page.waitForTimeout(400);
const search = page.getByPlaceholder(/Search parts/i);
if (await search.isVisible().catch(() => false)) {
  await search.fill('cache');
  await search.press(`${mod}+a`);
  await search.press(`${mod}+x`);
  await page.waitForTimeout(300);
  check('keys inside a text field stay with the field', (await count()) === n0 + 1 && (await search.inputValue()) === '', `${await count()} parts (want ${n0 + 1}), field "${await search.inputValue()}"`);
}

// ------------------------------------------------------------------ alignment: snapping guides, Alt, align bar
type N = { id: string; type: string; position: { x: number; y: number }; selected?: boolean };
const nodesNow = () => page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { nodes: N[] } } } }).__aisd.useStore.getState().nodes.filter((n) => n.type === 'component').map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })));
await page.evaluate(() => (window as unknown as W).__aisdRf.setViewport({ x: 60, y: 260, zoom: 0.8 }));
await page.waitForTimeout(400);
{ const c = (await page.locator('.canvas-card').boundingBox())!; await page.mouse.click(c.x + c.width - 80, c.y + 90); } // empty canvas, top right: clears the selection
const before = await nodesNow();
const target = page.locator('.react-flow__node-component').nth(2);
const grab = async () => { const b = (await target.boundingBox())!; return { x: b.x + 90, y: b.y + 12 }; };
const DRAG_DEAD = 5;
const dragBy = async (dy: number, alt = false) => {
  const g = await grab();
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(g.x, g.y);
  await page.mouse.down();
  // React Flow ignores the first few px of a drag (click vs drag), so go that much further; one step per frame
  const full = dy + Math.sign(dy) * DRAG_DEAD;
  for (let i = 1; i <= 8; i++) { await page.mouse.move(g.x, g.y + (full * i) / 8); await page.waitForTimeout(20); }
  await page.waitForTimeout(60);
  const guides = await page.locator('.snap-guide').count();
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
  await page.waitForTimeout(250);
  return guides;
};
const idx = 2;
await dragBy(160);
const away = (await nodesNow())[idx];
check('dragging moves a part', Math.abs(away.y - before[idx].y) > 100, `${before[idx].y} → ${away.y}`);
// back up close to the row, then the last few screen px measured from where it really is (drops can snap to notes)
// the canvas may refit after the viewport is set, so convert flow px with the zoom it really has
const zoom = await page.evaluate(() => (window as unknown as { __aisdRf: { getViewport: () => { zoom: number } } }).__aisdRf.getViewport().zoom);
await dragBy(-(away.y - before[idx].y) * zoom + 40);
// small corrective drags, as a person would, each aiming 3 screen px short; once inside the snap zone it lands level
let guidesSeen = 0;
for (let i = 0; i < 4; i++) {
  const off = (await nodesNow())[idx].y - before[idx].y;
  if (off === 0) break;
  guidesSeen = await dragBy(-off * zoom + Math.sign(off) * 3);
} // stops 3 screen px (under 4 flow px) short
const back = (await nodesNow())[idx];
check('a part dropped near the row snaps level with it', back.y === before[idx].y, `${before[idx].y} vs ${back.y}`);
check('a guide line shows while it lines up', guidesSeen > 0, String(guidesSeen));
check('the guide goes when the drag ends', (await page.locator('.snap-guide').count()) === 0);
await dragBy(160);
await dragBy(-160 + 3, true);
check('holding Alt places a part freely', (await nodesNow())[idx].y !== before[idx].y);

const comps = page.locator('.react-flow__node-component');
check('the align bar is hidden for one part', !(await page.locator('.align-bar').isVisible()));
await comps.nth(1).click({ position: { x: 60, y: 14 } });
await comps.nth(2).click({ position: { x: 60, y: 14 }, modifiers: ['Shift'] });
await page.waitForTimeout(200);
check('selecting two parts shows the align bar', await page.locator('.align-bar').isVisible());
await page.getByRole('button', { name: /Align tops/ }).click();
await page.waitForTimeout(200);
const aligned = await nodesNow();
check('align tops puts both parts on one line', aligned[1].y === aligned[2].y, `${aligned[1].y} vs ${aligned[2].y}`);
check('space evenly needs three parts', await page.getByRole('button', { name: 'Space evenly across' }).isDisabled());
await page.waitForTimeout(400);
await page.keyboard.press(`${mod}+z`);
await page.waitForTimeout(300);
check('Ctrl+Z undoes an align', (await nodesNow())[2].y !== aligned[2].y || (await nodesNow())[1].y !== aligned[1].y);

// ------------------------------------------------------------------ notes and sections
type NN = { id: string; type: string; position: { x: number; y: number }; data: { text?: string; editing?: boolean; color?: string }; width?: number };
const all = () => page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { nodes: NN[]; playing: boolean } } } }).__aisd.useStore.getState().nodes.map((n) => ({ id: n.id, type: n.type, x: n.position.x, y: n.position.y, text: n.data.text, editing: n.data.editing, color: n.data.color })));
const playingNow = () => page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { playing: boolean } } } }).__aisd.useStore.getState().playing);
await page.keyboard.press('Escape');
await page.mouse.click(1300, 820);
const wasPlaying = await playingNow();
await page.mouse.dblclick(760, 760);
await page.waitForTimeout(200);
await page.keyboard.type('Queue grows here first');
check('typing in a new note does not trigger canvas keys', (await playingNow()) === wasPlaying);
await page.keyboard.press('Control+Enter');
await page.waitForTimeout(200);
const written = (await all()).find((n) => n.type === 'note' && n.text === 'Queue grows here first');
check('double-clicking the canvas writes a note there', !!written && !written.editing);
check('the note shows as text on the canvas', (await page.locator('.react-flow__node-note .note', { hasText: 'Queue grows here first' }).count()) === 1);
await page.locator('.react-flow__node-note .note', { hasText: 'Queue grows here first' }).dblclick();
await page.waitForTimeout(200);
await page.keyboard.press('ControlOrMeta+a');
await page.keyboard.type('Queue grows at the LLM');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('double-clicking a note edits it', (await all()).some((n) => n.type === 'note' && n.text === 'Queue grows at the LLM'));

await page.mouse.click(1300, 820);
await comps.nth(1).click({ position: { x: 60, y: 14 } });
await comps.nth(2).click({ position: { x: 60, y: 14 }, modifiers: ['Shift'] });
await page.getByRole('button', { name: 'Add a section' }).click();
await page.waitForTimeout(300);
const secs = (await all()).filter((n) => n.type === 'section');
check('the section button wraps the selected parts', secs.length === 1);
await comps.nth(1).click({ position: { x: 60, y: 14 } });
await page.waitForTimeout(150);
check('a part inside a just-made section can still be clicked', await comps.nth(1).evaluate((e) => e.classList.contains('selected')));
await page.locator('.react-flow__node-section .section-name').click();
await page.waitForTimeout(150);
const sec = page.locator('.react-flow__node-section');
await sec.locator('.section-name').dblclick();
await page.keyboard.type('Serving');
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
check('a section can be renamed in place', (await all()).some((n) => n.type === 'section' && n.text === 'Serving'));
await page.getByRole('button', { name: 'green section' }).click();
check('a section can be recoloured', (await all()).some((n) => n.type === 'section' && n.color === 'green'));
const partsBefore = (await all()).filter((n) => n.type === 'component');
// parts wholly inside the section, measured on screen
const inSection = await page.evaluate(() => {
  const r = document.querySelector('.react-flow__node-section')!.getBoundingClientRect();
  return [...document.querySelectorAll('.react-flow__node-component')].filter((e) => { const b = e.getBoundingClientRect(); return b.left >= r.left && b.top >= r.top && b.right <= r.right && b.bottom <= r.bottom; }).map((e) => e.getAttribute('data-id'));
});
const head = (await sec.locator('.section-name').boundingBox())!;
await page.mouse.move(head.x + 10, head.y + 8);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(head.x + 10, head.y + 8 + 10 * i);
await page.mouse.up();
await page.waitForTimeout(300);
const partsAfter = (await all()).filter((n) => n.type === 'component');
const movedParts = partsAfter.filter((p) => { const b = partsBefore.find((q) => q.id === p.id)!; return p.y !== b.y; });
check('dragging a section by its name moves the parts inside', inSection.length >= 2 && movedParts.length === inSection.length && movedParts.every((m) => inSection.includes(m.id)), `${movedParts.map((m) => m.id)} vs ${inSection}`);
check('parts outside the section stay put', partsAfter.filter((p) => !inSection.includes(p.id)).every((p) => partsBefore.find((q) => q.id === p.id)!.y === p.y));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall canvas-feel checks passed');
process.exit(failed ? 1 : 0);
