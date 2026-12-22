// The session summary (SPEC §8, `Ponder: Summarize session`): what came up since the session
// started, how it went, and what to review. Computed by Ponder from the session's result records,
// never by the model. Pure: no `vscode`.
// Records hold no answers, code or question text, so neither the summary nor its Markdown can.

import { CATEGORY_TOPIC } from './categories';
import { GETTING_THERE_FROM, scoreOf, SOLID_FROM } from './levels';
import { sameConcept } from './repeats';
import { ResultRecord } from './resultRecord';
import { RatingValue, usefulLabel } from './rating';
import { ReviewLink, reviewLinks } from './reviewLinks';

/** A session ends after this long without a question; the next question starts a new one. */
export const SESSION_GAP_MS = 60 * 60_000;

/** One session: kept in memory only, so reloading VS Code starts a new one. */
export interface Session {
  startedAt: number;
  lastQuestionAt: number;
  /** When a question last arrived or ended. */
  lastActivityAt: number;
  /** How each finished question went, oldest first. */
  results: ResultRecord[];
  /** One slot per question asked: 👍, 👎, or empty (not rated, or taken back). */
  ratings: { value?: RatingValue }[];
}

/** The session a question arriving at `now` belongs to: the current one, or a new one after a gap. */
export function sessionForQuestion(current: Session | undefined, now: number): Session {
  if (!current || now - current.lastQuestionAt > SESSION_GAP_MS) {
    return { startedAt: now, lastQuestionAt: now, lastActivityAt: now, results: [], ratings: [] };
  }
  current.lastQuestionAt = now;
  current.lastActivityAt = now;
  return current;
}

/**
 * How a concept went, in the mockups' words. `unanswered`: no checked answer.
 * `disputed`: the only checked answers are ones the learner disagreed with.
 */
export type ConceptRating = 'solid' | 'review' | 'revisit' | 'unanswered' | 'disputed';

export const RATING_LABEL: Readonly<Record<ConceptRating, string>> = {
  solid: '●●● solid',
  review: '●●○ review',
  revisit: '●○○ revisit',
  unanswered: 'not answered',
  disputed: 'you disagreed',
};

export interface SummaryConcept {
  concept: string;
  rating: ConceptRating;
}

export interface SummaryReview {
  concept: string;
  /** Built by Ponder from the concept and the language, never by the model. */
  links: ReviewLink[];
}

export interface SessionSummary {
  /** "Today", or the day it started: "20 December 2026". */
  day: string;
  /** "1 h 12 min". */
  duration: string;
  /** "Java + Python", in the order they came up. */
  languages: string;
  /** Their goal, if they set one: in the Markdown (the panel shows it in its goal bar). */
  goal?: string;
  questions: number;
  right: number;
  neededHints: number;
  /** 👍 out of the rated questions; none rated: absent. */
  rated?: { useful: number; of: number };
  /** Results left out of the two counts above because the learner disagreed. */
  disputed: number;
  concepts: SummaryConcept[];
  /** The weakest concepts, weakest first. */
  review: SummaryReview[];
}

export const MAX_REVIEW = 3;

const LANGUAGE_LABEL: Readonly<Record<string, string>> = {
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  javascriptreact: 'JavaScript',
  kotlin: 'Kotlin',
  php: 'PHP',
  python: 'Python',
  ruby: 'Ruby',
  rust: 'Rust',
  shellscript: 'Shell',
  sql: 'SQL',
  swift: 'Swift',
  typescript: 'TypeScript',
  typescriptreact: 'TypeScript',
};
const languageLabel = (id: string) =>
  Object.prototype.hasOwnProperty.call(LANGUAGE_LABEL, id) ? LANGUAGE_LABEL[id] : id.charAt(0).toUpperCase() + id.slice(1);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The learner's local date: "21 December 2026". */
const dateLabel = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/** "under a minute", "14 min", "1 h 5 min". */
export function durationLabel(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return 'under a minute';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

interface Group {
  concept: string;
  records: ResultRecord[];
}

/** Records about the same concept together, in the order the concepts came up. */
function byConcept(records: readonly ResultRecord[]): Group[] {
  const groups: Group[] = [];
  for (const r of records) {
    // Without a concept, the question type says what it was about.
    const concept = r.concept.trim() || CATEGORY_TOPIC[r.category];
    const group = groups.find((g) => sameConcept(g.concept, concept));
    if (group) group.records.push(r);
    else groups.push({ concept, records: [r] });
  }
  return groups;
}

/** The mean of a concept's scores, `undefined` when none of its answers counts. */
function scoreOfGroup(records: readonly ResultRecord[]): number | undefined {
  const scores = records.map(scoreOf).filter((s): s is number => s !== undefined);
  return scores.length === 0 ? undefined : scores.reduce((a, b) => a + b, 0) / scores.length;
}

/** Disputed and checked: left out of the counts. Skipping a question can't be disputed. */
const isDisputed = (r: ResultRecord) => r.disputed && (r.result === 'yes' || r.result === 'partly' || r.result === 'no');

function ratingOf(records: readonly ResultRecord[]): ConceptRating {
  const score = scoreOfGroup(records);
  if (score === undefined) return records.some(isDisputed) ? 'disputed' : 'unanswered';
  return score >= SOLID_FROM ? 'solid' : score >= GETTING_THERE_FROM ? 'review' : 'revisit';
}

/** "Python docs", "Web search": the concept is right above the links here, so they needn't repeat it. */
function shortLinks(concept: string, languageId: string): ReviewLink[] {
  const links = reviewLinks(concept, languageId);
  return links.map((l, i) => ({ url: l.url, label: i === links.length - 1 ? 'Web search' : l.label.split(':')[0] }));
}

/** The summary, or `undefined` when no question of the session has ended yet. */
export function summarizeSession(session: Session | undefined, now: number, goal?: string): SessionSummary | undefined {
  if (!session || session.results.length === 0) return undefined;
  const { results, startedAt, lastActivityAt } = session;
  const rated = session.ratings.filter((r) => r.value !== undefined);
  const groups = byConcept(results);
  const scored = results.filter((r) => scoreOf(r) !== undefined);
  const day = dateLabel(new Date(startedAt));
  // Long after the last question, the session is what it was then, not still running.
  const end = now - lastActivityAt > SESSION_GAP_MS ? lastActivityAt : now;
  return {
    day: day === dateLabel(new Date(now)) ? 'Today' : day,
    duration: durationLabel(end - startedAt),
    languages: [...new Set(results.map((r) => r.language).filter((l) => l !== 'unknown').map(languageLabel))].join(' + '),
    ...(goal ? { goal } : {}),
    questions: results.length,
    right: scored.filter((r) => r.result === 'yes').length,
    neededHints: scored.filter((r) => r.hints > 0).length,
    ...(rated.length > 0 ? { rated: { useful: rated.filter((r) => r.value === 'up').length, of: rated.length } } : {}),
    disputed: results.filter(isDisputed).length,
    concepts: groups.map((g) => ({ concept: g.concept, rating: ratingOf(g.records) })),
    review: groups
      .map((g) => ({ ...g, score: scoreOfGroup(g.records) }))
      .filter((g): g is Group & { score: number } => g.score !== undefined && g.score < SOLID_FROM)
      .sort((a, b) => a.score - b.score)
      .slice(0, MAX_REVIEW)
      .map((g) => ({ concept: g.concept, links: shortLinks(g.concept, g.records[g.records.length - 1].language) })),
  };
}

export const disputedNote = (n: number): string =>
  n === 1 ? "1 result you disagreed with isn't counted." : `${n} results you disagreed with aren't counted.`;
export const NOTHING_TO_REVIEW = 'Nothing stands out from this session.';

/** A concept is the model's free text: it must not become Markdown or HTML. */
const escapeMarkdown = (s: string) => s.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|#~&]/g, '\\$&');

/** The summary as a Markdown document. `now` dates it when the session is from today. */
export function sessionMarkdown(s: SessionSummary, now: number): string {
  const day = s.day === 'Today' ? dateLabel(new Date(now)) : s.day;
  const lines = [
    '# Ponder session summary',
    '',
    [day, s.duration, ...(s.languages ? [escapeMarkdown(s.languages)] : [])].join(' · '),
    ...(s.goal ? ['', `Goal: ${escapeMarkdown(s.goal)}`] : []),
    '',
    `- Questions: ${s.questions}`,
    `- Answered right: ${s.right}`,
    `- Needed hints: ${s.neededHints}`,
    ...(s.rated ? [`- Rated useful: ${usefulLabel(s.rated.useful, s.rated.of)}`] : []),
    ...(s.disputed > 0 ? ['', disputedNote(s.disputed)] : []),
    '',
    '## Concepts',
    '',
    '| Concept | How it went |',
    '|---|---|',
    ...s.concepts.map((c) => `| ${escapeMarkdown(c.concept)} | ${RATING_LABEL[c.rating]} |`),
    '',
    '## To review next time',
    '',
    ...(s.review.length === 0
      ? [NOTHING_TO_REVIEW]
      : s.review.map((r) => `- ${escapeMarkdown(r.concept)}: ${r.links.map((l) => `[${escapeMarkdown(l.label)}](<${l.url}>)`).join(' · ')}`)),
  ];
  return `${lines.join('\n')}\n`;
}
