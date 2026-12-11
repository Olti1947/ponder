import { describe, expect, it } from 'vitest';
import { Question } from '../../src/llm/prompts';
import { panelState } from '../../src/tutor/panelState';
import { MAX_ANSWER_CHARS, parseFromPanel, sessionLabel, splitInlineCode } from '../../src/ui/panel/protocol';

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
    expect(panelState({ question: q, line: 5 }, 0, true).canAnswer).toBe(true);
  });
});

describe('parseFromPanel: only exact shapes from the panel are acted on', () => {
  it('accepts the known messages', () => {
    for (const type of ['ready', 'showInCode', 'dismiss', 'hint'] as const) {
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

describe('sessionLabel', () => {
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
