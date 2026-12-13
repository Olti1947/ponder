import { describe, expect, it } from 'vitest';
import { AREA_LABEL, AREAS, areaFor } from '../../src/tutor/areas';
import { CATEGORIES } from '../../src/tutor/categories';

describe('areas', () => {
  it('is a fixed list of about 20 broad areas, each with a label', () => {
    expect(AREAS.length).toBeGreaterThanOrEqual(18);
    expect(AREAS.length).toBeLessThanOrEqual(25);
    for (const a of AREAS) expect(AREA_LABEL[a]).toBeTruthy();
    expect(new Set(AREAS).size).toBe(AREAS.length);
  });

  it('keeps an area the model chose from the list', () => {
    expect(areaFor('concurrency', 'bug')).toBe('concurrency');
  });

  it('falls back to the question type’s area for anything else, so every record has one', () => {
    expect(areaFor('quantum stuff', 'edge_case')).toBe('errors');
    expect(areaFor(null, 'complexity')).toBe('algorithms');
    for (const c of CATEGORIES) expect(AREAS).toContain(areaFor(undefined, c));
  });
});
