# RELEASE PIPELINE REFERENCE

Secondary reference for the SubFaber Core Protocol (`.roo/rules/00-subfaber-core-protocol.md`).
This document carries the detailed release, commit-class, risk-matrix, and web-tooling procedures
so that the core protocol stays compact. **No gate is weakened here.** The core protocol's
phase list and status definitions are authoritative; this file is the expanded procedure.

---

## 1. Commit classes

### Class 1 — Release Commit

Code, prompt, application configuration, or governance changes that the Owner directs to release as
a new version. Must pass through Phase E and SemVer + CHANGELOG exactly once.

### Class 2 — Operational / Governance Update

Owner-directed updates to the ledger or purely operational documents without an application release:

- exempt from SemVer, a new CHANGELOG version, cache-busters, and Playwright;
- require only relevant validation/Prettier, explicit staging, staged-diff review, commit/push, and
  synchronization verification;
- must use the workflow validation and pre-push command in §2 when changing a workflow;
- must not be used to conceal runtime or test changes.

### Class 3 — Working Checkpoint

Only upon the Owner's explicit instruction, according to the scope and verification the Owner
specifies. It is not a release and cannot be considered `VERIFIED_LOCAL` / `RELEASED_CI_GREEN`
without the relevant gates.

## 2. Phase E — Single-Commit Release Pipeline

1. **Impact & Contract Audit:** verify acceptance, payload serialization, rehydration/DOM races, and
   server schema only according to scope; record valid `N/A` entries.
2. **SemVer:** bump `package.json` and synchronize `package-lock.json`.
3. **CHANGELOG:** add a new version entry with scope and evidence, in professional English (see the
   core protocol language lock).
4. **Cache-buster:** verify `__APP_VERSION_QUERY__` and `?_cb=` if assets/version paths are
   involved; otherwise record `NO-OP`.
5. **Quality gates:** Prettier + ESLint + full `npm test` and relevant CI gates; all must pass.
   For any change under `.github/workflows/`, regardless of commit class, run `actionlint` from the
   repository root before committing. Use the SHA-256-verified v1.7.12 binary for your platform from
   the [actionlint release](https://github.com/rhysd/actionlint/releases/tag/v1.7.12). A missing
   validator or nonzero exit blocks the push; generic YAML parsing does not replace this check.
6. **Code-topology scan:** `NO-OP` — the Graphify skill was removed by Owner mandate on
   2026-11-10, so no code-graph runtime or `graphify-out/` remains in this project.
7. **Pre-release ledger:** update `docs/SESSION_LEDGER.md` ONCE before the release commit with
   Parent HEAD SHA, `VERIFIED_LOCAL` status, Owner decision, files, local tests, and
   `Release Commit SHA + CI Run ID: confirmed in the final report after push/CI`.
8. **Explicit staging & release:** use an explicit file list — `git add -A` is FORBIDDEN. Review the
   staged diff/status and create ONE release commit. For pushes that change workflows, use
   `git diff --quiet refs/heads/main -- .github/workflows/ && actionlint && git push origin main`
   from the repository root. The first check requires the tracked workflow files to match the local
   `main` ref being pushed; the second validates the workflow definitions. Otherwise, push to
   `origin/main` as usual. Verify the remote points to the intended commit.
9. **CI:** find the CI run with `gh run list --workflow ci.yml --commit <full-sha>`, then watch it
   with `gh run watch <run-id> --exit-status`. Confirm the run's `headSha` matches the release commit
   and that the Node 22 and Node 24 test logs each show zero failures and zero skips with live Redis.
   A missing run, a run for another SHA, or missing test evidence does not satisfy this gate.
10. **Final report:** report the Release Commit SHA, CI Run ID, and `RELEASED_CI_GREEN` directly to
    the Owner. Do not create a second commit merely to write the SHA/CI into the ledger.

If CI fails, the release remains `RELEASED_CI_PENDING`; fix the cause through the hotfix
mandate/procedure, not a cosmetic ledger commit.

## 3. Risk-based verification matrix

| Change type                  | Minimum gates                                                                                | Conditional gates                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| CSS/visual only              | Relevant syntax/lint; local Playwright; screenshot; visual critique; responsive/interactions | Accessibility, theme toggle, console/network, reload                          |
| Provider/model/validation UI | Real-user flow; negative path; serialization/rehydration; targeted tests                     | Real key per key contract; backend contract tests; full browser matrix        |
| Backend without UI           | Call-chain/consumer audit; targeted tests; full suite before release                         | Playwright only if an API consumer/UI is involved; live integration on change |
| Docs/agent governance only   | Content/structure validation; relevant Prettier; diff audit                                  | PyYAML for `.roomodes`; tests only if runner/CI/release contract changes      |
| Security/data migration      | Adversarial tests; backward compatibility; rollback/recovery; full suite                     | Live integration, backup/restore, browser per attack surface                  |

For every UI/CSS change: open the page through Playwright, take a screenshot, assess visual
balance/contrast/whitespace/interactions, and fix issues before `VERIFIED_LOCAL`. Firecrawl is only
for exploring large new component designs; implementation remains Vanilla JS/Native CSS.

### 3.1 Live-look rule for UI reports and UI work (Owner mandate 2026-11-29)

An Owner report about the website or UI is looked at through MCP Playwright **before any code is
read for a cause or edited**. Reading code to form the cause, then fixing, is forbidden: the cause
of a UI defect is stated only after it has been observed on the rendered page. Proven procedure:

1. A Playwright error `net::ERR_CONNECTION_REFUSED` means the server is not running; it does not
   mean Playwright is broken. Check the port with `netstat -ano | findstr /C:":7001"` first.
2. Start a verification server that cannot poll Telegram (the token is blanked on the command
   line, and `dotenv` never overrides a variable that is already set):

   `set PORT=7141&& set TELEGRAM_BOT_TOKEN=&& set TELEGRAM_CHAT_ID=&& set NODE_ENV=test&& node index.js`

   Port `7141` keeps it apart from port `7001`, which is reserved for the template cache. Note its
   PID from `netstat`, and stop that one PID when done. This server still performs outbound
   keep-alive pings to subtitle providers; it is isolated from Telegram, not from the network.
3. `browser_navigate` to `http://localhost:7141/configure`, then take a screenshot. A guide modal
   ("How SubFaber works in Stremio") covers the page on first load. Dismiss it with the button named
   `Got it!`; the `Close section` buttons collapse page sections and are a different control.
   Judge the page only after the modal is gone.
4. Record only console entries of level `error` as defects. Chrome `[VERBOSE]` DOM advisories are
   not errors.
5. Keep the before and after screenshots as the evidence, and name them in the ledger entry.

`N/A` is valid for this rule only when no browser surface is involved. When Playwright MCP cannot be
restarted, the work stops at `IMPLEMENTED_UNVERIFIED` and the Owner is told; a text or code probe is
not a substitute and must not be reported as visual verification.

## 4. Test coverage invariants

- `npm test` must discover and run **100% of `*.test.js` files** under `src/` and `public/`; no
  manual registration or orphaned tests are allowed.
- The runner must fail closed if discovery is empty/fails and return the Node test runner's actual
  exit status.
- Release requires **0 FAIL** and at most **1 SKIP** for a valid live Redis integration.
  Investigate any other SKIP as a blocker.
- Do not delete, move out of the suite, or weaken assertions without equivalent coverage evidence
  and justification in the ledger.
- Test counts are recorded as information, not a blindly monotonic target. Splitting/merging tests
  is allowed if behaviour and coverage are preserved or increased.
- During debugging, use `node --test --test-force-exit <target-file>`; the full `npm test` is
  mandatory for release. `--test-force-exit` is not optional: loading `src/handlers/subtitles.js`
  (the `require` chain, not any test hook) instantiates module-level `setInterval` timers in
  `src/utils/sessionManager.js` that keep the event loop alive forever. Without the flag the
  process never exits and becomes an orphaned "zombie" — the origin of the 17 orphaned processes
  cleaned up on 2026-11-27. Always wrap ad-hoc runs in a tool timeout as a second net.

### 4.1 Local pre-commit setup

From a trusted clone, run `sh .githooks/pre-commit.sh --install` in Git Bash (Windows) or a POSIX
shell. This opts in to the tracked checks without setting `core.hooksPath`. The installer refuses
an existing pre-commit hook or a configured `core.hooksPath`; owners of an existing hook can
explicitly integrate the tracked launcher or change only their floor command to use `--staged`.

Prepare a valid local Relay State v2 file and the usual test dependencies before committing. The
launcher runs the relay check, the floor check against the index, the staged UI evidence check,
and the full suite, in that order. Set `REDIS_INTEGRATION_PORT=6379` for live-Redis verification.
`node scripts/floor-guard.js` remains a working-tree preview; CI keeps its committed-range check.
Waivers are documented in `CONSTRAINTS.md`; any new or edited waiver still needs Owner review.

## 5. Web MCP policy (Firecrawl primary, Crawl4AI fallback)

- **Firecrawl is primary** for search, scrape, map, and developer search. **Crawl4AI is fallback
  only** when Firecrawl is unavailable, out of quota/credit, fails, times out, is rate-limited, or
  produces demonstrably insufficient output for the requested URL. Do not use Crawl4AI in parallel
  or as a second source for identical content without an explicit cross-source verification need.
- Do not call Firecrawl merely to prove credit remains after the Owner reports the quota exhausted.
  Use Crawl4AI until the Owner-stated renewal date, then return to Firecrawl as primary.
- **Operational supply status belongs in `docs/SESSION_LEDGER.md`, not the core protocol.** Record
  Owner-reported quota exhaustion, renewal estimates, and verified provider failures with their
  observation date in the ledger; do not treat them as permanent facts or guarantees. Never store
  API keys in either document.
- Select the cheapest sufficient tool: search to discover sources, scrape for known URLs, map only
  when target URLs are unknown, developer search only for code/documentation evidence. Use Crawl4AI
  `search`, `scrape`, `extract`, or `batch` for equivalent needs; batch only when multiple URLs are
  genuinely required.
- Gather target URLs first and avoid pagination, `maxAge: 0`, browser rendering, premium proxies,
  extract/batch, and large crawls unless ordinary/lightweight cache evidence is insufficient. Do not
  repeat the same fetch without a new reason; reuse results already available in the session.
  `answer`, usage/billing, topup, monitor, and background-job tools are prohibited for routine
  retrieval.
- Before fallback, confirm genuine Firecrawl failure (quota/auth/service/timeout or empty output),
  not merely results that do not support a hypothesis. Crawl4AI remains subject to source, date, and
  critical-fact cross-checking; do not blend facts from two providers as though they were one
  response.
- If both providers are exhausted/failing, stop credit-wasting retries. State the blocker with
  concise evidence; use repository documents, Context7, `gh`, official sources, or request Owner
  direction without presenting web claims as verified.
- Playwright remains for application UI verification and browser interactions, not routine
  web-scraping replacement. Context7 remains the preferred source for supported library/API
  documentation.
- Project MCP configuration must expose only necessary tools and preserve `timeout: 300` for each
  server unless the Owner directs otherwise. Re-count the enabled tools on every `.roo/mcp.json`
  edit and record the number here: 29 enabled as of 2026-11-27 (Firecrawl 6, Playwright 17,
  Context7 2, Crawl4AI 4 — `extract` and `batch` stay allowed but are used only when several URLs
  are genuinely required). A tool must not appear in both `alwaysAllow` and `disabledTools`.

## 6. Terminal & process hygiene

- Do not create throwaway scripts for tasks that existing tools/CLI can perform. Diagnostic
  artifacts must be deleted before commit.
- Triage before any kill and act on the identified PID only; name-addressed kills are forbidden
  because they take the MCP servers down (core protocol §11.5). Port-bound service: use the bound
  port. Standalone script/test: target only the PID running that file.
- Limit to 1–2 background tasks, use timeouts, and avoid large PTY output; temporary logs must be
  deleted.
- If the template cache is stale, restart only the server on port 7001; do not disturb other Node
  runtimes.
