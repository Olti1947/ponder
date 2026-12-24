// Entry point of the side panel inside VS Code's webview.

import { createRoot } from 'react-dom/client';
import { Panel } from './Panel';
import { FromPanel, PanelState, ToPanel } from './protocol';
import './panel.css';

interface VsCodeApi {
  postMessage(msg: FromPanel): void;
  getState(): PanelState | undefined;
  setState(state: PanelState): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const root = createRoot(document.getElementById('root')!);
// Shown again at once when the view is hidden and shown, before the extension answers.
// No Pip until the extension has said whether to show it.
const EMPTY: PanelState = { mascot: 'off', status: { kind: 'ready' }, messages: [], hasQuestion: false, canAnswer: false, checking: false, hintsLeft: 0 };
// A state saved by an older version may lack newer fields: the defaults fill them in.
let state: PanelState = { ...EMPTY, ...vscode.getState() };

const render = () => root.render(<Panel state={state} now={Date.now()} send={(m) => vscode.postMessage(m)} />);

window.addEventListener('message', (e: MessageEvent<ToPanel>) => {
  if (e.data?.type !== 'state') return;
  state = e.data.state;
  vscode.setState(state);
  render();
});

render();
// The header's session time, once a minute.
setInterval(render, 60_000);
vscode.postMessage({ type: 'ready' });
