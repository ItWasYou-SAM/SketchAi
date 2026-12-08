// Captures the promo film's footage from the running app: sharp stills of every page and live clips
// (screencast frames with timestamps). The project's name is blurred in every shot.
//   npx next dev   then   AISD_URL=http://localhost:3000 OUT=<dir> npx tsx scripts/promo/capture.ts [only-shot-names…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type CDPSession, type Page } from 'playwright-core';
import { SHOWCASE } from './designs';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const OUT = process.env.OUT ?? '.video-build/promo';
const ONLY = new Set(process.argv.slice(2));
const want = (name: string) => !ONLY.size || ONLY.has(name);
mkdirSync(`${OUT}/stills`, { recursive: true });
mkdirSync(`${OUT}/clips`, { recursive: true });

// the name is blurred; Next's dev badge and the canvas hints are hidden
const FILM_CSS = `
  .brand b { filter: blur(9px); opacity: .85; }
  nextjs-portal, [data-nextjs-toast], #__next-build-watcher { display: none !important; }
  .hints { display: none !important; }
  * { caret-color: transparent; }
`;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable', args: ['--force-color-profile=srgb', '--font-render-hinting=none'] });
const errors: string[] = [];

async function newPage(dpr: number) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: dpr, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(`window.__name = (f) => f;
    document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(FILM_CSS)}; document.head.appendChild(s); });`);
  return page;
}
const store = (p: Page, fn: string, ...args: unknown[]) => p.evaluate(({ fn, args }) => (window as unknown as { __aisd: { useStore: { getState: () => Record<string, (...a: unknown[]) => unknown> } } }).__aisd.useStore.getState()[fn](...args), { fn, args });
const rf = (p: Page, fn: string, ...args: unknown[]) => p.evaluate(({ fn, args }) => (window as unknown as { __aisdRf: Record<string, (...a: unknown[]) => unknown> }).__aisdRf[fn](...args), { fn, args });
const ready = async (p: Page) => {
  await p.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(600);
};
async function openDesign(p: Page, i: number, speed = 10) {
  await store(p, 'loadDesign', SHOWCASE[i].design, SHOWCASE[i].name);
  await store(p, 'setPaletteOpen', false);
  await store(p, 'setSpeed', speed);
  await p.waitForTimeout(400);
}

/** Records the page while `act` runs: JPEG frames as Chrome paints them, with their times. */
async function clip(p: Page, name: string, act: () => Promise<void>) {
  if (!want(name)) return;
  const dir = `${OUT}/clips/${name}`;
  mkdirSync(dir, { recursive: true });
  const cdp: CDPSession = await p.context().newCDPSession(p);
  const frames: { t: number; file: string }[] = [];
  let t0 = 0;
  cdp.on('Page.screencastFrame', async (f) => {
    const t = f.metadata.timestamp ?? Date.now() / 1000;
    if (!t0) t0 = t;
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    frames.push({ t: t - t0, file });
    writeFileSync(`${dir}/${file}`, Buffer.from(f.data, 'base64'));
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await act();
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  writeFileSync(`${dir}/frames.json`, JSON.stringify({ duration: frames.at(-1)?.t ?? 0, frames }));
  console.log(`clip ${name}: ${frames.length} frames, ${(frames.at(-1)?.t ?? 0).toFixed(1)}s`);
}
async function still(p: Page, name: string, opts: { full?: boolean } = {}) {
  if (!want(name)) return;
  await p.screenshot({ path: `${OUT}/stills/${name}.png`, fullPage: !!opts.full });
  console.log(`still ${name}`);
}
/** Glides the camera between two viewports over `ms`, frame by frame. */
async function glide(p: Page, from: { x: number; y: number; zoom: number }, to: { x: number; y: number; zoom: number }, ms: number) {
  await p.evaluate(
    async ({ from, to, ms }) => {
      const rfi = (window as unknown as { __aisdRf: { setViewport: (v: object) => void } }).__aisdRf;
      const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const tick = () => {
          const k = Math.min(1, (performance.now() - t0) / ms), e = ease(k);
          rfi.setViewport({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, zoom: from.zoom + (to.zoom - from.zoom) * e });
          if (k < 1) requestAnimationFrame(tick);
          else done();
        };
        tick();
      });
    },
    { from, to, ms },
  );
}
/** Viewport that puts flow point (fx, fy) at the canvas centre at `zoom`. */
async function centreOn(p: Page, fx: number, fy: number, zoom: number) {
  const r = (await p.locator('.react-flow').boundingBox())!;
  return { x: r.width / 2 - fx * zoom, y: r.height / 2 - fy * zoom, zoom };
}

// ------------------------------------------------------------------ live clips (1x, as painted)
{
  const p = await newPage(1);
  await p.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
  await ready(p);

  // the three big designs: warm up at speed so numbers are live, then a slow camera move
  for (const [i, name] of ['harness', 'rag', 'crew'].entries()) {
    if (!want(`design-${name}`) && !want(`wide-${name}`)) continue;
    await openDesign(p, i);
    await rf(p, 'fitView', { padding: 0.05 });
    await p.waitForTimeout(7000);
    await store(p, 'setSpeed', 2);
    await p.waitForTimeout(800);
    await still(p, `wide-${name}`);
    const cols = Math.max(...SHOWCASE[i].design.nodes.map((n) => n.x)) / 360;
    const a = await centreOn(p, 1.3 * 360, 60, 0.92), b = await centreOn(p, (cols - 2.2) * 360, 60, 0.92);
    await clip(p, `design-${name}`, async () => {
      await glide(p, a, a, 10);
      await p.waitForTimeout(300);
      await glide(p, a, b, 7000);
      await p.waitForTimeout(400);
    });
  }

  // where it breaks: push load on a self-hosted model until it saturates
  await clip(p, 'breaks', async () => {
    await store(p, 'loadTemplate', 'selfhost');
    await store(p, 'setPaletteOpen', false);
    await store(p, 'setSpeed', 4);
    await p.waitForTimeout(500);
    await rf(p, 'fitView', { padding: 0.25, maxZoom: 1.25 });
    await p.waitForTimeout(1200);
    for (const r of [25, 35, 45, 55, 70, 85]) {
      await store(p, 'setLoad', r);
      await p.waitForTimeout(650);
    }
    await p.waitForTimeout(1200);
  });

  // Ctrl+K: find a part, read it, add it
  await clip(p, 'search', async () => {
    await openDesign(p, 1, 2);
    await rf(p, 'fitView', { padding: 0.05 });
    await p.waitForTimeout(900);
    await p.keyboard.press('Control+k');
    await p.waitForTimeout(700);
    for (const ch of 'guardrail') {
      await p.keyboard.type(ch);
      await p.waitForTimeout(90);
    }
    await p.waitForTimeout(700);
    await p.keyboard.press('ArrowDown');
    await p.waitForTimeout(500);
    await p.keyboard.press('ArrowUp');
    await p.waitForTimeout(600);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(1600);
  });

  // share: the menu, then copy a link
  await clip(p, 'share', async () => {
    await openDesign(p, 2, 2);
    await rf(p, 'fitView', { padding: 0.05 });
    await p.waitForTimeout(800);
    await p.getByRole('button', { name: 'Share' }).click();
    await p.waitForTimeout(1100);
    await p.getByRole('menuitem', { name: /Copy share link/ }).hover();
    await p.waitForTimeout(400);
    await p.getByRole('menuitem', { name: /Copy share link/ }).click();
    await p.waitForTimeout(1500);
    await p.keyboard.press('Escape');
  });

  // the full report on the RAG design
  if (want('report')) {
    await openDesign(p, 1, 10);
    await p.waitForTimeout(5000);
    await p.getByRole('button', { name: /Full report/ }).click();
    await p.waitForTimeout(6000);
    await still(p, 'report');
    await p.keyboard.press('Escape');
  }
  await p.context().close();
}

// ------------------------------------------------------------------ every page (sharp stills)
{
  const p = await newPage(2);
  const pages: [string, string, (() => Promise<void>)?][] = [
    ['page-templates', '/'],
    ['page-learn', '/learn'],
    ['page-stage', '/stage/retrieval', async () => { await ready(p); await p.waitForTimeout(2500); }],
    ['page-lab', '/lab'],
    ['page-library', '/library'],
  ];
  for (const [name, path, after] of pages) {
    if (!want(name)) continue;
    await p.goto(BASE + path, { waitUntil: 'networkidle' });
    await p.waitForTimeout(1200);
    if (after) await after();
    await still(p, name);
  }
  // Model Lab's other tabs
  if (want('page-lab-tabs')) {
    await p.goto(`${BASE}/lab`, { waitUntil: 'networkidle' });
    const tabs = p.getByRole('tab');
    const n = await tabs.count();
    for (let i = 1; i < Math.min(n, 4); i++) {
      await tabs.nth(i).click();
      await p.waitForTimeout(1500);
      await still(p, `page-lab-${i}`);
    }
  }
  // the template editor: make a template, then edit it
  if (want('page-editor')) {
    await p.goto(`${BASE}/templates`, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: /new template/i }).first().click();
    await p.waitForTimeout(500);
    await p.locator('dialog input, [role=dialog] input').first().fill('Support copilot');
    await p.keyboard.press('Enter');
    await p.waitForURL(/\/templates\//, { timeout: 20000 });
    await ready(p);
    await p.waitForTimeout(1500);
    await still(p, 'page-editor');
  }
  await p.context().close();
}

await browser.close();
console.log(errors.length ? `page errors:\n${errors.slice(0, 5).join('\n')}` : 'no page errors');
