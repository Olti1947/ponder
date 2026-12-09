// Builds the text Ponder sends to the model for one analysis (SPEC §6). Pure: no `vscode` import.

import { structuredPatch } from 'diff';
import { Category } from '../tutor/categories';

/** A file this long or shorter is sent whole. */
export const MAX_WHOLE_FILE = 300;
/** In a longer file, about this many lines around the change are sent. */
export const WINDOW_LINES = 150;
/** The diff is shortened past this many lines, with a note saying so. */
const MAX_DIFF_LINES = 400;
const DIFF_CONTEXT = 2;

export interface ContextInput {
  /** Path relative to the workspace. */
  path: string;
  languageId: string;
  /** The text at the last analysis, and now. */
  before: string;
  after: string;
  /** 0-based lines of `after` that were added or edited (from `summarizeChange`). */
  addedLines: ReadonlySet<number>;
  /** Changed lines that were pasted or completed rather than typed. */
  pastedLines: number;
  /** Questions asked earlier this session, most recent last. */
  recentQuestions: readonly string[];
  /** Question categories the learner hasn't turned off, in priority order. */
  categories: readonly Category[];
  /** 1-based, inclusive: lines the learner selected and asked about. The window centres on them. */
  focus?: { startLine: number; endLine: number };
}

export interface AnalysisContext {
  /** The user message for the model. */
  prompt: string;
  /** 1-based, inclusive: the lines of the file the prompt shows. */
  window: { startLine: number; endLine: number };
  lineCount: number;
}

export function buildContext(input: ContextInput): AnalysisContext {
  const lines = splitLines(input.after);
  const lineCount = lines.length;
  const focus = input.focus && clampRange(input.focus, lineCount);
  const window = pickWindow(lineCount, focus ? [focus.startLine, focus.endLine] : changedLines(input));

  const width = String(window.endLine).length;
  const shown = lines
    .slice(window.startLine - 1, window.endLine)
    .map((text, i) => `${String(window.startLine + i).padStart(width)} | ${text}`)
    .join('\n');

  const parts = [
    `File: ${input.path} (${input.languageId}), lines ${window.startLine}–${window.endLine} of ${lineCount}.`,
    `<file>\n${escapeTags(shown)}\n</file>`,
    `What changed since the last question (unified diff):`,
    `<diff>\n${escapeTags(diffText(input))}\n</diff>`,
  ];
  parts.push(`Allowed categories: ${input.categories.join(', ')}.`);
  if (focus) {
    parts.push(
      `The learner selected lines ${focus.startLine}–${focus.endLine} and asked for a question about them. ` +
        `Ask about those lines, even if they didn't change.`,
    );
  }
  if (input.pastedLines > 0) {
    parts.push(
      `${input.pastedLines} of the changed lines were pasted or completed rather than typed. ` +
        `Ask whether the learner understands that code, not why they chose it.`,
    );
  }
  if (input.recentQuestions.length > 0) {
    const list = input.recentQuestions.map((q) => `- ${q}`).join('\n');
    parts.push(`Questions already asked this session (don't repeat them):\n${list}`);
  }
  return { prompt: parts.join('\n\n'), window, lineCount };
}

function clampRange(r: { startLine: number; endLine: number }, lineCount: number) {
  const startLine = Math.min(Math.max(1, r.startLine), lineCount);
  return { startLine, endLine: Math.min(Math.max(startLine, r.endLine), lineCount) };
}

/** Lines of the text; a final newline doesn't start another line. */
function splitLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 1-based lines of the new text where something changed: added lines, or where lines were removed. */
function changedLines(input: ContextInput): number[] {
  if (input.addedLines.size > 0) return [...input.addedLines].map((l) => l + 1).sort((a, b) => a - b);
  const patch = structuredPatch('', '', input.before, input.after, '', '', { context: 0 });
  return patch.hunks.map((h) => Math.max(1, h.newStart));
}

function pickWindow(lineCount: number, changed: number[]): { startLine: number; endLine: number } {
  if (lineCount <= MAX_WHOLE_FILE || changed.length === 0) {
    return lineCount <= MAX_WHOLE_FILE ? { startLine: 1, endLine: lineCount } : { startLine: 1, endLine: WINDOW_LINES };
  }
  const first = changed[0];
  const last = changed[changed.length - 1];
  // Centre on the change; if it's wider than the window, start at its first line.
  let start = last - first + 1 >= WINDOW_LINES ? first : Math.floor((first + last) / 2) - Math.floor(WINDOW_LINES / 2);
  start = Math.min(Math.max(1, start), lineCount - WINDOW_LINES + 1);
  return { startLine: start, endLine: start + WINDOW_LINES - 1 };
}

function diffText(input: ContextInput): string {
  const patch = structuredPatch(input.path, input.path, input.before, input.after, '', '', { context: DIFF_CONTEXT });
  const out: string[] = [];
  for (const h of patch.hunks) {
    out.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines);
  }
  if (out.length === 0) return '(no changes since the last question: ask about the code around the marked lines)';
  if (out.length <= MAX_DIFF_LINES) return out.join('\n');
  return [...out.slice(0, MAX_DIFF_LINES), `… diff shortened: ${out.length - MAX_DIFF_LINES} more lines not shown`].join('\n');
}

/** Code can't close the `<file>` or `<diff>` block early and pose as instructions. */
function escapeTags(text: string): string {
  return text.replace(/<\/(file|diff)>/gi, '<\\/$1>');
}
