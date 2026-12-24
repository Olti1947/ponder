// What the side panel shows for the current question and its exchange. Pure: no `vscode`.

import { Question } from '../llm/prompts';
import { PanelMessage, PanelState, PanelStatus } from '../ui/panel/protocol';
import { VERDICT_PIP } from '../ui/pip/pipState';
import { CATEGORY_LABEL, stopAskingLabel } from './categories';
import { Exchange, hintsRemaining, Turn } from './exchange';

/** The question the panel shows, with its exchange. */
export interface PanelConversation {
  question: Question;
  /** The question's current first line, 1-based (it moves as the learner edits). */
  line: number;
  exchange: Exchange;
  /** Still waiting in the editor. A finished exchange stays in the panel after its marker goes. */
  waiting: boolean;
  /** Their 👍 / 👎 on it, if any. */
  rating?: 'up' | 'down';
}

const VERDICT_LABEL = { yes: '✓ Correct', partly: 'Partly right', no: 'Not quite' } as const;

function message(turn: Turn): PanelMessage {
  switch (turn.kind) {
    case 'answer':
      return { kind: 'me', text: turn.text };
    case 'hint':
      return { kind: 'hint', label: turn.label, text: turn.text };
    case 'failed':
      return { kind: 'ai', label: 'Not checked', text: turn.text };
    case 'review':
      return { kind: 'review', label: '📚 Worth reviewing', text: turn.text, links: turn.links };
    case 'verdict': {
      const { correct, feedback, followUp } = turn.evaluation;
      const text = followUp ? `${feedback} ${followUp}` : feedback;
      return { kind: correct === 'yes' ? 'ok' : correct === 'partly' ? 'partly' : 'ai', label: VERDICT_LABEL[correct], text, pip: VERDICT_PIP[correct] };
    }
  }
}

/**
 * The panel's state: the question as Ponder's first message, labelled with its type and line
 * ("Edge case · line 5"), then the exchange; or an empty conversation when there is no question.
 */
export function panelState(conv: PanelConversation | undefined, sessionStartedAt: number | undefined, status: PanelStatus = { kind: 'ready' }): PanelState {
  if (!conv) return { sessionStartedAt, status, messages: [], hasQuestion: false, canAnswer: false, checking: false, hintsLeft: 0, canRate: false };
  const { question, line, exchange, waiting } = conv;
  const open = waiting && !exchange.done;
  return {
    sessionStartedAt,
    status,
    messages: [{ kind: 'ai', label: `${CATEGORY_LABEL[question.category]} · line ${line}`, text: question.question }, ...exchange.turns.map(message)],
    hasQuestion: waiting,
    ...(waiting ? { stopAsking: stopAskingLabel(question.category) } : {}),
    canAnswer: open,
    checking: exchange.checking,
    hintsLeft: open ? hintsRemaining(exchange) : 0,
    canRate: true,
    ...(conv.rating ? { rating: conv.rating } : {}),
    ...(exchange.done ? { ended: exchange.verdict === 'yes' ? ('correct' as const) : ('review' as const) } : {}),
    ...(exchange.disputed ? { dispute: 'marked' as const } : exchange.verdict && !exchange.checking ? { dispute: 'offer' as const } : {}),
  };
}
