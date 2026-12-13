import { describe, expect, it } from 'vitest';
import { reviewLinks, reviewTurn } from '../../src/tutor/reviewLinks';

describe('reviewLinks', () => {
  it('searches the language’s official docs, then the web', () => {
    expect(reviewLinks('mutable default arguments', 'python')).toEqual([
      {
        label: 'Python docs: search for “mutable default arguments”',
        url: 'https://docs.python.org/3/search.html?q=mutable%20default%20arguments',
      },
      {
        label: 'Search the web for “python mutable default arguments”',
        url: 'https://duckduckgo.com/?q=python%20mutable%20default%20arguments',
      },
    ]);
  });

  it.each([
    ['javascript', 'https://developer.mozilla.org/en-US/search?q='],
    ['javascriptreact', 'https://developer.mozilla.org/en-US/search?q='],
    ['typescript', 'https://duckduckgo.com/?q=site%3Atypescriptlang.org%2Fdocs%20'],
    ['java', 'https://duckduckgo.com/?q=site%3Adocs.oracle.com%2Fjavase%20'],
    ['csharp', 'https://learn.microsoft.com/en-us/search/?terms='],
    ['c', 'https://duckduckgo.com/?q=site%3Aen.cppreference.com%20'],
    ['cpp', 'https://duckduckgo.com/?q=site%3Aen.cppreference.com%20'],
    ['go', 'https://pkg.go.dev/search?q='],
    ['rust', 'https://doc.rust-lang.org/std/?search='],
    ['php', 'https://www.php.net/search.php?pattern='],
  ])('knows the official docs for %s', (language, prefix) => {
    const [docs] = reviewLinks('loops', language);
    expect(docs.url.startsWith(prefix)).toBe(true);
    expect(docs.url.endsWith('loops')).toBe(true);
  });

  it('falls back to a web search for a language it doesn’t know', () => {
    expect(reviewLinks('recursion', 'elixir')).toEqual([
      { label: 'Search the web for “elixir recursion”', url: 'https://duckduckgo.com/?q=elixir%20recursion' },
    ]);
  });

  it('escapes the concept, so it can’t change the link', () => {
    const links = reviewLinks('a&b=c #x/../evil', 'python');
    for (const l of links) {
      const url = new URL(l.url);
      expect(['docs.python.org', 'duckduckgo.com']).toContain(url.hostname);
      expect(url.hash).toBe('');
    }
    expect(links[0].url).toContain('a%26b%3Dc%20%23x%2F..%2Fevil');
  });

  it('only ever links to https', () => {
    for (const lang of ['python', 'java', 'rust', 'unknown-lang']) {
      for (const l of reviewLinks('x', lang)) expect(l.url.startsWith('https://')).toBe(true);
    }
  });
});

describe('reviewTurn', () => {
  it('uses the model’s sentence on what to review, with Ponder’s links', () => {
    expect(reviewTurn({ concept: 'mutable default arguments', category: 'bug' }, 'python', 'How Python evaluates default values once.')).toEqual({
      kind: 'review',
      text: 'How Python evaluates default values once.',
      links: reviewLinks('mutable default arguments', 'python'),
    });
  });

  it('names the concept when the model gave no sentence', () => {
    expect(reviewTurn({ concept: 'bounds checking', category: 'edge_case' }, 'go').text).toBe(
      'This one’s tricky. Reading up on bounds checking should help; then come back to your code.',
    );
  });

  it('uses the question type when there is no concept either', () => {
    const t = reviewTurn({ concept: '', category: 'edge_case' }, 'go');
    expect(t.text).toContain('edge cases');
    expect(t.links[0].url).toContain('edge%20cases');
  });
});
