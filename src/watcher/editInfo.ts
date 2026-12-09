// Facts about one document change event. Pure: no `vscode` import.

/** One entry of `TextDocumentChangeEvent.contentChanges`, with lines from before the edit. */
export interface EditRange {
  startLine: number;
  endLine: number;
  text: string;
}

/** One event made of this many separate edits is a formatter, replace-all or rename. */
export const MANY_EDITS = 10;
/**
 * One change inserting this many non-blank lines is a paste or an accepted completion. Typing
 * inserts at most one (Enter between auto-closed braces adds a second, but it's blank).
 */
export const PASTE_LINES = 2;

const newlines = (s: string) => s.split('\n').length - 1;

/**
 * The line each edit ends on, in the document after the event. Ranges in one event refer to
 * the text before it and arrive in no fixed order, so each is shifted by the edits above it.
 */
export function linesAfterEdit(edits: readonly EditRange[]): number[] {
  let offset = 0;
  return [...edits]
    .sort((a, b) => a.startLine - b.startLine)
    .map((e) => {
      const inserted = newlines(e.text);
      const line = e.startLine + offset + inserted;
      offset += inserted - (e.endLine - e.startLine);
      return line;
    });
}

/**
 * A reload from disk (git checkout, revert, a change made outside VS Code) or a formatter,
 * replace-all or rename: not code the learner wrote or chose, so it shouldn't count as their
 * change. Pastes and completions are not external: the learner put that code there on purpose.
 * A reload is the only change that leaves the document matching the file on disk.
 */
export function isExternalEdit(edits: readonly EditRange[], dirtyAfter: boolean, undoOrRedo = false): boolean {
  // Undo back to the saved text also leaves it clean, but that's the learner's own editing.
  return (!dirtyAfter && !undoOrRedo) || edits.length >= MANY_EDITS;
}

const nonBlankLines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');

/**
 * The lines (trimmed) a paste or accepted completion in this event inserted, so the question
 * can be about understanding the code rather than why the learner chose it.
 */
export function pastedLines(edits: readonly EditRange[]): string[] {
  return edits.flatMap((e) => {
    const lines = nonBlankLines(e.text);
    return lines.length >= PASTE_LINES ? lines : [];
  });
}

/**
 * The pasted lines that are new to the file. A line that also appears elsewhere in it (more
 * times than the paste added) was copied or moved from the learner's own code.
 */
export function newPastedLines(edits: readonly EditRange[], textAfter: string): string[] {
  const pasted = pastedLines(edits);
  if (pasted.length === 0) return [];
  const inPaste = countLines(pasted);
  const inFile = countLines(nonBlankLines(textAfter).filter((l) => inPaste.has(l)));
  return pasted.filter((l) => (inFile.get(l) ?? 0) <= (inPaste.get(l) ?? 0));
}

function countLines(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1);
  return counts;
}

/**
 * How many of the changed lines still read as they were pasted. A pasted line the learner has
 * since edited no longer matches, so it counts as their own.
 */
export function countPasted(text: string, addedLines: ReadonlySet<number>, pasted: ReadonlySet<string>): number {
  if (pasted.size === 0) return 0;
  const lines = text.split('\n');
  let count = 0;
  for (const i of addedLines) {
    const line = lines[i]?.trim();
    if (line && pasted.has(line)) count++;
  }
  return count;
}
