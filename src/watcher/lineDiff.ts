// Line diff between the text at the last analysis and now. Pure: no `vscode` import.

import { diffLines } from 'diff';

export interface ChangeSummary {
  /** Edited lines count once; a replaced block counts its larger side. */
  changedLines: number;
  /** 0-based line numbers in the new text that were added or edited. */
  addedLines: Set<number>;
}

/** Beyond this many edits the diff gives up; the change is then simply "large". */
const MAX_EDIT_LENGTH = 2_000;

export function summarizeChange(before: string, after: string): ChangeSummary {
  if (before === after) return { changedLines: 0, addedLines: new Set() };

  // Without this, `}` and `}\n` are different lines, so typing after a last line that has no
  // newline (every untitled file) would mark that line as changed.
  const withNewline = (s: string) => (s === '' || s.endsWith('\n') ? s : s + '\n');
  const parts = diffLines(withNewline(before), withNewline(after), { maxEditLength: MAX_EDIT_LENGTH });
  if (!parts) return { changedLines: MAX_EDIT_LENGTH, addedLines: new Set() };

  let changedLines = 0;
  const addedLines = new Set<number>();
  let line = 0; // current line in `after`
  let removedRun = 0; // removed lines just before this part, still to pair with added ones

  for (const part of parts) {
    const count = part.count ?? 0;
    if (part.removed) {
      removedRun += count;
      continue;
    }
    if (part.added) {
      for (let i = 0; i < count; i++) addedLines.add(line + i);
      changedLines += Math.max(count, removedRun);
      removedRun = 0;
    } else {
      changedLines += removedRun;
      removedRun = 0;
    }
    line += count;
  }
  return { changedLines: changedLines + removedRun, addedLines };
}
