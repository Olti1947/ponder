import { describe, expect, it, vi } from 'vitest';
import { isSelfAbort, NO_ANSWER, retryOnSelfAbort } from '../../src/llm/copilotRetry';

const abortError = () => Object.assign(new Error('This operation was aborted'), { code: 20 });
const noSleep = () => Promise.resolve();

describe('isSelfAbort', () => {
  it('recognises the abort Copilot raised on its own', () => {
    expect(isSelfAbort(abortError())).toBe(true);
  });

  it('recognises an AbortError by name', () => {
    const err = new Error('stopped');
    err.name = 'AbortError';
    expect(isSelfAbort(err)).toBe(true);
  });

  it('ignores other errors and non-errors', () => {
    expect(isSelfAbort(new Error('quota exceeded'))).toBe(false);
    expect(isSelfAbort('aborted')).toBe(false);
    expect(isSelfAbort(undefined)).toBe(false);
  });
});

describe('retryOnSelfAbort', () => {
  it('returns the first answer without retrying', async () => {
    const attempt = vi.fn().mockResolvedValue('ok');
    await expect(retryOnSelfAbort(attempt, { cancelled: () => false, sleep: noSleep })).resolves.toBe('ok');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('retries once when Copilot aborts on its own, and reports it', async () => {
    const attempt = vi.fn().mockRejectedValueOnce(abortError()).mockResolvedValueOnce('second');
    const onRetry = vi.fn();
    await expect(retryOnSelfAbort(attempt, { cancelled: () => false, onRetry, sleep: noSleep })).resolves.toBe('second');
    expect(attempt.mock.calls).toEqual([[1], [2]]);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('retries only once', async () => {
    const attempt = vi.fn().mockRejectedValue(abortError());
    await expect(retryOnSelfAbort(attempt, { cancelled: () => false, sleep: noSleep })).rejects.toThrow('aborted');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const attempt = vi.fn().mockRejectedValue(new Error('blocked'));
    await expect(retryOnSelfAbort(attempt, { cancelled: () => false, sleep: noSleep })).rejects.toThrow('blocked');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the caller cancelled', async () => {
    const attempt = vi.fn().mockRejectedValue(abortError());
    await expect(retryOnSelfAbort(attempt, { cancelled: () => true, sleep: noSleep })).rejects.toThrow('aborted');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the caller cancels during the pause', async () => {
    let cancelled = false;
    const attempt = vi.fn().mockRejectedValue(abortError());
    const sleep = async () => {
      cancelled = true;
    };
    await expect(retryOnSelfAbort(attempt, { cancelled: () => cancelled, sleep })).rejects.toThrow('aborted');
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

describe('NO_ANSWER', () => {
  it('names the consent prompt first, then a slow start', () => {
    expect(NO_ANSWER).toMatch(/may use Copilot, allow it.*after VS Code starts/);
    expect(NO_ANSWER).toMatch(/60 s/);
  });
});
