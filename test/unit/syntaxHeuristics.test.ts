import { describe, expect, it } from 'vitest';
import { blockOpenAtEnd, completedBlock, isMidEdit } from '../../src/watcher/syntaxHeuristics';

const lines = (...ls: string[]) => ls.join('\n');
const added = (...ns: number[]) => new Set(ns);

describe('isMidEdit: unbalanced brackets', () => {
  it('a bracket the scan misreads earlier in the file doesn\'t make every change look unfinished', () => {
    for (const before of [lines('const re = /\\(/;'), lines('const A = () => <p>Step 1) go</p>;')]) {
      expect(isMidEdit(before, 'typescriptreact')).toBe(true); // misread on its own
      expect(isMidEdit(before + lines('function f() {', '  return 1;', '}'), 'typescriptreact', before)).toBe(false);
      expect(isMidEdit(before + lines('function f() {', '  return g(1;'), 'typescriptreact', before)).toBe(true);
    }
  });

  it('a mismatched closer counts as unmatched', () => {
    expect(isMidEdit('f(a]', 'javascript', 'f(a)')).toBe(true);
  });

  it('balanced code is not mid-edit', () => {
    expect(isMidEdit(lines('function f(a) {', '  return [a, {b: 1}];', '}'), 'javascript')).toBe(false);
  });

  it('an unclosed or mismatched bracket is mid-edit', () => {
    expect(isMidEdit(lines('function f(a) {', '  if (a) {', '}'), 'javascript')).toBe(true);
    expect(isMidEdit('foo(bar]', 'javascript')).toBe(true);
    expect(isMidEdit('x = 1 }', 'javascript')).toBe(true);
  });

  it('ignores brackets in strings and comments', () => {
    expect(isMidEdit(lines('const s = "{(";', "const t = ')';", '// }}}', '/* ( */', 'const u = `[${s}`;'), 'javascript')).toBe(
      false,
    );
    expect(isMidEdit(lines('s = "{"', '# ((', "t = '''", ')', "'''"), 'python')).toBe(false);
  });

  it('handles escaped quotes', () => {
    expect(isMidEdit('const s = "a \\" {";', 'javascript')).toBe(false);
  });

  it('in Python, // is floor division, not a comment', () => {
    expect(isMidEdit('x = (a // 2', 'python')).toBe(true);
  });

  it("in Rust, ' starts a lifetime, not a string", () => {
    expect(isMidEdit("fn f<'a>(x: &'a str) -> &'a str { x }", 'rust')).toBe(false);
  });

  it('skips character literals in languages without single-quoted strings', () => {
    expect(isMidEdit("fn f(c: char) -> bool { if c == '{' { return true; } c == '\\'' || c == '(' }", 'rust')).toBe(false);
    expect(isMidEdit("let open = '\\u{7B}'; let a: Vec<&'static str> = vec![];", 'rust')).toBe(false);
    expect(isMidEdit("isOpen c = c == '(' || c == '['", 'haskell')).toBe(false);
    expect(isMidEdit('fn f() {', 'rust')).toBe(true);
  });

  it('does not judge shell scripts, whose case patterns and ${#x} defeat bracket counting', () => {
    expect(isMidEdit(lines('case "$1" in', '  a) echo a ;;', 'esac', 'echo ${#arr[@]}'), 'shellscript')).toBe(false);
  });

  it('an unterminated string ends at the line end', () => {
    expect(isMidEdit(lines('s = "abc', 'f(x)'), 'python')).toBe(false);
  });
});

describe('completedBlock', () => {
  const base = { languageId: 'javascript', symbolRanges: [] };

  it('a symbol whose closing line was just written is complete', () => {
    const text = lines('class A {', '  m() {', '    return 1;', '  }', '}');
    expect(completedBlock({ ...base, text, addedLines: added(3), symbolRanges: [{ start: 1, end: 3 }] })).toBe(true);
  });

  it('editing inside a symbol without touching its end is not completing it', () => {
    const text = lines('function f() {', '  a();', '  b();', '}');
    expect(completedBlock({ ...base, text, addedLines: added(2), symbolRanges: [{ start: 0, end: 3 }] })).toBe(false);
  });

  it('a brace block opened and closed in the added lines is complete (e.g. a loop)', () => {
    const text = lines('let s = 0;', 'for (const x of xs) {', '  s += x;', '}', 'log(s);');
    expect(completedBlock({ ...base, text, addedLines: added(1, 2, 3) })).toBe(true);
  });

  it('an opening brace without its close is not complete', () => {
    const text = lines('for (const x of xs) {', '  s += x;', '}');
    expect(completedBlock({ ...base, text, addedLines: added(0, 1) })).toBe(false);
  });

  it('an empty block the editor auto-closed is not complete', () => {
    const text = lines('function foo() {', '}');
    expect(completedBlock({ ...base, text, addedLines: added(0, 1) })).toBe(false);
    expect(completedBlock({ ...base, text, addedLines: added(0, 1), symbolRanges: [{ start: 0, end: 1 }] })).toBe(false);
    expect(completedBlock({ ...base, text: lines('if (x) {', '  ', '}'), addedLines: added(0, 1, 2) })).toBe(false);
  });

  it('in Python, symbols end on the last body line, so only a dedent finishes the block', () => {
    const py = { languageId: 'python', addedLines: added(0, 1) };
    expect(completedBlock({ ...py, text: lines('def f(x):', '    return x'), symbolRanges: [{ start: 0, end: 1 }] })).toBe(
      false,
    );
    expect(
      completedBlock({ ...py, text: lines('def f(x):', '    return x', '', 'f(1)'), symbolRanges: [{ start: 0, end: 1 }] }),
    ).toBe(true);
  });

  it('a one-line block does not count', () => {
    expect(completedBlock({ ...base, text: 'if (a) { b(); }', addedLines: added(0) })).toBe(false);
  });

  describe('indentation blocks (Python)', () => {
    const py = { languageId: 'python', symbolRanges: [] };

    it('a header with an indented body followed by a dedent is complete', () => {
      const text = lines('for x in xs:', '    total += x', '', 'print(total)');
      expect(completedBlock({ ...py, text, addedLines: added(0, 1) })).toBe(true);
    });

    it('a block at the end of the file is not complete yet: the learner may still be typing it', () => {
      expect(completedBlock({ ...py, text: lines('def f(x):', '    return x * 2'), addedLines: added(0, 1) })).toBe(false);
      expect(completedBlock({ ...py, text: lines('for x in xs:', '    t += x', '    '), addedLines: added(0, 1, 2) })).toBe(
        false,
      );
    });

    it('a block at the end of the file is reported as possibly unfinished, so Ponder can offer', () => {
      const text = lines('x = 1', 'def add(a, b):', '    return a + b');
      expect(blockOpenAtEnd({ ...py, text, addedLines: added(1, 2) })).toBe(true);
      expect(blockOpenAtEnd({ ...py, text: lines('def f(x):', ''), addedLines: added(0) })).toBe(false);
      expect(blockOpenAtEnd({ ...py, text: lines('def f(x):', '    return x', 'f(1)'), addedLines: added(0, 1) })).toBe(
        false,
      );
      expect(blockOpenAtEnd({ ...py, text, addedLines: added(0) })).toBe(false);
      expect(blockOpenAtEnd({ ...base, text: lines('function f() {', '  return 1;'), addedLines: added(0, 1) })).toBe(false);
    });

    it('a nested block ends when the code dedents', () => {
      const text = lines('def f(xs):', '    for x in xs:', '        print(x)', '    return xs');
      expect(completedBlock({ ...py, text, addedLines: added(1, 2) })).toBe(true);
    });

    it('a header with no body yet is not complete', () => {
      expect(completedBlock({ ...py, text: lines('def f(x):', ''), addedLines: added(0) })).toBe(false);
    });

    it('a body line added under an existing header is not completing a block', () => {
      const text = lines('def f(x):', '    y = x', '    return y');
      expect(completedBlock({ ...py, text, addedLines: added(1) })).toBe(false);
    });

    it('ignores a colon inside a comment', () => {
      const text = lines('x = 1  # note:', '    y = 2');
      expect(completedBlock({ ...py, text, addedLines: added(0, 1) })).toBe(false);
    });
  });
});
