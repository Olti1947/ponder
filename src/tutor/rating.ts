// 👍 / 👎 on a question (SPEC §15: at least 70% rated useful). A rating is about Ponder's
// question, not about how well the learner understood, so it is kept apart from the result
// records. It never holds the question, the code or the concept. Pure: no `vscode`.

import { Category, CATEGORIES } from './categories';
import { isoWeek } from './resultRecord';
import { PROVIDER_IDS, ProviderId } from '../llm/vendors';

export type RatingValue = 'up' | 'down';
export const RATING_VALUES: readonly RatingValue[] = ['up', 'down'];

export interface RatingRecord {
  /** 👍 useful, 👎 not useful. */
  value: RatingValue;
  category: Category;
  provider: ProviderId;
  /** The model that asked it, e.g. "gpt-4o-mini". */
  model: string;
  /** ISO week: trends without exact times. */
  week: string;
}

/** The stored format: `{ v, ratings }`. A new shape gets a new version, so old data is never misread. */
export const RATINGS_VERSION = 1;
export interface StoredRatings {
  v: typeof RATINGS_VERSION;
  ratings: RatingRecord[];
}

/** A model ID as providers name them; anything else in it is dropped. */
const MODEL_CHARS = /[^\w.:/@+-]/g;
const MAX_MODEL_CHARS = 60;

export interface RatingInput {
  value: RatingValue;
  category: Category;
  provider: ProviderId;
  model: string;
  at: Date;
}

/** Builds a rating from these fields only: whatever else the caller has can't end up in it. */
export function buildRating(input: RatingInput): RatingRecord {
  return {
    value: input.value,
    category: input.category,
    provider: input.provider,
    model: input.model.replace(MODEL_CHARS, '').slice(0, MAX_MODEL_CHARS) || 'unknown',
    week: isoWeek(input.at),
  };
}

/** Reads stored ratings, dropping anything that isn't a valid one. Unknown formats read as empty. */
export function parseStoredRatings(raw: unknown): RatingRecord[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [];
  const s = raw as { v?: unknown; ratings?: unknown };
  if (s.v !== RATINGS_VERSION || !Array.isArray(s.ratings)) return [];
  return s.ratings.filter(isRating);
}

function isRating(r: unknown): r is RatingRecord {
  if (typeof r !== 'object' || r === null) return false;
  const x = r as Record<string, unknown>;
  return (
    RATING_VALUES.includes(x.value as RatingValue) &&
    CATEGORIES.includes(x.category as Category) &&
    PROVIDER_IDS.includes(x.provider as ProviderId) &&
    typeof x.model === 'string' &&
    typeof x.week === 'string' &&
    /^\d{4}-W\d{2}$/.test(x.week)
  );
}

/** "7 of 9 (78%)": always the counts, so a small number reads as small. */
export function usefulLabel(useful: number, of: number): string {
  return `${useful} of ${of} (${Math.round((useful / of) * 100)}%)`;
}

/** For the log: never the question. */
export function describeRating(r: RatingRecord): string {
  return `question rated ${r.value === 'up' ? 'useful' : 'not useful'} (${r.category} · ${r.provider} · ${r.model})`;
}
