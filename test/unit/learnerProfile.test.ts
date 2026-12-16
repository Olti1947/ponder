import { describe, expect, it } from 'vitest';
import { learnerSummary, parseSelfLevel, SELF_LEVEL_LABEL } from '../../src/tutor/learnerProfile';
import { ResultRecord, ResultValue } from '../../src/tutor/resultRecord';
import { Category } from '../../src/tutor/categories';
import { Area } from '../../src/tutor/areas';

const base: ResultRecord = {
  area: 'control-flow',
  concept: 'loop bounds',
  detail: 'i <= len(xs) reads past the end',
  category: 'edge_case',
  severity: 'info',
  trigger: 'auto',
  result: 'yes',
  firstResult: 'yes',
  answers: 1,
  hints: 0,
  reviewSuggested: false,
  fixedAfter: false,
  pasted: false,
  language: 'python',
  week: '2026-W51',
  disputed: false,
};
const now = new Date(Date.UTC(2026, 11, 16));
const many = (n: number, result: ResultValue, category: Category, area: Area): ResultRecord[] =>
  Array.from({ length: n }, () => ({ ...base, result, firstResult: result, category, area }));

describe('parseSelfLevel', () => {
  it('keeps the three levels and drops anything else', () => {
    expect(parseSelfLevel('beginner')).toBe('beginner');
    expect(parseSelfLevel('advanced')).toBe('advanced');
    expect(parseSelfLevel('expert')).toBeUndefined();
    expect(parseSelfLevel(undefined)).toBeUndefined();
    expect(SELF_LEVEL_LABEL.intermediate).toBe('Intermediate');
  });
});

describe('learnerSummary: what the model is told about the learner', () => {
  it('is nothing when there is nothing to say', () => {
    expect(learnerSummary([], undefined, now)).toBeUndefined();
    expect(learnerSummary(many(2, 'yes', 'bug', 'state'), undefined, now)).toBeUndefined();
  });

  it('includes the self-declared level on its own', () => {
    expect(learnerSummary([], 'beginner', now)).toEqual({ declared: 'beginner', weak: [], solid: [] });
  });

  it('the overall level from results, with how many answers it rests on', () => {
    const s = learnerSummary(many(4, 'yes', 'bug', 'state'), undefined, now);
    expect(s?.overall).toEqual({ level: 'solid', answers: 4 });
  });

  it('names weak and solid topics, question types and areas alike, weakest and strongest first', () => {
    const records = [
      ...many(3, 'no', 'edge_case', 'control-flow'),
      ...many(3, 'yes', 'naming', 'readability'),
      ...many(3, 'partly', 'concept', 'types'), // Getting there: neither weak nor solid
    ];
    const s = learnerSummary(records, 'intermediate', now)!;
    expect(s.weak).toEqual(['edge cases', 'control flow']);
    expect(s.solid).toEqual(['naming', 'naming and readability']);
  });

  it('at most 3 of each, and the same name only once', () => {
    const records = [
      ...many(3, 'no', 'security', 'security'),
      ...many(3, 'no', 'bug', 'state'),
      ...many(3, 'no', 'edge_case', 'errors'),
    ];
    const s = learnerSummary(records, undefined, now)!;
    expect(s.weak).toHaveLength(3);
    expect(s.weak.filter((w) => w === 'security')).toHaveLength(1);
  });

  it('carries only labels: never concepts, details, counts or code', () => {
    const text = JSON.stringify(learnerSummary(many(5, 'no', 'edge_case', 'control-flow'), 'beginner', now));
    expect(text).not.toContain('loop bounds');
    expect(text).not.toContain('len(xs)');
    expect(text).not.toContain('python');
  });
});
