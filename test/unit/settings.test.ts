import { describe, expect, it } from 'vitest';
import { modelFor, normalizeSettings } from '../../src/settings';

describe('normalizeSettings', () => {
  const defaults = { enabled: true, frequency: 'medium', provider: 'auto', models: {}, compatibleBaseUrl: '' };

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
