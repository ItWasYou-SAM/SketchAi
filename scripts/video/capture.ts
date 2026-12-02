// Step 1 of the cinematic video: a real screen recording of the sandbox.
// A visible cursor moves with eased motion, types into the parts search, clicks +, edits settings in
// the inspector and opens the Full report. Writes raw frames (2× density), an event log with
// on-screen boxes, and the design at the end of every chapter.
//   npm run dev (port 5317)   then   npx tsx scripts/video/capture.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Locator } from 'playwright-core';

const URL = process.env.AISD_URL ?? 'http://localhost:5317/sandbox';
const BUILD = join(process.cwd(), '.video-build');
const RAW = join(BUILD, 'raw');
const VW = 1600;
const VH = 900;
const DPR = 2;

// scenario: an agent product — half the traffic needs actions, some of it hostile
const TRAFFIC = {
  rps: 4, requests: 2500, pattern: 'steady', timeoutS: 120, turns: 6, systemTokens: 3000, promptTokens: 120, outputTokens: 350,
  intents: 2000, zipf: 0.9, exactShare: 35, knowledgeShare: 0, hardShare: 40, multiHopShare: 0, globalShare: 0, freshShare: 0, toolTaskShare: 50,
  injection: 5, jailbreak: 2, pii: 3, toxic: 1, offtopic: 2,
};

const CURSOR = `
(() => {
  const css = document.createElement('style');
  css.textContent = \`
    .brand b, .brand .logo { filter: blur(9px) !important; }
    #vc { position: fixed; left: 0; top: 0; width: 26px; height: 30px; z-index: 99999; pointer-events: none; transform: translate(-100px,-100px); filter: drop-shadow(2px 2px 0 rgba(0,0,0,.25)); }
    .vr { position: fixed; z-index: 99998; width: 14px; height: 14px; margin: -7px 0 0 -7px; border: 3px solid #ff4d4d; border-radius: 50%; pointer-events: none; animation: vr .55s ease-out forwards; }
    @keyframes vr { to { transform: scale(4.2); opacity: 0; } }
  \`;
  const c = document.createElement('div');
  c.id = 'vc';
  c.innerHTML = '<svg viewBox="0 0 26 30" width="26" height="30"><path d="M2 2 L2 24 L8 18 L12.5 28 L16.5 26.2 L12 16.5 L20 16.5 Z" fill="#fff" stroke="#2d2d2d" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  const mount = () => { document.head.appendChild(css); document.body.appendChild(c); };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
  addEventListener('mousemove', (e) => (c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'), true);
  addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.className = 'vr'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 700); }, true);
  window.__name = (f) => f;
})();`;

interface Ev {
  t: number;
  kind: 'chapter' | 'click' | 'type' | 'focus' | 'end';
  label: string;
  box?: { x: number; y: number; w: number; h: number };
  chapter?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

async function main() {
  rmSync(BUILD + '/raw', { recursive: true, force: true });
  mkdirSync(RAW, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
  const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR });
  await page.addInitScript({ content: CURSOR });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!(window as unknown as { __aisd?: unknown; __aisdRf?: unknown }).__aisd && !!(window as unknown as { __aisdRf?: unknown }).__aisdRf, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);

  // a fresh design: just the traffic source wired to the response
  await page.evaluate((traffic) => {
    const w = window as unknown as { __aisd: { useStore: { setState: (s: unknown) => void } }; __aisdRf: { setCenter: (x: number, y: number, o: unknown) => void } };
    w.__aisd.useStore.setState({
      nodes: [
        { id: 'in', type: 'component', position: { x: 0, y: 0 }, data: { type: 'traffic', params: traffic } },
        { id: 'out', type: 'component', position: { x: 330, y: 0 }, data: { type: 'response', params: {} } },
      ],
      edges: [{ id: 'e-in-out', source: 'in', target: 'out', sourceHandle: 'out', type: 'flow' }],
      tourStep: null, paletteOpen: true, selected: null, speed: 5, playing: true, reportOpen: false, result: null,
    });
    setTimeout(() => w.__aisdRf.setCenter(300, 60, { zoom: 0.95, duration: 0 }), 50);
  }, TRAFFIC);
  await sleep(1500);

  // ---- capture
  const cdp = await page.context().newCDPSession(page);
  const frames: { t: number; file: string }[] = [];
  let n = 0;
  cdp.on('Page.screencastFrame', (f) => {
    const file = join(RAW, `f${String(n++).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ t: f.metadata.timestamp ?? Date.now() / 1000, file });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: VW * DPR, maxHeight: VH * DPR, everyNthFrame: 1 });
  const t0 = Date.now() / 1000;
  const now = () => Date.now() / 1000 - t0;
  const events: Ev[] = [];
  const designs: unknown[] = [];
  let mx = VW / 2;
  let my = VH / 2;

  const glide = async (x: number, y: number, ms = 520) => {
    const sx = mx;
    const sy = my;
    // slight arc, like a hand
    const cx = (sx + x) / 2 + (y - sy) * 0.12;
    const cy = (sy + y) / 2 - (x - sx) * 0.12;
    const steps = Math.max(12, Math.round(ms / 14));
    for (let i = 1; i <= steps; i++) {
      const u = ease(i / steps);
      const px = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * x;
      const py = (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * cy + u * u * y;
      await page.mouse.move(px, py);
      await sleep(ms / steps);
    }
    mx = x;
    my = y;
  };
  const boxOf = async (l: Locator) => {
    const b = await l.boundingBox();
    if (!b) throw new Error('no box');
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  const click = async (l: Locator, label: string, ms?: number) => {
    await l.scrollIntoViewIfNeeded();
    const b = await boxOf(l);
    await glide(b.x + b.w / 2, b.y + b.h / 2, ms);
    events.push({ t: now(), kind: 'click', label, box: b });
    await page.mouse.down();
    await sleep(70);
    await page.mouse.up();
    await sleep(260);
  };
  const chapter = async (i: number, label: string) => {
    events.push({ t: now(), kind: 'chapter', label, chapter: i });
  };
  const snapshot = async () => {
    designs.push(
      await page.evaluate(() => {
        const s = (window as unknown as { __aisd: { useStore: { getState: () => { nodes: { id: string; type: string; data: { type: string; params: unknown } }[]; edges: { id: string; source: string; target: string; sourceHandle?: string | null }[] } } } }).__aisd.useStore.getState();
        return {
          nodes: s.nodes.filter((n) => n.type === 'component').map((n) => ({ id: n.id, type: n.data.type, params: n.data.params })),
          edges: s.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle })),
        };
      }),
    );
  };
  const search = page.getByRole('textbox', { name: 'Search parts' });
  const addPart = async (query: string, name: string, quick = false) => {
    await click(search, 'search', quick ? 300 : undefined);
    await page.keyboard.press('Control+A');
    events.push({ t: now(), kind: 'type', label: query, box: await boxOf(search) });
    await page.keyboard.type(query, { delay: quick ? 25 : 55 });
    await sleep(quick ? 120 : 260);
    await click(page.getByRole('button', { name: `Add ${name}`, exact: true }), name, quick ? 300 : undefined);
    await sleep(quick ? 250 : 650);
  };
  const nodeOf = (type: string) =>
    page.evaluate((t) => (window as unknown as { __aisd: { useStore: { getState: () => { nodes: { id: string; data: { type: string } }[] } } } }).__aisd.useStore.getState().nodes.find((n) => n.data.type === t)?.id, type);
  // pan the canvas to a node (as a user would), click it, and make sure it really got selected
  const clickNode = async (id: string, label: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.evaluate((nid) => {
        const w = window as unknown as {
          __aisd: { useStore: { getState: () => { nodes: { id: string; position: { x: number; y: number } }[] } } };
          __aisdRf: { setCenter: (x: number, y: number, o: unknown) => void; getZoom: () => number };
        };
        const n = w.__aisd.useStore.getState().nodes.find((x) => x.id === nid)!;
        w.__aisdRf.setCenter(n.position.x + 136, n.position.y + 60, { zoom: Math.max(0.75, w.__aisdRf.getZoom()), duration: 550 });
      }, id);
      await sleep(700);
      await click(page.locator(`.react-flow__node[data-id="${id}"] .lnode-name`), label);
      await sleep(250);
      const sel = await page.evaluate(() => (window as unknown as { __aisd: { useStore: { getState: () => { selected: string | null } } } }).__aisd.useStore.getState().selected);
      if (sel === id) return;
    }
    throw new Error(`could not select ${id}`);
  };
  const param = (label: string) => page.locator('.inspector .param').filter({ has: page.locator('.param-label', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) });

  await sleep(600);

  // 1 · a bare model
  await chapter(1, 'A bare model');
  await addPart('llm api', 'LLM API');
  const modelSel = param('Model').locator('select');
  await click(modelSel, 'Model');
  await modelSel.selectOption('deepseek-v4-1-flash');
  events.push({ t: now(), kind: 'focus', label: 'DeepSeek V4.1 Flash', box: await boxOf(modelSel) });
  await sleep(1300);
  await snapshot();

  // 2 · agent loop + tools, inserted right after the traffic source
  await chapter(2, 'An agent loop with tools');
  await page.keyboard.press('Escape');
  await clickNode('in', 'User Traffic');
  await addPart('react', 'ReAct Loop');
  await addPart('mcp', 'MCP Tool Server');
  await addPart('code interp', 'Code Interpreter');
  await sleep(900);
  await snapshot();

  // 3 · sandbox
  await chapter(3, 'A sandbox for agent code');
  await addPart('firecracker', 'Firecracker microVM');
  await click(param('Keep a warm pool').locator('button'), 'Keep a warm pool');
  await sleep(900);
  await snapshot();

  // 4 · context
  await chapter(4, 'Context that scales');
  await addPart('rules files', 'Project Context / Rules Files');
  await addPart('compaction', 'Compaction');
  await click(param('Compact off the request path').locator('button'), 'Compact async');
  await addPart('prompt caching', 'Prompt Caching (prefix)');
  await sleep(900);
  await snapshot();

  // 5 · guardrails at the front door
  await chapter(5, 'Guardrails & permissions');
  await page.keyboard.press('Escape');
  await clickNode('in', 'User Traffic');
  await addPart('input guard', 'Input Guardrails');
  for (const k of ['Prompt-injection detection', 'Jailbreak detection']) {
    const sel = param(k).locator('select');
    await click(sel, k, 380);
    await sel.selectOption('llm');
  }
  await addPart('spotlight', 'Prompt-injection Isolation (spotlighting)');
  await addPart('permission', 'Permission & Approval Tiers');
  await sleep(700);
  await snapshot();

  // 6 · runtime
  await chapter(6, 'Durable, autoscaling runtime');
  await addPart('kubernetes', 'Kubernetes Agent Workers');
  for (const [k, v] of [['Min pods', '16'], ['Max pods', '48'], ['Tasks per pod', '8']] as const) {
    const inp = param(k).locator('input[type=number]');
    await click(inp, k, 380);
    await page.keyboard.press('Control+A');
    await page.keyboard.type(v, { delay: 70 });
    await page.keyboard.press('Tab');
  }
  await addPart('durable', 'Durable Workflow (Temporal-style)');
  await sleep(900);
  await snapshot();

  // 7 · production
  await chapter(7, 'Production grade');
  await page.keyboard.press('Escape');
  const llm = await nodeOf('api-llm');
  await clickNode(llm!, 'DeepSeek node');
  await addPart('verification', 'Verification Gates (tests, linters, types)');
  await addPart('tracing', 'Tracing (OpenTelemetry)');
  await page.keyboard.press('Escape');
  for (const [q, name] of [
    ['logging', 'Structured Logging'], ['dashboards', 'Dashboards'], ['alerting', 'Alerting & Incident Response'], ['cost, token', 'Cost, Token & Latency Monitoring'],
    ['golden', 'Golden Dataset'], ['agent evals', 'Agent Evals (task success, trajectory, tool accuracy)'], ['regression', 'Regression Suite / Eval Harness'],
    ['ci/cd', 'CI/CD for Prompts, Models & Indexes'], ['prompt registry', 'Prompt Registry & Versioning'], ['canary', 'Canary / Shadow Deploy'],
    ['secrets', 'Secrets Management & Scanning'], ['red-team', 'Red-teaming'], ['backups', 'Backups & Disaster Recovery'], ['audit', 'Audit Trails & Explainability Records'],
    ['regulatory', 'Regulatory Mapping (EU AI Act, GDPR, DPDP)'],
  ] as const)
    await addPart(q, name, true);
  await page.keyboard.press('Escape');
  await click(page.getByRole('button', { name: 'Fit View' }), 'Fit view');
  await sleep(1200);
  await snapshot();
  await click(page.getByRole('button', { name: /Full report/ }), 'Full report');
  await sleep(2800);
  events.push({ t: now(), kind: 'focus', label: 'report', box: await boxOf(page.locator('.report')) });
  await sleep(1500);
  events.push({ t: now(), kind: 'end', label: 'end' });

  await cdp.send('Page.stopScreencast');
  await sleep(300);
  await browser.close();

  frames.sort((a, b) => a.t - b.t);
  writeFileSync(join(BUILD, 'capture.json'), JSON.stringify({ viewport: { w: VW, h: VH, dpr: DPR }, t0, duration: now(), frames: frames.map((f) => ({ t: f.t - t0, file: f.file })), events, designs }, null, 1));
  console.log(`${frames.length} frames, ${now().toFixed(1)} s, ${events.length} events, ${designs.length} designs`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
