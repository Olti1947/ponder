// Entry point of the settings page inside VS Code's webview.

import { createRoot } from 'react-dom/client';
import type { FromSettings, ToSettings } from './protocol';
import { Settings } from './Settings';
import './settings.css';

interface VsCodeApi {
  postMessage(msg: FromSettings): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const root = createRoot(document.getElementById('root')!);
const send = (m: FromSettings) => vscode.postMessage(m);
/** A change that couldn't be saved starts the page afresh, so no slider or field keeps showing it. */
let fresh = 0;

window.addEventListener('message', (e: MessageEvent<ToSettings>) => {
  if (e.data?.type !== 'state') return;
  if (e.data.reset) fresh++;
  root.render(<Settings key={fresh} state={e.data.state} send={send} />);
});
send({ type: 'ready' });
