// Draws a short from videos/<id>.json. Uses the repo's esbuild, headless Edge over its debugging port, and FFmpeg.
//   node shorts.mjs <id> stills            the first frame, each caption, each message, the end card and the cover
//   node shorts.mjs <id> video [from to]   renders/<id>/ponder-<id>.mp4 (with a range in seconds: a test clip)
//   node shorts.mjs <id> sound             the same video with new sound, without drawing it again
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { soundtrack } from './audio.mjs';

const [id, mode = 'stills', from, to] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(id ?? '') || !['stills', 'video', 'sound'].includes(mode)) {
  console.error('node shorts.mjs <id> stills | video [from to] | sound');
  process.exit(1);
}
const FPS = 30;
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const out = join(here, 'renders', id);
const work = join(out, 'work');
mkdirSync(join(out, 'stills'), { recursive: true });
mkdirSync(work, { recursive: true });
const videoFile = join(here, 'videos', `${id}.json`);
const video = JSON.parse(readFileSync(videoFile, 'utf8'));
for (const c of video.captions) if (c.text.split(/\s+/).length > 8) throw new Error(`More than 8 words: ${c.text}`);

// Pip, exactly as in design/pip-animation.html: its CSS, and its states (the object after "const F=").
const source = readFileSync(join(repo, 'design/pip-animation.html'), 'utf8');
writeFileSync(join(work, 'pip.css'), source.slice(source.indexOf('.owlbody{'), source.indexOf('@media (prefers-reduced-motion')));
const start = source.indexOf('const F=') + 'const F='.length;
let states;
for (let end = source.indexOf('}', start); end > 0 && !states; end = source.indexOf('}', end + 1)) {
  try { states = JSON.parse(source.slice(start, end + 1)); } catch { /* not the last brace yet */ }
}
writeFileSync(join(work, 'pip.json'), JSON.stringify(states));

await build({
  entryPoints: [join(here, 'page.tsx')], outfile: join(work, 'page.js'), bundle: true, format: 'esm', jsx: 'automatic', target: 'chrome120',
  alias: { '@src': join(repo, 'src'), '@dev': join(repo, 'panel-dev'), '@pip.json': join(work, 'pip.json'), '@pip.css': join(work, 'pip.css'), '@video': videoFile },
  nodePaths: [join(repo, 'node_modules')], loader: { '.ttf': 'file' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
});
const page = join(work, 'page.html');
writeFileSync(page, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><body><script type="module" src="page.js"></script>');

/** Integrated loudness in LUFS. */
function loudness(file) {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  return Number(stderr.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)[1]);
}
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

/** Adds the sound to a drawn picture: one fixed gain and a limiter (oversampled, so peaks between samples count too), aimed at the video's loudness or -14 LUFS. */
function finish(picture, a, b) {
  const wav = join(work, 'sound.wav');
  const master = join(work, 'master.wav');
  writeFileSync(wav, soundtrack(video));
  const target = video.loudness ?? -14;
  let gain = target - loudness(wav);
  for (let pass = 0; pass < 3; pass++) {
    ffmpeg('-i', wav, '-af', `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.7:level=false`, '-ar', '48000', master);
    gain += target - loudness(master); // what the limiter took away
  }
  const file = join(out, a === 0 && b === video.duration ? `ponder-${id}.mp4` : `test-${a}-${b}.mp4`);
  ffmpeg('-i', picture, '-ss', String(a), '-t', String(b - a), '-i', master, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file);
  console.log(`${file}: ${loudness(file)} LUFS`);
}
if (mode === 'sound') {
  finish(join(work, 'picture.mp4'), 0, video.duration);
  process.exit();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const port = Number(process.env.PORT ?? 9420); // another one to draw two videos at once
const browser = spawn(process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--allow-file-access-from-files',
  '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${join(work, 'profile')}`, pathToFileURL(page).href], { stdio: 'ignore' });
try {
  let target;
  for (let i = 0; !target && i < 60; i++) {
    await wait(250);
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page' && t.url.startsWith('file:')), () => undefined);
  }
  if (!target) throw new Error('Edge did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await once(ws, 'open');
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') console.error('page error:', m.params.exceptionDetails.exception?.description);
    pending.get(m.id)?.(m);
    pending.delete(m.id);
  });
  let n = 0;
  const call = (method, params = {}) => new Promise((ok, no) => {
    pending.set(++n, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const run = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? expression);
    return r.result.value;
  };
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  for (let i = 0; !(await run('document.body?.dataset.ready')); i++) {
    if (i > 40) throw new Error('the page never got ready');
    await wait(200);
  }
  const shot = async (draw, format) => {
    await run(draw);
    const { data } = await call('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 97 } : {}) });
    return Buffer.from(data, 'base64');
  };

  if (mode === 'stills') {
    const times = [0, ...(video.stills ?? []), ...video.captions.map((c) => c.start + 0.6), ...(video.exchange ?? []).map((m) => m.at + 0.3), video.endCard.at + 1].sort((a, b) => a - b);
    for (const t of times) {
      writeFileSync(join(out, 'stills', `${t.toFixed(2).padStart(5, '0')}.png`), await shot(`render(${t})`, 'png'));
      for (const p of await run('problems()')) console.warn(`${t.toFixed(2)} s: ${p}`);
    }
    writeFileSync(join(out, `cover-${id}.png`), await shot('render(0, true)', 'png'));
    console.log(`${times.length} stills and the cover: ${out}`);
  } else {
    const a = Number(from ?? 0);
    const b = Number(to ?? video.duration);
    const whole = a === 0 && b === video.duration;
    const picture = join(work, whole ? 'picture.mp4' : 'picture-test.mp4');
    const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
      '-x264-params', 'colorprim=bt709:transfer=bt709:colormatrix=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', picture], { stdio: ['pipe', 'inherit', 'inherit'] });
    const closed = once(encoder, 'close');
    const began = Date.now();
    const seen = new Set();
    const first = Math.round(a * FPS);
    const last = Math.round(b * FPS);
    for (let i = first; i < last; i++) {
      if (!encoder.stdin.write(await shot(`render(${i / FPS})`, 'jpeg'))) await once(encoder.stdin, 'drain');
      for (const p of await run('problems()')) if (!seen.has(p)) seen.add(p), console.warn(`${(i / FPS).toFixed(2)} s: ${p}`);
    }
    encoder.stdin.end();
    if ((await closed)[0] !== 0) throw new Error('ffmpeg failed');
    console.log(`${last - first} frames in ${Math.round((Date.now() - began) / 1000)} s`);
    finish(picture, a, b);
  }
  await call('Browser.close').catch(() => {});
} finally {
  browser.kill();
}
