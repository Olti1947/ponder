import { describe, expect, it } from 'vitest';
import { AskedBefore, isRepeat, sameConcept } from '../../src/tutor/repeats';

const before: AskedBefore = {
  path: 'roster.py',
  category: 'bug',
  concept: 'mutable default arguments',
  anchor: { startLine: 1, endLine: 3 },
  question: 'What happens to `roster` on the second call?',
};

describe('sameConcept', () => {
  it('ignores case, spacing and punctuation', () => {
    expect(sameConcept('Mutable default-arguments', 'mutable  default arguments')).toBe(true);
    expect(sameConcept('mutable default arguments', 'default argument evaluation')).toBe(false);
  });

  it('never matches an empty concept', () => {
    expect(sameConcept('', '')).toBe(false);
    expect(sameConcept('  ', 'x')).toBe(false);
  });
});

describe('isRepeat', () => {
  it('is a repeat: same file and same concept, anywhere in the file', () => {
    const q = { category: 'concept' as const, concept: 'Mutable default arguments', anchor: { startLine: 20, endLine: 22 } };
    expect(isRepeat(q, 'roster.py', [before])).toBe(before);
  });

  it('is a repeat: same file, same question type, overlapping lines', () => {
    const q = { category: 'bug' as const, concept: 'shared list state', anchor: { startLine: 3, endLine: 5 } };
    expect(isRepeat(q, 'roster.py', [before])).toBe(before);
  });

  it('is new: another concept on other lines', () => {
    const q = { category: 'bug' as const, concept: 'string formatting', anchor: { startLine: 8, endLine: 9 } };
    expect(isRepeat(q, 'roster.py', [before])).toBeUndefined();
  });

  it('is new: another question type on the same lines', () => {
    const q = { category: 'naming' as const, concept: 'function names', anchor: { startLine: 1, endLine: 1 } };
    expect(isRepeat(q, 'roster.py', [before])).toBeUndefined();
  });

  it('is new: the same concept in another file', () => {
    const q = { category: 'bug' as const, concept: 'mutable default arguments', anchor: { startLine: 1, endLine: 3 } };
    expect(isRepeat(q, 'other.py', [before])).toBeUndefined();
  });

  it('is new when nothing was asked before', () => {
    expect(isRepeat({ category: 'bug', concept: 'x', anchor: { startLine: 1, endLine: 1 } }, 'a.py', [])).toBeUndefined();
  });
});
