import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cancelled, TimedOut, withDeadline } from '../../src/llm/deadline';

/** A promise that never settles, like a request stuck behind a consent prompt. */
const never = () => new Promise<string>(() => {});

describe('withDeadline: a step that may never answer still ends', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passes the answer through when it comes in time', async () => {
    const done = withDeadline(Promise.resolve('reply'), 1_000);
    await expect(done).resolves.toBe('reply');
  });

  it('passes an error through when it comes in time', async () => {
    const done = withDeadline(Promise.reject(new Error('rejected key')), 1_000);
    await expect(done).rejects.toThrow('rejected key');
  });

  it('gives up after the time, even if the work never settles, and says how long it waited', async () => {
    const onStop = vi.fn();
    const done = withDeadline(never(), 30_000, { onStop });
    const check = expect(done).rejects.toBeInstanceOf(TimedOut);
    await vi.advanceTimersByTimeAsync(30_000);
    await check;
    await expect(done).rejects.toMatchObject({ ms: 30_000 });
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('not a moment early', async () => {
    let settled = false;
    withDeadline(never(), 30_000).catch(() => (settled = true));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('ends at once when the caller cancels, even if the work never settles', async () => {
    const abort = new AbortController();
    const onStop = vi.fn();
    const done = withDeadline(never(), 30_000, { signal: abort.signal, onStop });
    abort.abort();
    await expect(done).rejects.toBeInstanceOf(Cancelled);
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('an already cancelled call never starts waiting', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(withDeadline(never(), 30_000, { signal: abort.signal })).rejects.toBeInstanceOf(Cancelled);
  });

  it('a late failure after giving up is swallowed, not an unhandled rejection', async () => {
    let fail!: (e: Error) => void;
    const late = new Promise<string>((_, reject) => (fail = reject));
    const done = withDeadline(late, 10);
    const check = expect(done).rejects.toBeInstanceOf(TimedOut);
    await vi.advanceTimersByTimeAsync(10);
    await check;
    fail(new Error('too late'));
    await vi.advanceTimersByTimeAsync(0); // no unhandled rejection fails the run
  });

  it('clears its timer once the work is done', async () => {
    await withDeadline(Promise.resolve(1), 30_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
