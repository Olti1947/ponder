// The learner's progress, computed by Ponder from the result records (SPEC §8): how many
// questions it asked, of which types, and how the answers went, overall, per question type and
// per area. Pure: no `vscode`. The model never sees or computes these numbers.

import { Area, AREA_LABEL, AREAS } from './areas';
import { Category, CATEGORIES, CATEGORY_LABEL } from './categories';
import { ResultRecord } from './resultRecord';

/** Fewer scored answers than this, and a rate says "not enough answers yet". */
export const MIN_ANSWERS = 3;

export interface Tally {
  /** Every question Ponder asked, whatever happened to it. */
  asked: number;
  /** Got at least one checked answer: yes, partly or no. */
  answered: number;
  yes: number;
  partly: number;
  no: number;
  /** Not now, without answering. */
  dismissed: number;
  /** Went away without an answer (its lines changed, its file closed, a new question came). */
  unanswered: number;
  /** Answered, but the learner disagreed with the assessment: shown, and left out of the rates. */
  disputed: number;
  /** Answered and not disputed: what the rates are computed from. */
  scored: number;
  /** Scored answers that ended right. */
  scoredYes: number;
  /** Scored answers right on the first try. */
  firstTryRight: number;
  /** Hints taken on scored answers. */
  scoredHints: number;
}

const EMPTY: Tally = {
  asked: 0,
  answered: 0,
  yes: 0,
  partly: 0,
  no: 0,
  dismissed: 0,
  unanswered: 0,
  disputed: 0,
  scored: 0,
  scoredYes: 0,
  firstTryRight: 0,
  scoredHints: 0,
};

export function tally(records: readonly ResultRecord[]): Tally {
  const t = { ...EMPTY };
  for (const r of records) {
    t.asked++;
    t[r.result]++;
    if (r.result !== 'yes' && r.result !== 'partly' && r.result !== 'no') continue;
    t.answered++;
    if (r.disputed) {
      t.disputed++;
      continue;
    }
    t.scored++;
    if (r.result === 'yes') t.scoredYes++;
    if (r.firstResult === 'yes') t.firstTryRight++;
    t.scoredHints += r.hints;
  }
  return t;
}

export type RateKind = 'right' | 'firstTry' | 'hints';

/**
 * A rate with its evidence: "5 of 8 (63%)", "0.8 per answer", or "not enough answers yet"
 * below `MIN_ANSWERS` scored answers. Never a bare percentage.
 */
export function rateLabel(t: Tally, kind: RateKind): string {
  if (t.scored < MIN_ANSWERS) return 'not enough answers yet';
  if (kind === 'hints') return `${(t.scoredHints / t.scored).toFixed(1)} per answer`;
  const count = kind === 'right' ? t.scoredYes : t.firstTryRight;
  return `${count} of ${t.scored} (${Math.round((count / t.scored) * 100)}%)`;
}

export interface CategoryStats {
  category: Category;
  label: string;
  tally: Tally;
}

export interface AreaStats {
  area: Area;
  label: string;
  tally: Tally;
}

export interface ProgressStats {
  overall: Tally;
  /** Question types that came up, most asked first, then in priority order. */
  categories: CategoryStats[];
  /** Areas that came up, the same way. Stands in for concepts until the concept list (#32). */
  areas: AreaStats[];
  /** How many different weeks the results are from. */
  weeks: number;
}

/** Groups records by `key`, keeping only groups that came up, most asked first, then in `order`. */
function grouped<K extends string>(records: readonly ResultRecord[], order: readonly K[], key: (r: ResultRecord) => K): [K, Tally][] {
  return order
    .map((k): [K, Tally] => [k, tally(records.filter((r) => key(r) === k))])
    .filter(([, t]) => t.asked > 0)
    .sort((a, b) => b[1].asked - a[1].asked || order.indexOf(a[0]) - order.indexOf(b[0]));
}

export function progressStats(records: readonly ResultRecord[]): ProgressStats {
  return {
    overall: tally(records),
    categories: grouped(records, CATEGORIES, (r) => r.category).map(([category, t]) => ({ category, label: CATEGORY_LABEL[category], tally: t })),
    areas: grouped(records, AREAS, (r) => r.area).map(([area, t]) => ({ area, label: AREA_LABEL[area], tally: t })),
    weeks: new Set(records.map((r) => r.week)).size,
  };
}
