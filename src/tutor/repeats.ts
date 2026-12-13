// Recognising a question Ponder already asked, even reworded. Pure: no `vscode`.
// The model is told about earlier questions, but a reworded question about the same thing can
// still slip through, especially when the code still has the problem; Ponder checks itself.

import { Category } from './categories';

/** An earlier question, as much as Ponder needs to recognise it again. */
export interface AskedBefore {
  /** Path relative to the workspace. */
  path: string;
  category: Category;
  concept: string;
  /** 1-based, inclusive, when it was asked (lines may have moved since). */
  anchor: { startLine: number; endLine: number };
  question: string;
}

const normalize = (concept: string) =>
  concept
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The same concept, ignoring case, spacing and punctuation. An empty concept matches nothing. */
export function sameConcept(a: string, b: string): boolean {
  const x = normalize(a);
  return x !== '' && x === normalize(b);
}

const overlaps = (a: { startLine: number; endLine: number }, b: { startLine: number; endLine: number }) =>
  a.startLine <= b.endLine && b.startLine <= a.endLine;

/**
 * The earlier question this one repeats, if any: in the same file, the same concept (anywhere),
 * or the same question type on overlapping lines.
 */
export function isRepeat(
  q: { category: Category; concept: string; anchor: { startLine: number; endLine: number } },
  path: string,
  before: readonly AskedBefore[],
): AskedBefore | undefined {
  return before.find(
    (b) => b.path === path && (sameConcept(b.concept, q.concept) || (b.category === q.category && overlaps(b.anchor, q.anchor))),
  );
}
