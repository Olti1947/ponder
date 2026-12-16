import { describe, expect, it } from 'vitest';
import { Question } from '../../src/llm/prompts';
import { codeLensTitle, codeLensTooltip, Edit, followEdits, hoverMarkdown } from '../../src/tutor/questionState';

const doc = ['function f(xs) {', '  let t = 0;', '  for (const x of xs) t += x;', '  return t;', '}'];
const span = { start: 2, end: 3 };
const spanText = doc.slice(2, 4);

/** Defaults: an insertion at the start of `startLine`, or whole lines replaced up to the start of `endLine`. */
const edit = (startLine: number, endLine: number, text: string, startChar = 0, endChar = 0): Edit => ({
  startLine,
  endLine,
  text,
  startChar,
  endChar,
});
const apply = (lines: string[], at: number, insert: string[], remove = 0) => [...lines.slice(0, at), ...insert, ...lines.slice(at + remove)];

describe('followEdits: the question follows the code', () => {
  it('a line added above moves it down', () => {
    const after = apply(doc, 1, ['  // sum']);
    expect(followEdits(span, spanText, [edit(1, 1, '  // sum\n')], after)).toEqual({ start: 3, end: 4 });
  });

  it('a line removed above moves it up', () => {
    const after = apply(doc, 1, [], 1);
    expect(followEdits(span, spanText, [edit(1, 2, '')], after)).toEqual({ start: 1, end: 2 });
  });

  it('edits below leave it where it is', () => {
    expect(followEdits(span, spanText, [edit(4, 4, '}\n// end')], doc)).toEqual(span);
  });

  it('Enter at the very start of its first line pushes it down', () => {
    const after = apply(doc, 2, ['']);
    expect(followEdits(span, spanText, [edit(2, 2, '\n', 0, 0)], after)).toEqual({ start: 3, end: 4 });
  });

  it('changing its lines makes it stale', () => {
    const after = [...doc];
    after[2] = '  for (const x of xs) t *= x;';
    expect(followEdits(span, spanText, [edit(2, 2, '*', 24, 25)], after)).toBe('stale');
  });

  it('deleting its lines makes it stale', () => {
    const after = apply(doc, 2, [], 2);
    expect(followEdits(span, spanText, [edit(2, 4, '')], after)).toBe('stale');
  });

  it('typing inside its lines but keeping them the same text is fine (e.g. undo)', () => {
    expect(followEdits(span, spanText, [edit(2, 2, ' ', 5, 6)], doc)).toEqual(span);
  });

  it('re-indenting its lines keeps it', () => {
    const after = doc.map((l, i) => (i === 2 || i === 3 ? `\t${l.trim()}` : l));
    expect(followEdits(span, spanText, [edit(2, 3, '\tfor (const x of xs) t += x;\n\treturn t;', 0, 11)], after)).toEqual(span);
  });

  it('several edits in one event (multi-cursor) add up', () => {
    const after = apply(apply(doc, 0, ['// a', '// b']), 6, ['// c']);
    const edits = [edit(0, 0, '// a\n// b\n'), edit(4, 4, '}\n// c')];
    expect(followEdits(span, spanText, edits, after)).toEqual({ start: 4, end: 5 });
  });
});

const q: Question = {
  category: 'edge_case',
  question: 'What does `f` return for an empty list? [x](command:ponder.toggle)',
  anchor: { startLine: 3, endLine: 4 },
  severity: 'info',
  hints: [],
  concept: 'empty input',
  area: 'errors',
  detail: '',
};

describe('CodeLens and hover text', () => {
  it('the CodeLens names the question type as the learner sees it', () => {
    expect(codeLensTitle(q)).toBe('🦉 Ponder has a question · Edge case');
    expect(codeLensTooltip(q)).toBe(q.question);
  });

  it("the hover shows the question escaped, so a model can't add links, plus Ponder's own commands", () => {
    const md = hoverMarkdown(q);
    expect(md).toContain('Edge case');
    expect(md).toContain('empty input');
    expect(md).not.toContain('[x](command:ponder.toggle)');
    expect(md.match(/\]\(command:/g)).toHaveLength(3);
    expect(md).toContain('command:ponder.dismissQuestion');
    expect(md).toContain('[Stop asking about edge cases](command:ponder.muteCategory)');
  });
});
