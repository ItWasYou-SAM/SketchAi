// Renders the promo film: the scene page (compose.html) drawn frame by frame at 60 fps, piped into ffmpeg.
//   FILM=<dir with compose.html> npx tsx scripts/promo/render.ts preview 1.5 6 18   → stills at those seconds
//   FILM=<dir> npx tsx scripts/promo/render.ts film [from] [to]                       → <dir>/film-silent.mp4
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const DIR = process.env.FILM!;
const [mode = 'preview', ...rest] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable', args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-web-security'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`file://${DIR}/compose.html`);
await page.evaluate(() => document.fonts.ready);
await page.evaluate(() => (window as unknown as { FILM: { preload: () => Promise<void> } }).FILM.preload());
const duration = await page.evaluate(() => (window as unknown as { FILM: { DURATION: number } }).FILM.DURATION);
const render = (t: number) => page.evaluate((t) => (window as unknown as { FILM: { render: (t: number) => Promise<void> } }).FILM.render(t), t);

if (mode === 'preview') {
  for (const s of rest.map(Number)) {
    await render(s);
    await page.screenshot({ path: `${DIR}/preview-${s.toFixed(2)}.jpg`, type: 'jpeg', quality: 85 });
  }
  console.log(`previews: ${rest.join(', ')} (film is ${duration}s)`);
} else {
  const from = Number(rest[0] ?? 0), to = Math.min(duration, Number(rest[1] ?? duration));
  const out = `${DIR}/film-silent${rest.length ? `-${from}-${to}` : ''}.mp4`;
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '60', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.round((to - from) * 60);
  const t0 = Date.now();
  for (let f = 0; f < frames; f++) {
    await render(from + f / 60);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 94 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 300 === 0) console.log(`frame ${f}/${frames}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log(`wrote ${out}`);
}
console.log(errors.length ? `errors:\n${[...new Set(errors)].slice(0, 6).join('\n')}` : 'no errors');
await browser.close();
