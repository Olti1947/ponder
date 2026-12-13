import { describe, expect, it } from 'vitest';
import { buildRecord, isoWeek, parseStoredResults, RESULTS_VERSION, ResultRecord } from '../../src/tutor/resultRecord';

const record: ResultRecord = {
  concept: 'bounds checking',
  category: 'edge_case',
  result: 'partly',
  hints: 1,
  pasted: false,
  language: 'python',
  week: '2026-W50',
  disputed: false,
};

describe('isoWeek', () => {
  it('names the ISO week, without the day or time', () => {
    expect(isoWeek(new Date(Date.UTC(2026, 11, 13, 23, 59)))).toBe('2026-W50');
    expect(isoWeek(new Date(Date.UTC(2027, 0, 29)))).toBe('2027-W04');
  });

  it('puts early January in the previous year’s last week when the ISO calendar does', () => {
    // 1 January 2027 is a Friday: it belongs to 2026-W53.
    expect(isoWeek(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
    expect(isoWeek(new Date(Date.UTC(2027, 0, 4)))).toBe('2027-W01');
  });

  it('puts late December in next year’s first week when the ISO calendar does', () => {
    // 29 December 2025 is a Monday in 2026-W01.
    expect(isoWeek(new Date(Date.UTC(2025, 11, 29)))).toBe('2026-W01');
  });
});

describe('buildRecord', () => {
  const at = new Date(Date.UTC(2026, 11, 13, 10));

  it('keeps the result, how much help it took, and when as a week', () => {
    expect(
      buildRecord({
        question: { concept: 'bounds checking', category: 'edge_case' },
        result: 'partly',
        hints: 1,
        pasted: false,
        language: 'python',
        disputed: false,
        at,
      }),
    ).toEqual(record);
  });

  it('never keeps the answer, the code or the question text, whatever it is handed', () => {
    const SECRET = ['ANSWER_7f3a', 'CODE_91bc', 'QUESTION_c0d4', 'FEEDBACK_e5f6', 'HINT_a1b2', 'PATH_d4e5'];
    const handedEverything = {
      question: {
        concept: 'empty input',
        category: 'bug',
        question: `What does ${SECRET[2]} do?`,
        hints: [SECRET[4]],
        anchor: { startLine: 1, endLine: 2 },
        severity: 'warning',
      },
      answer: SECRET[0],
      code: SECRET[1],
      feedback: SECRET[3],
      path: SECRET[5],
      turns: [{ kind: 'answer', text: SECRET[0] }],
      result: 'no',
      hints: 2,
      pasted: true,
      language: 'typescript',
      disputed: true,
      at,
    };
    const stored = JSON.stringify(buildRecord(handedEverything as unknown as Parameters<typeof buildRecord>[0]));
    for (const s of SECRET) expect(stored).not.toContain(s);
    expect(Object.keys(JSON.parse(stored)).sort()).toEqual(
      ['category', 'concept', 'disputed', 'hints', 'language', 'pasted', 'result', 'week'].sort(),
    );
  });

  it('keeps the concept short and the language a plain ID', () => {
    const r = buildRecord({
      question: { concept: '  x'.repeat(40), category: 'concept' },
      result: 'yes',
      hints: 0,
      pasted: false,
      language: 'not a language id; rm -rf',
      disputed: false,
      at,
    });
    expect(r.concept.length).toBeLessThanOrEqual(60);
    expect(r.language).toBe('unknown');
  });

  it('keeps the hint count between 0 and 3', () => {
    const base = { question: { concept: 'c', category: 'bug' as const }, result: 'no' as const, pasted: false, language: 'go', disputed: false, at };
    expect(buildRecord({ ...base, hints: 9 }).hints).toBe(3);
    expect(buildRecord({ ...base, hints: -1 }).hints).toBe(0);
  });
});

describe('parseStoredResults', () => {
  it('reads what was stored', () => {
    expect(parseStoredResults({ v: RESULTS_VERSION, results: [record] })).toEqual([record]);
  });

  it('starts empty when nothing was stored yet', () => {
    expect(parseStoredResults(undefined)).toEqual([]);
  });

  it('drops records that aren’t valid instead of failing', () => {
    const stored = { v: RESULTS_VERSION, results: [record, { ...record, result: 'great' }, null, 'x', { ...record, hints: 'two' }] };
    expect(parseStoredResults(stored)).toEqual([record]);
  });

  it('ignores a format it doesn’t know, rather than misreading it', () => {
    expect(parseStoredResults({ v: 99, results: [record] })).toEqual([]);
    expect(parseStoredResults([record])).toEqual([]);
  });
});
