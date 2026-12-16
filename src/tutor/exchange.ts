// One question's short Socratic exchange (SPEC §3): answers, verdicts and hints, and the
// result it leaves. Pure: no `vscode`. Every function returns a new state.

import { hintsLeft, nextHint } from './hintLadder';
import type { ReviewTurn } from './reviewLinks';

export type Verdict = 'yes' | 'partly' | 'no';

/** What `answerEvaluator` says about one answer (SPEC §7). */
export interface Evaluation {
  correct: Verdict;
  /** To the learner, as "you"; at most 2 sentences. */
  feedback: string;
  /** A question that takes them a step further. */
  followUp?: string;
  /** After a last answer that still isn't right: one sentence on what to read up on. */
  review?: string;
}

export type Turn =
  | { kind: 'answer'; text: string }
  | { kind: 'hint'; text: string; label: string }
  | { kind: 'verdict'; evaluation: Evaluation }
  /** The answer couldn't be checked (no model, a failed call, an unusable reply). It doesn't count. */
  | { kind: 'failed'; text: string }
  /** After the last answer still wasn't right: what to read up on, with links (`reviewLinks`). */
  | ReviewTurn;

/** Answers per question, follow-ups included: "max 2–3 turns" (SPEC §3). */
export const MAX_ANSWERS = 3;

export interface Exchange {
  readonly hints: readonly string[];
  readonly turns: readonly Turn[];
  readonly hintsShown: number;
  /** Answers that got a verdict. */
  readonly answers: number;
  /** The latest verdict. */
  readonly verdict?: Verdict;
  /** The verdict on the first answer: what they understood before any follow-up. */
  readonly firstVerdict?: Verdict;
  /** An answer is being checked. */
  readonly checking: boolean;
  /** Correct, or out of answers: nothing more to say. */
  readonly done: boolean;
  /** The learner marked an assessment "I disagree". */
  readonly disputed: boolean;
  /** The model's sentence on what to review, kept from a last answer that wasn't right. */
  readonly review?: string;
}

export function startExchange(hints: readonly string[]): Exchange {
  return { hints, turns: [], hintsShown: 0, answers: 0, checking: false, done: false, disputed: false };
}

export function canAnswer(ex: Exchange): boolean {
  return !ex.done && !ex.checking;
}

/** The learner sent an answer: it waits for its verdict. `undefined` if they can't answer now. */
export function answer(ex: Exchange, text: string): Exchange | undefined {
  if (!canAnswer(ex)) return undefined;
  return { ...ex, turns: [...ex.turns, { kind: 'answer', text }], checking: true };
}

/** The verdict on the answer being checked. The last allowed answer gets no follow-up: it couldn't be answered. */
export function evaluated(ex: Exchange, evaluation: Evaluation): Exchange {
  if (!ex.checking) return ex;
  const answers = ex.answers + 1;
  const done = evaluation.correct === 'yes' || answers >= MAX_ANSWERS;
  const outOfAnswers = done && evaluation.correct !== 'yes';
  const { review, followUp, ...rest } = evaluation;
  // The last answer gets no follow-up (it couldn't be answered); only it may get a review sentence.
  const kept: Evaluation = outOfAnswers || !followUp ? rest : { ...rest, followUp };
  return {
    ...ex,
    turns: [...ex.turns, { kind: 'verdict', evaluation: kept }],
    answers,
    verdict: evaluation.correct,
    firstVerdict: ex.firstVerdict ?? evaluation.correct,
    checking: false,
    done,
    ...(outOfAnswers && review ? { review } : {}),
  };
}

/** Checking the answer failed: the learner can send it again. */
export function evaluationFailed(ex: Exchange, text: string): Exchange {
  if (!ex.checking) return ex;
  return { ...ex, turns: [...ex.turns, { kind: 'failed', text }], checking: false };
}

/** The next hint on the ladder, if there is one and the exchange is still open. */
export function hint(ex: Exchange): Exchange {
  if (ex.done || ex.checking) return ex;
  const next = nextHint(ex.hints, ex.hintsShown);
  if (!next) return ex;
  return { ...ex, turns: [...ex.turns, { kind: 'hint', text: next.text, label: next.label }], hintsShown: ex.hintsShown + 1 };
}

export function hintsRemaining(ex: Exchange): number {
  return hintsLeft(ex.hints, ex.hintsShown);
}

/** Out of answers without a correct one: Ponder suggests what to review, once. */
export function needsReview(ex: Exchange): boolean {
  return ex.done && ex.verdict !== undefined && ex.verdict !== 'yes' && !ex.turns.some((t) => t.kind === 'review');
}

export function addReview(ex: Exchange, review: ReviewTurn): Exchange {
  return needsReview(ex) ? { ...ex, turns: [...ex.turns, review] } : ex;
}

/** "I disagree" with the latest assessment. Only once there is one. */
export function dispute(ex: Exchange): Exchange {
  return ex.verdict ? { ...ex, disputed: true } : ex;
}

/**
 * How the question ended: `answered` (correct, or out of answers), `dismissed` (Not now), or
 * `cleared` (its lines changed, its file closed, a new question replaced it, Ponder was turned off).
 */
export type Ending = 'answered' | 'dismissed' | 'cleared';

export interface ExchangeResult {
  result: Verdict | 'dismissed' | 'unanswered';
  /** The first answer's verdict; `dismissed` or `unanswered` if they never answered. */
  firstResult: Verdict | 'dismissed' | 'unanswered';
  /** Answers that got a verdict, 0–3. */
  answers: number;
  hints: number;
  /** Ponder suggested what to review (out of answers, not correct). */
  reviewSuggested: boolean;
  disputed: boolean;
}

/**
 * The result to record: the last verdict once they answered; `dismissed` if they said Not now
 * without answering; `unanswered` for a question that went away without an answer (its lines
 * changed, its file closed, a new question replaced it). That one counts as asked, but says
 * nothing about what they understood, so it never counts toward a rate.
 */
export function resultOf(ex: Exchange, ending: Ending): ExchangeResult {
  const common = { answers: ex.answers, hints: ex.hintsShown, reviewSuggested: ex.turns.some((t) => t.kind === 'review') };
  if (ex.verdict) return { result: ex.verdict, firstResult: ex.firstVerdict ?? ex.verdict, ...common, disputed: ex.disputed };
  const result = ending === 'dismissed' ? 'dismissed' : 'unanswered';
  return { result, firstResult: result, ...common, disputed: false };
}
