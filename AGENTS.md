# GOG Enhancer

Single source of truth for any AI agent working in this repository (Claude, Codex, Copilot, Cursor, Gemini, ChatGPT, Grok, OpenCode). `CLAUDE.md` only imports this file. Keep it self-contained: do not point to files outside the repository. For how the extension is put together, read the part of [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) that covers the area you change; [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) is the short version of the working rules.

<!-- BEGIN core-rules v2 (generated from the shared core-rules.md; do not edit by hand) -->

## Core rules (apply to every agent)

- Read this file first. If `HANDOFF.local.md` or `NOTES.local.md` exist next to it, read them too (local only, not in git).
- Never push, force-push or create remotes unless the owner explicitly asks. Work on a branch named `agent/<tool>-<topic>`; merge to `main` only through a pull request.
- Never commit or print secrets (`.env`, keys, tokens). Keep personal paths, emails and private repo names out of tracked files.
- Package managers: JavaScript uses the one the repo's lockfile shows (`npm` for `package-lock.json`, otherwise `pnpm`), Python uses `uv`. Do not switch without being asked.
- Dev servers listen on `127.0.0.1` only, unless the owner asks otherwise.
- Do not delete or overwrite user data. Move it to an archive folder or ask first, and do a dry run before bulk changes.
- Make the smallest change that solves the task. Run this project's own check and test commands (see Run and Test in this file) and say what you ran and what you could not verify.
- If you have no access to the repository (a chat-only agent), return a unified diff or complete files, and list what the owner should verify.

<!-- END core-rules -->

## Purpose

GOG Enhancer is an unofficial, privacy-first Chromium extension (Manifest V3) that enhances gog.com: live currency conversion, price-history tracking, custom tags, Hebrew/RTL translations and visual upgrades. All data stays on the user's device. The extension is already live on the Chrome Web Store (Chrome only), so every release is an update for existing users: a storage-shape change needs a migration, and a new host permission would re-prompt them (removing one does not).

## Type

- Browser extension in vanilla JavaScript and CSS, no framework and no bundler. The shippable code is entirely under `extension/` (`_locales/`, `background/`, `content/`, `lib/`, `popup/`, `options/`, `onboarding/`, `tags/`, `tour/`, `icons/`, `manifest.json`).
- Tooling around it: Vitest with happy-dom, ESLint, `tsc --noEmit` over JSDoc-annotated modules, and Playwright-driven end-to-end checks in `tests/e2e/` (local only: CI has no browser).
- Other folders: `store-assets/` (every store asset: listings, screenshots per language, promo tiles, logo, brand scripts, release banners; not shipped), `site/` (the GitHub Pages site, English at its root and Hebrew in `site/he/`; `scripts/build-site.mjs` builds it into `build/site/` with the privacy policy from `docs/PRIVACY.md` and the pictures from `store-assets/`, and `.github/workflows/pages.yml` deploys it), `docs/` (every document other than `README.md`: `ARCHITECTURE.md`, `CONTRIBUTING.md`, `PRIVACY.md`, `ROADMAP.md`, `SECURITY.md`, and the translated READMEs in `docs/readme/`), `scripts/` (`build.ps1`, `package.mjs`, `verify.mjs`, `release.mjs`, `build-firefox.mjs`), `tests/` (unit tests, the browser checks in `tests/e2e/`, and the page tsconfig files and type declarations in `tests/typecheck/`). The root keeps only what tools or GitHub look for there: `README.md`, `LICENSE`, the agent files, `package.json` with its lockfile, `tsconfig.json`, `vitest.config.js` and `eslint.config.js`. Local working files go in the git-ignored `.artifacts/`. An experimental Firefox build is produced by `npm run build:firefox`.

## Run

- `npm install` once. Load unpacked: `chrome://extensions` -> Developer mode -> Load unpacked -> pick the `extension/` folder, not the repository root.
- Reload the extension on `chrome://extensions` after an edit, then refresh the gog.com tab.
- Pack for the stores: `npm run package` writes `dist/chrome/`, `dist/edge/` and `dist/firefox/` (one versioned zip each, with its `SHA256SUMS.txt` beside it); only `extension/` ships. `dist/` holds nothing else: the build steps (`.\scripts\build.ps1`, `scripts/build-firefox.mjs`) write to `build/`.
- Debugging tips (verbose logging, service-worker console, forcing background jobs) are in the "Running and debugging" section of `docs/ARCHITECTURE.md`.

## Test

- Everything that gates a change: `npm run verify` (unit tests, lint, typecheck, coverage thresholds; about a minute).
- Single steps: `npm test`, `npm run lint`, `npm run typecheck`.
- `npm run verify:e2e` adds the browser suite and the zips; `npm run verify:full` adds the deep checks. They need a Chromium that honours `--load-extension` (branded Chrome 137+ does not) and run locally only.
- Reproduce a reported bug before fixing it, and add a test that fails without the fix. Before saying "done": `npm run verify` is green, the docs that describe what you changed are updated, and you say what you did not verify.
- Not verified while writing this file: the commands above come from `package.json`, `docs/ARCHITECTURE.md` and `docs/CONTRIBUTING.md`, they were not run.

## Rules

- The owner works in Hebrew: reply in Hebrew unless asked otherwise. Code, comments and docs stay in English.
- **Use `npm` in this repository, not `pnpm`.** `package-lock.json` is what CI installs from. This overrides the package-manager line of the core rules.
- This is a public repository. Nothing tracked may contain local paths, personal e-mail addresses, private notes or private repository names, credentials, or details of unfixed security problems. Keep personal context in the git-excluded files `.artifacts/AGENTS.local.md` and `HANDOFF.local.md` (also everything else in `.artifacts/`, `tests/e2e/.auth/`, `.claude/settings.local.json`).
- Do not describe an unfixed security problem in a public issue, PR or commit message; describe a fix neutrally.
- Do not turn a failing check into a passing one by loosening it (a threshold, a timeout, an expectation). Find the cause; if the check is wrong, say why in the commit.
- Stored data belongs to real users. Never rename an internal identifier (`gog-plus` / `GOGPlus`), and never change a storage shape without a migration and a test with the old shape.
- Network and permissions are a promise. A new host, permission or request means updating `lib/net.js` (the allow-list), `docs/PRIVACY.md` (the website's privacy page is built from it), `store-assets/STORE_LISTING.md` and `tests/privacy-audit.test.js` together. The default answer to a new permission is no.
- Every new visible string needs a row in every translation file (`tests/i18n-pages-data.test.js` tells you what is missing).
- Only `content/gog-dom*.js` may look for gog.com's class names.
- Documentation moves together: `README.md` and all its translations (`tests/readme-languages.test.js` keeps their structure identical), `docs/PRIVACY.md` and `store-assets/STORE_LISTING.md`, `extension/lib/changelog.js` and `site/changelog.html` (a user-facing change gets an entry in both), and the English and Hebrew pages of the website (`tests/site.test.js` checks both have every page).
- Brand and store images are generated, not hand-edited (`store-assets/brand/`, `store-assets/release-images/`, `tests/e2e/store-screenshots.mjs`). Do not hand-edit `dist/`, `build/`, `coverage/` or `node_modules/`.
- The maintainer cuts releases (`scripts/release.mjs`). Never merge a release, tag, publish or submit to a store without the owner's explicit go-ahead in the current conversation.
- If you use a git identity for commits, use the one configured in the repository; never a personal e-mail address.

## Several agents at once

More than one agent may work in this repository in parallel.

- Say which paths you will touch before editing, and stay off a path another agent has claimed. A sensible split: one agent owns `extension/content/features/*` (and its tests), the other owns `extension/tags/features/*` or the UI pages (`extension/popup/`, `extension/options/`, `extension/onboarding/`).
- One agent at a time for these hotspots: `extension/manifest.json`, `extension/lib/defaults.js`, `extension/lib/storage.js`, `extension/lib/migrations.js`, `extension/lib/i18n.js`, the shared CSS (`extension/content/content.css`, `extension/content/design-injection.css`, `extension/tags/tags.css`), `extension/content/state.js`, `extension/tags/state.js`, `extension/content/content.js`, and `package.json` / `package-lock.json` / `eslint.config.js` / `vitest.config.js`.
- Use a short-lived branch per agent (`agent/<tool>-<topic>`). Never amend or rebase commits another agent already published. If a conflict lands on a hotspot, stop and ask the owner instead of inventing a merge.
- Leave a short wrap-up note: paths touched, checks run, commit hash.

## Do not

- Do not commit `.env`, keys, tokens or other secrets, or a saved gog.com login (`tests/e2e/.auth/`).
- Do not add large binaries (archives, video, audio, executables) to git; decide on LFS or external storage first.
- Do not push or create a remote without the owner's explicit approval.

## State

- Public repository, default branch `main`, protected by a required `test` check. Releases are tag-driven (`v*.*.*`, `.github/workflows/release.yml`), which also verifies that the tag matches `manifest.json` and that both changelogs have the entry.

## Handoff

- Recent changes, unpushed work and open items are kept in `HANDOFF.local.md` next to this file, and personal context in `.artifacts/AGENTS.local.md`. Both are git-excluded and exist only on the owner's machine: read them when they are there, and do not copy their content into tracked files.
