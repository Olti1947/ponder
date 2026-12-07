# Ponder — instructions for Claude Code

Ponder is a VS Code extension that asks learners questions about code they write themselves. It never writes their code.

## Read these first, in this order
1. `docs/SPEC.md` — what to build: behaviour, architecture, settings, MVP scope.
2. `design/mockups.html` — **the source of truth for the visual design**. Open it in a browser and read the CSS. Reuse its exact colours (`:root` variables), fonts, spacing, radii and component markup (`.bubble`, `.panel`, `.msg`, `.set`, `.cat`, `.tg`, `.seg`, `.slider`, `.chip`).
3. `design/Ponder.pdf` — the same mockups rendered as pages. Use it to see the intended layout.
4. `design/owl.py` + `design/pip-animation.html` — the mascot "Pip". `owl.py` generates the SVG for each state; `pip-animation.html` contains the CSS keyframe animations. Port both to TypeScript/CSS, but keep the shapes, colours and timings unchanged.

## Design rules
- Dark editor UI inside VS Code. Accent colour is `#d9822b` (orange); secondary is teal `#2f7d74`.
- Use VS Code theme variables (`--vscode-*`) for backgrounds and text, so the UI follows the user's theme, but keep the accent colours from the mockups.
- Questions are never modal and never steal focus. They appear as a gutter marker, a CodeLens line, and a card in the side panel.
- One question at a time, at most 2 sentences.
- Pip animations last under 1 second and respect `prefers-reduced-motion`.

## How to work
- Build in the order of SPEC.md §13 (MVP). **Do not** build Pip, the settings page or framework deep-dive until the MVP works. Those are Phase 2.
- Before writing code for a step, give me a short plan and wait for my OK.
- Build the webview UI (side panel, settings page) as React components that can also run in a plain Vite dev page with mock data. Compare that page with `design/mockups.html` in a browser, using screenshots, before wiring it into VS Code.
- Write unit tests for `triggerPolicy` and `contextBuilder` first.
- Ask before adding dependencies not listed in SPEC.md §12.
- After each step, tell me how to test it (F5 → Extension Development Host).
- Never put the API key in settings or code. Store it with `SecretStorage`.
- After making changes to architecture or implementing code, modify https://claude.ai/artifact/UGngsSS92nVPmf2YsAXUYc to reflect the state after the changes.

## Git workflow
- `main` is the release branch. It started as an empty baseline (README only). Never commit to it directly.
- `develop` is the integration branch. All work lands there through pull requests.
- Start each change from an up-to-date `develop` on its own branch:
  - `feature/<short-name>` for new behaviour (e.g. `feature/trigger-policy`)
  - `fix/<short-name>` for bug fixes (e.g. `fix/base-url-uri-validation`)
- Commit messages use Conventional Commits: `feat: …`, `fix: …`, `docs: …`, `chore: …`, `test: …`.
- Push the branch and open a PR against `develop` (`gh pr create --base develop`). Explain what changed, why, and how to test it (F5 → Extension Development Host).
- Run `npm run typecheck` and `npm test` (Node 22.12+, `nvm use`) before opening a PR.
- Merge `develop` into `main` only when the user asks for a release.