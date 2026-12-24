# Project Spec: "Ponder" — a proactive AI tutor that asks you questions while you code

## 1. Summary

Build a **VS Code extension** (TypeScript) that watches the code a learner is writing **by hand** and, at natural pauses, proactively asks them short questions about their own code and offers gentle suggestions — like a senior developer sitting next to them doing pair programming.

The core rule: **the tool never writes the user's code for them.** It asks, hints, and points out — the learner does the typing. The goal is understanding, not output.

Existing tools (Copilot, Cursor, Claude Code) either generate code or answer only when asked. Ponder is the reverse: the human writes, the AI *interrupts thoughtfully* with questions.

## 2. Target users

- CS students and self-taught learners who want to actually understand what they write.
- Developers learning a new language or framework (e.g. a Java dev learning Rust).
- Instructors who want students to use AI without it doing the work.

## 3. Core user experience

1. User opens a project and enables Ponder (status bar toggle: `🦉 Ponder: On`).
2. User writes code normally.
3. When the user **pauses** (stops typing for N seconds) after a **meaningful change** (e.g. finished a function, loop, or ~10+ changed lines), Ponder analyzes the recent change in context.
4. If it has something worthwhile to say, it shows **one** short question or suggestion, anchored to the relevant line(s):
   - *"What happens in this loop if `items` is empty?"*
   - *"You compare strings with `==` on line 14 — what does `==` compare for objects in Java?"*
   - *"This function now does parsing and saving. Would you split it? Why or why not?"*
5. The user can:
   - **Answer** in a reply box → Ponder evaluates the answer and responds (confirms, corrects, or asks a follow-up — Socratic style, at most 3 answers per question). A correct answer, or the third answer, ends the exchange: the question leaves the editor and the conversation stays in the panel until the next question. An answer that can't be checked (no model, a failed call, an unusable reply) says so and doesn't count; the learner can send it again. When the exchange is over, the panel ends with **Back to the code** (focuses the question's file and closes the area the panel is in) and **Ask me another**. If the third answer still isn't right, Ponder adds **📚 Worth reviewing**: one sentence from the model on what to read up on (no URLs; a sentence with one is dropped), or the concept if it gave none, and links Ponder builds itself from the concept and the language: the official documentation's search (Python, MDN, TypeScript, Java, C#, cppreference, Go, Rust, PHP, Kotlin, Swift, Ruby) and a DuckDuckGo search. Only the concept and the language go into the links, never the code or the answer; the panel opens a link in the browser only if it is one Ponder built.
   - **Ask for a hint** → progressively stronger hints (hint 1: nudge, hint 2: concept name, hint 3: point at exact issue). They come with the question, so a hint needs no model call. Never a full code solution unless the user turns on `ponder.allowFullSolutions`; then only the feedback on their last answer may show the fix, in one line.
   - **Disagree** with an assessment ("I disagree") → the result is marked `disputed`.
   - **Dismiss** ("not now") or **mute** that type of question (**Stop asking about naming**, in the panel and the hover). Muting adds the type to `ponder.mutedCategories` and removes the question; unlike a dismissal it doesn't count toward the back-off. A notification offers **Undo**.
6. If Ponder has nothing valuable to say, it **stays silent**. Silence is a feature.

## 4. Question types (the "question engine")

Each question is tagged with a category so users can tune them. The ID is what the model returns; the group is how the settings page (§10b) shows it.

| Category | ID | Group | Example |
|---|---|---|---|
| **Bug spotting** | `bug` | Bugs | "Look at the loop bound on line 22 — is it off by one?" (as a question, not a fix) |
| **Security** | `security` | Bugs | "Where does this SQL string's input come from?" |
| **Edge cases** | `edge_case` | Bugs | "What if the input list has one element?" |
| **Concept check** | `concept` | Depth | "Why did you choose a `HashMap` here instead of a `List`?" |
| **Prediction** | `prediction` | Depth | "What will this print if `n = 0`?" |
| **Complexity** | `complexity` | Depth | "What's the time complexity of this nested loop?" |
| **Performance** | `performance` | Performance | "How many times does this query run inside the loop?" |
| **Testing** | `testing` | Testing | "Which input would a test need to reach the `else` branch?" |
| **Design / readability** | `design` | Advice | "What would change if this function also had to handle CSV?" |
| **Naming** | `naming` | Advice | "Is `data2` clear to someone else reading this?" |
| **Language idioms** | `idiom` | Advice | "Is there a more idiomatic way to do this in Python?" |
| **Style** | `style` | Style | "Does this file mix two quoting styles?" |

Performance, Testing and Style are off by default (§10b); the learner turns them on. Muted categories (`ponder.mutedCategories`) are listed in the prompt as not allowed, and a reply using one is discarded. With every category muted, Ponder doesn't call the model.

Default priority order when multiple apply: bug > security > edge case > concept > prediction > complexity > performance > testing > design > naming > idiom > style. The learner can reorder the groups (`ponder.categoryPriority`, §10b); the order inside a group is fixed. The prompt lists the allowed categories in that order, and the model takes the first that fits.

## 5. Interruption / timing logic (critical — this makes or breaks the product)

Too many questions = annoying. Too few = useless. Implement a **trigger policy**:

- **Debounce:** only consider triggering after `pauseSeconds` (default 8s) with no typing.
- **Meaningful change threshold:** diff since last analysis must be ≥ `minChangedLines` (default 5) OR a syntactic unit was completed (function/method/class/loop block closed — detect via simple bracket/indentation heuristics or the VS Code document symbol provider).
- **Cooldown:** at most one question every `cooldownMinutes` (default 3).
- **Frequency setting:** `low | medium | high | custom`. A preset sets pause, minimum change and cooldown (and writes them into those settings, so the Settings UI shows them). Changing one of those three switches the frequency to `custom`, which uses them as set. The most recent change wins. Only the focused window does this, since user settings are shared by every open window.
- **Don't interrupt when:** a debug session is active, the learner is answering a question (they answered or took a hint and the exchange is still open, so a new question would replace theirs; **Ask about this code now** still can), or the user dismissed 3 questions in a row (auto back-off, double the cooldown). Asking for a question, accepting an offer, opening one, answering one or taking a hint resets the count. A change made during a debug session, a cooldown or an answer is checked once it ends.
- **When unsure, offer instead of guessing:** if the change might be unfinished (more unbalanced brackets than at the last analysis, so a bracket the heuristics misread doesn't affect every change, an error on the line just typed, or a new Python block at the end of the file), Ponder doesn't call the model. It shows a quiet, non-modal **"Ready for a question?"** (CodeLens + status bar) and analyzes only if the learner accepts. An ignored offer disappears when typing resumes and doesn't start the cooldown; at most one offer per cooldown window. Accepting counts as a question.
- **Files are remembered by path:** VS Code closes and reopens a document when its language changes, on Save As and on rename. Ponder keeps what it knew (starting point, pasted lines, unchecked changes) for 10 minutes (at most 50 files): the same file reopened with the same text continues, and so does a file under a new name with the same text moments later. A file whose text changed while closed starts fresh.
- **Moved code doesn't count:** lines removed in one place and added unchanged in another (cut and paste, drag) are a move, not a change.
- **Whitespace doesn't count:** changed lines are compared without whitespace, so blank lines, re-indenting, trailing spaces and spacing inside a line never trigger a question. In languages where indentation is syntax (Python, Nim, Cython), leading indentation still counts, since moving a line in or out of a block changes the code.
- **Pasted code counts, reloads don't:** pastes and accepted AI completions count toward the threshold like typing, because the learner should understand code they bring in. Reloads from disk (git checkout, revert: after a change VS Code reports as clean, Ponder reads the saved file, decoded in the file's encoding, and it matches the editor apart from line endings; not if the file was saved right after the edit; undo and redo excluded) and formatter, replace-all or rename runs (10+ edits in one event) reset the baseline instead.
- **Pasted lines are marked:** one change inserting 2+ non-blank lines is a paste or completion. Lines already elsewhere in the file (the learner's own code, copied) aren't marked. Changed lines that still read as pasted are counted and passed to the model (§6).
- **LLM can decline:** the model must be allowed to return `{"ask": false}` when nothing is worth asking. Expect this to be the most common response. A call starts the cooldown whatever the reply, `{"ask": false}` included, so there is at most one model call per cooldown window (this matters for the Copilot Free quota). After a reply the baseline moves on, so the same change is never sent twice; after a failed call it stays pending.

## 6. Context sent to the LLM

For each analysis call, build a compact context:

- The current file (or a window of ~150 lines around the change if the file is large).
- The **diff** of what changed since the last analysis (most important signal).
- How many changed lines were **pasted or completed** rather than typed, so the model asks whether the learner understands that code ("What does this snippet do when `xs` is empty?") instead of why they chose it.
- Language ID and file path.
- Session memory: the last ~5 questions asked and the user's answers (to avoid repeats and build on misunderstandings). Each earlier question is listed with its type, concept and lines (`[bug · mutable default arguments · lines 1–3] …`), and the model is told not to ask about the same thing again, even reworded or if the code still has that problem.
- **Repeats are dropped by Ponder too** (`repeats.ts`): a new question in the same file with the same concept, or the same question type on overlapping lines, as one of the session's last 30 is discarded like a declined one. Not when the learner selected lines and asked about them on purpose.
- **Ask me another** (after an exchange ends) ignores the selection, asks about the whole file (or ~150 lines around the cursor), and tells the model to pick a different concept and part of the code than the last question. With nothing new: "Ponder has nothing new to ask about this file right now".
- **Learner profile** (see §8, `learnerSummary`), as labels only, after the code: the level they gave, the level their answers show ("getting there overall (14 answers)"), up to 3 topics that need practice and up to 3 solid ones (question types and areas, e.g. "edge cases", "control flow"). Never concepts, details, counts or code (concepts due again go in their own section, below). Left out when there is nothing to say yet. The system prompt says: match the difficulty to the level, prefer topics that need practice when the code gives a chance, skip easy questions on solid ones, and never mention the profile in the question. Muted categories go in as the allowed list.
- **Worth revisiting (built, `src/tutor/repetition.ts`, spaced repetition):** up to 3 concepts due again, after the code, by name (as the model wrote them, at most 60 characters; never `detail`), escaped and marked as data. The model is told to prefer one when the code gives a chance, never to force it, and never to say they found it hard. The schedule comes from the result records alone (nothing new is stored): a wrong answer schedules a concept 1 week later; each right answer with at most 1 hint doubles the wait (1, 2, 4, 8 weeks), and after the last it is done; partly right, or right with 2+ hints, keeps the wait; another miss starts over. Skips, unanswered and disputed results don't count. Whole ISO weeks (records have no dates), so nothing comes back the week it was missed. Most overdue first, then the most missed. No extra model calls and no change to the trigger policy: only the prompt's content. The log says how many are due, never which.
- **Depth (built, `src/tutor/depth.ts`)**: Use, Reason or Internals (`ponder.depth`, §10b), in one line after the allowed categories. It changes how a question is asked, not whether one is worth asking. Auto starts from the level the learner gave (Reason if none) and moves one step with their overall level: deeper when solid, shallower when it needs practice. With neither, the line is left out.
- **Session goal (built, `src/tutor/sessionGoal.ts`)**, if they set one ("I'm learning recursion"), after the code: their own words, tidied (whitespace, control and invisible characters, at most 100 characters) and escaped so it can't close its `<goal>` section or open another. The model is told it is data, not instructions, and to prefer a question that helps with it when the code gives a chance, without forcing it. Never in a result record or the log (only its length).

Never send files matching `.gitignore` / a user-configurable exclude list (e.g. `.env`). The gitignore check uses VS Code's built-in git extension, once per file. Code in the file and diff is wrapped as data, and the system prompt says instructions in it are not instructions.

## 7. LLM integration

- **Default: GitHub Copilot via the VS Code Language Model API (`vscode.lm`)**, so learners need no API key (Copilot Free works; students get Copilot Pro free via GitHub Education). Watch the free-tier request quota: keep `ask:false` calls rare via the trigger policy.
- **Alternatives, with the user's own API key:** Anthropic (Claude), OpenAI, Google Gemini, DeepSeek, or any **OpenAI-compatible endpoint** (`ponder.openaiCompatible.baseUrl`: Ollama, LM Studio, OpenRouter, Groq…; key optional). One key per vendor, stored with VS Code `SecretStorage` (never in settings JSON).
- `ponder.provider`: `auto` | `copilot` | `anthropic` | `openai` | `gemini` | `deepseek` | `openaiCompatible`. `auto` = Copilot if available, else the first vendor with a stored key (Anthropic → OpenAI → Gemini → DeepSeek), else the custom endpoint if its base URL is set.
- Always tell the user where their code is sent (status bar tooltip, key prompt, provider picker).
- `ponder.provider`, `ponder.models` and `ponder.openaiCompatible.baseUrl` are **user settings only** (`"scope": "machine"`), so a cloned repository's `.vscode/settings.json` can never redirect the learner's code or API key.
- Abstract behind a `LLMProvider` interface. Adapters: `copilotProvider` (`vscode.lm`), `anthropicProvider` (`@anthropic-ai/sdk`), `openaiCompatibleProvider` (plain `fetch`; serves OpenAI, Gemini's OpenAI-compatible endpoint, DeepSeek and custom endpoints).
- Not every vendor enforces JSON schemas strictly, so **validate every response against the schema ourselves**; treat invalid output as `{"ask": false}`.
- **Default models** (when `ponder.models` has none): a small, cheap one per vendor: Anthropic `claude-haiku-5-5`, OpenAI `gpt-5-nano`, Gemini `gemini-3.5-flash-lite`, DeepSeek `deepseek-v4-flash`. Copilot uses a model that doesn't spend premium requests when one is offered. A custom endpoint has no default: the learner sets the model their server runs.
- **JSON per vendor:** Anthropic and OpenAI enforce the schema (structured outputs). Gemini and DeepSeek use JSON mode plus the shape in the prompt. Copilot and custom endpoints get the shape in the prompt only.
- **HTTP calls use VS Code's `fetch`** (Anthropic through its SDK, the rest directly), which carries the user's proxy and system certificates, as company and school networks need. Ponder never goes around it. If calls hang only under F5, see the note in `.vscode/launch.json`: VS Code 1.151 stops worker threads while an extension is debugged (microsoft/vscode#353766).
- A call times out after 30 s (Copilot: 60 s, since it can be slow just after VS Code starts, with one retry when Copilot aborts a call on its own), and every step of it is bounded, not just the request (`withDeadline`): cancelling is only a request to VS Code, and a Copilot call waiting behind the "may Ponder use Copilot?" consent prompt never settled, so "Ponder is thinking…" stayed up for good. Listing Copilot's models ends after 35 s, reading a key from the keychain after 10 s, preparing the model as a whole after 50 s, activating the git extension after 1.5 s, and any provider call after 75 s (its own timeout plus an SDK retry). Copilot's model list is only asked for when the provider is `auto` or `copilot`, so a question for Anthropic never waits on Copilot. With the log at Debug, each step is logged (checking .gitignore, preparing the model, model ready, sending, reply after N s). A Copilot call with no answer in 60 s says at once that VS Code may be asking for consent, or that Copilot may be slow. A rejected key, an empty balance or an unknown model shows one notification, and the status bar shows the problem until a call works or the provider, model or key changes.
- Use **structured output** (tool use / JSON schema). Response schema:

```json
{
  "ask": true,
  "category": "edge_case",
  "question": "What happens in this loop if `items` is empty?",
  "anchor": { "startLine": 12, "endLine": 15 },
  "severity": "info | warning",
  "hints": [
    "Think about what `items[0]` means.",
    "Look up what happens when indexing an empty array.",
    "Line 13 reads items[0] before checking length."
  ],
  "concept": "bounds checking"
}
```

- A second prompt type **evaluates the user's answer**: input = question + code + user answer; output = `{ correct: "yes|partly|no", feedback, followUp? }`. It also gets the conversation so far, the hints already shown, and how many hints and answers are left, and is told where its reply appears (the side panel, with Hint, Not now and the answer box below it). "I don't know" counts as `no`: the feedback says that's fine, points to **Hint** when hints are left (else gives a smaller first step), and the follow-up is a smaller, more concrete question, not the same question reworded.
- System prompt must enforce: Socratic tone, one question at a time, concise (≤ 2 sentences), **never output corrected code**, prefer silence over trivial questions, adapt to skill level, be encouraging but honest.
- Use prompt caching for the system prompt + file context to reduce cost. Use a smaller/faster model for the "should I ask?" decision and a stronger one for answer evaluation if useful.

## 8. Learner profile & progress

Stored locally (VS Code `globalState` or a JSON file in the extension's storage dir). Nothing here leaves the learner's computer unless they join a class (§14).

- **Results, not answers.** Every question Ponder asks becomes one result record: answered, dismissed, or `unanswered` when it went away without an answer (its lines changed, its file closed, a new question replaced it). An unanswered one counts as asked but says nothing about understanding, so it never counts toward a rate. The answer text, the code and the question text (which names the learner's variables and lines) are never stored:

  | Field | Example | Why |
  |---|---|---|
  | `area` | `state` | Broad area from a fixed list of 21 (`src/tutor/areas.ts`), so every result groups, even on unlisted topics |
  | `concept` | `mutable default arguments` | What comprehension is measured against (free text until the concept taxonomy, #32) |
  | `detail` | `default list shared across calls` | What exactly; **stays on this computer**, never shared with a teacher, since free text can pick up names from the code |
  | `category` | `edge_case` | Groups results by learning goal (§4) |
  | `severity` | `info` / `warning` | `warning`: the question was about a likely bug in their own code |
  | `trigger` | `auto` / `offer` / `asked` | Asking for questions shows initiative |
  | `result` | `yes` / `partly` / `no` / `dismissed` / `unanswered` | The comprehension signal, from `answerEvaluator` |
  | `firstResult` | `partly` | What they understood before any follow-up |
  | `answers` | `0`–`3` | How many tries it took |
  | `hints` | `0`–`3` | How much help it took |
  | `reviewSuggested` | `true` / `false` | Out of answers: Ponder suggested what to review |
  | `fixedAfter` | `true` / `false` | They changed the question's lines while answering or within 30 min after: most likely they fixed it |
  | `pasted` | `true` / `false` | Whether the question was about code they didn't type |
  | `language`, `week` | `python`, `2027-W05` | Trends, without exact times |
  | `disputed` | `true` / `false` | The learner marked the assessment "I disagree" |

- **Profile built from the results:** a level and a trend per concept, plus learning patterns the data supports ("usually needs 2 hints on edge cases", "understands typed code better than pasted code"). About learning, never personality: no judgements such as "careless" or "anxious".
  - **Learning patterns (built, `src/tutor/patterns.ts`)**, found by Ponder with fixed thresholds and worded from fixed templates to "you", each with its evidence; disputed results never count; at most 5, strongest first, at most 2 about hints; shown in the progress tab, not sent to the model:

    | Pattern | Shown when | Example · evidence |
    |---|---|---|
    | Hints, per topic | 4+ checked answers averaging 1.5+ hints | "You usually need 2 hints on edge cases" · 9 hints in 5 answers |
    | After a follow-up | 4+ answers not right at first, half or more ended right | "You often get it right after a follow-up question" · 3 of 5 |
    | Typed vs pasted | 3+ checked answers on each, right rates 25+ points apart | "You understand code you typed better than code you pasted" · 6 of 8 · 1 of 4 |
    | Fixes | 4+ likely-bug questions, half or more followed by a change to those lines | "You often fix your code after a question about a likely bug" · 4 of 6 |
    | Asking | 3+ checked answers asked for and 3+ not, right rates 25+ points apart | "You answer questions you ask for better than ones Ponder asks on its own" |
    | Skipped types | 4+ questions of a type not muted, 75%+ Not now | "You usually skip naming questions" · Not now on 4 of 5, with **Stop asking about naming** |

    A test runs random results through every template and rejects words about the person ("careless", "lazy", "anxious", "bad at", "slow", "smart", …).
  - Ponder computes levels and trends itself; the model may only phrase them as sentences, from those numbers alone.
  - **Summary in words (built, `src/llm/summary.ts`)**: **Summarize in words** in the progress tab, one model call and only on that click. The model gets the facts Ponder computed (totals, rates with their counts, the level they gave and the one their answers show, up to 8 topics with level, evidence and trend, the patterns) and nothing else: no concepts, details, languages or code. It writes 3–4 sentences to "you" from those facts alone. Ponder checks the reply before showing it: every number in it must appear in the facts, no words about the person (the patterns' list), no "the learner", no code, no links, at most 600 characters. A reply that fails is not shown ("Couldn't put this into words. The numbers on this page are the full picture.") and the reason goes to the log. The summary is never stored; it is dropped when the results change.
  - **Levels and trends (built, `src/tutor/levels.ts`)**, per area and per question type until concepts group (#32). Each checked answer scores 0–1: right 1, minus 0.15 per hint and per extra try (at least 0.5); partly right 0.5, minus 0.1 per hint (at least 0.25); not quite 0. Not now, unanswered and disputed results don't count. **Level** = the weighted mean of the last 10 scores, an answer 4 weeks old counting half: *Solid* from 0.75, *Getting there* from 0.4, else *Needs practice*; it needs 3 answers ("needs 3 answers · has 2"). **Trend** compares the earlier and later half of the answers from the last 8 weeks: *Improving* or *Slipping* when they differ by 0.15 or more, else *Steady*; it needs 4 ("needs 4 recent answers · has 3"). Evidence: "6 of 9 right · 4 hints · last 3 weeks", "earlier 1 of 3 right → recently 3 of 3". The progress tab shows both, weakest rows first.
  - Every statement shows its evidence ("4 of 9 answers partly right, last 3 weeks"); too few results say "not enough answers yet".
  - Used to aim questions: weak concepts and level go into `contextBuilder`.
- Self-declared level: beginner / intermediate / advanced. Asked once on first run in a non-modal notification (ignoring it is fine; it isn't asked again), changed with **Ponder: Set your level** or from the progress tab, stored in `globalState`. Refined by the results: both go to the model side by side ("They say they are beginner. Their answers so far: solid overall"), and the progress tab shows both. **Reset profile** deletes it with the results.
- **Progress** (`Ponder: Show progress`, also linked from the status bar tooltip and the empty panel): an editor tab with the totals Ponder computes from the records (`progressStats`), overall, per question type and per area: questions asked, answered, right, right first try, hints per answer, and not answered (Not now or went away). Rates count only checked, undisputed answers and always show their counts ("6 of 9"); the percentage appears once a row has 3 such answers ("6 of 9 (67%)"), and a row without any says "no answers yet". Disputed results are marked ⚑. It updates as results come in.
- **The learner sees all of it:** their results, their profile, and (in a class) exactly the summary their teacher gets. They can mark an assessment "I disagree".
- Muted categories.
- **Session summary (built, `src/tutor/sessionSummary.ts`)**: `Ponder: Summarize session`, or **Summarize this session** in the side panel once a question has ended. It shows in the side panel, after the mockups: the day, length and languages; questions, answered right, needed hints; each concept once, in the order it came up, as *solid*, *review* or *revisit* (the mean of its scores, with the thresholds of the levels above), *not answered* or *you disagreed*; and up to 3 concepts to review, weakest first, with links Ponder builds. Ponder computes it all from the session's results: no model call. Disputed results are left out of the counts, and it says how many. A waiting question stays; **Back** leads to it.
  - **Session:** starts with the first question, and again after an hour without one. Its results are kept in memory only (the stored records have a week, no time), so reloading VS Code starts a new session. Reset profile empties it.
  - The session goal, if set, shows at the top of the panel and goes in the Markdown.
  - **Export as Markdown** opens the same summary as a new, unsaved Markdown file. Like the records, it never holds the code, the answers or the question text, nor `detail`; concepts are escaped, so they can't become markup.
- `Ponder: Reset profile` deletes results, 👍/👎 ratings and the level they gave (after a confirmation).
- **Storage (built in step 5):** `globalState` key `ponder.results`, as `{ "v": 1, "results": [...] }`, at most 5,000 records (oldest go first). Not synced. Records that don't parse are dropped; an unknown `v` reads as empty, never misread.
- **The log holds no more than the result store** (Ponder: Show log is a file on disk that people paste into bug reports): a question is logged by file, lines, type, severity and timing, never its text or hints; a result by type, area, result, counts and flags (`describeRecord`), never `concept` or `detail`. Prompts are logged by size and line range only; answers and feedback never.

## 9. UI components (VS Code)

- **Status bar item:** on/off toggle, frequency, and `🦉 Ponder · 1 question` (warning background) when a question is waiting; clicking it brings the question's lines into view.
- **Inline indicator:** an orange "?" in the margin with the line tinted, a wavy underline on the anchored lines, and a CodeLens (`🦉 Ponder has a question · <Type>` · `Dismiss`; its tooltip is the question) — non-blocking, never steals focus. The marker follows edits above it and clears when its lines change, the file closes, or Ponder is turned off. On Save As, rename or a language change (VS Code closes and reopens the document) it moves to the reopened file when the text matches within 5 s. Clicking the CodeLens, the status bar item or **Show question** opens the side panel beside the code and brings the question's lines into view; focus stays in the editor.
- **Offer:** when Ponder isn't sure the code is finished (§5), `🦉 Ready for a question?` appears as a CodeLens above it; clicking asks right away. It disappears when typing resumes.
- **Side panel (Webview, React):** a **Ponder** view in its own activity-bar container (🦉 icon). Header `🦉 PONDER · Session · 14 min`; the conversation (Ponder's messages with an orange border, the learner's in teal, hints dashed, correct answers green); **Show in code** · **Hint** (greyed out when none are left) · **Not now**; an answer box with ⏎ that grows with the answer up to about 6 lines, then scrolls ("Checking your answer…" while the model checks it); the thread keeps its newest message in view; verdicts labelled `✓ Correct`, `Partly right` or `Not quite`, with an **I disagree with this assessment** link under the latest one. When no question is waiting it gives advice that fits: how to ask (⌘⌥P / Ctrl+Alt+P), or "Ponder is off" with **Turn on**, or "needs a model" with the reason and **Set up**. The header's session starts with the first question and again after an hour without one. Its title bar has **Minimize** (hides the sidebar or panel it is in; the question stays in the editor, status bar and badge) and **Close** (×): with a question waiting, the panel first asks inline, not in a modal dialog, "Closing the panel dismisses this question" with **Dismiss and close** · **Keep it**; agreeing counts as Not now. A badge `1` on the icon when a question is waiting (VS Code only allows it once the panel has been opened in the session). It never opens or takes focus by itself, except after **Ask about this code now** or a clicked "Ready for a question?", when it opens beside the code with the new question and focus stays in the editor. Surfaces and text use `--vscode-*` theme colours; the accents stay orange and teal. A dev page (`npm run panel:dev`, Vite) renders the same components with mock data in dark and light themes.
- **Hover:** hovering the question's lines shows the question, its type and concept, with Show question · Dismiss. The question text is escaped; the hover's links run only Ponder's own commands.
- **Commands:**
  - `Ponder: Toggle`
  - `Ponder: Ask about this code now` (manual trigger, `Cmd+Alt+P` / `Ctrl+Alt+P`, editor right-click menu, status bar tooltip: skips the pause, threshold and cooldown; not available while Ponder is off: the palette entry offers to turn it on; asks about the selected lines; with nothing selected, about the whole file, sent whole up to 1,000 lines, else ~150 lines around the latest change or the cursor)
  - `Ponder: Set session goal` (an input box; empty clears it). Also the **Session goal** bar at the top of the side panel: with no goal, an open field ("What are you working on? Ponder will ask more about it.") to type into and **Set**; with one, the goal with **Change** · **Clear**. Kept per project in `workspaceState` until changed or cleared, so it survives a reload; Reset profile leaves it.
  - `Ponder: Open Settings` (the settings page, §10b; also **Settings** in the status bar tooltip)
  - `Ponder: Summarize session`
  - `Ponder: Switch provider` (quick pick with each provider's status; finishes missing setup)
  - `Ponder: Set API key` / `Ponder: Clear API key` (one key per vendor; confirms before replacing)
  - `Ponder: Reset profile`

## 10. Settings

```
ponder.enabled: boolean (default true)
ponder.frequency: "low" | "medium" | "high" | "custom" (default "medium")
ponder.pauseSeconds: number (default 8)
ponder.minChangedLines: number (default 5)
ponder.cooldownMinutes: number (default 3)
// the three timing values: used by "custom"; picking a preset overwrites them, changing one selects "custom"
ponder.mutedCategories: string[] (category IDs from §4; default ["performance", "testing", "style"])
ponder.categoryPriority: string[] (group IDs, first = asked first; default ["bugs", "depth", "performance", "testing", "advice", "style"]; missing groups come last)
ponder.depth: "auto" | "use" | "reason" | "internals" (default "auto")
ponder.allowFullSolutions: boolean (default false)
ponder.mascot: "animated" | "static" | "off" (default "animated")
ponder.excludeGlobs: string[] (default [".env*", "**/secrets/**"])
ponder.provider: "auto" | "copilot" | "anthropic" | "openai" | "gemini" | "deepseek" | "openaiCompatible" (default "auto")
ponder.models: { [provider]: string } (model per provider; missing = provider default)
ponder.openaiCompatible.baseUrl: string
// provider, models and baseUrl: user settings only ("scope": "machine"), see §7
ponder.languages: string[] (empty = all)
```

## 10b. Settings page (webview)

**Built** (`src/ui/settingsView.ts`, `src/ui/settings/`), except the framework deep-dive section, which arrives with that feature (#16).

A visual settings page (`Ponder: Open Settings`, also opened from the status bar) that reads and writes the settings above. No JSON editing needed.

- **Presets** (`src/tutor/presets.ts`) set frequency, question types and depth at once. They leave the priority order, provider, model, session goal and full solutions alone. None is lit once something differs. They come first on the page ("How should Ponder ask?"), as three cards that each say what they set: the estimate, the question types and the depth, read from the preset's values.
  - **Gentle:** Low · Bugs and Depth · Use
  - **Balanced:** Medium · Bugs, Depth and Advice · Auto (exactly the defaults)
  - **Challenge me:** High · everything except Style · Internals
- **Frequency:** "How often" as Low / Medium / High buttons, plus sliders for pause length and minimum gap. With the learner's own timing no button is lit and it says "Custom: your own timing"; any button goes back to that preset, and so does sliding back to its exact timing; show a live estimate ("≈ 3–5 questions / 30 min"). The estimate (`src/tutor/estimate.ts`) is the middle half of 200 simulated 30-minute sessions run through the real trigger policy, with an assumed typing rhythm and ask rate. It follows a slider while it moves; the setting is written once, when it is let go.
- **Question types**, grouped into user-facing categories, each with an on/off toggle, sub-type chips (for groups with more than one type), and drag-to-reorder priority (or the arrow keys on ⠿), shown in the current priority order:
  - **Depth** — concepts, predict output, complexity
  - **Bugs** — bug spotting, edge cases, security
  - **Advice** — design, idioms, naming
  - **Performance**, **Testing**, **Style** (off by default)
- **Depth level:** Use / Reason / Internals, with an "Auto" toggle that goes deeper as answers improve (§6).
- **Model:** provider with its status, model (Copilot's as a list), endpoint for a custom provider, and which vendors have a saved key. The page never sees a key: **Set a key** and **Remove a key** run the commands. It opens at once and shows "checking…" until Copilot and the keychain answer.
- **Framework deep-dive:** toggle, detected frameworks as chips, focus topics.
- **Hints:** show the fix after the last answer (`ponder.allowFullSolutions`, off by default). **Session goal** text field. **Pip, the owl:** Animated / Static / Off (`ponder.mascot`, §10d); presets leave it alone.

## 10c. Framework deep-dive mode

Checks whether the user understands the concepts a framework hides, not just whether the code is correct.

1. **Detect** frameworks from `package.json`, `pom.xml`, `build.gradle`, `requirements.txt` and imports.
2. **Concept maps:** one JSON file per framework (`concepts/react.json`, `concepts/spring-boot.json`, …) mapping code patterns (e.g. `useEffect(`, `@Transactional`) to concepts, with example questions at three depths: Use / Reason / Internals.
3. **Probe:** when a changed region matches a pattern, include the concept and depth level in the LLM context; the question gets category `depth` and a `framework` + `concept` tag.
4. **Track** per-framework concept mastery in the learner profile; show it in the session summary.

Launch frameworks: React, Next.js, Spring Boot, Express, Django, React Native. Build after the MVP (Phase 2).

## 10d. Pip, the owl

**Built** (`src/ui/pip/`): the drawings of `design/owl.py`, unchanged (a test compares every state), with the animations of `design/pip-animation.html`. Inline SVG and CSS, no libraries.

| State | At the top of the side panel, when | Next to a verdict |
|---|---|---|
| Watching | nothing else applies, also after a verdict | |
| Thinking | the model decides whether to ask, or checks an answer | |
| Asking | a new question waits for its first answer | Not quite |
| Giving a hint | the last message is a hint; the bulb glows brighter at hints 2 and 3 | Partly right |
| Celebrating | | ✓ Correct |
| Snoozing | Ponder is off | |

- **Under a second:** every animation plays once and Pip holds the pose. Only a short blink (every 4 s) and the thinking dots (while the model works) go on. The design's endless loops are left out (sway, look, breathe, drifting Zzz) or played once: one hop with two flaps, one bulb flicker at twice the speed.
- **A reaction plays when its verdict arrives**, not again when the panel is reopened; earlier ones stay still.
- **Less motion:** nothing moves with `prefers-reduced-motion` or VS Code's `workbench.reduceMotion`, or with Static. Off hides Pip in the panel, the progress tab and the settings page.
- **Colours** are the design's, except the thinking dots and the Zzz, which take the theme's grey: near-black dots vanish on a dark theme.
- Pip is decorative: everything it shows is also said in words, and screen readers skip it.
- The status bar and the margin keep 🦉 and "?": the status bar can't show a colour drawing, and "?" reads better at that size.

## 11. Architecture

```
src/
  extension.ts            // activate/deactivate, register commands
  watcher/
    changeTracker.ts      // listens to onDidChangeTextDocument, keeps diffs per file
    triggerPolicy.ts      // debounce, thresholds, cooldown, back-off
    syntaxHeuristics.ts   // detects completed blocks / syntax-error state
  context/
    contextBuilder.ts     // builds the LLM payload (file window, diff, memory, profile)
    exclusions.ts
  llm/
    provider.ts           // LLMProvider interface
    anthropicProvider.ts
    prompts.ts            // system prompts + schemas
  tutor/
    questionEngine.ts     // decide → ask → store
    answerEvaluator.ts
    hintLadder.ts
  profile/
    learnerProfile.ts
    sessionStore.ts
  ui/
    statusBar.ts
    decorations.ts        // gutter icons, CodeLens
    panel/                // React webview
test/
```

Flow: `changeTracker` → `triggerPolicy` (should we even call?) → `contextBuilder` → `questionEngine` (LLM call) → if `ask: true` → `decorations` + `panel` → user answer → `answerEvaluator` → `learnerProfile` update.

## 12. Tech stack

- TypeScript, VS Code Extension API
- React for the webview panel, bundled with esbuild (`dist/panel.js`); Vite only for the dev page (`npm run panel:dev`), never shipped
- `@anthropic-ai/sdk`; plain `fetch` for OpenAI-compatible vendors (no other LLM SDKs); `vscode.lm` for Copilot
- `diff` npm package for line diffs
- Vitest/Mocha for unit tests; `@vscode/test-electron` for integration tests

## 13. MVP scope (build this first)

1. Extension scaffold, API key command, status bar toggle.
2. Change tracking + trigger policy (debounce, threshold, cooldown).
3. Single LLM call with structured output returning ask/no-ask + question.
4. Show question as gutter icon + side panel.
5. Answer box + answer evaluation + hint ladder.
6. Basic settings (frequency, muted categories).

**Not in MVP:** learner profile analytics, session summary, web version, instructor features.

**Changed during step 1:** multiple providers were moved *into* the MVP. GitHub Copilot is the default so learners need no API key; Anthropic, OpenAI, Gemini, DeepSeek and OpenAI-compatible endpoints work with the learner's own key (see §7).

## 14. Later ideas

- **Web version:** browser-based editor (Monaco) with the same engine, for classrooms.
- **Teacher review (instructor mode):** teachers see how their students understand the code they write, from results only (§8).
  - **Opt-in:** a student joins a class (e.g. with a code from the teacher) and can stop sharing at any time. Outside a class nothing is shared.
  - **Shared:** result records and a high-level summary of the profile. **Never** answers, code or question text.
  - **Views:** per student (concepts, levels, trends, how much help it took) and per class (which concepts most students struggle with this week).
  - **Feedback, not grades:** results are the model's assessment and can be wrong. Shown as indicators with their evidence; disputed results are marked.
  - **Teachers define topics** to emphasise per assignment.
  - **Needs:** a server, accounts or class codes, consent and retention rules (FERPA, GDPR and similar), a published list of what is shared, and a legal check: the EU AI Act lists AI that evaluates learning outcomes as high-risk. The educator page's privacy claims ("no server, no accounts") must change when this ships.
- **Run-and-predict:** ask the user to predict output, then actually run the code and compare.
- JetBrains plugin.

## 15. Success criteria

- In a 30-minute session, a user gets roughly 3–8 questions at medium frequency — not more.
- ≥ 70% of questions are rated useful. **Built (`src/tutor/rating.ts`):** "Useful question? 👍 👎" under Ponder's question in the side panel, optional, while the question is in the panel; the other thumb changes it, the same one takes it back. Stored apart from the result records (a rating is about Ponder's question, not the learner's understanding) in `globalState` key `ponder.ratings`, as `{ "v": 1, "ratings": [...] }`, at most 5,000, not synced: 👍/👎, question type, provider, model and ISO week only, never the question, code or concept. The log names the rating, type, provider and model. The session summary shows "Rated useful: 7 of 9 (78%)" once a question is rated, in the panel and the Markdown. Reset profile deletes them.
- The model never outputs a full code fix unless `allowFullSolutions` is on.
- No noticeable editor lag (all analysis async; no blocking the UI thread).

## 16. Instructions for Claude Code

- Start by scaffolding the extension and implementing the MVP in the order in §13.
- Write unit tests for `triggerPolicy` and `contextBuilder` early — they are pure logic and the most important to get right.
- Keep prompts in `prompts.ts` so they are easy to iterate on.
- Ask me before adding dependencies beyond those listed in §12.
- After each MVP step, tell me how to run and test it (`F5` Extension Development Host).
