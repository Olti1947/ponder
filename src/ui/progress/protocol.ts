// What the extension and the progress tab say to each other. Pure: shared by the extension
// (Node) and the tab (browser); no `vscode`, no React.

import { Category, CATEGORIES } from '../../tutor/categories';
import { SelfLevel } from '../../tutor/learnerProfile';
import { Pattern } from '../../tutor/patterns';
import { ProgressStats } from '../../tutor/progressStats';

/** `declared`: the level the learner gave, if any. `patterns`: what their results show (`findPatterns`). */
export type ToProgress = { type: 'stats'; stats: ProgressStats; declared?: SelfLevel; patterns: Pattern[] };

export type FromProgress = { type: 'ready' } | { type: 'resetProfile' } | { type: 'setLevel' } | { type: 'mute'; category: Category };

/** Checks a message from the tab: the extension only acts on these exact shapes. */
export function parseFromProgress(raw: unknown): FromProgress | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { type, category } = raw as { type?: unknown; category?: unknown };
  if (type === 'mute') return CATEGORIES.includes(category as Category) ? { type, category: category as Category } : undefined;
  return type === 'ready' || type === 'resetProfile' || type === 'setLevel' ? { type } : undefined;
}
