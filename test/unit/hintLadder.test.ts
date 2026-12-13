import { describe, expect, it } from 'vitest';
import { hintsLeft, nextHint } from '../../src/tutor/hintLadder';

const hints = ['Try `0 / 0` in your head.', 'Look up division by zero.', 'Line 5 divides by `len(nums)`.'];

describe('hintLadder', () => {
  it('gives the hints in order: nudge, concept, exact spot', () => {
    expect(nextHint(hints, 0)).toEqual({ index: 0, text: hints[0], label: 'Hint 1 of 3' });
    expect(nextHint(hints, 1)).toEqual({ index: 1, text: hints[1], label: 'Hint 2 of 3' });
    expect(nextHint(hints, 2)).toEqual({ index: 2, text: hints[2], label: 'Hint 3 of 3' });
  });

  it('has nothing more after the last hint', () => {
    expect(nextHint(hints, 3)).toBeUndefined();
    expect(hintsLeft(hints, 3)).toBe(0);
  });

  it('counts the hints that are left', () => {
    expect(hintsLeft(hints, 0)).toBe(3);
    expect(hintsLeft(hints, 2)).toBe(1);
  });

  it('labels a shorter ladder by its own length', () => {
    expect(nextHint(['only one'], 0)?.label).toBe('Hint 1 of 1');
  });

  it('has no hints when the question came without any', () => {
    expect(nextHint([], 0)).toBeUndefined();
    expect(hintsLeft([], 0)).toBe(0);
  });

  it('never goes negative or past the end for odd counts', () => {
    expect(hintsLeft(hints, 7)).toBe(0);
    expect(nextHint(hints, -1)).toBeUndefined();
  });
});
