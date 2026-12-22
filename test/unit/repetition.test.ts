import { describe, expect, it } from 'vitest';
import { dueConcepts, INTERVAL_WEEKS, MAX_DUE } from '../../src/tutor/repetition';
import { ResultRecord } from '../../src/tutor/resultRecord';

// 2026-12-21 is a Monday in ISO week 2026-W52.
const now = new Date(2026, 11, 21, 12);

const rec = (week: string, result: ResultRecord['result'], over: Partial<ResultRecord> = {}): ResultRecord => ({
  area: 'errors',
  concept: 'off-by-one errors',
  detail: 'loop stops at len - 1',
  category: 'bug',
  severity: 'warning',
  trigger: 'auto',
  result,
  firstResult: result,
  answers: result === 'dismissed' || result === 'unanswered' ? 0 : 1,
  hints: 0,
  reviewSuggested: false,
  fixedAfter: false,
  pasted: false,
  language: 'python',
  week,
  disputed: false,
  ...over,
});
const concepts = (records: ResultRecord[]) => dueConcepts(records, now).map((d) => d.concept);

describe('dueConcepts: when a concept comes back', () => {
  it('waits 1, 2, 4, then 8 weeks', () => {
    expect(INTERVAL_WEEKS).toEqual([1, 2, 4, 8]);
  });

  it('never in the same week as the miss', () => {
    expect(concepts([rec('2026-W52', 'no')])).toEqual([]);
  });

  it('a week after a wrong answer', () => {
    expect(dueConcepts([rec('2026-W51', 'no')], now)).toEqual([{ concept: 'off-by-one errors', misses: 1, weeksOverdue: 0 }]);
  });

  it('the wait doubles after each right answer', () => {
    expect(concepts([rec('2026-W49', 'no'), rec('2026-W51', 'yes')])).toEqual([]);
    expect(concepts([rec('2026-W48', 'no'), rec('2026-W50', 'yes')])).toEqual(['off-by-one errors']);
    expect(concepts([rec('2026-W40', 'no'), rec('2026-W41', 'yes'), rec('2026-W50', 'yes')])).toEqual([]);
    expect(concepts([rec('2026-W40', 'no'), rec('2026-W41', 'yes'), rec('2026-W43', 'yes')])).toEqual(['off-by-one errors']);
  });

  it('is done after the last wait', () => {
    const history = [rec('2026-W30', 'no'), rec('2026-W31', 'yes'), rec('2026-W33', 'yes'), rec('2026-W37', 'yes'), rec('2026-W45', 'yes')];
    expect(concepts(history)).toEqual([]);
  });

  it('a new miss starts the waits over', () => {
    const history = [rec('2026-W40', 'no'), rec('2026-W41', 'yes'), rec('2026-W43', 'yes'), rec('2026-W51', 'no')];
    expect(dueConcepts(history, now)).toEqual([{ concept: 'off-by-one errors', misses: 2, weeksOverdue: 0 }]);
  });

  it('partly right, or right with 2 or more hints, keeps the same wait', () => {
    expect(concepts([rec('2026-W48', 'no'), rec('2026-W50', 'partly')])).toEqual(['off-by-one errors']);
    expect(concepts([rec('2026-W48', 'no'), rec('2026-W51', 'yes', { hints: 2 })])).toEqual(['off-by-one errors']);
    expect(concepts([rec('2026-W48', 'no'), rec('2026-W51', 'yes', { hints: 1 })])).toEqual([]);
  });

  it('only a wrong answer starts a schedule', () => {
    expect(concepts([rec('2026-W40', 'partly'), rec('2026-W41', 'yes', { hints: 3 })])).toEqual([]);
  });

  it('ignores skipped, unanswered and disputed results', () => {
    expect(concepts([rec('2026-W40', 'no', { disputed: true })])).toEqual([]);
    expect(concepts([rec('2026-W40', 'dismissed'), rec('2026-W41', 'unanswered')])).toEqual([]);
    // A skip doesn't count as practice: the miss is still due.
    expect(concepts([rec('2026-W50', 'no'), rec('2026-W51', 'dismissed')])).toEqual(['off-by-one errors']);
  });
});

describe('dueConcepts: which ones', () => {
  it('groups a concept however it was written, keeping its first wording', () => {
    expect(concepts([rec('2026-W40', 'no', { concept: 'Off-by-one errors' }), rec('2026-W48', 'no', { concept: 'off by one errors' })])).toEqual([
      'Off-by-one errors',
    ]);
  });

  it('skips results without a concept', () => {
    expect(concepts([rec('2026-W40', 'no', { concept: '  ' })])).toEqual([]);
  });

  it(`gives at most ${MAX_DUE}, most overdue first, then the most missed`, () => {
    const due = dueConcepts(
      [
        rec('2026-W51', 'no', { concept: 'a' }),
        rec('2026-W40', 'no', { concept: 'b' }),
        rec('2026-W49', 'no', { concept: 'c' }),
        rec('2026-W50', 'no', { concept: 'c' }),
        rec('2026-W51', 'no', { concept: 'd' }),
        rec('2026-W51', 'no', { concept: 'd' }),
      ],
      now,
    );
    expect(due.map((d) => d.concept)).toEqual(['b', 'c', 'd']);
    expect(due[0]).toEqual({ concept: 'b', misses: 1, weeksOverdue: 11 });
  });

  it('counts weeks across New Year (2026 has 53 ISO weeks)', () => {
    const jan5 = new Date(2027, 0, 5);
    expect(dueConcepts([rec('2026-W53', 'no')], jan5)).toEqual([{ concept: 'off-by-one errors', misses: 1, weeksOverdue: 0 }]);
    expect(dueConcepts([rec('2026-W52', 'no')], jan5)).toEqual([{ concept: 'off-by-one errors', misses: 1, weeksOverdue: 1 }]);
  });
});
