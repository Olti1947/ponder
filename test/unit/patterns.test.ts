import { describe, expect, it } from 'vitest';
import { BANNED_WORDS, findPatterns, MAX_PATTERNS } from '../../src/tutor/patterns';
import { ResultRecord, ResultValue, Trigger } from '../../src/tutor/resultRecord';
import { Category, CATEGORIES } from '../../src/tutor/categories';
import { Area, AREAS } from '../../src/tutor/areas';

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
const times = (n: number, r: ResultRecord) => Array.from({ length: n }, () => r);
const kinds = (records: ResultRecord[], muted: Category[] = []) => findPatterns(records, muted).map((p) => p.kind);

describe('hint habit, per topic', () => {
  it('shows with 4+ answers averaging 1.5+ hints, with the evidence', () => {
    const p = findPatterns([...times(3, rec('yes', { hints: 2 })), rec('partly', { hints: 3 })], []).find((x) => x.kind === 'hints');
    expect(p?.text).toBe('You usually need 2 hints on edge cases');
    expect(p?.evidence).toBe('9 hints in 4 answers');
  });

  it('not with fewer answers or fewer hints', () => {
    expect(kinds(times(3, rec('yes', { hints: 3 })))).not.toContain('hints');
    expect(kinds(times(4, rec('yes', { hints: 1 })))).not.toContain('hints');
  });

  it('at most 2 hint patterns, so others still show', () => {
    const records = (['bug', 'security', 'naming'] as Category[]).flatMap((category, i) =>
      times(4, rec('yes', { category, area: AREAS[i], hints: 2 })),
    );
    expect(kinds(records).filter((k) => k === 'hints')).toHaveLength(2);
  });
});

describe('right after a follow-up', () => {
  it('shows when half or more of 4+ answers that were not right at first ended right', () => {
    const records = [
      ...times(3, rec('yes', { firstResult: 'partly', answers: 2 })),
      rec('no', { firstResult: 'no', answers: 3 }),
    ];
    const p = findPatterns(records, []).find((x) => x.kind === 'second-try');
    expect(p?.text).toBe('You often get it right after a follow-up question');
    expect(p?.evidence).toBe("3 of 4 answers that weren't right at first");
  });

  it('not with fewer such answers', () => {
    expect(kinds(times(3, rec('yes', { firstResult: 'no', answers: 2 })))).not.toContain('second-try');
  });
});

describe('typed vs pasted code', () => {
  it('shows a gap of 25 points or more, either way', () => {
    const typedBetter = [...times(3, rec('yes')), rec('no'), ...times(3, rec('no', { pasted: true })), rec('yes', { pasted: true })];
    const p = findPatterns(typedBetter, []).find((x) => x.kind === 'typed-vs-pasted');
    expect(p?.text).toBe('You understand code you typed better than code you pasted');
    expect(p?.evidence).toBe('3 of 4 right on typed code · 1 of 4 on pasted code');

    const pastedBetter = [...times(3, rec('no')), ...times(3, rec('yes', { pasted: true }))];
    expect(findPatterns(pastedBetter, []).find((x) => x.kind === 'typed-vs-pasted')?.text).toBe(
      'You understand code you pasted better than code you typed',
    );
  });

  it('not with a small gap or fewer than 3 of either', () => {
    expect(kinds([...times(3, rec('yes')), ...times(3, rec('yes', { pasted: true }))])).not.toContain('typed-vs-pasted');
    expect(kinds([...times(5, rec('yes')), ...times(2, rec('no', { pasted: true }))])).not.toContain('typed-vs-pasted');
  });
});

describe('fixes after a bug question', () => {
  it('shows when half or more of 4+ likely-bug questions were followed by a change to those lines', () => {
    const records = [...times(3, rec('yes', { severity: 'warning', fixedAfter: true })), rec('unanswered', { severity: 'warning' })];
    const p = findPatterns(records, []).find((x) => x.kind === 'fixes');
    expect(p?.text).toBe('You often fix your code after a question about a likely bug');
    expect(p?.evidence).toBe('3 of 4 bug questions');
  });

  it('not for questions that were not about a likely bug', () => {
    expect(kinds(times(5, rec('yes', { fixedAfter: true })))).not.toContain('fixes');
  });
});

describe('questions you ask for', () => {
  const asked = (result: ResultValue, trigger: Trigger = 'asked') => rec(result, { trigger });
  it('shows a gap of 25 points or more between asked and automatic questions', () => {
    const records = [...times(3, asked('yes')), ...times(2, asked('no', 'auto')), asked('yes', 'offer')];
    const p = findPatterns(records, []).find((x) => x.kind === 'asking');
    expect(p?.text).toBe('You answer questions you ask for better than ones Ponder asks on its own');
    expect(p?.evidence).toBe('3 of 3 right when you asked · 1 of 3 otherwise');
  });
});

describe('skipped question types', () => {
  it('shows when 75% or more of 4+ questions of a type got Not now, offering to mute it', () => {
    const records = [...times(3, rec('dismissed', { category: 'naming' })), rec('yes', { category: 'naming' })];
    const p = findPatterns(records, []).find((x) => x.kind === 'skips');
    expect(p?.text).toBe('You usually skip naming questions');
    expect(p?.evidence).toBe('Not now on 3 of 4');
    expect(p?.mute).toBe('naming');
  });

  it('not for a type that is already muted', () => {
    expect(kinds(times(4, rec('dismissed', { category: 'naming' })), ['naming'])).not.toContain('skips');
  });
});

describe('rules for every pattern', () => {
  it('disputed results never count', () => {
    expect(kinds(times(4, rec('yes', { hints: 3, disputed: true })))).not.toContain('hints');
  });

  it(`at most ${MAX_PATTERNS}, strongest first`, () => {
    const records = [
      ...(['bug', 'security', 'naming'] as Category[]).flatMap((category) => times(4, rec('yes', { category, hints: 3 }))),
      ...times(4, rec('yes', { firstResult: 'no', answers: 2 })),
      ...times(4, rec('yes', { severity: 'warning', fixedAfter: true })),
      ...times(4, rec('dismissed', { category: 'style' })),
      ...times(4, rec('no', { pasted: true })),
    ];
    const found = findPatterns(records, []);
    expect(found.length).toBeLessThanOrEqual(MAX_PATTERNS);
    const strengths = found.map((p) => p.strength);
    expect([...strengths].sort((a, b) => b - a)).toEqual(strengths);
  });

  it('about learning, never personality: no judging words, always to "you", whatever the data', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
    for (let run = 0; run < 300; run++) {
      const records = Array.from({ length: 5 + Math.floor(rand() * 40) }, () => {
        const result = pick(['yes', 'partly', 'no', 'dismissed', 'unanswered'] as const);
        return rec(result, {
          category: pick(CATEGORIES),
          area: pick(AREAS) as Area,
          firstResult: pick(['yes', 'partly', 'no'] as const),
          answers: 1 + Math.floor(rand() * 3),
          hints: Math.floor(rand() * 4),
          pasted: rand() < 0.4,
          severity: rand() < 0.3 ? 'warning' : 'info',
          fixedAfter: rand() < 0.5,
          trigger: pick(['auto', 'offer', 'asked'] as const),
        });
      });
      for (const p of findPatterns(records, [])) {
        expect(p.text).toMatch(/^You /);
        for (const word of BANNED_WORDS) expect(`${p.text} ${p.evidence}`.toLowerCase()).not.toContain(word);
      }
    }
  });
});
