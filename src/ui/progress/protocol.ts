// What the extension and the progress tab say to each other. Pure: shared by the extension
// (Node) and the tab (browser); no `vscode`, no React.

import { ProgressStats } from '../../tutor/progressStats';

export type ToProgress = { type: 'stats'; stats: ProgressStats };

export type FromProgress = { type: 'ready' } | { type: 'resetProfile' };

/** Checks a message from the tab: the extension only acts on these exact shapes. */
export function parseFromProgress(raw: unknown): FromProgress | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const type = (raw as { type?: unknown }).type;
  return type === 'ready' || type === 'resetProfile' ? { type } : undefined;
}
