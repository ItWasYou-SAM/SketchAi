// Screenshots of the agentic harness design in the sandbox (needs the dev server and media/agentic-harness.url.txt).
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
type Win = { __aisd: { useStore: { getState: () => { setPaletteOpen: (v: boolean) => void } } }; __aisdRf: { fitView: (o: object) => void; setViewport: (v: object) => void } };
const url = readFileSync('media/agentic-harness.url.txt', 'utf8').trim();
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const page = await (await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 })).newPage(); // 3840×2160 (4K UHD)
await page.addInitScript('window.__name = (f) => f');
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(url, { waitUntil: 'networkidle' });
// BRANDLESS=1: hide the product name and logo (for teaser posts that don't reveal it)
const brandless = process.env.BRANDLESS === '1';
if (brandless) await page.addStyleTag({ content: '.brand { visibility: hidden !important; }' });
await page.waitForTimeout(3000);
await page.evaluate(() => { try { (window as unknown as Win).__aisd.useStore.getState().setPaletteOpen(false); } catch {} });
await page.waitForTimeout(15000);
await page.evaluate(() => (window as unknown as Win).__aisdRf.fitView({ padding: 0.03 }));
await page.waitForTimeout(1500);
await page.screenshot({ path: brandless ? 'media/agentic-harness-4k-unbranded.png' : 'media/agentic-harness-4k.png' });
// close-up of the first row
await page.evaluate(() => (window as unknown as Win).__aisdRf.setViewport({ x: 40, y: 140, zoom: 0.62 }));
await page.waitForTimeout(1200);
await page.screenshot({ path: brandless ? 'media/agentic-harness-detail-4k-unbranded.png' : 'media/agentic-harness-detail-4k.png' });
console.log('nodes on canvas:', await page.locator('.react-flow__node').count(), 'edges:', await page.locator('.react-flow__edge').count(), 'errors:', errs);
await browser.close();
