import { describe, expect, it } from 'vitest';
import { MIN_ANSWERS, progressStats, rateLabel, tally } from '../../src/tutor/progressStats';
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
  week: '2026-W50',
  disputed: false,
};
const rec = (result: ResultValue, more: Partial<ResultRecord> = {}): ResultRecord => ({
  ...base,
  result,
  firstResult: result,
  answers: ['yes', 'partly', 'no'].includes(result) ? 1 : 0,
  ...more,
});

describe('tally', () => {
  it('counts every question asked, whatever happened to it', () => {
    const t = tally([rec('yes'), rec('partly'), rec('no'), rec('dismissed'), rec('unanswered')]);
    expect(t).toMatchObject({ asked: 5, answered: 3, yes: 1, partly: 1, no: 1, dismissed: 1, unanswered: 1 });
  });

  it('right first try counts answers whose first verdict was right', () => {
    const t = tally([rec('yes'), rec('yes', { firstResult: 'partly', answers: 2 }), rec('no')]);
    expect(t.scored).toBe(3);
    expect(t.firstTryRight).toBe(1);
    expect(t.yes).toBe(2);
  });

  it('a disputed result is counted and marked, but left out of the rates', () => {
    const t = tally([rec('no', { disputed: true }), rec('yes'), rec('yes')]);
    expect(t).toMatchObject({ asked: 3, answered: 3, disputed: 1, scored: 2, scoredYes: 2 });
  });

  it('hints count only on scored answers', () => {
    const t = tally([rec('yes', { hints: 2 }), rec('partly', { hints: 1 }), rec('dismissed', { hints: 3 })]);
    expect(t.scoredHints).toBe(3);
  });
});

describe('rates show their evidence', () => {
  it('says how many of how many, with a rounded percentage', () => {
    const t = tally([rec('yes'), rec('yes'), rec('no')]);
    expect(rateLabel(t, 'right')).toBe('2 of 3 (67%)');
    expect(rateLabel(t, 'firstTry')).toBe('2 of 3 (67%)');
  });

  it(`below ${MIN_ANSWERS} scored answers, shows the counts without a percentage`, () => {
    const t = tally([rec('yes', { hints: 1 }), rec('no', { hints: 1 }), rec('dismissed'), rec('unanswered'), rec('no', { disputed: true })]);
    expect(rateLabel(t, 'right')).toBe('1 of 2');
    expect(rateLabel(t, 'firstTry')).toBe('1 of 2');
    expect(rateLabel(t, 'hints')).toBe('2 hints in 2 answers');
    expect(rateLabel(tally([rec('yes')]), 'hints')).toBe('0 hints in 1 answer');
  });

  it('says "no answers yet" when nothing was checked (only Not now, unanswered or disputed)', () => {
    const t = tally([rec('dismissed'), rec('unanswered'), rec('yes', { disputed: true })]);
    for (const kind of ['right', 'firstTry', 'hints'] as const) expect(rateLabel(t, kind)).toBe('no answers yet');
    expect(rateLabel(tally([]), 'right')).toBe('no answers yet');
  });

  it('hints per answer, to one decimal', () => {
    const t = tally([rec('yes', { hints: 1 }), rec('no', { hints: 2 }), rec('yes', { hints: 0 })]);
    expect(rateLabel(t, 'hints')).toBe('1.0 per answer');
  });
});

describe('progressStats', () => {
  const records = [
    rec('yes', { category: 'bug', area: 'testing', week: '2026-W48' }),
    rec('no', { category: 'bug', area: 'testing', week: '2026-W50' }),
    rec('unanswered', { category: 'naming', area: 'design', week: '2026-W50' }),
    rec('yes', { category: 'edge_case', week: '2026-W51' }),
    rec('partly', { category: 'edge_case', week: '2026-W51' }),
  ];
  const stats = progressStats(records);

  it('totals everything', () => {
    expect(stats.overall).toMatchObject({ asked: 5, answered: 4, yes: 2, partly: 1, no: 1, unanswered: 1 });
  });

  it('per question type: only types that came up, most asked first, then in priority order', () => {
    expect(stats.categories.map((c) => [c.category, c.tally.asked])).toEqual([
      ['bug', 2],
      ['edge_case', 2],
      ['naming', 1],
    ]);
    expect(stats.categories[0].label).toBe('Bug');
  });

  it('per area, the same way', () => {
    expect(stats.areas.map((a) => [a.area, a.tally.asked])).toEqual([
      ['control-flow', 2],
      ['testing', 2],
      ['design', 1],
    ]);
  });

  it('puts the weakest level first, then rows without a level yet', () => {
    const now = new Date(Date.UTC(2026, 11, 16));
    const many = (category: 'bug' | 'naming' | 'style', result: 'yes' | 'no', n: number) => Array.from({ length: n }, () => rec(result, { category, week: '2026-W51' }));
    const s = progressStats([...many('bug', 'yes', 3), ...many('naming', 'no', 3), ...many('style', 'yes', 2), rec('unanswered', { category: 'style' })], now);
    expect(s.categories.map((c) => [c.category, c.assessment.level?.level])).toEqual([
      ['naming', 'needs-practice'],
      ['bug', 'solid'],
      ['style', undefined],
    ]);
    expect(s.categories[2].assessment.levelNote).toBe('needs 3 answers · has 2');
  });

  it('says how many weeks the results span', () => {
    expect(stats.weeks).toBe(3);
    expect(progressStats([]).weeks).toBe(0);
  });

  it('is empty without results', () => {
    expect(progressStats([])).toMatchObject({ overall: { asked: 0 }, categories: [], areas: [] });
  });
});
