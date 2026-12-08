// End-to-end: build a component template with two variants, use it inside a system template,
// swap its variant on the node, reload, and check everything persisted.
//   npx next dev -p 5318   then   npx tsx scripts/templates-e2e.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:5318';
const OUT = process.env.SHOTS ?? join(process.cwd(), '.video-build', 'e2e');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${!ok && detail ? `  — ${detail}` : ''}`);
  if (!ok) failed++;
};

type Store = { getState: () => { appendComponent: (t: string, p: { x: number; y: number }) => void; select: (id: string | null) => void; nodes: { id: string; data: { type: string } }[]; editing: { tid: string; vid: string } | null; snapshot: { system: { p99: number; spendPerHr: number } } | null } };
const store = (page: Page) => page.evaluate(() => Boolean((window as unknown as { __aisd?: unknown }).__aisd));
async function add(page: Page, types: string[]) {
  await page.evaluate((ts) => {
    const s = (window as unknown as { __aisd: { useStore: Store } }).__aisd.useStore;
    s.getState().select(null);
    for (const t of ts) s.getState().appendComponent(t, { x: 400, y: 200 });
  }, types);
}
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __aisd: { useStore: Store } }).__aisd.useStore.getState();
    return { types: s.nodes.map((n) => n.data.type), editing: s.editing, spend: s.snapshot?.system.spendPerHr ?? 0, p99: s.snapshot?.system.p99 ?? 0 };
  });

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (f: string) => page.screenshot({ path: join(OUT, f) });

  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'New template' }).first().click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('My Retriever');
  await page.getByLabel('Show it in the palette under').selectOption('Retrieval');
  await shot('1-new-dialog.png');
  await page.getByRole('button', { name: 'Create & open' }).click();
  await page.waitForURL(/\/templates\/.+\?v=/);
  await sleep(1500);
  check('editor loads with the dev store', await store(page));
  await add(page, ['docs', 'chunker', 'embedder', 'vector-index']);
  await sleep(2500);
  let st = await state(page);
  check('parts inserted between In and Out', JSON.stringify(st.types) === JSON.stringify(['traffic', 'stage-out', 'docs', 'chunker', 'embedder', 'vector-index']), JSON.stringify(st.types));
  check('unsaved marker shows', (await page.locator('.vb-dirty').count()) > 0);
  await page.getByRole('button', { name: /^Save/ }).click();
  await sleep(500);
  check('saving clears the unsaved marker', (await page.locator('.vb-dirty').count()) === 0);
  check('saved variant shows its numbers', !(await page.locator('.vb-metrics').first().innerText()).includes('not saved'));
  await shot('2-retriever-v1.png');

  await page.getByRole('button', { name: 'Duplicate' }).click();
  await page.waitForURL((u) => u.searchParams.get('v') !== st.editing?.vid);
  await sleep(1500);
  await page.evaluate(() => {
    const s = (window as unknown as { __aisd: { useStore: Store } }).__aisd.useStore.getState();
    const vi = s.nodes.find((n) => n.data.type === 'vector-index');
    if (vi) s.select(vi.id);
  });
  await page.evaluate(() => (window as unknown as { __aisd: { useStore: Store } }).__aisd.useStore.getState().appendComponent('bm25', { x: 0, y: 0 }));
  await sleep(2000);
  await page.getByRole('button', { name: /^Save/ }).click();
  await sleep(300);
  check('second variant listed', (await page.locator('.vb-list li').count()) === 2);
  const retTid = (await state(page)).editing!.tid;
  await shot('3-retriever-v2.png');

  // a whole system that uses the retriever
  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'New template' }).first().click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('My RAG');
  await page.getByText('Whole system').click();
  await page.getByRole('button', { name: 'Create & open' }).click();
  await page.waitForURL(/\/templates\/.+\?v=/);
  await sleep(1500);
  const retTypes = await page.evaluate(() => [...document.querySelectorAll('.lib-item')].map((e) => e.getAttribute('aria-label') ?? '').filter((l) => l.startsWith('My Retriever')));
  check('palette lists both retriever variants', retTypes.length === 2, JSON.stringify(retTypes));
  await page.getByRole('button', { name: /^Add My Retriever · v1$/ }).click();
  await add(page, ['api-llm']);
  await sleep(3000);
  st = await state(page);
  const before = st.p99;
  check('system uses the template as one part', st.types.some((t) => t.startsWith(`tpl:${retTid}:`)) && st.types.includes('api-llm'), JSON.stringify(st.types));
  const sw = page.locator('select[aria-label^="Variant of My Retriever"]');
  check('variant switcher on the node', (await sw.count()) === 1);
  await page.getByRole('button', { name: /^Save/ }).click();
  await shot('4-rag-system.png');
  const opts = await sw.locator('option').allTextContents();
  await sw.selectOption({ label: opts[1] });
  await sleep(3000);
  st = await state(page);
  check('swap keeps wiring and changes the part', st.types.filter((t) => t.startsWith('tpl:')).length === 1 && (await page.locator('.react-flow__edge').count()) >= 3, `${before} → ${st.p99}`);
  await shot('5-swapped.png');

  await page.reload({ waitUntil: 'networkidle' });
  await sleep(2500);
  st = await state(page);
  check('reload keeps the unsaved swap as a draft', (await page.locator('.vb-dirty').count()) > 0 && st.types.some((t) => t.startsWith('tpl:')));
  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await sleep(800);
  const cards = await page.locator('.tg-mine h3').allTextContents();
  check('home lists both templates', cards.includes('My Retriever') && cards.includes('My RAG'), JSON.stringify(cards));
  await shot('6-home.png');
  await page.goto(BASE + '/sandbox', { waitUntil: 'networkidle' });
  await sleep(1500);
  check('sandbox palette offers templates', (await page.locator('.lib-item[aria-label^="My RAG"]').count()) > 0);
  await page.goto(BASE + '/learn', { waitUntil: 'networkidle' });
  check('learn page still shows the path', (await page.locator('.lp-stage').count()) === 6);

  const real = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
  check('no page errors', real.length === 0, real.slice(0, 3).join(' | '));

  // two tabs: a save in one must not be wiped by a stale write from the other
  const tabB = await context.newPage();
  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await tabB.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await sleep(800);
  const createIn = async (p: Page, name: string) => {
    await p.getByRole('button', { name: 'New template' }).first().click();
    await p.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
    await p.getByRole('button', { name: 'Create & open' }).click();
    await p.waitForURL(/\/templates\/.+\?v=/);
    await sleep(600);
  };
  await createIn(page, 'Made in tab A');
  await createIn(tabB, 'Made in tab B');
  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await sleep(800);
  const both = await page.locator('.tg-mine h3').allTextContents();
  check('two tabs: neither tab loses the other one’s templates', both.includes('Made in tab A') && both.includes('Made in tab B'), JSON.stringify(both));
  await tabB.close();

  // corrupt storage must not hang the app
  await page.evaluate(() => localStorage.setItem('aisd-templates-v1', '{"state":{"templates":[{"id":5,"variants":"nope"}],"drafts":7},"version":0}'));
  await page.goto(BASE + '/learn', { waitUntil: 'networkidle' });
  await sleep(1500);
  check('corrupt template storage does not hang the Learn path', (await page.locator('.cover-cta a.btn-primary').count()) === 1);
  await page.goto(BASE + '/templates', { waitUntil: 'networkidle' });
  await sleep(1000);
  check('corrupt template storage: home still loads', await page.getByRole('button', { name: 'New template' }).first().isEnabled());
  await browser.close();
  console.log(failed ? `\n${failed} E2E CHECK(S) FAILED — screenshots in ${OUT}` : `\nE2E PASS — screenshots in ${OUT}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
