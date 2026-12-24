// One short, drawn from the time: window.render(t) always gives the same picture for the same t.
// The panel is the real React component with its own CSS; Pip is design/pip-animation.html's, unchanged;
// the editor is design/mockups.html's markup, larger. The video itself is videos/<id>.json.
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
interface Video {
  duration: number;
  file: string;
  language: string;
  code: string[];
  /** *stars* are the accent colour. */
  captions: { start: number; end: number; text: string }[];
  pip: { at: number; state: Pip }[];
  /** Lines shown selected, as if just pasted. */
  pasted?: { from: number; to: number; fade: [number, number] };
  question?: { category: Category; line: number; marker: number; open: number; text: string };
  exchange?: Turn[];
  highlight?: { at: number; lines: number[] }[];
  endCard: { at: number; status: string };
  cover: { text: string };
}
const v = video as unknown as Video;
const q = v.question;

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
function row(line: string, i: number): string {
  const lead = line.match(/^ */)![0];
  const asked = q?.line === i + 1;
  const lens = asked ? `<div class="lens">${codeLensTitle({ category: q.category } as Parameters<typeof codeLensTitle>[0])}</div>` : '';
  const cursor = i === v.code.length - 1 ? '<u class="cursor"></u>' : '';
  return `${lens}<div class="ln"><span class="g">${asked ? '<em class="owl">?</em>' : ''}${i + 1}</span><span>${lead}<span class="src">${paint(line.trim())}</span>${cursor}</span></div>`;
}

document.body.innerHTML = `
<div id="stage">
  <div id="group">
    <div id="caption"></div>
    <div id="pip"></div>
    <div class="win">
      <div class="titlebar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span class="tab">${v.file}</span></div>
      <div class="code">${v.code.map(row).join('')}</div>
    </div>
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
const lines = [...document.querySelectorAll<HTMLElement>('.ln')];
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
  const state: PanelState = {
    status: { kind: 'ready' }, sessionStartedAt: 0, hasQuestion: true, canAnswer: true,
    checking: sent.at(-1)?.kind === 'me', hintsLeft: 3, messages,
  };
  const key = JSON.stringify([state, typed]);
  if (key === drawn) return;
  drawn = key;
  flushSync(() => root.render(<Panel state={state} now={14 * 60_000} send={() => {}} />));
  const box = $<HTMLTextAreaElement>('#panel textarea');
  if (box.value !== typed) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, typed);
    flushSync(() => box.dispatchEvent(new Event('input', { bubbles: true })));
  }
}

function render(t: number, cover = false) {
  const opened = q && !cover ? ease((t - q.open) / 0.45) : 0;
  $('#group').style.transform = `translateY(${280 * (1 - opened)}px)`;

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

  const marked = !!q && (cover || t >= q.marker);
  if (q) $('.lens').style.height = `${44 * (cover ? 1 : ease((t - q.marker) / 0.2))}px`;
  const lit = cover ? [] : (v.highlight?.filter((h) => t >= h.at).at(-1)?.lines ?? []);
  const p = v.pasted;
  const selected = p && !cover ? 1 - clamp((t - p.fade[0]) / (p.fade[1] - p.fade[0])) : 0;
  lines.forEach((el, i) => {
    const n = i + 1;
    el.classList.toggle('hl', marked && q!.line === n);
    el.classList.toggle('lit', lit.includes(n));
    el.style.setProperty('--selected', p && n >= p.from && n <= p.to ? String(selected) : '0');
  });
  $('.cursor').style.opacity = !marked && Math.floor(t * 2) % 2 === 0 ? '1' : '0';

  const step = v.pip.filter((s) => t >= s.at).at(-1)!;
  pose($('#pip'), cover ? 'ask' : step.state, cover ? 1 : t - step.at);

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
  const th = document.querySelector('#panel .thread');
  if (th && th.scrollHeight > th.clientHeight + 1) bad.push(`the panel scrolls: ${th.scrollHeight} > ${th.clientHeight}`);
  return bad;
}

Object.assign(window, { render, problems });
await Promise.all(['400 20px Inter', '800 20px Inter', '400 20px "Cascadia Mono"'].map((f) => document.fonts.load(f)));
render(0);
document.body.dataset.ready = '1';
