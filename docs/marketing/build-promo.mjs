// Builds docs/marketing/promo-video.html from promo-video.template.html, inlining Pip's SVGs and
// CSS exactly as they are in design/pip-animation.html.   npm run promo:build

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pip = readFileSync(join(here, '../../design/pip-animation.html'), 'utf8');

// Pip's states: the JSON object after "const F=".
const start = pip.indexOf('const F=') + 'const F='.length;
let depth = 0, end = start, inString = false;
for (let i = start; i < pip.length; i++) {
  const c = pip[i];
  if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
  if (c === '"') inString = true;
  else if (c === '{') depth++;
  else if (c === '}' && --depth === 0) { end = i + 1; break; }
}
const all = JSON.parse(pip.slice(start, end));
const states = Object.fromEntries(['idle', 'think', 'ask', 'hint', 'yay'].map((k) => [k, all[k].replace('width="200.0" height="220.0" ', '')]));

// Pip's rules and keyframes: from ".owlbody{" up to the reduced-motion rule, unchanged.
const cssStart = pip.indexOf('.owlbody{');
const cssEnd = pip.indexOf('@media (prefers-reduced-motion:reduce){*{animation:none!important}}') + '@media (prefers-reduced-motion:reduce){*{animation:none!important}}'.length;
const css = pip.slice(cssStart, cssEnd);

const template = readFileSync(join(here, 'promo-video.template.html'), 'utf8');
const html = template.replace('__PIP_CSS__', () => css).replace('__PIP_JSON__', () => JSON.stringify(states).replace(/<\//g, '<\\/'));
writeFileSync(join(here, 'promo-video.html'), html);
console.log(`Built ${join(here, 'promo-video.html')}`);
