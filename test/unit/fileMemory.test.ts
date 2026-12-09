import { describe, expect, it } from 'vitest';
import { Closed, KEEP_MS, MAX_REMEMBERED, MOVE_MS, pickResume, prune } from '../../src/watcher/fileMemory';

const NOW = 1_000_000;
const closed = (key: string, text: string, ago: number): Closed<string> => ({ key, text, closedAt: NOW - ago, state: key });

describe('pickResume', () => {
  it('a document reopened with the same text continues (language change, tab reopened)', () => {
    expect(pickResume([closed('file:///a.py', 'x = 1\n', 100)], 'file:///a.py', 'x = 1\n', NOW)?.state).toBe('file:///a.py');
  });

  it('the same file with different text changed outside the editor: start fresh', () => {
    expect(pickResume([closed('file:///a.py', 'x = 1\n', 100)], 'file:///a.py', 'x = 2\n', NOW)).toBeUndefined();
  });

  it('Save As onto a name remembered with other text continues the file that moved there', () => {
    const r = pickResume(
      [closed('file:///foo.py', 'old\n', 60_000), closed('untitled:Untitled-1', 'new\n', 200)],
      'file:///foo.py',
      'new\n',
      NOW,
    );
    expect(r?.state).toBe('untitled:Untitled-1');
  });

  it('Save As or rename: another file with the same text, moments later, continues', () => {
    const r = pickResume([closed('untitled:Untitled-1', 'def f():\n    pass\n', 200)], 'file:///f.py', 'def f():\n    pass\n', NOW);
    expect(r?.state).toBe('untitled:Untitled-1');
  });

  it('not a move: too long after closing, or empty text, which many files share', () => {
    expect(pickResume([closed('file:///a.py', 'x = 1\n', MOVE_MS + 1)], 'file:///b.py', 'x = 1\n', NOW)).toBeUndefined();
    expect(pickResume([closed('file:///a.py', '', 10)], 'file:///b.py', '', NOW)).toBeUndefined();
  });

  it('takes the most recently closed file when several match', () => {
    const r = pickResume([closed('file:///old.py', 'x\n', 3_000), closed('file:///new.py', 'x\n', 1_000)], 'file:///c.py', 'x\n', NOW);
    expect(r?.state).toBe('file:///new.py');
  });

  it('forgets a file closed too long ago', () => {
    expect(pickResume([closed('file:///a.py', 'x\n', KEEP_MS + 1)], 'file:///a.py', 'x\n', NOW)).toBeUndefined();
  });
});

describe('prune', () => {
  it('drops files closed too long ago and keeps the newest ones under the limit', () => {
    const map = new Map<string, Closed<string>>();
    map.set('stale', closed('stale', 'x', KEEP_MS + 1));
    for (let i = 0; i < MAX_REMEMBERED + 5; i++) map.set(`f${i}`, closed(`f${i}`, 'x', 1_000 + i));
    prune(map, NOW);
    expect(map.has('stale')).toBe(false);
    expect(map.size).toBe(MAX_REMEMBERED);
    expect(map.has('f0')).toBe(true); // closed most recently
    expect(map.has(`f${MAX_REMEMBERED + 4}`)).toBe(false); // the oldest went first
  });
});
