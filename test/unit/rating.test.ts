import { describe, expect, it } from 'vitest';
import { buildRating, parseStoredRatings, RATINGS_VERSION, RatingRecord, usefulLabel } from '../../src/tutor/rating';

const at = new Date(Date.UTC(2026, 11, 22, 12));

describe('buildRating', () => {
  it('keeps only the rating, question type, provider, model and week', () => {
    const r = buildRating({ value: 'up', category: 'edge_case', provider: 'copilot', model: 'gpt-4o-mini', at, question: 'SECRET?', concept: 'x' } as never);
    expect(r).toEqual({ value: 'up', category: 'edge_case', provider: 'copilot', model: 'gpt-4o-mini', week: '2026-W52' });
  });

  it('cleans up a model name it shouldn’t trust', () => {
    expect(buildRating({ value: 'down', category: 'bug', provider: 'openaiCompatible', model: 'llama 3 <b>\n'.repeat(20), at }).model).toMatch(/^[\w.:/@+-]{1,60}$/);
  });
});

describe('parseStoredRatings', () => {
  const ok: RatingRecord = { value: 'down', category: 'bug', provider: 'anthropic', model: 'claude-haiku-5-5', week: '2026-W52' };

  it('reads what it stored, dropping anything invalid', () => {
    expect(parseStoredRatings({ v: RATINGS_VERSION, ratings: [ok, { ...ok, value: 'meh' }, { ...ok, category: 'nope' }, { ...ok, provider: 'x' }, null] })).toEqual([ok]);
  });

  it('an unknown format reads as empty', () => {
    expect(parseStoredRatings(undefined)).toEqual([]);
    expect(parseStoredRatings({ v: 99, ratings: [ok] })).toEqual([]);
    expect(parseStoredRatings([ok])).toEqual([]);
  });
});

describe('usefulLabel', () => {
  it('always shows the counts, with a percentage', () => {
    expect(usefulLabel(7, 9)).toBe('7 of 9 (78%)');
    expect(usefulLabel(0, 1)).toBe('0 of 1 (0%)');
  });
});
