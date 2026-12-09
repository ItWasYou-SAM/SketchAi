// One screenshot per RAG architecture starter (Naive … Agentic RAG), sized for X (16:9): media/rag8/*.png
// Needs the dev server.   AISD_URL=http://localhost:3000 node_modules/.bin/tsx scripts/rag8-shots.ts
// 8K (7680×4320): RES=8k node_modules/.bin/tsx scripts/rag8-shots.ts → media/rag8/8k/*.png
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { RAG_ARCHITECTURES } from '../src/engine/ragArchitectures';

type Store = { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void; setPaletteOpen: (v: boolean) => void };
type RfNode = { id: string; position: { x: number; y: number }; measured?: { width?: number; height?: number } };
type Win = { __aisd: { useStore: { getState: () => Store } }; __aisdRf: { fitView: (o: object) => void; getNodes: () => RfNode[]; setNodes: (f: (ns: RfNode[]) => RfNode[]) => void; setViewport: (v: object) => void } };

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const EIGHT_K = process.env.RES === '8k';
const OUT = EIGHT_K ? 'media/rag8/8k' : 'media/rag8';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: EIGHT_K ? 4.8 : 2 })).newPage(); // 7680×4320 (8K UHD) or 3200×1800
await page.addInitScript('window.__name = (f) => f');
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(BASE + '/sandbox', { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

for (const [i, t] of RAG_ARCHITECTURES.entries()) {
  await page.evaluate((id) => {
    const s = (window as unknown as Win).__aisd.useStore.getState();
    s.loadTemplate(id);
    s.setTourStep(null);
    s.setPaletteOpen(false);
  }, t.id);
  await page.addStyleTag({ content: '.hints, .stepper, .guide-drawer { display: none !important; }' });
  // long pipelines: wrap onto two rows so the parts stay readable in a 16:9 image (screenshot only)
  const order = t.nodes.map((n) => n.id);
  if (order.length > 6) {
    await page.evaluate((ids) => {
      const rf = (window as unknown as Win).__aisdRf;
      const perRow = Math.ceil(ids.length / 2);
      rf.setNodes((ns) => ns.map((n) => {
        const i = ids.indexOf(n.id);
        if (i < 0) return { ...n, position: { x: 0, y: 470 } }; // the note goes under both rows
        return { ...n, position: { x: (i % perRow) * 360 + (i >= perRow ? 180 : 0), y: i >= perRow ? 250 : 0 } };
      }));
    }, order);
  }
  await page.waitForTimeout(t.id === 'rag8-agentic' ? 25000 : 10000); // let the simulation fill the live numbers
  // frame the design ourselves: clear of the breadcrumb (top) and the canvas toolbar (bottom)
  await page.evaluate(() => {
    const rf = (window as unknown as Win).__aisdRf;
    const box = document.querySelector('.react-flow')!.getBoundingClientRect();
    const ns = rf.getNodes();
    const x0 = Math.min(...ns.map((n) => n.position.x)), y0 = Math.min(...ns.map((n) => n.position.y));
    const x1 = Math.max(...ns.map((n) => n.position.x + (n.measured?.width ?? 248)));
    const y1 = Math.max(...ns.map((n) => n.position.y + (n.measured?.height ?? 150)));
    const top = 100, bottom = 90, side = 30;
    const zoom = Math.min((box.width - 2 * side) / (x1 - x0), (box.height - top - bottom) / (y1 - y0), 1.6);
    const x = side + (box.width - 2 * side - (x1 - x0) * zoom) / 2 - x0 * zoom;
    const y = top + (box.height - top - bottom - (y1 - y0) * zoom) / 2 - y0 * zoom;
    rf.setViewport({ x, y, zoom });
  });
  await page.waitForTimeout(1200);
  const file = `${OUT}/${i + 1}-${t.id.replace('rag8-', '')}-rag.png`;
  await page.screenshot({ path: file });
  console.log('✓', file);
}
console.log('errors:', errs);
await browser.close();
