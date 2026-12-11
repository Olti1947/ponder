// Records docs/marketing/promo-video.html as a 1920×1080 video, one full loop.
//
//   npm run promo:record
//
// Needs Playwright with its Chromium (development only):
//   npm install -D playwright && npx playwright install chromium
// Writes docs/marketing/out/promo-video.webm; if ffmpeg is installed, also promo-video.mp4.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'out');
// Opens paused at 0:00; playback starts once the fonts are ready, so no frame uses fallback fonts.
const page = pathToFileURL(join(here, 'promo-video.html')).href + '?clean&pause';
const SIZE = { width: 1920, height: 1080 };
const LOOP_SECONDS = 42;

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm install -D playwright && npx playwright install chromium');
  process.exit(1);
}

rmSync(join(out, 'raw'), { recursive: true, force: true });
mkdirSync(join(out, 'raw'), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, recordVideo: { dir: join(out, 'raw'), size: SIZE } });
const tab = await context.newPage();
const videoStart = Date.now(); // the recording starts with the page
await tab.goto(page);
await tab.evaluate(() => document.fonts.ready);
await tab.evaluate(() => document.getElementById('play').click());
const playAt = (Date.now() - videoStart) / 1000; // seconds of still frames before playback, trimmed below
await tab.waitForTimeout(LOOP_SECONDS * 1000 + 500);
await context.close(); // finishes writing the video
await browser.close();

const raw = readdirSync(join(out, 'raw')).find((f) => f.endsWith('.webm'));
const webm = join(out, 'promo-video.webm');
renameSync(join(out, 'raw', raw), webm);
rmSync(join(out, 'raw'), { recursive: true, force: true });
console.log(`Recorded ${webm}`);

if (spawnSync('ffmpeg', ['-version']).status === 0) {
  const mp4 = join(out, 'promo-video.mp4');
  // Starts where playback started, one loop long; H.264 for players and social media.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', playAt.toFixed(2), '-i', webm, '-t', String(LOOP_SECONDS), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', mp4]);
  console.log(`Converted ${mp4}`);
} else {
  console.log(`ffmpeg not found: keeping the .webm (it plays in browsers and uploads to YouTube); its first ${playAt.toFixed(1)} s are a still frame. Install ffmpeg for a trimmed .mp4.`);
}
