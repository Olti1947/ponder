import { describe, expect, it } from 'vitest';
import { MAX_SUMMARY_CHARS, parseSummary, summaryFacts, summaryPrompt } from '../../src/llm/summary';
import { findPatterns } from '../../src/tutor/patterns';
import { progressStats } from '../../src/tutor/progressStats';
import { ResultRecord, ResultValue } from '../../src/tutor/resultRecord';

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
const rec = (result: ResultValue, more: Partial<ResultRecord> = {}): ResultRecord => ({
  ...base,
  result,
  firstResult: result,
  answers: ['yes', 'partly', 'no'].includes(result) ? 1 : 0,
  ...more,
});
const now = new Date(Date.UTC(2026, 11, 16));
const records = [
  rec('no', { hints: 2 }),
  rec('no', { hints: 2 }),
  rec('partly', { hints: 3 }),
  rec('no', { hints: 1 }),
  rec('yes', { category: 'naming', area: 'readability' }),
  rec('yes', { category: 'naming', area: 'readability' }),
  rec('yes', { category: 'naming', area: 'readability' }),
  rec('dismissed', { category: 'style', area: 'readability' }),
];
const facts = summaryFacts(progressStats(records, now), findPatterns(records, []), 'beginner');

describe('summaryFacts: what the model gets to phrase', () => {
  it('totals, rates with their counts, the level they gave and the one their answers show', () => {
    expect(facts).toContain('Questions asked: 8 (7 answered, 1 not answered), over 1 week.');
    expect(facts).toContain('Right: 3 of 7 checked answers (43%). Right first try: 3 of 7 (43%). Hints: 8 in 7 answers.');
    expect(facts).toContain('Level they gave: beginner.');
    expect(facts.some((f) => f.startsWith('Level from their answers: getting there'))).toBe(true);
  });

  it('each topic with a level, its trend, and the patterns, with their evidence', () => {
    expect(facts).toContain('Edge cases (question type): needs practice (0 of 4 right · 8 hints · this week); trend: steady (earlier 0 of 2 right → recently 0 of 2).');
    expect(facts).toContain('Naming (question type): solid (3 of 3 right · no hints · this week).');
    expect(facts.some((f) => f.startsWith('Pattern: You usually need 2 hints on edge cases'))).toBe(true);
  });

  it('never concepts, details, languages or code', () => {
    const text = facts.join('\n');
    for (const leak of ['loop bounds', 'len(xs)', 'python']) expect(text).not.toContain(leak);
  });

  it('the prompt lists the facts as data', () => {
    const prompt = summaryPrompt(facts);
    expect(prompt).toContain('<facts>');
    expect(prompt).toContain('- Level they gave: beginner.');
  });
});

describe('parseSummary: Ponder checks the reply before showing it', () => {
  const ok = 'You have answered 7 of the 8 questions so far. Naming is solid, while edge cases need practice: 0 of 4 right so far.';

  it('keeps a reply that only uses the facts', () => {
    expect(parseSummary(JSON.stringify({ summary: ok }), facts)).toEqual({ ok: true, text: ok });
  });

  it('rejects a number that is not in the facts', () => {
    const r = parseSummary(JSON.stringify({ summary: 'You got 12 answers right this month.' }), facts);
    expect(r).toEqual({ ok: false, reason: 'mentions 12, which is not in the facts' });
  });

  it('rejects judging words, "the learner", code and links', () => {
    for (const s of [
      'You are careless with edge cases.',
      'The learner needs practice on edge cases.',
      'Try `if not xs: return 0` next time.',
      'Read https://docs.python.org about this.',
    ]) {
      expect(parseSummary(JSON.stringify({ summary: s }), facts).ok).toBe(false);
    }
  });

  it(`rejects a reply over ${MAX_SUMMARY_CHARS} characters, an empty one, or one that isn't the JSON asked for`, () => {
    expect(parseSummary(JSON.stringify({ summary: 'You did well. '.repeat(60) }), facts).ok).toBe(false);
    expect(parseSummary(JSON.stringify({ summary: '  ' }), facts).ok).toBe(false);
    expect(parseSummary('Here is your summary!', facts).ok).toBe(false);
  });
});
