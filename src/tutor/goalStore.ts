import * as vscode from 'vscode';
import { MAX_GOAL_CHARS, normalizeGoal } from './sessionGoal';

const KEY = 'ponder.sessionGoal';

/**
 * The learner's goal (SPEC §6, §9), in the workspace's state: per project, kept until they change
 * or clear it, on this computer only. Never in a result record, and never in the log.
 */
export class GoalStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly state: vscode.Memento,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  get(): string | undefined {
    return normalizeGoal(this.state.get(KEY));
  }

  /** Sets it; empty or blank clears it. */
  async set(raw: string | undefined): Promise<void> {
    const goal = normalizeGoal(raw);
    if (goal === this.get()) return;
    await this.state.update(KEY, goal);
    // Its length only: the goal is their own words.
    this.log.info(goal ? `session goal set (${goal.length} characters)` : 'session goal cleared');
    this.changed.fire();
  }

  /** Ponder: Set session goal. */
  async prompt(): Promise<void> {
    const current = this.get();
    const value = await vscode.window.showInputBox({
      title: 'Ponder: session goal',
      prompt: 'What are you working on? Ponder will prefer questions about it when your code gives a chance. Leave it empty to clear it.',
      placeHolder: "e.g. I'm learning recursion",
      value: current ?? '',
      validateInput: (v) => (v.trim().length > MAX_GOAL_CHARS ? `Keep it under ${MAX_GOAL_CHARS} characters.` : undefined),
    });
    if (value !== undefined) await this.set(value);
  }

  dispose(): void {
    this.changed.dispose();
  }
}
