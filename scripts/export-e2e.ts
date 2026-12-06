// Share and export: copy a link and open it elsewhere, download a PNG, save and open an .aisd file.
//   npx next dev   then   AISD_URL=http://localhost:3000 npx tsx scripts/export-e2e.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium, devices, type Page } from 'playwright-core';

const BASE = process.env.AISD_URL ?? 'http://localhost:3000';
const TMP = process.env.TMPDIR ?? '/tmp';
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !info ? '' : `  — ${info}`}`);
  if (!ok) failed++;
};
type W = { __aisd: { useStore: { getState: () => { nodes: { id: string; type: string; position: { x: number; y: number }; data: { type: string; params: Record<string, unknown>; text?: string } }[]; edges: { source: string; target: string }[]; templateId: string; designName: string; addNote: (p: { x: number; y: number }, t?: string) => string; setLoad: (r: number) => void } } } };
/** Parts, wires and notes in a form that ignores ids and selection. */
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
const state = (p: Page) => p.evaluate(() => { const s = (window as unknown as W).__aisd.useStore.getState(); return { templateId: s.templateId, name: s.designName }; });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true });
const errors: string[] = [];
const newPage = async () => {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript('window.__name = (f) => f');
  return p;
};
const page = await newPage();
const menu = page.getByRole('menu', { name: 'Share or export' });
const openMenu = async (p = page) => { if (!(await p.getByRole('menu').isVisible())) await p.getByRole('button', { name: 'Share' }).click(); await p.waitForTimeout(150); };

await page.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await page.locator('.react-flow__node').first().waitFor();
await page.waitForTimeout(800);
// make the design our own: a note and a different load
await page.evaluate(() => { const s = (window as unknown as W).__aisd.useStore.getState(); s.addNote({ x: 60, y: 520 }, 'Shared note'); s.setLoad(37); });
await page.evaluate(() => { const s = (window as unknown as W).__aisd.useStore.getState(); const n = s.nodes.find((x) => x.type === 'note' && !x.data.text); if (n) (window as unknown as { __aisd: { useStore: { getState: () => { setNoteText: (id: string, t: string) => void } } } }).__aisd.useStore.getState().setNoteText(n.id, 'Shared note'); });
await page.mouse.click(1300, 820);
const original = await shape(page);

const crumb = (await page.locator('.crumb').boundingBox())!, share = (await page.getByRole('button', { name: 'Share' }).boundingBox())!;
check('the Share button sits on the breadcrumb’s row', Math.abs(share.y + share.height / 2 - (crumb.y + crumb.height / 2)) <= 2);
await openMenu();
check('Share opens a menu with link, image, save and open', (await menu.getByRole('menuitem').count()) === 4);
check('the first option has focus', await page.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'));
await page.keyboard.press('ArrowDown');
check('arrow keys move through the options', await page.evaluate(() => document.activeElement?.textContent?.includes('Download image') ?? false));
await page.keyboard.press('Escape');
await page.waitForTimeout(100);
check('Esc closes it', !(await menu.isVisible()));

// ------------------------------------------------------------------ share link
await openMenu();
await menu.getByRole('menuitem', { name: /Copy share link/ }).click();
await page.waitForTimeout(400);
const link = await page.evaluate(() => navigator.clipboard.readText());
check('Copy share link puts a /sandbox#d=… link on the clipboard', /^https?:\/\/[^/]+\/sandbox#d=[A-Za-z0-9_-]+$/.test(link), link.slice(0, 60));
check('and says so', (await menu.getByRole('menuitem', { name: /Link copied/ }).count()) === 1);
check('a link stays reasonably short', link.length < 4000, String(link.length));
const other = await newPage();
await other.goto(link, { waitUntil: 'networkidle' });
await other.locator('.react-flow__node').first().waitFor();
await other.waitForTimeout(600);
check('opening the link in a fresh tab shows the same design, notes and load', (await shape(other)) === original, `${(await shape(other)).slice(0, 120)}\nvs ${original.slice(0, 120)}`);
const os = await state(other);
check('named after the design it came from', os.templateId === 'file' && os.name.length > 0, JSON.stringify(os));
check('the breadcrumb shows that name', (await other.locator('.crumb-select').inputValue()) === 'file' && (await other.locator('.crumb-select option:checked').innerText()).trim() === os.name);
await other.reload({ waitUntil: 'networkidle' });
await other.locator('.react-flow__node').first().waitFor();
await other.waitForTimeout(500);
check('reloading keeps the shared design (autosaved; the link has left the address)', (await shape(other)) === original && !other.url().includes('#'));
await other.locator('.crumb-select').selectOption('rag');
await other.waitForTimeout(400);
check('picking an example leaves it and drops the link from the address', !other.url().includes('#') && (await state(other)).templateId === 'rag');
await other.close();

const bad = await newPage();
await bad.goto(`${BASE}/sandbox#d=broken-link-text`, { waitUntil: 'networkidle' });
await bad.locator('.react-flow__node').first().waitFor();
await bad.waitForTimeout(500);
check('a damaged link says so and opens the usual example', /damaged or incomplete/i.test(await bad.locator('.toast').innerText().catch(() => '')) && (await state(bad)).templateId !== 'file');
await bad.close();

// ------------------------------------------------------------------ image
await openMenu();
const [png] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), menu.getByRole('menuitem', { name: /Download image/ }).click()]);
const pngPath = `${TMP}/sketch-ai-e2e.png`;
await png.saveAs(pngPath);
const pngBytes = readFileSync(pngPath);
const pw = pngBytes.readUInt32BE(16), ph = pngBytes.readUInt32BE(20);
check('Download image saves a PNG named after the design', png.suggestedFilename().endsWith('.png') && pngBytes.subarray(1, 4).toString() === 'PNG', png.suggestedFilename());
check('the image is sharp and holds the whole design (wide, not a screenshot crop)', pw >= 1600 && ph >= 300 && pngBytes.length > 40_000, `${pw}×${ph}, ${pngBytes.length} bytes`);
// the picture shows the parts: their tinted title bars are not the paper colour
const painted = await page.evaluate(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let coloured = 0;
  for (let i = 0; i < d.length; i += 4 * 97) { const [r, gg, b] = [d[i], d[i + 1], d[i + 2]]; if (Math.max(r, gg, b) - Math.min(r, gg, b) > 24) coloured++; }
  return coloured / (d.length / (4 * 97));
}, pngBytes.toString('base64'));
check('the image shows the coloured parts, not a blank page', painted > 0.03, painted.toFixed(3));

// ------------------------------------------------------------------ .aisd file
await openMenu();
const [file] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: /Save design file/ }).click()]);
const filePath = `${TMP}/sketch-ai-e2e.aisd`;
await file.saveAs(filePath);
const saved = JSON.parse(readFileSync(filePath, 'utf8'));
check('Save design file downloads an .aisd file', file.suggestedFilename().endsWith('.aisd') && saved.format === 'sketch-ai-design');
await page.locator('.crumb-select').selectOption('rag');
await page.waitForTimeout(400);
check('(switched to another example)', (await shape(page)) !== original);
await openMenu();
await page.locator('.ex-menu input[type=file]').setInputFiles(filePath);
await page.waitForTimeout(800);
check('Open design file brings the same design back', (await shape(page)) === original);
await page.waitForTimeout(800); // autosave
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.react-flow__node').first().waitFor();
await page.waitForTimeout(500);
check('and it’s still there after a reload (autosaved)', (await shape(page)) === original);

const junk = `${TMP}/sketch-ai-e2e-junk.aisd`;
writeFileSync(junk, '{"not":"a design"}');
const before = await shape(page);
await openMenu();
await page.locator('.ex-menu input[type=file]').setInputFiles(junk);
await page.waitForTimeout(500);
check('a file that isn’t a design is refused with a message, canvas untouched', /isn.t a Sketch-AI design/i.test(await page.locator('.toast').innerText().catch(() => '')) && (await shape(page)) === before);

// opening a file from a Learn stage takes you to the sandbox with it
const st = await newPage();
await st.goto(`${BASE}/stage/retrieval`, { waitUntil: 'networkidle' });
await st.locator('.react-flow__node').first().waitFor();
await openMenu(st);
await st.locator('.ex-menu input[type=file]').setInputFiles(filePath);
await st.waitForURL(/\/sandbox/, { timeout: 20000 });
await st.locator('.react-flow__node').first().waitFor();
await st.waitForTimeout(800);
check('opening a file from a Learn stage moves to the Sandbox with it', (await shape(st)) === original);
await st.close();

// ------------------------------------------------------------------ phone
const m = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
m.on('pageerror', (e) => errors.push(e.message));
await m.addInitScript('window.__name = (f) => f');
await m.goto(`${BASE}/sandbox`, { waitUntil: 'networkidle' });
await m.getByRole('button', { name: 'Share' }).tap();
await m.waitForTimeout(300);
const mb = (await m.getByRole('menu').boundingBox())!;
const vp = m.viewportSize()!;
check('on a phone the menu fits the screen', mb.x >= 0 && mb.x + mb.width <= vp.width && mb.y >= 0 && mb.y + mb.height <= vp.height, JSON.stringify(mb));
const tb = (await m.getByRole('button', { name: 'Share' }).boundingBox())!;
check('and the Share button is big enough to tap', tb.width >= 44 && tb.height >= 44);

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} EXPORT CHECK(S) FAILED` : '\nALL EXPORT E2E CHECKS PASS');
process.exit(failed ? 1 : 0);
