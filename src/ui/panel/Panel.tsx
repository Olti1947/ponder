// The side panel (design/mockups.html `.panel`). Rendered in VS Code's webview and, with mock
// data, in the dev page (`npm run panel:dev`). It never takes focus by itself.

import { KeyboardEvent, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pip } from '../pip/Pip';
import { Mascot, panelPip, PipState } from '../pip/pipState';
import { GoalBar } from './GoalBar';
import { SessionSummaryView } from './SessionSummaryView';
import { FromPanel, MAX_ANSWER_CHARS, PanelMessage, PanelState, PanelStatus, sessionLabel, splitInlineCode } from './protocol';

interface Props {
  state: PanelState;
  now: number;
  send: (msg: FromPanel) => void;
}

export function Panel({ state, now, send }: Props) {
  const thread = useRef<HTMLDivElement>(null);
  // Like a chat: a new message, "Checking…" or the dispute note scrolls into view (no focus change).
  useLayoutEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.messages.length, state.checking, state.dispute, state.summary === undefined]);
  const mascot = state.mascot ?? 'animated';
  // How many messages were already on screen: Pip reacts to a new verdict, not again when the
  // panel or the conversation comes back.
  const seen = useRef(state.messages.length);
  useEffect(() => {
    seen.current = state.messages.length;
  }, [state.messages.length]);
  const pip = panelPip(state);
  return (
    <div className="ponder">
      <header className={mascot === 'off' ? 'ph' : 'ph with-pip'}>
        {/* A new key plays the new state's animation, also from one hint to the next. */}
        {mascot !== 'off' && <Pip key={`${pip.state}-${state.messages.length}`} width={44} {...pip} move={mascot === 'animated'} blinks />}
        <span>Ponder</span>
        <span>{sessionLabel(state.sessionStartedAt, now)}</span>
      </header>

      <GoalBar goal={state.goal} send={send} />

      {state.summary ? (
        <SessionSummaryView summary={state.summary} hasQuestion={state.hasQuestion} send={send} />
      ) : (
        <Conversation state={state} mascot={mascot} seen={seen} thread={thread} send={send} />
      )}
    </div>
  );
}

interface ConversationProps {
  state: PanelState;
  mascot: Mascot;
  /** Messages already on screen before this update. */
  seen: RefObject<number>;
  thread: RefObject<HTMLDivElement | null>;
  send: (msg: FromPanel) => void;
}

/** The current question and its exchange, or what to do when there is none. */
function Conversation({ state, mascot, seen, thread, send }: ConversationProps) {
  return (
    <>
      {state.messages.length > 0 ? (
        <div className="thread" ref={thread} role="log" aria-live="polite" aria-label="Ponder's question">
          {state.messages.map((m, i) => (
            <div key={i} className="msg-wrap">
              {m.pip && mascot !== 'off' ? (
                <div className="reaction">
                  <Reaction state={m.pip} isNew={mascot === 'animated' && i === state.messages.length - 1 && i >= seen.current} />
                  <Message message={m} send={send} />
                </div>
              ) : (
                <Message message={m} send={send} />
              )}
              {i === 0 && state.canRate && <RateLine rating={state.rating} send={send} />}
            </div>
          ))}
          {state.checking && <div className="msg checking">Checking your answer…</div>}
          {state.dispute === 'offer' && (
            <button type="button" className="link disagree" onClick={() => send({ type: 'disagree' })}>
              I disagree with this assessment
            </button>
          )}
          {state.dispute === 'marked' && <p className="note">Noted: you disagree with this assessment.</p>}
        </div>
      ) : (
        <Empty status={state.status} canSummarize={state.canSummarize === true} send={send} />
      )}

      {state.ended && (
        <div className="done">
          <p>
            {state.ended === 'correct'
              ? 'Nice work. Keep coding: Ponder will ask again when you pause after your next change.'
              : 'Have a look at the links above, then try fixing your code. You can ask again any time.'}
          </p>
          <div className="actions">
            <button type="button" onClick={() => send({ type: 'backToCode' })}>
              Back to the code
            </button>
            <button type="button" className="secondary" onClick={() => send({ type: 'askAnother' })}>
              Ask me another
            </button>
          </div>
          {state.canSummarize && <SummaryLink send={send} />}
        </div>
      )}

      {state.confirmingClose && (
        <div className="confirm" role="alert">
          <p>Closing the panel dismisses this question. Close it anyway?</p>
          <div className="actions">
            <button type="button" onClick={() => send({ type: 'confirmClose' })}>
              Dismiss and close
            </button>
            <button type="button" className="secondary" onClick={() => send({ type: 'cancelClose' })}>
              Keep it
            </button>
          </div>
        </div>
      )}

      {state.hasQuestion && !state.confirmingClose && (
        <div className="actions">
          <button type="button" className="secondary" onClick={() => send({ type: 'showInCode' })}>
            Show in code
          </button>
          {state.canAnswer && (
            <button
              type="button"
              className="secondary"
              disabled={state.checking || state.hintsLeft === 0}
              title={state.hintsLeft === 0 ? 'No more hints' : `${state.hintsLeft} ${state.hintsLeft === 1 ? 'hint' : 'hints'} left`}
              onClick={() => send({ type: 'hint' })}
            >
              {state.hintsLeft === 0 ? 'No more hints' : 'Hint'}
            </button>
          )}
          <button type="button" className="secondary" onClick={() => send({ type: 'dismiss' })}>
            Not now
          </button>
          {state.stopAsking && (
            <button
              type="button"
              className="secondary"
              title="Ponder won't ask this type of question again. Turn it back on in Settings (ponder.mutedCategories)."
              onClick={() => send({ type: 'mute' })}
            >
              {state.stopAsking}
            </button>
          )}
        </div>
      )}

      {state.canAnswer && <AnswerBox send={send} checking={state.checking} />}
    </>
  );
}

/** Pip next to a verdict: plays once when it arrives, then holds the pose. */
function Reaction({ state, isNew }: { state: PipState; isNew: boolean }) {
  // Decided when the verdict appears, so a later message doesn't cut the animation short.
  const [move] = useState(isNew);
  return <Pip width={44} state={state} move={move} />;
}

/** 👍 / 👎 under Ponder's question: optional, and the same again takes it back. */
function RateLine({ rating, send }: { rating?: 'up' | 'down'; send: (msg: FromPanel) => void }) {
  return (
    <div className="rate" role="group" aria-label="Rate this question">
      <span>{rating ? 'Thanks for rating' : 'Useful question?'}</span>
      <button type="button" className="thumb" aria-pressed={rating === 'up'} title={rating === 'up' ? 'Rated useful: click to take it back' : 'Useful'} onClick={() => send({ type: 'rate', value: 'up' })}>
        👍
      </button>
      <button type="button" className="thumb" aria-pressed={rating === 'down'} title={rating === 'down' ? 'Rated not useful: click to take it back' : 'Not useful'} onClick={() => send({ type: 'rate', value: 'down' })}>
        👎
      </button>
    </div>
  );
}

function SummaryLink({ send }: { send: (msg: FromPanel) => void }) {
  return (
    <button type="button" className="link" onClick={() => send({ type: 'showSummary' })}>
      Summarize this session
    </button>
  );
}

function Message({ message, send }: { message: PanelMessage; send: (msg: FromPanel) => void }) {
  return (
    <div className={`msg ${message.kind}`}>
      {message.label && <small>{message.label}</small>}
      <InlineCode text={message.text} />
      {message.links && message.links.length > 0 && (
        <ul className="links">
          {message.links.map((l) => (
            <li key={l.url}>
              <a
                href={l.url}
                onClick={(e) => {
                  // The extension opens it in the browser, after checking it is one of Ponder's links.
                  e.preventDefault();
                  send({ type: 'openLink', url: l.url });
                }}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Text with `inline code`. React escapes it: the model's text never becomes markup. */
function InlineCode({ text }: { text: string }) {
  return (
    <span>
      {splitInlineCode(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : <span key={i}>{p.text}</span>))}
    </span>
  );
}

/** No question waiting: advice that fits what Ponder can do right now. */
function Empty({ status, canSummarize, send }: { status: PanelStatus; canSummarize: boolean; send: (msg: FromPanel) => void }) {
  if (status.kind === 'off') {
    return (
      <div className="empty">
        <p>Ponder is off.</p>
        <p>It won’t look at your code or ask questions until you turn it on.</p>
        <div className="actions">
          <button type="button" onClick={() => send({ type: 'turnOn' })}>
            Turn on
          </button>
        </div>
      </div>
    );
  }
  if (status.kind === 'setup') {
    return (
      <div className="empty">
        <p>Ponder needs a model before it can ask.</p>
        <p>{status.reason}</p>
        <div className="actions">
          <button type="button" onClick={() => send({ type: 'setUp' })}>
            Set up
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="empty">
      <p>No question right now.</p>
      <p>
        Ponder asks when you pause after writing some code. To ask now, press <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>P</kbd> (
        <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>P</kbd>) in your code.
      </p>
      <button type="button" className="link" onClick={() => send({ type: 'showProgress' })}>
        See your progress
      </button>
      {canSummarize && <SummaryLink send={send} />}
    </div>
  );
}

function AnswerBox({ send, checking }: { send: (msg: FromPanel) => void; checking: boolean }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // Grows with what is typed (up to the CSS max-height, then scrolls) and shrinks after sending.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const submit = () => {
    if (!text.trim() || checking) return;
    send({ type: 'answer', text });
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter starts a new line.
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <form
      className="answer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="ponder-answer" className="visually-hidden">
        Your answer
      </label>
      <textarea
        id="ponder-answer"
        ref={box}
        rows={1}
        placeholder="Type your answer…"
        maxLength={MAX_ANSWER_CHARS}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <button type="submit" aria-label="Send answer" disabled={!text.trim() || checking}>
        ⏎
      </button>
    </form>
  );
}
