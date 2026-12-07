// Builds the cinematic link preview card (src/app/opengraph-image.png, twitter-image.png): the full app window running the
// 10-part production RAG design under load, shown large and flat on a dark stage, with a sharp close-up of the bottleneck.
// Needs the dev server.
//   AISD_URL=http://localhost:3000 npx tsx scripts/og-cinematic.ts
// Pass --out <file> to write somewhere else without touching src/app.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright-core';

type Store = { loadTemplate: (id: string) => void; setTourStep: (n: number | null) => void; setLoad: (r: number) => void; setPaletteOpen: (v: boolean) => void };
type Rf = { fitView: (o: object) => void; getViewport: () => { x: number; y: number; zoom: number }; setViewport: (v: object) => void };
type Win = { __aisd: { useStore: { getState: () => Store } }; __aisdRf: Rf };

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? process.argv[outArg + 1] : 'src/app/opengraph-image.png';
const VW = 1360;
const VH = 850;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript('window.__name = (f) => f');

// 1. the whole app window, running the production RAG design hard enough that one part becomes the bottleneck
await page.goto(`${BASE}/sandbox`);
await page.locator('.react-flow__node').first().waitFor({ timeout: 60000 });
await page.evaluate(() => {
  const s = (window as unknown as Win).__aisd.useStore.getState();
  s.loadTemplate('rag');
  s.setTourStep(null);
  s.setLoad(160);
  s.setPaletteOpen(false);
});
await page.waitForTimeout(2500);
await page.addStyleTag({ content: '.react-flow__node-note { display: none !important; }' });
// fit the design, then lift it so it sits in the upper part of the canvas (the card crops the bottom of the window)
await page.evaluate(() => (window as unknown as Win).__aisdRf.fitView({ padding: 0.04 }));
await page.waitForTimeout(5000); // the canvas settles its framing and queues build up so the bottleneck shows
// shrink the design into the left two-thirds of the canvas, near the top, leaving the right for the close-up
await page.evaluate(() => {
  const rf = (window as unknown as Win).__aisdRf;
  const v = rf.getViewport();
  const rs = [...document.querySelectorAll('.react-flow__node-component')].map((e) => e.getBoundingClientRect());
  const L = Math.min(...rs.map((r) => r.left)), T = Math.min(...rs.map((r) => r.top));
  const k = 0.6, left = 24, top = 262;
  rf.setViewport({ zoom: v.zoom * k, x: left - (L - v.x) * k, y: top - (T - v.y) * k });
});
await page.waitForTimeout(1200);
const hot = await page.evaluate(() => {
  const els = [...document.querySelectorAll('.react-flow__node-component')];
  const el = els.find((e) => /bottleneck/i.test(e.textContent ?? '')) ?? els[Math.floor(els.length / 2)];
  const r = el.getBoundingClientRect();
  return { cx: (r.left + r.width / 2) / innerWidth, cy: (r.top + r.height / 2) / innerHeight, id: el.closest('.react-flow__node')?.getAttribute('data-id') ?? '', found: /bottleneck/i.test(el.textContent ?? '') };
});
console.log(hot.found ? 'bottleneck found' : 'no bottleneck flagged; featuring the middle part');
const shot = await page.screenshot();

// 2. a sharp close-up of that part, badge included
await page.evaluate((id) => (window as unknown as Win).__aisdRf.fitView({ nodes: [{ id }], padding: 0.5, minZoom: 1.3, maxZoom: 1.3 }), hot.id);
await page.waitForTimeout(900);
const clip = await page.evaluate((id) => {
  const n = document.querySelector(`.react-flow__node[data-id="${id}"]`)!;
  const rs = [n, ...n.querySelectorAll('*')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  const x = Math.min(...rs.map((r) => r.left)) - 14, y = Math.min(...rs.map((r) => r.top)) - 14;
  return { x, y, width: Math.max(...rs.map((r) => r.right)) + 14 - x, height: Math.max(...rs.map((r) => r.bottom)) + 14 - y };
}, hot.id);
const close = await page.screenshot({ clip });

// 3. the card
const mark = readFileSync('public/brand/sketch-ai-mark.png').toString('base64');
await page.setViewportSize({ width: 1200, height: 630 });
await page.evaluate(({ shot, close, closeAspect, mark, hot, VW, VH }) => {
  const SX = 60, SY = 158, SW = 1080, SH = Math.round((SW * VH) / VW); // the window, cropped by the card's bottom edge
  const hx = SX + hot.cx * SW, hy = SY + hot.cy * SH; // the bottleneck on the window
  const CW = 305, CH = Math.round(CW / closeAspect); // its close-up
  const cx = SX + SW - CW - 26, cy = SY + 132;
  document.body.innerHTML = `
  <div style="position:fixed;inset:0;overflow:hidden;background:#0d0b0a;font-family:var(--font-sans),Inter,sans-serif;color:#f6f3ee">
    <div style="position:absolute;inset:0;background:
      radial-gradient(55% 60% at 50% 70%, rgba(246,232,210,.13), transparent 70%),
      radial-gradient(22% 30% at ${(hx / 1200) * 100}% ${(hy / 630) * 100}%, rgba(226,88,50,.35), transparent 70%)"></div>

    <div style="position:absolute;left:60px;top:38px;display:flex;align-items:center;gap:12px">
      <img src="data:image/png;base64,${mark}" style="width:38px;height:38px;object-fit:contain">
      <span style="font-weight:650;font-size:22px;letter-spacing:-0.01em;color:rgba(246,243,238,.9)">Sketch-AI</span>
    </div>
    <div id="headline" style="position:absolute;left:60px;top:84px;font-weight:700;font-size:44px;line-height:1;letter-spacing:-0.025em;white-space:nowrap">
      Design AI systems <span style="color:#ff7a4d">from scratch</span>, while you learn.
    </div>

    <!-- the app window, flat and full size -->
    <div style="position:absolute;left:${SX}px;top:${SY}px;width:${SW}px;height:${SH}px;border-radius:14px;overflow:hidden;
                background:#f6f3ee url(data:image/png;base64,${shot}) top left/100% 100% no-repeat;
                box-shadow:0 0 0 1px rgba(255,240,220,.22),0 30px 80px -20px rgba(0,0,0,.9),0 0 120px -30px rgba(246,232,210,.25)"></div>
    <!-- the bottom fades into the stage -->
    <div style="position:absolute;left:0;right:0;bottom:0;height:48px;background:linear-gradient(to bottom, rgba(13,11,10,0), #0d0b0a)"></div>

    <!-- the bottleneck: ring on the window, leader line, sharp close-up -->
    <div style="position:absolute;left:${hx}px;top:${hy}px;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:#ff5a3c;box-shadow:0 0 0 5px rgba(255,90,60,.25),0 0 18px 4px rgba(255,90,60,.6)"></div>
    <svg style="position:absolute;inset:0" width="1200" height="630"><line x1="${hx}" y1="${hy}" x2="${cx}" y2="${cy + CH / 2}" stroke="#ff5a3c" stroke-width="1.5" stroke-dasharray="4 4" opacity=".9"/></svg>
    <div style="position:absolute;left:${cx}px;top:${cy}px;width:${CW}px;height:${CH}px;border-radius:12px;overflow:hidden;
                background:#f6f3ee url(data:image/png;base64,${close}) center/100% 100% no-repeat;
                box-shadow:0 0 0 2px #ff5a3c,0 0 40px 2px rgba(255,90,60,.45),0 24px 50px -10px rgba(0,0,0,.8)"></div>
  </div>`;
}, { shot: shot.toString('base64'), close: close.toString('base64'), closeAspect: clip.width / clip.height, mark, hot, VW, VH });
await page.evaluate(() => {
  const h = document.getElementById('headline')!;
  for (let f = 44; f > 30 && h.scrollWidth > 1080; f--) h.style.fontSize = `${f}px`;
});
await page.waitForTimeout(600);
const card = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();

// the 2x render is downsampled into a 1200×630 PNG
writeFileSync(OUT, card);
execSync(`python3 -c "from PIL import Image; im=Image.open('${OUT}').convert('RGB').resize((1200,630), Image.LANCZOS); im.save('${OUT}', optimize=True)"`);
if (outArg < 0) {
  copyFileSync(OUT, 'src/app/twitter-image.png');
  const alt = 'Sketch-AI: design AI systems from scratch while you learn — the full app running a 10-part production RAG design, with a close-up of its bottleneck';
  writeFileSync('src/app/opengraph-image.alt.txt', alt);
  writeFileSync('src/app/twitter-image.alt.txt', alt);
}
console.log(`wrote ${OUT}`);
