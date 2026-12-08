// Styled screenshot mockups via NoiceSS (https://noicess.fun — free, open source, renders in the browser: the image is
// not uploaded). Takes the full-window shots from scripts/screens.ts and exports each through a few studio presets.
//   npx tsx scripts/screens.ts && npx tsx scripts/mockups.ts
// Writes media/mockups/<screen>-<preset>-<aspect>.png
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const SCREENS = (process.env.SCREENS ?? 'sandbox,learn,library,lab').split(',');
const PRESETS = (process.env.PRESETS ?? 'Monterey Dark,Studio Minimal,3D Hero Angle,Pure Obsidian').split(',');
const ASPECTS = (process.env.ASPECTS ?? '16:9 Widescreen,2:1 Landscape Card').split(',');
const SCALE = process.env.SCALE ?? '2x';
const OUT = 'media/mockups';
mkdirSync(OUT, { recursive: true });

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
let page = await browser.newPage();
const closeMenu = async () => {
  await page.locator('div.fixed.inset-0').first().click({ position: { x: 5, y: 990 } }).catch(() => {});
  await page.waitForTimeout(300);
};

for (const screen of SCREENS) {
  for (const preset of PRESETS) {
    for (const aspect of ASPECTS) {
      // a fresh context each time: NoiceSS remembers the last image, which hides the drop zone
      await page.context().close();
      page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })).newPage();
      await page.goto('https://noicess.fun/', { waitUntil: 'networkidle' });
      await page.locator('input[type=file]').setInputFiles(`media/screens/${screen}.png`);
      await page.waitForTimeout(1200);
      // preset first (it sets the frame, backdrop and angle), then the canvas shape
      await page.locator('button', { hasText: /^Presets$/ }).first().click();
      await page.getByText(preset, { exact: true }).click();
      await page.waitForTimeout(800);
      await closeMenu();
      await page.locator('button', { hasText: /^Auto$/ }).first().click();
      const [ratio, ...name] = aspect.split(' ');
      await page.locator('button', { hasText: ratio }).filter({ hasText: name.join(' ') }).first().click();
      const apply = page.locator('button', { hasText: /^Apply$/ });
      if (await apply.isVisible().catch(() => false)) await apply.click();
      await page.waitForTimeout(800);
      await closeMenu();
      // export
      await page.locator('button', { hasText: /^Export$/ }).first().click();
      await page.locator('button', { hasText: new RegExp(`^${SCALE}`) }).first().click();
      await page.locator('button', { hasText: /^PNG/ }).first().click();
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('button', { hasText: /^Download/ }).first().click()]);
      const file = `${OUT}/${screen}-${slug(preset)}-${slug(aspect.split(' ')[0])}.png`;
      await dl.saveAs(file);
      console.log('✓', file);
    }
  }
}
await browser.close();
