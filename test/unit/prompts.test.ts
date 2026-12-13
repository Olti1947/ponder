import { describe, expect, it } from 'vitest';
import { ANALYSIS_SCHEMA, MAX_QUESTION_CHARS, parseAnalysis, SYSTEM_PROMPT } from '../../src/llm/prompts';

const window = { startLine: 1, endLine: 40 };
const good = {
  ask: true,
  category: 'edge_case',
  question: 'What does `sum` return when `xs` is empty?',
  anchor: { startLine: 3, endLine: 5 },
  severity: 'info',
  hints: ['Think about the first loop iteration.', 'Look up initial values.', 'Line 3 starts `total`.'],
  concept: 'empty input',
  area: 'errors',
  detail: 'sum of an empty list',
};

describe('parseAnalysis', () => {
  it('accepts a well-formed question', () => {
    expect(parseAnalysis(JSON.stringify(good), window)).toEqual(good);
  });

  it('accepts {"ask": false}, with or without null fields', () => {
    expect(parseAnalysis('{"ask": false}', window)).toEqual({ ask: false });
    expect(parseAnalysis({ ask: false, category: null, question: null }, window)).toEqual({ ask: false });
  });

  it('reads JSON wrapped in a code fence or a sentence', () => {
    expect(parseAnalysis('```json\n' + JSON.stringify(good) + '\n```', window)).toMatchObject({ ask: true });
    expect(parseAnalysis('Here you go: ' + JSON.stringify(good), window)).toMatchObject({ ask: true });
  });

  it('turns anything invalid into ask:false with a reason', () => {
    const cases: [unknown, string][] = [
      ['not json', 'not a JSON object'],
      [{ question: 'x' }, '"ask" is missing'],
      [{ ...good, category: 'readability' }, 'unknown category'],
      [{ ...good, question: '  ' }, 'empty question'],
      [{ ...good, question: 'x'.repeat(MAX_QUESTION_CHARS + 1) }, 'too long'],
      [{ ...good, question: 'Is this right?\n```js\nfix()\n```' }, 'code block'],
      [{ ...good, anchor: null }, 'anchor is missing'],
      [{ ...good, anchor: { startLine: 39, endLine: 41 } }, 'outside the lines shown'],
      [{ ...good, anchor: { startLine: 5, endLine: 3 } }, 'outside the lines shown'],
    ];
    for (const [raw, reason] of cases) {
      const r = parseAnalysis(raw, window);
      expect(r.ask).toBe(false);
      expect(r.ask === false && r.reason).toContain(reason);
    }
  });

  it('marks a reply that is not the JSON asked for as malformed, unlike a question Ponder discards', () => {
    expect(parseAnalysis('Sure! The code looks fine.', window)).toMatchObject({ ask: false, malformed: true });
    expect(parseAnalysis({ answer: 'x' }, window)).toMatchObject({ ask: false, malformed: true });
    expect(parseAnalysis({ ...good, anchor: null }, window)).not.toHaveProperty('malformed');
  });

  it('discards a question that talks about "the learner" instead of to them, and such hints', () => {
    const third = { ...good, question: 'What would happen if the learner kept num as a string?' };
    const r = parseAnalysis(third, window);
    expect(r.ask === false && r.reason).toContain('instead of to them');
    expect(r).not.toHaveProperty('malformed'); // a usable reply: declined, not a failure
    expect(parseAnalysis({ ...good, question: "What does the user's input look like here?" }, window).ask).toBe(false);
    const hints = parseAnalysis({ ...good, hints: ['Ask what the student expected.', 'Look at line 3.'] }, window);
    expect(hints.ask && hints.hints).toEqual(['Look at line 3.']);
  });

  it('asks the person as "you"', () => {
    expect(SYSTEM_PROMPT).toContain('"you"');
    expect(parseAnalysis({ ...good, question: 'What would your sort on line 17 do if num stayed a string?' }, window).ask).toBe(true);
  });

  it('rejects a category the learner turned off', () => {
    const r = parseAnalysis({ ...good, category: 'style' }, window, ['bug', 'edge_case']);
    expect(r.ask === false && r.reason).toContain('turned off');
    expect(parseAnalysis(good, window, ['bug', 'edge_case']).ask).toBe(true);
  });

  it('only allows anchors inside the window the model saw', () => {
    expect(parseAnalysis({ ...good, anchor: { startLine: 3, endLine: 5 } }, { startLine: 100, endLine: 249 }).ask).toBe(false);
  });

  it('keeps at most 3 usable hints and drops code blocks from them', () => {
    const r = parseAnalysis({ ...good, hints: ['a', '', '```\nfix\n```', 'b', 'c', 'd', 7] }, window);
    expect(r.ask && r.hints).toEqual(['a', 'b', 'c']);
  });

  it('keeps every question in an area: a missing or unknown one comes from the question type', () => {
    expect(parseAnalysis({ ...good, area: 'astrology' }, window)).toMatchObject({ area: 'errors' });
    expect(parseAnalysis({ ...good, category: 'complexity', area: null }, window)).toMatchObject({ area: 'algorithms' });
  });

  it('keeps the detail short, and drops one with a code block or talking about the learner', () => {
    expect(parseAnalysis({ ...good, detail: 'x'.repeat(200) }, window)).toMatchObject({ detail: 'x'.repeat(80) });
    expect(parseAnalysis({ ...good, detail: '```x```' }, window)).toMatchObject({ detail: '' });
    expect(parseAnalysis({ ...good, detail: 'the learner forgot' }, window)).toMatchObject({ detail: '' });
  });

  it('defaults severity to info and trims the concept', () => {
    const r = parseAnalysis({ ...good, severity: 'critical', concept: '  recursion  ' }, window);
    expect(r).toMatchObject({ severity: 'info', concept: 'recursion' });
  });
});

describe('ANALYSIS_SCHEMA', () => {
  it('requires every field and allows no others, as strict schemas need', () => {
    expect(Object.keys(ANALYSIS_SCHEMA.properties as object).sort()).toEqual([...(ANALYSIS_SCHEMA.required as string[])].sort());
    expect(ANALYSIS_SCHEMA.additionalProperties).toBe(false);
  });
});
