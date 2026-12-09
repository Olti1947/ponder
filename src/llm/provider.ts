import { FailureKind } from './requests';
import { ProviderId } from './vendors';

/** One model call. Returns the raw reply text; `parseAnalysis` validates it, for every provider alike. */
export interface LLMProvider {
  readonly id: ProviderId;
  /** The model ID used, for the log. */
  readonly model: string;
  analyze(prompt: string, signal: AbortSignal): Promise<string>;
}

/** A failed call, classified so Ponder can say what to fix. */
export class ProviderFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
  ) {
    super(message);
  }
}

/** Every call gives up after this long. */
export const CALL_TIMEOUT_MS = 30_000;
