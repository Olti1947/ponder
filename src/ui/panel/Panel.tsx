// The side panel (design/mockups.html `.panel`). Rendered in VS Code's webview and, with mock
// data, in the dev page (`npm run panel:dev`). It never takes focus by itself.

import { KeyboardEvent, useState } from 'react';
import { FromPanel, PanelMessage, PanelState, PanelStatus, sessionLabel, splitInlineCode } from './protocol';

interface Props {
  state: PanelState;
  now: number;
  send: (msg: FromPanel) => void;
}

export function Panel({ state, now, send }: Props) {
  return (
    <div className="ponder">
      <header className="ph">
        <span>🦉 Ponder</span>
        <span>{sessionLabel(state.sessionStartedAt, now)}</span>
      </header>

      {state.messages.length > 0 ? (
        <div className="thread" role="log" aria-live="polite" aria-label="Ponder's question">
          {state.messages.map((m, i) => (
            <Message key={i} message={m} />
          ))}
        </div>
      ) : (
        <Empty status={state.status} send={send} />
      )}

      {state.hasQuestion && (
        <div className="actions">
          <button type="button" className="secondary" onClick={() => send({ type: 'showInCode' })}>
            Show in code
          </button>
          {state.canAnswer && (
            <button type="button" className="secondary" onClick={() => send({ type: 'hint' })}>
              Hint
            </button>
          )}
          <button type="button" className="secondary" onClick={() => send({ type: 'dismiss' })}>
            Dismiss
          </button>
        </div>
      )}

      {state.hasQuestion && state.canAnswer && <AnswerBox send={send} />}
    </div>
  );
}

function Message({ message }: { message: PanelMessage }) {
  return (
    <div className={`msg ${message.kind}`}>
      {message.label && <small>{message.label}</small>}
      <InlineCode text={message.text} />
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
function Empty({ status, send }: { status: PanelStatus; send: (msg: FromPanel) => void }) {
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
    </div>
  );
}

function AnswerBox({ send }: { send: (msg: FromPanel) => void }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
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
        rows={1}
        placeholder="Type your answer…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <button type="submit" aria-label="Send answer" disabled={!text.trim()}>
        ⏎
      </button>
    </form>
  );
}
