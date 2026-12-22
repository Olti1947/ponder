// Levels and trends (SPEC §8): how well the learner is doing on a topic (an area or a question
// type), and whether that is changing. Computed by Ponder from the result records alone, never
// by the model, and every level and trend carries the evidence it rests on. Pure: no `vscode`.

import { isoWeek, ResultRecord } from './resultRecord';

export type LevelName = 'needs-practice' | 'getting-there' | 'solid';
export type TrendName = 'improving' | 'steady' | 'slipping';

/** About the learner's progress on a topic, never a grade of the person. */
export const LEVEL_LABEL: Readonly<Record<LevelName, string>> = {
  'needs-practice': 'Needs practice',
  'getting-there': 'Getting there',
  solid: 'Solid',
};
export const TREND_LABEL: Readonly<Record<TrendName, string>> = { improving: 'Improving', steady: 'Steady', slipping: 'Slipping' };

/** Checked answers a level needs. */
export const MIN_LEVEL_ANSWERS = 3;
/** Checked answers in `TREND_WEEKS` a trend needs: at least 2 in each half. */
export const MIN_TREND_ANSWERS = 4;
/** A level reads this many of the most recent checked answers. */
const LEVEL_ANSWERS = 10;
/** An answer this many weeks old counts half as much toward a level. */
const HALF_LIFE_WEEKS = 4;
/** A trend compares answers from this many weeks, this week included. */
const TREND_WEEKS = 8;
/** A trend needs the later half to score this much higher (or lower) than the earlier. */
const TREND_DELTA = 0.15;
export const SOLID_FROM = 0.75;
export const GETTING_THERE_FROM = 0.4;

export interface Level {
  level: LevelName;
  /** 0–1, recent weeks weighing more. */
  score: number;
  /** "6 of 9 right · 4 hints · last 3 weeks". */
  evidence: string;
}

export interface Trend {
  trend: TrendName;
  /** "earlier 1 of 3 right → recently 3 of 3". */
  evidence: string;
}

export interface Assessment {
  level?: Level;
  /** Without a level: when one comes, "needs 3 answers · has 2". */
  levelNote: string;
  trend?: Trend;
  /** Without a trend: when one comes, "needs 4 recent answers · has 3" (recent: last 8 weeks). */
  trendNote: string;
}

/**
 * One checked answer as a score from 0 to 1, or `undefined` for a result that says nothing
 * about understanding (Not now, unanswered) or that the learner disputed.
 * Right: 1, minus 0.15 per hint and per extra try, at least 0.5. Partly right: 0.5, minus 0.1
 * per hint, at least 0.25. Not quite: 0.
 */
export function scoreOf(r: ResultRecord): number | undefined {
  if (r.disputed) return undefined;
  const extraTries = Math.max(0, r.answers - 1);
  if (r.result === 'yes') return Math.max(0.5, 1 - 0.15 * (r.hints + extraTries));
  if (r.result === 'partly') return Math.max(0.25, 0.5 - 0.1 * r.hints);
  if (r.result === 'no') return 0;
  return undefined;
}

/** Weeks since 1970 of an ISO week "YYYY-Www", counted from its Monday. */
function weekIndex(week: string): number {
  const [year, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(year, 0, 4);
  const jan4Day = new Date(jan4).getUTCDay() || 7;
  const monday = jan4 - (jan4Day - 1) * 86_400_000 + (w - 1) * 7 * 86_400_000;
  return Math.round(monday / (7 * 86_400_000));
}

/** Whole ISO weeks from `from` to `to`. */
export function weeksBetween(from: string, to: string): number {
  return weekIndex(to) - weekIndex(from);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface Scored {
  record: ResultRecord;
  score: number;
  /** Weeks before the current week. */
  age: number;
}

const rightOf = (xs: Scored[]) => xs.filter((x) => x.record.result === 'yes').length;
const mean = (xs: Scored[]) => xs.reduce((n, x) => n + x.score, 0) / xs.length;

/**
 * The level and trend of one topic from its records, oldest first (the order they are stored
 * in). `now` decides how old each week is.
 */
export function assess(records: readonly ResultRecord[], now: Date): Assessment {
  const thisWeek = isoWeek(now);
  const scored: Scored[] = [];
  for (const record of records) {
    const score = scoreOf(record);
    if (score !== undefined) scored.push({ record, score, age: Math.max(0, weeksBetween(record.week, thisWeek)) });
  }

  let level: Level | undefined;
  const recent = scored.slice(-LEVEL_ANSWERS);
  if (recent.length >= MIN_LEVEL_ANSWERS) {
    let sum = 0;
    let weights = 0;
    for (const x of recent) {
      const w = 0.5 ** (x.age / HALF_LIFE_WEEKS);
      sum += w * x.score;
      weights += w;
    }
    const score = sum / weights;
    const hints = recent.reduce((n, x) => n + x.record.hints, 0);
    const span = Math.max(...recent.map((x) => x.age));
    level = {
      level: score >= SOLID_FROM ? 'solid' : score >= GETTING_THERE_FROM ? 'getting-there' : 'needs-practice',
      score,
      evidence: `${rightOf(recent)} of ${recent.length} right · ${hints === 0 ? 'no hints' : plural(hints, 'hint')} · ${span === 0 ? 'this week' : `last ${span + 1} weeks`}`,
    };
  }

  let trend: Trend | undefined;
  const window = scored.filter((x) => x.age < TREND_WEEKS);
  if (window.length >= MIN_TREND_ANSWERS) {
    const earlier = window.slice(0, Math.floor(window.length / 2));
    const later = window.slice(earlier.length);
    const delta = mean(later) - mean(earlier);
    trend = {
      trend: delta >= TREND_DELTA ? 'improving' : delta <= -TREND_DELTA ? 'slipping' : 'steady',
      evidence: `earlier ${rightOf(earlier)} of ${earlier.length} right → recently ${rightOf(later)} of ${later.length}`,
    };
  }

  return {
    level,
    levelNote: level ? '' : `needs ${MIN_LEVEL_ANSWERS} answers · has ${scored.length}`,
    trend,
    trendNote: trend ? '' : `needs ${MIN_TREND_ANSWERS} recent answers · has ${window.length}`,
  };
}
