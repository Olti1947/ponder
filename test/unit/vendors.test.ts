import { describe, expect, it } from 'vitest';
import { destinationOf, validateKey } from '../../src/llm/vendors';

const pad = (prefix: string, n = 40) => prefix + 'a'.repeat(n);

describe('validateKey', () => {
  it('accepts well-formed keys for each vendor, ignoring surrounding whitespace', () => {
    expect(validateKey('anthropic', `  ${pad('sk-ant-api03-')}\n`)).toBeUndefined();
    expect(validateKey('openai', pad('sk-proj-'))).toBeUndefined();
    expect(validateKey('gemini', pad('AIza', 35))).toBeUndefined();
    expect(validateKey('deepseek', pad('sk-', 32))).toBeUndefined();
    expect(validateKey('openaiCompatible', 'anything-goes')).toBeUndefined();
  });

  it('rejects empty and spaced keys for every vendor', () => {
    for (const v of ['anthropic', 'openai', 'gemini', 'deepseek', 'openaiCompatible'] as const) {
      expect(validateKey(v, '   ')).toBeDefined();
      expect(validateKey(v, 'sk-ant- abc')).toMatch(/spaces/);
    }
  });

  it('rejects wrong prefixes with a vendor-specific message', () => {
    expect(validateKey('anthropic', pad('sk-proj-'))).toMatch(/sk-ant-/);
    expect(validateKey('gemini', pad('sk-'))).toMatch(/AIza/);
    expect(validateKey('openai', pad('AIza'))).toMatch(/sk-/);
  });

  it('catches an Anthropic key pasted under OpenAI or DeepSeek', () => {
    expect(validateKey('openai', pad('sk-ant-'))).toMatch(/Anthropic/);
    expect(validateKey('deepseek', pad('sk-ant-'))).toMatch(/Anthropic/);
  });

  it('rejects keys that are too short', () => {
    expect(validateKey('anthropic', 'sk-ant-abc')).toMatch(/short/);
    expect(validateKey('gemini', 'AIzaabc')).toMatch(/short/);
  });
});

describe('destinationOf', () => {
  it('names the company that receives the code', () => {
    expect(destinationOf('openai', '')).toMatch(/OpenAI/);
    expect(destinationOf('deepseek', '')).toMatch(/China/);
  });

  it('says code stays local for a localhost endpoint', () => {
    expect(destinationOf('openaiCompatible', 'http://localhost:11434/v1')).toBe('Your code stays on this machine.');
    expect(destinationOf('openaiCompatible', 'http://127.0.0.1:1234/v1')).toBe('Your code stays on this machine.');
  });

  it('names the host of a remote endpoint', () => {
    expect(destinationOf('openaiCompatible', 'https://openrouter.ai/api/v1')).toBe('Your code is sent to openrouter.ai.');
  });
});
