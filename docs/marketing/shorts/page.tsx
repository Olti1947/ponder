// One short, drawn from the time: window.render(t) always gives the same picture for the same t.
// The panel is the real React component with its own CSS; Pip is design/pip-animation.html's, unchanged;
// the editors are design/mockups.html's markup, larger. The video itself is videos/<id>.json.
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Panel } from '@src/ui/panel/Panel';
import type { PanelMessage, PanelState } from '@src/ui/panel/protocol';
import { codeLensTitle } from '@src/tutor/questionState';
import { CATEGORY_LABEL, type Category } from '@src/tutor/categories';
import '@src/ui/panel/panel.css';
import '@dev/dev.css';
import './page.css';
import '@pip.css';
import pipSvg from '@pip.json';
import video from '@video';

type Pip = 'idle' | 'think' | 'ask' | 'hint' | 'yay';
interface Turn { kind: PanelMessage['kind']; label?: string; text: string; at: number; type?: [number, number] }
/** One line being written. `accept`: grey suggested text until then. */
interface Step { line: number; text: string; type: [number, number]; accept?: number }
interface EditorSpec {
  file: string;
  /** All the code from the start, or how it gets written. */
  code?: string[];
  steps?: Step[];
  label?: string;
  /** When "Done" shows. */
  done?: number;
  dim?: [number, number];
  /** Ponder's question is in this editor. */
  asks?: boolean;
}
interface Video extends Partial<EditorSpec> {
  duration: number;
  language: string;
  /** Two editors, one above the other; without it, the video itself describes the only one. */
  editors?: EditorSpec[];
  /** *stars* are the accent colour. */
  captions: { start: number; end: number; text: string }[];
  /** `phase`: how far into its animations Pip starts, e.g. to blink at the right moment. `lean`: towards the code. */
  pip: { at: number; state: Pip; phase?: number; lean?: boolean }[];
  /** Where Pip looks when idle; without it, where the design has it look. */
  gaze?: { at: number; look: 'viewer' | 'code' }[];
  /** `below`: Pip sits under the editor, larger. */
  layout?: 'below';
  /** Lines shown selected, as if just pasted. */
  pasted?: { from: number; to: number; fade: [number, number] };
  question?: { category: Category; line: number; marker: number; open: number; close?: number; text: string };
  exchange?: Turn[];
  highlight?: { at: number; lines: number[] }[];
  endCard: { at: number; status: string };
  cover: { text: string; at?: number };
}
const v = video as unknown as Video;
const q = v.question;
const split = !!v.editors;
const editors: EditorSpec[] = v.editors ?? [{ file: v.file!, code: v.code, steps: v.steps, asks: true }];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rich = (s: string) => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>').replace(/\n/g, '<br>');

const KEYWORDS: Record<string, string> = {
  JavaScript: 'async await function const let return for of if else new null true false',
  Python: 'def return for in if else not None True False import from while and or',
};
function paint(line: string): string {
  const kw = new Set(KEYWORDS[v.language].split(' '));
  return line.replace(/("[^"]*"|'[^']*')|([A-Za-z_]\w*)(?=(\()?)|(\d+)|([^\w"']+)/g, (all, str, word, call, num) => {
    const cls = str ? 's' : word ? (kw.has(word) ? 'k' : call ? 'f' : '') : num ? 'n' : '';
    return cls ? `<span class="${cls}">${esc(all)}</span>` : esc(all);
  });
}

interface Line { text: string; ghost: boolean }
/** The code at a moment, and the line being written. */
function codeAt(e: EditorSpec, t: number): { lines: Line[]; active: number; typing: boolean } {
  const lines: Line[] = (e.code ?? []).map((text) => ({ text, ghost: false }));
  let active = lines.length - 1;
  let typing = false;
  for (const { line, text, type: [a, b], accept } of e.steps ?? []) {
    if (t < a) continue;
    const lead = text.match(/^ */)![0].length; // the editor indents by itself
    const n = b > a ? lead + Math.floor((text.length - lead) * clamp((t - a) / (b - a))) : text.length;
    const ghost = accept !== undefined && t < accept;
    lines.splice(line - 1, 0, { text: text.slice(0, n), ghost });
    if (!ghost) active = line - 1;
    typing = t < b;
  }
  return { lines, active, typing };
}
function row({ text, ghost }: Line, i: number, asked: boolean, cursor: boolean): string {
  const lead = text.match(/^ */)![0];
  const code = text.slice(lead.length);
  const lens = asked ? `<div class="lens">${codeLensTitle({ category: q!.category } as Parameters<typeof codeLensTitle>[0])}</div>` : '';
  return `${lens}<div class="ln"><span class="g">${asked ? '<em class="owl">?</em>' : ''}${i + 1}</span><span>${lead}<span class="src${ghost ? ' ghost' : ''}">${ghost ? esc(code) : paint(code)}</span>${cursor ? '<u class="cursor"></u>' : ''}</span></div>`;
}

document.body.innerHTML = `
<div id="stage" class="${split ? 'split' : (v.layout ?? '')}">
  <div id="group">
    <div id="caption"></div>
    ${split ? '' : '<div id="pip"></div>'}
    ${editors.map((e) => `<div class="win">
      <div class="titlebar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span class="tab">${e.file}</span>${e.label ? `<span class="label${e.asks ? ' asks' : ''}">${e.label}</span>` : ''}</div>
      <div class="code"></div>${split && e.asks ? '<div id="pip"></div>' : ''}
    </div>`).join('')}
  </div>
  <div id="panel" class="theme-dark"></div>
  <div id="end">
    <div id="endpip"></div>
    <h1>Ponder</h1>
    <p class="tag">The AI that asks<br>you the questions.</p>
    <p class="meta"><b>${v.endCard.status}</b><br>github.com/Olti1947/ponder</p>
  </div>
</div>`;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const wins = [...document.querySelectorAll<HTMLElement>('.win')];
const root = createRoot($('#panel'));

/** Pip in a state, with its CSS animations put at an exact moment. */
function pose(el: HTMLElement, state: Pip, since: number) {
  if (el.dataset.state !== state) {
    el.dataset.state = state;
    el.className = `pip ${state}`;
    el.innerHTML = (pipSvg as Record<Pip, string>)[state];
  }
  for (const a of el.getAnimations({ subtree: true })) {
    a.pause();
    a.currentTime = Math.max(0, since) * 1000;
  }
}

/** Where Pip looks, in its drawing's units from the middle of each eye, within the range the design's states use. */
function lookAt(t: number): [number, number] {
  const look = v.gaze!.filter((g) => t >= g.at).at(-1)!.look;
  if (look === 'viewer') return [0, 1];
  const { lines, active } = codeAt(editors[0], t);
  const eyes = $('#pip').offsetLeft + $('#pip').offsetWidth / 2;
  const x = 168 + lines[active].text.length * 21.7 - eyes; // the cursor, from Pip's eyes
  const y = 470 + active * 56 - ($('#pip').offsetTop + $('#pip').offsetHeight * 0.4);
  const d = Math.hypot(x, y);
  return [(8.5 * x) / d, (8.5 * y) / d];
}
/** Moves the idle pupils: the average of the last 0.24 s, so the eyes glide when the cursor jumps. */
function gaze(t: number) {
  const n = 8;
  let x = 0;
  let y = 0;
  for (let i = 0; i < n; i++) {
    const [a, b] = lookAt(Math.max(0, t - i * 0.03));
    x += a / n;
    y += b / n;
  }
  // The idle drawing's pupils and glints are at (-8, 4) from the middle of the eyes.
  document.querySelectorAll('#pip .eyes circle').forEach((c, i) => i > 1 && c.setAttribute('transform', `translate(${x + 8} ${y - 4})`));
}

let drawn = '';
function drawPanel(t: number) {
  if (!q) return;
  const turns = v.exchange ?? [];
  const sent = turns.filter((m) => t >= m.at);
  const messages: PanelMessage[] = [
    { kind: 'ai', label: `${CATEGORY_LABEL[q.category]} · line ${q.line}`, text: q.text },
    ...sent.map(({ kind, label, text }) => ({ kind, label, text })),
  ];
  const typing = turns.find((m) => m.type && t >= m.type[0] && t < m.at);
  const done = typing ? clamp((t - typing.type![0]) / (typing.type![1] - typing.type![0])) : 0;
  const typed = typing ? typing.text.slice(0, Math.ceil(typing.text.length * done)) : '';
  const ended = sent.at(-1)?.kind === 'ok';
  const state: PanelState = {
    status: { kind: 'ready' }, sessionStartedAt: 0, hasQuestion: !ended, canAnswer: !ended, ended: ended ? 'correct' : undefined,
    checking: sent.at(-1)?.kind === 'me', hintsLeft: 3, messages,
  };
  const key = JSON.stringify([state, typed]);
  if (key === drawn) return;
  drawn = key;
  flushSync(() => root.render(<Panel state={state} now={14 * 60_000} send={() => {}} />));
  const box = document.querySelector<HTMLTextAreaElement>('#panel textarea');
  if (box && box.value !== typed) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, typed);
    flushSync(() => box.dispatchEvent(new Event('input', { bubbles: true })));
  }
}

function drawEditor(e: EditorSpec, el: HTMLElement, t: number, cover: boolean) {
  const { lines, active, typing } = codeAt(e, t);
  const waiting = !!q && !!e.asks && (cover || (t >= q.marker && t < (q.close ?? Infinity)));
  const p = v.pasted;
  const hasCursor = (e.asks ?? false) || !split;
  const code = el.querySelector<HTMLElement>('.code')!;
  const html = lines.map((l, i) => row(l, i, waiting && q!.line === i + 1, hasCursor && i === active)).join('');
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    code.innerHTML = html;
  }
  const lens = el.querySelector<HTMLElement>('.lens');
  if (lens) lens.style.height = `${44 * (cover ? 1 : ease((t - q!.marker) / 0.2))}px`;
  const lit = cover ? [] : (v.highlight?.filter((h) => t >= h.at).at(-1)?.lines ?? []);
  const selected = p && !cover ? 1 - clamp((t - p.fade[0]) / (p.fade[1] - p.fade[0])) : 0;
  el.querySelectorAll<HTMLElement>('.ln').forEach((ln, i) => {
    const n = i + 1;
    ln.classList.toggle('hl', waiting && q!.line === n);
    ln.classList.toggle('lit', lit.includes(n));
    ln.style.setProperty('--selected', p && n >= p.from && n <= p.to ? String(selected) : '0');
  });
  const cursor = el.querySelector<HTMLElement>('.cursor');
  if (cursor) cursor.style.opacity = !waiting && (typing || Math.floor(t * 2) % 2 === 0) ? '1' : '0';
  const label = el.querySelector<HTMLElement>('.label');
  if (label && e.done !== undefined) label.textContent = `${e.label}${t >= e.done && !cover ? ' · Done ✓' : ''}`;
  if (e.dim && !cover) el.style.opacity = String(1 - 0.55 * ease((t - e.dim[0]) / 0.4) * (1 - ease((t - e.dim[1]) / 0.4)));
  else el.style.opacity = '1';
}

function render(at: number, cover = false) {
  const t = cover ? (v.cover.at ?? 0) : at;
  const opened = q && !cover ? ease((t - q.open) / 0.45) * (1 - ease((t - (q.close ?? Infinity)) / 0.35)) : 0;
  $('#group').style.transform = `translateY(${(v.layout === 'below' ? 100 : 280) * (1 - opened)}px)`;

  const c = v.captions.find((x) => t >= x.start && t < x.end);
  const cap = $('#caption');
  const text = cover ? v.cover.text : (c?.text ?? '');
  if (cap.dataset.text !== text) {
    cap.dataset.text = text;
    cap.innerHTML = `<div>${rich(text)}</div>`;
  }
  // The first caption is there from the first frame; later ones rise in.
  const rise = cover || !c || c.start === 0 ? 1 : ease((t - c.start) / 0.25);
  cap.style.opacity = String(rise);
  cap.style.transform = `translateY(${18 * (1 - rise)}px)`;

  editors.forEach((e, i) => drawEditor(e, wins[i], t, cover));

  const step = v.pip.filter((s) => t >= s.at).at(-1)!;
  pose($('#pip'), cover && q ? 'ask' : step.state, cover ? 1 : t - step.at + (step.phase ?? 0));
  if (v.gaze && step.state === 'idle') gaze(cover ? 0 : t);
  const leaning = v.pip.find((p) => p.lean);
  if (leaning && !cover) {
    const back = v.pip[v.pip.indexOf(leaning) + 1].at;
    const lean = ease((t - leaning.at) / 0.5) * (1 - ease((t - back) / 0.35));
    $('#pip').style.transform = `translateY(${-14 * lean}px) scale(${1 + 0.07 * lean})`;
  } else $('#pip').style.transform = '';

  $('#panel').style.opacity = String(opened);
  $('#panel').style.transform = `translateY(${70 * (1 - opened)}px)`;
  drawPanel(t);

  $('#end').style.opacity = String(cover ? 0 : ease((t - v.endCard.at) / 0.3));
  pose($('#endpip'), 'idle', t - v.endCard.at);
}

/** What would quietly ruin a frame: code or captions cut off, or the conversation scrolled away. */
function problems(): string[] {
  const bad: string[] = [];
  for (const e of document.querySelectorAll('.src')) if (e.getBoundingClientRect().right > 940) bad.push(`code too wide: ${e.textContent}`);
  const c = $('#caption');
  const inner = c.firstElementChild as HTMLElement;
  if (inner.scrollWidth > c.clientWidth || inner.offsetHeight > c.clientHeight) bad.push(`caption too big: ${c.textContent}`);
  const pip = $('.pip').getBoundingClientRect();
  for (const e of document.querySelectorAll('.src')) {
    const r = e.getBoundingClientRect();
    if (r.right > pip.left + 20 && r.bottom > pip.top && r.top < pip.bottom - 8) bad.push(`Pip covers code: ${e.textContent}`);
  }
  const low = Math.max(...wins.map((w) => w.getBoundingClientRect().bottom));
  const panel = $('#panel').getBoundingClientRect();
  if ($('#panel').style.opacity === '1' && (low > panel.top || panel.bottom > 1521)) bad.push(`the panel doesn't fit: ${low} to ${panel.top}, ${panel.bottom}`);
  const th = document.querySelector('#panel .thread');
  if (th && th.scrollHeight > th.clientHeight + 1) bad.push(`the panel scrolls: ${th.scrollHeight} > ${th.clientHeight}`);
  return bad;
}

Object.assign(window, { render, problems });
await Promise.all(['400 20px Inter', '800 20px Inter', '400 20px "Cascadia Mono"'].map((f) => document.fonts.load(f)));
render(0);
document.body.dataset.ready = '1';
