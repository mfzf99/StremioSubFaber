/**
 * ui-evidence-gate-regression.test.js — pins scripts/ui-evidence-gate.js against a
 * throwaway git repo, the same way floor-guard-regression.test.js pins the floor guard.
 *
 * Owner mandate 2026-11-29: a commit that touches public/ must carry a screenshot
 * (.png under .playwright-mcp/) taken after the last public/ edit.
 *
 * Contract pinned (exit codes, identical to floor-guard.js):
 *   0 — pass: no public/ change, or a fresh screenshot exists
 *   1 — rule violated: public/ changed and no fresh screenshot
 *   2 — the gate could not run: bad arguments or a failing git — never silent
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const GATE = path.join(__dirname, '..', '..', 'scripts', 'ui-evidence-gate.js');
const GIT = ['-c', 'user.name=probe', '-c', 'user.email=probe@localhost', '-c', 'commit.gpgsign=false'];

const write = (root, rel, text) => {
    const target = path.join(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
};
const git = (root, args) =>
    execFileSync('git', [...GIT, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const gate = (root, args) => spawnSync(process.execPath, [GATE, ...args], { cwd: root, encoding: 'utf8' });

/** A tiny PNG header is enough: the gate only looks at the name and the mtime. */
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function makeRepo(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'subfaber-ui-evidence-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    git(root, ['init', '-q']);
    write(root, 'public/js/app.js', '// base\n');
    write(root, 'src/ok.js', "'use strict';\n");
    git(root, ['add', 'public/js/app.js', 'src/ok.js']);
    git(root, ['commit', '-q', '-m', 'base']);
    return root;
}

/** Force a deterministic ordering: edit, then optionally a shot, with mtimes set explicitly. */
function setMtime(root, rel, iso) {
    const abs = path.join(root, rel);
    const d = new Date(iso);
    fs.utimesSync(abs, d, d);
}

const T0 = '2026-11-29T10:00:00Z';
const T1 = '2026-11-29T10:00:10Z';

test('UE-1: no public/ change → clean, exit 0 (no ritual for backend-only commits)', (t) => {
    const root = makeRepo(t);
    write(root, 'src/ok.js', "'use strict';\n// backend only\n");
    git(root, ['add', 'src/ok.js']);
    const out = gate(root, ['--staged']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /clean — no public\/ file changed/);
});

test('UE-2: public/ changed and NO screenshot directory → exit 1, names the rule', (t) => {
    const root = makeRepo(t);
    write(root, 'public/js/app.js', '// edited\n');
    git(root, ['add', 'public/js/app.js']);
    const out = gate(root, ['--staged']);
    assert.equal(out.status, 1, out.stderr);
    assert.match(out.stderr, /holds no screenshot/);
    assert.match(out.stderr, /MCP Playwright/);
});

test('UE-3: public/ changed, screenshot OLDER than the edit → exit 1 (stale screenshot rejected)', (t) => {
    const root = makeRepo(t);
    write(root, '.playwright-mcp/old.png', PNG_BYTES);
    setMtime(root, '.playwright-mcp/old.png', T0);
    write(root, 'public/js/app.js', '// edited later\n');
    git(root, ['add', 'public/js/app.js']);
    setMtime(root, 'public/js/app.js', T1);
    const out = gate(root, ['--staged']);
    assert.equal(out.status, 1, out.stderr);
    assert.match(out.stderr, /OLDER than the last public\/ edit/);
});

test('UE-4: public/ changed, screenshot NEWER than the edit → clean, exit 0', (t) => {
    const root = makeRepo(t);
    write(root, 'public/js/app.js', '// edited first\n');
    git(root, ['add', 'public/js/app.js']);
    setMtime(root, 'public/js/app.js', T0);
    write(root, '.playwright-mcp/after.png', PNG_BYTES);
    setMtime(root, '.playwright-mcp/after.png', T1);
    const out = gate(root, ['--staged']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /1 public\/ file\(s\) changed, newest of 1 screenshot\(s\) is fresh/);
});

test('UE-5: a non-png file in .playwright-mcp/ does not count as evidence', (t) => {
    const root = makeRepo(t);
    write(root, 'public/js/app.js', '// edited\n');
    git(root, ['add', 'public/js/app.js']);
    setMtime(root, 'public/js/app.js', T0);
    write(root, '.playwright-mcp/page.yml', 'snapshot text\n');
    setMtime(root, '.playwright-mcp/page.yml', T1);
    const out = gate(root, ['--staged']);
    assert.equal(out.status, 1, out.stderr);
    assert.match(out.stderr, /holds no screenshot/);
});

test('UE-6: no argument, or --committed without a range → exit 2 (never silent)', (t) => {
    const root = makeRepo(t);
    const noArg = gate(root, []);
    assert.equal(noArg.status, 2, noArg.stderr);
    assert.match(noArg.stderr, /cannot run: expected --staged or --committed/);
    const noRange = gate(root, ['--committed']);
    assert.equal(noRange.status, 2, noRange.stderr);
    assert.match(noRange.stderr, /cannot run: --committed needs a git range/);
});

test('UE-7: --committed reviews a real range; a bad range → exit 2, never "clean"', (t) => {
    const root = makeRepo(t);
    write(root, 'src/ok.js', "'use strict';\n// backend only\n");
    git(root, ['add', 'src/ok.js']);
    git(root, ['commit', '-q', '-m', 'backend change']);
    const ok = gate(root, ['--committed', 'HEAD~1..HEAD']);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /clean — no public\/ file changed/);
    const bad = gate(root, ['--committed', 'not-a-valid-range']);
    assert.equal(bad.status, 2, bad.stderr);
    assert.match(bad.stderr, /cannot run: git diff failed/);
});
