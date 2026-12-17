import * as vscode from 'vscode';
import { CALL_TIMEOUT_MS, LLMProvider, ProviderFailure } from './provider';
import { ANALYSIS_CALL, CallSpec, evaluationCall, SUMMARY_CALL } from './requests';

/**
 * Copilot models that don't use up premium requests on Copilot Free, cheapest first. Used
 * when `ponder.models.copilot` isn't set; otherwise the first model Copilot offers.
 */
const PREFERRED_FAMILIES = ['gpt-5-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'];

/** GitHub Copilot through the VS Code Language Model API. It has no JSON mode, so the prompt asks for JSON. */
export class CopilotProvider implements LLMProvider {
  readonly id = 'copilot';

  private constructor(private readonly chat: vscode.LanguageModelChat) {}

  get model(): string {
    return this.chat.id;
  }

  /** Picks the model: the one in `ponder.models.copilot` (an ID or a family), else a cheap one. */
  static async create(configured: string): Promise<CopilotProvider> {
    const models = await vscode.lm.selectChatModels({ vendor: 'copilot' });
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
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]);
    const cancel = () => cts.cancel();
    timeout.addEventListener('abort', cancel);
    try {
      // The API has no system role: the instructions go first in the user message.
      const messages = [vscode.LanguageModelChatMessage.User(`${spec.system}\n\n${spec.jsonInstructions}\n\n${prompt}`)];
      const response = await this.chat.sendRequest(
        messages,
        { justification: 'Ponder asks you short questions about the code you write.' },
        cts.token,
      );
      let text = '';
      for await (const part of response.text) text += part;
      if (timeout.aborted) throw new ProviderFailure('timeout', 'Copilot took too long to answer');
      return text;
    } catch (err) {
      if (signal.aborted) throw new ProviderFailure('cancelled', 'the call was cancelled');
      throw failure(err, timeout.aborted);
    } finally {
      timeout.removeEventListener('abort', cancel);
      cts.dispose();
    }
  }
}

function failure(err: unknown, timedOut: boolean): ProviderFailure {
  if (err instanceof ProviderFailure) return err;
  if (timedOut || err instanceof vscode.CancellationError) return new ProviderFailure('timeout', 'Copilot took too long to answer');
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
