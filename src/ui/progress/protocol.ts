// What the extension and the progress tab say to each other. Pure: shared by the extension
// (Node) and the tab (browser); no `vscode`, no React.

import { SelfLevel } from '../../tutor/learnerProfile';
import { ProgressStats } from '../../tutor/progressStats';

/** `declared`: the level the learner gave, if any. */
export type ToProgress = { type: 'stats'; stats: ProgressStats; declared?: SelfLevel };

export type FromProgress = { type: 'ready' } | { type: 'resetProfile' } | { type: 'setLevel' };

/** Checks a message from the tab: the extension only acts on these exact shapes. */
export function parseFromProgress(raw: unknown): FromProgress | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const type = (raw as { type?: unknown }).type;
  return type === 'ready' || type === 'resetProfile' || type === 'setLevel' ? { type } : undefined;
}
