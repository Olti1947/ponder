import { describe, expect, it } from 'vitest';
import { parseFromProgress } from '../../src/ui/progress/protocol';

describe('parseFromProgress: only exact shapes from the progress tab are acted on', () => {
  it('accepts the known messages', () => {
    for (const type of ['ready', 'resetProfile', 'setLevel', 'summarize'] as const) expect(parseFromProgress({ type, extra: 1 })).toEqual({ type });
  });

  it('mute needs a real category', () => {
    expect(parseFromProgress({ type: 'mute', category: 'naming' })).toEqual({ type: 'mute', category: 'naming' });
    expect(parseFromProgress({ type: 'mute', category: 'everything' })).toBeUndefined();
    expect(parseFromProgress({ type: 'mute' })).toBeUndefined();
  });

  it('drops anything else', () => {
    expect(parseFromProgress({ type: 'openLink', url: 'https://example.com' })).toBeUndefined();
    expect(parseFromProgress(null)).toBeUndefined();
    expect(parseFromProgress('ready')).toBeUndefined();
  });
});
