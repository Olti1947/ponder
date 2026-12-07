import { describe, expect, it } from 'vitest';
import { completedBlock, isMidEdit } from '../../src/watcher/syntaxHeuristics';

const lines = (...ls: string[]) => ls.join('\n');
const added = (...ns: number[]) => new Set(ns);

describe('isMidEdit: unbalanced brackets', () => {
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

  it('a one-line block does not count', () => {
    expect(completedBlock({ ...base, text: 'if (a) { b(); }', addedLines: added(0) })).toBe(false);
  });

  describe('indentation blocks (Python)', () => {
    const py = { languageId: 'python', symbolRanges: [] };

    it('a header with an indented body followed by a dedent is complete', () => {
      const text = lines('for x in xs:', '    total += x', '', 'print(total)');
      expect(completedBlock({ ...py, text, addedLines: added(0, 1) })).toBe(true);
    });

    it('a block at the end of the file is complete', () => {
      const text = lines('def f(x):', '    return x * 2');
      expect(completedBlock({ ...py, text, addedLines: added(0, 1) })).toBe(true);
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
