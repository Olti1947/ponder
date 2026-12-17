// What Ponder tells the model about the learner, so questions fit them (SPEC §6, §8): the level
// they declared, the level their results show, and which topics need practice or are solid.
// Labels only: never concepts, details, counts, languages or code. Pure: no `vscode`.

import { AREA_LABEL } from './areas';
import { CATEGORY_TOPIC } from './categories';
import { assess, LevelName } from './levels';
import { progressStats } from './progressStats';
import { ResultRecord } from './resultRecord';

/** What the learner says about themselves, on first run or with Ponder: Set your level. */
export type SelfLevel = 'beginner' | 'intermediate' | 'advanced';
export const SELF_LEVELS: readonly SelfLevel[] = ['beginner', 'intermediate', 'advanced'];
export const SELF_LEVEL_LABEL: Readonly<Record<SelfLevel, string>> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

/** A stored value as a level, or `undefined` if it isn't one. */
export function parseSelfLevel(raw: unknown): SelfLevel | undefined {
  return SELF_LEVELS.includes(raw as SelfLevel) ? (raw as SelfLevel) : undefined;
}

/** At most this many weak and this many solid topics go to the model. */
const MAX_TOPICS = 3;

export interface LearnerSummary {
  declared?: SelfLevel;
  /** The level over all their checked answers, and how many it rests on. */
  overall?: { level: LevelName; answers: number };
  /** Topics that need practice, weakest first: question types ("edge cases") and areas ("control flow"). */
  weak: string[];
  /** Solid topics, strongest first. */
  solid: string[];
}

/** Lower-case names, each once, at most `MAX_TOPICS`. */
function names(topics: { name: string; score: number }[]): string[] {
  return [...new Set(topics.map((t) => t.name))].slice(0, MAX_TOPICS);
}

/** What to tell the model, or `undefined` when there is nothing to say yet. */
export function learnerSummary(records: readonly ResultRecord[], declared: SelfLevel | undefined, now: Date): LearnerSummary | undefined {
  const stats = progressStats(records, now);
  const topics = [
    ...stats.categories.map((c) => ({ name: CATEGORY_TOPIC[c.category], level: c.assessment.level })),
    ...stats.areas.map((a) => ({ name: AREA_LABEL[a.area].toLowerCase(), level: a.assessment.level })),
  ].flatMap(({ name, level }) => (level ? [{ name, level: level.level, score: level.score }] : []));

  // Stable sorts: a question type comes before an area with the same score.
  const weak = names(topics.filter((t) => t.level === 'needs-practice').sort((a, b) => a.score - b.score));
  const solid = names(topics.filter((t) => t.level === 'solid').sort((a, b) => b.score - a.score));

  const all = assess(records, now);
  const answers = records.filter((r) => !r.disputed && (r.result === 'yes' || r.result === 'partly' || r.result === 'no')).length;
  const overall = all.level ? { level: all.level.level, answers } : undefined;

  if (!declared && !overall && weak.length === 0 && solid.length === 0) return undefined;
  return { ...(declared ? { declared } : {}), ...(overall ? { overall } : {}), weak, solid };
}
