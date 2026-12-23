// SPEC §15: "In a 30-minute session, a user gets roughly 3–8 questions at medium frequency".
// Counts model calls and questions per preset in the simulation behind the settings page's estimate.

import { describe, expect, it } from 'vitest';
import { FREQUENCY_PRESETS, Preset } from '../../src/settings';
import { estimateLabel, estimateQuestions, SEEDS, simulate } from '../../src/tutor/estimate';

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

describe('the live estimate (SPEC §10b)', () => {
  it('medium stays within the 3–8 the spec aims for', () => {
    const { from, to } = estimateQuestions(FREQUENCY_PRESETS.medium);
    expect(from).toBeGreaterThanOrEqual(3);
    expect(to).toBeLessThanOrEqual(8);
    expect(estimateLabel(FREQUENCY_PRESETS.medium)).toBe(`≈ ${from}–${to} questions / 30 min`);
  });

  it('falls as the gap grows', () => {
    const at = (min: number) => estimateQuestions({ ...FREQUENCY_PRESETS.medium, cooldownMs: min * 60_000 });
    expect(at(15).to).toBeLessThan(at(3).to);
    expect(at(3).to).toBeLessThan(at(1).to);
    expect(estimateLabel({ ...FREQUENCY_PRESETS.medium, cooldownMs: 15 * 60_000 })).toBe('≈ 0–1 question / 30 min');
  });
});
