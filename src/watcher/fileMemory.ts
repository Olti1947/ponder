// Remembers what Ponder knew about a file after its editor document closes, so that a document
// that closes and reopens doesn't lose changes Ponder hasn't looked at yet. Pure: no `vscode`.
//
// VS Code closes and reopens a document when its language changes, when an untitled file is
// saved under a name (Save As), and when a file is renamed or moved.

/** How long a closed file is remembered. */
export const KEEP_MS = 10 * 60_000;
/** At most this many closed files are remembered; the oldest go first. */
export const MAX_REMEMBERED = 50;
/** A file reopened under another name this soon after closing, with the same text, moved (Save As, rename). */
export const MOVE_MS = 5_000;

export interface Closed<T> {
  /** The document's URI, as a string. */
  key: string;
  /** The text when it closed. */
  text: string;
  closedAt: number;
  state: T;
}

/**
 * The remembered file a newly opened document continues, if any:
 * - the same file with the same text (a language change, or a tab closed and reopened);
 * - another file closed moments ago with the same, non-empty text (Save As, rename, move).
 * The same file with different text changed outside the editor meanwhile: it starts fresh,
 * so that change isn't counted as the learner's.
 */
export function pickResume<T>(closed: Iterable<Closed<T>>, key: string, text: string, now: number): Closed<T> | undefined {
  let moved: Closed<T> | undefined;
  for (const c of closed) {
    if (now - c.closedAt > KEEP_MS) continue;
    if (c.key === key) {
      if (c.text === text) return c;
      continue; // this path changed while closed; another file may have just moved here (Save As over it)
    }
    if (text !== '' && c.text === text && now - c.closedAt <= MOVE_MS && (!moved || c.closedAt > moved.closedAt)) moved = c;
  }
  return moved;
}

/** Forgets files closed too long ago, and the oldest beyond `MAX_REMEMBERED`. */
export function prune<T>(closed: Map<string, Closed<T>>, now: number): void {
  for (const [key, c] of closed) {
    if (now - c.closedAt > KEEP_MS) closed.delete(key);
  }
  const byAge = [...closed.values()].sort((a, b) => a.closedAt - b.closedAt);
  for (const c of byAge.slice(0, Math.max(0, byAge.length - MAX_REMEMBERED))) closed.delete(c.key);
}
