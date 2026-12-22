import { describe, expect, it } from 'vitest';
import { MAX_GOAL_CHARS, normalizeGoal } from '../../src/tutor/sessionGoal';

describe('normalizeGoal', () => {
  it('keeps what they typed, tidied', () => {
    expect(normalizeGoal("  I'm learning\n  recursion  ")).toBe("I'm learning recursion");
  });

  it('treats empty or blank as no goal', () => {
    expect(normalizeGoal('')).toBeUndefined();
    expect(normalizeGoal('   \n\t')).toBeUndefined();
    expect(normalizeGoal(undefined)).toBeUndefined();
    expect(normalizeGoal(42)).toBeUndefined();
  });

  it(`cuts it to ${MAX_GOAL_CHARS} characters`, () => {
    expect(normalizeGoal('x'.repeat(500))).toHaveLength(MAX_GOAL_CHARS);
  });

  it('drops control and invisible characters', () => {
    expect(normalizeGoal('loops\u0000\u0007 and\u200b\u202e sets')).toBe('loops and sets');
  });
});
