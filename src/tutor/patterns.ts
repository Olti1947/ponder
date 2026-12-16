// Learning patterns (SPEC §8): habits the learner's results show, such as needing hints on one
// topic or understanding typed code better than pasted code. Found by Ponder with fixed
// thresholds and worded from fixed templates, never by the model; each carries its evidence.
// About learning, never personality. Pure: no `vscode`.

import { AREA_LABEL, AREAS } from './areas';
import { Category, CATEGORIES, CATEGORY_TOPIC } from './categories';
import { ResultRecord } from './resultRecord';

export type PatternKind = 'hints' | 'second-try' | 'typed-vs-pasted' | 'fixes' | 'asking' | 'skips';

export interface Pattern {
  kind: PatternKind;
  /** To "you", e.g. "You usually need 2 hints on edge cases". */
  text: string;
  /** What it rests on, e.g. "9 hints in 5 answers". */
  evidence: string;
  /** How marked it is, 0–1: the strongest show first. */
  strength: number;
  /** For a skipped question type: the category to offer muting. */
  mute?: Category;
}

/** At most this many patterns show. */
export const MAX_PATTERNS = 5;
/** At most this many hint patterns, so one habit doesn't crowd out the others. */
const MAX_HINT_PATTERNS = 2;

/** Words about the person rather than their learning. No template uses them; a test checks. */
export const BANNED_WORDS: readonly string[] = [
  'careless',
  'lazy',
  'anxious',
  'bad at',
  'stupid',
  'dumb',
  'sloppy',
  'slow',
  'weak',
  'smart',
  'clever',
  'talented',
  'gifted',
  'struggle',
];

const verdict = (r: ResultRecord) => r.result === 'yes' || r.result === 'partly' || r.result === 'no';
/** Checked and not disputed: what patterns about answers rest on. */
const scored = (r: ResultRecord) => verdict(r) && !r.disputed;
const right = (rs: ResultRecord[]) => rs.filter((r) => r.result === 'yes').length;
const rate = (rs: ResultRecord[]) => right(rs) / rs.length;

/** Topics by name: question types ("edge cases") and areas ("control flow"), each once. */
function topics(records: ResultRecord[]): [string, ResultRecord[]][] {
  const byName = new Map<string, ResultRecord[]>();
  const add = (name: string, rs: ResultRecord[]) => {
    if (rs.length > 0 && !byName.has(name)) byName.set(name, rs);
  };
  for (const c of CATEGORIES) add(CATEGORY_TOPIC[c], records.filter((r) => r.category === c));
  for (const a of AREAS) add(AREA_LABEL[a].toLowerCase(), records.filter((r) => r.area === a));
  return [...byName];
}

function hintHabits(records: ResultRecord[]): Pattern[] {
  return topics(records.filter(scored))
    .filter(([, rs]) => rs.length >= 4)
    .map(([name, rs]): Pattern | undefined => {
      const hints = rs.reduce((n, r) => n + r.hints, 0);
      const mean = hints / rs.length;
      if (mean < 1.5) return undefined;
      const n = Math.round(mean);
      return {
        kind: 'hints',
        text: `You usually need ${n} ${n === 1 ? 'hint' : 'hints'} on ${name}`,
        evidence: `${hints} hints in ${rs.length} answers`,
        strength: mean / 3,
      };
    })
    .filter((p): p is Pattern => p !== undefined)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, MAX_HINT_PATTERNS);
}

function secondTry(records: ResultRecord[]): Pattern[] {
  const notAtFirst = records.filter((r) => scored(r) && (r.firstResult === 'partly' || r.firstResult === 'no'));
  if (notAtFirst.length < 4) return [];
  const k = right(notAtFirst);
  if (k / notAtFirst.length < 0.5) return [];
  return [
    {
      kind: 'second-try',
      text: 'You often get it right after a follow-up question',
      evidence: `${k} of ${notAtFirst.length} answers that weren't right at first`,
      strength: k / notAtFirst.length,
    },
  ];
}

function typedVsPasted(records: ResultRecord[]): Pattern[] {
  const typed = records.filter((r) => scored(r) && !r.pasted);
  const pasted = records.filter((r) => scored(r) && r.pasted);
  if (typed.length < 3 || pasted.length < 3) return [];
  const gap = rate(typed) - rate(pasted);
  if (Math.abs(gap) < 0.25) return [];
  return [
    {
      kind: 'typed-vs-pasted',
      text: gap > 0 ? 'You understand code you typed better than code you pasted' : 'You understand code you pasted better than code you typed',
      evidence: `${right(typed)} of ${typed.length} right on typed code · ${right(pasted)} of ${pasted.length} on pasted code`,
      strength: Math.abs(gap),
    },
  ];
}

function fixes(records: ResultRecord[]): Pattern[] {
  const bugs = records.filter((r) => r.severity === 'warning' && !r.disputed);
  if (bugs.length < 4) return [];
  const k = bugs.filter((r) => r.fixedAfter).length;
  if (k / bugs.length < 0.5) return [];
  return [
    {
      kind: 'fixes',
      text: 'You often fix your code after a question about a likely bug',
      evidence: `${k} of ${bugs.length} bug questions`,
      strength: k / bugs.length,
    },
  ];
}

function asking(records: ResultRecord[]): Pattern[] {
  const asked = records.filter((r) => scored(r) && r.trigger === 'asked');
  const other = records.filter((r) => scored(r) && r.trigger !== 'asked');
  if (asked.length < 3 || other.length < 3) return [];
  const gap = rate(asked) - rate(other);
  if (Math.abs(gap) < 0.25) return [];
  return [
    {
      kind: 'asking',
      text:
        gap > 0
          ? 'You answer questions you ask for better than ones Ponder asks on its own'
          : 'You answer the questions Ponder asks on its own better than ones you ask for',
      evidence: `${right(asked)} of ${asked.length} right when you asked · ${right(other)} of ${other.length} otherwise`,
      strength: Math.abs(gap),
    },
  ];
}

function skips(records: ResultRecord[], muted: readonly Category[]): Pattern[] {
  return CATEGORIES.filter((c) => !muted.includes(c)).flatMap((category): Pattern[] => {
    const rs = records.filter((r) => r.category === category);
    if (rs.length < 4) return [];
    const k = rs.filter((r) => r.result === 'dismissed').length;
    if (k / rs.length < 0.75) return [];
    return [
      {
        kind: 'skips',
        text: `You usually skip ${CATEGORY_TOPIC[category]} questions`,
        evidence: `Not now on ${k} of ${rs.length}`,
        strength: k / rs.length,
        mute: category,
      },
    ];
  });
}

/**
 * The patterns the results support, strongest first, at most `MAX_PATTERNS`. `muted`: question
 * types already muted, which aren't offered for muting again.
 */
export function findPatterns(records: readonly ResultRecord[], muted: readonly Category[]): Pattern[] {
  const rs = [...records];
  return [...hintHabits(rs), ...secondTry(rs), ...typedVsPasted(rs), ...fixes(rs), ...asking(rs), ...skips(rs, muted)]
    .sort((a, b) => b.strength - a.strength)
    .slice(0, MAX_PATTERNS);
}
