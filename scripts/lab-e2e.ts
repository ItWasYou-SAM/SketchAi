// Browser check for the Model Lab:   npx next dev -p 5318   then   npx tsx scripts/lab-e2e.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:5318';
const SHOTS = process.env.AISD_SHOTS ?? join(process.cwd(), '.video-build', 'lab');
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable' });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}/lab`);
  const tab = (name: string) => page.getByRole('tab', { name }).click();
  // a field by its visible label text
  const field = (label: string) => page.locator('label.param').filter({ has: page.locator('.param-label', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).locator('input, select, textarea').first();

  // Atlas
  await page.getByRole('heading', { name: 'System 1 vs System 2 models' }).waitFor();
  check('atlas shows all six families', (await page.locator('.atlas-card').count()) === 6);
  await page.screenshot({ path: join(SHOTS, '1-atlas.png'), fullPage: true });
  await page.getByRole('button', { name: /Open Whisper large-v3-turbo/ }).click();
  check('atlas → designer opens the ASR model', (await page.getByRole('radio', { name: /Speech → text/ }).getAttribute('aria-checked')) === 'true');
  await page.getByText('published: 809M ✓').waitFor({ timeout: 3000 }).then(() => check('turbo shows its published size', true), () => check('turbo shows its published size', false));
  await page.screenshot({ path: join(SHOTS, '2-design-asr.png'), fullPage: true });

  // Design & run: LLM, System 2
  await page.getByRole('radio', { name: /Language model/ }).click();
  await field('Mode').selectOption('true');
  check('System 2 shows a thinking time', await page.locator('.kpi', { hasText: 'Thinking' }).isVisible());
  await field('GPU').selectOption('t4');
  check('8B on a T4 does not fit', await page.locator('.kpi.tone-bad', { hasText: 'Fits in memory' }).isVisible());
  // invalid design: problems instead of numbers
  await field('KV heads').fill('7');
  check('invalid design shows what to fix', await page.getByRole('alert').filter({ hasText: 'Fix these' }).isVisible());
  await field('KV heads').fill('8');
  // an edited preset reads as modified, and picking the preset again resets it
  await field('Layers').fill('40');
  const start = field('Start from');
  check('edited preset shows as modified', (await start.evaluate((e: HTMLSelectElement) => e.selectedOptions[0]?.textContent ?? '')).includes('modified'));
  await start.selectOption('llama8b');
  check('re-picking the preset resets the design', (await field('Layers').inputValue()) === '32');
  // save
  await page.getByRole('radio', { name: /Text → speech/ }).click();
  await page.getByLabel('Design name').fill('Fast voice');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  check('saving a design confirms it', await page.getByRole('status').filter({ hasText: 'Fast voice' }).isVisible());
  await page.screenshot({ path: join(SHOTS, '3-design-tts.png'), fullPage: true });

  // Connect: the saved design is offered and drives the waterfall
  await tab('Connect');
  const tts = field('3 · Text → speech');
  check('saved design is offered in Connect', (await tts.locator('option', { hasText: '★ Fast voice' }).count()) === 1);
  await tts.selectOption({ label: '★ Fast voice' });
  const before = await page.locator('.waterfall li').count();
  await field('Thinking tokens').fill('500');
  check('thinking adds a waterfall stage', (await page.locator('.waterfall li').count()) === before + 1);
  await page.screenshot({ path: join(SHOTS, '4-connect.png'), fullPage: true });

  // Analyse
  await tab('Analyse');
  await page.getByRole('button', { name: 'Try Mixtral 8x7B' }).click();
  check('mixtral config: total and active params', await page.getByText(/46\.70B parameters \(12\.88B active\)/).isVisible());
  check('GPU table has a row per GPU', (await page.locator('.gpu-table tbody tr').count()) === 6);
  await field('…or paste a config.json').fill('{ nope');
  await page.getByRole('button', { name: 'Analyse', exact: true }).click();
  check('bad JSON shows an error', await page.getByRole('alert').filter({ hasText: 'not valid JSON' }).isVisible());
  await page.getByRole('button', { name: 'Try Whisper small' }).click();
  await page.screenshot({ path: join(SHOTS, '5-analyse.png'), fullPage: true });
  await page.getByRole('button', { name: /Open in the designer/ }).click();
  check('analyse → designer', (await page.getByRole('radio', { name: /Speech → text/ }).getAttribute('aria-checked')) === 'true');

  // Training still there
  await tab('Train (in browser)');
  check('training experiment still renders', await page.locator('.experiment').isVisible());

  // reload keeps the saved design
  await page.reload();
  await tab('Connect');
  check('saved design survives a reload', (await field('3 · Text → speech').locator('option', { hasText: '★ Fast voice' }).count()) === 1);

  // narrow screen: nothing overflows sideways
  await page.setViewportSize({ width: 390, height: 900 });
  await tab('Atlas');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no sideways scroll on a phone', overflow <= 1, `${overflow}px`);
  await page.screenshot({ path: join(SHOTS, '6-phone.png'), fullPage: true });

  check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} LAB E2E CHECK(S) FAILED` : '\nALL LAB E2E CHECKS PASS');
  process.exit(failed ? 1 : 0);
})();
