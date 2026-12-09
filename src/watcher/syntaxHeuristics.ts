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

/** Languages where indentation is syntax, so re-indenting a line changes the code. */
export const indentMatters = (languageId: string): boolean => INDENT_BLOCKS.has(languageId);
/** Case patterns (`a)`) and `${#x}` defeat bracket counting here, so these are never judged mid-edit by brackets. */
const NO_BRACKET_CHECK = new Set(['shellscript', 'bat']);
/** A character literal: `'x'`, `'\n'`, `'\''`, `'\u{7B}'`. */
const CHAR_LITERAL = /'(?:\\u\{[0-9a-fA-F]+\}|\\.|[^\\'\n])'/y;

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
    if (c === "'" && !singleQuotes) {
      // A lifetime or prime (`'a`, `x'`) is skipped as code; a character literal like `'{'` as a whole.
      CHAR_LITERAL.lastIndex = i;
      const literal = CHAR_LITERAL.exec(text);
      if (literal) {
        i += literal[0].length - 1;
        lastCode[line] = c;
      }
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

/**
 * More unmatched brackets than at the last analysis: the learner is most likely still typing.
 * Comparing with `before` matters: a bracket the scan misreads (a regex like `/\(/`, JSX text
 * like `Step 1)`) is there in both, so it can't make every later change look unfinished.
 */
export function isMidEdit(text: string, languageId: string, before = ''): boolean {
  if (NO_BRACKET_CHECK.has(languageId)) return false;
  return unmatchedBrackets(text, languageId) > unmatchedBrackets(before, languageId);
}

/** Openers never closed plus closers with no matching opener. */
function unmatchedBrackets(text: string, languageId: string): number {
  const stack: string[] = [];
  let unmatched = 0;
  for (const { ch } of scan(text, languageId).brackets) {
    const opener = OPENERS[ch];
    if (opener === undefined) stack.push(ch);
    else if (stack[stack.length - 1] === opener) stack.pop();
    else unmatched++;
  }
  return unmatched + stack.length;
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
 * the last line of a symbol or a multi-line `{…}` block, or an indented block that has ended.
 * The block needs a body: `foo() {` plus the `}` the editor adds is an empty block, not a finished one.
 */
export function completedBlock({ text, languageId, addedLines, symbolRanges }: BlockInput): boolean {
  if (addedLines.size === 0) return false;
  const lines = text.split('\n');
  const { brackets, lastCode } = scan(text, languageId);

  if (INDENT_BLOCKS.has(languageId)) {
    // Symbols end on the last body line here, so they can't tell a finished block from one
    // still being typed. Only a dedent can.
    return indentBlocks(lines, lastCode, addedLines).finished;
  }
  if (symbolRanges.some((r) => r.end > r.start && addedLines.has(r.end) && hasBody(lines, r.start, r.end))) return true;
  return braceBlockAdded(lines, brackets, addedLines);
}

/** A line after `start`, up to `end`, with more than whitespace and closing brackets. */
function hasBody(lines: string[], start: number, end: number): boolean {
  for (let i = start + 1; i <= end; i++) {
    if (!/^[\s)\]};,]*$/.test(lines[i] ?? '')) return true;
  }
  return false;
}

function braceBlockAdded(lines: string[], brackets: Bracket[], addedLines: ReadonlySet<number>): boolean {
  const open: Bracket[] = [];
  for (const b of brackets) {
    if (b.ch === '{') open.push(b);
    else if (b.ch === '}') {
      const start = open.pop();
      if (
        start &&
        b.line > start.line &&
        addedLines.has(start.line) &&
        addedLines.has(b.line) &&
        hasBody(lines, start.line, b.line)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * A new indented block at the end of the file (Python): maybe finished, maybe still growing.
 * Ponder can't tell at a pause, so this leads to an offer rather than a question.
 */
export function blockOpenAtEnd({ text, languageId, addedLines }: Omit<BlockInput, 'symbolRanges'>): boolean {
  if (!INDENT_BLOCKS.has(languageId) || addedLines.size === 0) return false;
  return indentBlocks(text.split('\n'), scan(text, languageId).lastCode, addedLines).openAtEnd;
}

function indentBlocks(
  lines: string[],
  lastCode: string[],
  addedLines: ReadonlySet<number>,
): { finished: boolean; openAtEnd: boolean } {
  const indent = (s: string) => s.length - s.trimStart().length;
  const blank = (s: string) => s.trim() === '';
  let openAtEnd = false;

  for (const header of addedLines) {
    if (lastCode[header] !== ':') continue;
    const headerIndent = indent(lines[header]);
    let lastBody = -1;
    let dedented = false;
    for (let j = header + 1; j < lines.length; j++) {
      if (blank(lines[j])) continue;
      if (indent(lines[j]) <= headerIndent) {
        dedented = true;
        break;
      }
      lastBody = j;
    }
    // Needs a body whose last line is new, and code after it at the header's level or less.
    // At the end of the file the learner may still be adding to the block: only "open".
    if (lastBody === -1 || !addedLines.has(lastBody)) continue;
    if (dedented) return { finished: true, openAtEnd: false };
    openAtEnd = true;
  }
  return { finished: false, openAtEnd };
}
