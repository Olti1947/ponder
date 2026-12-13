import { describe, expect, it } from 'vitest';
import { FREQUENCY_PRESETS } from '../../src/settings';
import {
  effectiveCooldownMs,
  gate,
  GateInput,
  INITIAL_STATE,
  judgeChange,
  recordAnswer,
  recordDismissal,
  recordOffer,
  recordQuestion,
} from '../../src/watcher/triggerPolicy';

const timing = FREQUENCY_PRESETS.medium; // 8 s pause, 5 lines, 3 min cooldown
const NOW = 1_000_000_000;

const ready: GateInput = {
  enabled: true,
  languageId: 'python',
  languages: [],
  excluded: false,
  lineCount: 120,
  debugging: false,
  answering: false,
  msSinceLastEdit: 8_000,
};

describe('gate: whether to look at the change at all', () => {
  it('lets a normal pause through', () => {
    expect(gate(ready, INITIAL_STATE, timing, NOW)).toBeUndefined();
  });

  it.each<[string, Partial<GateInput>]>([
    ['disabled', { enabled: false }],
    ['not-code', { languageId: 'markdown' }],
    ['language', { languages: ['java'] }],
    ['excluded', { excluded: true }],
    ['too-large', { lineCount: 20_000 }],
    ['debugging', { debugging: true }],
    ['answering', { answering: true }],
    ['typing', { msSinceLastEdit: 7_999 }],
  ])('skips with reason %s', (reason, patch) => {
    expect(gate({ ...ready, ...patch }, INITIAL_STATE, timing, NOW)).toMatchObject({ action: 'skip', reason });
  });

  it('allows a non-code language the user listed explicitly', () => {
    expect(gate({ ...ready, languageId: 'markdown', languages: ['markdown'] }, INITIAL_STATE, timing, NOW)).toBeUndefined();
  });

  it('matches listed languages case-sensitively, like VS Code language IDs', () => {
    expect(gate({ ...ready, languages: ['python'] }, INITIAL_STATE, timing, NOW)).toBeUndefined();
    expect(gate({ ...ready, languages: ['Python'] }, INITIAL_STATE, timing, NOW)).toMatchObject({ reason: 'language' });
  });

  it('reports the first reason that applies', () => {
    const d = gate({ ...ready, enabled: false, debugging: true, msSinceLastEdit: 0 }, INITIAL_STATE, timing, NOW);
    expect(d).toMatchObject({ reason: 'disabled' });
  });
});

describe('cooldown', () => {
  it('blocks until the cooldown has passed, and says how long is left', () => {
    const state = recordQuestion(INITIAL_STATE, NOW);
    const d = gate(ready, state, timing, NOW + 80_000);
    expect(d).toMatchObject({ action: 'skip', reason: 'cooldown' });
    expect(d?.action === 'skip' && d.detail).toContain('1m 40s left');
    expect(gate(ready, state, timing, NOW + 180_000)).toBeUndefined();
  });

  it('a cooldown of 0 never blocks', () => {
    const state = recordQuestion(INITIAL_STATE, NOW);
    expect(gate(ready, state, { ...timing, cooldownMs: 0 }, NOW)).toBeUndefined();
  });
});

describe('back-off after dismissals', () => {
  it('doubles the cooldown after 3 dismissals in a row', () => {
    let state = INITIAL_STATE;
    state = recordDismissal(state);
    state = recordDismissal(state);
    expect(effectiveCooldownMs(state, timing)).toBe(180_000);
    state = recordDismissal(state);
    expect(effectiveCooldownMs(state, timing)).toBe(360_000);

    const asked = recordQuestion(state, NOW);
    expect(gate(ready, asked, timing, NOW + 200_000)).toMatchObject({ reason: 'cooldown' });
    expect(gate(ready, asked, timing, NOW + 360_000)).toBeUndefined();
  });

  it('an answer resets the streak', () => {
    let state = recordDismissal(recordDismissal(recordDismissal(INITIAL_STATE)));
    state = recordAnswer(state);
    expect(effectiveCooldownMs(state, timing)).toBe(180_000);
    expect(recordDismissal(state).dismissStreak).toBe(1);
  });

  it('never mutates the state it is given', () => {
    const before = { ...INITIAL_STATE };
    recordDismissal(INITIAL_STATE);
    recordQuestion(INITIAL_STATE, NOW);
    expect(INITIAL_STATE).toEqual(before);
  });
});

describe('judgeChange: is the change worth a question', () => {
  const change = { changedLines: 5, completedBlock: false, midEdit: false, openBlockAtEnd: false };
  const judge = (patch: Partial<typeof change>, t = timing, state = INITIAL_STATE) =>
    judgeChange({ ...change, ...patch }, t, state, NOW);

  it('analyzes at the line threshold', () => {
    expect(judge({})).toMatchObject({ action: 'analyze' });
    expect(judge({ changedLines: 4 })).toMatchObject({ action: 'skip', reason: 'too-small' });
  });

  it('says how much changed when too small', () => {
    const d = judge({ changedLines: 2 });
    expect(d.action === 'skip' && d.detail).toBe('2 of 5 lines changed');
  });

  it('analyzes a small change that completes a block', () => {
    expect(judge({ changedLines: 2, completedBlock: true })).toMatchObject({ action: 'analyze' });
  });

  it('skips when nothing changed, even if a block looks complete', () => {
    expect(judge({ changedLines: 0, completedBlock: true })).toMatchObject({ reason: 'no-change' });
  });

  it('uses the configured threshold', () => {
    expect(judge({ changedLines: 3 }, FREQUENCY_PRESETS.high)).toMatchObject({ action: 'analyze' });
    expect(judge({ changedLines: 9 }, FREQUENCY_PRESETS.low)).toMatchObject({ action: 'skip' });
  });
});

describe('offers: when unsure, ask "Ready for a question?" instead of guessing', () => {
  const change = { changedLines: 5, completedBlock: false, midEdit: false, openBlockAtEnd: false };
  const judge = (patch: Partial<typeof change>, state = INITIAL_STATE, now = NOW) =>
    judgeChange({ ...change, ...patch }, timing, state, now);

  it('offers a big change that looks mid-edit, instead of analyzing it', () => {
    expect(judge({ changedLines: 40, midEdit: true })).toMatchObject({ action: 'offer' });
  });

  it('a mid-edit change also needs to be big enough', () => {
    expect(judge({ changedLines: 2, midEdit: true, completedBlock: true })).toMatchObject({ reason: 'too-small' });
  });

  it('offers a small block at the end of the file that may be unfinished', () => {
    expect(judge({ changedLines: 2, openBlockAtEnd: true })).toMatchObject({ action: 'offer' });
  });

  it('a clear case still analyzes without asking', () => {
    expect(judge({ changedLines: 2, completedBlock: true, openBlockAtEnd: true })).toMatchObject({ action: 'analyze' });
    expect(judge({ changedLines: 8, openBlockAtEnd: true })).toMatchObject({ action: 'analyze' });
  });

  it('makes at most one offer per cooldown window', () => {
    const offered = recordOffer(INITIAL_STATE, NOW);
    expect(judge({ midEdit: true }, offered, NOW + 60_000)).toMatchObject({ action: 'skip', reason: 'offered-recently' });
    expect(judge({ midEdit: true }, offered, NOW + 180_000)).toMatchObject({ action: 'offer' });
  });

  it('an ignored offer does not start the cooldown', () => {
    const offered = recordOffer(INITIAL_STATE, NOW);
    expect(offered.lastQuestionAt).toBeUndefined();
    expect(gate(ready, offered, timing, NOW + 1_000)).toBeUndefined();
    // A clear case right after an ignored offer is still analyzed.
    expect(judge({ changedLines: 6 }, offered, NOW + 1_000)).toMatchObject({ action: 'analyze' });
  });
});
