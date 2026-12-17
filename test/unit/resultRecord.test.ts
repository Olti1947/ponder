import { describe, expect, it } from 'vitest';
import { buildRecord, describeRecord, isoWeek, parseStoredResults, RESULTS_VERSION, ResultRecord } from '../../src/tutor/resultRecord';

const record: ResultRecord = {
  area: 'errors',
  concept: 'bounds checking',
  detail: 'index past the end',
  category: 'edge_case',
  severity: 'warning',
  trigger: 'auto',
  result: 'partly',
  firstResult: 'no',
  answers: 2,
  hints: 1,
  reviewSuggested: false,
  fixedAfter: false,
  pasted: false,
  language: 'python',
  week: '2026-W50',
  disputed: false,
};

const input = {
  question: { concept: 'bounds checking', category: 'edge_case' as const, area: 'errors' as const, detail: 'index past the end', severity: 'warning' as const },
  trigger: 'auto' as const,
  result: 'partly' as const,
  firstResult: 'no' as const,
  answers: 2,
  hints: 1,
  reviewSuggested: false,
  pasted: false,
  language: 'python',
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
    expect(buildRecord({ ...input, at })).toEqual(record);
  });

  it('starts with fixedAfter false: it is set later, if the learner changes the lines', () => {
    expect(buildRecord({ ...input, at }).fixedAfter).toBe(false);
  });

  it('keeps the answer count between 0 and 3', () => {
    expect(buildRecord({ ...input, answers: 7, at }).answers).toBe(3);
    expect(buildRecord({ ...input, answers: -2, at }).answers).toBe(0);
  });

  it('never keeps the answer, the code or the question text, whatever it is handed', () => {
    const SECRET = ['ANSWER_7f3a', 'CODE_91bc', 'QUESTION_c0d4', 'FEEDBACK_e5f6', 'HINT_a1b2', 'PATH_d4e5'];
    const handedEverything = {
      question: {
        concept: 'empty input',
        category: 'bug',
        area: 'errors',
        detail: 'empty list',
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
      trigger: 'asked',
      result: 'no',
      firstResult: 'no',
      answers: 3,
      reviewSuggested: true,
      hints: 2,
      pasted: true,
      language: 'typescript',
      disputed: true,
      at,
    };
    const stored = JSON.stringify(buildRecord(handedEverything as unknown as Parameters<typeof buildRecord>[0]));
    for (const s of SECRET) expect(stored).not.toContain(s);
    expect(Object.keys(JSON.parse(stored)).sort()).toEqual(
      [
        'answers',
        'area',
        'category',
        'concept',
        'detail',
        'disputed',
        'firstResult',
        'fixedAfter',
        'hints',
        'language',
        'pasted',
        'result',
        'reviewSuggested',
        'severity',
        'trigger',
        'week',
      ].sort(),
    );
  });

  it('keeps the concept short and the language a plain ID', () => {
    const r = buildRecord({ ...input, question: { ...input.question, concept: '  x'.repeat(40) }, language: 'not a language id; rm -rf', at });
    expect(r.concept.length).toBeLessThanOrEqual(60);
    expect(r.language).toBe('unknown');
  });

  it('keeps the hint count between 0 and 3', () => {
    expect(buildRecord({ ...input, hints: 9, at }).hints).toBe(3);
    expect(buildRecord({ ...input, hints: -1, at }).hints).toBe(0);
  });
});

describe('parseStoredResults', () => {
  it('reads what was stored', () => {
    expect(parseStoredResults({ v: RESULTS_VERSION, results: [record] })).toEqual([record]);
  });

  it('reads a question that went away unanswered', () => {
    const unanswered = { ...record, result: 'unanswered', firstResult: 'unanswered', answers: 0 };
    expect(parseStoredResults({ v: RESULTS_VERSION, results: [unanswered] })).toEqual([unanswered]);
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

describe('describeRecord: what the log says about a result', () => {
  it('names how it went, in fields that cannot carry code', () => {
    expect(describeRecord(record)).toBe('edge_case · errors · partly (first: no) · 2 answers · 1 hint · auto');
    expect(describeRecord({ ...record, pasted: true, disputed: true, fixedAfter: true, answers: 1, hints: 0, result: 'yes', firstResult: 'yes' })).toBe(
      'edge_case · errors · yes · 1 answer · 0 hints · auto · pasted · disputed · fixed afterwards',
    );
  });

  it('never the concept or the detail: free text can pick up names from the code', () => {
    const r = { ...record, concept: 'cartTotal reset', detail: 'total = 0 missing in checkout()' };
    const line = describeRecord(r);
    expect(line).not.toContain('cartTotal');
    expect(line).not.toContain('checkout');
    expect(line).not.toContain(r.detail);
  });
});
