// Which files Ponder never looks at or sends. Pure: no `vscode` import.

/**
 * Turns a `ponder.excludeGlobs` entry into a glob for absolute paths, which is how VS Code
 * matches a string pattern. Relative globs (`.env*`, `src/generated/**`) match below any
 * folder; globs starting with `**` or an absolute path are kept.
 */
export function toPathGlob(glob: string): string {
  const g = glob.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (g.startsWith('**') || g.startsWith('/') || /^[A-Za-z]:\//.test(g)) return g;
  return `**/${g}`;
}
