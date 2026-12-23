// How deep questions go (SPEC §10b): Use, Reason or Internals, or Auto. Pure: no `vscode`.

import type { LearnerSummary, SelfLevel } from './learnerProfile';
import type { LevelName } from './levels';

export const DEPTHS = ['use', 'reason', 'internals'] as const;
export type Depth = (typeof DEPTHS)[number];
export type DepthSetting = 'auto' | Depth;

export const DEPTH_LABEL: Readonly<Record<Depth, string>> = { use: 'Use', reason: 'Reason', internals: 'Internals' };

/** What the model is told. */
export const DEPTH_PROMPT: Readonly<Record<Depth, string>> = {
  use: 'use. Ask what the code does or how a construct is used, in plain terms.',
  reason: 'reason. Ask why it works or why this choice fits, not only what it does.',
  internals: 'internals. Ask what happens underneath: memory, evaluation order, the runtime or the library.',
};

export function normalizeDepth(raw: unknown): DepthSetting {
  return DEPTHS.includes(raw as Depth) ? (raw as Depth) : 'auto';
}

const DECLARED: Readonly<Record<SelfLevel, number>> = { beginner: 0, intermediate: 1, advanced: 2 };
const STEP: Readonly<Record<LevelName, number>> = { 'needs-practice': -1, 'getting-there': 0, solid: 1 };

/**
 * The depth to ask at. Auto starts from the level they gave (Reason if none) and moves one step
 * with their results: deeper when solid, shallower when they need practice. With neither, there is
 * nothing to go on, and the model isn't told a depth.
 */
export function resolveDepth(
  setting: DepthSetting,
  learner: Pick<LearnerSummary, 'declared' | 'overall'> | undefined,
): Depth | undefined {
  if (setting !== 'auto') return setting;
  if (!learner?.declared && !learner?.overall) return undefined;
  const start = learner.declared ? DECLARED[learner.declared] : 1;
  const step = learner.overall ? STEP[learner.overall.level] : 0;
  return DEPTHS[Math.min(DEPTHS.length - 1, Math.max(0, start + step))];
}
