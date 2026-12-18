import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTransport, DirectMode, FetchFn, STALL_MS } from '../../src/llm/transport';

const ok = (from: string) => new Response(from, { status: 200 });
/** A fetch that never answers, like VS Code's wrapper on the machine where Ponder hung. */
const hangs: FetchFn = (_input, init) =>
  new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

function setup(editor: FetchFn, mode: DirectMode = 'auto') {
  const editorFetch = vi.fn(editor);
  const directFetch = vi.fn<FetchFn>(async () => ok('direct'));
  const onSwitch = vi.fn();
  let current = mode;
  const transport = createTransport({ editorFetch, directFetch, mode: () => current, onSwitch });
  return { transport, editorFetch, directFetch, onSwitch, setMode: (m: DirectMode) => (current = m) };
}
const post = { method: 'POST', body: '{"model":"x"}' };

describe('transport: VS Code first, direct only when it stalls', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('auto: uses VS Code\'s fetch when it answers, which keeps the user\'s proxy and certificates', async () => {
    const t = setup(async () => ok('editor'));
    const res = await t.transport.fetch('https://api.example/v1', post);
    expect(await res.text()).toBe('editor');
    expect(t.directFetch).not.toHaveBeenCalled();
    expect(t.transport.direct).toBe(false);
  });

  it(`auto: no response within ${STALL_MS / 1000} s → the same call goes direct, once, and says so`, async () => {
    const t = setup(hangs);
    const pending = t.transport.fetch('https://api.example/v1', post);
    await vi.advanceTimersByTimeAsync(STALL_MS);
    expect(await (await pending).text()).toBe('direct');
    expect(t.directFetch).toHaveBeenCalledWith('https://api.example/v1', post);
    expect(t.onSwitch).toHaveBeenCalledOnce();
    expect(t.transport.direct).toBe(true);
  });

  it('the stalled request is aborted, not left running', async () => {
    const t = setup(hangs);
    const pending = t.transport.fetch('https://api.example/v1', post);
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await pending;
    expect(t.editorFetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('after the switch, the rest of the session goes direct without waiting', async () => {
    const t = setup(hangs);
    const first = t.transport.fetch('https://api.example/v1', post);
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await first;
    await t.transport.fetch('https://api.example/v1', post);
    expect(t.editorFetch).toHaveBeenCalledOnce();
    expect(t.directFetch).toHaveBeenCalledTimes(2);
    expect(t.onSwitch).toHaveBeenCalledOnce();
  });

  it('a real network error from VS Code\'s fetch is passed on, not retried direct', async () => {
    const t = setup(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(t.transport.fetch('https://api.example/v1', post)).rejects.toThrow('fetch failed');
    expect(t.directFetch).not.toHaveBeenCalled();
    expect(t.transport.direct).toBe(false);
  });

  it('an HTTP error is an answer: passed on as it is', async () => {
    const t = setup(async () => new Response('nope', { status: 401 }));
    expect((await t.transport.fetch('https://api.example/v1', post)).status).toBe(401);
    expect(t.directFetch).not.toHaveBeenCalled();
  });

  it('the caller cancelling while it waits ends it as an AbortError, with no switch', async () => {
    const t = setup(hangs);
    const abort = new AbortController();
    const pending = t.transport.fetch('https://api.example/v1', { ...post, signal: abort.signal });
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.directFetch).not.toHaveBeenCalled();
    expect(t.onSwitch).not.toHaveBeenCalled();
  });

  it('a body that can\'t be sent twice is never retried: VS Code\'s fetch only, no stall timer', async () => {
    const t = setup(hangs);
    const stream = new ReadableStream();
    void t.transport.fetch('https://api.example/v1', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    await vi.advanceTimersByTimeAsync(STALL_MS * 2);
    expect(t.directFetch).not.toHaveBeenCalled();
  });

  it('never: always VS Code\'s fetch, even after a switch', async () => {
    const t = setup(hangs);
    const first = t.transport.fetch('https://api.example/v1', post);
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await first;
    t.setMode('never');
    t.editorFetch.mockImplementation(async () => ok('editor'));
    expect(await (await t.transport.fetch('https://api.example/v1', post)).text()).toBe('editor');
  });

  it('always: direct from the first call', async () => {
    const t = setup(async () => ok('editor'), 'always');
    expect(await (await t.transport.fetch('https://api.example/v1', post)).text()).toBe('direct');
    expect(t.editorFetch).not.toHaveBeenCalled();
  });
});
