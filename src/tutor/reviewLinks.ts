// What to review after the last answer still wasn't right, with links Ponder builds itself.
// Pure: no `vscode`. The model never writes these links: a model can make up URLs that look
// right and lead nowhere, or somewhere unsafe. Only the concept and the language go into them,
// never the code or the answer.

import { Category } from './categories';

export interface ReviewLink {
  label: string;
  /** Always https, to a fixed site; the concept is escaped into the query. */
  url: string;
}

export interface ReviewTurn {
  kind: 'review';
  text: string;
  links: ReviewLink[];
}

interface Docs {
  name: string;
  search: (q: string) => string;
}

const q = encodeURIComponent;
/** A web search limited to one documentation site, for docs without a search page of their own. */
const siteSearch = (site: string) => (query: string) => `https://duckduckgo.com/?q=${q(`site:${site} `)}${q(query)}`;

const MDN: Docs = { name: 'MDN', search: (s) => `https://developer.mozilla.org/en-US/search?q=${q(s)}` };
// cppreference's own search page answers 404 to automated checks: a site search is reliable.
const CPPREFERENCE: Docs = { name: 'cppreference', search: siteSearch('en.cppreference.com') };
const TYPESCRIPT: Docs = { name: 'TypeScript docs', search: siteSearch('typescriptlang.org/docs') };

/** Official documentation per VS Code language ID. */
const DOCS: Readonly<Record<string, Docs>> = {
  python: { name: 'Python docs', search: (s) => `https://docs.python.org/3/search.html?q=${q(s)}` },
  javascript: MDN,
  javascriptreact: MDN,
  typescript: TYPESCRIPT,
  typescriptreact: TYPESCRIPT,
  java: { name: 'Java docs', search: siteSearch('docs.oracle.com/javase') },
  csharp: { name: 'Microsoft Learn', search: (s) => `https://learn.microsoft.com/en-us/search/?terms=${q(s)}` },
  c: CPPREFERENCE,
  cpp: CPPREFERENCE,
  go: { name: 'Go docs', search: (s) => `https://pkg.go.dev/search?q=${q(s)}` },
  rust: { name: 'Rust docs', search: (s) => `https://doc.rust-lang.org/std/?search=${q(s)}` },
  php: { name: 'PHP manual', search: (s) => `https://www.php.net/search.php?pattern=${q(s)}` },
  kotlin: { name: 'Kotlin docs', search: siteSearch('kotlinlang.org/docs') },
  swift: { name: 'Swift docs', search: siteSearch('docs.swift.org') },
  ruby: { name: 'Ruby docs', search: siteSearch('docs.ruby-lang.org') },
};

/** What to look up when the model gave no concept: the question type, as a topic. */
const CATEGORY_TOPIC: Readonly<Record<Category, string>> = {
  bug: 'debugging',
  security: 'secure coding',
  edge_case: 'edge cases',
  concept: 'programming concepts',
  prediction: 'tracing code execution',
  complexity: 'time complexity',
  performance: 'performance',
  testing: 'unit testing',
  design: 'code design',
  naming: 'naming conventions',
  idiom: 'idiomatic code',
  style: 'code style',
};

/** The language's official docs (if Ponder knows them), then a web search. */
export function reviewLinks(concept: string, languageId: string): ReviewLink[] {
  const links: ReviewLink[] = [];
  const docs = DOCS[languageId];
  if (docs) links.push({ label: `${docs.name}: search for “${concept}”`, url: docs.search(concept) });
  const web = `${languageId} ${concept}`;
  links.push({ label: `Search the web for “${web}”`, url: `https://duckduckgo.com/?q=${q(web)}` });
  return links;
}

/**
 * The "Worth reviewing" message: the model's sentence on what to review if it gave one
 * (checked like any feedback), else the concept; and Ponder's links.
 */
export function reviewTurn(question: { concept: string; category: Category }, languageId: string, sentence?: string): ReviewTurn {
  const topic = question.concept.trim() || CATEGORY_TOPIC[question.category];
  return {
    kind: 'review',
    text: sentence ?? `This one’s tricky. Reading up on ${topic} should help; then come back to your code.`,
    links: reviewLinks(topic, languageId),
  };
}
