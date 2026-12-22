// The learner's goal for the session (SPEC §6, §9): "I'm learning recursion". Their own words,
// so Ponder tidies them before they go anywhere. Pure: no `vscode`.

/** A sentence, not an essay: enough for "Understand how React effects clean up". */
export const MAX_GOAL_CHARS = 100;

/** Control characters, and invisible ones (zero-width, direction overrides) that can hide text. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

/** The goal as Ponder keeps it, or `undefined` for none (empty, blank, or not text). */
export function normalizeGoal(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const goal = raw.replace(/\s+/g, ' ').replace(HIDDEN, '').replace(/ {2,}/g, ' ').trim().slice(0, MAX_GOAL_CHARS).trim();
  return goal || undefined;
}
