// Dev page: the real panel components with mock data (npm run panel:dev).
// The conversation is the one in design/mockups.html, to compare the two side by side.

import { createRoot } from 'react-dom/client';
import { Panel } from '../src/ui/panel/Panel';
import { PanelState } from '../src/ui/panel/protocol';
import '../src/ui/panel/panel.css';

const started = Date.now() - 14 * 60_000;

const conversation: PanelState = {
  sessionStartedAt: started,
  status: { kind: 'ready' },
  hasQuestion: true,
  canAnswer: true,
  messages: [
    { kind: 'ai', label: 'Edge case · line 5', text: 'What happens when `average` is called with an empty list?' },
    { kind: 'me', text: 'It returns 0 because total is 0?' },
    {
      kind: 'partly',
      label: 'Partly right',
      text: "You're right that `total` stays 0. Now trace line 5: what is `len(nums)`, and what does that division do in Python?",
    },
    { kind: 'hint', label: 'Hint 1 of 3', text: 'Try evaluating `0 / 0` in your head, or in a REPL.' },
    { kind: 'me', text: 'Oh, ZeroDivisionError!' },
    {
      kind: 'ok',
      label: '✓ Correct',
      text: "Exactly. How should `average([])` behave instead? Return 0, return `None`, or raise a clearer error? That's your call as the designer.",
    },
  ],
};

/** What learners see until step 5: the question, Show in code and Dismiss. */
const questionOnly: PanelState = { ...conversation, canAnswer: false, messages: conversation.messages.slice(0, 1) };
const empty: PanelState = { status: { kind: 'ready' }, hasQuestion: false, canAnswer: false, messages: [] };
const off: PanelState = { ...empty, status: { kind: 'off' } };
const setup: PanelState = {
  ...empty,
  status: { kind: 'setup', reason: 'No model available. Sign in to GitHub Copilot (free), or run "Ponder: Set API key".' },
};

const log = (m: unknown) => console.log('[panel → extension]', m);
const views: [string, PanelState][] = [
  ['Conversation (step 5)', conversation],
  ['Question (now)', questionOnly],
  ['No question', empty],
  ['Ponder off', off],
  ['Needs a model', setup],
];

createRoot(document.getElementById('root')!).render(
  <div className="dev">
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
