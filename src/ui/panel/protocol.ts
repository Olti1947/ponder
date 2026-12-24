// What the extension and the side panel say to each other, and what the panel shows.
// Pure: shared by the extension (Node) and the panel (browser); no `vscode`, no React.

import type { SessionSummary } from '../../tutor/sessionSummary';
import type { Mascot, PipState } from '../pip/pipState';

/** One message in the panel's conversation (design/mockups.html `.msg.ai/.me/.hint/.ok`). */
export interface PanelMessage {
  kind: 'ai' | 'me' | 'hint' | 'ok' | 'partly' | 'review';
  /** Small label above the text, e.g. "Edge case · line 5" or "Hint 1 of 3". */
  label?: string;
  text: string;
  /** Links to open in the browser ("Worth reviewing"); built by Ponder, never by the model. */
  links?: { label: string; url: string }[];
  /** A verdict: Pip's reaction next to it. */
  pip?: PipState;
}

/** Whether Ponder can ask right now, so the panel's advice fits (SPEC §9). */
export type PanelStatus = { kind: 'ready' } | { kind: 'off' } | { kind: 'setup'; reason: string };

export interface PanelState {
  /** When this session started (ms since epoch), for "Session · 14 min"; none before the first question. */
  sessionStartedAt?: number;
  status: PanelStatus;
  /** The conversation about the current question; empty when there is none. */
  messages: PanelMessage[];
  /** A question is waiting in the editor: the panel offers Show in code, Not now and Stop asking. */
  hasQuestion: boolean;
  /** The waiting question's "Stop asking about edge cases" button; set when `hasQuestion`. */
  stopAsking?: string;
  /** The exchange is open: the answer box shows. */
  canAnswer: boolean;
  /** An answer is being checked: the answer box and Hint wait. */
  checking: boolean;
  /** Ponder is deciding whether to ask: Pip thinks. */
  thinking?: boolean;
  /** `ponder.mascot`; animated when missing. */
  mascot?: Mascot;
  /** Hints still to come; Hint is greyed out at 0. */
  hintsLeft: number;
  /** "I disagree" with the latest assessment: offered, or already marked. */
  dispute?: 'offer' | 'marked';
  /** The learner clicked × while a question waits: closing would dismiss it, so the panel asks first. */
  confirmingClose?: boolean;
  /** The exchange is over: the panel ends with Back to the code. `review`: out of answers. */
  ended?: 'correct' | 'review';
  /**
   * The learner opened the session summary: it shows instead of the conversation, which stays as
   * it is underneath. `empty`: no question of this session has ended yet.
   */
  summary?: SessionSummary | 'empty';
  /** A question of this session has ended: the panel links to the summary. */
  canSummarize?: boolean;
  /** Their goal for the session; none: the panel invites them to set one. */
  goal?: string;
  /** A question is in the panel: it can be rated 👍 / 👎. */
  canRate?: boolean;
  /** Their rating of it, if any. */
  rating?: 'up' | 'down';
}

export type ToPanel = { type: 'state'; state: PanelState };

export type FromPanel =
  | { type: 'ready' }
  | { type: 'showInCode' }
  | { type: 'dismiss' }
  | { type: 'turnOn' }
  | { type: 'setUp' }
  | { type: 'hint' }
  | { type: 'disagree' }
  | { type: 'confirmClose' }
  | { type: 'cancelClose' }
  | { type: 'openLink'; url: string }
  | { type: 'backToCode' }
  | { type: 'askAnother' }
  | { type: 'mute' }
  | { type: 'showProgress' }
  | { type: 'showSummary' }
  | { type: 'closeSummary' }
  | { type: 'exportSummary' }
  | { type: 'setGoal'; goal: string }
  | { type: 'rate'; value: 'up' | 'down' }
  | { type: 'answer'; text: string };

/** Longest goal message the extension reads; the goal itself is cut to `MAX_GOAL_CHARS`. */
const MAX_GOAL_MESSAGE = 1_000;

/** Longest answer the panel may send. */
export const MAX_ANSWER_CHARS = 2_000;

/**
 * Checks a message from the panel. The panel runs untrusted content (the model's text), so
 * the extension only acts on these exact shapes.
 */
export function parseFromPanel(raw: unknown): FromPanel | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'ready':
    case 'showInCode':
    case 'dismiss':
    case 'turnOn':
    case 'setUp':
    case 'hint':
    case 'disagree':
    case 'confirmClose':
    case 'cancelClose':
    case 'backToCode':
    case 'askAnother':
    case 'mute':
    case 'showProgress':
    case 'showSummary':
    case 'closeSummary':
    case 'exportSummary':
      return { type: m.type };
    case 'rate':
      return m.value === 'up' || m.value === 'down' ? { type: 'rate', value: m.value } : undefined;
    case 'setGoal':
      // Empty clears it; the extension tidies and shortens it (`normalizeGoal`).
      return typeof m.goal === 'string' && m.goal.length <= MAX_GOAL_MESSAGE ? { type: 'setGoal', goal: m.goal } : undefined;
    case 'openLink':
      // The extension opens it only if it is one of the links it sent.
      return typeof m.url === 'string' && m.url.length <= 2_000 ? { type: 'openLink', url: m.url } : undefined;
    case 'answer': {
      if (typeof m.text !== 'string') return undefined;
      const text = m.text.trim();
      return text && text.length <= MAX_ANSWER_CHARS ? { type: 'answer', text } : undefined;
    }
    default:
      return undefined;
  }
}

/** The header's session length: "just started", "14 min", "1 h 5 min"; empty before the first question. */
export function sessionLabel(startedAt: number | undefined, now: number): string {
  if (startedAt === undefined) return '';
  const min = Math.floor(Math.max(0, now - startedAt) / 60_000);
  if (min < 1) return 'Session · just started';
  if (min < 60) return `Session · ${min} min`;
  const h = Math.floor(min / 60);
  return `Session · ${h} h ${min % 60} min`;
}

/** Splits text on `backticks` so inline code can be shown as code, never as markup. */
export function splitInlineCode(text: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = [];
  const re = /`([^`\n]+)`/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ code: false, text: text.slice(last, m.index) });
    parts.push({ code: true, text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ code: false, text: text.slice(last) });
  return parts;
}
