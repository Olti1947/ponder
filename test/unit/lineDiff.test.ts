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
