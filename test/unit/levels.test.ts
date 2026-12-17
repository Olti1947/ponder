import { describe, expect, it } from 'vitest';
import { assess, LEVEL_LABEL, MIN_LEVEL_ANSWERS, MIN_TREND_ANSWERS, scoreOf, TREND_LABEL, weeksBetween } from '../../src/tutor/levels';
import { ResultRecord, ResultValue } from '../../src/tutor/resultRecord';

const base: ResultRecord = {
  area: 'control-flow',
  concept: 'loop bounds',
  detail: '',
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
const rec = (result: ResultValue, more: Partial<ResultRecord> = {}): ResultRecord => ({
  ...base,
  result,
  firstResult: result,
  answers: ['yes', 'partly', 'no'].includes(result) ? 1 : 0,
  ...more,
});
/** Wednesday of 2026-W51. */
const now = new Date(Date.UTC(2026, 11, 16));

describe('scoreOf: one checked answer, 0 to 1', () => {
  it('right first try without hints is 1', () => {
    expect(scoreOf(rec('yes'))).toBe(1);
  });

  it('right loses 0.15 per hint and per extra try, never below 0.5', () => {
    expect(scoreOf(rec('yes', { hints: 1 }))).toBeCloseTo(0.85);
    expect(scoreOf(rec('yes', { answers: 2, hints: 1 }))).toBeCloseTo(0.7);
    expect(scoreOf(rec('yes', { answers: 3, hints: 3 }))).toBe(0.5);
  });

  it('partly right is 0.5, losing 0.1 per hint, never below 0.25', () => {
    expect(scoreOf(rec('partly'))).toBe(0.5);
    expect(scoreOf(rec('partly', { hints: 1 }))).toBeCloseTo(0.4);
    expect(scoreOf(rec('partly', { hints: 3 }))).toBe(0.25);
  });

  it('not quite is 0', () => {
    expect(scoreOf(rec('no', { hints: 2 }))).toBe(0);
  });

  it('Not now, unanswered and disputed results have no score', () => {
    expect(scoreOf(rec('dismissed'))).toBeUndefined();
    expect(scoreOf(rec('unanswered'))).toBeUndefined();
    expect(scoreOf(rec('yes', { disputed: true }))).toBeUndefined();
  });
});

describe('weeksBetween', () => {
  it('counts ISO weeks, across a year boundary', () => {
    expect(weeksBetween('2026-W51', '2026-W51')).toBe(0);
    expect(weeksBetween('2026-W48', '2026-W51')).toBe(3);
    expect(weeksBetween('2026-W52', '2027-W02')).toBe(3); // 2026 has 53 ISO weeks
  });
});

describe('level', () => {
  it(`needs ${MIN_LEVEL_ANSWERS} checked answers, and says how many so far`, () => {
    const a = assess([rec('yes'), rec('yes'), rec('dismissed'), rec('no', { disputed: true })], now);
    expect(a.level).toBeUndefined();
    expect(a.levelNote).toBe(`needs ${MIN_LEVEL_ANSWERS} answers · has 2`);
  });

  it('Solid, Getting there, Needs practice', () => {
    expect(assess([rec('yes'), rec('yes'), rec('yes', { hints: 1 })], now).level?.level).toBe('solid');
    expect(assess([rec('yes'), rec('partly'), rec('no')], now).level?.level).toBe('getting-there');
    expect(assess([rec('no'), rec('no'), rec('partly', { hints: 2 })], now).level?.level).toBe('needs-practice');
    expect(LEVEL_LABEL['needs-practice']).toBe('Needs practice');
  });

  it('shows its evidence: right, hints and how many weeks', () => {
    const a = assess([rec('yes', { week: '2026-W49', hints: 1 }), rec('no', { hints: 2 }), rec('yes'), rec('yes')], now);
    expect(a.level?.evidence).toBe('3 of 4 right · 3 hints · last 3 weeks');
    expect(assess([rec('yes'), rec('yes'), rec('yes')], now).level?.evidence).toBe('3 of 3 right · no hints · this week');
  });

  it('uses the 10 most recent answers', () => {
    const old = Array.from({ length: 10 }, () => rec('no'));
    const recent = Array.from({ length: 10 }, () => rec('yes'));
    const a = assess([...old, ...recent], now);
    expect(a.level?.level).toBe('solid');
    expect(a.level?.evidence).toMatch(/^10 of 10 right/);
  });

  it('weighs recent weeks more: old mistakes count less', () => {
    const records = [rec('no', { week: '2026-W39' }), rec('no', { week: '2026-W39' }), rec('yes'), rec('yes')];
    // Unweighted this is 0.5 (Getting there); 12 weeks back weighs 1/8 as much.
    expect(assess(records, now).level?.score).toBeGreaterThan(0.85);
    expect(assess(records, now).level?.level).toBe('solid');
  });
});

describe('trend', () => {
  it(`needs ${MIN_TREND_ANSWERS} checked answers in the last 8 weeks, and says how many so far`, () => {
    const a = assess([rec('no'), rec('yes'), rec('yes'), rec('yes', { week: '2026-W40' })], now);
    expect(a.trend).toBeUndefined();
    expect(a.trendNote).toBe(`needs ${MIN_TREND_ANSWERS} recent answers · has 3`);
  });

  it('Improving when the later answers score clearly higher, with both halves as evidence', () => {
    const a = assess([rec('no'), rec('partly'), rec('yes'), rec('yes')], now);
    expect(a.trend?.trend).toBe('improving');
    expect(a.trend?.evidence).toBe('earlier 0 of 2 right → recently 2 of 2');
    expect(TREND_LABEL.improving).toBe('Improving');
  });

  it('Slipping when they score clearly lower', () => {
    expect(assess([rec('yes'), rec('yes'), rec('no'), rec('partly')], now).trend?.trend).toBe('slipping');
  });

  it('Steady otherwise', () => {
    expect(assess([rec('yes'), rec('no'), rec('yes'), rec('no')], now).trend?.trend).toBe('steady');
  });

  it('an odd count puts the extra answer in the later half', () => {
    const a = assess([rec('no'), rec('no'), rec('yes'), rec('yes'), rec('yes')], now);
    expect(a.trend?.evidence).toBe('earlier 0 of 2 right → recently 3 of 3');
  });
});
