// How many questions to expect in 30 minutes (SPEC §10b): the settings page's live estimate.
// Simulates learners typing in bursts and pausing, and runs every pause through the real trigger
// policy. The typing and the model's ask rate are assumptions, so it is shown as "≈". Pure.

import { Timing } from '../settings';
import { gate, INITIAL_STATE, judgeChange, PolicyState, recordQuestion } from '../watcher/triggerPolicy';

const SESSION_MS = 30 * 60_000;
/** The model may decline, and SPEC §5 expects that to be its most common reply. */
const ASK_RATE = 0.45;

/** Small seeded PRNG (mulberry32), so every run of the test sees the same sessions. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r: () => number, min: number, max: number) => min + r() * (max - min);

/**
 * One 30-minute session: bursts of typing (10–60 s, about one changed line every 8 s), each
 * followed by a pause (3–40 s), sometimes a longer one (reading, running the code). The
 * changeTracker checks once the pause reaches `pauseMs`; a call moves the baseline and starts
 * the cooldown, whatever the reply.
 */
export function simulate(timing: Timing, seed: number): { calls: number; questions: number } {
  const r = rng(seed);
  let state: PolicyState = INITIAL_STATE;
  let now = 0;
  let pending = 0;
  let calls = 0;
  let questions = 0;
  while (now < SESSION_MS) {
    const typing = between(r, 10_000, 60_000);
    now += typing;
    pending += Math.round(typing / 8_000);
    const pause = r() < 0.15 ? between(r, 60_000, 180_000) : between(r, 3_000, 40_000);
    if (pause < timing.pauseMs) {
      now += pause;
      continue;
    }
    const checkAt = now + timing.pauseMs;
    now += pause;
    if (checkAt > SESSION_MS) break;
    const input = {
      enabled: true,
      languageId: 'python',
      languages: [],
      excluded: false,
      lineCount: 200,
      debugging: false,
      answering: false,
      msSinceLastEdit: timing.pauseMs,
    };
    if (gate(input, state, timing, checkAt)) continue; // cooldown: the change waits for a later pause
    const completedBlock = r() < 0.3;
    const decision = judgeChange({ changedLines: pending, completedBlock, midEdit: false, openBlockAtEnd: false }, timing, state, checkAt);
    if (decision.action !== 'analyze') continue;
    calls++;
    if (r() < ASK_RATE) questions++;
    state = recordQuestion(state, checkAt);
    pending = 0;
  }
  return { calls, questions };
}

/** The same sessions every time, so moving a slider back gives the same estimate. */
export const SEEDS: readonly number[] = Array.from({ length: 200 }, (_, i) => i + 1);

/** The middle half of the simulated sessions. */
export function estimateQuestions(timing: Timing): { from: number; to: number } {
  const counts = SEEDS.map((s) => simulate(timing, s).questions).sort((a, b) => a - b);
  return { from: counts[SEEDS.length / 4], to: counts[(SEEDS.length * 3) / 4] };
}

/** "≈ 3–5 questions / 30 min". */
export function estimateLabel(timing: Timing): string {
  const { from, to } = estimateQuestions(timing);
  return `≈ ${from === to ? to : `${from}–${to}`} ${to === 1 ? 'question' : 'questions'} / 30 min`;
}
