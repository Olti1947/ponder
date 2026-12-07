import { describe, expect, it } from 'vitest';
import { AUTO_DETAIL, providerChoices } from '../../src/llm/providerChoices';
import { ProviderAvailability, resolveProvider } from '../../src/llm/providerResolver';
import { KeyVendor } from '../../src/llm/vendors';

function avail(opts: { copilot?: boolean; keys?: KeyVendor[]; baseUrl?: boolean } = {}): ProviderAvailability {
  return {
    copilotAvailable: opts.copilot ?? false,
    storedKeys: new Set(opts.keys ?? []),
    hasCompatibleBaseUrl: opts.baseUrl ?? false,
  };
}

const bySetting = (choices: ReturnType<typeof providerChoices>) => Object.fromEntries(choices.map((c) => [c.setting, c]));

describe('providerChoices', () => {
  it('lists Automatic first, then every provider', () => {
    expect(providerChoices('auto', avail()).map((c) => c.setting)).toEqual([
      'auto',
      'copilot',
      'anthropic',
      'openai',
      'gemini',
      'deepseek',
      'openaiCompatible',
    ]);
  });

  it('marks exactly the current setting', () => {
    const choices = providerChoices('deepseek', avail());
    expect(choices.filter((c) => c.current).map((c) => c.setting)).toEqual(['deepseek']);
  });

  it('shows which saved keys make a provider ready', () => {
    const c = bySetting(providerChoices('auto', avail({ keys: ['openai', 'deepseek'] })));
    expect(c.openai).toMatchObject({ status: 'key saved', ready: true });
    expect(c.deepseek).toMatchObject({ status: 'key saved', ready: true });
    expect(c.anthropic).toMatchObject({ status: 'no key', ready: false });
    expect(c.copilot).toMatchObject({ status: 'not available', ready: false });
  });

  it('says which provider Automatic would use right now', () => {
    expect(bySetting(providerChoices('auto', avail({ copilot: true, keys: ['openai'] }))).auto.status).toBe(
      'uses GitHub Copilot',
    );
    expect(bySetting(providerChoices('auto', avail({ keys: ['openai', 'deepseek'] }))).auto.status).toBe('uses OpenAI');
    expect(bySetting(providerChoices('auto', avail())).auto).toMatchObject({ status: 'nothing available yet', ready: false });
  });

  it('needs an endpoint for the custom provider, key optional', () => {
    expect(bySetting(providerChoices('auto', avail())).openaiCompatible).toMatchObject({
      status: 'no endpoint set',
      ready: false,
    });
    expect(bySetting(providerChoices('auto', avail({ baseUrl: true }))).openaiCompatible).toMatchObject({
      status: 'endpoint set',
      ready: true,
    });
    expect(
      bySetting(providerChoices('auto', avail({ baseUrl: true, keys: ['openaiCompatible'] }))).openaiCompatible.status,
    ).toBe('endpoint set · key saved');
  });

  it('describes every step Automatic can take, including the custom endpoint', () => {
    expect(bySetting(providerChoices('auto', avail())).auto.detail).toBe(AUTO_DETAIL);
    expect(AUTO_DETAIL).toMatch(/custom endpoint/);
  });

  it('agrees with resolveProvider on which providers are ready', () => {
    const a = avail({ copilot: true, keys: ['gemini', 'openaiCompatible'] });
    for (const c of providerChoices('auto', a)) {
      expect(c.ready).toBe(resolveProvider(c.setting, a).kind === 'ready');
    }
  });

  it('reports an unavailable keychain', () => {
    const c = bySetting(providerChoices('auto', { ...avail(), keychainUnavailable: true }));
    expect(c.openai).toMatchObject({ status: 'keychain unavailable', ready: false });
  });

  it('shows where code goes for each provider', () => {
    expect(bySetting(providerChoices('auto', avail())).deepseek.detail).toMatch(/China/);
  });
});
