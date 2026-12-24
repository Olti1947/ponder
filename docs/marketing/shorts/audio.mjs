// The sound of a short, synthesised from nothing (no samples, nothing to license): a quiet beat, key clicks and
// Pip's three-note chime. Returns a WAV; when things happen comes from the video's JSON.
const SR = 48000;
const TAU = 2 * Math.PI;
const BEAT = 60 / 80;
const HZ = { F2: 87.31, G2: 98, A2: 110, C3: 130.81, E4: 329.63, G4: 392, A4: 440, B4: 493.88, C5: 523.25, E5: 659.26, G5: 783.99, C6: 1046.5 };
const CHORDS = [['C3', 'E4', 'G4', 'B4'], ['A2', 'E4', 'G4', 'C5'], ['F2', 'E4', 'A4', 'C5'], ['G2', 'G4', 'B4', 'E5']];

export function soundtrack(video) {
  const mix = new Float64Array(Math.round(video.duration * SR));
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  /** Adds f(seconds since `at`), with the last 10 ms faded out. */
  const add = (at, seconds, f) => {
    const i0 = Math.max(0, Math.round(at * SR));
    const n = Math.min(Math.round(seconds * SR), mix.length - i0);
    for (let i = 0; i < n; i++) mix[i0 + i] += f(i / SR) * Math.min(1, (seconds - i / SR) / 0.01);
  };
  const tone = (at, note, gain, decay) =>
    add(at, decay * 5, (s) => gain * Math.min(1, s / 0.004) * Math.exp(-s / decay) * (Math.sin(TAU * HZ[note] * s) + 0.25 * Math.sin(TAU * 2 * HZ[note] * s) * Math.exp(-s / 0.1)));
  const hiss = (at, seconds, gain, decay, soft) => {
    let low = 0;
    add(at, seconds, (s) => (low += soft * (noise() - low)) * gain * Math.exp(-s / decay));
  };
  const click = (at, gain) => hiss(at, 0.03, gain * (video.music === false ? 0.6 : 1), 0.005, 0.35); // softer with no beat to hide them
  const chime = (at, gain) => ['E5', 'G5', 'C6'].forEach((n, i) => tone(at + i * 0.13, n, gain, 0.4));

  for (let b = 0; video.music !== false && b * BEAT < video.endCard.at; b++) {
    const at = b * BEAT;
    if (b % 4 === 0) CHORDS[(b / 4) % 4].forEach((n, i) => tone(at + i * 0.015, n, i ? 0.035 : 0.08, 0.75));
    if (b % 2 === 0) add(at, 0.3, (s) => 0.13 * Math.sin(TAU * (48 * s + 2.2 * (1 - Math.exp(-s / 0.035)))) * Math.exp(-s / 0.09));
    else hiss(at, 0.2, 0.06, 0.05, 0.4);
  }
  if (video.pasted) click(0.02, 0.6);
  const typed = (text, [a, b]) => {
    for (let i = 0; i < text.length; i++) click(a + ((b - a) * i) / text.length + noise() * 0.012, 0.3 + 0.06 * noise());
  };
  for (const { text, type, accept } of (video.editors ?? [video]).flatMap((e) => e.steps ?? [])) {
    if (type[1] > type[0]) typed(text.trim(), type);
    if (accept !== undefined) click(accept, 0.3);
  }
  for (const m of video.exchange ?? []) {
    if (m.type) {
      typed(m.text, m.type);
      click(m.at, 0.5);
    } else if (m.kind === 'ok') chime(m.at, 0.09);
    else ['A4', 'G4'].forEach((n, i) => tone(m.at + i * 0.14, n, 0.06, 0.2));
  }
  if (video.question) chime(video.question.marker, 0.11);
  ['C3', 'E4', 'G4'].forEach((n) => tone(video.endCard.at, n, 0.05, 0.9));
  chime(video.endCard.at + 0.1, 0.09);

  const peak = mix.reduce((p, x) => Math.max(p, Math.abs(x)), 1e-9);
  const wav = Buffer.alloc(44 + mix.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + mix.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(SR, 24);
  wav.writeUInt32LE(SR * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(mix.length * 2, 40);
  mix.forEach((x, i) => wav.writeInt16LE(Math.round((x / peak) * 26000 * Math.min(1, (mix.length - i) / (0.3 * SR))), 44 + i * 2));
  return wav;
}
