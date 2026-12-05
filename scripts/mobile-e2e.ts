// Phones and tablets: the canvas gets the screen, panels open as bottom sheets, nothing scrolls sideways,
// touch pans the canvas.   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/mobile-e2e.ts
import { chromium, devices, type Page } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
type W = { __aisdRf: { getViewport: () => { x: number; y: number; zoom: number } } };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

/** Share of the screen where the canvas is not covered by any floating panel. */
const freeCanvas = (p: Page) =>
  p.evaluate(() => {
    const W = innerWidth, H = innerHeight, step = 10;
    const covers = [...document.querySelectorAll('.top-row > *, .library, .inspector, .tour, .stage-panel, .variant-bar, .statusbar, .palette-toggle')]
      .filter((e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden'; })
      .map((e) => e.getBoundingClientRect());
    let free = 0, all = 0;
    for (let x = step / 2; x < W; x += step)
      for (let y = step / 2; y < H; y += step) {
        all++;
        if (!covers.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) free++;
      }
    return free / all;
  });

for (const [label, dev] of [['phone', devices['iPhone 13']], ['tablet', devices['iPad Mini']]] as const) {
  const ctx = await browser.newContext({ ...dev });
  const p = await ctx.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript('window.__name = (f) => f');

  for (const path of ['/', '/learn', '/lab', '/library', '/sandbox', '/stage/retrieval']) {
    await p.goto(BASE + path, { waitUntil: 'networkidle' });
    await p.waitForTimeout(800);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${label} ${path}: nothing scrolls sideways`, wide <= 1, `${wide}px`);
    const brand = await p.locator('.brandbox').first().boundingBox();
    check(`${label} ${path}: the top bar is one compact row`, !!brand && brand.height <= 64, String(brand?.height));
  }

  for (const path of ['/sandbox', '/stage/retrieval']) {
    await p.goto(BASE + path, { waitUntil: 'networkidle' });
    await p.locator('.react-flow__node').first().waitFor();
    await p.waitForTimeout(1000);
    await p.waitForTimeout(600); // the opening fit animates
    const offscreen = await p.evaluate(() => [...document.querySelectorAll('.react-flow__node-component')].filter((e) => { const b = e.getBoundingClientRect(); return b.left < -2 || b.right > innerWidth + 2 || b.top < 0 || b.bottom > innerHeight; }).length);
    check(`${label} ${path}: every part is on screen when the page opens`, offscreen === 0, `${offscreen} off screen`);
    const free = await freeCanvas(p);
    check(`${label} ${path}: the canvas gets at least half the screen`, free >= 0.5, `${Math.round(free * 100)}%`);
    const hud = p.locator('.hud');
    const clipped = await hud.evaluate((e) => e.scrollWidth > e.clientWidth + 2);
    check(`${label} ${path}: the stats bar fits`, !clipped);
    const small = await p.evaluate(() =>
      [...document.querySelectorAll('.top-row button, .top-row a, .top-row select, .canvas-tools button, .react-flow__controls-button, .palette-toggle')]
        .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.width < 32 || b.height < 32); })
        .map((e) => `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 14)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`),
    );
    check(`${label} ${path}: buttons are big enough to tap`, small.length === 0, small.slice(0, 5).join(' | '));
  }

  // the parts panel opens as a bottom sheet and closes again
  await p.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
  await p.locator('.react-flow__node').first().waitFor();
  await p.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
  const lib = p.locator('.library');
  check(`${label}: the parts panel starts closed`, !(await lib.isVisible()));
  await p.locator('.palette-toggle').tap();
  await p.waitForTimeout(400);
  const sheet = await lib.boundingBox();
  const vp = p.viewportSize()!;
  check(`${label}: the parts panel opens as a bottom sheet`, !!sheet && sheet.width >= vp.width - 2 * 12 - 1 && Math.abs(sheet.y + sheet.height - vp.height) <= 14 && sheet.height <= vp.height * 0.62, JSON.stringify(sheet));
  await p.getByRole('button', { name: /hide palette/i }).first().tap();
  await p.waitForTimeout(300);
  check(`${label}: and closes`, !(await lib.isVisible()));

  // one finger pans the canvas
  const before = await p.evaluate(() => (window as unknown as W).__aisdRf.getViewport());
  const cdp = await ctx.newCDPSession(p);
  const sx = vp.width / 2, sy = vp.height * 0.72;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx - 8 * i, y: sy - 5 * i }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(300);
  const after = await p.evaluate(() => (window as unknown as W).__aisdRf.getViewport());
  check(`${label}: one finger pans the canvas`, Math.abs(after.x - before.x) > 40 && Math.abs(after.y - before.y) > 20, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);

  // stage brief is a bottom sheet that can fold away
  await p.goto(`${BASE}/stage/retrieval`, { waitUntil: 'networkidle' });
  await p.locator('.react-flow__node').first().waitFor();
  const sp = await p.locator('.stage-panel').boundingBox();
  check(`${label}: the stage brief sits at the bottom`, !!sp && Math.abs(sp.y + sp.height - vp.height) <= 14, JSON.stringify(sp));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} MOBILE CHECK(S) FAILED` : '\nALL MOBILE CHECKS PASS');
process.exit(failed ? 1 : 0);
