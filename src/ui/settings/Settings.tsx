// The settings page (SPEC §10b; design/mockups.html, `.set`). Shows the state the extension sends
// and sends back what the learner changed; it keeps no settings of its own.

import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { KEY_VENDORS, KeyVendor, PROVIDERS } from '../../llm/vendors';
import { FREQUENCY_PRESETS, normalizeBaseUrl, Preset, presetFor, ProviderSetting, Timing } from '../../settings';
import { allowedCategories, Category, CATEGORY_GROUPS, Group, GROUPS } from '../../tutor/categories';
import { Depth, DEPTH_LABEL, DEPTHS, DepthSetting } from '../../tutor/depth';
import { estimateLabel } from '../../tutor/estimate';
import { SELF_LEVEL_LABEL } from '../../tutor/learnerProfile';
import { currentPreset, PAGE_PRESET_LABEL, PAGE_PRESETS, PagePreset, PRESET_VALUES } from '../../tutor/presets';
import { MAX_GOAL_CHARS } from '../../tutor/sessionGoal';
import { Pip } from '../pip/Pip';
import { Mascot, MASCOTS } from '../pip/pipState';
import type { FromSettings, SettingsState } from './protocol';

type Send = (msg: FromSettings) => void;

const GROUP_VIEW: Readonly<Record<Group, { icon: string; name: string; about: string }>> = {
  bugs: { icon: '🐞', name: 'Bugs', about: 'Spot problems before they bite' },
  depth: { icon: '🧠', name: 'Depth', about: 'Do you understand why it works?' },
  performance: { icon: '⚡', name: 'Performance', about: 'Speed and memory trade-offs' },
  testing: { icon: '🧪', name: 'Testing', about: 'What would you test here?' },
  advice: { icon: '💡', name: 'Advice', about: 'Make it cleaner and more idiomatic' },
  style: { icon: '✏️', name: 'Style', about: 'Formatting and conventions' },
};

const CHIP_LABEL: Readonly<Record<Category, string>> = {
  bug: 'Bug spotting',
  security: 'Security',
  edge_case: 'Edge cases',
  concept: 'Concepts',
  prediction: 'Predict output',
  complexity: 'Complexity',
  performance: 'Performance',
  testing: 'Testing',
  design: 'Design',
  naming: 'Naming',
  idiom: 'Idioms',
  style: 'Style',
};

/** What each depth asks, who it suits, and an example. The examples are about the same code, so they compare. */
const DEPTH_ABOUT: Readonly<Record<Depth, { asks: ReactNode; example: string }>> = {
  use: {
    asks: (
      <>
        Asks <i>what</i> your code does and how to use it. Good when a language or library is new to you.
      </>
    ),
    example: 'What does “seen” contain after this loop?',
  },
  reason: {
    asks: (
      <>
        Asks <i>why</i> it works and why you chose it, not just what it does. Good once the basics feel familiar.
      </>
    ),
    example: 'Why did you use a set for “seen” here, and not a list?',
  },
  internals: {
    asks: (
      <>
        Asks what happens <i>underneath</i>: memory, the runtime or the library. Good when you want the full picture.
      </>
    ),
    example: 'How does a set find “word” without checking every item?',
  },
};

const MASCOT_LABEL: Readonly<Record<Mascot, string>> = { animated: 'Animated', static: 'Static', off: 'Off' };
const MASCOT_ABOUT: Readonly<Record<Mascot, string>> = {
  animated: 'Reacts in the side panel, for a moment at a time.',
  static: 'Changes pose in the side panel, without moving.',
  off: 'Hidden everywhere.',
};

export function Settings({ state, send }: { state: SettingsState; send: Send }) {
  const { settings, declared, goal } = state;
  return (
    <main className="set">
      <header className="sec top">
        {settings.mascot !== 'off' && <Pip width={40} />}
        <div className="title">
          <h1>Ponder Settings</h1>
          <p className="sub">
            Changes apply right away · Profile:{' '}
            <button type="button" className="link" title="Change your level" onClick={() => send({ type: 'setLevel' })}>
              {declared ? SELF_LEVEL_LABEL[declared] : 'Set your level'}
            </button>
          </p>
        </div>
      </header>

      <Presets state={state} send={send} />

      <Frequency state={state} send={send} />
      <QuestionTypes state={state} send={send} />

      <div className="sec two">
        <DepthLevel state={state} send={send} />
        <Model state={state} send={send} />
      </div>

      <div className="sec three">
        <section aria-labelledby="set-hints">
          <h2 id="set-hints">⑤ Hints</h2>
          <div className="row">
            <span id="set-full">Show the fix after your last answer</span>
            <Toggle labelledBy="set-full" on={settings.allowFullSolutions} onChange={(on) => send({ type: 'fullSolutions', on })} />
          </div>
        </section>
        <section aria-labelledby="set-goal">
          <h2 id="set-goal">Session goal</h2>
          <TextSetting
            labelledBy="set-goal"
            value={goal ?? ''}
            placeholder="e.g. I'm learning recursion"
            maxLength={MAX_GOAL_CHARS}
            onCommit={(text) => send({ type: 'goal', goal: text })}
          />
        </section>
        <section aria-labelledby="set-pip">
          <h2 id="set-pip">Pip, the owl</h2>
          <Segments
            label="Pip, the owl"
            options={MASCOTS.map((m) => ({ value: m, label: MASCOT_LABEL[m] }))}
            value={settings.mascot}
            onPick={(m) => send({ type: 'mascot', mascot: m })}
          />
          <p className="sub about">{MASCOT_ABOUT[settings.mascot]}</p>
        </section>
      </div>
      <p className="sec sub">
        Languages and excluded files are in{' '}
        <button type="button" className="link" onClick={() => send({ type: 'allSettings' })}>
          VS Code's settings
        </button>
        .
      </p>
    </main>
  );
}

const PRESET_ABOUT: Readonly<Record<PagePreset, string>> = {
  gentle: 'A few questions on the basics, with plenty of quiet.',
  balanced: 'A steady rhythm that adapts to you. A good start.',
  challenge: 'More questions, on more topics, that dig deeper.',
};

const DEPTH_FACT: Readonly<Record<DepthSetting, string>> = {
  auto: 'Goes deeper as you improve',
  use: 'Asks what your code does',
  reason: 'Asks why it works',
  internals: 'Asks what happens underneath',
};

/** What a preset sets, read from its values so the card can't say something else. */
const PRESET_FACTS = PAGE_PRESETS.map((id) => {
  const { frequency, mutedCategories, depth } = PRESET_VALUES[id];
  const groups = GROUPS.filter((g) => CATEGORY_GROUPS[g].some((c) => !mutedCategories.includes(c)));
  return {
    id,
    facts: [estimateLabel(FREQUENCY_PRESETS[frequency]), groups.map((g) => GROUP_VIEW[g].name).join(', '), DEPTH_FACT[depth]],
  };
});

function Presets({ state, send }: { state: SettingsState; send: Send }) {
  const preset = currentPreset(state.settings);
  return (
    <section className="sec" aria-labelledby="set-presets">
      <h2 className="lead" id="set-presets">
        How should Ponder ask?
      </h2>
      <p className="sub">
        {preset
          ? 'Pick a style. It sets the frequency, question types and depth below, and you can still change each one.'
          : 'You’re using your own mix. Picking a style replaces the frequency, question types and depth below.'}
      </p>
      <div className="presets" role="group" aria-labelledby="set-presets">
        {PRESET_FACTS.map(({ id, facts }) => (
          <button
            key={id}
            type="button"
            className={`preset${id === preset ? ' on' : ''}`}
            aria-pressed={id === preset}
            onClick={() => send({ type: 'preset', preset: id })}
          >
            <span className="row">
              <b>{PAGE_PRESET_LABEL[id]}</b>
              {id === preset && <span className="chip on">✓ In use</span>}
            </span>
            <span>{PRESET_ABOUT[id]}</span>
            <span className="facts sub">
              {facts.map((f) => (
                <span key={f}>{f}</span>
              ))}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

const FREQUENCIES: readonly Preset[] = ['low', 'medium', 'high'];
const FREQUENCY_NAME: Readonly<Record<Preset, string>> = { low: 'Low', medium: 'Medium', high: 'High' };

function Frequency({ state, send }: { state: SettingsState; send: Send }) {
  const { frequency, timing, mutedCategories } = state.settings;
  // While a slider moves, the estimate and "How often" follow it; the setting is written when it is let go.
  const [draft, setDraft] = useState<Partial<Timing>>({});
  useEffect(() => setDraft({}), [frequency, timing.pauseMs, timing.minChangedLines, timing.cooldownMs]);
  const now = { ...timing, ...draft };
  const { pauseMs, minChangedLines, cooldownMs } = now;
  const estimate = useMemo(
    () => estimateLabel({ pauseMs, minChangedLines, cooldownMs }),
    [pauseMs, minChangedLines, cooldownMs],
  );
  const silent = allowedCategories(mutedCategories).length === 0;
  const moving = Object.keys(draft).length > 0;
  const preset = moving ? presetFor(now) : frequency === 'custom' ? undefined : frequency;
  /** Sliding back to a preset's timing picks that preset again, instead of leaving it on Custom. */
  const commit = (change: Partial<Timing>, msg: FromSettings) => {
    const back = presetFor({ ...timing, ...change });
    send(back ? { type: 'frequency', frequency: back } : msg);
  };
  return (
    <section className="sec" aria-labelledby="set-frequency">
      <div className="sh">
        <h2 id="set-frequency">① Frequency</h2>
        <output className="estimate">{silent ? 'No questions: every type is off' : estimate}</output>
      </div>
      <div className="three">
        <div className="often">
          <span className="sub">How often</span>
          <Segments
            label="How often"
            options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_NAME[f] }))}
            value={preset}
            onPick={(f) => send({ type: 'frequency', frequency: f })}
          />
          <span className="sub">{preset ? 'Sets the wait and the gap' : <b>Custom: your own timing</b>}</span>
        </div>
        <Slider
          label="Wait after I stop typing"
          min={3}
          max={30}
          step={1}
          value={timing.pauseMs / 1000}
          text={(v) => `${v} s`}
          ends={['3 s', '30 s']}
          onMove={(v) => setDraft({ pauseMs: v * 1000 })}
          onCommit={(value) => commit({ pauseMs: value * 1000 }, { type: 'timing', key: 'pauseSeconds', value })}
        />
        <Slider
          label="Minimum gap between questions"
          min={1}
          max={15}
          step={0.5}
          value={timing.cooldownMs / 60_000}
          text={(v) => `${v} min`}
          ends={['1 min', '15 min']}
          onMove={(v) => setDraft({ cooldownMs: v * 60_000 })}
          onCommit={(value) => commit({ cooldownMs: value * 60_000 }, { type: 'timing', key: 'cooldownMinutes', value })}
        />
      </div>
    </section>
  );
}

interface SliderProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: (value: number) => string;
  ends: [string, string];
  /** While it moves. */
  onMove: (value: number) => void;
  /** Once, when it is let go (or on each key press). */
  onCommit: (value: number) => void;
}

function Slider({ label, min, max, step, value, text, ends, onMove, onCommit }: SliderProps) {
  const [draft, setDraft] = useState<number>();
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => setDraft(undefined), [value]);
  // React's onChange is the browser's `input` event; the browser's `change` means "let go".
  useEffect(() => {
    const el = input.current;
    const done = () => commit.current(Number(el!.value));
    el?.addEventListener('change', done);
    return () => el?.removeEventListener('change', done);
  }, []);
  const shown = draft ?? value;
  // A value set in settings.json can lie outside the slider: the knob stops at the end, the text is exact.
  const at = Math.min(100, Math.max(0, ((shown - min) / (max - min)) * 100));
  return (
    <label className="slide">
      <span className="sub">{label}</span>
      <input
        ref={input}
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-valuetext={text(shown)}
        style={{ '--at': `${at}%` } as React.CSSProperties}
        onChange={(e) => {
          const v = Number(e.target.value);
          setDraft(v);
          onMove(v);
        }}
      />
      <span className="ends sub">
        <span>{ends[0]}</span>
        <b>{text(shown)}</b>
        <span>{ends[1]}</span>
      </span>
    </label>
  );
}

function QuestionTypes({ state, send }: { state: SettingsState; send: Send }) {
  const { mutedCategories, categoryPriority } = state.settings;
  const [dragging, setDragging] = useState<Group>();
  /** The order while dragging, or until the extension confirms the new one. */
  const [draft, setDraft] = useState<Group[]>();
  const saved = categoryPriority.join();
  useEffect(() => setDraft(undefined), [saved]);
  const order = draft ?? categoryPriority;

  const handles = useRef(new Map<Group, HTMLButtonElement>());
  const refocus = useRef<Group>(undefined);
  // Moving a card moves its element, which can drop the focus: put it back on the handle.
  useEffect(() => {
    if (refocus.current) handles.current.get(refocus.current)?.focus();
    refocus.current = undefined;
  }, [order.join()]);

  const moved = (group: Group, to: number): Group[] => {
    const rest = order.filter((g) => g !== group);
    return [...rest.slice(0, to), group, ...rest.slice(to)];
  };
  const byKey = (group: Group, step: number) => {
    const to = order.indexOf(group) + step;
    if (to < 0 || to >= order.length) return;
    const next = moved(group, to);
    refocus.current = group;
    setDraft(next);
    send({ type: 'priority', order: next });
  };

  return (
    <section className="sec" aria-labelledby="set-types">
      <div className="sh">
        <h2 id="set-types">② Question types</h2>
        <span className="aside">drag ⠿ to change priority</span>
      </div>
      <ol className="cats">
        {order.map((group, i) => {
          const { icon, name, about } = GROUP_VIEW[group];
          const types = CATEGORY_GROUPS[group];
          const on = types.some((c) => !mutedCategories.includes(c));
          return (
            <li
              key={group}
              className={`cat${on ? ' on' : ''}${dragging === group ? ' dragging' : ''}`}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                if (dragging !== group) setDraft(moved(dragging, i));
              }}
              onDrop={(e) => {
                if (!dragging) return;
                e.preventDefault();
                if (order.join() !== saved) send({ type: 'priority', order });
                setDragging(undefined);
              }}
            >
              <div className="row">
                <span className="name">
                  <button
                    type="button"
                    className="grip"
                    draggable
                    ref={(el) => {
                      if (el) handles.current.set(group, el);
                      else handles.current.delete(group);
                    }}
                    title="Drag, or press the arrow keys, to change priority"
                    aria-label={`${name}: priority ${i + 1} of ${order.length}. Press the arrow keys to move it.`}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', group);
                      const card = e.currentTarget.closest('li');
                      if (card) e.dataTransfer.setDragImage(card, 12, 12);
                      setDragging(group);
                    }}
                    onDragEnd={(e) => {
                      setDragging(undefined);
                      // Dropped outside the list, or Escape: back to the saved order.
                      if (e.dataTransfer.dropEffect === 'none') setDraft(undefined);
                    }}
                    onKeyDown={(e) => {
                      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
                      if (step === undefined) return;
                      e.preventDefault();
                      byKey(group, step);
                    }}
                  >
                    ⠿
                  </button>
                  <span aria-hidden="true">{icon}</span>
                  <b id={`set-group-${group}`}>{name}</b>
                </span>
                <Toggle labelledBy={`set-group-${group}`} on={on} onChange={(next) => send({ type: 'group', group, on: next })} />
              </div>
              <p className="sub">{about}</p>
              {/* A group of one type has nothing to pick: its toggle says it all. */}
              {types.length > 1 &&
                types.map((c) => {
                  const active = !mutedCategories.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`chip${active ? ' on' : ''}`}
                      aria-pressed={active}
                      onClick={() => send({ type: 'category', category: c, on: !active })}
                    >
                      {CHIP_LABEL[c]}
                    </button>
                  );
                })}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function DepthLevel({ state, send }: { state: SettingsState; send: Send }) {
  const { depth } = state.settings;
  const auto = depth === 'auto';
  const now = auto ? state.autoDepth : depth;
  return (
    <section aria-labelledby="set-depth">
      <h2 id="set-depth">③ Depth level</h2>
      <Segments
        label="Depth level"
        options={DEPTHS.map((d) => ({ value: d, label: DEPTH_LABEL[d] }))}
        value={now}
        onPick={(d) => send({ type: 'depth', depth: d })}
      />
      {now ? (
        <div className="about sub">
          <p>{DEPTH_ABOUT[now].asks}</p>
          <p className="example">
            <b>Example:</b> {DEPTH_ABOUT[now].example}
          </p>
        </div>
      ) : (
        <p className="about sub">How deep questions go. Ponder picks a level once you set yours or answer a few questions, or pick one here.</p>
      )}
      <div className="row">
        <span className="sub">
          <b id="set-auto">Auto</b> starts from your level and goes deeper as your answers improve, or easier when they show you need practice.
        </span>
        <Toggle
          labelledBy="set-auto"
          on={auto}
          onChange={(on) => send({ type: 'depth', depth: on ? 'auto' : (state.autoDepth ?? 'reason') })}
        />
      </div>
    </section>
  );
}

const SHORT_NAME: Readonly<Record<KeyVendor, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Gemini',
  deepseek: 'DeepSeek',
  openaiCompatible: 'Custom endpoint',
};

function Model({ state, send }: { state: SettingsState; send: Send }) {
  const { settings, checking, providers, active, copilotModels, savedKeys } = state;
  const id = settings.provider === 'auto' ? active : settings.provider;
  const choice = providers.find((p) => p.current);
  const model = (id && settings.models[id]) ?? '';
  const copilot = [...new Set([...copilotModels, ...(model ? [model] : [])])];
  return (
    <section aria-labelledby="set-model">
      <h2 id="set-model">④ Model</h2>
      <label className="field">
        <span className="sub">Provider</span>
        <select value={settings.provider} onChange={(e) => send({ type: 'provider', provider: e.target.value as ProviderSetting })}>
          {providers.map((p) => (
            <option key={p.setting} value={p.setting}>
              {p.label} · {p.status}
            </option>
          ))}
        </select>
      </label>
      {choice && !choice.ready && (
        <p className="warn">
          {choice.setting === 'auto'
            ? 'No model is ready. Sign in to GitHub Copilot (free), or set a key.'
            : `${choice.label} isn't ready: ${choice.status}.`}
        </p>
      )}
      {id === 'openaiCompatible' && (
        <div className="field">
          <span className="sub" id="set-url">
            Endpoint
          </span>
          <TextSetting
            labelledBy="set-url"
            value={settings.compatibleBaseUrl}
            placeholder="http://localhost:11434/v1"
            maxLength={500}
            check={(url) => (normalizeBaseUrl(url) ? undefined : 'Enter an http:// or https:// URL.')}
            onCommit={(url) => send({ type: 'baseUrl', url })}
          />
        </div>
      )}
      {id && (
        <div className="field">
          <span className="sub" id="set-model-id">
            Model
          </span>
          {id === 'copilot' ? (
            <select aria-labelledby="set-model-id" value={model} onChange={(e) => send({ type: 'model', provider: id, model: e.target.value })}>
              <option value="">Default (a small, cheap one)</option>
              {copilot.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          ) : (
            <TextSetting
              key={id}
              labelledBy="set-model-id"
              value={model}
              placeholder={PROVIDERS[id].defaultModel ?? 'e.g. llama3.2'}
              maxLength={200}
              onCommit={(m) => send({ type: 'model', provider: id, model: m })}
            />
          )}
        </div>
      )}
      <div className="keys">
        <span className="sub">API keys{checking ? ': checking…' : savedKeys ? '' : ': your keychain can’t be read'}</span>
        {savedKeys &&
          KEY_VENDORS.map((v) => {
            const has = savedKeys.includes(v);
            return (
              <span key={v} className={`chip${has ? ' on' : ''}`} title={has ? 'Key saved' : 'No key'}>
                {SHORT_NAME[v]}
                {has ? ' ✓' : <span className="sr"> (no key)</span>}
              </span>
            );
          })}
        <span className="actions">
          <button type="button" className="link" onClick={() => send({ type: 'setApiKey' })}>
            Set a key
          </button>
          {savedKeys && savedKeys.length > 0 && (
            <button type="button" className="link" onClick={() => send({ type: 'clearApiKey' })}>
              Remove a key
            </button>
          )}
        </span>
      </div>
    </section>
  );
}

interface TextSettingProps {
  labelledBy: string;
  value: string;
  placeholder: string;
  maxLength: number;
  /** An error for a non-empty value; it isn't sent while there is one. */
  check?: (value: string) => string | undefined;
  onCommit: (value: string) => void;
}

/** A text field that saves on Enter or when the learner leaves it; Escape puts the old text back. */
function TextSetting({ labelledBy, value, placeholder, maxLength, check, onCommit }: TextSettingProps) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setText(value);
    setError(undefined);
  }, [value]);
  const commit = () => {
    const next = text.trim();
    const problem = next ? check?.(next) : undefined;
    setError(problem);
    if (!problem && next !== value) onCommit(next);
  };
  return (
    <>
      <input
        type="text"
        aria-labelledby={labelledBy}
        aria-invalid={error !== undefined}
        value={text}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            setText(value);
            setError(undefined);
          }
        }}
      />
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function Toggle({ on, labelledBy, onChange }: { on: boolean; labelledBy: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" className={`tg${on ? ' on' : ''}`} aria-checked={on} aria-labelledby={labelledBy} onClick={() => onChange(!on)} />
  );
}

interface SegmentsProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  /** None is lit when undefined. */
  value: T | undefined;
  onPick: (value: T) => void;
}

function Segments<T extends string>({ label, options, value, onPick }: SegmentsProps<T>) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'on' : ''} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
