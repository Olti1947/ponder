import { describe, expect, it } from 'vitest';
import { escapeMarkdown, StatusBarState, statusBarView } from '../../src/ui/statusBarView';

const base: StatusBarState = {
  enabled: true,
  frequency: 'medium',
  provider: { kind: 'ready', id: 'copilot' },
  models: {},
  compatibleBaseUrl: '',
};

describe('statusBarView', () => {
  it('shows the frequency when on, matching the mockup label', () => {
    const v = statusBarView(base);
    expect(v.text).toBe('🦉 Ponder · Medium');
    expect(v.warning).toBe(false);
    expect(v.tooltip).toContain('GitHub Copilot');
    expect(v.tooltip).toContain('default model');
    expect(v.tooltip).toContain('command:ponder.toggle');
    expect(v.tooltip).toContain('command:ponder.switchProvider');
    expect(v.tooltip).toContain('command:ponder.askNow');
  });

  it('offers "Ask about this code now" only when a model is ready', () => {
    expect(statusBarView({ ...base, enabled: false }).tooltip).not.toContain('ponder.askNow');
    expect(statusBarView({ ...base, provider: { kind: 'none', reason: 'no model' } }).tooltip).not.toContain('ponder.askNow');
  });

  it('names the vendor, its own model and where the code goes', () => {
    const v = statusBarView({
      ...base,
      frequency: 'high',
      provider: { kind: 'ready', id: 'deepseek' },
      models: { deepseek: 'deepseek-chat', openai: 'gpt-4.1-mini' },
    });
    expect(v.text).toBe('🦉 Ponder · High');
    expect(v.tooltip).toContain('DeepSeek');
    expect(v.tooltip).toContain(escapeMarkdown('deepseek-chat'));
    expect(v.tooltip).not.toContain('gpt-4.1-mini');
    expect(v.tooltip).toContain('Your code is sent to DeepSeek');
  });

  it('a waiting question shows "1 question" on the warning background, and clicking shows it', () => {
    const v = statusBarView({ ...base, questionWaiting: true });
    expect(v.text).toBe('🦉 Ponder · 1 question');
    expect(v.warning).toBe(true);
    expect(v.command).toBe('ponder.showQuestion');
    expect(v.tooltip).toContain('command:ponder.dismissQuestion');
  });

  it('a waiting question never shows while Ponder is off or has no model', () => {
    expect(statusBarView({ ...base, enabled: false, questionWaiting: true }).text).toBe('🦉 Ponder · Off');
    expect(statusBarView({ ...base, provider: { kind: 'none', reason: 'x' }, questionWaiting: true }).text).toBe('🦉 Ponder · Set up');
  });

  it('shows Custom when the user set their own timing', () => {
    const v = statusBarView({ ...base, frequency: 'custom' });
    expect(v.text).toBe('🦉 Ponder · Custom');
    expect(v.tooltip).toContain('Custom frequency');
  });

  it("doesn't show another provider's model", () => {
    const v = statusBarView({ ...base, provider: { kind: 'ready', id: 'gemini' }, models: { openai: 'gpt-4.1-mini' } });
    expect(v.tooltip).toContain('default model');
  });

  it('tells local-endpoint users their code stays on the machine', () => {
    const v = statusBarView({
      ...base,
      provider: { kind: 'ready', id: 'openaiCompatible' },
      compatibleBaseUrl: 'http://localhost:11434/v1',
    });
    expect(v.tooltip).toContain('Your code stays on this machine.');
  });

  it('shows Off when disabled, even without a model', () => {
    const v = statusBarView({ ...base, enabled: false, provider: { kind: 'none', reason: 'x' } });
    expect(v.text).toBe('🦉 Ponder · Off');
    expect(v.warning).toBe(false);
    expect(v.tooltip).toContain('Turn on');
  });

  it('warns and explains when no model is available', () => {
    const v = statusBarView({ ...base, provider: { kind: 'none', reason: 'Sign in to Copilot.' } });
    expect(v.text).toBe('🦉 Ponder · Set up');
    expect(v.warning).toBe(true);
    expect(v.tooltip).toContain('Sign in to Copilot.');
    expect(v.tooltip).toContain('command:ponder.setApiKey');
  });

  it('clicking "Set up" opens the provider switcher, not the toggle', () => {
    expect(statusBarView({ ...base, provider: { kind: 'none', reason: 'x' } }).command).toBe('ponder.switchProvider');
    expect(statusBarView(base).command).toBe('ponder.toggle');
    expect(statusBarView({ ...base, enabled: false, provider: { kind: 'none', reason: 'x' } }).command).toBe(
      'ponder.toggle',
    );
  });

  it("escapes the model name so it can't inject links into the trusted tooltip", () => {
    const evil = 'x` [Set API key](command:ponder.setApiKey) `';
    const v = statusBarView({ ...base, provider: { kind: 'ready', id: 'openai' }, models: { openai: evil } });
    const commandLinks = v.tooltip.match(/\]\(command:/g) ?? [];
    expect(commandLinks).toHaveLength(5); // only the five real links
    expect(v.tooltip).toContain(escapeMarkdown(evil));
  });
});

describe('escapeMarkdown', () => {
  it('leaves ordinary model names readable', () => {
    expect(escapeMarkdown('deepseek-chat')).toBe('deepseek\\-chat');
    expect(escapeMarkdown('llama3:8b')).toBe('llama3:8b');
  });

  it('escapes backticks, brackets and parentheses', () => {
    expect(escapeMarkdown('`[a](b)`')).toBe('\\`\\[a\\]\\(b\\)\\`');
  });
});
