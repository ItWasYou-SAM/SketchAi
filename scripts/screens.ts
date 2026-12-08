// Full-window screenshots of the app's main screens, for mockups and the link preview: media/screens/*.png (2x).
// Needs the dev server.
//   AISD_URL=http://localhost:3000 npx tsx scripts/screens.ts
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';

type Store = { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void; setLoad: (r: number) => void; setPaletteOpen: (v: boolean) => void };
type Win = { __aisd: { useStore: { getState: () => Store } }; __aisdRf: { fitView: (o: object) => void } };

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const OUT = 'media/screens';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })).newPage();
await page.addInitScript('window.__name = (f) => f');

async function shot(path: string, file: string, prep?: (p: Page) => Promise<void>, wait = 2500) {
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(wait);
  if (prep) await prep(page);
  await page.screenshot({ path: `${OUT}/${file}` });
  console.log('✓', file);
}

// the sandbox: production RAG design under load, bottleneck showing
await shot('/sandbox', 'sandbox.png', async (p) => {
  await p.evaluate(() => {
    const s = (window as unknown as Win).__aisd.useStore.getState();
    s.loadTemplate('rag');
    s.setTourStep(null);
    s.setLoad(160);
    s.setPaletteOpen(false); // closed, so the whole design shows
  });
  await p.waitForTimeout(2500);
  await p.addStyleTag({ content: '.react-flow__node-note { display: none !important; }' });
  await p.waitForTimeout(5000); // the canvas settles its own framing and queues build up first
  await p.evaluate(() => (window as unknown as Win).__aisdRf.fitView({ padding: 0.06 }));
  await p.waitForTimeout(1500);
});
await shot('/learn', 'learn.png');
await shot('/library', 'library.png');
await shot('/lab', 'lab.png', async (p) => {
  await p.getByRole('button', { name: /Train variants/ }).click().catch(() => {});
  await p.waitForTimeout(7000);
});
await browser.close();
