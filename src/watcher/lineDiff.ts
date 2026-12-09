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

  const moved = movedLines(parts);
  let changedLines = 0;
  const addedLines = new Set<number>();
  let removedRun = 0; // removed lines just before this part, still to pair with added ones

  for (const part of parts) {
    const kept = part.value.filter((l) => !moved.has(l));
    if (part.removed) {
      removedRun += kept.length;
      continue;
    }
    if (part.added) {
      for (const l of kept) addedLines.add(l.line);
      changedLines += Math.max(kept.length, removedRun);
    } else {
      changedLines += removedRun;
    }
    removedRun = 0;
  }
  return { changedLines: changedLines + removedRun, addedLines };
}

type Part = { added?: boolean; removed?: boolean; value: CodeLine[] };

const hasWord = (l: CodeLine) => /[\p{L}\p{N}]/u.test(l.key);

/**
 * Lines removed in one place and added unchanged in another: code the learner moved (cut and
 * paste, drag), not code they changed. A line without a letter or digit (`}`) counts as moved
 * only in a removed or added run that has moved code in it, so a `}` deleted in one place can't
 * hide the `}` of a new block. An edited line inside a moved block counts its old and new text.
 */
function movedLines(parts: readonly Part[]): Set<CodeLine> {
  const moved = new Set<CodeLine>();
  pair(parts, moved, hasWord);
  pair(parts, moved, (l, lines) => !hasWord(l) && lines.some((other) => moved.has(other)));
  return moved;
}

/** Marks removed and added lines with equal text, both passing `eligible`, as moved. */
function pair(parts: readonly Part[], moved: Set<CodeLine>, eligible: (l: CodeLine, run: CodeLine[]) => boolean) {
  const removed = new Map<string, CodeLine[]>();
  for (const part of parts.filter((p) => p.removed)) {
    part.value.forEach((l) => {
      if (!moved.has(l) && eligible(l, part.value)) removed.set(l.key, [...(removed.get(l.key) ?? []), l]);
    });
  }
  const matches: CodeLine[] = [];
  for (const part of parts.filter((p) => p.added)) {
    part.value.forEach((l) => {
      if (moved.has(l) || !eligible(l, part.value)) return;
      const match = removed.get(l.key)?.shift();
      if (match) matches.push(match, l);
    });
  }
  // Added together, so a pairing in this pass doesn't make a neighbour eligible mid-pass.
  for (const l of matches) moved.add(l);
}
