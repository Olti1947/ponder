// Copilot's slow start: its limits, its timeout message, and one retry. Pure: no `vscode` import.
//
// Seen in a few runs on VS Code 1.151 with Copilot Chat 0.79, without a debugger, soon after the
// window opened: `selectChatModels` took 18 and 29 s and returned only some models, a call took
// 28 s, and Copilot aborted a call itself ("This operation was aborted") though nobody cancelled
// it. Other runs took 1–5 s. So Copilot gets longer limits than the HTTP providers, and one retry
// when it aborts a call on its own.
//
// Not the same thing: calls that never end when debugging Ponder with F5. That is a VS Code 1.151
// bug; see the note in .vscode/launch.json.

/** A Copilot call gives up after this long, retry included (HTTP providers: `CALL_TIMEOUT_MS`). */
export const COPILOT_CALL_TIMEOUT_MS = 60_000;

/** Listing Copilot's models gives up after this long (other steps: `STEP_TIMEOUT_MS`). */
export const COPILOT_LIST_TIMEOUT_MS = 35_000;

/** The pause before the one retry. */
export const RETRY_DELAY_MS = 2_000;

/** Said when a Copilot call doesn't answer within `COPILOT_CALL_TIMEOUT_MS`; the notification adds the last full stop. */
export const NO_ANSWER =
  `Copilot didn't answer in ${COPILOT_CALL_TIMEOUT_MS / 1000} s. If VS Code asked whether Ponder may use Copilot, allow it. ` +
  'Otherwise try again: Copilot can be slow just after VS Code starts';

/**
 * An abort Copilot raised itself: a DOMException-style AbortError (code 20) or an "aborted"
 * message. Only call this when Ponder didn't cancel: then the abort can't be Ponder's.
 */
export function isSelfAbort(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  return err.name === 'AbortError' || code === 20 || code === 'ABORT_ERR' || /\baborted\b/i.test(err.message);
}

export interface RetryOptions {
  /** True when the caller cancelled: then nothing is retried. */
  cancelled: () => boolean;
  /** Called once, before the retry, with the error that caused it. */
  onRetry?: (err: unknown) => void;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `attempt(1)`, and once more as `attempt(2)` if Copilot aborted it on its own. */
export async function retryOnSelfAbort<T>(attempt: (n: 1 | 2) => Promise<T>, opts: RetryOptions): Promise<T> {
  try {
    return await attempt(1);
  } catch (err) {
    if (opts.cancelled() || !isSelfAbort(err)) throw err;
    opts.onRetry?.(err);
    await (opts.sleep ?? wait)(opts.delayMs ?? RETRY_DELAY_MS);
    if (opts.cancelled()) throw err;
    return attempt(2);
  }
}
