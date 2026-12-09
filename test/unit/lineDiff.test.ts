import { describe, expect, it } from 'vitest';
import { summarizeChange } from '../../src/watcher/lineDiff';

const lines = (...ls: string[]) => ls.join('\n') + '\n';

describe('summarizeChange', () => {
  it('no change', () => {
    const text = lines('a', 'b');
    expect(summarizeChange(text, text)).toEqual({ changedLines: 0, addedLines: new Set() });
  });

  it('counts added lines and reports where they are in the new text', () => {
    const r = summarizeChange(lines('a', 'd'), lines('a', 'b', 'c', 'd'));
    expect(r.changedLines).toBe(2);
    expect([...r.addedLines]).toEqual([1, 2]);
  });

  it('counts removed lines', () => {
    expect(summarizeChange(lines('a', 'b', 'c'), lines('a')).changedLines).toBe(2);
  });

  it('counts an edited line once, not as one removed plus one added', () => {
    const r = summarizeChange(lines('a', 'b', 'c'), lines('a', 'B', 'c'));
    expect(r.changedLines).toBe(1);
    expect([...r.addedLines]).toEqual([1]);
  });

  it('a replaced block counts its larger side', () => {
    expect(summarizeChange(lines('a', 'x', 'y', 'b'), lines('a', '1', '2', '3', 'b')).changedLines).toBe(3);
  });

  it('handles a last line without a newline', () => {
    const r = summarizeChange('a\nb', 'a\nb\nc');
    expect(r.changedLines).toBeGreaterThanOrEqual(1);
    expect(r.addedLines.has(2)).toBe(true);
  });

  it('adding after a last line without a newline does not mark that line as changed', () => {
    const r = summarizeChange('function a() {\n  x();\n}', 'function a() {\n  x();\n}\nfoo();');
    expect(r.changedLines).toBe(1);
    expect([...r.addedLines]).toEqual([3]);
  });
});

describe('summarizeChange: whitespace-only edits are not worth a question', () => {
  const fn = lines('function f(a) {', '  const x = a + 1;', '  return x;', '}');

  it('blank lines added or removed don\'t count', () => {
    const spaced = lines('function f(a) {', '  const x = a + 1;', '', '', '    ', '  return x;', '}');
    expect(summarizeChange(fn, spaced)).toEqual({ changedLines: 0, addedLines: new Set() });
    expect(summarizeChange(spaced, fn).changedLines).toBe(0);
  });

  it('re-indenting doesn\'t count in a brace language', () => {
    expect(summarizeChange(fn, fn.replace(/^ {2}/gm, '\t')).changedLines).toBe(0);
  });

  it('trailing spaces and spacing inside a line don\'t count', () => {
    expect(summarizeChange(fn, fn.replace(/;$/gm, ';   ')).changedLines).toBe(0);
    expect(summarizeChange(fn, fn.replace('a + 1', 'a+1')).changedLines).toBe(0);
  });

  it('in Python, moving a line out of a block counts; trailing spaces and blank lines still don\'t', () => {
    const py = lines('for x in xs:', '    total += x', '    print(total)');
    const dedented = lines('for x in xs:', '    total += x', 'print(total)');
    expect(summarizeChange(py, dedented, true)).toEqual({ changedLines: 1, addedLines: new Set([2]) });
    expect(summarizeChange(py, dedented, false).changedLines).toBe(0);
    expect(summarizeChange(py, py.replace('total += x', 'total += x  ').replace('xs:\n', 'xs:\n\n'), true).changedLines).toBe(0);
  });

  it('a real edit among blank lines counts only the code, at its line in the new text', () => {
    const edited = lines('function f(a) {', '', '  const x = a + 2;', '', '  return x;', '}');
    expect(summarizeChange(fn, edited)).toEqual({ changedLines: 1, addedLines: new Set([2]) });
  });

  it('deleting the space in a word still reads as unchanged (an accepted blind spot)', () => {
    expect(summarizeChange(lines('let a = 1;'), lines('leta = 1;')).changedLines).toBe(0);
  });
});

describe('summarizeChange: moved code is not changed code', () => {
  const a = ['function a() {', '  return 1;', '}'];
  const b = ['function b() {', '  return 2;', '}'];

  it('moving a function above another counts nothing', () => {
    expect(summarizeChange(lines(...a, ...b), lines(...b, ...a))).toEqual({ changedLines: 0, addedLines: new Set() });
  });

  it('moving a block and editing one of its lines counts only that line, old and new', () => {
    const edited = ['function b() {', '  return 3;', '}'];
    expect(summarizeChange(lines(...a, ...b), lines(...edited, ...a))).toEqual({ changedLines: 2, addedLines: new Set([1]) });
  });

  it('a bracket-only line never counts as moved, so a new block still ends on a new line', () => {
    // The old block's `}` is deleted; the new block's `}` must still count as added.
    const r = summarizeChange(
      lines('one();', 'if (x) {', '  y();', '}', 'two();', 'three();'),
      lines('one();', 'two();', 'three();', 'while (z) {', '  w();', '}'),
    );
    expect(r.addedLines).toEqual(new Set([3, 4, 5]));
  });

  it('a duplicated line still counts: only a removed line can be moved', () => {
    expect(summarizeChange(lines(...a), lines(...a, ...a)).changedLines).toBe(3);
  });
});
