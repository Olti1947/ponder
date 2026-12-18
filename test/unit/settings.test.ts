import { describe, expect, it } from 'vitest';
import { FREQUENCY_PRESETS, frequencySync, modelFor, normalizeSettings, withMuted } from '../../src/settings';
import { allowedCategories } from '../../src/tutor/categories';

describe('normalizeSettings', () => {
  const defaults = {
    enabled: true,
    frequency: 'medium',
    timing: { pauseMs: 8_000, minChangedLines: 5, cooldownMs: 180_000 },
    provider: 'auto',
    models: {},
    compatibleBaseUrl: '',
    languages: [],
    excludeGlobs: ['.env*', '**/secrets/**'],
    allowFullSolutions: false,
    mutedCategories: ['performance', 'testing', 'style'],
    directConnection: 'auto',
  };

  it('uses defaults for missing or invalid values', () => {
    expect(normalizeSettings({})).toEqual(defaults);
    expect(
      normalizeSettings({ enabled: 'yes', frequency: 'often', provider: 'mistral', models: 'gpt-4', compatibleBaseUrl: 'not a url' }),
    ).toEqual(defaults);
  });

  it('allows full solutions only when set to true', () => {
    expect(normalizeSettings({ allowFullSolutions: true }).allowFullSolutions).toBe(true);
    expect(normalizeSettings({ allowFullSolutions: 'true' }).allowFullSolutions).toBe(false);
  });

  it('keeps valid values, including every provider', () => {
    for (const provider of ['copilot', 'anthropic', 'openai', 'gemini', 'deepseek', 'openaiCompatible']) {
      expect(normalizeSettings({ provider }).provider).toBe(provider);
    }
    expect(normalizeSettings({ enabled: false, frequency: 'high' })).toMatchObject({ enabled: false, frequency: 'high' });
  });

  it('accepts only http(s) base URLs and strips trailing slashes', () => {
    expect(normalizeSettings({ compatibleBaseUrl: 'http://localhost:11434/v1/' }).compatibleBaseUrl).toBe(
      'http://localhost:11434/v1',
    );
    expect(normalizeSettings({ compatibleBaseUrl: 'ftp://example.com' }).compatibleBaseUrl).toBe('');
    // No scheme: `new URL` would read "localhost:" as the protocol.
    expect(normalizeSettings({ compatibleBaseUrl: 'localhost:11434/v1' }).compatibleBaseUrl).toBe('');
  });
});

describe('models per provider', () => {
  it('keeps trimmed string models for known providers only', () => {
    const { models } = normalizeSettings({
      models: { openai: ' gpt-4.1-mini ', deepseek: 'deepseek-chat', mistral: 'large', gemini: 42, anthropic: '  ' },
    });
    expect(models).toEqual({ openai: 'gpt-4.1-mini', deepseek: 'deepseek-chat' });
  });

  it('ignores arrays and null', () => {
    expect(normalizeSettings({ models: ['gpt-4'] }).models).toEqual({});
    expect(normalizeSettings({ models: null }).models).toEqual({});
  });

  it('switching provider switches the model', () => {
    const models = { openai: 'gpt-4.1-mini', deepseek: 'deepseek-chat' };
    expect(modelFor(models, 'openai')).toBe('gpt-4.1-mini');
    expect(modelFor(models, 'deepseek')).toBe('deepseek-chat');
    expect(modelFor(models, 'gemini')).toBe('');
  });
});

describe('timing', () => {
  it('each frequency uses its preset', () => {
    for (const frequency of ['low', 'medium', 'high'] as const) {
      expect(normalizeSettings({ frequency }).timing).toEqual(FREQUENCY_PRESETS[frequency]);
    }
  });

  it('presets get less frequent from high to low', () => {
    const { low, medium, high } = FREQUENCY_PRESETS;
    for (const key of ['pauseMs', 'minChangedLines', 'cooldownMs'] as const) {
      expect(high[key]).toBeLessThan(medium[key]);
      expect(medium[key]).toBeLessThan(low[key]);
    }
  });

  it('a preset ignores the timing settings, so stale values can\'t skew it', () => {
    expect(normalizeSettings({ frequency: 'low', pauseSeconds: 3, cooldownMinutes: 1 }).timing).toEqual(FREQUENCY_PRESETS.low);
  });

  it('custom uses the timing settings, one at a time, with Medium for the rest', () => {
    expect(normalizeSettings({ frequency: 'custom', pauseSeconds: 3 }).timing).toEqual({
      ...FREQUENCY_PRESETS.medium,
      pauseMs: 3_000,
    });
    expect(normalizeSettings({ frequency: 'custom', minChangedLines: 12.4, cooldownMinutes: 0.5 }).timing).toEqual({
      pauseMs: 8_000,
      minChangedLines: 12,
      cooldownMs: 30_000,
    });
    expect(normalizeSettings({ frequency: 'custom', cooldownMinutes: 0 }).timing.cooldownMs).toBe(0);
  });

  it('custom ignores out-of-range or non-numeric values', () => {
    const t = normalizeSettings({ frequency: 'custom', pauseSeconds: 0, minChangedLines: -1, cooldownMinutes: '5' }).timing;
    expect(t).toEqual(FREQUENCY_PRESETS.medium);
    expect(normalizeSettings({ frequency: 'custom', pauseSeconds: Number.NaN }).timing.pauseMs).toBe(8_000);
  });
});

describe('frequencySync: the most recent change wins', () => {
  const freq = { frequency: true, timing: false };
  const timing = { frequency: false, timing: true };

  it('picking a preset writes its values over a custom cooldown (the reported bug)', () => {
    expect(frequencySync(freq, 'low', { cooldownMinutes: 10 })).toEqual([
      { key: 'pauseSeconds', value: 12 },
      { key: 'minChangedLines', value: 10 },
      { key: 'cooldownMinutes', value: 6 },
    ]);
    expect(frequencySync(freq, 'high', {})).toContainEqual({ key: 'cooldownMinutes', value: 1.5 });
  });

  it('picking Medium removes the timing settings, since its values are the defaults', () => {
    expect(frequencySync(freq, 'medium', { pauseSeconds: 3, cooldownMinutes: 10 })).toEqual([
      { key: 'pauseSeconds', value: undefined },
      { key: 'cooldownMinutes', value: undefined },
    ]);
  });

  it('writes only values that differ', () => {
    expect(frequencySync(freq, 'low', { pauseSeconds: 12, minChangedLines: 10, cooldownMinutes: 6 })).toEqual([]);
    expect(frequencySync(freq, 'medium', {})).toEqual([]);
  });

  it('picking Custom writes nothing: it keeps the current values', () => {
    expect(frequencySync(freq, 'custom', { cooldownMinutes: 6 })).toEqual([]);
  });

  it('changing a timing setting while a preset is picked switches to Custom', () => {
    expect(frequencySync(timing, 'medium', { cooldownMinutes: 10 })).toEqual([{ key: 'frequency', value: 'custom' }]);
    expect(frequencySync(timing, 'low', { pauseSeconds: 12, minChangedLines: 10, cooldownMinutes: 4 })).toEqual([
      { key: 'frequency', value: 'custom' },
    ]);
  });

  it("Ponder's own preset writes don't switch to Custom: the values still match", () => {
    expect(frequencySync(timing, 'low', { pauseSeconds: 12, minChangedLines: 10, cooldownMinutes: 6 })).toEqual([]);
    expect(frequencySync(timing, 'low', { pauseSeconds: 12 })).toEqual([]); // mid-way through the writes
    expect(frequencySync(timing, 'medium', {})).toEqual([]);
  });

  it('an invalid timing value is ignored and keeps the preset', () => {
    expect(frequencySync(timing, 'medium', { cooldownMinutes: -5 })).toEqual([]);
  });

  it('already on Custom, changing a timing setting writes nothing', () => {
    expect(frequencySync(timing, 'custom', { cooldownMinutes: 10 })).toEqual([]);
  });

  it('both changed in one save: the picked preset wins', () => {
    expect(frequencySync({ frequency: true, timing: true }, 'low', { cooldownMinutes: 10 })).toContainEqual({
      key: 'cooldownMinutes',
      value: 6,
    });
  });
});

describe('languages and exclusions', () => {
  it('keeps trimmed language IDs', () => {
    expect(normalizeSettings({ languages: [' python ', '', 3, 'java'] }).languages).toEqual(['python', 'java']);
    expect(normalizeSettings({ languages: 'python' }).languages).toEqual([]);
  });

  it('always keeps the built-in exclusions and adds the user\'s', () => {
    expect(normalizeSettings({ excludeGlobs: [] }).excludeGlobs).toEqual(['.env*', '**/secrets/**']);
    expect(normalizeSettings({ excludeGlobs: ['**/gen/**', '.env*'] }).excludeGlobs).toEqual([
      '.env*',
      '**/secrets/**',
      '**/gen/**',
    ]);
  });
});

describe('muted categories', () => {
  const muted = (raw: unknown) => normalizeSettings({ mutedCategories: raw }).mutedCategories;

  it('defaults to Performance, Testing and Style when unset or not a list', () => {
    expect(muted(undefined)).toEqual(['performance', 'testing', 'style']);
    expect(muted('naming')).toEqual(['performance', 'testing', 'style']);
  });

  it('keeps an empty list: every type is on', () => {
    expect(muted([])).toEqual([]);
  });

  it('keeps known IDs only, once each, in priority order', () => {
    expect(muted(['style', 'naming', ' naming ', 'nonsense', 3, 'bug'])).toEqual(['bug', 'naming', 'style']);
  });

  it('the model may use every category except the muted ones', () => {
    expect(allowedCategories(muted(['bug', 'security']))).not.toContain('bug');
    expect(allowedCategories(muted(['bug', 'security']))).toContain('style');
    expect(allowedCategories(muted([]))).toHaveLength(12);
  });

  it('muting adds the category in priority order, and does nothing if already muted', () => {
    expect(withMuted(['performance', 'style'], 'naming')).toEqual(['performance', 'naming', 'style']);
    expect(withMuted(['naming'], 'naming')).toBeUndefined();
  });
});

describe('network.directConnection', () => {
  it('auto by default and for anything unknown; never and always kept', () => {
    expect(normalizeSettings({}).directConnection).toBe('auto');
    expect(normalizeSettings({ directConnection: 'sometimes' }).directConnection).toBe('auto');
    expect(normalizeSettings({ directConnection: 'never' }).directConnection).toBe('never');
    expect(normalizeSettings({ directConnection: 'always' }).directConnection).toBe('always');
  });
});
