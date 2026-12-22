// Spaced repetition (issue #12): a concept the learner got wrong comes back in a later week,
// at growing intervals, when their code touches it. Built from the stored result records alone,
// so nothing new is stored. Records hold the ISO week, never a date or time, so intervals are
// whole weeks and nothing comes back in the week it was missed. Pure: no `vscode`.

import { weeksBetween } from './levels';
import { sameConcept } from './repeats';
import { isoWeek, ResultRecord } from './resultRecord';

/** Weeks to wait before each re-ask: after a miss, then after each right answer. Then it's done. */
export const INTERVAL_WEEKS = [1, 2, 4, 8] as const;
/** At most this many go to the model. */
export const MAX_DUE = 3;
/** A right answer with this many hints or more doesn't move the schedule on. */
const HINTS_TO_HOLD = 2;

export interface DueConcept {
  /** As the model first wrote it; at most 60 characters (`buildRecord`). */
  concept: string;
  /** Wrong answers on it so far. */
  misses: number;
  /** Weeks past its due week: 0 means due this week. */
  weeksOverdue: number;
}

interface Schedule {
  concept: string;
  misses: number;
  /** Index into `INTERVAL_WEEKS`; `undefined`: not scheduled (never missed, or done). */
  step?: number;
  /** The week of its latest counted answer. */
  lastWeek: string;
}

/** Answers that count: checked and not disputed. Skips and unanswered questions aren't practice. */
const counts = (r: ResultRecord) => !r.disputed && (r.result === 'yes' || r.result === 'partly' || r.result === 'no');

/** The concepts due again at `now`, most overdue first, then the most missed; at most `MAX_DUE`. */
export function dueConcepts(records: readonly ResultRecord[], now: Date): DueConcept[] {
  const schedules: Schedule[] = [];
  for (const r of records) {
    const concept = r.concept.trim();
    if (!concept || !counts(r)) continue;
    let s = schedules.find((x) => sameConcept(x.concept, concept));
    if (!s) {
      s = { concept, misses: 0, lastWeek: r.week };
      schedules.push(s);
    }
    s.lastWeek = r.week;
    if (r.result === 'no') {
      // A miss starts the waits over.
      s.misses++;
      s.step = 0;
    } else if (s.step !== undefined && r.result === 'yes' && r.hints < HINTS_TO_HOLD) {
      // Right without much help: wait longer, or done after the last wait.
      s.step = s.step + 1 < INTERVAL_WEEKS.length ? s.step + 1 : undefined;
    }
    // Partly right, or right with a lot of help: the same wait again.
  }

  const thisWeek = isoWeek(now);
  return schedules
    .flatMap((s) => {
      if (s.step === undefined) return [];
      const overdue = weeksBetween(s.lastWeek, thisWeek) - INTERVAL_WEEKS[s.step];
      return overdue >= 0 ? [{ concept: s.concept, misses: s.misses, weeksOverdue: overdue }] : [];
    })
    .sort((a, b) => b.weeksOverdue - a.weeksOverdue || b.misses - a.misses)
    .slice(0, MAX_DUE);
}
