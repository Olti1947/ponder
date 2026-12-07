import { describe, expect, it } from 'vitest';
import { FREQUENCY_PRESETS, modelFor, normalizeSettings } from '../../src/settings';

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
  };

  it('uses defaults for missing or invalid values', () => {
    expect(normalizeSettings({})).toEqual(defaults);
    expect(
      normalizeSettings({ enabled: 'yes', frequency: 'often', provider: 'mistral', models: 'gpt-4', compatibleBaseUrl: 'not a url' }),
    ).toEqual(defaults);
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

  it('explicit values override the preset, one at a time', () => {
    expect(normalizeSettings({ frequency: 'low', pauseSeconds: 3 }).timing).toEqual({
      ...FREQUENCY_PRESETS.low,
      pauseMs: 3_000,
    });
    expect(normalizeSettings({ minChangedLines: 12.4, cooldownMinutes: 0.5 }).timing).toEqual({
      pauseMs: 8_000,
      minChangedLines: 12,
      cooldownMs: 30_000,
    });
    expect(normalizeSettings({ cooldownMinutes: 0 }).timing.cooldownMs).toBe(0);
  });

  it('ignores out-of-range or non-numeric overrides', () => {
    const t = normalizeSettings({ pauseSeconds: 0, minChangedLines: -1, cooldownMinutes: '5' }).timing;
    expect(t).toEqual(FREQUENCY_PRESETS.medium);
    expect(normalizeSettings({ pauseSeconds: Number.NaN }).timing.pauseMs).toBe(8_000);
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
