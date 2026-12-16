import * as vscode from 'vscode';
import { parseSelfLevel, SELF_LEVEL_LABEL, SELF_LEVELS, SelfLevel } from './learnerProfile';

const LEVEL_KEY = 'ponder.selfLevel';
/** Set once the first-run question was shown, answered or not, so Ponder asks only once. */
const ASKED_KEY = 'ponder.selfLevelAsked';

const DESCRIPTION: Readonly<Record<SelfLevel, string>> = {
  beginner: 'New to programming, or to this language',
  intermediate: 'Comfortable with the basics, still learning the deeper parts',
  advanced: 'Experienced: ask about the subtle parts',
};

/**
 * The level the learner says they are at (SPEC §8): asked once on first run, changed with
 * Ponder: Set your level. In `globalState`: this computer only, never synced.
 */
export class SelfLevelStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly state: vscode.Memento,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  get(): SelfLevel | undefined {
    return parseSelfLevel(this.state.get(LEVEL_KEY));
  }

  async set(level: SelfLevel | undefined): Promise<void> {
    await this.state.update(LEVEL_KEY, level);
    await this.state.update(ASKED_KEY, level === undefined ? undefined : true);
    this.log.info(level ? `level set: ${level}` : 'level cleared');
    this.changed.fire();
  }

  /**
   * First run: one notification that doesn't take focus. Ignoring it is fine: Ponder asks as
   * usual and doesn't ask again.
   */
  async askOnFirstRun(): Promise<void> {
    if (this.get() || this.state.get(ASKED_KEY) === true) return;
    await this.state.update(ASKED_KEY, true);
    const labels = SELF_LEVELS.map((l) => SELF_LEVEL_LABEL[l]);
    const choice = await vscode.window.showInformationMessage(
      'Ponder: to pitch questions at the right level, how much have you programmed? You can change it any time with "Ponder: Set your level".',
      ...labels,
    );
    const level = SELF_LEVELS.find((l) => SELF_LEVEL_LABEL[l] === choice);
    if (level) await this.set(level);
  }

  /** Ponder: Set your level. */
  async pick(): Promise<void> {
    const current = this.get();
    const items = [
      ...SELF_LEVELS.map((level) => ({
        label: SELF_LEVEL_LABEL[level],
        description: level === current ? '(current)' : '',
        detail: DESCRIPTION[level],
        level: level as SelfLevel | undefined,
      })),
      { label: 'Not set', description: current ? '' : '(current)', detail: 'Ponder goes by your answers only', level: undefined },
    ];
    const picked = await vscode.window.showQuickPick(items, { title: 'Ponder: your level', placeHolder: 'How much have you programmed?' });
    if (picked && picked.level !== current) await this.set(picked.level);
  }

  dispose(): void {
    this.changed.dispose();
  }
}
