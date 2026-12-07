// Detects mid-edit code and completed blocks with simple, language-light heuristics (SPEC §5).
// Pure: no `vscode` import. changeTracker.ts adds document symbols and diagnostics on top.

export interface LineRange {
  /** 0-based, inclusive. */
  start: number;
  end: number;
}

const HASH_COMMENT = new Set([
  'python',
  'ruby',
  'shellscript',
  'perl',
  'r',
  'yaml',
  'toml',
  'powershell',
  'makefile',
  'coffeescript',
  'julia',
  'elixir',
  'dockerfile',
  'nim',
]);
const DASH_COMMENT = new Set(['lua', 'sql', 'haskell', 'elm', 'ada']);
/** Languages where `'` is a lifetime, a prime or a quote form, not a string delimiter. */
const NO_SINGLE_QUOTE_STRINGS = new Set(['rust', 'haskell', 'ocaml', 'fsharp', 'elm', 'clojure', 'lisp', 'scheme']);
/** Blocks are opened by a trailing `:` and closed by dedenting. */
const INDENT_BLOCKS = new Set(['python', 'nim', 'cython']);

const OPENERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

interface Bracket {
  ch: string;
  line: number;
}

interface Scan {
  /** Brackets outside strings and comments, in order. */
  brackets: Bracket[];
  /** Per line, the last character outside comments (strings count, by their closing quote). */
  lastCode: string[];
}

/**
 * One pass over the text that skips strings and comments. Approximate by design: regex
 * literals and nested template strings can fool it, which only costs one skipped or extra pause.
 */
function scan(text: string, languageId: string): Scan {
  const hash = HASH_COMMENT.has(languageId);
  const dash = DASH_COMMENT.has(languageId);
  const slash = !hash && !dash;
  const singleQuotes = !NO_SINGLE_QUOTE_STRINGS.has(languageId);

  const brackets: Bracket[] = [];
  const lastCode: string[] = [''];
  let line = 0;
  let mode: 'code' | 'line-comment' | 'block-comment' | 'string' = 'code';
  let quote = '';

  const newline = () => {
    line++;
    lastCode.push('');
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '\n') {
      newline();
      if (mode === 'line-comment') mode = 'code';
      // A single-line string left open ends at the line end, so one typo can't hide the rest of the file.
      else if (mode === 'string' && (quote === '"' || quote === "'")) mode = 'code';
      continue;
    }

    if (mode === 'line-comment') continue;

    if (mode === 'block-comment') {
      if (c === '*' && next === '/') {
        mode = 'code';
        i++;
      }
      continue;
    }

    if (mode === 'string') {
      if (c === '\\') {
        if (next === '\n') newline();
        i++;
      } else if (text.startsWith(quote, i)) {
        mode = 'code';
        lastCode[line] = c;
        i += quote.length - 1;
      }
      continue;
    }

    // code
    if ((hash && c === '#') || (dash && c === '-' && next === '-') || (slash && c === '/' && next === '/')) {
      mode = 'line-comment';
      continue;
    }
    if (slash && c === '/' && next === '*') {
      mode = 'block-comment';
      i++;
      continue;
    }
    if (c === '"' || c === '`' || (c === "'" && singleQuotes)) {
      quote = c !== '`' && text.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      mode = 'string';
      i += quote.length - 1;
      continue;
    }
    if (c === '(' || c === '[' || c === '{' || c === ')' || c === ']' || c === '}') brackets.push({ ch: c, line });
    if (c !== ' ' && c !== '\t' && c !== '\r') lastCode[line] = c;
  }
  return { brackets, lastCode };
}

/** Unbalanced or mismatched brackets: the learner is most likely still typing. */
export function isMidEdit(text: string, languageId: string): boolean {
  const stack: string[] = [];
  for (const { ch } of scan(text, languageId).brackets) {
    const opener = OPENERS[ch];
    if (opener === undefined) stack.push(ch);
    else if (stack.pop() !== opener) return true;
  }
  return stack.length > 0;
}

export interface BlockInput {
  text: string;
  languageId: string;
  /** 0-based lines added or edited since the last analysis. */
  addedLines: ReadonlySet<number>;
  /** Functions, methods and classes from the document symbol provider. */
  symbolRanges: readonly LineRange[];
}

/**
 * Did the change finish a function, class, loop or other block? True if the learner wrote
 * the last line of a symbol, a multi-line `{…}` block, or an indented block that has ended.
 */
export function completedBlock({ text, languageId, addedLines, symbolRanges }: BlockInput): boolean {
  if (addedLines.size === 0) return false;
  if (symbolRanges.some((r) => r.end > r.start && addedLines.has(r.end))) return true;

  const { brackets, lastCode } = scan(text, languageId);
  if (braceBlockAdded(brackets, addedLines)) return true;
  return INDENT_BLOCKS.has(languageId) && indentBlockAdded(text.split('\n'), lastCode, addedLines);
}

function braceBlockAdded(brackets: Bracket[], addedLines: ReadonlySet<number>): boolean {
  const open: Bracket[] = [];
  for (const b of brackets) {
    if (b.ch === '{') open.push(b);
    else if (b.ch === '}') {
      const start = open.pop();
      if (start && b.line > start.line && addedLines.has(start.line) && addedLines.has(b.line)) return true;
    }
  }
  return false;
}

function indentBlockAdded(lines: string[], lastCode: string[], addedLines: ReadonlySet<number>): boolean {
  const indent = (s: string) => s.length - s.trimStart().length;
  const blank = (s: string) => s.trim() === '';

  for (const header of addedLines) {
    if (lastCode[header] !== ':') continue;
    const headerIndent = indent(lines[header]);
    let lastBody = -1;
    let j = header + 1;
    for (; j < lines.length; j++) {
      if (blank(lines[j])) continue;
      if (indent(lines[j]) <= headerIndent) break;
      lastBody = j;
    }
    // Needs a body, and the block's last line must be new: then the block was just finished.
    if (lastBody !== -1 && addedLines.has(lastBody)) return true;
  }
  return false;
}
