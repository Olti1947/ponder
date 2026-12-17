import * as vscode from 'vscode';
import { StatusBarState, statusBarView } from './statusBarView';

export class PonderStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem('ponder.status', vscode.StatusBarAlignment.Right, 100);
    this.item.name = 'Ponder';
    // Visible from the start, so Ponder stays reachable even if the first refresh fails.
    this.item.text = '🦉 Ponder';
    this.item.command = 'ponder.switchProvider';
    this.item.show();
  }

  render(state: StatusBarState): void {
    const view = statusBarView(state);
    this.item.text = view.text;
    this.item.command = view.command;
    const tooltip = new vscode.MarkdownString(view.tooltip);
    tooltip.isTrusted = {
      enabledCommands: ['ponder.askNow', 'ponder.showQuestion', 'ponder.dismissQuestion', 'ponder.toggle', 'ponder.switchProvider', 'ponder.setApiKey', 'ponder.showProgress', 'workbench.action.openSettings'],
    };
    this.item.tooltip = tooltip;
    this.item.backgroundColor = view.warning ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  }

  dispose(): void {
    this.item.dispose();
  }
}
