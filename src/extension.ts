import * as vscode from 'vscode';
import { readSettings, SECTION, syncFrequency, toggleEnabled, updateSetting } from './config';
import { AnthropicProvider } from './llm/anthropicProvider';
import { isCopilotAvailable } from './llm/copilot';
import { CopilotProvider } from './llm/copilotProvider';
import { OpenAICompatibleProvider } from './llm/openaiCompatibleProvider';
import { TimedOut } from './llm/deadline';
import { ProviderFailure } from './llm/provider';
import { jsonModeOf } from './llm/requests';
import { providerChoices } from './llm/providerChoices';
import {
  ActiveProvider,
  NO_COPILOT_REASON,
  noKeyReason,
  ProviderAvailability,
  resolveProvider,
  unavailableReason,
} from './llm/providerResolver';
import { ApiKeyStore } from './llm/secrets';
import { KeyVendor, PROVIDERS } from './llm/vendors';
import { pickProvider } from './ui/providerPicker';
import { modelFor, TIMING_KEYS, withMuted } from './settings';
import { allowedCategories, CATEGORIES, Category, CATEGORY_TOPIC } from './tutor/categories';
import { Conversation } from './tutor/conversation';
import { Problem, ProviderLookup, QuestionEngine } from './tutor/questionEngine';
import { ResultStore } from './tutor/resultStore';
import { learnerSummary } from './tutor/learnerProfile';
import { GoalStore } from './tutor/goalStore';
import { RatingStore } from './tutor/ratingStore';
import { dueConcepts } from './tutor/repetition';
import { SelfLevelStore } from './tutor/selfLevelStore';
import { PANEL_LOCATIONS, PanelView } from './ui/panelView';
import { ProgressView } from './ui/progressView';
import { SettingsView } from './ui/settingsView';
import { QuestionPresenter } from './ui/questionPresenter';
import { PonderStatusBar } from './ui/statusBar';
import { escapeMarkdown } from './ui/statusBarView';
import { AskNowOutcome, ChangeTracker } from './watcher/changeTracker';
import { MAX_LINES } from './watcher/triggerPolicy';

const BASE_URL_SETTING = 'ponder.openaiCompatible.baseUrl';

/** Returns true if the user chose to open the setting. */
async function offerBaseUrlSetting(message: string): Promise<boolean> {
  if (!(await vscode.window.showInformationMessage(`Ponder: ${message}`, 'Open Settings'))) return false;
  void vscode.commands.executeCommand('workbench.action.openSettings', BASE_URL_SETTING);
  return true;
}

/** The status bar's reason is Markdown-escaped for its trusted tooltip; the panel shows plain text. */
function panelReason(reason: string): string {
  return reason.replace(/\\([\\`*_{}[\]()<>#+\-.!|~])/g, '$1');
}

export function activate(context: vscode.ExtensionContext): void {
  const apiKeys = new ApiKeyStore(context.secrets);
  const statusBar = new PonderStatusBar();
  const log = vscode.window.createOutputChannel('Ponder', { log: true });

  /**
   * What is set up. `checkCopilot: false` skips asking VS Code for Copilot's models, which can
   * wait on Copilot's own sign-in: a question for Anthropic shouldn't wait on Copilot.
   */
  const availability = async (compatibleBaseUrl: string, checkCopilot = true): Promise<ProviderAvailability> => {
    const [copilotAvailable, keys] = await Promise.all([
      checkCopilot ? isCopilotAvailable() : Promise.resolve(false),
      // A failing keychain (e.g. no keyring on Linux) must not take Copilot down with it.
      apiKeys.storedVendors().catch((err: unknown) => {
        console.error('[Ponder] Could not read SecretStorage:', err);
        return undefined;
      }),
    ]);
    return {
      copilotAvailable,
      storedKeys: keys ?? new Set<KeyVendor>(),
      hasCompatibleBaseUrl: compatibleBaseUrl !== '',
      keychainUnavailable: keys === undefined,
    };
  };

  // A key rejected, a quota used up or a model unknown: shown in the status bar until fixed.
  let problem: Problem;
  let notified = '';
  // Created below; the status bar asks it whether a question is waiting, the panel shows the status.
  let presenter: QuestionPresenter | undefined;
  let panelView: PanelView | undefined;

  // Re-reads everything each time; cheap, and avoids stale state between sources.
  // A sequence number drops results from slower, older refreshes. Never rejects.
  let seq = 0;
  const refresh = async (): Promise<ActiveProvider> => {
    const mine = ++seq;
    const settings = readSettings();
    let provider: ActiveProvider;
    try {
      provider = resolveProvider(settings.provider, await availability(settings.compatibleBaseUrl));
      if (provider.kind === 'ready' && problem?.provider === provider.id) {
        provider = { kind: 'none', reason: `${PROVIDERS[provider.id].label}: ${escapeMarkdown(problem.message)}.` };
      }
    } catch (err) {
      console.error('[Ponder] Refresh failed:', err);
      provider = { kind: 'none', reason: `Ponder hit an unexpected error: ${escapeMarkdown(String(err))}` };
    }
    if (mine === seq) {
      // The panel's empty state gives advice that fits: on, off, or needing a model.
      panelView?.setStatus(
        !settings.enabled ? { kind: 'off' } : provider.kind === 'none' ? { kind: 'setup', reason: panelReason(provider.reason) } : { kind: 'ready' },
      );
      statusBar.render({
        enabled: settings.enabled,
        frequency: settings.frequency,
        questionWaiting: presenter?.waiting ?? false,
        provider,
        models: settings.models,
        compatibleBaseUrl: settings.compatibleBaseUrl,
      });
    }
    return provider;
  };

  /** The provider to call now, built from the settings and the stored key. */
  const lookupProvider = async (): Promise<ProviderLookup> => {
    const settings = readSettings();
    // Only auto and copilot can end up on Copilot.
    const checkCopilot = settings.provider === 'auto' || settings.provider === 'copilot';
    const active = resolveProvider(settings.provider, await availability(settings.compatibleBaseUrl, checkCopilot));
    if (active.kind === 'none') return { reason: active.reason };
    const id = active.id;
    const configured = modelFor(settings.models, id);
    try {
      if (id === 'copilot') {
        const provider = await CopilotProvider.create(configured, (message) => log.warn(message));
        log.debug(`Copilot offers extensions: ${provider.offered}`);
        return { provider };
      }
      const key = await apiKeys.get(id);
      if (!key && id !== 'openaiCompatible') return { reason: noKeyReason(id) };
      const model = configured || PROVIDERS[id].defaultModel;
      if (!model) return { reason: 'Set the model your server runs in ponder.models, e.g. { "openaiCompatible": "llama3.2" }.' };
      if (id === 'anthropic') return { provider: new AnthropicProvider(key!, model) };
      const baseUrl = id === 'openaiCompatible' ? settings.compatibleBaseUrl : PROVIDERS[id].baseUrl!;
      return { provider: new OpenAICompatibleProvider(id, baseUrl, model, jsonModeOf(id), key) };
    } catch (err) {
      if (err instanceof ProviderFailure) {
        onProblem({ provider: id, kind: err.kind, message: err.message });
        return { reason: err.message };
      }
      if (err instanceof TimedOut) return { reason: `the OS keychain didn't answer within ${err.ms / 1000} s, so Ponder can't read your ${PROVIDERS[id].label} key` };
      // E.g. the OS keychain can't be read (no keyring on Linux): say so instead of failing.
      return { reason: `couldn't prepare ${PROVIDERS[id].label}: ${String(err)}` };
    }
  };

  const onProblem = (p: Problem): void => {
    if (p?.provider === problem?.provider && p?.kind === problem?.kind) return;
    problem = p;
    void refresh();
    if (!p) {
      notified = '';
      return;
    }
    // One notification per problem; the status bar keeps showing it until it is fixed.
    const id = `${p.provider}:${p.kind}`;
    if (id === notified) return;
    notified = id;
    const fix =
      p.kind === 'auth' && p.provider !== 'copilot'
        ? 'Set API key'
        : p.kind === 'model' || p.kind === 'endpoint'
          ? 'Open Settings'
          : p.kind === 'other' || p.kind === 'timeout'
            ? 'Show log'
            : 'Switch provider';
    void vscode.window.showWarningMessage(`Ponder: ${p.message}.`, fix).then((choice) => {
      if (choice === 'Set API key') void vscode.commands.executeCommand('ponder.setApiKey');
      else if (choice === 'Open Settings') {
        // The provider is in use, so the page shows its model (and endpoint).
        void vscode.commands.executeCommand('ponder.openSettings');
      }
      else if (choice === 'Switch provider') void vscode.commands.executeCommand('ponder.switchProvider');
      else if (choice === 'Show log') log.show(true);
    });
  };

  const results = new ResultStore(context.globalState, log);
  const goals = new GoalStore(context.workspaceState, log);
  const ratings = new RatingStore(context.globalState, log);
  const selfLevel = new SelfLevelStore(context.globalState, log);
  // Questions fit the learner: their level and weak and solid topics, as labels (SPEC §6).
  const learner = () => learnerSummary(results.all(), selfLevel.get(), new Date());
  const engine = new QuestionEngine(
    log,
    lookupProvider,
    onProblem,
    learner,
    () => goals.get(),
    () => dueConcepts(results.all(), new Date()),
  );
  const tracker = new ChangeTracker(log, engine);
  // Created right after the presenter; a dismissal reaches it before the question clears.
  let conversation: Conversation | undefined;
  presenter = new QuestionPresenter(log, engine.onDidAsk, tracker.onDidOffer, () => {
    tracker.recordDismissal();
    conversation?.dismissed();
  });
  const shown = presenter;
  conversation = new Conversation(log, shown, engine, results, ratings, (why) => tracker.recordEngagement(why));
  const talk = conversation;
  tracker.isAnswering = () => talk.answering;
  // Automatic questions wait while the learner answers; once they're done, pending changes count again.
  let wasAnswering = false;
  context.subscriptions.push(
    talk.onDidChange(() => {
      const now = talk.answering;
      if (wasAnswering && !now) tracker.answeringEnded();
      wasAnswering = now;
    }),
  );
  const panel = new PanelView(context.extensionUri, shown, conversation, () => tracker.recordEngagement('opened the question in code'), goals, engine.onDidChangeThinking);
  panelView = panel;
  const progress = new ProgressView(context.extensionUri, results, selfLevel, engine);
  const settingsPage = new SettingsView(context.extensionUri, log, { apiKeys, goals, selfLevel, results, learner, availability });
  void refresh();
  // Once, on first run: how much they have programmed (non-modal; ignoring it is fine).
  if (readSettings().enabled) void selfLevel.askOnFirstRun();

  /** Tells the learner what happened after they asked for a question (Ask now, or an offer). */
  const reportOutcome = async (outcome: AskNowOutcome, another = false): Promise<void> => {
    // A question shows itself in the editor: no message needed. A failure that raised a problem
    // (e.g. Copilot waiting for consent) already has its own notification, which says what to do.
    if (outcome === 'asked' || (outcome === 'failed' && problem)) return;
    const messages: Record<Exclude<AskNowOutcome, 'asked'>, string> = {
      off: 'Ponder is off. Turn it on from the status bar to get questions.',
      declined: another
        ? 'Ponder has nothing new to ask about this file right now. Write some more code, or select other lines and ask.'
        : 'Nothing worth asking about here right now.',
      stale: 'The code changed while Ponder was thinking. Try again.',
      failed: "Ponder couldn't get a question. The log says why.",
      busy: 'Ponder is already preparing a question. Try again in a moment.',
      excluded: 'Ponder never looks at this file: it matches ponder.excludeGlobs, a built-in exclusion, or .gitignore.',
      'too-long': `This file is too long for Ponder (over ${MAX_LINES.toLocaleString()} lines).`,
      'git-retry': "Git isn't ready to say whether it ignores this file. Try again in a moment.",
      'cannot-check': "Ponder can't check .gitignore for a file on another machine, so it doesn't send it.",
      'not-watched': "Ponder doesn't look at this kind of editor.",
    };
    if (outcome === 'declined' && allowedCategories(readSettings().mutedCategories).length === 0) {
      const open = await vscode.window.showInformationMessage('Ponder: every question type is muted, so there is nothing to ask.', 'Open Settings');
      if (open) void vscode.commands.executeCommand('ponder.openSettings');
      return;
    }
    const choice = await vscode.window.showInformationMessage(`Ponder: ${messages[outcome]}`, 'Show log');
    if (choice) log.show(true);
  };

  context.subscriptions.push(
    statusBar,
    log,
    tracker,
    engine,
    shown,
    conversation,
    panel,
    ...PANEL_LOCATIONS.flatMap((where) => [
      vscode.commands.registerCommand(`ponder.panel.minimize.${where}`, () => panel.minimize(where)),
      vscode.commands.registerCommand(`ponder.panel.close.${where}`, () => panel.close(where)),
    ]),
    // "Ask me another" in the panel: something other than the last question in this file.
    vscode.commands.registerCommand('ponder.askAnother', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !readSettings().enabled) return;
      const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: '$(sync~spin) Ponder is thinking…' },
        () => tracker.askNow(editor, true),
      );
      if (outcome === 'asked') await panel.show();
      await reportOutcome(outcome, true);
    }),
    results,
    selfLevel,
    progress,
    vscode.commands.registerCommand('ponder.showProgress', () => progress.show()),
    settingsPage,
    vscode.commands.registerCommand('ponder.openSettings', () => settingsPage.show()),
    vscode.commands.registerCommand('ponder.summarizeSession', () => panel.showSummary()),
    goals,
    vscode.commands.registerCommand('ponder.setSessionGoal', () => goals.prompt()),
    vscode.commands.registerCommand('ponder.setLevel', () => selfLevel.pick()),
    vscode.commands.registerCommand('ponder.resetProfile', async () => {
      // The profile: the results, the ratings and the level the learner gave.
      const n = results.all().length;
      const rated = ratings.all().length;
      const level = selfLevel.get();
      if (n === 0 && rated === 0 && !level) {
        vscode.window.showInformationMessage('Ponder: there is no profile to delete.');
        return;
      }
      const parts = [
        n > 0 ? (n === 1 ? 'your result' : `your ${n} results`) : '',
        rated > 0 ? (rated === 1 ? 'your rating' : `your ${rated} ratings`) : '',
        level ? 'the level you gave' : '',
      ].filter(Boolean);
      const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
      const choice = await vscode.window.showWarningMessage(
        `Delete ${what}?`,
        { modal: true, detail: 'Ponder keeps only how each question went (concept, result, hints), your 👍 / 👎 ratings and your level, on this computer. This can’t be undone.' },
        'Delete',
      );
      if (choice !== 'Delete') return;
      await results.reset();
      await ratings.reset();
      conversation.forgetSession();
      await selfLevel.set(undefined);
      vscode.window.showInformationMessage('Ponder: your profile is deleted.');
    }),
    shown.onDidChangeWaiting(() => void refresh()),
    vscode.commands.registerCommand('ponder.showQuestion', async () => {
      if (shown.waiting) tracker.recordEngagement('opened a question');
      // Opens the panel beside the code and brings the question's lines into view.
      await panel.show();
      await shown.revealCode();
    }),
    vscode.commands.registerCommand('ponder.dismissQuestion', () => shown.dismiss()),
    // "Stop asking about …": mutes the waiting question's type and removes the question. Unlike
    // Dismiss, it doesn't count toward the back-off: the learner said what they don't want.
    // With no argument: the waiting question's type (panel, hover). With a category: from a
    // "You usually skip … questions" pattern in the progress tab.
    vscode.commands.registerCommand('ponder.muteCategory', async (arg?: unknown) => {
      const given = CATEGORIES.includes(arg as Category) ? (arg as Category) : undefined;
      const category = given ?? shown.current?.question.category;
      if (!category) return;
      if (shown.current?.question.category === category) {
        talk.dismissed();
        shown.clear(`the learner muted ${category} questions`);
      }
      const muted = withMuted(readSettings().mutedCategories, category);
      try {
        if (muted) await updateSetting('mutedCategories', muted);
      } catch (err) {
        log.error(`Ponder: could not mute ${category}: ${String(err)}`);
        return;
      }
      // Not modal and takes no focus; Undo puts the type back.
      const choice = await vscode.window.showInformationMessage(
        `Ponder won't ask about ${CATEGORY_TOPIC[category]} any more.`,
        'Undo',
        'Open Settings',
      );
      if (choice === 'Undo') {
        await updateSetting('mutedCategories', readSettings().mutedCategories.filter((c) => c !== category));
      } else if (choice === 'Open Settings') {
        void vscode.commands.executeCommand('ponder.openSettings');
      }
    }),
    vscode.commands.registerCommand('ponder.acceptOffer', async () => {
      const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: '$(sync~spin) Ponder is thinking…' },
        () => tracker.acceptOffer(),
      );
      // The learner accepted the offer: open the panel with the question beside the code.
      if (outcome === 'asked') await panel.show();
      await reportOutcome(outcome);
    }),
    vscode.commands.registerCommand('ponder.showLog', () => log.show(true)),
    vscode.commands.registerCommand('ponder.askNow', async () => {
      // Off means off: nothing is sent, even on request. The command stays in the palette so
      // the learner can find it, and turning Ponder on is one click away.
      if (!readSettings().enabled) {
        const choice = await vscode.window.showInformationMessage('Ponder is off.', 'Turn on and ask');
        if (!choice) return;
        await toggleEnabled();
        await refresh();
      }
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showInformationMessage('Ponder: open a file, or select some code, to ask about.');
        return;
      }
      const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: '$(sync~spin) Ponder is thinking…' },
        () => tracker.askNow(editor),
      );
      // The learner asked: open the panel with the question beside the code (focus stays in the editor).
      if (outcome === 'asked') await panel.show();
      await reportOutcome(outcome);
    }),
    vscode.commands.registerCommand('ponder.toggle', async () => {
      await toggleEnabled();
      await refresh();
    }),

    vscode.commands.registerCommand('ponder.switchProvider', async () => {
      const settings = readSettings();
      const a = await availability(settings.compatibleBaseUrl);
      const choice = await pickProvider(providerChoices(settings.provider, a));
      if (!choice) return;

      // Finish the setup the chosen provider still needs. Switch only once that setup
      // goes ahead, so cancelling leaves the working provider in place.
      let proceed = true;
      if (choice !== 'auto' && unavailableReason(choice, a)) {
        if (choice === 'copilot') {
          vscode.window.showWarningMessage(`Ponder: ${NO_COPILOT_REASON}`);
        } else if (choice === 'openaiCompatible') {
          proceed = await offerBaseUrlSetting('Set the endpoint URL for your OpenAI-compatible server.');
        } else {
          proceed = (await apiKeys.promptAndStore(choice)) !== undefined;
        }
      }
      if (proceed) await updateSetting('provider', choice);
    }),

    vscode.commands.registerCommand('ponder.setApiKey', async () => {
      const vendor = await apiKeys.promptAndStore();
      if (!vendor) return;
      const label = PROVIDERS[vendor].label;
      const active = await refresh();

      if (vendor === 'openaiCompatible' && !readSettings().compatibleBaseUrl) {
        await offerBaseUrlSetting('Key saved. Now set the endpoint URL (ponder.openaiCompatible.baseUrl).');
        return;
      }
      if (active.kind === 'ready' && active.id === vendor) {
        vscode.window.showInformationMessage(`Ponder: ${label} key saved. Ponder is now using ${label}.`);
        return;
      }
      const using = active.kind === 'ready' ? PROVIDERS[active.id].label : 'no model';
      const choice = await vscode.window.showInformationMessage(
        `Ponder: ${label} key saved. Ponder is currently using ${using}.`,
        `Use ${label}`,
      );
      if (choice) await updateSetting('provider', vendor);
    }),

    vscode.commands.registerCommand('ponder.clearApiKey', async () => {
      const vendor = await apiKeys.promptAndClear();
      if (vendor) vscode.window.showInformationMessage(`Ponder: ${PROVIDERS[vendor].label} key removed.`);
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(SECTION)) return;
      // Off means off: nothing waits in the editor either.
      if (e.affectsConfiguration(`${SECTION}.enabled`) && !readSettings().enabled) shown.clear('Ponder was turned off');
      // A different provider or model may fix the problem: the next call will tell.
      if (['provider', 'models', 'openaiCompatible.baseUrl'].some((k) => e.affectsConfiguration(`${SECTION}.${k}`))) {
        problem = undefined;
        notified = '';
      }
      const changed = {
        frequency: e.affectsConfiguration(`${SECTION}.frequency`),
        timing: TIMING_KEYS.some((k) => e.affectsConfiguration(`${SECTION}.${k}`)),
      };
      if (changed.frequency || changed.timing) {
        syncFrequency(changed).catch((err: unknown) => log.error(`Ponder: could not update the timing settings: ${String(err)}`));
      }
      void refresh();
    }),
    apiKeys.onDidChange(() => {
      // A new key may be wrong too: warn again if it is.
      problem = undefined;
      notified = '';
      void refresh();
    }),
    vscode.lm.onDidChangeChatModels(() => void refresh()),
  );

  void apiKeys
    .migrate()
    .catch((err: unknown) => console.error('[Ponder] Key migration failed:', err))
    .finally(() => void refresh());
}

export function deactivate(): void {}
