// Facts about one document change event. Pure: no `vscode` import.

/** One entry of `TextDocumentChangeEvent.contentChanges`, with lines from before the edit. */
export interface EditRange {
  startLine: number;
  endLine: number;
  text: string;
}

/** A change event touching this many lines, or made of this many edits, wasn't typed by hand. */
export const BULK_LINES = 10;
/**
 * One change inserting this many lines is a paste or an accepted completion. Typing inserts
 * at most two at once (Enter between auto-closed braces). Multi-line snippets count too.
 */
export const PASTE_LINES = 3;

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
 * A paste, an accepted AI completion, a reload from disk (git checkout), a formatter or a
 * replace-all: code the learner didn't type, which shouldn't count as their change.
 */
export function isBulkEdit(edits: readonly EditRange[]): boolean {
  if (edits.length >= BULK_LINES) return true;
  if (edits.some((e) => newlines(e.text) >= PASTE_LINES)) return true;
  const lines = edits.reduce((sum, e) => sum + Math.max(newlines(e.text), e.endLine - e.startLine), 0);
  return lines >= BULK_LINES;
}
