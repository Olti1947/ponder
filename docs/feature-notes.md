# Ponder: features users might not notice

Notes for the video tutorial. Each entry is something a learner won't discover by just
using Ponder: a shortcut, a hidden setting, or behaviour that explains why Ponder did (or
didn't) ask. Updated with every PR that adds such a feature.

**Status:** ✅ in `develop` · 🔄 in an open PR · 🕒 planned. Tick **Video** once it's covered.

## A question in the editor

| Feature | How to use it | Status | Video |
|---|---|---|---|
| The "?" in the margin | An orange "?" and a tinted line mark the question; a wavy underline shows the lines it's about. | ✅ | ☐ |
| Read it without clicking | Hover over the underlined lines, or over the CodeLens above them, to read the question. | ✅ | ☐ |
| It follows your code | Type above the question and it moves with the code; change the lines it's about and it goes away. It survives Save As, renaming the file and changing its language. | ✅ | ☐ |
| Dismiss | Click **Dismiss** above the code. Three dismissals in a row make Ponder wait twice as long between questions; asking for a question, accepting an offer or opening one resets the count. | ✅ | ☐ |
| The Ponder panel | The 🦉 icon in the activity bar opens Ponder's panel with the waiting question, **Show in code** and **Dismiss**. You can drag it to the other sidebar. | 🔄 step 4b | ☐ |
| Badge on the icon | A "1" on the 🦉 icon means a question is waiting. The panel never opens by itself. The badge appears once you've opened the panel in that session; before that, the status bar shows "1 question". | 🔄 step 4b | ☐ |
| Ask now opens the panel | After **Ask about this code now**, or clicking "Ready for a question?", the panel opens beside your code with the question, and you can keep typing. | 🔄 step 4b | ☐ |
| The panel tells you what's wrong | With no question, the panel says how to ask, or that Ponder is off (**Turn on**), or that it needs a model (**Set up**). | 🔄 step 4b | ☐ |
| Open the question | Click the CodeLens or `🦉 Ponder · 1 question` in the status bar: the panel opens beside your code and your cursor stays where it was. | 🔄 step 4b | ☐ |
| Answer in the panel | Type in the box and press Enter (Shift+Enter for a new line). Ponder says whether you're right, partly right or not yet, and may ask a follow-up. Up to 3 answers per question. | 🔄 step 5 | ☐ |
| Hints don't cost anything | **Hint** shows the next of up to 3 hints: a nudge, the concept to look up, then the exact spot. Never the fix. | 🔄 step 5 | ☐ |
| Minimize and close | **−** in the panel's title bar hides it; the question stays (margin, status bar, badge). **×** asks first when a question is waiting, because closing dismisses it. | 🔄 step 5 | ☐ |
| Long answers | The answer box grows as you write, up to about 6 lines; Shift+Enter starts a new line. | 🔄 step 5 | ☐ |
| Answering holds new questions | While you're working on a question (you answered or took a hint), Ponder won't ask a new one by itself, so your conversation isn't replaced. Ask now still asks. | 🔄 step 5 | ☐ |
| "I don't know" is a fine answer | Ponder says so, suggests **Hint** if hints are left, and asks a smaller question. | 🔄 step 5 | ☐ |
| Worth reviewing | Three answers without a correct one: Ponder suggests what to read up on, with links to the language's docs and a web search. Click a link to open it in your browser. | 🔄 step 5 | ☐ |
| No reworded repeats | Ponder won't ask about the same thing twice in a session, even reworded, while the bug is still there. To get it back on purpose, select those lines and press `Ctrl+Alt+P`. | 🔄 step 5 | ☐ |
| Back to the code | When a question is done, **Back to the code** closes the panel and puts you back at the question's lines; **Ask me another** asks about the same file. | 🔄 step 5 | ☐ |
| Not now | **Not now** in the panel dismisses the question, like Dismiss above the code. | 🔄 step 5 | ☐ |
| I disagree | Think Ponder judged your answer wrongly? Click **I disagree with this assessment**: the result is marked as disputed. | 🔄 step 5 | ☐ |
| Show me the fix | `ponder.allowFullSolutions` (off by default): after your last answer, the feedback may show the fix in one line. | 🔄 step 5 | ☐ |
| Jump to the question | Click `🦉 Ponder · 1 question` in the status bar to bring the question's lines into view. | ✅ | ☐ |

## Asking on demand

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Ask right now | **Ponder: Ask about this code now** skips the pause, threshold and cooldown. | ✅ | ☐ |
| Keyboard shortcut | `Cmd+Alt+P` (macOS) / `Ctrl+Alt+P` (Windows, Linux) while the editor has focus. | ✅ | ☐ |
| Right-click menu | Right-click in the editor → **Ponder: Ask about this code now**. | ✅ | ☐ |
| Off means off | While Ponder is off, the shortcut and right-click entry disappear; the command in the palette offers **Turn on and ask**. Nothing is sent while off. | ✅ | ☐ |
| Ask about a selection | Select lines first: the question is about those lines, even unchanged ones. | ✅ | ☐ |
| No selection = whole file | With nothing selected, the question can be about any part of the file (files up to 1,000 lines are sent whole). | ✅ | ☐ |
| "Ready for a question?" | When Ponder isn't sure your code is finished, `🦉 Ready for a question?` appears above it. Click to get the question; it disappears when you keep typing. | ✅ | ☐ |

## The status bar item

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Click to turn on/off | Clicking `🦉 Ponder · Medium` toggles Ponder. | ✅ | ☐ |
| Hover for details | The tooltip shows the model, where your code is sent, and links: Ask now, Turn off, Switch provider, Set API key, Settings. | ✅ | ☐ |
| Warning colour means "fix me" | `Ponder · Set up` on a warning background: no model ready, or a key was rejected / quota used up. Clicking opens **Switch provider**. It clears once a call works or you change the key, provider or model. | ✅ | ☐ |
| Frequency at a glance | The label shows Low / Medium / High / Custom. | ✅ | ☐ |

## How often Ponder asks

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Frequency presets | `ponder.frequency`: Low, Medium (default), High. Each sets pause, minimum changed lines and cooldown. | ✅ | ☐ |
| Custom timing | Change Pause Seconds, Min Changed Lines or Cooldown Minutes and the frequency switches to **Custom** by itself. Picking a preset again overwrites them. | ✅ | ☐ |
| One question per cooldown | After a question, Ponder waits for the cooldown (3 min at Medium), even when the model found nothing worth asking. | ✅ | ☐ |
| Finishing a block counts | Closing a function, class or loop can trigger a question even below the line threshold. | ✅ | ☐ |
| Debugging pauses Ponder | No questions during a debug session; changes made meanwhile are checked when it ends. | ✅ | ☐ |
| Back-off | Dismiss 3 questions in a row and the cooldown doubles. Answering or taking a hint resets the count. | ✅ | ☐ |
| Question types | 12 categories in 6 groups (Depth, Bugs, Advice, Performance, Testing, Style). Performance, Testing and Style are off until turned on. | ✅ | ☐ |

## The settings page

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Open it | **Ponder: Open Settings**, or **Settings** in the status bar tooltip. Changes apply right away. | ✅ | ☐ |
| Presets | **Gentle**, **Balanced** (the defaults) or **Challenge me** set how often, which types and how deep at once. Your model, goal and priority order stay as they are. | ✅ | ☐ |
| Live estimate | Move a slider and "≈ 3–5 questions / 30 min" follows. It's an estimate from simulated sessions. | ✅ | ☐ |
| Question types | Turn a group on or off, or pick single types with the chips. | ✅ | ☐ |
| Priority | Drag ⠿ (or use the arrow keys on it). When several types fit your code, Ponder asks the first. | ✅ | ☐ |
| Depth | **Use** asks what, **Reason** why, **Internals** what happens underneath. **Auto** starts from your level and goes deeper as your answers improve. | ✅ | ☐ |
| Provider, model and keys | Pick a provider and model, and see which vendors have a saved key. Keys themselves stay in the OS keychain. | ✅ | ☐ |

## Pip, the owl

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Pip shows what Ponder is doing | At the top of the side panel: watching, thinking, asking, holding a hint, or asleep while Ponder is off. | 🔄 #15 | ☐ |
| Pip reacts to your answers | Next to each verdict, once: a hop for ✓ Correct, a lightbulb for Partly right, a tilted head for Not quite. | 🔄 #15 | ☐ |
| Quieter, or gone | **Pip, the owl** on the settings page: Animated, Static or Off. It also stops moving if your system or VS Code asks for less motion. | 🔄 #15 | ☐ |

## What counts as "your change"

| Feature | Why it matters | Status | Video |
|---|---|---|---|
| Pasted code counts | Pasted or AI-completed code is asked about too, with "do you understand what this does?" questions. | ✅ | ☐ |
| Pasting into a brand-new file counts | Create `test.py`, paste a snippet, pause: Ponder asks about it like any other change. | ✅ | ☐ |
| Scratch files keep their changes | Write or paste in an untitled file (Cmd+N), then Save As `foo.py`, rename it, or change its language: Ponder still counts what it hadn't checked yet. | ✅ | ☐ |
| Your own copied code isn't "pasted" | Copying a function within the same file counts as your code. | ✅ | ☐ |
| Whitespace doesn't count | Blank lines, re-indenting and spacing never trigger a question… | ✅ | ☐ |
| …except Python indentation | Moving a line in or out of a block in Python does count. | ✅ | ☐ |
| Moving code doesn't count | Cut-and-paste of a function to elsewhere is not a change. | ✅ | ☐ |
| Reloads and formatters don't count | `git checkout`, revert, Format Document and Replace All reset the starting point instead. | ✅ | ☐ |
| Questions about edited lines are dropped | If you change the lines while Ponder is thinking, that question is thrown away. | ✅ | ☐ |

## Privacy and files Ponder ignores

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Secrets are never sent | `.env*` and `**/secrets/**` are always excluded, whatever the settings say. | ✅ | ☐ |
| Gitignored files are never sent | Anything git ignores is skipped. | ✅ | ☐ |
| Exclude more files | `ponder.excludeGlobs`, e.g. `**/generated/**`. | ✅ | ☐ |
| Only some languages | `ponder.languages`, e.g. `["python"]`. Markdown, JSON and plain text are ignored unless listed. | ✅ | ☐ |
| Results, not answers | Ponder keeps only how each question went (concept, type, right/partly/no/dismissed, hints used, language, week), on this computer. Never your answer, your code or the question. **Ponder: Reset profile** deletes it. | 🔄 step 5 | ☐ |
| Large files are skipped | Files over 10,000 lines. | ✅ | ☐ |
| Only part of a big file is sent | Files over 300 lines: about 150 lines around the change. | ✅ | ☐ |
| Where your code goes | The status bar tooltip and the provider picker say who receives your code. | ✅ | ☐ |
| A repo can't redirect your code | Provider, models and endpoint are user settings only; a cloned repo's `.vscode/settings.json` can't change them. | ✅ | ☐ |

## Models and keys

| Feature | How to use it | Status | Video |
|---|---|---|---|
| No key needed | GitHub Copilot is the default (Copilot Free works; free Pro for students). VS Code asks once to allow Ponder. | ✅ | ☐ |
| Automatic provider | `auto` uses Copilot, else the first saved key (Anthropic → OpenAI → Gemini → DeepSeek), else a custom endpoint. | ✅ | ☐ |
| Keys stay in the OS keychain | **Ponder: Set API key**; never in settings files. One key per vendor. | ✅ | ☐ |
| Wrong-vendor key warning | Pasting an Anthropic key under OpenAI (etc.) is caught. | ✅ | ☐ |
| Free options | A Gemini key has a free tier; a local model via Ollama is free and keeps code on your machine. | ✅ | ☐ |
| Local models (Ollama, LM Studio) | Set `ponder.openaiCompatible.baseUrl` (e.g. `http://localhost:11434/v1`) and the model in `ponder.models`. Tooltip says "Your code stays on this machine". | ✅ | ☐ |
| Choose a model | `ponder.models`, e.g. `{ "anthropic": "claude-sonnet-5-5" }`. Defaults are small, cheap models. | ✅ | ☐ |

## Your progress

| Feature | How to use it | Status | Video |
|---|---|---|---|
| Results, not answers | Ponder keeps the result of each answered question (concept, right or not, hints used), never your answer or your code. | 🕒 step 5 | ☐ |
| Your learning profile | See which concepts you've mastered and which need work, with the evidence behind each. | 🕒 Phase 2 | ☐ |
| Session summary | **Ponder: Summarize session**, or **Summarize this session** in the panel after a question: what came up, how it went and what to review. It costs no model call. Reloading VS Code starts a new session. | ✅ | ☐ |
| Export your session | **Export as Markdown** in the summary opens it as a new file you can read, then save. It never holds your code or answers. | ✅ | ☐ |
| It comes back | A concept you got wrong comes back in a later week, when your code touches it: after 1, 2, 4 and then 8 weeks while you keep getting it right. A miss starts over. No extra questions: Ponder just prefers it. | ✅ | ☐ |
| Rate a question | **👍 / 👎** under Ponder's question in the panel says whether it was useful. Click the other thumb to change it, the same one to take it back. The session summary shows how many you found useful. | ✅ | ☐ |
| Session goal | Type what you're working on in the **Session goal** box at the top of the panel (or run **Ponder: Set session goal**). Ponder asks more about it when your code gives a chance. It stays until you change or clear it, per project. | ✅ | ☐ |
| "I disagree" | Mark an assessment you think is wrong. | 🕒 step 5 | ☐ |
| Sharing with a teacher | Join a class to share your results and a summary, never answers or code. Stop sharing any time. | 🕒 later | ☐ |

## Troubleshooting

| Feature | How to use it | Status | Video |
|---|---|---|---|
| "Why didn't Ponder ask?" | **Ponder: Show log**. Each pause shows the decision and its reason. | ✅ | ☐ |
| Ponder keeps failing | After 3 failed calls in a row the status bar turns orange; **Show log** in the warning says why. | ✅ | ☐ |
| More detail | In the Output panel, gear icon → Debug (or **Developer: Set Log Level** → Ponder) to see routine skips and what was sent (sizes, never your code). | ✅ | ☐ |
