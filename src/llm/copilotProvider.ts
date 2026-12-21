import * as vscode from 'vscode';
import { modelList, pickModel } from './copilotModels';
import { COPILOT_CALL_TIMEOUT_MS, COPILOT_LIST_TIMEOUT_MS, NO_ANSWER, retryOnSelfAbort } from './copilotRetry';
import { Cancelled, TimedOut, withDeadline } from './deadline';
import { LLMProvider, ProviderFailure } from './provider';
import { ANALYSIS_CALL, CallSpec, evaluationCall, SUMMARY_CALL } from './requests';

/** GitHub Copilot through the VS Code Language Model API. It has no JSON mode, so the prompt asks for JSON. */
export class CopilotProvider implements LLMProvider {
  readonly id = 'copilot';

  private constructor(
    private readonly chat: vscode.LanguageModelChat,
    /** The models Copilot offers extensions, for the log: "gpt-5-mini, claude-haiku-4.5". */
    readonly offered: string,
    /** For the log: Copilot aborted a call on its own, and Ponder tries once more. */
    private readonly onRetry: (message: string) => void,
  ) {}

  get model(): string {
    return this.chat.id;
  }

  /** Picks the model: the one in `ponder.models.copilot` (an ID or a family), else a cheap one. */
  static async create(configured: string, onRetry: (message: string) => void = () => {}): Promise<CopilotProvider> {
    let models: vscode.LanguageModelChat[];
    try {
      models = await withDeadline(Promise.resolve(vscode.lm.selectChatModels({ vendor: 'copilot' })), COPILOT_LIST_TIMEOUT_MS);
    } catch (err) {
      if (err instanceof TimedOut) throw new ProviderFailure('timeout', `Copilot didn't list its models within ${err.ms / 1000} s`);
      throw err;
    }
    const picked = pickModel(models, configured);
    if ('error' in picked) throw new ProviderFailure(models.length === 0 ? 'auth' : 'model', picked.error);
    return new CopilotProvider(picked.model, modelList(models), onRetry);
  }

  analyze(prompt: string, signal: AbortSignal): Promise<string> {
    return this.call(ANALYSIS_CALL, prompt, signal);
  }

  evaluate(prompt: string, signal: AbortSignal, allowFullSolutions: boolean): Promise<string> {
    return this.call(evaluationCall(allowFullSolutions), prompt, signal);
  }

  summarize(prompt: string, signal: AbortSignal): Promise<string> {
    return this.call(SUMMARY_CALL, prompt, signal);
  }

  private async call(spec: CallSpec, prompt: string, signal: AbortSignal): Promise<string> {
    // The API has no system role: the instructions go first in the user message.
    const messages = [vscode.LanguageModelChatMessage.User(`${spec.system}\n\n${spec.jsonInstructions}\n\n${prompt}`)];
    // One token per attempt: the retry must not start already cancelled. `stopped` is Ponder's
    // own stop (the learner, or the deadline), so an abort after it is never retried.
    let cts = new vscode.CancellationTokenSource();
    let stopped = false;
    const stop = () => {
      stopped = true;
      cts.cancel();
    };
    const attempt = async (n: 1 | 2) => {
      if (n === 2) {
        cts.dispose();
        cts = new vscode.CancellationTokenSource();
      }
      const response = await this.chat.sendRequest(
        messages,
        { justification: 'Ponder asks you short questions about the code you write.' },
        cts.token,
      );
      let text = '';
      for await (const part of response.text) text += part;
      return text;
    };
    const retrying = retryOnSelfAbort(attempt, {
      cancelled: () => stopped || signal.aborted,
      onRetry: (err) => this.onRetry(`Copilot aborted the ${this.chat.id} call on its own (${err instanceof Error ? err.message : String(err)}); trying once more`),
    });
    try {
      // Cancelling the token is only a request: a call waiting behind the consent prompt never
      // settles. The deadline ends it anyway, so "Ponder is thinking…" can't stay up for good.
      return await withDeadline(retrying, COPILOT_CALL_TIMEOUT_MS, { signal, onStop: stop });
    } catch (err) {
      if (err instanceof Cancelled || signal.aborted) throw new ProviderFailure('cancelled', 'the call was cancelled');
      if (err instanceof TimedOut) throw new ProviderFailure('timeout', NO_ANSWER);
      throw failure(err);
    } finally {
      cts.dispose();
    }
  }
}

function failure(err: unknown): ProviderFailure {
  if (err instanceof ProviderFailure) return err;
  if (err instanceof vscode.CancellationError) return new ProviderFailure('timeout', NO_ANSWER);
  if (err instanceof vscode.LanguageModelError) {
    if (err.code === vscode.LanguageModelError.NoPermissions.name) {
      return new ProviderFailure('auth', 'Ponder isn’t allowed to use Copilot. Allow it when VS Code asks, or in the Copilot settings.');
    }
    if (err.code === vscode.LanguageModelError.NotFound.name) return new ProviderFailure('model', 'that Copilot model is no longer available');
    if (err.code === vscode.LanguageModelError.Blocked.name) {
      return new ProviderFailure('quota', 'Copilot blocked the request; the monthly limit may be used up');
    }
    return new ProviderFailure('other', `Copilot error: ${err.message}`);
  }
  return new ProviderFailure('other', String(err));
}
