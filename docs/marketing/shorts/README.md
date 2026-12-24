# Ponder shorts

Vertical 9:16 videos about Ponder, each described by one file in `videos/` and drawn by scripts. Everything they make goes to
`renders/`, which Git ignores.

**You need:** Node 22.12+, FFmpeg on PATH, Microsoft Edge (or set `EDGE` to another Chromium) and the Cascadia Mono font, which
comes with Windows. Run `npm install` in the repo first; nothing else is installed.

```bash
node shorts.mjs pasted stills       # the first frame, each caption and message, the end card, the cover
node shorts.mjs pasted video 4 6    # a test clip, seconds 4 to 6
node shorts.mjs pasted video        # renders/pasted/ponder-pasted.mp4: 1080x1920, 30 fps, about -14 LUFS
node shorts.mjs pasted sound        # new sound on the video already drawn, in seconds
```

Look at the stills before rendering the video. Both commands warn when code or a caption doesn't fit, or the panel scrolls.

| What | Where |
|---|---|
| Code, words and when everything happens | `videos/<id>.json` (picture and sound both read it) |
| One editor (`pasted`) or two, one above the other (`split`) | `code` or `steps` in the file itself, or an `editors` list |
| Pip under the editor, watching the cursor (`silence`) | `layout` and `gaze` |
| No beat, or a quieter video | `music`, `loudness` |
| How it is drawn: `render(t)` | `page.tsx`, `page.css` |
| Sound | `audio.mjs`, synthesised: no samples |

The panel is the real React component from `src/ui/panel` with mock messages; its goal box and buttons are hidden so the text is
large enough for a phone. Pip comes from `design/pip-animation.html`. Only the thinking dots are lighter, to show on a dark background.

Inter is under the SIL Open Font License (`fonts/OFL.txt`).
