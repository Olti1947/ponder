// How Ponder's HTTP model calls reach the network. Pure: no `vscode` or `undici` import; both
// fetches are handed in.
//
// VS Code wraps every extension's `fetch` to add the user's proxy and system certificates
// (`http.fetchAdditionalSupport`). Company and school networks need that, so Ponder uses it
// first. But in VS Code 1.151 that wrapper hung for good on a learner's machine, and ignored
// cancellation. So when it hasn't started a response within `STALL_MS`, the same call goes
// direct (undici, as plain Node would), and so does the rest of the session.

import { Cancelled, TimedOut, withDeadline } from './deadline';

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** `ponder.network.directConnection`. */
export type DirectMode = 'auto' | 'never' | 'always';
export const DIRECT_MODES: readonly DirectMode[] = ['auto', 'never', 'always'];

/** VS Code's fetch gets this long to start a response before Ponder goes direct. */
export const STALL_MS = 10_000;

export interface TransportOptions {
  /** VS Code's (wrapped) global fetch. */
  editorFetch: FetchFn;
  /** A fetch that VS Code doesn't wrap. */
  directFetch: FetchFn;
  /** Read on every call, so a settings change applies at once. */
  mode: () => DirectMode;
  stallMs?: number;
  /** Ponder switched to direct connections for this session (once). */
  onSwitch?: () => void;
}

export interface Transport {
  fetch: FetchFn;
  /** Switched to direct connections for this session. */
  readonly direct: boolean;
}

/** A body that can be sent a second time: the SDK and the OpenAI-compatible adapter send JSON strings. */
function replayable(input: string | URL | Request, body: RequestInit['body']): boolean {
  if (typeof Request !== 'undefined' && input instanceof Request) return false;
  return (
    body === undefined ||
    body === null ||
    typeof body === 'string' ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body)
  );
}

const abortError = () => new DOMException('This operation was aborted', 'AbortError');

export function createTransport(opts: TransportOptions): Transport {
  const stallMs = opts.stallMs ?? STALL_MS;
  let switched = false;

  const viaEditor: FetchFn = async (input, init) => {
    if (!replayable(input, init?.body)) return opts.editorFetch(input, init);
    const outer = init?.signal ?? undefined;
    if (outer?.aborted) throw abortError();
    // Its own signal, so a stalled request can be aborted without aborting the caller's.
    const own = new AbortController();
    const forward = () => own.abort(outer?.reason);
    outer?.addEventListener('abort', forward);
    try {
      return await withDeadline(opts.editorFetch(input, { ...init, signal: own.signal }), stallMs, {
        signal: outer,
        onStop: () => own.abort(),
      });
    } catch (err) {
      if (err instanceof Cancelled) throw abortError();
      if (err instanceof TimedOut) {
        if (!switched) {
          switched = true;
          opts.onSwitch?.();
        }
        return opts.directFetch(input, init);
      }
      throw err;
    } finally {
      outer?.removeEventListener('abort', forward);
    }
  };

  return {
    fetch: (input, init) => {
      const mode = opts.mode();
      if (mode === 'always' || (mode === 'auto' && switched)) return opts.directFetch(input, init);
      if (mode === 'never') return opts.editorFetch(input, init);
      return viaEditor(input, init);
    },
    get direct() {
      return switched;
    },
  };
}
