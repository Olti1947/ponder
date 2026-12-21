import { describe, expect, it } from 'vitest';
import { modelList, pickModel } from '../../src/llm/copilotModels';

const m = (id: string, family = id) => ({ id, family });

describe('pickModel: which Copilot model Ponder uses', () => {
  it('the configured model, by ID or by family', () => {
    const models = [m('copilot-gpt-4o', 'gpt-4o'), m('gpt-5-mini')];
    expect(pickModel(models, 'gpt-4o')).toEqual({ model: models[0] });
    expect(pickModel(models, 'gpt-5-mini')).toEqual({ model: models[1] });
  });

  it('a configured model that Copilot does not offer: names what it does offer', () => {
    const r = pickModel([m('gpt-5-mini'), m('claude-haiku-4.5')], 'gpt-4.1');
    expect(r).toEqual({ error: 'Copilot has no model "gpt-4.1". Available to extensions: gpt-5-mini, claude-haiku-4.5' });
  });

  it('nothing configured: the cheapest preferred family, else the first model offered', () => {
    expect(pickModel([m('gpt-4o'), m('gpt-5-mini')], '')).toEqual({ model: m('gpt-5-mini') });
    expect(pickModel([m('auto'), m('o9')], '')).toEqual({ model: m('auto') });
  });

  it('no models at all says so', () => {
    expect(pickModel([], '')).toEqual({ error: 'GitHub Copilot isn’t available. Sign in to Copilot.' });
  });
});

describe('modelList', () => {
  it('each model once; the family too when it differs from the ID', () => {
    expect(modelList([m('copilot-gpt-4o', 'gpt-4o'), m('gpt-5-mini'), m('gpt-5-mini')])).toBe('copilot-gpt-4o (gpt-4o), gpt-5-mini');
    expect(modelList([])).toBe('none');
  });
});
