// Renders docs/marketing/promo-video.html to docs/marketing/out/promo-video.mp4, frame by frame:
// the page is paused, each frame's time is set exactly, a screenshot is taken and piped into
// ffmpeg. Exact from the first frame and independent of how fast the machine is.
//
//   npm run promo:record
//
// Needs (development only): npm install -D playwright && npx playwright install chromium
// and ffmpeg (macOS: brew install ffmpeg).

import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'out');
const mp4 = join(out, 'promo-video.mp4');
const page = pathToFileURL(join(here, 'promo-video.html')).href + '?clean&pause';
const SIZE = { width: 1920, height: 1080 };
const LOOP_SECONDS = 42;
const FPS = 30;

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm install -D playwright && npx playwright install chromium');
  process.exit(1);
}
if (spawnSync('ffmpeg', ['-version']).status !== 0) {
  console.error('ffmpeg is not installed (macOS: brew install ffmpeg).');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const ffmpeg = spawn(
  'ffmpeg',
  ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
const encoded = once(ffmpeg, 'close');

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1 });
await tab.goto(page);
await tab.evaluate(() => document.fonts.ready);

const frames = Math.round(LOOP_SECONDS * FPS);
for (let i = 0; i < frames; i++) {
  await tab.evaluate(
    ([time, step]) => {
      // `t` and `render` are the video's own timeline (promo-video.html).
      t = time;
      render(time);
      // Pip's CSS animations run on the clock: step them with the frames instead.
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = (Number(a.currentTime) || 0) + step;
      }
    },
    [i / FPS, 1000 / FPS],
  );
  const frame = await tab.screenshot({ type: 'jpeg', quality: 95 });
  if (!ffmpeg.stdin.write(frame)) await once(ffmpeg.stdin, 'drain');
  if (i % FPS === 0) process.stdout.write(`\r${Math.round((100 * i) / frames)}%`);
}
ffmpeg.stdin.end();
await browser.close();
const [code] = await encoded;
if (code !== 0) {
  console.error(`\nffmpeg failed (exit ${code}).`);
  process.exit(1);
}
console.log(`\rRendered ${mp4} (${frames} frames, ${FPS} fps)`);
