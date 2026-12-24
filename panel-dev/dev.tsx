// Dev page: the real panel components with mock data (npm run panel:dev).
// The conversation is the one in design/mockups.html, to compare the two side by side.

import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Panel } from '../src/ui/panel/Panel';
import { PanelState } from '../src/ui/panel/protocol';
import '../src/ui/panel/panel.css';

const started = Date.now() - 14 * 60_000;

/** The mockups' conversation, finished: the question has left the editor, the thread stays. */
const conversation: PanelState = {
  canSummarize: true,
  canRate: true,
  rating: 'up',
  goal: 'Handle empty input in my stats functions',
  sessionStartedAt: started,
  status: { kind: 'ready' },
  hasQuestion: false,
  canAnswer: false,
  checking: false,
  hintsLeft: 0,
  dispute: 'offer',
  ended: 'correct',
  messages: [
    { kind: 'ai', label: 'Edge case · line 5', text: 'What happens when `average` is called with an empty list?' },
    { kind: 'me', text: 'It returns 0 because total is 0?' },
    {
      kind: 'partly',
      pip: 'hint',
      label: 'Partly right',
      text: "You're right that `total` stays 0. Now trace line 5: what is `len(nums)`, and what does that division do in Python?",
    },
    { kind: 'hint', label: 'Hint 1 of 3', text: 'Try evaluating `0 / 0` in your head, or in a REPL.' },
    { kind: 'me', text: 'Oh, ZeroDivisionError!' },
    {
      kind: 'ok',
      pip: 'yay',
      label: '✓ Correct',
      text: "Exactly. How should `average([])` behave instead? Return 0, return `None`, or raise a clearer error? That's your call as the designer.",
    },
  ],
};

/** A new question: Show in code, Hint, Not now, Stop asking and the answer box. */
const questionOnly: PanelState = { ...conversation, canRate: true, rating: undefined, hasQuestion: true, stopAsking: 'Stop asking about edge cases', canAnswer: true, hintsLeft: 3, dispute: undefined, ended: undefined, messages: conversation.messages.slice(0, 1) };
/** An answer is being checked. */
const checking: PanelState = { ...questionOnly, checking: true, messages: conversation.messages.slice(0, 2) };
/** Partly right, with a follow-up and a hint; still open. */
const partly: PanelState = { ...questionOnly, hintsLeft: 2, dispute: 'offer', messages: conversation.messages.slice(0, 4) };
/** All hints used, the learner disagreed with the last assessment. */
const hintsUsed: PanelState = {
  ...partly,
  hintsLeft: 0,
  dispute: 'marked',
  messages: [
    ...conversation.messages.slice(0, 4),
    { kind: 'hint', label: 'Hint 2 of 3', text: 'Look up division by zero in Python.' },
    { kind: 'hint', label: 'Hint 3 of 3', text: 'Line 5 divides by `len(nums)`, which can be 0.' },
  ],
};
/** The answer couldn't be checked. */
const failed: PanelState = {
  ...questionOnly,
  messages: [
    conversation.messages[0],
    conversation.messages[1],
    { kind: 'ai', label: 'Not checked', text: "Couldn't check your answer (could not reach Anthropic). Send it again to retry." },
  ],
};
/** Three answers, none correct: what to review, with Ponder's links. */
const outOfAnswers: PanelState = {
  ...conversation,
  ended: 'review',
  messages: [
    { kind: 'ai', label: 'Bug · line 1', text: 'What happens to `roster` when you call `add_student` a second time without passing a list?' },
    { kind: 'me', text: "I don't know" },
    { kind: 'ai', pip: 'ask', label: 'Not quite', text: "It's fine not to know. Press Hint for a nudge, or try this: what does `add_student(\"Ben\")` return right after `add_student(\"Ana\")`?" },
    { kind: 'me', text: 'A new list with Ben?' },
    { kind: 'ai', pip: 'ask', label: 'Not quite', text: 'Not quite: both calls share something. When is `roster=[]` evaluated?' },
    { kind: 'me', text: 'Every time the function runs?' },
    { kind: 'partly', pip: 'hint', label: 'Partly right', text: "You're close: the default is the issue, but it's created once, not on every call." },
    {
      kind: 'review',
      label: '📚 Worth reviewing',
      text: 'How Python evaluates default argument values once, when the function is defined.',
      links: [
        { label: 'Python docs: search for “mutable default arguments”', url: 'https://docs.python.org/3/search.html?q=mutable%20default%20arguments' },
        { label: 'Search the web for “python mutable default arguments”', url: 'https://duckduckgo.com/?q=python%20mutable%20default%20arguments' },
      ],
    },
  ],
};
/** × clicked while the question waits. */
const confirmingClose: PanelState = { ...partly, confirmingClose: true };
const summaryEmpty: PanelState = { status: { kind: 'ready' }, hasQuestion: false, canAnswer: false, checking: false, hintsLeft: 0, messages: [], summary: 'empty' };
const empty: PanelState = { status: { kind: 'ready' }, hasQuestion: false, canAnswer: false, checking: false, hintsLeft: 0, messages: [] };
const thinking: PanelState = { ...empty, thinking: true };
const off: PanelState = { ...empty, status: { kind: 'off' } };
const setup: PanelState = {
  ...empty,
  status: { kind: 'setup', reason: 'No model available. Sign in to GitHub Copilot (free), or run "Ponder: Set API key".' },
};

const links = (docs: string) => [
  { label: docs, url: 'https://example.com/docs' },
  { label: 'Web search', url: 'https://example.com/web' },
];
/** The mockups' session summary, with Ponder's links. */
const summary: PanelState = {
  ...conversation,
  summary: {
    day: 'Today',
    duration: '1 h 12 min',
    languages: 'Java + Python',
    goal: 'Handle empty input in my stats functions',
    questions: 7,
    right: 5,
    neededHints: 2,
    rated: { useful: 6, of: 7 },
    disputed: 0,
    concepts: [
      { concept: 'Reference vs value equality', rating: 'review' },
      { concept: 'Empty-input edge cases', rating: 'solid' },
      { concept: 'Off-by-one in loops', rating: 'solid' },
      { concept: 'Big-O of nested loops', rating: 'revisit' },
    ],
    review: [
      { concept: 'Big-O of nested loops', links: links('Python docs') },
      { concept: 'Reference vs value equality', links: links('Java docs') },
    ],
  },
};
/** Every rating, a disputed result, a long concept, nothing to review, and a question waiting underneath. */
const summaryEdge: PanelState = {
  ...questionOnly,
  summary: {
    day: '20 December 2026',
    duration: 'under a minute',
    languages: 'TypeScript',
    questions: 3,
    right: 1,
    neededHints: 0,
    disputed: 1,
    concepts: [
      { concept: 'narrowing a discriminated union inside a callback', rating: 'solid' },
      { concept: 'optional chaining', rating: 'unanswered' },
      { concept: 'index signatures', rating: 'disputed' },
    ],
    review: [],
  },
};

/** A whole exchange, one step at a time, to see Pip react. */
const play: PanelState[] = [
  empty,
  thinking,
  questionOnly,
  checking,
  { ...partly, messages: conversation.messages.slice(0, 3) },
  partly,
  { ...hintsUsed, hintsLeft: 1, dispute: 'offer', messages: hintsUsed.messages.slice(0, 5) },
  { ...hintsUsed, dispute: 'offer' },
  { ...hintsUsed, dispute: undefined, checking: true, messages: [...hintsUsed.messages, conversation.messages[4]] },
  { ...conversation, messages: [...hintsUsed.messages, ...conversation.messages.slice(4)] },
  off,
];
function Play({ mascot }: { mascot?: PanelState['mascot'] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % play.length), 2_500);
    return () => clearInterval(t);
  }, []);
  return <Panel state={{ ...play[i], mascot }} now={Date.now()} send={log} />;
}

const log = (m: unknown) => console.log('[panel → extension]', m);
const views: [string, PanelState][] = [
  ['No question, no goal', empty],
  ['Goal set, question waiting', { ...questionOnly, goal: 'Understand how React effects clean up after themselves when a component unmounts' }],
  ['Session summary (mockups)', summary],
  ['Session summary: edge cases', summaryEdge],
  ['Session summary: empty', summaryEmpty],
  ['Answered (mockups)', conversation],
  ['Out of answers', outOfAnswers],
  ['New question', questionOnly],
  ['Checking', checking],
  ['Partly right', partly],
  ['Hints used, disputed', hintsUsed],
  ['Not checked', failed],
  ['Close: confirm', confirmingClose],
  ['No question', empty],
  ['Thinking', thinking],
  ['Ponder off', off],
  ['Mascot: static', { ...conversation, mascot: 'static' }],
  ['Mascot: off', { ...conversation, mascot: 'off' }],
  ['Needs a model', setup],
];

createRoot(document.getElementById('root')!).render(
  <div className="dev">
    {(['dark', 'light'] as const).map((theme) => (
      <figure key={`play-${theme}`}>
        <figcaption>Playing · {theme}</figcaption>
        <div className={`frame theme-${theme}`}>
          <Play />
        </div>
      </figure>
    ))}
    {(['dark', 'light'] as const).flatMap((theme) =>
      views.map(([name, state]) => (
        <figure key={theme + name}>
          <figcaption>
            {name} · {theme}
          </figcaption>
          <div className={`frame theme-${theme}`}>
            <Panel state={state} now={Date.now()} send={log} />
          </div>
        </figure>
      )),
    )}
  </div>,
);
