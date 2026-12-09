// Line diff between the text at the last analysis and now. Pure: no `vscode` import.

import { diffArrays } from 'diff';

export interface ChangeSummary {
  /** Edited lines count once; a replaced block counts its larger side. Whitespace doesn't count. */
  changedLines: number;
  /** 0-based line numbers in the new text that were added or edited. */
  addedLines: Set<number>;
}

/** Beyond this many edits the diff gives up; the change is then simply "large". */
const MAX_EDIT_LENGTH = 2_000;

interface CodeLine {
  /** The line with whitespace removed, or only its trailing whitespace if indentation matters. */
  key: string;
  /** 0-based line number in the text. */
  line: number;
}

/**
 * Lines with code on them, compared without whitespace: blank lines, re-indenting, trailing
 * spaces and spacing inside a line (`a+b` → `a + b`) aren't worth a question. Where
 * indentation is syntax (Python), moving a line in or out of a block changes the code, so
 * the leading whitespace stays.
 */
function codeLines(text: string, indentMatters: boolean): CodeLine[] {
  const out: CodeLine[] = [];
  text.split('\n').forEach((raw, line) => {
    if (raw.trim() === '') return;
    const indent = indentMatters ? (/^[ \t]*/.exec(raw)?.[0] ?? '') : '';
    out.push({ key: indent + raw.replace(/\s+/g, ''), line });
  });
  return out;
}

/**
 * What changed between the text at the last analysis and now, ignoring whitespace-only edits.
 * `indentMatters` is true for languages where indentation is syntax (see `indentMatters()`).
 */
export function summarizeChange(before: string, after: string, indentMatters = false): ChangeSummary {
  if (before === after) return { changedLines: 0, addedLines: new Set() };

  const oldLines = codeLines(before, indentMatters);
  const newLines = codeLines(after, indentMatters);
  const parts = diffArrays(oldLines, newLines, {
    comparator: (a, b) => a.key === b.key,
    maxEditLength: MAX_EDIT_LENGTH,
  });
  if (!parts) return { changedLines: MAX_EDIT_LENGTH, addedLines: new Set() };

  let changedLines = 0;
  const addedLines = new Set<number>();
  let removedRun = 0; // removed lines just before this part, still to pair with added ones

  for (const part of parts) {
    if (part.removed) {
      removedRun += part.value.length;
      continue;
    }
    if (part.added) {
      for (const l of part.value) addedLines.add(l.line);
      changedLines += Math.max(part.value.length, removedRun);
    } else {
      changedLines += removedRun;
    }
    removedRun = 0;
  }
  return { changedLines: changedLines + removedRun, addedLines };
}
