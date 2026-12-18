import * as vscode from 'vscode';

/** The part of the built-in git extension's API Ponder uses. */
interface GitApi {
  readonly state: 'uninitialized' | 'initialized';
  onDidChangeState(listener: (state: 'uninitialized' | 'initialized') => void): vscode.Disposable;
  getRepository(uri: vscode.Uri): { checkIgnore(paths: string[]): Promise<Set<string>> } | null;
}

/**
 * Whether git ignores a file (SPEC §6: never send gitignored files).
 * - `ignored` / `not-ignored`: git answered, or there is no git or no repository to ask.
 * - `retry`: git isn't ready or didn't answer in time. Don't send this time; ask again later.
 * - `cannot-check`: a file Ponder can't ask git about (on a remote machine). Never send it.
 */
export type GitIgnoreStatus = 'ignored' | 'not-ignored' | 'retry' | 'cannot-check';

const TIMEOUT_MS = 1_500;

export async function gitIgnoreStatus(uri: vscode.Uri): Promise<GitIgnoreStatus> {
  if (uri.scheme === 'untitled') return 'not-ignored'; // not on disk yet, so git has no say
  // Ponder normally runs next to the files, where remote files are `file:` too. If it runs on
  // the local side of a remote window, it can't ask that machine's git.
  if (uri.scheme !== 'file') return 'cannot-check';

  // Without git there is no .gitignore to respect: excludeGlobs and the built-in exclusions apply.
  if (vscode.workspace.getConfiguration('git', uri).get<boolean>('enabled') === false) return 'not-ignored';
  const ext = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
  if (!ext) return 'not-ignored';

  try {
    const exports = ext.isActive ? ext.exports : await withTimeout(Promise.resolve(ext.activate()));
    if (!exports) return 'retry'; // git didn't start in time: don't send, ask again next time
    const api = exports.getAPI(1);
    // Until git has looked for repositories, "no repository" can't be trusted.
    if (api.state !== 'initialized' && !(await initialized(api))) return 'retry';
    const repo = api.getRepository(uri);
    if (!repo) return 'not-ignored';
    const ignored = await withTimeout(repo.checkIgnore([uri.fsPath]));
    if (ignored === undefined) return 'retry';
    // One path was asked about, so any answer is that file. Comparing paths would miss it when
    // git spells it differently (drive-letter case on Windows).
    return ignored.size > 0 ? 'ignored' : 'not-ignored';
  } catch {
    return 'retry';
  }
}

/** Waits a little for git to finish opening repositories. */
function initialized(api: GitApi): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      sub.dispose();
      resolve(false);
    }, TIMEOUT_MS);
    const sub = api.onDidChangeState((state) => {
      if (state !== 'initialized') return;
      clearTimeout(timer);
      sub.dispose();
      resolve(true);
    });
  });
}

async function withTimeout<T>(promise: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
