# Changelog

All notable changes to this project will be documented in this file.

## SubFaber v3.57.1 (2026-12-21) — Zoo Code 3.104.0 Single-Mode Re-Patch

### Changed

- **Zoo Code 3.104.0 is patched back to the single-mode lock.** The update restored the five retired built-in modes (`architect`, `code`, `ask`, `debug`, `orchestrator`) in both extension bundles. `node scripts/patch-zoo-code.js` replaced both mode arrays with the `fullstack` definition (minified variables `kq` / `lne`, auto-detected); the patch script itself needed no change.

### Compatibility

- No application code, stored row, or API contract changes. The version bump is the record of the re-patch only.

### Verified

- Red first: `node scripts/patch-zoo-code.js --check` exited 1 before the patch, reporting the five retired modes in both bundles.
- After the patch: both bundles pass `node --check`, the residual scan reports `NONE`, and a second `--check` reports `Already patched` (Extension Host 16,132,219 → 16,124,753 bytes; Webview 4,019,861 → 4,012,433 bytes).
- A full restart of VS Code is required for both runtimes to reload the patched bundles.

## SubFaber v3.57.0 (2026-12-21) — Subtitle Structural and Markup Integrity

### Added

- **Final SRT artifact verification.** Before a translated subtitle is returned, the final serialized SRT is verified against the accepted entries and the original source: every required source cue must be present exactly once, in source order, with its own identity, text, logical line breaks and supported formatting, and with the timing the serializer is authorized to write. An artifact that is incomplete, malformed or structurally inconsistent is rejected with a specific error instead of being delivered as a successful translation.
- **Required source cue identity and order verification.** Cue identity is checked against an authoritative list of non-empty source cue IDs captured before translation and cleanup, so a cue cannot be silently dropped, duplicated, reordered, replaced by a later cue, or invented for a slot that was empty in the source.
- **Empty-source slot protection.** A subtitle slot that is empty or whitespace-only in the source now stays empty across the sequential, parallel, chunked, half-batch and streaming translation paths. Text produced by the model for such a slot is never published, while slot correspondence and neighbouring cues are preserved. The parallel streaming preview applies the same protection once the source slot is confirmed empty.
- **Deterministic subtitle markup integrity.** Supported inline formatting (`<i>`, `<b>`, `<u>`) is validated as a whole-slot structure with true nesting. A formatting span that crosses a line break is closed before the break and reopened after it in the original order, so the formatting scope over the translated text is preserved. Malformed or unsupported markup is reported and left untouched rather than rewritten.
- **Speaker-turn and dialogue-marker protection.** When a source subtitle contains a dialogue marker or a speaker turn, the line-break repair step is skipped instead of risking the creation or relocation of a speaker boundary, and the unresolved case is reported. The same applies when the slot markup is not safe to rewrite.
- **Logical line-break protection.** Source and output line breaks are counted through one shared definition of a logical break, and repair never splits inside a formatting tag or adjacent to an existing break.
- **Streaming source correspondence.** Partial streaming previews are ordered by source position rather than by model arrival order, and each preview cue is resolved to its own source cue by its actual ID, including for sparse and non-monotonic cue numbering. A partial preview whose cue count does not match the source IDs it claims is withheld instead of published misaligned.
- **Translation diagnostic lifecycle improvements.** Markup and structural diagnostics are recorded per subtitle slot, kept separate for the raw response, the cleaned output and rejected retry attempts, and preserved across recovery, so a rejected attempt is never confused with the accepted translation.

### Changed

- **Dialogue dashes are no longer automatically rewritten into ellipses.** Interruption dashes and em or en dashes in the translated text are now kept exactly as the model produced them. The previous rewriting stage also consumed line breaks that the line-break protection had just guaranteed.
- **Unclosed formatting tags are no longer automatically closed.** The former repair appended closing tags to each line, which restored syntax but not the intended formatting scope. Unclosed or mismatched tags are now reported and left as written.

### Compatibility

- Existing cache behaviour, cache keys and stored translations are unchanged. No cache migration or invalidation is performed.
- These improvements apply to newly processed translations. Previously cached translations are not retroactively reprocessed by this release.
- Translation quality and sentence-to-cue correspondence remain the responsibility of the translation prompt and the semantic inspection stage; this release verifies structure, not linguistic completeness. Final ASS rendering is outside the final SRT verification.

### Verified

- Full suite: 1118 tests passed, 0 failed, 0 skipped, with live Redis (baseline 1113 plus 5 new regression cases). The six Phase 1A test files pass 131 tests.
- Final artifact verification is covered by structural tests, an integration test through the real engine, and a 1,100-case timing sweep.

## SubFaber v3.56.2 (2026-12-13) — Zoo Code 3.102.0 Single-Mode Re-Patch

### Changed

- **Zoo Code 3.102.0 is patched back to the single-mode lock.** The update restored the five retired built-in modes (`architect`, `code`, `ask`, `debug`, `orchestrator`) in both extension bundles. `node scripts/patch-zoo-code.js` replaced both mode arrays with the `fullstack` definition; the patch script itself needed no change.

### Compatibility

- No application code, stored row, or API contract changes. The version bump is the record of the re-patch only.

### Verified

- Red first: `node scripts/patch-zoo-code.js --check` exited 1 before the patch, reporting the five retired modes in both bundles.
- After the patch: both bundles pass `node --check`, the residual scan reports `NONE`, and a second `--check` reports `Already patched` (Extension Host 16,148,171 → 16,140,705 bytes; Webview 4,017,676 → 4,010,248 bytes).
- A full restart of VS Code is required for both runtimes to reload the patched bundles.

## SubFaber v3.56.1 (2026-12-12) — Sandbox Audit: Silent Save/Reset Failures and Global Rate Limit

### Fixed

- **A rejected sandbox save is no longer reported as successful.** Both storage adapters return `false` when a write fails (quota, Redis error, adapter not ready) instead of throwing. The result was discarded, so the snapshot was activated although nothing had been written: the panel answered "saved and activated", the text lived only on that replica and disappeared after a restart. A rejected write now returns 503 `storage_unavailable` and leaves the active snapshot untouched.
- **A rejected sandbox reset is no longer reported as successful.** Same defect for `delete()`: the panel reported a reset while the row stayed in storage and came back on the next read. A rejected delete now returns 503 and preserves the active snapshot, so the text on the wire never changes abruptly.
- **Save and reset requests can no longer hang.** Both handlers called `respondStorageUnavailable(res)` and returned unconditionally, although that function writes no response for errors that are not "storage not ready". They now honour its return value and fall back to a local 503.
- **The sandbox rate limits are now per client.** Both sandbox limiters passed `ipKeyGenerator` itself as the `keyGenerator`, but that function takes an IP string. The key became the request object, so every client shared one quota (10/min auth and 30/min save were global limits) and Redis received a garbage key ending in `[object Object]`. The limiters now use `(req) => ipKeyGenerator(req.ip)`, the same form as every other limiter in the application. Observed on a live `STORAGE_TYPE=redis` server.
- **The user-template token count measured `"[object Object]"`.** The snapshot counter received the whole `{ basic, pro }` box and reported 15 characters / 4 tokens for every door. It now measures each mode separately (`tokenMetrics.translationUserTemplate[door]` is `{ basic, pro }`), and the panel shows the count for the selected door and mode.

### Changed

- **The panel editor clears drafts in the per-mode shape.** Locking the panel wrote the older string shape into the draft store; it survived only through a fallback in the reader.

### Compatibility

- No stored row changes. Existing sandbox rows and every `hash8` are unchanged.
- One response field changed shape: `tokenMetrics.translationUserTemplate[door]`. Its only consumer is the sandbox panel, updated in this release.
- The version bump changes the panel asset URL, so a browser that cached the 3.56.0 panel script loads the new one.

### Verified

- Red first: each fix has a regression test that failed against the previous code (`SBX-LIVE-8`, `SBX-LIVE-9`, `SBX-API-TOKEN-1`, `SBX-API-10`).
- Full suite with live Redis (`REDIS_INTEGRATION_PORT=6379`): 987 tests, 987 pass, 0 fail, 0 skipped.
- Live run on a `STORAGE_TYPE=redis` server: save → read returns `source=redis`; the raw key `session:sandbox:prompt-config` holds the row with no expiry; reset removes the row and its metadata key; the limiter key is per IP and no `[object Object]` key is created.
- Live panel check: the user-template count shows the measured value on Basic and on Pro.

---

## SubFaber v3.56.0 (2026-12-12) — Per-Door × Per-Mode User Prompt Template

### Added

- **The sandbox user prompt is now one template per door AND per mode.** The `translationUserTemplate` contract is a nested map — `{ gemini, openai, anthropic } × { basic, pro }` — so Basic and Pro can send different user layouts. The translation engine picks the template from its own mode and from the door that actually builds the prompt (including a fallback rewrap). The `hash8` and the cache key cover all six templates.
- **Basic/Pro selector in the sandbox panel.** A mode tab list sits above the door tabs; one shared box shows the selected door × mode pair, and switching never loses an unsaved draft.
- **Keyboard support for the door and mode tabs.** Arrow keys and Home/End move and select, following the ARIA tablist pattern.
- **A short note under the mode tabs** explains what each mode sends (the preflight knowledge block travels inside `${sharedContext}` in Pro).

### Fixed

- **The Basic/Pro selector appeared dead in the browser.** Two independent causes, both observed live before any fix:
  - The `GET /api/sandbox/config` snapshot still returned the older flat shape (`{ door: string }`) while the panel had already moved to the nested shape. Every draft therefore resolved to an empty string on every mode, so switching modes changed nothing visible. The snapshot now returns the nested map for both `translationUserTemplate` and `officialUserTemplate`.
  - The panel assets are served as `immutable` at a version-stamped URL. While the version stayed at 3.55.x, a browser kept running the previous script even though the file on disk was correct. This release advances the version, so the URL changes and the cached copy is replaced.
- **The preview was unreadable in dark mode.** The preview block referenced a `--surface-muted` token that no theme defines, so it fell back to a near-white background under near-white text (measured contrast 1.03:1). It now uses `--surface-light` (measured 13.35:1 in dark mode).

### Changed

- **The preview follows the selected mode.** Switching to a mode whose preview has not been fetched yet requests it, instead of showing an empty preview until "Refresh preview" is clicked.
- **Validation errors name the door and the mode** (for example `translationUserTemplate.openai.pro`), so the panel can point at the exact box.

### Compatibility

- Saved rows keep working. A single string (v3.46/v3.47) and a flat per-door map (v3.48) are both expanded to every door and mode when they are read. No stored row is rewritten by this release.
- Every sandbox `hash8` changes once, because the hash now covers the nested map. Sandbox cache entries stored under an earlier hash are not served.

### Verified

- Full suite with live Redis (`REDIS_INTEGRATION_PORT=6379`): 984 tests, 984 pass, 0 fail, 0 skipped. Without that variable: 970 pass, 0 fail, 14 skipped (the live-Redis tests).
- Red first: W12 failed against the previous snapshot shape; U3, U4, U5 and U7 failed against the nested contract before they were updated.
- Live browser check (local server): the box is pre-filled on first unlock, a typed draft survives switching modes, keyboard navigation selects and moves focus, the Pro preview fills without a click, and there is no horizontal overflow at 390 px.

---

## SubFaber v3.55.1 (2026-12-12) — Zoo Code 3.100.0 Single-Mode Re-Patch

### Changed

- **Zoo Code 3.100.0 re-patched to the single-mode lock.** The update restored the five built-in modes (`architect`, `code`, `ask`, `debug`, `orchestrator`) in both the Extension Host bundle and the Webview UI bundle. `scripts/patch-zoo-code.js` auto-detected the new minified variables (`F9` host, `Fte` webview) with no script change, replaced both mode arrays with the `fullstack` definition, and verified syntax with `node --check` and a zero-residual scan. A follow-up `--check` reports `Already patched` for both bundles.
- **`docs/ZOO_CODE_PATCH_PROTOCOL.md`** records v3.100.0 as a verified version.

### Verified

- Full suite: 977 tests, 963 pass, 0 fail, 14 skipped (run before the release commit).
- `npx prettier --check .`, `npx eslint .` (0 errors), version sync between `package.json` and `package-lock.json`.

---

## SubFaber v3.55.0 (2026-12-06) — Cheaper Preview, Limited Preview Endpoint, Lock in Sync

### Changed

- **The per-door preview no longer resolves the sandbox configuration three times per GET.** One resolver result is computed once and passed to the shared preview helper, which is now the single path for both `GET /config` and `POST /preview` (pinned by W15: the two must agree for the same saved row, and `/preview` must honour a per-door draft).
- **`POST /api/sandbox/preview` is rate-limited** with the same limiter as measure/save, because every preview builds an engine.

### Fixed

- **`package-lock.json` was out of sync with `package.json`** (lock at 3.43.3 while the package had moved through several releases). `npm ci` in CI would have rejected the mismatch. Both are now 3.55.0.

### Verified

- Full-tree CI commands run locally, not only the touched files: `npx prettier --check .` (this is what CI runs, and it exposed two unformatted files from earlier commits), `npx eslint .` (0 errors), and the full suite: 977 tests, 963 pass, 0 fail, 14 skipped.

---

## SubFaber v3.54.0 (2026-12-06) — Orphan Closing Tags Are Warned, Not Silent

### Added

- **The sandbox warns when a system template closes a tag it never opened** (`</rules>` without `<rules>`), with a friendly `orphan_closing_tag` warning that names the tag. It is a warning, never a block: the text is still sent verbatim, exactly as the Owner wrote it. Prose that merely mentions a tag counts as an opener, so the official template produces no false warning.

### Notes (honest record)

- The Owner's live system template is stored in Redis on the deployment, not on this machine: the local sandbox row is absent, so the live template itself could not be inspected or edited here. This change closes the DETECTION gap so the panel reports the imbalance next time it is saved, instead of the imbalance travelling silently.

### Verified

- Red first: U11 failed with `amaran tag penutup yatim (</rules> tanpa <rules>)` before the check existed. After the fix: orphan → warned; official template → clean; balanced `<rules>…</rules>` → no warning. Full suite: 976 tests, 962 pass, 0 fail, 14 skipped.

---

## SubFaber v3.53.0 (2026-12-06) — Live-Redis Test Hooks Can No Longer Hang

### Fixed

- **`redis-live-purge-integration.test.js` could hang forever.** Its `before()`/`after()` awaited `observer.connect()` with no time limit, so a Redis endpoint that accepts TCP but never answers left the test process waiting indefinitely (reproduced: still running after 20 s, then killed). Both connections now race a 10 s timeout and fail with an explicit error instead: the same scenario now exits with code 1 instead of hanging.

### Notes (honest record)

- The many long-lived test-runner processes also have a pre-existing, documented cause: module-level timers in `sessionManager.js` keep the event loop alive, which is why the tracked runner always passes `--test-force-exit` (pinned by Z1–Z3). That is not a new defect and is not changed here; the timeout fix addresses the separate, new hang path.

### Verified

- Reproduction harness: a TCP server that accepts but never answers → before the fix the child process was still alive after 20 s (killed); after the fix it exits with code 1 in about 20 s (two 10 s timeouts, one per hook) with a clear message.
- Full suite: 975 tests, 961 pass, 0 fail, 14 skipped (the live-Redis file still skips without `REDIS_INTEGRATION_PORT`).

---

## SubFaber v3.52.0 (2026-12-06) — Silent Duplicate Removed and Per-Door Measurement Fixed

### Fixed

- **`sandbox-panel.js` declared `GEMINI_KEY_STORAGE`, `readGeminiKey` and `storeGeminiKey` twice in the same scope.** The second copy silently won; the first was dead code. There is now exactly one definition, and a test fails if a duplicate ever returns.
- **`POST /api/sandbox/measure-tokens` without a `texts` body reported the user-template field as `invalid_text`.** Since the per-door release the resolver returns a map, and the route's string-only loop rejected it. The default path now measures one key per door (`translationUserTemplate.gemini`, `.openai`, `.anthropic`); an explicit `texts` body still works exactly as before.

### Verified

- Red first for the measurement wire: the new route test failed with `gemini: kunci per pintu hadir` before the fix, then passed (16/16 in the file). The duplicate pin was added to the system audit test (9/9).
- Full suite: 975 tests, 961 pass, 0 fail, 14 skipped. Prettier and ESLint clean.

---

## SubFaber v3.51.0 (2026-12-06) — Retry Diagnostics Stay in the User Lane

### Fixed

- **With a structured prompt that had no anchor, the retry diagnostic block was prepended to the whole prompt**, so the repair instruction sat in front of the system instructions and the subtitle data instead of after them. It is now appended to the user lane, keeping the system lane first and the boundary intact. Legacy prompts without the boundary keep the original prepend behaviour.
- **A latent `ReferenceError` was caught by the new red test before release:** `injectRetryDiagnostics` referenced `SUBFABER_PROMPT_BOUNDARY` without importing it. It is now imported from the single source of truth, `utils/structuredPrompt`.

### Verified

- T6 was rewritten to expect the corrected placement (block after the data, system first, boundary intact, block in the user lane and not the system lane) and it failed first, with the exact message `tanpa anchor: blok selepas data`, before the one-function fix. The legacy prepend path is still pinned.
- Full suite: 974 tests, 960 pass, 0 fail, 14 skipped. Prettier and ESLint clean.

---

## SubFaber v3.50.0 (2026-12-06) — Transport-Lane Wire Audit

### Added

- **Ten forensic regression tests (T1–T10) that drive the real transports** (GeminiService, OpenAICompatibleProvider, AnthropicProvider) with only the axios layer mocked:
  - T1 all three transports split the boundary; the sentinel never reaches the wire; static instructions travel exactly once, in the system lane only.
  - T2 Gemini: `systemInstruction` top-level, one user turn, zero model turn (prefill purge).
  - T3 OpenAI: system message first, one user turn, no assistant prefill.
  - T4 Anthropic: system at the root, `<subtitle_input>` data-first exactly once, and idempotent when the data is already wrapped.
  - T5 a legacy prompt without the boundary is not split and not damaged.
  - T6 retry diagnostics land before the anchor when one exists; without an anchor they precede the prompt (the pinned default, now explicit rather than assumed).
  - T7 no valid finding produces no block and leaves the prompt unchanged.
  - T8 verified slots are kept verbatim and affected entries are not declared verified.
  - T9 the SSE terminator is never delivered as translation text.
  - T10 the API key never appears in the URL or the body, only in a header.

### Verified

- While writing T1 one failure was investigated and found to be a test defect, not a wire defect: Gemini sends the static system text exactly once inside `systemInstruction`, and the original assertion searched the whole body instead of the user content. The assertion was corrected to check the user lane (and to pin "exactly once" on the whole body), not weakened.
- Full suite: 974 tests, 960 pass, 0 fail, 14 skipped (the documented live-Redis skips). Prettier and ESLint clean.

---

## SubFaber v3.49.0 (2026-12-06) — System-Lane Wire Audit

### Added

- **Nine regression tests (S1–S9) that pin every system-lane wire one by one:** an empty or `undefined` source label still resolves to `the source language` (never an empty token); `${targetLabelShort}` carries a short form; `${...}` inside injected values is not interpreted twice; a `null` system field falls back to the official text; a broken field never takes a healthy one down; an empty Rules box stays an opt-out; the hash covers rules and the user template; the panel pre-fills and re-sends the system boxes; an unknown live-row field never leaks.

### Verified

- Real browser run on a local server: the four boxes render with the official text (941 / 901 / 319 / 42 characters), the Gemini door selected, zero console errors; screenshot `.playwright-mcp/sandbox-system-wires-audit.png`.
- No production wire was found broken; the new tests are the lasting proof, and no assertion was weakened.

---

## SubFaber v3.48.0 (2026-12-06) — One User-Prompt Layout Per Door, Editable Like the System Boxes

### Added

- **The User Prompt box is now per door.** Gemini Native, OpenAI-compatible and Anthropic Messages each keep their own layout, edited in the same single box through a door selector, exactly like the three system boxes. A saved row stores the map `{ gemini, openai, anthropic }`; a legacy single-string row still reads as one layout for all three doors, so nothing saved before this release breaks.
- **Two new slots expose the Anthropic envelope:** `${subtitleInputOpen}` and `${subtitleInputClose}`. When a template mentions them, the door wrapper no longer adds a second `<subtitle_input>`: the Owner's envelope is the only one. Leaving the slots out keeps the default envelope exactly as before.
- **A live preview under the box** shows the fully resolved user message for the selected door (batch header, context, id manifest, input entries, envelope, anchor), built by the real engine through `POST /api/sandbox/preview`.

### Changed

- The sandbox hash is computed over all three door templates, so editing any door busts the sandbox cache once (one `hash8`, no call site can forget the door). Production keys are unchanged.
- The box always shows the template of the selected door; switching doors keeps unsaved drafts of the other doors in the page.
- Saved empty doors keep their explicit opt-out (an empty saved template is never re-filled with the guide).

### Verified

- 13 new regression tests (W1–W14) pin every wire: door selection, fallback rewrap using the FALLBACK door, unknown door → gemini, hash over all doors, one-door edit changes hash and cache key, Gemini/OpenAI/Anthropic each using their own template, the Anthropic envelope slots (kept and removed), the 12-lane byte-identical default path, legacy string compatibility, per-door validation/persist/sanitize, and preview = real engine output for each door.
- Real browser run on a local server: unlock, Gemini tab shows the default lane, Anthropic tab shows `<subtitle_input>` plus its own anchor in the preview, zero console errors; screenshot `.playwright-mcp/sandbox-user-template-per-door.png`.

---

## SubFaber v3.47.0 (2026-12-06) — Every Sandbox Box Starts Filled with the Official Text

### Changed

- **The Rules and User Prompt boxes now open pre-filled, like the System Prompt and Few-Shot boxes do** (Owner mandate: "aku nak keempat-empat kotak diisi untuk tujuan panduan sahaja"). Malay Target Language Rules shows the official Malay rules, and User Prompt shows `${sharedContext}${idManifest}${inputBlock}`. Both are guides for the first visit: the live row is not changed until Save.
- **An explicitly saved empty box stays empty.** Once a row exists, the snapshot returns what was saved; an empty Rules box is the opt-out (send no rules) and is never re-filled with the official text, so a later Save cannot silently undo it. Resolver: an explicit empty string stays an opt-out instead of being rejected as invalid.
- The guide template is byte-identical to the engine's default layout in all 12 door/mode/context lanes (new test U9), so pressing Save without editing does not change the wire. `${sharedContext}` now carries its own trailing separator when filled, which is what makes the equivalence exact.

### Added

- U10 pins the Rules opt-out contract, and TLR-10 now checks the stronger property: pre-fill is allowed, but an empty box is still sent as an opt-out.

### Verified

- Real browser run on a local server: first visit shows all four boxes filled (941 / 901 / 319 / 42 characters); saving an emptied Rules box keeps it empty on reload and the stored row reads as an opt-out; screenshot `.playwright-mcp/sandbox-user-template-prefill.png`.

---

## SubFaber v3.46.0 (2026-12-06) — User Prompt Slot Template for Full-Body R&D

### Added

- **The Prompt Sandbox can now experiment with the USER half of the prompt, not only the system half.** A fourth editor box, `User Prompt (Batch Data Layout)`, holds a slot template: `${batchHeader}`, `${sharedContext}`, `${idManifest}`, `${inputBlock}` and `${anchorDirective}`. `${idManifest}` and `${inputBlock}` are required exactly once; unknown `${...}` names are rejected with a field error. Leaving the box empty keeps the engine's current layout byte-identically.
- **Subtitle data is never interpreted as a slot.** Slots are filled in a single pass over the template only, so a subtitle line containing `${inputBlock}` stays literal text. (The first implementation interpolated slot by slot and let a later slot re-scan an earlier value; the red test for this caught it before it shipped.)
- The `${anchorDirective}` slot lets the template place the channel's own closing anchor instruction where it belongs; the anchor text stays in the per-door wrapper. Without the slot the anchor is appended at the end exactly as before.

### Changed

- **Every sandbox `hash8` changes once.** The cache-buster is now a 4-tuple `SHA-256([template, fewShot, rules, userTemplate])`, so entries cached under the old 3-tuple hash are no longer served. This is the intended cache-bust for the new dimension; production (sandbox off) cache keys are unchanged.
- The sandbox API (`GET/PUT /api/sandbox/config`, `POST /api/sandbox/measure-tokens`) carries `translationUserTemplate`; the snapshot exposes the slot whitelist and required list so the panel never hardcodes them.

### Verified

- Real browser run on a local server: unlock → type a full-slot template → `Test key` → `Measure exact` (four fields reported, `translationUserTemplate → no Gemini API key` without a key) → save (`hash8=94319ddf`) → reset; zero console errors; screenshot `.playwright-mcp/sandbox-user-template.png`.
- 8 new regression tests (U1–U8), including a 12-lane byte-identical pin for the default path across three doors, Basic/Pro, with and without context.

---

## SubFaber v3.45.4 (2026-12-06) — Sandbox Defaults to Light Mode

### Changed

- **The Prompt Sandbox now opens in light mode by default** (Owner mandate). The page bootstrap no longer follows the OS `prefers-color-scheme`; it starts light and only switches to dark when the Owner has explicitly chosen dark with the toggle (the choice persists in `localStorage`).

### Verified

- Real browser run with the OS colour scheme emulated as `dark` and no stored preference: `data-theme="light"`, body background `rgb(248, 250, 252)`. With an explicit stored `dark`, the page stays dark.

---

## SubFaber v3.45.3 (2026-12-06) — BPE Counts Follow the Draft Text

### Fixed

- **The BPE number stayed frozen while typing.** It was only ever taken from the server snapshot (the SAVED text), so a Rules box of 478 characters showed 118 BPE and a 3,314-character draft still showed 118 while Gemini reported 987. The panel now re-measures BPE for the draft text after a 300 ms debounce through the free `local` engine (no API key, no network), with stale responses discarded by a sequence counter. Gemini numbers are still cleared on edit so nothing stale is displayed.

### Verified

- Real browser run: Rules BPE `0` → `880` for a 3,270-character draft → `3` for a short text; screenshot `.playwright-mcp/sandbox-bpe-draft-live.png`.

---

## SubFaber v3.45.2 (2026-12-06) — BPE and Gemini Token Counts Side by Side

### Changed

- **Each editor box now shows the BPE estimate and the exact Gemini count together** (`· 221 BPE · 223 Gemini`) instead of replacing one with the other. The Gemini number appears after `Measure exact` (or `Test key`) succeeds, is styled in the accent colour, and disappears the moment the text changes so a stale count is never shown. The Token Metrics summary shows both values per field.

### Fixed

- The BPE line stayed at `BPE pending` after measuring because the lookup searched children of the token span instead of the span itself; it now updates in place.
- Exact measurement errors are labelled honestly (invalid key, model unavailable, permission, quota) and a 45-second timeout prevents a stuck button.

---

## SubFaber v3.45.1 (2026-12-06) — Token Metrics Spacing Polish

### Fixed

- **The Measure exact button no longer sticks to the description text above it.** It now carries symmetric vertical breathing room (`margin: 0.75rem 0 1.25rem`) matching the gap to the key field below, so the Token Metrics section reads evenly top and bottom.

---

## SubFaber v3.45.0 (2026-12-06) — Exact Gemini Token Counts with In-Panel Key Validation

### Added

- **The Gemini API key can be validated from the Prompt Sandbox.** A `Test key` button next to the key field runs one free `countTokens` probe and reports `Key valid` or the real reason for rejection (invalid key, model unavailable for this key, missing permission, quota). The key lives in the browser tab's `sessionStorage` only: it is sent per request, never written to Redis, logged, or echoed back.
- **Exact counts use the model's pure tokenizer path.** `GeminiService.countTokensForText(text)` posts only `contents` to `countTokens` (no default translation prompt, no `systemInstruction`), so the number matches the text on screen: "Hello world" is 2 tokens, not 137. The offline `LocalTokenizer` is no longer used by the panel; `countTokens` with the Owner's key is the single accurate source.

### Fixed

- **Measure exact reported `countTokens unavailable` even with a key typed in the panel.** The route received no provider, so the key was never used. It now builds a provider from the per-request panel key (a factory is injectable for hermetic tests), unwraps the `TranslationProviderFactory` wrapper, and returns structured errors instead of a generic message.
- Empty or whitespace-only text counts as 0 without any API call.

### Verified

- Real browser run against a local instance with the Owner's real key: `Test key` → `Key valid — countTokens OK (2 tokens for a probe)`; `Measure exact` → System Prompt 223, Few-Shot 326, Rules 0.
- Live `countTokens` on the active sandbox row: template 648, few-shot 769, rules 484, assembled system 1,877, user prompt 597.
- Hermetic tests cover the pure path, wrapper unwrapping, fallback, null, throw and the per-request key factory; the full tracked suite is green.

---

## SubFaber v3.44.0 (2026-12-06) — Live Token Metrics in the Prompt Sandbox

### Added

- **The Prompt Sandbox now shows token counts next to the character counts, and can measure exact Gemini tokens on demand.** Each editor box displays its BPE estimate (gpt-tokenizer) beside `N / 50,000 characters`, and a new Token Metrics section shows the System Prompt, Few-Shot, Rules and Last run (Gemini) figures. The `Measure exact` button asks the backend for the official Gemini counts: the free `countTokens` REST call through the configured Gemini client, and the official offline `LocalTokenizer` from `google-genai` (one Python subprocess for all fields). Counts are labelled honestly: `BPE` is a local estimate, `Gemini tokenizer` is the official local tokenizer, and `countTokens` is the live API figure.
- **`POST /api/sandbox/measure-tokens`** (key-gated like every sandbox endpoint) accepts `{ texts, engines }`, validates the 50,000-character limit per field, and returns per-field `local`, `gemini`, `localTokenizer` plus a structured error when an engine is unavailable. `GET /api/sandbox/config` gains additive `tokenMetrics` (BPE per field, 0 for an empty Rules box) and `lastRun` fields; legacy clients keep working.
- **Last-run Gemini usage is recorded** from `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, `cachedContentTokenCount`) so the sandbox can show what the most recent real translation actually cost, with zero extra API calls.
- **`scripts/gemini-token-count.py`** is the tokenizer bridge (UTF-8 stdin, single or multi-field JSON, cached Hugging Face assets via `HF_HOME`). It is tracked through an explicit `.gitignore` exception because `scripts/*` is otherwise ignored.

### Notes

- Token counting is free: `countTokens` is not billed and does not consume inference quota. The offline tokenizer needs `pip install "google-genai[local-tokenizer-transformers]"` on the host; when it is absent the UI reports unavailability instead of failing.
- The BPE estimate is not the Gemini tokenizer; for the live sandbox row it reads 221/293/89 against 224/345/0 exact for the official template, few-shot and empty rules.

---

## SubFaber v3.43.3 (2026-12-04) — Cross-spawn and ws Security Patches, Five-Phase SOP and Approval Gate

### Security

- **Two production dependencies carried newly published advisories.** `cross-spawn` 7.0.6 was exposed to command injection when spawning batch files on Windows (GHSA-ghv9-86vm-4v8m) and to argument injection through backslashes before a double quote (GHSA-m6qr-m48x-3xhh), both rated critical. `ws` 8.21.3 was exposed to memory exhaustion through unbounded automatic pong responses (GHSA-37g9-w4hg-h9qr), rated high. The lockfile now pins `cross-spawn` 7.1.2 and `ws` 8.23.1, and `npm audit --omit=dev --audit-level=high` reports zero vulnerabilities. Both packages are transitive: `ws` comes through `cycletls`, and no file under `src/` requires either package directly, so no application code changed. The advisories reached the audit feed between the CI runs of v3.43.2 and the previous governance commit, which is why CI went red on a commit that touched no dependency.

### Added

- **The workspace now runs every task through a five-phase execution loop with an approval gate.** `.roo/rules/01-claude-code-sop.md` defines Explore & Plan (strict read-only), an Approval Gate, Surgical Implementation, Mandatory Terminal Verification with the project's own commands, and Autonomous Self-Healing capped at five attempts. The Fullstack mode in `.roomodes` and the core protocol's autonomy clause now point at it. A small task the Owner names precisely in the mandate is pre-approved; a message starting with `[FAST]` substitutes for approval except for destructive actions, security boundaries, releases and pushes, new dependencies, and any weakened test or gate.

## SubFaber v3.43.2 (2026-11-29) — Deterministic Backoff Test and a Local Screenshot Gate for UI Commits

### Fixed

- **The DeepL retry-backoff test failed at random with no code change** (`exponential: 87ms > 96ms`, about one run in fourteen). It compared two elapsed timer gaps, and those gaps overlap by design: the first wait is floored at 50 ms, the second is jittered between 64 and 96 ms, and timer slop adds a few milliseconds to each, so a correct exponential backoff could still produce a first gap larger than the second. The test now records the delay the code requests and asserts the exact values 50 ms then 80 ms. It is stricter than before: with the production backoff deliberately changed to a fixed delay, the new test fails with `attempt 1: 40 * 2^1 = 80ms (dapat 50ms)`.

### Added

- **A local gate blocks a UI commit that carries no fresh screenshot.** `scripts/ui-evidence-gate.js` runs in the pre-commit hook between the constraints floor guard and the full test suite. When a staged change touches `public/`, it requires at least one `.png` under `.playwright-mcp/` that is newer than the newest edited `public/` file, and refuses the commit otherwise. It is pinned by `src/utils/ui-evidence-gate-regression.test.js` (UE-1 to UE-7), covers every exit code, and fails closed (exit 2) when it cannot run. It runs locally only: `.playwright-mcp/` is not committed, so the gate is not wired into CI. It cannot prove that the page was looked at; it stops a UI change from being committed with no screenshot at all.

## SubFaber v3.43.1 (2026-11-29) — Just Fetch Mode No Longer Shows the Translation API Keys Card

### Fixed

- **The "Translation API Keys" card stayed visible in Just Fetch (No Translation) mode.** `toggleNoTranslationMode()` in `public/config.js` hid only the legacy `#geminiCard`. The Trinity module (`public/js/trinity-agents.js`) hides that legacy card permanently and mounts `#trinityRoot` — the "Translation API Keys" parent card — as its replacement, so the toggle was hiding an element that was already hidden and never touched the card the user actually sees. The toggle now resolves `#trinityRoot` and hides it in Just Fetch mode and restores it when translation is re-enabled, leaving only the "Subtitles API Keys" card in that section.
- **A later Trinity re-mount could re-expose the card.** `mount()` removes and rebuilds `#trinityRoot` with a fresh inline style, so a rebuild after the toggle had run would have brought the card back. `mount()` now reads the live configuration through the existing `getEffectiveConfig()` and builds the root hidden whenever `noTranslationMode` is active. Both defects were reproduced live in a browser before any code was changed and are pinned by `src/utils/no-translation-trinity-visibility-regression.test.js` (NT-1 to NT-5).

## SubFaber v3.43.0 (2026-11-27) — Incident Terminal-State Closure, Zombie-Test Root Cause, Floor-Guard Direction Fix

### Fixed

- **`PROHIBITED_CONTENT` incidents no longer stay "still closing" forever.** The engine opened this incident with `outcome: 'in_progress'` and never closed it on any of its three exits — a successful recovery stage, a fallback-served batch, and a thrown failure. The Telegram battle-log therefore reported a finished recovery as `⏳ still closing…`. Each exit now closes the incident with the existing taxonomy (`recovered`, `fallback`, `failed`). The two other incident types that open in progress (`MISMATCH_RETRY`, `AGENT_INSPECTOR_SEMANTIC_RETRY`) already closed correctly and are unchanged.
- **The documented command for running one test file no longer hangs the process.** `docs/RELEASE_PIPELINE_REFERENCE.md` told every agent to run `node --test <target-file>`. Loading `src/handlers/subtitles.js` — the `require` chain, not any test hook — instantiates module-level `setInterval` timers in `src/utils/sessionManager.js` that keep the event loop alive forever, so a run without `--test-force-exit` never exits and becomes an orphaned process. This is the root cause of the 17 orphaned processes cleaned up in v3.42.0. The documented command now carries `--test-force-exit`, and `src/utils/zombie-root-cause-regression.test.js` fails the suite if the documentation, the tracked runner, or the timer wiring regresses.
- **The floor guard misread a "must not fall" value as loosened when it carried a version label.** A measured row such as `903 (v3.43.0) | must not fall` made the guard report `threshold-loosened`, because the label's digits were counted as extra thresholds and the direction words were then read in the wrong position. Version labels and dates are now stripped together with their parentheses before the direction is read. Raising such a value is clean; lowering it is still caught (`FG-11`).

### Added

- **Mechanical incident terminal-state gate** — `src/services/incident-terminal-state-gate.test.js` parses `translationEngine.js` and fails the suite when an incident type is opened as `in_progress` without a matching `_closeIncident` call, when a `_logIncident` call carries no literal type, or when closers would be outnumbered. This closes the open gap recorded in core protocol §5.4 on 2026-11-14. It was proven red against a real leak before it was trusted.
- **Per-exit terminal-state pins** — `src/services/incident-terminal-state-regression.test.js` drives the engine through each `PROHIBITED_CONTENT` exit and asserts the incident reaches a final state. All four were red against the pre-fix engine.

## SubFaber v3.42.1 (2026-11-27) — CI Hotfix: Workflow YAML Was Invalid

### Fixed

- **The CI workflow file did not parse, so the v3.42.0 run failed before any job started.** Three step names in `.github/workflows/ci.yml` contained an unquoted `: ` (`full history: the floor guard…`, `committed range: the working tree…`), which YAML reads as a new key-value pair. GitHub reported "This run likely failed because of a workflow file issue" and scheduled no job. The colons are replaced with commas; the file now parses, with `services` and `strategy` as sibling job-level keys and all nine steps intact. The lesson is recorded in the core protocol's release reference: parse a workflow file locally before committing it.

## SubFaber v3.42.0 (2026-11-27) — House Upgrade & Cleaning: MCP-Safe Process Gates, Live Redis in CI, Governance Repairs

### Added

- **MCP servers can no longer be killed by name.** The local destructive-command guard (`dcg`) now blocks every name-addressed stop — `taskkill /IM`, `Stop-Process -Name`, piping a process list into `Stop-Process`, `pkill node`, `killall node` — and blocks printing an env file. Verified with a 16-case proof: every bulk shape is refused while a single triaged PID and the normal release commands stay allowed. The MCP servers (Context7, Firecrawl, Playwright) share the `node.exe` image, so one name-addressed kill took every MCP tool down until the UI was restarted by hand.
- **`scripts/proc-triage.js` — a read-only process triage.** Lists every `node.exe` with its parent, start time, listening ports and an owner class (MCP server, test runner, SubFaber server, this script), and prints only a script marker, never a command line, so no secret can reach the transcript. It never stops a process. Pinned by `src/utils/proc-triage-regression.test.js` (PT-1 to PT-3): no termination API in its source, only the two read-only listers are launched, and the summary must match the rows it printed.
- **Live Redis integration tests now run in CI.** The workflow starts a `redis:7-alpine` service and sets `REDIS_INTEGRATION_PORT`, so the 14 live-Redis tests execute instead of being skipped on every push.

### Changed

- **Core protocol gains §11.5 "Process lifecycle & MCP preservation".** It mandates triage-before-kill, acting on one identified PID, recording every kill in the relay state, and one-process-per-task; `.roomodes` Rule 9 and `docs/RELEASE_PIPELINE_REFERENCE.md` §6 point at it. This restores a rule that existed until the 2026-10-27 and 2026-11-10 protocol slimming removed it, which is the root cause of the MCP-server kills.
- **Core protocol sampling contract corrected to SEND-ALL v2.** The stale HYBRID GUARD sentence (penalties suppressed for `3.x-strict`) contradicted `docs/PROVIDER_CONTRACTS_REFERENCE.md` §3 and the shipped engine since v3.39.5; it now states the contract that the code already honours.
- **`docs/PROVIDER_CONTRACTS_REFERENCE.md` §5 corrected to "Basic by default".** The runtime resolves the mode through `resolveTrinityModeForConfig(config)` (`config.trinityMode` > `config.trinity.mode` > `basic`) since v3.33.0; the document still described a hard-coded constant.
- **Three dead scripts removed from `package.json`:** `test:release`, `test:manual` and `update:anime-list` pointed at `scripts/run-tests.js` and `update-anime-list.js`, neither of which has existed in this repository since 2026-03-17.

## SubFaber v3.41.3 (2026-11-26) — no-undef Locked: Four Silent ReferenceErrors Closed

### Changed

- **`no-undef` is now locked to `'error'` in ESLint.** Until this release the rule was never enabled, so a reference to a variable that does not exist was syntactically valid and invisible to both `node --check` and the linter — it could only fail at runtime. That is how three `ReferenceError`s reached production in v3.41.1/v3.41.2. Enabling the rule reported 278 hits across 6 active files. Every one was classified against its real runtime scope; none was silenced with `eslint-disable`, and `config`, `message`, and `text` were deliberately **not** declared as globals because that would have hidden genuine defects. **Result: 0 `no-undef` errors** across `index.js`, `src/`, `public/`, and the ESLint config.
- **215 legitimate globals declared explicitly, each with recorded evidence.** 211 are browser globals inside functions that are embedded into page HTML through `.toString()` (`autoSubsRuntime` and the two identity helpers), where `document`, `window`, `PAGE`, `BOOTSTRAP`, `tt`, and `EventSource` are real. Four are page-level globals that genuinely exist at runtime: `closeInstructionsModal` / `closeSubToolboxModal` (assigned as `window` properties at the top of `config.js`), `initStreamWatcher` (assigned on `window` by `quickNav.js`), `handleStreamUpdate` / `forwardMenuNotification` (hoisted top-level function declarations in the same page script), and `resolveStreamUrlRedirect` (now embedded by this release — see Fixed). No dependency was added: the `globals` npm package is intentionally not used.
- **The Telegram registry-metadata block is now one pure function instead of two divergent copies.** `resolveTelegramRegistryMeta()` in `src/utils/telegramFinOps.js` replaces the 70-line `typeof x !== 'undefined'` chain that was duplicated in `index.js` (xEmbed) and `src/handlers/subtitles.js` (normal translation). **The two copies were not the same pattern and were ported separately:** the normal-translation path passes `{ config, translationEngine, activeApiKey, teleMsg }` because those names really exist in its scope, while the xEmbed path passes `{ teleMsg }` only. Precedence order and every result are unchanged — proven by running the original block and the new resolver side by side across 58 input combinations (0 mismatches) before any production file was edited.

### Fixed

- **Auto-subtitles redirect resolution never worked — the call always threw.** `autoSubsRuntime()` calls `resolveStreamUrlRedirect(streamUrl)`, but that function was declared only inside the *embedded-subtitles* page script, a different script. On the auto-subtitles page the call threw `ReferenceError` on every invocation; a surrounding `catch (_)` swallowed it, so `resolved` stayed `null` forever while the UI still told the user "Resolving stream URL...". The helper now lives in `src/utils/streamUrlIdentity.js` (next to the identity helper it belongs with) and is embedded into the page before the runtime executes. Redirect following now actually runs for same-origin URLs.
- **Toggling the Force SRT checkbox threw `ReferenceError`.** `toggleUrlExtensionTestGroup()` was declared *nested inside* `setupEventListeners()` but also called from `syncForceSRT()` — the Force SRT checkbox's own change handler, defined in the sibling function `loadConfigToForm()`, which could not see it. Every toggle of that checkbox threw `ReferenceError: toggleUrlExtensionTestGroup is not defined`, so the handler aborted before it could re-evaluate the dependent URL-extension-test group. The function is hoisted to the enclosing IIFE's top level, so both callers resolve it. Its logic is unchanged.
- **The "Invalid API key" alert in the Trinity rotation-key tester never appeared.** `trinity-agents.js` guarded the call with `typeof showAlert === 'function'`, but `showAlert` is a function scoped inside the `config.js` IIFE and was never a global — the guard was always false. `config.js` now exposes it as `window.__SUB__showAlert` (the same pattern already used for `__SUB__getCurrentConfig`), and the tester reads it from there, keeping its defensive guard.
- **Trinity `mount()` always received `null`.** `public/js/config-loader.js` read `typeof currentConfig`, a variable scoped inside `config.js` and never visible from the loader. It now reads the live value through `window.__SUB__getCurrentConfig`, so the configuration argument and the `_lastKnownConfig` safety net are populated as intended.

### Added

- **Whole-tree `no-undef` gate** (ND-4) in `src/utils/no-undef-scope-regression.test.js`. It runs ESLint programmatically over the active tree and fails on any undefined reference, so this class of defect can no longer pass unnoticed regardless of which file it appears in. **ND-4b is a control that proves the detector can fail**: a temporary file containing a deliberately undefined reference must be reported, so ND-4 cannot pass vacuously. ND-4 was observed **RED with 63 errors before any code was changed, then GREEN after**.
- **Behaviour pins for the Telegram resolver** (ND-5, ND-5b, ND-5c, ND-5d): no throw when every source is absent, precedence order for keys / model / wallet, a control proving real input changes the output, and a call-site contract asserting each file passes only the names that exist in its own scope — so the `typeof` chain cannot quietly return.

### Known Limitations

- **One defect is deliberately left in place: the "Engine:" regex captures the wrong value.** Both Telegram report builders extract the model with `/Engine:[^\w]*([a-zA-Z0-9._-]+)/i`, but the real report line is `🧠 <b>Engine:</b> <model>`. After `Engine:` the next characters are `</b>`, so the capture group takes the letter `b` from the tag, never the model name. This has never produced a correct value; it stayed hidden because the engine and config sources normally resolve the model first. The mandate for this release was to change no behaviour, so the quirk is **pinned, not fixed** (ND-5q) — any future change to it will be intentional and visible.
- **The auto-subtitles redirect fix changes observable behaviour by design.** It now issues a `HEAD` request to same-origin stream URLs that previously was never sent. Cross-origin hosts are still skipped (CSP) and every failure path still falls back to the original URL.
- **The "Invalid API key" alert and the Force SRT toggle now do what they were written to do**, which is itself a behaviour change: an alert that was silently suppressed is now shown, and a checkbox handler that threw now completes.

## SubFaber v3.41.2 (2026-11-26) — Live Redis Verification & Gemini Auth-Failure Cache Scope Fix

### Fixed

- **Gemini key validation no longer hangs on the authentication-error path.** In `POST /api/validate-gemini`, the cache key `geminiAuthFailureCacheKey` was declared with `const` inside the handler's `try` block but referenced inside the sibling `catch` block. A `const` is block-scoped, so every authentication failure threw `ReferenceError: geminiAuthFailureCacheKey is not defined` before `res.json()` could run — the request hung until the client timed out, and the auth-failure cache (which exists so a known-bad key is rejected without another round trip to Google) was never written. The key is now declared with `let` at function scope, before the `try`, and assigned inside it. The empty-key guard returns early before the `try`, so the `catch` can never observe an unassigned key.

### Added

- **Live-Redis integration suite** (`src/storage/redis-live-purge-integration.test.js`, 13 tests). Until now the v3.41.1 `delete()` truthiness fix was only proven against a stubbed Lua reply; the real shape returned by `ioredis` was never observed. Against a real Redis this suite now proves, for `RedisStorageAdapter.delete()`: present key → `true`, absent key → `false`, **already-expired key → `false`**, and delete-twice → `true` then `false`. It captures the raw Lua reply directly (`[1, 1, size]` for a present key, `[0, 0, 0]` for an absent one) and exercises the complete write → purge → gone cycle for permanent (`translation:t2s__*`), bypass (`bypass:*__u_*`), partial, and xEmbed caches (including `listEmbeddedTranslations()` returning empty afterwards). It also pins the Filesystem/Redis `delete()` parity.
- **Scope-regression pins** (`src/utils/no-undef-scope-regression.test.js`, 3 tests). The project ESLint config enables only `no-unused-vars`, so a reference to an out-of-scope variable is syntactically valid and invisible to both `node --check` and ESLint. Three production `ReferenceError`s escaped that way (the v3.41.1 `badge` and `translationGen` defects, and the one fixed here). ND-1 and ND-2 pin the two known cases at the source level; ND-3 is a control that proves the detector itself can fail, so the pins cannot pass vacuously.

### Verified

- Full suite **868 total / 868 PASS / 0 FAIL / 0 SKIP** (78 files) with `REDIS_INTEGRATION_PORT` pointed at a local Redis. The pre-existing test `atomic quota scripts stay exact under concurrent writes on real Redis` — the single valid SKIP in every earlier run — now executes and passes.
- **Safety guardrail honoured.** The live suite writes only to Redis DB 15 under a per-process key prefix, forces `REDIS_PREFIX_MIGRATION=false` so no cross-prefix scan runs, and never issues a flush command (asserted mechanically against the test's own source). It snapshots the pre-existing sandbox keys in DB 0 before running and asserts afterwards that none of them disappeared. The sandbox key present throughout was intact before and after every run.

### Known Limitations

- **0 SKIP is conditional on `REDIS_INTEGRATION_PORT` being set.** That gate is pre-existing design, not something this release changed. In an environment with no reachable Redis (for example CI) the 13 live tests skip again and the count becomes **14 SKIP** (the 13 live tests plus the pre-existing quota test). They do not fail, and in that mode the file opens no Redis connection at all. This was confirmed by running the suite both with and without the variable: 13 × `# SKIP` with none of the connection errors, and 13/13 passing with it.
- **The `validate-gemini` fix is proven by a scope pin, syntax check, and lint — not by a behavioural handler test.** `index.js` calls `startTelegramBot()` unconditionally at module load, so requiring it from a test would start the Telegram polling engine against real environment values. A behavioural test was judged not worth that side effect; the scope pin with its negative control is the chosen evidence.
- **Deferred to v3.41.3 by Owner decision: locking `'no-undef': 'error'` in ESLint.** A full audit classified 2,624 hits across 128 files. Exactly one was a genuine defect (fixed here). The other 277 non-backup hits are safe code: 212 are a browser function embedded via `.toString()`, 55 are `typeof`-guarded Telegram identifiers, and 5 are `window.` globals and a locally-declared function. Enabling the rule today would turn all 277 red, and declaring `config`/`message`/`text` as Node globals to silence them would hide real bugs. The prepared globals configuration is preserved for that follow-up.

## SubFaber v3.41.1 (2026-11-24) — Cache Coherence Sweep: Telegram Delete Now Purges the Real Key

### Fixed

- **Deleting a subtitle through the Telegram bot now actually removes it from Stremio.** The permanent translation cache is written under the `t2s__{baseKey}` storage prefix, but the bot's `del_reg` / `flush_do` handlers deleted the bare `runtimeKey` under the `translation` namespace — a key that never existed — and then reported success. All deletions now route through a single purge function (`purgeTranslationCacheByKeys`) that uses the canonical key helper, so the `t2s__` prefix can never be missed again. Bypass entries were already correct and remain so.
- **The Redis adapter's `delete()` now returns the truth.** `RedisStorageAdapter.delete()` previously returned `true` unconditionally while the Lua script's actual `DEL` count was discarded. It now returns whether the content key was really deleted, matching `FilesystemStorageAdapter`. The bot reports the real number of keys removed (or "already purged" when zero) instead of a false success. No existing caller treated `false` as a system failure; the `if (deleted)` guards in `autoSubCache` / `syncCache` now correctly skip index cleanup when the key was already absent.
- **Dead import that silently killed Telegram xEmbed reports.** `index.js` imported `registerDeletionTarget` from `telegramBot.js`, which never exported it. The resulting `TypeError` was swallowed at debug level and the entire xEmbed completion report never reached Telegram. The dead call is removed; xEmbed deletion is handled through the registry entry instead.
- **Zombie writes after a purge are blocked.** A monotonic generation counter keyed on `runtimeKey` is captured when a translation starts and re-checked at all four cache write points (partial, bypass, permanent, error). An in-flight job that finishes after its key was purged can no longer write the deleted cache back. Keyed on `runtimeKey` so purging a Bypass entry does not disturb a Permanent in-flight job for the same `baseKey`.
- **In-flight state and the shared lock are cleared on purge.** Both bypass and permanent entries clear `translationStatus`, `inFlightTranslations`, and the shared translation lock at `runtimeKey`, and bump the per-user `SUBTITLE_SEARCH_REV` so the Stremio subtitle list refreshes immediately for that user.
- **xEmbed derived translations are now deleted with their registry entry.** Embedded translations live under a derived cache key the registry never knew about. The registry now stores `embeddedKeys: [{ videoHash, cacheKey }]`, and purge calls a new `deleteTranslatedEmbedded()` that removes the key and drops it from the per-video index. The original embedded track is never touched.

### Changed

- **Telegram registry entries carry purge metadata.** `registerCompletedSubtitle()` now accepts `baseKey`, `runtimeKey`, `bypass`, `userHash`, `trinityMode`, `trinityChannel`, and `embeddedKeys`. `sourceFileId` is no longer sent as a "key" (it is a key component, not a storage key). Legacy entries written as `keys: [runtimeKey, sourceFileId]` are normalised on read by a new `normalizeRegistryEntry()` helper — the bypass suffix is parsed from the legacy key and never double-appended.
- **Registry dedup keys on `(baseKey, bypass, userHash)` instead of `(title, provider)`.** Two translations of the same title under different Trinity modes, doors, or namespaces are now separate entries instead of one silently replacing the other. Permanent and Bypass entries for the same `baseKey` coexist.
- **The Telegram subtitle list shows a namespace badge** (`Pro · anthropic · Kekal`, `— · — · Bypass`, `Lama · Kekal`, with `· xEmbed` when applicable) so entries that share a title can be told apart.
- **The `MAX_REGISTRY_ENTRIES = 200` cap is a Telegram menu limit only.** Entries that fall off the menu are never deleted from storage; Redis TTL / LRU remains the sole eviction authority for cached data.
- **Storage key helpers moved to `src/utils/cacheKeys.js`.** `TRANSLATION_STORAGE_PREFIX`, `getTranslationStorageKey()`, and `isValidTranslationKey()` now live in the leaf-module cache-key SSOT so `telegramBot.js` can use them without creating a `subtitles.js ↔ telegramBot.js` import cycle. Byte-identical contract; `subtitles.js` re-imports them.

### Added

- **New regression suites (35 tests):** `telegram-registry-regression.test.js` (7 — import surface, key-helper byte identity, two-way require safety), `redis-delete-truthiness-regression.test.js` (7 — Redis/Filesystem delete parity on present, absent, orphan-meta, and non-array replies), and `cache-purge-regression.test.js` (21 — purge-by-entry-type, legacy bypass migration, generation gate, registry dedup/metadata, xEmbed deletion, a behaviour test that executes `renderRegistryPage` end to end, and a scope pin for the zombie gate). Red-first evidence was observed for every defect before the production edit.

### Verified

- Red-first: CCS-P1-1/3/4/5/6, CCS-P2-R2/R3/R4, and CCS-P2-P1/P2/P3/P4/Z1/Z2/Z3 all observed failing on the pre-fix engine; green after. Full tracked suite **852 total / 851 PASS / 0 FAIL / 1 SKIP** (valid live-Redis skip), 76/76 files discovered; Prettier and ESLint clean (0 errors). **Two defects that no linter could see were caught before release.** Neither `node --check` nor ESLint reports them, because the project ESLint config enables only `no-unused-vars` and a reference to an undeclared variable inside a template literal or function body is syntactically valid. (1) An `apply_diff` block silently failed to insert the badge declaration and left `${badge}` undefined; an out-of-tree probe proved the broken build sent `badge is not defined` and zero Telegram messages. CCS-P3-R1 now executes `renderRegistryPage` and fails on that state. (2) The zombie gate's generation was captured in `handleTranslation()` while all four write-point checks live in the sibling function `performTranslation()`, so every production cache write would have thrown `ReferenceError: translationGen is not defined` and failed the translation after the engine had already spent tokens — a worse regression than the defect being fixed. CCS-P2-Z4 was observed red first, the capture was moved into `performTranslation()` (identical semantics: it is invoked synchronously with no intervening `await`), and it is now green. No test performs a real `performTranslation` cache write, which is why a green suite did not catch it; that coverage gap is recorded as an open item.
- Deferred by Owner decision: engine `entryCache` keying (inert — `CACHE_TRANSLATIONS=false`) and the Gemini generation-key-vs-wire default asymmetry (namespace churn, not poisoning) are recorded as technical debt, not addressed here.

## SubFaber v3.41.0 (2026-11-22) — Gemini Prefill Purge, Generation Params in Cache Keys & Paired-Quote Preservation

### Changed

- **Purged the Gemini model-turn prefill hack.** The Translation wrapper no longer stitches a continuation anchor (`<answer>\n<s id="N">`) onto the end of user content, and both Gemini transport paths (non-stream `generateContent` and SSE `streamGenerateContent`) no longer truncate the user turn to inject a praised-up `model` turn (`Task confirmed. Executing the strictly isolated raw data pipe localization stream now.`). The injected model turn was disrupting the reasoning/thought phase of Gemini 3.x models and weakening 1:1 ID-parity compliance. The Gemini door now mirrors the OpenAI/Anthropic contract exactly: user content ends with an explicit text directive (`Begin your output with the <answer> block, starting with the first entry <s id="N">.`), and the API payload is the official standard shape — `systemInstruction` at top level plus `contents` ending with a single `user` role. The dead `isPrefillSupported()` gate (prefill only existed for Gemini ≤ 3.1) was removed. The Smart Preamble Scrubber in `parseXmlBatchResponse()` remains as the defensive parser, and PROHIBITED_CONTENT keeps its existing two-stage recovery + fallback protection.
- **Streaming progress now parses model-opened `<answer>` blocks without corrupting slot 1.** With the prefill gone, Gemini streams now begin with `<answer>\n<s id="N">` from the model's own turn. `buildStreamingProgress()` previously prepended the batch anchor whenever the text did not start with `<s` — before even stripping markdown fences — which would have produced `<s id="N"><answer>\n<s id="N">...` and corrupted the first slot. The new pipeline strips fences first, returns `null` while the stream is still mid-opening-tag (no premature anchor paste), re-attaches the anchor for a Rule-7-compliant untagged first slot (preamble ending with `</s>`), drops short chatter before the first opening `<s` tag, leaves >200-char structural anomalies untouched, and strips `<answer>`/`</answer>` wrappers.
- **Generation parameters now fork translation cache keys.** `generateCacheKeys()` includes the active LLM-influencing parameters — `temperature`, `topP`, `thinkingLevel`, `frequencyPenalty`, `presencePenalty` — in a deterministic `_g-…` key segment (e.g. `_g-t0.9p0.95`), so silent A/B parameter changes no longer serve stale cached translations. Resolution mirrors the runtime provider factory (`trinity.translation.params` overrides `advancedSettings`), normalization collapses unset/default values consistently, and the separation is active for Basic, Pro, and sandbox modes. Configs that never set any of these parameters keep the exact historical key (byte-identical — no needless cache invalidation).

### Fixed

- **Paired double quotes inside a sentence are no longer destroyed.** Stage 3.1 of `cleanTranslatedText()` previously deleted every double-quote character (`"`, `“`, `”`, `„`, `«`, `»`) wholesale, so sarcasm or legitimate quotation like `(That money was really "well spent".)` lost its quotes. XML quote entities are now converted (`"` → `"`, `' → '`), validly paired `"..."` / `“...”` spans are preserved, whole-slot wrappers (`"..."` / `«...»` around the entire slot) are stripped only when the source text itself is not quoted, and unpaired dangling quotes left by AI errors are removed through greedy left-to-right pairing — while in-word apostrophes (`Xing'anli`, `don't`) remain protected.

### Added

- **New regression suite `prefill-purge-regression.test.js` (17 tests)** pinning the new contracts: single-user-turn Gemini payload with zero `Task confirmed` residue, `<answer>`-opening streams leaving slot 1 intact, cache-key separation per parameter change (Basic/Pro/sandbox/Trinity-card override), and paired-quote preservation with wrapper/dangling cleanup. Seven legacy suites that pinned the old anchor contract were re-pinned to the explicit-directive contract (tri-door wire parity, trinity prompt matrix, context, fallback rewrap, monkey total purge, bugfix2, prompt-sandbox wire parity).

## SubFaber v3.40.3 (2026-11-21) — Dangling List References Removed & Sections Renumbered

### Added

- **Dangling numbered-list references to dropped sections are now removed and renumbered.** When a section collapses (e.g. `### TARGET-LANGUAGE RULES` with an empty `${targetLanguageRules}`), any numbered-list item referencing that section title is deleted and the remaining items are renumbered in sequence — the Owner's v2 PRIORITY line ships as `1. Structure and Markup  2. Meaning  3. Style` instead of leaving a dangling `3. Target-language rules` and an unrenumbered `4. Style`. Matching is exact-title (case-insensitive) against the headers that actually collapsed, so unrelated numbered lines elsewhere in the prompt are never touched.
- **Post-deletion blank-line flattening.** Any doubled blank lines produced where sections were removed are flattened back to a single blank line, so section junctions look exactly like a hand-written prompt.

### Verified

- Red-first: the strengthened TLR-12 (list-reference removal + renumber assertions) observed failing before the engine change, 14/14 after; TLR-13/TLR-14 controls confirm filled tokens stay verbatim with zero deletion and inline empties keep their line. Full-verbose wire dump of the Owner's complete v2 template with an empty rules box produces the exact clean target: orphan header gone, PRIORITY renumbered to `1./2./3.`, no doubled blank lines. Full tracked suite **800 total / 799 PASS / 0 FAIL / 1 SKIP**; Prettier and ESLint clean.

## SubFaber v3.40.2 (2026-11-21) — Adaptive Interpolation Collapses Orphaned Sections

### Added

- **Adaptive interpolation (line-collapse) for dropped placeholders.** When a sandbox placeholder resolves to an empty string and sits alone on its own line, the engine now removes that entire line — and if the line sat under its own markdown header (e.g. `### TARGET-LANGUAGE RULES` followed by `${targetLanguageRules}`), the orphaned header is removed too, so the experiment wire never carries empty sections or doubled blank lines. The algorithm runs a bounded fixpoint: mark empty substitutions with a sentinel, drop lines that became pure whitespace, drop markdown headers immediately followed by another header or end-of-text, repeat until stable (max 4 passes), then strip remaining inline sentinel occurrences.

### Verified

- Red-first TLR-12 observed failing before the engine change; post-fix the suite is 14/14. Invariants pinned: filled tokens are injected verbatim with zero line removal (TLR-13); inline empty occurrences (`PREFIX[]` style) still just drop the token without removing the line (TLR-14); intentionally blank template lines elsewhere are untouched; the official wire stays byte-identical (no empty tokens in the official template, no sentinel ever produced). Collateral suites 110/110; full tracked suite **800 total / 799 PASS / 0 FAIL / 1 SKIP**; live sandbox loop confirmed separate hash8 for empty (`af368557`) vs filled (`5f7cd112`) rules on the Owner's v2 template. Prettier and ESLint clean.

## SubFaber v3.40.1 (2026-11-21) — Rules Field Becomes Pure Opt-Out

### Changed

- **"Malay Target Language Rules" is now a pure opt-out field.** Filled = the rules are sent in the prompt; empty/null = **no rules are sent at all** — the `${targetLanguageRules}` token is dropped from the experimental wire instead of falling back to the official pack text (previously an empty box silently injected the official 319-character rules). The box now starts empty with no official pre-fill, and its help text states the semantics explicitly. Whitespace-only values remain rejected with a friendly field error. The sandbox hash8 3-tuple follows the real wire (rules component is `''` when opted out), so rule-on/rule-off experiments never share a cache entry. Outside the experiment loop (production path) nothing changes: the official template carries no token and the official wire stays byte-identical.
- **Dead `officialMalayTargetLanguageRules` payload dropped from the sandbox GET snapshot** — with opt-out semantics the panel no longer needs an official fallback, so the unused field was removed from the route response and the panel's response assertion (zero dead code).

### Verified

- Red-first: TLR-7/TLR-10/TLR-11 observed failing before the production edit; post-fix the suite is 11/11. Playwright live loop on the local server: filled rules → active `hash8=86b359c2`; empty rules → 200 with hash8 `65de962a` and the box stays empty (0 characters, no official pre-fill); reset → 200/inactive. Collateral suites 88/88; full tracked suite **797 total / 796 PASS / 0 FAIL / 1 SKIP**; Prettier and ESLint clean.

## SubFaber v3.40.0 (2026-11-21) — Target Language Rules Placeholder & Third Sandbox Experiment Field

### Added

- **Fifth interpolation token `${targetLanguageRules}`** in the translation engine. The engine now interpolates a per-target rules block alongside `${sourceLabel}` / `${targetLabel}` / `${targetLabelShort}` / `${fewShot}`; the official template is untouched (official wire stays byte-identical), while Owner experiment templates can place the token wherever needed (typically at the end of the MEANING section).
- **`targetLanguageRules` field in the Malay language pack** carrying the Owner's verbatim rules: natural Malaysian Malay vocabulary (tak, dah, boleh, kereta, telefon), a hard ban on Indonesianisms (nggak, udah, bisa, mobil, ponsel), inclusive/exclusive "kita"/"kami" accuracy, and relationship-matched pronouns (saya/awak, aku/kau, kinship terms) kept consistent across a scene. The generic pack ships an empty string, so the token is dropped cleanly for all non-Malay targets — the 433-language neutral contract holds and no Malay text can leak into other targets.
- **Third experiment field "Malay Target Language Rules" in the `/sandbox` panel** — same experiment loop as the prompt text and few-shot: same Redis row, same enable switch, same Save & Activate / Reset to Official, per-field empty fallback to the official pack text, friendly field errors, character counter, and Copy Draft integration. The placeholder guide now lists all five supported tokens.

### Changed

- **Sandbox hash8 widened to a 3-tuple** `SHA-256(JSON.stringify([template, fewShot, rules]))` (first 8 hex). Rule-only experiments now produce a fresh `-sbx-{hash8}` cache namespace automatically; existing experiments get one cache bust on upgrade. The mandatory-placeholder warning list intentionally stays at `sourceLabel` / `targetLabel` / `fewShot` (v3.39.3 Owner decision — the official template carries no `${targetLanguageRules}`, so warning on it would be a false positive on every save).

### Verified

- Red-first: new `target-language-rules-regression` suite observed 8/10 failing before production edits, 10/10 after; collateral suites 126/126; full tracked suite **796 total / 795 PASS / 0 FAIL / 1 SKIP** (sole SKIP = pre-existing live-Redis integration). Playwright live loop on the local server: third box rendered with the 319-character official fallback, `PUT` with experimental rules activated (`hash8` confirmed), reload rehydrated from Redis, whitespace-only rules rejected with a friendly `fieldErrors` 400, Reset restored the official text. `node --check`, Prettier, and ESLint clean.

## SubFaber v3.39.9 (2026-11-21) — Sandbox Tuning Range Widening & Label Hints

### Changed

- **Previous Context and Future Context ranges widened to 0–50** (from 0–30 / 0–15) in the single-source-of-truth `TUNING_LIMITS`, per Owner directive. Validation, engine sanitization, `GET /config` `limits`, and the panel's defensive fallback all follow automatically; `0` remains a valid explicit value that drops the context blocks entirely.
- **Field labels now carry their ranges** in the `/sandbox` panel: `Batch Size (1–400)`, `Previous Context (0–50)`, `Future Context (0–50)`, so acceptable values are visible without consulting documentation.

### Verified

- Regression pins updated for the new boundaries: `51` rejected for both context fields, the new `50` edge accepted; targeted tuning suites 20/20; live HTTP probe on the local server confirmed `limits` payload `0–50/0–50`, `PUT` with `previousContextSize:50/futureContextSize:50` accepted (200), `futureContextSize:51` rejected (400), and all three range-hint labels present in the served shell. Full tracked suite re-run by the pre-commit gate on commit.

## SubFaber v3.39.8 (2026-11-21) — Sandbox Live-Status Tuning Visibility

### Added

- **`Tuning` fact in the `/sandbox` Live status card.** The status card now shows the persisted chunking/context tuning state at a glance — `Tuning: 40 / 5 / 3` when values are saved (`·` marks unset fields, e.g. `40 / · / 15`), `Tuning: Engine defaults` when all three are empty — rendered from the existing GET config snapshot with zero new backend logic. This closes the visibility gap where tuning-only experiments (prompt text unchanged) left `hash8` and `active` looking unchanged.

### Verified

- Render logic proven against live server payloads for all three states (empty / full `40/5/3` / partial `40/·/15`); `node --check`, Prettier, and ESLint clean; full tracked suite re-run by the pre-commit gate.

## SubFaber v3.39.7 (2026-11-21) — Sandbox Chunking & Context Tuning Controls

### Added

- **Chunking & context tuning fields in the Prompt Sandbox panel (`/sandbox`).** The Owner can now tune `batchSize` (1–400), `previousContextSize` (0–30), and `futureContextSize` (0–15) live through the same experiment loop as the prompt text: same Redis row (`session:sandbox:prompt-config`), same single enable switch, same Save & Activate / Reset to Official actions, no restart or redeploy. Fields start empty with grey placeholders showing the real engine defaults (200/20/10); an empty field falls back to the engine default, and `0` is a valid explicit value for the context fields (the `<previous_translated>` / `<future_source>` blocks are dropped entirely).
- **`TUNING_LIMITS` single source of truth** in `src/config/promptSandbox.js`, shared by panel validation, engine defensive sanitization, and the GET config payload (which also returns `engineDefaults` and `limits`, so the frontend never hardcodes numbers).
- **Engine consumption without signature changes.** `src/services/translationEngine.js` reads the validated tuning from the already-resolved sandbox row (`sanitizeTuningValue`: reject at save, default at read — no silent clamping) into `batchSize` / `previousWindowSize` / `futureWindowSize`; `_prepareSubfaberContext` and the sequential/parallel batch builders consume the instance fields. Production without a sandbox row stays exactly 200/20/10.
- **Cache-key geometry suffix.** `src/utils/cacheKeys.js` appends `-tb{B}p{P}f{F}` only when a tuning value is set, so experiments with different batch/context geometry never share cached output with each other or with production; prompt-only sandbox keys remain byte-identical to v3.39.6, and untouched production keys stay `universal-v7`.
- **API contract extension.** `PUT /api/sandbox/config` persists the three nullable fields (legacy clients without them remain valid); `GET /api/sandbox/config` returns the active values plus `engineDefaults` and `limits`; out-of-range or non-integer values are rejected with the existing `fieldErrors[]` UX.

### Verified

- Red-first regression evidence: services suite observed 8 fail / 1 pass and routes suite 2 new fails before any production edit (`.tmp/sbx-tuning-red.log`); all green after implementation.
- New pins: `src/services/sandbox-tuning-regression.test.js` (SBX-T1–T8: validation ranges, legacy-row compatibility, resolver gating, engine geometry 40/5/3, explicit-zero context, defaults pin, layered defense for corrupted rows, four cache-namespace states, end-to-end XML window sizes) and two route contract tests (SBX-API-TUNING-1/2).
- Full tracked suite: **786 tests, 785 passed, 0 failed, 1 skipped** (sole skip = pre-existing live-Redis concurrent-quota integration), exit 0. Live HTTP probe and Playwright real-flow on the local server: unlock → empty fields with placeholders from GET → save `40/5/3` → reload rehydrates → invalid `500` blocked client-side with inline error → reset returns fields to empty with placeholders; dark theme, 360px single-column without horizontal overflow, zero console errors.

## SubFaber v3.39.6 (2026-11-20) — Gemini Reconfigure Parameter Persistence & Rotation Parity

### Fixed

- **Mandatory Gemini parameters no longer disappear during reconfigure or save.** `public/js/trinity-agents.js` now treats `temperature`, `topP`, `thinkingLevel`, `frequencyPenalty`, and `presencePenalty` as actual effective values on Gemini native doors, rather than rendering them only as placeholders. The serializer preserves all five values even when they equal the agent defaults, including explicit `0.0` penalties. Non-Gemini providers retain their deviation-only contract.
- **Partial legacy hashes now use Agent Translation defaults instead of silently falling back to model-specific temperature `0.5`.** `src/services/translationProviderFactory.js` merges partial `trinity.translation.params` with the effective agent defaults while preserving pure model-only configuration behavior.
- **Bulk-key rotation now matches the primary provider.** `src/services/geminiKeyResolver.js` applies the same effective-parameter hierarchy when rebuilding `GeminiService` for per-batch/per-request rotation, preventing the first batch and subsequent rotated batches from using different temperature or penalty values. Official Gemini and custom/proxy Gemini-native doors are covered.

### Added

- **`public/js/gemini-sendall-serialization-regression.test.js` (3 tests)** — proves that Gemini native values survive serialization even when equal to defaults, while non-Gemini deviation-only behavior remains unchanged and custom/proxy Gemini models are recognized.
- **`src/services/gemini-params-endtoend-regression.test.js` (2 tests)** — proves partial reconfigure hashes and custom/proxy native rotation preserve the five effective parameters, including `0.0` penalties.

### Verified

- Live read-only reproduction before the fix: actual temperature input value was empty with `0.3` only as a placeholder; stored and serialized params contained only `topP` and `thinkingLevel`; typing `0.3` and explicit `0.0` penalties still did not serialize those values. Local Playwright after the fix proved all five DOM values and serialized params for official and custom/proxy Gemini-native doors with bulk-key rotation.
- Full tracked suite: **775 tests, 774 passed, 0 failed, 1 skipped** (sole skip = pre-existing live-Redis concurrent-quota integration), exit 0. Prettier clean; `git diff --check` clean; targeted end-to-end and serializer regressions all pass.

## SubFaber v3.39.5 (2026-11-20) — Gemini Native SEND-ALL v2 (Five Mandatory Parameters)

### Changed

- **`src/services/gemini.js`** — the Google Gemini native door (official and custom/proxy such as Crazy Router) now always sends **five** parameters on every request: `temperature`, `topP`, `thinkingLevel`, `frequencyPenalty`, `presencePenalty`. `frequencyPenalty`/`presencePenalty` default to `0.0` when the user supplies no value; explicit `0.0` is a valid, transmitted value. The former HYBRID GUARD (2026-10-25 Pilihan B), which suppressed penalties for `3.x-strict` models to avoid HTTP 400, is repealed — the engine no longer filters provider parameters; the server decides whether to accept, ignore, or reject them.
- **`public/js/trinity-agents.js`** — Gemini 3.x-strict capability descriptors now expose the ordinary penalty fields; the "penalties withheld to avoid HTTP 400" hints and notes are removed so the UI no longer claims behaviour the engine no longer performs.

### Added

- **`src/services/gemini-sendall-v2-regression.test.js` (4 tests)** — red-first contract coverage proving that legacy, 3.x-strict, thinking-budget, full-sampling and custom/proxy native requests all carry penalties (explicit values preserved, defaults emitted as `0.0`), and that `topK` remains forbidden.
- **`src/services/gemini-auth-model-regression.test.js`** — three existing payload-shape pins upgraded from four-parameter to five-parameter expectations (equivalent-or-stronger coverage; no assertion removed).

### Documentation

- **`docs/PROVIDER_CONTRACTS_REFERENCE.md` §3** — rewritten as "SEND-ALL v2" recording the Owner's 2026-11-20 mandate and the repeal of HYBRID GUARD.

### Verified

- Reproduce-first RED baseline: 1 pass / 3 fail before implementation (`.tmp/sendall-v2-red.log`); 4/4 pass after (`.tmp/sendall-v2-green.log`). Full tracked suite: **770 tests, 769 passed, 0 failed, 1 skipped** (sole skip = pre-existing live-Redis concurrent-quota integration), exit 0 (`.tmp/sendall-v2-full-suite3.log`). `node --check` PASS on all touched JS; Prettier clean; `git diff --check` clean.

## SubFaber v3.39.4 (2026-11-19) — Scene-Gap Batch Alignment & Pro Term-Drift Telemetry

### ✨ Added — Scene-Gap Cut Alignment (Owner Mandate, Phase 1 — Basic & Pro)

- **`src/services/translationEngine.js` (`createBatches()`)** — the nominal 200-entry cut now shifts deterministically to the largest silent timecode gap inside a ±20-entry corridor around the nominal cut (re-based grid: the next nominal cut is derived from the actual cut, keeping batch sizes bounded within 180–220 entries). Gaps are measured between `endTime` of entry `i` and `startTime` of entry `i+1` parsed from the raw SRT `timecode` string; gaps below 2,000 ms are ignored as scene noise, ties resolve to the earliest gap (full determinism), and missing/invalid timecodes degrade to nominal rigid cuts. Zero AI calls; identical input always yields identical geometry and 1:1 ID coverage is preserved.
- **`src/utils/parallelTranslation.js`** — the parallel path now delegates batch construction to the single `engine.createBatches()` builder (with a rigid-slicing fallback for mock/legacy engines), so Sequential, Parallel, Basic, and Pro modes all share the same scene-gap geometry.

### ✨ Added — Deterministic Whole-File Term-Drift Telemetry (Pro Only, Read-Only)

- **`src/services/translationEngine.js`** — new `sweepTermDrift()` + `collectDriftTermsFromKnp()` helpers and the `_runTermDriftSweep()` engine method: after final assembly (post timecode sanitization, pre-`toSRT`), every locked Preflight KNP term and character canonical/direct address is matched against the whole translated output using Malay-affix-safe word-boundary matching (`Kapten`, `Kaptennya`, `sekapten`, `Kapten-Kapten` count as one rendering). A still-present source-language form is counted as drift (the strongest leak signal); terms absent from the output are counted separately. The sweep is strictly **read-only** (never mutates subtitle text, no auto find-and-replace) and **fail-open** (any metric error is logged and skipped — delivery is never blocked).
- **BASIC-MODE PURITY v3.9.51 preserved** — the sweep is gated on `trinityMode === 'pro'`; Basic stats stay zero even if a preflight context is force-injected (pinned by regression test).
- **Reporting** — results land in `translationStats.termDrift`, the Agent Inspector FILE SUMMARY line, and a new Telegram battle-log diagnostics line (`🔤 Term Drift: N/M drifted, …`); WARN on any drift, DEBUG otherwise.

### 🧪 Added — Regression Coverage (18 new tests, reproduce-first)

- **`src/services/scene-gap-alignment-regression.test.js` (9 tests)** — red-proof that the rigid 200-cut splits a scene mid-exchange, corridor inclusivity at exactly ±20 (a 221-entry batch must NOT move), sub-threshold silence ignored, earliest-gap tie-break, short files, invalid timecodes, repeated-call determinism, and parallel-path geometry parity.
- **`src/services/term-drift-telemetry-regression.test.js` (9 tests)** — red-proof drift counting on a source leak, Malay affix tolerance, absent-vs-drift distinction, malformed-input fail-open, zeroed stats default, Basic-mode purity gate with injected KNP, Pro population path, engine-level fail-open, and KNP term collection (null addresses excluded).

### ✅ Verification

- Reproduce-first RED baseline: the 18 new tests produced **5 pass / 13 fail** against the pre-change code (`.tmp/red-baseline2.log`) before implementation; all 18 pass after.
- Full tracked suite: **766 tests / 765 passed / 0 failed / 1 skipped** (sole skip = pre-existing live-Redis concurrent-quota integration), re-run after Prettier. `node --check` PASS on all touched files; Prettier clean; ESLint 0 errors (25 pre-existing warnings untouched); `git diff --check` clean.
- Owner's Continuity Ledger item (`<locked_decisions>`) remains deferred pending production telemetry from this release.

## SubFaber v3.39.3 (2026-11-16) — Deterministic Template Placeholder Warning

### Fixed

- **The Sandbox warning detector now uses deterministic `String.prototype.includes()` checks for `${sourceLabel}`, `${targetLabel}`, and `${fewShot}` on `translationSystemTemplate` only.** The retired `{{...}}` form is not recognized, `targetLabelShort` no longer produces a warning, and placeholder-like text inside `malayFewShot` is never scanned. Repeated saves return the same warning result every time.
- Added the Owner's exact `sourceLabel`/`targetLabel` line as a regression control, a negative control proving that a genuinely absent `sourceLabel` still warns, and two consecutive saves of the complete official template that must both return empty `warnings[]`.

### Verified

- Full tracked suite: **748 tests, 747 passed, 0 failed, 1 skipped** (pre-existing live-Redis integration). JavaScript syntax, Prettier, ESLint, relay-state, and whitespace checks pass on the production and regression-test files.
- A direct probe of the previous v3.39.2 VPS implementation showed that the reported `sourceLabel` false positive could not be reproduced on the exact input; the actual warning for that line was `targetLabelShort`. v3.39.3 removes that extra warning while retaining the three explicitly required template checks.

## SubFaber v3.39.2 (2026-11-16) — Single Official Placeholder Format `${...}` & Missing-Placeholder Warning Fix

### 🔄 Changed — One Placeholder Contract (Owner Mandate)

- **`src/services/translationEngine.js` (`createXmlBatchPrompt()`)** — placeholder interpolation now replaces only the single official form `${sourceLabel}` / `${targetLabel}` / `${targetLabelShort}` / `${fewShot}` (100% aligned with `core.js`); the confusing second `{{...}}` syntax is removed from the replacement regex. The callback `() => value` substitution guard (protecting `$&`, `` $` ``, `$'` tokens in Owner-edited text) and the single-scan-per-token no-rescan guarantee are unchanged.
- **`src/services/promptSandboxLiveStore.js`** — the friendly `placeholder_missing` warning detector now checks for the official `${...}` forms only, and the warning message displayed in the UI reports `${...}` instead of `{{...}}`. This fixes the false report where a template using `${sourceLabel}` was flagged as missing its placeholder.
- **`src/config/promptSandbox.js` + `public/sandbox.html`** — documentation comments and the panel's placeholder help text now reference only the official `${...}` form (the commented ready-to-use example now shows `\${...}` escapes).

### 🧪 Added / Changed — Regression Coverage

- **`src/routes/sandbox-routes-regression.test.js`** — new step in SBX-API-6: saving a template containing ALL four official `${...}` placeholders returns `200` with **zero** `placeholder_missing` warnings (the false-positive regression pin); the existing no-placeholder case still yields the friendly warning.
- **`src/config/promptSandbox-wire-parity.test.js`** — `SBX_TEMPLATE` now uses only `${...}` placeholders; the zero-residue assertion list drops the retired `{{...}}` entries; the few-shot presence pin no longer splits on `{{`.
- **`src/config/promptSandbox-regression.test.js`** — SBX-10 now pins the single `${...}` form staying VERBATIM through the resolver.

### ✅ Verification

- Full tracked suite **747 tests / 746 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration) after two intermediate red iterations (first draft of the new pin omitted `${targetLabelShort}` — correctly warned; second draft ran before the snapshot pin — reordered), log `.tmp/sbx-v3392-full3.log`. `node --check` + Prettier + ESLint 0 errors (10 pre-existing warnings on `translationEngine.js` untouched).

## SubFaber v3.39.1 (2026-11-16) — Sandbox Panel & API Messages Localized to English

### 🔄 Changed — Full English Localization of the Sandbox Panel (Owner Mandate)

- **`public/sandbox.html`** — `<html lang="en">` plus every user-facing label, headline, button, status badge, and dialog string translated to natural English matching the `configure.html` voice: `Owner Private Space` / `Unlock the Experiment Desk.` lock screen, `Sandbox Admin Key` field with `Use the SANDBOX_ADMIN_KEY value configured on the server.` help, `Unlock Sandbox` submit, `Enable Sandbox` switch, `Active` / `Inactive` status, `Redis` / `Official` source, `Save & Activate` / `Reset to Official` / `Copy Draft` / `Lock` actions, and the reset confirmation (`Reset sandbox to official templates?` / `This will delete your live Redis configuration and revert to the official v3.37.0 prompts.` / `Cancel` / `Confirm Reset`).
- **`public/js/sandbox-panel.js`** — all runtime strings translated: friendly error mapping (`Invalid admin key.`, `SANDBOX_ADMIN_KEY is not configured on the server.`, `Too many attempts — please wait a moment.`, storage/network messages), feedback titles (`Sandbox saved and activated.`, `Draft copied to clipboard.`, `Sandbox reset to official templates.`), character counters now `en-US` formatted (`/ 50,000 characters`), busy labels (`Saving…` / `Resetting…` / `Verifying…` / `Copying…`), the dirty-note, and the `<!-- promptSandbox draft — for AI-agent transfer into core.js / malay.js -->` clipboard marker comment. Zero logic, FSM, security (`textContent`-only rendering), or contract changes.
- **`src/services/promptSandboxLiveStore.js` + `src/config/promptSandbox.js`** — all API-facing `fieldErrors[]`, `warnings[]`, and `reasons[]` messages translated to clear English (e.g. `must be a string or null.`, `cannot be empty (use null to fall back to the official text).`, `contains a forbidden system boundary — it would break the instruction split.`, `exceeds the 50000-character limit.`, `The {{sourceLabel}} placeholder is missing — translation will still run, but this instruction will not be adjusted automatically.`, and the resolver reasons including the live-row/test-context/fallback notes). Internal server logs and code comments are untouched.

### ✅ Verification

- Full tracked suite **747 tests / 746 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration) — no test assertions pinned the old Malay message bodies (all pins are shape/regex based and remain satisfied); log `.tmp/sbx-v3391-full.log`. `node --check` + Prettier + ESLint clean on all touched files. Live Playwright spot-check on a local server confirmed the English UI end-to-end: lock screen, unlock, `Active`/`Redis`/`hash8` status after save, the English placeholder warning and sentinel field error from the real API, and the English reset dialog — zero JS console errors.

## SubFaber v3.39.0 (2026-11-16) — Prompt Sandbox Web Panel: Visual Live Editing with Redis Sync & E2E Verification

### ✨ Added — Visual Sandbox Panel at `/sandbox` (Phase 2 Frontend, three new files)

- **`public/sandbox.html`** — locked key screen (`<input type="password">`), full panel with ON/OFF experiment switch, two pre-filled monospace textareas (`spellcheck="false"`), real-time status row (Aktif / Tidak Aktif, `hash8`, Redis / Rasmi source), three actions (Simpan & Aktifkan, Salin Draf, Reset ke Rasmi with a native `<dialog>` confirmation), and a light/dark theme toggle honoring the existing `theme` preference.
- **`public/js/sandbox-panel.js`** — explicit finite-state machine (`LOCKED → UNLOCKING → READY → SAVING/RESETTING → READY`, `LOCKED` on manual lock or any `401`) with rejected illegal transitions; the admin key lives only in `sessionStorage` and travels only in the `X-Sandbox-Key` header (never URL, never logged); any `401` immediately purges the key and locks the panel; every dynamic value is rendered with `textContent`/`createElement` only (zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval`/`new Function`); saving always sends both fields with empty-means-null semantics; a per-field 50,000-character live counter blocks the Save button with a friendly Malay message; Salin Draf builds the `<!-- promptSandbox draft -->` clipboard payload (both fields + separators) for handing a winning draft back to an AI agent; friendly Malay mapping for 400 field errors, 401, 429, and 503 (`sandbox_admin_key_not_configured` / `storage_unavailable`).
- **`public/css/sandbox-panel.css`** — quiet editing-desk layout on the shared theme tokens only (zero new hex colors; all colors/radii/shadows resolve through `subfaber-theme.css` variables for light and dark), desktop panel `max-width: 880px`, stacked textareas, 360px mobile layout with zero horizontal overflow, ≥44px touch targets, visible keyboard focus, and `prefers-reduced-motion` support. No external fonts, CDNs, or scripts.

### 🔒 Added — Live Redis Panel Store & API (Phase 1 Backend)

- **`src/services/promptSandboxLiveStore.js`** — Redis SESSION-type no-expiry row `sandbox:prompt-config` surviving translation purges/storage cleanups; module-level effective snapshot; save/reset sync the snapshot BEFORE the 200 response (Owner tightening #1) so the very next translation request reads the new text without a restart; resiliency: a Redis READ failure preserves the active snapshot (translation wire text never flips because storage blinked), while WRITE failures surface as honest 503s.
- **`src/routes/sandboxRoutes.js`** — `GET /sandbox` public shell with server-side asset-version injection (`__SBX_ASSET_VERSION__` → package version, verified live as `?v=3.38.0` during Phase 3 and advancing with `package.json`), `POST /api/sandbox/auth`, `GET /api/sandbox/config` (always returns `officialTemplate` + `officialMalayFewShot` v3.37.0 so the boxes are never empty — Owner tightening #2), `PUT /api/sandbox/config` (400 fieldErrors for invalid type / empty / boundary sentinel / >50,000 chars; friendly `warnings[]` for missing placeholders), `POST /api/sandbox/reset`. Auth: constant-time header-only key comparison, 503 fail-closed when `SANDBOX_ADMIN_KEY` is unset, query-string keys hard-rejected (401), express-rate-limit with memory fallback, `no-store` on every response, and zero key echo in any response or log.

### 🧪 Added — Regression Coverage & Verification (Phases 1 + 3)

- **`src/services/promptSandboxLiveStore-regression.test.js`** (7 tests) and **`src/routes/sandbox-routes-regression.test.js`** (8 tests), both red-first. During the Phase 3 clean-room probe, SBX-API-7's literal `active:false` pin (reset always deactivates) was correctly re-anchored to a gate-behavior pin per the v3.38.0 SBX-1/SBX-2 precedent: reset deletes the Redis row and returns to the FILE configuration state, whatever that state is (default inactive, or active when a GitHub file experiment is live).
- **Phase 3 E2E (Playwright, live server, `SANDBOX_ADMIN_KEY` set, memory storage)**: locked start → wrong key (friendly inline message, stays LOCKED) → correct key → both boxes pre-filled with the official v3.37.0 template (941 + 901 chars) → edit + ON → Simpan → status `Aktif`, `hash8=47c6362f`, source `Redis` → reload persists the edit and auto-reunlocks from `sessionStorage` → Salin Draf carries the `<!-- promptSandbox draft -->` marker + both separators (captured payload) → reset cancel keeps the draft → confirmed reset restores official text and `Tidak Aktif` → sentinel paste returns the friendly 400 inline error with the draft preserved → manual lock purges the key and clears the editor → 360px zero horizontal overflow → dark theme verified through computed token values → live-sync wire probe: immediately after `PUT` 200, `GET /config` returns the new text and `active:true` without restart; post-probe reset returned the system to `file` / inactive. Zero JavaScript console errors (only the expected network-level 401/400 lines from the deliberate negative tests).
- **Full tracked suite**: default tree **747 total / 746 PASS / 0 FAIL / 1 SKIP**; clean-room probe with the sandbox file config ENABLED **747 / 746 / 0 / 1**; restored final tree **747 / 746 / 0 / 1** (sole SKIP = pre-existing live-Redis concurrent-quota integration). `node --check`, Prettier, and ESLint all PASS on every touched file.

### 🔄 Changed

- **`src/config/promptSandbox.js`** — precedence upgraded to testOverride > liveRow > file with the SSUT shared `isTestContext()` gate (the live row is NEVER read in a test context, so CI stays 100% official even while a live experiment runs on a production replica); `__setTestContextForTests` export for the new suites.
- **`src/handlers/subtitles.js`** — one `refreshIfStale()` call site on the translation path (at most one Redis read per 2 seconds process-wide); **`index.js`** — sandbox route registration; **`.env.example`** — documented `SANDBOX_ADMIN_KEY` (unset by default; the panel returns 503 without it, never crashes).

## SubFaber v3.38.0 (2026-11-16) — Prompt Sandbox: GitHub-Editable Experimental Prompt Switch with Wire Parity & Auto Cache-Busting

### ✨ Added — Owner Prompt Sandbox (`src/config/promptSandbox.js`)

- **One-file experiment switch.** The Owner can now edit `TRANSLATION_SYSTEM_TEMPLATE` and/or the Malay `fewShot` directly through GitHub web (`enabled`, `translationSystemTemplate`, `malayFewShot` fields; `null` = keep official), redeploy, and test the experiment live in Stremio. The official exports (`core.js`, `malay.js`) are never mutated — the resolver picks the effective pair, per-field independently, with a full safe fallback: `enabled: true` without valid text falls back to the official template/pack with explicit reasons (zero silent half-experiments). Text is delivered to the wire verbatim (no trimming of content). Shipping default: `enabled: false`.
- **Both placeholder forms supported** (Owner decision D4): `${sourceLabel}` / `${targetLabel}` / `${targetLabelShort}` / `${fewShot}` (core.js convention) and `{{...}}` (safe inside template literals on GitHub web). A commented ready-to-use example is included.
- **Hazard-proof interpolation** (Owner tightening #3): all placeholder injection now uses callback replacement `replace(pattern, () => value)`, so special substitution tokens (`$&`, `` $` ``, `$'`) in an Owner-edited text survive verbatim on the wire. Injection is single-scan per token (injected few-shot content is never rescanned), preserving byte-for-byte parity with the official path.

### 🔒 Added — Test-Context Gate (CI Stays Green While Experiments Run)

- **The sandbox can never color CI.** The gate detects every bare-test path (`NODE_ENV === 'test'` set by the tracked runner, `npm_lifecycle_event`, `NODE_TEST_CONTEXT`, `--test` in `process.execArgv` — Owner tightening #1). With the sandbox active on `main` (experiment text committed to GitHub), the full suite still runs 100% against the official prompts; only the sandbox suites — which inject the experimental wire explicitly via the test-only `__setPromptSandboxForTests()` — ever see experimental text. Mechanically proven: the Phase D clean-room probe ran the full suite with the sandbox ENABLED and experimental text in place — **0 FAIL**.

### 🔄 Changed — Auto Cache-Busting for Experiments (Owner Decision D2)

- **Translation cache namespace derives from the effective prompt.** `generateCacheKeys()` now resolves the sandbox dynamically per call (no module-level caching — Owner tightening #2) and computes `hash8 = SHA-256(JSON.stringify([effectiveTemplate, effectiveMalayFewShot]))` (first 8 hex chars). Official runs keep the exact pinned `trinity-{mode}-universal-v7_ch-{channel}` keys; active experiments get `trinity-{mode}-universal-v7-sbx-{hash8}_ch-{channel}`. One character of experimental text changes the key; official cache is never contaminated by experiment outputs; `_ass` and user-scoping segments still trail the namespace. Phase 0 Preflight is untouched in this release (documented known behavior: Pro experiments re-run Phase 0 per file+language on a cache miss).

### 🧪 Added — Regression Coverage (Red-First)

- **`src/config/promptSandbox-regression.test.js`** (11 tests): module API and safe shape, gate behavior in test context, injection force-activation, deterministic per-character hash over the effective pair, safe fallback with reasons, per-field independence, invalid-field rejection (non-string/empty/whitespace), boundary-sentinel rejection, both placeholder forms preserved verbatim by the resolver, and whitespace/newline verbatim guarantees.
- **`src/config/promptSandbox-wire-parity.test.js`** (8+ tests): for all three doors × Basic/Pro, the final HTTP body under an active sandbox is deep-equal to the official body after normalizing only the system-lane text — URLs, headers, anchors, id manifests, KNP blocks, retry diagnostics placement, cross-channel fallback re-wrapping, and the Gemini stream path are all byte-identical; `$&`-family tokens and `{{...}}` data survive verbatim; the generic pack is untouched for non-Malay targets even with `malayFewShot` active; cache keys switch to `v7-sbx-{hash8}` under injection and restore the pinned official key after reset.

### ✅ Verification

- Red-first: both new suites observed failing before production code existed (`.tmp/red-sbx.log`). Targeted existing suites 108/108 green post-surgery; new suites 19/19 green. **Clean-room probe (sandbox ACTIVE + experimental text): 732 tests / 731 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration). Final clean tree (`enabled: false`): **732 tests / 731 passed / 0 failed / 1 skipped**, exit 0, log `.tmp/sbx-final-clean.log`. `node --check` PASS on all six touched JS files; Prettier clean; ESLint 0 errors.

## SubFaber v3.37.0 (2026-11-15) — TRANSLATION_SYSTEM_TEMPLATE & Malay fewShot Streamline (Zero Rambling)

### ⚡ Changed — Translation System Template (Owner Verbatim, Streamlined)

- **`TRANSLATION_SYSTEM_TEMPLATE` replaced verbatim** with the Owner's streamlined template: a single role line, `### CORE RULES` (four rules: per-slot translation into natural conversational target language, exact 1:1 output per `<input>` entry, whole-thought-then-flow for split sentences with `[br]` placed at a natural target-language phrase break, exact per-slot markup counts including `♪` and speaker labels with localized `[sound effects]`), `### FEW-SHOT EXAMPLES (FORMAT REFERENCE ONLY)`, and `### OUTPUT FORMAT` (`Translate ONLY the lines inside <input>`, answer-only, zero commentary/markdown/translator notes). The v3.36.0 short template's labeled sections (`[SYSTEM / ROLE]`, `[TECHNICAL CONSTRAINTS & FORMATTING]`, `[STYLE & TONE GUIDELINES]`, `[OUTPUT REQUIREMENT]`) and the explicit style bullets (anti-calque list, colloquialisms, punchy lines) are retired; their surviving intent is carried by the `natural, conversational` register clause, the `<bad_textbook>` few-shot contrast, and the tightened core rules. The `${sourceLabel}`, `${targetLabel}`, `${targetLabelShort}`, and `${fewShot}` interpolation contracts, the `<answer>`/`<s id="N">` output contract, the idManifest placement, and the Gemini prefill anchor are unchanged.

### ⚡ Changed — Malay fewShot (Owner Verbatim, Two Examples with Anti-Calque Contrast)

- **`malayPack.fewShot` replaced verbatim** with the Owner's two examples: (1) a split-sentence pair shown twice — once as a literal `<bad_textbook>` calque (`Jika awak fikir saya akan biarkan dia berjalan pergi…`) and once as the idiomatic `<example_output>` (`Kalau kau ingat aku nak lepaskan dia macam tu je… / memang gila lah kau.`) — and (2) a full SDH example (`♪♪`, `(Marcus)` speaker label, `[br]`, `<i>Manifest 404</i>`, localized `[door slams]` → `[pintu terhempas]`). The previous three examples (`Biar betul`, `Relaks lah, budak`, `memang habislah kita semua`) are retired. The generic pack is untouched.

### 🔄 Migration

- Trinity cache namespace advances v6 → **v7** (`trinity-{mode}-universal-v7_ch-{channel}`): outputs produced under any earlier prompt are never served under the streamlined template and new few-shot (same migration contract as v5 → v6 at v3.36.0). All users (including private bypass caches) retranslate once; v6-era namespaces are intentionally orphaned.

### ✅ Verification

- Regression pins realigned to the verbatim texts (monkey-total-purge P3/P4, universal-language-pack, trinity-prompt-setup CORE-9/CORE-10/R-pins, trinity-prompt-matrix canonical fragments/HARMONY/FINALE, tri-door-wire-parity MATRIX, subfaber-context V5 lanes) with equivalent coverage; negative pins added asserting the retired v3.36.0 phrasing never returns.
- Full tracked suite: **708 tests / 707 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration), exit 0, rerun after the v7 namespace bump and Prettier, log `.tmp/streamline-full2.log`.

## SubFaber v3.36.0 (2026-11-15) — MONKEY Total Purge: Short Owner Translation Template as the Trinity Foundation

### ⚡ Changed — Translation Prompt Is Now the Owner's Short Template (Verbatim)

- **`TRANSLATION_SYSTEM_TEMPLATE` replaced verbatim** with the Owner's short template: `[SYSTEM / ROLE]` (two lines), four technical constraints (`STRICT 1:1 SLOT PARITY`, `SPLIT SENTENCES`, `PRESERVE MARKUP & SDH`, `ISOLATION`), four style bullets (anti-calque, natural dialogue flow, colloquialisms without censorship, punchy reading speed), few-shot, and the output requirement. The 5-rule ANTI-* template with its "mentally translate the complete sentence first", honorific-lock, and register-lock prose is retired. The translation prompt is the BATU ASAS: Preflight and Inspector instructions were re-grounded on the same foundation (Inspector now audits the translator's own 1:1/split/markup/isolation contract instead of a parallel rulebook).
- **Language packs reduced to `{ code, aliases, fewShot }`.** `honorificMatrix`, `canonicalAddressMatrix`, `creditsExample`, `specificRules`, and `notLockedGuidance` are deleted from both packs. The Malay few-shot is the Owner's three verbatim examples (Biar betul / Relaks lah, budak / memang habislah kita semua); the generic pack keeps language-neutral meta placeholders. Few-shot is the ONLY per-target wiring, and only Agent Translation consumes it.
- **Preflight is neutral-global.** The prompt no longer injects any language-pack content: `${honorificMatrix}`, `${canonicalAddressMatrix}`, and `${creditsExample}` placeholders are gone; character-address guidance is the standard target-language convention inline; credits policy is inline-neutral; NOT-LOCKED guidance is a static neutral string. The 4-pillar JSON schema (theme/terms/characters/credits_and_titles) and all null-discipline are unchanged.

### 🗑️ Removed — The MONKEY Layer Is Deleted Entirely

- `src/services/utils/mechanicalValidator.js` is **deleted**; the mechanical validation gate, the `MECHANICAL_TRANSLATION_RETRY` incident (open/close/D1 variants), the full-batch mechanical retry with per-ID corrections, the `mechanicalRetries` stat, and the C1 cache-poisoning skip are removed from `src/services/translationEngine.js` and `src/utils/parallelTranslation.js`. The recurring Telegram `MECHANICAL_TRANSLATION_RETRY — not recovered` incidents are now structurally impossible: no code path records that incident type anymore. Structure remains guarded by MISMATCH_RETRY Pass 1/2/3 + shift detector; Pro-mode semantics remain guarded by the Agent Inspector's 7-crime audit and single semantic retry (retry diagnostics are now semantic-only; mechanical correction entries are gone from `CORRECTION_BY_TYPE` and `selectRetryFindings`).
- The legacy `composeDefaultTranslationPrompt` (non-Trinity default) is now a neutral static string (no pack input).

### 🔄 Migration

- Trinity cache namespace advances v5 → **v6** (`trinity-{mode}-universal-v6_ch-{channel}`): outputs produced under any earlier prompt are never served under the short-template prompt. All users (including private bypass caches) retranslate once.

### ✅ Verification

- Red-first: the new suite `src/services/subfaber-monkey-total-purge-regression.test.js` observed **5/6 RED before production edits** (`.tmp/red-total-purge.log`) — P1 validator-file-deleted, P2 no mechanical retry on hard defects, P3 short-template pins, P4 pack/few-shot pins, P5 v6 cache namespace; P6 (Inspector semantic retry survives) was green before and after as the control.
- Re-pinned suites: translation-quality, translation-quality-fixes (D1 re-pinned to "no mechanical incident at all"), universal-language-pack, trinity-prompt-setup, trinity-prompt-matrix, subfaber-context, subfaber-beta-run7, subfaber-preflight, tri-door-wire-parity, cache-keys-channel, finops-channel, parallel-worker-stats — all green; deleted with the removed layer: `translation-monkey-harmony-regression.test.js` (v3.35.0 subject), `translation-cache-poisoning-isolated.test.js` (C1 guard deleted with the layer; justification in the ledger).
- Full tracked suite: **708 tests / 706 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration), exit 0.

## SubFaber v3.35.0 (2026-11-15) — MONKEY × SubFaber Harmony: Mechanical Validator False-Positive Purge and Honest Hybrid Retry Acceptance

### 🛠 Fixed — The Recurring `MECHANICAL_TRANSLATION_RETRY — not recovered` Incidents Are Root-Caused and Eliminated

- **SDH cue vs speaker-name classifier (lexical, not case-based).** `speakerLabels()` in `src/services/utils/mechanicalValidator.js` no longer treats every uppercase parenthesized/bracketed label as a must-preserve character name. A new `isSdhCue()` classifier recognizes descriptive cues ("IN KOREAN", "THUNDER RUMBLES", gerunds, sound/action/language phrases) as SDH cues that template Rule 4 explicitly orders to be **localized** — localizing them is compliance, not a defect. True character names ("MARY", "DR. REYES") remain strictly preserved. This closes the validator-vs-prompt contradiction that made every SDH-heavy episode file one or two "not recovered" incidents.
- **CJK speaker labels exempt from `SCRIPT_LEAK`.** A preserved CJK speaker label (`（りん）` kept verbatim in a Rumi-target translation) is a preserved character name, per the retry correction's own instruction — it is no longer re-flagged as script leakage, dissolving the `SPEAKER_LABEL_LOSS` × `SCRIPT_LEAK` double-bind where obeying one correction triggered the other validator. Leaked CJK dialogue outside speaker labels still reports `SCRIPT_LEAK` exactly as before.
- **Transliterated CJK names are valid.** A transliterated name (`（タカシ）` → `(Takashi)`) passes structural label-parity checking instead of failing verbatim string comparison across scripts, ending the second half of the double-bind.
- **Hybrid retry acceptance.** The mechanical retry gate in `src/services/translationEngine.js` previously required a strictly zero-defect retry: a retry that fixed the original defect but introduced one new hard defect on a previously-clean entry was **discarded entirely**, keeping the defective original and burning the retry tokens. The gate now accepts such retries partially: fixed slots take the retry text, newly-defective slots keep their clean original text, and the incident closes `recovered_partial` instead of `failed`. Fully-clean retries still close `recovered`; unresolved ones still close `failed`; the D1 defensive terminal-closure write remains untouched.
- **Honest Telegram incident labels.** `renderIncidentSection` in `src/utils/telegramFinOps.js` maps the full closed outcome taxonomy (`unrecovered`, `failed_structural`, `unsalvageable — best result kept`, `unsalvageable — structural mismatch on retry`, `retry failed — original kept`) to human labels instead of leaking raw internal strings, and an `in_progress` incident now renders as "still closing" instead of being falsely displayed as "✅ recovered".

### 🔬 Audit Findings Recorded (No Runtime Change)

- The Gemini `cached: 0` observation is **not a defect**: the static `systemInstruction` (~500–700 tokens) sits below Gemini's implicit-cache minimum prefix threshold (~1024 tokens), and `cachedContentTokenCount` is only reported when a cache is actually hit. OpenAI's automatic prefix caching has a lower effective threshold, which is why the rootsys/OpenAI-door run showed `Cached: 13,568` while the Gemini-door run showed none. Options (growing the static system lane, or explicit `cachedContent` API) are recorded in the session ledger for a future Owner decision.
- Monkey-origin ideas already live in the system (mechanical validators, `buildCrimeCorrections`, `VERIFIED SLOTS` clean-line preservation, anchor-safe retry injection) were re-verified end-to-end; remaining un-injected ideas (`normalizeForRetry()` fullwidth normalization, Malay micro-fix few-shots) remain consciously deferred per Owner decision D3 (few-shot is the sole per-target craft carrier).

### ✅ Verification

- Red-first evidence: the new suite `src/services/translation-monkey-harmony-regression.test.js` observed **6/8 failures before any production edit** (`.tmp/red-monkey-harmony.log`) — H1A/H1B (SDH-cue false positives), H2A/H2C (CJK double-bind), H3 (strictly-better retry discarded), H4 (raw taxonomy leaked to Telegram); the two control cases (H1C name preservation, H2B genuine dialogue leak) passed before and after, proving no weakened assertions.
- Targeted suites: MONKEY 8/8, translation-quality 13/13, translation-quality-fixes (D1 terminal closure) 4/4, cross-file consumer batch 32/32 — all green.
- Full tracked suite: **722 tests / 721 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration), exit 0.

## SubFaber v3.34.0 (2026-11-15) — Per-Mode Translation Slots: Independent Basic and Pro Credentials

### ✨ Added — Each Trinity Mode Keeps Its Own Translation Setup

- **Per-mode translation slots.** `trinity.translationBasic` and `trinity.translationPro` now hold separate credentials, model, provider, door, rotation pool, and model-parameter payloads for each mode, ending the silent cross-mode bleed where a translation setup done in Basic appeared in Pro. `trinity.translation` is retained as a deep-copy alias of the ACTIVE mode slot so every downstream consumer (provider bridge, Gemini base-URL fallback, params factory, key resolver) keeps working unchanged. Migration seeds the ACTIVE mode slot from a legacy `trinity.translation` hash exactly once (flag `__perModeSlotsSeeded`); the other mode starts fresh and the two slots are never synchronized.
- **Single-card UI with per-mode values (frontend).** The Translation card morphs with the mode toggle: switching modes records the current card values into the slot being LEFT (the toggle is briefly restored to the previous mode during the snapshot so `collectConfigPatch` writes to the correct slot), then rehydrates the card from the slot being ENTERED — a never-configured slot shows a genuinely empty card (field reset before rehydrate), a configured slot restores its exact values. Saves are non-destructive in both directions: the inactive slot is re-serialized from the stored config, so saving in Basic never wipes the Pro slot and vice versa. Canonical rehydration on reload reads the alias of the stored active mode, and switching after reload restores each mode's own credentials.
- **Slot-aware normalization (backend).** `normalizeTrinityAgentParams` in `src/utils/config.js` gains three steps: (0b) slot seeding + alias rebuild, a legacy-params write-back that also lands on the active slot, and per-slot params sanitization for BOTH mode slots before the alias is rebuilt — so migrated and per-mode params survive sanitization and never collapse into one value.

### ✅ Verification

- Red-first evidence: the new backend suite `src/utils/per-mode-translation-slot-regression.test.js` observed 9/9 failures before any production edit; the frontend re-pins observed 4 expected failures (source-shape + new `[A14]`/`[A15]`/`[A16]` assertions in `src/services/trinity-mode-switch-regression.test.js`) before the UI surgery.
- Frontend acceptance (Playwright, isolated memory-storage server): Basic setup → switch Pro → fresh empty card → switch Basic → all Basic values restored; `collectConfigPatch` serializes alias + both slots in both directions without cross-sync; Save → reload round-trip via `/api/create-session` + `/api/get-session` preserves mode, alias, both per-mode slots, and Preflight; canonical rehydration after reload populates the Pro card and a post-reload switch restores the Basic values. Backend re-inspection re-verified canonical Pro rehydration plus both switch directions with exact credential restore and zero console errors.
- Full tracked suite: **714 tests / 713 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration), exit 0.

## SubFaber v3.33.0 (2026-11-15) — Pro Mode Revival: Single-Template Trinity Prompt and Restored Basic/Pro Segmented Toggle

### ✨ Added — Pro Mode Is Live Again, Driven by Data

- **One shared translation template for both modes.** The separate Basic translation system template is retired: Basic and Pro now run the same 8-section Agent Translation prompt, the only difference being that Basic runs without the Preflight KNP data block (the context Bible is a Pro pipeline artifact). Few-shot isometric examples from the language packs are injected for **both** modes, ending the quality gap where Basic lacked the craft examples Pro enjoyed. The Pro cache namespace advances to `trinity-pro-universal-v5_ch-<channel>` (Basic keeps `trinity-basic-universal-v5_ch-<channel>`), so v4-era output is never served under the new prompt.
- **Preflight KNP travels verbatim inside the prompt.** The 4-pillar knowledge payload now rides in a dedicated `<preflight_knp>` block in the user lane, with the HIERARCHY OF TRUTH and canonical/direct-address guidance moved from the static template into the same dynamic block — the static template now contains zero preflight references. Previous-window context is delivered as `<m>` source+translation pairs with a renamed `<future_source>` block (10 lines), and the ID manifest is emitted for both modes.
- **Pro freeze lifted end-to-end.** The backend no longer hardcodes runtime Basic: mode resolves from stored config through `resolveTrinityModeForConfig` (explicit `config.trinityMode` > `config.trinity.mode` > `basic`), `normalizeConfig` normalizes `trinity.mode` to `pro|basic` with garbage falling back to basic, and the handler pre-populates the resolved mode before cache-key generation — so a saved Pro configuration constructs the full Preflight + Translation + Inspector pipeline at request time.
- **Restored segmented Basic/Pro toggle (frontend).** The historical segmented control returns on the Translation API Keys card: an accessible `radiogroup` with two radio buttons (Basic — Agent Translation only; Pro — Preflight + Translation + Inspector), roving arrow-key focus, SubFaber-blue active state, reduced-motion support, and full responsive behavior down to mobile. Mode switches morph card visibility with HIDE only — cards stay in the DOM, nothing is destroyed or disabled, and every credential, model, format/door, rotation pool, model-parameter, and Secondary Fallback field survives Basic ↔ Pro round-trips (the mode-switch snapshot now feeds the same full serializer as Save). `collectConfigPatch()` serializes the UI-selected `trinity.mode` (`basic|pro`), and canonical Save → reload → rehydrate restores the stored mode and all Pro credentials.
- **Theme-correct agent cards.** The Trinity agent-card surface now resolves through the shared `--surface` theme token (with the previous `--bg-card` fallback), fixing a light-on-white contrast failure in dark theme observed during visual acceptance.

### 🔧 Changed — Prompt Architecture Cleanup

- `<input>` tag collision is eliminated: few-shot examples use `<example_input>`/`<example_output>` wrappers; per-chunk term-matching is retired in favor of the verbatim KNP JSON block; `specificRules` and per-agent character limits are dropped from the Trinity templates; ANTI-crime labels are preserved for the 1:1 HARMONY mapping with the Agent Inspector.

### ✅ Verification

- Red-first evidence: 7 TRINITY-CORE contract tests and 12 adjacent assertions observed failing before the backend rewrite; the frontend toggle restoration ran 7 expected suite failures plus in-browser reproductions (Secondary Fallback reset on mode switch; dark-theme card contrast) before their fixes.
- Frontend acceptance (Playwright, isolated memory-storage server): Basic shows Translation only, Pro shows all three cards; arrow-key radio semantics; UI mode serialization `basic|pro`; real Save → reload → canonical Pro rehydration with synthetic agent and fallback credentials/models preserved; console errors zero; desktop/mobile light/dark screenshots reviewed.
- Full tracked suite: **702 tests / 701 passed / 0 failed / 1 skipped** (pre-existing live-Redis concurrent-quota integration), exit 0 — including the re-pinned `trinity-mode-switch` and `trinity-prompt-setup` frontend suites and the tri-door wire-parity matrix asserting template/manifest parity across both modes and all three doors.

## SubFaber v3.32.0 (2026-11-14) — Cross-Door Cache Channel Fix and Full-Door FinOps

### 🔧 Fixed — Cache Keys Now Match the Door That Actually Translates (A1, critical)

- The `_ch-<door>` discriminator in translation cache keys was dead in production: `generateCacheKeys` reads `config.trinityChannel`, but no runtime path ever populated that field — the provider factory resolved the real channel and handed it only to `TranslationEngine`, so every cache key defaulted to `_ch-gemini`, including custom/OpenAI-compatible and custom/Anthropic runs. Live evidence: a `deepseek-v4-pro` translation through the rootsys OpenAI-compatible door was stored under the `ch-gemini` namespace, poisoning the shared permanent cache across doors (the exact cross-door poisoning the F6 fix was built to prevent; its regression suite passed only because tests injected the field manually).
- A new pure resolver `resolveTrinityChannelForConfig()` in `src/utils/cacheKeys.js` derives the real door from the config (explicit `config.trinityChannel` > the active custom provider's `door` field > the provider's native transport > the legacy `gemini` default, so existing Gemini-door permanent caches are never orphaned). The resolver is re-exported by the provider factory, `generateCacheKeys` derives the channel defensively on every call, and `handleTranslation` populates the field before cache-key generation. All call sites (radar, `hasCachedTranslation`, xEmbed) are covered by the same derivation.

### ✨ Added — Real Token Accounting for Non-Gemini Doors (A2)

- The OpenAI-compatible and Anthropic providers now record per-attempt usage into the shared FinOps ledger that the Telegram receipt drains; previously only the Gemini door recorded usage, so every custom-door run reported `±0 tokens / $0.00` and incident burned-token tracking stayed dark on those doors. A live wire probe against the rootsys gateway (recorded in `plans/provider-pricing-ground-truth-2026.md`) proved the gateway returns a usage superset — OpenAI, DeepSeek, and Anthropic field names merged — on every transport mode including plain SSE streams, so recording required zero transport changes: the stream parser reads the `usage` chunk that already arrives, and the non-stream path reads the response body. Mapping mirrors the Gemini door: cache-hit input is split out, reasoning tokens land on the Thought line (billed as output), and a missing usage block records nothing (fail-open, never fake zeros).
- Official provider pricing tables (DeepSeek peak, Kimi/Moonshot, GLM/Z.ai, OpenAI, Anthropic — collected 2026-11-14 from each provider's official pricing page, ground truth documented in `plans/provider-pricing-ground-truth-2026.md`) extend the cost estimate beyond Gemini. Pricing resolves by exact model name, door-agnostic, as a Retail Value estimate at official rates (the same principle the CrazyRouter discount applies to official Gemini rates).
- Unpriced models (gateway-only variants like `-mod`, `hy3-tencent`, or any unknown non-Gemini model) render an explicit `Retail Value: N/A (unpriced model)` receipt instead of silently falling back to Gemini flash-lite rates; recognizably Gemini/Gemma models keep the legacy default so future Gemini names stay priced.

### ✅ Verification

- New regression suite `src/utils/finops-channel-regression.test.js` (26 tests, red-first: 22 failures observed against the pre-fix code — exactly the A1 wiring gap and the A2 missing instrumentation/pricing set; four negative/legacy tests were green before and after). Coverage: channel resolution for every door shape, cache-key derivation per door with the exact historical `ch-gemini` namespace preserved, official rates for all five providers, the unpriced-null contract, unpriced/priced/thought-token receipt rendering, and usage recording on both transport paths of both providers including the DeepSeek superset mapping and the Anthropic `message_start`/`message_delta` merge.
- Adjacent suites green: tri-door wire parity, agent-inspector, fallback-rewrap (105/105), and the full FinOps/cache-keys/trinity-params set (84/84).
- Full tracked suite: 701 tests / 700 passed / 0 failed / 1 skipped (pre-existing live-Redis integration), exit 0. Gemini-door receipts (official key and CrazyRouter) are byte-identical in behaviour.

## SubFaber v3.31.2 (2026-11-14) — Tri-Door Wire Lane and Transport Contract Repairs

### 🔧 Fixed — Forensic Wire-Level Audit Repairs (K1/K2, H1, M1, M2)

- **Inspector lane separation (K1/K2, critical):** the Agent Inspector dispatch joined its wrapped system and user prompts without the `SUBFABER_PROMPT_BOUNDARY` sentinel, so all three transports fell back to the legacy single-lane path — on the Gemini door the entire inspection prompt, including `<source>`/`<translation>` data, rode in `systemInstruction`, and on the Anthropic door it rode in the root `system` field, in both cases with the payload duplicated three times across the request body. The join now carries the boundary (full parity with Agent Translation and Agent Preflight), so the instruction rides the system lane and the data rides the user lane exactly once on every door.
- **Preflight OpenAI structured outputs (H1, critical):** the preflight wrapper built the mandated `response_format: { type: "json_schema", ..., strict: true }` but the call path discarded it, so Preflight × OpenAI shipped without structured output. A new `buildPreflightPayload()` companion returns the prompt plus `responseFormat`, and the preflight call path forwards it to the standard OpenAI builder — identical to the Inspector path. The string-returning `buildPreflightPrompt()` export is preserved unchanged for all existing consumers.
- **Gemini generic model-turn prefill (M1, high):** when no `<s id="N">` continuation anchor was present (Preflight/Inspector JSON agents), both the non-streaming and streaming Gemini transports still injected a generic `"Task confirmed. Executing..."` model turn. The model turn is now exclusive to Translation: it exists only when the anchor is found at the tail of the user content; JSON agents send a single user turn.
- **Anthropic double XML delimiter (M2, medium):** the data-first wrapper only checked `<subtitle_input>`, so preflight data already wrapped in `<subtitle_text>` was nested inside a second `<subtitle_input>` wrapper. The wrapper is now idempotent across all three Trinity delimiters (`<subtitle_input>`, `<subtitle_text>`, `<inspection_input>`).

### ✅ Verification

- New permanent wire regression suite `src/services/tri-door-wire-parity-regression.test.js` (12 tests, red-first: 6 failures observed against the pre-fix code) drives the real Gemini/OpenAI-compatible/Anthropic transports with only the axios layer mocked, capturing the final URL, headers, and JSON body of every request: the full 12-cell matrix (three doors × Preflight, Translation Basic, Translation Pro, Inspector) plus the four transition points (boundary split, retry diagnostics placement, cross-channel Gemini→Anthropic fallback rewrap, parallel worker lane parity). All 12 pass post-fix.
- One legacy agent-inspector assertion that pinned the defective single-message shape was re-pinned to the corrected two-lane contract with equivalent-plus coverage (system carries instruction, user carries data, no data in system lane).
- Full tracked suite: 675 tests / 674 passed / 0 failed / 1 skipped (pre-existing live-Redis integration), exit 0. Translation cache keys and the Basic translation path are untouched.

## SubFaber v3.31.1 (2026-11-14) — Universal Basic Translation Prompt Contract Restoration

### 🔧 Fixed — Basic Translation Prompt Is Fully Language-Neutral Again

- The Basic-mode Agent Translation template carried a Malay-conditional cadence clause ("when it is Malay, use natural Malaysian Malay cadence, never textbook or Indonesian-dub stiffness") that named a concrete target language inside an instruction the architecture declares universal for all 433 supported targets. The clause is removed; Rule 3 now delivers the same craft universally ("Use natural spoken ${targetLabel} — the way native speakers of that language actually talk, never stiff textbook phrasing"), so every target language receives one identical instruction except for the interpolated language labels. Malay-specific craft remains available in Pro mode through the sanctioned language-pack system, which resolves per target.
- The orphaned pack-level `basicEditorialCraft` slot (a dead remnant of the retired per-language Basic injection mechanism) is removed from both language packs so no future re-wiring can reintroduce per-language craft into the universal Basic prompt.
- The Basic translation cache namespace advances `_trinity-basic-universal-v3` → `_trinity-basic-universal-v4` (per trinity channel) so output previously generated under the conditional clause is never served under the corrected prompt. Existing user and ASS/SRT scoping remain intact.

### ✅ Verification

- Red-first evidence: four strengthened regression assertions (forbidden concrete language names in the Basic template, exact `universal-v4` cache keys, runtime clause absence on every provider door, cross-target identity) were observed failing before the fix and pass after it.
- Full tracked suite: 663 tests / 662 passed / 0 failed / 1 skipped (pre-existing live-Redis integration); Pro language-pack cadence, preflight honorific matrix, inspector parity, and all nine Trinity door cells unchanged and green.

## SubFaber v3.31.0 (2026-11-12) — Mechanical Quality Validators and Actionable Retry Diagnostics

### ✨ Added — Zero-Cost Mechanical Translation Validators (Phase A)

- A deterministic JavaScript quality gate now runs on every structurally complete batch result, in both Basic and Pro modes, before any LLM Inspector audit is spent. It detects exactly four objective translation defects: source-script leakage into Latin-script (Rumi) targets, lost speaker labels, lost `♪` music symbols, and verbatim copies of source sentences longer than five characters. Rumi gating is resolved through `Intl.Locale` maximization so Arabic/Japanese/Cyrillic targets are never punished for legitimately retaining their own script.
- Speaker-label detection distinguishes capitalized speaker names from lowercase SDH sound cues, and the verbatim check exempts single-token proper nouns and universal interjections, so the validator can trigger retries without manufacturing false positives on legitimate craft.

### ✨ Added — Actionable Full-Batch Retry With Verified-Slot Preservation (Phase B)

- Every failed mechanical check triggers exactly one full-batch retry per batch that resends the complete original `<input>` payload, keeping split-sentence context and the XML parser contract intact. A new diagnostics builder maps each mechanical finding and each of the seven Inspector semantic crimes to an explicit per-ID correction instruction, and a `VERIFIED SLOTS (keep verbatim)` block lists the entries that already passed inspection so the model does not disturb correct slots.
- The retry diagnostics block is injected strictly before the `<answer>` anchor on Gemini Native and before the explicit anchor directive on OpenAI-compatible and Anthropic channels, preserving each door's anchor contract. After a retry, the engine restores the previously validated text of every untouched slot, and a retry is only accepted when the original defects are resolved without introducing new ones; unresolved retries keep the original aligned result.
- Basic mode now receives this entire validation and retry loop even with no Inspector configured, closing the quality gap between modes for mechanical defects. The semantic retry path in Pro mode additionally carries any residual mechanical findings in the same merged diagnostics block.
- `?`/`!` punctuation differences are recorded as piggyback diagnostics only and never trigger a retry on their own, respecting cross-language sentence-structure differences.

### 🔧 Changed — Translation Prompt and Inspector Scope Alignment

- The Pro translation template absorbs "convert meaning, not sounds" and speaker-label preservation into its existing ANTI-SHIFT and ANTI-UNTRANSLATED rules instead of adding numbered rules that would collide with the language-pack numbering. The Basic template sharpens its conversational, brevity, and formatting rules, adds a conditional Malaysian-Malay cadence clause that only applies to Malay targets, and now names speaker labels, SDH captions, punctuation intent, and music symbols explicitly while keeping the universal six-rule contract identical for all other targets.
- The Agent Inspector instruction now declares that deterministic JavaScript checks already cover script leakage, speaker labels, music symbols, and verbatim copies, re-scoping its full audit budget to the seven semantic crimes (MERGE, DROP, PHANTOM, SHIFT, UNTRANSLATED, REGISTER, TERM).

### ✅ Verification

- Full tracked suite: 654 tests / 653 passed / 0 failed / 1 skipped (pre-existing live-Redis integration), including 12 new red-first behavioral tests covering validator detection, zero-false-positive sweeps across Rumi and non-Rumi targets, diagnostics mapping, anchor preservation, verified-slot restoration, Basic-mode retries without an Inspector, Pro-mode merged Inspector+JS retries, and unresolved-retry fallbacks.
- Scoped Prettier and repository-wide `prettier --check .` clean; scoped ESLint 0 errors; relay gate PASS; CI SUCCESS on Node 22 and Node 24.

## SubFaber v3.30.0 (2026-11-10) — Phase C Parallel Engine and ElfHosted Purge

### ✨ Added — Parallel Translation Engine with Auto-Worker Scheduling

- Parallel batch translation is now a first-class, user-selectable execution mode. Every worker request is issued with `streaming: true` so long-running batches are carried over a server-sent-event transport instead of a single long-held non-streaming request, which removes the silent gateway/Caddy disconnect failure mode observed on large subtitle files.
- Auto scheduling computes the worker count from the real batch geometry: `W = min(totalBatches, ceiling)` with a default ceiling of **5**. The ceiling is applied only after the batch list exists, so a short file never spawns idle workers.
- Manual scheduling exposes **1–8** concurrent workers. The stored value `0` is the canonical Auto sentinel and is preserved verbatim through save, rehydration, and server persistence; it is never coerced into a manual worker count. An existing saved manual value of `3` remains a manual `3`.
- Parallel batches never consume a peer's unfinished translations: `previousMemory = 0` is accepted in parallel mode, and the canonical ordered output mechanism (`runWithProgressiveSequentialResolution()`) is retained so slot and ID parity are unchanged. Batch 0 remains the only partial-SRT streaming preview.
- Worker count is deliberately independent of provider key count and free-tier rate limits, matching the production reality of a single paid key with effectively unlimited quota. Gemini-native key rotation stays inert on the OpenAI-compatible route and is not used as a throttling mechanism.

### 🔧 Changed — Translation Settings Execution Mode Selector

- Settings → Translation Settings now carries a user-facing **Sequential / Parallel** execution-mode selector (`#translationExecutionMode`), with the parallel worker group (`#parallelConcurrencyGroup`, `#parallelConcurrency`) revealed only in Parallel mode.
- Sequential remains the product default and persists `parallelBatchesEnabled = false`. Parallel Auto persists `parallelBatchesEnabled = true` with `parallelBatchesCount = 0`; a manual selection persists `1..8`.
- The retired Dev Mode parallel group was removed together with its orphaned toggle helpers and CSS. The existing XML workflow contract (`translationWorkflow: 'xml'`) is untouched, and the retired `translationWorkflow`/`workflow` namespace was not reused for the new control.
- Cache-bypass synchronisation was extended so the frontend indicators and the server-side bypass decision agree: with Parallel translation active the database mode is locked to **Bypass Cache (Force Retranslation)** and the reason banner names the parallel clause explicitly. Sequential mode drops that clause automatically.
- New i18n namespaces `config.translationSettings.executionMode.*` and `config.translationSettings.concurrency.*` were added for `en`, `es`, `pt-br`, `pt-pt`, and `ar`.

### 🔧 Changed — Basic-Only Runtime With Frozen Pro Capability

- The runtime translation mode is now pinned to **Basic**, and the Agent Inspector is disabled for it, so Basic throughput, worker, and token calculations are never influenced by Pro capability state.
- The Basic/Pro segmented control was removed from the UI along with its dead switch styling. Pro remains available and frozen rather than deleted: saved Pro configuration and credentials survive normalisation, the 20/200/10 formula patch is emitted unconditionally, and the Trinity agent cards are mounted directly with non-destructive rehydration that preserves previously stored Pro values.

### 🔗 Changed — Universal Redis Storage Profile

- The Redis storage adapter now ships a **single universal profile** for self-hosted deployments instead of two environment-dependent profiles: session 512 MiB, translation 768 MiB, bypass 128 MiB, partial 128 MiB, sync 192 MiB, autosub 192 MiB, embedded 192 MiB, history 256 MiB, provider metadata 64 MiB, and subtitle database 640 MiB. The former alternate-budget branch and its `GIBIBYTE` constant were removed.

### 🔒 Changed — CORS Wildcard Suffix List

- The built-in CORS wildcard suffix list was reduced from `['.elfhosted.com', '.midnightignite.me', '.fortheweak.cloud', '.nhyira.dev']` to `['.midnightignite.me', '.fortheweak.cloud', '.nhyira.dev']`. The operator-facing `ALLOWED_ORIGIN_WILDCARD_SUFFIXES` environment variable is unchanged.

### 🗑️ Removed — ElfHosted-Specific Artifacts

- The `ELFHOSTED` parallel-capability gate, the ElfHosted manifest branding branch (the addon name is now always the canonical `SubFaber - Netflix-Grade Subtitle Engine`), and the ElfHosted branding block in `.env.example` were removed. The public addon manifest name and the self-hosted storage behaviour are unchanged for every existing operator.

### ✅ Verification

- New Phase C backend regressions: **6/6 PASS**. Adjacent existing suites re-run for contract compatibility: **103/103 PASS**.
- New ElfHosted purge regressions: **7 PASS**, plus the storage suite at **24 PASS / 0 FAIL / 1 SKIP**.
- Rewritten frontend and mode-switch regressions (the obsolete Basic/Pro UI assertions were rewritten with equivalent coverage, using comment-stripped source for absence assertions): targeted frontend sweep **22/22 PASS**.
- Full tracked suite after final formatting: **612 tests / 611 PASS / 0 FAIL / 1 SKIP** (the single skip is the existing real-Redis concurrent-quota integration; no test Redis instance is available). Baseline before this release was 599/598/0/1.
- Scoped Prettier: PASS. Scoped ESLint: **0 errors** (pre-existing `no-unused-vars` warnings only). `git diff --check`: PASS.
- Playwright acceptance on the live application confirmed the Parallel/Automatic worker state, the manual worker state, the Sequential default with the worker group hidden, the bypass lock with its reason text in each mode, and the absence of the removed Basic/Pro controls.
- Server-side persistence was proven in both directions: Parallel + Auto (`0`) saved through `POST /api/update-session/:token` → HTTP 200 and rehydrated from the server after a full configuration-cache purge with the Auto sentinel intact; Sequential likewise rehydrated as `parallelBatchesEnabled: false` with the worker group hidden.
- Live-provider translation execution was not performed in this release because no provider key was available on the release machine; UI acceptance used a keyless `googletranslate` session.

## SubFaber v3.29.3 (2026-11-09) — SubFaber Batch Formula 20+200+10

### 🔧 Changed — Translation Batching and Sliding Context Window

- The single SubFaber translation engine now uses the formula **Previous Context Window 20 + Batch Size 200 + Future Context Window 10**. The batch size remains hardcoded with no environment override, and the engine stays the only supported engine.
- Each translation batch carries up to 200 active subtitle slots. The sliding context builder takes 20 preceding entries as `previous_content` and 10 following entries as `subsequent_content`, with verified previous translations aligned to the same 20-entry window.
- Context windows clamp at file boundaries: the first batch receives no previous entries, the final batch receives no subsequent entries, and partially available windows are trimmed to the entries that actually exist.
- Dev-mode parallel translation now derives its batch size from the engine instead of a separate hardcoded value, so the sequential and parallel paths share one formula and one source of truth.
- The Trinity client contract was updated in lockstep: switching to Basic mode and saving configuration now persist `previousContextSize: 20`, `batchSize: 200`, and `futureContextSize: 10` consistently in both locations.
- Slot/ID parity, the XML prompt structure, the shared prompt architecture, auto-chunking, translation cache keys, provider transports, Gemini sampling, and the browser-extension `SUBMAKER_*` protocol are unchanged.

### ✅ Verification

- New and updated regressions failed **10/10 against the previous formula** before the implementation, then passed after it, proving the new assertions detect the old 5+75+2 behaviour.
- New coverage asserts the 20/10 sliding windows, the 200-entry batch split with unchanged slot order, the parallel-path window geometry, and the frontend Basic-mode formula on both the mode toggle and the configuration patch.
- Full tracked suite after final formatting: **599 tests / 598 PASS / 0 FAIL / 1 SKIP** (existing real-Redis concurrent-quota integration; no test Redis instance available).
- Scoped Prettier: PASS. Scoped ESLint: **0 errors** (pre-existing warnings only). `git diff --check`: PASS.
- Playwright and live-provider verification are not applicable: the change affects backend batching geometry and configuration values only, with no visual, provider-transport, or credentialed-flow change.

## SubFaber v3.29.2 (2026-11-09) — Autosync Manual Offset & Timing Integrity

### 🐛 Fixed — Safe Manual and Extension Synchronization

- Restored Manual Offset Adjustment in Sync Studio, including localized controls, slider/input synchronization, nudge buttons, keyboard shortcuts, and operation without an extension or stream URL.
- Added a shared dependency-free timing transformation for browser and Node consumers. Negative offsets clamp at `00:00:00,000`, cue starts cannot overlap the previous cue, and every cue retains a duration of at least 1 ms.
- Normalized extension synchronization output before cache and download consumers while preserving the existing `SUBMAKER_*` request and response protocol.
- Preserved SRT comma timestamps, VTT dot timestamps, VTT headers, cue identifiers, settings, short timestamps, cue text, and CRLF line endings. Malformed timestamps, empty input, non-finite offsets, and cue-less input now fail explicitly without retaining stale output or writing a new cache entry.
- Added SRT and VTT upload support with format-preserving `synced_subtitle.srt` and `synced_subtitle.vtt` downloads. Updated upload instructions and validation copy in all five supported interface languages.
- Corrected number-input styling and introduced a responsive seven-control nudge grid, retaining the existing Native CSS design tokens and Vanilla JS architecture.

### ✅ Verification

- Targeted Autosync and extension-protocol regressions: **10/10 PASS**, including negative offsets, overlap repair, VTT preservation, invalid input, manual operation with extension detection, and normalized cache/download output.
- Playwright acceptance covered Manual SRT/VTT, mocked Autosync success/malformed/failure responses, cache payloads, format-specific downloads, and responsive desktop/mobile layouts. Final Manual output preserved CRLF and cue text, the cache POST returned HTTP 200, and the final console reported no errors or warnings.
- Full tracked suite after final formatting: **597 tests / 596 PASS / 0 FAIL / 1 SKIP** (existing real-Redis concurrent-quota integration; no test Redis instance available).
- Scoped Prettier: PASS. Scoped ESLint: **0 errors / 1 pre-existing unused-import warning**. `git diff --check`: PASS.
- Real xSync/WASM execution was not invoked; extension responses were deliberately mocked and the established extension protocol remained unchanged.

## SubFaber v3.29.1 (2026-11-09) — Universal Prompt Examples for Quality Ceiling

### 🔧 Changed — Universal Examples in Basic Prompt

- Added universal English examples to Basic prompt rules R2, R3, and R4 to raise the quality ceiling for all target languages.
- **R2 (Split-sentence):** Example shows how to divide meaning into slots without repeating or cramming: `"I was on my phone" + "and wasn't watching" → "Clause A" + "Clause B"` (each slot keeps its own meaning, NOT `"Clause A Clause B" + ""`).
- **R3 (Anti-calque):** Example shows natural target-language phrasing vs word-for-word translation: `"I was on my phone" → "Natural target-language phrasing"` (NOT `"word-for-word translation"`).
- **R4 (Line break):** Example shows correct vs wrong break position: `"I was on my phone [br] and wasn't watching"` (correct) vs `"I was on my [br] phone and wasn't watching"` (wrong).
- Examples are universal (English-only) and demonstrate structure, not translation — applicable to all 400+ supported languages without language packs.

### ✅ Verification

- Full tracked suite: **591 tests / 590 PASS / 0 FAIL / 1 SKIP** (existing real-Redis concurrent-quota integration).
- Prettier: PASS. ESLint: **0 errors**. `git diff --check`: PASS.
- Trinity prompt regression: 12/12 PASS.

## SubFaber v3.29.0 (2026-11-08) — SubFaber Basic Universal Prompt & Slot Parity Hotfix

### 🐛 Fixed — Empty-Text Slot Preservation in SRT Parsing

- **Critical slot-parity bug:** `parseSRT` was discarding subtitle entries with fewer than 3 lines (ID + timecode only, no text). This caused empty-text slots to vanish before translation, breaking ID parity and producing misaligned subtitles.
- **Fix:** `parseSRT` now accepts entries with 2 lines (empty text), preserving the full ID sequence. Empty-text slots are valid SRT entries used for timing and must not be dropped.
- **Regression coverage:** Added `parseSRT preserves empty-text slots for ID parity` test in `subtitle-artifacts-regression.test.js` covering empty text, whitespace, normal entries, multi-line text, and CRLF line endings.

### 🔧 Changed — Universal Basic Translation Prompt (Single Instruction)

- **One universal instruction for all target languages:** Basic mode now uses a single, target-neutral prompt with only 2 placeholders (`${sourceLabel}`, `${targetLabel}`). No language packs, no per-language rule injection, no few-shot examples.
- **6 explicit rules** mapped to Owner's operational problems:
  - R1: ID parity (never merge, skip, renumber, or leave slots empty)
  - R2: Split-sentence handling (translate whole, then divide meaning back into slots)
  - R3: Anti-calque (native target-language word order, not source structure)
  - R4: Markup preservation (`[br]`, `<i>`, speaker dashes, ellipsis — same count per slot)
  - R5: Entity preservation (names, titles, brands stay as in source)
  - R6: No lazy parenthetical notes (output only `<answer>` block)
- **Malay hybrid sanitizer set aside:** The experimental Malay sanitizer (pronoun/particle/loanword normalization) is now disabled via `MALAY_HYBRID_SANITIZER_ENABLED = false`. Original code preserved inside the flag; red-list archived in `malayHybridSanitizer.js` for future reactivation.
- **Cache namespace advanced:** `_trinity-basic-universal-v3` prevents output from earlier Basic prompts (Malay-hardcoded, editorial-craft) from being served under the current universal instruction.

### ✅ Verification

- Full tracked suite: **591 tests / 590 PASS / 0 FAIL / 1 SKIP** (existing real-Redis concurrent-quota integration).
- Prettier: PASS on all touched files. ESLint: **0 errors** (pre-existing warnings only).
- `git diff --check`: PASS. No CRLF contamination.
- Independent adversarial audit confirmed: no ID overlap between context and input, no phantom IDs, no silent failures, empty-text slots preserved, symbol-only slots (`…`, `♪`) preserved, retry index mapping correct.

## SubFaber v3.28.9 (2026-11-08) — Universal Basic Translation Craft

### 🐛 Fixed — Basic Mode Target-Language Universality

- Corrected the Basic Agent Translation core so its role and editorial craft are target-language neutral for every supported language. The former production Basic prompt retained run 13/15's Malay-specific wording, which instructed non-Malay targets to behave as Malaysian Malay output.
- Preserved the winning R&D structure that matters across languages: the transport contract, split-slot handling, active-ID manifest immediately before input, read-only context handling, and single-answer output contract.
- Moved the experiment's Malay-specific refinement into the Malay language pack as a conditional `basicEditorialCraft` injection. Malay keeps the intended Malaysian spoken-Malay guidance, while all non-Malay targets receive the universal core without Malay terms.
- Advanced the translation cache namespace to `_trinity-basic-universal-v2` so output generated by the Malay-hardcoded Basic prompt cannot be served under the universal contract. Existing user and ASS/SRT cache scoping remain intact.

### ✅ Verification

- A new non-Malay regression failed against the former prompt and now confirms Japanese, Vietnamese, and Spanish Basic prompts contain no Malaysian/Malay-specific wording while still naming the actual normalized target language. Malay parity coverage confirms the Malay editorial craft is injected only for Malay targets.
- Targeted prompt, language-pack, mode-switch, and context suites passed **77/77** with no skips.
- Full-suite evidence is recorded in the session ledger. This is a backend prompt/runtime change with no UI, DOM, configuration-schema, provider-sampling, credential, or transport changes; Playwright and new live-provider translation are not applicable.

## SubFaber v3.28.8 (2026-11-08) — Basic R&D Run 13/15 Production Prompt

### 🔧 Changed — Standalone Basic Translation Architecture

- Promoted the locked R&D run 13/15 Agent Translation architecture to Basic mode. The exact system template separates subtitle-data transport from editorial craft, with a verified template SHA-256 of `7c0c6b217e6960be569a1aca4b17092e7c120b58567be0b0c498bfbef6afe17a` and the original experiment configuration preserved.
- Added the experiment's explicit required-output-ID manifest to the active Basic user payload immediately before the input block. Every active ID is listed in original order, including the final ID, through the existing Gemini, OpenAI-compatible, and Anthropic prompt wrappers.
- Preserved the locked experiment's system-prompt rendering by omitting legacy language-pack and few-shot injections from Basic only. Pro retains its contextual Translation, Preflight, Inspector, language-pack, and few-shot behavior; provider sampling, credentials, transports, XML parsing, and UI remain unchanged.
- Advanced the translation cache namespace to `_trinity-basic-rd-v1` so previously generated output cannot be served as output from the new Basic prompt. Existing user and ASS/SRT cache scoping remains intact.

### ✅ Verification

- Confirmed byte-identical template and experiment hashes against the retained run 13 artifact; run 15 is its unchanged-prompt replication. Targeted prompt, channel, Basic/Pro isolation, context, and mode-switch suites passed **100/100** with no skips.
- New regression coverage locks the experiment hash, exact manifest placement with nonconsecutive IDs, absence of the manifest from Pro, and the exact rendered Basic system prompt on all three provider doors. The tracked test uses fixed hashes and no Git-ignored experiment files.
- Full suite: **45 files / 588 total / 587 PASS / 0 FAIL / 1 SKIP (existing real-Redis concurrent-quota integration)**. Full Prettier passed; full ESLint reported **0 errors / 228 pre-existing warnings**; production dependency audit reported **0 vulnerabilities**; whitespace/diff validation passed.
- This is a backend prompt/runtime change with no UI, DOM, configuration-schema, provider-sampling, credential, or transport changes. Playwright and new live-provider runs are not applicable; no additional paid translation was authorized or performed. Existing version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.28.7 (2026-11-07) — Zoo Code 3.96.0 Single-Mode Compatibility

### 🔧 Changed — Routine Extension Re-Patch

- Re-applied the official single-mode lock to the Zoo Code 3.96.0 Extension Host and Webview bundles. Both runtime copies now expose only Fullstack Architect, with the retired Architect, Code, Ask, Debug, and Orchestrator definitions removed.
- Confirmed that the existing patch utility auto-detected the new minified assignments without any script change. The project mode configuration remains unchanged and no application runtime, provider, translation, or UI contract was modified.
- Recorded Zoo Code 3.96.0 compatibility in the maintenance protocol. A full VS Code restart is required to reload both patched bundles.

### ✅ Verification

- Dry-run discovery located both built-in mode arrays in Zoo Code 3.96.0. The real patch and subsequent idempotence check completed successfully; both bundles passed Node syntax validation with no residual retired mode definitions.
- The project mode configuration passed PyYAML structural validation with exactly one Fullstack Architect mode and the required groups. Full application tests and scoped formatting/linting gates are recorded in the session ledger.
- No application UI or runtime behavior changed, so Playwright, real-provider verification, coupled application contract changes, and Graphify are not applicable. Version-based asset cache-busting advances automatically through the synchronized package version.

## SubFaber v3.28.6 (2026-11-07) — xSync Extension Protocol Compatibility

### 🐛 Fixed — Toolbox Detection and Tool Messaging

- Restored compatibility with the installed xSync v1.0.9 extension by aligning every affected page with its existing `SUBMAKER_*` message protocol. The Sub Toolbox previously emitted `SUBFABER_PING` while the extension only accepted `SUBMAKER_PING` and replied with `SUBMAKER_PONG`, leaving an installed extension incorrectly reported as “Not detected.”
- Corrected the complete two-way protocol for embedded-subtitle extraction, progress and response events, reset requests, sync requests, track selection, and automatic subtitles. The repair does not merely make the status badge appear ready: requests now reach the handlers exposed by the installed extension and their responses return to the corresponding page listener.
- Kept the existing payload structure, message IDs, retry timing, UI, configuration serialization, provider behavior, and server APIs unchanged. No extension update is required for the message compatibility restored by this release.

### ✅ Verification

- New protocol regressions failed **4/4 against the unfixed baseline** and passed after the repair. Targeted generator, stream-identity, and provider/page compatibility suites passed **31/31**. The regressions assert both directions of the installed extension protocol across Sub Toolbox, Embedded Subtitles, Sync Studio, Automatic Subtitles, and File Translation.
- Full suite: **45 files / 587 total / 586 PASS / 0 FAIL / 1 SKIP (existing real-Redis concurrent-quota integration)**. Prettier passed; scoped ESLint reported **0 errors / 6 pre-existing warnings**; production dependency audit reported **0 vulnerabilities**; whitespace/diff validation passed.
- A read-only browser check reproduced the deployed v3.28.5 “Not detected” state. A minimal runtime fixture using the actual generated detection block then accepted a `SUBMAKER_PONG` response from the installed protocol, displayed v1.0.9 with a ready indicator, produced no JavaScript errors, and preserved no-overflow desktop/mobile behavior; the no-response control did not report a detected extension. Production Chrome detection and real stream extraction remain post-deploy verification and are not claimed by this release evidence.

## SubFaber v3.28.5 (2026-11-07) — Model-Neutral Trinity Evidence Contracts

### 🐛 Fixed — Shared Translation and Inspection Semantics

- Clarified the canonical Pro Translation and standalone Basic Translation contracts for weak and frontier models alike. Split-sentence output is now distributed by complete meaning units and readable phrase boundaries rather than ambiguous proportional allocation. Proper-name, brand, and title exceptions apply only to the affected entity, never to the surrounding sentence, and normal target-language transliteration remains available.
- Unified Translation and Inspector evidence precedence: explicit current-source dialogue overrides contradictory Preflight assumptions, locked addresses remain source-triggered mappings, bare source names may remain bare, and term locks apply only to the same entity or sense. Generic production credits are translated naturally; creative-work titles use a known official rendering only when supported, otherwise retaining the original title.
- Reworked Preflight decision discipline so stronger explicit evidence can resolve an earlier tentative reading without permitting open-ended reconsideration or alternative-answer generation. Field-specific fallbacks now match the strict four-pillar schema: required strings remain populated, empty categories use arrays, only address fields accept null, and ungrounded entries are omitted.
- Made Inspector input language-neutral with explicit ordinal/ID pairing and `id|text` semantics, including embedded pipes and subtitle markup. The prompt and strict JSON schema now require `crimes` in both valid and invalid verdicts; invalid responses without an actionable crime and affected ID follow existing failover/fail-open handling instead of becoming silent passes. Legacy valid-only responses remain accepted.
- Enforced Basic standalone operation at both Inspector construction and TranslationEngine consumption, including imported configurations and environment-derived Pro credentials. Stored Pro credentials remain intact for later mode switching.
- Advanced the translation cache namespace to `_trinity-natural-v2` so output generated under the former prompt semantics cannot be served as new-contract output, while preserving user and ASS/SRT scoping.

### ✅ Verification

- Targeted prompt, channel, Preflight, Inspector, context, language-pack, mode-switch, and compatibility suites passed **251/251** with no skips. New and strengthened regressions cover source-evidence precedence, title/name scope, field-specific fallbacks, language-neutral inspection input, invalid-verdict failover, actionable IDs, embedded pipes, credit/title propagation, Basic runtime isolation, and cache invalidation.
- Full suite: **44 files / 583 total / 582 PASS / 0 FAIL / 1 SKIP (existing real-Redis concurrent-quota integration)**. Full Prettier passed; full ESLint reported **0 errors / 226 pre-existing warnings**; production dependency audit reported **0 vulnerabilities**; whitespace/diff validation passed.
- This is a backend prompt/runtime change with no UI, DOM, configuration-schema, provider-sampling, credential, or transport changes. Zones A/B and Playwright are not applicable. No live-provider quality improvement is claimed without a controlled model comparison. Existing version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.28.4 (2026-11-07) — Single Canonical Trinity Prompt

### 🔧 Changed — One Prompt Family for Basic and Pro

- Removed the selectable Setup A/B/C registry and its runtime identifiers, environment resolution, selector controls, hidden state, rehydration, configuration serialization, and dedicated styling. The Translation API Keys panel now contains only the existing Basic/Pro control and agent cards.
- Promoted the exact approved former Setup B content into the canonical Trinity core modules. Pro uses its Translation, Preflight, and Inspector bundle; Basic retains the standalone former Setup B Translation variant without requiring Preflight or Inspector context.
- Legacy setup IDs in saved configurations and environment variables no longer affect runtime prompts. The fixed prompt family is namespaced as `_trinity-natural-v1` in translation cache keys so output produced by retired registry prompts cannot leak into the new runtime.
- Refined the Basic/Pro control spacing to an Owner-approved, measured **24px above and 24px below** on desktop and mobile. No other visual tokens, agent settings, provider controls, or mode behavior changed.

### ✅ Verification

- Targeted backend and frontend suites passed **246/246**, with the focused canonical-prompt/cache suite passing **12/12**. Full suite: **44 files / 575 total / 574 PASS / 0 FAIL / 1 SKIP (live Redis)**. Existing prompt, Preflight, Inspector, language-pack, XML wrapper, parser, and channel contracts remain covered.
- Playwright verified desktop and 390px mobile layouts, Basic/Pro switching, legacy setup rehydration immunity, zero setup controls, no horizontal overflow, and zero console errors. Final DOM measurements confirmed equal 24px gaps around the Basic/Pro control at both viewport sizes. Real-provider verification was not required because no provider request or response contract changed and no live translation was needed for this prompt consolidation.
- Scoped Prettier, syntax checks, ESLint with zero errors and pre-existing warnings, and `git diff --check` passed. Existing version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.28.3 (2026-11-07) — Conservative Subtitle Artifact Cleanup

### 🔧 Changed — Shared Entity Decoding and Apostrophe Repair

- Adapted the useful SubMaker v1.4.97 cleanup through a shared decoder in `src/utils/subtitle.js`. Supported named, decimal, and hexadecimal entities are decoded once; unknown, malformed, surrogate, and out-of-range values remain unchanged.
- Direct provider downloads now use the same conservative sanitizer before SRT conversion or original ASS/SSA passthrough. Existing timecodes, styling tags, Unicode dialogue, and provider response contracts remain intact.
- The AI preprocessor now reuses the shared decoder and collapses two or more apostrophe-like marks only between Unicode letters. Valid single apostrophes, accent marks, quoted punctuation, tag-removal statistics, and the existing translation post-processing pipeline are preserved.
- Double-encoded text is not recursively expanded by a single sanitization pass, preventing escaped markup from becoming newly active markup at the direct-download output boundary.

### ✅ Verification

- Added five deterministic regressions for apostrophe boundaries, named/numeric entities, single-pass decoding, invalid Unicode scalar values, AI preprocessing, and mocked direct SubDL SRT/ASS downloads.
- Targeted artifact, preprocessing, ranking, timeout, and SubDL suites: **41/41 PASS**. Full suite: **47 files / 606 total / 605 PASS / 0 FAIL / 1 SKIP (live Redis)**. Full Prettier passed; full ESLint reported zero errors and 226 pre-existing warnings. Production dependency audit reported zero vulnerabilities.
- Backend-only change: coupled Zones A/B/C, UI, payload serialization, rehydration, and server schema are not applicable. No external provider contract changed, so live-provider and Playwright verification are not applicable. Existing version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.28.2 (2026-11-07) — Sync-First Subtitle Ranking

### 🔧 Changed — Provider Release Evidence and Hash Tie-Breaking

- Ranking now evaluates provider-supplied original filenames, release fields, and SubDL release arrays in addition to display names. Generic labels no longer discard useful stream-specific synchronization evidence already returned by OpenSubtitles, OpenSubtitles V3, SubDL, and SubSource.
- Confirmed file-hash matches remain the hard top tier, including candidates without release metadata. Within that tier, candidates are ordered by release evidence, episode evidence, provider hash priority, quality, and provider reputation.
- Downloads, ratings, and recency now act only as tie-breakers when synchronization evidence is equal. They cannot override a positive score difference or replace confirmed hash evidence.
- Adapted the useful P1 concepts from SubMaker v1.4.96 without importing its provider-recommendation priority tier or SCS-specific behavior. A stronger release fingerprint therefore cannot be outranked by an inferred provider recommendation or a weaker synchronization match.

### 🐛 Fixed — Release Group Parsing

- Media extensions are stripped before release-group extraction, preventing `.mkv` and `.srt` from being misclassified as release groups.
- Ambiguous bare technical suffixes are no longer treated as release groups, while bracketed and explicitly delimited groups remain supported.

### ✅ Verification

- Added ten deterministic ranking regressions covering confirmed hashes, release and episode tie-breaks, missing metadata, original filenames, SubDL release arrays, external priority flags, quality ties, extension parsing, and non-mutating output. Strengthened the existing ranking-before-deduplication regression so the correctly synchronized duplicate survives despite lower popularity.
- Targeted ranking and timeout suites: **18/18 PASS**. Full suite: **46 files / 601 total / 600 PASS / 0 FAIL / 1 SKIP (live Redis)**. Prettier passed; scoped ESLint reported zero errors and 14 pre-existing warnings. Production dependency audit reported zero vulnerabilities.
- Backend-only change: coupled Zones A/B/C, UI, payload serialization, rehydration, and server schema are not applicable. No external provider contract changed, so live-provider and Playwright verification are not applicable. Existing version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.28.1 (2026-11-04) — Trinity Penalty Contract Audit

### 🐛 Fixed — Anthropic Capability Accuracy

- Removed `frequencyPenalty` and `presencePenalty` controls from Anthropic Messages capability profiles on both server and client. Anthropic's native request schema does not support these OpenAI/Gemini-style penalties, so exposing them allowed users to save values that could never reach the provider.

### ✅ Verified — Gemini Official & Crazy Router Rehydration

- Confirmed through real session create → reload → DOM rehydration that Gemini official and Custom/Proxy Gemini-native preserve both penalties for Translation, Preflight, and Inspector. Supported Gemini families serialize them natively; Gemini 3.x-strict continues its intentional HTTP 400 suppression. Crazy Router through OpenAI-compatible transport serializes the equivalent `frequency_penalty` and `presence_penalty` fields.
- Full suite: **45 files / 591 total / 590 PASS / 0 FAIL / 1 SKIP (live Redis)**. Targeted Tri-Door and parameter suites passed; Prettier passed and scoped ESLint reported zero errors. Playwright confirmed the corrected Anthropic parameter panel. Graphify and asset cache-buster changes are not applicable.

## SubFaber v3.28.0 (2026-11-04) — Standalone Basic Prompts for Every Trinity Setup

### ✨ Added — Mode-Aware Agent Translation Prompts

- Added a dedicated standalone Agent Translation prompt to each of Setup A, Setup B, and Setup C. Basic Mode now preserves the selected setup's translation identity while independently determining terminology, character voice, pronouns, honorifics, and register from the dialogue and adjacent context.
- Removed Basic prompt dependencies on Preflight-produced locked terms, character-address references, and Inspector-oriented assumptions. Each Basic prompt includes an internal final consistency check while preserving its setup's native cadence or editorial style.
- Pro Mode continues to use the complete, unchanged Preflight → Translation → Inspector Setup A/B/C bundles. The existing UI selector remains available in both modes.

### 🔧 Changed — Basic/Pro Runtime Resolution

- The subtitle handler now passes the canonical Trinity mode into the translation engine, which resolves the selected setup and chooses its standalone Translation variant only for Basic. XML boundaries, language-pack interpolation, provider wrappers, output parsing, sacred sanitization, and the Owner's 5+75+2 tuning remain intact.

### ✅ Verification

- Full suite: **45 files / 591 total / 590 PASS / 0 FAIL / 1 SKIP (live Redis)**. Targeted Setup A/B/C and mode-selection regressions passed; Prettier and ESLint completed with zero errors. Live UI verification confirmed that Basic/Pro switching and Setup selection remain available without console errors. Graphify and asset cache-buster changes are not applicable.

## SubFaber v3.27.2 (2026-11-04) — MCP Cost Controls & Fullstack Governance Hardening

### ✨ Added — Remote Crawl4AI Fallback and Tool-Cost Discipline

- Added the authenticated remote **Crawl4AI Streamable HTTP MCP** alongside the existing local servers. Credentials use system environment-variable references rather than tracked secrets. Reduced the exposed tool inventory from 71 to 28 while retaining essential Firecrawl, Playwright, Context7, and Crawl4AI capabilities below Zoo Code's recommended 60-tool limit.
- Established **Firecrawl as primary and Crawl4AI as fallback only**, with Owner-recorded renewal guidance, low-cost retrieval rules, duplicate-call prevention, and explicit handling for exhausted or failing providers.
- Added strict repository tool-selection and mutation discipline: dedicated tools before shell substitutes, surgical anchored edits, no ad hoc rewrite scripts, independent-only parallel calls, evidence-based retry limits, secret-safe validation, and proof-backed completion.

### 🌐 Changed — Official SSOT Language Lock

- Converted the complete active core protocol to professional English without changing its thirteen-section workflow or technical contracts. Added an explicit English-only requirement for active SSOT/governance documents while preserving standard Malaysian Malay for Owner communication.

### ✅ Verification

- Crawl4AI authentication and live search passed. MCP JSON, tool inventory, governance structure, no-secret checks, Prettier, and diff checks passed. No application runtime, coupled contracts, UI/CSS, or asset paths changed; Playwright and real-provider verification are not applicable. Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.27.1 (2026-11-03) — Zoo Code 3.94.0 Single-Mode Re-Patch

### 🔧 Changed — Routine Post-Update Mode Maintenance

- Re-applied the single-mode **Fullstack Architect** lock to both Zoo Code 3.94.0 bundles after the extension update restored the five built-in modes. The existing maintenance script auto-detected the new minified variables (`ZH` for the extension host and `dne` for the webview), so no script or project `.roomodes` changes were required.
- Verified both bundles with Node syntax checks, zero residual retired mode definitions, and an idempotent follow-up check reporting `Already patched`. Documented Zoo Code 3.94.0 compatibility in the maintenance protocol. A full VS Code restart is required to reload both runtimes.

### ✅ Verification

- Full suite: **45 files / 588 total / 587 PASS / 0 FAIL / 1 SKIP (live Redis)**. Prettier passed; ESLint reported **0 errors / 226 pre-existing warnings**. The maintenance script syntax, package/lockfile version synchronization, `.roomodes` PyYAML contract, and diff checks all passed. This operational release does not change application runtime, coupled contracts, UI/CSS, or test coverage. Version-based asset cache-busting remains active; Graphify is not applicable because `graphify-out/` is absent.

## SubFaber v3.27.0 (2026-11-03) — Trinity Setup C & Live Setup Selector

### ✨ Added — Independent Setup C and Trinity-Wide Selection

- Added the independently authored **Setup C — The Invisible Editor** bundle for Agent Preflight, Agent Translation, and Agent Inspector. Its scene-first editorial prompts use the existing base language packs and all nine channel wrappers without modifying Setup A or Setup B.
- Added one shared **Prompt Setup** selector after Basic/Pro in Translation API Keys. Desktop displays full A/B/C labels; compact mobile controls retain full accessible names and arrow/Home/End keyboard navigation without rebuilding the agent cards.
- Canonical `trinity.promptSetup` now survives UI save and reload, including legacy-value migration and safe fallback to A for empty or unknown values. Setup A remains the protected default; explicit B/C selection continues to bypass translation cache for isolated experiments.
- Added six backend and five frontend regression tests covering Setup C contracts, interpolation, wrapper compatibility, selector mounting, normalization, serialization, and rehydration.

### 🔧 Fixed — OS-Compatible Provider DNS Resolution

- Kept shared provider agents on the OS-backed Node lookup path with IPv4 filtering instead of switching to a direct DNS resolver that may target a refusing local proxy. This restores provider validation and connectivity on affected local networks without forcing a public DNS provider or changing system-wide settings.
- Verified SubDL through the shared HTTPS agent with HTTP 200, all four warm-up targets, continuing keep-alive requests, and Owner-confirmed Chrome validation returning 30 real test results.

### ✅ Verification

- Playwright desktop/mobile acceptance covered A/B/C switching, keyboard navigation, canonical save/reload, legacy and invalid fallback, credential-state preservation, mobile overlap correction, and zero console errors. Full suite: **45 files / 588 total / 587 PASS / 0 FAIL / 1 SKIP (live Redis)**. Prettier, ESLint, and diff checks passed; existing version-based asset cache-busting remains active.

## SubFaber v3.26.2 (2026-11-03) — Trinity Setup A Restored as Default

### 🔧 Changed — Controlled Setup A Run

- Empty or unspecified Trinity setup selection now resolves to **A** for the Owner-requested controlled production rerun. Explicit **B** remains registered and selectable for the subsequent comparison run; unknown IDs continue to fail safely to **A**.
- Restored baseline cache behavior for default Setup A. Explicit non-A setups, including Setup B, continue to force translation-cache bypass.
- Preserved both prompt bundles, setup-scoped language-pack overrides, sacred [`cleanTranslatedText()`](src/services/translationEngine.js:3707) post-processing, and custom Crazy Router FinOps behavior without modification.

### ✅ Verification

- Targeted prompt setup suites: **30/30 PASS**. Full suite: **43 files / 577 total / 576 PASS / 0 FAIL / 1 SKIP (live Redis)**. Backend configuration only; no UI/CSS, Playwright, or asset cache-buster work was applicable.

## SubFaber v3.26.1 (2026-11-03) — Sacred Post-Processing & Custom Crazy Router FinOps

### 🔒 Restored — Owner-Mandated Post-Processing Boundary

- Restored the original dialogue, pronoun, particle, and demonstrative normalization block in [`cleanTranslatedText()`](src/services/translationEngine.js:3707). AI output must always pass through this Owner-defined sanitizer after translation; prompt experiments cannot override that boundary.
- Updated the sanitizer regression to assert the restored normalization contract instead of preserving unsanitized model output. Trinity Setup B prompt content remains unchanged.

### 🔧 Fixed — Telegram FinOps Uses the Active Provider

- Added [`resolveActiveFinOpsRoute()`](src/utils/telegramFinOps.js:219) so custom and custom-secondary Crazy Router runs read their own active API key and base URL rather than the unrelated official Gemini key pool. Exact `crazyrouter.com` and regional subdomains are supported; lookalike hostnames and invalid URLs are rejected.
- Telegram receipts now render Crazy Router retail price, 45% discount, actual cost, and wallet balance for custom Gemini-native runs. Registry key detection uses the same active credential, preventing official-key misclassification.
- Added four deterministic FinOps regression tests covering regional custom routing, non-Crazy/lookalike hosts, official Gemini compatibility, and complete discounted wallet receipt rendering.

### ✅ Verification

- Targeted sanitizer/FinOps suites: **29/29 PASS**. Full suite: **43 files / 577 total / 576 PASS / 0 FAIL / 1 SKIP (live Redis)**. Backend only; no UI/CSS, Playwright, or asset cache-buster work was applicable.

## SubFaber v3.26.0 (2026-11-03) — Trinity Setup B: Natural Cadence Experiment

### ✨ Added — Complete Setup B Bundle and Language-Pack Overrides

- Added the Owner-supplied Setup B bundle for Agent Preflight, Agent Translation, and Agent Inspector in [`setupB.js`](src/services/prompts/trinity/setups/setupB.js). Preflight now restricts glossary extraction to distinctive terminology, Translation refines spoken cadence and formatting guidance, and Inspector recognizes valid interjections, discourse particles, and adjacent-slot clause reordering.
- Added setup-scoped Malay and generic language-pack overrides through [`getLanguagePack()`](src/services/prompts/languagePacks/index.js:67). Setup B receives only its declared `specificRules` and Malay `fewShot` changes while inheriting the remaining canonical pack content.

### 🔧 Changed — Setup B Is Now the Active Default

- Empty or unspecified Trinity setup selection now resolves to **B**. Explicit `A` remains available for controlled comparisons and rollback; unknown IDs still warn and fail safely to **A**.
- Default Setup B forces translation-cache bypass because existing cache keys do not contain a prompt discriminator. Explicit Setup A retains its previous cache behavior.
- Preserved all existing composer, parser, JSON schema, channel wrapper, output, sampling, and `systemInstruction` contracts. Setup A and both base language packs remain byte-identical.

### ✅ Regression & Verification

- Added [`trinity-prompt-setup-b-regression.test.js`](src/services/trinity-prompt-setup-b-regression.test.js) with eight tests covering bundle registration, Setup A/base-pack isolation, override inheritance, all three agent prompt deltas, and complete placeholder interpolation. Historical Setup A tests now select A explicitly rather than relying on the global default.
- Targeted prompt suites: **189/189 PASS**. Full suite: **42 files / 573 total / 572 PASS / 0 FAIL / 1 SKIP (live Redis)**. Backend only; no UI/CSS, Playwright, or asset cache-buster work was applicable.

## SubFaber v3.25.12 (2026-11-03) — Production Dependency Security Hotfix

### 🔒 Fixed — CI Dependency Audit

- Updated `follow-redirects` from `1.16.1` to `1.16.2` and `joi` from `18.2.9` to `18.3.1` through the lockfile to resolve two high-severity advisories detected by CI run `41554197943`: GHSA-mrwp-f3q8-3g9p and GHSA-4528-x5fx-h6hg.
- `npm audit --omit=dev --audit-level=high` now reports **0 vulnerabilities**. No application code or Trinity prompt content changed in this hotfix.

## SubFaber v3.25.11 (2026-11-03) — Trinity-Wide Prompt Setup Bundles

### ✨ Added — One Setup for All Three Trinity Agents

- **Complete Setup A bundle ([`setups/setupA.js`](src/services/prompts/trinity/setups/setupA.js)):** Agent Preflight, Agent Translation, and Agent Inspector prompt bodies now live together in one verbatim baseline bundle. All placeholders remain unchanged, and language-pack interpolation stays with the existing builders.
- **Canonical resolver ([`setups/index.js`](src/services/prompts/trinity/setups/index.js)):** `getTrinitySetup(id)` selects the complete bundle for every agent, with case-insensitive IDs, a default of `A`, and an explicit warning plus fail-safe fallback for unknown IDs. Runtime precedence is `trinity.promptSetup` → `TRINITY_PROMPT_SETUP` → legacy configuration/environment values → `A`.
- **Shared instance wiring:** [`subtitles.js`](src/handlers/subtitles.js) supplies the same setup ID to Agent Preflight, Agent Translation, and Agent Inspector. Runtime logs identify the active setup, while the existing Translation registry API remains available through a compatibility shim.

### 🔒 Preserved — Prompt and Experiment Isolation

- All three Setup A prompt bodies are byte-identical to their previous production exports. Preflight and Inspector JSON schemas, channel wrappers, `systemInstruction`, sampling parameters, and language packs remain unchanged.
- Any non-`A` canonical or legacy setup continues to force translation-cache bypass, preventing experiments from consuming Setup A cached results.

### ✅ Regression & Verification

- Added [`trinity-prompt-setup-regression.test.js`](src/services/trinity-prompt-setup-regression.test.js) with seven tests covering bundle identity, resolver behavior, injected prompt selection, shared setup resolution, environment compatibility, and cache bypass precedence.
- Targeted prompt suites: **134/134 PASS**. Full suite: **41 files / 565 total / 564 PASS / 0 FAIL / 1 SKIP (live Redis)**. Backend only; no UI/CSS, Playwright, or asset cache-buster work was applicable.

## SubFaber v3.25.10 (2026-10-30) — Agent Translation Prompt Setup Registry

### ✨ Added — Switchable Prompt Setups for Agent Translation

- **Prompt Setup Registry ([`setups/setupA.js`](src/services/prompts/trinity/translation/setups/setupA.js), [`setups/index.js`](src/services/prompts/trinity/translation/setups/index.js)):** The static Agent Translation batch prompt (Finale v3.25.1 baseline) is now preserved verbatim as **Setup A** in a dedicated registry. Additional experimental setups (B, C, …) can be added as new `setupX.js` files and registered without touching the baseline.
- **Runtime setup switching:** The active setup is resolved per engine instance from `trinity.translation.promptSetup` (config passthrough) with an environment fallback (`TRINITY_TRANSLATION_PROMPT_SETUP`) and a default of `A`. Unknown setup IDs fail-safe to Setup A with an explicit warning instead of crashing the translation flow.
- **Zero-change default path:** [`core.js`](src/services/prompts/trinity/translation/core.js) remains the Single Source of Truth for the `TRANSLATION_SYSTEM_TEMPLATE` export contract and now re-exports the template from the registry; the runtime prompt text for the default path is byte-identical to the pre-registry prompt (verified `=== true`, 2981 characters).

### 🔒 Fixed — Experiment Isolation

- **Cache safety for non-baseline setups ([`config.js`](src/utils/config.js)):** Translation cache keys carry no prompt discriminator, so any non-`A` setup now forces `bypassCache` automatically (reason `prompt-setup`, following the existing `trinity-params-deviated` pattern). Setup B/C experiments can no longer be served cached results produced under Setup A.

### ✅ Regression & Verification

- The new [`translation-prompt-setup-regression.test.js`](src/services/translation-prompt-setup-regression.test.js) suite (15 tests) locks the verbatim Setup A backup, locked-zone phrases, registry resolution (default/unknown/case-insensitive), engine per-instance setup selection, environment fallback, config passthrough, and the non-`A` bypass-cache trigger.
- Full suite: **40 files / 558 total / 557 PASS / 0 FAIL / 1 SKIP (live Redis)**. Targeted prompt-locking suites (context, language packs, Trinity prompt matrix) pass **90/90** without any weakened assertion. Prettier, ESLint (0 errors), and `git diff --check` passed.
- Known limitation recorded: the Web UI rebuilds the `trinity.translation` slot from known fields on save, so a `promptSetup` value set through a config hash is dropped when saving from the UI; use the environment variable for experiments until a dedicated UI control is released. No UI/CSS, provider payload, sampling, or rehydration changes were made; Playwright and asset cache-busting were `N/A`.

## SubFaber v3.25.9 (2026-10-30) — English-Only Changelog Lock Restored

### 🔧 Fixed — Professional English Across Release History

- **Restored the English-only changelog mandate:** Audited all 45 releases added after the original v3.14.0 language lock and rewrote Malay headings, labels, and prose in professional English. One residual Malay paragraph in v3.9.43 and several mixed-language labels in earlier English entries were also corrected without changing technical facts, test results, or release numbering.
- **Preserved verbatim technical data:** Translation examples, honorifics, log messages, identifiers, configuration values, and other contract literals remain in their original language where required for accuracy.

### 🔒 Governance — Explicit Language Lock

- **Reinstated the English-only rule ([`00-subfaber-core-protocol.md`](.roo/rules/00-subfaber-core-protocol.md)):** The SSOT now explicitly requires professional English for every changelog heading, category, and prose passage, including historical corrections. Communicating with the Owner in Malay must never be interpreted as permission to write changelog prose in Malay.
- **Release-gate enforcement:** Phase E now requires an English-language check for every changelog edit, with exceptions limited to verbatim technical data such as translation examples, log literals, identifiers, and contract values.

### ✅ Verification

- All **302 release entries** and **182 relative links** were validated successfully. Prettier and `git diff --check` passed. Documentation and governance changes only: no application runtime, Zone A/B/C contract, UI/CSS, payload, serialization, rehydration, or asset-path changes; Playwright, asset cache-busting, and Graphify were `N/A`/NO-OP.

## SubFaber v3.25.8 (2026-10-30) — IPv4-Only Shared Provider Connections

### 🔧 Fixed — No More IPv6 Attempts Without a Route

- **Shared DNS resolver ([`httpAgents.js`](src/utils/httpAgents.js)):** Shared HTTP/HTTPS resolvers now select IPv4 for ordinary lookups and filter IPv6 addresses from dual-stack results. Providers using shared agents, connection warm-up, and keep-alive no longer waste time attempting IPv6 on VPS hosts without a default IPv6 route.
- **Preserved behavior:** DNS caching, connection pooling, timeouts, circuit breakers, and bounded provider retry/backoff remain unchanged. DNS errors still propagate; no addresses or successes are fabricated when IPv4 is unavailable. Custom-provider SSRF resolvers and OS routing configuration were not modified.

### ✅ Regression & Verification

- The new [`http-agents-ipv4-regression.test.js`](src/utils/http-agents-ipv4-regression.test.js) suite locks the shared-agent resolver, dual-stack filtering, and single-address/error contracts.
- Full suite: **39 files / 543 total / 542 PASS / 0 FAIL / 1 SKIP (live Redis)**. Targeted tests **12/12 PASS**. Syntax, Prettier, ESLint (0 errors), and `git diff --check` passed.
- Live SubSource connections using the patched code returned **HTTP 200 over IPv4** on both localhost and a VPS sandbox container; the VPS sandbox passed **3/3 checks**. No UI/CSS, provider payload, config serialization, or rehydration changes were made; Playwright and asset cache-busting were `N/A`. IPv4 timeouts beyond application control remain possible and continue to be covered by the existing retry behavior.

## SubFaber v3.25.7 (2026-10-30) — Malay Mother & Marital Honorific Precedence

### 🔧 Fixed — Agent Preflight Now Prioritizes Relationship Evidence

- **Malay honorific matrix ([`malay.js`](src/services/prompts/languagePacks/malay.js)):** Explicit evidence that a female character is a mother or wife now takes precedence over `Ms.`, `Miss`, and assumptions of young age; `canonical_address` must use `Puan [Name]`, not `Cik [Name]`. `Cik` is reserved for young, unmarried women without evidence of motherhood or marriage.
- **Vocative distinction:** A child's forms of address such as `Mom/Mother/Mum/Mommy` map to `direct_address = Mak`, while formal references remain `Puan [Name]`. The anti-guessing discipline is preserved—motherhood or marital status must not be inferred without dialogue evidence.

### ✅ Regression & Verification

- A new regression test in [`subfaber-preflight-regression.test.js`](src/services/subfaber-preflight-regression.test.js) locks mother/wife evidence precedence and the `Mak`/`Puan` distinction; non-Malay prompts and the four-pillar contract remain unchanged.
- Full suite with real Redis 7 in a temporary test container: **540 total / 540 PASS / 0 FAIL / 0 SKIP**. Syntax, Prettier, ESLint (0 errors), and `git diff --check` passed. No UI/CSS, model sampling, provider wrapper, or JSON schema changes were made; Playwright and asset cache-busting were `N/A`.

## SubFaber v3.25.6 (2026-10-30) — Provider Prompt Routing & Malay Translation Fidelity

### 🔧 Fixed — Prompt Channels Follow the Actual Provider

- **Trinity channel propagation ([`translationProviderFactory.js`](src/services/translationProviderFactory.js), [`subtitles.js`](src/handlers/subtitles.js), [`translationEngine.js`](src/services/translationEngine.js)):** Providers now declare their actual prompt channel (`gemini`, `openai`, or `anthropic`) and propagate it through TranslationEngine. OpenAI-compatible providers no longer receive Gemini continuation prefill by default.
- **Provider coverage ([`gemini.js`](src/services/gemini.js), [`openaiCompatible.js`](src/services/providers/openaiCompatible.js), [`anthropic.js`](src/services/providers/anthropic.js)):** Channel selection is based on the constructed transport, not guesses derived from model names or API keys.

### 🔧 Fixed — Malaysian Malay and Dialogue Register

- **Structured prompt ([`core.js`](src/services/prompts/trinity/translation/core.js)):** Language-pack-specific rules are now injected into translation prompts; Malaysian Malay rules, register guidance, the Indonesianism blacklist, and anti-literal instructions are no longer sidelined. Rules for other languages remain isolated.
- **Sanitizer ([`translationEngine.js`](src/services/translationEngine.js)):** Removed global replacements that forced dialogue into a formal register. Model choices such as `aku`, `kau`, `ni`, `tu`, `jap`, and `je` are preserved; structural cleanup, brParity, and loanword normalization remain intact.

### ✅ Regression & Verification

- Regression tests lock actual-provider routing, the Custom OpenAI-compatible factory, handler-to-TranslationEngine wiring, Malay language-pack injection without Vietnamese leakage, and sanitizer register preservation.
- Full suite: **539 total / 538 PASS / 0 FAIL / 1 SKIP (live Redis)**. Syntax, Prettier, ESLint (0 errors), and `git diff --check` passed. No UI/CSS, model sampling, SRT preprocessing, or timecode changes were made; Playwright and asset cache-busting were `N/A`.

## SubFaber v3.25.5 (2026-10-30) — Anthropic Adaptive Thinking Runtime Propagation

### 🔧 Fixed — Thinking Configuration Now Reaches the Request Body

- **Native Anthropic transport ([`anthropic.js`](src/services/providers/anthropic.js)):** The `thinking` option is stored on the provider and serialized into `/v1/messages`, fixing the previously unused `{type:'adaptive'}` configuration. `{type:'disabled'}` is also respected.
- **Trinity channel ([`anthropicChannel.js`](src/services/channels/anthropicChannel.js)):** `thinkingBudget` is now forwarded to the provider. A positive manual budget retains precedence as `{type:'enabled', budget_tokens}` and is not overwritten by the adaptive default.

### ✅ Regression & Verification

- Two new tests in [`channels-triDoor-phaseC-regression.test.js`](src/services/channels-triDoor-phaseC-regression.test.js) lock adaptive serialization, manual-budget precedence, and disabled behavior.
- Targeted suite: **17/17 PASS**. Full suite: **535 total / 534 PASS / 0 FAIL / 1 SKIP (live Redis)**. Syntax, Prettier, ESLint (0 errors), and `git diff --check` passed. No UI, config serialization, or rehydration changes were made.

## SubFaber v3.25.4 (2026-10-27) — Solo Fullstack Workflow Modernization & Single-Commit Release

### 🔧 Changed — Governance, Test Discovery, and Single-Commit Releases

- **Core Protocol Phases A–E ([`00-subfaber-core-protocol.md`](.roo/rules/00-subfaber-core-protocol.md)):** The solo workflow now includes a safety snapshot, conditional contract mapping, separate implementation and independent acceptance passes, a risk-based verification matrix, explicit statuses, and three commit classes. Playwright, real-provider verification, and other gates are applied according to scope rather than as universal rituals.
- **Single-Commit Release:** The pre-release ledger records the parent HEAD SHA, local evidence, and `VERIFIED_LOCAL`; the Release Commit SHA and CI Run ID are confirmed directly in the final `RELEASED_CI_GREEN` report. A second commit solely to add CI metadata to the ledger is no longer required.
- **Persona SSOT ([`.roomodes`](.roomodes)):** The Fullstack Architect definition, critical invariants, and permissions remain intact while complete procedures are consolidated in the core protocol. The `disabled` prohibition is limited to the Gemini parameter panel, and DOM null-check requirements distinguish optional elements from required structure.

### ✅ Test Coverage — No Orphaned Files

- **Automatic discovery ([`run-tracked-tests.js`](scripts/run-tracked-tests.js)):** `npm test` now discovers 100% of `*.test.js` files under `src/` and `public/`, fails closed when discovery is empty or fails, and propagates the Node runner's actual exit code. Manual registration in `test:tracked` was removed.
- Two previously orphaned suites—Agent Inspector observability and universal language packs—now run in the full suite. No assertions were deleted or weakened; test counts are recorded as coverage information, not a blindly monotonic invariant.
- Full suite: **38 files / 533 total / 532 PASS / 0 FAIL / 1 SKIP (live Redis)**. No application runtime, Zone A/B/C, payload serialization, rehydration, DOM, Trinity, or UI/CSS changes were made; Playwright and asset cache-busting were `N/A` for this scope.

## SubFaber v3.25.3 (2026-10-27) — Zoo Code 3.92.0 Repatch to Single `fullstack` Mode

### 🔧 Maintenance — Restored the Single-Mode Lock After an Extension Update

- **Direct Zoo Code 3.92.0 patch ([`patch-zoo-code.js`](scripts/patch-zoo-code.js)):** Reused the existing script unchanged to replace the five built-in mode arrays in both the Extension Host and Webview UI bundles with the single `fullstack` mode (`Fullstack Architect`). Auto-detection identified the new minified variables (`SH` and `une`), array concatenation remained valid, and both bundles passed `node --check`.
- **Operating protocol ([`ZOO_CODE_PATCH_PROTOCOL.md`](docs/ZOO_CODE_PATCH_PROTOCOL.md)):** Added a Zoo Code 3.92.0 compatibility record. A follow-up `--check` confirmed idempotence and zero remaining built-in or retired project mode definitions.

### ✅ Verification

- The initial dry run found five built-in modes in both bundles; after patching, both reported `Already patched` with `residual retired mode definitions = NONE`. A full VS Code restart is required to reload the Extension Host and Webview.
- No application runtime code, Zone A/B/C contracts, payload serialization, rehydration, DOM, server schema, or UI/CSS assets changed. Cache-busting remains dynamic through [`version.js`](src/utils/version.js) and the `__APP_VERSION_QUERY__`/`?_cb=` tokens.

## SubFaber v3.25.2 (2026-10-27) — OpenSubtitles Episode Discovery, V3 Metadata & Ranking Parity

### 🔧 Fixed — OpenSubtitles Source Activation and Episode Search

- **Quick Setup ([`quick-setup.js`](public/js/quick-setup.js)):** OpenSubtitles providers displayed as auto-enabled are now actually submitted as `enabled: true`; both the no-login V3 route and Auth preserve their respective credential choices. The safe-update wizard no longer disables selected providers.
- **OpenSubtitles Auth ([`opensubtitles.js`](src/services/opensubtitles.js)):** Series episode searches now use `parent_imdb_id` with `season_number`, `episode_number`, and `type=episode`, while films retain `imdb_id`. Pagination extends to three pages within the shared time budget; failure on a subsequent page preserves results already obtained.

### ✨ Added — V3 Metadata and Provider Diagnostics

- **OpenSubtitles V3 ([`opensubtitles-v3.js`](src/services/opensubtitles-v3.js)):** Filename/release name, format, `season`, `episode`, and source metadata are preserved for ranking. Structured metadata rejects stale episode/season values, and season-pack detection supports dot/underscore separators. Provider soft failures carry non-enumerable error metadata without changing the result-array contract.
- **Orchestration ([`subtitles.js`](src/handlers/subtitles.js)):** Filename, metadata, and quality ranking now occurs before deduplication so the best variant survives. Per-provider diagnostics distinguish `success`, `error`, `timeout`, and `circuit_open`; error/timeout results are marked partial and are not cached as complete responses.

### 🧪 Verification — Baseline Increased from 489 to 501

- Two new regression suites lock the Quick Setup and V3 contracts; the Auth and handler suites now cover `parent_imdb_id`, pagination, ranking before deduplication, soft-failure diagnostics, and partial caching. Both new suites were registered in [`package.json`](package.json).
- Playwright verified the complete Quick Setup flow through saving, rehydration after reload, and a session payload containing `enabled=true` and `implementationType=v3`. Live V3 data for Silo S01E01/S01E02 confirmed 77/78 total results and 4 English results per episode; a local Node DNS error was reported as `error`, not `success:0`.
- `npm test`: **501 total / 500 PASS / 0 FAIL / 1 SKIP**. Prettier passed; ESLint reported 0 errors; `git diff --check` passed. No Trinity schema, model sampling, or related parameters changed.

## SubFaber v3.25.1 (2026-10-26) — The Finale Prompt Trinity Universal Edition

### 🌐 Changed — Universal Contracts Across Languages and LLM Classes

- **Agent Preflight ([`core.js`](src/services/prompts/trinity/preflight/core.js)):** The `direct_address` example now uses “a source line” and is free of English-language bias, consistent with support for hundreds of source/target language pairs.
- **Agent Translation ([`core.js`](src/services/prompts/trinity/translation/core.js)):** Subtitle Economy & Flow now permits compression to fit on-screen reading time without losing meaning or emotional impact. ANTI-MERGE permits clause reordering only across adjacent slots of a continuing sentence when required by target-language word order, including SVO ↔ SOV, while preserving IDs, order, and content in every slot.
- **Agent Inspector ([`core.js`](src/services/prompts/trinity/inspector/core.js)):** A Translation-aligned exception excludes valid continuing-sentence clause reordering from SHIFT/DROP findings. REGISTER now audits only `canonical_address` and `direct_address` values actually present in the Preflight schema, without referencing pronoun pairs that Preflight does not lock.

### ✨ Added — Few-Shot Examples Consistent with the Output Contract

- Both [`generic.js`](src/services/prompts/languagePacks/generic.js) and [`malay.js`](src/services/prompts/languagePacks/malay.js) now wrap every `Correct:` example in `<answer>...</answer>`.
- Generic few-shot examples use `{translation of ...}` for meta-placeholders, while square brackets `[...]` remain reserved for SDH sound effects; the nested-placeholder visual conflict was removed.
- Four new tests in [`trinity-prompt-matrix-regression.test.js`](src/services/trinity-prompt-matrix-regression.test.js) lock source-language neutrality, the reading-speed guardrail, SVO ↔ SOV reordering, `<answer>` structure, and SDH placeholder separation. Inspector assertions in [`agent-inspector-regression.test.js`](src/services/agent-inspector-regression.test.js) were aligned with the new REGISTER contract and split-sentence exception.

### ✅ Integration & Compatibility

- All nine cells of the three-agent × three-door matrix remain intact; top-level Gemini `systemInstruction`, system/user separation, JSON schemas, parsers, and Translation prefill are unchanged. No UI, serialization, rehydration, or storage schema changes were made.
- Targeted testing across five prompt suites: **201 total / 201 PASS / 0 FAIL / 0 SKIP**.

## SubFaber v3.25.0 (2026-10-26) — Per-Agent Gemini Native Key Pools + Canonical Rehydration

### ✨ Added — Shared Key Pools for Official and Custom Gemini Native

- **Modular state utility ([`trinity-key-state.js`](public/js/trinity-key-state.js)):** A single network-free UMD utility for browsers and Node normalizes `{apiKey, apiKeys, keyRotationEnabled, keyRotationMode}` pools. The primary key is always index 0, deduplication is stable, legacy additional-only arrays are accepted, and rotation modes are restricted to `per-batch`/`per-request`.
- **Per-agent pools ([`trinity-agents.js`](public/js/trinity-agents.js)):** Agent Translation, Agent Preflight, and Agent Inspector now store primary and additional keys in their own slots. The global Translation alias remains for backward compatibility with legacy configurations and the existing engine.
- **Backend door resolver ([`geminiKeyResolver.js`](src/services/geminiKeyResolver.js)):** Pools activate only for official Gemini Native or Custom/Proxy with an effective Gemini Native door. Custom OpenAI/Anthropic cannot accidentally use Gemini rotation even when model or key hints conflict.
- **Translation/Preflight/Inspector runtime:** Translation enables rotation based on the actual `GeminiService` instance rather than the provider name; Preflight and Inspector have separate pools and phase counters. Custom base URLs are also forwarded to Gemini Channel without changing the Tri-Door payload structure.

### 🔧 Fixed — Roundtrips, Smart Visibility, and Credential Security

- Rehydration no longer reinserts the primary key into Additional API Keys; pools survive Basic↔Pro transitions and door changes.
- Format/Door changes and Base URL auto-detection now refresh rotation Smart Visibility. The row is hidden for non-Gemini doors without deleting key drafts (HIDE ≠ LOCK).
- Trinity pools are encrypted before storage, decrypted when read, and sanitized for logs through [`encryption.js`](src/utils/encryption.js) and [`security.js`](src/utils/security.js).
- [`config.js`](src/utils/config.js) normalization restores the primary key as index 0 and avoids cross-agent deduplication.

### ✅ Live Playwright Verification

- Official Gemini: validation succeeded and returned 46 models; both primary and additional keys were valid.
- Custom Gemini Native/Crazy Router: validation succeeded and returned 8 models; `gemini-2.5-flash` was selected.
- A two-key pool survived Basic→Pro→Basic and rehydration without duplicating the primary key. Rotation hid on OpenAI and reappeared on Gemini Native without losing the pool.
- Visual critique passed without CSS changes; no new application errors occurred. No secret values were recorded.

### 🧪 Tests — Baseline Increased from 475 to 484

- Nine new regression tests in [`gemini-key-pool-regression.test.js`](src/services/gemini-key-pool-regression.test.js) cover the pure utility, door resolver, normalization, encryption/redaction, custom Translation instances, and Preflight/Inspector pool turns.
- `npm test`: **484 total / 483 PASS / 0 FAIL / 1 SKIP**. Prettier passed; ESLint reported 0 errors; `git diff --check` passed.

## SubFaber v3.24.1 (2026-10-26) — Zoo Code Patch Script Updated for Single `fullstack` Mode

### 🔧 Fixed — Zoo Code Maintenance Aligned with the Single-Mode Architecture

- **Patch script ([`scripts/patch-zoo-code.js`](scripts/patch-zoo-code.js)):** Host and webview bundle definitions now lock the single `fullstack` mode (`Fullstack Architect`). The patcher accepts both original bundles and legacy two-mode patches, auto-detects minified variables, and identifies residual built-in or retired project mode definitions after patching.
- **Operating protocol ([`docs/ZOO_CODE_PATCH_PROTOCOL.md`](docs/ZOO_CODE_PATCH_PROTOCOL.md)):** Documentation now aligns with `[CLOSED SINGLE-MODE UNIVERSE & ANTI-MODE-JUMPING LOCK]`, the two-mode bundle migration path, integrity verification, and the Fullstack Architect dropdown check after a full VS Code restart.

### ✅ Verification

- Direct inspection of Zoo Code 3.90.0 in both Extension Host and Webview UI bundles confirmed valid syntax, single-mode status, and zero retired mode definitions. No application runtime code, payloads, DOM, or server schema changed.

## SubFaber v3.24.0 (2026-10-26) — Transition to Single `fullstack` Mode (Fullstack Architect) — End of the Two-Mode Era

### 🏗️ Changed — Backend + Frontend Unified into One Fully Autonomous Mode

- **Mode consolidation ([`.roomodes`](.roomodes)):** The `backend` and `frontend` modes were fully merged into the single `fullstack` mode (`Fullstack Architect`)—one autonomous execution persona owning the complete end-to-end cycle: server contract analysis in `src/` and `index.js`, UI/UX implementation in `public/` and client markup in `src/utils/*PageGenerator.js`, live Playwright MCP verification, `npm test`, and the 8-Step Release Pipeline. PyYAML validation: `customModes`=1, `slug=fullstack`, `groups=[read,edit,command,mcp]`, `source=project`, with CRLF preserved.
- **All invariants inherited:** No critical invariant from either domain was reduced—Backend: top-level Gemini `systemInstruction`, Preservation & Purge (`topK` forbidden since v1.6.0), HYBRID Guard v3.19.1+, monotonic test baseline with 0 FAIL/max 1 SKIP, and exclusive 8-Step Release Pipeline authority; Frontend: 4-state DOM morphing with HIDE ≠ LOCK, backend-aligned `thinkingBudget` clamping, rehydration without the `prevValue` trap, strict DOM null-checks, 100% Vanilla JS and Native CSS, the Playwright Visual Critique Loop, and the Real-User Verification Doctrine against blind coding.
- **[`.roo/rules/00-subfaber-core-protocol.md`](.roo/rules/00-subfaber-core-protocol.md):** `[CLOSED TWO-MODE UNIVERSE]` became `[CLOSED SINGLE-MODE UNIVERSE & ANTI-MODE-JUMPING LOCK]` (model-agnostic); `[MULTI-AGENT ORCHESTRATION PROTOCOL]` became `[UNIFIED-STACK EXECUTION PROTOCOL — SINGLE AUTONOMOUS AGENT]`; `[SEAMLESS GEARBOX PROTOCOL]` was completely removed; the Zone A/B/C matrix remains as the **Coupled-Contract Self-Checklist**; pipeline Step 0 became **Integration Self-Audit**; and `.roomodes` validation now requires `customModes`=1.
- **Obsolete clauses removed:** All `switch_mode` instructions between `backend` ↔ `frontend`, verbatim handover protocols, the Bilateral Two-Man Integration Gate, Dual-Head Consultation, Seamless Shift Execution Loop, and cross-domain prohibitions such as “Frontend must not commit” and “Backend must not touch HTML” were abolished with the two-persona bureaucracy.

### 📝 Summary

- No runtime code changed in `src/`, `public/`, or `index.js`; changes were limited to agent governance files. The expected test baseline remained 475 total / 474 PASS / 0 FAIL / 1 SKIP.

## SubFaber v3.23.0 (2026-10-26) — Phase 3 Canonical Contract Consolidation: getModelFamily Reroute + Gemini 4 and Canonical Defaults

### 🔧 Fixed — Final Two Dual-Head Audit Items Resolved (A2, B3)

- **A2 — Legacy `getModelFamily()` mirror ([config.js](public/config.js)):** `isSamplingStrictGemini3()` now includes Google's reroute whitelist—`gemini-3.5-flash` and `gemini-3.7-flash` are accepted as legacy names but rerouted by the server to 3.6/3.8 with stripping behavior, so they map to `3.x-strict`. `getModelFamily()` adds a future-proof `/^gemini-[4-9]/` branch mapping to `3.x-strict`, preventing newer models from falling into `unknown` and sending full sampling that their APIs would reject. This exactly mirrors [`src/services/gemini.js`](src/services/gemini.js).
- **B3 — Canonical `PROVIDER_PARAMETER_DEFAULTS` ([config.js](public/config.js)):** `temperature` is standardized to `0.2` across OpenAI, Anthropic, xAI, DeepSeek, Mistral, Cloudflare Workers, and OpenRouter (DeepL and Google Translate remain `0`); `deepseek.maxOutputTokens` is now `8192` instead of 32768. Fallback and reset behavior now matches the engine exactly.

### ✨ Added — Testable Parity API

- `window.SubFaberGeminiModelUi` exposes read-only accessors for `getModelFamily`, `getGeminiCapabilities`, `clampGeminiThinkingBudget`, and `getDefaultProviderParameters`, allowing backend↔frontend parity to be verified directly through Playwright or regression tests without duplicating logic.

### ✅ Playwright Verification (Gear 2)

- A2: Tested 11 models—`3.5-flash`/`3.7-flash`/`3.6-flash`/`3.5-flash-lite`/`4-argon`/`4.2-pro`/`5-flash` mapped to `3.x-strict`; `3.1-pro-preview` to `3.x-legacy`; `2.5-pro` to `2.5`; and an unknown model to `unknown`. All matched the backend.
- B3: Verified 10 defaults (8 LLMs at `0.2`, DeepL/Google Translate at `0`, DeepSeek max `8192`, Cloudflare Workers topP `0.9`, and custom max `65536`) plus clone isolation so mutations do not leak between calls.
- Reset and defaults showed no regressions; the Clear Browser Data modal was cancelled and no data was deleted. The console reported 0 errors.

### 🧪 Tests

- `npm test`: **475 total / 474 PASS / 0 FAIL / 1 SKIP**, preserving the monotonic baseline. Prettier passed; ESLint reported 0 errors and 226 pre-existing warnings.

## SubFaber v3.22.0 (2026-10-26) — Phase 2 Semantic Accuracy & Toolbox Alignment: Hybrid Guard Messaging, Parameter Rehydration, Gemini 2.5 Pro Budgets & Reasoning Dialects

### 🔧 Fixed — Four Moderate Dual-Head Audit Items Resolved (A1, B1, B2, C4)

- **A1 — Accurate Hybrid Guard UI messaging ([trinity-agents.js](public/js/trinity-agents.js)):** `MP_NOTE_TEXT` and `MP_UIHINT_TEXT` now distinguish two behaviors: Temperature/Top-P are **SENT** (silently ignored by Google on 3.6+, “ignored if set”), while Frequency/Presence Penalty are **BLOCKED** by the engine to prevent HTTP 400. The new `penalties-blocked-3x-strict` `uiHint` key is attached to penalty descriptors in the `3.x-strict` profile so the warning appears on every field.
- **B1 — Parameter rehydration and complete enums ([config.js](public/config.js)):** Frontend `mergeProviderParameters()` now preserves `frequencyPenalty` and `presencePenalty` (clamped to -2..2), mirroring the backend; previously these values were silently discarded during rehydration. `sanitizeReasoningEffort()` accepts the backend's complete enum: `['none','minimal','disabled','low','medium','high','xhigh','max']`.
- **B2 — Gemini 2.5 Pro minimum thinking budget ([trinity-agents.js](public/js/trinity-agents.js) + [config.js](public/config.js)):** `mpClampGemini25ProBudget()` and `clampGeminiThinkingBudget()` raise custom budgets greater than 0 but below 128 to 128, mirroring the engine's `buildGenerationConfig()`; `-1` (dynamic) and `0` (off) remain valid.
- **C4 — Capability-driven Toolbox architecture ([fileUploadPageGenerator.js](src/utils/fileUploadPageGenerator.js)):** `getProviderCapabilities()` exposes reasoning controls for DeepSeek, Custom, GLM, Kimi, Moonshot, OpenRouter, Groq, Together, Cerebras, SambaNova, Perplexity, Qwen, xAI, and Mistral instead of OpenAI alone. New `getReasoningEffortOptions()` and `refreshReasoningEffortOptions()` functions build dropdowns for the active provider dialect (DeepSeek `disabled/low/high/max`; always-on GLM-5.3 and Kimi-K3 `low/high/max`; GLM-5.2 adds `disabled`; GLM-5.1 `disabled/low`; modern OpenAI retains the official `none/low/medium/high/xhigh` enum). `updateThinkingControls()` now distinguishes Gemini 2.5's integer `thinkingBudget` (minimum 128 for Pro) from Gemini 3.x's `thinkingLevel` enum. Static dropdowns gained `max`/`disabled` options and hint nodes; helper i18n text was updated in [`locales/en.json`](locales/en.json).

### ✅ Playwright Verification (Gear 2, Synthetic Keys with Zero Secrets)

- A1: The note and all four per-field hints were correct for `gemini-3.8-flash`.
- B1: The payload `{reasoningEffort:'max', frequencyPenalty:0.7, presencePenalty:-0.3}` survived; the DeepSeek dropdown omitted `medium`.
- B2: Input `10` produced DOM value `128` and payload `thinkingBudget:128`; `0` remained valid.
- C4: Seven dialect combinations passed; `deepl/gemini=false` capabilities were correct; visual critique passed.

### 🧪 Tests

- `npm test`: **475 total / 474 PASS / 0 FAIL / 1 SKIP**, preserving the 475-test baseline. One flaky `provider-retry-backoff` timing failure passed 8/8 isolated runs and the full rerun. Prettier passed; ESLint reported 0 errors and 226 pre-existing warnings.

## SubFaber v3.21.0 (2026-10-26) — Phase 1 Critical Tri-Door Repairs: Custom Anthropic Door Sovereignty, Functional Pro Parameters & Separate Preflight/Inspector Transports

### 🔧 Fixed — Three Critical Dual-Head Audit Items Resolved

- **C1 — Custom Anthropic door sovereignty:** `providers.custom.door='anthropic-messages'` is now honored end to end. Previously the door was forced to `openai-compatible` at three points: frontend serialization ([`collectConfigPatch()`](public/js/trinity-agents.js)), the backend bridge ([`syncTrinityTranslationToProvider()`](src/utils/config.js)), and door normalization. All three now preserve the selected door, falling back to `openai-compatible` only for unknown values. The provider factory ([`translationProviderFactory.js`](src/services/translationProviderFactory.js)) constructs `AnthropicProvider` for this door with full parity to the v3.9.50 `gemini-native` branch, and [`AnthropicProvider`](src/services/providers/anthropic.js) accepts a per-instance `baseUrl` that is SSRF-sanitized and defaults to the official endpoint.
- **C2 — Preflight/Inspector parameters restored:** `preflightParams` and `inspectorParams` from Phase 3 v3.9.46, removed by the 2026-10-25 absolute unification, are now forwarded as **standard semantic inputs** through new `_enterPhase()`/`_exitPhase()` methods in [`agentInspector.js`](src/services/agentInspector.js). Values are injected only during the active phase, fully snapshotted/restored afterward, and never invented—only user-defined fields are sent. [`geminiChannel`](src/services/channels/geminiChannel.js) and [`anthropicChannel`](src/services/channels/anthropicChannel.js) accept phase semantic parameters, and `_getChannelProvider()` forwards them to the transport.
- **C3 — Separate Preflight and Inspector transports:** Preflight and Inspector UI cards can now carry separate credentials (`preflightApiKey`, `preflightBaseUrl`, and `preflightFormat` in [`config.js`](src/utils/config.js), forwarded through [`subtitles.js`](src/handlers/subtitles.js) to the constructor). `_enterPhase('preflight')` switches credentials and rebuilds the channel transport when they differ; frontend `collectConfigPatch()` carries `preflight*` and `inspector*` independently without mixing them. Empty values inherit the primary credentials for full backward compatibility.

### 🧪 Tests — Baseline Increased from 471 to 475

- Four new `FASA1-C1a..d` tests cover the door bridge, normalization, end-to-end AnthropicProvider construction, and per-instance baseUrl. `[F5]` was upgraded to verify parameters are honored within a phase, never injected outside it, and state is restored after `_exitPhase()`.
- `npm test`: **475 total / 474 PASS / 0 FAIL / 1 SKIP** (live Redis). Prettier passed; ESLint reported 0 errors and pre-existing warnings.

### ✅ Playwright Verification (Gear 2, Synthetic Keys with Zero Secrets)

- Live: `slotDoor='anthropic-messages'` and `providerDoor='anthropic-messages'`; before the fix both were `openai-compatible`.
- Live: Pro mode used Preflight `anthropic-messages` and Inspector `gemini-native` with `distinctKeys=true`, `distinctUrls=true`, and no credential mixing; the console reported 0 errors.

## SubFaber v3.20.0 (2026-10-26) — “Seamless Gearbox” Architecture: Automatic Backend ↔ Frontend Cross-Domain Synchronization

### 🏗️ Added — [SEAMLESS GEARBOX PROTOCOL] in [00-subfaber-core-protocol.md](.roo/rules/00-subfaber-core-protocol.md)

- **Coupled-Contract Matrix (automatic paired-domain radar):** Coupled Zone A (Models & Parameters: `src/utils/modelCapabilities.js`, `src/services/gemini.js`, `src/services/providers/*` ↔ `public/config.js`, `public/partials/main.html`), Zone B (Schemas & Normalization: `src/utils/config.js` ↔ `public/config.js`, `src/utils/*PageGenerator.js`), and Zone C (Trinity & Tri-Door: `src/services/channels/*`, `src/services/agentInspector.js`, `src/services/subfaberPreflight.js` ↔ Trinity/door/validation UI components in `public/`). Any change on one side automatically triggers an impact review of its counterpart, even without an explicit Owner request.
- **Dual-Head Consultation & Unified Planning:** Prohibited partial-domain plans; the active agent must inspect the counterpart domain's impact through reads or Git searches before finalizing a response, consult both domains during planning, and switch automatically during execution without Owner supervision.
- **Seamless Shift Execution Loop:** Standard flow (Backend → Frontend + Playwright MCP → Backend + Integration Audit + `npm test` + 8-Step Pipeline) and its reverse; `npm test`, `git commit`, and `git push` authority remained exclusive to Backend.

### 🔧 Changed — [.roomodes](.roomodes) Alignment (Following the 2026-10-08 PyYAML Discipline)

- **Backend Item 3 → HYBRID GUARD (v3.19.1+):** `temperature` and `topP` remain SEND-ALL for every Gemini 3.x family; `frequencyPenalty` and `presencePenalty` are suppressed specifically for `3.x-strict` to prevent HTTP 400; `topK` remains forbidden since v1.6.0; DeepSeek `disabled` maps to wire value `reasoning_effort: 'none'`.
- **Backend Item 5 → DELEGATION & SEAMLESS GEARBOX RULE:** Mandatory cross-domain impact checks of `public/config.js`, `public/partials/main.html`, and `src/utils/*PageGenerator.js` for every `src/` parameter, model, or schema change, followed by automatic `switch_mode: "frontend"` without additional Owner instruction.
- **Frontend Item 5 → MANDATORY VERIFICATION, SEAMLESS HANDOVER & ZERO-COMMIT ENFORCEMENT:** The seamless backend-sync clause requires checking backend contracts (`src/utils/config.js`, `src/utils/modelCapabilities.js`, and API endpoints) and automatically handing specifications back through `switch_mode: "backend"` after Playwright verification.

### 🧹 Housekeeping

- Removed the stray `nul)` artifact from the repository root, a remnant of an old Windows redirect, leaving no unknown files in the working tree.
- Final PyYAML validation: `customModes`=2 (`backend`, `frontend`), `groups=[read,edit,command,mcp]`, `source=project`, with no indentation damage and CRLF preserved.
- No runtime code in `src/`, `public/`, or `index.js` changed, so there was no coupled-zone impact; the test baseline remained unchanged.

## SubFaber v3.19.8 (2026-10-26) — Console-Quiet brParity: Clean Terminal, Complete Log Files

### 🔇 Changed — brParity Silenced in the Console; Logic and Log Files Untouched

- **Owner mandate:** Silence brParity notifications in terminal logs without removing the behavior. Continue running it normally, but keep terminal output focused on routine progress such as partial saves.
- **New `debugQuiet()` function ([logger.js](src/utils/logger.js)):** Identical to `debug()` for level checks, sampling, and `writeFileLog`, but **skips console display**—messages are written only to the log file.
- **Three brParity log sites switched from `log.debug` to `log.debugQuiet` ([translationEngine.js](src/services/translationEngine.js)):** The `auto-repair disisip` and `repair gagal cari titik split selamat` variants per entry, plus the `AI menambah N line break (benign)` summary per batch. **Reconciliation, repair, counter, and flush logic is 100% unchanged**—brParity continues running fully in the background.
- **Preserved contract:** `app.log` remains 100% complete as forensic ground truth, with every brParity event still searchable; brParity WARN/ERROR paths still appear in the console when they occur; only DEBUG paths moved to file-only output.
- **Terminal result:** Translation logs now show only the main flow—Preflight → `Partial SAVED` per checkpoint → `AgentInspector inspection: PASSED` per batch → `Progress: X%` → completed → cleanup.

## SubFaber v3.19.7 (2026-10-25) — Hotfix: Signature Gate for Partial Saves

### 🔧 Fixed — Fingerprint Deduplication Was Insufficient; Progress Signatures Now Provide the Final Gate

- **Fourth-run evidence ([subtitles.js](src/handlers/subtitles.js)):** Although v3.19.6 dedup-at-enqueue was live in the container, verified by finding `partialSavesInFlight` in `/app`, logs still recorded **7 writes** of `Partial SAVED: batch 14/14, 696/696` within approximately 20 ms. Partial SRT content **changed between callbacks** through auto-chunk rebuilding while the entry count remained constant, producing different SHA1 payload fingerprints that content deduplication could not catch.
- **Progress-signature gate:** `persistPartial()` is now gated by the `batch:completedEntries` progress signature before expensive work. Callbacks with the same entry count skip immediately regardless of content variation; `lastPartialSaveSignature` is locked only after a **successful** save so retries remain possible after failure; and the `partialSignaturesInFlight` set protects the in-flight window. An intentional side effect is that a post-Inspector batch snapshot such as `50/696` also skips when the final stream already saved the same count, which contains no new information for the user.
- **Expected fifth-run behavior:** Exactly one `Partial SAVED` line per unique entry count and no repeated `696/696` writes.

## SubFaber v3.19.6 (2026-10-25) — Hygiene: Dedup-at-Enqueue for Partial Saves

### 🔧 Fixed — Partial-Save I/O Waste Found in the Third Owner Run (deepseek-v4.1-flash, “Off (No Thinking)”)

- **Third-run positive verification:** The `reasoning_effort: "none"` wire value from v3.19.5 was **accepted by the Rootsys gateway without rejection**—14/14 batches and 696 entries in approximately 4.5 minutes. FIX-1 from v3.19.4 was also **fully restored**: ground-truth logs prove all 10 writes of `Partial SAVED: batch 14/14, 696/696` occurred at 22:54:57.755–773, before completion at 22:55:00.034 and cleanup at 22:55:00.048. The `[repeated 10 times]` line at 22:55:02 was only a logger summary flush after its 5-second quiet window, not an orphan write. The batch-snapshot `Partial SAVED` after Inspector PASSED was also confirmed **by design**: Inspector runs inside `translateBatch()`, followed by the batch-completion callback.
- **Root cause of I/O waste ([subtitles.js](src/handlers/subtitles.js)):** The `lastPartialSavedFingerprint` deduplicator updated asynchronously only after the first save completed. Ten fast streaming callbacks for the final batch arrived within roughly 20 ms and passed deduplication before the first fingerprint was recorded, producing 10 identical consecutive Redis writes. Batch-level snapshots duplicated the final streaming save through the same mechanism.
- **Dedup-at-enqueue fix:** A `partialSavesInFlight` set in callback scope lets `persistPartial()` check and register the fingerprint immediately at enqueue. Concurrent callbacks with the same payload skip without waiting for the first asynchronous save. The slot clears after completion regardless of success or failure so a later payload with the same fingerprint can retry. `lastPartialSavedFingerprint` remains the post-save, cross-time deduplicator.
- **Expected post-deployment behavior:** Each checkpoint is written once, with no repeated `Partial SAVED` at the same count; the Inspector-to-batch-snapshot sequence remains unchanged by design.

## SubFaber v3.19.5 (2026-10-25) — Protocol Polish: DeepSeek `reasoning_effort: "none"` Wire Value + Official Tri-Door Ground Truth

### 🔧 Fixed — Official DeepSeek Enum Mapping (OpenAI-Compatible)

- **`reasoning_effort` wire value `"none"` ([openaiCompatible.js](src/services/providers/openaiCompatible.js)):** The DeepSeek branch of `applySmartModelPayload()` now sends both switches when thinking is disabled—`thinking: { type: "disabled" }` and `reasoning_effort: "none"`—matching the official enum at api-docs.deepseek.com as captured live on 2026-10-25: “`none` disables thinking mode; the default effort is `high`.” Previously only `thinking` was sent, without the effort field; the current schema no longer lists `disabled` as a `reasoning_effort` value. Active branches (`low`/`high`/`max`) pass through unchanged; other families including GLM, Kimi, Hunyuan, and o-series are untouched.
- **New S11 contract test ([user-sovereignty-params-regression.test.js](src/utils/user-sovereignty-params-regression.test.js)):** Locks three invariants—input `disabled` produces `thinking:{type:"disabled"}` and `reasoning_effort:"none"`; input `none` produces the same result; and active effort `max` retains `thinking:{type:"enabled"}` and `reasoning_effort:"max"`. The monotonic baseline increased from 470 to 471 tests.

### 📚 Added — Official Tri-Door Ground-Truth Documentation (Firecrawl MCP, `maxAge:0`)

- **`plans/ground-truth/anthropic-messages-official-api-ground-truth.md`:** API version 2026-10-21 officially confirms **`thinking:{type:"adaptive"}`** as a first-class `ThinkingConfigParam` union variant, required on Claude 4.7+, with `budget_tokens` deprecated on 4.6 and HTTP 400 limited to 4.5 and earlier. The frozen contract at `agentInspector.js:663` was verified fully compliant and required no fix. Full `budget_tokens` rules (≥1024 and < `max_tokens`) and `output_config.effort` values (`low`/`medium`/`high`/`xhigh`/`max`) are recorded.
- **`plans/ground-truth/openai-compatible-official-api-ground-truth.md`:** The 2026-10-25 DeepSeek schema documents `reasoning_effort` values `none`/`low`/`high`/`max`; deprecated `frequency_penalty` and `presence_penalty` are accepted without effect, so SEND-ALL is safe; `top_p` is model-dependent (0.95–1.0 for Flash in thinking mode). Canonical OpenAI details include the `developer` role, deprecated `system_fingerprint`, chat-completion CRUD, and streaming `include_obfuscation`.
- **`plans/ground-truth/gemini-native-official-api-ground-truth.md`:** The v1beta reference updated 2026-10-22 states that `temperature`, `topP`, and `topK` sampling is **“silently ignored” on 3.6+**, not rejected with HTTP 400, so SEND-ALL is safe. It also documents `continuationToken` in requests and Candidates with `finishReason: CONTINUATION` and cumulative output; `responseSchema` deprecated in favor of `responseFormat`; per-model `thinkingLevel` tables; and Gemini 4 Argon GA with a 64K synchronous cap and 1M long decode requiring `background:true`.
- **Complete Tri-Door compliance audits** in each file confirm all three Trinity doors comply with current official specifications: the v3.19.1 penalty Hybrid Guard matches Enterprise documentation, Google itself supports the `topK` prohibition, and the schema confirms the top-level `systemInstruction` invariant.

## SubFaber v3.19.4 (2026-10-25) — Hotfix: Hoisted partialSaveChain/partialDeliveryDone to Function Scope

### 🔧 Fixed — FIX-1 Scope Bug from v3.19.3 Found in the Second Owner Run

- **Root cause ([subtitles.js](src/handlers/subtitles.js)):** The `partialSaveChain` and `partialDeliveryDone` declarations from v3.19.3 FIX-1 were trapped inside the `if (agentInspector enabled)` block at indentation 12, which ended before the outer `finalCacheVerified` cleanup block at indentation 8. The second Owner run logged `Partial save chain drain error: partialSaveChain is not defined`; assigning `partialDeliveryDone = true` created an implicit global, the `persistPartial()` gate never activated, and `Partial SAVED` continued after completion with 10 repetitions.
- **Fix:** Both declarations were hoisted to function scope at indentation 8 before `if (translatedContent === undefined)`. Cleanup now accesses the same variables captured by the `persistPartial()` closure, eliminating implicit globals and ReferenceError.
- **Second-run positive verification of v3.19.3 FIX-2 and FIX-3A:** The `kimi-k3 temperature/topP` WARN noise disappeared completely; benign brParity now produces one line per batch (`batch 1/14: AI menambah 940 line break (benign, dikekalkan)` instead of approximately 940 lines); and repair variants remain per entry under the Option A contract.

## SubFaber v3.19.3 (2026-10-25) — Hygiene Release: Partial-Cache Race, False-Positive uiHint WARN & Per-Batch brParity Aggregation

### 🔧 Fixed — Three Hygiene Issues Found Through Forensic Analysis of `subdl_3543003_8465067_seasonpack_s1e15` (696 Entries, 14 Batches)

- **FIX-1 — Partial-cache orphan-write race ([subtitles.js](src/handlers/subtitles.js)):** The final progress callback (696/696) enqueued an asynchronous partial save into `partialSaveChain` without a gate while the main path had already called `adapter.delete(PARTIAL)`. The write landed after deletion, leaving an orphan Redis entry with a one-hour TTL and a misleading `Partial SAVED` log after “completed.” The fix sets `partialDeliveryDone` before deletion, rejects new `persistPartial()` enqueues, and drains the in-flight chain with `await partialSaveChain` before deletion so the final write completes first—no orphans and no loss of the final partial.
- **FIX-2 — False-positive uiHint WARN ([modelCapabilities.js](src/utils/modelCapabilities.js)):** `sanitizeAgentParams()` emitted `log.warn` for every uiHint-related parameter even when the user's value exactly matched the ground-truth default (`0.95` versus `0.95`, or `1` versus `1.0`), producing two noisy warnings per Kimi-K3 Preflight request. The fix compares `Number(raw[name]) === Number(descriptor.default)` and warns only when the value deviates from the default, restoring the original K2 Total Unlock intent.
- **FIX-3A — Per-batch benign brParity aggregation ([translationEngine.js](src/services/translationEngine.js)), Owner Option A:** The `AI menambah line break (0 -> 1)` variant is benign because output is unchanged, but it occurred roughly 1,000–2,000 times per large file, generating about 14,000 log lines. It is now counted in `_brParityAddedCount` and flushed as one summary line per batch through `_flushBrParitySummary()`. Output-changing variants (`auto-repair disisip` and `repair gagal`) remain per entry for entry-level forensics. Both console and file logs are cleaned by addressing volume at the source rather than collapsing logger symptoms.
- **Clarified, not a bug:** `deepseek-v4.1-flash rejects reasoningEffort=disabled (enum); dropped` was confirmed as intended behavior—the DeepSeek Flash profile deliberately excludes `disabled` based on vendor ground truth because reasoning is always on. No drift from the v3.18.2 mandate occurred.

### 🔒 Preserved Invariants

- No payload, door, or provider contracts changed; logger v2 and its v3.19.2 windowed counters remain unchanged; log files remain forensic ground truth for every data-changing variant; and the monotonic test baseline remains 470 total / 469 PASS / 0 FAIL / 1 SKIP.

## SubFaber v3.19.2 (2026-10-25) — Hotfix: brParity Log Collapse v2 with Per-Key Windowed Counters

### 🔧 Fixed — brParity Terminal Log Flood Following v3.18.1 Commit `31561867`

- **Actual root cause ([logger.js](src/utils/logger.js)):** The v1 repeat-collapse mechanism from commit `31561867` (v3.18.1) covered only **consecutively identical** DEBUG messages through the single-slot `debugRepeatState`. Real translation traffic rapidly interleaves three brParity variants (`AI menambah line break`, `auto-repair disisip`, and `repair gagal cari titik split selamat`), breaking the pattern on every line and flushing the previous key with `count=1` before it can accumulate. The console remained flooded even though the mechanism worked as written.
- **v2 per-key windowed counters:** `collapseDebugRepeat()` was rewritten from single-slot consecutive deduplication into a `Map` of key → `{count, timer}`. Each unique message accumulates its own count, and the `… [repeated N times]` summary is emitted only after a 5-second quiet window (`DEBUG_REPEAT_WINDOW_MS`). Interleaved patterns now collapse correctly, while the first line of every key still prints immediately for full backward compatibility.
- **Shutdown flushing:** `shutdownLogger()` now calls `flushAllDebugRepeatSummaries()` so all pending summaries are emitted before process exit and no counts are lost during graceful shutdown.
- **No engine changes:** [`translationEngine.js`](src/services/translationEngine.js) was untouched; this is solely a console-presentation change. File logs through `writeFileLog` remain 100% complete as forensic ground truth, and WARN/ERROR output remains 100% complete under the logger-protection doctrine.
- **Live verification:** Simulated real traffic with three interleaved variants repeated three times plus 50 repetitions produced only the first line for each variant and two summaries (`repeated 3 times` and `repeated 53 times`). `logger-sampling-regression.test.js` passed 3 tests with 0 failures and 0 skips.

## SubFaber v3.19.1 (2026-10-25) — Gemini 3.6+ Penalty Parameter Hybrid Guard

### 🔧 Fixed — Gemini Native Sampling & Penalty Doctrine (Google Ground Truth, 2026-10-22)

- **Hybrid Guard for penalty parameters ([gemini.js](src/services/gemini.js)):** Official Google ground truth (docs.cloud.google.com inference reference, updated 2026-10-22 and captured 2026-10-25) confirms that **Gemini 3.6 Flash and later** silently ignore sampling parameters (`temperature`, `topP`, and `topK`), while penalization parameters (`frequencyPenalty` and `presencePenalty`) return HTTP 400. `buildGenerationConfig()` now implements Owner-approved Option B, the Hybrid Guard: `temperature` and `topP` remain sent for every Gemini 3.x family under the 2026-10-16 SEND-ALL sampling doctrine, which is safe because they are silently ignored and preserves third-party proxy compatibility. `frequencyPenalty` and `presencePenalty` are suppressed only for `3.x-strict` families (3.6+, 3.5-flash-lite, the v3.9.46 3.5-flash and 3.7-flash reroutes, `-latest` aliases, and Gemini 4+) to prevent HTTP 400, with a debug warning when users explicitly set them.
- **Legacy 3.0/3.1 and 2.5/2.0/1.5/Gemma behavior is unchanged:** Penalties are sent when explicitly set.
- **Updated [GT-1] regression test ([gemini-auth-model-regression.test.js](src/services/gemini-auth-model-regression.test.js)):** The former assertion that penalties are sent for 3.8 was updated to the Hybrid Guard contract: sampling is sent, penalties are suppressed for `3.x-strict`, `topK` remains forbidden, and `disabled → low` mapping is preserved.

### 📚 Documentation

- **New ground truth:** [`plans/gemini-enterprise-agent-platform-ground-truth-2026.md`](plans/gemini-enterprise-agent-platform-ground-truth-2026.md) captures five Gemini Enterprise Agent Platform reference pages covering inference sample requests, function calling, grounding, code execution, and tuning. It includes the official `thinkingLevel` enum, long-decode `continuationToken`, requirements for guaranteed valid JSON (`responseSchema` with `responseMimeType: application/json`), the 128-function-declaration maximum, and code-execution limitations (30 seconds and no file I/O).
- **Decision report:** [`plans/sendall-vs-doc-rasmi-laporan-keputusan.md`](plans/sendall-vs-doc-rasmi-laporan-keputusan.md) provides a balanced comparison of SEND-ALL DOCTRINE and official documentation with three decision options. Option B, the Hybrid Guard, was approved and implemented in this release.

### 🔒 Preserved Invariants

- The `gemini-3.5-flash`/`gemini-3.7-flash` reroute whitelist from Owner Decision #1 in v3.9.46 is untouched.
- `topK` remains 100% forbidden for nucleus sampling since v1.6.0.
- `systemInstruction` remains top-level `{ parts: [{ text }] }` under the official REST v1beta contract.

## SubFaber v3.19.0 (2026-10-25) — Absolute API Request-Body Unification Across Trinity Doors & Agents

### 🔧 Refactoring — Channel-Centric Payload Unification

- **Route 2b PAYLOAD-GODTIER four-key path abolished ([openaiCompatible.js](src/services/providers/openaiCompatible.js)):** Removed the `universalPayload` field, the four-key `{model, messages, stream, temperature}` builder block, the `translateSubtitle()` streaming gate, and the `beastMaxTokens` dead store. Every Trinity agent—Agent Translation, Agent Preflight, and Agent Inspector—now uses the single standard `buildChatRequest()` path. Payload format is determined solely by the OpenAI-compatible door protocol (`model`, `messages`, `stream`, `max_tokens`/`max_completion_tokens`, `temperature`, `top_p`, penalties, `reasoning_effort`, `thinking`, and `response_format`), not by agent identity.
- **`meta.responseFormat` moved into the standard builder:** Strict `response_format` JSON-schema activation using the canonical `INSPECTOR_SCHEMA_CONTRACT` from Trinity prompt wrappers now occurs at the API layer in `buildChatRequest()`, working consistently for streaming and non-streaming paths across all agents instead of as an agent-specific override patch.
- **Legacy key leakage fixed:** `max_completion_tokens` and `max_tokens` no longer become stuck as `undefined` keys in compatible-provider payloads; conditional spreads now send them exclusively and only when appropriate.
- **AgentInspector cleaned up ([agentInspector.js](src/services/agentInspector.js)):** Removed the thin `buildChatRequest()` override and agent parameters (`preflightParams`, `inspectorParams`, `__activeAgentParams`, and the `runPreflightPass` toggle). Universal semantic inputs such as `temperature`, `maxOutputTokens`, and `reasoningEffort` now flow through standard provider parameters. OpenAI/Rootsys routes use `streamTranslateSubtitle()`, preserving the SSE invariant from the 300-second Caddy ceiling under Owner Approval #4 as a channel-owned transport choice.
- **Owner KIV remains frozen:** `thinking: {type:'adaptive'}` on the Anthropic Agent Inspector route was not modified while official Anthropic Thinking Steering documentation was under review.
- **`openaiChannel.buildSuperOptions()` updated ([openaiChannel.js](src/services/channels/openaiChannel.js)):** Removed `universalPayload` and `beastMaxTokens`; forwards standard semantic inputs including legacy `maxTokens` → `maxOutputTokens` mapping; and retains `enableJsonOutput: false` because the Inspector JSON schema arrives through canonical `meta.responseFormat`, not Agent Translation's `subtitle_entries` schema.
- **Reasoning controls remain locked:** `applySmartModelPayload()` is unchanged—DeepSeek, GLM-5.3, GLM-5.2, and Kimi-K3 accept only `reasoning_effort` values `low`, `high`, and `max`, with no `medium` injection.
- **Zero user-parameter creation preserved (TOTAL UNLOCK K1/K5):** Values not explicitly set by the user are still not sent, allowing server defaults to apply, now through the standard builder.
- **Five regression files updated:** `agent-inspector-regression.test.js` changed from god-tier to standard-contract assertions; `subfaber-fasah-regression.test.js`; `user-sovereignty-params-regression.test.js` S5/S6; `channels-triDoor-phaseC-regression.test.js`; and `trinity-params-regression.test.js` F3/F4/F5 replaced abolished agent-parameter contracts with standard semantic-input contracts.

## SubFaber v3.18.2 (2026-10-24) — Ground-Truth Reasoning Effort: GLM-5.3 / Kimi K3 / DeepSeek UI & Contract Surgery (Trinity Basic + Pro)

### ✨ New Features

- **Official reasoning-effort ground truth for GLM-5.3, Kimi K3/K3.1-pro and all DeepSeek models (Owner mandate, 2026-10-24):** the vendor APIs were scraped live from their official documentation (api-docs.deepseek.com/guides/thinking_mode, docs.z.ai/guides/capabilities/thinking, platform.kimi.ai use-thinking-models + use-reasoning-effort) and the UI capability matrix was rebuilt to match exactly — **GLM-5.3: `low/high/max` (default `max`, thinking always-on, `disabled` = HTTP error); Kimi K3 & kimi-k3.1-pro (profile shared verbatim): `low/high/max` (default `max`, top-level `reasoning_effort`, no `thinking` parameter); all DeepSeek models (shared setup): `off/low/high/max` (default `high`, fully disableable)**. The UI label "Off" maps to the wire value `disabled` — the backend contract shape is unchanged.
- **Coverage: every Trinity agent, both modes, both doors:** the surgery covers Agent Preflight, Agent Translation, Agent Inspector and the Secondary Fallback provider card in Basic Mode and Pro Mode, for official providers AND Custom/Proxy — one shared model-name-based resolver (`mpGlmProfile()` / `mpDeepseekProfile()` in [public/js/trinity-agents.js](public/js/trinity-agents.js)) feeds all slots so the official and Custom/Proxy doors are always in sync.

### 🔧 Fixed

- **Silent-drop contract break on the official door (Integration Review):** `resolveCapabilityProfile()` in [src/utils/modelCapabilities.js](src/utils/modelCapabilities.js) previously routed official provider IDs (deepseek/zhipu/moonshot/…) to the generic OpenAI-compatible profile whose enum lacked `disabled` — so a UI-selected "Off" for DeepSeek/GLM-5.2 official was dropped silently by `sanitizeAgentParams()`. The `default` branch now matches by model name: DeepSeek `['disabled','low','high','max']` default `high`; GLM-5.3 `['low','high','max']` default `max`; GLM-5.2 `['disabled','low','high','max']` default `max`; Kimi K3/K3.1-pro `['low','high','max']` default `max` — mirroring the frontend resolver exactly.
- **Vendor-default precedence over generic agent tuning:** `getAgentDefaultParams()` (both backend and frontend) now prefers the vendor-official default (`max`/`high`) for `reasoningEffort` on the targeted families only, so the generic agent suggestions (`medium`/`low`) can no longer mask the provider default; all other parameters and models keep the existing AGENT_TUNING_BASE hierarchy.
- **Legacy `disabled` recovery for GLM-5.3/K3:** saved configs holding the legacy `disabled` token for always-on families are restored to `low` for display (the token is no longer valid in those vendor enums and would trigger provider 400s).
- **Visual dedup of stacked Model Parameters notes (Playwright critique):** `mpRenderNotes()` no longer repeats per-field uiHint text as an upper notes block — three stacked duplicate messages were pushing the actual fields below the fold. Only notes with no per-field representation are kept.
- **DeepSeek label update in [public/config.js](public/config.js):** "Disabled (No Thinking)" → "Off (No Thinking)" (wire value unchanged).

### ✅ Verification

- Real-user doctrine, Rootsys live keys only (`SUBFABER_TEST_*`, Zero Secret Logging respected — no key values in logs, screenshots or ledger; zero official API calls since no official subscriptions): Rootsys validation succeeded (26 models). Fresh-state matrix **21/21 PASS** — Preflight × Translation × Inspector × (deepseek-v4-pro / deepseek-v4-flash / deepseek-v4.1-flash / glm-5.3 / glm-5.3-flash / kimi-k3 / kimi-k3.1-pro) with exact enums + defaults. Cross-family draft preservation PASS (DeepSeek→K3→DeepSeek keeps the user's explicit `low`). Secondary Fallback (`custom_secondary` + `deepseek-v4.1-flash`) renders Off/Low/High/Max default High. `collectConfigPatch()` payload: `params: null` without deviation; `{ reasoningEffort: 'max' }` with an explicit choice. Screenshots: `reasoning-kimi-clean.png`, `reasoning-deepseek-final.png`. `node --check` PASS on all touched files; targeted regression suites green; `npm test` full suite at the 470-test baseline with **0 FAIL**.

## SubFaber v3.18.1 (2026-10-24) — Console Debug Repeat-Collapse: Terminal Log Flood Recovery (brParity Per-Entry)

### 🔧 Fixed

- **Terminal log flood after v3.18.0 (Owner mandate, 2026-10-24: restore normal terminal logging without changing anything else):** the sharpened translation prompt causes the AI to convert/insert line breaks far more often than before, which triggered the per-entry `brParity` debug lines (~14,300 lines for a single 696-entry file: 12,184 "AI menambah line break" + 1,682 "auto-repair" + 461 "repair gagal") — drowning the terminal at `LOG_LEVEL=debug`. Root cause was never an engine defect: the v3.17.0 `reconcileBrParity()` safety net logs once per subtitle entry, and the flood was presentation-level, not behavioral.
- **Fix: DEBUG repeat-collapse at the console layer of [src/utils/logger.js](src/utils/logger.js) (zero engine changes):** consecutive identical DEBUG console lines are now held; when the pattern breaks (a different line arrives) or a 5-second quiet window closes, a single summary line `… [repeated N times]` is emitted. Guarantees: (1) the FIRST line of every pattern still prints immediately — no diagnostic detail lost; (2) WARN/ERROR/CRITICAL are 100% untouched (existing logger protection doctrine); (3) the FILE log (`app.log`) remains 100% complete — the file is the forensic ground truth, only the terminal presentation is collapsed; (4) the dedup key is the serialized message (timestamp-excluded), and the 5s window timer is `unref()`'d so it never holds the event loop during shutdown; (5) INFO/STARTUP console paths untouched. Verified behavior: 5 identical lines → 1 line + `[repeated 5 times]`; interleaved distinct lines print in full; the final run flushes on window close.

### ✅ Verification

- `node --test src/utils/logger-sampling-regression.test.js` = 3/3 PASS (logger contract suite untouched and green). Full suite: Prettier PASS, ESLint 0 error / 225 pre-existing warnings, `npm test` = **470 total / 469 PASS / 0 FAIL / 1 SKIP (live Redis)** — baseline monotonic (≥ 470), zero test files modified. Zero changes to translationEngine.js, prompts, or any engine logic.

## SubFaber v3.18.0 (2026-10-24) — Translation Prompt Quality Sharpening: Scene-Register Principles, ANTI-MERGE Continuity Guidance, Locked-Term Bridge & Malay Cross-Genre Honorifics

### ✨ New Features

- **Translation system prompt sharpened (Zero-Regression Surgical Upgrade, Owner mandate, 2026-10-24):** all edits confined to the forensically-mapped Free Zones of the Trinity Single Source of Truth [src/services/prompts/trinity/translation/core.js](src/services/prompts/trinity/translation/core.js) — every locked-zone string (parity labels, SFX clause, style contracts, Output Format) preserved verbatim, so all 470 regression tests pass untouched on the first run. (1) `<translation_principles>` upgraded: "Idiomatic & Register Fidelity" now prioritizes the character's true intent, emotional impact, and scene register (intimate, street slang, clinical, formal, high-stakes drama); "Subtitle Economy & Flow" mandates concise, punchy dialogue that reads effortlessly at a glance. (2) Rule 1 ANTI-MERGE gains grammatical-continuity guidance for cross-slot sentences: read adjacent slots for continuity, then distribute the translated parts proportionally inside their original slot IDs (in addition to the never-merge / never-empty contract). (3) Rule 2 ANTI-SHIFT extends the locked SFX clause with parenthesized cues — `(as are parenthesized cues like (sighs))`. (4) Rule 5 ANTI-UNTRANSLATED exempts Locked Terms and official translations specified in the read-only context. (5) `## Style` renamed to "Native Cinema Standard": the placebo "mentally draft, then reflect" ritual was replaced with a direct linguistic directive (active phrasing, zero textbook stiffness), and the paragraph now bridges compliance to Locked Terms and locked Character Addresses while separating pronoun choice (fit character relationships and scene register) from title restriction (titles only when present in the source — never injected onto bare names).
- **Malay pack few-shot EXAMPLE 2 upgraded to idiomatic cinematic Malaysian Malay:** [src/services/prompts/languagePacks/malay.js](src/services/prompts/languagePacks/malay.js) — "Stop pulling my leg.[br]I'm running late." → "Jangan main-mainkan akulah.[br]Aku dah lambat ni." and "Relax, don't lose your head." → "Bawa bertenang, jangan gelabah." — demonstrating register-faithful colloquial BM (aku-register, idiom, no Indonesianisms) while preserving `[br]`, `♪♪`, `[door slams]` → `[pintu terhempas]`, the 4-slot SHIFT structure, and the anti-Indonesianisms reminder on the example header. EXAMPLE 1 (MERGE) remains 100% verbatim (`Awak ikut kami,` / `kan?` / `Wrong (merged):`).
- **Cross-genre honorific mappings added to the Malay matrix:** one new row appended to `honorificMatrix` (all 7 existing rows kept 100% verbatim) — "Sir" → "Tuan", "Madam"/"Ma'am" → "Puan", "Captain" → "Kapten", "Detective" → "Detektif", "Dr." → "Dr.", "Older Brother" → "Abang", "Older Sister" → "Kakak" — covering police/military/medical/family-genre character addressing.

### ✅ Verification

- Zero test-file modifications: the upgrade was executed strictly within the forensic Free Zones (assertion audit 2026-10-24) and the full gate suite passed on the FIRST attempt — Prettier PASS, ESLint 0 error / 225 pre-existing warnings, `npm test` **470 total / 469 PASS / 0 FAIL / 1 SKIP (live Redis)** — baseline monotonic (≥ 470). `preflight/core.js`, `inspector/core.js`, and the defensive `pronoun_register` reads remain untouched per Owner directive.

## SubFaber v3.17.2 (2026-10-23) — README Ground-Truth Sync: ElfHosted Removal, Single XML Workflow, 11 Runtime Providers

### 📌 Documentation

- **Removed the "Try It Now" hosted-instance section (README.md, .github/):** the public ElfHosted endpoint was a SubMaker-era arrangement backed and hosted by ElfHosted for the original project — it is their operation, not SubFaber's, and is no longer referenced. Removed: the Try It Now section and its nav link, the badge for "10+ providers", the Acknowledgments ElfHosted entry, the issue-template contact link (`config.yml`), and the "ElfHosted" deployment-type dropdown option in the bug report (replaced by Self-hosted npm/Docker options). Final sweep: zero ElfHosted references remain in the active docs.
- **Features table synced to code ground truth (README.md):** **Timestamp Workflow is now documented as the single XML Tags workflow** — the code locks `translationWorkflow: 'xml'` ("Single enterprise workflow: XML Tags", [public/config.js](public/config.js)) and the provider factory comment confirms "XML Tags is the only workflow; structured JSON output is intentionally disabled" ([src/services/translationProviderFactory.js](src/services/translationProviderFactory.js)); the obsolete "XML Tags, JSON, Numbered Timestamps, Send Timestamps to AI" claim was removed, and the Out-of-Sync troubleshooting section was rewritten accordingly (deterministic reconstruction, drift instead traced to source timing / stale cache).
- **AI Translation Providers table synced to the runtime factory:** the createProviderInstance switch ([src/services/translationProviderFactory.js](src/services/translationProviderFactory.js)) supports exactly 11 providers — Google Gemini (default), OpenAI, Anthropic, DeepSeek, DeepL, Google Translate, Mistral, OpenRouter, xAI (Grok), Cloudflare Workers AI, and Custom/Proxy (incl. the Gemini-native proxy door). The registry's additional catalog entries (Groq, Together, Cerebras, SambaNova, Perplexity, Moonshot, Zhipu, Qwen) have no runtime `case` builders and were removed from the README claims; badges updated to "11 AI Providers"; a note on the secondary fallback provider (multi-provider mode) was added.
- **Language counts corrected to the code's actual data:** [src/utils/allLanguages.js](src/utils/allLanguages.js) holds 383 translation codes (incl. regional variants); [src/utils/languages.js](src/utils/languages.js) `getAllLanguages()` returns 198 menu languages. README claims and badges updated from the stale "197 supported languages (433 for translation)" to these verified figures.

### ✅ Verification

- Docs-only release: zero runtime code changes. Language/provider/workflow figures verified programmatically (`node -e` counts + source audit) before writing; `npm test` and the formatting/lint gates ran unchanged at the 470-test baseline.

## SubFaber v3.17.1 (2026-10-23) — VPS Deployment Documentation Audit & Docker Template Security Alignment

### 📌 Documentation

- **Repository & identity alignment (README.md, .github/):** all GitHub URLs (clone command, issue links, documentation links) now point to the canonical `mfzf99/StremioSubFaber` repository instead of the legacy `xtremexq/StremioSubFaber` namespace, which no longer reflects the project's origin. Verified via the git remote of this checkout; the two remaining `xtremexq` references in the historical changelog and old plans are retained verbatim per the nomenclature taxonomy lock for audit history.
- **Prerequisites corrected in the Quick Start (README.md):** removed the misleading "Gemini API Key required" claim — Gemini is only ONE of the 10+ supported AI translation doors of the Trinity era (OpenAI, Anthropic, DeepL, DeepSeek, Grok, Mistral, OpenRouter, Cloudflare, Custom/OpenAI-compatible); the prerequisites now describe an AI provider key of the user's choice. The role of `OPENSUBTITLES_API_KEY` is clarified as the primary source-subtitle provider, recommended for maximum coverage. Node.js guidance now explicitly notes the official Docker image builds on `node:24-alpine`, which satisfies the `>=22.9.0` engine requirement.
- **docs/DOCKER.md security hardening rewrite:** the obsolete Quick Start compose template — which exposed Redis on all interfaces (`"6379:6379"`), omitted the mandatory trailing colon in `REDIS_KEY_PREFIX` (namespace-split risk), and carried the deprecated `version: "3.9"` tag — was replaced by a guide built directly on the project's gold-standard [`docker-compose.yaml`](docker-compose.yaml): Redis port bound to localhost only, prefix locked to `stremio:`, auto-generated persisted Redis password, `TRUST_PROXY=1`, encryption-key volume persistence, healthchecks, and the explicit directive to never hand-write a replacement compose file. The official deployment method is now unambiguous: **build from source via `docker compose up -d --build`** — live Docker Hub verification (registry API) confirmed that neither `mfzf99/subfaber` nor `xtremexq/subfaber` images exist, so no image reference remains in the docs; the filesystem-only variant now uses the dedicated `docker-compose.local.yaml`, and update instructions switch from image-pull to `git pull` + rebuild.

### ✅ Verification

- Docs-only release: zero runtime code changes; the full regression suite and formatting/lint gates ran unchanged. Docker Hub namespace existence double-checked via the registry v2 API (both namespaces HTTP 404) before finalizing the `--build`-first deployment doctrine.

## SubFaber v3.17.0 (2026-10-23) — [br] Parity Enforcement: Programmatic Post-AI Line-Break Reconciliation & Balanced Auto-Repair

### ✨ New Features

- **Programmatic `[br]` parity enforcement (Owner mandate, 2026-10-23; closes the prompt-only contract gap):** until now the "same count of `[br]`" contract between source text and AI output was held ONLY by the Trinity system prompt (rule 6) — a request, not a guarantee. This release adds deterministic, zero-API-cost enforcement after the AI replies. New module-level constant `BR_MARKER_PATTERN` ([src/services/translationEngine.js](src/services/translationEngine.js)) is now the single source of truth for every line-break marker form (`[br]`, `<br>`, `<br/>`, entity-escaped `<br>`); stage 4 of `cleanTranslatedText()` consumes it directly (zero regex definition drift).
- **New method `reconcileBrParity(sourceText, translatedText)`:** counts `\n` on both sides after marker normalization and enforces parity — equal counts pass through untouched (zero cost); when the AI ADDS breaks they are kept (extra breaks rarely harm playback; debug-logged); when the AI DROPS breaks, balanced auto-repair inserts `\n` at offsets computed from the **length ratios of the original source lines** (not just sentence boundaries), choosing the best split point near each target with priority **sentence boundary (. ? ! …) > comma (, ; :) > nearest space** — and never, under any path, truncating a word mid-character. Pure, deterministic, no I/O. Output never contains `\n\n` (consistent with the stage-4 collapse).
- **Integration into 5 caller sites:** `cleanTranslatedText(text, sourceText = undefined)` gains an optional second parameter (full backward compatibility — callers without a source keep the legacy behavior) with the parity hook running as new stage 4.5, strictly AFTER the `[br]` → `\n` conversion so both sides are counted in the same unit. The three merge loops in [src/services/translationEngine.js](src/services/translationEngine.js) (batch merge ~1079, half-batch streaming ~1613, real-time stream merge ~3371) and both paths in [src/utils/parallelTranslation.js](src/utils/parallelTranslation.js) (streaming callback ~92, mapping `globalId` back to the source `firstBatch` entry; drain loop ~264) now pass the original text through.

### ✅ Verification

- **New 9-case regression suite** [src/services/translationEngine-brparity-regression.test.js](src/services/translationEngine-brparity-regression.test.js): passthrough on equal counts; repair at a sentence boundary with no mid-word truncation; full repair when ALL `[br]` are dropped (3 source lines); AI-added breaks kept as no-op; variant markers (`<br>`/`<br/>`) normalized before parity via the full `cleanTranslatedText` pipeline; back-compat with undefined/empty source; punctuation-free long text repaired by space-split fallback with all tokens intact; no `\n\n` residue; and end-to-end hook activation with legacy-path regression guard. Registered in `test:tracked`, raising the safety baseline from 461 to **470 tests (469 PASS / 0 FAIL / 1 SKIP)**. Phase 2 (Agent Inspector drift statistics + config kill-switch) deferred to backlog per Owner directive.

## SubFaber v3.16.6 (2026-10-19) — Gemini Parameter Overhaul: Crazy Router Live Capture, 65,536 Ceiling, Google-Recommended 1.0, and Model-Parameter Steppers

### ✨ New Features

- **Stepper (+/−) buttons on every numeric Model Parameters field (Owner report: the promised increase/decrease buttons were missing):** `mpBuildNumberField()` ([public/js/trinity-agents.js](public/js/trinity-agents.js)) now wraps the input in a `.trinity-mp-stepper` container with stacked `+`/`−` buttons on the RIGHT side of the field. The new `mpStepperNudge()` honors the descriptor's min/max; smart per-parameter click steps — 1,024 for the large integers (`maxOutputTokens`, `thinkingBudget`; Owner-approved) and the descriptor's native step (0.1 / 0.01) for temperature/topP/penalties; decimal precision is preserved per step (no 0.30000000004 drift); an EMPTY input starts nudging from the soft placeholder suggestion (placeholder doctrine intact — empty box still means "no value stored"); every nudge dispatches `input` + `change` events so existing serialization captures the value; full `aria-label`s ("Increase/Decrease <label>"); NO `disabled` states (HIDE ≠ LOCK preserved). Native browser spinners are hidden (`appearance: textfield`) so the custom steppers are the sole control. CSS ([public/css/trinity-agents.css](public/css/trinity-agents.css)): 28px minimum hit-target, hairline theme-token borders, `cubic-bezier(0.4,0,0.2,1)` 150ms hover/active/focus-visible transitions, compatible with `subfaber-theme.css` and the Mario theme via CSS variables only.

### 🔧 Changes

- **Crazy Router live model capture (Real-User Verification Doctrine):** the full flow was replicated via Playwright MCP (Custom/Proxy → real `SUBFABER_TEST_CRAZYROUTER_KEY` → base URL `https://cn.crazyrouter.com/v1beta` → Gemini Native door → Test → HTTP 200 valid) — the gateway returns 169 models, of which exactly **8 are Gemini** (`gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`, `gemini-3-flash`, `gemini-3.1-flash-lite`, `gemini-3.1-pro`, `gemini-3.5-flash`, `gemini-3.8-flash`). Crazy Router returns NO token-limit/thinking metadata (all null at both list and detail endpoints), so parameter ceilings are grounded in the Official ground-truth archive. Per Owner directive, non-core families (omni, deep-research, gemma, image, TTS, embeddings, veo, antigravity, lyria, robotics, computer-use, transcribe, aqa) are ignored entirely.
- **Two new explicit Crazy Router alias profiles ([public/config.js](public/config.js)):** `MODEL_THINKING_PROFILES` gained `gemini-3-flash` (default `high`, levels minimal/low/medium/high — mirror of `gemini-3-flash-preview`) and `gemini-3.1-pro` (default `high`, levels low/medium/high — minimal NOT supported, mirror of `gemini-3.1-pro-preview`); `MODEL_SPECIFIC_DEFAULTS` gained the two matching entries. Previously these bare (non-`-preview`) IDs fell through to the generic longest-prefix fallback.
- **Temperature default for the Gemini 3.x LEGACY family raised to Google's official recommendation of 1.0 (Owner-approved; suggestion only, NOT locked):** both frontend ([public/js/trinity-agents.js](public/js/trinity-agents.js) `mpGeminiProfile()` 3.x-legacy branch, with a new `google-recommends-temperature-1.0` uiHint: "Google recommends temperature 1.0 for this model.") and backend mirror ([src/utils/modelCapabilities.js](src/utils/modelCapabilities.js) `geminiProfile()` 3.x-legacy branch) now declare `param(0, 2, 1.0)`; `MODEL_SPECIFIC_DEFAULTS` and the `getModelSpecificDefaults()` fallback for all 3.x-legacy models (3-flash-preview, 3-flash, 3.1-pro, 3.1-pro-preview, 3.1-flash-lite, 3.5-flash) were aligned to 1.0. The STRICT family keeps 0.3 + the `server-strips-for-this-model` hint; user-entered values remain sovereign (USER-SOVEREIGNTY preserved — defaults are suggestions, never clamps).
- **Max output tokens ceiling corrected to 65,536 across all Gemini profiles (off-by-one fix):** the official server metadata returns `outputTokenLimit: 65,536` for all modern text models ([docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md](docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md) §a), but the gemini-2.5 and gemini-legacy profiles (both frontend `mpGeminiProfile()` and backend `geminiProfile()`) declared max `65535`. All four sites now declare `65536`, keeping the UI input `max` and the backend `sanitizeAgentParams()` clamp in agreement so a user-entered 65536 is no longer clamped down silently. The six-parameter set is retained unchanged (Temperature, Top-P, Max output tokens, Thinking level/budget, Frequency penalty, Presence penalty) with pre-filled suggested defaults that remain fully user-editable.

### ✅ Verification

- Playwright MCP live: Crazy Router `gemini-3.1-pro` (Google 1.0 hint shown, steppers on all 5 numeric fields, max 65536), Crazy Router `gemini-3.8-flash` STRICT (sampling banner + per-field "Server may ignore this value" hints, steppers still interactive under HIDE ≠ LOCK), Gemini Official `gemini-3.1-flash-lite` (1.0 hint shown); stepper interaction math verified (32768 → 33792 → 34816 → 33792; 0.3 → 0.4 → 0.5 → 0.4); values persist across model switches; 0 console errors. Targeted suites: trinity-params + user-sovereignty 53/53 PASS (including S8 "maxOutputTokens 4096 honored — not forced to 65536").

## SubFaber v3.16.5 (2026-10-19) — Gemini Thinking-Eligibility Data: Full 63-Model Detail-Endpoint Capture

### 📚 Documentation

- **Archived the complete per-model `thinking` eligibility data into [docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md](docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md) (docs-only, zero runtime code changes):** the `thinking` boolean is NOT announced by the list endpoint `/v1beta/models` — it only appears in the per-model detail endpoint `GET /v1beta/models/{id}`. A full capture of all 63 models (batches of 8 concurrent detail calls, 0 errors) recorded **37 models with `thinking: true`** (all standard text models 2.5/3.x/3.5/3.6/3.7/3.8/4-argon, `-latest` aliases, Omni, Gemma 4, Computer-Use, Robotics-ER, Deep Research ×3, plus the Nano Banana 2/Pro 3.x image family and the 2.5 native-audio family) and **26 models with the field entirely ABSENT** (TTS ×5, the antigravity family ×3 — double-absent together with its sampling keys, embeddings ×3, Veo ×3, Lyria ×4, transcribe/live ×5, first-generation `gemini-2.5-flash-image`, legacy aqa).
- **Documented the boundary and mapping implications:** the field is a bare eligibility boolean — it carries NO `thinkingBudget` min/max or reasoning levels (actual budget numbers remain the project's `thinkingBudget` integer contract: `0` = disabled, `-1` = dynamic), and it is a suitable per-model key for enabling the Thinking UI field in [src/utils/modelCapabilities.js](src/utils/modelCapabilities.js). Notable empirical quirks recorded: `gemini-3.8-live-extended-thinking` = true while plain `gemini-3.8-live` = ABSENT; the 2.5 native-audio models are thinking-eligible despite not being standard text. Zero Secret Logging maintained throughout (env-loaded test key; `AIza*` pattern scan clean; temporary capture artifact deleted).

## SubFaber v3.16.4 (2026-10-19) — Gemini Models Metadata Ground Truth Documentation

### 📚 Documentation

- **Added the archived raw server specification [docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md](docs/GEMINI_MODELS_METADATA_GROUND_TRUTH.md) (docs-only, zero runtime code changes):** captured live from `GET /v1beta/models?pageSize=100` (63 models, single page, zero `nextPageToken`) using the `SUBFABER_TEST_GEMINI_KEY` environment variable under the strict Zero Secret Logging contract — no key value exists anywhere in the document, logs, or Git history (pattern scan clean; temporary raw-data artifacts deleted). The four core empirical proofs archived: (a) **actual output ceilings** — all modern Gemini text models (2.5/3.x/3.5/3.6/3.7/3.8 Flash/Pro/Flash-Lite, `-latest` aliases) return `outputTokenLimit: 65,536` (refuting the stale third-party 8,192 figure); `gemini-4-argon` and the image family cap at 32,768; (b) **STRICT-family evidence** — the `antigravity-preview-*` agent/reasoning family returns model objects with `temperature`/`topP`/`topK`/`maxTemperature` keys ENTIRELY ABSENT (not merely null), empirically proving that temperature-parameter suppression for reasoning families is official Google server policy (aligned with the `server-strips-for-this-model` uiHint and SEND-ALL DOCTRINE); (c) **special-purpose models** — TTS models (input 8,192 / output 16,384), embedding models (output 1 — single vector), native-audio Live (output 8,192), Veo (input 480); (d) **pagination & filtering protocol** — `pageSize=100` suffices (63/100), and text-model isolation requires dual-layer filtering (`supportedGenerationMethods: ["generateContent"]` PLUS name-pattern/token-limit exclusion since TTS models also declare `generateContent`).
- **Full sanitized 63-model table** categorized per family (35 standard text, 5 TTS, 6 reasoning/agent, 3 embedding, 13 Live/music/video, 1 legacy AQA) with per-model input/output limits and sampling declarations, plus mapping implications for [src/utils/modelCapabilities.js](src/utils/modelCapabilities.js) (vendor ceiling basis, STRICT classification parallel, risky name suffixes to exclude, topK still forbidden per v1.6.0).

## SubFaber v3.16.3 (2026-10-19) — Trinity API Request Body Ground Truth Documentation

### 📚 Documentation

- **Added the canonical request-body parameter reference [docs/TRINITY_API_REQUEST_BODY_GROUND_TRUTH.md](docs/TRINITY_API_REQUEST_BODY_GROUND_TRUTH.md) (docs-only, zero runtime code changes):** the full official request body parameter lists for all three Trinity doors, preserved as the project's Single Source of Truth for future payload audits and parameter tuning. (1) Gemini Native v1beta — camelCase `generationConfig` hierarchy (`temperature`, `topP`, `candidateCount`, `maxOutputTokens`, `stopSequences`, `presencePenalty`, `frequencyPenalty`, `responseMimeType`/`responseSchema`, `thinkingConfig`), top-level `systemInstruction`, `contents`, `safetySettings`, `tools`/`toolConfig`, `cachedContent`; (2) OpenAI-Compatible v1/chat/completions — root-level snake_case parameters, the `max_tokens` vs `max_completion_tokens` distinction (the latter preferred for modern reasoning models to account for thinking-token overhead), Structured Outputs `json_schema` via `response_format`, and the `developer`/`system` role; (3) Anthropic Messages v1/messages — the protocol-required `max_tokens`, the `system` field (string or block array for `cache_control`), the strict `thinking { type: "enabled", budget_tokens }` arrangement, and the standard XML framing.
- **Cross-door comparison matrix and project-invariant overlays:** endpoint/naming-convention/parameter-location/system-instruction/token-cap/thinking/structured-output/safety/cache comparisons across all three doors, plus explicit annotations where project invariants override vendor-legal parameters (topK/top_k forbidden since v1.6.0; `systemInstruction` stays top-level per the Core Protocol; SEND-ALL DOCTRINE for Gemini 3.x; `thinkingBudget` preservation), and cross-references to [src/services/gemini.js](src/services/gemini.js), [src/services/utils/structuredPrompt.js](src/services/utils/structuredPrompt.js), [src/utils/config.js](src/utils/config.js), and the Trinity door channels.

## SubFaber v3.16.2 (2026-10-19) — Kimi-K3 Thinking Restore: reasoningEffort Field Returns on Custom/Proxy Door

### 🐛 Bug Fixes

- **Restored the missing Thinking control (Reasoning effort) for kimi-k3 / kimi-k2.7 on the Custom/Proxy door (Owner report 2026-10-19):** the Model Parameters card showed only Temperature/Top-P/Max output tokens/Frequency/Presence for kimi-k3 because both `mpKimiProfile()` ([public/js/trinity-agents.js](public/js/trinity-agents.js)) and `kimiProfile()` ([src/utils/modelCapabilities.js](src/utils/modelCapabilities.js)) never declared a `reasoningEffort` descriptor in their `parameters` maps — without a descriptor, the field was neither rendered by the UI nor passed by `sanitizeAgentParams()`. Both profiles now declare `reasoningEffort: param(0, 0, undefined, { enum: ['disabled', 'low', 'medium', 'high', 'max'] })`, matching what the backend engine (`openaiCompatible.applySmartModelPayload()`) already supports: `low/medium/high/max` map to `reasoning_effort` on kimi-k3; `disabled` sends NO reasoning parameter (the model uses its natural default); kimi-k2.7 remains auto-managed.
- **Integration Review gap fix 1 — config normalization ([src/utils/config.js](src/utils/config.js)):** `sanitizeReasoningEffort()` previously allowed only `['none', 'minimal', 'low', 'medium', 'high', 'xhigh']`, which would have silently dropped the new `disabled` and `max` values during config normalization (falling back to `undefined`). The allowed list now includes `disabled` and `max`, keeping the whole chain (UI → config → provider) consistent with `openaiCompatible.normalizeReasoningEffort()`.
- **Integration Review gap fix 2 — Custom/Proxy provider factory ([src/services/translationProviderFactory.js](src/services/translationProviderFactory.js)):** the `custom`/`custom_secondary` branch of `createProviderInstance()` did NOT forward `reasoningEffort` to `OpenAICompatibleProvider` (the `openai` branch did) — meaning even with the UI field present, the thinking value would have been silently dropped at the Custom/Proxy door. The branch now forwards `reasoningEffort: providerParams.reasoningEffort` in full parity with the official `openai` branch.

### ⚡ Improvements

- **Real-user verification (per the Real-User Verification Doctrine):** the full flow was replicated via Playwright MCP before surgery (Pro Mode → Custom/Proxy → real rootsys key → base URL → OpenAI-Compatible door → Validate → HTTP 200 / valid / 23 models → select kimi-k3); the DOM proof confirmed `reasoningEffort` was ABSENT before the fix and PRESENT after (dropdown with Disabled/Low/Medium/High/Max), and interaction tests (select 'high' → value read back; reset to 'disabled') passed.

## SubFaber v3.16.1 (2026-10-19) — Real-User Verification Doctrine (Anti Blind-Coding) Rules

### ⚠️ Behavioral Changes (Process Rules)

- **Codified the [REAL-USER VERIFICATION DOCTRINE — ANTI BLIND-CODING] into the project constitution ([.roo/rules/00-subfaber-core-protocol.md](.roo/rules/00-subfaber-core-protocol.md))** after the v3.16.0 Phase-2 incident where the Frontend agent initially performed UI surgery without replicating the real user flow (placeholder key → 401 → wrong conclusion), and only saw the true Model Parameters card state (placeholders, uiHint notes, DOM collection behavior) after the Owner's correction forced the real flow (real rootsys key → base URL → door → Validate → 200/valid/22 models → model selection). The doctrine's five clauses: (1) MANDATORY FLOW REPLICATION — before any UI/UX surgery or audit involving provider/model/validation flows, the agent MUST run the real user flow via Playwright MCP (provider → real API key from `SUBFABER_TEST_*` via [src/utils/testKeys.js](src/utils/testKeys.js) → base URL → door/format → press Validate → select model) until the target component renders with real data; (2) SCREENSHOTS ARE HYPOTHESES — Owner screenshots/reports are initial hypotheses, never the single source of truth, and must be confirmed through direct interaction before any code change; (3) NO FABRICATED STATE — fabricating/fixing UI state (model lists, parameter cards, validation status, error displays) based on guesswork without ever seeing that state live is a protocol breach requiring disclosure in the handover and a redo; (4) KEY CONTRACT — test keys remain under the full Zero Secret Logging contract (zero key values in terminal/logs/screenshots/ledger) and scoped to ping/model-list + Playwright only; (5) ECONOMIC RATIONALE — every guess-driven "repeat-fix cycle" burns the Owner's paid API tokens; this doctrine is the project's official cost control.
- **Appended "Item 9 — Real-User Interaction Mandate (Anti Blind-Coding, 2026-10-19)" to the Frontend mode's `customInstructions` in [.roomodes](.roomodes) (items 1–8 preserved verbatim; backend block untouched):** Item 9 binds the pre-surgery requirement (real flow replication via Playwright MCP until the target component renders with real data; Owner screenshots are hypotheses requiring confirmation) and declares that surgery based on guesswork without flow replication is a protocol violation that must be stated in the handover and reworked. Complementary to the existing Item 8 (which governs POST-surgery visual critique): Item 9 governs PRE-surgery interaction. The injection used the safe Python text-splice procedure (script written, executed, and deleted in the same command chain, per the 2026-10-08 `.roomodes` corruption incident protocol) and passed the mandatory PyYAML validation gate: customModes = 2, per-mode `groups=[read,edit,command,mcp]`, `source=project`, items 1–8 verbatim, Item 9 present, backend block untouched.
- **Full doctrine plan and incident evidence recorded in [plans/real-user-verification-doctrine.md](plans/real-user-verification-doctrine.md)** (Owner's verbatim issue report, the empirical incident timeline, the three-part Backend justification, doctrine text, safe-injection procedure, and risk table).

## SubFaber v3.16.0 (2026-10-19) — Trinity Total Unlock: 100% User Parameter Sovereignty

### ⚡ Improvements

- **Removed ALL hidden parameter locks across the Trinity engine (Owner mandate "Trinity Total Unlock", 2026-10-19) — user-set values from the SubFaber UI are now sent 100% verbatim; the engine is forbidden from inventing values:** the forensic audit ([plans/trinity-user-sovereignty-params.md](plans/trinity-user-sovereignty-params.md)) identified 9 hidden-key layers (K1–K9); K1–K6 and K9 were released in this release. K1: the god-tier `universalPayload` Inspector path no longer hardcodes `temperature: 0.0` — explicit user values (temperature/topP/penalties) are passed through, and unset fields are simply NOT sent (the provider's own defaults apply). K4: always-on reasoning families (GLM-5.3, Kimi-k3) now respect the user's `disabled` choice by sending NO reasoning parameter at all (not forcing `low`). K5: `applySmartModelPayload()` is now explicit-only — an empty/unset reasoning effort leaves the payload completely untouched. K9: `getCappedMaxOutputTokens()` no longer force-raises to 65536 — the user's requested cap is honored (hard vendor ceilings 131072/200k retained as the final guard per Owner decision §8.2).
- **Released the capability-map clamps (K2/K3/K8, [src/utils/modelCapabilities.js](src/utils/modelCapabilities.js)):** `sanitizeAgentParams()` no longer silently clamps `fixed` values (kimi-k3 temperature 1.0 / topP 0.95) — the user's raw value is sent with a clear `log.warn` advisory; the silent auto-fill of agent-tuning defaults (`AGENT_TUNING_BASE`) is removed — fields the user did not set are NOT sent at all (per Owner decision §8.3, tuning values remain UI placeholder suggestions only); Gemini STRICT-family profiles re-declare `temperature`/`topP` descriptors with `uiHint: 'server-strips-for-this-model'` so the UI shows the fields with a server-ignores advisory instead of hiding them.
- **Released the Anthropic provider clamps (K6, [src/services/providers/anthropic.js](src/services/providers/anthropic.js)):** the constructor no longer clamps temperature (0–2) / topP (0–1) — raw user values are stored and sent as-is; the server decides (per Owner decision §8.2).
- **Config contract ([src/utils/config.js](src/utils/config.js)):** empty agent params now normalize to `null` (not a default object) so the engine can distinguish "user set nothing" from "user set defaults" — the Inspector god-tier path stays zero-creation.
- **Frontend user-sovereignty UI ([public/js/trinity-agents.js](public/js/trinity-agents.js), [public/css/trinity-agents.css](public/css/trinity-agents.css)):** all parameter fields render for every model with the tuning default as a soft gray italic PLACEHOLDER (not a real input value); empty fields serialize nothing (`mpCollectDeviatedParams` returns `null` when no explicit deviation); per-field micro advisory notes (`.trinity-mp-uihint`) render from the new `uiHint` descriptors (server-strips / ground-truth-suggests) using theme tokens only. Fixed the 4 visual defects from the inaugural frontend audit: duplicate agent-card description removed; error status now WCAG-contrast layered background + border-left; key/test buttons enlarged to 40px hit targets; a real loading state (pulsing + rotating spinner via `.is-loading`) replaces the '…' text during provider validation.
- **Live verification with real keys (Playwright MCP):** the full user flow (custom provider → base URL → real rootsys key → validate → model list) returned HTTP 200 / valid:true / 22 models; selecting `kimi-k3` rendered the Model Parameters card with placeholder defaults + advisory hints; DOM-level collection proof: empty temperature field → param NOT sent; 0.7 → sent as 0.7.
- **New regression suite [src/utils/user-sovereignty-params-regression.test.js](src/utils/user-sovereignty-params-regression.test.js) (S1–S10):** locks the zero-creation payload contract, the explicit-only reasoning behavior, the honored user values (kimi-k3 0.7, maxOutputTokens 4096), the STRICT descriptor declarations, and the null-params normalization. Legacy assertions that previously locked the OLD clamp/auto-fill behavior were upgraded with full in-file audit documentation (god-tier payload keys, kimi fixed-sampling, agent-default fills).

### ⚠️ Behavioral Changes

- **Agent Inspector payload without user params is now exactly `{model, messages, stream}` (3 keys, was 4 with hardcoded `temperature: 0.0`); with the official `response_format` contract it is 4 keys.** Providers' own server defaults now apply wherever the user sets nothing — deterministic 0.0 must now be set explicitly by the user in the UI if desired.
- **Kimi-k3 / GLM-5.3 users who deliberately set `reasoning_effort: disabled` will now send NO reasoning parameter** (model uses its natural server default) instead of a forced `low`.
- **maxOutputTokens below 65536 for reasoning models is now honored** (was force-raised); the hard vendor ceiling (131072) still applies.

## SubFaber v3.15.1 (2026-10-19) — Zoo Code v3.90.0 Emergency Two-Mode Lock Repatch + Auto-Detect Hardening

### 🐛 Bug Fixes

- **Re-patched the Zoo Code v3.90.0 extension after its auto-update wiped the previous v3.88.0 two-mode patch:** both runtime bundles were surgically restored to the closed two-mode universe (backend + frontend only) — the Node.js extension host bundle `dist/extension.js` (7,605 chars replaced) and the React Webview UI dropdown bundle `webview-ui/build/assets/index.js` (7,567 chars replaced). Integrity verification: `node --check` PASS on both bundles, residual legacy slugs (architect/code/ask/debug/orchestrator) = NONE, and a `--check` re-run confirms `already-patched`.
- **Fixed the patch script failing on Zoo Code v3.90.0 with `marker-not-found`:** the minifier renamed the extension-host mode-array variable from `xV` to `e6` between releases, breaking the previous hard-coded variable name. The `patchBundle()` engine in [scripts/patch-zoo-code.js](scripts/patch-zoo-code.js) now AUTO-DETECTS the assignment variable via `findAssignmentPrefix()` — a backwards token scan from the mode array's opening `[` that recovers the `identifier=` assignment (tolerating `var xV=[...]`, `xV=[...]`, `,xV=[...]` layouts) — so future minifier renames across Zoo Code versions are tolerated without any script change. The Webview `oa` variable is detected through the same mechanism.

### 📌 Documentation

- **Documented the second Zoo Code patch trap in [docs/ZOO_CODE_PATCH_PROTOCOL.md](docs/ZOO_CODE_PATCH_PROTOCOL.md) (incident 2026-10-19):** minifier variable renames between extension versions cause hard-coded markers to fail; the protocol now records the auto-detection mechanism, the v3.88.0 (`xV`) vs v3.90.0 (`e6`) host variable names, and verification coverage for both versions.

## SubFaber v3.15.0 (2026-10-19) — Trinity Channel-Native Prompts: 3 Cores + 9 Channel-Native Wrappers

### ⚡ Improvements

- **Introduced the Trinity Channel-Native Prompt architecture ([src/services/prompts/trinity/](src/services/prompts/trinity)) — 3 canonical Cores as Single Source of Truth + 9 channel-native wrappers (3 agents × 3 doors):** the canonical prompt text for Agent Preflight (4-pillar taxonomy + DECISION/FACT-VS-INFERENCE discipline + JSON schema), Agent Translation (Netflix role + 6 parity rules + Reflect-in-One-Pass style), and Agent Inspector (7-crime taxonomy MERGE/DROP/PHANTOM/SHIFT/UNTRANSLATED/REGISTER/TERM) was moved VERBATIM into `preflight/core.js`, `translation/core.js`, and `inspector/core.js`; the original engine files now `require()` the cores so runtime text is byte-identical. Each door receives a dedicated wrapper that enforces the OFFICIAL contract of its API format (static dispatch bound once at provider construction — zero `if-channel` branching inside the active translation loop, zero runtime heuristics; legacy custom-prompt sentinel path fully preserved).
- **Gemini Native door — official prefill continuation anchor enforced:** the translation wrapper terminates the user content with `<answer>\n<s id="${startId}">` as the EXCLUSIVE Gemini continuation mechanism (the real engine behind the Smart Preamble Scrubber), while Preflight/Inspector wrappers split static instructions into `systemInstruction` (top-level, per invariant Rule #1 — never inside `contents`).
- **OpenAI-Compatible door — Official Single Standard (Owner Final Decision 2026-10-19):** the dual-branch sub-module concept (god-tier vs json_schema per endpoint class) was REJECTED; Preflight & Inspector now enforce `response_format: { type: 'json_schema', strict: true }` generated from the canonical core schema contracts (`PREFLIGHT_SCHEMA_CONTRACT`, `INSPECTOR_SCHEMA_CONTRACT` — additionalProperties:false, full required lists, 7-crime enum) for ALL endpoints, with `developer`/`system` role hierarchy (explicit anchor directive instead of mechanical prefill for Translation). Latency/overthinking tuning, if ever needed, will be data-driven rather than pre-emptive. Enforcement is active at the API call level via meta plumbing (`buildChatRequest` override), upgrading the god-tier payload contract from 4 keys to 5 keys `{model, messages, stream, temperature, response_format}` — legacy overthinking triggers (reasoning_effort/max_tokens/extra_body/top_p) remain banned.
- **Anthropic Messages door — official data-first XML layout & absolute prefill ban:** wrappers order dynamic data first (`<subtitle_text>`/`<subtitle_input>`/`<inspection_input>` XML delimiters at the top, closing query at the tail — per official Anthropic guidance "longform data at the top, queries at the end, up to +30% response quality"), with ZERO assistant prefill anywhere (Claude 4.6+ does not support prefill; prefill conflicts with thinking mode) — the `<answer>` anchor is delivered as an explicit instruction instead.
- **Raised the safety regression matrix from 428 to 451 unit/regression tests:** new suite [src/services/trinity-prompt-matrix-regression.test.js](src/services/trinity-prompt-matrix-regression.test.js) locks all 9 (agent × door) cells (Gemini anchor exclusivity, OpenAI json_schema strict, Anthropic data-first/zero-prefill), cross-cell canonical-fragment parity (anti-drift for taxonomy phrases), Translation↔Inspector crime-label 1:1 harmony, registry fail-fast + frozen 9-cell matrix, and payload validation. One legacy assertion in [src/services/agent-inspector-regression.test.js](src/services/agent-inspector-regression.test.js) was upgraded with full in-file audit documentation: the old PAYLOAD-GODTIER ban on `response_format` was reversed into a MANDATE per the Owner's Official Single Standard decision.

## SubFaber v3.14.5 (2026-10-18) — Frontend Mode Upgrade: Principal Design Technologist Protocol

### ⚡ Improvements

- **Upgraded the Frontend agent role definition in [.roomodes](.roomodes) from "Senior Frontend Engineer" to "Principal Design Technologist, Senior Frontend Engineer & UI/UX Craftsman" (Owner mandate, fully approved after technical review):** the frontend persona now explicitly holds itself to the aesthetic standard of world-class modern products (Linear, Raycast, Vercel, Apple) — layered dark-mode palettes instead of flat dead black/white, breathing whitespace on a tight 4px/8px rhythm grid, clear visual hierarchy, and refined micro-interactions. The injection was performed via a surgical Python text-splice script (never `apply_diff`/`write_to_file`/inline `node -e`, per the 2026-10-08 `.roomodes` corruption incident protocol) followed by immediate PyYAML validation: `customModes` count = 2, per-mode `groups=[read,edit,command,mcp]`, `source=project`, all six existing frontend rules preserved verbatim, and the backend block untouched.
- **Appended customInstructions items 7–8 to the Frontend mode (existing items 1–6 preserved verbatim):**
  - **Item 7 — Design Philosophy & Taste (Principal Design Technologist standard):** universal aesthetic PRINCIPLES, not dead formats — layered elevation & depth (forbid harsh flat `#000000` against dead-white `#ffffff`; reference examples `#0a0c10` base / `#12161f` card surface / `rgba(255,255,255,0.08)` hairline borders / `backdrop-filter: blur()`), 4px/8px spacing rhythm, breathing whitespace, clear typographic hierarchy, soft `cubic-bezier(0.4, 0, 0.2, 1)` micro-interactions. Palette values are explicitly REFERENCE EXAMPLES that must respect the existing CSS custom properties theme tokens in `public/css/subfaber-theme.css` and the alternate theme `public/themes/mario.css` (theme-toggle safety). Architecture stays 100% Vanilla JS & Native CSS — JSX/React, third-party UI libraries (Tailwind, shadcn), and third-party font/icon CDNs are strictly forbidden.
  - **Item 8 — Mandatory Visual Critique Loop (Playwright MCP):** the Frontend agent is forbidden from handing over UI/CSS work based only on code review or a blind accessibility-tree snapshot; every UI/CSS change requires (a) opening the page via Playwright MCP, (b) capturing a visual screenshot (`browser_take_screenshot`), (c) performing a self-critique as a human Lead Designer (visual balance, color contrast, breathing whitespace, interaction smoothness) and refining awkward areas BEFORE completion. Firecrawl MCP design-research references are scoped to macro-scale exploration of new major components (settings cards, visual banners, full layouts) only — never routine small edits.
- **Documented the design ground-truth reference chain:** aesthetic standard references for the Frontend persona now anchor to the existing project design corpus — [plans/subfaber-redesign-blueprint.md](plans/subfaber-redesign-blueprint.md), [plans/apple-hig-audit-report.md](plans/apple-hig-audit-report.md), and the theme token systems in [public/css/subfaber-theme.css](public/css/subfaber-theme.css) / [public/themes/mario.css](public/themes/mario.css).

## SubFaber v3.14.4 (2026-10-18) — Test Keys Infrastructure: Zero-Secret-Logging Loader for Live Provider Validation

### ⚡ Improvements

- **Added the test keys loader ([src/utils/testKeys.js](src/utils/testKeys.js)):** a quarantined utility that loads live development API keys from `.env.test.local` (rejected by `.gitignore` via the `.env.*.local` pattern) for connectivity validation (ping / model list) and Playwright UI form-injection only — never for bulk translation runs. The module architecturally enforces the Zero Secret Logging contract: it contains zero `console.*` calls that accept raw key values, exposes presence only as booleans or length-only descriptions (`hasTestKey()`, `describeTestKey()` → `present(len=N)` / `absent` / `list(count=N)`), returns a boolean-only snapshot via `getTestKeysSnapshot()`, and provides SHA-256 short fingerprints (`fingerprintTestKey()`) so tests can compare key identity without ever exposing values. A comma-separated multi-key list is supported via `getTestKeyList('GEMINI_KEYS')` (trim + dedup, preserves order). The `SUBFABER_TEST_*` prefix deliberately isolates test keys from production environment variables, and the loader never injects anything into the user-facing `normalizeConfig()` pipeline — test keys live only in the memory of the test process.
- **Added the test keys template ([.env.test.example](.env.test.example)):** a Git-tracked, forever-empty template documenting the eight supported variables (`SUBFABER_TEST_GEMINI_KEYS` multi-key list, `SUBFABER_TEST_GEMINI_KEY`, Rootsys key + OpenAI `/v1` base URL + Anthropic-compatible base URL, Crazy Router key + Gemini-native `/v1beta` base URL + OpenAI-compatible `/v1` base URL), the copy-to-`.env.test.local` setup procedure, the usage scope (ping/model-list validation + Playwright form automation only), and the Zero Secret Logging prohibitions (no key values in terminal output, log files, screenshots, `docs/SESSION_LEDGER.md`, or any Git-tracked artifact).

### 🔒 Security

- **Hardened the secret-leak surface for development credentials:** the full audit (gitignore coverage, `git check-ignore` verification, `git ls-files` scan, Docker build-context exclusion) confirmed no secret-bearing file can reach the repository or the Docker image; the raw paste area in `.env.test.local` was programmatically parsed and rewritten into structured variables with all leftover raw text removed (verified `leftoverNonVarLines: 0`) without ever printing key values to the terminal, and the file was written with `0600` permissions.

## SubFaber v3.14.3 (2026-10-18) — DeepSeek Send-All: Open All Sampling Parameters on Custom/Proxy Door

### 🐛 Bug Fixes

- **Opened all sampling parameters for DeepSeek models on the Custom/Proxy door (frontend + backend parity):** the frontend capability mirror `resolveCapabilityProfile()` in [public/js/trinity-agents.js](public/js/trinity-agents.js) and the backend resolver in [src/utils/modelCapabilities.js](src/utils/modelCapabilities.js) still classified DeepSeek models as `deepseek-thinking` (max output tokens only), which surfaced the stale banner "DeepSeek thinking mode does not accept sampling parameters" in the Trinity agent Model Parameters card even though the SEND-ALL doctrine (Owner mandate 2026-10-16) had already dropped every sampling gate in the OpenAI-compatible engine. Both mirrors now fall through to the generic OpenAI-compatible profile: temperature, top-P, max output tokens, reasoning effort, frequency penalty, and presence penalty all render as configurable fields. `topK` remains banned (v1.6.0).
- **Updated the regression contract in [src/utils/trinity-params-regression.test.js](src/utils/trinity-params-regression.test.js):** `custom/deepseek-chat` moved from the no-sampling case list to the sampling case list, and the A9 custom-door test now asserts the generic family with open temperature/top-P.

## SubFaber v3.14.2 (2026-10-18) — OpenAI-Compatible Door: Translation/Inspector Parameter Separation

### 🐛 Bug Fixes

- **Fixed translated-sentence quality degradation on the OpenAI-compatible door (DeepSeek/GLM/Kimi):** the smart payload engine forced thinking/reasoning ON by default for Agent Translation, causing reasoning models to paraphrase subtitle lines instead of translating them. The default reasoning effort for the translation path is now `disabled` — families that support shutoff (DeepSeek, GLM-5.2/5.1, Hunyuan, MiniMax, GPT-reasoning) send `thinking: disabled` / `no_think` / `none`, while always-on families (GLM-5.3, Kimi-k3) fall back naturally to the safe minimum `low` (hard 400-error constraint preserved). An explicit user-set `reasoningEffort` from the config UI is always honored first (SEND-ALL principle).
- **Restored user sampling authority on the translation path:** removed the dead `applyFrontierModelRules()` and `isGlmFull53Model()` methods (their invocation gate was already dropped by the SEND-ALL doctrine on 2026-10-16) — no code path can silently lock `temperature 0.0 + top_p 0.1` or strip sampling parameters anymore.

### ⚡ Improvements

- **Locked down the Agent Inspector path as untouched:** the `universalPayload` 4-key god-tier builder (deterministic `temperature 0.0`, streaming) returns before the translation payload engine is ever invoked, so audit determinism is fully preserved while translation gains clean sampling semantics.

## SubFaber v3.14.1 (2026-10-18) — Two-Mode Rules Ground-Truth Audit & Backend Rule #3 Send-All Sync

### 🐛 Bug Fixes

- **Corrected the backend mode's Gemini sampling ground-truth rule ([.roomodes](.roomodes)):** rule #3 still described the pre-2026-10-16 behavior where 3.x-STRICT models stripped all sampling parameters, and misclassified `gemini-3.5-flash` as LEGACY. The rule now matches the live code ([src/services/gemini.js](src/services/gemini.js)) exactly: the SEND-ALL doctrine mandates sending `temperature`/`topP`/penalties for ALL Gemini 3.x families (server decides), `topK` remains banned, STRICT classification includes 3.6+, 3.5-flash, 3.7-flash (reroute whitelist v3.9.46), 3.5-flash-lite, `-latest` aliases, and 4+, LEGACY is 3.0/3.1 only, and the reference list now includes both ground-truth plans. This prevents future sessions from reintroducing the stripped gate that the Owner removed on 2026-10-16.

### ⚡ Improvements

- **Completed a line-by-line audit of the two-mode rules system:** verified `.roomodes` (backend + frontend) and `.roo/rules/00-subfaber-core-protocol.md` against the actual codebase — no legacy identifiers (`agentB`, `SubMaker`) in active code, parameter purge (`minP`/`repetitionPenalty`/`topK`/`topKEnabled`) intact in config normalization, `thinkingBudget` preservation intact, frontend DOM morphing rules aligned with `public/config.js`, and the backend↔frontend handover protocol fully consistent with no gaps.
- **Removed a duplicated v3.13.4 entry block in the changelog:** the release notes for the Zoo Code patch tooling were accidentally written twice; the duplicate category block has been removed.

## SubFaber v3.13.4 (2026-10-18) — Official Zoo Code Two-Mode Patch Tooling

### ⚡ Improvements

- **Added the official Zoo Code maintenance script ([scripts/patch-zoo-code.js](scripts/patch-zoo-code.js)):** auto-discovers the highest installed `zoocodeorganization.zoo-code-*` extension under `~/.vscode/extensions`, then surgically replaces the built-in five-mode array (architect/code/ask/debug/orchestrator) with the project's two-mode universe (backend/frontend) in BOTH runtime bundles — the Node.js extension host (`dist/extension.js`, variable `xV`) and the React Webview UI (`webview-ui/build/assets/index.js`, variable `oa`). The script uses string/backtick-aware bracket matching, creates `.bak` backups once, verifies syntax with `node --check`, scans for residual legacy slugs, and supports a read-only `--check` mode.
- **Documented the Zoo Code patch protocol ([docs/ZOO_CODE_PATCH_PROTOCOL.md](docs/ZOO_CODE_PATCH_PROTOCOL.md)):** explains the two-bundle architecture (patching only the host bundle leaves the UI dropdown showing legacy "DO NOT USE. DEPRECATED." modes), the dynamic default-mode-slug behavior, how to disable extension auto-update in VS Code, post-update procedures, and rollback via the `.bak` files.
- **Opened `.gitignore` for the official script:** the `scripts/` pattern was changed to `scripts/*` with an exception `!scripts/patch-zoo-code.js` so the official ops tool can be committed while still filtering all other `scripts/` leftovers.

## SubFaber v3.14.0 (2026-10-18) — Professional English Changelog + SubMaker-Style Changelog Portal

### 🆕 New Features

- **Rebuilt the changelog portal with a SubMaker-style accordion layout:** every release entry is now a collapsible card with a version badge, a rotating chevron, a "Latest" pill on the current release, category headers parsed from the entry content (New Features / Performance / Improvements / Bug Fixes / Security / Breaking Changes / Removed), and a dedicated "View full release on GitHub" link per version. The first entry auto-expands; all others collapse by default for a clean, scannable history.

### ⚡ Improvements

- **Rewrote the entire changelog history in professional English:** all ~190 release entries from v1.0.1 through v3.13.4 were translated from Malay into clear, user-facing English following the SubMaker changelog conventions — `**Title:** description` bullet format, standardized emoji category headings, and a global audience tone. Internal governance noise (owner-mandate tags, test baselines, pipeline details) was consolidated into concise release notes; the full audit trail remains in the session ledger.
- **Upgraded the changelog panel typography and interaction styling:** clickable full-width headers with focus-visible outlines, animated chevron rotation, hover borders, and a highlighted border on the expanded card, all using the existing theme tokens (light/dark/blackhole/true-dark compatible).

### 🐛 Bug Fixes

- **Fixed the changelog panel failing to render entries:** the category-group renderer referenced a helper scoped inside another function, which threw during the first render and left a "Failed to load changelog" message. The helper was lifted to module scope, and rendering now completes for all entries.

## SubFaber v3.13.3 (2026-10-17) — UX Refresh: "Output Format & Player Compatibility" Card

### ⚡ Improvements

- **Restructured the Output Format & Player Compatibility card:** Mobile Mode is now the first option (the highest-impact choice), Anime Styling (ASS/SSA) second, and Force SRT Output is tucked into a collapsible "Advanced" section that is collapsed by default — keeping advanced options out of the way for new users. All original element IDs were preserved so the existing synchronization logic continues to work unchanged.
- **Rewrote all option descriptions in outcome-first English across all five UI locales (en, es, pt-br, pt-pt, ar):** Mobile Mode now clearly states that a single configuration applies to ALL devices (phone/PC/TV) and that this mode holds requests on every one of those devices; "ASS/SSA Passthrough" was renamed to "Anime Styling (ASS/SSA)" with a friendlier explanation; Force SRT is described as an option for external players (Smart TVs, TV boxes, VLC) that fail to display subtitles, not a requirement for normal Stremio use.
- **Added styling for the new collapsible Advanced block:** a rotating chevron on the summary row, with borders and padding consistent with the existing card theme, plus a new `config.otherSettings.forceSRTAdvanced.label` translation key ("Advanced: Force SRT Output") shipped in all five locales.

## SubFaber v3.13.2 (2026-10-17) — Governance & Operational Cleanup

### ⚡ Improvements

- **Consolidated the backend release-protocol rules into a single source of truth:** the duplicated step-by-step release checklist was replaced with a direct reference to the canonical mandatory commit & release protocol, eliminating drift risk between the two configuration files.
- **Added three new governance clauses to the core agent protocol:** (1) script hygiene — configuration-update scripts must run from the system temp directory or be deleted in the same command chain before any status check; (2) communication-language precedence — the project's standard language policy overrides any IDE default language preference; (3) path resilience — file paths referenced in rules are canonical pointers and must be re-verified if files move.
- **Blocked temporary agent artifacts from ever reaching Git:** the ignore patterns `.tmp-*`, `*.tmp.*`, `.diag.log`, and `.playwright-mcp/` were added to [.gitignore](.gitignore), and 14 stale browser-snapshot artifacts were removed from the working tree.

## SubFaber v3.13.1 (2026-10-17) — Total Overhaul of Agent Mode Definitions & Core Protocol

### ⚡ Improvements

- **Rewrote both agent mode definitions from scratch:** roles were tightened, usage scopes re-clarified, and per-mode instructions were unified into a single inline block. The Trinity agent taxonomy (Agent Preflight / Agent Translation / Agent Inspector), the ban on built-in modes, the 8-step release pipeline, and all system invariants were preserved verbatim.
- **Rewrote the global core agent protocol (+87/−74 lines):** re-affirmed the two-mode universe, verbatim delegation rules, MCP/CLI tool precedence, terminal discipline, and the mandatory commit & release pipeline.

## SubFaber v3.13.0 (2026-10-17) — Removed the Learn Target Languages Feature

### 🗑️ Removed

- **Fully removed the Learn Target Languages feature with no backward compatibility:** the `/learn` addon route was removed from [index.js](index.js); the `learnMode` / `learnTargetLanguages` / `learnOrder` / `learnPlacement` / `learnItalic` / `learnItalicTarget` fields were dropped from the configuration schema ([src/utils/config.js](src/utils/config.js)); learn-mode subtitle processing was removed from [src/handlers/subtitles.js](src/handlers/subtitles.js); and all learn translation keys were removed from the five locale files.
- **Cleaned up the frontend end to end (~460 lines removed):** the Learn Targets card and Quick Setup wizard Step 6 were removed from the UI, along with all learn-mode event listeners, language-grid branches, validation branches, and state/backup fields in the configure page ([public/config.js](public/config.js)), Quick Setup wizard ([public/js/quick-setup.js](public/js/quick-setup.js)), page-state module, subtitle menu (learn chips, tags, and CSS classes), and UI partials.

## SubFaber v3.12.2 (2026-10-17) — Agent Role Upgrade to "Senior" Engineer

### ⚡ Improvements

- **Upgraded both agent role definitions from "expert" to "Senior" Engineer,** adding an explicit clause to always preserve existing code formatting, comments, and structure unless a refactor is explicitly requested. All other mode properties (usage scopes, instructions, permissions, and project source) were left unchanged.

## SubFaber v3.12.1 (2026-10-17) — Hotfix: Trinity Model Parameters Placeholder Language

### 🐛 Bug Fixes

- **Fixed a Malay-language string leaking into the English UI:** the Trinity "Model Parameters" empty-state placeholder now reads "Select a provider and model first to adjust parameters." No changes to form serialization, rehydration, or the server schema.

## SubFaber v3.12.0 (2026-10-17) — Unified Trinity Agent Taxonomy (Agent Preflight / Agent Translation / Agent Inspector)

### 🔄 Breaking Changes

- **Renamed the Trinity agents across all active code, configuration, tests, and documentation:** "Agent A" is now **Agent Translation**, and "Agent B" is now **Agent Inspector**, matching the official taxonomy in [docs/ENGINE_COMPONENT_TAXONOMY.md](docs/ENGINE_COMPONENT_TAXONOMY.md). This is a clean-cut rename with no backward-compatibility layer: the legacy `agentB` configuration block became `agentInspector`, the HTTP provider name `agentb` became `agent-inspector`, and all `AGENT_B_*` environment variables became `AGENT_INSPECTOR_*` ([.env.example](.env.example)). Files were renamed accordingly (`agentBInspector.js` → `agentInspector.js` plus its test files), and every `require()` path and the tracked-test registry were updated.
- **Synchronized all runtime naming with zero behavioral changes:** the `AgentBInspector` class became `AgentInspector`, along with 15 internal constants, 11 telemetry fields, log prefixes (`[AgentB]` → `[AgentInspector]`), and roughly 375 regression-test assertions updated in lockstep. Engine logic, the model hierarchy, the circuit breaker, and the graceful bypass paths were not touched.
- **Historical archives keep legacy names verbatim:** older changelog entries, session ledgers, and plan documents are preserved unchanged as audit history and interpreted through the taxonomy mapping.

## SubFaber v3.11.1 (2026-10-17) — Fresh-State Gate for Trinity Model Parameters

### 🐛 Bug Fixes

- **Fixed Trinity "Model Parameters" showing default values before any provider or model was selected:** on a fresh configuration page, the panel used to render a full generic profile (temperature, top-p, max output tokens, penalties) as if a configuration were already active — even with an empty API key and nothing selected. A placeholder message is now shown until both a provider AND a model are chosen.
- **Fixed the "Reset to Default" handler bypassing the same gate:** a hidden second render path was audited and gated as well, so resetting in a fresh state keeps the placeholder instead of resurrecting the generic profile. A new `.trinity-mp-placeholder` style ships with the theme. The `trinity.<agent>.params` payload contract is unchanged — the gate is render-time only, and a fresh state still sends `{}`.

## SubFaber v3.11.0 (2026-10-17) — Complete Brand Purge: Zero Legacy References

### 🔄 Breaking Changes

- **Replaced every legacy brand reference with the SubFaber name across 71 files / 615 lines:** all four letter-case variants were swapped case-for-case across source code, frontend scripts and partials, service-worker cache names (`subfaber-static-*`), the custom Redis Lua scripts (`subfaberAtomicCacheWrite` / `subfaberAtomicCacheDelete` in [RedisStorageAdapter.js](src/storage/RedisStorageAdapter.js)), localStorage keys, postMessage channel names, Stremio client identity headers, configuration files, all five locales, documentation, and the GitHub issue templates. A final repository-wide search confirmed zero remaining legacy-brand matches.

## SubFaber v3.10.5 (2026-10-17) — Presence/Frequency Penalty Fields in Trinity Model Parameters

### 🐛 Bug Fixes

- **Fixed the Trinity "Model Parameters" panel omitting the Presence and Frequency Penalty fields:** the five core generation parameters (Thinking, Temperature, Top-P, Presence Penalty, Frequency Penalty) are now all rendered for every sampling-capable model. The two penalty descriptors (range −2..2, default 0) were declared across all ten sampling-capable provider profiles in the central capability map ([src/utils/modelCapabilities.js](src/utils/modelCapabilities.js)), so the server-side sanitizer accepts and clamps them instead of silently dropping values sent by the UI. Non-sampling profiles (DeepL, o-series, DeepSeek-thinking) remain clean. New regression coverage locks the contract for all 13 sampling-capable and 4 non-sampling model cases.

## SubFaber v3.10.4 (2026-10-17) — Force-Refresh: Purged the Legacy v3.8.x Service-Worker Cache Trap

### 🐛 Bug Fixes

- **Fixed browsers serving months-old v3.8.x assets after upgrading:** non-incognito browsers were trapped by an old service worker plus stale versioned Cache Storage entries, because the service worker's static-asset handler matched caches globally across all versions. The version bump rewrites the cache-buster query on every asset and renames the versioned cache, forcing the old service worker to yield so users receive the current UI without any manual cleanup.

## SubFaber v3.10.3 (2026-10-17) — Fixed Penalty Input Form Serialization

### 🐛 Bug Fixes

- **Fixed the Presence/Frequency Penalty inputs missing their `name` attributes on the file-translation page:** without them, a native form submission sent an empty FormData for both fields even though the values were present in the DOM. The attributes were added, hardening the form-native contract; the JavaScript serializer path was unaffected.

## SubFaber v3.10.2 (2026-10-17) — Tool Precedence Protocol, Redis Counter Cleanup, Local Redis Integration

### ⚡ Improvements

- **Added a tool-precedence protocol to the agent governance rules:** agents must inventory available tools (MCP servers and native CLIs) before planning any action, must never reinstall or reinvent capabilities that are already provided (e.g. browser automation, web search, documentation lookup, GitHub Actions, Docker), must not author throwaway scripts for tasks those tools already handle, and must fail fast with a minimal probe when a tool appears disconnected. A redundant rules file was removed and its content absorbed into the new protocol.

### 🐛 Bug Fixes

- **Fixed a stale `'0'` size counter left in Redis ([src/storage/RedisStorageAdapter.js](src/storage/RedisStorageAdapter.js)):** the atomic cache-delete script always re-wrote the counter even when it reached zero, leaving a leftover `'0'` string after the last entry was removed. The script now deletes the key at zero; a null read is already treated as 0 everywhere else, so there is no regression. This latent bug only surfaced once the live-Redis integration test was activated — the integration test now runs fully against a local Redis container.

## SubFaber v3.10.1 (2026-10-16) — Core Protocol: Functional-Concern Domain Boundaries & Bilateral Integration Gate

### ⚡ Improvements

- **Strengthened the multi-agent orchestration rules:** domain boundaries are now judged by functional concern rather than folder path (client-side markup, styling, and event handlers embedded in hybrid server files belong to the frontend domain); the backend may not unilaterally ship client-side UI inside page generators; releases require a bilateral two-man integration gate with live browser verification; and an approved plan's delegation steps are binding contracts — a passing Node.js test suite never substitutes for real DOM/browser verification.

## SubFaber v3.10.0 (2026-10-16) — Send-All Doctrine: Unified Generation Parameters Across All Provider Doors

### 🔄 Breaking Changes

- **All five generation parameters (Thinking, Temperature, Top-P, Presence Penalty, Frequency Penalty) are now always sent to every provider door without client-side stripping, dropping, or locking — the provider's own server decides whether to accept, ignore, or reject them.** This enables empirical observation of real upstream behavior:
  - **Gemini ([src/services/gemini.js](src/services/gemini.js)):** sampling parameters are sent for every model family including strict-mode 3.6+; thinking routing is preserved (2.5 → integer `thinkingBudget`, 3.x → `thinkingLevel` enum); topK remains banned (since v1.6.0).
  - **OpenAI-compatible ([src/services/providers/openaiCompatible.js](src/services/providers/openaiCompatible.js)):** `frequency_penalty` is now actually serialized (closing an old gap where it was normalized in config but never sent); frontier-model special-case rules are no longer applied in the request builder.
  - **Anthropic ([src/services/providers/anthropic.js](src/services/providers/anthropic.js)):** the pre-emptive auto-forcing of temperature 1.0 / dropping of top_p while thinking is active was removed — only explicit overrides through the retry path are honored.
  - **Schema & routing:** the validation schema now accepts `presencePenalty`/`frequencyPenalty` (−2..2) ([src/utils/validation.js](src/utils/validation.js)) and passes them through to every OpenAI-compatible door in the provider factory.

### 🆕 New Features

- **Added Presence Penalty and Frequency Penalty fields (range −2..2) to the file-translation Advanced Settings,** plus one-click −/+ stepper buttons on every numeric advanced setting (Thinking Budget, Temperature, Top-P, Penalties, Max Tokens, Timeout, Max Retries) with automatic min/max clamping. Saved penalty values are rehydrated from stored configurations.

### Notes

- The Inspector agent's battle-tested 4-key payload (`{model, messages, stream, temperature: 0.0}`) was intentionally left unchanged.
- Accepted risk (deliberate observation): strict models such as gemini-3.6+, Kimi-k3, or Claude-with-thinking may answer HTTP 400 when receiving previously-stripped parameters — that is exactly the data this change was designed to collect.

## SubFaber v3.9.52 (2026-10-15) — Proxy 401/403 Resilience: Retryable Backoff for Proxy Gateways

### 🐛 Bug Fixes

- **Made 401/403 responses from proxy gateways retryable ([src/services/gemini.js](src/services/gemini.js)):** a translation job previously died instantly on a proxy 403 mid-run even though earlier batches had succeeded with the same key and the error message itself said "out of credit for this model route... retry later". The retry list only covered timeout/network/429/503 — correct for the official Google endpoint, but a false positive for proxies that use 401/403 loosely for transient upstream states (temporary route quotas, downed relays). Now 401/403 on a proxy base URL is retried with exponential backoff (3s/6s/12s + jitter), while the official Google endpoint still fails fast — a genuinely invalid Google key never gets pointlessly retried. Regression coverage locks all three scenarios.

## SubFaber v3.9.51 (2026-10-15) — Basic-Mode Purity: Pre-Flight Phase Exclusive to the Inspector Agent

### ⚡ Improvements

- **Made Basic Mode a pure single-AI engine:** the legacy fallback where the primary translation agent ran its own pre-flight pass was removed. Basic Mode (no Trinity Pro credentials configured) now goes straight to batch 1 with no pre-translation calls at all; theme/terminology context (a Pro feature) no longer leaks into Basic Mode, and the Inspector's circuit breaker no longer cascades onto the primary agent.
- **Cleaned up the logs:** the Inspector's end-of-file summary is no longer printed when the Inspector never ran, removing the misleading empty `0/0 (100% protected)` template from every file. Logs now only speak when the Inspector actually touched a file.

## SubFaber v3.9.50 (2026-10-15) — Fixed the Gemini-Native Door for Custom Primary Providers

### 🐛 Bug Fixes

- **Fixed the `gemini-native` door being ignored on a custom primary provider ([src/services/translationProviderFactory.js](src/services/translationProviderFactory.js)):** a Trinity Translation card configured with a custom base URL and the Gemini-Native door was wrongly routed through the OpenAI-compatible path, sending `POST {base}/chat/completions` to a Gemini-native proxy and dying with 404 MODEL_NOT_FOUND. The door now builds a `GeminiService` (REST v1beta) equally for both the primary and secondary slots; the Trinity-to-provider bridge, SSRF validation, and base-URL sanitization were already correct and unchanged. Regression test E8 locks the routing.

## SubFaber v3.9.49 (2026-10-15) — Trinity Translation Agent → Provider Routing Bridge (404 MODEL_NOT_FOUND Fix)

### 🐛 Bug Fixes

- **Fixed a critical 404 MODEL_NOT_FOUND routing bug ([src/utils/config.js](src/utils/config.js), [public/js/trinity-agents.js](public/js/trinity-agents.js), [public/config.js](public/config.js)):** a Trinity Translation card configured with a non-Gemini provider (e.g. a custom OpenAI-compatible endpoint) was wrongly routed to `provider=gemini` — the factory built a `GeminiService` while `geminiModel` was contaminated with the foreign provider's model name, and Google's endpoint answered 404 twice (countTokens + generateContent), killing the job before the first batch. A four-point root-cause chain was fixed simultaneously: (A) the frontend config patch is now provider-routing-aware — legacy Gemini key/model fields are only set when the Trinity provider is actually Gemini, while qualified non-Gemini providers populate the multi-provider structure instead; (B) the legacy-form bridge is guarded so foreign credentials never get injected into the legacy Gemini inputs; (C) a new server-side bridge in `normalizeConfig()` makes `trinity.translation` the single source of truth for engine routing, generating provider entries without overwriting a user's explicit values, fully backward compatible; (D) the provider factory now builds the correct provider class from the bridge, so `geminiModel` can never be contaminated again. The secondary-fallback block was also changed from replace to merge semantics so the primary provider entry survives when a fallback is active. Seven new regression tests (E1–E7) lock the bridge contract end to end.

## SubFaber v3.9.48 (2026-10-15) — Core Protocol Markdown Style Harmonization

### ⚡ Improvements

- **Harmonized the Markdown formatting of the core agent protocol:** unified list bullets, replaced en-dashes with hyphens, removed excess blank lines, and collapsed a multi-line directive to one line. Purely cosmetic — no semantic changes.

## SubFaber v3.9.47 (2026-10-15) — Core Protocol Consolidation: Process Management Rules Inlined

### ⚡ Improvements

- **Consolidated all agent governance rules into a single core-protocol file:** added the verbatim-mandate / lossless-context-propagation rule (anti-information-loss during mode delegation), a think-before-code deliberation protocol, a process-lifecycle & terminal-discipline section, and the mandatory 8-step commit & release pipeline.

### 🗑️ Removed

- **Removed the separate process-management rules file:** its content was absorbed without redundancy into the consolidated core protocol, eliminating a dual-source-of-truth risk between the two rule files.

## SubFaber v3.9.46 (2026-10-15) — Per-Agent Trinity Model Parameters: Capability-Driven UI

### 🆕 New Features

- **Added a "Model Parameters" sub-accordion to all four Trinity agent slots:** each agent card (Preflight/Translation/Inspector) and the Secondary Fallback sub-card now carries a collapsed-by-default panel whose fields are built dynamically from the frontend mirror of the central capability map ([src/utils/modelCapabilities.js](src/utils/modelCapabilities.js)). Only parameters the selected model actually supports are shown (provider-agnostic — e.g. Gemini 2.5 gets temperature/top-p/thinking budget/max output tokens, strict Gemini 3.x gets thinking level and max output tokens only, Kimi K3's temperature is locked read-only at 1.0, DeepL gets its own translation-format options). The panel includes per-field notes (locked-by-API, sampling-stripped-by-API, thinking-locks-temperature, etc.), a cache-bypass warning when parameters deviate from the agent default, and a "Reset to Default" button. Parameters survive Basic↔Pro mode switches and provider/model changes via non-destructive snapshots.
- **Established the `trinity.<agent>.params` payload contract:** the config patch now emits `params` for each agent slot plus a fourth `trinity.secondary` slot — only fields the user changed from the agent default (empty means the backend's battle-tested defaults apply; locked fields are never sent). Rehydration reads the actual stored params rather than stale DOM values.
- **Added the backend capability layer:** a centralized capability map (13 model families), a normalizer for the four agent slots (with automatic migration of legacy advanced-settings fields), sanitization with range clamping, and automatic cache bypass when parameters deviate (`trinity-params-deviated`).

### ⚡ Improvements

- **Dismantled the three legacy advanced-settings UI blocks (−1,479 lines):** the Advanced Mode toggle, the Gemini-advanced card, and the provider-advanced card were removed; model parameters now live 100% inside the Trinity agent cards, eliminating the Gemini-centric bias and giving parameter control to all four agents equally. The mismatch-retries input moved into the Translation Settings card, all legacy references degrade safely, and Quick Setup resets Trinity to Basic with empty params.

## SubFaber v3.9.45 (2026-10-14) — UI/UX A–Z Master Reorg: Functional Family Cards

### ⚡ Improvements

- **Reorganized the entire configuration page into functional family cards:** every setting now lives in the card it logically belongs to, instead of a sprawling catch-all "Other Settings" pile:
  - The Learn Mode controls moved into the Learn Targets card in the Languages section, with inline progressive disclosure for its order/italic/language options.
  - The "Other API Keys" card was dissolved; the Cloudflare Workers AI and AssemblyAI inputs now sit in an inline accordion directly under the Sub Toolbox toggle.
  - Two new family cards were created — Subtitle Filtering & Discovery (season packs, hide SDH/HI) and Output Format & Player Compatibility (Mobile Mode, ASS/SSA passthrough, Force SRT) — and every `*NoTranslation` variant moved alongside its family.
  - The Advanced Mode toggle moved inside the Translation & AI Parameters card with its content inlined, removing the legacy floating advanced card and all runtime DOM re-parenting.
  - Secondary Fallback spacing was symmetrized for both Basic and Pro modes.
- **Shipped new `config.familyCards.*` translation keys in all five locales** and updated the CSS contract tests for the new spacing.
- **Zero payload breakage:** all JSON field names are unchanged, legacy `?config=` links still load 100%, all functional element IDs preserved with zero duplicates.

## SubFaber v3.9.44 (2026-10-14) — Trinity 4-State DOM Morph: Format/Door, Key Badge & Fresh-State Fixes

### 🐛 Bug Fixes

- **Fixed three side effects that survived the mode-switch state preservation:** switching Basic ↔ Pro no longer clears the Custom Format/Door dropdown (legacy short values now map to the full door options), no longer freezes the API-key badge on "No key" (the badge updates after programmatic fills), and no longer resets the Secondary Fallback state during repopulation. The agent-card DOM is now built once and mode switches only toggle visibility classes — every input value stays 100% intact across switches.
- **Fixed a fresh configuration page auto-selecting 'Google Gemini' + a model with no key entered:** the provider-derivation logic previously matched an empty default provider entry. A provider is now mapped only when an API key or custom base URL actually exists, so a fresh page shows "— Select provider —", "— Select model —", and "No key" cleanly empty.

### ⚡ Improvements

- **Gave the Secondary Fallback sub-card more breathing room** and styled the active Basic/Pro mode tab with the official SubFaber blue gradient, soft-hover inactive tabs, and smooth transitions. Five new regression cases (A9–A13) lock the DOM-morph architecture, fresh-state guard, badge updates, and CSS contract.

## SubFaber v3.9.43 (2026-10-14) — Trinity Non-Destructive Mode Switch: State Preserved Across Basic ↔ Pro

### 🐛 Bug Fixes

- **Fixed critical state loss when toggling Basic ↔ Pro mode:** filling in Provider, API Key, Model, and Secondary Fallback, then switching to Pro and back to Basic, no longer wipes every input back to its placeholder. Three root causes were fixed: (1) a cross-module config reference that silently swallowed an error and always returned null — a live config getter now feeds the Trinity module with a safety net; (2) the mode-toggle handler rebuilt the card DOM without first recording current values — a non-destructive snapshot is now taken before any rebuild, skipping agents whose cards are hidden in the current mode; (3) saving from Basic Mode used to send empty objects for the Pro-only agents, destroying their stored credentials — previous values are now restored for agents without visible cards.
- **Added fallback rehydration for configs storing credentials under `providers.<mainProvider>`:** older config links that predate the Trinity structure now hydrate the Agent Translation card correctly, fixing empty cards on `?config=...` URLs. Twelve regression cases (A1–A8 frontend, B1–B4 backend) lock the contract.

### Preserved

- **Payload shape preserved:** `trinity.{preflight,translation,inspector}` = `{apiKey,format,baseUrl,model,provider,door,isCustom,enabled}`; `geminiApiKey`/`geminiModel`/`geminiKeyRotation*`/`geminiApiKeys`; `multiProviderEnabled`/`secondaryProviderEnabled`/`secondaryProvider`/`providers.<key>` (MERGE); `agentB.{enabled,apiKey,baseUrl,format,model,preflightModel}`. Live Playwright verification confirmed that Basic (provider/key/model/fallback ON+provider+key) → Pro → Basic and Pro (Preflight/Inspector key) → Basic → Pro both preserve 100% of state.

## SubFaber v3.9.42 (2026-10-14) — Secondary Fallback Provider: On/Off Toggle + Premium Card Redesign

### ⚡ Improvements

- **Redesigned the Secondary Fallback sub-card:** the old click-the-header-to-open design was replaced. The header is now always visible with a status chip and an iOS-style on/off toggle in the top-right corner; the provider/key/base-URL/format/model fields hide (not lock) when the toggle is off, and the custom-field smart visibility is unchanged.

- **Premium card styling:** the dashed border was replaced with solid borders, a subtle gradient, soft shadow, a pill status chip (grey OFF / green ON), and a 44×24px toggle switch with keyboard focus rings — fully keyboard accessible.

### 🐛 Bug Fixes

- **Fixed a rehydration race on the status chip:** programmatically setting the checkbox during rehydration does not fire a `change` event, so the ON/OFF chip could stay stale after reloading a saved configuration. The chip is now synced manually in the rehydration path. The payload contract is completely unchanged.


## SubFaber v3.9.41 (2026-10-14) — Trinity Rehydrate Race Fix: Settings Lost on Reconfigure

### 🐛 Bug Fixes

- **Fixed Trinity settings disappearing when reconfiguring an existing config link:** the server stored the `trinity` block correctly (verified against the live session API), but the UI came up empty on reopen. The value-application step bailed out early on a mode mismatch (default Basic vs stored Pro) and relied on a global config variable that was not yet ready during page load, so all agent values were lost. The bug only appeared on reconfigure — a fresh page had a matching mode and never hit the early return. A module-level sync hook now lets the rehydration path pass the real config into the card rebuild, with a re-entrancy guard preventing loops and preventing the mode-toggle handler from overwriting freshly filled cards. Manual Basic↔Pro toggling is unchanged, and the payload schema is untouched.

## SubFaber v3.9.40 (2026-10-14) — Trinity Wrapped in a "Translation API Keys" Parent Card

### ⚡ Improvements

- **Wrapped the Trinity cards inside a "Translation API Keys" parent card:** the API Keys section now mirrors the Languages family structure — Subtitles API Keys and Translation API Keys (the Trinity wrapper) as sibling cards with a single section close at the bottom. The parent card is collapsed by default with a collapse button in the top-right corner, pixel-aligned with the Source Languages card.
- **Fixed a critical duplicate-ID bug:** a duplicated `#trinityRoot` ID (outer container + parent card) caused inverted state and a DOM hierarchy error — one element now carries the ID. Zero payload-contract changes.

## SubFaber v3.9.39 (2026-10-14) — Trinity Cards Match the Languages Family Structure

### ⚡ Improvements

- **Aligned the Trinity agent cards with the Languages family structure:** the "Close section" footer inside the Trinity cards was removed — the API Keys section now has a single close footer at the bottom, with each child card carrying its own top-right collapse button exactly like the Source/Target Languages cards. Clicking the button or the header collapses the card (content hidden, header kept). Zero payload-contract changes.

## SubFaber v3.9.38 (2026-10-14) — Trinity Mode Toggle Inside the Card Family

### ⚡ Improvements

- **Moved the Basic/Pro toggle onto the same card surface as the Trinity agent cards:** the toggle previously sat bare on the root container, visually detached from the agent cards. It now sits above the cards inside one shared card surface. All element IDs and payload contracts are unchanged.

## SubFaber v3.9.37 (2026-10-14) — Trinity Card Footer: Scoped Classes (Duplicate Footer Fix)

### 🐛 Bug Fixes

- **Fixed the Trinity cards hijacking section-level footer classes:** the Trinity cards previously reused the section-level footer classes, making the API Keys section render TWO "Close section" footers. The Trinity card footers now use their own scoped classes with styles copied 1:1 from the section close link, including dark-theme support. Zero payload or serialization changes.

## SubFaber v3.9.36 (2026-10-14) — Trinity Consistency Follow-up: Fonts, Collapse Buttons, English Copy

### ⚡ Improvements

- **Unified the Trinity card typography with the main sections** (same title/description classes and sizes), gave every Trinity agent card a collapse button matching the main sections, and translated all remaining mixed-language Trinity UI copy to full English.

## SubFaber v3.9.35 (2026-10-14) — Trinity Card Parity with Main Cards + Segmented Basic/Pro Toggle

### ⚡ Improvements

- **Upgraded all three Trinity card headers to the main-card standard:** Agent Preflight, Agent Translation, and Agent Inspector now use the same header structure as the main configuration cards, each with a unique theme-aware 32×32 SVG icon, title, subtitle, and full description — closing the visual gap with the 11 main cards.
- **Replaced the Basic/Pro toggle with a segmented control:** accessible radio-group buttons with per-mode labels and hints, 44px touch targets, visible focus rings, and reduced-motion support. The hidden checkbox input is preserved, so all payload contracts are 100% unchanged.
- **Accessibility fix:** the "Basic Mode" / "Pro Mode" labels are now real focusable buttons with properly synced `aria-checked` state, instead of static spans.

## SubFaber v3.9.34 (2026-10-14) — Secondary Fallback Field Order Aligned with the Primary Card

### 🐛 Bug Fixes

- **Aligned the Secondary Fallback field order with the primary card:** the Base URL block moved from last place (after Model) to above Format/Door, matching the primary card's hierarchy: Provider → API Key (+ Test) → Base URL → Format/Door → Model. Applies to both Basic and Pro modes. All field IDs, visibility logic, serialization, and rehydration are unchanged.

## SubFaber v3.9.33 (2026-10-13) — Custom/Proxy Secondary Fallback: Dedicated `custom_secondary` Slot

### 🆕 New Features

- **Added a dedicated `custom_secondary` provider slot:** the scenario Primary Custom + Secondary Custom (two different proxy endpoints) is now supported without data collision — the fallback configuration no longer overwrites the primary's `providers.custom` entry. The slot carries `{ enabled, apiKey, baseUrl, model, door }` and accepts both OpenAI-compatible and Gemini-native doors. The fallback UI shows the Base URL, a Format/Door dropdown, and a free-text model input when the fallback provider is Custom, with legacy `secondaryProvider: 'custom'` configs mapped to the new slot for backward compatibility.

### ⚡ Improvements

- **Validation and normalization accept the new slot** (base URL + model required; API key optional for local LLMs), and the provider factory builds it through the same SSRF-validated custom builder with a distinct provider name for clear fallback logging. The Custom fallback Test button validates through the universal provider-validation endpoint while the config is stored under `custom_secondary`.

## SubFaber v3.9.32 (2026-10-13) — Secondary Fallback Provider Rescue: Trinity Sub-Card

### 🆕 New Features

- **Brought the secondary fallback rescue feature fully back to life inside the Trinity UI:** a collapsible "Secondary Fallback Provider" sub-card in the Agent Translation card now carries an enable toggle, a provider dropdown (excluding the active primary provider), an API-key field with a show/hide toggle, a Test button with green/red validation rings, an auto-populated model dropdown, and a conditional Base URL field for custom providers. Legacy `secondaryProvider*` and `providers.*` values rehydrate into the sub-card on load.

### ⚡ Improvements

- **Reused the existing backend fallback chain with zero schema changes:** the config patch writes the existing multi-provider and secondary-provider fields, so the backend `FallbackTranslationProvider` + `tryFallback()` chain is 100% preserved. Legacy multi-provider DOM elements and dead toggle functions were removed; provider patches now deep-merge so other providers' keys are no wiped on save; and a hardcoded fallback model name was purged in line with the v3.9.31 hardcode purge.

### 🐛 Bug Fixes

- **Fixed the fallback being silently disabled by the config normalizer:** the provider patch now includes `enabled: true`, without which the normalizer forced `enabled: false` and the factory skipped fallback setup with "not fully configured". Also fixed a `ReferenceError` on a deleted legacy variable declaration — the read now sources from the current config.

## SubFaber v3.9.31 (2026-10-13) — Hardcode Purge: Dynamic 3-Tier Inspector Injection + Graceful Bypass

### ⚡ Improvements

- **Purged all static default model names from the source code:** the models previously hard-coded as defaults during the early testing phase were removed, closing the technical debt from before the Trinity web UI existed and letting user configuration fully drive agent selection.
- **Introduced a dynamic 3-tier preference hierarchy for the Preflight and Inspector phases:** (1) user web-UI configuration (Trinity cards and the direct agent block, highest priority); (2) server environment fallback (the Inspector/Preflight environment variables plus new alias variables); (3) no values at all → a silent bypass mode.
- **Made missing credentials non-fatal (graceful bypass):** an unconfigured Preflight or Inspector phase skips itself with a single info log and zero network calls — the primary translation is released directly without a post-translation audit. Per-phase enable flags let users activate only one of the two phases, and the environment documentation was rewritten without any real key values.

## SubFaber v3.9.30 (2026-10-13) — VideoLingo-Grade Persona & Reflect-in-One-Pass (Primary Agent Prompt)

### ⚡ Improvements

- **Upgraded the primary translation agent's persona to a professional Netflix/VideoLingo-grade subtitle translator** — fluent in both the source and target languages and their cultures, with deep understanding of slang, humor, metaphor, and character subtext. The two sacred mandates are preserved: slot/ID parity, and native-speaker cinema-grade sentences.
- **Added a `<translation_principles>` block:** idiomatic fidelity (meaning and emotional impact over word-for-word literalism) and natural conversational flow (casual, concise dialogue that follows real human speech rhythm).

- **Added the VideoLingo reflect-in-one-pass technique inside a single API call:** the model mentally reviews its direct-translation draft, evaluates fluency as a native speaker, polishes it to cinema grade, and outputs only the final result — drafts and thinking text are forbidden. Speed and token cost are fully preserved, and the XML integrity contract (slot/ID anchors, preserve rules, batch size, and the Inspector's audit) was untouched.

## SubFaber v3.9.29 (2026-10-11) — Dynamic Base URL Injection: User Config → GeminiService

### 🆕 New Features

- **Per-user Base URL injection into the Gemini service:** a Base URL entered in the web UI (Custom/Proxy with the Gemini-native door, stored as `trinity.translation.baseUrl`) now flows into every translation request — one user's configuration no longer depends on a global server `.env`, making the deployment multi-user/multi-config friendly.

### ⚡ Improvements

- **Three-layer URL precedence:** per-user UI setting → server environment fallback → the official Google endpoint. Values pass through a sanitizer (trailing slashes, duplicated `/v1beta` segments, and auto-appended `/v1beta` for root-form gateways). The new `geminiBaseUrl` config field normalizes from the direct field or the Trinity translation slot with light SSRF sanitization (http/https schemes only), and the user's Base URL is injected across every translation path — primary provider, direct and fallback instances, and every API-key rotation.

## SubFaber v3.9.28 (2026-10-11) — Hotfix: Stream-Path Circular JSON, Root-Form Proxy Base URL, Misconfiguration Guard

### 🐛 Bug Fixes

- **Fixed a `Converting circular structure to JSON` error swallowing the real 400 response:** on the streaming path, the error payload is a circular ReadableStream, and stringifying it threw a TypeError that replaced the original 400 error message throughout the translation engine. A try/catch with a plain-text fallback restores the diagnostic payload without masking the original error.
- **Root-form proxy base URLs are auto-completed:** setting the base URL to a gateway's bare root domain now appends `/v1beta` automatically, so the invalid `.../models/{model}:generateContent` URL is never produced.
- **Added a misconfiguration guard (proxy key sent to the official Google endpoint):** log forensics revealed the real production 400 cause — a gateway `sk-` token sent to `generativelanguage.googleapis.com` because the base URL was unset, making Google reject every endpoint with `API_KEY_INVALID`. The constructor now emits a clear warning before the first request can fail.

## SubFaber v3.9.27 (2026-10-11) — Gemini Native 400 Fixes: Debug Payload, Base-URL Sanitizer, Bearer Auth for Proxies

### 🐛 Bug Fixes

- **Full 400 response bodies are now logged:** every catch block for `countTokens`, model listing, `generateContent`, and `streamGenerateContent` prints the full error payload to the server console on HTTP 400 — the central handler previously hid response data, making the real proxy-gateway rejection cause invisible in production terminals.
- **Base URLs are sanitized before use:** trailing slashes and duplicated `/v1beta` suffixes are cleaned up, eliminating the overlapping `.../v1beta//models` / `.../v1beta/v1beta/models` URLs that gateways reject with 400. Duplicate `models/` prefixes in model IDs are collapsed as well.
- **countTokens failures no longer block translation:** the `:countTokens` and `/models/{model}` endpoints are frequently unsupported by third-party proxies; both paths already degrade silently to fallbacks (local token estimation / conservative limits) and now also print the 400 payload for diagnosis — translation continues uninterrupted.
- **`Authorization: Bearer` header for proxy gateways:** when the base URL is a custom/proxy host (not `googleapis.com`) and the key starts with `sk-`, requests send `Authorization: Bearer <key>` alongside `x-goog-api-key`, avoiding auth rejection by gateways that expect the Bearer scheme.


## SubFaber v3.9.26 (2026-10-11) — Primary Agent Prompt: "streaming-grade" → "cinema-grade"

### ⚡ Improvements

- **Raised the language-quality bar in the primary agent's prompt:** the Style directive now asks for "cinema-grade" quality instead of "streaming-grade". A single-phrase lexical change that raises the expected translation output ceiling to theatrical level; every other clause (anti-calque, character voice preservation, no injecting titles into empty names) is unchanged.


## SubFaber v3.9.25 (2026-10-11) — Hotfix: Save Failed with "Please select a Gemini model" Despite a Trinity Model Being Selected

### 🐛 Bug Fixes

- **Fixed a production bug reported by a user:** Save Configuration failed with "Please select a Gemini model" even though a model was selected on the Trinity Agent Translation card. Root cause: the form builder read the model from the legacy hidden Gemini dropdown (empty behind the Trinity UI) and then overwrote the value the Trinity module had already collected into the config — and the validation read the same legacy dropdown, so both paths failed together. The API key was unaffected thanks to the existing key bridge, but no equivalent bridge existed for the model.
- **Added a Trinity model bridge mirroring the API-key bridge:** the form builder now reads `trinity.translation.model`, injects the value into the legacy dropdown as an option when missing (so validation reads the same value), and prefers the Trinity model over the legacy one. A TDZ ordering bug caught by E2E before push was also fixed by moving the bridge after the key-bridge block.


## SubFaber v3.9.24 (2026-10-11) — Trinity Phase V: Lock/Eye Icons & Green/Red Rings on the Primary Key Field

### ⚡ Improvements

- **The key-visibility icon is now a lock when masked and an eye when revealed,** swapping automatically on click — on the primary API-key field and every Additional API Key row, consistent with the legacy SubFaber style. The generic eye-slash variant was removed entirely.
- **Green/red validation rings are now applied to the primary key field too:** validation paints a solid green ring (`.is-valid`) when the key is valid and a solid red ring (`.is-invalid`) when invalid or on network error, with both classes cleared automatically on retyping.

### 🐛 Bug Fixes

- **Fixed the status rings not applying to the primary key input:** the CSS selector was raised to a higher specificity level with `!important`, because the theme stylesheets set generic input borders with their own `!important` at the lower level. The primary key field's rings are now pixel-identical to the Additional API Keys rows.


## SubFaber v3.9.23 (2026-10-11) — Trinity Phase IV: Per-Key Test Buttons, Green/Red Status Borders, SVG Eye Icons

### 🆕 New Features

- **Added a Test button to every Additional API Keys row:** each row is now `[Key input] + [Eye button] + [Test ✓ button] + [Remove × button]`. The test posts to the universal `/api/validate-provider` endpoint with the agent card's full context (provider, door, custom base URL). While testing, the button shows a disabled spinner; a valid key turns the input border solid green with a ✓ icon, an invalid key turns it red with an ✕ icon plus an "Invalid API key" toast, and an empty key is marked invalid immediately without a network call. The border styles use `!important` to override the theme's generic input styling.

### ⚡ Improvements

- **Professional SVG eye icons replaced the monkey emoji:** a helper renders eye/eye-slash SVGs with `currentColor` strokes, used on the primary API-key field and every additional key row; all eye/monkey emoji were removed from the DOM entirely.
- **Unified the terminology to "Test":** the agent card's primary validation button label changed from "Validate" to "Test", matching the original SubFaber standard. Compact legacy-style 32×32 icon buttons with hover and disabled (spinner) states keep the rows tidy.


## SubFaber v3.9.22 (2026-10-11) — Trinity Phase III: Smart Key Deduplication, Per-Row Eye Buttons, Button Polish

### 🆕 New Features

- **Smart key deduplication in the Trinity bulk-import modal:** the import callback filters keys before adding rows — duplicates of the primary API key, keys already in the Additional API Keys list, and duplicates within the paste itself are all excluded. Only unique keys are imported (e.g. 89 pasted with 1 matching the primary → 88 imported). The modal shows a green "Imported X keys · Y duplicates filtered out." status, stays open after a successful import with the textarea cleared (preventing accidental double-imports), and resets its status classes on close.
- **Visibility (eye) toggle on every Additional API Keys row:** masked `password` inputs with an eye-icon button before the remove (×) button, toggling between hidden/visible with a dynamic `aria-label`, consistent with the primary API-key field.

### ⚡ Improvements

- **Professional polish for the four key-management buttons:** "+ Add Key" and "Bulk Import…" now use modern secondary-button styling, and the modal footer got a neutral Cancel button plus a brand-blue primary Import button with soft shadow and clear hover states.


## SubFaber v3.9.21 (2026-10-11) — Trinity Phase II: Model `<select>` Restored + Working Bulk-Import Modal

### ⚡ Improvements

- **Restored the Model field as a standard `<select>` dropdown** with a clean "— Select model —" placeholder: options are deduplicated with `models/` prefixes stripped, and a stored value missing from the current catalog is preserved as an extra option so rehydration always sticks. The model value continues to sync to the config payload (`trinity.*.model` + `geminiModel`).

### 🐛 Bug Fixes

- **Fixed the Trinity "Bulk Import…" button doing nothing:** the button referenced a global API that never existed (the legacy modal targeted a DOM list hidden by the Trinity UI, and the bulk-import script exported only a parser with no UI). A new dynamic bulk-import modal is now generated inside the Trinity module — overlay + paste textarea + status + Import/Cancel buttons, closable via Escape or overlay click, reusing the zero-network key parser (AIzaSy / AQ. / sk- patterns), with the Import button re-cloned on every open to prevent listener pile-ups. Every imported key flows straight into Additional API Keys rows and is collected as `geminiApiKeys`. The stale model-input CSS block was replaced with the modal styles.


## SubFaber v3.9.20 (2026-10-11) — Trinity Phase I: Custom Field Order, Searchable Model, Key-Rotation Restoration

### 🆕 New Features

- **Custom/Proxy field ordering:** the DOM hierarchy is now Provider → API Key + Validate → Base URL → Format/Door → Model (Model always last). For official providers, Base URL and Format stay hidden (smart visibility preserved).
- **Searchable/editable Model input:** the Model field was upgraded from a rigid `<select>` to a text input with a datalist — users can type to filter the model list in real time or enter any custom model name manually, with the value syncing straight to the config payload.
- **Restored the Gemini key-rotation UI** (only when the provider is Google Gemini): an "Enable Gemini API key rotation" checkbox, a per-batch/per-request rotation frequency selector, and a dynamic Additional API Keys list with individual add/remove buttons and a "Bulk Import…" button that reconnects the bulk-key-import modal. Rehydration restores the toggle, frequency, and keys from the saved config, with the key list cleared beforehand to prevent duplication on repeated rehydrations.

## SubFaber v3.9.19 (2026-10-11) — Support for the Latest 'AQ.' Gemini Key Format

### 🆕 New Features

- **Support for the latest Google AI Studio key format (`AQ.`)** in the key detector: both the dotted form (`AQ.Ab8...`) and the non-dotted form are now detected as Gemini-native keys — previously an AQ. key on a versionless custom endpoint fell through to the OpenAI default (the wrong door). Existing precedence is preserved: `AIza` still wins, `sk-ant-` maps to Anthropic, and generic `sk-` keys still fall through to the base-URL/model heuristic. New test coverage confirms both AQ. forms, the intactness of the older formats, and that broken AQ-like strings do not match.
- **Key-rotation audit (status report for the upcoming frontend phase):** the whole rotation engine (array storage, Redis/in-memory round-robin selection, per-batch/per-request modes, bulk import) was audited as intact and fully functional — the frontend could remap the rotation UI directly onto the existing schema with zero backend changes.

## SubFaber v3.9.18 (2026-10-11) — Hotfix: ReferenceError in the /v1 Gemini Catalog Override

### 🐛 Bug Fixes

- **Fixed a production `ReferenceError: agents is not defined` in the Gemini catalog override:** a block-scoped `agents` variable was referenced by a helper defined before its block, throwing instantly and forcing the static 6-model emergency fallback on every validation. The agents object is now passed as an explicit parameter through the entire call chain — zero cross-block closure references. A new regression test replicates the exact scoping structure to prove the fix.

## SubFaber v3.9.17 (2026-10-11) — Fixed: probeDoor Delegation for the /v1 Catalog Override

### 🐛 Bug Fixes

- **Fixed custom-provider validation on `/v1beta` still falling back to the 6-model emergency list:** the catalog-override helper built a manual axios call that suffered parsing failures (the OpenAI `res.data.data` shape was not read correctly) or timeouts, returning an empty array and triggering the static fallback. The helper now fully delegates to the battle-tested probe path (stable since v3.9.8: OpenAI response parsing, timeouts, HTTP/HTTPS agents) and then filters for Gemini models. Catalog-override failures are no longer silent — an explicit error is logged, and the emergency list only triggers when the probe fails completely.

## SubFaber v3.9.16 (2026-10-11) — Proactive /v1/models Override: Full Dynamic Gemini Catalog for the Gemini-Native Door

### ⚡ Improvements

- **Model listing no longer relies on `/v1beta/models` at all:** for validation purposes, the full live catalog (including newer models) is fetched directly from `GET {base}/v1/models` (rewriting `/v1beta` → `/v1` with a Bearer header) through a new helper, tightly filtered for Gemini models, then cleaned and sorted A-Z. Precedence: (1) the proactive `/v1/models` catalog; (2) the existing `/v1beta` list if healthy; (3) the 6-model emergency list — strictly a last resort when both endpoints fail completely. The runtime translation protocol is unchanged (`gemini-native` generateContent path).

## SubFaber v3.9.15 (2026-10-11) — Fixed: Gemini-Native Door Now Returns a Clean A-Z Gemini List

### 🐛 Bug Fixes

- **Fixed the gemini-native door still returning raw unsorted data (deepseek/kimi/glm) with zero Gemini models:** three causes were corrected: (1) a duplicated second network probe was removed — its failure was swallowed by an outer try/catch, letting the broken raw list through without recovery; the helper now reuses the primary probe's models with zero repeat calls; (2) the filter was widened from `startsWith('gemini')` to `includes('gemini')` to catch names like `google-gemini-exp`; (3) the emergency list was expanded to 6 models. The clean-and-sort step now runs on every custom-door response (including gemini-native), so the Gemini Native door never displays deepseek/kimi/glm when Gemini models were successfully obtained.


## SubFaber v3.9.14 (2026-10-11) — Smart Model-List Sanitization + Broken Gemini-List Recovery

### ⚡ Improvements

- **Model lists from custom providers are now cleaned and sorted:** non-text/non-chat models (embedding, video, image, audio, music, and specific generative-media keywords) are filtered out — New API-style proxies can return 300+ raw unsorted models — then deduplicated and sorted A-Z.
- **Smart Gemini fallback for broken `/v1beta` model listings:** some proxy gateways return only test adapters (deepseek/kimi/glm/gpt/qwen) and zero Gemini models on `/v1beta/models` even though `:generateContent` fully supports every Gemini model. When the validated door is gemini-native but the list contains no Gemini models, the system tries `GET {base}/v1/models` with a Bearer header and filters for Gemini-only models, falling back to a standard 5-model list if nothing is found. A recovery failure never cancels the validation itself.

## SubFaber v3.9.13 (2026-10-10) — Trinity Phase H: Reactive URL-to-Door Mapping + resolvedDoor Sync

### ⚡ Improvements

- **The Format/Door dropdown now reacts to the Base URL in real time:** typing or pasting `/v1beta` auto-switches it to Gemini Native, and `/v1` (non-beta) to OpenAI-Compatible. Active only for Custom/Proxy providers, fires once per input without a persistent watcher, and never disturbs a manual choice made afterwards.
- **After a successful validation, the resolved door is synced back to the dropdown,** so the user sees the actual door the backend verified (e.g. a `/v1beta` proxy with an `sk-` key → `gemini-native`).

### 🐛 Bug Fixes

- **Fixed a silent format-override regression found in integration audit:** the Custom-path config patch maps the full door values back to the legacy short format values before sending, preventing the key detector's normalizer from silently discarding manual overrides (`'auto'` is preserved for backend auto-detection).

## SubFaber v3.9.12 (2026-10-10) — Fixed: Custom /v1beta + sk- Key Failed Validation (Strict URL Precedence + Expanded Dual-Door)

### 🐛 Bug Fixes

- **Fixed a custom `/v1beta` endpoint with an `sk-` key failing validation with 401:** two causes were corrected: (1) **strict URL precedence** — URL path hints now absolutely win over key-format detection, so the `/v1beta` branch resolves to gemini-native and never reaches the key detector that would scream openai for an `sk-` key; the detector is only consulted when the URL carries no version hint; (2) **expanded dual-door probing** — 401/403 are now treated as retryable alongside 404/400, because modern proxy gateways return 401/403 when the auth header uses the wrong protocol (Bearer sent to a Gemini endpoint, or vice versa), not because the key is genuinely bad. The opposite door is tried automatically, and a genuine key failure is only declared when BOTH doors fail.

## SubFaber v3.9.11 (2026-10-10) — Self-Healing Validation: Smart URL Heuristics + Dual-Door Probing for Custom Providers

### 🆕 New Features

- **Smart URL heuristics for custom providers in auto mode:** trailing-slash sanitization plus path-based door detection — `/v1beta` → gemini-native (e.g. Gemini proxy endpoints), `/v1` (non-beta) → openai-compatible (New API/One API proxies), and no URL hint → the original key-format detection fallback (AIza → gemini-native, generic `sk-` → openai-compatible).
- **Dual-door probing with auto-fallback:** when the primary door fails with 404/400 (endpoint doesn't exist), the validation automatically tries the opposite door (openai-compatible ↔ gemini-native); if the URL has no version segment and both fail, it tries appending `/v1/models`. The response now returns a `resolvedDoor` field (the winning door) whenever automatic detection occurred, letting the frontend display the actual door without manual selection. Six new tests cover the self-healing contract, URL heuristics, key-detector fallback, retryable predicates, and versionless detection.

### ⚡ Improvements

- **Refactored the validation dispatcher:** the per-door probe logic moved into a shared helper reused by the primary and fallback paths, and every URL variation still passes through the SSRF gate before any network call.

## SubFaber v3.9.10 (2026-10-10) — Fixed: Custom Provider Fields Not Appearing in the Trinity UI

### 🐛 Bug Fixes

- **Fixed selecting "Custom / Proxy" failing to show the Base URL and Format/Door fields.** The backend integration audit found two root causes: (1) **listeners never attached (detached-DOM race)** — the cards were rendered before the Trinity root was inserted into the document, so the wiring helpers found NULL elements and returned early, leaving zero change/input/validation listeners (only the eye button worked because it was wired through a closure). The mount order was reversed so the root is inserted before rendering. (2) **CSS specificity override** — clearing the inline display style does not beat the CSS rule hiding custom-only fields; the visibility function now explicitly sets `'grid'` to show and `'none'` to hide.

## SubFaber v3.9.9 (2026-10-10) — Protocol: Monotonic Test-Baseline Rule

### ⚡ Improvements

- **Rewrote the test-baseline rule from static numbers to a monotonic baseline:** the invariants remain 0 FAIL / max 1 SKIP (live Redis), and the total test count must be monotonic (never below the latest recorded baseline without the owner's explicit written approval). This prevents stale numbers from fossilizing in the mode instructions. Zero code changes.

## SubFaber v3.9.8 (2026-10-10) — Universal Provider Validation Endpoint + Trinity Phase F: Universal Validate Button

### 🆕 New Features

- **Added `POST /api/validate-provider`,** a universal validation endpoint replacing the Gemini-only `/api/validate-gemini`. A three-door dispatcher handles gemini-native (`x-goog-api-key` header, models filtered by `generateContent` support), openai-compatible (Bearer auth, `data[].id` extraction), and anthropic-messages (`x-api-key` + version header). Official providers take their base URLs from the provider registry; custom endpoints pass through SSRF validation before any network call. Standardized responses distinguish provider auth failures, upstream 5xx (→ 502), and invalid input (→ 400), all behind a rate limiter with no-store headers. A new regression suite (9 tests) locks the endpoint contract, registry units, three-door model extraction, and error-status classification.

### ⚡ Improvements

- **The Trinity Validate button now calls the universal endpoint:** a valid key paints a green "Valid ✓" badge and auto-fills the model dropdown from the returned models; an invalid key paints a red badge with the error; network failures show "Failed". Non-JSON responses are safely handled.

## SubFaber v3.9.7 (2026-10-10) — Trinity Phase E: Card Redesign + Dynamic Provider Registry Integration

### ⚡ Improvements

- **Rewrote the Trinity cards with an industry-standard layout:** Row 1 the Provider dropdown (16 official providers + Custom/Proxy at the end), row 2 the API key with a single "Validate" button (the confusing separate "Load" button was removed — the model list loads automatically on successful validation), row 3 the Model dropdown. The provider list integrates the registry endpoint dynamically with caching plus a static 16-provider fallback if the network fails.
- **Smart visibility (hide ≠ delete):** the Base URL and Format/Door fields are hidden for all official providers and shown only when Custom/Proxy is selected — casual users never see technical settings they don't need.
- **New payload contract:** `trinity.{agent}` now carries `{ apiKey, format, baseUrl, model, provider, door, isCustom, enabled }`, with the official-provider format derived from the door through a mapping to the legacy short values, preventing silent override discards. Rehydration is provider-aware — stored values (including legacy Gemini credentials and formats) restore into the dropdowns without stale values.

## SubFaber v3.9.6 (2026-10-10) — Engine Split: Pure Google Gemini Native + Universal LLM Provider Registry (16 Providers)

### 🔄 Breaking Changes

- **`src/services/gemini.js` is now 100% pure Google Gemini Native** (the official AI Studio REST v1beta endpoint): every piece of hard-coded proxy logic was removed — automatic `sk-` key-type detection, the static proxy URL and env override, the proxy model lists and availability warnings, the proxy model-limit interception, provider-route tagging, and the Bearer header (now always `x-goog-api-key`). Private proxies are now supported exclusively through the Custom Provider (user base URL + existing SSRF validation). System invariants were preserved: `systemInstruction` stays a top-level field, the 3.x sampling ground truth, `thinkingBudget` (0/-1), and the topK ban.
- **Added a centralized provider registry ([src/utils/providerRegistry.js](src/utils/providerRegistry.js)):** 15 official global providers plus Custom/Proxy — Google Gemini (gemini-native), OpenAI, Anthropic (anthropic-messages), DeepSeek, Groq, Mistral, xAI/Grok, OpenRouter, Together AI, Cerebras, SambaNova, Perplexity, Moonshot/Kimi, Zhipu/GLM, and Qwen (all openai-compatible), plus Custom (free-form base URL + manual door choice). A read-only `GET /api/providers/registry` endpoint serves the immutable snapshot to the frontend with no credentials involved. Regression tests were rewritten to the native contract: `sk-` keys are no longer treated as proxy keys, zero proxy references remain in the source, and the registry test covers all 16 providers' doors, base URLs, and immutability.

## SubFaber v3.9.5 (2026-10-10) — Fixed: Trinity UI Fully in English + Card Placement (Subtitles API Keys Stays on Top)

### 🐛 Bug Fixes

- **Translated all remaining Trinity UI strings from Malay to full English,** matching the existing configure-page conventions — mode toggle labels, placeholders, badges, aria-labels, dropdowns, and all three agent card subtitles. The Trinity root is now inserted after the section grid so the Subtitles API Keys card stays on top as before, with the Trinity cards below it.

## SubFaber v3.9.4 (2026-10-10) — Two-Man Integration Gate Protocol

### ⚡ Improvements

- **Formalized the two-man integration gate in the agent governance rules:** the frontend role is strictly forbidden from running tests, committing, or pushing, and must hand over to the backend with a structured report after every UI change. The backend release pipeline gained a mandatory step-0 frontend integration audit (payload serialization, rehydration and state persistence, race conditions, DOM lifecycle timing) and file staging was tightened to explicit file lists. The backend role holds sole release authority with a mandatory integration review before the release pipeline, and mode violations now trigger an immediate handover instead of a passive flag.

## SubFaber v3.9.3 (2026-10-10) — Fixed: Trinity UI Failed to Mount (insertBefore Anchor Not a Direct Child)

### 🐛 Bug Fixes

- **Fixed a silent Trinity UI mount failure (`NotFoundError: insertBefore`):** the anchor card in the page structure is nested deeper than expected and is not a direct child of the section, so the insertion failed quietly. The anchor is now resolved defensively (first direct child matching the criteria, with a fallback insertion at the start of the section). Verified end to end in a live browser: the cards mount, the Basic (1 card) / Pro (3 cards) toggle works, the real-time key-format badge appears, and the legacy Gemini card stays hidden.

## SubFaber v3.9.2 (2026-10-10) — Conditional Graphify NO-OP Protocol + Pipeline Typo Fix

### ⚡ Improvements

- **Made the code-topology sync step conditional:** the graph update now only runs when the graphify runtime is present and its output directory exists — otherwise it is logged as an immediate no-op, with a hard ban on generating ad-hoc runner scripts or temporary files as workarounds. A duplicated-number typo in the release-pipeline rule header was also fixed.

## SubFaber v3.9.1 (2026-10-10) — Universal Release Protocol: Mode Instructions & Core Protocol Sync

### ⚡ Improvements

- **Synchronized the release protocol across both mode definitions and the core protocol:** the mandatory 8-step release pipeline (version bump → changelog → cache-buster → lint/tests → topology sync → session ledger → commit/push → CI verification) now applies to every commit — backend, hotfix, and frontend handovers alike — as an atomic release event with isolated commits strictly forbidden. Session-continuity rules were also restructured so the ledger is read first after any context reset or condensation.

## SubFaber v3.9.0 (2026-10-10) — Tri-Door Surgery: Three API Format Doors for the Trinity Engine

### 🆕 New Features

- **All three Trinity agents (Preflight / Translation / Inspector) can now use any of three API format doors,** where Preflight and Inspector were previously locked to the OpenAI door only:
  - **Key detection** auto-detects the format from the API key / base URL / model (strong prefixes: `AIza` → Gemini, `sk-ant-` → Anthropic; safe OpenAI-compatible default; manual override always wins; decisions carry their source for transparent logs).
  - **Gemini door** — native REST with `systemInstruction` top-level, generation config per the model-family ground truth, and a default low thinking level.
  - **Anthropic door** — Messages API with a top-level system channel, mandatory max-tokens clamped at 64,000, and temperature/thinking constraints preserved.
  - **OpenAI door** — the battle-tested agent payload and SSE watchdog preserved exactly; the existing production path is 100% unchanged.
  - A per-agent `format` setting (`'auto'` default plus an environment override) with channel delegation and sourced logging; 33 new regression tests cover the detector and all three doors' payloads.

- **Trinity UI — dual-mode toggle + modular cards:** Basic Mode shows a single Agent Translation card (with the legacy batch formula), while Pro Mode shows all three modular agent cards. Cards share a uniform anatomy — key input with show/hide, a real-time format-detection badge, a Format/Door dropdown, a model dropdown, an editable base URL for proxy routes, and a Test Key button. The legacy hard-coded Gemini form and the beta multi-provider block were hidden (inputs kept in the DOM for save compatibility), and three critical integration races found in backend review were fixed (payload precedence, rehydration order, and mode-toggle sync with the stored `trinity.mode`).

### 🐛 Bug Fixes

- **Zero regression on the existing production path:** the OpenAI format (auto-detect default) continues to inherit the provider class 1:1 — the universal battle-tested payload, SSE watchdog, model hierarchy, circuit breaker, and phased timeouts are all preserved.

## SubFaber v3.8.42 (2026-10-09) — Fixed: 1:1 Gemini Retry-Backoff Parity Across All Providers

### 🐛 Bug Fixes

- **Fixed "37ms for 3 retries" — the forensic smoking gun that killed a 69%-complete job:** live logs showed a transient HTTP 502 on batch 10 of 13, and the custom provider's retry loop fired all 3 attempts within 37ms with zero delay, killing a translation that was already 69% done. Gemini alone had exponential backoff (3s → 6s → 12s with anti-thundering-herd jitter); every other provider had none. All providers now share the exact same setup:
  - **A single source of truth for the backoff formula** ([retryBackoff.js](src/services/providers/retryBackoff.js)): `delay = base × 2^attempt` (3s default, matching Gemini), jitter `0.8 + random()×0.4`, a 50ms floor, and config precedence `options.retryBackoffBaseMs` > environment > default. An explicit `0` disables the delay (for tests/CI) and is distinguished from a missing value that falls back to the default.
  - **Both retry loops (streaming and non-streaming) of the OpenAI-compatible family** (OpenAI/xAI/DeepSeek/Mistral/OpenRouter/Cloudflare Workers/Custom) now await the backoff before retrying — the forensic 502 path went from 37ms to 3s/6s/12s. The Anthropic and DeepL retry loops received the same backoff. GoogleTranslate already had its own exponential backoff since the beginning and needed no patch.
- Eight regression tests lock the parity contract: precedence chain, exponential growth with floor, delayed retry loops for all patched providers, legacy behavior when the base is explicitly zero, and a line-by-line formula parity check against Gemini.

## SubFaber v3.8.41 (2026-10-07) — Phase H: Pre-Flight System/User Prompt Split

### ⚡ Improvements

- **The Pre-Flight prompt is now split into system and user channels:** the static instructions (role, decision discipline, fact-vs-inference rules, task, input format, JSON schema, final checks) are sent as the system channel, while the dynamic SRT input goes as the user channel. Empirical ground truth (9 model calls on a real drama SRT, same prompt otherwise): terminology Jaccard rose 0.47 → 0.72, null-rate spread narrowed from 20 points to 7, pollution stayed at zero, and the provider's prompt cache now activates on the system channel (~8k cached tokens).
- **The OpenAI-compatible request builder now sends `messages` as `[system, user]` when a system prompt exists** — benefiting both the Inspector pre-flight path and the legacy primary-agent fallback (fixing an old bug where `systemPrompt` was accepted but never sent). The battle-tested 4-key payload stays untouched: `stream: true`, `temperature: 0.0`, no max-tokens or reasoning-effort fields. Eight regression tests lock the split contract end to end.

## SubFaber v3.8.40 (2026-10-07) — KNP Surgery: Pre-Flight Prompt Realigned to the Netflix KNP Doctrine

### ⚡ Improvements

- **Fully realigned the Pre-Flight prompt with the industry-standard Netflix KNP (Key Names and Phrases) doctrine** after a ground-truth audit:
  - **Surgery #1 (root cause of terminology pollution):** the old instruction that character titles/honorifics MUST be locked in the terms list was removed — the honorific matrix now points exclusively at the characters pillar. Forensics proved the old directive leaked character names into the terms vocabulary.
  - **Surgery #2 (KNP categories):** terms are now "the vocabulary of the story world ONLY... anything that is NOT a person", each carrying a new `type` field (location/organization/object/technical/phrase), with an explicit ban on human names as terms.
  - **Surgery #3 (contradictory mandates):** the canonical address matrix no longer references the terms pillar — it stands alone on the characters pillar, eliminating the contradictory dual instructions that caused null-rate variance.
  - **Surgery #4 (Inspector enforcement):** a seventh violation type, TERM, was added — locked-term deviations can now actually be reported (previously the locked terms were injected with no reporting channel), spanning the crime taxonomy, inspector output contract, and engine telemetry.
  - **Surgery #5 (primary-agent labels):** both formatters render a category tag on every term plus a "Technical Glossary" header, making locked terms an explicit instruction to the translation agent.
- **Regression suite updated:** six old anchors realigned and three new tests added (KNP terms contract, TERM violation definition, TERM crime parsing), all red-before/green-after.

## SubFaber v3.8.39 (2026-10-07) — Fixed: Two Engine Bugs from the Second Deep Scan

### 🐛 Bug Fixes

- **Fixed the auto-chunk second half losing its context:** the context for the second half of an auto-chunked file was rebuilt by hand and silently dropped the forward-looking window and the Pre-Flight terminology bible. A single shared context builder now handles both the normal and auto-chunk paths — the first half's translation is mapped as prior memory, and the second half of heavy files is no longer translated blind.
- **Fixed the Inspector's crime-retry prompt breaking the anchor contract:** the `CRITICAL SEMANTIC ALERT` warning is now inserted BEFORE the `<answer>` block instead of appended at the end, keeping the `<s id="N">` anchor as the final token of the retry prompt and preserving the preamble-scrubber and Gemini prefill contracts. Legacy prompts without an `<answer>` block keep the old append behavior for backward compatibility. Four red-before/green-after regression tests lock both fixes.

## SubFaber v3.8.38 (2026-10-07) — Sliding Window Formula 4+50+2

### ⚡ Improvements

- **Raised the sliding context window from 3 to 4 previous lines (the 4+50+2 formula):** the primary agent's asymmetric window is now previous 4 / batch 50 / next 2, aligned consistently across both the normal and streaming-chunk context paths. The Pre-Flight phase and the Inspector were not touched. Window regression tests were adjusted accordingly.

## SubFaber v3.8.37 (2026-10-07) — Batch Size 50 + Tightened Primary-Agent Prompt

### ⚡ Improvements

- **Raised the batch size back to 50 lines per batch** (balancing call throughput against token load), with environment overrides still forbidden — a hard-coded value for the single engine.
- **Tightened the primary agent's prompt wording:** the role now reads "Expert subtitle translator specializing in {source} to {target} localization", the style directive demands natural, idiomatic output with an explicit ban on injecting titles onto bare names, and the output format was trimmed while keeping the zero-notes-in-parentheses rule. Three regression assertions were aligned with the new setup.

## SubFaber v3.8.36 (2026-10-06) — Changed: Enhanced translation prompt style with streaming-grade quality anchor

- Added a neutral quality anchor to the primary agent's `## Style` directive ("Aim for professional streaming-grade quality — adapt idioms, never calque.") instead of embedding a brand identity into the role — keeping the role's two sacred mandates (slot/ID parity, native-speaker sentences) and the universal 400+ language contract intact. Only the Style line changed; role, rules, and output format were untouched.

## SubFaber v3.8.35 (2026-10-06) — Fixed: Deterministic Provider Token IV for Stable OpenSubtitles V3 Caching

### 🐛 Bug Fixes

- **Fixed translated OpenSubtitles V3 subtitles not reappearing from the Redis bypass cache:** the URL token used a random AES-GCM IV, so the derived file ID changed on every call even for the same source URL — the cache key never matched between save and read. The IV was replaced with a deterministic HMAC-derived nonce: identical URLs now always produce the same file ID (stable cache keys) while different URLs remain unique, preserving the AES-GCM no-nonce-reuse guarantee. Round-trip encoding/decoding still returns the original URL without GCM tag errors. New regression tests cover determinism, cross-URL uniqueness, and clean decoding.

## SubFaber v3.8.34 (2026-10-06) — Fixed: Sub Toolbox Page Spacing

### 🐛 Bug Fixes

- **Fixed the toolbox page header sticking to the launcher cards:** the page layout contract gave only the configuration page a flex gap, leaving the toolbox page with zero vertical space between its header and cards. A new 24px gap rule was added for the toolbox page only — other pages are untouched, with zero HTML/JS changes and no layout-shift risk.

## SubFaber v3.8.33 (2026-10-06) — Section Header Icons Switched to Native 3D Emoji

### ⚡ Improvements

- **Replaced the monochrome SVG section icons with native Unicode color emoji** (🔑 / 🌍 / ⚙️ with the variation selector that forces colored rendering on Windows): the OS emoji font renders glossy 3D glyphs for free — zero assets, zero HTTP requests, and automatic adaptation across light/dark themes. The colored category badges were removed for a pure emoji style, while the marker classes and badge variables were kept as future CSS hooks. Verified in a live browser in both themes.

## SubFaber v3.8.31 (2026-10-06) — Fixed: Provider Logo Tiles Now on Clean White

### 🐛 Bug Fixes

- **Changed the provider logo tile background from a light sky-blue tint to clean white**, with a subtle border so the white tile doesn't disappear on white cards in light theme (the border automatically darkens in dark theme). Verified in a live browser; the cache-buster bump pushes the new CSS past the one-year immutable cache.

## SubFaber v3.8.30 (2026-10-06) — Fixed: OpenSubtitles Logo Replaced with the Official GitHub Avatar

### 🐛 Bug Fixes

- **Replaced the OpenSubtitles logo with the official GitHub organization avatar** — a genuine 460×460 PNG (natural 1:1 aspect ratio, no processing needed). The markup is unchanged; only the asset file was swapped. Verified via the asset endpoint and live browser dimensions, with the version bump forcing the new asset past the immutable cache.

## SubFaber v3.8.29 (2026-10-06) — Fixed: 1:1 Logo, Provider-Logo Cache Busters & Dependency Audit Patch

### 🐛 Bug Fixes

- **Letterboxed the OpenSubtitles logo to a square 180×180 canvas** so the fine text stays readable in the 24×24 provider slot instead of shrinking to an unreadable strip.
- **Added cache busters to all three provider logo images** — a critical fix, because assets are served with a one-year immutable cache: users who loaded the page before a logo swap would otherwise be stuck with the old image for a year without a hard refresh.
- **Patched two production dependency vulnerabilities flagged by CI audit:** compression (high severity, DoS memory leak) and proxy-addr (critical, IPv6-mapped IP spoofing) were upgraded, bringing `npm audit --omit=dev` to zero findings.

## SubFaber v3.8.28 (2026-10-05) — Fixed: OpenSubtitles Logo Converted to Pure PNG (GIF Dropped)

### 🐛 Bug Fixes

- **Converted the logo asset from GIF to pure PNG:** the earlier GIF was a valid fix for the content-type mismatch but remained an unsuitable modern web asset (larger, no full alpha). The file was programmatically converted to a genuine RGBA PNG, verified by magic bytes, served with the correct content type, and confirmed to decode and render in a live browser. The GIF file was removed entirely — the project now contains zero GIF assets.

## SubFaber v3.8.27 (2026-10-05) — Fixed: OpenSubtitles Logo Content-Type Mismatch (GIF89a)

### 🐛 Bug Fixes

- **Found and fixed the real cause of the logo failure series:** the downloaded file was a genuine GIF stored with a `.png` name, so Express served it with a PNG content type and browsers refused to render it — not a corrupted file, CDN, or cache issue. Renaming the file to match its true format fixed the content type, verified by magic bytes, the server response, and live DOM rendering proof. The SubDL and SubSource logos (pure PNGs) were unaffected.

## SubFaber v3.8.26 (2026-10-05) — Fixed: Official OpenSubtitles Logo from Wikipedia

### 🐛 Bug Fixes

- **Extracted the official OpenSubtitles logo from the Wikipedia infobox** (the full brand lockup, 180×50) after a long string of failed sources — corrupted official assets, a fully transparent re-upload, missing icon libraries, and dead forums. Confirmed visible in a live browser screenshot within the provider slot.

## SubFaber v3.8.25 (2026-10-05) — Fixed: OpenSubtitles Logo as Inline SVG

### 🐛 Bug Fixes

- **Replaced the logo with an inline SVG directly in the markup** after five failed external-asset attempts (corrupted official images, a fully transparent re-upload, and a failed canvas conversion): a rounded brand-green rectangle with a white "os" wordmark. Zero extra network requests, zero corrupted-file risk, zero CDN cache issues, and instant render with the page. The old external asset files were removed, making the markup fully self-contained.

## SubFaber v3.8.24 (2026-10-05) — Fixed: OpenSubtitles PRO Square Icon from the Stremio Community

### 🐛 Bug Fixes

- **Downloaded the opensubtitles PRO square icon** (the official icon used in the Stremio community catalog, served from a reliable CDN) and cropped it to a high-quality 64×64 square, replacing the landscape lockup that fit poorly in the 24×24 icon slot. The temporary hand-made SVG attempt was removed; the markup structure is unchanged.

## SubFaber v3.8.23 (2026-10-05) — Fixed: OpenSubtitles Logo (Real Beta Lockup)

### 🐛 Bug Fixes

- **Fixed the OpenSubtitles logo rendering as a broken image:** the previously used OG-image asset turned out not to be a directly displayable PNG. The logo was replaced with the real beta lockup extracted directly from the site's navbar markup, displayed at 24×24 in the provider slot.

## SubFaber v3.8.22 (2026-10-05) — Icons: Real Provider Logos (OpenSubtitles / SubDL / SubSource)

### ⚡ Improvements

- **Replaced the generic SVG icons in the Subtitles API Keys section with the real brand logos,** downloaded directly from each provider's official site (OpenSubtitles, SubDL, SubSource) and stored locally. The provider-glyph spans now load 24×24 images with rounded corners and contained fit; the existing CSS classes and accessibility attributes were preserved, and a JS-dependency search confirmed the swap is side-effect free.

## SubFaber v3.8.21 (2026-10-05) — Icons: Material Design Filled (vpn_key / language / settings)

### ⚡ Improvements

- **Upgraded the section icons from hand-drawn monoline SVGs to genuine Material Design filled icons** (vpn_key, language, settings) on the standard 24×24 grid, taken directly from the official Google set. Filled/solid icons are the industry-standard "real icon" style — solid silhouettes stay legible at 22px where thin strokes nearly vanish. Color inheritance (`currentColor`) and accessibility attributes are unchanged.

## SubFaber v3.8.20 (2026-10-04) — Icons: Section Icons Back to Stroke SVGs, Matching Quick Setup

### ⚡ Improvements

- **Switched the section icons from the 3D emoji experiment back to stroke-based inline SVGs** matching the Quick Setup wizard style (key, globe, gear on a shared 48×48 stroke grid), inheriting the existing badge category colors. A JS-dependency search confirmed nothing reads the emoji text, and all accessibility attributes were preserved.

## SubFaber v3.8.19 (2026-10-04) — Icons: Full 3D Section Icons (API Keys / Languages / Settings)

### ⚡ Improvements

- **Switched the three main section icons from 2D monoline SVGs to full emoji** (🔑 / 🌐 / ⚙️) for visual consistency with the Quick Setup and Just Fetch cards, inheriting the 3D gradient, layered text-shadow, glow, and pulse/shimmer animations designed for emoji-style icons. Verified live in the DOM.

## SubFaber v3.8.18 (2026-10-04) — Theme: Apple Blue #0071e3 (apple.com Ground Truth)

### ⚡ Improvements

- **Switched the theme from Rootsys violet to Apple Blue, extracted live from apple.com:** the primary palette (#0071e3 / #2997ff / #0060c4) was sampled from the site's actual buttons via computed styles. The swap was done token-first — replacing the custom properties that control hundreds of components through `var(--primary)` across three CSS layers — far safer than a global regex over 9,000+ lines. All four themes (light/dark/blackhole/true-dark) were verified via live computed styles, dark-mode component overrides were updated, and semantic colors (success/warning/danger) were intentionally preserved.

## SubFaber v3.8.17 (2026-10-04) — Fixed: Red Footer Heart #dc2626

### 🐛 Bug Fixes

- **Fixed the footer heart icon inheriting the surrounding text color** (odd for a love symbol) by giving it a meaningful red with good contrast in both light and dark themes, per the Apple HIG "use color purposefully" principle. The fix was applied in the footer partial plus all five locale files, since the i18n system replaces the footer's inner HTML from the locales — the locale files are the source of truth.

## SubFaber v3.8.16 (2026-10-04) — Apple HIG Phase 4 (P3): Finishing & Polish

### ⚡ Improvements

- **Completed the final 4 items of the Apple HIG audit (17/17 overall):** replaced the HTML `&times;` entities on all seven modal close buttons with 16px monoline SVG × icons; added a `prefers-reduced-transparency` media block that disables navbar backdrop blur in favor of an opaque surface; replaced the footer heart emoji with a 14px SVG heart across the footer and all five locales; and gave the Install URL box an `aria-live="polite"` region so screen readers announce it after a successful save.

## SubFaber v3.8.15 (2026-10-04) — Apple HIG Phase 3 (P2): Motion, Contrast & Tactility

### ⚡ Improvements

- **Completed all 5 P2 items of the Apple HIG audit:** every interactive transition (nav pills, buttons, hovers, collapses, toggles) moved from `ease` to a spring-like cubic-bezier curve; a `prefers-contrast: more` media block strengthens borders and secondary text in both themes; primary buttons gained a tactile hover lift and active press; the Quick Setup entry banner got a touch-feedback scale; and the decorative icon hover bounce was removed entirely so ornaments never compete with content.

## SubFaber v3.8.14 (2026-10-04) — Apple HIG Phase 2 (P1): Affordance, Contrast & Consistency

### ⚡ Improvements

- **Completed all 5 P1 items of the Apple HIG audit:** text-glyph collapse chevrons replaced with a 14px SVG chevron via CSS mask (180° rotation animation, active press, buttons enlarged to 40px, zero HTML/JS changes); sidebar labels raised from 10px to 11px (Apple Caption 2 floor); light-theme border contrast strengthened; toggle switches gained HIG-style track/thumb depth shadows; and the star/check/cross emoji on all nine quick-action buttons unified into 16px monoline SVGs.

## SubFaber v3.8.13 (2026-10-04) — Apple HIG Phase 1 (P0): Accessibility Contract

### ⚡ Improvements

- **Opened the Apple HIG audit by completing all 3 critical P0 accessibility items:** navigation child/grandchild items and tablet-breakpoint pills raised to the 44px minimum hit target (Apple HIG / WCAG 2.5.5); bottom-nav touch zones raised to 48px minimum; and a `:focus-visible` rule with a 2px primary-color outline added across all three CSS layers, giving keyboard users a clear focus indicator while mouse users keep the clean glow (WCAG 2.4.7).

## SubFaber v3.8.12 (2026-10-04) — Brand Logo v4 (subfaber-mark-v4)

### ⚡ Improvements

- **Shipped a new header logo (subfaber-lockup-v4.png):** the multi-color wordmark was tightly cropped from the v4 mark canvas with the white background converted to transparency. References were updated in the page and the service-worker precache list; the new ~6:1 aspect (vs 5:1 previously) required reduced heights so the width stays constant, with intrinsic width/height attributes updated to avoid layout shift. Center alignment was verified in a live browser, and the version bump refreshes the cache-busted URL so the service worker never serves the old logo.

## SubFaber v3.8.11 (2026-10-04) — Brand Logo v3 (subfaber-mark-v3)

### ⚡ Improvements

- **Shipped a new header logo (subfaber-lockup-v3.png, 480×96, 5:1):** the icon and multi-color wordmark were tightly cropped from the v3 mark and packed onto a canvas matching the original v2 lockup's dimensions, so no CSS changes were needed. References in the page and service-worker precache list were updated, and the version bump refreshes the cache-busted URL so the service worker never serves the old logo.

## SubFaber v3.7.6 (2026-10-02) — Frontend audit corrections

- Corrected the flexbox explanation: `display: none` elements are removed from flex layout and do not create `gap`; the old phantom-gap cancellation selectors and related comments were removed.
- Scoped the 40px Configuration rhythm to `.app-page[data-page="configuration"]` instead of imposing it on every virtual page child.
- Kept `#installUrlBox` state semantic with `hidden` and `aria-hidden` during both reveal and clear flows, and hardened URL-box sizing for narrow viewports.
- Consolidated reset-bar layout responsibility by keeping its base reset in `configure.css` and removing the redundant app-shell margin overrides.

## SubFaber v3.7.5 (2026-10-02) — Fixed: Symmetric 24px Spacing Around the Install URL Box

### 🐛 Bug Fixes

- **Fixed the lopsided spacing around the Install URL box:** the gap above it was only 12px while the gap below was 52px (parent gap plus an extra reset-bar margin). The box now carries a 12px margin on both sides, producing a uniform 24px visual gap above and below, with the reset bar using its base margin.

## SubFaber v3.7.4 (2026-10-02) — Fixed: Install URL Box Reappears After Save

### 🐛 Bug Fixes

- **Restored a classic feature lost during the app-shell refactoring:** the Install URL box was stuck inside the hidden Toolbox virtual page, so it never appeared when saving from the Configuration page even though the JS worked. The box now lives in the Configuration page's action area — exactly between the three action buttons and the Reset card, matching the original layout — with clean card styling (soft surface, hairline border, monospace input, gentle focus ring) replacing the old heavy primary border. The JS is untouched (IDs unchanged), and the reset flow still clears the box.

## SubFaber v3.7.3 (2026-10-02) — "One World": Uniform 40px Spacing Across the Configuration Page

### ⚡ Improvements

- **Unified the Configuration page under a single 40px vertical rhythm:** the page container's flex gap now controls section spacing without imposing the contract on other virtual pages. The last spacing culprit (a 20px inherited margin on the action group that made the Settings-to-buttons gap 60px instead of 40px) was neutralized, a duplicate dead rule set was purged, an orphan card with no JS references was removed, and the reset bar now relies on the parent's rhythm instead of its own margins.

## SubFaber v3.5.1–v3.6.2 (2026-10-02) — The Spacing Saga: Configuration Page Iterations

### ⚡ Improvements

- **A twelve-release iteration journey to find the perfect page rhythm:** centered the reset bar and footer, aligned the footer with the right content area, wrapped Quick Setup and No Translation into a tight stack with a comfortable gap, grouped the three action buttons into the section family rhythm, removed duplicate selectors blocking margins, cleaned up the DOM order, dropped negative-margin compensation from the layout contract, gave the destructive Reset action its own breathing room, and finally unified everything at a uniform 40px spacing.

## SubFaber v3.5.0 (2026-10-02) — "Inline Actions": Action Buttons Back Inside the Configuration Page

### ⚡ Improvements

- **Restored the natural flow — configure first, then save/install/copy:** the fixed sticky action bar that separated the three buttons from their settings context was removed entirely. Save / Install / Copy now sit at the end of the Configuration page after the Settings section, with the Reset bar tucked in directly beneath them (replacing the old dynamic margin calculation with a safe no-op), and the sidebar was decluttered to just the version badge and language flags. Mobile gets a clean full-width button stack.

## SubFaber v3.4.0 (2026-10-02) — "Single Entry": Overview Page Removed, Configuration Is the Sole Gateway

### 🔄 Breaking Changes

- **Removed the Overview page entirely to eliminate choice paralysis for new users:** the Quick Setup banner and No Translation toggle moved into the Configuration page, the sidebar now lists only Configuration, its nine sub-items were simplified to three (API Keys, Languages, Settings), the default route lands directly on the settings, the bottom nav shrank to two items, the Quick Setup wizard navigates to Configuration, and the obsolete navigation translation keys were removed.

## SubFaber v3.3.0 (2026-10-02) — "Desktop Light": Theme Switch Removed from Desktop, Always Light

### ⚡ Improvements

- **Removed the three-mode theme switch from the desktop sidebar,** following the reference dashboard pattern of an always-light desktop. The head bootstrap forces the light theme and preference on desktop (ignoring stored preferences), and the theme-toggle module gained a guard so the forced light wins over any stored dark preference. Dark themes remain in the code for future mobile/tablet use.

## SubFaber v3.2.1 (2026-10-01) — Fixed: Version Badge Moved to the Sidebar Footer

### ⚡ Improvements

- **Moved the clickable version badge from the sidebar's brand header to its footer,** beside the language flags — better balance, no longer competing with the logo. The badge keeps its original ID, so the config loader and changelog panel work unchanged.

## SubFaber v3.2.0 (2026-10-01) — "Changelog Panel": The Version Badge Is Now Live and Clickable

### 🆕 New Features

- **The sidebar version badge is no longer a static label — clicking it opens a slide-out changelog panel** from the right: a 400px panel with a header, scrollable entries body, and a GitHub link footer, behind a dark overlay, closable via the X button, overlay click, or Escape. Data comes from the existing `/api/changelog` endpoint (5-minute cache) with zero backend changes, and simple markdown is rendered safely (bold, code, bullets, numbered lists, headings). Purely frontend: a new panel script, styles, wiring, and translation keys.

## SubFaber v3.1.0 (2026-10-01) — "Hybrid Sidebar": Hierarchical Configuration Navigation

### ⚡ Improvements

- **Reorganized the sidebar into a non-confusing hierarchy:** three real pages (Overview, one scrollable Configuration page containing all settings like the original design, and Sub Toolbox) instead of five. Configuration is a collapsible parent with a rotating caret; its sub-items (API keys, languages, settings) are anchor links that scroll to and expand the matching card inside the page. The expand/collapse state persists in localStorage and the mobile bottom nav was updated to three items. The page-merge preserved the collapse mechanism contract 100%.

## SubFaber v3.0.0 (2026-10-01) — "App Shell": Sidebar App Navigation

### 🔄 Breaking Changes

- **Transformed the configure page from a single centered column into a true sidebar app layout:** a 240px left sidebar (traffic-light dots, logo, nav pills with outline icons and a violet active state), a flat right-hand canvas with dual-tone bordered cards, a mobile header with a five-item bottom nav, and an always-visible sticky action bar. Five virtual pages live in ONE DOM behind hash routing — pages are hidden with `display: none` so every one of the 220 existing element IDs stays intact, with auto-expanding sections, a fallback route, and a navigation helper exposed for the Quick Setup wizard. The settings section stayed whole so the collapse mechanism remained valid, the action buttons kept a single copy with their legacy classes, the form kept its `novalidate`, and there were zero duplicate IDs.

## SubFaber v2.0.2 (2026-10-01) — Fix: CI red — axios high-severity audit failure (both Node 22 & 24)

- **Root cause:** the CI `npm audit --omit=dev --audit-level=high` step fails (exit 1) on both matrix jobs (Node 22 & 24) because axios sat at **1.19.0** — inside the vulnerable range `1.0.0 – 1.19.0` of a cluster of advisories (prototype-pollution gadgets in default/fetch adapters, ReDoS in `fromDataURI` and `shouldBypassProxy` host normalization, HTTP/2 adapter DNS/proxy bypass, header injection via inherited headers/FormData, CIDR-form `NO_PROXY` bypass, `maxRedirects: 0` not enforced by fetch adapter → redirect SSRF). Not a Node-version-specific bug — both matrix legs fail identically.
- **Fix:** axios `^1.6.2` → **`^1.20.0`** in [`package.json`](package.json) + [`package-lock.json`](package-lock.json) (installed 1.20.0). `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**. `npm test`: **287 PASS / 0 FAIL** (1 skipped) — provider surfaces that sit on axios (OpenSubtitles, DeepSeek/AgentB failover, SubDL, download guard) all green post-upgrade.

## SubFaber v2.0.1 (2026-10-01) — Fix: Violet brand consistency in dark mode (Save Configuration button)

- **Root cause:** `subfaber-theme.css` kept the old sky-blue accent (`#0EA5E9`) for `--primary` under `[data-theme="dark"]`, so the Save Configuration button (and other primary actions) rendered sky-blue in dark mode instead of the Rootsys violet.
- **Fix:** dark-mode `--primary`/`--primary-light`/`--primary-dark`/`--secondary`/`--accent` in [`public/css/subfaber-theme.css`](public/css/subfaber-theme.css) now mirror the light-mode violet values (`#7C3AED` / `#A78BFA` / `#8B5CF6`) for brand consistency across both themes, matching the live Rootsys dashboard palette (verified against `rootsys.cloud/buyer/dashboard`: background `#F7F8FB`, accent `#7C3AED`, token-usage gradient `from-[#7C3AED] to-[#A78BFA]`). `npm test`: **287 PASS / 0 FAIL**.

## SubFaber v2.0.0 (2026-09-30) — "Prompt-Slim": Primary-Agent Payload Diet + Parity Discipline

### ⚡ Improvements

- **A new era for the translation engine — token load cut nearly in half, parity discipline hardened, and lazy escape routes blocked, all without losing command power:**
  - **Batch size reduced 60 → 30** per the owner's mandate and the model's own advice — fewer slots per breath reduces ID-parity drift and attention dilution. The 3/2 sliding window and prior-line memory were preserved.
  - **System prompt V4 "Slim & Sharp":** 1,266 → 579 BPE tokens (−54%) — blunt, direct instructions ("keep slot/ID parity sacred", "lines a native speaker would actually say"), seven prose-flavored rules condensed to six one-liners, with the anti-merge/shift/phantom/drop/untranslated crime labels and preserve rules kept for the Inspector's 1:1 crime mapping.
  - **Few-shot examples cut 6 → 2** (only the parity-critical merge/shift crimes; the rest are covered by rules and the Inspector's audit).
  - **Fixed the prefill anchor:** the old `endsWith` check never matched the full `<s id="N">` tag — the anchor is now regex-matched, stripped from user content, and moved into the model prefill on both generation paths, so the model resumes filling the first slot immediately.
  - **Real BPE token estimation replaced the chars/3 heuristic** (which overestimated ~35%), so auto-chunking no longer triggers falsely.
  - **Bare-name title discipline:** after a real runtime lesson (a source "Lin" became "Mr. Lin"), the hierarchy of truth now declares titles are mappings, not mandates — empty names stay empty unless the source line itself carries the title, reinforced in both style channels.
  - **Zero translator notes in parentheses:** an owner A/B-tested finding — the model tends to explain hard lines in parentheses instead of committing to a real translation, so it is now forbidden outright in the output format.
- **Results:** input per call dropped 2,688 → 1,551 BPE tokens (−42%); the first post-surgery run passed 26/26 batch inspections with zero crimes, zero mismatches, at RM0.16/episode for 759 entries.

## SubFaber v1.9.12 (2026-09-30) — "Rootify" — Rootsys-Inspired Visual Overhaul for Both Worlds

**Full frontend redesign adopting the Rootsys design language across the public Configure page and the embedded Sub Toolbox — without touching any JS contract:**

- **Ground-truth design audit:** comprehensive scrape of rootsys.cloud public pages (macOS-window identity) and authenticated dashboard (sidebar-app identity, violet `#7C3AED`, surfaces `#F7F8FB`/`#14161F`, borders `#ECEFF4`/`#2A2C3A`). Full findings in [`plans/rootsys-design-audit-ground-truth.md`](plans/rootsys-design-audit-ground-truth.md); implementation blueprint in [`plans/subfaber-redesign-blueprint.md`](plans/subfaber-redesign-blueprint.md).

- **World 1 (Configure page):** new [`public/css/rootify.css`](public/css/rootify.css) layer loaded last — re-maps every design token to the Rootsys palette (light `#F7F8FB` / dark `#14161F`, violet accent, gray text scale `#1C1D2C`/`#6B7280`/`#9CA3AF`), wraps the app in the signature macOS "desktop window" frame (wallpaper backdrop + floating `rounded-2xl` window + traffic-light dots), adds Rootsys-grade component polish (44px buttons, `rounded-xl` inputs with brand focus-ring, stat-card icon chips, segmented pills, JetBrains Mono for code). `configure.html` gains the frame wrapper + JetBrains Mono import; navbar made sticky inside the window. Zero changes to any id/class/data-* hook used by `config.js`.

- **World 2 (Sub Toolbox):** all five page generators recolored from red (`#e11d2a` family) to the violet Rootsys brand (`#7C3AED`/`#8B5CF6`/`#6D28D9`) — 495 colour tokens swapped across [`toolboxPageGenerator.js`](src/utils/toolboxPageGenerator.js), [`fileUploadPageGenerator.js`](src/utils/fileUploadPageGenerator.js), [`syncPageGenerator.js`](src/utils/syncPageGenerator.js), [`historyPageGenerator.js`](src/utils/historyPageGenerator.js), [`smdbPageGenerator.js`](src/utils/smdbPageGenerator.js). Surfaces aligned to the dashboard palette (light `#F7F8FB`, dark `#14161F`/`#1B1D29`/`#232534`, border `#ECEFF4`/`#2A2C3A`). The Rootsys traffic-light motif (`#FF5F56`/`#FFBD2E`/`#27C93F`) is injected into every toolbox masthead as a shared `.rootify-traffic` component, unifying both worlds. Backup of originals in [`plans/redesign-backup/`](plans/redesign-backup/).

- **Safety:** presentation-only changes — every JS hook, i18n attribute, partial token, theme bootstrap (3-mode light/system/dark preserved), and service-worker flow intact. `npm test`: **283 PASS / 0 FAIL** (1 skipped) after the overhaul, including the `all stream-based toolbox pages embed the shared filename selector` contract test.

## SubFaber v1.9.8 (2026-09-26) — Pre-Flight Payload Ceiling 250k Chars + Headroom Timeouts 180s/45s

### ⚡ Improvements

- **Abolished the artificial 48k-character limit so the Inspector receives the full story:** the absorption ceiling rose to 250,000 characters — files up to ~2,500 entries are now handed over whole without truncation (mid- and late-episode characters and plots no longer fall off), and even sampling only activates above the 250k safety ceiling for extreme files; 250k is only ~5% of the model's 1M-token context capacity.
- **Added headroom timeouts:** the pre-flight timeout tripled to 180 seconds (enough to read 2,500 full entries) and the batch-inspection timeout rose to 45 seconds (60% headroom over the model's observed 12–16s latency for a 50-line batch), with the fallback model inheriting both limits during failover. New tests cover the 250k constant, a forensic 2,000-entry/~210k-char case delivered whole (middle and final lines verified present), extreme-file sampling, and the timeout raise/recovery cycles.

## SubFaber v1.9.7 (2026-09-26) — Clean 2-Model Consolidation: glm-5.3-flash + deepseek-v4.1-flash

### 🔄 Breaking Changes

- **Dismantled the three-model Trinity complexity into a simple, tight two-model architecture:** the separate pre-flight and inspection model fields were abolished in favor of a single primary model (`glm-5.3-flash`, handling both Phase 0 and batch inspection) plus one fallback (`deepseek-v4.1-flash`), both phases sharing a single failover hierarchy with deduplication logic. The stored config block was cleaned of the trinity fields so no residue floats in Redis, the handler injection went back to `{apiKey, baseUrl, model, fallbackModel}`, and the environment example documents the clean two-model format. The trinity tests were dropped and replaced with clean single-hierarchy and hot-swap coverage.

## SubFaber v1.9.6 (2026-09-26) — Holy Trinity: Specialized 3-Model Dual-Agent Architecture

### 🆕 New Features

- **The Inspector now specializes models by empirical strength — three roles, three models, each hot-swappable:** pre-flight runs on a macro-synthesis model (full-episode reading, character tracking without loops), batch inspection on a fast micro model (~200 tokens/s, finishing inside the pacing-delay window), and failover on a robust JSON-structure rescuer (~214 tokens/s). A per-operation hierarchy selector keeps the two phases on their own chains, and the config gained a five-level alias chain so legacy fields and environment overrides keep working. New tests cover the trinity defaults, real operational separation, independent three-field hot-swaps, and the legacy alias chains.

## SubFaber v1.9.5 (2026-09-26) — Resilient Pre-Flight JSON Parser + Dynamic Model Hot-Swap

### 🐛 Bug Fixes

- **Added a resilient JSON parser that cleans common LLM syntax anomalies before `JSON.parse`:** boundary extraction (first `{` to last `}`, stripping chatter), dangling commas in arrays and objects, markdown code fences, and invalid control characters. A failed parse now logs a forensic warning with the position offset and 100 characters around the problem area. A previously failing 2,101-character valid response now parses.

### 🆕 New Features

- **Made the model lineup 100% configurable (no more hard-coding):** the Inspector accepts a fallback-model option with a dynamically built hierarchy (primary + fallback, with `'none'`/empty/case-insensitive-equal collapsing to a single-model hierarchy), and all logs and failovers reference the dynamic names. A config field with environment fallback was added and injected into the inspector. Nine new tests cover the parser anomalies, the forensic offset warning, and the dynamic hierarchy behaviors.

## SubFaber v1.9.4 (2026-09-26) — Inspector: Zero-Swallowed-Error Observability + Dual-Model Failover

### 🆕 New Features

- **Opened the black box — no more silently swallowed errors, with an automatic backup model installed:** every pre-flight response now logs its raw length and latency (exposing a previously invisible 28-second "unparseable" failure), a failed parse prints the first 500 characters of raw endpoint text to the server terminal, and new hooks enable dual-model failover. Reasoning tags (`<think>`, `<thinking>`, unclosed variants, and the GLM brain-emoji blocks built from UTF-16 surrogates) are stripped before parsing on both phases, so mixed reasoning+JSON responses now parse successfully.
- **A dual-model failover engine:** on any failure (HTTP, connection, timeout, empty or malformed response) the inspector warns and falls over to the backup model; if both fail, it fails open with full forensics. Applies to both pre-flight (non-blocking preserved) and batch inspection, with mandate-formatted batch status logs and batch-index metadata. Ten new tests cover automatic failover, both-models-failed fail-open, log forensics, tag stripping, and the raw-text hooks.

## SubFaber v1.9.3 (2026-09-26) — Inspector Unthrottled: 4096-Token Ceiling + Phased 45s/15s Timeouts

### ⚡ Improvements

- **Removed every artificial breath limit on the Inspector:** the output-token ceiling rose from 256 to 4,096 for both pre-flight and batch inspection (enough room for reasoning tokens without blocking final content), and the single 4-second timeout was replaced with generous phased timeouts — 45 seconds for the full-episode pre-flight read and 15 seconds for batch inspection, eliminating false timeouts caused by real network latency. The axios limit is raised only for the pre-flight call and restored in a `finally` block.
- **Hardened answer extraction:** the chat translation path now uses a three-tier fallback ladder — message content, then reasoning content (extracting fenced/embedded JSON), then a recursive string-value scan (deliberately not stringify, which escapes braces and destroys embedded JSON) — with a balanced-brace JSON scanner that tolerates braces inside strings, and an empty extraction logging the first 800 characters at debug level. Six new tests cover the new limits, the timeout raise/restore cycles, and the extraction resilience.

## SubFaber v1.9.2 (2026-09-26) — Dual-AI Inspector: Semantic Inspector & Pre-Flight Offloader (Backend Phases 1 & 2)

### 🆕 New Features

- **Activated the two-agent architecture — a second AI takes over Phase 0 and audits every translation batch:** a new Inspector module (inheriting the OpenAI-compatible provider) with three mandatory overrides — a locked 256-token output ceiling (bypassing the family's 65,536 floor), verbatim inspector prompts, and a soft 4-second timeout. The contract is a mini-JSON verdict (`valid: true`, or `valid: false` with typed crimes and IDs), with zero retries and low reasoning effort targeting sub-1.5s latency per batch.
- **Fully error-proof (fail-open):** any timeout, network error, or broken response is silently caught and treated as a pass — the primary Gemini pipeline is never endangered. A circuit breaker disables the Inspector for the rest of a file after three consecutive failures, resetting on success.
- **Phase 0 offload:** when the Inspector is active, the pre-flight semantic pass runs entirely through it, fully exempting the primary model (saving TPM/RPM quota); with `null`, the original Gemini path is 100% preserved.
- **Post-alignment semantic gate:** after structural recovery completes (before caching), the Inspector audits the face-end result; an invalid verdict triggers exactly one angry full-batch retry with a critical-alert block, and a second failure accepts the best result without blocking streaming. Structural garbage or an open circuit skips the gate. Dual-AI statistics were added to the translation stats with worker merge-back, and the config gained an agent block with environment fallbacks (auto-active when both env credentials are present). Twenty-one new regression tests cover the parser, payload, fail-open, circuit breaker, GLM payload shape, null-integrity, engine gate, and config normalization.

## SubFaber v1.9.1 (2026-09-24) — Fallback Prompt Purge + `PROMPT_TEMPLATES` Relocation

### 🔄 Breaking Changes

- **Stripped the fallback-prompt component from the two-stage defense:** the fallback template key and its only usage (the stage-2 prompt swap) were deleted. The real prohibited-content defense remains layered — stage 1 (key rotation + fictitious header), stage 2 (rotation + header + full toxic-word masking over the prompt and batch text, with no more prompt swapping), and the untouched provider-fallback tier.
- **Relocated `PROMPT_TEMPLATES` into the batch-prompt builder** as a single block alongside the zero-tolerance enforcement rules, with the latest primary recipe copied byte-for-byte (including a legacy trailing space) and verified via render sentinel. The parity script was rewritten against the new ground truth with five checks — module-scope purge, single definition, zero fallback residue, exactly two identifier references, and byte-identical primary prompt — all passing.

## SubFaber v1.7.0 (2026-09-23) — Parameter Surgery: topK Fully Removed

### 🔄 Breaking Changes

- **Removed topK from the product entirely, on three layers of ground truth:** (1) the 2019 nucleus-sampling research showing adaptive top-p beats fixed-size top-k truncation for generative text; (2) the current Gemini API specification — models running nucleus sampling don't allow the topK setting, i.e. Google has retired it for modern models; (3) the existing strict-mode ban had already stripped topK for all Gemini 3.x. Conclusion: topK is pure noise with no traffic path that could ever usefully activate it.
- **The approved final parameter set:** temperature, top-p, presence penalty, frequency penalty, and thinking level — with the thinking budget kept as a Gemini 2.5-only internal mechanism (2.5 doesn't know the thinking level). Every remaining parameter has scientific support, a vendor specification, and test assertions. The removal spans the config normalizer (legacy stored values now silently dropped), the service constructor and both serialization points, the factory passthrough, both endpoints' parsing, the file-upload page generator, all five locale keys, the environment example, the UI group toggle, and fourteen frontend references. The regression test was inverted to assert that topK MUST be dropped by the normalizer — a permanent lock against any resurgence.

## SubFaber v1.9.0 (2026-09-24) — Register-Matched Exemplars: Malay Anchors Injected into the Prompt (Private Build)

### ⚡ Improvements

- **Applied the last untapped insight from the purpose-driven MT research:** instructions *describe* register, but exemplars *show* it — and for a language whose pretraining default leans formal, showing beats describing. Exemplar anchors were placed after the rules as a benchmark, labeled "MATCH THIS AUTHENTIC VIBE". This build stays private for Malay use, so the Malay anchors are injected unconditionally (dual-template routing deferred until the codebase goes public). The template structure was restored to the full four-rule form (the one-sentence compression experiment was abandoned — two unproven variables can't be tested simultaneously) with three approved patches: the locked "natural, conversational" keyword kept per the ground-truth research; a primary anchor of two EN→MS pairs showing spoken skepticism and tone-faithful casualness; and a fallback anchor including profane-neutral pairs demonstrating intensity preserved without censorship. The parity backup was updated in lockstep.

## SubFaber v1.8.0 (2026-09-23) — Prompt Register Keyword: "natural, conversational" Locked

### ⚡ Improvements

- **Locked the register keyword on three sources of ground truth:** (1) the register-steering research showing the most effective meaning-preserving descriptors are informal/conversational/colloquial while affective descriptors (casual, humorous) tend to shift meaning; (2) the purpose-driven MT study (50 languages, 8 domains) where conversation scored the highest adaptedness gain from instructions (+25.6), the mechanism being that instructions nudge the model off the written register of its pretraining default; (3) industry AVT standards whose golden acceptance criterion is dialogue "natural in the target language as spoken dialogue". The rule's directive changed from "spoken, conversational" to "natural, conversational" — two independent axes (industry naturalness + research-verified register), with "spoken" dropped as half-redundant. `colloquial` and `informal` were deliberately NOT used: colloquial risks being too slurred for formal-in-film content, and informal is unsafe for mixed-register files. The parity backup was updated in lockstep.

## SubFaber v1.7.1 (2026-09-23) — FinOps: Mismatch-Retry Burned Tokens Now Counted in the Telegram Receipt

### 🐛 Bug Fixes

- **Closed a gap found in a real production run (655 entries, 4 mismatch-retry incidents):** the mismatch path is the only failure path where the original call succeeded with HTTP 200 (truncated/interleaved output) — no error is thrown, no stream ID is captured, so the original stream was never marked wasted, and the Telegram receipt showed all tokens as "Effective" even though ~25k+ tokens were genuinely burned on full-batch retries.
- **The fix is snapshot-diff accounting:** the ledger's stream list is snapshotted before each batch's first attempt; on a mismatch, every stream recorded after the snapshot is immediately marked wasted, and after the targeted and full-batch retry passes complete, the retry streams are marked too and the incident closes with a final outcome (`recovered`/`failed`) plus the total burned tokens. Three new helpers implement the snapshot, the wasted-marking, and the incident closure, while the key-rotation, prohibited-content, and max-tokens paths remain correct. The receipt's Effective/Wasted split now covers mismatch incidents, with each incident line showing its burned tokens and estimated cost.

## SubFaber v1.6.4 (2026-09-23) — Prompt Ground-Truth Restore: Verbatim Rollback to Commit `b1fca3f`

### 🔄 Breaking Changes

- **Real-world verdict:** three layers of prompt mutation after `b1fca3f` (the task wrapper, the fourth-rule emphasis bullet, and the markdown headings) proved to degrade translation quality and lengthen processing — the latest run took 12m 43s with a full-batch mismatch retry and four smart recoveries. Every subsequent patch made things worse, so the decision was a full rollback to the original recipe rather than another layered patch.
- **Both prompt builders were restored verbatim:** the task wrapper removed, the pure source-label guard and original template-zone comment restored, the four markdown headings dropped in favor of the original flat structure, and the meta-cognitive "complete behavioral specification" sentence deleted. Untouched by hard rule: the smart preamble scrubber (kept as a runtime safety net), the top-level `systemInstruction` field, the thinking-budget/topK normalization, persona-free style, and batch size. A new byte-exact parity script compares both blocks against the `b1fca3f` backup copy — including a legacy trailing space — and passes.

## SubFaber v1.6.3 (2026-09-23) — Configure UI: Fixed the "Enable Top-K" Toggle Spacing

### 🐛 Bug Fixes

- **Fixed the Top-K toggle sticking to the Top-P input:** the Top-P form group carried an inline `margin-bottom: 0` that killed the standard gap, and the toggle wrapper had no top spacing of its own. The inline style was removed and a scoped margin rule added, restoring uniform vertical rhythm across all four DOM-morphing states — purely cosmetic, with zero behavior or payload changes.

## SubFaber v1.6.2 (2026-09-23) — Gemini Model Dropdown: Whitelist Sanitizer + Hierarchical Sorting

### ⚡ Improvements

- **Added model filtering and a strict whitelist sanitizer** to API-key validation and the proxy model list: `generateContent` must appear in the supported methods, non-text model families (image, audio, video, research, robotics, etc.) and tuned models are rejected, and only the three core text families (Flash-Lite/Flash/Pro) pass, with `-preview` the only allowed suffix and the official `-latest` alias kept valid.
- **Hierarchical sorting:** Flash-Lite > Flash > Pro, versions descending within each tier, canonical before `-preview`, and the top-ranked model auto-selected after the dropdown loads — no more hard-coded lock on a single model. Proxy keys get a fixed zero-network 8-model list, and display names are uniform.

## SubFaber v1.6.1 (2026-09-23) — Smart Preamble Recovery: Off-by-One Investigated and Fixed

### 🐛 Bug Fixes

- **Root cause confirmed by forensics and model triangulation:** Rule 7 tells the model to "continue directly from the prompt boundary by generating the inner content of the first slot" — so a 100% compliant response legitimately begins with the first slot's content plus `</s>` WITHOUT an opening tag (the anchor is already displayed in the prompt). The naive v1.6.0 scrubber classified that legitimate text as "chatter" and discarded it every batch (a deterministic off-by-one: 200→199 lines across 4/4 batches — the model never slipped).
- **The smart preamble scrubber now classifies three cases before cutting:** (A) a preamble ending with `</s>` is an untagged first slot — recovered by re-attaching the opening tag (no lost entries, no two-pass retry); (B) without `</s>` and ≤200 characters — genuine chatter, discarded per the pro-tool pattern; (C) without `</s>` and longer — a structural anomaly, left intact for the anchor-restoration/regex pipeline. A new telemetry counter and Telegram report line make the fix auditable on the next run; expected effect: a PERFECT report with no mismatch retries, saving retry tokens and 7-10 seconds of latency per affected batch.

## SubFaber v1.6.0 (2026-09-23) — ID-Parity Surgery V2: Reverted to a Single Flat Prompt

### 🔄 Breaking Changes

- **Real-world verdict:** v1.5.9 had fully restored the backed-up rulebook recipe AND attached a system instruction — yet the ID desync still occurred. That proved the cause was not the rulebook but the official system-instruction doctrine conflicting with it: a generic "translate each slot independently" SI dilutes the 1-to-1 ID-parity prohibition, and the SI directive "emit only the inner text of the first pre-filled slot" is false for newer models (there is no prefill). Industry ground truth (audited from pro subtitle tools' source code) confirms the pros use ONE flat user prompt plus an ID-mapping protocol and an aggressive parser — not an SI/user split.
- **Deleted the Gemini 3 system instruction entirely:** one voice, one turn — the XML engine prompt (task + demonstration + the zero-tolerance rules + batch + anchor) is sent exactly once as user content with no competing system channel. The top-level `systemInstruction` REST field remains supported when present.
- **Scan-friendly prompt headings** were added for reasoning-model navigation (every NEVER/INSTEAD sentence kept 1:1), plus an explicit "this instruction block is the COMPLETE behavioral specification" lock. The parser gained a pro-style preamble scrubber that removes opening chatter before the first slot tag with a warning log, protecting anchor restoration from desync cascades. Untouched by hard rule: thinking-budget/topK normalization (topK stays opt-in off), persona-free style, the sampling ground truths, batch size, the air-gapped memory block, and the anchor prefill.

## SubFaber v1.5.9 (2026-09-22) — ID-Parity / Sync Surgery: Zero-Tolerance Rulebook Restoration

### 🐛 Bug Fixes

- **Identified the ID-desync cause across three layers:** (1) dead code — the Gemini 3 branch that attached the system instruction was guarded by a condition the batched engine always bypassed, so the SI was never active on the batch path and the XML prompt was duplicated into both channels; (2) an earlier version had diluted the seven critical enforcement blocks into seven short sentences, losing the proven NEVER-X-INSTEAD-Y antithesis pattern that tames the model against line-merging and ID-shifting; (3) another version had removed the intra-slot localization rules, leaving the task block empty.
- **Restored the full zero-tolerance rulebook** from the backup recipe (strict 1-to-1 cardinality and ID parity with the literal ID list, absolute slot isolation, zero shifting/anti-hallucination/source fidelity, air-gapped memory, the escape-hatch copy protocol, song lyrics and inline markup, and clean payload only), restored the intra-slot localization rules (staying persona-free per the research — behavioral constraints only), and fixed the dead-code SI routing so Gemini 3 models always receive the system instruction as a top-level field with the XML prompt sent exactly once as user content — removing the 2x input-token duplication.

## SubFaber v1.5.8 (2026-09-22)

**Key Vault — Bulk Import (zero-network, burst-safe):**

- **Bulk Import modal for Gemini API key rotation:** New "Bulk Import" button beside "+ Add Key" in the Gemini card opens a modal where users can paste raw text in any format — numbered lines (`1. AIzaSy…`), CSV, JSON, or mixed prose. A pure-regex token scanner (`public/js/bulk-key-import.js`) detects all three supported key formats client-side: legacy Google (`AIzaSy…` 39-char), new Google (`AQ.Ab8…`), and CrazyRouter proxy (`sk-…`). Numbered-list noise, whitespace, and quotes are ignored automatically by the token alphabets.

- **Zero-network validation guardrail (abuse-detection safe):** The import path performs **zero** calls to `/api/validate-gemini` or any Google endpoint — no 99-key validation burst that could trigger Google abuse detection / IP flagging. Key liveness is instead enforced by the existing lazy failover: 429/503 during translation marks the key (Redis-distributed, 5-error threshold, ~1h cooldown) and rotation skips cooling keys without probing them.

- **Merge-not-replace + two-tier dedup:** Existing UI keys are preserved; pasted keys are deduplicated within the paste and against the current list (idempotent re-import). `MAX_GEMINI_API_KEYS` from `/api/session-stats` is respected with a `truncated` warning badge. Session Vault protection is unchanged: keys reach Redis only through the normal Save flow (AES-256-GCM per-key encryption at rest; Stremio URLs carry only the 32-hex session token).

- **One-reflow batch append:** `addGeminiKeyInputBatch()` builds rows in a `DocumentFragment` — a single reflow and one count-label update for ~99 rows instead of 98 focus-stealing DOM insertions. Rows share `createGeminiKeyRow()`, so per-row show/hide toggle, per-key Test, and Remove listeners behave identically to manually added rows. Auto-enables the rotation toggle (UI-only) and syncs Key 1 into the single-key field for model fetching.

- **Masked live preview:** Debounced (250ms) preview renders masked keys (`AIzaSyAd••••••••DI4w`) with per-type count badges (Google / Google-new / CrazyRouter), duplicate warnings, and an import-count label. Full key values are never written to preview HTML; the textarea is wiped on close/cancel.

- **i18n:** All modal strings added to en/es/pt-br/pt-pt/ar with English fallbacks baked into `tConfig()` calls.

- **Tests:** New `public/js/bulk-key-import-regression.test.js` (9 tests: format detection across mixed input, malformed rejection, in-paste dedup, idempotent re-import, maxKeys cap, null safety, mask-leak guard, runtime no-fetch guard). Registered in `test:tracked`; suite now 101 pass / 0 fail / 1 skip.

- Plan: `plans/bulk-import-key-vault-plan.md`

## SubFaber v1.5.7 (2026-09-22)

**Sampling — Top-K is now opt-in (default OFF):**

- **Top-K disabled by default for Gemini translations:** Ground-truth research shows fixed-size top-k truncation hurts subtitle translation quality versus adaptive nucleus sampling — Holtzman et al. 2020 (arXiv:1904.09751) showed top-k produces degenerative/repetitive text while top-p alone tracks human-like distributions; the min-p paper (ICLR 2025, arXiv:2407.01082) showed top-k fixed-size truncation collapses quality at higher temperatures; and Google has deprecated top-K (along with the rest of the sampling parameter family) for the latest Gemini models. Subtitle slots are short (1-3 words) and highly peaked — top-k admits noise tokens into the pool where top-p 0.85-0.95 dynamically narrows to the best 1-2 candidates. The adapter now only sends `topK` when the user explicitly enables it.

- **New `topKEnabled` config flag (default `false`):** `mergeProviderParameters()` sanitizes the new flag; `GeminiService` constructor honors `topKEnabled !== false` before falling back to `GEMINI_TOP_K` env. With the flag off (default), top-k is never sent to the API — pure nucleus sampling path.

- **UI toggle in Advanced Gemini panel (default OFF):** "Enable Top-K" switch replaces the always-visible number input in both the configure page (public/partials/main.html + configure.css toggle styles) and the file upload advanced panel. Turning the toggle on reveals the 1-100 number input. Config save/rehydrate and the advanced-modified bypass-cache check all respect the new flag.

- Research: `plans/topk-ground-truth-research.md`

## SubFaber v1.5.6 (2026-09-22)

**Prompt Quality — Persona-Free System Instruction (ground-truth backed):**

- **Persona role-play removed from Gemini 3 System Instruction:** Ground-truth research (Zheng et al. 2024, arXiv:2311.10054 — 162 personas × 2,410 MMLU questions × 9 models) shows personas in system prompts have **no or small negative effects** on objective-task accuracy, and role-play can derail reasoning (arXiv:2408.08631 — persona caused wrong answers in 13.78% of cases solvable without one). User's own A/B test confirmed: persona-free prompts produced livelier, more accurate translations. The SI now opens directly with the task definition ("Translate subtitle dialogue from...") instead of "You are SubFaber, an expert...".

- **Detailed style directives restored from pre-v1.5.3 backup:** The compression to v1.5.3 had collapsed the rich anti-pattern list into one generic line, degrading dialogue liveliness. Restored into the SI: never mirror foreign syntax/trailing modifiers/literal word order; never use formal copulas, formal conjunctions, dictionary jargon, or literal pronoun calques; preserve intentionally incomplete clauses for synchronization. The paired NEVER→positive-instruction pattern is back, now living in the System Instruction (per the Google doctrine: behavioral constraints belong in SI).

- **`<task>` block simplified to a pure task statement:** Style guidance is no longer duplicated between SI and user prompt — eliminating the double-emphasis duplication that existed pre-v1.5.3 (the old path sent the rulebook twice, inflating input tokens ~2x without measurable benefit).

- Research: `plans/persona-ground-truth-research.md`

## SubFaber v1.5.5 (2026-09-22)

**Bug Fixes:**

- **FinOps ledger 25x token inflation eliminated (streaming SSE chunks):** `updateUsageStats()` accumulated `usageMetadata` values across SSE chunks, but Google's streaming API reports the **cumulative** total on every chunk (not a delta). A 4-batch stream split into ~4 chunks per batch was counted 4x per batch: 44k real tokens reported as 1.13M (25x inflation). The ledger now takes the **maximum** value per stream — equivalent to "last write wins" but robust against out-of-order chunk delivery. For non-streaming `generateContent` (single usageMetadata report), behavior is unchanged. The CrazyRouter wallet only dropped RM0.31 (not RM1.40 as the receipt claimed), confirming the spike was a measurement artifact, not real billing.

## SubFaber v1.5.4 (2026-09-22)

**Bug Fixes:**

- **Redis cross-prefix migration error burst eliminated:** When the migration client's Redis connection dropped mid-probe (server `--timeout`, network blip, or container recreate), the probe loop continued issuing commands through the dead socket. With `enableOfflineQueue: false`, every remaining prefix probe rejected immediately with "Stream isn't writeable and enableOfflineQueue options is false", producing 6-10 ERROR lines per cache miss (observed: 8 errors across embedded/sync/auto keys in one request). The probe loop now detects this specific error, closes the stale migration client immediately, and breaks — the next `get()` opens a fresh connection. Genuine per-prefix migration failures (key not found, corrupt data) still log ERROR as before.

## SubFaber v1.5.3 (2026-09-22)

**Prompt Engineering Overhaul — Aligned with Google Gemini 3 Official Guidance:**

- **New Gemini 3 System Instruction (`GEMINI3_SYSTEM_INSTRUCTION`):** Per Google's official prompting guide (`ai.google.dev/gemini-api/docs/prompting-strategies#gemini-3`), behavioral constraints, role definition, output format, language-specific rules, and safety fallback have been moved into a dedicated System Instruction field processed before any user content. This is the single most impactful change — it separates *what the model is* (system) from *what the model does* (user prompt).

- **User prompt redesigned — concise Critical Rules replacing verbose `NEVER/INSTEAD` repetition:** The 7-rule enforcement block has been rewritten as concise numbered rules with XML section tags (`<task>`, `<demonstration>`, `<critical_rules>`, `<input>`). The few-shot Malay demonstration is retained (Google says always include examples). A final anchor phrase ("Based on the demonstration and rules above...") is placed after the input block, matching Google's long-context guidance.

- **Token cost optimization — batch input no longer duplicated:** The legacy `buildUserPrompt()` duplicated the entire XML batch in both `systemInstruction` and `contents`, effectively doubling input token costs. The new Gemini 3 path passes `GEMINI3_SYSTEM_INSTRUCTION` as systemInstruction and the batch text directly as user content, eliminating the duplication.

- **`PROMPT_TEMPLATES.primary/fallback` modernized:** The intra-slot localization rules have been rewritten as concise natural-language instructions inside `<task>` XML tags, replacing the verbose `NEVER/INSTEAD` patterns. The fallback (PROHIBITED_CONTENT) template adds a neutral-objectivity clause.

- **`DEFAULT_TRANSLATION_PROMPT` preserved for non-Gemini-3 providers:** Anthropic, DeepL, and OpenAI-compatible providers continue to use the legacy combined prompt. Only Gemini 3.x models use the new System Instruction path.

## SubFaber v1.5.2 (2026-09-22)

**Bug Fixes:**

- **Telegram notification silently killed by `advancedStats is not defined`:** The FinOps refactor (v1.5.0) that extracted the cost-receipt logic into `src/utils/telegramFinOps.js` accidentally deleted the DYNAMIC ADVANCED DIAGNOSTICS block from the normal translation path in `src/handlers/subtitles.js`, leaving two dangling references — `advancedStats` (used by the incident fallback line) and `diagnosticsSection` (used by the `teleMsg` template). The resulting `ReferenceError` was thrown inside the async notification IIFE before `axios.sendMessage` could run, silently suppressing every Telegram notification after a successful translation ("Ralat dalam blok async FinOps: advancedStats is not defined"). The block has been restored 1:1 from the working xEmbed implementation in `index.js` and the incident fallback now uses a proper string check (`advancedStats !== ''`) consistent with `index.js`.

## SubFaber v1.5.1 (2026-09-22)

**Bug Fixes:**

- **SubDL User-Agent corrected:** The hardcoded fake `StremioSubtitleTranslator v1.0` identifier has been replaced with `SubFaber v${version}`, matching every other provider. SubDL now sees the real app identity.
- **SubSource orphaned fallback promise cleanup:** The parallel fallback download (details→CDN race) now attaches no-op `.catch()` handlers to losing promises after `Promise.any()` settles, preventing unhandled promise rejections when the primary download wins.
- **SubSource User-Agent configurable:** The hardcoded Chrome/131 browser UA can now be overridden via the `SUBSOURCE_USER_AGENT` environment variable.
- **SubDL legacy call pattern deprecation warning:** The old 3-argument `downloadSubtitle(fileId, subdl_id, subtitles_id)` pattern now logs a deprecation warning directing callers to `downloadSubtitle(fileId, { timeout })`.
- **Unused imports removed:** `appendHiddenInformationalNote` + `isArchive` + `createEpisodeNotFoundSubtitle` + `createZipTooLargeSubtitle` (subdl.js), `toISO6391` (subsource.js, opensubtitles-v3.js).

## SubFaber v1.5.0 (2026-09-22)

**New Features:**

- **Bypass cache is now permanent by default:** The user-scoped bypass cache no longer expires after 12 hours. Translations persist indefinitely until manually purged via the 3-click cache reset. A positive `bypassCacheConfig.duration` still applies a TTL for users who explicitly configure one (capped at 12 hours). The 128 MiB LRU quota is retained so the oldest entries are still evicted when the namespace fills up.

- **Full billed-token tracking in the FinOps ledger:** `usageMetadata` is now recorded on every Gemini API attempt — successful, blocked (PROHIBITED_CONTENT), truncated (MAX_TOKENS) and rate-limited (429) alike — before any error checks run. The non-streaming `translateSubtitle()` path, which previously tracked 0% of attempts, now records usage via `recordUsageIfPresent()`. Ledger streams accumulate (`+=`) instead of overwriting, so multi-chunk SSE usage totals are no longer clobbered. Every failed batch and mismatch retry is now visible in the Telegram cost receipt.

- **Telegram V15 receipt — incident battle-log, effective/wasted token split and efficiency metrics:** The FinOps receipt now renders a 🚨 Incident Report section (one entry per recovery: type, batch, recovery action, burned-token estimate, outcome), a ✅ Effective vs 🔥 Wasted (retries) token split under Total Billed, an ⚡ efficiency line (entries/min, cost-per-entry) and a 💾 saved-cache destination line (bypass/translation/embedded). Clean runs show "🛡️ Incidents: None — clean run 🏆".

- **`gemini-3.8-flash` support (flagship, GA 2026-09-02):** Added to `MODEL_THINKING_PROFILES` (thinkingLevel default `medium`; supported levels `low, medium, high` — no `minimal`), `SAMPLING_DEPRECATED_MODELS` (3.x-strict — sampling params stripped), `MODEL_SPECIFIC_DEFAULTS` (temperature 1.0) and the FinOps pricing table ($0.75 in / $3.75 out, promotional until Dec 31, 2026). Also wired into the frontend thinking-level dropdown filter, quick-setup defaults and provider defaults.

- **Gemma 4 open models (`gemma-4-26b-a4b-it`, `gemma-4-31b-it`):** Added to `MODEL_SPECIFIC_DEFAULTS` (thinking disabled, full sampling, temperature 0.2), the frontend `SAFE_DEFAULT_MODELS` fallback list and the FinOps pricing table ($0 — free tier). Display labels read "Gemma 4 26B (Free)" / "Gemma 4 31B (Free)".

- **Per-model Advanced Settings visibility morphing (Phases 3-5):** The Advanced Gemini panel now reshapes itself per model family: **Gemma** hides thinking controls entirely; **2.5** swaps Thinking Level for the numeric Thinking Budget; **3.x-strict** hides the deprecated sampling controls (temperature, top-P, top-K, penalties) behind a new "Show deprecated sampling parameters" toggle; **3.x-legacy** shows everything. The Thinking Level dropdown options are now filtered to only the levels each model officially supports (e.g. `gemini-3.8-flash` shows only Low/Medium/High — `minimal` would be rejected by the API).

- **Shared FinOps module (`src/utils/telegramFinOps.js`):** The ~300-line FinOps receipt block (pricing table, model matching, token aggregation, live USD/MYR rate with 15-min cache, CrazyRouter wallet balance with 5-min cache, cost math and rendering) has been extracted from `subtitles.js` and `index.js` into a single module, eliminating copy-paste drift (`finalUSD` vs `totalUSD`).

**Bug Fixes:**

- **Redis migration client leak:** `_migrateFromAlternatePrefixes()` now wraps its body in try/finally and always closes the migration client, preventing idle ioredis connection accumulation on error paths.

- **Cross-prefix migration error spam eliminated:** The alternate-prefix probe now (a) skips entirely when the main Redis client is not ready (reconnect window — was producing bursts of "Stream isn't writeable" errors), (b) verifies the shared migration client's readiness before each sweep and releases stale clients, and (c) restricts probing to legitimate namespaces only (the old variant cross-product fabricated impossible prefixes like `stremiostremio:`). 80 error lines per 30 min → 0.

- **Redis idle connections no longer severed:** `--timeout` reduced from `300` to `0` in docker-compose so keep-alive app connections are not dropped by the server.

- **`REDIS_KEY_PREFIX` unified to `stremio:`** across `.env` and `docker-compose.yaml` (previously `stremio` without the trailing colon in compose — harmless after normalization but confusing).

- **`gemini-3.5-flash` reclassified as 3.x-strict:** Previously mis-classified as 3.x-legacy (sampling with temperature forced to 1.0); the Google deprecation list from Jul 21, 2026 includes it, so sampling params are now stripped.

- **FinOps `3.0-flash` pricing key renamed to `3-flash-preview`:** Matches the actual Google endpoint name (`gemini-3-flash-preview`; no `gemini-3.0-flash` exists).

- **`CACHE_TYPES.SUBTITLES` (never existed) removed from the Telegram delete flow:** The bot's "🗑️ Padam Subtitle Ini" button now correctly clears `EMBEDDED` + `SYNC` + `AUTOSUB` + `BYPASS` + `PARTIAL` + `TRANSLATION` for the registered keys.

- **Telegram bot hygiene:** Registry capped at 200 entries (was unbounded); registry ids use `crypto.randomBytes` instead of `Math.random`; the long-poll loop uses `setTimeout(poll, 1000)` instead of `setImmediate` (prevents I/O starvation); all `console.error`/`console.log` calls replaced with the structured logger; empty catch blocks on `answerCallbackQuery` acks now log at debug; the magic CrazyRouter quota divisor is now a named constant.

## SubFaber v1.4.91

**New Features:**

- **Real-time Gemini model discovery from the official Google API:** Both the base **Translation Model** dropdown (`#geminiModel`) and the **Advanced Model Override** dropdown (`#advancedModel`) are now populated live from the authenticated `v1beta/models` endpoint (filtered to `generateContent` capability) via a new `populateGeminiModelDropdowns()` helper. The stale hardcoded advanced-model list (which included unofficial/retired slugs such as `gemini-3.7-flash` mislabeled "beta" and the shutdown `gemini-3-pro-preview`) has been removed, and each discovered model now carries `outputTokenLimit`, `thinking`, `sampling`, `family`, and `alias` metadata for downstream decisions. A safe offline fallback list keeps the UI usable when the model endpoint is unreachable.

- **Four-state model-aware DOM morphing in Advanced Settings:** A new shared `getModelFamily()` classifier (mirrored between the backend driver and the config UI) drives `updateGeminiThinkingControl()`, which now reshapes the Advanced Gemini panel based on the selected model's family:
  - **`3.x-strict`** (`gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.7-flash`, `gemini-3.8-flash`): shows the Thinking Level selector and disables/grays out all sampling controls (temperature, top-P, top-K, penalties) with an explanatory note that these models manage sampling automatically.
  - **`3.x-legacy`** (`gemini-3-flash-preview`, `gemini-3.5-flash`, `gemini-3.1-*`): shows Thinking Level, locks temperature to `1.0` with a "recommended by Google" hint, and keeps the remaining sampling controls active.
  - **`2.5`** (`gemini-2.5-flash/-pro/-flash-lite`): swaps Thinking Level for the numeric **Thinking Budget** input (min `128` for Pro, `-1` dynamic/`0` disabled for Flash/Lite) and enables full sampling controls.
  - **`1.5 / 2.0 / Gemma / unknown`**: hides both thinking controls and enables full sampling.

- **Separated `systemInstruction` at the top level of the REST v1beta payload:** Translation requests (`translateSubtitle` and `streamTranslateSubtitle`) now send the system prompt as a dedicated top-level `systemInstruction: { parts: [{ text }] }` field in `GenerateContentRequest`, per the official Google reference, instead of relying solely on inlined prompt text inside `contents`. Added new Top-K (1-100), Frequency Penalty (-2.0 to 2.0), and Presence Penalty (-2.0 to 2.0) inputs to the Advanced Gemini panel, wired end-to-end through form build/save, rehydration, bypass-cache detection, and backend validation.

**Bug Fixes:**

- **Fixed critical parameter deletion wiping valid user tuning in `normalizeConfig()`:** The "absolute legacy cleanup" block in `src/utils/config.js` previously deleted `thinkingBudget` and `topK` from every saved config's `advancedSettings` on each load — silently discarding a Gemini 2.5 user's disable (`0`) / dynamic (`-1`) thinking budget and any custom Top-K. Only the genuinely legacy `minP` and `repetitionPenalty` keys are removed now; `thinkingBudget`, `topK`, `frequencyPenalty`, and `presencePenalty` are preserved and validated. Provider-parameter merging also now clamps `thinkingBudget` to `-1..200000` (was `0..200000`, which broke the dynamic `-1` mode) and accepts Top-K and both penalties.

- **Aligned the model matrix with the official Google deprecation timeline:** Model classification now follows the verified July 21, 2026 changelog boundary — sampling parameters (`temperature`/`top_p`/`top_k`) are stripped only for the GA releases from that date onward (`gemini-3.6-flash`, `gemini-3.5-flash-lite`, and newer `3.7`/`3.8`), while earlier 3.x models are classified `3.x-legacy`. The `thinkingLevel` fallback for `disabled`/`off`/empty is now always `low` (never `minimal`, which returns an API error on 3.7/3.8 Flash), profile matching uses exact-then-longest-prefix (so `gemini-3.5-flash-lite` no longer mismatches the `gemini-3.5-flash` profile), `gemini-2.5-pro` thinking budget `0` is clamped to the documented `128` minimum, and the output-token fallback is standardized to `65536` across all routes. Added six ground-truth regression tests (GT-1 to GT-6) locking this behavior.

**Breaking Changes:**

- **Removed the SCS, Wyzie Subs, and Subs.ro subtitle providers:** The subtitle source lineup is now OpenSubtitles (Auth + V3), SubDL, and SubSource only. The three removed providers' services, configuration UI, Quick Setup entries, validation endpoints, health probes, credential encryption fields, and locale keys were deleted across backend and frontend, along with the now-empty "More Providers (beta)" section. A migration sweep in `normalizeConfig()` drops orphaned provider keys from previously-saved configs automatically. Regression suite: 83/83 passing.

## SubFaber v1.4.90

**Improvements:**

- **Updated and secured the complete npm dependency tree:** All direct dependencies are now at their newest compatible releases, with validated major upgrades to dotenv 17, Express 5, gpt-tokenizer 4, ioredis 6, and rate-limit-redis 6. The unused direct `node-fetch` dependency was removed, scoped compatible overrides patch the stale `path-to-regexp` and `tmp` versions still requested by the current Stremio Addon SDK without replacing Express 5's modern router, and npm's strict install-script allowlist approves the pinned optional macOS watcher while explicitly blocking an obsolete Node.js 0.11-era binary downloader buried in the 7-Zip compatibility tree. The resulting production and development trees report zero `npm audit` vulnerabilities, down from 27 advisories including 14 high-severity findings.

- **Moved the supported runtime to maintained Node.js releases:** The production image now uses Node.js 24 Alpine instead of the end-of-life Node.js 20 line, package metadata declares Node.js 22.9 or newer with the pinned npm 11.17 package manager, and Docker installs production dependencies with the current `--omit=dev` option.

- **Reduced Docker build overhead:** Image creation no longer recursively changes ownership across the complete production dependency tree; application files remain read-only while `/app` and the cache, data, log, and key paths retain the ownership and permissions needed at runtime.

- **Modernized the Docker publishing workflow:** Checkout and every Docker action now use their current Node.js 24-based major releases, removing the GitHub Actions Node.js 20 deprecation warning while preserving the existing multi-platform image tags and registry cache behavior.

- **Added automated Node.js compatibility and security checks:** Pushes and pull requests now use the project-pinned npm version to run the complete regression suite on Node.js 22 and 24, and fail on high-severity production dependency advisories before changes reach a release.

- **Added routine dependency maintenance:** Dependabot now checks npm packages, GitHub Actions, and the Docker base image weekly, grouping compatible npm and Actions minor/patch updates to keep review noise manageable.

**Bug Fixes:**

- **Stopped Redis-backed routes and saved configuration pages from hanging during startup:** The isolation-derived fallback prefix previously made full cross-prefix migration appear enabled even when a stable `REDIS_KEY_PREFIX` was configured, causing every replica to perform unbounded Redis `SCAN` walks before storage initialization completed. Explicit-prefix deployments now skip those startup-wide scans unless `REDIS_PREFIX_MIGRATION=true` is deliberately set, while deterministic per-key recovery from legacy prefix variants remains available on cache misses so existing sessions are not lost. Session, manifest, and saved-config requests now return a retryable `503` after a bounded readiness wait instead of hanging behind the reverse proxy, and normal configuration-page service-worker startup takes its version from the rendered page rather than waiting on Redis-backed session statistics.

- **Fixed negative Redis cache-size metrics for session storage:** Deleting session entries no longer decrements a size counter that unlimited caches never increment, and health checks automatically repair negative counters left by older releases.

- **Fixed Stremio local and private-LAN stream URLs being falsely rejected across Sub Toolbox:** Embedded Subtitles, Automatic Subtitles, and Subtitle Sync no longer mistake opaque Stremio streaming-server route segments such as the torrent file index in `http://127.0.0.1:11470/<info-hash>/0` for a media filename. Their shared URL identity check now trusts explicit or extension-bearing filenames, retains the linked Stremio filename when a URL only exposes an opaque route, and prefers that linked metadata over weak resolver `name` or extensionless-path hints. The AutoSubs server-side cache/delivery guard uses the same rule, so a successful xSync fetch from localhost or a LAN streaming server is no longer suppressed as a hash mismatch.

## SubFaber v1.4.89

**Improvements:**

- **Expanded the Gemini model list with new models:** SubFaber now lists Gemini 3.5 Flash-Lite, 3.5 Flash, 3.6 Flash, and 3.7 Flash while retaining the supported Gemini 2.5 Flash, 2.5 Flash-Lite, 3 Flash Preview, and 3.1 Flash-Lite choices.

- **Added model-aware Gemini 3 thinking-level controls:** Config page and Sub Toolbox file-translation Advanced Settings now switch Gemini 3 models from the legacy numeric Thinking Budget input to Disabled, Minimal, Low, Medium, and High thinking levels.

- **Made Wyzie follow its current dynamic source inventory:** Wyzie searches now send the documented `source=all` value so the upstream service automatically queries every source available to the user's API-key plan.

- **Moved Wyzie key validation to the quota-free capability endpoint:** The Configure and Quick Setup validation flow now verifies keys through Wyzie's key-scoped `/sources` endpoint instead of spending a subtitle-search request. The backend also reports the key type plus currently available and restricted sources, and the free-key link now uses Wyzie's current `store.wyzie.io/redeem` address across the UI, locales, README, and troubleshooting guide.

- **Coordinated Redis maintenance across Kubernetes replicas:** Session-index verification and the one-time legacy translation-cache sweep now use the shared Redis distributed lock, so a multi-pod SubFaber deployment performs each full-keyspace maintenance pass once per maintenance window instead of once per pod. The unrelated 30-minute cache-metrics path no longer scans the full session namespace at all.

**Bug Fixes:**

- **Fixed startup on Node releases that cannot `require()` ESM-only dependencies:** `cacheable-lookup` v7 now initializes through a CommonJS-compatible dynamic import instead of crashing while `httpAgents` loads. Requests use Node's normal DNS lookup until the cache is ready, and continue with that safe fallback plus a warning if cache initialization fails.

- **Stopped SubDL downloads from exhausting a shared host's anonymous IP quota:** SubDL search and key validation were already authenticated, but the subsequent archive request omitted the user's key, making every account on a shared deployment consume the common egress IP's anonymous allowance. This caused successful searches to turn into download-time `429` subtitles and, when the request outlasted the proxy, an empty/failed subtitle response. Archive requests now authenticate with the user's configured key through the `x-api-key` header without placing it in download URLs or logs, and keyless legacy/malformed calls fail locally instead of falling back to anonymous downloads. A genuine per-key quota `429` now returns localized guidance in the subtitle shown by Stremio instead of incorrectly promising that a short wait will fix it.

- **Stopped non-quota OpenSubtitles errors from being mislabeled as an exhausted daily quota:** The final download handler previously rendered every HTTP 406 as `daily download limit reached`, even though OpenSubtitles also uses 406 for unavailable or rejected file IDs. It now preserves the upstream response through the shared error wrapper and shows the quota subtitle only when the response actually contains quota-exhaustion semantics, so users with downloads remaining are no longer given the false limit warning.

- **Hardened OpenSubtitles Auth against speculative player downloads:** Some clients probe multiple returned subtitle URLs before selection. A single atomic Redis operation now allows one initial request across all SubFaber replicas, defers other distinct files in the short window, and allows the file requested again as the real selection. The guard uses one expiring hash key rather than composing ownership locks and counters, with a bounded process-local fallback when Redis is unavailable.

- **Removed obsolete Wyzie sub-source choices from saved and new configurations:** Configure and Quick Setup no longer show the nine legacy source checkboxes that do not match Wyzie's live source API. Existing session configs automatically discard the old `subtitleProviders.wyzie.sources` object and persist the migration while preserving the enabled state and API key; the UI now explains that source selection follows the key's current Wyzie plan.

- **Kept Wyzie downloads working with its current direct-source URLs:** Wyzie may now return HTTPS download links hosted by the selected subtitle provider rather than a `sub.wyzie.io` proxy URL. SubFaber accepts and downloads those current URLs, validates that they use HTTPS, avoids misleading non-Wyzie-host warnings, and keeps the normal encoding/conversion path intact.

- **Fixed new Google AI Studio authorization keys failing Gemini validation:** Gemini keys using the new `AQ.` format are now kept intact and validated through the same `v1beta` model-discovery client and `x-goog-api-key` header used by real translations, instead of the validation-only `v1/models` request that rejected keys which otherwise worked.

- **Fixed Gemini 3 requests using retired generation parameters:** Gemini 3-family requests now send `thinkingLevel` instead of numeric `thinkingBudget`, omit legacy temperature/Top-K/Top-P fields rejected by current models, and use the correct output-token fallback. Legacy Gemini 2.x requests keep their existing numeric thinking and sampling behavior, base-model selections now apply their family defaults even when Advanced Settings is disabled, and Gemini 3 minimal reasoning is handled consistently by prompt, output-sizing, streaming, and structured-output paths.

- **Fixed original subtitle text being corrupted by incorrect character-encoding overrides:** Valid UTF-8 is now preserved before any legacy-codepage detection, so language hints can no longer reinterpret Unicode subtitle bytes as a regional Windows encoding. Generic Serbian subtitles now choose between Latin Windows-1250/ISO-8859-2 and Cyrillic Windows-1251/ISO-8859-5 using script-aware validation instead of assuming Cyrillic, while expanded Western, Central European, Baltic, Belarusian, and Macedonian hints prevent the same lookalike-codepage corruption across other affected languages.

- **Fixed SubDL rejecting plain subtitle payloads returned by its archive download endpoint:** SubDL sometimes returns a MicroDVD, SRT, VTT, or ASS file directly even though the URL is documented as a ZIP download. Positively identified plain subtitle structures are now decoded through the shared language-aware path and converted when needed, while JSON, HTML, and other invalid upstream responses remain rejected.

- **Stopped session deletion from scanning the entire shared Redis history keyspace:** Permanent session deletion now reads the user's bounded history store and sorted-set index, then removes only that session's known current and legacy history keys. It no longer performs three full Redis `SCAN` walks for every deletion, which previously made `/api/session/:token` hang behind the reverse proxy on large multi-pod installations even when deleting a brand-new session with no history.

- **Accepted provider archives that label SubRip files as `.srt.txt`:** Archive selection now recognizes the real-world double extension as SRT for both individual files and season packs while continuing to reject arbitrary `.txt` readmes and release notes. This fixes valid SubSource downloads that previously failed with `No subtitle file found in archive`.

## SubFaber v1.4.88

**Improvements:**

- **Hardened public add-on request handling against Stremio manifest polling and noisy installs:** configured manifest responses now use a short in-process cache and singleflight deduplication while still returning `no-store` headers to clients/CDNs, so repeated Stremio manifest refreshes no longer repeatedly resolve the same session/config. Missing session-token lookups now also use a short negative cache, and manifest caches are invalidated on session create/update/delete/pubsub events.

- **Protected provider fan-out from public subtitle-search bursts:** `/addon/:config/subtitles` now has a per-config Redis-backed limiter before SDK router construction and provider searches, returning an empty subtitle list when limited instead of spending provider/API budget.

- **Reduced request-log noise without hiding real warnings:** high-volume manifest request trace logging is now opt-in (`TRACE_MANIFEST_REQUESTS=true`), subtitle search tracing can be disabled separately, request-trace logs can be sampled independently, and token-shaped add-on/config URLs are redacted before request/manifest logging.

**Bug Fixes:**

- **Extended OpenSubtitles Auth invalid-credential suppression:** Known bad OpenSubtitles username/password pairs are now cached for 10 minutes, preventing repeated `/login` attempts while credentials remain wrong.

- **Suppressed repeated SubDL and Wyzie invalid-key searches:** SubDL `Not Authorized` responses and Wyzie `Invalid API key` responses now mark the hashed API key as invalid for 10 minutes in local memory and shared storage, so later subtitle searches skip the provider without calling upstream again until the cache expires.

- **Suppressed repeated AI model-list calls with invalid keys:** OpenAI-compatible provider model fetches (`/models`) and Gemini model discovery/validation now use the same 10-minute hashed invalid-key cache, avoiding repeated upstream calls after clear `401`/`403` authentication failures or Gemini `API key not valid` responses.

- **Skipped unconfigured API-key subtitle providers before search fan-out:** Wyzie and Subs.ro are now treated as disabled when they have no usable API key, preventing missing-key provider tasks and warnings from random/public requests.

## SubFaber v1.4.87

**Bug Fixes:**

- **Stopped OpenSubtitles Auth download quota errors from causing login storms:** `/download` `406` responses now only trigger a JWT refresh when OpenSubtitles explicitly says the token is invalid. Real daily-quota and invalid-file responses keep the existing JWT, do not clear the Redis token cache, and do not call `/login` again. Internal OpenSubtitles API queue pressure is now surfaced as transient `503` provider unavailability instead of a user-facing `429`, and subtitle download/resolve/content routes are no longer behind SubFaber's generic search limiter.

## SubFaber v1.4.86

**Bug Fixes:**

- **Removed route/cache fallback timers from subtitle list generation:** provider orchestration still uses the user's configured subtitle-provider timeout, while a separate 60s stuck-search guard only catches provider-search dedup/orchestration that truly hangs. Cache lookups for search revisions, local hashes, xEmbed, xSync, Auto, and SMDB are no longer hidden behind route-level fallback timers.

- **Stopped local subtitle cache indexes from rebuilding with Redis SCAN during subtitle requests:** xEmbed, xSync, and Auto now treat valid empty indexes as empty and invalid indexes as unusable instead of scanning the whole Redis keyspace on hot subtitle-list reads. Redis storage commands also have a bounded `REDIS_COMMAND_TIMEOUT_MS` default of 5000ms and do not retry command-timeout failures into long route stalls.

- **Hardened OpenSubtitles Auth login refresh coordination across replicas:** expired or missing Auth JWTs now refresh through a Redis-backed per-credential singleflight lock, so only one SubFaber instance performs `/login` for the same credentials while other requests wait for the shared token. The refreshed JWT is written to Redis before the lock is released, and invalid-credential suppression is now shared across pods.

- **Stopped OpenSubtitles Auth transient failures from being cached as complete subtitle results:** login/search rate limits, network failures, and temporary upstream failures now propagate as typed provider failures instead of silently returning an empty OpenSubtitles result set. Subtitle aggregation marks provider failures and skipped providers as partial results, preventing temporary OpenSubtitles outages from poisoning the normal subtitle search cache.

- **Removed OpenSubtitles Auth login cooldown/backoff:** `/login` `429` responses and rate-limit-like `403` responses only advance the next OpenSubtitles reservation according to the parsed retry window. They no longer write or read a separate shared cooldown that can block later searches for minutes, and invalid-credential suppression is back to a short 30-second window.

## SubFaber v1.4.84

**Improvements:**

- **Retirement of Gemini 3.1 Flash Lite Preview for stable model:** Relevant features like the base model dropdown, advanced Gemini model list, Quick Setup defaults, backend model-specific defaults, and saved-config normalization now use the GA `gemini-3.1-flash-lite` model instead of `gemini-3.1-flash-lite-preview`. Existing saved configs and advanced overrides with the preview slug are migrated before requests are sent to Gemini.

- **Switched Gemini fallback defaults to Flash Lite latest:** Hardcoded fallback paths now resolve to `gemini-flash-lite-latest` instead of the Flash alias when no explicit model is configured, including the `GeminiService` constructor, backend config defaults, frontend config helpers, Quick Setup handoffs, AutoSubs defaults, advanced-settings comparison defaults, and localized helper copy. Old `gemini-flash-latest` saved values are treated as legacy inputs and normalized to the Lite fallback.

- **Implemented OpenAI GPT-5-family request shaping for translation:** OpenAI Chat Completions requests now send `reasoning_effort` instead of the Responses-style `reasoning` object, so configured reasoning no longer breaks `gpt-5.4-mini`, `gpt-5.4`, `gpt-5.5`, and compatible GPT-5 chat models. GPT-5 pro-family requests routed to the Responses API now use `text.format` for structured output instead of Chat's `response_format`, and strict JSON schemas now use the OpenAI-required object root with an `entries` array envelope instead of a root array. Non-reasoning OpenAI models such as `gpt-4.1` no longer receive reasoning parameters even if an old config saved one.

- **Expanded OpenAI reasoning-effort configuration for current models:** The Configure page and file-upload toolbox now preserve and expose `none`, `minimal`, `low`, `medium`, `high`, and `xhigh` reasoning-effort choices where applicable. Backend and frontend config normalization now accept the same values, while the OpenAI provider maps or omits unsupported values per model family to keep requests valid.

- **Token Vault exports now create full configuration backups:** The vault's JSON export format now writes backup schema version `2` files that include each profile's full normalized configuration snapshot, including tuned AI/provider parameters, subtitle-provider settings, key rotation settings, toolbox flags, and other saved options, instead of only exporting local token metadata. Importing one of these full backups creates fresh server sessions with new tokens from the saved snapshots, restores the disabled state when possible, and then saves the restored profiles back into the local browser vault. Older token-only single-profile and full-vault exports remain supported and still import as local token references, so existing backups keep working.

- **Reworked OpenSubtitles Auth rate limiting to prevent avoidable upstream `429`s:** `/login`, `/subtitles`, and `/download` now reserve their OpenSubtitles REST send timestamp before the request is made. `/login` reserves both the shared `5 req/sec/IP` API gate and the stricter `1 req/sec` login gate atomically in Redis, so a login request can no longer take one slot, wait on the other, then send outside the real upstream budget. The Redis limiter keys now use a shared hash tag so multi-key reservations stay valid on Redis Cluster/Sentinel-style deployments, and requests that cannot fit inside the caller timeout fail before reserving a slot.

**Bug Fixes:**

- **Fixed file-upload model overrides to use the selected translation provider:** The `/file-upload` Advanced Settings model override now reloads its model list from the provider selected in Translation Options using the saved session credentials, including Gemini, OpenAI-compatible providers, Anthropic, DeepL, Cloudflare Workers AI, OpenRouter, and custom OpenAI-compatible endpoints. The dropdown no longer reuses stale models after provider switches, custom provider base URLs are preserved server-side without leaking to the page, and `/api/translate-file` now applies the chosen provider/model override to every queued upload even when the saved provider model is only a runtime override for that translation.

- **Removed the hard OpenSubtitles post-`429` cooldown:** an unexpected upstream `429` now only advances the next reservation according to OpenSubtitles response headers such as `ratelimit-reset`/`retry-after`; it does not write a internal cooldown and does not skip later searches because of that cooldown.

- **Stopped `/subtitles` searches from creating extra OpenSubtitles traffic through canonical redirects:** OpenSubtitles Auth search now sends alphabetically sorted, lower-cased GET parameters in the request URL instead of letting axios serialize an arbitrary params object. This follows OpenSubtitles' documented redirect-avoidance guidance, so one SubFaber search maps to one upstream `/subtitles` request instead of sometimes becoming request + redirect.

- **Removed the OpenSubtitles Auth provider-level search-result cache from the rate-limit fix:** search calls are paced correctly rather than hidden behind result caching.

- **OpenSubtitles Auth keep-alive now doesn't bypass the API gate:** the Auth REST keep-alive now probes `/infos/formats` through the same shared OpenSubtitles API limiter with no bearer token and no `/login` call. It is opportunistic (`0ms` queue budget), so it skips when real OpenSubtitles traffic is already using the shared budget, and it runs on a slower configurable cadence (`OPENSUBTITLES_AUTH_KEEPALIVE_INTERVAL_MS`, default 120s) instead of spending a slot at every generic keep-alive tick.

## SubFaber v1.4.83

**Bug Fixes:**

- **Hardened OpenSubtitles Auth against production `429` bursts:** the shared Auth API limiter now uses a Redis-backed leaky gate instead of a fixed one-second bucket, so clustered deployments cannot burst across window boundaries while staying nominally under `4 req/sec`. All `/login`, `/subtitles`, and `/download` API calls, including token-refresh retries, now pass through the same limiter, upstream `429`/rate-limit headers push a short cooldown back into Redis for every pod, and the local no-Redis fallback is conservative at `1 req/sec`. OpenSubtitles credential validation also uses the normal validation endpoint limiter before it enters the upstream login queue.

- **Fixed rate limiting failing open while Redis was late or unavailable:** the `express-rate-limit` Redis store no longer queues startup script loading behind the old 30-second Redis wait. The shared limiters now use Redis when the shared client is ready and immediately fall back to a per-process memory store when Redis is missing or a Redis command fails, so Stremio subtitle traffic no longer triggers `Redis not available for rate limiting after 30s` and no longer runs completely unmetered just because Redis is unavailable.

- **Removed requests caused by cache-buster redirects:** versioned addon paths such as `/addon/{token}/v1.4.83/subtitles/...` are now accepted as internal aliases, while unversioned addon paths are served directly with `no-store` instead of a `307` hop. Configure and Quick Setup keep generating unversioned manifest install URLs so installed Stremio transports are not pinned to a release-specific path.

## SubFaber v1.4.82

**Improvements:**

- **Added SCS Community/Auth modes:** SubFaber now allows an Auth mode where users can provide their own SCS auth key. Auth mode sends SCS the selected SubFaber languages through the upstream `langs` override so requests can avoid the broad all-languages search path (faster), while Community mode preserves the current shared-key behavior for users without an SCS key.

- **Fixed partial provider timeout results becoming sticky in subtitle search cache:** timed-out provider searches can still return the providers that finished in time, but SubFaber now marks those responses as partial and avoids caching them. This prevents a temporary target-only result set from hiding source-backed translation entries such as `Make Serbian` on later refreshes.

- **Fixed Stremio Firebase-hosted web app requests being rejected by the origin policy:** `https://stremio.web.app` is now included in the default known Stremio web frontend origins, and the official `*.stremio.com` wildcard allowlist is explicitly documented in the origin matcher so supported Stremio web clients follow the normal CORS path.

- **Added SCS auth-key setup across Configure and Quick Setup:** the main provider settings and Quick Setup source picker now expose the SCS mode choice and auth-key field, validate that Auth mode has a key before saving, preserve the setting when restoring sessions, and encrypt the SCS auth key alongside the other subtitle-provider credentials.

- **Fixed saved settings changing after refreshing Configure:** the normal page-load path no longer restores translation settings from an empty Just Fetch backup, so saved Learn Mode and other selections stay enabled unless the user is actually returning from Just Fetch mode.

## SubFaber v1.4.81

**New Features:**

- **Added complete Token Vault removal for saved sessions:** The Token Vault manager now includes a `Complete Removal` action that permanently deletes a token from SubFaber storage, clears the browser vault copy, and requires rewriting the exact token before deletion. Server-side deletion now removes loaded and storage-only sessions, alternate storage-prefix remnants, on-disk snapshot entries, token-linked history namespaces, and local caches; deleting the active page token detaches the page into a recovered draft so the current form state is kept only until the user saves again.

**Bug Fixes:**

- **Fixed Nuvio web clients being rejected by the origin policy:** `https://web.nuvioapp.space` is now included in the default known Stremio web frontend origins, so browser-origin addon requests from Nuvio follow the same CORS path as the other supported web frontends without opening a broad `*.nuvioapp.space` wildcard.

- **Fixed Quick Setup SubDL API-key validation false failures:** The `Test SubDL API` path now matches the real SubDL provider search request by including `subs_per_page`, which avoids `Not Authorized` responses for valid keys when actual SubDL search/download already works. The validation fix is in `/api/validate-subdl` and follows the documented SubDL search request shape from [SubDL's API docs](https://subdl.com/api-doc).

- **Fixed empty SubDL/SubSource API-key configs creating noisy no-result searches:** Omitted or keyless SubDL/SubSource configs now normalize to `enabled: false`, subtitle search dispatch skips those providers unless a usable API key is present, and the service-level missing-key fallback now logs at debug level and returns no results instead of producing provider errors.

## SubFaber v1.4.80

**Improvements:**

- **Relaxed background keep-alive probing for subtitle providers:** periodic provider keep-alive probes now wait up to `10s` instead of `5s` before timing out, which gives slower hosts more room to respond during idle warm-connection checks. Wyzie and SCS keep using background probes, but failed keep-alive pings for those two providers no longer feed the shared provider circuit breaker, so a slow or flaky idle probe cannot temporarily suppress real user searches for SCS or Wyzie anymore.

- **Fixed Wyzie Subs after the upstream API-key rollout:** Wyzie search requests now target `sub.wyzie.io` and include the required `key` query parameter, while the returned `sub.wyzie.io/c/...` download URLs continue to work through the existing subtitle download flow. SubFaber stores `subtitleProviders.wyzie.apiKey` alongside the other sensitive provider credentials with the normal session encryption/recovery path, adds `/api/validate-wyzie`, and updates both the main Configure page and Quick Setup wizard with a Wyzie API-key input, live validation button, redeem link to `https://sub.wyzie.io/redeem`, and corrected saved-source normalization for legacy `opensubs` configs.

**Bug Fixes:**

- **Fixed `ASS/SSA Passthrough` missing from Just Fetch settings and aligned the settings order across both config modes:** the no-translation (`Just Fetch`) config surface did not expose the passthrough toggle even though the main `Other Settings` card had it, and the visible option order had drifted between the two modes. Just Fetch now shows `Enable Sub Toolbox`, `Include Season Pack Subtitles`, `Hide SDH/HI subtitles`, `ASS/SSA Passthrough`, and `Force SRT output` in that order, and the main `Other Settings` card now places `ASS/SSA Passthrough` directly below `Hide SDH/HI subtitles` to keep both layouts aligned.

- **Fixed the Configure instructions modal shipping incomplete rewritten copy in v1.4.79:** the new theme-aware Configure instructions modal already had the styling hook and locale key for its intro copy, but the intro paragraph was never rendered and the shipped `en`, `es`, `pt-br`, `pt-pt`, and `ar` locale bundles all left `config.overlays.instructions.intro` blank. The modal now renders that intro, shows the missing `Translation timing` heading, and all supported UI locales ship the missing copy.

- **Fixed the Configure instructions modal overflowing off-screen on mobile:** the rewritten popup could size itself against unstable small-screen viewport height and keep too much internal spacing, which let the dialog extend past the visible viewport and hide the close button on phones. The mobile modal overlay now respects safe-area padding, uses a dynamic viewport height cap where available, aligns the dialog from the top on narrow screens, and trims the mobile header/content spacing so the instructions stay fully reachable and scroll correctly.

## SubFaber v1.4.79

**Improvements:**

- **Reworked SubFaber instructions in both Quick Setup and Configure:** Step 4 in Quick Setup now includes a dedicated `SubFaber instructions` link with its own nested popup layered above the wizard, explaining how `Make [Target Language]` lists work, why a single source language is usually best, and when to reload a subtitle after starting translation. The main Configure instructions modal was also rewritten around the same source-order/sync guidance and restyled with a theme-aware hero/card layout for light, dark, and blackhole themes. All supported UI locales were updated with the new copy.

**Bug Fixes:**

- **Fixed SCS subtitle IDs failing validation and downloads when the upstream API returned human-readable `sub.id` values:** live Stremio Community Subtitles responses expose label-like IDs with spaces, colons, or brackets that are not valid SubFaber route params and are also not the real download key. SubFaber now derives its stored `scs_...` `fileId` from the opaque token embedded in `sub.url`, wraps any unsafe upstream identifier into a route-safe base64url payload when needed, keeps legacy `comm_*` downloads working, and falls back to a future sanitized `sub.id` if SCS later normalizes that field upstream. That fixes the current validation failures without relaxing the general `fileId` contract and stays compatible with both current and future SCS payload shapes.

- **Fixed SubDL Cloudflare download blocks being misreported as API-key errors:** SubDL download failures that came back as Cloudflare challenge/block pages could previously fall through the generic `403` auth path and show users the wrong `SubDL API key error` guidance, even though the failure was on SubDL's download side. SubFaber now classifies those responses separately, shows a single `0 -> 4h` user-facing subtitle that says Cloudflare is blocking the SubDL download and to try another subtitle or later, and reuses the same copy for HTML challenge pages that arrive as invalid download bodies. SubDL ZIP downloads also now use a dedicated clean download client instead of inheriting JSON API headers from the search API client.

- **Fixed translated xEmbed embedded subtitles being served with forced `.srt` semantics even when the cached translation was preserved as ASS/SSA:** addon-path embedded translations could reassemble and persist native ASS/SSA payloads, but the translated `/xembedded/...` download route still treated them like plain SRT downloads. Translated xEmbed deliveries now use the same shared format-aware delivery path as embedded originals, preserving or converting ASS/SSA/VTT according to the active subtitle output settings and returning matching MIME types and filename extensions. The embedded translation cache now also records the actual stored translated format so future readers do not have to guess from stale source metadata.

- **Fixed Quick Setup language selection drifting from the main Configure language flow:** Quick Setup Step 4 no longer treats English as a permanently fixed source language. It now shows the current source language plus a `change` link that exits into the main `Source Languages` card with the wizard state preserved, and the wizard now persists/restores real `sourceLanguages` instead of hardcoding `eng`. Translate/Learn mode in Quick Setup now also uses the full `/api/languages/translation` target list with the shared extended-languages toggle and combined target+learn limit logic, restoring English and the regional/translation-capable languages that were missing there. Added regression coverage and finished the locale wiring for the new controls.

- **Hardened the Quick Setup restore path and instructions modal accessibility:** Quick Setup now clamps restored `sourceLanguages`, fetch selections, and combined target/learn selections back to the same server-driven limits enforced in the main Configure flow, so older or hand-edited configs cannot reopen with invalid over-limit language state and get re-saved unchanged. The nested Quick Setup instructions popup now traps `Tab` focus correctly, and the main Configure instructions popup close control is now a real keyboard-focusable button with localized accessibility copy.

## SubFaber v1.4.78

**Bug Fixes:**

- **Fixed delayed Config Page UI load:** `/configure` now bootstraps the current app version and language-selection limits directly into its generated HTML shell, inlines the main/footer/overlays/quick-setup partials into the first response, and loads `config.js` from that bootstrapped version instead of waiting on `/api/session-stats` before the page can initialize. That removes the late pop-in on some assets. The generated configure shell is also cached in memory.

- **Fixed misleading Gemini `429` guidance in logs and translation error subtitles:** Gemini rate-limit/usage-limit failures were still reusing the generic "wait a few minutes and try again" copy in the shared API error formatter and in the single-cue `0->4h` translation error subtitle, even though waiting often does not help when the key has simply exhausted its usage/quota. Gemini-specific `429` messaging now tells users to check API key usage/quota or use another key, the localized subtitle strings were updated to match.

- **Fixed OpenSubtitles Auth still hitting `429` on shared-IP multi-instance deployments:** the earlier distributed lock only serialized `/login`, but `/subtitles` and `/download` calls were still gated by a pod-local token bucket, so 2+ SubFaber instances behind one egress IP could still overshoot OpenSubtitles' shared `5 req/sec` cap and surface search-side `429` warnings. OpenSubtitles Auth now uses a Redis-backed cross-pod limiter for its API budget, keeps a small safety buffer at `4 req/sec` cluster-wide, falls back to the local bucket if Redis is unavailable.

- **Fixed Quick Setup using stale Gemini defaults and copy on the config page:** Quick Setup now reads the main Gemini dropdown's declared default option in `main.html` for its saved model, model-specific advanced defaults, and Step 3/summary labels instead of using separate hardcoded assumptions. Locale strings now use `{model}` placeholders, the wizard refreshes that dynamic copy after locale changes.

## SubFaber v1.4.77

**Improvements:**

- **Expanded provider connection warm-up and keep-alive coverage:** Startup connection priming now includes the OpenSubtitles Auth REST API host in addition to OpenSubtitles V3, SubDL, SubSource, Wyzie, Stremio Community Subtitles, Subs.ro, and the `dl.subdl.com` download host. OpenSubtitles Auth is warmed against its general `/api/v1` REST surface rather than `/login`, so the addon primes the real authenticated API host without burning user-auth login slots. Warm-up and keep-alive target selection now comes from one shared provider registry, so the same static hosts that are pre-warmed at startup are also the ones kept warm during idle periods instead of those two lists drifting apart over time.

- **Provider-specific connection health and agent alignment for OpenSubtitles Auth and SCS:** OpenSubtitles Auth now has its own circuit-breaker health key instead of piggybacking on OpenSubtitles V3, so auth-host health probing, success/failure accounting, and skip decisions reflect the real REST API host rather than the public V3 addon host. Stremio Community Subtitles warm-up and keep-alive probes now also use the same custom Chrome-like TLS/JA3-mimicking HTTPS agent as the runtime SCS client, which means the probes finally warm the actual socket pool and TLS fingerprint path that real SCS requests reuse instead of only touching the generic shared HTTPS agent.

**Bug Fixes:**

- **Fixed false nested-encrypted saved sessions:** Some session updates could persist already-encrypted fields back into the same token, wrapping Gemini keys, OpenSubtitles credentials, SubDL/SubSource keys, and provider API keys in a second AES layer instead of storing a single encrypted copy. On the next request, one decrypt pass still left those values looking like `1:iv:tag:ciphertext`, which made config normalization misclassify them as undecryptable, clear Gemini keys, fall back from OpenSubtitles Auth to V3, and log misleading "encryption key mismatch" warnings even though the token and encryption key had not changed. Sensitive inputs are now normalized before session saves so encrypted-looking values are unwrapped first, read-time decryption now unwraps nested layers with the current key, healed sessions update their stored fingerprint/integrity to the recovered plaintext config, and cache-hit/preloaded sessions now persist that repair immediately.

- **Fixed anime season resolution being lost for MyAnimeList and related anime IDs:** The anime resolver could collapse different Stremio/TVDB and TMDB season numbers into one field, which made seasonless anime episode IDs search the wrong season in some cases, such as `mal:57658:10` for Jujutsu Kaisen's third season resolving like season 1. Anime ID resolution now preserves separate season hints, uses the Stremio-facing season for normal subtitle matching, and still keeps TMDB-specific season data available for TMDB-native providers.

- **Fixed anime TMDB season fallback drifting across IMDb-only and TMDB-native providers:** Some season-specific anime rows only exposed `tmdb:` data even though the shared TVDB show still pointed to a usable IMDb mapping, which could block IMDb-only providers entirely. The resolver now backfills that shared IMDb mapping when it is unambiguous, while Wyzie and Subs.ro start with the Stremio-facing season and only fall back to TMDB-specific numbering when a TMDB-native lookup would otherwise return nothing. That keeps season-specific TMDB/TVDB hints available without causing wrong-season regressions.

- **Fixed malformed supported-prefix IDs being accepted too far into the pipeline:** Requests like empty/non-numeric anime IDs or non-numeric `tmdb:` IDs could still pass the prefix-level support check and only fail later in inconsistent ways. The Stremio ID parser and route validation now require structurally valid numeric IDs for supported prefixed formats, so malformed `mal:`/`tmdb:`/related anime IDs are rejected cleanly with validation errors instead of reaching lookup/render paths.

- **Fixed explicit wrong-season anime matches surviving provider-side filtering:** OpenSubtitles V3, OpenSubtitles Auth, SubSource, and Subs.ro now reject filenames that explicitly point to a different season/episode before anime episode-only heuristics can keep them. The shared explicit-parser now also catches common anime naming forms such as `S3 - 03`, `3rd Season - 10`, `Season 3 - 10`, and mixed alias strings like `... S3E10 / ... S01E57`, which reduces wrong-season subtitle leaks without falsely dropping entries that still contain a correct explicit alias for the requested episode.

- **Fixed colliding anime TVDB IDs inheriting arbitrary mappings:** Some anime entries share the same TVDB show ID across multiple seasons, specials, or movies. Resolver collisions are now treated as ambiguous by default instead of silently inheriting the last-seen mapping, and explicit IDs in the form `tvdb:{show}:{season}:{episode}` now disambiguate correctly.

- **Fixed filename season hints not being used to rescue ambiguous anime episode IDs:** Some Stremio anime requests arrive without an explicit season in the ID even when the stream filename already contains `SxxExx`. The subtitle search flow now applies that explicit filename season hint before anime ID resolution, which lets cases like `tvdb:377543:10` plus a `S03E10` filename resolve to the correct mapped season instead of staying ambiguous or falling back to season 1 behavior.

- **Fixed the standalone `/configure` shell being version-hardcoded:** `/configure` and `/configure.html` are now rendered through a server-side generator that injects the current `package.json` version at request time, so the shell stays aligned with the live app version instead of relying on a hand-edited release artifact. Regression coverage now validates the generated output.

- **Fixed brittle large-file xSync Complete-mode extraction paths:** Complete mode now routes oversized regular MKVs through the chunked local-OPFS demux backend before targeted recovery, aligns the larger OPFS watchdog budgets across offscreen/background paths, resumes stalled full-download reads from the last committed byte, recovers from transient OPFS write failures, and skips unsupported bitmap-subtitle OCR detours with a clear `OCR extraction is not implemented yet` failure. Unknown or stale embedded extract-mode values now also normalize to `complete`, so the embedded page, content script, and background service stay aligned on the same default extraction mode.

- **Fixed Auto Subs still taking the old multi-GB memory path on large direct files:** Embedded Subtitles Complete mode had already moved to disk-backed OPFS temp-file demux, but Auto Subs could still pull full non-HLS streams back into JS memory during Cloudflare / Assembly transcription prep and fail again on `2GB+` files. The matching xSync `1.0.9` update now keeps those full-stream autosubs inputs on OPFS through background fetch planning, offscreen audio decode, and AssemblyAI full-video upload preparation, uses the dedicated FFmpeg worker for large OPFS-backed decode instead of staged MEMFS copies, and scales the longer decode watchdogs for those runs.

- **Fixed the Embedded Subtitles page ignoring the ASS/SSA passthrough setting for extracted originals:** Extracted embedded tracks were still being delivered straight from the raw extension payload, so ASS/SSA originals could stay raw even when the main config page was set to convert them for delivery. The embedded page now prepares extracted originals through the same config-aware delivery path used by xEmbed originals: when `ASS/SSA Passthrough` is enabled, extracted ASS/SSA files are delivered as-is for both page downloads and xEmbed original delivery; when it is disabled, those same extracted originals are converted to SRT before delivery. Raw originals are still kept internally with format metadata so later xEmbed/original requests and translate-first flows follow the same delivery rule instead of drifting depending on which action happened first.

- **Fixed embedded translation history seeding the linked stream `videoId` with the embedded `videoHash` instead of the real Stremio video ID:** Embedded translations previously wrote history entries with `videoId = videoHash`, which made later metadata enrichment unable to resolve the actual movie or episode title and could leave embedded history cards stuck on weak track labels. The embedded page now forwards the linked stream `videoId` and filename when saving/extracting/translating tracks, embedded history now stores the real linked stream identity when available, and added regression coverage locks that request shape in place.

- **Fixed embedded-subtitles and auto-subs pages translation settings drifting from the main workflow:** `/embedded-subtitles` and `/auto-subtitles` now expose the same provider, workflow, batching, and batch-context controls as the other translation pages, and their APIs now apply those options instead of falling back to legacy timestamp-only behavior.

- **Removed the dormant `/translate-selector` helper route and its dead HTML subtitle picker:** nothing in the addon linked to it, and normal `Make ...` subtitle entries have always pointed directly to `/translate/{sourceFileId}/{targetLang}`. The unused route, its dedicated source-subtitle search helper, validation schema, HTML generator, error handler, and selector-only locale strings are gone, while the useful regression coverage for season-pack filtering, deduplication, ranking, per-language caps, and orchestration timeout behavior now stays on the live normal subtitle fetch route.

**Notes:**

- **Seasonless anime `tvdb:` episode IDs can still be ambiguous when no season signal exists:** When upstream TVDB data reuses one show ID for multiple seasons or specials, `tvdb:{show}:{episode}` does not always identify a single canonical season. If the request also carries a filename with an explicit `SxxExx`, SubFaber can now use that as a disambiguation hint, but otherwise explicit `tvdb:{show}:{season}:{episode}` IDs are still required.

- **`tmdb:` TV episode support is still provider-dependent:** TMDB-native providers such as Wyzie work correctly with `tmdb:` TV episode IDs, but IMDb-only providers can still miss some TMDB TV requests when TMDB-to-IMDb fallback metadata is incomplete upstream.

## SubFaber v1.4.76

**Bug Fixes:**

- **Fixed new Token Vault miscounting live profiles and stranding older tokens:** Browsers that already had a live config token before the new Vault UI shipped could show `0/5` even with a real profile loaded, because the page tracked the active token separately from the new browser-local vault store and never backfilled it into the local profile list on load/refresh. That also meant `Add new profile` or switching to another profile could detach the page from the live token, clear its local pointer, and make the old profile appear gone even though the server session still existed. The config page now counts the current live profile correctly, backfills active tokens into the local vault when it is safe, preserves the current profile before opening a fresh draft or switching away from it, includes detached live profiles in full-vault exports, and hides Vault actions like local `Forget` when the token was never actually saved into the browser vault.

- **Fixed the Token Vault manager getting stuck on the old Disable button state for the live profile:** Disabling or re-enabling the token that is currently loaded on the page already worked on the backend, but the Profile Manager modal only refreshed the rail/launcher state and skipped re-rendering the manager view itself. That left the hero action button orange and labeled `Disable token` even after the session had already flipped to disabled, and it could also leave the route-state copy/actions stale until the modal was reopened. Active session context changes now re-sync the full Token Vault UI so the manager, rail, and related profile surfaces stay in step after live token state changes.

- **Fixed Docker deployments shipping without the in-app changelog file:** .dockerignore was excluding all Markdown files except README.md, which stripped CHANGELOG.md from the official image even though /api/changelog reads it from /app/CHANGELOG.md. Docker builds now keep CHANGELOG.md in the image, and the changelog loader now falls back to a small release-note stub that points users to the GitHub release page if the file is missing or malformed, instead of leaving the "What's New" panel blank.

- **Fixed the Embedded Subtitles page getting stuck on "Waiting for extension...":** The embedded page's generated client runtime had several regexes that were escaped for server-side JS instead of the final inline browser script, which produced a browser parse error before the page could schedule its `SUBFABER_PING` handshake. After correcting that, the same page still had an early init crash because linked-stream metadata rendering called an undefined `cleanDisplayNameClient()` helper before the ping bootstrap ran. The embedded runtime now escapes its `vtt`/`ssa`/`ass`/`srt` format-detection and MIME-filter regexes correctly for generated client code, restores the missing display-name helper, and includes regression coverage so the inline scripts compile cleanly and extension detection can initialize again.

- **Fixed cache-buster drift and redirect-prone shared assets across the tool, SMDB, Sync, and Configure pages:** `sub-toolbox`, `file-upload`, `auto-subtitles`, `sub-history`, `smdb`, and `subtitle-sync` were still emitting some shared UI assets (`sw-register.js`, `theme-toggle.js`, `subtitle-menu.js`, `combobox.css`, `combobox.js`, and toolbox favicons) without the `_cb` cache-buster query that the middleware expects. Most of those pages still appeared to work because the browser followed the resulting `307` redirects, but they were paying extra asset hops on every load and relying on redirect behavior for core JS/CSS. The remaining real runtime failure on the earlier pass was on `/sub-history`: `public/js/sw-register.js` still tried to register `/sw.js` without `_cb`, and browsers reject redirected service-worker scripts, so the page logged `The script resource is behind a redirect, which is disallowed.` and skipped service-worker registration on that load. The standalone `/configure` shell also still hard-coded `1.4.16` asset cache-busters after the app had moved to `1.4.76`, so browsers could stay pinned to stale immutable CSS/JS, and `sw-register.js` had to fall back to `window.__APP_VERSION__ === undefined` there. Tool, history, SMDB, and sync page generators now emit direct cache-busted asset URLs, `sw-register.js` registers `/sw.js?...&_cb=...` directly, the configure page now bootstraps the current app version and matching `_cb` tags again, and added regression coverage now compiles the affected standalone-page runtimes and asserts those cache-busted URLs stay direct and version-aligned.

## SubFaber v1.4.75

**New Features:**

- **Token Vault profile manager on the config page:** Saved session tokens now work like browser-local profiles instead of loose strings. The new floating Vault opens both a quick-switch rail and a full profile manager where you can keep up to 5 profiles, rename them, switch away from dirty drafts with save/discard prompts, and see clear states like live, draft, recovered, or disabled. Profiles can be enabled or disabled, copied as manifest/config links, installed in Stremio, opened in History or Sub Toolbox, validated, and imported/exported as raw tokens, URLs, single-profile JSON, or full-vault backups. If the vault is full, SubFaber previews which oldest local profile will be replaced before anything is removed.

**Improvements:**

- **Refreshed bundled anime ID mappings:** Updated the built-in anime ID database with newer IMDb, TMDB, TVDB, and season matches. `animeIdResolver` now also understands the newer upstream `season` format and skips known placeholder target-ID pairs, which makes offline anime matching more reliable.

**Bug Fixes:**

- **Fixed the config-page "Reset settings to default" flow:** Reset now clears browser/site data for that SubFaber page, including saved Vault entries, Quick Setup progress, preferences, cookies, service workers, Cache Storage, and IndexedDB, then reloads `/configure` as a fresh blank draft instead of dropping you into another saved profile. The warning text was also rewritten and localized to explain what is cleared, what returns to defaults, and what is **not** deleted: server-side tokens/profiles still exist and can be reopened later if you still have their token URL.

- **Fixed the config page instructions modal "Don't show this again":** SubFaber now uses one saved preference for this, migrates older values forward, updates it whether you check or uncheck the box, keeps the checkbox in sync when reopening the modal, and no longer lets app updates or cache migrations silently turn the popup back on.

- **Fixed ASS/SSA subtitle files from archive packs turning into `WEBVTT undefined` or empty output after extraction:** Some fansub files include blank lines inside the `[Events]` section, which made the converter stop reading dialogue too early and sometimes accept garbage output. SubFaber now cleans those lines first, validates converted VTT output before accepting it, falls back to safer recovery paths when needed, and rejects cue-id-only or otherwise malformed output. Successful ASS/VTT-to-SRT conversions are also validated and renumbered before translation, so broken cue numbering from third-party tools does not leak through.

- **Fixed SubDL episode searches keeping multi-episode packs that do not contain the requested episode:** Full-season packs are still kept, but explicit ranges like episodes 5-7 are now filtered out when the user asked for a different episode. That stops obviously wrong packs from surviving until a later "episode not found in this subtitle pack" failure.

- **Fixed Gemini model selection disappearing on the config page after reloads, migrations, and Quick Setup handoffs:** The base Gemini dropdown could be filled with backend-only alias values such as `gemini-flash-latest` that the UI does not list, which made the selector look blank. SubFaber now normalizes those values to the first visible dropdown option during page load, migrations, and Quick Setup, and aligns Quick Setup's Gemini defaults with that same visible model so it no longer saves mismatched advanced defaults.

- **Separated the main Gemini model from the advanced Gemini override across translation runs:** Advanced settings could overwrite the saved base Gemini model, mixing up the two selectors and feeding unsupported values back into the config page. SubFaber now keeps the main saved model unchanged, uses the advanced model only as a runtime override when explicitly enabled, and applies that same effective runtime model consistently across validation, history/cache metadata, toolbox/file-upload bootstrap data, and request handling.

- **Fixed provider search timeout drifting away from the subtitle timeout shown in settings:** Provider searches now follow the timeout you set in SubFaber instead of a separate hidden `PROVIDER_SEARCH_TIMEOUT_MS` override being able to wait longer or cut off sooner.

- **Fixed unsupported Stremio ID requests being filtered client-side before SubFaber could log them:** Unsupported or malformed IDs now reach SubFaber, get logged with the rejection reason, and return an empty subtitle list instead of disappearing before the server sees them. That gives consistent behavior and server-side visibility when Stremio sends something unsupported.

- **Improved subtitle matching for query-style subtitle requests that already reach SubFaber:** Some Stremio clients send subtitle details in the URL query string instead of the path format the addon SDK expects. SubFaber now rewrites those subtitle requests into the SDK-compatible form before routing, keeps unrelated query params, and logs when the normalization happens so request-shape issues are easier to spot.

- **Fixed weaker subtitle searches polluting stronger retries for the same title/episode:** Cache keys did not include stream details like filename, video hash, or video size, so a weak first request could be reused for a later better-informed one. Search keys now include normalized stream context, keeping low-information searches separate from stronger stream-aware retries.

- **Fixed Sub Toolbox embedded-track language resolution preferring stale guesses over trusted xSync/container metadata:** The toolbox now keeps richer xSync language fields, resolves track language using source-aware priority, and uses that same logic when saving embedded originals to xEmbed. That keeps stronger metadata in charge and improves exact/regional tag handling such as `pt-BR`, `pt-PT`, `es-419`, `zh-Hans`, and `zh-Hant`.

- **Fixed xEmbed, xSync, and AUTO entries disappearing after switching streams and coming back:** Local subtitle lookups used to rebuild from one fresh request hash, so missing or changed filename data could hide cached local entries when you returned to a stream. SubFaber now checks an ordered set of stronger hash candidates built from the current request, remembered stream activity, and persisted hash links, so those local entries survive stream switching more reliably.

- **Fixed xEmbed saves/translations not always showing up on the next subtitle refresh:** Saving embedded originals or creating xEmbed translations now invalidates stale cached subtitle lists immediately by bumping the per-user subtitle-search revision, so new xEmbed entries show up on the next refresh instead of waiting for unrelated cache churn.

- **Fixed xSync Complete extraction failing too easily on brief stream read errors and flooding the live log with FFmpeg noise:** Full-download mode now retries transient read failures up to 3 times, resumes with HTTP Range requests instead of restarting from zero, and still rejects clearly truncated or broken subtitle output. The live log also suppresses repetitive FFmpeg banner/metadata noise so real failures are easier to spot.

- **Hardened local hash recovery so weak videoId-only fallback hashes do not permanently link unrelated releases:** The videoId-only fallback is still used as a last-resort direct lookup, but it is no longer the main local subtitle hash and is no longer saved into the shared hash-link graph. That preserves SMDB plus local xEmbed/xSync/AUTO recovery while reducing cross-release mix-ups between different files for the same movie or episode.

## SubFaber v1.4.74

**Bug Fixes:**

- **Fixed config saves minting unintended fresh sessions after transient update failures:** The config page previously fell back to creating a brand-new session on generic update errors or network failures, which could strand users on a fresh empty state and make history/session-backed data appear lost. Save now preserves the current token and asks the user to retry when session storage returns `503`, when update requests fail, or when the network flakes out, instead of silently generating a replacement session. Added regression coverage for the new stable history identity and the empty-history no-scan path.

- **Fixed translation history disappearing after saving settings:** History identity was effectively tied to the recomputed config hash, so saving settings over the same session token could still move the user onto a different empty history namespace and make all prior cards appear to vanish. Sessions now persist a dedicated stable history user hash derived from the session token, and history reads/writes now prefer that stable session-scoped namespace instead of relying on the mutable config hash. Added a one-time legacy bridge on the history page so existing config-hash-based history is copied into the stable namespace when detected, preserving older entries after the upgrade.

- **Fixed empty translation history pages still taking 20s+ on large Redis deployments:** The `/sub-history` route could still fall back to the legacy per-user Redis `SCAN` recovery path when both the aggregated history store key and the sorted-set index were missing, so a user with no history could still pay the cost of walking a large shared Redis keyspace. Added a session-scoped fast path that skips the slow scan for modern empty history namespaces, so truly empty first-load history pages now return immediately instead of stalling on Redis keyspace scans. Also added stale-index cleanup during indexed reads so expired history entry IDs are pruned from the Redis zset instead of causing repeated dead lookups on later page loads.

- **Fixed the history page still feeling dead while stale Redis reads were in progress:** `/sub-history` no longer blocks first paint on the bounded stale-path history lookup. The route now returns the page shell immediately, shows a dedicated loading state, and fetches the history list asynchronously from a separate endpoint so the page stays responsive even when Redis is slow. Added an inline retry state for fragment-load failures instead of dumping the user onto a blank error page.

- **Extended the history fast-path freshness window from 15s to 60s:** The aggregated history store key is now trusted for 1 minute before the page falls back to the bounded Redis index refresh path. This keeps hot history pages on the cheap single-GET path longer and reduces how often users hit the slower indexed recovery path on busy public deployments.

## SubFaber v1.4.73

**Improvements:**

- **Docker timezone support for localized log timestamps:** The Docker image now installs `tzdata`, allowing the full IANA timezone database to be used inside the container instead of being limited to UTC. Added `TZ` configuration guidance to `.env.example` plus both compose files, and updated `docker-entrypoint.sh` to apply `/etc/localtime` and `/etc/timezone` automatically when `TZ` points to a valid zoneinfo entry.

- **Backward-compatible timezone-aware logger:** Application log timestamps are no longer hard-coded to UTC when `TZ` is configured. The logger now preserves the existing `toISOString()` UTC output when `TZ` is unset or invalid, but switches to local ISO-8601 timestamps with an explicit UTC offset when a valid timezone is provided. Added regression coverage for UTC fallback, valid named zones, and non-hour offsets such as `Asia/Kathmandu`.

**Bug Fixes:**

- **Fixed blackhole theme on Sub Toolbox pages, duplicate-looking theme toggle states, and theme persistence drift across pages:** The app had split third-theme identifiers (`blackhole` on config surfaces vs `true-dark` on most toolbox/tool pages), so selecting the third theme on the config page could make toolbox pages fall back to their default styling and make the toggle look like it had "light" twice. Theme handling is now unified so manual theme choices persist across the config page, Sub Toolbox, individual tool pages, SMDB, translation history, and the subtitle selection page, while each page still maps the shared saved preference to the theme token its CSS expects. Added legacy compatibility for older saved `true-dark` values, removed the last page-local toggle implementation that could drift from the shared logic, and fixed Quick Setup's config-page blackhole styling so its overlay/banner now match the active third theme correctly. Also stopped the shared toggle from writing a theme preference on first load when the user has not explicitly chosen one, so system theme following still works until a real manual selection is made.

- **Fixed translation history page stale-load latency and removed broad Redis history scans from the normal stale path:** The `/sub-history` page already had a fast-path aggregated store key, but once that cache aged past 15 seconds it fell back to scanning history entry keys and re-reading them one by one. On larger Redis datasets this still made stale page loads feel heavier than they should. Added a per-user Redis sorted-set history index (`histidx__{userHash}`) that is updated alongside each history entry write. History reads now use this bounded recent-entry index when the store key is stale, and only fall back to the legacy SCAN-based recovery path if no index exists yet. This keeps normal history-page work to a small, fixed set of recent entries instead of walking the broader history keyspace.

- **Fixed History-page Retranslate not actually starting a new translation or creating a visible new history card:** The old `/api/retranslate` route only purged cache and returned a translation URL, but the history page never navigated to that URL, so clicking `Retranslate` often did nothing user-visible and did not create a fresh history entry. The route now validates concurrency correctly, purges stale cache if present, creates a brand new `processing` history entry immediately, and then starts a fresh background translation using the same history request ID so the entry is later updated to `completed` or `failed` instead of disappearing. The History page button now sends the card metadata the backend needs, reloads the page after a successful start so the new card appears right away, and all retranslate copy/tooltips/messages were updated to describe the real behavior (`Start a fresh translation`) instead of the confusing old `Cache cleared` wording. Also fixed an async safety bug where cache-reset/retranslate concurrency checks called `canUserStartTranslation()` without `await`, weakening those guards.

- **Fixed backend/default workflow mismatch so XML Tags is now the true default everywhere:** The frontend already defaulted to `translationWorkflow: 'xml'`, but backend config loading still defaulted to `'original'`, and the `TranslationEngine` constructor also fell back to `'original'` when the workflow was missing or invalid. This created an inconsistent default depending on whether a request used saved config, normalized config, or direct engine construction. Updated both `getDefaultConfig()` and `normalizeConfig()` in `src/utils/config.js`, plus the engine-level fallback in `src/services/translationEngine.js`, so XML Tags is now the consistent default across addon translations, file upload defaults, and engine initialization.

- **Fixed ASS/SSA + "Send Timestamps to AI" dropping AI-adjusted timings during ASS reassembly:** The ASS-aware translation path previously rebuilt every `Dialogue:` line with the original ASS start/end times, even when the `ai` workflow returned corrected SRT timecodes. `reassembleASS()` now parses translated SRT timeranges and writes the translated start/end times back into the ASS `Start` and `End` fields while preserving original spacing and document structure. This restores the intended timing behavior of the `ai` workflow for ASS/SSA passthrough translations instead of silently degrading it to text-only reassembly.

- **Fixed ASS/SSA helper position mapping around `\N`, `\n`, and `\h`, and preserved drawing-mode payloads correctly:** The original helper recorded tag positions before normalizing ASS escape sequences, which could shift tags after translation when earlier line breaks or hard spaces were present. It also treated drawing-mode (`\p`) vector payloads as ordinary translatable text. Reworked `assTranslationHelper.js` so it extracts normalized clean text and a unified list of preserved raw ASS segments, including override tags and drawing payloads, using positions based on the normalized text stream. Re-insertion now maps those preserved segments proportionally back into the translated line, keeping drawing commands intact and out of the translation request while avoiding post-`\N` tag drift.

- **Fixed weak ASS/SSA detection in the make-translation route:** The addon translation path used an inline case-sensitive content check for `[Script Info]` plus `[V4+ Styles]` / `[V4 Styles]`, which missed valid lowercase or variant ASS/SSA payloads. Replaced that check with the shared `detectASSFormat()` utility from `src/utils/subtitle.js`, so the ASS-aware wrapper path now reliably activates for both ASS and SSA inputs that the rest of the codebase already recognizes.

- **Fixed stale ASS/SSA passthrough semantics and workflow copy on the main config surface:** The old config page still rendered the checkbox as "Convert ASS/SSA to VTT" with the box checked by default, even though the JS logic already treated checked as passthrough. Updated `public/partials/main.html` so the control is rendered as `ASS/SSA Passthrough`, unchecked by default, matching the stored config semantics (`convertAssToVtt: true` means conversion enabled; `false` means passthrough). Also updated the main-page description, the URL-extension helper text, and locale workflow copy so they no longer claim translations always auto-convert, and so workflow labels/tooltips consistently describe XML Tags as the default, Original Timestamps as legacy, and JSON as a supported workflow option.

## SubFaber v1.4.72

**New Features:**

- **Added 3 new Wyzie subtitle sources (Kitsunekko, Jimaku, YIFY):** The Wyzie API added 3 new subtitle providers — **Kitsunekko** (anime subtitles), **Jimaku** (Japanese anime subtitles), and **YIFY** (movie subtitles) — bringing the total from 6 to 9 available sources. Added the new providers across the full config stack: backend `allSources` array in `wyzieSubs.js`, config defaults and migration/backwards-compatibility fallback in `config.js`, form population and collection logic in `config.js`, new checkboxes in the main settings page (`main.html`) and Quick Setup wizard (`quick-setup.html`), and state defaults/reading/restore in `quick-setup.js`. New sources default to disabled for new users; existing Wyzie users who had sources enabled get the new providers auto-enabled via the migration fallback. All 3 providers use the same Wyzie API response format — no backend logic changes were needed.

- **"ASS/SSA Passthrough" setting exposed to all users:** The `convertAssToVtt` toggle was previously hidden. It is now always visible in the Settings section for all users, since ASS passthrough is production-ready with the new translation pipeline. Removed `display:none` from `main.html`, and removed devMode gating in `config.js` (`toggleConvertAssToVttGroup()` function and config-load visibility).

- **ASS/SSA subtitles:** ASS/SSA subtitles can now be fetched and translated while preserving their original format — styles, fonts, colors, positioning tags (`{\an8}`, `{\pos()}`, `{\b1}`, etc.), and document structure (`[Script Info]`, `[V4+ Styles]`, `[Events]`). Previously, all ASS/SSA subtitles were unconditionally converted to SRT before translation. The new pipeline uses a wrapper approach: (1) parse ASS dialogue entries, separating override tags from translatable text, (2) build a temporary SRT from the extracted clean text, (3) translate via the existing `TranslationEngine` (unchanged), (4) re-inject translated text back into the original ASS structure with tags restored at proportionally-mapped positions. New `assTranslationHelper.js` utility (~280 lines) with `parseASSForTranslation()`, `buildSRTFromASSDialogue()`, and `reassembleASS()` functions. Modified `subtitles.js` to pass `skipAssConversion` to all 14 provider download calls in both pre-flight and main translation paths, detect ASS format via content inspection (`[Script Info]` + `[V4+ Styles]`), conditionally bypass `ensureSRTForTranslation()`, and reassemble ASS after translation completes. Added `_ass` cache key variant in `cacheKeys.js` to prevent format collisions between ASS and SRT translations in the permanent (shared) cache. Updated `index.js` translation route to detect payload format via `detectSubtitlePayloadFormat()` and serve correct `Content-Type` (`text/x-ssa`) and file extension (`.ass`/`.ssa`) in all 3 response paths (bypass cache, permanent cache, main response). Learn Mode compatibility preserved: translated ASS content is converted to SRT via `ensureSRTForTranslation()` before `srtPairToWebVTT()` pairing.

- **ASS/SSA format-aware subtitle file selection in archives:** `findSubtitleFile` in `archiveExtractor.js` now respects the ASS passthrough setting when selecting subtitle files from archives. When `skipAssConversion` is enabled, the function prioritizes ASS/SSA files over SRT files (using a `primaryFiles`/`secondaryFiles` abstraction) for both season-pack episode matching (anime + TV patterns) and single-file selection. Previously, the function always searched SRT files first regardless of passthrough setting — ASS files were only found via the all-entries fallback, which worked by accident but would select an SRT file over an ASS file when both existed in the same archive.

- **Automatic URL extension enforcement for ASS passthrough:** When ASS passthrough is enabled (`convertAssToVtt: false`), the addon now automatically forces `urlExtensionTest` to `'none'` (no file extension in subtitle URLs). Previously, subtitle URLs were built with a `.srt` extension by default, causing an extension/payload mismatch when the actual content was ASS/SSA — Stremio would request a `.srt` URL but receive ASS content. The enforcement is applied in three places: backend config normalization (`src/utils/config.js`), frontend `collectConfig()` (`public/config.js`), and the existing URL builder in the subtitle handler (`subtitles.js:2860-2862`) already handles the `'none'` value correctly by setting both `urlExtension` and `translationUrlExtension` to empty strings. The serving route at `index.js` detects the payload format dynamically and sets the correct `Content-Type` header (`text/x-ssa; charset=utf-8`) regardless of URL extension.

PS: Partial delivery during translation remains SRT (from the translation engine), with final ASS reassembly applied only to the completed output. Activated by unchecking "Convert ASS/SSA to VTT" in settings — when disabled and the source is ASS/SSA, the translation pipeline automatically uses the new ASS-aware path.

**Bug Fixes:**

- **Fixed phantom "New stream detected" notifications for streams watched hours/days ago:** The stream activity LRU cache had `updateAgeOnGet: true`, which reset the 6-hour TTL on every SSE connect, heartbeat, or page refresh — old entries essentially never expired as long as a toolbox tab was open. When opening a new toolbox/SMDB page, `subscribe()` would immediately send the cached entry as an `episode` event, triggering a toast for a stream that was watched days ago. Removed `updateAgeOnGet` so entries actually expire after 6 hours. Added a `firstSeenAt` timestamp to stream activity entries (preserved across heartbeat/enrichment updates) so clients can distinguish "stream started 3 hours ago" from "entry refreshed 10 seconds ago." Added a 30-minute age check (configurable via `STREAM_ACTIVITY_SNAPSHOT_MAX_AGE_MS`) in `subscribe()` that suppresses stale cached entries from being sent to new SSE subscribers. Added a matching client-side staleness guard in `quickNav.js` that checks `firstSeenAt` against `window.__SUBFABER_PAGE_LOAD_TIME` before showing a toast, catching stale data from the polling fallback path that bypasses the server-side SSE check.

- **Fixed ghost linked streams with non-matching hashes on the same title:** When Stremio sent multiple subtitle requests for the same `videoId` with slightly different filenames (different stream sources, URL encoding differences, different addons), `deriveVideoHash()` produced different MD5 hashes, and the merge logic in `recordStreamActivity()` allowed the hash to flip — triggering a "new stream" notification for what was really the same stream with a mangled hash. Strengthened the hash drift guard: when the previous entry already has an authoritative filename+hash pair for the same `videoId`, the incoming hash is rejected regardless of whether the incoming payload has a filename or not. Additionally, notifications now only fire when the `videoId` actually changes — field enrichment for the same `videoId` (e.g., empty hash → real hash) is stored silently without broadcasting. The SMDB page's `handleStreamLinked()` also gained a duplicate-videoId guard and uses `firstSeenAt` for its staleness check. The `_handleRemoteStreamEvent` Redis pub/sub handler now applies the same change-detection guards instead of blindly setting LRU entries and notifying listeners.

- **Fixed Google Translate failing on larger subtitle files:** The `GoogleTranslateProvider.callTranslate()` method used `axios.get()` with `params`, placing the entire joined subtitle text into the URL query string. Google's endpoint returns HTTP 400 (Bad Request) when the URL-encoded payload exceeds ~15K characters, which commonly happens with batches of 300+ subtitle entries. Switched `callTranslate()` from GET to POST with `application/x-www-form-urlencoded` body, eliminating the URL length ceiling entirely. Additionally, added internal chunking (`chunkTexts()` + `_translateChunked()`) that splits large payloads into ~6K-character chunks at entry boundaries when the joined text exceeds `MAX_CHARS_PER_REQUEST`. Each chunk is translated in a separate sequential API call and results are reassembled in correct order. A graceful fallback (`_isPayloadTooLargeError()`) detects 400/413/414 status codes and automatically switches from single-request to chunked mode, providing resilience even if Google changes their exact limit. All changes are self-contained in `googleTranslate.js` — no modifications needed to the `TranslationEngine` or handler code. The fix applies regardless of whether Google Translate is configured as the main or secondary/fallback provider, since all code paths call `GoogleTranslateProvider.translateSubtitle()`.

**xSync Extension:**

- **OPFS-based stream download for large files (fixes "Array buffer allocation failed"):** The xSync extension previously pre-allocated a single `Uint8Array(totalBytes)` in RAM when downloading full streams in Complete mode — any file exceeding the browser's ~2-4 GB memory ceiling would crash with "Array buffer allocation failed." Added a new `fetchFullStreamBufferOPFS()` function that streams download chunks directly to the Origin Private File System (OPFS) via `FileSystemWritableFileStream`, avoiding the upfront memory allocation entirely. After download completes, the file is read back as an `ArrayBuffer` using the browser's memory-mapped file I/O (significantly more efficient than pre-allocating a contiguous buffer). A `fetchFullStream()` dispatcher reads the user's preferred mode and delegates to either the OPFS or legacy RAM path. If OPFS is unavailable (e.g. older browser), it silently falls back to RAM. All 5 call sites across embedded-subs extraction (`extractEmbeddedSubtitles`), autosync audio extraction (`extractAudioFromStream` — 3 sites), and Assembly AI autosubs (`handleAssemblyAutoSubRequest`) now route through the dispatcher. Return shape is unchanged (`{ buffer, totalBytes, contentType }`), so all downstream consumers (FFmpeg offscreen page, subtitle extraction, audio decoding) work without modification.

- **Stream Buffer Mode setting:** Added a new "Stream Buffer Mode" dropdown to the xSync options page (General → Global Behaviour section) with two options: **Disk (default)** — uses OPFS, safe for large files; **RAM** — legacy in-memory path, faster but may crash on files >2 GB. The setting is stored in `chrome.storage.sync` under `xsync-settings` and read by the background service worker before each full-stream download. Default is Disk for safety.

- **Fixed FFmpeg subtitle extraction silently doing nothing (bare core no-op):** The offscreen FFmpeg bare core's `run()` function checked for `module.exec` then `module.callMain` to invoke FFmpeg, but `ffmpeg-core.js` exports neither symbol. The fallthrough `?: 0` silently returned success without ever executing FFmpeg, causing all subtitle extractions via the bare core path to report "No subtitle streams found" regardless of whether the file contained subtitles. Combined with `forceBareCore = true` (which bypassed the working ffmpeg.wasm wrapper), the offscreen demux path was completely broken. Fixed by setting `forceBareCore = false` to restore the ffmpeg.wasm wrapper path, and replaced the silent fallthrough with an explicit `throw` so a missing entry point is immediately surfaced as an error. Applied the same safety fix to `background.full.js`.

## SubFaber v1.4.71

**Improvements:**

- **Translation history page now loads instantly:** The `/sub-history` page previously blocked on a sequential enrichment loop that called external APIs (Cinemeta/Kitsu, 7.5s timeout each) and performed 3 Redis round-trips per entry — all before sending any HTML. With 20 history entries this could take 4–20+ seconds. The page now renders immediately after fetching history data, with enrichment running in the background (fire-and-forget after `res.send()`). Missing titles are resolved in parallel via `Promise.allSettled` and storage writes are batched into a single store-key update instead of per-entry read-modify-write cycles. Entries that already have titles (the common case — titles are resolved at translation time) display normally; entries still showing "unknown" are enriched in the background for the next page load.

## SubFaber v1.4.70

**Improvements:**

- **Added Gemini 3.1 Flash Lite as the new default translation model:** Added `gemini-3.1-flash-lite` ("Gemini 3.1 Flash Lite") to the model dropdown in the config page and set as default.

- **Switched all hardcoded model fallbacks to `gemini-flash-latest` alias:** All `|| 'fallback'` patterns across the codebase — `GeminiService` constructor, `normalizeConfig()`, `getDefaultConfig()`, `ensureAutoSubsDefaults()`, `areAdvancedSettingsModified()`, `loadSettings()`, `collectConfig()`, and Quick Setup `buildConfigObject()` — now use `gemini-flash-latest` instead of a pinned model version. This `-latest` alias always resolves server-side to Google's current Flash model, making fallbacks future-proof without code changes when new model versions are released.

- **Full localization of the Quick Setup wizard:** Translated the entire Quick Setup wizard into all 5 supported locales (English, Spanish, Brazilian Portuguese, European Portuguese, and Arabic). Added 123 translation keys per locale under `config.quickSetup` covering all 7 wizard steps — mode selection, subtitle sources, AI translation, language selection, extras, learn language selection, and summary/install — plus navigation, validation messages, and status indicators.

- **Quick Setup no longer enables Single Batch Mode by default:** The `buildConfigObject()` in the Quick Setup wizard previously set `singleBatchMode: true`, causing new users to start with single-batch translation enabled. Changed the default to `false` so new setups use the standard multi-batch translation mode.

**Bug Fixes:**

- **Fixed "Too many session creation requests" error after ~10 config saves:** The `/api/update-session/:token` endpoint was incorrectly using `sessionCreationLimiter` (10/hour, IP-based) — the same strict rate limiter meant only for new session creation. Every config save (even updates to an existing session) counted against the 10/hour creation quota, locking users out with a 429 error after approximately 10 saves in an hour. Created a separate `sessionUpdateLimiter` (60/hour) with its own Redis key prefix (`rl:sessupdate:`) for the update endpoint.

## SubFaber v1.4.69

**Improvements:**

- **Expanded SubDL and SubSource language normalization to cover 70+ previously unrecognized API response names:** Both providers' `normalizeLanguageCode()` functions now map all language names returned by their APIs back to ISO-639-2 codes, ensuring no valid subtitle results are silently filtered out. **SubDL** (20 languages added): the API returns names like `farsi_persian`, `Azerbaijani`, `Bosnian`, `Burmese`, `Esperanto`, `Georgian`, `Greenlandic`, `Icelandic`, `Kurdish`, `Macedonian`, `Malayalam`, `Manipuri`, `Sinhala`, `Tagalog`, `Tamil`, `Telugu`, `Urdu`, and the typo `Ukranian` — all now mapped. **SubSource** (51 languages added): the API returns names with typos (`Espranto`, `Gaelician`, `Northen Sami`, `Santli`, `Brazillian Portuguese`), compound formats (`Farsi/Persian`, `Chinese (Cantonese)`, `Chinese Bilingual`, `French (Canada)`, `Spanish (Spain)`), and uncommon languages (`Montenegrin`, `Luxembourgish`, `Toki Pona`, `Sylheti`, `Tetum`) — all now mapped. Added 38 mappings to SubDL and 55 mappings to SubSource. Verified all language names from both APIs normalize correctly.

- **Changed Latin American Spanish country code normalization to correctly fetch LatAm subtitles:** All 19 LatAm country codes (`es-MX`, `es-AR`, `es-CO`, `es-CL`, `es-PE`, `es-VE`, `es-CU`, `es-PR`, `es-DO`, `es-EC`, `es-BO`, `es-UY`, `es-PY`, `es-GT`, `es-HN`, `es-SV`, `es-NI`, `es-CR`, `es-PA`) now correctly normalize to `spn` (Latin American Spanish) in `normalizeLanguageCode()` instead of `spa` (European Spanish). Previously, only `es-419` (the generic UN M.49 LatAm code) mapped to `spn`, which meant providers that distinguish LatAm vs European Spanish (SubSource: `spanish_latin_america` vs `spanish`, Wyzie: `ea` vs `es`, OpenSubtitles V3: `spn` vs `spa` filtering) never received requests for LatAm-tagged subtitles when users selected a specific LatAm country variant. The `languageEquivalents` post-fetch filter (spa↔spn) partially masked the issue by accepting cross-tagged results that happened to come back, but providers that serve different results for each code were never queried correctly. Added a `Set` of LatAm country codes in the BCP-47 handler that maps them to `spn`. `es` (generic) and `es-ES` (Spain) continue to normalize to `spa`.

- **Fixed OpenSubtitles Auth silently returning 0 results for 5 languages due to strict API code requirements:** The OpenSubtitles Auth API only accepts the exact 74 codes from its `/infos/languages` endpoint — any other code (even valid ISO-639-1) silently returns 0 results with no error. Five languages were affected: **European Portuguese** (`por` sent `pt`, API requires `pt-pt` — 0 vs 31 results), **Latin American Spanish** (`spn` sent `ea`, not in API at all — now falls back to `es`), **Chinese** (`chi` sent `zh`, API requires `zh-cn` — 0 vs 8 results), **Norwegian Bokmål** (`nob` sent `nb`, API requires `no` — 0 vs 8 results), and **Norwegian Nynorsk** (`nno` sent `nn`, API requires `no`). Added explicit mappings in `searchSubtitles()` before the generic `toISO6391()` fallback. Also added `nob`/`nno` → `NO` and `zhs`/`zht` → `ZH` to SubDL's outgoing language map to prevent similar misses. All fixes confirmed via live API testing.

- **Fixed Dari and Kurdish Sorani subtitle searches sending garbage codes to providers:** `prs` (Dari) and `ckb` (Kurdish Sorani) are in the 433-language list but had no explicit outgoing mappings in SubDL or OpenSubtitles Auth. Both fell through to fallback logic that derived nonsense codes (`PR`/`CK` for SubDL, raw 3-letter codes for OS Auth) — silently returning 0 results. Added `prs → FA` and `ckb → KU` to SubDL's outgoing map, and `prs → fa` and `ckb → ku` to OpenSubtitles Auth's special cases, mapping them to their parent languages (Persian and Kurdish) which is what providers actually index. Verified via full scan of all 433 languages — these were the only two non-extended languages with broken outgoing codes. The remaining 65 unmapped languages (Acehnese, Balinese, Cantonese, etc.) are translation-only languages with no subtitle content on any provider.

## SubFaber v1.4.68

**Bug Fixes:**

- **Fixed LLM hallucinating ASS override tags in translated SRT subtitles:** The translation model (Gemini) sometimes injected `{\an8}` and other ASS/SSA positioning tags into translated subtitle text, even when the source SRT contained none. Added a post-translation cleanup step in `cleanTranslatedText()` that strips all `{\...}` ASS override tag patterns (e.g., `{\an8}`, `{\pos(x,y)}`, `{\b1}`, `{\fad(...)}`) from translated text. The regex `{\\[^}]*}` targets the unique ASS signature (opening brace + backslash) to avoid false positives on normal text.

- **Fixed Romanian (and 4 other languages) translating to Arabic instead of the correct language:** The `normalizeTargetLanguageForPrompt()` function used bare `nameKey.includes('oman')` to detect Arabic (Oman) regional variants, but `'romanian'.includes('oman')` is `true` — so Romanian, Romani, Aromanian, and Romansh all matched the Oman check and were sent to the AI as "Gulf Arabic". The same substring collision pattern affected 28 regional variant checks across Arabic, English, Korean, Serbian, Dutch, and Italian families (e.g., `'uk'` matched Sukuma/Chuukese/Inuktitut/Tumbuka/Volapük → British English; `'syria'` matched Classical Syriac → Syrian Arabic; `'south'` matched English (South Africa) → Korean). All `nameKey.includes()` checks now require the language family as a compound condition (e.g., `nameKey.includes('arabic') && nameKey.includes('oman')`), preventing cross-language false positives.

## SubFaber v1.4.67

**New Features:**

- **"What's New" changelog portal on the config page:** A visually immersive "portal" at the top of the configuration page that displays recent changelog entries. A "new" indicator dot appears when updates haven't been viewed yet, tracked via localStorage. Fully themed for light, dark, and blackhole modes. Pure CSS = zero JavaScript overhead!

**Improvements:**

- **Config page compactness overhaul:** Reduced vertical spacing across the entire config page for a more compact desktop experience. Smaller header (logo, title, subtitle), tighter section blocks and cards, smaller section/card icons (56→40px), compact toggle switches (56×32→44×24px), reduced form-group/label/input padding, smaller buttons, compact Quick Setup banner and Just Fetch Subtitles box, and tighter footer spacing. Reduced custom combobox dropdown height (~25% smaller padding, explicit 0.85rem font-size, smaller chevron and option items). Shrunk text/password input fields for API keys. Unified all Test/Load Models buttons to compact size. Moved Load Models buttons from provider title rows to sit inline next to their model dropdown selects. Styled all number inputs (temperature, top-p, retries, etc.) to match text fields — themed background, rounded borders, focus glow, hidden native spinners. Added styled chevrons to provider dropdowns.

- **Improved config page language description texts:** Updated the Source and Target language section descriptions to be clearer about how source languages relate to "Make (language)" translation lists, how original subtitles are fetched and displayed, and how target language subtitles and translation buttons work.

- **Selected languages field now only appears when populated:** The "Click languages below to add..." selected-languages container is now hidden until at least one language is selected. Applies to all language sections (Source, Target, Just-fetch, and Learn Mode).

- **Single-batch mode no longer forces bypass mode:** Users can now enable single-batch mode and independently choose whether to use the shared database or bypass mode.

- **Docker entrypoint with automatic permission fixing (su-exec):** The Dockerfile no longer sets `USER node`. Instead, the entrypoint starts as root, creates required directories (`/app/.cache`, `/app/data`, `/app/logs`, `/app/keys`), chowns them to PUID:PGID (env vars, default 1000:1000 = `node`), then drops privileges via `su-exec` before starting the app. This is the standard Docker pattern (used by postgres, redis, etc.) and handles the common case where Docker creates bind-mount directories as root on the host. Users should use `PUID`/`PGID` environment variables instead of the `user:` compose directive — the entrypoint handles everything automatically. If running as non-root (via `user:` directive), the entrypoint falls back to best-effort directory creation with actionable error messages.

- **Deterministic isolation key fallback instead of random ID:** When all methods of deriving a stable isolation key fail, the system now falls back to a deterministic hostname-based hash (`host_<hash>`) instead of a random `crypto.randomBytes` value. The previous random fallback changed on every container restart, causing the storage adapter to create a new cache directory each time — making all previously stored data unreachable.

- **Accurate storage initialization error messages:** Fixed `StorageFactory` logging "Redis storage initialization failed" when `STORAGE_TYPE=filesystem` and the filesystem adapter failed to initialize. The error message now correctly identifies the actual storage type that failed (e.g., "filesystem storage initialization failed"). The retry failure path also now logs actionable guidance about checking directory permissions when using Docker with custom UIDs.

**Bug Fixes:**

- **Fixed self-hosted addon resetting to defaults on container restart:** When using `user: ${PUID}:${PGID}` in docker-compose with bind-mounted volumes, the container process ran as a different UID than the `node` user (UID 1000) that owned the directories at build time. This caused a cascade of EACCES permission errors: (1) encryption key couldn't be saved → fail-fast throw, (2) isolation key derivation fell back to a random in-memory ID that changed on every restart, (3) filesystem storage adapter couldn't create cache directories under the random isolation prefix, (4) session loading failed → config appeared reset to defaults.

- **Fixed `syncCache.js` crashing on permission errors during legacy directory creation:** `initSyncCache()` previously threw on any `fs.mkdir` failure, including EACCES/EPERM permission errors. Since the actual sync cache operations use the storage adapter (which manages its own isolation-aware directories), the legacy `SYNC_CACHE_DIR` path is only needed for backwards compatibility. EACCES/EPERM errors are now caught and logged as warnings instead of crashing the sync cache initialization.

- **Docker permission hardening for custom UID deployments:** Added `docker-entrypoint.sh` that creates required directories (`/app/.cache`, `/app/data`, `/app/logs`, `/app/keys`) and validates write access before the application starts — printing the current UID:GID, failing path, and exact `chown` command when a directory is not writable. Data directories are set to `chmod 777` at build time so containers with arbitrary UIDs via `user: PUID:PGID` can write when using named volumes (bind mounts still depend on host permissions, validated by the entrypoint). The encryption key handler also now includes UID:GID and a `chown` command in EACCES errors, with a suggestion to use the `ENCRYPTION_KEY` env var as an alternative.

- **Deterministic isolation key fallback instead of random ID:** When all methods of deriving a stable isolation key fail, the system now falls back to a deterministic hostname-based hash (`host_<hash>`) instead of a random `crypto.randomBytes` value. The previous random fallback changed on every container restart, causing the storage adapter to create a new cache directory each time — making all previously stored data unreachable.

- **Accurate storage initialization error messages:** Fixed `StorageFactory` logging "Redis storage initialization failed" when `STORAGE_TYPE=filesystem` and the filesystem adapter failed to initialize. The error message now correctly identifies the actual storage type that failed (e.g., "filesystem storage initialization failed"). The retry failure path also now logs actionable guidance about checking directory permissions when using Docker with custom UIDs.

**Bug Fixes:**

- **Fixed self-hosted addon resetting to defaults on container restart:** When using `user: ${PUID}:${PGID}` in docker-compose with bind-mounted volumes, the container process ran as a different UID than the `node` user (UID 1000) that owned the directories at build time. This caused a cascade of EACCES permission errors: (1) encryption key couldn't be saved → fail-fast throw, (2) isolation key derivation fell back to a random in-memory ID that changed on every restart, (3) filesystem storage adapter couldn't create cache directories under the random isolation prefix, (4) session loading failed → config appeared reset to defaults.

- **Fixed `syncCache.js` crashing on permission errors during legacy directory creation:** `initSyncCache()` previously threw on any `fs.mkdir` failure, including EACCES/EPERM permission errors. Since the actual sync cache operations use the storage adapter (which manages its own isolation-aware directories), the legacy `SYNC_CACHE_DIR` path is only needed for backwards compatibility. EACCES/EPERM errors are now caught and logged as warnings instead of crashing the sync cache initialization.

- **Cross-instance rate limiting with Redis-backed store:** All 8 `express-rate-limit` instances (search, file translation, embedded translation, auto-sub, user data writes, session creation, stats, validation) now use `rate-limit-redis` with the existing ioredis client from `StorageFactory.getRedisClient()`. Previously, rate limit counters were stored in-memory per process — with 2 pods behind a load balancer, every user effectively got 2× the intended rate limit. Counters are now shared across all instances via Redis with unique key prefixes per limiter (`rl:search:`, `rl:filetrans:`, `rl:embedded:`, `rl:autosub:`, `rl:write:`, `rl:sesscreate:`, `rl:stats:`, `rl:validation:`). The `sendCommand` wrapper queues `SCRIPT LOAD` calls issued during store construction (before Redis is available) and drains them once the client connects, using a single poll timer per store instance. All limiters set `passOnStoreError: true` so the service fails open (allows requests without rate limiting) if Redis becomes unavailable, rather than returning HTTP 500. Constructor script-load Promise rejections are swallowed with `.catch()` handlers to prevent `unhandledRejection` noise during startup or in filesystem-only deployments.

- **Periodic health monitoring log:** Added a `setInterval`-based health log emitted every 5 minutes (configurable via `HEALTH_LOG_INTERVAL_MS` env var) after the startup banner. Logs a single grep-friendly line at `warn` level (visible at default production `LOG_LEVEL=warn`) with key operational metrics: heap and RSS memory usage, in-flight request count (`inFlightRequests.size`), in-flight translation count (`inFlightTranslations.size`), active session count, HTTP/HTTPS socket pool counts (`getPoolStats()`), and process uptime. Timer uses `.unref?.()` so it doesn't keep the process alive during shutdown. Example output: `[Health] heap=142.3MB rss=198.5MB inflight=3 translations=1 sessions=847 sockets=12/45 uptime=3600s`.

- **Tightened shared translation in-flight lock TTL from 30 to 15 minutes:** The cross-instance translation lock (`SHARED_TRANSLATION_LOCK_TTL_SECONDS`) defaulted to 30 minutes, but the stale-lock detection threshold is `max(10 minutes, translationTimeout)` — meaning a stale lock could sit in Redis for up to 20 minutes after the stale threshold before Redis expired it (if no new request triggered stale detection for that key). Lowered the default to 15 minutes. This is safe because: the maximum allowed `translationTimeout` is 720s (12 minutes, enforced by Joi validation), the stale detection threshold is `max(10 min, translationTimeout)` = 12 minutes, and 15 minutes exceeds both — so locks won't expire during legitimate translations, and the worst-case stale lock window is cut from 20 to 3 minutes. Still configurable via `TRANSLATION_LOCK_TTL_SECONDS` env var (minimum 60s enforced by `Math.max`).

- **Increased maximum translation timeout from 10 to 12 minutes:** Raised the maximum allowed `translationTimeout` from 600s to 720s across all validation layers (Joi schema, server-side config sanitization, frontend config sanitization, HTML input constraints, file upload page). The new default for the Gemini legacy `advancedSettings.translationTimeout` and `.env` fallback (`GEMINI_TRANSLATION_TIMEOUT`) is also 720s.

- **Comprehensive BCP-47 language code normalizer:** Rewrote and extracted `normalizeLanguageCode` into a shared utility in `src/utils/languages.js`. The old inline version only handled `base-XX` and `pt-BR` — all other BCP-47 subtags were stripped to garbage (e.g., `zh-Hant-HK` → `zhhanthk`). The new implementation properly handles script subtags (`sr-Cyrl` → `srp`, `zh-Hant` → `zht`), numeric regions (`es-419` → `spn`), multi-part tags (`zh-Hant-HK` → `zht`), variant/extension subtags, and Chinese simplified/traditional distinction. Updated `languageCodeSchema` to accept 4-letter script subtags and 3-digit numeric regions (previously rejected with HTTP 400). BCP-47 codes in `searchParams.languages` are now normalized to ISO-639-2 at both subtitle search entry points before being sent to providers — previously raw codes caused total failures on OpenSubtitles Auth, unfiltered garbage on SubSource, and partial results on SubDL/V3. Raw regional codes are preserved for translation button logic; only provider queries are normalized (e.g., `[es-MX, es-AR, eng]` → `[spa, eng]` deduplicated). Dedup cache keys also use normalized languages.

- **Per-variant translation buttons for regional language codes:** When selecting multiple regional variants as target languages (e.g., `es`, `es-MX`, `es-AR`, `es-ES`), each variant now gets its own "Make" translation button with a distinct AI translation prompt. Previously, the system normalized all variants to the same base code (e.g., `spa`) and only created a single button for whichever variant appeared first. Replaced the normalized deduplication with exact-code deduplication so each selected variant gets its own translation button (e.g., "Make Spanish", "Make Spanish (Mexico)", "Make Spanish (Argentina)"). Also added a fallback for display names when `getLanguageName` returns null for obscure codes.

- **Chinese subtitle equivalences for cross-provider compatibility:** Added Chinese equivalences to `languageEquivalents`: `chi ↔ zhs, zht, ze`. When users select `zh-CN` or `zh-TW`, the handler normalizes to `zhs`/`zht`, but OpenSubtitles V1/V3 may return subtitles tagged as `chi`, `zhs`, `zht`, or `ze` (Bilingual). Without equivalences, results from providers using different Chinese tagging conventions were silently filtered out. All Chinese variants now accept results from all providers regardless of how they tag Chinese subtitles.

- **Fixed OpenSubtitles paid accounts receiving rate-limited errors at free-tier 20/day quota:** A race condition in `isTokenExpired()` allowed tokens to pass the expiry check but expire before the actual `/download` POST request, causing the auth interceptor to silently drop the Bearer header. The API then treated the request as unauthenticated, applying the free-tier 20/day limit instead of the user's actual quota (200/day for Gold, 1000/day for VIP). Added a 60-second safety margin to `isTokenExpired()` so tokens are considered expired before they actually expire, preventing the race window.

- **Added 406 retry-with-relogin for OpenSubtitles download quota errors:** When a `/download` request fails with HTTP 406 (quota exceeded) and the user has credentials configured, the addon now forces a fresh login and retries once before propagating the error. This catches the case where a stale/expired token caused the API to see an unauthenticated request and hit the wrong (free-tier) quota. If the retry also returns 406, the error is genuine and propagated normally.

- **Plan-agnostic OpenSubtitles quota detection:** The 406 quota detection in both `apiErrorHandler.js` and `subtitles.js` previously matched the specific string "20 subtitles" — which only matched the free tier. Gold (200) and VIP (1000) quota messages were not recognized as quota errors and fell through to generic error handling. Detection now matches the pattern `"allowed" + "subtitles"` to catch all plan tiers. The user-facing quota subtitle now displays the actual API error message (e.g., "You have downloaded the allowed 200 subtitles in the last 24h") so users see their real limit.

- **Added diagnostic auth-state logging for OpenSubtitles downloads:** Before each `/download` POST, the addon now logs whether the Bearer token is present or missing, its remaining TTL, and whether VIP base URL is active. When credentials are configured but the token is missing, a warning is logged. The `remaining` and `allowed` download counts from the API response are also logged, providing at-a-glance visibility into quota usage.

- **Fixed `es-MX` mapped to generic `es-419` in OpenAI provider, losing Mexican specificity:** The `variantMap` in the OpenAI-compatible provider mapped `es-mx` → `es-419` (generic Latin American Spanish), which erased the country-specific information even though `normalizeTargetLanguageForPrompt` already had explicit handling for `es-mx` → "Mexican Spanish (Español de México)". Removed the `es-mx` → `es-419` entry from `variantMap` so regional codes like `es-mx` pass through to the existing per-country prompt logic. Other entries in the variant map that are true aliases (e.g., `pob` → `pt-br`, `spn` → `es-419`, `zht` → `zh-hant`) are unaffected.

## SubFaber v1.4.66

**Bug Fixes:**

- **Fixed Kubernetes startup probe failure causing restart loops with large session counts:** The HTTP server only bound to port 7001 *after* the session manager finished loading all sessions from Redis. With 21K+ sessions, the `verifySessionIndex()` SCAN + index rebuild took 2+ minutes, during which the Kubernetes startup probe received "connection refused" and eventually restarted the pod — creating an infinite restart loop. The server now binds the HTTP port immediately on startup (Phase 1), then runs all heavy initialization (session loading, cache init, validation) afterward (Phase 2). The existing `FORCE_SESSION_READY` middleware already gates all session-dependent routes, so no user requests are served with missing sessions. The `/health` endpoint now returns a lightweight `200 OK` with `{"status": "starting"}` while the session manager is still initializing, allowing startup/liveness probes to pass immediately. Added `/health` to the readiness middleware skip list so health checks are never blocked by session loading.

- **Changed file upload page requiring `videoId` parameter:** File translation is a standalone tool that only needs the config token — `videoId` is now optional.

- **File translation now always uses the `TranslationEngine`**, which already handles batching, parallel translation, and all workflows (xml/json/original/ai) internally.

## SubFaber v1.4.65

**Bug Fixes:**

- **Fixed AnimeIdResolver crash on read-only filesystems (Docker/containers):** The anime ID resolver attempted to download `anime-list-full.json` at startup if the bundled file was missing, failing with `EROFS: read-only file system` in containerized environments. The file is now committed to git (via `.gitignore` negation: `!data/anime-list-full.json`) and bundled with Docker builds. Additionally, the resolver now gracefully handles read-only filesystems: it detects `EROFS`, `EPERM`, and `EACCES` errors, sets a `_readOnlyFilesystem` flag, skips all download/refresh attempts, and logs an informative message when using bundled data. Weekly refresh scheduling is also disabled on read-only filesystems to avoid futile retries.

- **Fixed Sentry events not being flushed on forced shutdown:** When Kubernetes sends SIGTERM and the server takes longer than 5 seconds to close gracefully, the force-exit timeout was calling `process.exit()` without first flushing pending Sentry events. This caused errors and crash reports to be lost when pods were forcefully terminated. Added `sentry.flush(2000)` to the force-exit path in `sessionManager.js` to ensure error reports are sent before the process exits.

## SubFaber v1.4.64

**Improvements:**

- **Massively expanded language support:** Added 100+ new languages to allLanguages.js including Acehnese, Balinese, Cantonese (yue), Cherokee, Crimean Tatar, Dhivehi, Dzongkha, Faroese, Fijian, Hakka, Ilocano, Konkani, Lao, Limburgish, Lombard, Mongolian dialects, Navajo, Occitan, Ossetian, Quechua, Sanskrit, Shan, Sicilian, Tibetan, Tigrinya, Tok Pisin, Wolof, and many more. Extended section adds ancient languages (Akkadian, Ancient Egyptian, Ancient Greek, Classical Chinese, Gothic, Hittite, Latin variants, Old English, Old Norse, Sumerian), constructed languages (Esperanto, Lojban, Quenya, Sindarin), and additional regional languages.

- **Extended languages list toggle:** Added "Extended languages list" checkbox to the Target Languages and Learn Languages sections on the config page. When enabled, displays ~100 additional rare, ancient, regional, and constructed languages (AI translation only). The toggle state persists in localStorage and syncs between both language sections. Extended languages are marked with `extended: true` in allLanguages.js and filtered out by default.

- **Language name consistency across codebase:** Unified language names between languages.js (ISO-639-2 mappings for Stremio) and allLanguages.js (translation tools). Examples: "Abkhazian" → "Abkhaz", "Kirghiz" → "Kyrgyz", "Panjabi" → "Punjabi", "Pushto" → "Pashto", "Uighur" → "Uyghur", "Central Khmer" → "Khmer", "Chichewa" → "Nyanja (Chichewa)", "Gaelic" → "Scottish Gaelic", "Southern Sotho" → "Sesotho".

- **Separate language functions for different use cases:** Added `getAllTranslationLanguages()` function in languages.js that merges `languageMap` with `allLanguages.js` entries. The original `getAllLanguages()` now returns only `languageMap` entries (provider-compatible). This separation ensures source language selection shows what Stremio supports while target language selection shows what AI can translate to.

- **Added Filipino as custom language mapping:** Added `'fil': { code1: 'fil', name: 'Filipino', isCustom: true }` to languageMap in languages.js to ensure Filipino is available as a distinct option alongside Tagalog. Also added `fil` → `tl` normalization in config.js `normalizeLanguageCodes()` function. Filipino and Tagalog are the same language; both now resolve to the `tl` code. Added deduplication step to prevent duplicate entries after normalization (e.g., if user had both `fil` and `tl` selected).

- **DeepL beta languages expanded:** Added 30+ new beta language codes to deepl.js: AB (Abkhaz), AK (Akan), BM (Bambara), CV (Chuvash), DV (Dhivehi), DZ (Dzongkha), EE (Ewe), FF (Fulani), FIL (Filipino), FJ (Fijian), FO (Faroese), LG (Luganda), LI (Limburgish), NR (South Ndebele), NSO (Northern Sotho), OS (Ossetian), RN (Kirundi), RW (Kinyarwanda), SG (Sango), SI (Sinhala), SM (Samoan), SN (Shona), SS (Swati), TI (Tigrinya), VE (Venda), YO (Yoruba), and others.

**Bug Fixes:**

- **Fixed 524 timeout for large file translations (keepalive streaming):** Even with the correct workflow, translating large subtitle files (400+ entries) takes 2-5+ minutes, exceeding Cloudflare's 100-second origin response timeout. The `/api/translate-file` endpoint now streams periodic keepalive newline bytes (`\n`) every 30 seconds during translation (configurable via `FILE_UPLOAD_KEEPALIVE_INTERVAL`). Each byte resets Cloudflare's timer. `res.flush()` is called after each write to push data through Express's compression middleware. On success, the SRT content is appended after the keepalive newlines (SRT parsers ignore leading blank lines). On error after HTTP 200 is committed, a `[TRANSLATION_ERROR]` marker is written so the client can detect the failure. The client trims leading keepalive newlines from the response and checks for the error marker before processing.

- **Fixed source/no-translation language grids showing 400+ languages with unusable regional variants:** The expanded `allLanguages.js` (for AI translation) was being merged into `getAllLanguages()`, causing source and no-translation language grids to show 11 English variants (en-AU, en-GB, etc.), 22 Spanish variants, 17 Arabic variants, etc. These regional codes don't work with Stremio or subtitle providers (OpenSubtitles, SubDL, etc.) which only recognize ISO-639-2 codes. Split language endpoints:
  - `GET /api/languages` now returns only the 197 provider-compatible languages (ISO-639-2 codes from `languageMap`)
  - `GET /api/languages/translation` returns the full 434 translation-capable languages including regional variants and extended languages
  - Config page fetches both endpoints in parallel: source/no-translation grids use provider languages; target/learn grids use translation languages
  - Quick Setup, SMDB, and Sync pages continue using `/api/languages` (provider-compatible codes only)
  - File Upload and Toolbox pages import `allLanguages.js` directly for translation target selection

- **Fixed regional language variants breaking subtitle fetching in Stremio:** If users selected regional variants like `es-MX` (Spanish Mexico), `en-GB` (English UK), or `zh-CN` (Chinese Simplified) as target languages, subtitle fetching would fail because the `normalizeLanguageCode()` function converted `es-MX` to `esmx` instead of the provider-compatible `spa`. Updated the normalization to detect regional variant format (e.g., `xx-YY`) and extract the base language code, then convert to ISO-639-2. Now `es-MX` → `spa`, `en-GB` → `eng`, `pt-BR` → `pob`, `zh-CN` → `chi`, etc. Also handles script variants (e.g., `mni-Mtei` → `mni`, `sr-Cyrl` → `srp`).

- **Fixed Frisian language code mapping:** Added `fry` (Western Frisian) to languageMap with ISO-639-1 code `fy`. The 2-letter code `fy` now correctly maps to the provider-compatible `fry`.

- **Fixed regional variants losing their specificity in AI translation prompts:** Translation button URLs now preserve the original regional variant code (e.g., `es-MX`) instead of normalizing it to the base language (`spa`). This ensures the AI receives the specific regional variant and can produce translations appropriate for that region. Expanded `normalizeTargetLanguageForPrompt.js` with 71/72 regional variant mappings:
  - Spanish (19 variants): Mexican, Argentine, Colombian, Chilean, Peruvian, Venezuelan, Cuban, Puerto Rican, Dominican, Ecuadorian, Bolivian, Uruguayan, Paraguayan, Guatemalan, Honduran, Salvadoran, Nicaraguan, Costa Rican, Panamanian
  - English (10 variants): British, American, Australian, Canadian, Indian, Irish, New Zealand, South African, Singaporean, Philippine
  - Arabic (16 variants): Egyptian, Saudi, Moroccan, Lebanese, Algerian, Tunisian, Libyan, Iraqi, Syrian, Jordanian, Gulf (UAE/Qatar/Bahrain/Oman), Kuwaiti, Yemeni
  - French (4 variants): Canadian, Belgian, Swiss, Standard
  - German (3 variants): Austrian, Swiss, Standard
  - Chinese (4 variants): Simplified, Traditional, Hong Kong, Singapore
  - Other: Dutch (Flemish), Italian (Swiss), Swedish (Finland), Korean (South/North), Serbian (Cyrillic/Latin), Bosnian (Cyrillic), Malay (Jawi), Punjabi (Shahmukhi)

## SubFaber v1.4.63

**Bug Fixes:**

- **Fixed 524 Cloudflare timeout on file translation page:** The file translation API endpoint (`/api/translate-file`) never forwarded the `translationWorkflow` value (xml/json/original/ai) to the TranslationEngine. The engine always used whatever workflow was in the user's saved config, with no way for the file upload page to override it. Combined with single-batch mode, this could cause the entire file to be processed in one API call using an unintended workflow, exceeding Cloudflare's 100-second origin timeout.

- **Fixed TranslationEngine error catch allowing incorrect fallback for structured workflows:** When the TranslationEngine failed for xml/json/ai workflows, the error catch block checked `singleBatchMode || sendTimestampsToAI` to decide whether to throw or fall back to the legacy parallel/single-call path. Since xml/json workflows didn't set `sendTimestampsToAI`, failures would silently fall back to the legacy path which doesn't support structured workflows, producing garbled output. Now only the `original` workflow without `singleBatchMode` can fall back to the legacy path.

**Improvements:**

- **File translation page now mirrors main config translation workflow options:** Replaced the simplified "Translation Flow" dropdown (batched/single-pass) and "Timestamps Strategy" dropdown (preserve-timing/ai-timing) with the real 4-option Translation Workflow dropdown matching the main config page: XML Tags (Default), JSON (Structured), Original Timestamps (Legacy), and Send Timestamps to AI. Added separate "Single Batch Mode" checkbox and "Enable Batch Context" checkbox, also matching the main config page. All three settings are initialized from the user's saved config defaults and correctly forwarded to the API.

- **File translation API now accepts `translationWorkflow` and `enableBatchContext` per-request overrides:** The `POST /api/translate-file` endpoint now reads `options.translationWorkflow` (xml/json/original/ai) and forwards it to `config.advancedSettings.translationWorkflow` for the TranslationEngine. Also reads `options.enableBatchContext` and forwards to `config.advancedSettings.enableBatchContext`. The `shouldUseEngine` decision is now workflow-aware — any workflow other than `original` routes through the TranslationEngine.

- **Joi validation schema updated for new file translation options:** Added `translationWorkflow`, `singleBatchMode`, and `enableBatchContext` to the `translationOptionsSchema`. Legacy fields (`workflow`, `timingMode`, `sendTimestampsToAI`) are preserved for backward compatibility. Without this update, Joi's `stripUnknown: true` would silently discard the new fields from requests.

- **File translation queue summary now shows actual workflow name:** Queue metadata display updated from "Single-batch/Multiple batches • Rebuild timestamps/Send timestamps to AI" to "XML Tags/JSON/Original Timestamps/Send to AI • Single-batch/Multiple batches", accurately reflecting the selected workflow.

## SubFaber v1.4.62

**Bug Fixes:**

- **Fixed history cards always showing wrong provider and model tags:** The initial `historyEntry` object in `performTranslation()` hardcoded `provider: config.mainProvider` and `model: config.geminiModel` regardless of what was actually used. When `multiProviderEnabled` is `true` and `mainProvider` is anything other than Gemini, `config.geminiModel` is meaningless for the model field. Fixed the initial seed to use `resolveModelNameFromConfig(config)` (which correctly reads `config.geminiModel` for Gemini and `config.providers[provider].model` for all others) and to derive the provider from the actual `multiProviderEnabled` state. Additionally, `providerName` and `effectiveModel` are hoisted to function scope and returned inside `translationStats` from both the success path and the error path — so `Object.assign(historyEntry, extra)` in `updateHistory` always overwrites the initial placeholder values with the actual values used during translation.

- **Fixed secondary provider chip never appearing for native provider fallbacks:** `translateBatchNative()` (used by DeepL and Google Translate as primary providers) had its own inline `try/catch` fallback that called `this.fallbackProvider.translateSubtitle()` but never set `this.translationStats.usedSecondaryProvider = true` or `this.translationStats.secondaryProviderName`. When a native primary provider failed and secondary handled the batch, the history card would show no secondary indicator at all. Fixed by adding the same stats update that the LLM `tryFallback` closure applies, including `primaryFailureReason`.

- **Fixed embedded translation history cards missing all diagnostic fields:** The `/api/translate-embedded` endpoint in `index.js` creates a `TranslationEngine`, runs `engine.translateSubtitle()`, then calls `persistHistory('completed', {...})` — but `engine.translationStats` was never read. All secondary provider flags, error types, rate limit counts, batch details, and other diagnostics were silently discarded for embedded subtitle translation history cards. Fixed by spreading `...(engine.translationStats || {})` into the `persistHistory` call.

**Improvements:**

- **Primary failure reason now surfaced on secondary provider chip tooltip:** When the secondary provider is used as a fallback (in any batch), the engine now stores the primary provider's error message in `translationStats.primaryFailureReason`. The history card's "⚠ Secondary: {name}" chip tooltip now reads "Primary provider failed: {reason}. Secondary was used as fallback." instead of the generic message. The reason is truncated to 120 characters in the rendered tooltip. Both the LLM `tryFallback` closure and the native `translateBatchNative` fallback path record this field (first-occurrence-wins across batches).

- **`primaryFailureReason` tracked through parallel translation:** Parallel worker engine clones now include `primaryFailureReason: ''` in their isolated `translationStats` objects, and the merge-back step propagates it to the main engine's stats using the same first-wins logic as `secondaryProviderName`.

- **History cards now differentiate main vs. secondary provider errors with distinct color accents:** Main provider diagnostics are shown with a cyan/blue accent (`--provider-main`); secondary provider diagnostics with an amber/orange accent (`--provider-secondary`). Both colors are defined as CSS custom properties in all three themes (light, dark, true-dark).

- **Main and secondary provider diagnostics grouped into labeled cluster rows:** Instead of a flat list of mixed chips, history cards now render separate `history-provider-group` rows — one for the main provider (rate-limit chip, key-rotation chip, error-type pills, mismatch chip) and one for the secondary provider (secondary chip, secondary error types, secondary failure chip). Each row is labeled with a tiny uppercase provider name pill and accented with its respective color border/background. Rows only appear when they contain at least one diagnostic chip.

- **Secondary provider error types now tracked in stats (`secondaryErrorTypes[]`):** Previously, errors from the secondary provider were not captured individually — only the combined `MULTI_PROVIDER` label appeared. Now, when the secondary provider itself fails, its `error.translationErrorType` is pushed to `translationStats.secondaryErrorTypes[]`. Falls back to a generic `SECONDARY_FAILED` label if the error has no classification. Rendered as amber-tinted pills on the history card.

- **Secondary provider failure reason now tracked in stats (`secondaryFailureReason`):** When the secondary provider also fails (both main and secondary exhausted), the secondary's error message is stored in `translationStats.secondaryFailureReason`. Rendered on the history card as a dark-orange "✕ Also failed: …" chip with the reason truncated to 48 characters (full reason on hover). This makes the "both providers failed" case explicitly visible rather than only showing the generic error div.

- **Secondary provider failure tracked on both LLM (`tryFallback`) and native (`translateBatchNative`) fallback paths:** Both fallback code paths now populate `usedSecondaryProvider`, `secondaryProviderName`, `primaryFailureReason`, `secondaryFailureReason`, and `secondaryErrorTypes` consistently on secondary failure, mirroring the stats recorded on success.

- **`EMPTY_STREAM` error type now tracked in stats:** When Gemini streaming returns no content and the engine silently retries without streaming, `'EMPTY_STREAM'` is pushed to `translationStats.errorTypes`. This makes previously invisible silent retries visible on the history card.

- **Main provider tag accented when secondary was used:** When a secondary provider was involved, the main provider name tag on the history card gains a cyan/blue border and background to signal "this is the main provider that failed."

- **`secondaryErrorTypes` and `secondaryFailureReason` propagated through parallel batch worker merge:** Parallel worker engines now initialize with `secondaryErrorTypes: []` and `secondaryFailureReason: ''`. The merge-back step aggregates `secondaryErrorTypes` (deduplicated union) and `secondaryFailureReason` (first-wins) from all worker batches into the main engine stats.

- **Responsive styles for new provider group rows:** Provider group rows scale to smaller font and tighter padding on mobile (≤920px) viewport, consistent with existing chip/tag responsive behavior.

- **Fixed translation history entries silently lost on multi-instance deployments:** `saveRequestToHistory` used a non-atomic read-modify-write cycle on a single aggregated store key (`histset__{hash}`). With two SubFaber pods running concurrently, both pods could read the store key at the same time, merge their respective new entries independently, then each overwrite the other's write — causing the entry from whichever pod wrote first to be permanently lost. Fixed by writing each history entry to its **own independent key** (`hist__{hash}__{id}`) as a pure atomic SET with no prior read. Concurrent pods now write to different keys and can never clobber each other. The aggregated store key is still updated as a best-effort read-cache immediately after the entry write so the history page fast-path stays warm.

- **History page reads now use a time-gated fast-path to avoid expensive Redis SCANs:** `getHistoryForUser` previously always performed a full Redis SCAN of per-entry keys on every history page load. With thousands of users this created unnecessary SCAN pressure on the Redis cluster. The function now checks the aggregated store key first: if it was refreshed within the last 15 seconds, the result is returned immediately from a single GET without touching SCAN. If the cache is stale or missing, the slow path runs a full SCAN, merges per-entry keys from all pods with any cached store entries (newest version of each entry wins), then rebuilds the store key so subsequent reads within the next 15 seconds use the fast path.

## SubFaber v1.4.61

**Improvements:**

- **Error subtitles are now provider-agnostic:** All user-facing translation error subtitles now dynamically display the actual provider name (Gemini, DeepL, Google Translate, OpenAI, etc.) instead of hardcoded "Gemini" references. A `displayProvider` helper formats provider names for user display (e.g., `deepl` → `DeepL`, `googletranslate` → `Google Translate`). The `providerName` parameter is passed through the error cache and read back when serving cached errors.

- **Error subtitles consolidated to single 0→4h entry:** All translation error subtitles now use a single SRT entry spanning `00:00:00,000 → 04:00:00,000` instead of the previous 3-entry format. This ensures the error message is visible regardless of where the user seeks in the video timeline.

- **`MODEL_NOT_FOUND` error type for 404 errors:** Added a dedicated `MODEL_NOT_FOUND` error classification for HTTP 404 errors from translation APIs. When a configured AI model is renamed or deprecated, users now see "Translation Failed: Model Not Found (404)" with actionable guidance to check the model setting, instead of a generic "Resource not found" message.

- **`SAFETY` and `PROHIBITED_CONTENT` error handling consolidated:** Both error types now produce the same user-facing "Content Filtered" subtitle. Previously they had separate branches with identical output.

- **Translation History cards now show rich diagnostics:** History cards now display up to 16 new diagnostic fields organized into visually distinct tiers:
  - **Tier 1 (Critical):** ⚠ orange "Secondary: {name}" chip when fallback provider was used, red "429 × N" chip for rate-limit errors, 🔑 blue key rotation tag, red-bordered error type pills (429, MAX_TOKENS, PROHIBITED_CONTENT).
  - **Tier 2 (Quality/performance):** ⚠ orange mismatch chip with missing/recovered counts, "{N} entries" tag, ⏱ duration tag (computed from createdAt → completedAt), 📥 subtitle source tag (SubDL, SubSource, OpenSubtitles V3, Community Subtitles, Wyzie Subs, Subs.ro, Embedded, OpenSubtitles).
  - **Tier 3 (Config context):** Workflow tag (XML/JSON/AI), JSON→XML fallback warning chip, batch count, key rotation mode, Context/Single-batch/Parallel/Streaming tags. Rendered in a dedicated subdued row (smaller font, 70% opacity) to reduce visual clutter.
  - All fields are backward-compatible — older history entries without these fields display normally.

- **Translation diagnostics collected on the engine:** `TranslationEngine` now initializes a `translationStats` object in the constructor and accumulates data at all key instrumentation points: `translateBatch()` (secondary provider fallback, 429/503 retries, key rotation, error type classification, mismatch detection with two-pass and full-batch recovery tracking, JSON→XML fallback), `translateSubtitle()` (entry count, batch count, parallel batches flag), and `translateSubtitleSingleBatch()` (actual chunk count after auto-splitting).

- **Diagnostics bridged from engine to history:** `performTranslation()` in `subtitles.js` captures `translationEngine.translationStats` after translation completes and returns it. The `.then()` handler spreads all stats into `updateHistory('completed', { ...stats })`. On failure, the catch block attaches stats to the error object via `error.translationStats`, and the `.catch()` handler extracts and saves them — ensuring failed translations retain diagnostic data (e.g., "429 × 5" shows why it failed).

- **Subtitle source derived from sourceFileId:** History entries now record which subtitle provider was used based on the `sourceFileId` prefix mapping: `subdl_` → SubDL, `subsource_` → SubSource, `v3_` → OpenSubtitles V3, `scs_` → Community Subtitles, `wyzie_` → Wyzie Subs, `subsro_` → Subs.ro, `xembed_` → Embedded, default → OpenSubtitles.

- **Parallel batch count tracked:** `parallelTranslation.js` now writes `engine.translationStats.batchCount` after computing batches, so parallel translation history cards show the correct batch count instead of 0.

- **History card UI responsive for mobile:** Added `align-items: center` to `.history-details` flex container. At ≤920px, chip/tag font sizes reduce to 0.78rem and gap tightens to 0.35rem. Tier 3 config row uses compact 0.75rem tags.

**Bug Fixes:**

- **Fixed critical variable shadowing bug causing all standard batched translations to return empty subtitles (introduced in v1.4.60):** The v1.4.60 refactor that added Parallel Batches wrapped the standard batched path in an `else` block and accidentally re-declared `translatedEntries` with `const` inside that block, shadowing the outer `let translatedEntries = []`. The 454-entry translation loop accumulated results into the inner block-scoped constant — which went out of scope at the closing brace — while the outer variable remained permanently empty. `toSRT(translatedEntries)` at the end of `translateSubtitle()` always received an empty array, producing a 1-character empty SRT that was cached and served to Stremio, causing "failed to load external subtitles." Streaming partial saves during translation worked correctly (they used the inner variable), so progress was visible in the UI but the final assembled result was always broken. Single-batch mode and parallel batches mode were unaffected (different code paths). Fixed by removing the inner `const` declaration so the batch loop writes into the outer `let` as originally intended.

- **Fixed `serviceName` lost during `TranslationEngine` error wrapping:** When `translationEngine.js` wrapped batch errors, it copied `translationErrorType`, `statusCode`, `type`, `isRetryable`, and `originalError` from the original error but not `serviceName`. This caused `errorProvider` to always be `null` in the error cache, so error subtitles fell back to the generic "API" label instead of showing the actual provider name (e.g., "Gemini", "DeepL").

- **Fixed full-batch mismatch retry not tracking recovered entries:** When the full-batch retry path (>30% missing entries) successfully recovered all entries, `translationStats.recoveredEntries` was not incremented. Only the targeted two-pass recovery path tracked recoveries. Now both paths correctly report recovery counts.

- **Fixed `rateLimitErrors` counter only counting first 429/503 detection:** The `rateLimitErrors` stat was incremented once when a 429/503 was first detected, but not on each subsequent failed retry within the key-rotation loop. The history card's "429 × N" chip now accurately reflects total rate-limit failures including retries.

- **Fixed unclassified error types missing from history pills:** Error types like `MODEL_NOT_FOUND` (404), `403`, and `503` were classified by `apiErrorHandler.js` but never pushed to `translationStats.errorTypes` because `translateBatch()` only tracked `429`, `MAX_TOKENS`, and `PROHIBITED_CONTENT`. Added a catch-all in the final error handler that records any `translationErrorType` to the stats array.

- **Fixed `displayProvider` incorrect capitalization for multi-word providers:** The generic first-letter-only capitalizer produced `Openai`, `Deepseek`, `Openrouter`, `Xai` instead of `OpenAI`, `DeepSeek`, `OpenRouter`, `xAI`. Replaced with an explicit lookup table covering all known providers, with the generic capitalizer as fallback for unknown ones.

- **Fixed parallel worker engines sharing `translationStats` by reference:** Parallel batch workers created via `Object.assign()` shared the original engine's `translationStats` object reference. Concurrent batches mutating shared counters (e.g., `rateLimitErrors++`) was a race condition. Workers now get fresh zeroed stats objects and merge results back to the parent engine's stats after each batch completes. The merge uses `try/finally` so diagnostics from failed batches (rate limits, error types) are always preserved — critical since the most useful diagnostics come from batches that fail.

**Cleanup:**

- **Removed ~50 lines of redundant error classification in `performTranslation`:** The catch block previously had 4 layers of error type detection: (1) `translationErrorType`, (2) `statusCode` checks, (3) `error.response.status` checks, (4) message-string fallbacks. All layers produced identical results since `handleTranslationError()` in `apiErrorHandler.js` already sets `translationErrorType` before errors reach `performTranslation`. Replaced with a single line: `const errorType = error.translationErrorType || 'other'`.

## SubFaber v1.4.60

**New Features:**

- **Parallel Batch Translation Engine (Dev mode):** Added a new experimental parallel translation mode that concurrently processes multiple subtitle batches to maximize throughput. Available exclusively in Dev Mode and disabled on ElfHosted instances (`ELFHOSTED=true`). When enabled, all batches are dispatched simultaneously under a configurable concurrency limit (1–5, default 3), and results are merged back into the output in sequential order as batches complete. Batch 0 uses streaming for real-time progress; remaining batches use worker-engine clones (shallow-copied instances) to prevent API key rotation mutations on the shared engine instance. UI controls appear in Translation Settings in a dashed dev-mode section.

- **Parallel Batches Count selector:** When Parallel Batches is enabled, a dropdown appears to select the concurrency level: 1 Batch (Testing), 2 Batches, 3 Batches (Recommended), 4 Batches, or 5 Batches. Values are clamped to [1, 5] during config normalization; selecting a higher value increases token throughput at the cost of higher TPM (tokens per minute) consumption.

**Improvements:**

- **`parallelTranslation.js` fully rewritten:** The previous implementation (`translateInParallel`) was a standalone SRT-string-in/SRT-string-out function with its own SRT parser, token estimator, and context chunker — incompatible with the `TranslationEngine` lifecycle. Replaced with `executeParallelTranslation`, a tightly integrated function that works directly with parsed entry arrays and the engine's own `translateBatch()` method, supporting all existing workflows (XML, JSON, Numbered, Send Timestamps to AI), API key rotation, batch context, streaming, mismatch retries, and provider fallbacks. Fixed the first-batch streaming blocking issue from the previous implementation by using `runWithProgressiveSequentialResolution`, an ordered queue that drains completed batches in order without holding up concurrently running ones.

- **Single Batch Mode takes priority over Parallel Batches:** If both Single Batch Mode and Parallel Batches are enabled simultaneously, Single Batch Mode wins unconditionally and a warning is logged. Parallel mode never runs in that configuration.

- **Parallel Batches bypasses translation cache:** Like Single Batch Mode and Multi-Provider, enabling Parallel Batches now adds `'parallel-batches'` to the `bypassReasons` list in config normalization, preventing stale cached translations from being served when parallel mode is active.

- **Parallel Batches config forwarded from `subtitles.js`:** `parallelBatchesEnabled` and `parallelBatchesCount` are now spread into the `advancedSettings` object when constructing a `TranslationEngine` instance, making them available throughout the engine without requiring top-level constructor changes.

- **Default config values added for parallel batches:** `parallelBatchesEnabled: false` and `parallelBatchesCount: 3` are now defined in both `src/utils/config.js` and `public/config.js` default configs, ensuring clean state for all users by default.

- **"Enable Batch Context" setting moved to Translation Settings:** The "Enable Batch Context" checkbox was relocated from the Advanced Settings section to the Translation Settings section (below "Enable Single Batch"), where it is more logically grouped with other per-batch translation options.

- **XML workflow prompt refined:** `createXmlBatchPrompt()` prompt header changed from `"You are translating subtitle text to..."` to `"You are a professional subtitle translator. Translate to..."`. Added explicit rule to preserve existing formatting tags. Removed `customPromptText` interpolation and the old escaped `\\n7` context rule (which had double-escaped newlines).

- **JSON workflow prompt refined:** `_buildJsonPrompt()` prompt header updated to the same professional tone. Simplified and consolidated the critical rules list — cleaned up redundant formatting and removed the split `ADDITIONAL INSTRUCTIONS/TRANSLATION STYLE` sections into one cohesive block. Removed `customPromptText` block and the stale `"Translate to {target_language}."` closing line. Fixed raw string escaping (`\\"` → `\\\"`) in JSON format instructions.

- **Numbered-list workflow prompt refined:** `createBatchPrompt()` prompt header updated. Merged the overly verbose rule list into a clean, deduplicated set. Fixed double-escaped newline in context rule (`\\n7` → `\n8`). Removed `customPromptText` interpolation block and consolidated `DO NOT` rules.

## SubFaber v1.4.59

**Improvements:**

- **Batch context refactored — removed `previousTranslations`, kept `surroundingOriginal` only:** The context sent to AI translation workflows no longer includes recently translated entries (`previousTranslations`). Only the preceding original source entries (`surroundingOriginal`) are now included as context. This avoids feeding conflicts to the AI while still providing enough narrative continuity. All four workflows (XML, JSON, Original Timestamps, and Send Timestamps to AI) were updated accordingly — context section builders simplified and deduplicated throughout `TranslationEngine`.

- **Context size default increased from 3 to 8:** The `contextSize` setting (number of preceding original entries sent as context per batch) now defaults to `8` across all config layers (`src/utils/config.js`, `public/config.js`, `TranslationEngine` fallback, and the config page UI input/description). This provides more surrounding narrative context for better translation coherence at minimal token cost.

- **JSON workflow prompt significantly enhanced:** `_buildJsonPrompt()` in `translationEngine.js` received a major prompt upgrade:
  - Explicit rules for JSON validity (escaping double-quotes, `\n` for line breaks, no trailing commas).
  - Strict `id` field preservation with no modification.
  - Gender/pronoun/speech level consistency enforced across the batch with best-effort disambiguation.
  - Rule to never return original source text unless it is a proper noun.
  - Rule to pass through empty/whitespace/tag-only fields unchanged.
  - Additional professional localization instructions: cinematic subtitle style, Unicode punctuation, lyric adaptation intent, formatting tag preservation.
  - Closing statements consolidated to avoid duplicate "DO NOT add explanations" lines.

- **JSON workflow context description updated:** Context instructions for JSON workflow now correctly describe `__context.preceding` as "preceding original source text" instead of the removed "preceding original text and/or recent translations".

- **Numbered-list workflow context label updated:** Context section marker for the numbered-list (original timestamps) workflow now reads "Context entries are marked with [Context N]" — removed the stale "[Translated N]" label that referenced the now-removed `previousTranslations`.

- **`surroundingEndIdx` off-by-one corrected:** `_getBatchContext()` now uses `firstEntryId - 2` as the end index for surrounding context (instead of `firstEntryId - 1`), ensuring the batch's own first entry is not inadvertently included in its own context window.

- **Stremio GitHub Pages origin allowed:** Added `https://stremio.github.io` to the `DEFAULT_STREMIO_WEB_ORIGINS` allowlist in `index.js`, enabling the Stremio web shell hosted on GitHub Pages to communicate with the addon without CORS blocks.

- **SubDL `chinese bg code` language mapping added:** Added `'chinese bg code': 'chi'` to SubDL's language-to-ISO-code map, fixing subtitle searches that fail when SubDL returns the `Chinese BG Code` language tag for Simplified Chinese subtitles.

- **DeepSeek JSON workflow fix (400 errors resolved):** DeepSeek's API rejects `response_format: json_schema` (strict) with a 400 error — it only supports the simpler `json_object` format. When the JSON workflow is active and the provider is DeepSeek, the request now sends `{ type: 'json_object' }` instead of the full strict `json_schema` contract. Both `deepseek-chat` and `deepseek-reasoner` accept `json_object` and produce valid JSON output; the prompt already instructs the exact `[{id, text}]` structure so schema enforcement at the API level is not needed. All other providers continue using the strict `json_schema` path unchanged.

- **Gemini model IDs updated to stable names:** Replaced all hardcoded preview/alias model slugs with their current stable API identifiers across the full config stack (`src/utils/config.js`, `public/config.js`, `public/partials/main.html`):
  - `gemini-2.5-flash-preview-09-2025` → `gemini-2.5-flash`
  - `gemini-flash-lite-latest` → `gemini-2.5-flash-lite`
  Both old IDs now return 404 from the Gemini API; new IDs are confirmed valid. Backward-compatible migration is applied at both the frontend form-load level (users with old saved model values have it silently corrected when the config page loads) and the server-side deprecated model override (old IDs are included in `DEPRECATED_MODEL_NAMES` and replaced with the current default on config resolution).

## SubFaber v1.4.58

- **OpenAI model compatibility hotfix (400 errors resolved):** Fixed OpenAI request shaping for modern GPT families. OpenAI chat requests now use `max_completion_tokens` (instead of `max_tokens`), and GPT-5-family requests no longer send unsupported sampling params (`temperature`/`top_p`) that were triggering `400 invalid_request_error` responses.

- **GPT-5 Pro endpoint routing:** Added automatic routing for GPT-5 Pro variants to the OpenAI Responses API (`/v1/responses`) instead of Chat Completions, with provider-side extraction of translated text from Responses payloads.

- **Reasoning effort compatibility hardening:** Expanded accepted reasoning-effort values (`none`, `low`, `medium`, `high`, `xhigh`) and added model-aware normalization so unsupported effort values are auto-adjusted before request dispatch.

- **Streaming fallback behavior tightened:** Improved stream unsupported detection so non-stream fallback is only triggered for genuine stream/SSE incompatibility cases, reducing false fallbacks on other request validation errors.

- **Cross-model OpenAI smoke test coverage:** Added `scripts/test-openai-compat.js` to validate translation behavior (capped to 30 subtitle entries per test request) across GPT-5/GPT-4.1/GPT-4o families and common dated model variants.

- **DeepSeek max-token compatibility fix (400 invalid request resolved):** Fixed DeepSeek translation failures caused by oversized `max_tokens` values. The OpenAI-compatible provider now applies model-aware token ceilings for DeepSeek requests at runtime (`deepseek-chat` capped to `8192`, `deepseek-reasoner` capped to `65536`) before request dispatch.

- **DeepSeek model-aware defaults in config normalization:** Added DeepSeek-specific defaulting so when users have not explicitly set `providerParameters.deepseek.maxOutputTokens`, normalized config now auto-selects `8192` for `deepseek-chat` and `65536` for `deepseek-reasoner` based on the configured DeepSeek model.

- **DeepSeek baseline default adjusted:** Updated the DeepSeek provider parameter default (`PROVIDER_PARAMETER_DEFAULTS.deepseek.maxOutputTokens`) to `8192` so fresh configs are safe for `deepseek-chat` out of the box.

- **Anthropic Claude 4.5 compatibility fix (400 invalid request resolved):** Fixed Anthropic request shaping for Claude 4.5 models that reject `temperature` + `top_p` together. The provider now auto-retries with model-compatible parameters (dropping `top_p` when required) instead of failing the batch.

- **Anthropic stream-mode 400 fallback hardening:** Improved streaming error handling so generic `400` responses no longer get stuck in stream retry loops. Stream path now falls back once to non-stream translation flow, which applies compatibility retries and successfully completes more model/base combinations.

- **Anthropic thinking-mode compatibility safeguards:** Added adaptive retry logic for thinking-related validation constraints (including model requirements around temperature settings when thinking is enabled), reducing configuration-sensitive request failures across Claude variants.

- **Anthropic JSON prefill compatibility fallback:** Added retry downgrade when assistant prefill for JSON forcing is unsupported/deprecated on a given model, so translation can continue without manual config changes.

- **Claude 4.5 verification coverage (30-entry capped tests):** Validated non-stream, stream, and JSON non-stream translation paths against `claude-haiku-4-5-20251001`, `claude-sonnet-4-5-20250929`, and alias forms (`claude-haiku-4-5`, `claude-sonnet-4-5`) with test payloads capped to 30 subtitle entries per request.

## SubFaber v1.4.57

- **OpenSubtitles distributed rate limit hotfix:** Fixed v1.4.56 distributed lock not properly throttling across pods—replaced spin-wait polling with TTL-based waiting, added lock refresh after login completion (1.1s cooldown starts after request, not before), and removed redundant retry loop in credential validation endpoint.

## SubFaber v1.4.56

- **Strict global rate limiting for OpenSubtitles login:** Implemented a serialized request queue that enforces a strict 1 request/1.2s limit for the `/login` endpoint across the entire process. This prevents the "429 Too Many Requests" errors caused by burst login attempts (e.g., from retries or concurrent users), ensuring compliance with OpenSubtitles' 1 req/sec limit.

- **Distributed rate limiting for multi-instance deployments:** Added a Redis-backed distributed lock mechanism (`tryAcquireLock`) that coordinates OpenSubtitles login attempts across multiple addon instances (pods). In clustered environments (like ElfHosted), all instances now respect the global 1 req/sec limit, preventing aggregate traffic from triggering rate limits.

- **OpenSubtitles token validity re-check:** Added robust error handling for `500` "invalid token" and `401` unauthorized responses from OpenSubtitles. The addon now automatically invalidates the local/redis token cache and retries the request once with a fresh login, handling server-side token revocations gracefully without user intervention.

## SubFaber v1.4.55

**Hotfix for Sentry logs.**

## SubFaber v1.4.54

**New Features:**

- **AutoSubs is now officially released:** Added the new **AutoSubs page** in Toolbox as a guided subtitle-generation flow for stream/video inputs. The page is organized as a step-by-step pipeline (input URL, mode/audio setup, run, preview/download) and is designed to generate subtitles automatically and optionally translate output to a selected target language.

**Improvements:**

- **AutoSubs cache is now fully separated from xSync:** AutoSubs outputs are now stored in a dedicated cache namespace (`AUTOSUB`) instead of the manual sync cache (`SYNC`). Subtitle lists now surface these as `Auto (Language)` entries while manual sync remains under `xSync (Language)`, preventing method/source collisions.

- **Dedicated Auto subtitle download route:** Added `GET /addon/:config/auto/:videoHash/:lang/:sourceSubId` for Auto entries. AutoSubs API responses now return `/auto/...` download URLs instead of `/xsync/...`, so Auto and manual-sync flows remain isolated end-to-end.

- **Legacy AutoSubs compatibility path:** Existing historical AutoSubs records that were saved in `xSync` cache are now treated as legacy Auto data: they are excluded from `xSync` listing, surfaced under `Auto`, and still downloadable through the new `/auto/...` route via controlled fallback.

- **Storage controls for Auto cache:** Added independent cache sizing and cleanup for AutoSubs (`CACHE_LIMIT_AUTOSUB`, default `0.5GB`) with periodic cleanup scheduling equivalent to other cache types.

- **Immediate cache visibility after sync/autosub writes:** Subtitle search dedup keys now include a per-user revision token that is bumped after sync/autosub cache writes, so newly created `xSync`/`Auto` entries appear without waiting for subtitle-search TTL expiry.

- **AssemblyAI timing preservation in normalization pipeline:** `normalizeAutoSubSrt()` now supports `preserveTiming` mode. When AutoSubs runs with AssemblyAI, subtitle entries keep original timing shape (with monotonic guard + minimum duration) instead of being aggressively re-merged, reducing timing drift in generated SRTs.

- **AutoSubs run route now applies engine-aware normalization options:** `/api/auto-subtitles/run` now computes normalization options based on engine/model (`assemblyai`) and applies the same option set consistently to both transcript payload fallback input and the final transcription SRT.

- **Clearer AutoSubs run log during translation path:** when "translate output" is enabled, the success log after transcription now explicitly appends a "Translating..." status so the next processing phase is visible immediately in the UI trail.

- **New local decode warning in AutoSubs Step 1:** Added a prominent warning banner explaining that large files are less ideal because stream download + audio decode happen locally before transcription.

- **AutoSubs checkbox copy clarified:** Updated wording from "Translate to target languages" to singular "Translate to target language" (and localized equivalents) to match actual selection behavior.

- **AutoSubs control wrapper class cleanup:** standardized `.controls.controls-wrap` usage for layout consistency across mode controls and track-selection controls.

- **AutoSubs is no longer dev-mode gated in UI navigation:** the AutoSubs entry now stays enabled in Quick Nav and in the main Toolbox tiles even when `devMode` is disabled, so the feature is visible by default.

- **Configure page "Other API Keys" visibility now follows Sub Toolbox state:** the section is now shown whenever Sub Toolbox is enabled (instead of requiring Dev Mode), matching AutoSubs availability expectations.

- **xSync AutoSubs language normalization expanded for many real-world tags:** the background worker now normalizes a much wider range of source-language hints across ISO-639-1/2 codes, common language names, locale/script variants, and legacy aliases (for example `eng`, `jpn`, `es-419`, `pt-BR`, `zh-Hant`, `iw`, `in`, `ji`) before STT provider requests.

- **Cloudflare/AssemblyAI track-language matching hardened:** preferred audio-track selection now uses the shared normalization path, improving matching for locale-formatted metadata (including underscore variants like `en_us`) and reducing fallback-to-`und` behavior.

- **AssemblyAI source-language handling now normalizes at input boundary:** explicit source language values are normalized immediately in the request handler, preventing invalid raw tags from blocking selected-track language fallback.

**Bug Fixes:**

- **Final subtitle responses now enforce no-store:** all subtitle payloads served via `setSubtitleCacheHeaders(..., 'final')` (standard downloads, translation finals, xSync, Auto, xEmbed, and addon SMDB SRT route) now return strict no-store headers instead of `private, max-age=86400`, reducing stale subtitle reuse on clients that persist subtitle responses too aggressively.

- **Removed duplicate language rows for cached sync outputs:** Listing logic now selects only the newest cached entry per language for both `xSync` and `Auto`, eliminating repeated `#1/#2/...` style duplicates in subtitle menus.

- **Sync page subtitle source filtering updated:** The sync page now excludes `Auto` cached entries from the selectable provider subtitle list (same treatment as `xSync`/action entries), preventing cache entries from appearing as raw source candidates.

- **Invalid CSS class selector fixed:** replaced `.controls.wrap` usage with `.controls.controls-wrap`, ensuring the intended layout rules are applied predictably in AutoSubs cards.

- **Fixed malformed track-language normalization entry (`mlt`) in xSync:** corrected incorrect mapping of `mlt` to Chinese; `mlt` now maps to Maltese, and additional Chinese-family alias coverage was aligned.

- **Fixed xSync source-language propagation for multi-track AutoSubs runs:** when source language is auto, the selected audio track language is now used consistently for transcription request hints (Cloudflare and AssemblyAI paths), improving language consistency for dual-audio content.

- **Matroska audio default-language fallback applied in xSync track probing:** when MKV audio track language elements are omitted, probing now treats the track as English by default, matching Matroska defaults and avoiding empty-language edge cases.

**User Interface:**

- **Auto Subs Step 4 action cleanup:** removed the Step 4 `Download VTT` button and runtime wiring from the Auto Subs output UI.

- **Auto Subs Step 4 warning block added:** when translation succeeds, the page now shows a final warning block at the bottom to clarify expected behavior for the generated outputs.

- **Auto Subs Step 1 recommendation banners:** Added centered "English audio source recommended." and updated "Avoid large files when possible…" warning texts in the Step 1 card.

- **Re-enabled Cloudflare Whisper model selector:** The model dropdown now shows when Cloudflare mode is selected (previously hidden). Normal users see only "Whisper Large V3 Turbo"; the base "Whisper" option is gated behind dev mode.

**Localization:**

- **Updated AutoSubs locale keys across supported languages:** added `localDecodeWarning` and aligned `translateOutput` text in `en`, `es`, `pt-br`, `pt-pt`, and added `localDecodeWarning` in `ar`.

## SubFaber v1.4.53

**New Features:**

- **Offline anime ID resolver (Fribb/anime-lists):** Added `animeIdResolver.js` — a new service that loads the complete [Fribb/anime-lists](https://github.com/Fribb/anime-lists) dataset (~42,000 entries) into memory at startup, building O(1) `Map` lookups for Kitsu, MAL, AniDB, and AniList IDs → IMDB/TMDB. Anime ID resolution now completes instantly via local Map lookup instead of making live API calls to Kitsu, Jikan, AniList GraphQL, or Wikidata SPARQL. Existing live API services are retained as fallbacks for entries not in the static list. The data file is auto-downloaded on first startup if missing, and auto-refreshed weekly with Redis leader election for multi-instance deployments (only one pod downloads; others detect the update via a Redis timestamp key and reload).

- **Native JSON translation workflow:** Added "JSON (Structured)" as a fourth Translation Workflow option alongside Original Timestamps, Send Timestamps to AI, and XML Tags. When selected, subtitle entries are sent to the AI as a clean JSON array (`[{"id":1,"text":"..."},...]`) and the AI responds in the same format — no format ambiguity. This replaces the old `enableJsonOutput` toggle, which bolted JSON instructions onto existing workflows causing "Pattern Trap" issues where the AI ignored the JSON format and returned numbered lists. The new workflow has a dedicated prompt (`_buildJsonPrompt`), input formatter (`_prepareJsonBatchContent`), and response parser. Batch size is intrinsically capped at 150 entries for JSON to reduce syntax errors. Full context support: when batch context is enabled, context is wrapped in a `__context` key in the JSON payload.

- **OpenSubtitles auth hash matching:** When a real Stremio `videoHash` is available (from torrent-based streaming addons like Torrentio), the OpenSubtitles auth search now includes the `moviehash` parameter. Subtitles that the API confirms as exact file matches (`moviehash_match=true`) are flagged with `hashMatch: true` and ranked in Tier 0 alongside SCS hash matches.

**Improvements:**

- **Expanded supported anime ID schemes in the manifest:** SubFaber now advertises and accepts additional anime ecosystem ID prefixes used by catalog addons: `myanimelist`, `tvdb`, `simkl`, `livechart`, and `anisearch` (alongside `anidb`, `kitsu`, `mal`, and `anilist`).

- **Extended offline resolver maps to additional platforms:** The bundled Fribb/anime-lists resolver now builds O(1) in-memory maps not only for Kitsu/MAL/AniDB/AniList, but also for TVDB, SIMKL, LiveChart, and AniSearch IDs.

- **Provider-agnostic Tier 0 hash ranking:** The highest-priority subtitle ranking tier (200,000+ points) is no longer exclusive to Stremio Community Subtitles. Any provider that sets `hashMatch: true` on its results now qualifies for Tier 0 ranking, enabling OpenSubtitles auth hash-matched subtitles to rank at the top alongside SCS.

- **History title resolution for all anime platforms:** Previously, only Kitsu anime entries in Translation History could resolve titles (via the Kitsu API). MAL, AniDB, and AniList entries showed raw IDs (e.g., `mal:20:1:5`). Now, the offline resolver maps any anime platform ID → IMDB, then Cinemeta provides the title. The Kitsu API remains as a final fallback for Kitsu IDs if the offline→Cinemeta path fails.

- **Partial delivery checkpoint schedule logged at translation start:** When streaming translation begins, the addon now logs the full checkpoint schedule showing exactly when partial saves will trigger (e.g., `first=30, step=75, checkpoints=[30, 105, 180, 255, 324]`), along with debounce, minimum delta, and log interval settings. This makes it immediately clear what the save cadence will be for a given file size and streaming mode.

- **Partial saves always logged with next checkpoint info:** Partial cache saves are now always logged with a `[Translation] Partial SAVED:` message that includes the current entry count and the next checkpoint target (`nextCheckpoint=180`). Previously, save logs were throttled by the same interval as progress logs (every 100 entries), making it appear that saves weren't happening when they actually were at checkpoint boundaries (30, 105, 180...).

- **Accurate partial save skip reasons in logs:** Replaced the generic `"partial save skipped by throttle"` log message with detailed skip reasons: `"checkpoint not reached (next=105)"` when waiting for the next save boundary, `"debounce (delta=5<10, elapsed=1200ms<3000ms)"` when new data arrived too fast, `"stale sequence"` for duplicate stream events, or `"batch already saved"` in multi-batch mode. Eliminates ambiguity about why a particular progress event didn't trigger a save.

- **First-in-chain request tracing:** Added a new middleware at the very top of the Express stack (before helmet, CORS, compression) that logs `[Request Trace] >>>` for all subtitle and manifest requests. If a request doesn't produce this log, it truly never reached the server — helping diagnose "Stremio not sending requests" issues.

- **Cache buster redirects now logged:** 307 redirects from the cache-buster middleware now log at DEBUG level showing the redirect path.

- **Auto-migration from enableJsonOutput toggle:** Users who had the old `enableJsonOutput` checkbox enabled are automatically migrated to the new `json` workflow on config load. The `ENABLE_JSON_OUTPUT` environment variable is deprecated but still works (auto-migrates during config validation). Old saved configs with `enableJsonOutput: true` seamlessly upgrade to `translationWorkflow: 'json'` without user intervention.

- **Raised JSON workflow batch cap to 200 entries:** Increased the JSON structured workflow cap from 150 to 200 (`TranslationEngine`), so high-throughput models like `gemini-3-flash` now log and run at `400 -> 200` instead of `400 -> 150`.

- **MAL alias normalization (`myanimelist` -> `mal`):** Incoming IDs using `myanimelist:*` are normalized to the canonical `mal:*` path so they resolve through the same fast offline mapping.

- **TMDB-only offline crosswalks are now first-class:** Anime IDs that resolve offline to TMDB (but not IMDb) are now preserved and used in search/title flows instead of being treated as misses.

- **Optional season hint support from bundled mapping:** The resolver now carries mapping `season` metadata and can apply it to seasonless anime-episode IDs when `ANIME_SEASON_HINT_ENABLED=true`.

- **Safer canonical Stremio ID parsing:** Unknown prefixed IDs no longer fall through as pseudo-IMDb IDs; invalid/unknown prefixed formats now fail closed, reducing false-positive searches.

- **Cross-surface ID compatibility updates:** Stream-ID extraction and anime-ID recognition were expanded consistently in server and toolbox/sync/quick-nav generated pages for the same prefix set.

- **Redis refresh coordination hardened for multi-instance deployments:** Weekly mapping refresh leader election now uses atomic Redis `SET ... NX EX` lock acquisition when Redis is available, with existing standalone fallback preserved.

- **Linked stream title resolution unified across Toolbox/Sync surfaces:** Anime linked-title display in browser UIs is no longer effectively Kitsu-only. Client pages now call a server API resolver that supports all mapped anime ID platforms (`anidb`, `kitsu`, `mal`/`myanimelist`, `anilist`, `tvdb`, `simkl`, `livechart`, `anisearch`) through the offline resolver + Cinemeta fallback chain.

- **New metadata endpoint for linked-title resolution:** Added `GET /api/resolve-linked-title` for toolbox/sync UI title hydration. The endpoint validates config/session state, applies `no-store` caching headers, and returns normalized `{ title, season, episode }` metadata for a provided `videoId`.

- **Rate-limit keying improved for query-based config endpoints:** `searchLimiter` now keys on `req.query.config` in addition to params/body config sources, so GET metadata endpoints using query tokens are user/config scoped (not shared IP fallback).

**Bug Fixes:**

- **429/503 retry rotation now walks all remaining Gemini keys:** Translation retries for HTTP rate-limit/unavailable errors no longer stop after a single rotated-key attempt. When key rotation is enabled with multiple keys, the engine now retries across remaining keys (`keys - 1` max) before falling back. Rotation also stops early if the latest retry failure is no longer an HTTP retryable error.

- **JSON workflow now drives provider structured mode (not only deprecated toggle):** Fixed provider wiring so selecting `translationWorkflow: 'json'` reliably enables provider-side structured output behavior (with `enableJsonOutput` still accepted for backward compatibility). Previously, some paths only checked the deprecated flag, so JSON workflow could be selected while providers were still running in plain-text mode.

- **OpenAI-compatible structured output aligned to array contract + graceful downgrade:** Replaced `response_format: { type: 'json_object' }` with a strict `json_schema` that matches SubFaber's expected array of `{id,text}` entries. Added automatic one-shot retry without structured `response_format` when the model/base URL rejects structured output parameters.

- **Automatic JSON -> XML workflow fallback on hard failures:** Added batch-level XML fallback when JSON structured mode fails in practice (provider structured-capability errors, total JSON parse failure, or mismatch recovery ending with warning placeholders). This keeps translation progress moving with robust ID-based XML parsing instead of returning sparse/placeholder output.

- **JSON parser now accepts object envelopes in addition to arrays:** `parseJsonResponse()` now recovers from structured responses wrapped as objects (for example `{ "entries": [...] }`, `{ "items": [...] }`, `{ "data": [...] }`) rather than failing when a model returns an envelope instead of a raw array.

- **DeepL/Google native flow enforced as secondary fallback too:** DeepL and Google Translate were already forced to native/original flow when selected as main providers. Extended this behavior to secondary fallback usage: when either is secondary, fallback calls now send native SRT input with no JSON/XML prompt contract, preventing workflow-format mismatches in JSON-mode error recovery.

- **Fixed duplicate in-flight translations caused by config-hash drift during playback:** Some requests for the same subtitle/language pair could generate different user-scoped runtime keys (for example, `...__u_b955...` then `...__u_014e...`) when stream/runtime metadata changed between requests. This bypassed in-flight deduplication and started parallel background translations for the same job.

- **Stabilized translation cache identity by excluding volatile stream metadata from config hashing:** `computeConfigHash()` now ignores runtime-only fields (`lastStream`, `streamFilename`, `videoFilename`, `videoId`, `videoHash`, `streamUrl`, `linkedTitle`, `lastLinkedTitle`) so playback activity no longer changes bypass/partial cache namespaces mid-translation.

- **Fixed "Partial SAVED" logs with missing visible partials (key-split symptom):** Partial checkpoints were being persisted, but duplicate polls under a drifted hash looked in a different partial key and saw only loading/final output. With stable hash identity, partial reads and writes now remain in the same keyspace for the full translation lifecycle.

- **Eliminated misleading post-completion partial-save logs from parallel duplicate runs:** Logs like `Partial SAVED ... 331/392` or `392/392` after an earlier completion were emitted by a second duplicate translation still running under another runtime key. Preventing hash-drift duplicates removes this delayed second completion pattern.

- **Partial save deduplicated by payload fingerprint (not only counters):** Partial checkpoint persistence now hashes the generated partial SRT payload and skips writes when the payload is identical to the last saved snapshot. This removes redundant writes/logs when streaming and batch-end callbacks emit the same state (for example duplicate `392/392` saves), while still allowing legitimate updates with the same entry count.

- **In-flight duplicate polling now re-checks final cache before falling back to loading:** During active translations, duplicate/status paths now check final cache resolution (bypass/permanent) before serving partial/loading placeholders. This closes race windows where final output was already available but callers still received loading.

- **Duplicate route now resolves permanent-cache finals and cached errors consistently:** The `/addon/:config/translate/:sourceFileId/:targetLang` duplicate-request fast path now reads permanent cache (`t2s__...`) when bypass is not active, and serves cached translation errors (`isError`) for both bypass and permanent modes instead of falling through to loading.

- **Bypass duplicate reads now enforce configHash guards with explicit diagnostics:** Duplicate bypass-cache checks now log and ignore entries with missing/mismatched `configHash`, matching the same isolation guard behavior used in main translation cache reads.

- **Loading-vs-partial response classification corrected in translation route logs/headers:** Partial SRT payloads (multi-cue payloads with a `TRANSLATION IN PROGRESS` tail) are now classified as partial content rather than placeholder loading messages. This avoids misleading logs and keeps no-store behavior focused on true in-progress payload semantics.

- **Hardened file-upload route hash handling to preserve canonical scoped hash:** `/file-upload` no longer overwrites `config.__configHash` with an unscoped recompute when a canonical hash already exists from config resolution; it now only computes a fallback hash when missing. This keeps hash semantics aligned across routes.

- **Improved auto-sub merge logic for capitalized text:** The `shouldMergeAutoSubEntries` function no longer blocks merging when the next subtitle starts with a capital letter. Previously, any capital letter at the start prevented merging (treating it as a new sentence/speaker), but sentence boundaries are already caught by the punctuation check. Now only obvious speaker/section markers (`-–—♪`) block merging.

- **Reduced minimum subtitle duration from 1200ms to 800ms:** The `splitLongEntry` function now uses 800ms minimum slice duration instead of 1200ms, allowing more granular subtitle timing for fast-paced dialogue.

- **Fixed zero-duration subtitle entries:** Added explicit guard in `splitLongEntry` to prevent zero-duration entries — if `end <= start`, the end time is set to `start + 800ms`.

- **Ensured 800ms minimum duration in final SRT output:** The `normalizeAutoSubSrt` function now enforces a minimum 800ms duration for each subtitle entry during final processing, catching any edge cases missed earlier in the pipeline.

- **Resolved-title cache behavior hardened for transient metadata misses:** Title history resolution now uses short-lived negative caching for unresolved lookups (5 minutes) instead of letting unresolved states linger in the long-lived history title cache window.

**User Interface:**

- **Simplified Auto Subs translation settings:** Removed the collapsible "Translation Settings" panel and its contents (provider selector, model selector, batch mode, timestamps mode). Translation now uses the settings from the main addon configuration. The target language dropdown remains inline with the translate toggle.

- **Removed unused VAD filter and AssemblyAI options from UI:** Removed the "VAD Filter" checkbox and "Send Full Video" checkbox from the Auto Subs page. VAD filter is now always enabled for Cloudflare mode; AssemblyAI no longer accepts the `sendFullVideo` option.

- **Re-enabled Local mode option:** The Local transcription mode option in the Auto Subs dropdown is no longer disabled, allowing selection when a local transcription setup is available.

- **Forced Cloudflare to use whisper-large-v3-turbo:** When Cloudflare mode is selected, the model dropdown is now hidden and the model is automatically set to `@cf/openai/whisper-large-v3-turbo`.

- **Cloudflare and AssemblyAI modes hide source language and model selectors:** When either Cloudflare or AssemblyAI mode is selected, the source language and model dropdowns are hidden (in addition to the audio track selector) since these services auto-detect language.

- **Improved step card CSS:** Fixed grid alignment (`align-items: start`), added `min-height: 0` to prevent unwanted stretching, and set `height: auto !important` on step 2 card for proper content-based sizing.

- **JSON workflow added to Translation Workflow dropdown:** The Translation Workflow selector now offers four options: Original Timestamps, Send Timestamps to AI, XML Tags (Robust), and JSON (Structured). The old "Enable JSON Structured Output" checkbox has been removed from Advanced Settings — its functionality is now fully integrated into the workflow dropdown.

**Cleanup:**

- **Removed orphaned `_buildXmlInputJsonOutputPrompt` method:** The old XML-input + JSON-output hybrid prompt builder (48 lines) was no longer called after the `enableJsonOutput` bolt-on removal. Its functionality is now handled natively by `_buildJsonPrompt` in the `json` workflow.

- **Removed dead `enableJsonOutput` UI wiring:** Cleaned up 4 stale references in `public/config.js`: event listener for removed checkbox, `areAdvancedSettingsModified()` comparison, save logic, and simplified-mode hide list.

## SubFaber v1.4.52

**New Features:**

- **SubFaber Database (SMDB) — community subtitle sharing:** Introduced a full-featured community subtitle database that lets users upload, browse, download, and translate subtitles linked to specific video streams. SMDB uses a dedicated Redis-backed cache (`SMDB` cache type, 2 GB default, LRU eviction, no TTL) with a new `smdbCache.js` module for storage and a `smdbPageGenerator.js` module for the UI page. Key capabilities:
  - **Upload subtitles** linked to a video hash with language selection, 2 MB content guard, and override support (max 3 overrides per user per hour).
  - **Multi-hash subtitle lookup** — the subtitle handler queries both the real Stremio hash (`extra.videoHash` from streaming addons like Torrentio) and the derived per-stream hash, enabling cross-source subtitle matching. Matching SMDB subtitles appear in Stremio's subtitle list as `SMDB (<language>)` entries.
  - **SRT serving endpoint** (`/smdb/:videoHash/:langCode.srt`) — serves SMDB subtitles directly to the Stremio player with `Access-Control-Allow-Origin: *`.
  - **Full API suite** — `GET /api/smdb/list` (list subtitles for a hash), `GET /api/smdb/download` (download subtitle content), `POST /api/smdb/upload` (upload with override/rate-limit support).
  - **SMDB page** (`/smdb`) — standalone HTML page generated by `smdbPageGenerator.js`, accessible from all QuickNav links across all tool pages.
  - **Stremio addon redirect** — `/addon/:config/smdb/:videoId` redirects to the standalone SMDB page with config, videoId, and filename preserved.
  - Security middleware updated to allow SMDB routes (`/smdb`, `/api/smdb/*`) through CORS and origin checks.

- **Redis Pub/Sub for cross-instance stream activity:** On multi-pod deployments (e.g. ElfHosted), stream activity events are now broadcast via Redis Pub/Sub so the SMDB page can detect linked streams from any instance. Each instance gets a unique `INSTANCE_ID`; published events include `configHash` and full stream entry. Remote events update the local LRU cache and notify local SSE listeners. Uses a dedicated subscriber connection (`redisClient.duplicate()`) as required by ioredis. Graceful shutdown unsubscribes and disconnects. Filesystem deployments are unaffected (pub/sub is a no-op).

- **Stremio hash propagation for cross-source matching:** The subtitle handler now extracts the real OpenSubtitles-style video hash from `extra.videoHash` (provided by streaming addons like Torrentio) and passes it as `stremioHash` through the stream activity system. This hash is persisted alongside the derived per-stream hash, propagated through heartbeats and gap-filling logic, and included in change detection — enabling SMDB to match subtitles across different sources for the same video.

**User Interface:**

- **Sub Toolbox page overhaul:** The hero section is now split into a styled hero-content card (with its own background, border, and border-radius) and a separate `hero-right` column containing the tool shelf. The hero card background gradient was moved from the outer `.hero` grid to the inner `.hero-content` for sharper visual separation. Padding, gaps, and margins throughout the hero and tool tiles were tightened for a more compact layout.

- **"SubFaber Database" button added to Toolbox hero:** A new shimmer-animated SMDB CTA button (📪 SubFaber Database) is placed between "Translation History" and the Configure button. Fully styled for light, dark, and true-dark themes with gradient backgrounds, hover lift/glow animations, and a subtle shimmer sweep.

- **"Translation History" button renamed and styled:** The "Translation Status" button was renamed to "Translation History" (📣 icon added) with updated text-transform, font-size, and letter-spacing to match the new SMDB button.

- **Configure button replaced with emoji:** The "Configure" text button in the Toolbox hero was replaced with a compact 🛠️ emoji-only button.

- **Navbar button sizes reduced ~35%:** All QuickNav buttons across all pages were made more compact — padding, gap, font-size, icon sizes, pill sizes, border-radius, box-shadow, and the refresh button dimensions were all scaled down by roughly 35%. Mobile breakpoint retains full-size buttons for touch targets.

- **"Database" link added to QuickNav:** A new 📪 Database link appears in the QuickNav bar between "Auto subs" and "History" on all tool pages (Toolbox, File Upload, Sync, Embedded Subs, Auto Subs, History, and SMDB). The SMDB link is wired into `buildToolLinks()` in every page generator.

- **Configure button moved after History in QuickNav:** The 🛠️ Configure link now appears after the History link instead of before it, matching the new button order in the Toolbox hero.

- **SMDB section on Toolbox page:** An SMDB hint section with a dashed-border callout and styled SMDB button was added to the toolbox, with full theme support (light/dark/true-dark).

**Bug Fixes:**

- **Fixed missing SMDB directory mapping in FilesystemStorageAdapter:** The `SMDB` cache type was defined in `StorageAdapter.CACHE_TYPES` but had no corresponding directory mapping in `FilesystemStorageAdapter`, causing storage errors on filesystem deployments. Added `path.join(this.baseDir, 'smdb')` mapping.

**Localization:**

- Updated `toolbox.hero.body` text across all 5 locales (en, es, ar, pt-br, pt-pt) to "Enjoy SubFaber's Toolbox!".
- Added `toolbox.hero.smdbHint` key across all 5 locales for the SMDB upload/translate hint.
- Renamed `toolbox.hero.primary` from "Translation Status" to "Translation History" across all 5 locales.

**Infrastructure:**

- **`StorageFactory.getRedisClient()` helper:** New static method on `StorageFactory` that returns the underlying ioredis client (or `null` for filesystem deployments), used by the pub/sub initialization.
- **`RedisStorageAdapter.getClient()` method:** Exposes the initialized ioredis client for creating duplicate connections (needed for Redis Pub/Sub subscriber).

## SubFaber v1.4.51

**Bug Fixes:**

- **Fixed OpenSubtitles 403 rate-limit responses being cached as authentication failures:** When OpenSubtitles returned a 403 "You cannot consume this service" (API key rate-limited/blocked), the error was misclassified as an authentication failure and cached for 5 minutes by `credentialFailureCache`. All subsequent login attempts — both from the config page test button and from actual Stremio subtitle requests — were instantly blocked without contacting OpenSubtitles, showing misleading error messages. The fix detects 403 responses with rate-limit keywords ("cannot consume", "throttle", "too many", "rate limit") and reclassifies them as `rate_limit` errors (429), preventing them from being cached as bad credentials.

- **Fixed validate endpoint not retrying on rate limit (429):** The `/api/validate-opensubtitles` endpoint (config page "Test" button) now retries up to 3 times with exponential backoff (2s, 4s) when OpenSubtitles returns a rate limit error, instead of immediately failing. If all retries are exhausted, the error message now clarifies it's a temporary server-side issue, not a credentials problem.

- **Added cached token fast path to validate endpoint:** The validate endpoint now checks if a valid cached token already exists for the given credentials before calling OpenSubtitles `/login`. If a token is found, credentials are confirmed valid instantly without any API call — eliminating unnecessary rate-limit pressure on the shared API key.

- **Fixed OpenSubtitles CDN 403 showing wrong error message in Stremio:** When the OpenSubtitles CDN returned a 403 for a specific subtitle file (file unavailable on CDN — a per-file issue, not an auth issue), the subtitle download error handler in `subtitles.js` treated ALL 403s as authentication failures and displayed "Please check your OpenSubtitles credentials in the addon configuration and reinstall." Now, CDN 403s (containing "cdn", "file unavailable", "varnish") and rate-limit 403s (containing "cannot consume", "throttle", "rate limit", "too many") are excluded from the auth error path and instead show a generic download failure message.

- **Multiple other fixes.**

## SubFaber v1.4.50

**Bug Fixes:**

- **Fixed `Array buffer allocation failed` crash on large streams:** The xSync extension's `fetchFullStreamBuffer` attempted to pre-allocate a single `Uint8Array` for the entire stream, exceeding V8's ~2GB `ArrayBuffer` limit on streams over 3GB. Rewrote the function to use a chunked streaming approach that collects data incrementally and enforces a 1.8GB safety cap — streams exceeding the cap are gracefully truncated and marked as partial instead of crashing. Also added the same 1.8GB memory cap to `fetchByteRangeSample` (via new `readResponseCapped` helper) and `fetchFullHlsStream` (cumulative segment size guard).

- **Fixed OpenSubtitles CDN 403 misreported as "Authentication failed":** When the OpenSubtitles CDN (Varnish cache server) returned a 403 for a specific subtitle file (file unavailable on CDN, not an auth issue), the error was misclassified as "Authentication failed. Please check your API credentials." by `apiErrorHandler.js`. The download now catches CDN-specific 403/410 errors separately and reports them as "Subtitle file unavailable on OpenSubtitles CDN" with a suggestion to try a different subtitle, instead of misleading users into thinking their credentials are wrong.

**User Interface:**

- **Quick Setup color scheme update:** Updated the Quick Setup wizard to use the same cyan-blue color palette as the main configuration page (`#08A4D5` and variants). Previously used indigo/purple tones that didn't match the overall addon aesthetic. The new color scheme is applied consistently across all three themes (Light, Dark, and Pure Dark/Blackhole).

**Cleanup:**

- **Removed ~860 lines of dead server-side stream-fetching code:** Removed 7 unused constants and 14+ unused functions from `index.js` related to server-side stream downloading, Cloudflare Workers transcription, and AssemblyAI transcription (`fetchWithRedirects`, `downloadStreamAudio`, `transcribeWithCloudflare`, `downloadFullStreamToFile`, `uploadToAssembly`, `transcribeWithAssemblyAi`, and all their helpers). None of these were called from any active route — the auto-subtitle API already requires client-provided transcripts.

## SubFaber v1.4.49

**Changes:**

- **Removed Gemma 27b model:** Removed the Gemma 27b model from the configuration options as it is no longer supported/recommended.

**Bug Fixes:**

- **Fixed Quick Setup not loading existing settings:** Resolved an issue where the Quick Setup wizard would sometimes show an empty state instead of loading the user's existing configuration, particularly if the wizard had been previously opened within the same browser session.

- **Improved Gemini API Key Validation:** Updated the Quick Setup wizard to validate Gemini API keys via the server-side proxy (`/api/validate-gemini`) instead of direct client-side requests, improving reliability and avoiding CORS issues.

- **Fixed Rotation Frequency label layout:** Corrected excessive margin between the "Rotation Frequency" label and its descriptive text in the Gemini settings.

- **Quick Setup safe updates:** The wizard now merges your changes with your existing configuration instead of overwriting it, ensuring advanced settings are preserved.

- **Quick Setup styling improvements:** Adjusted spacing, font sizes, and link colors in the wizard for a more compact and consistent look.

## SubFaber v1.4.48

**New Features:**

- **Quick Setup wizard:** Added a 6-step guided setup wizard for new users. On first visit (no saved session), an entry banner appears at the top of the config page. The wizard walks through: (1) Mode selection (Translate vs. Just Fetch), (2) Subtitle sources with optional OpenSubtitles account login for higher rate limits/VIP features, (3) Gemini API key with live validation against the Google API, (4) Language selection with searchable grid, popular language highlighting, and chip display, (5) Extras (Sub Toolbox, Season Packs, Hide SDH/HI), (6) Summary & Install with direct session creation, Stremio install link, and copy URL. Includes an "Open Advanced Settings" button that pre-fills the main config form with wizard choices for further fine-tuning. The wizard is fully standalone (`quick-setup.js`) and can be removed by deleting 4 references.

- **Expanded archive format support:** The archive extractor now handles 6 additional formats beyond ZIP and RAR: **Gzip**, **Brotli**, **7-Zip**, **Tar**, **Bzip2**, and **XZ**. Includes recursive decompression for layered archives (e.g., `.tar.gz` — Gzip layer is decompressed first, then the inner Tar is extracted). Detection uses magic bytes for all formats. Gzip and Brotli use Node.js built-in `zlib`; Tar uses `tar-stream`; 7-Zip uses `7z-iterator`. Bzip2 (`seek-bzip`) and XZ (`lzma-native`) are optional — if not installed, the addon logs a debug message and skips gracefully. The response analyzer (`analyzeResponseContent`) also detects the new formats and no longer treats Gzip as an error response.

**Bug Fixes:**

- **Fixed valid subtitles being misclassified as error responses:** The response content analyzer (`analyzeResponseContent`) checked for error keywords like "error", "failed", "denied" *before* checking if the response was a valid subtitle file. Any SRT whose dialogue contained those common English words (e.g. an episode about hacking, security, etc.) would be replaced with an error message and cached. Reordered the checks so subtitle format detection (SRT, VTT, ASS/SSA, MicroDVD, MPL2) always runs first. Also added a BOM-stripping step and a fallback timecode scan (`HH:MM:SS,ms -->`) so subtitles with unusual headers or encoding prefixes are still recognized.

- **Hardened text_error detection to reduce false positives:** Replaced the naive `includes('error')` check with word-boundary matching (`\b`) to avoid triggering on words like "terror" or "mirror". Longer responses (≥500 bytes) now require the content to *start* with an error keyword to be classified as `text_error` — a single "error" buried in a large response is no longer enough. Added additional error keywords: "unauthorized", "not found", "bad request", "service unavailable", "internal server".

- **Prevented error/informational subtitles from being cached:** The download cache (`downloadCache.saveCached`) now skips caching content that contains addon-generated error markers ("download failed:" or "informational subtitle was generated by the addon"). Previously, a misclassified error subtitle would be cached for 10 minutes and served on every subsequent request for the same file.

- **Added OpenSubtitles registration link:** The "free account" text in the OpenSubtitles Auth description now links directly to the OpenSubtitles.com registration page.

- **Fixed corrupted archive error messages showing wrong format:** `createCorruptedArchiveSubtitle()` was hardcoded to display either "ZIP" or "RAR" — any other archive type (Gzip, 7z, Tar, etc.) would show "Corrupted ZIP file". Now dynamically uses the detected archive type (e.g., "Corrupted GZIP file", "Corrupted 7Z file").

- **Fixed Gzip responses treated as errors in OpenSubtitles Auth and SubsRo:** When a provider returned Gzip-compressed content, the response analyzer classified it as `type: 'gzip'` which was then treated as an error response, showing users a "download failed" message. Removed `gzip` from the error type list since Gzip is now a properly handled archive format detected by `detectArchiveType()`.

- **Updated stale archive comments across all providers:** Removed outdated "ZIP or RAR" and "handles both ZIP and RAR" references in `opensubtitles.js`, `opensubtitles-v3.js`, `subdl.js`, and `subsource.js`. JSDoc for `isArchive()` and `readFileFromArchive()` in `archiveExtractor.js` now lists all supported formats.

## SubFaber v1.4.47

**Bug Fixes:**

- **Fixed OpenSubtitles rate limiting on multi-pod deployments (ElfHosted):** OpenSubtitles API has aggressive rate limiting on `/login` (~1 request every 2 seconds per API key). On multi-pod deployments like ElfHosted, each pod had its own in-memory token cache, causing redundant login calls that quickly hit the rate limit. **Root cause:** Token cache was a simple JavaScript `Map` not shared across pods. **Solution:** Migrated OpenSubtitles JWT token cache to Redis for cross-pod sharing. Tokens are now stored in Redis with 23-hour TTL, ensuring all pods reuse the same token. Also refactored `/api/validate-opensubtitles` endpoint to use the cached OpenSubtitlesService instead of making direct axios calls (which bypassed the cache entirely).

- **Added VIP API endpoint support for OpenSubtitles:** VIP users now automatically use OpenSubtitles' dedicated VIP server (`vip-api.opensubtitles.com`) which is faster and more stable. When a VIP user logs in, the service extracts the `base_url` from the login response and switches all subsequent requests to the VIP endpoint. The VIP base_url is stored in Redis alongside the JWT token, ensuring all pods use the faster endpoint automatically.

- **Improved OpenSubtitles rate limit error message:** The validation endpoint now shows a clearer message explaining the server-side rate limit (1 req/sec) and suggests waiting before retrying.

- **Fixed OpenSubtitles API headers per official documentation:** Changed `Accept: application/json` to `Accept: */*` as required by OpenSubtitles docs (prevents 406 errors). Also restored `Api-Key` header on all requests including downloads, per docs: "In every request should be present these HTTP headers... Api-Key". Removed unnecessary `validationLimiter` from the validation endpoint since OpenSubtitles handles their own rate limiting server-side.

- **Multiple other minor fixes across the addon.**

## SubFaber v1.4.46

**New Features:**

- **Season pack subtitle toggle:** Added an "Include Season Pack Subtitles" option in Other Settings that controls whether season pack subtitles (containing multiple episodes) appear in results. Enabled by default for backwards compatibility. When disabled, subtitles flagged as `is_season_pack` are filtered out, showing only episode-specific subtitles. Toggle is available in both translation and "Just Fetch" modes.

- **ASS/SSA conversion toggle (alpha - Dev mode):** Added a "Convert ASS/SSA to VTT" option in Other Settings. Enabled by default for backwards compatibility. When disabled, ASS/SSA subtitles are passed directly to Stremio without conversion, preserving original styling (colors, fonts, positioning). Stremio natively supports ASS/SSA subtitles. The toggle is automatically disabled (grayed out) when "Force SRT output" is enabled, since Force SRT requires converting all formats to SRT.

**Bug Fixes:**

- **Added 500/502/504 gateway error handling:** When subtitle servers return gateway errors (Bad Gateway, Internal Server Error, Gateway Timeout), users now see a provider-specific informational subtitle instead of a generic 404. All 7 providers covered (SubDL, SubSource, OpenSubtitles Auth, OpenSubtitles V3, SCS, Wyzie Subs, Subs.ro).

- **Added network-level error handling:** Connection failures now show helpful error messages instead of failing silently. Covers: `ECONNREFUSED` (connection refused), `ENOTFOUND` (DNS failures), `ECONNRESET` (connection reset), `EHOSTUNREACH`/`ENETUNREACH` (unreachable), and SSL/TLS errors. Each error type shows a specific, actionable message.

- **Fixed unhandled errors returning generic 404:** Previously, any error not explicitly caught would propagate to the route handler and return "Subtitle not found (404)". Now, all unhandled errors fall through to a generic fallback that returns an informational subtitle with the provider name and a helpful message, ensuring users always understand what went wrong.

- **Added handling for unsupported subtitle formats:** VobSub (.sub image-based), .idx (VobSub index), .sup (PGS/Blu-ray), and other binary/image-based subtitle formats now return a user-friendly informational subtitle explaining the format is unsupported, instead of displaying garbage content. Also added binary content detection (>10% non-printable characters) and a generic fallback for any format that fails all conversion attempts. OpenSubtitles V3 now uses the centralized converter to benefit from this handling.

- **Unified ASS/SSA conversion across all providers:** WyzieSubs and SCS now convert ASS/SSA subtitles to VTT using the centralized `convertSubtitleToVtt()` function (previously only logged detection). OpenSubtitles Auth's redundant ~50-line inline ASS converter was replaced with a single call to the centralized converter. All providers now benefit from the same robust conversion chain: enhanced `assConverter` → `subsrt-ts` fallback → manual parser → informational subtitle for failures.

- **Centralized ASS/SSA→SRT conversion for all translation paths:** Created `convertToSRT()` and `ensureSRTForTranslation()` in `src/utils/subtitle.js` — a centralized converter that handles any subtitle format (ASS/SSA/VTT/SRT) and converts to SRT for the translation engine. Uses a 3-strategy fallback chain for ASS/SSA: (1) enhanced `assConverter` ASS→VTT→SRT, (2) direct `subsrt-ts` ASS→SRT, (3) manual Dialogue-line parser as last resort. Previously, translation paths only handled VTT→SRT and would pass raw ASS/SSA content to the translation engine when the "Convert ASS/SSA to VTT" toggle was disabled. All 4 translation code paths updated: `performTranslation` (subtitle handler), `/api/translate-file` (file upload), learn mode endpoint, and embedded translate endpoint. Inline `require('subsrt-ts')` conversion blocks replaced with single `ensureSRTForTranslation()` calls. Also rewrote `maybeConvertToSRT()` to delegate to `convertToSRT()` for consistent behavior with the Force SRT output option.

- **Updated ASS/SSA conversion toggle description:** Config page tooltip now clarifies that translations always convert automatically regardless of the toggle setting: "Converts ASS/SSA subtitles to VTT format for compatibility. Disable to send ASS/SSA subtitles as-is to Stremio. (Translations always convert automatically)".

## SubFaber v1.4.45

**Bug Fixes:**

- **Fixed 429 rate limit errors blocking all users on shared hosting (ElfHosted, etc.):** v1.4.41 changed `trust proxy` to default to `false`, which broke rate limiting on deployments behind reverse proxies. All users appeared to share the same IP (the proxy's IP), causing the session creation limit (10/hour) to be exhausted almost immediately. Production deployments (Redis storage) now default to `trust proxy: 1`, ensuring real client IPs from `X-Forwarded-For` headers are used. Local development still defaults to `false`. This will be reviewed in a future update.

- **Added rate limiting to API credential validation endpoints:** All validation endpoints (`/api/validate-opensubtitles`, `/api/validate-subdl`, `/api/validate-gemini`, `/api/validate-subsource`, `/api/validate-subsro`) now share a `validationLimiter` (15 requests per 5 minutes per IP) to prevent hammering external APIs.

- **Improved OpenSubtitles 429 error handling:** When OpenSubtitles API returns a rate limit error during credential validation, the addon now returns a user-friendly message instead of passing through the raw API error. Users are informed their credentials may still be valid and can try saving without validation.

## SubFaber v1.4.44

**Bug Fixes:**

- **Fixed subtitle cache storing sparse/empty results:** When subtitle providers timed out or returned 0 results, the addon was caching these empty results for 10 minutes. Subsequent requests would hit the cache and return 0 subtitles instead of retrying. Now, search results with fewer than 3 subtitles are not cached, allowing fresh searches on the next request. Added a `MIN_CACHED_SUBTITLES_THRESHOLD` constant (default: 3) that controls this behavior.

- **Removed noisy i18n debug logging:** Removed the debug trace logging in `getTranslator()` that was printing stack traces for every non-English translator call (e.g., `[i18n] getTranslator called with lang='en-us' (stack: ...)`).

- **Improved SubDL season pack detection:** Fixed edge cases in SubDL's season pack detection logic. The API's `full_season` field is always `false` (broken), so detection now relies on `episode`, `episode_from`, and `episode_end` fields. Fixed handling where `episode_end=0` is now correctly treated as "not set" (previously caused false negatives). Added `is_multi_episode_pack` flag to distinguish explicit episode ranges (e.g., 1→37) from full season packs. Multi-episode packs now include `episode_range` metadata.

## SubFaber v1.4.43

**Improvements:**

- **Kitsu service migrated to LRUCache:** Replaced unbounded `Map` cache with `LRUCache` (max 2000 entries, 24h TTL, `updateAgeOnGet: true`). This prevents unbounded memory growth on high-traffic instances while maintaining cache effectiveness. Cache hit/miss logic simplified — LRUCache handles TTL automatically.

- **MAL service migrated to LRUCache:** Same LRUCache migration (max 1000 entries, 24h TTL) for the MAL→IMDB mapping service. Prevents memory leaks from long-running servers accumulating stale anime ID mappings.

- **Improved Jikan API rate limit handling:** The MAL service now uses conservative retry delays (3s/6s instead of 2s/6s) to better respect Jikan's 3 req/sec limit. On 429 errors, the service now parses the `Retry-After` header when present and waits the specified duration (+500ms buffer), falling back to a 4s delay when the header is missing. Previously used a fixed 3s minimum which could still trigger rate limits.

- **Multi-instance: Anime ID caches migrated to Redis:** All 4 anime ID mapping services (MAL, AniList, AniDB, Kitsu) now use Redis-backed shared cache (`PROVIDER_METADATA`) instead of in-memory caches. This ensures anime→IMDB lookups are shared across pods — if pod 1 resolves `kitsu:8640` to `tt1234567`, pod 2 will get the cached result without making another external API call. Uses 24h TTL for successful lookups, 10min for misses.

- **Multi-instance: TMDB→IMDB cache migrated to Redis:** The `resolveImdbIdFromTmdb()` cache now uses Redis instead of a local `LRUCache`. Previously, each pod maintained its own cache, causing duplicate Cinemeta/Wikidata lookups for the same TMDB ID. Now shared across pods with 24h/10min TTLs.

- **Multi-instance: User concurrency tracking migrated to Redis:** Per-user translation concurrency limits are now enforced across all pods via Redis atomic counters. Previously, a user could bypass the 3-concurrent-translation limit by having requests routed to different pods. Includes a 30-minute TTL safety net — if a pod crashes mid-translation, the orphaned count will auto-expire instead of blocking the user forever.

- **New `sharedCache.js` utility:** Added centralized Redis cache utility (`src/utils/sharedCache.js`) with `getShared()`/`setShared()` for cache operations and `incrementCounter()`/`decrementCounter()` for atomic Redis counters. Used by all multi-instance fixes.

- **Multi-instance: Key health and rotation migrated to Redis:** API key error counts are now tracked in Redis via `recordKeyError()` and `isKeyCoolingDown()` in `sharedCache.js`. When any pod marks a key as unhealthy (5+ errors), all pods skip it for the 1-hour cooldown period. The round-robin key selection counter is also shared via `getNextRotationIndex()`, enabling truly distributed load balancing. Uses atomic `HINCRBY` for error counting and `INCR` for rotation.

- **TranslationEngine async key rotation:** `_rotateToNextKey()` and `maybeRotateKeyForBatch()` are now async methods that query Redis for cross-pod key health before selecting the next key. Local Map cache is kept as a fast layer; Redis is source of truth. All call sites updated with `await`.

**Bug Fixes:**

- **Added SubDL download retry for 503 errors:** When SubDL's download server returns a 503 (Service Unavailable), the addon now retries up to 2 times with exponential backoff (2s, 4s delays) before giving up. This handles temporary SubDL server overload without failing immediately.

- **Increased SubDL download timeout from 12s to 20s:** SubDL's download server (`dl.subdl.com`) has been consistently slow (10-20s response times for small files), causing timeout errors. Increased the default download timeout to accommodate their server latency while keeping the search API timeout unchanged.

- **Fixed cache hits missing timecodes:** When the translation cache returned a hit, the resulting entry was missing its `timecode` field, causing timecode drift in cached translations. Cache results now include the timecode from the original entry.

- **Fixed context loss during auto-chunked batches:** When a batch exceeded the token limit and was auto-split into two halves, the first half received the original context but the second half received `null` context, breaking translation coherence mid-file. The first half now correctly receives the original context, and the second half receives a context built from the first half's translations — maintaining coherent translation flow across the split.

- **Fixed native batch providers losing timecodes:** Non-LLM translation providers (DeepL, Google Translate) were not applying timecodes from the original batch to their translated entries. Timecodes are now explicitly copied after alignment for native providers.

- **Fixed XML parser dropping entries followed by AI commentary:** When AI models inserted commentary between `</s>` closing tags and the next `<s` opening tag (e.g., "Note: this is informal" or "Hope this helps!"), the lookahead-based regex failed to match the preceding entry. The parser now strips all inter-tag content before parsing, allowing a simpler greedy regex that handles all edge cases.

- **Fixed `tryFallback` closure relying on hoisting:** The `tryFallback` async closure in `translateBatch()` was declared before `batchText` and `prompt` were defined, relying on JavaScript hoisting. While technically valid, this made variable dependencies unclear and fragile. Moved the closure declaration after `batchText`/`prompt` for explicit dependency ordering.

- **Removed dead `fixEntryCountMismatch()` function:** The old mismatch handler (~50 lines) was superseded by `alignTranslatedEntries()` in v1.4.38 but never removed. Native batch providers now use the alignment function directly. Comment references to `fixEntryCountMismatch()` updated to reference `alignTranslatedEntries()`.

- **Fixed user translation concurrency counter leak (multi-instance):** The per-user concurrent translation counter was **never being decremented** — the increment happened at translation start, but the decrement in the `finally` block used a broken implementation. Fixed by migrating to Redis atomic INCR/DECR operations with proper decrement in `finally`, plus a 30-minute TTL safety net. Also fixed a TOCTOU race in `decrementCounter()` (GET then DECR) by replacing with an atomic Lua script. Required adding the missing `getStorageAdapter` export from `storage/index.js` (previously caused `decrementCounter()` to fail silently).

- **Fixed missing `await` on async key rotation:** `translateSubtitle()`, `translateSubtitleSingleBatch()`, and the MAX_TOKENS/PROHIBITED_CONTENT error handlers all called async key rotation methods without `await`, potentially using stale/wrong API keys. All call sites now properly await.

- **Fixed key health tracking issues (multi-instance):** The local `_sharedKeyHealthErrors` Map was never cleared when a key recovered or when Redis TTL expired. Additionally, keys that hit 5 errors stayed marked unhealthy for the full 1-hour TTL even after successful translations. Fixed by adding `_resetKeyHealthOnSuccess()` which clears both local and Redis health records after successful translations.

- **Added error classification utility for catch blocks:** Created `src/utils/errorClassifier.js` to properly distinguish programming bugs (TypeError, ReferenceError, etc.) from operational errors (network timeouts, rate limits). Programming bugs like `getAdapter is not a function` are now logged as `error` level (sent to Sentry) instead of being silently swallowed as warnings. Applied to all cache modules (`sharedCache.js`, `syncCache.js`, `embeddedCache.js`), with imports added to `sessionManager.js`, `translationEngine.js`, `subtitles.js`, and `RedisStorageAdapter.js` for incremental adoption.

- **Fixed `TypeError: this.apiKey.trim is not a function` in subtitle services:** When an API key was passed as a non-string value (e.g., an object due to malformed config), calling `.trim()` would crash the service constructor. Added defensive type coercion in `SubDLService`, `SubSourceService`, and `SubsRoService` constructors to ensure `apiKey` is always a string before use.

- **Fixed handler errors not being sent to Sentry:** The main subtitle handler catch block was only logging the error message, not the Error object itself. Sentry integration only captures errors when the Error object is passed to the logger. Changed to pass both message and Error object, ensuring TypeErrors and other programming bugs are properly reported to Sentry.

## SubFaber v1.4.42

**Improvements:**

- **Multiple new origins allowed for Stremio shells, forks, self-hosted instances and addon managers.**

- **Allow private/LAN IP origins:** Origins from RFC 1918 private addresses (`10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`) and link-local (`169.254.x.x`) are now treated like localhost. Fixes blocks for users running Stremio server on their LAN (e.g. `https://192.168.1.15:8080`).

- **Stremio user-agent now bypasses origin checks everywhere:** Requests with a known Stremio user-agent (e.g. `StremioShell`) are now allowed through both `isOriginAllowed` and the addon API middleware, regardless of origin. Fixes blocks for self-hosted Stremio web instances using StremioShell.

- **Extra wildcard suffixes checked in addon API middleware:** The addon API security middleware now also checks `ALLOWED_ORIGIN_WILDCARD_SUFFIXES` (and the built-in `*.elfhosted.com` / `*.midnightignite.me`), so hosting platforms aren't blocked on addon routes.

- **Static assets bypass CORS origin checks:** Image, font, and icon files (`png`, `svg`, `ico`, `jpg`, `woff2`, `ttf`, etc.) are now served to any origin without restriction. Fixes blocks from browser extensions (`chrome-extension://`) and other clients trying to load `/logo.png` or `/favicon.svg`.

## SubFaber v1.4.41

**Bug Fixes:**

- **Fixed `TranslationEngine` constructor crash breaking ALL translations:** The key rotation initialization code accessed `this.keyRotationConfig.keys` without a null check. When key rotation is disabled (the default for all users), `keyRotationConfig` is `null`, so `null.keys` threw `TypeError: Cannot read properties of null (reading 'keys')`. This crashed the `TranslationEngine` constructor before any translation could start, causing every translation request to fail Affected all 4 translation code paths (subtitle translation, file upload, auto-subs, embedded subtitles) and all providers (Gemini, OpenAI, Anthropic, DeepL, etc.). Fixed by adding optional chaining: `this.keyRotationConfig?.keys`.

- **Fixed `caches` global reference error:** The configuration page reset function checked `window.caches` but then used the bare `caches` global for `.keys()` and `.delete()`. On Google TV's embedded browser (and other restricted environments), `window.caches` exists but `caches` as a global variable may not, causing `Cannot read properties of null (reading 'keys')`. Fixed by consistently using `window.caches` for all Cache API calls.

**Security:**

- **SSRF DNS rebinding defense for custom AI provider endpoints:** Custom provider base URLs are now validated against DNS rebinding attacks. After the existing hostname string check passes, `validateCustomBaseUrl()` resolves the hostname (A + AAAA records) and verifies all resolved IPs are external. If DNS resolution fails entirely, the request is blocked (fail-closed). Added `isInternalIp()` covering RFC 1918, loopback, link-local, unique-local, IPv4-mapped IPv6, carrier-grade NAT (100.64/10), and 0.0.0.0. The `ALLOW_INTERNAL_CUSTOM_ENDPOINTS=true` escape hatch is preserved for self-hosters running local LLMs.

- **Connection-time SSRF protection (TOCTOU gap closed):** Added `createSsrfSafeLookup()` which creates a Node.js-compatible DNS lookup function that re-validates resolved IPs at actual connection time, not just at URL validation time. This prevents attackers from using short-TTL DNS records that pass validation with an external IP but resolve to an internal IP when the HTTP connection is made. Custom providers now use dedicated HTTP agents with this safe lookup for all API calls (model listing, translation, streaming).

- **Configurable `trust proxy` setting:** Express `trust proxy` is no longer hardcoded to `1`. It now reads from the `TRUST_PROXY` environment variable, defaulting to `false` (no proxy trust) when unset. This prevents IP spoofing when the server is directly exposed without a reverse proxy. Supports all Express formats: numeric depth (`1`, `2`), boolean (`true`/`false`), named values (`loopback`, `linklocal`, `uniquelocal`), and subnet strings. Docker deployments set `TRUST_PROXY=1` automatically via `docker-compose.yaml`.

## SubFaber v1.4.40

**Improvements:**

- **CORS wildcard domain allowlisting:** Added support for wildcard domain suffixes in origin checks. `*.elfhosted.com` and `*.midnightignite.me` are now always allowed. Additional suffixes can be added via the `ALLOWED_ORIGIN_WILDCARD_SUFFIXES` env var (comma-separated, e.g. `.example.com,.other.org`).

- **Allow localhost origins through CORS:** Requests from `localhost` / `127.0.0.1` (e.g. Stremio desktop at `http://localhost:11470`) are now allowed regardless of user-agent. Previously these were blocked when the browser UA didn't contain a Stremio hint.

- **MAL and AniList ID mapping services:** Added `src/services/mal.js` (uses Jikan API `/anime/{id}/external` to find IMDB links) and `src/services/anilist.js` (uses AniList GraphQL API to check `externalLinks` for IMDB, with a fallback to MAL ID → Jikan chain). MAL (`mal:`) and AniList (`anilist:`) prefixed IDs were previously recognized by `parseStremioId` but had no mapping implementation — the handler logged "No IMDB mapping available" and all IMDB-only providers (OpenSubtitles, SubDL, SubSource) silently returned zero results. Both services follow the same patterns as the existing AniDB/Kitsu services (24h cache, 10min negative cache, 2 retries with 2s/6s backoff, 429 rate-limit handling).

- **ID resolution timeout cap (30s):** The entire anime ID mapping + TMDB→IMDB resolution chain (Cinemeta 8s + Wikidata 8s + Kitsu retries) now runs inside a `Promise.race` with a 30-second budget. Previously this pre-resolution step had no overall timeout — worst case could exceed 20s before subtitle providers even started. On timeout, the handler logs a warning and proceeds to providers with whatever IMDB ID was resolved so far (or none). The timeout timer is properly cleaned up via `.finally(() => clearTimeout(...))` to avoid dangling unhandled rejections.

- **SCS now supports native anime ID lookups as fallback:** `searchParams` now includes `animeId` and `animeIdType` fields. When anime content fails to map to an IMDB ID (e.g., AniDB/Kitsu mapping miss), SCS can now search using the native anime ID (e.g., `kitsu:8640:1:2`) instead of silently returning zero results. IMDB ID is still preferred when available since SCS's database is primarily IMDB-indexed. Previously, SCS had dead code referencing a `params.kitsuId` field that was never populated.

**Bug Fixes:**

- **Rewrote AniDB service — previous implementation used a fictional API:** The old `AniDBService` called `https://api.anidb.net/api/anime/{id}`, which doesn't exist (AniDB uses a UDP-based API requiring a registered client). Every request failed with a connection error, got cached as `null` for 10 minutes, and AniDB→IMDB mapping was completely non-functional. Replaced with Wikidata SPARQL using property P5646 (AniDB anime ID) → P345 (IMDB ID), the same proven pattern used for TMDB→IMDB elsewhere. Includes retry logic (2 retries at 2s/6s), input sanitization, and 24h/10min caching for hits/misses.

- **AniDB now has a Cinemeta title search fallback:** Unlike Kitsu (which fell back to Cinemeta title search when mappings failed), AniDB previously just returned `null` if the (broken) API call failed. The Wikidata query now also fetches the entity's English label, and when the entity exists but has no IMDB mapping, the service searches Cinemeta by that title — matching Kitsu's fallback behavior.

- **Fixed `parseStremioId` returning `null` for 2-part IMDB IDs:** If Stremio sent `tt1234567:5` (2 parts), the IMDB section only handled `parts.length === 1` (movie) and `parts.length === 3` (episode), so length 2 fell through and returned `null`. Now handles `tt1234567:5` as season 1, episode 5 — consistent with how TMDB and anime 3-part IDs treat implicit season 1.

- **Clarified `parseStremioId` TMDB 2-part type inference:** Added documentation that `tmdb:{id}` with no season/episode keeps `type: 'movie'` (since providers need season/episode for series queries) but `tmdbMediaType` is correctly derived from the `stremioType` hint, which drives the Cinemeta lookup type in `resolveImdbIdFromTmdb`. This ensures TMDB series IDs resolve to the correct IMDB ID even without explicit season/episode.

- **Fixed Wikidata SPARQL query not validating `tmdbId` format:** Both `queryWikidataTmdbToImdb` functions (in `subtitles.js` and `kitsu.js`) interpolated `tmdbId` directly into the SPARQL query string without validation. While TMDB IDs from Stremio are always numeric, a non-numeric value containing `"` or `\` could break or inject into the query. Added a `/^\d+$/` guard that rejects non-numeric TMDB IDs before they reach the SPARQL template.

- **Fixed `searchParams` not passing `tmdb_id` to providers that support it:** WyzieSubs and SubsRo both support native TMDB ID search, but the subtitle handler only passed `imdb_id` in the search parameters. When TMDB→IMDB mapping failed (e.g. Cinemeta down, Wikidata miss), these providers received `null` for both IDs and silently returned zero results — even though they could have searched by TMDB ID directly. `searchParams` now includes `tmdb_id: videoInfo.tmdbId` so WyzieSubs and SubsRo can fall back to TMDB search when no IMDB ID is available.

- **Fixed `parseStremioId` not handling anime movie IDs (`kitsu:8640`, `anidb:1234`):** Anime IDs like `kitsu:8640` split into 2 parts, but the anime branch only handled `parts.length === 1` (dead code — a single part like `"kitsu"` without a numeric ID can never match), `3`, and `4`. Length 2 fell through to the IMDB handler, which tried to normalize `"kitsu"` as an IMDB ID and returned `imdbId: "kitsu"`. Fixed the anime branch to handle `parts.length === 2` correctly, producing a proper `animeId: "kitsu:8640"` with `isAnime: true`.

- **Fixed TMDB→IMDB mapping cache locking failures for 24 hours:** Both Cinemeta errors and "not found" results were cached in `tmdbToImdbCache` with the full 24-hour TTL. A temporary Cinemeta outage would block all TMDB→IMDB lookups for that ID for a full day. Negative results (mapping not found) now cache for 10 minutes, and error results cache for 5 minutes, allowing recovery without hammering the API.

- **Fixed AniDB service having no retry logic and caching failures for 24 hours:** Unlike Kitsu (which had 2 retries with 2s/6s backoff), AniDB made a single HTTP attempt and cached `null` for 24 hours on any error. Added matching retry logic (2 retries at 2s and 6s delays for 5xx, ECONNRESET, ETIMEDOUT, ENOTFOUND errors) and reduced the negative cache TTL from 24 hours to 10 minutes. The same shorter negative cache TTL was also applied to Kitsu's failed lookups.

- **Language-hinted encoding detection for Arabic, Hebrew, and other non-Latin scripts:** The encoding detector (`detectAndConvertEncoding`) now accepts an optional `languageHint` parameter. When the subtitle's language is known (from provider metadata or route params), the detector uses it to override chardet's guess when it picks an implausible encoding. For example, if chardet detects `ISO-8859-1` but the language hint says Arabic, `windows-1256` is tried first. A Unicode script validation step (`validateDecodedForLanguage`) confirms the decoded content actually contains characters from the expected script block (e.g., U+0600–U+06FF for Arabic, U+0590–U+05FF for Hebrew), catching silent misdetections where chardet produces valid-but-wrong Latin characters. Coverage includes Arabic, Hebrew, Persian, Urdu, Greek, Turkish, Russian, Ukrainian, Bulgarian, Serbian, Polish, Czech, Hungarian, Romanian, Thai, Vietnamese, Chinese, Japanese, Korean, and Baltic languages.

- **Language hint propagated through all subtitle download paths:** `handleSubtitleDownload` now passes the `language` parameter from the route through to every provider's `downloadSubtitle()` call via `options.languageHint`. The translation pre-flight download path in `handleTranslation` similarly derives the hint from `options.sourceLanguage` or `config.sourceLanguages`. All 7 providers (OpenSubtitles Auth, OpenSubtitles V3, SubDL, SubSource, WyzieSubs, SubsRo, Stremio Community Subtitles) and the centralized archive extractor forward the hint to `detectAndConvertEncoding`.

- **`tryFallbackEncodings` now prioritizes language-hinted encodings:** When chardet fails entirely or produces high replacement ratios, the fallback encoding loop now tries language-specific encodings first (with script validation) before falling back to the general encoding list. This prevents the "lowest replacement ratio" heuristic from silently picking a wrong Latin codepage for Arabic/Hebrew content.

## SubFaber v1.4.39

**Improvements:**

- **Gemini safety filters upgraded from `BLOCK_NONE` to `OFF`:** The `BLOCK_NONE` threshold was not being respected by newer Gemini models (2.0+), which could still block subtitle content despite the setting. Switched both `generateContent` and `streamGenerateContent` requests to use the `OFF` threshold, which fully disables the safety filter. Also removed the deprecated `HARM_CATEGORY_CIVIC_INTEGRITY` category (Google now recommends `enableEnhancedCivicAnswers` instead).

- **Mobile mode polling interval increased to 5 seconds:** `waitForFinalCachedTranslation` previously polled every 1 second, creating significant I/O pressure with multiple mobile clients. Now 5 seconds, reducing storage reads by ~80%.

- **Partial delivery circuit breaker on persistent save failures:** After consecutive partial cache save failures exceed the threshold, partial delivery is now disabled entirely for that translation via a `partialDeliveryDisabled` flag, avoiding wasted I/O on a broken storage path.

- **API key rotation improvements:** Key selection now uses a global monotonically increasing `_keyRotationCounter` instead of `batchIndex % keys.length`, so retries within the same batch no longer reuse the same key. Additionally, 429 (rate limit) and 503 (service unavailable) errors now trigger an automatic rotation to the next API key before falling through to the fallback provider.

- **Key health tracking with automatic cooldown:** When key rotation is enabled, the engine now tracks errors per API key. After 5 errors on the same key within a 1-hour window, that key is automatically skipped during rotation for the remainder of the cooldown period. If all keys are in cooldown, the next key is used anyway (best effort). Error counts reset after the 1-hour cooldown elapses. This prevents repeatedly hitting a rate-limited or quota-exhausted key when healthy alternatives are available.

- **Per-request rotation mode now benefits from retry key rotation:** Previously, `per-request` mode selected a single key at provider creation time and all error-retry paths (429/503, MAX_TOKENS, PROHIBITED_CONTENT, empty-stream, two-pass recovery, full batch mismatch) were gated behind `perBatchRotationEnabled`, which was `false` for `per-request` mode. Introduced a separate `retryRotationEnabled` flag that is `true` for both `per-batch` and `per-request` modes, so error retries can rotate to a different key regardless of the rotation mode. `maybeRotateKeyForBatch()` still only fires for `per-batch` mode.

- **Redis key rotation counter TTL optimization:** `selectGeminiApiKey()` previously called `expire(redisKey, 86400)` on every single request, resetting the TTL and adding an extra Redis round-trip. The `expire` call now only fires when the counter is first created (`counter === 1`), eliminating the redundant round-trip on subsequent requests.

**Bug Fixes:**

- **Fixed error-retry paths dropping streaming on key rotation:** When a translation batch failed with a 429/503, MAX_TOKENS, or PROHIBITED_CONTENT error and key rotation retried the batch, the retry always used non-streaming `translateSubtitle()` even if the original request was streaming. Users lost real-time progress for the retried batch. Extracted the streaming callback into a reusable `streamCallback` closure and introduced `_translateCall()` which dispatches to streaming or non-streaming based on the original request mode. All retry paths now use `_translateCall()` so streaming is preserved across retries. The empty-stream fallback intentionally drops to non-streaming (that's the point of that retry).

- **Fixed key rotation creating new GeminiService instances that lose cached model limits:** Every call to `_rotateToNextKey()` created a fresh `GeminiService`, discarding the previous instance's `_modelLimits` cache (fetched via an API call to `models/{model}`). For a file with 20 batches and 3 keys, this caused ~20 redundant HTTP requests. The engine now preserves model limits in `_sharedModelLimits` before replacing the instance and restores them onto the new one.

- **Fixed `_rotateToNextKey` losing `enableJsonOutput` and other engine settings:** When creating a new `GeminiService`, `_rotateToNextKey` used `this.keyRotationConfig.advancedSettings || this.advancedSettings` — if `keyRotationConfig.advancedSettings` was set to `{}` explicitly, it wouldn't fall through to `this.advancedSettings`, losing settings like `enableJsonOutput`. The `keyRotationConfig.advancedSettings` is now built by merging engine-level `this.advancedSettings` as the base with the rotation config's settings as overrides during construction.

- **Overhauled JSON response parsing and recovery:** `parseJsonResponse()` previously failed entirely on slightly malformed AI output (unescaped quotes, trailing commas, missing commas), and the numbered-list/XML fallback parsers couldn't handle JSON-shaped text at all — resulting in 0 recovered entries. Added a 3-tier recovery chain: (1) direct `JSON.parse()`, (2) `repairAndParseJson()` for common syntax issues, (3) `extractJsonEntries()` regex extraction of individual `{"id":N,"text":"..."}` objects. `parseResponseForWorkflow()` also now runs `extractJsonEntries()` as an intermediate step before the workflow-specific parser, so JSON-shaped responses are always recoverable. The regex patterns in both repair functions were also updated to use `\\[\s\S]` instead of `\\.` so they correctly match multi-line subtitle text containing `\n`.

- **Fixed Anthropic provider ignoring `enableJsonOutput` setting:** The `AnthropicProvider` class never stored or used the flag. Added constructor storage, assistant prefill with `[` in `buildRequestBody()` (Anthropic's recommended JSON forcing approach), `[` prepending on response paths, and the missing pass-through in the provider factory. Skipped when thinking is enabled (prefill conflicts with thinking mode).

- **Fixed large batch sizes causing frequent JSON parse failures:** When `enableJsonOutput` is true, batch size is now capped at 150 entries regardless of model (previously up to 400 for `gemini-3-flash`), reducing JSON syntax errors while maintaining throughput.

- **Fixed contradictory prompt when XML workflow + JSON output were both enabled:** The XML and JSON instructions directly contradicted each other, and the previous regex-surgery fix was brittle. Replaced with a dedicated `_buildXmlInputJsonOutputPrompt()` method that constructs the prompt cleanly from scratch with no contradictory instructions.

- **Fixed XML parser truncating entries containing literal `</s>` in text:** The lazy regex matched the first `</s>` encountered, truncating entries with `</s>` in their dialogue. Now uses a lookahead requiring the closing tag to be followed by the next `<s` tag or end-of-string.

- **Fixed XML parser dropping entries with empty translated text:** The `if (id > 0 && text)` check treated `""` as falsy, silently dropping legitimate empty translations (e.g. "♪", sound effects). Now only checks `if (id > 0)`.

- **Fixed streaming progress with JSON Structured Output:** `buildStreamingProgress()` had no JSON parser, so users saw no real-time progress until the full response arrived. The method now uses `extractJsonEntries()` directly for streaming chunks (bypassing the guaranteed-to-fail `JSON.parse()` on incomplete data) and falls back to the workflow-specific parser.

- **Fixed Gemini `responseMimeType` conflicting with thinking mode:** `responseMimeType: 'application/json'` is now only set when thinking is disabled (`thinkingBudget === 0`). Prompt-level JSON instructions still apply when thinking is active.

- **Fixed `parseJsonResponse` silently dropping entries with `id: 0`:** Zero-indexed IDs mapped to index `-1` and were lost. The parser now accepts both 0-indexed and 1-indexed IDs.

- **Fixed `parseJsonResponse` not logging count mismatches:** The `expectedCount` parameter was accepted but never used. Now logs a debug message when parsed count doesn't match.

- **Fixed two-pass mismatch recovery using positional merge instead of ID-based matching:** Recovered entries were merged by sequential position regardless of their actual IDs. Now uses ID-based matching from JSON/XML parsers when available, falling back to positional mapping only for numbered-list responses.

- **Fixed non-LLM providers (DeepL, Google Translate) receiving LLM-only settings:** The engine now force-disables `enableJsonOutput` and forces `translationWorkflow` to `'original'` for non-LLM providers at initialization.

- **Fixed `translationStatus` TTL mismatch causing duplicate translations:** The `translationStatus` LRU cache had a 10-minute TTL while `inFlightTranslations` and shared locks used 30 minutes. Translations exceeding 10 minutes could trigger duplicates. TTL is now aligned at 30 minutes across all three mechanisms.

- **Fixed errors not cached for non-bypass users:** Failed translations were not persisted anywhere, so the next request silently re-triggered the same failure. Errors are now cached to permanent storage so users see the error message and can retry intentionally.

- **Fixed race window between final cache write and partial cache deletion:** The partial cache was deleted before verifying the final write was readable, creating a window where concurrent requests found neither. Partial is now only deleted after verifying the final translation is readable from storage.

- **Fixed concurrent partial saves racing and regressing progress:** Simultaneous `saveToPartialCacheAsync` calls could cause a slower write with older data to overwrite newer data. Partial saves are now serialized through a promise chain.

- **Fixed `fs.existsSync` blocking the event loop in cache management:** Replaced synchronous `fs.existsSync` in `calculateCacheSize` and `enforceCacheSizeLimit` with `await fs.promises.access`.

- **Fixed partial cache key mismatch in route handler:** Translation and learn mode routes read partials using `cacheKey` but they're saved under `runtimeKey`. Both routes now consistently use `runtimeKey`.

- **Fixed learn mode partial delivery missing cache-control headers:** Partial translations for learn mode were sent without `Cache-Control: no-store`, allowing browsers to cache incomplete VTT and never poll for the complete version.

- **Fixed single-batch streaming partials losing completed chunks:** In single-batch mode with auto-split, streaming callbacks only emitted the current chunk's partial SRT. Previously completed chunks would disappear during streaming. The method now accumulates `completedChunksSRT` across chunks.

- **Fixed JSON Structured Output silently ignored for 'ai' workflow mode:** When both `enableJsonOutput` and "Send Timestamps to AI" were enabled, JSON output was silently skipped with no warning. The engine now detects this incompatible combination at initialization, logs a warning, and sets `enableJsonOutput = false`.

- **Fixed `parseBatchSrtResponse()` using positional index instead of SRT entry IDs:** In 'ai' workflow mode, entries were mapped by array position rather than their actual SRT sequence number, causing translations to be silently assigned to wrong timecodes when the AI skipped or reordered entries. The parser now derives the index from the SRT ID, with `Set`-based deduplication and corrected timecode backfill. This also fixes two-pass mismatch recovery for 'ai' mode, which previously couldn't distinguish missing entries from shifted ones due to the positional indexing.

- **Fixed `sanitizeTimecodes()` stripping timecode-like dialogue in 'ai' workflow mode:** The aggressive timecode cleanup ran unconditionally, but in 'ai' mode the SRT parser already separates timecodes from dialogue cleanly. `sanitizeTimecodes()` is now skipped when `translationWorkflow === 'ai'`; the narrower `cleanTranslatedText()` regex still runs as a defensive cleanup.

- **Fixed partial SRT tail timecode overlapping with last translated entry:** The "TRANSLATION IN PROGRESS" status cue started at the exact end time of the last entry, causing overlap on some players. Now starts 1 second after.

- **Fixed error entries persisting indefinitely in permanent cache:** Cached errors used the TRANSLATION type's default TTL of `null` (no expiry). `saveToStorage` now accepts an optional `ttl` override, and errors are saved with a 15-minute TTL.

- **Numbered-list parser overhaul:** Replaced the split-on-double-newline approach with a line-by-line state machine, fixing multi-line subtitle entries with blank lines being silently dropped. Added `Set`-based deduplication to prevent duplicate entry numbers from inflating counts. Added filtering to strip context markers (`[Context N]` / `[Translated N]`) and section delimiters that the AI might echo back. The same fixes were applied to `buildStreamingProgress()`.

- **Fixed literal `\n` showing in error subtitle text:** The `interpolate` function in `getTranslator()` and client-side `window.t` never converted the two-character literal `\n` from locale JSON files to actual newlines. Added `.replace(/\\n/g, '\n')` to both functions in `src/utils/i18n.js`.

- **Fixed two-pass and mismatch retries bypassing `_translateCall()`:** The targeted two-pass recovery and full-batch mismatch retry paths called `this.gemini.translateSubtitle()` directly instead of routing through `_translateCall()`. While these retries intentionally don't use streaming (they're small recovery batches), bypassing `_translateCall()` meant they wouldn't benefit from any future enhancements to the centralized call path. Both now use `this._translateCall(text, lang, prompt, false, null)`.

- **Fixed `_sharedModelLimits` only captured on first key rotation:** The `_rotateToNextKey()` method had a `!this._sharedModelLimits` guard that prevented updating the cached model limits after the first rotation. If the initial instance had conservative fallback limits and a later instance fetched real values from the API, the real values were never propagated to subsequent rotations. The guard is removed — every rotation now captures the latest `_modelLimits` from the outgoing instance.

- **Key health errors now shared across engine instances:** `_keyHealthErrors` was previously a per-instance `Map`, so a key that repeatedly 429'd during one translation would be retried fresh by the next translation request. The health map is now module-level (`_sharedKeyHealthErrors`), shared across all `TranslationEngine` instances within the same process. A key that hits the error threshold is skipped by all subsequent translations until the 1-hour cooldown elapses.

- **Fixed `_keyRotationCounter` always starting at 0 regardless of initial key:** In per-batch mode, `selectGeminiApiKey()` picked a key (e.g. index 2 via the global Redis/memory counter), but `_keyRotationCounter` started at 0, so `maybeRotateKeyForBatch(0)` immediately overwrote the initial key with `keys[0]` — wasting the initial `selectGeminiApiKey` call, its Redis INCR, and the GeminiService construction. The counter is now seeded to `initialKeyIndex + 1` by looking up the initial key's position in the keys array, and `maybeRotateKeyForBatch()` skips batch 0 since the initial instance already has the correct key. In per-request mode, this also ensures retry rotation starts from the next key after the initial one rather than always from index 0.

- **Fixed `enableStreaming` not re-verified after key rotation:** `_rotateToNextKey()` replaces `this.gemini` with a new `GeminiService` instance but never re-checked whether the new instance supports `streamTranslateSubtitle`. Currently all `GeminiService` instances support it, but this guards against future provider heterogeneity. `enableStreaming` is now re-verified after every rotation.

## SubFaber v1.4.38

**New Features:**

- **XML Tags translation workflow:** Added "XML Tags (Robust)" as a third Translation Workflow option alongside "Original Timestamps" and "Send Timestamps to AI". When selected, each subtitle entry is wrapped in `<s id="N">text</s>` tags before being sent to the AI, and the response is parsed by matching those same tags back. This provides robust ID-based entry recovery that is resistant to the AI merging, splitting, or reordering entries — the most common cause of translation sync problems. The XML parser deduplicates by ID and sorts by index, so even if the AI repeats or shuffles entries, the output stays aligned. Available in Translation Settings (beta mode).

- **JSON Structured Output mode:** Added an opt-in "Enable JSON Structured Output" checkbox in Translation Settings (beta mode, disabled by default). When enabled, the translation engine requests the AI to return translations as a JSON array (`[{"id":1,"text":"..."},...]`) instead of plain text. This works at two levels:
  - **API level:** Gemini uses `responseMimeType: 'application/json'` in `generationConfig`; OpenAI-compatible providers (OpenAI, XAI, DeepSeek, Mistral, OpenRouter, Cloudflare Workers, Custom) use `response_format: { type: 'json_object' }` in the request body. These enforce valid JSON at the model level.
  - **Prompt level:** JSON format instructions are appended to the translation prompt for all LLM providers, including Anthropic (which has no native JSON mode API). DeepL and Google Translate are unaffected (non-LLM native batch providers).
  - **Response parsing:** When JSON output is enabled, `parseResponseForWorkflow()` always attempts JSON parsing first regardless of the selected workflow mode, then falls back to the standard parser (numbered list, XML, or SRT) if JSON parsing fails. This makes it a safe override — worst case, it degrades gracefully.
  - JSON output and XML workflow are complementary: XML controls how entries are *sent* to the AI, JSON controls how the AI *responds*.

- **Two-pass mismatch recovery:** Replaced the old "retry the whole batch N times" approach with intelligent targeted recovery when the AI returns a different number of entries than expected:
  - **Pass 1 — Alignment:** `alignTranslatedEntries()` maps each translated entry back to its original batch position by index. Entries that the AI returned correctly are kept; missing positions are identified and marked with `[⚠]` prefixes.
  - **Pass 2 — Targeted re-translation:** If ≤30% of entries are missing, only those specific entries are re-sent to the AI in a small follow-up batch and merged back into the aligned result. This is much faster and cheaper than retrying the entire batch.
  - **Fallback:** If >30% of entries are missing (indicating a more fundamental problem), the engine falls back to a full batch retry (configurable via Mismatch Retries setting, default 1).
  - Works with all three workflow modes (Original Timestamps, Send Timestamps to AI, XML Tags).

**Bug Fixes:**

- **Fixed auto-chunk half-batch streaming progress missing `streamSequence`:** When a batch exceeds the token limit and is auto-split, the mid-chunk streaming progress emission was missing the `streamSequence` property. The `streamSequence` variable declaration was also moved before the auto-chunk block to prevent a potential `ReferenceError`.

- **Fixed Learn Mode subtitles overlapping on Android/Android TV:** The previous implementation used two separate WebVTT cues with positioning tags (`line`, `region`) that Stremio's player (ExoPlayer) doesn't support properly and was breaking on Android. Both languages are now merged into a single cue separated by a line break, with the learned language italicized for visual distinction. Works consistently across all Stremio platforms.

- **Fixed SRT-mode mismatch retry never triggering:** `parseBatchSrtResponse` was internally calling `fixEntryCountMismatch` which padded the entries array to the correct length before the outer retry logic could detect the mismatch. The inner alignment was removed so the raw parsed count is returned, allowing the retry logic to work correctly for both SRT-mode and text-mode translations.

**Improvements:**

- **Translation Workflow is now a 3-way selector:** The old "Send Timestamps to AI" checkbox has been replaced with a dropdown offering three modes: "Original Timestamps" (numbered list, reattach original timecodes), "Send Timestamps to AI" (full SRT, trust AI to preserve timecodes), and "XML Tags (Robust)" (XML-tagged entries for ID-based recovery). Backward compatible — existing configs with `sendTimestampsToAI: true` automatically map to the "ai" workflow.

- **Streaming progress parsing for XML mode:** The `buildStreamingProgress()` method now handles partial XML tag parsing during streaming translation, so users see real-time progress when using the XML Tags workflow.

- **JSON output wired to all OpenAI-compatible providers:** The `enableJsonOutput` flag is passed through `globalOptions` in `createProviderInstance()` and propagated to all 7 OpenAI-compatible provider instantiations (OpenAI, XAI, DeepSeek, Mistral, OpenRouter, Cloudflare Workers, Custom) plus Gemini. The factory's `createTranslationProvider()` extracts the setting from `config.advancedSettings.enableJsonOutput` and threads it to every provider creation call site, including secondary/fallback providers.

- **Accurate token counting with gpt-tokenizer for BPE providers:** Replaced the rough character-based heuristic (`chars/3 * 1.1`) with actual BPE tokenization via `gpt-tokenizer` for OpenAI-compatible and Anthropic providers. This gives much more accurate batch sizing and auto-chunking decisions, especially for CJK languages where the old heuristic could be off by 2-3x. Falls back to the heuristic if the tokenizer fails.

- **Gemini safety filters set to BLOCK_NONE:** Both `generateContent` and `streamGenerateContent` requests now include `safetySettings` with `BLOCK_NONE` for all five harm categories (HARASSMENT, HATE_SPEECH, SEXUALLY_EXPLICIT, DANGEROUS_CONTENT, CIVIC_INTEGRITY). This should dramatically reduce false-positive safety blocks on fictional dialogue in subtitles. The existing PROHIBITED_CONTENT retry with modified prompt is kept as a fallback.

- **Optimized streaming reconstruction:** During streaming translation, the engine no longer rebuilds a full merged SRT from all entries on every chunk. Instead, it maintains a pre-built SRT snapshot for completed batches and only rebuilds the current streaming batch, then concatenates. This turns an O(totalEntries) operation per streaming chunk into O(currentBatchEntries), which is a significant improvement for large files (1000+ entries) in later batches.

- **Native batch path for non-LLM providers (DeepL, Google Translate):** The translation engine now detects non-LLM providers and sends them raw SRT directly via a new `translateBatchNative()` method, bypassing numbered-list prompt construction, context injection, and numbered-list response parsing entirely. Previously, these providers received numbered-list-wrapped content and had to parse it back out via `extractEntries()`, which was wasted overhead.

- **Faster partial delivery — save after every batch:** Partial translation results are now saved to cache after every completed batch instead of only at batches 1, 4, 9, and every 5th batch. Users clicking to reload will see progress from every batch, eliminating the "skipped batches" gap where 2-3 batches of translated content were invisible.

- **Earlier first streaming partial (30 entries, was 95):** The first streaming partial is now emitted after ~30 translated entries instead of ~95, so users see initial progress roughly 3x faster when using streaming providers (Gemini, OpenAI, Anthropic). Configurable via `STREAM_FIRST_PARTIAL_MIN_ENTRIES` env var.

- **More frequent streaming updates for large files:** The SRT rebuild interval for large files (600+ entries) was reduced from every 250 entries to every 200 entries (`SINGLE_BATCH_SRT_REBUILD_STEP_LARGE`), and the streaming save debounce was reduced from 4s to 3s. Both remain env-configurable.

- **Faster mismatch retry recovery:** When the AI returns a mismatched entry count and a retry is triggered, the pause before retry was reduced from 1500ms to 500ms. The retry itself already takes seconds, so the extra wait was unnecessary latency.

- **Auto-chunking now emits mid-chunk streaming progress:** When a batch exceeds the token limit and is auto-split into two halves, a streaming progress callback is now emitted after the first half completes. Previously, no progress was visible until both halves finished, leaving a gap during large auto-chunked batches.

- **Security block events now reported to Sentry:** All three security middleware rejection points (addon API origin block, `applySafeCors` origin rejection, and browser CORS block) now log at `error` level and send detailed events to Sentry. Each event includes the blocked origin, user-agent, request path, method, IP, and a `blockReason` tag (`unknown_origin_addon_api`, `origin_not_allowed`, `browser_cors_blocked`).

- **Increased batch size for Gemini 3.0 Flash:** The `gemini-3-flash-preview` model now uses 400 entries per batch (up from the default 250).

- **Entry count mismatch retry with visual marker:** When the AI returns a different number of subtitle entries than expected, the batch is now retried (default: 1 retry, configurable 0-3 via "Mismatch Retries" in Advanced Settings or `MISMATCH_RETRIES` env var). If retries don't resolve the mismatch, untranslated entries are marked with a `[⚠]` prefix instead of being silently backfilled with the original language text. Users can now see exactly which lines the AI skipped.

- **Partial cache cleanup with retry:** When a translation completes or fails, the partial cache cleanup now retries once after 2 seconds if the initial delete fails. This reduces orphaned partial cache entries that could serve stale data for up to 1 hour.

- **Translation cache completeness metadata:** All cache writes (partial, bypass, and permanent) now include an `isComplete` flag (`false` for in-progress partials, `true` for finished translations). This enables downstream code to distinguish complete translations from in-progress partials at the metadata level.

- **Progress callback failure tracking:** Partial cache save errors during translation are now tracked with a consecutive failure counter. The first 3 failures log individual warnings; after that, a single error-level message is logged indicating partial delivery is broken for that translation, and further warnings are suppressed to avoid log spam.

- **Final streaming partial always saved:** Fixed a gap where the last streaming partial might not be persisted if the total entry count fell between rebuild checkpoints. The `shouldRebuildPartial` throttle now unconditionally allows saving when all entries are complete, closing the window where neither partial nor permanent cache had data.

## SubFaber v1.4.37

**New Features:**

- **Custom Providers LLM support:** Added a "Custom Provider" option to connect to any OpenAI-compatible endpoint such as Ollama, LM Studio, LocalAI, or custom API servers. Configurable base URL, optional API key, and custom model input. Includes higher default timeout (120s) for slower endpoints. **Security:** Internal/private IPs are blocked by default to prevent SSRF attacks on public deployments. Self-hosters can enable local endpoints with `ALLOW_INTERNAL_CUSTOM_ENDPOINTS=true` in `.env`.

- **Force SRT output option:** Added a new "Force SRT output" checkbox in Other Settings that automatically converts all downloaded subtitles to SRT format for maximum player compatibility. When enabled, VTT, ASS, and SSA subtitles are converted to SRT before being served to Stremio. Uses the existing `subsrt-ts` library for VTT→SRT conversion and `assConverter` for ASS/SSA→VTT→SRT conversion. Gracefully falls back to the original content if conversion fails.

- **Subtitle deduplication across providers:** Added automatic deduplication of subtitle results when multiple providers return the same subtitle. When providers like SubDL and OpenSubtitles return identical subtitles (same release name), only the first occurrence is kept.

**Bug Fixes:**

- **Fixed multi-language subtitle encoding issues:** Subtitles in Arabic, Hebrew, Greek, Turkish, Vietnamese, Thai, and Baltic languages were displaying garbled characters (mojibake) when source files used legacy Windows codepage encodings instead of UTF-8. Added comprehensive encoding support including: Arabic (`windows-1256`, `ISO-8859-6`), Hebrew (`windows-1255`, `ISO-8859-8`), Greek (`windows-1253`, `ISO-8859-7`), Turkish (`windows-1254`, `ISO-8859-9`), Vietnamese (`windows-1258`), Thai (`windows-874`, `TIS-620`), Baltic (`windows-1257`), and Russian/Ukrainian alternatives (`KOI8-R`, `KOI8-U`).

**Improvements:**

- **Provider timeout now fully respected:** Removed hardcoded 28-30 second minimum/maximum timeout overrides from SCS (Stremio Community Subtitles) and SubSource providers. Your configured provider timeout setting is now applied directly to all providers without being overridden. Previously, SCS enforced a 28s minimum and SubSource had a 30s total cap, which ignored user preferences for faster timeouts.

- **Centralized encoding detection across all providers:** Updated OpenSubtitles, OpenSubtitles V3, Stremio Community Subtitles (SCS), and the archive extractor to use the centralized encoding detector instead of raw UTF-8 decoding. This ensures consistent handling of non-UTF-8 encoded subtitles across all subtitle sources.

- **Improved encoding fallback order:** The encoding fallback list now includes 20+ encodings grouped by script family (Latin, Central European, Cyrillic, Arabic, Hebrew, Greek, Turkish, Vietnamese, Thai, Baltic) for more efficient detection when primary detection fails.

## SubFaber v1.4.36

**New Features:**

- **Added bare manifest for Stremio Community addon list:** Added `/manifest.json` endpoint that returns a generic addon manifest without requiring user configuration. This allows SubFaber to be published to the Stremio Community addon list. When users install from the community list, Stremio will automatically redirect them to the configuration page.

**Bug Fixes:**

- **Fixed SCS subtitles crashing Stremio for long filenames:** SCS (Stremio Community Subtitles) uses Base64-encoded JSON as file IDs which include the video filename. Long filenames caused IDs to exceed the 200-character validation limit, returning a JSON error instead of a subtitle. This crashed Stremio's player with `TypeError: list[0] must be Buffer`. Increased fileId limit from 200 to 600 characters.

## SubFaber v1.4.35

**Improvements:**

- **Changed default API key rotation frequency to "Per Batch":** When enabling Gemini API key rotation, the default rotation frequency is now "Per Batch" (rotates key for each translation batch) instead of "Per Request" (once per file). This provides better rate limit distribution across multiple API keys. "Per Batch" is now also listed first in the dropdown as the recommended option.

- **Centralized shared subtitle helper functions:** Refactored `createEpisodeNotFoundSubtitle` and `createZipTooLargeSubtitle` from duplicate local implementations in each provider (`subsource.js`, `subdl.js`, `opensubtitles.js`, `opensubtitles-v3.js`, `subsRo.js`) into a single shared implementation in `archiveExtractor.js`. This eliminates ~500 lines of duplicated code while maintaining all functionality including episode number extraction, season pack detection, and user-friendly error messages.

- **Centralized response content analysis:** Moved `analyzeResponseContent` function from `subsource.js` to the shared `responseAnalyzer.js` utility. All providers (SubSource, SubDL, OpenSubtitles, OpenSubtitles V3, Subs.ro) now use the centralized version for consistent detection of HTML error pages, Cloudflare blocks, CAPTCHA pages, JSON errors, gzip responses, and other non-subtitle content.

- **Enhanced response analysis patterns:** Improved the `analyzeResponseContent` function with additional detection patterns: added 'challenge' keyword detection for CAPTCHA challenges, added 'failed' keyword detection for error responses, and added detection for `status: 'error'` string patterns in JSON responses.

- **Improved SCS timeout warning:** Added debug logging when the user's configured timeout is too low for Stremio Community Subtitles (SCS). SCS requires ~30 seconds due to server-side hash matching. When timeout is below 28s, a debug message now suggests increasing the timeout for reliable SCS results.

- **Enhanced SCS performance logging:** Added detailed timing logs for SCS search and download operations, making it easier to diagnose slow SCS responses and understand performance characteristics.

**Cleanup:**

- **Removed Sentry debug endpoints:** Removed `/debug-sentry` and `/api/sentry-test` endpoints that were only used for verifying Sentry integration during initial setup. Core Sentry error tracking remains active for production error monitoring.

- **Removed Gemini 2.5 Pro from model selection:** Removed `gemini-2.5-pro` from the Translation Model dropdown. Gemini 3.0 Pro remains available for users who need a Pro-tier model.

- **Removed duplicate subtitle helper functions from providers:** Cleaned up ~500 lines of duplicated code by removing local copies of `createEpisodeNotFoundSubtitle`, `createZipTooLargeSubtitle`, and `analyzeResponseContent` from `subsource.js`, `subdl.js`, `opensubtitles.js`, `opensubtitles-v3.js`, and `subsRo.js`. These providers now import the shared implementations from `archiveExtractor.js` and `responseAnalyzer.js`.

- **Removed spurious auto-save on Learn Mode toggle:** Fixed Learn Mode toggle and radio buttons triggering `saveConfig()` on every change. These controls now only update `currentConfig` without saving, consistent with other config page controls that require explicit save.

**Bug Fixes:**

- **Fixed OpenSubtitles config section padding asymmetry:** The OpenSubtitles provider section had asymmetric padding (only bottom padding), causing it to appear closer to the section above compared to other provider entries. Changed to symmetric padding matching other providers.

- **Fixed createInvalidResponseSubtitle signature:** Updated the function signature in `responseAnalyzer.js` to make `responseSize` parameter optional with a default of 0, preventing errors when providers call it without the size argument.

- **Fixed UTF-8 BOM in subtitles.js:** Removed UTF-8 BOM character from the beginning of `src/handlers/subtitles.js` that was causing potential parsing issues.

## SubFaber v1.4.34

**Bug Fixes:**

- **Fixed Wyzie Subs downloads not working:** The `downloadSubtitle` function had an incorrect signature that expected a number but received an options object. This caused the download loop to never execute, resulting in "failed to load external subtitle" errors for all Wyzie Subs. Fixed by updating the function signature to match other providers.

- **Fixed Stremio Community/libmpv request spam:** Resolved an issue where Stremio Community clients using libmpv would generate excessive requests when opening the subtitle menu. The root cause was the addon returning `202 Accepted` with a `Retry-After: 3` header for duplicate translation requests, which caused libmpv to poll every 3 seconds indefinitely. The fix removes the retry header and returns a normal response, stopping the polling loop.

- **Fixed SubSource API key validation endpoint:** The `/api/validate-subsource` endpoint was not passing API key headers when making requests, causing 401/403 authentication failures even with valid keys. Added the required headers to the validation request.

- **Disabled session fingerprint validation:** Fingerprint validation was causing false positives and incorrectly deleting valid sessions when the config schema changed (e.g., new fields added, encrypted values differing after decrypt cycle). Token validation is sufficient to detect cross-session contamination. Fingerprint mismatches are now logged at debug level for diagnostics only - sessions are no longer deleted on mismatch.

- **Fixed prefetch cooldown not working:** The prefetch cooldown mechanism for Stremio Community V5 clients was not blocking libmpv prefetch requests as intended. The root cause was a key mismatch: the cooldown was being set using the session token (e.g., `d20c...6e87`) from `req.params.config`, but was being checked using a computed config hash (e.g., `0f966b7b17ad091e`) from `ensureConfigHash()`. Since these keys never matched, the cooldown check always returned "not blocked." Fixed by using the session token consistently for both setting and checking the cooldown.

**Performance:**

- **Debounced session TTL refresh writes to Redis:** Previously, every single request (manifest, subtitle search, download, etc.) would trigger a Redis SET to refresh the session TTL. With thousands of users, this created massive Redis write overhead. Now TTL refreshes are debounced to once per hour per session, reducing Redis writes by ~99% while maintaining sliding window session expiry.

**Improvements:**

- **Improved Stremio Community detection:** Enhanced detection to also identify libmpv requests (the player that does prefetching) when they have no origin header. This improves the accuracy of the prefetch cooldown system for Stremio Community clients.

- **Enhanced session persistence diagnostics:** Added debug logging throughout the session lifecycle to help diagnose disappearing sessions. This includes verification that sessions are written to Redis, logging of fingerprint values on mismatch, and tracing of successful session loads.

- **Removed automatic Android mobile mode:** Mobile mode is now only enabled when explicitly configured via `mobileMode=true` in the config or forced via query string. Automatic detection based on Android user-agent has been removed for consistency across all devices.

**New Features:**

- **Translation Burst Detection:** Added detection for when Stremio/libmpv prefetches ALL translation URLs simultaneously (common with Stremio Community). When 3+ translation requests arrive within 300ms from the same user, only the first request proceeds - the rest receive a "loading" message. This prevents starting multiple expensive AI translations during prefetch. Configurable via:
  - `TRANSLATION_BURST_WINDOW_MS` (default: 300ms)
  - `TRANSLATION_BURST_THRESHOLD` (default: 3 requests)
  - `DISABLE_TRANSLATION_BURST_DETECTION=true` to disable

- **Download Burst Detection:** Added detection for when Stremio prefetches all subtitle download URLs at once. When 5+ download requests (cache misses) arrive within 500ms, only the first proceeds - the rest are deferred to save provider API quota. Configurable via:
  - `DOWNLOAD_BURST_WINDOW_MS` (default: 500ms)
  - `DOWNLOAD_BURST_THRESHOLD` (default: 5 requests)
  - `DISABLE_DOWNLOAD_BURST_DETECTION=true` to disable

- **Stremio Community Prefetch Cooldown:** Added targeted blocking for Stremio Community's aggressive libmpv prefetching behavior. When the addon serves a subtitle list to a Stremio Community client (detected via `origin=zarg` or `user-agent=StremioShell`), a 2.5 second cooldown is set for that user's config hash. During the cooldown, libmpv prefetch requests to `/subtitle/` and `/translate/` routes are blocked with a "Click again to load" message. Non-libmpv requests (user actually selecting a subtitle) are allowed through. Official Stremio apps are unaffected since the cooldown is only set for Stremio Community requests. Configurable via:
  - `STREMIO_COMMUNITY_COOLDOWN_MS` (default: 2500ms)
  - `DISABLE_STREMIO_COMMUNITY_COOLDOWN=true` to disable

- **Disable Download Cache Option:** Added `DISABLE_DOWNLOAD_CACHE=true` environment variable to completely disable the in-memory download cache if needed.

## SubFaber v1.4.32

**New Features:**

- **Gemma 27b Translation Model:** Added "Gemma 27b (beta) (Recommended for Rate Limits)" to the Gemini model selection dropdown. Gemma 27b is now the default model for new users, offering better rate limit handling for free-tier API users.

**Performance Improvements:**

- **Connection pre-warming at startup:** The addon warms up TLS connections to all subtitle providers (OpenSubtitles V3, SubDL, SubSource, Wyzie Subs, SCS, Subs.ro) during server startup. This is a one-time optimization for the very first user after a deploy.
- **Keep-alive pings every 45 seconds:** A background task continuously pings all major providers (OpenSubtitles V3, SubDL, SubSource, Wyzie Subs, SCS) to maintain warm connections and detect outages. This is the **main mechanism** that keeps connections ready over time. When a provider starts failing (timeouts, connection errors), the circuit breaker immediately knows.
- **Proactive provider skipping:** When a user requests subtitles, the addon **immediately skips unhealthy providers** instead of waiting 12-20 seconds for a timeout. If provider pings have failed 3 times in a row, that provider is skipped for 60 seconds. This prevents one slow/dead provider from delaying the entire subtitle response. Applied to both the main subtitle search AND the translation selector endpoints.
- **Circuit breaker integration in all subtitle searches:** Both the main subtitle handler and the translation selector now record success/failure to the circuit breaker. Connection errors (timeout, reset, abort, EPROTO) trigger failures. Successful requests help close the circuit after provider recovery.
- **Static/singleton axios clients for subtitle services:** `WyzieSubsService`, `SubDLService`, `OpenSubtitlesV3Service`, `StremioCommunitySubtitlesService`, and `SubSourceService` now use static axios clients shared across all instances. This maximizes connection reuse and reduces memory allocation.
- **Connection pool statistics:** Added `getPoolStats()` and `isProviderHealthy()` functions for monitoring and debugging.
- **SubSource MovieID Cache:** Implemented Redis-backed persistent cache for SubSource `movieId` lookups with 30-day TTL. This eliminates redundant API calls for repeated lookups of the same title, significantly improving SubSource response times for frequently accessed content. Cache is shared across instances via Redis with Pub/Sub invalidation support.

**Configurable Provider Timeouts:**

- **Configurable subtitle provider timeout:** New slider in the "Other Settings" section on the config page allows adjusting the timeout for subtitle provider searches (8-30 seconds, default 17s). Lower values provide faster responses but may miss slow providers; higher values are more reliable but slower.
- **Default timeout increased to 17 seconds:** The default provider timeout has been increased from 12s to 17s to accommodate slower providers like SCS, Wyzie, and SubSource. Existing user sessions without a saved timeout will automatically use the new default.
- **Slow provider warning:** Added a red warning message on the config page informing users that "SCS, Wyzie and SubSource might be slow. If you get no subtitle results, we recommend higher timeout values."
- **Timeout setting moved to Other Settings:** The provider timeout configuration has been moved from the "More Providers (beta)" section to the "Other Settings" section, making it accessible to all users regardless of beta mode.
- **Unified timeout architecture:** The configurable timeout now controls three layers:
  - **Individual provider request timeout:** Each subtitle service's search request uses `(configTimeout - 2s)` to allow buffer for orchestration.
  - **Orchestration timeout:** The main search races all providers and returns available results after `configTimeout` seconds.
  - **Download timeout:** Subtitle file downloads use `max(12s, configTimeout)` to ensure adequate time for larger files.
- **Per-provider timeout handling:** All 7 subtitle services (OpenSubtitles V3, OpenSubtitles Auth, SubDL, SubSource, SCS, WyzieSubs, SubsRo) now use the configurable timeout for both search and download operations. SCS maintains a minimum 25s timeout due to known slow server responses.
- **Backend normalization:** The timeout value is clamped to 8-30 seconds in `normalizeConfig()` to prevent extreme values.
- **Environment variable override preserved:** The `PROVIDER_SEARCH_TIMEOUT_MS` environment variable still works as an override for the orchestration timeout when needed.

**Gemini Improvements:**

- **Gemini retry logic for Gemma models:** Gemma models now automatically retry on `finishReason: OTHER` errors which can occur during normal operation. Additionally, Gemma models retry on rate limit errors (429s) up to 2 times with exponential backoff (8s → 24s) to handle free-tier rate limits gracefully.

**Bug Fixes:**

- **Fixed "Configuration Error" on re-entry with OpenSubtitles Auth:** Fixed a critical bug where users with OpenSubtitles Auth credentials would see "Configuration Error: Session token not found or expired" when re-entering content after the first access. The root cause was internal flags (`_encrypted`, `__decryptionWarning`, `__credentialDecryptionFailed`, etc.) polluting the session fingerprint computation. These transient flags were added during the encrypt/decrypt/normalize cycle but weren't present when the original fingerprint was computed at session creation, causing fingerprint mismatches and session deletion. The fix strips all internal flags before fingerprint computation during session load.
- **Fixed SubDL subtitle fetching for TV shows:** Fixed an issue where SubDL returned 0 results for some TV show episodes. The fix ensures correct handling of season packs and episode-specific subtitles, properly filtering by season and episode numbers when searching for TV content.
- **Fixed SubSource API key authentication:** Fixed 401 Unauthorized errors when using the SubSource API. API keys are now correctly included in all SubSource requests, including movieId lookups and subtitle searches.
- **Fixed OpenSubtitles timeout errors misreported as invalid credentials:** When the OpenSubtitles API times out during authentication (e.g., `timeout of 12000ms exceeded`), the addon was incorrectly reporting "authentication failed: invalid username/password" even when credentials were valid. The root cause was that `loginWithCredentials()` called `handleAuthError()` for ALL errors (including timeouts/network issues), which returned `null`, and then `searchSubtitles()` interpreted any `null` return as "bad credentials". Now timeout, network, and DNS errors are properly thrown and logged as connection issues, while only actual authentication failures (401/403 responses) trigger the "invalid credentials" message. Additionally, 400 "Bad Request" errors are no longer automatically treated as auth failures - they now require an explicit credential-related message to be classified as such.
- **LOTS of subtitles providers' improvements.**

## SubFaber v1.4.31

**Improvements:**

- **Centralized error reporting:** All `log.error()` and `console.error()` calls that include Error objects now automatically report to Sentry. This eliminates the need for manual `sentry.captureError()` calls throughout the codebase and ensures comprehensive error tracking.

- **Removed error filtering:** Removed all error pattern filters from Sentry integration. Previously, operational errors (rate limits, auth failures, network issues) were filtered out. Now ALL errors are sent to Sentry for complete visibility into production issues.

- **Enhanced Sentry diagnostics:** Added detailed diagnostic logging during Sentry initialization showing DSN presence, environment, and initialization status. Error captures now log event IDs for traceability.

## SubFaber v1.4.30

**New Features:**

- **RAR Archive Support:** Subtitle providers (SubDL, SubSource, OpenSubtitles, OpenSubtitles V3, Subs.ro) now support RAR archives in addition to ZIP files. Previously, providers returning RAR archives instead of ZIP would fail with "Invalid ZIP file signature detected" errors. The addon now automatically detects RAR archives (`Rar!` signature) and extracts subtitles from them seamlessly.

**Improvements:**

- **Centralized archive extraction utility:** Created a new `archiveExtractor.js` utility that consolidates all archive handling logic (ZIP and RAR) into a single location. This reduces code duplication across providers (~1000+ lines removed) and ensures consistent handling of:
  - Archive type detection (ZIP/RAR)
  - Season pack episode extraction (TV show and anime patterns)
  - Subtitle file selection (SRT priority, fallback to VTT/ASS/SSA/SUB)
  - Subtitle format conversion to VTT
  - BOM-aware encoding detection (UTF-16LE/BE)
  - Size limit enforcement (25MB default)
  - Error subtitles for oversized archives, missing episodes, and corrupted files

- **Response analyzer RAR detection:** Updated the response analyzer utility to detect RAR archives in addition to ZIP, improving content type analysis for debugging.

- **Enhanced archive debugging:** Added comprehensive debug logging throughout the archive extraction pipeline, including first bytes hex dump, RAR version detection (RAR4/RAR5), file count and entry listing, per-file extraction progress, subtitle format conversion attempts and fallback chains, and stack traces for all errors.

- **Sentry error capture in Express error handlers:** All Express error handlers (subtitle, translation, translate-selector, file-translate, sub-toolbox, and general) now capture errors to Sentry with module context, path, and method information for improved production debugging.

**Bug Fixes:**

- **Fixed unhandled rejection on OpenSubtitles rate limit:** Fixed an issue where OpenSubtitles 429 (rate limit) errors during login caused unhandled promise rejections to be logged. The root cause was the login mutex promise being rejected when no concurrent requests were waiting on it. Added `.catch()` handler to swallow the rejection (the error is still handled by the try/catch block). Also improved the mutex waiter error handling to return `null` gracefully for rate limits and retryable errors instead of re-throwing.

- **Added global unhandled error handlers:** Added `process.on('unhandledRejection')` and `process.on('uncaughtException')` handlers that log errors and report them to Sentry. This provides a safety net for any async errors that escape try/catch blocks across the entire application. Uncaught exceptions gracefully exit after giving Sentry time to send the error.

- **Removed dead code from Subs.ro service:** Removed ~200 lines of unused extraction methods (`_findFirstSubtitleFile`, `_findEpisodeFile`, `_extractAndConvertSubtitle`) that were superseded by the centralized `archiveExtractor.js` utility.

## SubFaber v1.4.29

**New Subtitle Providers:**

- **Stremio Community Subtitles (SCS) integration:** Added support for the community-driven subtitle database at [stremio-community-subtitles.top](https://stremio-community-subtitles.top/). When enabled, SubFaber searches SCS alongside other providers (OpenSubtitles, SubDL, SubSource) and can translate community-uploaded subtitles. Includes full language code normalization (ISO 639-2/T to B conversion), Kitsu anime ID support, and automatic fallback token for zero-config usage.

- **Wyzie Subs integration:** Added support for [Wyzie Subs](https://sub.wyzie.io), a free, open-source subtitle aggregator that searches OpenSubtitles and SubDL simultaneously. Wyzie now requires an API key for search requests. Supports both IMDB and TMDB IDs, hearing impaired filtering, and automatic ZIP extraction (handled server-side by Wyzie). Includes comprehensive language code normalization and per-language result limiting to prevent overwhelming results.

- **Subs.ro integration:** Added support for [Subs.ro](https://subs.ro), a Romanian subtitle database. Requires an API key from subs.ro. Provides access to Romanian-language subtitles with full download support and API key validation.

**Bug Fixes:**

- **Fixed SubSource anime season pack false detection:** Fixed a bug where anime episode filtering incorrectly classified single-episode subtitles as season packs. The issue was that the episode exclusion regex used `/regex/` syntax where `${targetEpisode}` was not interpolated (interpreted as literal characters instead of the variable value). Now uses `new RegExp()` so episode numbers are properly matched, preventing incorrect season pack classification and "episode not found in season pack" errors.

- **Fixed OpenSubtitles Auth warning log spam:** Resolved an issue where the warning "OpenSubtitles Auth selected without credentials; switching to V3" was logged 20+ times in 3 seconds on every request. The root cause was that saved sessions with `implementationType: 'auth'` but without credentials would trigger the warning on every config load, but the corrected config was never persisted back to the session. Now, when the addon auto-corrects the implementation type from 'auth' to 'v3', it persists this fix to the session storage asynchronously, so the warning only appears once and subsequent requests use the already-corrected config.

**Other Changes:**

- Session manager now gracefully skips fingerprint validation when decryption warnings are detected, preserving the session
- Config normalization detects OpenSubtitles Auth credentials that still appear encrypted (decryption failed) and silently falls back to OpenSubtitles V3
- Gemini API keys that failed to decrypt are also detected and cleared with a warning log

## SubFaber v1.4.28

**Logging & Monitoring:**

- **Log level indicator in console output:** Console logs now include level tags (`[DEBUG]`, `[INFO]`, `[WARN]`, `[ERROR]`, `[CRITICAL]`) for easier filtering and debugging.
- **Sentry error tracking integration:** Added optional Sentry integration for production error monitoring. Set `SENTRY_DSN` environment variable to enable. Only actual code errors are sent to Sentry - operational issues (rate limits, auth failures, network errors) are filtered out.
- **New `log.critical()` function:** For errors that must always be logged and reported to Sentry regardless of log level. Used for bugs that indicate code issues, exluding operational problems.
- **Changed API errors from `error` to `warn` level:** Rate limits (429), authentication failures, service unavailability (502/503), and other expected operational issues are now logged as warnings, not errors. This reduces noise in error logs and Sentry.
- **Changed OpenSubtitles init messages to `debug` level:** "API key loaded successfully" and "Initialized with user account authentication" messages now only appear when `LOG_LEVEL=debug`.
- **Unhandled promise rejection handler:** Added global handler to capture and report async errors that aren't caught with try/catch.

**Environment Variables:**

- `SENTRY_DSN` - Your Sentry project DSN (required to enable Sentry)
- `SENTRY_ENVIRONMENT` - Environment name for Sentry (default: 'production')
- `SENTRY_SAMPLE_RATE` - Error sample rate 0-1 (default: 1.0 = 100%)
- `SENTRY_ENABLED` - Set to 'false' to disable Sentry even with DSN set

## SubFaber v1.4.27

**Improvements:**

- **Localization cleanup:** Removed hardcoded English strings in Sub Toolbox, History, and Sync pages.
- **Manifest logging:** Added detailed request metadata logging (client IP, forwarded headers) for debugging.
- **Auto-subs retry UX:** Renamed "Retranslate" to "Retry translation," improved button fallbacks, and only show download actions when SRT exists.
- **Layout tweaks:** Adjusted step card alignment for cleaner auto-subs layout on larger screens
- **O(1) index existence checks:** Added fast `EXISTS` checks to `syncCache` and `embeddedCache` before falling back to expensive `SCAN` operations. For new videos (never synced/embedded), lookups now return immediately instead of scanning all Redis keys. This alone can reduce latency by 60-80% for first-time video requests.
- **Parallel sync cache lookups:** Changed xSync subtitle lookups from sequential per-language loops to parallel `Promise.all()` execution. With 2 configured languages, this halves the sync cache lookup time.
- **Parallel embedded cache preloading:** Both embedded originals AND translations are now fetched in parallel at the start of subtitle handler, stored in Maps, and reused throughout the request. This eliminates 2 redundant Redis calls that were happening later in the flow.
- **Eliminated duplicate listEmbeddedOriginals call:** The xEmbed section was calling `listEmbeddedOriginals()` a second time despite the data already being cached in `embeddedOriginalsByHash` Map. Now reuses the pre-fetched data.
- **Eliminated duplicate listEmbeddedTranslations call:** The xEmbed section was calling `listEmbeddedTranslations()` despite translations already being pre-fetched. Now reuses the `embeddedTranslationsByHash` Map.

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- **Stream hash mismatch resolution:** Fixed hash mismatch errors when pasting debrid/addon stream URLs (e.g., `/resolve/realdebrid/...`). These URLs redirect to CDN URLs containing the actual filename, but the hash was being computed from the redirect URL path instead. Now, the client follows redirects with a HEAD request to get the final URL before computing the hash, ensuring it matches the linked stream hash.
- **Anime season pack matching:** Fixed episode matching for filenames like `Berserk - 01[1080 BD X265].ass` regex now recognizes `[` and `(` as valid episode terminators.
- **SubSource API key sanitization:** Fixed "Invalid character in header content" errors by sanitizing API keys containing control characters.
- **Rate limit error handling:** Fixed OpenSubtitles login 429 errors being misclassified as `type: 'unknown'`. The `parseApiError()` utility now preserves original error properties.
- **Locale fixes:** Repaired corrupted Arabic strings and synced missing keys (ar/es/pt-br/pt-pt) with English.
- **XSS Defense-in-Depth:** Added additional HTML escaping at the source when building hash mismatch alert messages in `toolboxPageGenerator.js`. While the downstream `buildHashStatusContent()` function already escapes the entire string, this defense-in-depth approach prevents XSS if future refactoring accidentally removes the later escape.

**Auto-subs Improvements:**

- **Parallel transcription:** Audio windows now transcribe in parallel (up to 4 concurrent requests), reducing an 8-window video from ~2+ minutes to ~30 seconds.
- **Whisper Large V3 Turbo Base64 fix:** The Cloudflare API requires Base64-encoded audio in JSON payloads for the Turbo model (not raw binary or array format like the base model).
- **Duration estimation fix for TS streams:** Fixed incomplete subtitle coverage where only half the video was transcribed. For TS (transport stream) containers where duration probing fails, the byte-based estimation now uses 0.8 Mbps (down from 2 Mbps), ensuring full coverage for lower-bitrate streams.
- **Graceful window failures:** Individual failed audio windows are now skipped instead of failing the entire transcription improves resilience for problematic segments (silence, music, etc.).
- **Model-aware window sizes:** Base Whisper model uses 30s windows (its max), Turbo model uses 90s by default with UI slider support up to 25 minutes.
- **VAD filter option:** Added "Enable VAD filter" checkbox for Turbo model to remove silence from audio for cleaner transcription. Turbo is now the default model.

## SubFaber v1.4.26

- **Linked stream refresh button:** Added a refresh action on Sync, Embedded Subtitles, and Auto-subs pages so users can pull the latest linked stream metadata without leaving the page.
- **Clearer hash mismatch guidance:** Updated the embedded tools helper copy to instruct users to refresh the linked stream before pasting the Stream URL.
- **Wikidata TMDB?IMDB fallback:** When Cinemeta doesn't have a TMDB-to-IMDB mapping (previously causing "Could not map TMDB to IMDB" errors), the addon now queries Wikidata as a free, no-API-key fallback. This improves subtitle availability for content that Cinemeta hasn't indexed yet.
- **OpenSubtitles "Auth" rate limit fix:** Fixed 429 rate limit errors when using OpenSubtitles Auth mode by implementing a static token cache and login mutex. Previously, each request created a new `OpenSubtitlesService` instance with its own token, causing multiple concurrent requests (e.g., Stremio prefetching subtitles) to all call `/login` simultaneously exceeding OpenSubtitles' 1 request/second login limit. Now, JWT tokens are cached per credential and reused across instances, and concurrent login attempts for the same credentials are serialized via a mutex. Also removed the unnecessary global download rate limiter (12/min cap).

## SubFaber v1.4.25


**Translation History Improvements:**

- **Retranslate button:** The Translation History page (`/sub-history`) now includes a "Retranslate" button on each history entry. Clicking it clears the cached translation and allows you to trigger a fresh retranslation the next time the subtitle is loaded in Stremio. This provides the same functionality as the 3-click cache reset mechanism, with the same rate limits and safety checks.
- **Seasonless episode tags:** History entries now show `E##` for anime-style IDs without seasons, instead of forcing a fake season number.

**Improved ZIP Handling & Error Detection:**

- **SubSource intelligent content analysis:** When SubSource returns a response declared as ZIP but containing other content (HTML error pages, JSON errors, Cloudflare blocks, CAPTCHA pages, etc.), the addon now analyzes the response and returns a user-friendly error subtitle instead of crashing. Handles: Cloudflare challenges, CAPTCHA pages, 404/500/503 HTML errors, rate limit pages, truncated responses, and direct subtitle content mis-labeled as ZIP.
- **Corrupted ZIP handling:** All providers (SubSource, SubDL, OpenSubtitles Auth, OpenSubtitles V3) now catch JSZip parsing errors and return informative error subtitles instead of throwing when a ZIP file passes the magic byte check but fails to parse.
- **Enhanced "too small" detection:** Subtitle content validation now uses intelligent analysis to distinguish between valid short subtitles (credits-only files with timecodes) and actual errors (HTML pages, JSON errors, truncated responses), providing specific feedback based on what was detected.
- **Shared response analyzer utility:** Added `src/utils/responseAnalyzer.js` with reusable functions for analyzing HTTP response content across all providers, supporting consistent error detection and user-friendly messages.

**Performance Optimizations:**

- **Early provider timeout:** New `PROVIDER_SEARCH_TIMEOUT_MS` environment variable (default 7 seconds) returns available subtitle results after the timeout, instead of waiting for all providers. Slow or unresponsive providers no longer block the entire response.
- **Reduced provider timeouts:** OpenSubtitles and SubDL API timeouts reduced from 15 seconds to 10 seconds for faster failure detection on slow providers.
- **Reduced results per language:** Each provider now returns a maximum of 14 subtitles per language (was 20), reducing processing overhead and response size.
- **OpenSubtitles V3 filename extraction:** Subtitle fetching is now significantly faster (3-6 seconds saved) by skipping slow HEAD requests for filename extraction. The fast URL-based extraction is enabled by default; set `V3_EXTRACT_FILENAMES=true` to re-enable accurate Content-Disposition filename extraction if needed.
- **Reduced default subtitles per language:** Changed `MAX_SUBTITLES_PER_LANGUAGE` default from 12 to 8 for faster subtitle loading and reduced UI overhead.

**Other Changes:**

- **Gemini Pro default thinking budget:** Set Gemini 2.5 Pro and 3.0 Pro defaults to a fixed thinking budget of 1000 (aligned with config UI).
- **Advanced settings gating for Gemini:** Advanced settings are now applied only when explicitly enabled, so disabled advanced settings no longer leak prior tuning values into Gemini requests.
- **Mobile responsive fix for API key rotation:** Fixed layout issues on mobile devices where Gemini API key rotation fields had misaligned icons, oversized buttons, and broken input containers.
- **Fixed Kitsu/anime ID parsing:** Corrected episode tag display for anime streams from Kitsu, AniDB, MAL, and AniList. Previously, video IDs like `kitsu:10941:1` were incorrectly parsed to show "S10941E01" (treating the anime ID as the season number). Now correctly shows "E01" for seasonless anime episodes, and "S01E05" for anime with explicit seasons (e.g., `kitsu:10941:1:5`). Fixed across all toolbox pages (Sub Toolbox, Sync, Auto-subs) and stream notification toasts.
- **Kitsu title lookups:** Toolbox, Sync, Auto-subs, and the floating subtitle menu now query the Kitsu API for Kitsu anime IDs to display proper anime titles (e.g., "Elfen Lied - E12" instead of filenames). IMDB/TMDB continues to use Cinemeta. Episode tags (E## or S##E##) are now consistently appended to the main title display across all tools pages.
- **Legacy session cleanup across Redis prefixes:** Invalid sessions loaded via cross-prefix migration are now deleted in all known prefix variants, preventing repeated migration loops and noisy logs.
- **Subtitle menu redesign:** The floating subtitle menu now features a completely redesigned interior with premium styling gradient backgrounds, animated accent borders, polished language cards with colored type badges, numbered subtitle entries, enhanced chips with glowing indicators, and smooth micro-animations throughout.
- **Subtitle menu toggle visibility:** The floating toggle button is now much more visible with a vibrant gradient background (blue-to-purple), stronger glow effects, inner/outer highlight rings, and improved contrast against any background.
- **Fixed IMDB/TMDB title display in subtitle menu:** The floating subtitle menu footer now correctly fetches and displays show/movie titles from Cinemeta for IMDB and TMDB streams. Previously, it was showing the cleaned filename instead of the actual title. Also fixed the episode tag to show "S01E01" format with proper season/episode parsing, and added support for TMDB ID lookups via Cinemeta.

## SubFaber v1.4.24

- **Gemini API key rotation:** Config now supports multiple Gemini keys with per-request or per-batch rotation, encrypted storage, and a compact UI for managing extra keys.
- **Gemini 3.0 Flash and Pro (Preview):** Added the new Gemini 3.0 Flash and Pro preview models to the translation model dropdown. Also updated the Gemini 2.5 Flash option to use the `gemini-2.5-flash-preview-09-2025` model version.
- **ASS/SSA subtitle first letter fix:** Fixed a bug where converting ASS/SSA subtitles to VTT caused the first letter of each subtitle line to be lost. The issue was in the `subsrt-ts` library's parsing, which consumed the first character of the text field. The fix adds a protective leading space before the text field in Dialogue lines during preprocessing.
- **Stream hash mismatch fix:** Fixed hash mismatch errors on AutoSubs/Sync pages when pasting Comet, Torrentio, or debrid stream URLs. The issue occurred because the `name` query parameter (used for display) often contained a short title different from the actual filename in the URL pathname. The fix now prioritizes the pathname when it contains a valid filename with extension, falling back to `name` only when needed.

## SubFaber v1.4.23

- **Target language prompt normalization:** Translation providers now use consistent, canonical target language labels across config codes (e.g., `por`/`pob` Portuguese variants, `spa`/`spn` Spanish variants, `chi`/`zhs`/`zht` Chinese variants) to reduce dialect mismatches and improve prompt reliability.
- **Exclude SDH/HI subtitles:** Added an option to filter out SDH/HI subtitles (e.g., captions with hearing-impaired cues) when fetching results, improving subtitle matching for standard dialogue-only tracks.
- **UI language (pt-PT):** Added Portuguese (Portugal) (`pt-pt`) to the interface language selector.

## SubFaber v1.4.22

- **Auto-subs cue splitting:** Long auto-sub entries split more naturally by sentence boundaries with duration weighted by segment length, improving readability and timing stability.
- **Audio track selection prompt:** When multiple audio tracks are detected for auto-subs, the toolbox now surfaces an inline track picker and a dedicated "Continue with track" action.
- **Raw transcript downloads:** Auto-subs can now expose a downloadable raw transcript alongside SRT/VTT outputs.
- **Retranslate target languages:** Translation cards include a "Retranslate {lang}" action that reruns translation for a specific target without restarting the full auto-subs pipeline.
- **Cloudflare window sizing:** Added an optional Cloudflare Workers AI "window size (MB)" control to tune chunk size (up to 25 MB) for long/complex audio.
- **Status badge accuracy + UI tightening:** Decode badges update only when decoding actually completes, and pill badges are slightly smaller for a cleaner auto-subs status layout.
- **Partial cache busting:** HTML partial includes now append a cache-buster query to avoid stale UI fragments on cached hosts/CDNs.
- **BOM stripping for providers:** Subtitle downloads from OpenSubtitles (auth/v3), SubDL, and SubSource strip UTF-8 BOMs to prevent first-character/cue corruption, especially in RTL languages.

## SubFaber v1.4.21

- **History storage upgrade:** Translation history now stores all entries per user in a single Redis record with pruning (60 retained, 20 shown) instead of many per-entry keys, eliminating keyspace SCANs on history loads.
- **Legacy migration:** Older per-entry history keys are auto-read and migrated into the new per-user store on first access, keeping existing history visible without manual cleanup.
- **Write efficiency:** History updates merge into the per-user store with TTL refresh, reducing Redis churn while still capturing status transitions and metadata changes.
- **Secondary provider/config fixes:** Secondary provider dropdown now builds from currently enabled providers before toggling, preserves/auto-defaults the choice with a placeholder option, translation workflow details moved into a tooltip, Learn Mode/config helper text points to the Languages section, and descriptions respect intentional line breaks.
- **Offscreen buffer reuse:** Autosubs and embedded-subtitles offscreen demux now reuse shared buffers and avoid cloning full-span views, so IDB stash logs no longer balloon with one entry per window/buffer.
- **Auto-subs UI polish:** Status pills start at `WAITING`/`OK`, update labels per stage (fetch/transcribe/align/translate/deliver), and reset when Step 1 edits occur; translation chips show skipped/failed counts, hash/linked-stream cards and Step 2/targets are centered/narrowed to match the embedded page, and errors surface clearly via badges/tooltips.
- **AssemblyAI via extension + live logs:** AssemblyAI auto-subs now request transcripts through the xSync extension (with optional full-video uploads) and stream live log trails via `/api/auto-subtitles/logs` (SSE or JSON) keyed by `jobId`; auto-subs accept extension-supplied transcripts/diagnostics, force diarization, and strip speaker labels from Cloudflare/Assembly outputs.
- **Stream update stability:** Placeholder Stremio pings (missing filename/hash or "Stream and Refresh") no longer overwrite a good linked stream snapshot, and QuickNav tracks the latest signature/timestamp so duplicate or stale "Update linked stream" toasts are cleared promptly on toolbox/sync pages.
- **xSync/xEmbed language scoping:** Synced/embedded subtitle cache entries are only surfaced when their language matches the user's configured source/target (or no-translation) languages, preventing cross-language leakage and unnecessary cache scans.

## SubFaber v1.4.20

- **Learn Mode clarity:** Learn-mode validation now surfaces the correct error, and the config description reminds users to pick target learn languages.
- **Config copy refresh:** Translation workflow/database descriptions and multi-provider help text are clearer across the config UI, with consistent icons and copy updates in all locales (en/es/pt-br/ar).
- **UI polish:** True-dark themes now restyle section close links for better contrast, and config labels use clearer symbols.

## SubFaber v1.4.19

- **Learn mode stability:** Fixes missing `videoId` handling that was causing Learn-mode VTT requests to throw, and logs full error objects for translation/Learn failures to aid debugging.
- **RTL detection hardening:** RTL language detection now tokenizes language labels (with diacritic stripping) to avoid substring false positives (e.g., Bulgarian/Hungarian) while still wrapping RTL outputs correctly.
- **Secondary provider persistence:** Config page now keeps the Secondary Provider toggle/selection checked after save + reload, instead of silently clearing the fallback choice.

## SubFaber v1.4.18

- **Config page experience:** Config UI copy reorganized (new Cloudflare Workers auto-subs field + validator, refreshed toolbox instructions, advanced settings split, icon/section styling, mobile preview), and Cloudflare/Assembly keys are preserved for auto-subs flows.
- **Translation history:** Added a `/sub-history` page that shows per-user translation runs (titles, source/target, provider/model, status, download links); it pulls Cinemeta titles when available and is now linked from QuickNav and the Sub Toolbox for all users (no Dev Mode required).
- **Auto-subs AssemblyAI path:** Added an AssemblyAI auto-subs mode (with optional full-video uploads up to 5GB, timeout/polling guards, and diarized SRT fallbacks) that auto-selects when Cloudflare keys are missing; diarization is now forced for all auto-subs engines and speaker labels are stripped from outputs.
- **Auto-subs UX polish:** Toolbox pills now track decode/transcribe/translate states with a dedicated FFmpeg decode badge, long previews are truncated safely, downloads are proper links, duplicate logs are suppressed, and auto-sub requests use longer, refreshed timeouts with clearer hash mismatch copy.
- **Auto-subs providers:** Cloudflare Workers keys get stricter parsing/validation in the config and toolbox, translation provider resolution prefers Gemini and falls back to any available provider when the chosen one is missing, and Gemini provider creation is fixed.
- **Embedded/linked streams:** Linked stream titles avoid placeholder collisions and episode tags now render correctly; extraction hash-mismatch messaging explicitly calls out Linked Stream vs Stream URL alignment; autosubs Step 2 layout/text is left-aligned for readability.

- **RTL translations:** Translated subtitles now wrap RTL targets with embedding markers so punctuation renders correctly for Hebrew/Arabic outputs.
- **Addon localhost access:** Addon API routes now allow localhost origins (any port) so local browser requests including macOS Safari/Chrome can fetch subtitles without being blocked.

## SubFaber v1.4.17

- **Auto-subs via xSync:** Auto-subtitles now relies on the xSync extension for Cloudflare transcription; the server only accepts client-provided transcripts, logs CF status/snippets, and uses the official "Whisper" / "Whisper Large V3 Turbo" labels (diarization toggle removed).
- **Auto-subs gating/resets:** Step 1/2 each require a Continue click, runs are blocked until the extension + CF credentials are detected, hash alerts reserve space to avoid jumps, and downloads stay locked until a run completes with refreshed status/progress logs.
- **Embedded metadata parity:** Embedded-subtitles uses a shared linked-video label helper so titles/episode tags and reload hints match Subtitle Sync, with consistent separators and context labels; the extra Step 2 helper copy was removed.
- **Config flags dock:** UI language flags stay expanded after you open them, even when translations re-render late.
- **Stream activity isolation:** Stream activity buckets are scoped per session/token and the poller treats 204s as healthy with the proper failure cap, preventing cross-user collisions and long pauses after idle periods.
- **Various minor fixes.**

## SubFaber v1.4.16

- **Config cache busting:** Config UI assets/partials now force cache-busting redirects and no-store headers to avoid stale CSS/JS on hosts with long-lived CDN caches.
- **Auto-subs audio pipeline:** Stream audio fetch now detects playlists/HTML/HLS/DASH, falls back to bundled FFmpeg decoding, enforces byte/time limits, and reports the fetch source/type for hosted runs.
- **Cloudflare diagnostics:** Whisper calls surface CF status/segment counts and return full per-run log trails plus diagnostics so 5xx/502 failures are actionable instead of silent.
- **Log window parity:** Auto-subs UI displays backend logTrail entries (fetch/FFmpeg/Cloudflare/translation) in the live log so step 3 shows every action and failure inline.

## SubFaber v1.4.15

- **Locale/i18n resilience:** `/api/locale` now favors explicit `lang` values, syncs translators to the resolved language, falls back safely to defaults, and reapplies translations after late partial/combobox loads; the UI-language dock self-builds if the partial is missing and flags force emoji-safe fonts.
- **Safer i18n attributes:** `data-i18n-attr` accepts comma/space lists, filters invalid names, and guards setter errors so broken attributes no longer throw while preserving fallbacks.
- **Auto-sub log redesign:** Auto-subtitles toolbox log is now a styled live feed with timestamps, severity coloring, capped history, and a pipeline preview to make each run s status readable.
- **Upstream error clarity:** Cloudflare transcription responses parse non-JSON bodies, return upstream status codes/body snippets, and surface 5xx hints in API/toolbox flows so failures are actionable.

## SubFaber v1.4.14

- **xEmbed language grouping:** Embedded originals now surface with canonical language codes, so extracted tracks merge into the same Stremio language bucket instead of creating duplicate language entries.
- **Make from embedded:**  Make (Language)  entries now include extracted embedded tracks as valid sources, even when no provider subtitles exist, with deduped source lists.
- **Embedded translation path:** Translations triggered from embedded originals pull directly from the xEmbed cache (skipping provider downloads) and save the resulting xEmbed translations back with metadata for reuse.
- **Toolbox subtitle toggle:** Subtitles Toolbox now mounts the floating subtitle menu with a pulsing toggle button, prefetching stream data so source/target lists stay handy while working in the toolbox.
- **Auto-subtitles stream guards:** Auto-subtitles and sync Step 1 now demand valid/matching stream URLs, reset flows when the link changes, and surface clearer hash-mismatch alerts to stop runs from starting on stale or mismatched streams.
- **Cloudflare Whisper path:** Workers AI endpoint keeps model paths unencoded (preserving slashes) so Whisper requests reach Cloudflare successfully.
- **Other minor fixes.**

## SubFaber v1.4.13

- **Subtitle caching:** Final SRT/VTT responses (downloads, xSync, xEmbed) now use device-private caching so user-set subtitle delays are kept instead of resetting when the player reloads the track.
- **Storage outage handling:** All config-driven routes now bail out early when config storage is unavailable, ensuring the storage-unavailable response is sent instead of double responses or broken redirects.
- **Auto-subtitles UI stability:** Auto-subtitles page now bootstraps its runtime with translated copy/video metadata to fix broken rendering and keeps the hash badge/cache-block state consistent.
- **Embedded extraction logs:** Extraction logs stay visible after successful embedded runs for easier troubleshooting, while auto-sub hash/cache badges keep cache-block flags without noisy warnings.
- **RTL + flags:** Arabic UI now flips to RTL with isolated LTR tokens for mixed Arabic/English lines, and UI language flags map to real locales (Arabic -> Saudi Arabia, pt-br -> Brazil, en -> US).
- **Hash/status UX:** Embedded toolbox now shows a linked stream card plus hash status badge, and translation cards lock with overlays until extraction finishes and a track is selected, keeping mismatch messaging clear.
- **Auto-sub flow locks:** Auto-subtitles flow adds a Continue step that unlocks translation/run cards, disables Start until a target is set, and relocks when the stream is edited so runs can t start on placeholder links or missing targets.
- **Metadata fetch guards:** Cinemeta lookups skip invalid IMDb IDs, normalize them to lowercase, and fall back to TMDB IDs when available to avoid noisy 404s while still filling stream titles.
- **Accessibility/i18n polish:** UI language dock/help buttons now carry translated aria-labels and Step 1 labels get explicit colons/shortened copy for clearer screen-reader prompts.

## SubFaber v1.4.12

- **Extract Subs rollout:** Embedded subtitles extractor is now always enabled in Sub Toolbox and QuickNav.
- **Subtitle menu UX:** Stream subtitle menu now surfaces source and target tracks together under "Source & Target," with categories collapsed by default (per-locale labels updated), pill counts, and refreshed chrome for quicker scanning.
- **BCP-47 locale support:** Locale loader now accepts alphanumeric tags with dashes/underscores (e.g., `es-419`, `pt_BR`) instead of silently falling back to English.
- **Safe alerts:** Config alerts no longer render via `innerHTML`, preventing HTML injection from bubbled error strings while keeping icons/spacing intact.
- **data-i18n vars respected:** `data-i18n-vars` is parsed and applied for any element using `data-i18n`, so dynamic placeholders stay translated when copy is re-applied.
- **Subtitle sync load:** Subtitle Sync page initializes translation/copy helpers before usage to avoid ReferenceErrors that previously broke `/subtitle-sync` loads.
- **Tool pages extension detection:** Fixed inline script escapes and translation helper init on sync/embedded tool pages so scripts parse correctly and the xSync extension status can be detected (no more stuck "Waiting for extension..." badges when the extension is present).
- **Inline script stability:** Escaped line breaks in the subtitle sync SRT helpers and initialized the embedded-subtitles `tt` helper to prevent inline script parse errors that blocked extension detection.

## SubFaber v1.4.11

**New Features:**
- **Shared translation cache reinstated:** Shared  Make (Language)  translations are re-enabled with a new namespaced storage prefix, automatic legacy purge, and hard bypass of reads/writes when a config hash is missing/invalid.
- **Floating subtitle menu:** Extended Stream Subtitles widget to sync and file-upload pages with grouped source/translation/target lists, quick refresh/prefetch, and live stream updates from QuickNav.
- **Localization groundwork:** Added shared i18n helper with locale bootstrap and UI-language plumbing through config/session so pages and subtitle messages can render per-user language for future addon translations.

**Subtitles Toolbox:**
- **Floating menu translation controls:** Translation entries now ship with Translate/Download buttons that poll background translations, cache finished files, and surface ready-to-download targets without page reloads.
- **Autosync mode picker:** Subtitle Sync now offers ALASS, FFSubSync, Vosk CTC/DTW, or Whisper+ALASS as the primary engine with light/balanced/deep/complete scan profiles, plus a new manual-offset slider/hotkeys and inline CTA when the xSync helper is missing.

**Security & Infrastructure:**

- **Service Worker Cache:** API cache bumped to `v2` with `Vary: *` safeguards, version-tagged/hourly registration, and automatic bypass/unregister on toolbox/addon pages so dynamic tools never reuse stale controllers.
- **Origin allowlist:** Expanded trusted Stremio origins to include `*.stremio.one` and `*.stremio.com` alongside existing `*.strem.io`, covering official hosts while keeping addon API lockdown intact.
- **Session-gated subtitle caches:** xSync/xEmbed reads and writes now require valid session tokens, respond with `no-store`, and keep embedded originals opt-in configurable (default on) to prevent cross-user cache leakage.

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- **Stremio install popup formatting:** Fixed manifest description strings that were double-escaped, so `\n` now render as actual line breaks in the install dialog.
- **Batch context in single-batch splits:** When single-batch translations exceed token limits and auto-split, surrounding/previous-entry context is now passed through so coherence is preserved in this edge mode.
- **Embedded studio UX gaps:** Instructions modal now respects the  don t show again  preference, extraction no longer hangs if the xSync extension goes silent (60s watchdog with reset/re-ping), the extension badge reflects active extraction vs ready state, and single-track extractions auto-select to unlock Step 2 immediately.
- **Mobile quick-nav toggle:** Restored the hamburger bars on tool pages for screens under 1100px width.
- **Resilient language maps:** Subtitle menu now guards language-map bootstrapping and drops stale backups so missing/invalid maps can t crash subtitle rendering.
- **3-click cache reset:** Triple-click cache reset no longer consumes rate limits or leave partial purges when users retry quickly.
- **Many other major and minor bug fixes.**

**Improvements:**

- **Subtitle intelligence:** Language lookup now normalizes ISO1/ISO2 codes and common aliases (e.g., LATAM Spanish, Brazilian Portuguese), improving grouping/labels across providers and cached translations; labels normalize Make/Learn/xEmbed/xSync variants and keep language cards open across refreshes.
- **Stream context:** QuickNav toasts clean filenames, add episode tags, fetch Cinemeta titles, refresh ownership faster, and avoid duplicate SSE connections.
- **Subtitle menu polish:** Menu is reorganized into Source/Target/Translation/Other groups with better spacing, separators, accessibility labels, and notification handling; the footer shows version/filename plus subtitle/language counts and status overlays stay anchored without hiding ready-to-download translations.
- **Subtitle sync UX:** Autosync options surface per-engine scan profiles with preserved plan metadata, language labels are corrected, manual offsets clamp to zero start times and include slider nudges/hotkeys, and plan summaries stay accurate.
- **Fingerprint pre-pass:** Autosync adds an optional (default on) fast audio fingerprint pre-pass toggle to lock coarse offsets before deeper engines run; plan summaries include the pre-pass and the extension payload carries the flag.
- **Autosync help copy:** Instructions now call out the fingerprint pre-pass alongside ALASS/FFSubSync/Vosk/Whisper options so users understand when to keep it enabled.
- **Cache indexing:** Embedded and sync caches now keep per-video indexes to avoid storage scans, cap index size, and drop stale keys when reads fail.
- **Embedded studio alignment:** Embedded-subtitles page now mirrors xSync behavior: model fetch status is visible, extension debug logs surface in the live log, stream changes clear stale outputs, and extraction requests send the latest filename/videoHash.
- **Subtitle cache integrity:** Synced/embedded caches prune stray originals/translations per video, keep embedded originals, and xSync/xEmbed downloads serve with no-store headers to avoid cross-user leakage via shared cache.
- **Cache maintenance:** Subtitle cache/bypass integrity checks, size calculation, and evictions now run asynchronously to avoid blocking the event loop during periodic cleanups.
- **Session counting:** Redis sessions now maintain a set-based index for O(1) counts; the index is verified on startup and every 3 hours with automatic rebuild on drift, and session purges fetch metadata with bounded concurrency to reduce spikes.
- **Locale API + bootstrap:** Pages now embed locale JSON (and set `<html lang>`) via `/api/locale`, enabling toolbox/sync/file-upload/config UIs and subtitle menu to consume translated labels.

## SubFaber v1.4.10

**New Features:**
- **Subtitles Extracting Page:** Added a floating "Stream subtitles" quick menu that loads current source/target/xEmbed/xSync links for the active stream.
- **Auto-Sync Page:** Added a live log panel that forwards background logs to the UI with monotonic progress updates.

**Security & Infrastructure:**

- **Cache Hardening:** Service worker and all token/config-bearing endpoints now use strict `no-store` and cache bypass headers (`Vary: *`, `X-Cache-Buster`, etc.) to prevent sensitive data caching.
- **Secure Secrets:** Encryption keys and Redis passwords are now auto-generated and persisted to the `keys` volume if unset.
- **Session Resiliency:** Improved session persistence with integrity metadata, legacy payload backfilling, and fail-fast Redis initialization.
- **Redis:** Normalized key-prefix handling with non-destructive cross-prefix self-healing.

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- **Redis SCAN:** Fixed a critical bug where `list()` returned zero keys due to missing key prefix in SCAN patterns, causing silent session data loss.
- **Session Persistence:** Fixed `createSession` and `updateSession` to properly handle Redis failures and prevent "ghost" sessions or silent data loss.
- **Cross-Instance Invalidation:** Fixed Pub/Sub invalidation for multi-pod deployments by using consistent connection options and retry logic.
- **Stream Guard:** Stremio subtitle fetch guard now ignores placeholder "stream and refresh" values.
- **Many other bug fixes.**

**Improvements:**

- **Configuration:** Disabled automatic Redis prefix migration by default (`REDIS_PREFIX_MIGRATION=false`) to prevent issues.
- **Logging:** Added diagnostic logging for Redis SCAN patterns and alerts when storage operations fail but in-memory cache has data.
- **Layout:** Tweaked layout and dependencies for clearer long-running syncs.
- **Many other improvements.**


## SubFaber v1.4.9

- Fixed per-user translation concurrency tracking so the 3-slot cap is enforced reliably even when multiple translations are started at the same time.
- Subtitle lookups now understand `tmdb:` IDs, map them to IMDB via Cinemeta with a 24h cache, and fall back to TMDB IDs in dedup keys so TMDB-only titles still return subtitles without cache collisions.
- Translation selector uses the same IMDB/TMDB mapping and cache-key fix, ensuring available subtitles populate correctly for TMDB-sourced streams and stay scoped to each user's config hash.
- Service worker cache writes are now guarded against `Vary: *`/`no-store` responses (including precache), preventing runtime `cache.put` failures when CDNs inject non-cacheable headers.
- Embedded subtitles page moves the MKV caution inline with the stream URL input so the warning is visible while choosing a source.
- Embedded-subtitles page CSP now explicitly allows Stremio Cinemeta metadata fetches and the hosting Cloudflare beacon script, preventing console CSP blocks for title lookups.

## SubFaber v1.4.8-beta

- Instructions modal now appears as a bottom-left peek after the main content loads, auto-tucks into the FAB after ~2.6s, and respects the "don't show again" preference while keeping body scroll unlocked.
- Modal overlays no longer close when clicking inside the modal content, and reopening via the help FAB clears any pending auto-minimize timer.
- Partials loader prioritizes the main partial before overlays/footers and exposes `mainPartialReady` for scripts that need core content ready (e.g., instructions peek gate); config loader now waits on that signal.
- Combobox dropdown panels now portal to the document body so they no longer get clipped or stuck behind neighboring cards/sections.
- File-upload translation options allow overflow again, so "Timestamps Strategy" and similar selects render fully instead of being truncated inside the accordion.
- File-translation reset modal now just clears page selections/preferences and reloads the page no cache wipes or token regeneration.
- Session manager now backfills missing token metadata, upgrades legacy unencrypted payloads in place, and keeps sessions for retry on decrypt errors instead of deleting them.

## SubFaber v1.4.7-beta

v1.4.6 hotfix.

- Default storage now redis: runtime fallback is redis unless explicitly set to filesystem; documentation updated to reflect redis as default and keep filesystem as an opt-in for local dev.

- Synced subtitle saves now reject missing/invalid session tokens with a 401 response, preventing cross-user pollution of the shared sync cache.
- Service worker skips caching responses that advertise `Vary: *` or `no-store`, avoiding runtime cache failures and leaking user-specific assets.
- Gemini config button visibility no longer flickers during init; it shows whenever a session token is present for the current origin.
- Simplified Gemini API key help by removing the inline tooltip widget; translation UI copy clarified for the triple-click retrigger tip.

## SubFaber v1.4.6-beta

- Addon origin checks now accept any `*.strem.io` host to prevent false security blocks from Stremio edge domains.
- Service worker now treats session/token API calls as non-cacheable and honors server no-store headers before caching API responses to avoid persisting sensitive data.
- Config page caches are now scoped to the active session token so swapping tokens can't leak or reuse another user's saved configuration.
- Session manager fingerprints configs and backfills token metadata, deleting mismatched or corrupted sessions from storage to prevent cross-user contamination.
- Session manager now removes sessions immediately when decryption fails or yields empty configs, ensuring corrupted payloads cannot be reused across users.
- Session-token config resolutions now always bypass the in-process resolve cache, preventing stale token lookups from leaking other users' language/target settings.
- Session-token addon routers are no longer served from the router cache; routers are rebuilt per request to eliminate stale token bleed across users.
- Package version bumped to 1.4.6 so runtime version reporting and cache busting align with the release notes.
- Redis storage now self-heals legacy double-prefixed keys (e.g., `stremio:stremio:*`) so sessions/configs stay visible whether the prefix includes a colon or not and across multi-instance Redis deployments.
- Redis key prefixes are now normalized to a canonical colon-suffixed form while still accepting colon/non-colon/custom variants, preventing mixed-prefix splits like `stremiosession:*`.
- Redis migrations reuse a raw migration client, handle cross-prefix self-healing across all variants, and clean up duplicates when targets already exist.
- Redis pub/sub invalidation subscribes and publishes on both prefixed and unprefixed channels to keep cache invalidations working across hosts with different prefixes.
- Startup validation now scans for double-prefixed keys across all configured prefix variants to flag misconfigurations early.

## SubFaber v1.4.5-hotfix

**Automatic Config Regeneration & Session Recovery:**

This release implements comprehensive automatic recovery for corrupted, missing, or expired session configurations, ensuring users never get permanently stuck with broken configs.

- **Automatic session regeneration**: New `/api/get-session/:token?autoRegenerate=true` endpoint automatically generates fresh default sessions when:
  - Session token is missing or expired from storage
  - Config payload is corrupted (resolves to `empty_config_00` hash)
  - Returns regeneration metadata (`regenerated: true`, `reason`, new `token`)
- **Smart config resolution**: `resolveConfigAsync()` now returns error-flagged default configs instead of creating tokens, preventing token proliferation during page initialization
- **Error subtitle reinstall links**: Session token errors in Stremio now display direct reinstall links with auto-regenerated tokens for one-click recovery
- **Config page auto-recovery**: Install page detects regenerated sessions and properly handles localStorage cleanup to prevent token mismatches
- **Reset button enhancement**: Full reset now requests fresh default token before clearing storage, ensuring clean bootstrap on /configure/{freshToken}
- **Session validation helper**: `regenerateDefaultConfig()` helper creates fresh default sessions tagged with regeneration metadata for error handlers

**Critical Bug Fixes:**

- **Fixed token mismatch on save after session loss**: Config page was storing regenerated tokens in localStorage during initialization, causing save operations to use a different token than what was installed in Stremio. Now properly clears invalid tokens and forces fresh session creation on save, requiring user to reinstall (expected behavior).
- **Fixed multiple token creation on page load**: `resolveConfigAsync()` was creating a new token on every invocation when session was missing, leading to dozens of tokens generated during page initialization. Now only `/api/get-session?autoRegenerate=true` creates tokens (called once).
- **Fixed error subtitle token generation**: Error subtitles now generate one-time tokens for reinstall links only when actually serving the error, not on every config resolution request.

**Other changes:**

- **Cloudflare-specific cache bypass headers**: Added `CF-Cache-Status: BYPASS`, `Cloudflare-CDN-Cache-Control: no-store, max-age=0`, `Vary: *` (universal variance), and `X-Cache-Buster` timestamp to force Cloudflare Workers/Warp to bypass caching on all user-specific routes
- **Enhanced proxy/CDN cache prevention**: Added `X-Accel-Expires: 0` (nginx), `CDN-Cache-Control: no-store` headers to prevent caching by reverse proxies and generic CDNs
- **Router cache validation**: Cached routers are now tagged with their config string and validated on retrieval - if a mismatch is detected, the cache is purged and contamination is logged
- **Enhanced diagnostic logging**: Added IP address, user agent, and config hash logging when routers are created; cached router serves now log target languages and cache age for debugging
- **Session validation endpoint**: New `/api/validate-session/:token` endpoint allows users to verify their session configuration and check for contamination in real-time
- **Router metadata tracking**: Routers are tagged with `__configStr`, `__targetLanguages`, and `__createdAt` for contamination detection and debugging

## SubFaber v1.4.4

**New Features:**
- **Stream activity feed:** New `/api/stream-activity` endpoint (SSE + polling) tracks the latest stream per config, keeping toolbox pages in sync with what you're watching
- **Google Translate provider (unofficial, keyless):** Uses the public web endpoint (no API key needed), works as main or fallback provider, includes safe token estimation and prompt compatibility, and is available in the config UI/manifest
- **File translation queue:** File-upload tool now queues multiple uploads with configurable batch size/concurrency, shows per-file progress/download links, and respects your saved main/fallback provider settings and advanced toggles
- **Lots of fixes to all new features from the unreleased v1.4.3**

**Translation Providers:**
- Providers with optional keys are now allowed in validation/manifest generation (keyless providers don't block saves)
- Translation overrides now accept explicit provider/workflow/timing options (source language, single-batch/AI-timestamps flags) so the UI can safely pass per-job overrides

**Subtitles, Sync & Embedded:**
- xEmbed translations are now listed directly in Stremio as downloadable "xEmbed (Language)" subtitles, keyed by the embedded cache
- First streaming partials wait for a minimum number of entries (`STREAM_FIRST_PARTIAL_MIN_ENTRIES`) to avoid ultra-short partial subtitles
- xSync lookups use stable video hashes (filename + videoId) with legacy-hash fallback and dedupe, keeping existing synced subs accessible and preventing duplicate buttons

**UI & Configuration:**
- Google Translate card added to the AI providers list (fixed `web` model, optional key); main/secondary provider validation accepts optional-key providers
- Localhost/base64 configs are normalized and validated (base64url padding restored) and invalid tokens are purged before reuse; session updates accept both session tokens and base64 tokens
- Toolbox/file-upload/sync pages share a sticky quick-nav (mobile drawer) plus a "jump to latest stream" refresh/watcher wired to stream-activity so you can hop to the current episode from any tool

**Storage, Cache & Infrastructure:**
- Router cache + in-flight request deduplication reduce duplicate router builds and repeated operations; session caps tuned (30k in-memory, 60k persisted) with autosave override support
- Translation caches (permanent/partial/bypass) now use config-scoped keys with legacy fallback/promotion and user-scoped purge logic; translation search dedupe keys include the config hash to avoid cross-user collisions
- Session manager now caches decrypted configs briefly (with safe cloning) to avoid repeated decrypt/log churn when users bounce between pages

**Security & Safety:**
- Config/host hardening: strict host validation with additive origin/user-agent allowlists via `ALLOWED_ORIGINS` and `STREMIO_USER_AGENT_HINTS`, and no-store headers on stream-activity responses
- Host validation now accepts IPv6/bracketed hosts and zone IDs while still rejecting injected/invalid Host headers (keeps manifests/addon URLs working on IPv6/self-hosted setups)
- Session logging now redacts tokens across cache operations and pub/sub invalidations

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Translation engine now falls back to safe token estimates when providers don't expose token counters
- Base64 decode failures are prevented via normalization and stricter client/server token validation; manifest/model validation no longer blocks optional-key providers
- Parallel translation chunks now carry the detected source language and cache lookups fall back to legacy keys so chunked jobs and upgrades reuse cached work instead of re-translating

**Environment Variables:**
- `FILE_UPLOAD_MAX_BATCH_FILES`, `FILE_UPLOAD_MAX_CONCURRENCY` tune the file-upload queue limits for batch translations
- `ALLOWED_ORIGINS`, `STREMIO_USER_AGENT_HINTS` extend the host/user-agent allowlists for self-hosted or forked Stremio clients

## SubFaber v1.4.3 (unreleased)

**New Features:**
- Sub Toolbox: Unified hub for all subtitle tools accessible directly from Stremio's subtitle menu (right click>download subtitles opens browser page with all available tools)
- Video hash utility (`src/utils/videoHash.js`): Centralized video hash generation with `deriveVideoHash()` (stable hash combining filename + video ID), replacing inline MD5 hashing scattered throughout codebase
- Embedded Subtitle Extraction & Translation (BETA, UNTESTED, NEEDS CHROME EXTENSION): Extract embedded subtitles from video files/streams (HLS, MP4, MKV) with language/codec detection, automatic VTT to SRT conversion, web-based UI for track selection/preview/management, requires integration with "SubFaber xSync" Chrome extension for client-side extraction
- xEmbed cache system: Stores both original extracted tracks and translated versions, keyed by video hash (MD5 of filename) + track ID + language codes, shared across all users for same video file, prevents duplicate extraction/translation work, persistent storage with metadata
- TranslationEngine integration for embedded subtitles: Respects user's configured provider (Gemini, OpenAI, Anthropic, etc.), supports all advanced settings, single-batch mode and timestamps-to-AI toggle support, per-translation provider/model overrides, streaming disabled for embedded translations (batch-only)
- Chrome Extension Protocol: Message-based communication for subtitle extraction (`SUBFABER_PING`/`PONG`, `EXTRACT_REQUEST`/`PROGRESS`/`RESPONSE`)

**New Routes & Pages:**
- `/addon/:config/sub-toolbox/:videoId` - Redirects to standalone Sub Toolbox page with session
- `/sub-toolbox` - Main toolbox hub page with links to all tools
- `/embedded-subtitles` - Embedded subtitle extraction and translation interface with extension status indicator, stream URL input, track selection grid, target language multi-select, provider/model selectors, translation options toggles, real-time logging, download cards
- `/auto-subtitles` - Placeholder page for upcoming automatic subtitle generation feature

**API Endpoints:**
- `/api/save-embedded-subtitle` - Save extracted embedded subtitle to cache (accepts: configStr, videoHash, trackId, languageCode, content, metadata; returns: cacheKey and metadata)
- `/api/translate-embedded` - Translate embedded subtitle with TranslationEngine (accepts: configStr, videoHash, trackId, sourceLanguageCode, targetLanguage, content, options, overrides, forceRetranslate; returns: translatedContent, cacheKey, metadata, cached flag; includes automatic VTT to SRT conversion, cache lookup with force retranslate option)
- `/addon/:config/xembedded/:videoHash/:lang/:trackId` - Download translated xEmbed subtitle (embedded translation)
- `/addon/:config/xembedded/:videoHash/:lang/:trackId/original` - Download original xEmbed subtitle (embedded original)

**Storage System Enhancements:**
- New cache type `StorageAdapter.CACHE_TYPES.EMBEDDED` for embedded subtitle storage (separate from translation/sync cache, supports original tracks and translated versions)
- Pattern-based key listing for video hash lookups (Redis uses SCAN with `embedded:<pattern>`)
- Redis implementation uses same LRU eviction + size-counter enforcement as other caches (default limit 0.5GB, configurable via `CACHE_LIMIT_EMBEDDED`, no TTL by default)
- New StorageAdapter methods: `list(cacheType, pattern)` for listing cache keys matching glob pattern, `getStats(cacheType)` for cache statistics
- FilesystemStorageAdapter: Added `data/embedded/` directory, implemented pattern matching with glob support, cache statistics calculation
- Storage factory cleanup: Hourly cleanup interval added for embedded cache type (matches sync/bypass/partial)

**Configuration Updates:**
- Unified "Enable Sub Toolbox" toggle replaces separate "Translate SRT" and "Sync Subtitles" checkboxes
- Removed "Dev" section entirely - `syncSubtitlesEnabled` toggle no longer shown separately
- Config migration logic automatically consolidates `subToolboxEnabled`, `fileTranslationEnabled`, and `syncSubtitlesEnabled` flags (if any are true in saved config, all three set to true on load, ensures backward compatibility)
- Modal renamed from "Translate SRT Instructions" to "Sub Toolbox Instructions" with updated content
- Visual state localStorage key updated: `subfaber_dont_show_sub_toolbox` (preserves legacy key for backward compat)
- Description updated to mention all four tools: translate files, sync subtitles, extract embedded subs, automatic subs

**UI Improvements:**
- Sub Toolbox page: Modern gradient design with card-based tool layout, hero section with configuration summary, quick links to all tools, "How it works" guide, responsive grid layout
- Embedded subtitles page: Full-featured extraction and translation interface with extension status indicator, stream URL input with extraction controls, track selection grid with visual feedback, target language multi-select with status pills, provider and model dropdown selectors, translation options toggles (single-batch, timestamps), real-time logging for extraction/translation progress, download cards for originals/translated files, "Reload subtitle list" reminder after successful translations
- Auto subtitles page: Placeholder with feature preview and links to other tools
- Single "Sub Toolbox" action button in Stremio subtitle list replaces separate "Translate SRT" and "Sync Subtitles" buttons (appears when `subToolboxEnabled === true`, links to `/addon/:config/sub-toolbox/:videoId?filename=...`)

**Security & Cache Safety:**
- All toolbox routes protected with cache prevention headers
- Session token validation before serving toolbox pages
- Config validation on all embedded subtitle API endpoints
- VTT to SRT conversion sandboxed with error handling
- Provider override sanitization and validation
- Advanced settings clamping (temperature 0-2, topP 0-1, etc.)
- Centralized `setNoStore(res)` helper function (sets Cache-Control, Pragma, Expires, Surrogate-Control headers for cache prevention)

**Error Handling Improvements:**
- Enhanced OpenSubtitles Auth rate limit detection (429) with implementation-specific guidance
- Differentiated error messages: Auth with credentials ("rate limiting your account"), Auth without credentials ("basic rate limit, add username/password or switch to V3"), V3 (standard rate limit subtitle)
- Rate limit errors (429) no longer misclassified as authentication failures
- User-facing error subtitles (0?4h) explain quota and suggest remediation
- Logs which subtitle (fileId, language) triggered the rate limit for easier debugging

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed VTT content not being convertible for translation
- Fixed provider override not applying to embedded subtitle workflows
- Fixed cache key collisions between different subtitle types
- Fixed missing cache headers on session management endpoints
- Fixed redirect cache for `/addon/:config/sub-toolbox/:videoId` route

**Performance & Infrastructure:**
- JSON payload limit increased from 1MB to 6MB (`express.json({ limit: '6mb' })`) for embedded subtitle uploads up to ~5MB (browser-extracted SRT content)
- Sync page (`syncPageGenerator.js`) filters out `sub_toolbox` action button from fetchable subtitle list
- OpenSubtitles `implementationType` defaults to 'v3' during config normalization (was implicit before)
- Subtitle handler logs now include cache type counts: `xSync`, `xEmbed`, `learn`, `translations`, `actions`

**Environment Variables:**
- `CACHE_LIMIT_EMBEDDED` - Configurable embedded subtitle cache limit (default 0.5GB, documented in `.env.example`)

**This release addresses multiple security vulnerabilities:**

**CRITICAL Security Fixes:**
- XSS (Cross-Site Scripting) in `src/utils/toolboxPageGenerator.js` and `src/utils/syncPageGenerator.js`: Added `safeJsonSerialize()` using double-encoding to prevent `</script>` breakout, replaced `.innerHTML` with safe DOM methods (prevented session token theft, API key exfiltration, account compromise)
- NoSQL Injection in Redis (`src/storage/RedisStorageAdapter.js`, `src/utils/embeddedCache.js`): Added `_sanitizeKey()` removing wildcards (`*?[]\`), validates length, hashes oversized keys (prevented cache poisoning, data exfiltration via wildcard patterns, key collision attacks)
- Session Token Exposure in Logs (`src/utils/sessionManager.js`, `index.js`): Created `redactToken()` utility showing only first/last 4 chars, updated 12+ log statements (prevented session hijacking if logs compromised)

**HIGH Priority Security Fixes:**
- Path Traversal in `src/storage/FilesystemStorageAdapter.js`: Double URL-decode detection, strengthened path verification with proper boundary checks (prevented arbitrary file read/write outside cache directories)
- API Key Exposure: Created `src/utils/security.js` with `sanitizeError()`, `sanitizeConfig()`, `redactApiKey()` utilities (prevented API keys in error messages and logs)
- Closed caching gaps: Expanded no-store middleware to every user-specific API listed in v1.4.2 (manifests/addon paths were already covered) and disabled ETags even for static assets to stop conditional caching bleed (index.js)
- Blocked host-header poisoning: Added strict host validation and now build addon URLs/manifests with sanitized hosts so malicious Host headers can't poison generated links (index.js)
- Hardened config handling: Validated all `:config` path params (length/characters) before parsing, added 120KB guardrail on session create/update payloads, and kept request bodies under control without changing normal flows (index.js)

**Security Audit Summary:**
- Vulnerabilities fixed by type: XSS (2), NoSQL Injection (1 + defense-in-depth), Information Disclosure (3), Path Traversal (1), Input Validation (4), Security Misconfiguration (6), Caching Gaps (1), Host Header Poisoning (1)

## SubFaber v1.4.2

**Critical Bug Fix - Comprehensive Cache Prevention:**

- **Fixed critical incomplete cache fix**: The past fix for cross-user configuration contamination only added cache prevention headers to `/api/get-session/:token` endpoint.

**Complete fix includes:**
  1. **Early middleware**: Added `/addon` to `noStorePaths` array to catch all addon routes at the earliest middleware layer
  2. **Disabled ETags globally**: Set `app.set('etag', false)` to prevent any conditional caching mechanisms
  3. **Explicit cache headers on all user-specific routes** (defense-in-depth):
     - **Configuration pages**: `/`, `/configure`, `/file-upload`, `/subtitle-sync`
     - **Addon routes**:
       - `/addon/:config` - Base addon path redirect
       - `/addon/:config/manifest.json` - Primary manifest endpoint that Stremio uses
       - `/addon/:config/configure` - Addon configuration redirect
       - `/addon/:config/subtitle/*` - Custom subtitle download routes
       - `/addon/:config/translate/*` - Custom translation routes
       - `/addon/:config/translate-selector/*` - Translation selector routes
       - `/addon/:config/learn/*` - Learn mode dual-language routes
       - `/addon/:config/error-subtitle/*` - Error subtitle routes
       - `/addon/:config/file-translate/*` - File translation routes
       - `/addon/:config/sync-subtitles/*` - Subtitle sync routes
       - `/addon/:config/xsync/*` - Synced subtitle download routes
     - **Session API routes**:
       - `/api/create-session` - Session creation endpoint
       - `/api/update-session/:token` - Session update endpoint
       - `/api/get-session/:token` - Session retrieval (already had headers from v1.4.0)
     - **Translation & File API routes**:
       - `/api/translate-file` - File translation endpoint with user config
       - `/api/save-synced-subtitle` - Synced subtitle storage with user config
     - **Model Discovery & Validation API routes**:
       - `/api/gemini-models` - Gemini model discovery with user credentials
       - `/api/models/:provider` - Generic provider model discovery with user credentials
       - `/api/validate-gemini` - Gemini API key validation
       - `/api/validate-subsource` - SubSource API key validation
       - `/api/validate-subdl` - SubDL API key validation
       - `/api/validate-opensubtitles` - OpenSubtitles credentials validation
     - **Toolbox pages**: `/file-upload`, `/subtitle-sync`, `/sub-toolbox`, `/embedded-subtitles`, `/auto-subtitles`

- This comprehensive fix uses a **defense-in-depth strategy** with cache prevention at three layers (early middleware, route-specific headers, and disabled ETags) to ensure no user-specific content is ever cached by proxies, CDNs, or browsers. This should completely resolve all reported cases of "random language in Make button" issues.

## SubFaber v1.4.1

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Min-size guard now allows internal informational subtitles to surface instead of being replaced by generic corruption errors: hidden informational notes are emitted (as >4h cues) to keep addon-generated subtitles above Stremio's minimum-size heuristics while keeping the note off-screen.
- Provider downloads that return 404 or corrupted ZIPs now surface as user-facing subtitles (SubDL, SubSource, OpenSubtitles, OpenSubtitles V3).
- Added 25 MB ZIP size caps for SubSource, SubDL, OpenSubtitles, and OpenSubtitles V3; oversized packs return a user-facing subtitle instead of being parsed.

## SubFaber v1.4.0

**New Features:**

- AI timestamps mode (toggle in Advanced Settings): trust the active translation provider to return/repair timestamps per batch, stream partial SRTs with AI timecodes where supported (Gemini), and rebuild partials safely while throttling with new `SINGLE_BATCH_*` env controls.
- Single-batch Translation Mode with streaming partials to Stremio, token-aware chunking, and new `SINGLE_BATCH_*` env knobs to throttle streaming rebuild/log cadence.
- Beta Mode added to config page - enabling it creates a "Multiple Providers" option on "AI Translation API Keys" section and shows "Advanced Configs" section for changing Gemini parameters.
- Multi-provider translation pipeline: oOpenAI, Anthropic, XAI/Grok, DeepSeek, DeepL, Mistral, OpenRouter, and Cloudflare Workers AI providers with per-provider keys/model pickers and automatic model discovery with a new parallel translation workflow.
- Secondary provider fallback option added to config page (BETA).
- Main Gemini translation workflow now supports Streaming (much faster partials and batch translations). Also implemented to other providers.

**Translation Engine & Providers:**

- Gemini defaults now use `gemini-flash-latest` with SSE streaming support, real token counting, smarter output token budgets, batch headers, and timestamp-aware prompts; cache keys now include prompt variants and AI-timestamp mode.
- Automatic batch-level fallback to the secondary provider on MAX_TOKENS/PROHIBITED_CONTENT/HTTP errors, preserved translation error types (incl. `MULTI_PROVIDER`), and mismatch correction that keeps AI-returned timecodes when requested.
- Token-aware splitting tightened (soft caps per chunk, recursive halving, single-batch dynamic splits), streaming partial persistence throttled/logged to cut Redis I/O, and subtitle search cache reduced to 5k entries to lower memory use.

**Configuration & UI:**

- Config page rebuilt with a multi-provider card (main/fallback selectors), per-provider advanced parameter editors (temperature/top-P/max tokens/timeouts/retries, Anthropic thinking, DeepL formality/formatting), encrypted storage of provider keys, and manifest/README copy updated to reflect non-Gemini providers.
- File translation UI/API now accept provider-specific prompt/model/parameter overrides plus sanitized advanced settings; bypass cache is auto-forced when using advanced, multi-provider, single-batch, or AI-timestamp modes to keep shared caches clean.
- Validation hardened to require at least one configured AI provider, enforce distinct main vs fallback, clamp provider parameters, normalize toggles, and normalize encrypted provider keys on load/save.

**New Files:**

- `src/services/providers/openaiCompatible.js` - Universal provider for OpenAI, XAI/Grok, DeepSeek, Mistral, OpenRouter, and Cloudflare Workers AI
- `src/services/providers/anthropic.js` - Anthropic/Claude provider with extended thinking support
- `src/services/providers/deepl.js` - DeepL provider with beta languages and formality control
- `src/services/translationProviderFactory.js` - Factory pattern with FallbackTranslationProvider class for automatic provider switching

**New Environment Variables:**

- `SINGLE_BATCH_LOG_ENTRY_INTERVAL` - Debug log checkpoint interval for single-batch streaming
- `SINGLE_BATCH_SRT_REBUILD_STEP_SMALL` - Partial SRT rebuild step when entries = threshold
- `SINGLE_BATCH_SRT_REBUILD_STEP_LARGE` - Partial SRT rebuild step when entries > threshold
- `SINGLE_BATCH_SRT_REBUILD_LARGE_THRESHOLD` - Entry threshold to switch rebuild step sizes

**API Endpoints Added:**

- `/api/models/:provider` - Generic model discovery for all non-Gemini providers (OpenAI, Anthropic, DeepL, XAI, DeepSeek, Mistral, OpenRouter, Cloudflare Workers)

**API Enhancements:**
- `/api/gemini-models` now accepts `configStr` for fetching models using saved session token
- `/api/translate-file` now accepts `overrides` parameter for provider-specific settings (prompt, model, parameters)

**File Translation UI:**

- Provider-specific overrides: prompt, model, parameters
- Advanced settings override panel with input clamping
- Bypass cache auto-forced when using advanced/multi-provider/single-batch/AI-timestamp modes
- Multiple bug fixes

**Other Bug Fixes:**

- **Fixed critical cross-user configuration contamination bug**: Added aggressive cache prevention headers (`Cache-Control`, `Pragma`, `Expires`) to `/api/get-session/:token` endpoint and implemented client-side cache-busting with timestamp query parameters. This bug was causing users to randomly see other users' language settings (e.g., Croatian, Hebrew, Polish) due to HTTP caching by browsers, proxies, or CDNs.
- Translation error classification retains upstream flags (429/503/MAX_TOKENS/PROHIBITED_CONTENT/INVALID_SOURCE) so user messaging and fallback routing stay accurate.
- Various minor bug fixes.

## SubFaber v1.3.6 (unreleased)

**Improvements:**

- 3-click cache resets are now rate limited based on time (defaults: 6/15m for permanent cache, 12/15m for bypass cache) and configurable via `CACHE_RESET_LIMIT_TRANSLATION`, `CACHE_RESET_LIMIT_BYPASS`, and `CACHE_RESET_WINDOW_MINUTES`.
- Config/UI: Source-language selection cap is now configurable via `MAX_SOURCE_LANGUAGES`.
- Config/UI: Added combined target/learn languages cap (default 6) configurable via `MAX_TARGET_LANGUAGES` to prevent oversized selections.
- Just Fetch mode: Added a configurable cap on fetched languages (default 9) via `MAX_NO_TRANSLATION_LANGUAGES`, with UI enforcement and backend validation.
- Config/UI: Updated Gemini model options to use `gemini-flash-latest` and `gemini-flash-lite-latest` for the Flash defaults.
- Translation engine: Each batch prompt now carries an explicit `BATCH X/Y` header so the model knows which chunk it is translating.
- Advanced settings: New  Send timestamps to AI  toggle sends timecodes to Gemini and trusts the model to return corrected timestamps per batch using the default translation prompt.

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- SRT Translation UI: Fixed authentication failure in file upload translation page using session tokens configs
- File Translation API: Added support for advanced settings override, allowing UI customizations to be properly applied during translation

## SubFaber v1.3.5

**Improvements:**

- Initial html/js/css refactoring of the configure.html page
- Config: Coerce OpenSubtitles username/password to strings to prevent `trim()` type errors and manifest crashes when non-string values are saved
- Subtitle episode matching: Accept `SxxxEyy` / `xx xEyy` season-pack naming (e.g., `S01xE01`) across SubSource, SubDL, and OpenSubtitles to avoid missing episodes inside ZIPs

## SubFaber v1.3.4

**Infrastructure & Deployment:**

- Docker Hub Integration: Pre-built multi-platform images now available at [xtremexq/subfaber](https://hub.docker.com/r/xtremexq/subfaber)
- GitHub Actions: Automated Docker image publishing workflow for AMD64 and ARM64 platforms on release
- Redis Configuration: Enhanced with connection timeouts (300s) and TCP keepalive (60s) for improved reliability
- Security: Improved .dockerignore to prevent encryption keys from being copied into Docker images
- Documentation: Complete rewrite of Docker deployment guide with Docker Hub examples and multiple deployment options

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Multiple minor bug fixes

## SubFaber v1.3.3

**New Features:**

- Learn Mode: Adds dual-language subtitles outputs ("Learn [Language]") with configurable order for language learning
- Mobile Mode: Holds Stremio subtitles requests until the translation is finished before returning it

**SubSource:**

- Downloads: CDN-first with endpoint fallback. When available, we now fetch the provider's direct download link first (4s timeout) and fall back to the authenticated `/subtitles/{id}/download` endpoint with retries, then details>CDN as a final fallback. This significantly reduces user-facing timeouts on slow endpoints while preserving existing ZIP/VTT/SRT handling.
- Latency tuning: Reduced primary `/subtitles/{id}/download` retry budget to ~7s and, on the first retryable failure, launch a parallel details>CDN fetch and return the first success. This caps worst-case latency and improves reliability on slow or flaky endpoints.
- MovieId lookup resilience: If `/movies/search` returns empty or times out, derive `movieId` via imdb-based endpoints (`/subtitles?imdb= ` then `/search?imdb= `) as a fallback, reducing transient lookup failures and improving overall subtitle search reliability.
- Download timeouts: Added a user-facing subtitle (0>4h) when the SubSource API times out during download, informing the user and suggesting a retry or choosing a different subtitle (similar to existing PROHIBITED_CONTENT/429/503 messages).
- Timeout detection: Broadened SubSource timeout detection so axios-style rewrites still return the timeout subtitle instead of bubbling an unhandled error.

**OpenSubtitles Auth:**

- Detect season packs during search and extract the requested episode from season-pack ZIPs on download (parity with SubDL/SubSource).
- Add client-side episode filtering to reduce wrong-episode results when API returns broader matches.
- 429 handling: Rate limit responses are no longer misclassified as authentication failures; we now show a clear  rate limit (429)  subtitle and avoid caching invalid-credential blocks for retryable errors.
- Download auth handling: 401/invalid OpenSubtitles login errors now return the auth error subtitle instead of bubbling an unhandled download failure.
- Login: Improved error classification to bubble up 429/503 so callers can present user-friendly wait-and-retry guidance instead of generic auth errors.
- Guardrails: Block saving Auth without username/password and auto-fall back to V3 if Auth is selected without credentials to avoid runtime login errors.
- Daily quota handling: When OpenSubtitles returns 406 for exceeding the 20 downloads/24h limit, the addon now serves a single-cue error subtitle (0>4h) explaining the quota and advising to retry after the next UTC midnight (mirrors existing PROHIBITED_CONTENT/429/503 behavior).

**OpenSubtitles v3:**

- 429/503 handling: V3 download errors now return a single-cue error subtitle (0>4h) with clear wait-and-retry guidance, consistent with other provider and safety messages.
- Filename extraction: add a single retry after 2s when HEAD requests return 429 during filename extraction; per-attempt timeout remains 3s (processed in batches of 10).
- Format awareness and file-upload translation: infer actual format for OpenSubtitles V3 results from filename/URL (no longer hardcoded SRT); convert uploaded VTT/ASS/SSA to SRT before translation; and always download translated uploads as .srt.

**Other Improvements:**

- Anime season-pack episode detection: match "- 01" and "01en/01eng" filenames inside ZIPs across SubSource, SubDL, and OpenSubtitles.
- Docker: Make Redis AOF fsync settings explicit in `docker-compose.yaml` (`--appendfsync everysec`, `--no-appendfsync-on-rewrite no`) to improve durability and avoid increased risk during AOF rewrites.
- Configuration: The per-language subtitles cap is now configurable via environment variable `MAX_SUBTITLES_PER_LANGUAGE` (default 12, max 50). This replaces the previously hardcoded limit and helps tune UI performance on large result sets.
- Configuration UI: Mask API key/password fields without using `<input type="password">` and disable autocomplete to stop browsers from prompting to save credentials.
- Multiple changes to config page

**Other Bug Fixes:**

- Gemini safety handling: Fixed case where Gemini returned `promptFeedback.blockReason` with no candidates. These are now classified as `PROHIBITED_CONTENT`, enabling the correct error subtitle and retry behavior instead of a generic "No response candidates" error.
- Various minor bug fixes

## SubFaber v1.3.2

**Improvements:**

- Version-aware config migration on app update: resets model and advanced settings to defaults while preserving API keys, provider toggles, source/target languages, and Other Settings. Ensures new/removed config fields are immediately reflected after version change.
- Subtitles ranking improvements for all sources
- Many config page improvements

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed SubSource API key validation timing out: endpoint now reuses `SubSourceService` client (proper headers, pooled agents, DNS cache) and performs a single lightweight validation request with clearer error messages

## SubFaber v1.3.1

**Improvements:**

- Multiple changes and improvements to the config page.
- Season and episodes pack ZIP extraction: Prefer .srt over .ass/.ssa when both exist (SubSource & SubDL) to avoid unnecessary conversion and pick native SRT first

## SubFaber v1.3.0

**New Features:**

- Added Gemini 2.5 Pro to translation model dropdown with optimized defaults
- Optional batch context feature: Include original surrounding entries and previous translations when processing batches for improved translation coherence across batch boundaries (disabled by default, can be enabled in Advanced Settings with configurable context size 1-10)
- MicroDVD .sub format support: All subtitle providers now support MicroDVD .sub files with automatic conversion
- Season pack subtitle support: SubSource and SubDL now automatically extract individual episodes from season pack ZIP archives
  - Season packs included in search results as fallback options (ranked last with -5000 penalty)
  - Automatic episode extraction on download (only requested episode extracted from ZIP)
  - Support for both .srt and alternate formats (.vtt, .ass, .ssa, .sub) in season packs
  - Episode info encoded in fileId: `*_seasonpack_s<season>e<episode>`
- Anime season pack support: Enhanced detection and extraction for anime where season numbers are often omitted
  - Detects anime-specific patterns: "complete", "batch", "full series", episode ranges "01-12", "1~12"
  - Episode extraction using anime-friendly patterns: "01", "ep01", "[01]"
  - Avoids false matches with resolutions (1080p) and years (2023)

**Improvements:**

- Changed default translation model from Flash-Lite to Flash on configuration page
- Updated config page beta warning: Changed from "Flash" to "2.5 Pro" to reflect current beta status
- Model-specific default configurations: individual default settings for each model on the configuration page for different translation workflows
- Model-specific thinking budget and temperature defaults
- Dynamic batch sizing: Changed from static to model-based function
- Translation engine now retries batch 1 time on MAX_TOKENS errors before failing to avoid discarding the whole translation
- Enhanced debug logging: Comprehensive Gemini API configuration display showing all parameters (model, temperature, topK, topP, thinkingBudget, maxOutputTokens, timeout, maxRetries)
- Improved Kitsu API reliability: Added retry logic (2 retries at 2s and 6s delays) for all Kitsu and Cinemeta API calls to handle temporary server errors (500) and network issues
- Session statistics now async to support storage-based counting

**Security & Reliability:**

- Session creation rate limiting: Added per-IP rate limiting (10 sessions/hour) to prevent session flooding attacks and monopolization of the global session pool
- Storage session limits: Implemented hard cap of 60,000 sessions in persistent storage (Redis/filesystem) with automatic purge of oldest-accessed sessions to prevent unbounded growth
- Memory session cap reduction: Reduced in-memory session limit from 50,000 to 30,000 for better memory management while maintaining production scale
- Session monitoring & alerting: Added comprehensive monitoring with alerts for storage utilization (warning at >80%, critical at =90%), abnormal session growth (>20%/hour), and eviction spikes (>3x average)
- Automatic storage cleanup: Hourly cleanup process that purges 100 oldest-accessed sessions when storage utilization reaches 90%

**Environment Variables:**

- `SESSION_MAX_SESSIONS`: Updated default from 50,000 to 30,000 (in-memory limit)
- `SESSION_STORAGE_MAX_SESSIONS`: New variable, default 60,000 (storage limit)
- `SESSION_STORAGE_MAX_AGE`: New variable, default 90 days (storage retention period)

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed .ass to .vtt conversion producing empty files (~23 bytes): Now validates converted VTT contains timing cues and falls back to manual ASS parser if library conversion produces invalid output
- Updated subsrt-ts from 2.0.1 to 2.1.2 for improved conversion reliability
- Removed unused advanced configs from install page

## SubFaber v1.2.6

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Translation flow now validates source subtitle size before returning loading message to prevent users from waiting indefinitely for corrupted files
- Fixed purge trigger failing to detect cached translations in bypass cache mode: `hasCachedTranslation` now correctly calls `readFromBypassStorage` instead of non-existent `readFromBypassCache`

## SubFaber v1.2.5

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed Spanish (Latin America) language code collision: Changed 'spn' mapping from 'sx' to 'ea' to resolve conflict with Santali language and ensure proper display in Stremio language lists
- Fixed "just fetch subtitles (no translation)" mode returning zero results: Subtitle handler now properly uses `noTranslationLanguages` from config instead of empty `sourceLanguages`/`targetLanguages` arrays

## SubFaber v1.2.4

**New Features:**
- Anime content support: Added AniDB and Kitsu ID mapping services to resolve anime IDs to IMDB for subtitle searching
- Manifest now accepts anime content type and additional ID prefixes (anidb, kitsu, mal, anilist, tmdb)
- Subtitle ID parser enhanced to handle anime-specific ID formats with platform detection
- All subtitle services updated to support anime-episode content type (OpenSubtitles, OpenSubtitles V3, SubDL, SubSource)
- OpenSubtitles auth hint subtitles: When login fails, appends a helpful SRT entry per source language and exposes `error-subtitle/opensubtitles-auth.srt` to guide fixing credentials

**UI Improvements:**
- Configuration page now features three-state theme toggle: Light, Dark and True Dark with cycling icons

**Performance Improvements:**
- Parallelized provider searches with deduplication and safer backoff/retry in SubSource for more resilient fetching

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed SafetyBlock error: `inFlightTranslations` now properly exported and imported for 3-click cache reset safety checks
- Subtitle services now gracefully skip search when IMDB ID unavailable (prevents errors with unmapped anime content)
- Fixed anime episode subtitle search: All providers (SubDL, SubSource, OpenSubtitles, OpenSubtitles V3) now default to season 1 for anime episodes without explicit season numbers
- Improved error handling: API error responses now logged safely with proper try-catch to prevent obscure error messages
- Robust subtitle downloads: BOM-aware decoding and ZIP extraction across OpenSubtitles and SubDL with fallback conversion of `.ass/.ssa` to `.vtt` while preserving native `.vtt`
- Anime episode handling refinements: Default season to 1 when missing and improved episode-only filename matching and wrong-episode filtering across providers
- Safer API error logging: Guarded parsing/logging of response payloads with essential fields to prevent logging failures
- SubDL and SubSource API keys now properly redacted in debug logs to prevent credential exposure in debug logs

## SubFaber v1.2.3

**New Features:**
- Native VTT subtitle support: Original VTT files now served directly to Stremio with proper `text/vtt` headers and `.vtt` file extension
- Fixed VTT content type detection: Server now properly detects VTT content and serves with correct MIME type

**UI Improvements:**
- Improved loading subtitle messages
- Simplified partial translation messages

## SubFaber v1.2.2

**Performance Improvements:**
- OpenSubtitles V3 filename extraction now batched (10 concurrent requests per batch) to reduce rate limiting errors
- Reduced max subtitles per language from 16 to 12 for improved UI performance
- Enhanced HTTP client configuration with compression and optimized headers across all services

**New Features:**
- DNS caching: Integrated cacheable-lookup for faster DNS resolution across all subtitle services
- Composite quality scoring: Weighted ranking algorithm (downloads 40%, rating 40%, upload date 20%) for better subtitle prioritization
- SubDL release matching: Enhanced ranking by checking all compatible release names from API for improved filename matching
- SubSource episode filtering, metadata enhancements, Bayesian rating algorithm: Confidence-weighted ratings.
- Subtitle format conversion: SubDL and SubSource now support .vtt, .ass, .ssa formats with automatic conversion to .srt
- OpenSubtitles language support: Added mappings for Asturian, Manipuri, Syriac, Tetum, Santali, Extremaduran, Toki Pona, and common regional variants (pt-PT, Spanish Latin America)

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed sutitle sources from returning subtitles from all episodes in a season instead of only the requested episode
- Fixed session lookup after server restart: `getSession()` and `updateSession()` now automatically fall back to Redis/storage when sessions are not in memory cache
- Fixed Redis pub/sub self-invalidation: instances now ignore their own invalidation events to prevent sessions from expiring immediately after updates

## SubFaber v1.2.0, 1.2.1

**New Features:**
- Per-token session persistence: Sessions saved individually and immediately for safe multi-instance deployments
- Cross-instance token resolution: Automatic fallback to shared storage when token not found in memory
- Token format validation: Invalid token formats detected and filtered during loading
- Startup readiness: Server waits for session manager initialization before accepting requests
- Sliding inactivity TTL: Sessions expire only after 90 days without access
- Redis lazy-load mode: Optional session preloading (disable with `SESSION_PRELOAD=false`)
- Strict referrer policy: Prevents leaking config tokens in Referer headers
- Enhanced session diagnostics: Detailed logging for session creation, loading, and failure modes
- Memory cleanup: Automatic hourly cleanup of sessions not accessed in 30 days
- Consecutive save failure tracking: Critical alerts after 5 consecutive failures

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed Redis session double-prefixing causing migrated sessions to be invisible
- Fixed server accepting requests before sessions loaded (race condition during startup)
- Fixed multi-instance race where single sessions blob could overwrite other instances' sessions
- Fixed session expiration using lastAccessedAt instead of createdAt
- Fixed potential memory leak with LRU cache and sliding TTL
- Fixed invalid tokens in storage breaking session loading
- Fixed client not validating token format before storage
- Fixed concurrent StorageFactory initializations causing race conditions
- Fixed config page blank fields when opened from Stremio gear
- Fixed silent failures in session fallback loading

**Performance Improvements:**
- Redis mode skips marking sessions dirty on read and disables periodic auto-save timer
- Enhanced shutdown handling: Retry logic (3 attempts) with 10-second timeout for session saves


## SubFaber v1.1.7

**New Features:**
- Refined error messages: Improved user-facing error descriptions for safety filter blocks, rate limits, authentication failures, and source file issues

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Expanded error type mapping: Enhanced error handler to classify all error types (403, 429, 503, MAX_TOKENS, PROHIBITED_CONTENT, RECITATION, SAFETY, INVALID_SOURCE)
- Fixed 3-click cache reset safety: Now prevents cache deletion when user is at the concurrent translation limit, avoiding abuse and data loss

## SubFaber v1.1.6

**New Features:**
- **Multi-Model Support**: Added Gemini model selection dropdown on config page with two options:
  - Gemini 2.5 Flash - Better quality, slower
  - Gemini 2.5 Flash-Lite - Well tested, faster and cheaper alternative (recommended if Flash has issues)
- Advanced Settings can still override the selected model for per-translation customization

## SubFaber v1.1.5

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed PROHIBITED_CONTENT error detection: Now properly identifies all safety filter errors (PROHIBITED_CONTENT, RECITATION, SAFETY) and displays appropriate user message instead of generic "please retry" text
- Improved HTTP error detection: Added direct HTTP status code checking (403, 503, 429) for better error classification and messaging
- Enhanced error messages: Users now see specific error descriptions for 503 (service overloaded), 429 (rate limit), and 403 (authentication) errors instead of generic fallbacks

**Translation Engine Improvements:**
- Better error caching: Translation errors are now properly cached for 15 minutes, allowing users to understand what went wrong and retry appropriately

## SubFaber v1.1.4

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed Gemini API key validation: Removed duplicate model fetching messages that appeared after clicking "Test" button
- Fixed Gemini API key input: Green border now only appears when API key is successfully validated by backend, not just when field is not empty
- Moved model fetching status messages to Advanced Settings section only (no longer shows in main config area)

## SubFaber v1.1.3

**New Features:**
- **Gemini v1beta endpoint rollback**: Fixing previous change that introduced problems.
- **API Key Validation**: Added "Test" buttons to validate API keys for SubSource, SubDL, OpenSubtitles, and Gemini directly from the config page
- **Dark Mode**: All addon pages now support automatic dark/light themes based on system preference with manual toggle buttons

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed config page: Gemini API key validation now properly displays notification alerts when field is empty
- Fixed config page: "Just-fetch subtitles" mode now clears validation errors for translation-only fields (Gemini API key, source/target languages)
- Fixed config page: Switching between translation and no-translation modes now clears language selections from the previous mode to prevent unwanted languages from being saved
- Various minor  fixes.

## SubFaber v1.1.2

**New Features:**
- **Intelligent Subtitle Ranking**: Advanced filename matching algorithm prioritizes exact release group matches (RARBG, YTS, etc.) and rip type compatibility (WEB-DL, BluRay) for optimal sync probability
  - Matches resolution, codec, audio, HDR, streaming platform (Netflix, Amazon), and edition markers (Extended, Director's Cut) to find best-synced subtitles
- Added Advanced Settings (EXPERIMENTAL) section to configuration page for fine-tuning AI behavior
- Secret unlock: Click the heart (??) in the footer to reveal Advanced Settings

**Performance Improvements:**
- Automatic cache purging when user changes configuration (different config hash = different cache key)
- Configurable environment variables: `SUBTITLE_SEARCH_CACHE_MAX`, `SUBTITLE_SEARCH_CACHE_TTL_MS`

**File Translation:**
- **Parallel Translation for File Upload**: Large SRT files (>15K tokens) are now automatically split into chunks and translated concurrently
  - Parallel API calls, context preservation, environment variables configuration, automatic retry.
- **File Translation Advanced Settings**: Added experimental advanced settings section to file translation page for temporary per-translation overrides of model, prompt, and AI parameters (thinking budget, temperature, top-P, top-K, max tokens, timeout, retries)

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- **User-Isolated Subtitle Search Cache**: Fixed a problem of cache sharing between users with different configurations (API keys, providers, languages)
- **RTL Translations**: Added RTL embedding markers for translated subtitles so punctuation renders correctly for Hebrew/Arabic outputs
- Various major and minor bug fixes.

## SubFaber v1.1.1

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed Gemini model defaults: Old session tokens with deprecated models (gemini-flash-latest, gemini-2.0-flash-exp) now automatically use current stable model
- Fixed compression middleware crashes on some environments
- Fixed encryption key regeneration on server restart (was causing session loss)
- Fixed session token error messages displaying incorrectly in Stremio

**Configuration:**
- Added environment variable support for AI translation settings (temperature, top-K, top-P, thinking budget, output tokens, timeout, retries)
- Model defaults consolidated to single source of truth (easier to maintain, eliminates redundancy)
- Deprecated model override system with easy re-enable flag for future user selection

## SubFaber v1.1.0

**Translation Engine - Complete Rewrite:**
- Completely rewrote subtitle translation workflow with structure-first approach to eliminate sync problems
- NEW: Translation engine now preserves original SRT timing (timings never sent to AI, can't be modified)
- Hardcoded gemini-2.5-flash-lite-preview-09-2025 for consistency across all translations
- Model selection UI will return in future versions with workflow optimization for different models

**New Features and Updates:**
- Added OpenSubtitles V3 implementation as an alternative to the default authenticated API
  - Users can now choose between "Auth" (requires OpenSubtitles account) or "V3" (no authentication, uses Stremio's official OpenSubtitles V3 addon)
- Translation Cache Overwrite reduced from 5 clicks in 10 seconds to 3 clicks in 5 seconds (to avoid Stremio rate-limiting)

**Infrastructure:**
- Redis support: Full Redis integration for translation cache, session storage, and subtitle cache with configurable TTLs and automatic key expiration (enables distributed HA deployments)
- Encryption support: AES-256-GCM encryption for user configurations and sensitive API keys with per-user key derivation and secure session token generation
- Docker deployment support with docker-compose configurations for both standalone and Redis-backed deployments
- Filesystem storage adapter still available for local deployment and fallback

**Performance & Logging:**
- Parallel translation chunk processing: Process multiple Gemini chunks simultaneously (EXPERIMENTAL - DISABLED BY DEFAULT)
- Redis Sentinel support (OPTIONAL - disabled by default)
- High-performance logging overhaul: Lazy evaluation with callbacks for all 520+ log statements eliminates 40-70% CPU overhead from string interpolation on filtered logs
- Increased entry cache: 10,000 ? 100,000 entries (5x capacity, improves cache hit rate from ~60% to ~75-85%)
- Optimized partial cache flushing: Flush interval increased from 15s ? 30s (50% less I/O overhead)
- Enhanced response compression: Maximum compression (level 9) for SRT files: 10-15x bandwidth reduction (500KB ? 35KB typical)
- Async file logging with buffering replaces synchronous writes, eliminating event loop blocking (1-5ms per log) that caused 100-300ms p99 latency spikes under load
- Log sampling support for extreme load scenarios (LOG_SAMPLE_RATE, LOG_SAMPLE_DEBUG_ONLY) allows reducing log volume while preserving critical errors

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed bypass cache user isolation: Each user now gets their own user-scoped bypass cache entries (identified by config hash), preventing users from accessing each other's cached translations when using "Bypass Database Cache" mode
- Fixed 3-click cache reset to properly handle bypass vs permanent cache
- Config hash generation now handles edge cases gracefully with identifiable fallback values instead of silent failures
- **Various major and minor bug fixes**

## SubFaber v1.0.3

**UI Redesign:**

**Code Refactoring:**
- Renamed bypass cache directory from `translations_temp` to `translations_bypass` for clarity
- Renamed `tempCache` configuration object to `bypassCacheConfig` (backward compatible with old `tempCache` name)
- Updated all cache-related function names: `readFromTemp` ? `readFromBypassCache`, `saveToTemp` ? `saveToBypassCache`, `verifyTempCacheIntegrity` ? `verifyBypassCacheIntegrity`

**UI & Configuration:**
- Added password visibility toggle (eye icon) to OpenSubtitles password field
- Completely redesigned file translation page with UI matching the configuration page style
- Added support for multiple subtitle formats: SRT, VTT, ASS, SSA (previously only SRT was supported)
- Enhanced file upload interface with drag-and-drop support and animations

**Performance:**
- Subtitle now applies rate limiting per-language after ranking all sources: fetches from all 3 subtitle sources, ranks by quality/filename match, then limits to 12 subtitles per language (ensures best matches appear first)

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed validation error notifications: errors now display when saving without required fields (Gemini API key, enabled subtitle sources missing API keys)
- Fixed "Cannot GET /addon/..." error when clicking the config/settings button in Stremio after addon installation
- Configuration page code cleanup: removed unused files and duplicate code, simplified cache/bypass toggle logic
- Various small bug fixes.

## SubFaber v1.0.2

**UI & Configuration:**
- Quick Start guide now appears only on first run, hidden after setup
- API keys section defaults unchecked (enable only what you need)
- Loading message updated to show 0?4h range explaining progressive subtitle loading during translation
- Gemini prompts now use human-readable regional language names instead of codes (e.g., "English")
- Auto-creates `data/` directory on startup (no manual setup needed)
- Fixed language mappings for OpenSubtitles API: Brazilian Portuguese (pt-br), Simplified Chinese (zh-cn), Traditional Chinese (zh-tw), Montenegrin, and Chinese bilingual support
- Portuguese (Brazil) variants (ptbr/pt-br/pob) now consolidated into single selector option with normalized storage as `pob`
- Added OPENSUBTITLES_API_KEY environment variable support
- Subtitle filename priority match algorithm
- Various bug fixes and improvements

**Performance & Stability:**
- Fixed unbounded session cache by adding `maxSessions` limit (50k default, configurable via `SESSION_MAX_SESSIONS`)
- Switched user translation counts to LRU cache (max 50k tracked users, auto-expires after 24h)
- Automatic cleanup of stale session and translation-tracking data
- Cache reset safety: 3-click cache reset now blocked while translation is in progress (prevents interruption)
- Graceful shutdown: Server properly exits, clears timers, and saves sessions before closing
- Duplicate translation prevention: In-flight request deduplication allows simultaneous identical requests to share one translation

## SubFaber v1.0.1

**Features:**
- Progressive subtitle updates during translation: partial SRT saved after each chunk and served while translation is in progress
- Optional token-level streaming for Gemini (enable via `advancedSettings.enableStreaming`)
- Version badge added to configuration and translation selector pages
- `/api/session-stats` endpoint now includes version info

**Bug Fixes:**

- **Config reset scope fix:** Fixed config reset throwing ReferenceError by keeping the fresh token in scope for the reload step.
- **Locale key flash fix:** Prevented raw i18n keys from appearing briefly before localized text loads on config pages.
- Fixed SRT integrity during partial loading: entries reindexed and tail message positioned after last translated timestamp
- Fixed addon URL generation for private networks (192.168.x.x, 10.x.x.x, 172.16-31.x.x ranges now recognized as local, preventing forced HTTPS)
