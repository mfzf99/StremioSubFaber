# Claude Code SOP — 5-Phase Execution Loop

Owner-approved 2026-12-04 (option B). This file is the execution loop every task runs through;
`.roo/rules/00-subfaber-core-protocol.md` (the SSOT) stays the authority on contracts, verification
detail, and release. Where this file and the SSOT disagree on when to pause, this file wins.

## 1. Phase 1 — Explore & Plan (Strict Read-Only)

A task that will touch a file starts in the `PLANNING` state. In `PLANNING` the only tools permitted
are read-only ones: `list_files`, `search_files`, `read_file`, and `git status` / `git diff` /
`git log`. Write tools (`write_to_file`, `apply_diff`, mutating commands) open at Phase 3. The one
exception is `.tmp/RELAY_STATE.md`, which is rewritten at every phase boundary as the SSOT requires.

Read before planning: the top block of `docs/SESSION_LEDGER.md`, `git status`, and the code and
consumers the task touches (SSOT §11.3 locate-before-read applies). For a UI report, the live
Playwright look belongs here, before code is read for a cause (SSOT §4).

**Completion criterion — the plan names all four, or names why one is `N/A`:**

1. Backend: files, functions, contracts and consumers that change.
2. Frontend: `public/` or `*PageGenerator.js` surfaces, both theme token systems, rehydration.
3. Test strategy: new or changed `*.test.js`, and for a defect the red reproduction (SSOT §4.1).
4. Verification: the exact Phase 4 commands for each changed file.

## 2. Phase 2 — Approval Gate

Present the plan and stop. Implementation waits for the Owner's explicit approval. A plan changed
after approval in a way that adds a file or weakens a gate returns to Phase 2.

**Small task (pre-approved by the mandate itself).** All three must hold, and the agent says so in
one line ("small task per SOP §2: …") with a one-paragraph plan before editing:

- the Owner's message names the task precisely: one defect or one change, with an instruction to act;
- it is satisfied within one file plus its own test file;
- it is not on the `[FAST]` exclusion list below.

`[FAST]` at the start of the Owner's message substitutes for approval the same way, whatever the
task size. The list is checked before the tag is honoured:

- destructive or irreversible actions, `git reset` / `checkout` / `clean`, `git push --force`;
- security boundaries, secrets handling, `.env`, credential-bearing configuration;
- any release (SSOT Phase E), `git push`, a new dependency;
- weakening or skipping a test, assertion, gate, or hook, or editing `CONSTRAINTS.md`.

## 3. Phase 3 — Surgical Implementation

Edit only the files the approved plan names. The conventions are the project's, as found in the
working tree:

- CommonJS `require` / `module.exports`; Vanilla JS and Native CSS only (SSOT §10).
- Prettier: 4-space indent, single quotes, no trailing comma, `printWidth` 120 (`.prettierrc`).
- Tests: `node:test`, named `<subject>-regression.test.js`, placed beside the code they cover.
- Errors: `try/catch` with a classified, surfaced error; an empty `catch` only with `// intentional:`
  on its own line (`CONSTRAINTS.md` floor).
- Configuration: `process.env` with a defaulted parse, never a bare constant per call site.
- Edits: `apply_diff` with anchors from a read in this session; preserve comments and formatting.

## 4. Phase 4 — Mandatory Terminal Verification

Run after every code change, before the change is called done. Each command must exit 0.

| Change | Command |
| --- | --- |
| A `.js` file | `node --test --test-force-exit <its test file>` and `npx eslint <the file>` |
| Any tracked file | `npx prettier --check <the file>` and `node scripts/floor-guard.js` |
| A file under `public/` | plus a fresh screenshot under `.playwright-mcp/` (`node scripts/ui-evidence-gate.js --staged` at commit) |
| Before any commit | full `npm test` → `0 FAIL`, at most one valid live-Redis SKIP |
| A `.roomodes` edit | plus the PyYAML check in SSOT §12 and `node scripts/relay-state-gate.js` |

A skipped command is reported as skipped, with the reason. It is never reported as passed.

## 5. Phase 5 — Autonomous Self-Healing

When a Phase 4 command exits non-zero:

1. Read the error output; name the cause, not the symptom.
2. Fix the cause inside the approved scope.
3. Re-run the same command.

The loop ends on exit 0. It is capped at **5 attempts**; an attempt counts only when the hypothesis
changed. A re-run with no new hypothesis does not count and is not allowed (SSOT §11.1).

A fix that would leave the approved scope stops the loop: return to Phase 2.

**Still failing after 5 attempts — report and stop:** keep the edits uncommitted, then give the Owner
the number of attempts, the current error verbatim (secrets redacted), the hypotheses ruled out, and
two or three options with the trade-off of each. Wait for a decision.
