// The question shown in the editor: where it is, how it follows edits, and its wording in the
// CodeLens and hover (SPEC §9). Pure: no `vscode` import.

import { escapeMarkdown } from '../ui/statusBarView';
import { EditRange } from '../watcher/editInfo';
import { CATEGORY_LABEL, stopAskingLabel } from './categories';
import { Question } from '../llm/prompts';

/** 0-based, inclusive line range in the current document. */
export interface LineSpan {
  start: number;
  end: number;
}

/** An edit as VS Code reports it, with the column it starts at (lines and text from before the edit). */
export interface Edit extends EditRange {
  startChar: number;
  endChar: number;
}

const newlines = (s: string) => s.split('\n').length - 1;
/** Lines compare without surrounding whitespace: re-indenting doesn't make a question stale. */
const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((line, i) => line.trim() === b[i].trim());

/**
 * Where the question's lines are after an edit, or `'stale'` when the edit changed them.
 * Edits above move the span; edits below don't touch it. Pressing Enter at the very start of
 * its first line pushes it down rather than changing it. Anything else that overlaps the span
 * is checked against the text: if the lines still read the same (say, re-indented), it stays.
 */
export function followEdits(
  span: LineSpan,
  spanText: readonly string[],
  edits: readonly Edit[],
  linesAfter: readonly string[],
): LineSpan | 'stale' {
  let { start, end } = span;
  let touched = false;
  // Bottom-up, so each edit's lines still refer to the text before it, as VS Code reports them.
  for (const e of [...edits].sort((a, b) => b.startLine - a.startLine || b.startChar - a.startChar)) {
    const delta = newlines(e.text) - (e.endLine - e.startLine);
    const empty = e.startLine === e.endLine && e.startChar === e.endChar;
    const pushesDown = empty && e.startLine === start && e.startChar === 0 && e.text.endsWith('\n');
    // A range ending at column 0 of the first line (deleting the line above) doesn't touch it.
    const before = e.endLine < start || (e.endLine === start && e.endChar === 0 && !empty);
    if (e.startLine > end) continue;
    if (before || pushesDown) {
      start += delta;
      end += delta;
    } else {
      touched = true;
      end += delta;
    }
  }
  if (end < start || start < 0) return 'stale';
  if (touched && !same(spanText, linesAfter.slice(start, end + 1))) return 'stale';
  return { start, end };
}

/** The CodeLens above the question. */
export function codeLensTitle(q: Question): string {
  return `🦉 Ponder has a question · ${CATEGORY_LABEL[q.category]}`;
}

/** The CodeLens's tooltip: the question itself, as plain text. */
export function codeLensTooltip(q: Question): string {
  return q.question;
}

/**
 * The hover on the question's lines. The question comes from a model, so it is escaped: it
 * can't add links to this trusted hover, whose only commands are Ponder's own.
 */
export function hoverMarkdown(q: Question): string {
  const concept = q.concept ? ` · ${escapeMarkdown(q.concept)}` : '';
  return (
    `**🦉 Ponder · ${CATEGORY_LABEL[q.category]}**${concept}\n\n` +
    `${escapeMarkdown(q.question)}\n\n` +
    '[Show question](command:ponder.showQuestion) · [Dismiss](command:ponder.dismissQuestion) · ' +
    `[${stopAskingLabel(q.category)}](command:ponder.muteCategory)`
  );
}

/** The CodeLens for an offer, when Ponder isn't sure the code is finished (SPEC §5). */
export const OFFER_TITLE = '🦉 Ready for a question?';
