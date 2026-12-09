import * as vscode from 'vscode';

/** The part of the built-in git extension's API Ponder uses. */
interface GitApi {
  getRepository(uri: vscode.Uri): { checkIgnore(paths: string[]): Promise<Set<string>> } | null;
}

const TIMEOUT_MS = 1_500;

/**
 * Whether git ignores the file (SPEC §6: never send gitignored files), using VS Code's
 * built-in git extension. `false` without git or outside a repository: then Ponder relies on
 * `ponder.excludeGlobs` and its built-in exclusions. `undefined` if git didn't answer in time,
 * so the caller can skip this time rather than risk sending an ignored file.
 */
export async function isGitIgnored(uri: vscode.Uri): Promise<boolean | undefined> {
  if (uri.scheme !== 'file') return false;
  try {
    const ext = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
    if (!ext) return false;
    const api = (ext.isActive ? ext.exports : await ext.activate()).getAPI(1);
    const repo = api.getRepository(uri);
    if (!repo) return false;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), TIMEOUT_MS);
    });
    const ignored = await Promise.race([repo.checkIgnore([uri.fsPath]), timeout]).finally(() => clearTimeout(timer));
    // One path was asked about, so any answer is that file. Comparing paths would miss it when
    // git spells it differently (drive-letter case on Windows).
    return ignored === undefined ? undefined : ignored.size > 0;
  } catch {
    return false;
  }
}
