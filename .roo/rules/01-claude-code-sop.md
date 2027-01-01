# SubFaber execution procedure

Keep the original mandate and acceptance criteria in force. Apply the guarantees in `00-subfaber-core-protocol.md` (SSOT). Use the simplest proven method. Finish when the requested outcome is verified.

## 1. Phase 1 — investigate and plan (A and B)

Start in `PLANNING`. Read the mandate, the top entry of `docs/SESSION_LEDGER.md` and any relay. For a read-only request, investigate and answer without opening an edit phase.

Apply SSOT §§3–4 using `list_files`, `search_files`, `read_file`, read-only Git inspection (`status`, `diff`, `log`) and required nonmutating observations. Only the relay may be written during planning. For UI, observe the rendered page before diagnosing. If observation requires a server start or a new fixture, plan that prerequisite first and apply §2 before acting.

**Resume after reset, handoff or condensation.** Reconcile the mandate, relay, latest relevant ledger entry and Git state. The relay grants no authority. Reconstruct missing or stale facts. Re-read current lines and consumers before editing, even when read earlier. Refresh changed anchors and preserve intervening edits. If ownership or authority remains unclear, hold that action. Resume from the last verified result. Never infer approval from a missing record.

For edits, cover four points in the plan. Give a reason for each `N/A`.

1. Backend paths, functions, contracts and consumers.
2. Frontend paths, generated pages, both themes and rehydration.
3. Test files and the failing reproduction for each defect.
4. Exact checks per changed file and evidence of success.

## 2. Phase 2 — approval

Require an explicit Owner decision for material ambiguity, sensitive disclosure, expanded scope or reduced protection. Neither shortcut below covers:

- Destructive or irreversible actions, Git reset, checkout, clean or force push.
- Security or data boundaries, secrets, `.env` or credential-bearing settings.
- Releases, `git push`, new dependencies or changes to `CONSTRAINTS.md`.
- Weakening or skipping any test, assertion, gate or hook.

For other work, either condition permits execution after a one-paragraph plan.

- **Small task.** The Owner explicitly requests one precise fix or change within one file and optionally its own test file. State `small task per SOP §2` and the reason in one line.
- **Fast path.** The mandate starts with `[FAST]`. File count is unrestricted.

Otherwise present the plan and wait for approval. Honor approval already given for that plan. Return for approval before adding a file to an approved plan, expanding scope or reducing a check. Tool access never extends authority.

## 3. Phase 3 — implement (C)

Write only within approved paths, including logs, temporary files, redirects and generated artifacts. Git ignore rules grant no permission. Prefer bounded output in memory. If an extra file is essential, apply §2 first. Read `CONSTRAINTS.md` before coding. Complete deferred observations and meet SSOT §4.1 before production edits. Repeat the failing check after each fix.

- Use `apply_diff` with current anchors (SSOT §11.3) and valid `:start_line:`. Group independent edits per file. Reserve `write_to_file` for new files or justified complete rewrites subject to SSOT §12.
- Use CommonJS (`require` and `module.exports`). Parse `process.env` settings with defaults. Follow `.prettierrc` with four spaces, single quotes, no trailing commas and width 120.
- Classify and surface caught errors. An empty `catch` requires a same-line `// intentional:` reason. Place `node:test` regressions beside the subject as `<subject>-regression.test.js`.

## 4. Phase 4 — verification and acceptance (D)

After each change apply SSOT §6 with bounded runtime. A pass requires exit zero and evidence that the check examined the intended target. Verify inclusion when filters or ignores apply. Report failures, skips and unavailable checks with reasons. Keep unmet requirements open.

- Tracked changes — `npx prettier --check <file>` and `node scripts/floor-guard.js`. For `.roomodes` use `npx prettier --check --parser yaml .roomodes`. If Prettier ignores a required file, check its exact bytes via stdin with the correct parser and project configuration.
- JavaScript — `node --test --test-force-exit <test-file>` and `npx eslint <file>`.
- UI — SSOT §§4–5. For `public/` changes save fresh PNGs in `.playwright-mcp/` and run `node scripts/ui-evidence-gate.js --staged` at commit.
- Mode — parse the working file with PyYAML. Verify exactly one `customModes` entry, `slug=fullstack`, `name=SubFaber Principal Engineer`, `source=project`, ordered `groups=[read,edit,command,mcp]` and nonempty strings for `roleDefinition`, `whenToUse`, `description` and `customInstructions`. Check the diff and run `node scripts/relay-state-gate.js`.
- Before every commit — full `npm test` under SSOT §7. Check relay content separately from schema validation.

Perform the separate review in SSOT §5. Enter Phase E (SSOT §8) only with authorization. Before `attempt_completion` confirm the requested outcome, status (SSOT §2), changed paths, verification evidence, residual risks and justified exclusions.

## 5. Phase 5 — bounded recovery

**Tool error.** On denial, timeout, empty result or unexpected diff, stop dependent work. Check what actually ran. Test suspect filters or pipes on a tiny input before repeating expensive work. Reuse captured output. For authorized Windows redirects use forward slashes and inspect the unfiltered log tail. Allow one informed retry with a changed query, path, range or method. Never bypass a guard or repeat an uncertain write.

**Failed check.** Diagnose the cause. Make up to five in-scope repair attempts, each testing a distinct hypothesis. Rerun the failed command and affected checks until they pass or the limit applies. A tool retry neither counts as a repair nor resets the limit. Stop earlier if scope runs out or no new hypothesis remains.

If unresolved, leave edits uncommitted. Report attempts, the exact error with secrets redacted, explanations ruled out and two or three viable options with trade-offs where available. Await the Owner's decision.
