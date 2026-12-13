// Builds what Ponder sends to check an answer (SPEC §7): question + code + answer. Pure: no `vscode`.

import { Question } from '../llm/prompts';
import { Exchange, hintsRemaining, MAX_ANSWERS } from './exchange';

/** Lines shown above and below the question's lines. */
export const EVALUATION_WINDOW = 20;

export interface EvaluationInput {
  /** Path relative to the workspace. */
  path: string;
  languageId: string;
  /** The document's lines now. */
  lines: readonly string[];
  /** 1-based, inclusive: where the question's lines are now (they move as the learner edits). */
  span: { startLine: number; endLine: number };
  question: Question;
  /** The exchange, with the new answer as its last turn. */
  exchange: Exchange;
}

/** Text from the code or the learner can't close the block it sits in and pose as instructions. */
function escapeTags(text: string): string {
  return text.replace(/<\/(code|answer|conversation)>/gi, '<\\/$1>');
}

export function buildEvaluationPrompt(input: EvaluationInput): string {
  const { lines, span, question, exchange } = input;
  const start = Math.max(1, span.startLine - EVALUATION_WINDOW);
  const end = Math.min(lines.length, span.endLine + EVALUATION_WINDOW);
  const width = String(end).length;
  const shown = lines
    .slice(start - 1, end)
    .map((text, i) => `${String(start + i).padStart(width)} | ${text}`)
    .join('\n');

  const turns = [...exchange.turns];
  const last = turns.pop();
  const latest = last?.kind === 'answer' ? last.text : '';
  const history = turns
    .map((t) => {
      if (t.kind === 'answer') return `Them: ${t.text}`;
      if (t.kind === 'hint') return `Hint you gave: ${t.text}`;
      if (t.kind === 'verdict') return `You (${t.evaluation.correct}): ${[t.evaluation.feedback, t.evaluation.followUp].filter(Boolean).join(' ')}`;
      return undefined;
    })
    .filter((t): t is string => t !== undefined);

  const parts = [
    `File: ${input.path} (${input.languageId}), lines ${start}–${end}. Your question is about lines ${span.startLine}–${span.endLine}.`,
    `<code>\n${escapeTags(shown)}\n</code>`,
    `Your question (${question.category}, concept: ${question.concept}): ${question.question}`,
  ];
  if (history.length > 0) parts.push(`<conversation>\n${escapeTags(history.join('\n'))}\n</conversation>`);
  parts.push(`Their answer:\n<answer>\n${escapeTags(latest)}\n</answer>`);
  const total = exchange.hints.length;
  const left = hintsRemaining(exchange);
  parts.push(
    `Hints left: ${total === 0 ? 'none (this question has no hints)' : left === 0 ? `none (they have seen all ${total})` : `${left} of ${total}`}. ` +
      `This is answer ${exchange.answers + 1} of ${MAX_ANSWERS}.`,
  );
  if (exchange.answers + 1 >= MAX_ANSWERS) {
    parts.push('This is their last answer on this question: followUp must be null. If it still isn’t right, fill in review.');
  }
  return parts.join('\n\n');
}
