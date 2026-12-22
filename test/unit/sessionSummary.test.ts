import { describe, expect, it } from 'vitest';
import { ResultRecord } from '../../src/tutor/resultRecord';
import { durationLabel, Session, SESSION_GAP_MS, sessionForQuestion, sessionMarkdown, summarizeSession } from '../../src/tutor/sessionSummary';

const MIN = 60_000;
const start = new Date(2026, 11, 21, 14, 0).getTime();
const now = start + 72 * MIN;

const rec = (over: Partial<ResultRecord>): ResultRecord => ({
  area: 'errors',
  concept: 'empty input',
  detail: 'secretName is empty',
  category: 'edge_case',
  severity: 'info',
  trigger: 'auto',
  result: 'yes',
  firstResult: 'yes',
  answers: 1,
  hints: 0,
  reviewSuggested: false,
  fixedAfter: false,
  pasted: false,
  language: 'python',
  week: '2026-W52',
  disputed: false,
  ...over,
});
const session = (results: ResultRecord[], over: Partial<Session> = {}): Session => ({
  startedAt: start,
  lastQuestionAt: now - MIN,
  lastActivityAt: now - MIN,
  results,
  ratings: [],
  ...over,
});
const summary = (...results: ResultRecord[]) => summarizeSession(session(results), now)!;

describe('sessionForQuestion', () => {
  it('starts with the first question and continues with the next', () => {
    const s = sessionForQuestion(undefined, 1000);
    expect(s).toEqual({ startedAt: 1000, lastQuestionAt: 1000, lastActivityAt: 1000, results: [], ratings: [] });
    expect(sessionForQuestion(s, 1000 + SESSION_GAP_MS)).toBe(s);
    expect(s).toMatchObject({ startedAt: 1000, lastQuestionAt: 1000 + SESSION_GAP_MS });
  });

  it('starts a new one after more than an hour, leaving the old one as it was', () => {
    const old = sessionForQuestion(undefined, 1000);
    const later = 1001 + SESSION_GAP_MS;
    expect(sessionForQuestion(old, later)).toEqual({ startedAt: later, lastQuestionAt: later, lastActivityAt: later, results: [], ratings: [] });
    expect(old.lastQuestionAt).toBe(1000);
  });
});

describe('durationLabel', () => {
  it('reads like a duration', () => {
    expect(durationLabel(59_000)).toBe('under a minute');
    expect(durationLabel(14 * MIN)).toBe('14 min');
    expect(durationLabel(72 * MIN)).toBe('1 h 12 min');
  });
});

describe('summarizeSession', () => {
  it('has nothing to say before a question has ended', () => {
    expect(summarizeSession(undefined, now)).toBeUndefined();
    expect(summarizeSession(session([]), now)).toBeUndefined();
  });

  it('names the day, length and languages', () => {
    expect(summary(rec({ language: 'java' }), rec({}), rec({ language: 'java' }), rec({ language: 'unknown' }))).toMatchObject({
      day: 'Today',
      duration: '1 h 12 min',
      languages: 'Java + Python',
    });
    expect(summary(rec({ language: 'constructor' })).languages).toBe('Constructor');
  });

  it('stops the clock at the last activity once the session is over', () => {
    const s = session([rec({})], { lastActivityAt: start + 20 * MIN });
    expect(summarizeSession(s, start + 26 * 60 * MIN)).toMatchObject({ day: '21 December 2026', duration: '20 min' });
  });

  it('counts questions, right answers and questions that needed hints', () => {
    expect(summary(rec({}), rec({ hints: 2 }), rec({ result: 'no', hints: 1 }), rec({ result: 'dismissed', answers: 0 }))).toMatchObject({
      questions: 4,
      right: 2,
      neededHints: 2,
      disputed: 0,
    });
  });

  it('leaves disputed results out of the counts and ratings, and says how many', () => {
    const s = summary(rec({ concept: 'a', disputed: true, hints: 1 }), rec({ concept: 'b', disputed: true, result: 'no' }));
    expect(s).toMatchObject({ questions: 2, right: 0, neededHints: 0, disputed: 2, review: [] });
    expect(s.concepts.map((c) => c.rating)).toEqual(['disputed', 'disputed']);
  });

  it('rates each concept once, in the order they came up', () => {
    const s = summary(
      rec({ concept: 'Off-by-one' }),
      rec({ concept: 'value equality', result: 'partly' }),
      rec({ concept: 'nested loops', result: 'no' }),
      rec({ concept: 'off by one', hints: 1 }),
      rec({ concept: 'recursion', result: 'unanswered', answers: 0 }),
    );
    expect(s.concepts).toEqual([
      { concept: 'Off-by-one', rating: 'solid' },
      { concept: 'value equality', rating: 'review' },
      { concept: 'nested loops', rating: 'revisit' },
      { concept: 'recursion', rating: 'unanswered' },
    ]);
  });

  it('falls back to the question type without a concept', () => {
    expect(summary(rec({ concept: ' ' })).concepts[0].concept).toBe('edge cases');
  });

  it('suggests at most three concepts to review, weakest first, with links', () => {
    const s = summary(
      rec({ concept: 'a', result: 'partly' }),
      rec({ concept: 'b', result: 'no' }),
      rec({ concept: 'c', result: 'partly', hints: 2 }),
      rec({ concept: 'd', result: 'yes', hints: 3 }),
      rec({ concept: 'e' }),
    );
    expect(s.review.map((r) => r.concept)).toEqual(['b', 'c', 'a']);
    expect(s.review[0].links).toEqual([
      { label: 'Python docs', url: 'https://docs.python.org/3/search.html?q=b' },
      { label: 'Web search', url: 'https://duckduckgo.com/?q=python%20b' },
    ]);
  });

  it('links to a web search only, for a language without known docs', () => {
    expect(summary(rec({ result: 'no', language: 'lua' })).review[0].links.map((l) => l.label)).toEqual(['Web search']);
  });
});

describe('sessionMarkdown', () => {
  it('writes the whole summary', () => {
    const md = sessionMarkdown(summary(rec({}), rec({ concept: 'nested loops', result: 'no', hints: 1, language: 'java' })), now);
    expect(md).toBe(`# Ponder session summary

21 December 2026 · 1 h 12 min · Python + Java

- Questions: 2
- Answered right: 1
- Needed hints: 1

## Concepts

| Concept | How it went |
|---|---|
| empty input | ●●● solid |
| nested loops | ●○○ revisit |

## To review next time

- nested loops: [Java docs](<https://duckduckgo.com/?q=site%3Adocs.oracle.com%2Fjavase%20nested%20loops>) · [Web search](<https://duckduckgo.com/?q=java%20nested%20loops>)
`);
  });

  it('never holds the detail, which can pick up names from the code', () => {
    expect(sessionMarkdown(summary(rec({ result: 'no' })), now)).not.toContain('secretName');
  });

  it('escapes a concept, so it can’t become Markdown, HTML or a table cell', () => {
    const md = sessionMarkdown(summary(rec({ concept: 'a | b <img src=x> [x](y) `c`\n# d', result: 'no' })), now);
    expect(md).toContain('| a \\| b \\<img src=x\\> \\[x\\](y) \\`c\\` \\# d |');
    expect(md).not.toMatch(/(^|[^\\])<img/);
    expect(md).not.toMatch(/^# d/m);
  });

  it('says so when there is nothing to review, and mentions disputed results', () => {
    const md = sessionMarkdown(summary(rec({}), rec({ disputed: true })), now);
    expect(md).toContain('Nothing stands out from this session.');
    expect(md).toContain("1 result you disagreed with isn't counted.");
  });
});

describe('the session goal', () => {
  it('goes in the summary and its Markdown, escaped', () => {
    const s = summarizeSession(session([rec({})]), now, 'learn *loops* <b>')!;
    expect(s.goal).toBe('learn *loops* <b>');
    expect(sessionMarkdown(s, now)).toContain('\nGoal: learn \\*loops\\* \\<b\\>\n');
  });

  it('is left out without one', () => {
    expect(summarizeSession(session([rec({})]), now)!.goal).toBeUndefined();
    expect(sessionMarkdown(summary(rec({})), now)).not.toContain('Goal:');
  });
});

describe('how useful the questions were', () => {
  it('counts the session’s ratings, ignoring ones taken back', () => {
    const s = summarizeSession(session([rec({}), rec({}), rec({})], { ratings: [{ value: 'up' }, { value: 'down' }, {}, { value: 'up' }] }), now)!;
    expect(s.rated).toEqual({ useful: 2, of: 3 });
    expect(sessionMarkdown(s, now)).toContain('- Rated useful: 2 of 3 (67%)\n');
  });

  it('says nothing when no question was rated', () => {
    const s = summarizeSession(session([rec({})], { ratings: [{}] }), now)!;
    expect(s.rated).toBeUndefined();
    expect(sessionMarkdown(s, now)).not.toContain('Rated useful');
  });
});
