// SPEC §15: "In a 30-minute session, a user gets roughly 3–8 questions at medium frequency".
// Simulates learners typing in bursts and pausing, runs every pause through the trigger
// policy, and counts model calls and questions per preset.

import { describe, expect, it } from 'vitest';
import { FREQUENCY_PRESETS, Preset, Timing } from '../../src/settings';
import { gate, INITIAL_STATE, judgeChange, PolicyState, recordQuestion } from '../../src/watcher/triggerPolicy';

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
function simulate(timing: Timing, seed: number): { calls: number; questions: number } {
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

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
function sessions(preset: Preset) {
  const runs = SEEDS.map((s) => simulate(FREQUENCY_PRESETS[preset], s));
  const mean = (k: 'calls' | 'questions') => runs.reduce((n, x) => n + x[k], 0) / runs.length;
  return { runs, calls: mean('calls'), questions: mean('questions') };
}

describe('30-minute sessions (SPEC §15)', () => {
  const medium = sessions('medium');

  it('medium: never more than one model call per 3-minute cooldown', () => {
    for (const run of medium.runs) expect(run.calls).toBeLessThanOrEqual(10);
  });

  it('medium: roughly 3–8 questions on average, and rarely more than 8', () => {
    expect(medium.questions).toBeGreaterThanOrEqual(3);
    expect(medium.questions).toBeLessThanOrEqual(8);
    const over = medium.runs.filter((r) => r.questions > 8).length;
    expect(over / medium.runs.length).toBeLessThan(0.05);
  });

  it('low asks less than medium, and high more', () => {
    const low = sessions('low');
    const high = sessions('high');
    expect(low.calls).toBeLessThan(medium.calls);
    expect(high.calls).toBeGreaterThan(medium.calls);
    expect(low.questions).toBeLessThan(medium.questions);
    expect(high.questions).toBeGreaterThan(medium.questions);
  });
});
