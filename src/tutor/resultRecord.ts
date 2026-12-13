// Result records (SPEC §8): results, never answers. Pure: no `vscode`.
// A record says what concept a question checked and how it went. It never holds the answer
// text, the code or the question text (which names the learner's variables and lines).

import { Category, CATEGORIES } from './categories';
import { Verdict } from './exchange';

export type ResultValue = Verdict | 'dismissed';

export interface ResultRecord {
  /** What comprehension is measured against, e.g. "bounds checking". */
  concept: string;
  category: Category;
  result: ResultValue;
  /** Hints it took, 0–3. */
  hints: number;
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

const RESULTS: readonly ResultValue[] = ['yes', 'partly', 'no', 'dismissed'];
const MAX_CONCEPT_CHARS = 60;
const LANGUAGE_ID = /^[A-Za-z0-9][\w.+#-]{0,39}$/;

export interface RecordInput {
  question: { concept: string; category: Category };
  result: ResultValue;
  hints: number;
  pasted: boolean;
  language: string;
  disputed: boolean;
  at: Date;
}

/** Builds a record from these fields only: whatever else the caller has can't end up in it. */
export function buildRecord(input: RecordInput): ResultRecord {
  return {
    concept: input.question.concept.replace(/\s+/g, ' ').trim().slice(0, MAX_CONCEPT_CHARS),
    category: input.question.category,
    result: input.result,
    hints: Math.min(3, Math.max(0, Math.trunc(input.hints))),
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
    typeof x.concept === 'string' &&
    CATEGORIES.includes(x.category as Category) &&
    RESULTS.includes(x.result as ResultValue) &&
    Number.isInteger(x.hints) &&
    typeof x.pasted === 'boolean' &&
    typeof x.language === 'string' &&
    typeof x.week === 'string' &&
    /^\d{4}-W\d{2}$/.test(x.week) &&
    typeof x.disputed === 'boolean'
  );
}
