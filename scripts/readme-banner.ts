// The README banner: a fresh Sandbox screenshot composed with the project mark into assets/readme/hero.png.
// Needs the dev server.   AISD_URL=http://localhost:3000 node_modules/.bin/tsx scripts/readme-banner.ts
//   1. captures the Production RAG starter under load → assets/readme/source/sandbox.png
//   2. renders assets/readme/source/hero.html (1200×420 at 2×) → assets/readme/hero.png
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

type Store = { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void; setLoad: (r: number) => void; setPaletteOpen: (v: boolean) => void; select?: (id: string | null) => void };
type RfNode = { position: { x: number; y: number }; measured?: { width?: number; height?: number } };
type Win = { __aisd: { useStore: { getState: () => Store } }; __aisdRf: { getNodes: () => RfNode[]; setViewport: (v: object) => void } };

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const SRC = 'assets/readme/source';
mkdirSync(SRC, { recursive: true });
copyFileSync('public/brand/sketch-ai-mark.png', `${SRC}/mark.png`);

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable' });
const errs: string[] = [];

// 1 · the app, mid-run
{
  const page = await (await browser.newContext({ viewport: { width: 1120, height: 700 }, deviceScaleFactor: 3 })).newPage();
  await page.addInitScript('window.__name = (f) => f');
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const s = (window as unknown as Win).__aisd.useStore.getState();
    s.loadTemplate('rag');
    s.setTourStep(null);
    s.setLoad(40);
    s.setPaletteOpen(false);
  });
  await page.addStyleTag({ content: '.react-flow__node-note, .hints, .stepper, .guide-drawer { display: none !important; }' });
  await page.waitForTimeout(12000); // queues build and the bottleneck shows
  // frame the design into what the banner shows (the window's top-left ~1000×510 px); fit the height and let it run off the right
  await page.evaluate(() => {
    const rf = (window as unknown as Win).__aisdRf;
    const box = document.querySelector('.react-flow')!.getBoundingClientRect();
    const ns = rf.getNodes();
    const x0 = Math.min(...ns.map((n) => n.position.x)), y0 = Math.min(...ns.map((n) => n.position.y));
    const x1 = Math.max(...ns.map((n) => n.position.x + (n.measured?.width ?? 248)));
    const y1 = Math.max(...ns.map((n) => n.position.y + (n.measured?.height ?? 150)));
    const area = { left: 24, top: 205 - box.top, height: 290 }; // page px → flow px
    const zoom = Math.min(0.9, area.height / (y1 - y0));
    rf.setViewport({ x: area.left - x0 * zoom, y: area.top + (area.height - (y1 - y0) * zoom) / 2 - y0 * zoom, zoom });
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SRC}/sandbox.png` });
}

// 2 · the banner
{
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 420 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`file://${resolve(SRC, 'hero.html')}`, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'assets/readme/hero.png', omitBackground: true });
}
console.log('✓ assets/readme/hero.png', errs.length ? errs : '');
await browser.close();
