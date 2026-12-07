# HANDOFF — Per-door × per-mode user prompt template (UI unfinished)

Date: 2026-12-06 (KL) · Status: **VERIFIED_LOCAL for the server contract, OPEN for the UI** · Last commit: `fa50a0d8` (v3.53.0)

This note is unversioned and not yet committed. Read it together with `docs/SESSION_LEDGER.md`.

## 1. What the Owner asked

Split the sandbox user-prompt template per MODE as well as per door, because Basic and Pro send different user lanes (the KNP `<preflight_knp>` block exists only in Pro). The Owner approved: "peta per pintu × per mod, pemilih Basic/Pro, pratonton ikut mod, merah dahulu, gate penuh, release".

## 2. What is DONE (server contract, all green)

File: `src/services/promptSandbox-user-template-per-door-regression.test.js` (rewritten cleanly; 20/20 pass when last run).

- `src/config/promptSandbox.js`
  - `SANDBOX_MODES = ['basic','pro']`.
  - `normalizeUserTemplateMap(raw)` → `{ door: { basic, pro } } | null`. Compat: string → all doors/modes; flat `{ door: string }` (v3.48) → both modes; partial maps inherit Gemini/basic.
  - `userTemplateFor(door, mode)`: unknown door → gemini, unknown mode → basic.
  - `computeHash8` hashes the full nested map (six templates).
- `src/services/translationEngine.js`
  - `createXmlBatchPrompt` calls `userTemplateFor(effectiveDoor, this.trinityMode)`.
  - Slot interpolation is single-pass over the template only (subtitle data is never re-scanned).
  - `${sharedContext}` carries its own trailing separator so the guide equals the default byte-for-byte (12-lane baseline `promptSandbox-user-lane-baseline.json`).
- `src/services/promptSandboxLiveStore.js`
  - Validates every door × mode (`translationUserTemplate.<door>.<mode>`), normalizes on sanitize, persists the nested map.
- `src/routes/sandboxRoutes.js`
  - Snapshot carries the nested box map plus a preview; `/preview` accepts `trinityMode` and a nested draft.
- `public/sandbox.html` / `public/js/sandbox-panel.js` / `public/css/sandbox-panel.css`
  - Door tabs + a Basic/Pro tab list + one shared box + preview block were added.

## 3. What is OPEN (the blocker)

**The Basic/Pro selector does not respond in the browser, and neither does the "Refresh preview" button.**

Evidence gathered (Playwright against a local server serving the real files):

- Door tabs DO work: clicking `#door-tab-openai` changes `aria-selected` from gemini to openai.
- Mode tabs do NOT: clicking `#mode-tab-pro` leaves `aria-selected="false"` and the `is-selected` class on Basic.
- The panel handlers are not bound at all: after typing `BASIC-TEXT` in the box on Basic, switching to Pro still shows `BASIC-TEXT`, and switching back to Basic shows `PRO-TEXT`.
- `#refresh-preview` (bound AFTER the mode block) also has no effect.
- An extra listener attached in the browser on the mode tab DOES fire, so the element itself is healthy.
- Zero console errors, zero `window.onerror` entries.
- The served JS was the local file, all 66 ids registered by `collectElements` exist in the served HTML, and `selectMode`/`selectDoor`/`renderDoorEditor` each have exactly one definition.

Ruled OUT:

- Stale served assets (served JS matched the local file).
- Missing DOM ids (all present).
- Duplicate function definitions (single each).
- An exception between the door binding and the mode binding: `bindEvents` lines 1249–1340 were read in full; no early `return` and no unregistered `elements[...]`.
- Overlay/pointer-events blocking: after scrolling the tab into view, `elementFromPoint` returns the tab itself; `pointer-events: auto`; not disabled.

NOT yet ruled out:

- Browser/session state in the Playwright MCP session (page loaded before a script change and never got the new handler set, despite the served file being new).
- Something aborting `initialize` between the door bindings and the mode bindings. Reading found no such line, so an instrumentation run is needed to settle it.

## 4. Suggested next steps

1. Add temporary markers inside `bindEvents` (a `console.log` before line 1316 and after line 1324), restart the server, reload with cache disabled, read the console, then remove the markers. This distinguishes "never reached" from "reached but ineffective".
2. Add `console.log(mode)` inside the `MODES.forEach` to confirm `MODES` is `['basic','pro']` at runtime.
3. Check for duplicate ids: `document.querySelectorAll('[id="translationUserTemplate"]').length` must be 1; with >1, `getElementById` may bind a different node than the one the Owner sees.
4. If the Owner's own browser works, treat it as a Playwright-session artefact and finish the release (§5).

## 5. Release checklist once the UI is fixed

1. Full suite: `node scripts/run-tracked-tests.js`.
2. Whole-tree format/lint exactly as CI runs them: `npx prettier --check .` and `npx eslint .` (0 errors).
3. `node scripts/floor-guard.js`.
4. Bump `package.json` and run `npm install --package-lock-only --ignore-scripts` so `package-lock.json` matches (it was out of sync for several releases before v3.55.0).
5. CHANGELOG entry + SESSION_LEDGER entry, then ONE commit, push, and **`gh run list --workflow ci.yml --commit <sha>` + `gh run watch <id> --exit-status`**. Never claim green before that.

## 6. Other open observations (not part of this mandate)

- The local sandbox row is absent (Redis DB 0 `sandbox:prompt-config` = null), so the Owner's live template cannot be inspected from this machine.
- The live-Redis suites pass locally with `REDIS_INTEGRATION_PORT=6379` (31 tests); worth repeating in CI checks.
