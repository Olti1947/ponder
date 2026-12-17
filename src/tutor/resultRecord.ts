// Result records (SPEC §8): results, never answers. Pure: no `vscode`.
// A record says what concept a question checked and how it went. It never holds the answer
// text, the code or the question text (which names the learner's variables and lines).

import { Area, AREAS } from './areas';
import { Category, CATEGORIES } from './categories';
import { Verdict } from './exchange';

/** `unanswered`: it went away without an answer. Counts as asked, never toward a rate. */
export type ResultValue = Verdict | 'dismissed' | 'unanswered';
/** How the question came: Ponder asked on its own, the learner accepted an offer, or asked. */
export type Trigger = 'auto' | 'offer' | 'asked';

export interface ResultRecord {
  /** Broad area, from a fixed list: every result groups, even on unlisted topics. */
  area: Area;
  /** What comprehension is measured against, e.g. "bounds checking". */
  concept: string;
  /** What exactly, in a few words. Stays on this computer: free text can pick up names from the code. */
  detail: string;
  category: Category;
  /** `warning`: the question was about a likely bug in their code. */
  severity: 'info' | 'warning';
  trigger: Trigger;
  result: ResultValue;
  /** The first answer's verdict, before any follow-up or later hint. */
  firstResult: ResultValue;
  /** Answers it took, 0–3. */
  answers: number;
  /** Hints it took, 0–3. */
  hints: number;
  /** Out of answers, not correct: Ponder suggested what to review. */
  reviewSuggested: boolean;
  /** They changed the question's lines after it ended: most likely they fixed it. Set later. */
  fixedAfter: boolean;
  /** The question was about code they pasted or completed rather than typed. */
  pasted: boolean;
  /** VS Code language ID. */
  language: string;
  /** ISO week, e.g. "2026-W50": trends without exact times. */
  week: string;
  /** They marked the assessment "I disagree". */
  disputed: boolean;
}

/** The stored format: `{ v, results }`. A new shape gets a new version, so old data is never misread. */
export const RESULTS_VERSION = 1;
export interface StoredResults {
  v: typeof RESULTS_VERSION;
  results: ResultRecord[];
}

const RESULTS: readonly ResultValue[] = ['yes', 'partly', 'no', 'dismissed', 'unanswered'];
const TRIGGERS: readonly Trigger[] = ['auto', 'offer', 'asked'];
const MAX_CONCEPT_CHARS = 60;
const MAX_DETAIL_CHARS = 80;
const LANGUAGE_ID = /^[A-Za-z0-9][\w.+#-]{0,39}$/;

export interface RecordInput {
  question: { concept: string; category: Category; area: Area; detail: string; severity: 'info' | 'warning' };
  trigger: Trigger;
  result: ResultValue;
  firstResult: ResultValue;
  answers: number;
  hints: number;
  reviewSuggested: boolean;
  pasted: boolean;
  language: string;
  disputed: boolean;
  at: Date;
}

/** Builds a record from these fields only: whatever else the caller has can't end up in it. */
export function buildRecord(input: RecordInput): ResultRecord {
  const count = (n: number) => Math.min(3, Math.max(0, Math.trunc(n)));
  return {
    area: AREAS.includes(input.question.area) ? input.question.area : 'language',
    concept: input.question.concept.replace(/\s+/g, ' ').trim().slice(0, MAX_CONCEPT_CHARS),
    detail: input.question.detail.replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL_CHARS),
    category: input.question.category,
    severity: input.question.severity === 'warning' ? 'warning' : 'info',
    trigger: TRIGGERS.includes(input.trigger) ? input.trigger : 'auto',
    result: input.result,
    firstResult: input.firstResult,
    answers: count(input.answers),
    hints: count(input.hints),
    reviewSuggested: input.reviewSuggested === true,
    fixedAfter: false,
    pasted: input.pasted === true,
    language: LANGUAGE_ID.test(input.language) ? input.language : 'unknown',
    week: isoWeek(input.at),
    disputed: input.disputed === true,
  };
}

/** ISO 8601 week, "YYYY-Www", in UTC. The year is the week's year, which can differ at New Year. */
export function isoWeek(at: Date): string {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  // Thursday of this week decides the year.
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Reads stored results, dropping anything that isn't a valid record. Unknown formats read as empty. */
export function parseStoredResults(raw: unknown): ResultRecord[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [];
  const s = raw as { v?: unknown; results?: unknown };
  if (s.v !== RESULTS_VERSION || !Array.isArray(s.results)) return [];
  return s.results.filter(isRecord);
}

function isRecord(r: unknown): r is ResultRecord {
  if (typeof r !== 'object' || r === null) return false;
  const x = r as Record<string, unknown>;
  return (
    AREAS.includes(x.area as Area) &&
    typeof x.concept === 'string' &&
    typeof x.detail === 'string' &&
    CATEGORIES.includes(x.category as Category) &&
    (x.severity === 'info' || x.severity === 'warning') &&
    TRIGGERS.includes(x.trigger as Trigger) &&
    RESULTS.includes(x.result as ResultValue) &&
    RESULTS.includes(x.firstResult as ResultValue) &&
    Number.isInteger(x.answers) &&
    Number.isInteger(x.hints) &&
    typeof x.reviewSuggested === 'boolean' &&
    typeof x.fixedAfter === 'boolean' &&
    typeof x.pasted === 'boolean' &&
    typeof x.language === 'string' &&
    typeof x.week === 'string' &&
    /^\d{4}-W\d{2}$/.test(x.week) &&
    typeof x.disputed === 'boolean'
  );
}

/**
 * A result for the log: only fields that can't carry code (type, area, result, counts, flags).
 * Never `concept` or `detail`: the log is a file on disk that people paste into bug reports.
 */
export function describeRecord(r: ResultRecord): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const result = r.firstResult !== r.result ? `${r.result} (first: ${r.firstResult})` : r.result;
  return [
    r.category,
    r.area,
    result,
    count(r.answers, 'answer'),
    count(r.hints, 'hint'),
    r.trigger,
    ...(r.pasted ? ['pasted'] : []),
    ...(r.disputed ? ['disputed'] : []),
    ...(r.fixedAfter ? ['fixed afterwards'] : []),
  ].join(' · ');
}
