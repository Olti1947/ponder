import * as vscode from 'vscode';

/** The part of the built-in git extension's API Ponder uses. */
interface GitApi {
  getRepository(uri: vscode.Uri): { checkIgnore(paths: string[]): Promise<Set<string>> } | null;
}

const TIMEOUT_MS = 1_500;

/**
 * True if git ignores the file (SPEC §6: never send gitignored files). Uses VS Code's built-in
 * git extension. Without git, a repository or an answer in time, Ponder relies on
 * `ponder.excludeGlobs` and its built-in exclusions.
 */
export async function isGitIgnored(uri: vscode.Uri): Promise<boolean> {
  if (uri.scheme !== 'file') return false;
  try {
    const ext = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
    if (!ext) return false;
    const api = (ext.isActive ? ext.exports : await ext.activate()).getAPI(1);
    const repo = api.getRepository(uri);
    if (!repo) return false;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Set<string>>((resolve) => {
      timer = setTimeout(() => resolve(new Set()), TIMEOUT_MS);
    });
    const ignored = await Promise.race([repo.checkIgnore([uri.fsPath]), timeout]).finally(() => clearTimeout(timer));
    return ignored.has(uri.fsPath);
  } catch {
    return false;
  }
}
