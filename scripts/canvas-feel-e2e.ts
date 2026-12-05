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
const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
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
check('the hints explain the gestures', /Scroll to pan/.test(hints) && /Pinch/.test(hints), hints);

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

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall canvas-feel checks passed');
process.exit(failed ? 1 : 0);
