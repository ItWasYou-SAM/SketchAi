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

/** Share of the canvas card not covered by anything drawn over it. */
const freeCanvas = (p: Page) =>
  p.evaluate(() => {
    const c = document.querySelector('.canvas-card')!.getBoundingClientRect();
    const step = 10;
    const covers = [...document.querySelectorAll('.crumb, .library, .control-pill, .stepper, .hints, .align-bar')]
      .filter((e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden'; })
      .map((e) => e.getBoundingClientRect());
    let free = 0, all = 0;
    for (let x = c.left + step / 2; x < c.right; x += step)
      for (let y = c.top + step / 2; y < c.bottom; y += step) {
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

  for (const path of ['/templates', '/learn', '/lab', '/library', '/sandbox', '/stage/retrieval']) {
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
    const offscreen = await p.evaluate(() => { const c = document.querySelector('.canvas-card')!.getBoundingClientRect(); return [...document.querySelectorAll('.react-flow__node-component')].filter((e) => { const b = e.getBoundingClientRect(); return b.left < c.left - 2 || b.right > c.right + 2 || b.top < c.top || b.bottom > c.bottom; }).length; });
    check(`${label} ${path}: every part is inside the canvas when the page opens`, offscreen === 0, `${offscreen} off screen`);
    const free = await freeCanvas(p);
    const card = (await p.locator('.canvas-card').boundingBox())!;
    check(`${label} ${path}: the canvas card takes most of the first screen`, card.height >= p.viewportSize()!.height * 0.55, String(card.height));
    check(`${label} ${path}: at least half the canvas is clear`, free >= 0.5, `${Math.round(free * 100)}%`);
    const hud = p.locator('.livebar');
    const clipped = await hud.evaluate((e) => e.scrollWidth > e.clientWidth + 2);
    check(`${label} ${path}: the stats bar fits`, !clipped);
    const small = await p.evaluate(() =>
      [...document.querySelectorAll('.appbar button, .appbar a, .crumb button, .crumb select, .control-pill button, .step, .step-next')]
        .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.width < 32 || b.height < 32); })
        .map((e) => `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 14)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`),
    );
    check(`${label} ${path}: buttons are big enough to tap`, small.length === 0, small.slice(0, 5).join(' | '));
  }

  // the parts drawer opens across the canvas and closes again
  await p.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
  await p.locator('.react-flow__node').first().waitFor();
  await p.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
  const lib = p.locator('.library');
  check(`${label}: the parts panel starts closed`, !(await lib.isVisible()));
  await p.getByRole('button', { name: 'Show parts' }).tap();
  await p.waitForTimeout(400);
  const sheet = await lib.boundingBox();
  const cc = (await p.locator('.canvas-card').boundingBox())!;
  check(`${label}: the parts drawer opens across the canvas`, !!sheet && sheet.width >= cc.width - 2 * 12 - 1 && sheet.y >= cc.y && sheet.y + sheet.height <= cc.y + cc.height + 1, JSON.stringify(sheet));
  await p.getByRole('button', { name: 'Hide parts' }).tap();
  await p.waitForTimeout(300);
  check(`${label}: and closes`, !(await lib.isVisible()));

  // one finger pans the canvas
  const before = await p.evaluate(() => (window as unknown as W).__aisdRf.getViewport());
  const cdp = await ctx.newCDPSession(p);
  const sx = cc.x + cc.width / 2, sy = cc.y + cc.height * 0.6;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx - 8 * i, y: sy - 5 * i }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(300);
  const after = await p.evaluate(() => (window as unknown as W).__aisdRf.getViewport());
  check(`${label}: one finger pans the canvas`, Math.abs(after.x - before.x) > 40 && Math.abs(after.y - before.y) > 20, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);

  // stage brief is a bottom sheet that can fold away
  await p.goto(`${BASE}/stage/retrieval`, { waitUntil: 'networkidle' });
  await p.locator('.react-flow__node').first().waitFor();
  check(`${label}: the stage brief starts folded into the bottom bar`, !(await p.locator('.guide-drawer').isVisible()));
  await p.getByRole('button', { name: 'Show the guide' }).tap();
  await p.waitForTimeout(300);
  const sp = await p.locator('.guide-drawer').boundingBox();
  const cc2 = (await p.locator('.canvas-card').boundingBox())!;
  check(`${label}: and opens inside the canvas when asked`, !!sp && sp.y >= cc2.y && sp.y + sp.height <= cc2.y + cc2.height + 1 && (await p.locator('.guide-drawer .stage-panel').isVisible()), JSON.stringify(sp));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} MOBILE CHECK(S) FAILED` : '\nALL MOBILE CHECKS PASS');
process.exit(failed ? 1 : 0);
