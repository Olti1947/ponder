// When Ponder may consider asking (SPEC §5). Pure: no `vscode` import, so it is unit-testable.
// changeTracker.ts gathers the inputs and calls `gate`, then (only if that passes) `judgeChange`.

import { Timing } from '../settings';

export type SkipReason =
  | 'disabled'
  | 'not-code'
  | 'language'
  | 'excluded'
  | 'too-large'
  | 'debugging'
  | 'typing'
  | 'cooldown'
  | 'no-change'
  | 'mid-edit'
  | 'too-small';

export type Decision = { analyze: true; detail: string } | { analyze: false; reason: SkipReason; detail: string };

/** Cheap facts about the file and editor, checked before any diffing. */
export interface GateInput {
  enabled: boolean;
  languageId: string;
  /** `ponder.languages`; empty = every programming language. */
  languages: readonly string[];
  /** Matches `ponder.excludeGlobs`. */
  excluded: boolean;
  lineCount: number;
  debugging: boolean;
  msSinceLastEdit: number;
}

/** What changed since the last analysis. */
export interface ChangeInfo {
  changedLines: number;
  completedBlock: boolean;
  /** Unbalanced brackets, or an error on the line being edited. */
  midEdit: boolean;
}

/** Shared across files: the cooldown is "one question every N minutes", not per file. */
export interface PolicyState {
  lastQuestionAt?: number;
  dismissStreak: number;
}

export const INITIAL_STATE: PolicyState = { dismissStreak: 0 };

/** Ponder doesn't ask about prose or data unless the user lists the language in `ponder.languages`. */
const NON_CODE_LANGUAGES = new Set([
  'plaintext',
  'markdown',
  'json',
  'jsonc',
  'log',
  'csv',
  'tsv',
  'git-commit',
  'git-rebase',
  'scminput',
  'ignore',
]);

/** Above this, diffing and bracket scanning on every pause would cost too much. */
export const MAX_LINES = 10_000;

const BACK_OFF_AFTER = 3;

const skip = (reason: SkipReason, detail: string): Decision => ({ analyze: false, reason, detail });

/** A skip if Ponder shouldn't look at the change at all, otherwise undefined. */
export function gate(input: GateInput, state: PolicyState, timing: Timing, now: number): Decision | undefined {
  if (!input.enabled) return skip('disabled', 'Ponder is off');
  if (input.languages.length > 0) {
    if (!input.languages.includes(input.languageId)) return skip('language', `${input.languageId} is not in ponder.languages`);
  } else if (NON_CODE_LANGUAGES.has(input.languageId)) {
    return skip('not-code', `${input.languageId} is not code`);
  }
  if (input.excluded) return skip('excluded', 'file matches ponder.excludeGlobs');
  if (input.lineCount > MAX_LINES) return skip('too-large', `${input.lineCount} lines (limit ${MAX_LINES})`);
  if (input.debugging) return skip('debugging', 'a debug session is active');
  if (input.msSinceLastEdit < timing.pauseMs) return skip('typing', 'still typing');

  const left = cooldownLeftMs(state, timing, now);
  if (left > 0) {
    const backOff = state.dismissStreak >= BACK_OFF_AFTER ? ', doubled after 3 dismissals' : '';
    return skip('cooldown', `${formatDuration(left)} left${backOff}`);
  }
  return undefined;
}

export function judgeChange(change: ChangeInfo, timing: Timing): Decision {
  if (change.changedLines === 0) return skip('no-change', 'nothing changed since the last analysis');
  if (change.midEdit) return skip('mid-edit', 'unbalanced brackets or an error where you are typing');
  if (change.completedBlock) return { analyze: true, detail: `finished a block (${plural(change.changedLines)} changed)` };
  if (change.changedLines >= timing.minChangedLines) return { analyze: true, detail: `${plural(change.changedLines)} changed` };
  return skip('too-small', `${change.changedLines} of ${timing.minChangedLines} lines changed`);
}

/** The cooldown, doubled after 3 dismissals in a row (auto back-off). */
export function effectiveCooldownMs(state: PolicyState, timing: Timing): number {
  return state.dismissStreak >= BACK_OFF_AFTER ? timing.cooldownMs * 2 : timing.cooldownMs;
}

export function cooldownLeftMs(state: PolicyState, timing: Timing, now: number): number {
  if (state.lastQuestionAt === undefined) return 0;
  return Math.max(0, state.lastQuestionAt + effectiveCooldownMs(state, timing) - now);
}

/** A question was shown: the cooldown starts now. */
export function recordQuestion(state: PolicyState, now: number): PolicyState {
  return { ...state, lastQuestionAt: now };
}

export function recordDismissal(state: PolicyState): PolicyState {
  return { ...state, dismissStreak: state.dismissStreak + 1 };
}

export function recordAnswer(state: PolicyState): PolicyState {
  return { ...state, dismissStreak: 0 };
}

function plural(lines: number): string {
  return lines === 1 ? '1 line' : `${lines} lines`;
}

function formatDuration(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
