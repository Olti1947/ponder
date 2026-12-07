import { describe, expect, it } from 'vitest';
import {
  KEYCHAIN_REASON,
  NO_BASE_URL_REASON,
  NO_COPILOT_REASON,
  NO_PROVIDER_REASON,
  noKeyReason,
  ProviderAvailability,
  resolveProvider,
} from '../../src/llm/providerResolver';
import { KeyVendor } from '../../src/llm/vendors';

function avail(opts: { copilot?: boolean; keys?: KeyVendor[]; baseUrl?: boolean } = {}): ProviderAvailability {
  return {
    copilotAvailable: opts.copilot ?? false,
    storedKeys: new Set(opts.keys ?? []),
    hasCompatibleBaseUrl: opts.baseUrl ?? false,
  };
}

describe('resolveProvider: auto', () => {
  it('prefers Copilot so learners need no API key', () => {
    expect(resolveProvider('auto', avail({ copilot: true, keys: ['openai'] }))).toEqual({ kind: 'ready', id: 'copilot' });
  });

  it('falls back to any stored key, in Anthropic → OpenAI → Gemini → DeepSeek order', () => {
    expect(resolveProvider('auto', avail({ keys: ['deepseek', 'gemini', 'openai', 'anthropic'] }))).toEqual({
      kind: 'ready',
      id: 'anthropic',
    });
    expect(resolveProvider('auto', avail({ keys: ['deepseek', 'gemini', 'openai'] }))).toEqual({ kind: 'ready', id: 'openai' });
    expect(resolveProvider('auto', avail({ keys: ['deepseek', 'gemini'] }))).toEqual({ kind: 'ready', id: 'gemini' });
    expect(resolveProvider('auto', avail({ keys: ['deepseek'] }))).toEqual({ kind: 'ready', id: 'deepseek' });
  });

  it('uses the custom endpoint last, once a base URL is set (key optional)', () => {
    expect(resolveProvider('auto', avail({ baseUrl: true }))).toEqual({ kind: 'ready', id: 'openaiCompatible' });
    expect(resolveProvider('auto', avail({ baseUrl: true, keys: ['gemini'] }))).toEqual({ kind: 'ready', id: 'gemini' });
  });

  it('ignores a custom-endpoint key without a base URL', () => {
    expect(resolveProvider('auto', avail({ keys: ['openaiCompatible'] }))).toEqual({
      kind: 'none',
      reason: NO_PROVIDER_REASON,
    });
  });

  it('explains both options when nothing is available', () => {
    expect(resolveProvider('auto', avail())).toEqual({ kind: 'none', reason: NO_PROVIDER_REASON });
  });
});

describe('resolveProvider: keychain unavailable', () => {
  const noKeychain = { ...avail(), keychainUnavailable: true };

  it('still uses Copilot', () => {
    expect(resolveProvider('auto', { ...noKeychain, copilotAvailable: true })).toEqual({ kind: 'ready', id: 'copilot' });
  });

  it('explains the keychain problem instead of asking for a key', () => {
    expect(resolveProvider('auto', noKeychain)).toEqual({ kind: 'none', reason: KEYCHAIN_REASON });
    expect(resolveProvider('openai', noKeychain)).toEqual({ kind: 'none', reason: KEYCHAIN_REASON });
  });

  it('a keyless custom endpoint still works', () => {
    expect(resolveProvider('auto', { ...noKeychain, hasCompatibleBaseUrl: true })).toEqual({
      kind: 'ready',
      id: 'openaiCompatible',
    });
  });
});

describe('resolveProvider: explicit choice', () => {
  it('copilot never falls back to a key', () => {
    expect(resolveProvider('copilot', avail({ keys: ['anthropic'] }))).toEqual({ kind: 'none', reason: NO_COPILOT_REASON });
  });

  it.each(['anthropic', 'openai', 'gemini', 'deepseek'] as const)('%s needs its own key, even with Copilot available', (v) => {
    expect(resolveProvider(v, avail({ copilot: true, keys: [v] }))).toEqual({ kind: 'ready', id: v });
    expect(resolveProvider(v, avail({ copilot: true, keys: ['openaiCompatible'] }))).toEqual({
      kind: 'none',
      reason: noKeyReason(v),
    });
  });

  it('openaiCompatible needs a base URL but no key', () => {
    expect(resolveProvider('openaiCompatible', avail({ baseUrl: true }))).toEqual({ kind: 'ready', id: 'openaiCompatible' });
    expect(resolveProvider('openaiCompatible', avail({ keys: ['openaiCompatible'] }))).toEqual({
      kind: 'none',
      reason: NO_BASE_URL_REASON,
    });
  });
});
