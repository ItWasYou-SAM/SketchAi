// Layout audit: at common widths, nothing on the main pages is clipped, overlapping or scrolling sideways.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/layout-audit.ts
import { chromium } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const WIDTHS: [number, number][] = [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844]];
const PAGES = ['/sandbox', '/templates', '/learn', '/lab', '/library', '/stage/retrieval'];
let problems = 0;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
for (const [w, h] of WIDTHS) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  await page.addInitScript('window.__name = (f) => f');
  for (const path of PAGES) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => {
      const vis = (e: Element) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
      const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')}`;
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page scrolls sideways by ${document.documentElement.scrollWidth - innerWidth}px`);
      // things that must show all their content
      for (const e of document.querySelectorAll('.hud, .right-actions, .brandbox, .statusbar, button, a.btn')) if (vis(e) && e.scrollWidth > e.clientWidth + 2) out.push(`clipped: ${name(e)} “${(e.textContent ?? '').trim().slice(0, 30)}”`);
      // floating panels must not sit on each other
      const floats = [...document.querySelectorAll('.top-row > *, .library, .palette-toggle, .inspector, .tour, .stage-panel, .variant-bar, .vb, .hints, .statusbar, .react-flow__controls')].filter(vis);
      for (let i = 0; i < floats.length; i++)
        for (let j = i + 1; j < floats.length; j++) {
          if (floats[i].contains(floats[j]) || floats[j].contains(floats[i])) continue;
          const a = floats[i].getBoundingClientRect(), b = floats[j].getBoundingClientRect();
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) out.push(`overlap: ${name(floats[i])} × ${name(floats[j])} (${Math.round(ox)}×${Math.round(oy)})`);
        }
      // panels must stay on screen
      for (const e of floats) { const b = e.getBoundingClientRect(); if (b.right > innerWidth + 1 || b.left < -1) out.push(`off screen: ${name(e)}`); }
      return [...new Set(out)].slice(0, 6);
    });
    if (r.length) { problems += r.length; console.log(`✗ ${w}px ${path}\n    ${r.join('\n    ')}`); } else console.log(`✓ ${w}px ${path}`);
  }
  await page.context().close();
}
await browser.close();
console.log(problems ? `\n${problems} LAYOUT PROBLEM(S)` : '\nLAYOUT CLEAN');
process.exit(problems ? 1 : 0);
