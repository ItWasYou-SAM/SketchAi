// One light theme: the same light page whatever the system prefers or was saved before, and readable text on every page.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/theme-e2e.ts
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const PAGES = ['/templates', '/sandbox', '/learn', '/lab', '/library', '/stage/retrieval'];
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const open = async (scheme: 'light' | 'dark') => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage();
  await page.addInitScript('window.__name = (f) => f');
  return page;
};

/** Visible elements that paint a light background, and text that reads poorly against what is behind it. */
const audit = (p: Page, dark: boolean) =>
  p.evaluate((dark) => {
    // any CSS colour (rgb, color(srgb …), oklch …) → [r, g, b, a] via a 1px canvas
    const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgb = (c: string) => {
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#000';
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const bgOf = (e: Element | null): number[] => {
      for (let n = e; n; n = n.parentElement) {
        const c = rgb(getComputedStyle(n).backgroundColor);
        if (c.length >= 3 && (c[3] ?? 1) > 0.5) return c.slice(0, 3);
      }
      return rgb(getComputedStyle(document.body).backgroundColor).slice(0, 3);
    };
    const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')}`;
    const vis = (e: Element) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 2 && b.height > 2 && b.bottom > 0 && b.top < innerHeight && s.visibility !== 'hidden' && Number(s.opacity) > 0.3; };
    const light: string[] = [];
    const poor: string[] = [];
    for (const e of document.querySelectorAll('body *')) {
      if (!vis(e) || e.closest('svg, img, .sec-swatch, .lnode-head, [data-allow-light]')) continue;
      const s = getComputedStyle(e);
      const c = rgb(s.backgroundColor);
      if (dark && c.length >= 3 && (c[3] ?? 1) > 0.5 && lum(c) > 0.5) light.push(`${name(e)} ${s.backgroundColor}`);
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim().length > 1);
      if (own) {
        const k = contrast(rgb(s.color).slice(0, 3), bgOf(e));
        if (k < 3) poor.push(`${name(e)} “${e.textContent!.trim().slice(0, 18)}” ${k.toFixed(1)}`);
      }
    }
    return { light: [...new Set(light)].slice(0, 8), poor: [...new Set(poor)].slice(0, 8), bodyLum: lum(rgb(getComputedStyle(document.body).backgroundColor)) };
  }, dark);

// ------------------------------------------------------------------ one light theme for everyone
{
  const p = await open('dark');
  await p.addInitScript("try { localStorage.setItem('akriti-theme', 'dark'); localStorage.setItem('akriti-bg', JSON.stringify({ light: 'mint' })); } catch {}");
  await p.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('a dark-mode system, or a theme saved earlier, still gets the light page', bg === 'rgb(246, 243, 238)', bg);
  check('there is no theme toggle or appearance menu', (await p.getByRole('button', { name: /theme|appearance/i }).count()) === 0);
  await p.context().close();
}

// ------------------------------------------------------------------ every page: readable text
{
  const p = await open('light');
  for (const path of PAGES) {
    await p.goto(BASE + path, { waitUntil: 'networkidle' });
    await p.waitForTimeout(900);
    const r = await audit(p, false);
    check(`${path}: text is readable`, r.poor.length === 0, r.poor.join(' | '));
  }
  await p.context().close();
}

await browser.close();
console.log(failed ? `\n${failed} THEME CHECK(S) FAILED` : '\nALL THEME CHECKS PASS');
process.exit(failed ? 1 : 0);
