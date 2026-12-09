import { describe, expect, it } from 'vitest';
import {
  countPasted,
  EditRange,
  isExternalEdit,
  mayBeReload,
  sameAsDisk,
  linesAfterEdit,
  MANY_EDITS,
  newPastedLines,
  pastedLines,
} from '../../src/watcher/editInfo';

const edit = (startLine: number, endLine: number, text: string): EditRange => ({ startLine, endLine, text });

describe('linesAfterEdit: where the cursor ends up', () => {
  it('typing on a line stays on that line', () => {
    expect(linesAfterEdit([edit(4, 4, 'x')])).toEqual([4]);
  });

  it('pressing Enter moves to the next line', () => {
    expect(linesAfterEdit([edit(4, 4, '\n    ')])).toEqual([5]);
  });

  it('deleting lines ends on the line where the deletion started', () => {
    expect(linesAfterEdit([edit(4, 7, '')])).toEqual([4]);
  });

  it('shifts later edits by the lines earlier edits added or removed, whatever order they arrive in', () => {
    // Multi-cursor: line 2 gets a newline, line 10 gets a character. Line 10 becomes line 11.
    expect(linesAfterEdit([edit(10, 10, 'x'), edit(2, 2, '\n')]).sort((a, b) => a - b)).toEqual([3, 11]);
    // Removing lines 2–4 (a net loss of 2) moves line 10 up to line 8.
    expect(linesAfterEdit([edit(2, 4, ''), edit(10, 10, 'y')]).sort((a, b) => a - b)).toEqual([2, 8]);
  });
});

describe('isExternalEdit: changes that are not the learner\'s code', () => {
  it('typing is not external', () => {
    expect(isExternalEdit([edit(3, 3, 'for x in xs:\n    ')])).toBe(false);
  });

  it('a paste or AI completion counts as the learner\'s change, however large', () => {
    expect(isExternalEdit([edit(3, 3, 'a\nb\nc\n')])).toBe(false);
    expect(isExternalEdit([edit(3, 3, 'x = 1\n'.repeat(50))])).toBe(false);
  });

  it('replacing or deleting many lines at once counts too', () => {
    expect(isExternalEdit([edit(0, 40, '')])).toBe(false);
  });

  it(`${MANY_EDITS} or more edits in one event are a formatter, replace-all or rename`, () => {
    const edits = Array.from({ length: MANY_EDITS }, (_, i) => edit(i * 3, i * 3, '  '));
    expect(isExternalEdit(edits)).toBe(true);
    expect(isExternalEdit(edits.slice(0, 3))).toBe(false);
  });
});

describe('reloads from disk', () => {
  it('a change that leaves the document "clean" is only a possible reload, checked against the disk', () => {
    expect(mayBeReload(false, false, 'file')).toBe(true);
    expect(mayBeReload(true, false, 'file')).toBe(false);
  });

  it('undo or redo back to the saved text is the learner\'s own editing', () => {
    expect(mayBeReload(false, true, 'file')).toBe(false);
  });

  it('an untitled file has no file on disk to reload from', () => {
    expect(mayBeReload(false, false, 'untitled')).toBe(false);
  });

  it('a paste into a new, empty file differs from the disk, so it counts (the reported bug)', () => {
    expect(sameAsDisk('def f():\n    return 1\n', '')).toBe(false);
  });

  it('a reload matches the disk, ignoring a byte order mark VS Code drops', () => {
    expect(sameAsDisk('x = 1\n', 'x = 1\n')).toBe(true);
    expect(sameAsDisk('x = 1\n', '\uFEFFx = 1\n')).toBe(true);
  });

  it('line endings VS Code normalised on load still match', () => {
    expect(sameAsDisk('a\nb\nc\n', 'a\r\nb\nc\r\n')).toBe(true);
    expect(sameAsDisk('a\r\nb\r\n', 'a\nb\n')).toBe(true);
    expect(sameAsDisk('a\nb\n', 'a\nc\n')).toBe(false);
  });
});

describe('pastedLines: what a paste or completion inserted', () => {
  it('typing a character or pressing Enter is not a paste', () => {
    expect(pastedLines([edit(3, 3, 'x')])).toEqual([]);
    expect(pastedLines([edit(3, 3, '\n    ')])).toEqual([]);
  });

  it('Enter between auto-closed braces is not a paste', () => {
    expect(pastedLines([edit(3, 3, '\n    \n')])).toEqual([]);
  });

  it('two or more non-blank lines in one change are a paste, trimmed and without blanks', () => {
    expect(pastedLines([edit(3, 3, '  if (x) {\n\n    y();\n  }\n')])).toEqual(['if (x) {', 'y();', '}']);
  });

  it('a one-line paste is indistinguishable from typing and is not marked', () => {
    expect(pastedLines([edit(3, 3, 'const total = items.length;')])).toEqual([]);
  });
});

describe('countPasted: changed lines that still read as pasted', () => {
  const text = ['def f(xs):', '    total = 0', '    for x in xs:', '        total += x', '    return total'].join('\n');
  const pasted = new Set(['total = 0', 'for x in xs:', 'total += x']);

  it('counts changed lines whose text was pasted', () => {
    expect(countPasted(text, new Set([1, 2, 3]), pasted)).toBe(3);
  });

  it('ignores unchanged lines and lines the learner wrote', () => {
    expect(countPasted(text, new Set([0, 4]), pasted)).toBe(0);
  });

  it('a pasted line the learner edited no longer counts', () => {
    const edited = text.replace('total += x', 'total += x * 2');
    expect(countPasted(edited, new Set([1, 2, 3]), pasted)).toBe(2);
  });

  it('nothing pasted, nothing counted', () => {
    expect(countPasted(text, new Set([1, 2, 3]), new Set())).toBe(0);
  });
});

describe('newPastedLines: only code new to the file is marked as pasted', () => {
  const paste = [edit(5, 5, 'for x in xs:\n    total += x\n')];

  it('code pasted from elsewhere is marked', () => {
    expect(newPastedLines(paste, 'total = 0\nfor x in xs:\n    total += x\n')).toEqual(['for x in xs:', 'total += x']);
  });

  it('the learner\'s own code copied within the file is not', () => {
    const text = 'for x in xs:\n    total += x\n\nfor x in xs:\n    total += x\n';
    expect(newPastedLines(paste, text)).toEqual([]);
  });

  it('a line repeated inside the paste itself is still new', () => {
    const repeated = [edit(0, 0, 'print(1)\nprint(1)\n')];
    expect(newPastedLines(repeated, 'print(1)\nprint(1)\n')).toEqual(['print(1)', 'print(1)']);
  });
});
