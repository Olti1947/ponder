import { describe, expect, it } from 'vitest';
import {
  answer,
  canAnswer,
  addReview,
  dispute,
  evaluated,
  needsReview,
  evaluationFailed,
  Exchange,
  hint,
  MAX_ANSWERS,
  resultOf,
  startExchange,
} from '../../src/tutor/exchange';

const hints = ['nudge', 'concept', 'spot'];

/** Answers and gets the given verdict back. */
function turn(ex: Exchange, text: string, correct: 'yes' | 'partly' | 'no', followUp?: string): Exchange {
  const asked = answer(ex, text);
  if (!asked) throw new Error('answer refused');
  return evaluated(asked, { correct, feedback: `feedback for ${text}`, followUp });
}

describe('exchange', () => {
  it('starts open, with nothing said yet', () => {
    const ex = startExchange(hints);
    expect(ex).toMatchObject({ turns: [], answers: 0, hintsShown: 0, checking: false, done: false, disputed: false });
    expect(canAnswer(ex)).toBe(true);
  });

  it('checks one answer at a time', () => {
    const ex = answer(startExchange(hints), 'my answer')!;
    expect(ex.checking).toBe(true);
    expect(ex.turns).toEqual([{ kind: 'answer', text: 'my answer' }]);
    expect(canAnswer(ex)).toBe(false);
    expect(answer(ex, 'another')).toBeUndefined();
  });

  it('ends on a correct answer', () => {
    const ex = turn(startExchange(hints), 'a', 'yes');
    expect(ex).toMatchObject({ done: true, checking: false, answers: 1, verdict: 'yes' });
    expect(answer(ex, 'more')).toBeUndefined();
  });

  it('keeps going after a partly right or wrong answer, with the follow-up', () => {
    let ex = turn(startExchange(hints), 'a', 'partly', 'What is `len(nums)`?');
    expect(ex).toMatchObject({ done: false, answers: 1, verdict: 'partly' });
    expect(ex.turns.at(-1)).toEqual({
      kind: 'verdict',
      evaluation: { correct: 'partly', feedback: 'feedback for a', followUp: 'What is `len(nums)`?' },
    });
    ex = turn(ex, 'b', 'no', 'Try again?');
    expect(ex).toMatchObject({ done: false, answers: 2, verdict: 'no' });
  });

  it(`ends after ${MAX_ANSWERS} answers, without a follow-up nobody can answer`, () => {
    let ex = startExchange(hints);
    ex = turn(ex, 'a', 'no', 'q1');
    ex = turn(ex, 'b', 'partly', 'q2');
    ex = turn(ex, 'c', 'partly', 'q3');
    expect(ex).toMatchObject({ done: true, answers: MAX_ANSWERS, verdict: 'partly' });
    expect(ex.turns.at(-1)).toEqual({ kind: 'verdict', evaluation: { correct: 'partly', feedback: 'feedback for c' } });
  });

  it('keeps a follow-up after a correct answer: something to think about, not to answer', () => {
    const ex = turn(startExchange(hints), 'a', 'yes', 'How should it behave instead?');
    expect(ex.done).toBe(true);
    expect(ex.turns.at(-1)).toMatchObject({ evaluation: { followUp: 'How should it behave instead?' } });
  });

  it('lets the learner try again after a check failed, without counting it', () => {
    let ex = answer(startExchange(hints), 'a')!;
    ex = evaluationFailed(ex, "Couldn't check that answer.");
    expect(ex).toMatchObject({ checking: false, answers: 0, done: false });
    expect(ex.turns.at(-1)).toEqual({ kind: 'failed', text: "Couldn't check that answer." });
    expect(canAnswer(ex)).toBe(true);
  });

  it('ignores a verdict or failure that arrives when no answer is being checked', () => {
    const ex = startExchange(hints);
    expect(evaluated(ex, { correct: 'yes', feedback: 'x' })).toBe(ex);
    expect(evaluationFailed(ex, 'x')).toBe(ex);
  });

  it('gives the hints one by one, and no more after the last', () => {
    let ex = startExchange(hints);
    ex = hint(ex);
    ex = hint(ex);
    expect(ex.hintsShown).toBe(2);
    expect(ex.turns).toEqual([
      { kind: 'hint', text: 'nudge', label: 'Hint 1 of 3' },
      { kind: 'hint', text: 'concept', label: 'Hint 2 of 3' },
    ]);
    ex = hint(hint(ex));
    expect(ex.hintsShown).toBe(3);
    expect(ex.turns).toHaveLength(3);
  });

  it('gives no hints while checking or after the end', () => {
    const checking = answer(startExchange(hints), 'a')!;
    expect(hint(checking)).toBe(checking);
    const done = turn(startExchange(hints), 'a', 'yes');
    expect(hint(done)).toBe(done);
  });

  it('can dispute an assessment, but only once there is one', () => {
    expect(dispute(startExchange(hints)).disputed).toBe(false);
    expect(dispute(turn(startExchange(hints), 'a', 'no')).disputed).toBe(true);
  });
});

describe('review after the last answer', () => {
  const review = { kind: 'review' as const, text: 'Read up on it.', links: [{ label: 'Docs', url: 'https://example.org' }] };

  it('is needed when the third answer still isn’t correct', () => {
    let ex = startExchange(hints);
    ex = turn(ex, 'a', 'no', 'q1');
    ex = turn(ex, 'b', 'no', 'q2');
    expect(needsReview(ex)).toBe(false);
    ex = turn(ex, 'c', 'partly');
    expect(needsReview(ex)).toBe(true);
    ex = addReview(ex, review);
    expect(ex.turns.at(-1)).toEqual(review);
    expect(needsReview(ex)).toBe(false);
  });

  it('is not needed after a correct answer, even the third', () => {
    let ex = startExchange(hints);
    ex = turn(ex, 'a', 'no', 'q1');
    ex = turn(ex, 'b', 'no', 'q2');
    ex = turn(ex, 'c', 'yes');
    expect(needsReview(ex)).toBe(false);
    expect(addReview(ex, review)).toBe(ex);
  });

  it('keeps the model’s review sentence only on that last answer', () => {
    const early = evaluated(answer(startExchange(hints), 'a')!, { correct: 'no', feedback: 'f', followUp: 'q', review: 'Read up.' });
    expect(early.turns.at(-1)).toEqual({ kind: 'verdict', evaluation: { correct: 'no', feedback: 'f', followUp: 'q' } });
    expect(early.review).toBeUndefined();
    let ex = startExchange(hints);
    ex = turn(ex, 'a', 'no', 'q1');
    ex = turn(ex, 'b', 'no', 'q2');
    ex = evaluated(answer(ex, 'c')!, { correct: 'no', feedback: 'f', review: 'How defaults are evaluated.' });
    expect(ex.review).toBe('How defaults are evaluated.');
    expect(ex.turns.at(-1)).toEqual({ kind: 'verdict', evaluation: { correct: 'no', feedback: 'f' } });
  });
});

describe('resultOf', () => {
  const none = { reviewSuggested: false, disputed: false };

  it('is the last verdict once the learner answered, with the first one and how many tries it took', () => {
    let ex = turn(startExchange(hints), 'a', 'no', 'q');
    ex = hint(ex);
    expect(resultOf(ex, 'cleared')).toEqual({ result: 'no', firstResult: 'no', answers: 1, hints: 1, ...none });
    expect(resultOf(turn(ex, 'b', 'yes'), 'answered')).toEqual({ result: 'yes', firstResult: 'no', answers: 2, hints: 1, ...none });
  });

  it('keeps the last verdict when the learner says Not now after answering', () => {
    const ex = dispute(turn(startExchange(hints), 'a', 'partly', 'q'));
    expect(resultOf(ex, 'dismissed')).toEqual({ result: 'partly', firstResult: 'partly', answers: 1, hints: 0, reviewSuggested: false, disputed: true });
  });

  it('notes when Ponder suggested what to review', () => {
    let ex = startExchange(hints);
    for (const a of ['a', 'b', 'c']) ex = turn(ex, a, 'no', 'q');
    ex = addReview(ex, { kind: 'review', text: 'Read up.', links: [] });
    expect(resultOf(ex, 'answered')).toMatchObject({ result: 'no', answers: 3, reviewSuggested: true });
  });

  it('is "dismissed" for a question dismissed without an answer', () => {
    expect(resultOf(startExchange(hints), 'dismissed')).toEqual({ result: 'dismissed', firstResult: 'dismissed', answers: 0, hints: 0, ...none });
    expect(resultOf(hint(startExchange(hints)), 'dismissed')).toEqual({ result: 'dismissed', firstResult: 'dismissed', answers: 0, hints: 1, ...none });
  });

  it('is "unanswered" for a question that went away without an answer (its lines changed, its file closed)', () => {
    const unanswered = (hintsShown: number) => ({ result: 'unanswered', firstResult: 'unanswered', answers: 0, hints: hintsShown, ...none });
    expect(resultOf(startExchange(hints), 'cleared')).toEqual(unanswered(0));
    expect(resultOf(hint(startExchange(hints)), 'cleared')).toEqual(unanswered(1));
    // An answer that couldn't be checked has no verdict: still unanswered.
    expect(resultOf(evaluationFailed(answer(startExchange(hints), 'a')!, 'x'), 'cleared')).toMatchObject({ result: 'unanswered' });
  });
});
