// When Ponder may consider asking (SPEC §5). Pure: no `vscode` import, so it is unit-testable.
// changeTracker.ts gathers the inputs and calls `gate`, then (only if that passes) `judgeChange`.
// Three outcomes: analyze (a clear case), offer (unsure: ask "Ready for a question?" and call
// the model only if the learner accepts), or skip.

import { Timing } from '../settings';

export type SkipReason =
  | 'disabled'
  | 'not-code'
  | 'language'
  | 'excluded'
  | 'too-large'
  | 'debugging'
  | 'answering'
  | 'typing'
  | 'cooldown'
  | 'no-change'
  | 'offered-recently'
  | 'too-small';

export type Decision =
  | { action: 'analyze'; detail: string }
  | { action: 'offer'; detail: string }
  | { action: 'skip'; reason: SkipReason; detail: string };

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
  /** The learner is answering a question (answered or took a hint, not finished): a new one would replace it. */
  answering: boolean;
  msSinceLastEdit: number;
}

/** What changed since the last analysis. */
export interface ChangeInfo {
  changedLines: number;
  completedBlock: boolean;
  /** Unbalanced brackets, or an error on the line being edited. A cheap guess, so it leads to an offer. */
  midEdit: boolean;
  /** A new block at the end of the file that may still be growing (Python). */
  openBlockAtEnd: boolean;
}

/** Shared across files: the cooldown is "one question every N minutes", not per file. */
export interface PolicyState {
  lastQuestionAt?: number;
  /** An ignored offer doesn't start the cooldown, but there is at most one offer per cooldown window. */
  lastOfferAt?: number;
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

const skip = (reason: SkipReason, detail: string): Decision => ({ action: 'skip', reason, detail });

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
  if (input.answering) return skip('answering', 'you are answering a question');
  if (input.msSinceLastEdit < timing.pauseMs) return skip('typing', 'still typing');

  const left = cooldownLeftMs(state, timing, now);
  if (left > 0) {
    const backOff = state.dismissStreak >= BACK_OFF_AFTER ? ', doubled after 3 dismissals' : '';
    return skip('cooldown', `${formatDuration(left)} left${backOff}`);
  }
  return undefined;
}

export function judgeChange(change: ChangeInfo, timing: Timing, state: PolicyState, now: number): Decision {
  const { changedLines } = change;
  const enough = changedLines >= timing.minChangedLines;
  const tooSmall = () => skip('too-small', `${changedLines} of ${timing.minChangedLines} lines changed`);

  if (changedLines === 0) return skip('no-change', 'nothing changed since the last analysis');
  // Brackets don't balance or there's an error where they typed: maybe unfinished, maybe a
  // quirk of the heuristics. Worth asking only if the change is big enough anyway.
  if (change.midEdit) {
    return enough ? offer(state, timing, now, `${plural(changedLines)} changed, but it may be unfinished`) : tooSmall();
  }
  if (change.completedBlock) return { action: 'analyze', detail: `finished a block (${plural(changedLines)} changed)` };
  if (enough) return { action: 'analyze', detail: `${plural(changedLines)} changed` };
  if (change.openBlockAtEnd) return offer(state, timing, now, 'a new block at the end of the file, maybe unfinished');
  return tooSmall();
}

function offer(state: PolicyState, timing: Timing, now: number, detail: string): Decision {
  if (state.lastOfferAt !== undefined && now - state.lastOfferAt < effectiveCooldownMs(state, timing)) {
    return skip('offered-recently', 'one offer per cooldown window');
  }
  return { action: 'offer', detail };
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

/** "Ready for a question?" was shown. Accepting it counts as a question (`recordQuestion`). */
export function recordOffer(state: PolicyState, now: number): PolicyState {
  return { ...state, lastOfferAt: now };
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
