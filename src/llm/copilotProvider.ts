import * as vscode from 'vscode';
import { Cancelled, STEP_TIMEOUT_MS, TimedOut, withDeadline } from './deadline';
import { CALL_TIMEOUT_MS, LLMProvider, ProviderFailure } from './provider';
import { ANALYSIS_CALL, CallSpec, evaluationCall, SUMMARY_CALL } from './requests';

/**
 * Copilot models that don't use up premium requests on Copilot Free, cheapest first. Used
 * when `ponder.models.copilot` isn't set; otherwise the first model Copilot offers.
 */
const PREFERRED_FAMILIES = ['gpt-5-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'];

/** What a Copilot call that never answered most likely waited for. */
const NO_ANSWER =
  "Copilot didn't answer in 30 s. If VS Code asked whether Ponder may use Copilot (a dialog, or a notification under the bell), allow it and try again";

/** GitHub Copilot through the VS Code Language Model API. It has no JSON mode, so the prompt asks for JSON. */
export class CopilotProvider implements LLMProvider {
  readonly id = 'copilot';

  private constructor(private readonly chat: vscode.LanguageModelChat) {}

  get model(): string {
    return this.chat.id;
  }

  /** Picks the model: the one in `ponder.models.copilot` (an ID or a family), else a cheap one. */
  static async create(configured: string): Promise<CopilotProvider> {
    let models: vscode.LanguageModelChat[];
    try {
      models = await withDeadline(Promise.resolve(vscode.lm.selectChatModels({ vendor: 'copilot' })), STEP_TIMEOUT_MS);
    } catch (err) {
      if (err instanceof TimedOut) throw new ProviderFailure('timeout', `Copilot didn't list its models within ${err.ms / 1000} s`);
      throw err;
    }
    if (models.length === 0) throw new ProviderFailure('auth', 'GitHub Copilot isn’t available. Sign in to Copilot.');
    if (configured) {
      const match = models.find((m) => m.id === configured || m.family === configured);
      if (!match) throw new ProviderFailure('model', `Copilot has no model "${configured}"`);
      return new CopilotProvider(match);
    }
    for (const family of PREFERRED_FAMILIES) {
      const match = models.find((m) => m.family === family);
      if (match) return new CopilotProvider(match);
    }
    return new CopilotProvider(models[0]);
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
    const cts = new vscode.CancellationTokenSource();
    // The API has no system role: the instructions go first in the user message.
    const messages = [vscode.LanguageModelChatMessage.User(`${spec.system}\n\n${spec.jsonInstructions}\n\n${prompt}`)];
    const request = async () => {
      const response = await this.chat.sendRequest(
        messages,
        { justification: 'Ponder asks you short questions about the code you write.' },
        cts.token,
      );
      let text = '';
      for await (const part of response.text) text += part;
      return text;
    };
    try {
      // Cancelling the token is only a request: a call waiting behind the consent prompt never
      // settles. The deadline ends it anyway, so "Ponder is thinking…" can't stay up for good.
      return await withDeadline(request(), CALL_TIMEOUT_MS, { signal, onStop: () => cts.cancel() });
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
