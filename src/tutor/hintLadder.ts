// The hint ladder (SPEC §3): the question's own hints, one at a time. Pure: no `vscode`.
// The model writes them with the question (nudge → concept to look up → exact spot, never
// the fix), so a hint needs no extra model call.

export interface HintStep {
  /** 0-based position on the ladder. */
  index: number;
  text: string;
  /** "Hint 1 of 3". */
  label: string;
}

/** The next hint after `shown` hints, or `undefined` once they are all shown. */
export function nextHint(hints: readonly string[], shown: number): HintStep | undefined {
  if (shown < 0 || shown >= hints.length) return undefined;
  return { index: shown, text: hints[shown], label: `Hint ${shown + 1} of ${hints.length}` };
}

/** How many hints are still to come. */
export function hintsLeft(hints: readonly string[], shown: number): number {
  return Math.max(0, hints.length - Math.max(0, shown));
}
