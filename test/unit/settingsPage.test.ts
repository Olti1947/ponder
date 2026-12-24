import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeSettings } from '../../src/settings';
import { allowedCategories, CATEGORIES, GROUPS, normalizePriority } from '../../src/tutor/categories';
import { normalizeDepth, resolveDepth } from '../../src/tutor/depth';
import { currentPreset, PAGE_PRESETS } from '../../src/tutor/presets';
import { parseFromSettings, writesFor } from '../../src/ui/settings/protocol';
import { settingsState } from '../../src/ui/settings/state';

const props = JSON.parse(readFileSync('package.json', 'utf8')).contributes.configuration.properties;

describe('priority of question types', () => {
  it('the default order is the one in SPEC §4, in the code and in package.json', () => {
    expect(allowedCategories([])).toEqual([...CATEGORIES]);
    expect(props['ponder.categoryPriority'].default).toEqual([...GROUPS]);
  });

  it('a group moved first puts its types first', () => {
    const order = allowedCategories(['idiom'], normalizePriority(['advice']));
    expect(order.slice(0, 3)).toEqual(['design', 'naming', 'bug']);
    expect(order).toHaveLength(11);
  });

  it('drops unknown and repeated groups, and adds missing ones', () => {
    expect(normalizePriority(['style', 'nope', 'style', 3])).toEqual(['style', 'bugs', 'depth', 'performance', 'testing', 'advice']);
    expect(normalizePriority('style')).toEqual([...GROUPS]);
  });
});

describe('depth', () => {
  const overall = (level: 'needs-practice' | 'getting-there' | 'solid') => ({ level, answers: 5 });

  it('falls back to auto, the default', () => {
    expect(normalizeDepth('deep')).toBe('auto');
    expect(normalizeDepth('internals')).toBe('internals');
    expect(props['ponder.depth'].default).toBe('auto');
  });

  it('a chosen depth ignores the results', () => {
    expect(resolveDepth('use', { declared: 'advanced', overall: overall('solid') })).toBe('use');
  });

  it('auto says nothing until there is something to go on', () => {
    expect(resolveDepth('auto', undefined)).toBeUndefined();
    expect(resolveDepth('auto', {})).toBeUndefined();
  });

  it('auto goes one step deeper or shallower with the results', () => {
    expect(resolveDepth('auto', { declared: 'beginner' })).toBe('use');
    expect(resolveDepth('auto', { declared: 'beginner', overall: overall('solid') })).toBe('reason');
    expect(resolveDepth('auto', { overall: overall('solid') })).toBe('internals');
    expect(resolveDepth('auto', { declared: 'advanced', overall: overall('solid') })).toBe('internals');
    expect(resolveDepth('auto', { declared: 'beginner', overall: overall('needs-practice') })).toBe('use');
  });
});

describe('presets', () => {
  const nothing = { mutedCategories: [], models: {} };

  it('Balanced is exactly the defaults', () => {
    expect(currentPreset(normalizeSettings({}))).toBe('balanced');
  });

  it('each preset is recognised after it is applied, and not after a change', () => {
    for (const preset of PAGE_PRESETS) {
      const s = normalizeSettings(Object.fromEntries(writesFor({ type: 'preset', preset }, nothing).map((w) => [w.key, w.value])));
      expect(currentPreset(s)).toBe(preset);
      expect(currentPreset({ ...s, frequency: 'custom' })).toBeUndefined();
      expect(currentPreset({ ...s, mutedCategories: [...s.mutedCategories, 'bug'] })).toBeUndefined();
    }
  });

  it('writes only frequency, question types and depth', () => {
    expect(writesFor({ type: 'preset', preset: 'gentle' }, nothing).map((w) => w.key)).toEqual(['frequency', 'mutedCategories', 'depth']);
  });
});

describe('messages from the settings page', () => {
  it('accepts the shapes the page sends', () => {
    for (const m of [
      { type: 'ready' },
      { type: 'setApiKey' },
      { type: 'allSettings' },
      { type: 'preset', preset: 'gentle' },
      { type: 'frequency', frequency: 'high' },
      { type: 'timing', key: 'pauseSeconds', value: 12 },
      { type: 'timing', key: 'cooldownMinutes', value: 0 },
      { type: 'category', category: 'bug', on: false },
      { type: 'group', group: 'style', on: true },
      { type: 'priority', order: [...GROUPS].reverse() },
      { type: 'depth', depth: 'auto' },
      { type: 'fullSolutions', on: true },
      { type: 'mascot', mascot: 'off' },
      { type: 'goal', goal: '' },
      { type: 'provider', provider: 'gemini' },
      { type: 'model', provider: 'openai', model: '' },
      { type: 'baseUrl', url: 'http://localhost:11434/v1' },
      { type: 'baseUrl', url: '' },
    ]) {
      expect(parseFromSettings(m)).toEqual(m);
    }
  });

  it('refuses anything else', () => {
    for (const m of [
      null,
      'ready',
      { type: 'enabled' },
      { type: 'frequency', frequency: 'custom' },
      { type: 'timing', key: 'minChangedLines', value: 5 },
      { type: 'timing', key: 'pauseSeconds', value: 0 },
      { type: 'timing', key: 'pauseSeconds', value: NaN },
      { type: 'category', category: 'bug' },
      { type: 'group', group: 'constructor', on: true },
      { type: 'priority', order: ['bugs'] },
      { type: 'priority', order: ['bugs', 'bugs', 'bugs', 'bugs', 'bugs', 'bugs'] },
      { type: 'provider', provider: 'mistral' },
      { type: 'mascot', mascot: 'dancing' },
      { type: 'model', provider: 'openai', model: 'x'.repeat(201) },
      { type: 'baseUrl', url: 'localhost:11434' },
    ]) {
      expect(parseFromSettings(m)).toBeUndefined();
    }
  });

  it('turns a type or a whole group on and off, leaving the others', () => {
    const now = { mutedCategories: ['naming', 'style'] as const, models: {} };
    expect(writesFor({ type: 'category', category: 'bug', on: false }, now)).toEqual([{ key: 'mutedCategories', value: ['bug', 'naming', 'style'] }]);
    expect(writesFor({ type: 'group', group: 'advice', on: true }, now)).toEqual([{ key: 'mutedCategories', value: ['style'] }]);
    expect(writesFor({ type: 'group', group: 'advice', on: false }, now)).toEqual([
      { key: 'mutedCategories', value: ['design', 'naming', 'idiom', 'style'] },
    ]);
  });

  it("changes one provider's model and keeps the others; empty goes back to the default", () => {
    const now = { mutedCategories: [], models: { openai: 'a', gemini: 'b' } };
    expect(writesFor({ type: 'model', provider: 'openai', model: 'c' }, now)[0].value).toEqual({ openai: 'c', gemini: 'b' });
    expect(writesFor({ type: 'model', provider: 'openai', model: '' }, now)[0].value).toEqual({ gemini: 'b' });
    expect(now.models).toEqual({ openai: 'a', gemini: 'b' });
  });

  it('writes how Pip shows', () => {
    expect(writesFor({ type: 'mascot', mascot: 'static' }, { mutedCategories: [], models: {} })).toEqual([{ key: 'mascot', value: 'static' }]);
    expect(props['ponder.mascot'].default).toBe(normalizeSettings({}).mascot);
    expect(normalizeSettings({ mascot: 'dancing' }).mascot).toBe('animated');
  });

  it('writes no setting for the goal or a command', () => {
    const now = { mutedCategories: [], models: {} };
    expect(writesFor({ type: 'goal', goal: 'x' }, now)).toEqual([]);
    expect(writesFor({ type: 'setApiKey' }, now)).toEqual([]);
  });
});

describe('what the page shows', () => {
  const settings = normalizeSettings({});

  it('while checking: no provider is called unavailable, and no keys are claimed', () => {
    const s = settingsState({ settings, copilotModels: [] });
    expect(s.checking).toBe(true);
    expect(s.providers.every((p) => p.ready && p.status === 'checking…')).toBe(true);
    expect(s.active).toBeUndefined();
    expect(s.savedKeys).toBeUndefined();
  });

  it('once known: the provider in use, which vendors have a key, and what Auto asks at', () => {
    const s = settingsState({
      settings,
      availability: { copilotAvailable: false, storedKeys: new Set(['gemini']), hasCompatibleBaseUrl: false },
      copilotModels: ['gpt-4.1', 'gpt-4.1'],
      learner: { declared: 'advanced', weak: [], solid: [] },
      declared: 'advanced',
    });
    expect(s).toMatchObject({ checking: false, active: 'gemini', savedKeys: ['gemini'], copilotModels: ['gpt-4.1'], autoDepth: 'internals' });
  });

  it('a keychain that cannot be read is not the same as no keys', () => {
    const availability = { copilotAvailable: true, storedKeys: new Set<never>(), hasCompatibleBaseUrl: false };
    expect(settingsState({ settings, availability, copilotModels: [] }).savedKeys).toEqual([]);
    expect(settingsState({ settings, availability: { ...availability, keychainUnavailable: true }, copilotModels: [] }).savedKeys).toBeUndefined();
  });
});
