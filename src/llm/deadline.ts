// A hard end for any step of a model call. Pure: no `vscode` import.
// VS Code's cancellation is a request, not a guarantee: a Copilot call waiting behind the
// "may Ponder use Copilot?" consent prompt never settles, and "Ponder is thinking…" stayed up
// for good. `withDeadline` settles when time runs out whatever the work does.

/** The step didn't answer in time. */
export class TimedOut extends Error {
  constructor(readonly ms: number) {
    super(`no answer within ${Math.round(ms / 1000)} s`);
  }
}

/** The caller cancelled while the step was still running. */
export class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

/** How long a step before the model call may take: listing models, reading a key. */
export const STEP_TIMEOUT_MS = 10_000;

/**
 * `work`'s answer, or `TimedOut` after `ms`, or `Cancelled` when `signal` aborts, whichever
 * comes first. `onStop` runs when it gives up, to ask the work to stop (e.g. cancel a token).
 * A late answer or failure of `work` after that is dropped.
 */
export function withDeadline<T>(work: Promise<T>, ms: number, opts: { signal?: AbortSignal; onStop?: () => void } = {}): Promise<T> {
  const { signal, onStop } = opts;
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const stop = (err: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      onStop?.();
      reject(err);
    };
    const cancel = () => stop(new Cancelled());
    const timer = setTimeout(() => stop(new TimedOut(ms)), ms);
    if (signal?.aborted) {
      cancel();
    } else {
      signal?.addEventListener('abort', cancel);
    }
    work.then(
      (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        resolve(value);
      },
      (err: unknown) => {
        if (done) return; // after giving up: dropped, so it is never an unhandled rejection
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        reject(err);
      },
    );
  });
}
