// What the side panel shows for the waiting question. Pure: no `vscode`.

import { Question } from '../llm/prompts';
import { PanelState, PanelStatus } from '../ui/panel/protocol';
import { CATEGORY_LABEL } from './categories';

/**
 * The panel's state: the question as Ponder's first message, labelled with its type and line
 * ("Edge case · line 5"), or an empty conversation when no question is waiting.
 * `line` is the question's current first line, 1-based (it moves as the learner edits).
 */
export function panelState(
  q: { question: Question; line: number } | undefined,
  sessionStartedAt: number | undefined,
  status: PanelStatus = { kind: 'ready' },
  canAnswer = false,
): PanelState {
  if (!q) return { sessionStartedAt, status, messages: [], hasQuestion: false, canAnswer };
  return {
    sessionStartedAt,
    status,
    messages: [{ kind: 'ai', label: `${CATEGORY_LABEL[q.question.category]} · line ${q.line}`, text: q.question.question }],
    hasQuestion: true,
    canAnswer,
  };
}
