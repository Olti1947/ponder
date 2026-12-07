import { describe, expect, it } from 'vitest';
import { BULK_LINES, EditRange, isBulkEdit, linesAfterEdit, PASTE_LINES } from '../../src/watcher/editInfo';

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

describe('isBulkEdit: changes not typed by hand', () => {
  it('normal typing is not bulk', () => {
    expect(isBulkEdit([edit(3, 3, 'for x in xs:\n    ')])).toBe(false);
  });

  it(`one change inserting ${PASTE_LINES} or more lines is bulk (paste, AI completion)`, () => {
    expect(isBulkEdit([edit(3, 3, 'a\nb\nc\n')])).toBe(true);
    expect(isBulkEdit([edit(3, 3, 'a\n'.repeat(BULK_LINES))])).toBe(true);
  });

  it('Enter between auto-closed braces (two newlines) is still typing', () => {
    expect(isBulkEdit([edit(3, 3, '\n    \n')])).toBe(false);
  });

  it(`small edits adding up to ${BULK_LINES} lines in one event are bulk (reload, replace-all)`, () => {
    const edits = Array.from({ length: 5 }, (_, i) => edit(i * 10, i * 10, 'a\nb\n'));
    expect(isBulkEdit(edits)).toBe(true);
  });

  it(`replacing or deleting ${BULK_LINES} or more lines at once is bulk`, () => {
    expect(isBulkEdit([edit(0, BULK_LINES, '')])).toBe(true);
  });

  it('many small edits in one event add up (formatter, find and replace)', () => {
    const edits = Array.from({ length: BULK_LINES }, (_, i) => edit(i * 3, i * 3, '  '));
    expect(isBulkEdit(edits)).toBe(true);
    expect(isBulkEdit(edits.slice(0, 3))).toBe(false);
  });
});
