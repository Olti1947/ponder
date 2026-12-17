import { FailureKind } from './requests';
import { ProviderId } from './vendors';

/**
 * One model call. Returns the raw reply text; `parseAnalysis` and `parseEvaluation` validate
 * it, for every provider alike.
 */
export interface LLMProvider {
  readonly id: ProviderId;
  /** The model ID used, for the log. */
  readonly model: string;
  /** Should Ponder ask about this code, and what? */
  analyze(prompt: string, signal: AbortSignal): Promise<string>;
  /** How good is the learner's answer? `allowFullSolutions`: the last feedback may show the fix. */
  evaluate(prompt: string, signal: AbortSignal, allowFullSolutions: boolean): Promise<string>;
  /** The progress numbers in a few sentences, only when the learner asks (`parseSummary` checks it). */
  summarize(prompt: string, signal: AbortSignal): Promise<string>;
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
