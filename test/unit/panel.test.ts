import { describe, expect, it } from 'vitest';
import { Question } from '../../src/llm/prompts';
import { addReview, answer, dispute, evaluated, evaluationFailed, hint, startExchange } from '../../src/tutor/exchange';
import { panelState } from '../../src/tutor/panelState';
import { MAX_ANSWER_CHARS, parseFromPanel, sessionLabel, splitInlineCode } from '../../src/ui/panel/protocol';

const q: Question = {
  category: 'edge_case',
  question: 'What happens when `average` is called with an empty list?',
  anchor: { startLine: 5, endLine: 5 },
  severity: 'info',
  hints: ['a', 'b', 'c'],
  concept: 'empty input',
  area: 'errors',
  detail: '',
};

describe('panelState', () => {
  const open = (exchange = startExchange(q.hints), waiting = true) => ({ question: q, line: 7, exchange, waiting });

  it('shows the waiting question as Ponder’s message, labelled with its type and current line', () => {
    expect(panelState(open(), 1000)).toEqual({
      sessionStartedAt: 1000,
      status: { kind: 'ready' },
      messages: [{ kind: 'ai', label: 'Edge case · line 7', text: q.question }],
      hasQuestion: true,
      stopAsking: 'Stop asking about edge cases',
      canAnswer: true,
      checking: false,
      hintsLeft: 3,
      canRate: true,
    });
  });

  it('offers Stop asking only while the question waits', () => {
    expect(panelState(open(startExchange(q.hints), false), 1000).stopAsking).toBeUndefined();
  });

  it('is empty when there is no question', () => {
    expect(panelState(undefined, 1000)).toMatchObject({ messages: [], hasQuestion: false, canAnswer: false, hintsLeft: 0 });
  });

  it('shows the exchange: answers, hints and verdicts in the mockups’ styles', () => {
    let ex = answer(startExchange(q.hints), 'It returns 0?')!;
    ex = evaluated(ex, { correct: 'partly', feedback: 'Half right.', followUp: 'What is `len(nums)`?' });
    ex = hint(ex);
    ex = evaluated(answer(ex, 'ZeroDivisionError')!, { correct: 'no', feedback: 'Not that.' });
    ex = evaluated(answer(ex, 'It raises')!, { correct: 'yes', feedback: 'Exactly.' });
    expect(panelState(open(ex), 0).messages.slice(1)).toEqual([
      { kind: 'me', text: 'It returns 0?' },
      { kind: 'partly', pip: 'hint', label: 'Partly right', text: 'Half right. What is `len(nums)`?' },
      { kind: 'hint', label: 'Hint 1 of 3', text: 'a' },
      { kind: 'me', text: 'ZeroDivisionError' },
      { kind: 'ai', pip: 'ask', label: 'Not quite', text: 'Not that.' },
      { kind: 'me', text: 'It raises' },
      { kind: 'ok', pip: 'yay', label: '✓ Correct', text: 'Exactly.' },
    ]);
  });

  it('shows what to review, with its links', () => {
    let ex = startExchange(q.hints);
    for (const a of ['a', 'b', 'c']) ex = evaluated(answer(ex, a)!, { correct: 'no', feedback: 'No.' });
    ex = addReview(ex, { kind: 'review', text: 'Read up on empty input.', links: [{ label: 'Python docs', url: 'https://docs.python.org/3/search.html?q=x' }] });
    expect(panelState(open(ex, false), 0).messages.at(-1)).toEqual({
      kind: 'review',
      label: '📚 Worth reviewing',
      text: 'Read up on empty input.',
      links: [{ label: 'Python docs', url: 'https://docs.python.org/3/search.html?q=x' }],
    });
  });

  it('says when an answer couldn’t be checked', () => {
    const ex = evaluationFailed(answer(startExchange(q.hints), 'x')!, "Couldn't check that answer. Try again.");
    expect(panelState(open(ex), 0).messages.at(-1)).toEqual({ kind: 'ai', label: 'Not checked', text: "Couldn't check that answer. Try again." });
  });

  it('waits while an answer is being checked', () => {
    const s = panelState(open(answer(startExchange(q.hints), 'x')!), 0);
    expect(s).toMatchObject({ checking: true, canAnswer: true });
    expect(s.dispute).toBeUndefined();
  });

  it('counts down the hints', () => {
    expect(panelState(open(hint(hint(startExchange(q.hints)))), 0).hintsLeft).toBe(1);
  });

  it('closes the answer box once the exchange is done, but keeps the conversation', () => {
    const ex = evaluated(answer(startExchange(q.hints), 'x')!, { correct: 'yes', feedback: 'Yes.' });
    const s = panelState(open(ex, false), 0);
    expect(s).toMatchObject({ hasQuestion: false, canAnswer: false, hintsLeft: 0, dispute: 'offer' });
    expect(s.messages).toHaveLength(3);
  });

  it('ends with a way back to the code: after a correct answer', () => {
    const ex = evaluated(answer(startExchange(q.hints), 'x')!, { correct: 'yes', feedback: 'Yes.' });
    expect(panelState(open(ex, false), 0).ended).toBe('correct');
  });

  it('ends with a way back to the code: after running out of answers', () => {
    let ex = startExchange(q.hints);
    for (const a of ['a', 'b', 'c']) ex = evaluated(answer(ex, a)!, { correct: 'no', feedback: 'No.' });
    expect(panelState(open(ex, false), 0).ended).toBe('review');
  });

  it('has no ending while the exchange is open', () => {
    const ex = evaluated(answer(startExchange(q.hints), 'x')!, { correct: 'no', feedback: 'No.' });
    expect(panelState(open(ex), 0).ended).toBeUndefined();
    expect(panelState(undefined, 0).ended).toBeUndefined();
  });

  it('offers "I disagree" after an assessment, and shows when it was marked', () => {
    const ex = evaluated(answer(startExchange(q.hints), 'x')!, { correct: 'no', feedback: 'No.' });
    expect(panelState(open(ex), 0).dispute).toBe('offer');
    expect(panelState(open(dispute(ex)), 0).dispute).toBe('marked');
    expect(panelState(open(), 0).dispute).toBeUndefined();
  });

  it('carries whether Ponder can ask, so the empty panel gives advice that works', () => {
    expect(panelState(undefined, undefined, { kind: 'off' }).status).toEqual({ kind: 'off' });
    expect(panelState(undefined, undefined, { kind: 'setup', reason: 'No model' }).status).toEqual({ kind: 'setup', reason: 'No model' });
  });
});

describe('parseFromPanel: only exact shapes from the panel are acted on', () => {
  it('accepts the known messages', () => {
    for (const type of ['ready', 'showInCode', 'dismiss', 'turnOn', 'setUp', 'hint', 'disagree', 'confirmClose', 'cancelClose', 'backToCode', 'askAnother', 'mute', 'showProgress'] as const) {
      expect(parseFromPanel({ type, extra: 'ignored' })).toEqual({ type });
    }
    expect(parseFromPanel({ type: 'answer', text: '  It returns 0  ' })).toEqual({ type: 'answer', text: 'It returns 0' });
  });

  it('accepts a link to open, which the extension checks against the links it sent', () => {
    expect(parseFromPanel({ type: 'openLink', url: 'https://docs.python.org/3/search.html?q=x' })).toEqual({
      type: 'openLink',
      url: 'https://docs.python.org/3/search.html?q=x',
    });
  });

  it('rejects anything else', () => {
    expect(parseFromPanel(null)).toBeUndefined();
    expect(parseFromPanel('dismiss')).toBeUndefined();
    expect(parseFromPanel({ type: 'runCommand', command: 'workbench.action.files.delete' })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer' })).toBeUndefined();
    expect(parseFromPanel({ type: 'openLink' })).toBeUndefined();
    expect(parseFromPanel({ type: 'openLink', url: 42 })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer', text: '   ' })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer', text: 'x'.repeat(MAX_ANSWER_CHARS + 1) })).toBeUndefined();
  });
});

describe('sessionLabel', () => {
  it('shows nothing before the first question', () => {
    expect(sessionLabel(undefined, 99_000)).toBe('');
  });

  it('reads like the mockup header', () => {
    expect(sessionLabel(0, 30_000)).toBe('Session · just started');
    expect(sessionLabel(0, 14 * 60_000)).toBe('Session · 14 min');
    expect(sessionLabel(0, 65 * 60_000)).toBe('Session · 1 h 5 min');
  });
});

describe('splitInlineCode', () => {
  it('marks text in backticks as code', () => {
    expect(splitInlineCode('What does `len(nums)` return?')).toEqual([
      { code: false, text: 'What does ' },
      { code: true, text: 'len(nums)' },
      { code: false, text: ' return?' },
    ]);
  });

  it('leaves an unmatched backtick as text, and markup as text', () => {
    expect(splitInlineCode('a ` b <img src=x>')).toEqual([{ code: false, text: 'a ` b <img src=x>' }]);
  });
});

describe('parseFromPanel: the session goal', () => {
  it('takes text, empty included (it clears the goal)', () => {
    expect(parseFromPanel({ type: 'setGoal', goal: 'recursion' })).toEqual({ type: 'setGoal', goal: 'recursion' });
    expect(parseFromPanel({ type: 'setGoal', goal: '' })).toEqual({ type: 'setGoal', goal: '' });
  });

  it('refuses anything else', () => {
    expect(parseFromPanel({ type: 'setGoal' })).toBeUndefined();
    expect(parseFromPanel({ type: 'setGoal', goal: 5 })).toBeUndefined();
    expect(parseFromPanel({ type: 'setGoal', goal: 'x'.repeat(1_001) })).toBeUndefined();
  });
});

describe('rating a question', () => {
  it('reads 👍 and 👎 only', () => {
    expect(parseFromPanel({ type: 'rate', value: 'up' })).toEqual({ type: 'rate', value: 'up' });
    expect(parseFromPanel({ type: 'rate', value: 'down' })).toEqual({ type: 'rate', value: 'down' });
    expect(parseFromPanel({ type: 'rate', value: 'meh' })).toBeUndefined();
    expect(parseFromPanel({ type: 'rate' })).toBeUndefined();
  });

  it('the panel can rate a question it shows, and shows the rating', () => {
    const conv = { question: q, line: 7, exchange: startExchange(q.hints), waiting: true };
    expect(panelState(conv, 0).canRate).toBe(true);
    expect(panelState(conv, 0).rating).toBeUndefined();
    expect(panelState({ ...conv, rating: 'down' as const }, 0).rating).toBe('down');
    expect(panelState(undefined, 0).canRate).toBe(false);
  });
});
