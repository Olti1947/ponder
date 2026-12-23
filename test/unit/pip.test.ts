import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Pip } from '../../src/ui/Pip';

/** Every shape in order, with its attributes sorted. The size on the page isn't part of the drawing. */
function shapes(svg: string): string[] {
  return [...svg.matchAll(/<(svg|g|path|circle|ellipse)\b([^>]*)>/g)].map(([, tag, attrs]) => {
    const skip = tag === 'svg' ? ['class', 'width', 'height', 'xmlns', 'aria-hidden'] : [];
    const list = [...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].filter(([, name]) => !skip.includes(name));
    return [tag, ...list.map(([, name, value]) => `${name}=${value}`).sort()].join(' ');
  });
}

it('Pip is drawn exactly as design/owl.py draws it (its output is in the mockups)', () => {
  const mockups = readFileSync('design/mockups.html', 'utf8');
  // The settings page's header, right before its title.
  const end = mockups.indexOf('</svg>', mockups.lastIndexOf('<svg', mockups.indexOf('>Ponder Settings</div>')));
  const design = mockups.slice(mockups.lastIndexOf('<svg', end), end);
  expect(shapes(design).length).toBeGreaterThan(25);
  expect(shapes(renderToStaticMarkup(createElement(Pip, { width: 34 })))).toEqual(shapes(design));
});
