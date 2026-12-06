// Part search (Ctrl/⌘K): find a part, read what it does, add it to the design.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/search-e2e.ts
import { chromium, devices } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
type S = { __aisd: { useStore: { getState: () => { nodes: { type: string; data: { type: string } }[] } } } };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const errors: string[] = [];
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript('window.__name = (f) => f');
const parts = () => page.evaluate(() => (window as unknown as S).__aisd.useStore.getState().nodes.filter((n) => n.type === 'component').map((n) => n.data.type));
const dialog = page.getByRole('dialog', { name: 'Search parts' });
const rows = page.locator('.ps-row');

await page.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await page.locator('.react-flow__node').first().waitFor();
await page.waitForTimeout(800);

const crumb = (await page.locator('.crumb').boundingBox())!, trig = (await page.locator('.search-trigger').boundingBox())!;
check('the search pill sits on the breadcrumb’s row, just to its right', Math.abs(trig.y + trig.height / 2 - (crumb.y + crumb.height / 2)) <= 2 && trig.x >= crumb.x + crumb.width && trig.x - (crumb.x + crumb.width) <= 16, JSON.stringify({ crumb, trig }));
check('the search pill is compact', trig.width <= 260, String(trig.width));

await page.keyboard.press('Control+k');
await page.waitForTimeout(250);
check('Ctrl+K opens the search', await dialog.isVisible());
check('the search box has focus', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search parts'));
const total = await rows.count();
check('with no query it lists every available part', total > 50, String(total));

await page.keyboard.type('rerank');
await page.waitForTimeout(200);
const n = await rows.count();
const texts = await rows.allInnerTexts();
// matches also count the part's family name (e.g. “Fuse, rerank & select”), which the row doesn't show
check('typing filters the parts, best name match first', n > 0 && n < total && /rerank/i.test(texts[0]), `${n} of ${total}: ${texts[0]}`);
check('each result shows what the part does', (await page.locator('.ps-row .ps-blurb').first().innerText()).length > 20);
const want = (await rows.first().getAttribute('id'))!.replace(/^ps-/, '');
const before = await parts();
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
const after = await parts();
check('Enter adds the highlighted part to the design', after.length === before.length + 1 && after.includes(want), `${before.length} → ${after.length}, want ${want}`);
check('and closes the search', !(await dialog.isVisible()));

await page.locator('.search-trigger').click();
await page.waitForTimeout(200);
check('clicking the bar opens it too', await dialog.isVisible());
await page.keyboard.type('cache');
await page.waitForTimeout(150);
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(100);
check('arrow keys move the highlight', (await rows.nth(1).getAttribute('aria-selected')) === 'true');
await page.getByRole('combobox', { name: 'Search parts' }).fill('');
const chip = page.locator('.ps-chip').first();
const layer = (await chip.innerText()).trim();
await chip.click();
await page.waitForTimeout(150);
const metas = await page.locator('.ps-row .ps-meta').allInnerTexts();
check('a layer chip narrows the list to that layer', metas.length > 0 && metas.every((m) => m.startsWith(layer)), `${layer}: ${metas.slice(0, 3).join(' | ')}`);
await chip.click();
await page.waitForTimeout(150);
check('clicking the chip again clears the filter', (await rows.count()) === total);
await page.getByRole('combobox', { name: 'Search parts' }).fill('zzzz-no-such-part');
await page.waitForTimeout(150);
check('no match says so', await page.locator('.ps-empty').isVisible());
await page.getByRole('combobox', { name: 'Search parts' }).fill('guardrail');
await page.waitForTimeout(150);
const b2 = await parts();
await rows.first().hover();
await rows.first().getByRole('button', { name: /^Add / }).click();
await page.waitForTimeout(500);
check('the + button adds a part', (await parts()).length === b2.length + 1);

await page.keyboard.press('Control+k');
await page.waitForTimeout(200);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc closes it', !(await dialog.isVisible()));
check('and focus goes back to the search bar', await page.evaluate(() => document.activeElement?.classList.contains('search-trigger') ?? false));

// in a stage, only that stage's parts
await page.goto(`${BASE}/stage/retrieval`, { waitUntil: 'networkidle' });
await page.locator('.react-flow__node').first().waitFor();
await page.keyboard.press('Control+k');
await page.waitForTimeout(250);
const stageCount = await rows.count();
check('in a Learn stage it offers only that stage’s parts', stageCount > 0 && stageCount < total, `${stageCount} vs ${total}`);
await page.keyboard.press('Escape');

// phones
const m = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
m.on('pageerror', (e) => errors.push(e.message));
await m.addInitScript('window.__name = (f) => f');
await m.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await m.locator('.search-trigger').tap();
await m.waitForTimeout(300);
const panel = (await m.locator('.ps-panel').boundingBox())!;
const vp = m.viewportSize()!;
check('on a phone the search fits the screen', panel.x >= 0 && panel.x + panel.width <= vp.width && panel.y >= 0 && panel.y + panel.height <= vp.height + 1, JSON.stringify(panel));
check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
console.log(failed ? `\n${failed} SEARCH CHECK(S) FAILED` : '\nALL SEARCH CHECKS PASS');
process.exit(failed ? 1 : 0);
