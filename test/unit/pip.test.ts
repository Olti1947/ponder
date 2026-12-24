import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PanelMessage, PanelState } from '../../src/ui/panel/protocol';
import { Pip } from '../../src/ui/pip/Pip';
import { panelPip, PipState } from '../../src/ui/pip/pipState';

/** Every shape and text in order, with its attributes sorted. The size on the page isn't part of the drawing. */
function shapes(svg: string): string[] {
  return [...svg.matchAll(/<(svg|g|path|circle|ellipse|rect|line|text)\b([^>]*)>([^<]*)/g)].map(([, tag, attrs, text]) => {
    const skip = tag === 'svg' ? ['class', 'width', 'height', 'xmlns', 'aria-hidden'] : [];
    const list = [...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].filter(([, name]) => !skip.includes(name));
    return [tag, ...list.map(([, name, value]) => `${name}=${value}`).sort(), text.trim()].join(' ');
  });
}
const drawn = (state?: PipState) => shapes(renderToStaticMarkup(createElement(Pip, { width: 44, state })));

describe('Pip is drawn exactly as design/owl.py draws it', () => {
  const page = readFileSync('design/pip-animation.html', 'utf8');
  /** The generated SVG of a state, a JSON string in the page's `F` table. */
  const design = (state: string) => {
    const found = page.match(new RegExp(`"${state}": ("<svg(?:[^"\\\\]|\\\\.)*")`));
    return shapes(JSON.parse(found![1]) as string);
  };

  it.each(['idle', 'think', 'ask', 'hint', 'yay', 'snooze'] as const)('%s', (state) => {
    expect(design(state).length).toBeGreaterThan(20);
    expect(drawn(state)).toEqual(design(state));
  });

  it('portrait (the settings header in the mockups)', () => {
    const mockups = readFileSync('design/mockups.html', 'utf8');
    const end = mockups.indexOf('</svg>', mockups.lastIndexOf('<svg', mockups.indexOf('>Ponder Settings</div>')));
    expect(drawn()).toEqual(shapes(mockups.slice(mockups.lastIndexOf('<svg', end), end)));
  });
});

describe('animations (CLAUDE.md: under 1 second)', () => {
  const css = readFileSync('src/ui/pip/pip.css', 'utf8');

  it('each plays within a second, except the blink and the thinking dots', () => {
    const all = [...css.matchAll(/animation: pip-([\w-]+) ([^;]+);/g)];
    expect(all.length).toBeGreaterThan(7);
    for (const [, name, value] of all) {
      if (name === 'blink' || name === 'dot') continue;
      expect(value, name).not.toContain('infinite');
      const [duration, delay = 0] = [...value.matchAll(/(?<![\w.(,])(\.?\d*\.?\d+)s\b/g)].map((m) => Number(m[1]));
      const times = Number(value.match(/ (\d+)(?: |$)/)?.[1] ?? 1);
      expect(duration * times + delay, name).toBeLessThan(1);
    }
  });

  it('stops for reduced motion, from the system and from VS Code', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[^}]*animation: none !important/);
    expect(css).toMatch(/\.vscode-reduce-motion[^}]*animation: none !important/);
  });
});

describe('panelPip', () => {
  const at = (more: Partial<PanelState>): PanelState => ({
    status: { kind: 'ready' },
    messages: [],
    hasQuestion: false,
    canAnswer: false,
    checking: false,
    hintsLeft: 0,
    ...more,
  });
  const msg = (kind: PanelMessage['kind']): PanelMessage => ({ kind, text: '…' });

  it('watches, thinks, and sleeps while Ponder is off', () => {
    expect(panelPip(at({}))).toEqual({ state: 'idle' });
    expect(panelPip(at({ thinking: true }))).toEqual({ state: 'think' });
    expect(panelPip(at({ checking: true, canAnswer: true, messages: [msg('ai'), msg('me')] }))).toEqual({ state: 'think' });
    expect(panelPip(at({ status: { kind: 'off' }, thinking: true }))).toEqual({ state: 'snooze' });
  });

  it('asks while a new question waits, and only then', () => {
    expect(panelPip(at({ canAnswer: true, messages: [msg('ai')] }))).toEqual({ state: 'ask' });
    expect(panelPip(at({ canAnswer: false, messages: [msg('ai')] }))).toEqual({ state: 'idle' });
  });

  it('holds the bulb for a hint, and knows which one', () => {
    expect(panelPip(at({ canAnswer: true, messages: [msg('ai'), msg('hint')] }))).toEqual({ state: 'hint', hint: 1 });
    expect(panelPip(at({ canAnswer: true, messages: [msg('ai'), msg('hint'), msg('hint')] }))).toEqual({ state: 'hint', hint: 2 });
  });

  it('goes back to watching after a verdict: the reaction is next to it', () => {
    for (const kind of ['ok', 'partly', 'ai'] as const) {
      expect(panelPip(at({ canAnswer: true, messages: [msg('ai'), msg('me'), msg(kind)] }))).toEqual({ state: 'idle' });
    }
  });
});
