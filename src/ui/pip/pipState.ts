// Which Pip to show when. Pure: no `vscode`, no React.

import type { PanelState } from '../panel/protocol';

/** The six states of design/owl.py, and `portrait`: its default pose, for the page headers. */
export type PipState = 'portrait' | 'idle' | 'think' | 'ask' | 'hint' | 'yay' | 'snooze';

/** `ponder.mascot`. Static: the poses without motion. Off: no Pip anywhere. */
export const MASCOTS = ['animated', 'static', 'off'] as const;
export type Mascot = (typeof MASCOTS)[number];

export function normalizeMascot(raw: unknown): Mascot {
  return MASCOTS.includes(raw as Mascot) ? (raw as Mascot) : 'animated';
}

/** Pip's reaction to a checked answer, next to the verdict. */
export const VERDICT_PIP = { yes: 'yay', partly: 'hint', no: 'ask' } as const satisfies Record<string, PipState>;

/**
 * The Pip at the top of the side panel: what Ponder is doing now. Reactions to answers happen
 * next to the verdict, so up here Pip goes back to watching.
 */
export function panelPip(s: PanelState): { state: PipState; hint?: number } {
  if (s.status.kind === 'off') return { state: 'snooze' };
  if (s.checking || s.thinking) return { state: 'think' };
  const last = s.messages.at(-1);
  if (last?.kind === 'hint') return { state: 'hint', hint: s.messages.filter((m) => m.kind === 'hint').length };
  // Just the question so far, waiting for an answer.
  if (s.messages.length === 1 && s.canAnswer) return { state: 'ask' };
  return { state: 'idle' };
}
