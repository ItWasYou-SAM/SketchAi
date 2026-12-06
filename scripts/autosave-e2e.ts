// Sandbox autosave: edits survive a reload, each example keeps its own edits, Reset brings back the original,
// opened links and files are kept too, and a broken save never breaks the page.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/autosave-e2e.ts
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
type St = { nodes: { id: string; type: string; position: { x: number; y: number }; data: { type: string; params: Record<string, unknown>; text?: string } }[]; edges: { source: string; target: string }[]; templateId: string; designName: string; addNote: (p: { x: number; y: number }, t?: string) => string; setNoteText: (id: string, t: string) => void; setLoad: (r: number) => void };
type W = { __aisd: { useStore: { getState: () => St } } };
const shape = (p: Page) =>
  p.evaluate(() => {
    const s = (window as unknown as W).__aisd.useStore.getState();
    const byId = new Map(s.nodes.map((n) => [n.id, n]));
    const key = (id: string) => { const n = byId.get(id)!; return `${n.data.type}@${Math.round(n.position.x)},${Math.round(n.position.y)}`; };
    return JSON.stringify({
      parts: s.nodes.filter((n) => n.type === 'component').map((n) => `${key(n.id)} ${JSON.stringify(n.data.params)}`).sort(),
      notes: s.nodes.filter((n) => n.type === 'note').map((n) => n.data.text).sort(),
      wires: s.edges.map((e) => `${key(e.source)}→${key(e.target)}`).sort(),
    });
  });
const tid = (p: Page) => p.evaluate(() => (window as unknown as W).__aisd.useStore.getState().templateId);
const edit = (p: Page, text: string, rps: number) =>
  p.evaluate(({ text, rps }) => {
    const s = (window as unknown as W).__aisd.useStore.getState();
    const id = s.addNote({ x: 80, y: 560 });
    (window as unknown as W).__aisd.useStore.getState().setNoteText(id, text);
    (window as unknown as W).__aisd.useStore.getState().setLoad(rps);
  }, { text, rps });
const ready = async (p: Page) => {
  await p.locator('.react-flow__node').first().waitFor();
  await p.waitForTimeout(700);
};
const settle = (p: Page) => p.waitForTimeout(900); // autosave waits for a pause in editing

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
const errors: string[] = [];
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript('window.__name = (f) => f');
const saved = page.locator('.crumb-saved');
const reset = page.getByRole('button', { name: 'Reset to the original example' });

await page.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await ready(page);
const first = await tid(page);
const pristine = await shape(page);
await settle(page);
check('an untouched example shows no Saved label or Reset', !(await saved.isVisible()) && !(await reset.isVisible()));

await edit(page, 'Autosaved note', 33);
await settle(page);
const edited = await shape(page);
check('after an edit it says the work is saved in this browser', await saved.isVisible());
await page.reload({ waitUntil: 'networkidle' });
await ready(page);
check('a reload brings the edited design back, note and load included', (await shape(page)) === edited && (await tid(page)) === first);

// another example keeps its own edits
await page.locator('.crumb-select').selectOption('rag');
await ready(page);
check('switching example shows that example, unedited', (await tid(page)) === 'rag' && !(await saved.isVisible()));
await edit(page, 'RAG note', 21);
await settle(page);
const ragEdited = await shape(page);
await page.locator('.crumb-select').selectOption(first);
await ready(page);
check('switching back brings back the first example’s edits', (await shape(page)) === edited);
await page.locator('.crumb-select').selectOption('rag');
await ready(page);
check('and the second example still has its own', (await shape(page)) === ragEdited);
await page.reload({ waitUntil: 'networkidle' });
await ready(page);
check('a reload returns to the example you were last on', (await tid(page)) === 'rag' && (await shape(page)) === ragEdited);

// Reset
await reset.click();
await ready(page);
await settle(page);
check('Reset puts back the original example', !(await shape(page)).includes('RAG note') && !(await saved.isVisible()));
await page.reload({ waitUntil: 'networkidle' });
await ready(page);
check('and it stays reset after a reload', !(await shape(page)).includes('RAG note'));
await page.locator('.crumb-select').selectOption(first);
await ready(page);
check('resetting one example leaves the others’ edits alone', (await shape(page)) === edited);
await reset.click();
await ready(page);
check('(first example reset too)', (await shape(page)) === pristine);

// a shared link: opened, kept, and the link leaves the address so edits survive a reload
await edit(page, 'Shared via link', 44);
await settle(page);
await page.getByRole('button', { name: 'Share' }).click();
await page.getByRole('menuitem', { name: /Copy share link/ }).click();
await page.waitForTimeout(400);
const link = await page.evaluate(() => navigator.clipboard.readText());
const shared = await shape(page);
await reset.click();
await ready(page);
const other = await ctx.newPage();
other.on('pageerror', (e) => errors.push(e.message));
await other.addInitScript('window.__name = (f) => f');
await other.goto(link, { waitUntil: 'networkidle' });
await ready(other);
check('a share link opens its design', (await shape(other)) === shared && (await tid(other)) === 'file');
check('and the link leaves the address once opened', !other.url().includes('#'));
await edit(other, 'Edited after opening', 12);
await settle(other);
const sharedEdited = await shape(other);
await other.reload({ waitUntil: 'networkidle' });
await ready(other);
check('edits to an opened design survive a reload', (await shape(other)) === sharedEdited && (await tid(other)) === 'file');
await other.close();

// learn stages keep their own drafts, untouched by the sandbox
const st = await ctx.newPage();
st.on('pageerror', (e) => errors.push(e.message));
await st.addInitScript('window.__name = (f) => f');
await st.goto(`${BASE}/stage/retrieval`, { waitUntil: 'networkidle' });
await ready(st);
check('a Learn stage still opens its own design', (await st.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { mode: string } } } }).__aisd.useStore.getState().mode)) === 'stage');
await st.close();

// a broken save never breaks the page
const broken = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const b = await broken.newPage();
b.on('pageerror', (e) => errors.push(e.message));
await b.addInitScript(`window.__name = (f) => f;
  try { localStorage.setItem('aisd-progress-v1', JSON.stringify({ version: 0, state: { saved: [], cleared: [], drafts: {}, results: {}, sandbox: { last: 'rag', drafts: { rag: { design: { nodes: [{ id: 'x', type: 'no-such-part', params: {}, x: 0, y: 0 }], edges: [] } } } } } })); } catch {}`);
await b.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await ready(b);
check('a saved design with unknown parts is skipped: the original example opens instead', (await tid(b)) === 'rag' && (await b.locator('.react-flow__node-component').count()) > 2);
await broken.close();

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} AUTOSAVE CHECK(S) FAILED` : '\nALL AUTOSAVE CHECKS PASS');
process.exit(failed ? 1 : 0);
