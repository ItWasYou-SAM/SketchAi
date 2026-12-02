// Records a <30 s cinematic walkthrough: a DeepSeek V4.1 Flash agent harness built from a bare model
// to production grade in the live designer. Caption numbers come from the app's own seeded batch
// simulation of each step's design. The product name is blurred throughout.
//
//   npm run dev  (port 5317)   then   npx tsx scripts/video/record.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { REGISTRY } from '../../src/engine/registry';
import { simulate, type Design } from '../../src/engine/simulate';

const URL = process.env.AISD_URL ?? 'http://localhost:5317/sandbox';
const OUT = join(process.cwd(), 'media', 'deepseek-harness.mp4');
const FRAMES = process.env.FRAMES_DIR ?? join(process.cwd(), '.video-frames');
const W = 1920;
const H = 1080;

// ------------------------------------------------------------------ the harness, in request-path order
interface N {
  id: string;
  type: string;
  step: number; // appears at this step
  params?: Record<string, unknown>;
  label?: string;
  sidecar?: boolean;
}
const PATH: N[] = [
  { id: 'in', type: 'traffic', step: 1, params: { rps: 4, requests: 2500, knowledgeShare: 0, toolTaskShare: 50, multiHopShare: 0, globalShare: 0, freshShare: 0, turns: 6, systemTokens: 3000, hardShare: 40, injection: 5, jailbreak: 2, pii: 3, timeoutS: 120 } },
  { id: 'ig', type: 'input-guard', step: 5, params: { injection: 'llm', jailbreak: 'llm', pii: 'classifier', toxic: 'regex', offtopic: 'off', exec: 'par' } },
  { id: 'spot', type: 'spotlighting', step: 5 },
  { id: 'k8s', type: 'rt-k8s', step: 6, params: { minPods: 16, maxPods: 48, concurrency: 8 } },
  { id: 'du', type: 'rt-durable', step: 6 },
  { id: 'ag', type: 'agent-react', step: 2, params: { steps: 3, maxIter: 12, pStep: 97 } },
  { id: 'mcp', type: 'tool-mcp', step: 2 },
  { id: 'code', type: 'tool-code', step: 2 },
  { id: 'sb', type: 'sb-firecracker', step: 3, params: { warm: true } },
  { id: 'perm', type: 'permissions', step: 5 },
  { id: 'rules', type: 'rules-files', step: 4 },
  { id: 'cmp', type: 'ctx-compaction', step: 4, params: { budget: 12000, async: true } },
  { id: 'pc', type: 'prompt-cache', step: 4, params: { ttl: '3600' } },
  { id: 'llm', type: 'api-llm', step: 1, params: { model: 'deepseek-v4-1-flash' }, label: 'DeepSeek V4.1 Flash' },
  { id: 'vg', type: 'verify-gates', step: 7 },
  { id: 'tr', type: 'tracing', step: 7 },
  { id: 'out', type: 'response', step: 1 },
];
const SIDECARS: N[] = ['logging', 'dashboards', 'alerting', 'cost-monitor', 'golden-set', 'agent-evals', 'regression-suite', 'cicd', 'prompt-registry', 'canary', 'secrets-mgmt', 'red-team', 'backups', 'audit-trail', 'regulatory'].map((t, i) => ({ id: `sc${i}`, type: t, step: 7, sidecar: true }));

const PER_ROW = 6;
const COL = 340;
const ROW = 290;
function layout(step: number) {
  const vis = PATH.filter((n) => n.step <= step);
  const side = SIDECARS.filter((n) => n.step <= step);
  const at = new Map<string, { x: number; y: number }>();
  vis.forEach((n, i) => at.set(n.id, { x: (i % PER_ROW) * COL, y: Math.floor(i / PER_ROW) * ROW }));
  const rows = Math.ceil(vis.length / PER_ROW);
  side.forEach((n, i) => at.set(n.id, { x: (i % 8) * 250 + 20, y: rows * ROW + 20 + Math.floor(i / 8) * 115 }));
  return at;
}

function designAt(step: number) {
  const vis = PATH.filter((n) => n.step <= step);
  const side = SIDECARS.filter((n) => n.step <= step);
  const at = layout(step);
  const nodes = [...vis, ...side].map((n) => ({
    id: n.id,
    type: n.type,
    label: n.label,
    params: { ...(REGISTRY[n.type]?.defaults ?? {}), ...(n.params ?? {}) },
    position: at.get(n.id)!,
  }));
  const edges = vis.slice(1).map((n, i) => ({ id: `e-${vis[i].id}-${n.id}`, source: vis[i].id, target: n.id, sourceHandle: REGISTRY[vis[i].type].outputs[0]?.id ?? 'out' }));
  return { nodes, edges };
}

// ------------------------------------------------------------------ captions with simulated numbers
const pct = (v: number) => `${(v * 100).toFixed(v < 0.01 && v > 0 ? 1 : 0)}%`;
const sec = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const usd = (v: number) => `$${v < 1 ? v.toFixed(2) : v.toFixed(1)}`;
const stats = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => {
  if (s === 0) return null;
  const d = designAt(s);
  const r = simulate({ nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, params: n.params })), edges: d.edges } as Design, 42);
  return r;
});
const st = (s: number) => stats[s]!;

const fail = (r: ReturnType<typeof st>) => (r.counts.error + r.counts.timeout) / r.requests;
const STEPS = [
  {
    t: 'A bare model',
    b: 'DeepSeek V4.1 Flash behind an API: $0.30 in / $1.20 out per million tokens, 1M context. No tools, no memory, no safety.',
    m: [`${pct(st(1).quality.accuracy)} correct`, `${st(1).safety.attackSuccess} attacks landed`, `${usd(st(1).costPer1k)} / 1k req`],
  },
  {
    t: 'An agent loop with tools',
    b: 'A ReAct loop calls MCP tools and runs code, so tasks get done. But context grows every step and requests start getting rate-limited.',
    m: [`${pct(st(2).quality.accuracy)} correct`, `${pct(fail(st(2)))} rate-limited`, `${st(2).safety.breaches} code breaches`],
  },
  {
    t: 'A sandbox for agent code',
    b: 'Agent-written code runs in a Firecracker microVM (~125 ms boot). A hijacked agent can no longer reach the host.',
    m: [`breaches ${st(2).safety.breaches} → ${st(3).safety.breaches}`],
  },
  {
    t: 'Context that scales',
    b: 'Rules files, compaction and prefix caching. Cache hits bill at $0.006 per million tokens and stop counting against the rate limit.',
    m: [`failures ${pct(fail(st(3)))} → ${pct(fail(st(4)))}`, `${usd(st(3).costPer1k)} → ${usd(st(4).costPer1k)} / 1k req`],
  },
  {
    t: 'Guardrails & permissions',
    b: 'Injection and jailbreak detection, untrusted content isolated (spotlighting), scoped permissions on every tool.',
    m: [`attacks ${st(4).safety.attackSuccess} → ${st(5).safety.attackSuccess}`, `${pct(st(5).safety.falseRefusalRate)} false refusals`],
  },
  {
    t: 'Durable, autoscaling runtime',
    b: 'Kubernetes workers autoscale with load; durable checkpoints retry a failed step instead of restarting the whole task.',
    m: [`${pct(st(5).quality.accuracy)} → ${pct(st(6).quality.accuracy)} correct`, `${pct(fail(st(6)))} failed`],
  },
  {
    t: 'Production grade',
    b: 'Verification gates and tracing in the path; evals, CI/CD, dashboards, alerting, secrets, backups and audit trails around it.',
    m: [`readiness ${pct(st(7).readiness.score)}`, `${pct(st(7).quality.accuracy)} correct`, `${st(7).safety.breaches} breaches`],
  },
];
for (let i = 1; i <= 7; i++) {
  const r = st(i);
  console.log('   ', JSON.stringify(r.errorsByReason));
  console.log(`step ${i}: acc ${pct(r.quality.accuracy)} atk ${r.safety.attackSuccess}/${r.safety.attacks} breach ${r.safety.breaches} fail ${pct((r.counts.error + r.counts.timeout) / r.requests)} p95 ${sec(r.latency.p95)} $${r.costPer1k.toFixed(2)}/1k ctx ${Math.round(r.avgContextTokens)} ready ${pct(r.readiness.score)}`);
}
if (process.env.STATS_ONLY) process.exit(0);

// ------------------------------------------------------------------ overlay (injected into the page)
const CSS = `
.brand b, .brand .logo { filter: blur(9px) !important; }
.hud, .library, .palette-toggle, .tour, .hints, .statusbar, .right-actions, .react-flow__controls, .inspector, .stage-panel, .toast { display: none !important; }
.variant { display: none !important; }
#cine { position: fixed; inset: 0; z-index: 9999; pointer-events: none; font-family: var(--font-body); }
#cine .vignette { position: absolute; inset: 0; background: radial-gradient(ellipse at center, transparent 55%, rgba(45,45,45,.22) 100%); }
#cine .intro, #cine .outro { position: absolute; inset: 0; display: grid; place-items: center; background: #fdfbf7; background-image: radial-gradient(rgba(45,45,45,.09) 1px, transparent 1.3px); background-size: 22px 22px; transition: opacity .8s ease; }
#cine .intro.hide, #cine .outro.hide { opacity: 0; }
#cine .ttl { text-align: center; color: #2d2d2d; }
#cine .ttl .k { font-size: 30px; color: #57534e; opacity: 0; animation: up .8s .2s forwards; }
#cine .ttl h1 { font-family: var(--font-heading); font-size: 108px; margin: 10px 0 0; line-height: 1.02; opacity: 0; animation: up .9s .45s forwards; }
#cine .ttl h1 .hl { background: linear-gradient(transparent 55%, #fff9c4 55%); padding: 0 12px; }
#cine .ttl svg { width: 760px; height: 34px; margin-top: 6px; }
#cine .ttl svg path { fill: none; stroke: #ff4d4d; stroke-width: 7; stroke-linecap: round; stroke-dasharray: 900; stroke-dashoffset: 900; animation: draw 1.1s 1s forwards ease-out; }
#cine .ttl .s { font-size: 34px; margin-top: 18px; opacity: 0; animation: up .8s 1.3s forwards; }
@keyframes up { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }
@keyframes draw { to { stroke-dashoffset: 0; } }
#cine .cap { position: absolute; left: 56px; bottom: 70px; width: 820px; background: #fff; border: 3px solid #2d2d2d; border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px; box-shadow: 7px 7px 0 #2d2d2d; padding: 22px 30px 20px; opacity: 0; transform: translateY(40px) rotate(-1deg); transition: opacity .45s ease, transform .55s cubic-bezier(.2,1.3,.4,1); }
#cine .cap.on { opacity: 1; transform: none; }
#cine .cap .n { position: absolute; top: -30px; left: -18px; width: 64px; height: 64px; border-radius: 50% 46% 52% 48%; background: #ff4d4d; color: #fff; border: 3px solid #2d2d2d; display: grid; place-items: center; font-family: var(--font-heading); font-size: 34px; font-weight: 700; box-shadow: 3px 3px 0 #2d2d2d; }
#cine .cap h2 { font-family: var(--font-heading); font-size: 46px; margin: 0 0 6px 34px; }
#cine .cap p { font-size: 26px; line-height: 1.35; margin: 0 0 12px; color: #2d2d2d; }
#cine .cap .m { display: flex; gap: 10px; flex-wrap: wrap; }
#cine .cap .m span { font-family: var(--font-heading); font-weight: 700; font-size: 24px; background: #fff9c4; border: 2px solid #2d2d2d; border-radius: 10px 14px 9px 13px; padding: 2px 12px; }
#cine .bar { position: absolute; left: 56px; right: 56px; bottom: 26px; display: flex; gap: 10px; }
#cine .bar i { flex: 1; height: 10px; border: 2px solid #2d2d2d; border-radius: 6px; background: #fff; transition: background .4s; }
#cine .bar i.on { background: #ff4d4d; }
#cine .outro .ttl h1 { font-size: 92px; }
#cine .outro .chips { display: flex; gap: 14px; justify-content: center; margin-top: 26px; opacity: 0; animation: up .8s .9s forwards; }
#cine .outro .chips span { font-family: var(--font-heading); font-size: 30px; font-weight: 700; background: #fff9c4; border: 3px solid #2d2d2d; border-radius: 12px 16px 11px 15px; padding: 4px 16px; box-shadow: 4px 4px 0 #2d2d2d; }
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  mkdirSync(join(process.cwd(), 'media'), { recursive: true });

  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  // tsx/esbuild wraps named functions in __name(); define it inside the page too
  await page.addInitScript({ content: 'window.__name = (f) => f;' });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!(window as unknown as { __aisd?: unknown; __aisdRf?: unknown }).__aisd && !!(window as unknown as { __aisdRf?: unknown }).__aisdRf, null, { timeout: 60000 });
  await page.addStyleTag({ content: CSS });
  await page.evaluate(() => document.fonts.ready);

  // prepare an empty canvas, fast sim, no tour
  await page.evaluate(() => {
    const S = (window as unknown as { __aisd: { useStore: { getState: () => Record<string, (...a: unknown[]) => void>; setState: (s: unknown) => void } } }).__aisd.useStore;
    S.setState({ nodes: [], edges: [], tourStep: null, paletteOpen: false, selected: null, speed: 10, playing: true, reportOpen: false });
    const root = document.createElement('div');
    root.id = 'cine';
    root.innerHTML = `<div class="vignette"></div><div class="cap"><div class="n">1</div><h2></h2><p></p><div class="m"></div></div><div class="bar">${'<i></i>'.repeat(7)}</div>`;
    document.body.appendChild(root);
  });

  // ---- capture via CDP screencast (frames arrive on paint, with timestamps)
  const cdp = await page.context().newCDPSession(page);
  const frames: { t: number; file: string }[] = [];
  let n = 0;
  cdp.on('Page.screencastFrame', (f) => {
    const file = join(FRAMES, `f${String(n++).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ t: f.metadata.timestamp ?? Date.now() / 1000, file });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });


  const intro = `<div class="intro"><div class="ttl"><div class="k">From a bare API call to a production agent</div><h1>The <span class="hl">DeepSeek</span> harness</h1><svg viewBox="0 0 760 34"><path d="M10 22 C 160 6, 300 30, 460 14 S 690 10, 750 20"/></svg><div class="s">7 steps · every number simulated live</div></div></div>`;
  await page.evaluate((h) => document.getElementById('cine')!.insertAdjacentHTML('beforeend', h), intro);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  const t0 = Date.now();
  await sleep(2200);

  for (let s = 1; s <= 7; s++) {
    const d = designAt(s);
    const step = STEPS[s - 1];
    const added = [...PATH, ...SIDECARS].filter((x) => x.step === s && !x.sidecar).map((x) => x.id);
    await page.evaluate(
      ({ d, step, s, added }) => {
        const w = window as unknown as {
          __aisd: { useStore: { getState: () => { nodes: { id: string; position: { x: number; y: number } }[] }; setState: (x: unknown) => void } };
          __aisdRf: { fitView: (o: unknown) => void };
        };
        const S = w.__aisd.useStore;
        const from = new Map(S.getState().nodes.map((n) => [n.id, n.position]));
        const mk = (k: number) =>
          d.nodes.map((n) => {
            const a = from.get(n.id);
            const p = a ? { x: a.x + (n.position.x - a.x) * k, y: a.y + (n.position.y - a.y) * k } : n.position;
            return { id: n.id, type: 'component', position: p, data: { type: n.type, params: n.params, label: n.label } };
          });
        S.setState({ nodes: mk(0), edges: d.edges.map((e) => ({ ...e, type: 'flow' })) });
        // existing parts glide aside to make room (ease-in-out, 700 ms)
        const t0 = performance.now();
        const tick = (now: number) => {
          const u = Math.min(1, (now - t0) / 700);
          S.setState({ nodes: mk(u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2) });
          if (u < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        const intro = document.querySelector('#cine .intro');
        if (intro) {
          intro.classList.add('hide');
          setTimeout(() => intro.remove(), 900);
        }
        const cap = document.querySelector('#cine .cap')!;
        cap.classList.remove('on');
        setTimeout(() => {
          cap.querySelector('.n')!.textContent = String(s);
          cap.querySelector('h2')!.textContent = step.t;
          cap.querySelector('p')!.textContent = step.b;
          cap.querySelector('.m')!.innerHTML = step.m.map((m) => `<span>${m}</span>`).join('');
          cap.classList.add('on');
        }, 300);
        document.querySelectorAll('#cine .bar i').forEach((el, i) => el.classList.toggle('on', i < s));
        const pad = { top: '110px', bottom: '360px', left: '120px', right: '120px' };
        setTimeout(() => {
          if (s === 1 || s === 7) w.__aisdRf.fitView({ duration: 1200, padding: pad, maxZoom: 1.1 });
          else w.__aisdRf.fitView({ nodes: added.map((id) => ({ id })), duration: 1200, padding: pad, maxZoom: 1.0 });
        }, 720);
      },
      { d, step, s, added },
    );
    await sleep(3100);
  }

  // ---- outro
  const fin = st(7);
  const outro = `<div class="outro hide"><div class="ttl"><div class="k" style="animation-delay:.1s">From scratch</div><h1>to <span class="hl">production</span>.</h1><div class="chips"><span>${pct(fin.quality.accuracy)} correct</span><span>${fin.safety.attackSuccess} attacks landed</span><span>${fin.safety.breaches} breaches</span><span>readiness ${pct(fin.readiness.score)}</span></div></div></div>`;
  await sleep(200);
  await page.evaluate((h) => {
    const c = document.getElementById('cine')!;
    c.querySelector('.cap')?.classList.remove('on');
    c.insertAdjacentHTML('beforeend', h);
    requestAnimationFrame(() => c.querySelector('.outro')!.classList.remove('hide'));
  }, outro);
  await sleep(2700);
  const total = (Date.now() - t0) / 1000;
  await cdp.send('Page.stopScreencast');
  await sleep(300);
  await browser.close();

  // ---- encode: variable-rate frames → constant 30 fps H.264, with fades
  frames.sort((a, b) => a.t - b.t);
  const lines: string[] = [];
  const start = frames[0].t;
  for (let i = 0; i < frames.length; i++) {
    const next = i + 1 < frames.length ? frames[i + 1].t : start + total;
    lines.push(`file '${frames[i].file}'`, `duration ${Math.max(0.001, next - frames[i].t).toFixed(4)}`);
  }
  lines.push(`file '${frames[frames.length - 1].file}'`);
  writeFileSync(join(FRAMES, 'list.txt'), lines.join('\n'));
  const dur = Math.min(total, 29.5);
  execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', join(FRAMES, 'list.txt'), '-t', dur.toFixed(2), '-vf', `fps=30,scale=${W}:${H}:flags=lanczos,fade=t=in:st=0:d=0.5,fade=t=out:st=${(dur - 0.8).toFixed(2)}:d=0.8,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
  console.log(`\n${frames.length} frames captured over ${total.toFixed(1)} s → ${OUT}`);
  rmSync(FRAMES, { recursive: true, force: true });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
