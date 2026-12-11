# Promo video prompt

A prompt for Claude to build Ponder's short promotional video as one HTML file. Attach
`design/mockups.html` and `design/pip-animation.html` (in Claude Code, Claude reads them from
the repo). The result is `docs/marketing/promo-video.html`; see the end of this file for how to
turn it into an MP4.

Keep the facts in "The product" in step with what Ponder really does. The video shows answers
and hints (step 5) as the intended experience; the end card says "In development".

---

````text
You are a motion designer and front-end developer. Create a short promotional animated video
for Ponder, a VS Code extension for people learning to code.

## The product (use only these facts)
- Ponder watches the code a learner writes. When they pause, it asks ONE short question about
  the code they just wrote, so they understand it instead of only getting it to run.
- It never writes, fixes or completes code. It asks; the learner writes.
- Questions are never pop-ups: an orange "?" in the margin, the line tinted orange, a wavy
  underline, a small line of text above the code ("🦉 Ponder has a question · Edge case"), and
  a card in a side panel. The status bar shows "🦉 Ponder · 1 question".
- Pasted or AI-generated code counts too: Ponder asks whether you understand what it does.
- Hints get more specific in three steps (a nudge, the concept, the exact spot) and never give
  the answer.
- It stays quiet: one question at a time, a pause between questions, and often nothing at all.
- It works with GitHub Copilot Free, so no API key is needed; or with your own model, including
  a local one that keeps code on your machine.
- .env files, secrets folders and files git ignores are never sent.
- Status: in development, not on the VS Code Marketplace yet. Code: github.com/Olti1947/ponder

Do NOT claim anything else: no pricing, user numbers, statistics, awards, school partnerships,
"available now", or features not listed. Don't show other companies' logos; naming GitHub
Copilot in text is fine.

## Brand (from the attached design/mockups.html; reuse its exact values)
- Colours: paper #fbfaf7, ink #1b1d22, muted #5d6370, line #e4e0d8, accent orange #d9822b
  (soft #fbead6), teal #2f7d74 (soft #dcefec), editor background #1e1f24, gutter #17181c,
  editor lines #2a2c33, CodeLens text #e9a55c, line tint rgba(217,130,43,.13).
- Side panel messages: Ponder's with a 3px orange left border on #2f3139; the learner's in teal
  #2f7d74, right-aligned; a hint with a dashed orange border on #3a3326; correct with a green
  #5cc27a border on #25402f.
- Type: Inter (UI and headlines, weights 400–800) and JetBrains Mono (code), from Google Fonts,
  with real fallback stacks.
- Mascot: Pip the owl. Take the SVG for each state ("idle", "think", "ask", "hint", "yay") and
  its CSS keyframes exactly from the attached design/pip-animation.html. Don't redraw Pip or
  change its shapes, colours or timings. Each Pip animation lasts under 1 second.
- Tone: calm, warm, precise. A good teacher, not a hype reel. No confetti, lens flares,
  glitch effects, or stock "AI" imagery (robots, brains, circuits).

## Format
- 16:9, designed at 1920×1080, about 40 seconds, looping cleanly back to the first frame.
- One self-contained HTML file (inline CSS and JS; only Google Fonts loaded from outside).
  The stage scales to fit the window, keeping 16:9 with letterboxing.
- A small timeline engine (requestAnimationFrame plus a scene list with start and end times),
  not chained setTimeouts, so the video can be paused and scrubbed.
- Controls that hide after 2 seconds without mouse movement: play/pause (also Space),
  restart (R), and a scrub bar. A "?clean" URL parameter hides all controls for screen
  recording.
- No audio required: every line is on-screen text, readable with the sound off. Use large
  type, at least 44px for headlines at 1080p and 28px for supporting lines, held long enough
  to read twice.
- Respect prefers-reduced-motion: show the scenes as still frames that change with a short
  crossfade, with no movement or typing effects.

## Storyboard (times are a guide; keep the pacing calm)

1. 0–4s · The hook. A dark VS Code-like editor fills the frame (tab "stats.py", line numbers,
   status bar). Code types itself quickly, line by line, in a "chatbot paste" rhythm:
       def average(nums):
           total = 0
           for n in nums:
               total += n
           return total / len(nums)
   Headline over the editor: "AI can write your code."

2. 4–7s · The turn. The cursor blinks; nothing happens. Headline changes to
   "Can you explain it?"

3. 7–11s · Logo. The editor dims slightly. Pip appears in the "ask" state (head tilt, "?"
   bubble pops). "Ponder" in Inter 800, ink-on-paper or paper-on-editor, whichever reads best.
   Subline: "Questions about the code you write."

4. 11–19s · The question, never a pop-up. Back in the editor, in order, about 0.6s apart:
   - an orange round "?" pops into the margin at line 5, and line 5 is tinted orange;
   - a wavy orange underline draws under "total / len(nums)";
   - a CodeLens line fades in above line 5: "🦉 Ponder has a question · Edge case";
   - the status bar item changes to "🦉 Ponder · 1 question" on a warm warning colour;
   - the side panel slides in from the right with the header "🦉 PONDER · Session · just
     started" and the message card labelled "EDGE CASE · LINE 5":
     "What happens when `average` is called with an empty list?"
   Caption: "It waits until you pause. Then it asks one question."

5. 19–28s · Thinking it through. In the side panel, one message at a time:
   - learner (teal): "It returns 0 because total is 0?"
   - Ponder, labelled "PARTLY RIGHT": "You're right that `total` stays 0. Now trace line 5:
     what is `len(nums)`?"
   - a hint, labelled "HINT 1 OF 3" (dashed border): "Try evaluating `0 / 0` in your head."
   - learner: "Oh, ZeroDivisionError!"
   - Ponder, labelled "✓ CORRECT" (green): "Exactly. How should `average([])` behave instead?
     That's your call."
   Pip, small in the panel header, switches "think" → "hint" → "yay" with the messages.
   Caption: "Hints, not answers."

6. 28–34s · Three promises. The editor shrinks to the left; three lines appear one by one on
   the right, each with a small orange mark:
   - "It asks. You write the code."
   - "Pasted it? It asks if you understand it."
   - "Quiet by design: one question at a time."

7. 34–38s · Free and private. Two lines:
   - "Works with GitHub Copilot Free, or your own model, even a local one."
   - "Secrets and files git ignores never leave your computer."

8. 38–42s · End card. Paper background, Pip "idle", "Ponder" large, then:
   "Learn from the code you write."
   Smaller: "For VS Code · In development · github.com/Olti1947/ponder"
   Hold, then loop back to scene 1 with a short fade.

## Motion
- Ease in-out (cubic-bezier(.4,0,.2,1)) for movement; small overshoot only for Pip and the
  "?" marker pop. Most transitions 300–600ms.
- One thing moves at a time; the eye should never have two places to look.
- Typing: ~35ms per character for the "paste", ~70ms per character for the learner's answers,
  with a blinking cursor.
- The editor and panel are drawn with HTML/CSS (not images), so text stays sharp at any size.

## Quality checks before you hand it over
- Every on-screen fact appears in "The product" section above; nothing else is claimed.
- Code and text never overlap or clip at 1920×1080 or when the window is resized.
- The loop point is seamless.
- prefers-reduced-motion shows the still-frame version.
- Pip's SVG and keyframes match design/pip-animation.html exactly.

Deliver the single HTML file, then a short note with: the total duration, each scene's
start time, and how to record it (open with ?clean, record the window at 1920×1080).

## Optional: a real MP4
If asked for a Remotion project instead, keep the same storyboard and brand, build each scene
as a React component on one composition (1920×1080, 30 fps), and include the render command.
````

---

## Turning it into an MP4

- **By hand:** open `promo-video.html?clean` in a browser window sized to 1920×1080 and record
  it (macOS: Cmd+Shift+5; or OBS Studio).
- **By script:** `npm run promo:record` renders the page frame by frame at exactly 1920×1080 and
  30 fps with Playwright and pipes the frames into ffmpeg, giving `docs/marketing/out/promo-video.mp4`
  (about 1 minute). Needs `npm install` (Playwright is a dev dependency),
  `npx playwright install chromium` once, and ffmpeg (`brew install ffmpeg`).
