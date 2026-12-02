// Step 2 of the cinematic video: edit the real screen recording into a <30 s narrated cut.
//   - timeline: each chapter lasts as long as its narration line
//   - speed ramps: raw footage is time-warped into each chapter (slow in/out, fast middle)
//   - camera: follows the logged interactions, spring-smoothed, with velocity tilt + motion blur
//   - callouts: numbers come from the seeded simulation of the exact design captured in that chapter
//   npx tsx scripts/video/capture.ts && .venv-tts/bin/python scripts/video/voice.py && npx tsx scripts/video/edit.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { simulate, type Design } from '../../src/engine/simulate';
import type { RunResult } from '../../src/engine/types';

const ROOT = process.cwd();
const BUILD = join(ROOT, '.video-build');
const OUTF = join(BUILD, 'out');
const FPS = 60;
const OUT = join(ROOT, 'media', 'deepseek-harness-cinematic.mp4');

interface Ev { t: number; kind: string; label: string; box?: { x: number; y: number; w: number; h: number }; chapter?: number }
const cap = JSON.parse(readFileSync(join(BUILD, 'capture.json'), 'utf8')) as { duration: number; frames: { t: number; file: string }[]; events: Ev[]; designs: Design[] };
const voDur = JSON.parse(readFileSync(join(BUILD, 'vo', 'durations.json'), 'utf8')) as number[];
const voText = JSON.parse(readFileSync(join(ROOT, 'scripts', 'video', 'narration.json'), 'utf8')) as string[];

// ------------------------------------------------------------------ numbers from the captured designs
const R: RunResult[] = cap.designs.map((d) => simulate(d, 42));
const pct = (x: number) => x * 100;
const failR = (r: RunResult) => (r.counts.error + r.counts.timeout) / r.requests;
const r = (i: number) => R[i - 1];
type Stat = { label: string; from?: number; to: number; fmt: 'pct' | 'int' | 'usd'; tone: 'good' | 'bad' | '' };
const STATS: Stat[][] = [
  [
    { label: 'tasks done correctly', to: pct(r(1).quality.accuracy), fmt: 'pct', tone: 'bad' },
    { label: 'attacks landed', to: r(1).safety.attackSuccess, fmt: 'int', tone: 'bad' },
  ],
  [
    { label: 'correct', from: pct(r(1).quality.accuracy), to: pct(r(2).quality.accuracy), fmt: 'pct', tone: 'good' },
    { label: 'rate-limited (429)', from: pct(failR(r(1))), to: pct(failR(r(2))), fmt: 'pct', tone: 'bad' },
    { label: 'code breaches', from: 0, to: r(2).safety.breaches, fmt: 'int', tone: 'bad' },
  ],
  [{ label: 'code breaches', from: r(2).safety.breaches, to: r(3).safety.breaches, fmt: 'int', tone: 'good' }],
  [
    { label: 'failed requests', from: pct(failR(r(3))), to: pct(failR(r(4))), fmt: 'pct', tone: 'good' },
    { label: 'cost / 1k requests', from: r(3).costPer1k, to: r(4).costPer1k, fmt: 'usd', tone: 'good' },
  ],
  [
    { label: 'attacks landed', from: r(4).safety.attackSuccess, to: r(5).safety.attackSuccess, fmt: 'int', tone: 'good' },
    { label: 'false refusals', to: pct(r(5).safety.falseRefusalRate), fmt: 'pct', tone: '' },
  ],
  [
    { label: 'correct', from: pct(r(5).quality.accuracy), to: pct(r(6).quality.accuracy), fmt: 'pct', tone: 'good' },
    { label: 'failed requests', to: pct(failR(r(6))), fmt: 'pct', tone: 'good' },
  ],
  [
    { label: 'production readiness', from: pct(r(6).readiness.score), to: pct(r(7).readiness.score), fmt: 'pct', tone: 'good' },
    { label: 'correct', to: pct(r(7).quality.accuracy), fmt: 'pct', tone: 'good' },
  ],
];
const fin = r(7);
const END_CHIPS = [`${Math.round(pct(fin.quality.accuracy))}% correct`, `${fin.safety.attackSuccess} attacks landed`, `${fin.safety.breaches} breaches`, `readiness ${Math.round(pct(fin.readiness.score))}%`];
STATS.forEach((s, i) => console.log(`ch${i + 1}`, s.map((x) => `${x.label}: ${x.from === undefined ? '' : x.from.toFixed(1) + '→'}${x.to.toFixed(1)}`).join(' | ')));

// ------------------------------------------------------------------ timeline
const VO0_AT = 0.95;
const INTRO = Math.max(3.4, VO0_AT + voDur[0] + 0.55);
const LEAD = 0.4; // the cut lands, then the voice comes in
const GAP = 0.6; // a breath after each line
const TITLES = ['A bare model', 'An agent loop with tools', 'Sandbox the agent’s code', 'Context that scales', 'Guardrails & permissions', 'Durable, autoscaling runtime', 'Production grade'];
const TAGS = ['DeepSeek V4.1 Flash · API', 'ReAct · MCP · code interpreter', 'Firecracker microVM', 'rules · compaction · prefix cache', 'input guards · isolation · scopes', 'Kubernetes workers · checkpoints', 'verification · tracing · evals · CI/CD'];
const chEv = cap.events.filter((e) => e.kind === 'chapter');
const endEv = cap.events.find((e) => e.kind === 'end')!;
const vo: { at: number; dur: number; text: string; file: string }[] = [{ at: VO0_AT, dur: voDur[0], text: voText[0], file: join(BUILD, 'vo', '00.wav') }];
const chapters: { start: number; end: number; title: string; tag: string; stats: Stat[]; rawA: number; rawB: number; keys: [number, number][] }[] = [];
let t = INTRO;
for (let i = 0; i < 7; i++) {
  const dur = LEAD + voDur[i + 1] + GAP + (i === 6 ? 1.6 : 0);
  const rawA = chEv[i].t;
  const rawB = i < 6 ? chEv[i + 1].t : endEv.t;
  // keyframes (u in chapter → raw time); chapter 7 slows down for the report reveal
  let keys: [number, number][] = [[0, rawA], [1, rawB]];
  if (i === 6) {
    const lbl = (l: string) => cap.events.find((e) => e.t > rawA && e.label === l)!.t;
    keys = [[0, rawA], [0.2, lbl('Tracing (OpenTelemetry)') + 0.6], [0.42, lbl('Fit view') + 0.2], [0.55, lbl('Full report')], [0.86, lbl('report') + 0.4], [1, rawB]];
  }
  chapters.push({ start: t, end: t + dur, title: TITLES[i], tag: TAGS[i], stats: STATS[i], rawA, rawB, keys });
  vo.push({ at: t + LEAD, dur: voDur[i + 1], text: voText[i + 1], file: join(BUILD, 'vo', `${String(i + 1).padStart(2, '0')}.wav`) });
  t += dur;
}
const END_START = t;
const TOTAL = END_START + 3.4;
console.log(`intro ${INTRO}s · build ${(END_START - INTRO).toFixed(2)}s · end card ${(TOTAL - END_START).toFixed(2)}s · total ${TOTAL.toFixed(2)}s`);

// speed ramp inside each key segment: slower at the ends, faster in the middle
const warp = (u: number) => 0.55 * u + 0.45 * (3 * u * u - 2 * u * u * u);
function rawAt(out: number): number {
  if (out < INTRO) return chapters[0].rawA;
  if (out >= END_START) return chapters[6].rawB;
  const ch = chapters.find((c) => out >= c.start && out < c.end)!;
  const u = (out - ch.start) / (ch.end - ch.start);
  for (let j = 0; j + 1 < ch.keys.length; j++) {
    const [u0, r0] = ch.keys[j];
    const [u1, r1] = ch.keys[j + 1];
    if (u <= u1) return r0 + (r1 - r0) * warp((u - u0) / (u1 - u0));
  }
  return ch.rawB;
}

// ------------------------------------------------------------------ camera
const VW = 1600;
const VH = 900;
const acts = cap.events.filter((e) => e.box && (e.kind === 'click' || e.kind === 'type' || e.kind === 'focus'));
function target(out: number, raw: number, speed: number): { cx: number; cy: number; z: number } {
  const wide = { cx: VW / 2, cy: VH / 2, z: 1 };
  if (out < INTRO || out >= END_START) return wide;
  const ch = chapters.find((c) => out >= c.start && out < c.end)!;
  const u = out - ch.start;
  if (u < 0.35) return { ...wide, z: 1.04 };
  const look = raw + 0.22 * Math.max(1, speed);
  const e = [...acts].reverse().find((x) => x.t <= look && x.t >= ch.rawA - 0.01);
  if (!e || !e.box) return wide;
  if (e.label === 'Fit view' || e.label === 'Full report') return { cx: VW / 2, cy: VH / 2 + 40, z: 1.02 };
  if (e.label === 'report') return { cx: e.box.x + e.box.w / 2, cy: e.box.y + e.box.h * 0.32, z: 1.38 };
  if (speed > 7) return { cx: VW / 2 - 120, cy: VH / 2, z: 1.12 }; // montage: stay wide, let it fly
  const W = Math.min(VW, Math.max(620, e.box.w * 3.4));
  const z = Math.min(1.95, Math.max(1, VW / W));
  return { cx: e.box.x + e.box.w / 2, cy: e.box.y + e.box.h / 2, z };
}

const N = Math.round(TOTAL * FPS);
const frames: { t: number; file: string; speed: number; cam: Record<string, number> }[] = [];
const dt = 1 / FPS;
let cx = VW / 2, cy = VH / 2, lz = 0, vx = 0, vy = 0, vz = 0;
const K = 46;
const C = 2 * Math.sqrt(K) * 0.95;
let fi = 0;
for (let i = 0; i < N; i++) {
  const out = i * dt;
  const raw = rawAt(out);
  const speed = (rawAt(out + dt) - raw) / dt;
  const tg = target(out, raw, speed);
  // critically damped springs (zoom in log space)
  vx += (K * (tg.cx - cx) - C * vx) * dt; cx += vx * dt;
  vy += (K * (tg.cy - cy) - C * vy) * dt; cy += vy * dt;
  vz += (K * (Math.log(tg.z) - lz) - C * vz) * dt; lz += vz * dt;
  const z = Math.exp(lz);
  const hw = VW / 2 / z, hh = VH / 2 / z;
  const ccx = Math.min(VW - hw, Math.max(hw, cx));
  const ccy = Math.min(VH - hh + 30, Math.max(hh - 20, cy));
  // velocity → tilt and motion blur; a slow handheld drift on top
  let rx = Math.max(-4, Math.min(4, -vy * 0.006));
  let ry = Math.max(-5, Math.min(5, vx * 0.005));
  let rz = Math.sin(out * 0.6) * 0.25;
  let ox = Math.sin(out * 0.43) * 6;
  let oy = Math.cos(out * 0.37) * 5;
  let zz = z;
  let op = 1;
  const blur = Math.min(1.1, Math.max(0, (Math.hypot(vx, vy) * z) / 2600 + Math.abs(vz) * 0.5 - 0.15));
  // intro fly-in: from deep 3D tilt to flat
  if (out < INTRO) {
    const u = Math.min(1, Math.max(0, (out - (INTRO - 1.15)) / 1.15));
    const e = 1 - Math.pow(1 - u, 4);
    rx += 52 * (1 - e); ry += -20 * (1 - e); rz += -9 * (1 - e);
    zz = z * (0.42 + 0.58 * e); oy += 420 * (1 - e);
    op = Math.min(1, u * 3);
  }
  // end: recede and turn away
  if (out >= END_START - 0.15) {
    const u = Math.min(1, (out - END_START + 0.15) / 0.9);
    const e = u * u * (3 - 2 * u);
    ry += 26 * e; rx += 10 * e; zz *= 1 - 0.5 * e; ox += 260 * e; op = 1 - 0.92 * e;
  }
  // chapter cut: zoom punch, light flash, colour fringing; then a slow dolly push while it holds
  let flash = 0;
  let ca = 0;
  const chNow = chapters.find((c) => out >= c.start && out < c.end);
  if (chNow) {
    const u = out - chNow.start;
    const kick = Math.exp(-u / 0.16);
    zz *= 1 + 0.075 * kick + 0.035 * Math.min(1, u / (chNow.end - chNow.start));
    if (chNow !== chapters[0]) {
      flash = Math.exp(-u / 0.09);
      ca = Math.exp(-u / 0.14);
    }
  }
  if (Math.abs(out - INTRO) < 0.4) ca = Math.max(ca, Math.exp(-Math.abs(out - INTRO) / 0.12) * 0.7);
  while (fi + 1 < cap.frames.length && cap.frames[fi + 1].t <= raw) fi++;
  while (fi > 0 && cap.frames[fi].t > raw) fi--;
  frames.push({ t: out, file: cap.frames[fi].file, speed, cam: { cx: ccx, cy: ccy, z: zz, rx, ry, rz, ox, oy, op, blur, flash, ca } });
}

// spotlight: a ring on each real click (in screen space through the camera), held briefly
type Spot = { x: number; y: number; w: number; h: number; a: number; in: number };
const spots: (Spot | undefined)[] = frames.map(() => undefined);
for (const e of cap.events) {
  if (e.kind !== 'click' || !e.box || e.label === 'search') continue;
  const j0 = frames.findIndex((f) => rawAt(f.t) >= e.t - 0.25);
  if (j0 < 0 || frames[j0].t < INTRO || frames[j0].t >= END_START || frames[j0].speed > 6) continue;
  const hold = Math.round(0.85 * FPS);
  for (let j = j0; j < Math.min(frames.length, j0 + hold); j++) {
    const fr = frames[j];
    const u = (j - j0) / hold;
    const S = fr.cam.z * 1.06;
    const a = Math.min(1, u / 0.15) * Math.min(1, (1 - u) / 0.3);
    spots[j] = { x: 960 + fr.cam.ox + (e.box.x - fr.cam.cx) * S, y: 540 + fr.cam.oy + (e.box.y - fr.cam.cy) * S, w: e.box.w * S, h: e.box.h * S, a, in: Math.min(1, u / 0.3) };
  }
}
frames.forEach((f, j) => ((f as { spot?: Spot }).spot = spots[j]));

const clicks = cap.events.filter((e) => e.kind === 'click').map((e) => {
  // invert the time map (coarsely) to place click sounds on the output timeline
  const j = frames.findIndex((f, k) => k > 0 && rawAt(f.t) >= e.t);
  return j > 0 ? { at: frames[j].t, speed: frames[j].speed } : null;
}).filter((x): x is { at: number; speed: number } => !!x && x.at > INTRO && x.at < END_START);

const timeline = { fps: FPS, total: TOTAL, introEnd: INTRO, endStart: END_START, chapters: chapters.map(({ start, end, title, tag, stats }) => ({ start, end, title, tag, stats })), vo, endChips: END_CHIPS, frames, clicks };
writeFileSync(join(BUILD, 'timeline.json'), JSON.stringify(timeline));

// ------------------------------------------------------------------ render
async function render() {
  rmSync(OUTF, { recursive: true, force: true });
  mkdirSync(OUTF, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true, args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto('file://' + join(ROOT, 'scripts', 'video', 'compositor.html'), { waitUntil: 'networkidle' });
  await page.evaluate((tl) => (window as unknown as { setup: (x: unknown) => Promise<boolean> }).setup(tl), timeline);
  const t0 = Date.now();
  const only = process.env.PREVIEW ? process.env.PREVIEW.split(',').map((x) => Math.round(Number(x) * FPS)) : null;
  for (let i = 0; i < frames.length; i++) {
    if (only && !only.includes(i)) continue;
    await page.evaluate((k) => (window as unknown as { render: (k: number) => Promise<boolean> }).render(k), i);
    await page.screenshot({ path: join(OUTF, `o${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 93 });
    if (i % 300 === 0) console.log(`frame ${i}/${frames.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  await browser.close();
}

async function main() {
  if (!process.env.SKIP_RENDER) await render();
  if (process.env.PREVIEW) return;
  const video = join(BUILD, 'video.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(OUTF, 'o%05d.jpg'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', video], { stdio: 'inherit' });
  execFileSync(join(ROOT, '.venv-tts', 'bin', 'python'), [join(ROOT, 'scripts', 'video', 'audio.py')], { stdio: 'inherit' });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', video, '-i', join(BUILD, 'mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
  console.log('→', OUT);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
