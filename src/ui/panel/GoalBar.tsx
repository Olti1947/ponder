// The session goal, always at the top of the side panel (SPEC §9). Without a goal it is an open
// field to type into, so setting one is obvious; with one, the goal and Change · Clear.

import { useEffect, useRef, useState } from 'react';
import { MAX_GOAL_CHARS } from '../../tutor/sessionGoal';
import type { FromPanel } from './protocol';

interface Props {
  goal?: string;
  send: (msg: FromPanel) => void;
}

export function GoalBar({ goal, send }: Props) {
  const [editing, setEditing] = useState(false);
  if (goal && !editing) {
    return (
      <div className="goal set">
        <span className="goal-label">🎯 Session goal</span>
        <p>{goal}</p>
        <div className="goal-links">
          <button type="button" className="link" onClick={() => setEditing(true)}>
            Change
          </button>
          <button type="button" className="link" onClick={() => send({ type: 'setGoal', goal: '' })}>
            Clear
          </button>
        </div>
      </div>
    );
  }
  return (
    <GoalForm
      initial={goal ?? ''}
      editing={editing}
      onDone={(value) => {
        setEditing(false);
        if (value !== undefined) send({ type: 'setGoal', goal: value });
      }}
    />
  );
}

function GoalForm({ initial, editing, onDone }: { initial: string; editing: boolean; onDone: (value?: string) => void }) {
  const [text, setText] = useState(initial);
  const box = useRef<HTMLInputElement>(null);
  // Changing an existing goal: the field takes focus, since the learner clicked Change.
  useEffect(() => {
    if (editing) box.current?.select();
  }, [editing]);
  return (
    <form
      className="goal"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onDone(text);
      }}
    >
      <label htmlFor="ponder-goal" className="goal-label">
        🎯 Session goal
      </label>
      {!editing && <p className="goal-hint">What are you working on? Ponder will ask more about it.</p>}
      <div className="goal-row">
        <input
          id="ponder-goal"
          ref={box}
          type="text"
          placeholder="e.g. I'm learning recursion"
          maxLength={MAX_GOAL_CHARS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && editing) onDone();
          }}
        />
        <button type="submit" disabled={!text.trim()}>
          Set
        </button>
        {editing && (
          <button type="button" className="secondary" onClick={() => onDone()}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
