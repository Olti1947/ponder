import { describe, expect, it } from 'vitest';
import { Question } from '../../src/llm/prompts';
import { panelState } from '../../src/tutor/panelState';
import { MAX_ANSWER_CHARS, parseFromPanel, SESSION_GAP_MS, sessionAfterQuestion, sessionLabel, splitInlineCode } from '../../src/ui/panel/protocol';

const q: Question = {
  category: 'edge_case',
  question: 'What happens when `average` is called with an empty list?',
  anchor: { startLine: 5, endLine: 5 },
  severity: 'info',
  hints: ['a', 'b', 'c'],
  concept: 'empty input',
};

describe('panelState', () => {
  it('shows the waiting question as Ponder’s message, labelled with its type and current line', () => {
    expect(panelState({ question: q, line: 7 }, 1000)).toEqual({
      sessionStartedAt: 1000,
      status: { kind: 'ready' },
      messages: [{ kind: 'ai', label: 'Edge case · line 7', text: q.question }],
      hasQuestion: true,
      canAnswer: false,
    });
  });

  it('is empty when no question is waiting', () => {
    expect(panelState(undefined, 1000)).toMatchObject({ messages: [], hasQuestion: false });
  });

  it('keeps answering off until step 5 turns it on', () => {
    expect(panelState({ question: q, line: 5 }, 0).canAnswer).toBe(false);
    expect(panelState({ question: q, line: 5 }, 0, { kind: 'ready' }, true).canAnswer).toBe(true);
  });

  it('carries whether Ponder can ask, so the empty panel gives advice that works', () => {
    expect(panelState(undefined, undefined, { kind: 'off' }).status).toEqual({ kind: 'off' });
    expect(panelState(undefined, undefined, { kind: 'setup', reason: 'No model' }).status).toEqual({ kind: 'setup', reason: 'No model' });
  });
});

describe('parseFromPanel: only exact shapes from the panel are acted on', () => {
  it('accepts the known messages', () => {
    for (const type of ['ready', 'showInCode', 'dismiss', 'turnOn', 'setUp', 'hint'] as const) {
      expect(parseFromPanel({ type, extra: 'ignored' })).toEqual({ type });
    }
    expect(parseFromPanel({ type: 'answer', text: '  It returns 0  ' })).toEqual({ type: 'answer', text: 'It returns 0' });
  });

  it('rejects anything else', () => {
    expect(parseFromPanel(null)).toBeUndefined();
    expect(parseFromPanel('dismiss')).toBeUndefined();
    expect(parseFromPanel({ type: 'runCommand', command: 'workbench.action.files.delete' })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer' })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer', text: '   ' })).toBeUndefined();
    expect(parseFromPanel({ type: 'answer', text: 'x'.repeat(MAX_ANSWER_CHARS + 1) })).toBeUndefined();
  });
});

describe('sessionAfterQuestion: a session starts with the first question', () => {
  it('the first question starts a session', () => {
    expect(sessionAfterQuestion(undefined, undefined, 5_000)).toBe(5_000);
  });

  it('questions close together stay in the same session', () => {
    expect(sessionAfterQuestion(1_000, 2_000, 2_000 + SESSION_GAP_MS)).toBe(1_000);
  });

  it('a question after a long gap starts a new one', () => {
    expect(sessionAfterQuestion(1_000, 2_000, 2_000 + SESSION_GAP_MS + 1)).toBe(2_000 + SESSION_GAP_MS + 1);
  });
});

describe('sessionLabel', () => {
  it('shows nothing before the first question', () => {
    expect(sessionLabel(undefined, 99_000)).toBe('');
  });

  it('reads like the mockup header', () => {
    expect(sessionLabel(0, 30_000)).toBe('Session · just started');
    expect(sessionLabel(0, 14 * 60_000)).toBe('Session · 14 min');
    expect(sessionLabel(0, 65 * 60_000)).toBe('Session · 1 h 5 min');
  });
});

describe('splitInlineCode', () => {
  it('marks text in backticks as code', () => {
    expect(splitInlineCode('What does `len(nums)` return?')).toEqual([
      { code: false, text: 'What does ' },
      { code: true, text: 'len(nums)' },
      { code: false, text: ' return?' },
    ]);
  });

  it('leaves an unmatched backtick as text, and markup as text', () => {
    expect(splitInlineCode('a ` b <img src=x>')).toEqual([{ code: false, text: 'a ` b <img src=x>' }]);
  });
});
