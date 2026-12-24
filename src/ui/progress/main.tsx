// Entry point of the progress tab inside VS Code's webview.

import { createRoot } from 'react-dom/client';
import { progressStats } from '../../tutor/progressStats';
import { Progress } from './Progress';
import { FromProgress, ToProgress } from './protocol';
import './progress.css';

interface VsCodeApi {
  postMessage(msg: FromProgress): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const root = createRoot(document.getElementById('root')!);
const send = (m: FromProgress) => vscode.postMessage(m);

root.render(<Progress stats={progressStats([])} patterns={[]} mascot="off" send={send} />);
window.addEventListener('message', (e: MessageEvent<ToProgress>) => {
  if (e.data?.type !== 'stats') return;
  root.render(<Progress stats={e.data.stats} declared={e.data.declared} patterns={e.data.patterns ?? []} summary={e.data.summary} mascot={e.data.mascot} send={send} />);
});
vscode.postMessage({ type: 'ready' });
