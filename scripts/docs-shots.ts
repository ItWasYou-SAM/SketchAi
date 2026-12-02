// Screenshots for the README: every page, light paper theme, brand mark blurred.
//   npm run dev (port 5317)   then   npx tsx scripts/docs-shots.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:5317';
const OUT = join(process.cwd(), 'docs');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true, args: ['--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5 });
  await page.addInitScript({ content: `addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.brand b, .brand .logo { filter: blur(8px) !important; }'; document.head.appendChild(s); });` });
  const shot = async (path: string, file: string, prep?: () => Promise<void>, wait = 4000) => {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await sleep(wait);
    if (prep) await prep();
    await page.screenshot({ path: join(OUT, file), type: 'jpeg', quality: 88 });
    console.log('✓', file);
  };
  await shot('/', 'path.jpg');
  await shot('/stage/retrieval', 'stage.jpg', undefined, 6000);
  await shot('/sandbox', 'sandbox.jpg', async () => {
    await page.evaluate(() => {
      const s = (window as unknown as { __aisd: { useStore: { getState: () => { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void } } } }).__aisd.useStore.getState();
      s.loadTemplate('rag');
      s.setTourStep(null);
    });
    await sleep(6000);
  });
  await shot('/sandbox', 'report.jpg', async () => {
    await page.evaluate(() => {
      const s = (window as unknown as { __aisd: { useStore: { getState: () => { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void; runReport: (o: boolean) => void } } } }).__aisd.useStore.getState();
      s.loadTemplate('selfhost');
      s.setTourStep(null);
      s.runReport(true);
    });
    await sleep(5000);
  });
  await shot('/library', 'catalog.jpg');
  await shot('/lab', 'lab.jpg', async () => {
    await page.getByRole('button', { name: /Train variants/ }).click();
    await sleep(7000);
    await page.locator('h2', { hasText: 'Live experiment' }).scrollIntoViewIfNeeded();
  });
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
