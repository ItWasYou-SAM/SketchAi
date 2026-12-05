// Builds the link preview card (src/app/opengraph-image.png, twitter-image.png): the logo, name and tagline
// beside a live screenshot of the sandbox. Needs the dev server.
//   AISD_URL=http://localhost:3000 npx tsx scripts/og-image.ts
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript('window.__name = (f) => f');

// 1. a live design, framed on the canvas
await page.goto(`${BASE}/sandbox`);
await page.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
await page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { setPaletteOpen: (v: boolean) => void; setLoad: (r: number) => void } } } }).__aisd.useStore.getState().setPaletteOpen(false));
await page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { setLoad: (r: number) => void } } } }).__aisd.useStore.getState().setLoad(60));
await page.waitForTimeout(800);
await page.waitForTimeout(3000); // the canvas frames itself first; then traffic builds up so numbers and dots are live
await page.addStyleTag({ content: '.react-flow__node-note { display: none !important; }' });
await page.evaluate(() => (window as unknown as { __aisdRf: { setViewport: (v: object) => void } }).__aisdRf.setViewport({ x: 120, y: 320, zoom: 0.78 }));
await page.waitForTimeout(1500);
const nodes = await page.locator('.react-flow__node-component').evaluateAll((els) => {
  const r = els.map((e) => e.getBoundingClientRect());
  return { x: Math.min(...r.map((b) => b.left)), y: Math.min(...r.map((b) => b.top)), r: Math.max(...r.map((b) => b.right)), b: Math.max(...r.map((b) => b.bottom)) };
});
const shot = await page.screenshot({ clip: { x: Math.max(0, nodes.x - 40), y: nodes.y - 46, width: nodes.r - nodes.x + 80, height: nodes.b - nodes.y + 76 } });

// 2. the card, drawn with the site's own fonts
const mark = readFileSync('public/brand/akriti-mark.png').toString('base64');
await page.setViewportSize({ width: 1200, height: 630 });
await page.evaluate(({ shot, mark }) => {
  document.body.innerHTML = `
  <div style="position:fixed;inset:0;background:#fdfbf7;background-image:linear-gradient(rgba(60,50,30,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(60,50,30,.07) 1px,transparent 1px);background-size:24px 24px;font-family:var(--font-body),sans-serif;color:#2d2d2d;overflow:hidden">
    <div style="position:absolute;left:64px;top:56px;display:flex;align-items:center;gap:18px">
      <img src="data:image/png;base64,${mark}" style="width:76px;height:76px;border-radius:50%;border:2px solid #2d2d2d;background:#fff">
      <span style="font-family:var(--font-heading),cursive;font-weight:700;font-size:60px">Akriti</span>
    </div>
    <div style="position:absolute;left:64px;top:170px;width:1072px;font-family:var(--font-heading),cursive;font-weight:700;font-size:46px;line-height:1.15">Design AI systems from real parts.<br>Push live traffic through them.</div>
    <div style="position:absolute;left:64px;top:296px;font-size:26px;color:#57534e">Watch exactly where they break — free, in your browser.</div>
    <div style="position:absolute;left:64px;right:64px;bottom:40px;height:230px;border:2.5px solid #2d2d2d;border-radius:14px;box-shadow:5px 5px 0 #2d2d2d;background:#fff url(data:image/png;base64,${shot}) center/contain no-repeat"></div>
  </div>`;
}, { shot: shot.toString('base64'), mark });
await page.waitForTimeout(500);
const card = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();
// shrink: the 2x render is downsampled into a 1200×630 PNG
const sharp = await import('node:child_process');
writeFileSync('src/app/opengraph-image.png', card);
sharp.execSync(`python3 -c "from PIL import Image; im=Image.open('src/app/opengraph-image.png').convert('RGB').resize((1200,630), Image.LANCZOS); im.save('src/app/opengraph-image.png', optimize=True)"`);
copyFileSync('src/app/opengraph-image.png', 'src/app/twitter-image.png');
writeFileSync('src/app/opengraph-image.alt.txt', 'Akriti: an AI system design wired from real parts, with live traffic flowing between them');
copyFileSync('src/app/opengraph-image.alt.txt', 'src/app/twitter-image.alt.txt');
console.log('wrote src/app/opengraph-image.png and twitter-image.png');
