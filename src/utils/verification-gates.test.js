'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const RUNNER = path.join(PROJECT_ROOT, 'scripts', 'run-tracked-tests.js');
const SKIP_POLICY = path.join(PROJECT_ROOT, 'scripts', 'skip-policy.js');
const GOVERNANCE = path.join(PROJECT_ROOT, 'scripts', 'check-governance.js');
const HOOK = path.join(PROJECT_ROOT, '.githooks', 'pre-commit.sh');
const { skipPolicyReporter, isLiveRedisSkip, isSkipped } = require(SKIP_POLICY);

// Disposable fixtures live under the ignored .tmp directory; nothing here touches the real index.
const FIXTURE_ROOT = path.join(PROJECT_ROOT, '.tmp', 'h35c-fixtures');

const GATE_SCRIPTS = [
    'relay-state-gate.js',
    'floor-guard.js',
    'check-governance.js',
    'ui-evidence-gate.js',
    'run-tracked-tests.js',
    'skip-policy.js'
];

const RELAY_LINES = [
    '# RELAY_STATE v2',
    'Mandate: disposable hook fixture',
    'Current Phase: fixture',
    'Active Invariants: none',
    'Uncommitted Diffs: none',
    'Test Baseline: none',
    'Evidence: none',
    'Open Hypotheses: none',
    'Next Immediate Step: none',
    'Recovery: none',
    ''
];

const GOOD_TEST = "'use strict';\nconst test = require('node:test');\ntest('passes', () => {});\n";

function fixtureDir(name) {
    fs.mkdirSync(FIXTURE_ROOT, { recursive: true });
    return fs.mkdtempSync(path.join(FIXTURE_ROOT, name + '-'));
}

function writeFixtureTest(dir, body) {
    const file = path.join(dir, 'fixture.test.js');
    const header = "'use strict';\nconst test = require('node:test');\n";
    fs.writeFileSync(file, header + body + '\n');
    return file;
}

// The child must not inherit this process's test context, or the runner treats it as a subtest.
function childEnv(extra) {
    const env = Object.assign(gitEnv(), { NODE_ENV: 'test' });
    delete env.NODE_TEST_CONTEXT;
    delete env.REDIS_INTEGRATION_PORT;
    return Object.assign(env, extra || {});
}

// Git for Windows ships sh.exe next to its exec path; it is often absent from PATH.
function findSh() {
    const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
    // mingw64/libexec/git-core -> Git root -> bin/sh.exe (and usr/bin on other layouts).
    const candidates = [
        path.join(execPath, '..', '..', '..', 'bin', 'sh.exe'),
        path.join(execPath, '..', '..', '..', 'usr', 'bin', 'sh.exe'),
        path.join(execPath, '..', '..', 'bin', 'sh.exe'),
        'sh'
    ];
    for (const candidate of candidates) {
        const found = spawnSync(candidate, ['-c', 'exit 0'], { encoding: 'utf8' });
        if (found.status === 0) return candidate;
    }
    return null;
}

// Every inherited project Git variable is dropped so a fixture uses its own repository.
function gitEnv() {
    const env = Object.assign({}, process.env);
    for (const key of Object.keys(env)) {
        if (key.indexOf('GIT_') === 0) delete env[key];
    }
    return env;
}

function runNodeTest(testFile, env) {
    return spawnSync(
        process.execPath,
        [
            '--test',
            '--test-force-exit',
            '--test-reporter=spec',
            '--test-reporter-destination=stdout',
            '--test-reporter=' + require('url').pathToFileURL(SKIP_POLICY).href,
            '--test-reporter-destination=stderr',
            testFile
        ],
        { cwd: PROJECT_ROOT, encoding: 'utf8', env: childEnv(env), timeout: 60000 }
    );
}

function runGovernance(dir, args) {
    return spawnSync(process.execPath, [GOVERNANCE].concat(args), {
        cwd: dir,
        encoding: 'utf8',
        env: childEnv(),
        timeout: 60000
    });
}

test('skip policy recognises only the exact live Redis path and identity pairs', () => {
    assert.equal(isSkipped({ data: { skip: true } }), true);
    assert.equal(isSkipped({ data: { skip: '' } }), true);
    assert.equal(isSkipped({ data: { skip: 'reason' } }), true);
    assert.equal(isSkipped({ data: { skip: undefined } }), false);
    assert.equal(isSkipped({ data: { skip: false } }), false);

    const purge = 'src/storage/redis-live-purge-integration.test.js';
    const quota = 'src/storage/redis-command-timeout-regression.test.js';
    const quotaLive = 'atomic quota scripts stay exact under concurrent writes on real Redis';
    assert.equal(isLiveRedisSkip({ rel: purge, name: 'LIVE-A1 x' }), true);
    assert.equal(isLiveRedisSkip({ rel: quota, name: quotaLive }), true);
    // Filename alone, a wrong path, or a different test in the same file is never enough.
    assert.equal(isLiveRedisSkip({ rel: purge, name: 'LIVE-Z9 x' }), false);
    assert.equal(isLiveRedisSkip({ rel: purge, name: 'LIVE-A99 x' }), false);
    assert.equal(isLiveRedisSkip({ rel: quota, name: 'LIVE-A1' }), false);
    assert.equal(isLiveRedisSkip({ rel: purge, name: 'unrelated test' }), false);
    assert.equal(isLiveRedisSkip({ rel: 'other/' + path.basename(purge), name: 'LIVE-A1 x' }), false);
    assert.equal(isLiveRedisSkip({ rel: quota, name: 'LIVE-A1 x' }), false);
    assert.equal(isLiveRedisSkip({ rel: quota, name: 'unrelated test' }), false);
});

// The identity check uses project-relative paths, so the real test files are never rewritten.
// The reporter is driven with synthetic events carrying the exact live file paths instead.
// Drives the reporter in-process, so the port variable is controlled explicitly for each case
// (a full-suite run may carry the live Redis port) and restored afterwards.
async function collectReporter(events, port) {
    const out = [];
    const written = [];
    const previousPort = process.env.REDIS_INTEGRATION_PORT;
    if (port === undefined) delete process.env.REDIS_INTEGRATION_PORT;
    else process.env.REDIS_INTEGRATION_PORT = port;
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = function (chunk) {
        written.push(String(chunk));
        return true;
    };
    const previousExit = process.exitCode;
    try {
        const source = (async function* gen() {
            yield* events;
        })();
        for await (const item of skipPolicyReporter(source)) {
            out.push(item);
        }
    } finally {
        process.stderr.write = origWrite;
        process.exitCode = previousExit;
        if (previousPort === undefined) delete process.env.REDIS_INTEGRATION_PORT;
        else process.env.REDIS_INTEGRATION_PORT = previousPort;
    }
    return { out: out, written: written };
}

const liveFile = path.join(PROJECT_ROOT, 'src/storage/redis-live-purge-integration.test.js');
const quotaFile = path.join(PROJECT_ROOT, 'src/storage/redis-command-timeout-regression.test.js');

function passEvent(file, name, skip) {
    return {
        type: 'test:pass',
        data: { file: file, name: name, skip: skip, nesting: 0, testNumber: 1, details: { duration_ms: 1 } }
    };
}

test('reporter: one identified live Redis skip without the port is allowed and explained', async () => {
    const result = await collectReporter([passEvent(liveFile, 'LIVE-A1 x', true)]);
    assert.equal(result.out.length, 1);
    assert.match(
        result.written.join(''),
        /allowed live Redis skip \(justification required\): src\/storage\/redis-live-purge-integration\.test\.js :: LIVE-A1 x/
    );
});

test('reporter: a second live Redis skip in one run is rejected', async () => {
    const result = await collectReporter([
        passEvent(liveFile, 'LIVE-A1 x', true),
        passEvent(quotaFile, 'atomic quota scripts stay exact under concurrent writes on real Redis', true)
    ]);
    assert.equal(result.out.length, 2);
    assert.match(result.written.join(''), /disallowed skip \(second live Redis skip in one run\)/);
});

test('reporter: any skip is disallowed when the port is set', async () => {
    const result = await collectReporter([passEvent(liveFile, 'LIVE-A1 x', true)], '6399');
    assert.equal(result.out.length, 1);
    assert.match(result.written.join(''), /disallowed skip \(REDIS_INTEGRATION_PORT is set, so no skip is allowed\)/);
});

test('reporter: a skip is a skip whether it is true, an empty string or a reason', async () => {
    const result = await collectReporter([
        passEvent(liveFile, 'LIVE-A1 x', ''),
        passEvent(liveFile, 'LIVE-A2 y', 'reason'),
        passEvent(liveFile, 'LIVE-A3 z', false)
    ]);
    assert.equal((result.written.join('').match(/skip-policy:/g) || []).length, 2);
});

test('runner controls: pass, ordinary failure and an unexpected skip without the port', () => {
    const passing = writeFixtureTest(fixtureDir('pass'), "test('passes', () => {});");
    const ordinary = writeFixtureTest(fixtureDir('fail'), "test('fails', () => { throw new Error('x'); });");
    const skipped = writeFixtureTest(fixtureDir('skip'), "test('skipped', { skip: true }, () => {});");

    const a = runNodeTest(passing);
    assert.equal(a.status, 0, a.stderr);
    assert.equal(a.stderr.includes('skip-policy:'), false);

    const b = runNodeTest(ordinary);
    assert.equal(b.status, 1, b.stderr);
    assert.equal(b.stderr.includes('skip-policy:'), false);

    const c = runNodeTest(skipped);
    assert.equal(c.status, 1, c.stderr);
    assert.match(c.stderr, /skip-policy: disallowed skip \(not a recognised live Redis test\)/);
});

test('runner controls: an unexpected skip fails with the port set, and no Redis is contacted', () => {
    const dir = fixtureDir('port');
    const skipped = writeFixtureTest(dir, "test('skipped', { skip: true }, () => {});");
    const r = runNodeTest(skipped, { REDIS_INTEGRATION_PORT: '1' });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /skip-policy: disallowed skip \(REDIS_INTEGRATION_PORT is set, so no skip is allowed\)/);
});

test('runner controls: a fake summary printed by test code cannot cancel a skip event', () => {
    const dir = fixtureDir('fake');
    const fake = writeFixtureTest(
        dir,
        "test('skipped', { skip: true }, () => {});\nconsole.log('# tests 1\\n# pass 1\\n# fail 0\\n# skipped 0');"
    );
    const r = runNodeTest(fake);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /disallowed skip/);
});

test('tracked runner: distinguish an unset port from an empty port and reject a purge ID in the quota file', () => {
    const dir = fixtureDir('redis-policy');
    const storage = path.join(dir, 'src', 'storage');
    fs.mkdirSync(storage, { recursive: true });
    fs.mkdirSync(path.join(dir, 'public'));
    fs.mkdirSync(path.join(dir, 'scripts'));
    const runner = path.join(dir, 'scripts', 'run-tracked-tests.js');
    fs.copyFileSync(RUNNER, runner);
    fs.copyFileSync(SKIP_POLICY, path.join(dir, 'scripts', 'skip-policy.js'));
    const run = (env) =>
        spawnSync(process.execPath, [runner], {
            cwd: dir,
            encoding: 'utf8',
            env: childEnv(env),
            timeout: 60000
        });
    const file = path.join(storage, path.basename(liveFile));
    fs.writeFileSync(file, "require('node:test')('LIVE-A1', { skip: true }, () => {});\n");
    const unset = run();
    assert.equal(unset.status, 0, unset.stderr);
    assert.match(unset.stderr, /allowed live Redis skip/);
    const empty = run({ REDIS_INTEGRATION_PORT: '' });
    assert.equal(empty.status, 1, empty.stderr);
    assert.match(empty.stderr, /disallowed skip .*REDIS_INTEGRATION_PORT is set/);
    fs.renameSync(file, path.join(storage, path.basename(quotaFile)));
    const mismatch = run();
    assert.equal(mismatch.status, 1, mismatch.stderr);
    assert.match(mismatch.stderr, /disallowed skip .*not a recognised live Redis test/);
});

test('tracked runner rejects empty discovery and keeps a nonzero status', () => {
    const dir = fixtureDir('empty');
    // The real runner scans src/ and public/, so an empty tree is a disposable copy of it.
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'public'));
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.copyFileSync(RUNNER, path.join(dir, 'scripts', 'run-tracked-tests.js'));
    fs.copyFileSync(SKIP_POLICY, path.join(dir, 'scripts', 'skip-policy.js'));
    const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'run-tracked-tests.js')], {
        cwd: dir,
        encoding: 'utf8',
        env: childEnv(),
        timeout: 60000
    });
    assert.equal(r.status, 1, r.stderr + r.stdout);
    assert.match(r.stderr + r.stdout, /No \*\.test\.js files found/);
});

// A disposable repository with the three governance files already formatted by the installed
// Prettier with the project configuration, its own index and no inherited Git variables.
async function gitFixture() {
    const dir = fixtureDir('git');
    const run = function () {
        return execFileSync('git', Array.prototype.slice.call(arguments), {
            cwd: dir,
            encoding: 'utf8',
            stdio: 'pipe',
            env: gitEnv()
        });
    };
    run('init', '-q');
    run('config', 'user.email', 'fixture@example.invalid');
    run('config', 'user.name', 'fixture');
    const prettierrc = fs.readFileSync(path.join(PROJECT_ROOT, '.prettierrc'), 'utf8');
    fs.writeFileSync(path.join(dir, '.prettierrc'), prettierrc);
    const prettier = require('prettier');
    const config = JSON.parse(prettierrc);
    const files = [
        ['.roo/rules/00-subfaber-core-protocol.md', '# Core\n\n- one\n- two\n', 'markdown'],
        ['.roo/rules/01-claude-code-sop.md', '# SOP\n\nText.\n', 'markdown'],
        ['.roomodes', 'customModes:\n  - slug: x\n', 'yaml']
    ];
    for (const entry of files) {
        const target = path.join(dir, entry[0]);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, await prettier.format(entry[1], { ...config, parser: entry[2] }));
    }
    return { dir: dir, run: run };
}

test('governance check: valid working copy passes, missing input fails', async () => {
    const fx = await gitFixture();
    const ok = runGovernance(fx.dir, []);
    assert.equal(ok.status, 0, ok.stderr);
    fs.rmSync(path.join(fx.dir, '.roomodes'));
    const r = runGovernance(fx.dir, []);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\.roomodes: missing input/);
});

test('governance check: a malformed ignored rule file and CRLF fail on the working copy', async () => {
    const fx = await gitFixture();
    const file = path.join(fx.dir, '.roo/rules/01-claude-code-sop.md');
    fs.writeFileSync(file, '# SOP\n\nText.\n\n\n\n');
    const a = runGovernance(fx.dir, []);
    assert.equal(a.status, 1);
    assert.match(a.stderr, /01-claude-code-sop\.md: not formatted with Prettier/);

    fs.writeFileSync(file, '# SOP\r\n\r\nText.\r\n');
    const b = runGovernance(fx.dir, []);
    assert.equal(b.status, 1);
    assert.match(b.stderr, /01-claude-code-sop\.md: CRLF line endings/);
});

test('governance check: a good working copy hiding a bad staged copy is caught by --staged', async () => {
    const fx = await gitFixture();
    fx.run('add', '.');
    const file = path.join(fx.dir, '.roo/rules/00-subfaber-core-protocol.md');
    fs.writeFileSync(file, '# Core\n\n-   one\n');
    fx.run('add', '.roo/rules/00-subfaber-core-protocol.md');
    fs.writeFileSync(file, '# Core\n\n- one\n- two\n');

    const working = runGovernance(fx.dir, []);
    assert.equal(working.status, 0, working.stderr);
    const staged = runGovernance(fx.dir, ['--staged']);
    assert.equal(staged.status, 1, staged.stderr);
    assert.match(staged.stderr, /00-subfaber-core-protocol\.md: not formatted with Prettier/);
});

test('governance check: rejects any other argument and a bad config', async () => {
    const fx = await gitFixture();
    assert.equal(runGovernance(fx.dir, ['--bogus']).status, 2);
    assert.equal(runGovernance(fx.dir, ['--staged', '--staged']).status, 2);

    fs.writeFileSync(path.join(fx.dir, '.prettierrc'), '{ not json');
    const r = runGovernance(fx.dir, []);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\.prettierrc bad config/);
});

// The hook fixture extends the governance fixture with copies of the real gate scripts, the
// tracked hook, one passing test, a minimal CONSTRAINTS.md and a valid relay.
async function hookFixture() {
    const fx = await gitFixture();
    fs.mkdirSync(path.join(fx.dir, 'scripts'), { recursive: true });
    for (const name of GATE_SCRIPTS) {
        fs.copyFileSync(path.join(PROJECT_ROOT, 'scripts', name), path.join(fx.dir, 'scripts', name));
    }
    fs.mkdirSync(path.join(fx.dir, '.githooks'));
    fs.copyFileSync(HOOK, path.join(fx.dir, '.githooks', 'pre-commit.sh'));
    fs.mkdirSync(path.join(fx.dir, 'src'));
    fs.mkdirSync(path.join(fx.dir, 'public'));
    fs.mkdirSync(path.join(fx.dir, '.tmp'));
    fs.writeFileSync(path.join(fx.dir, '.tmp', 'RELAY_STATE.md'), RELAY_LINES.join('\n'));
    fs.writeFileSync(path.join(fx.dir, 'CONSTRAINTS.md'), '# Constraints\n');
    const testFile = path.join(fx.dir, 'src', 'sample.test.js');
    fs.writeFileSync(testFile, GOOD_TEST);
    fx.run('add', '.');
    fx.run('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'fixture base');
    const sh = findSh();
    const runHook = function () {
        if (!sh) throw new Error('sh.exe not found: Git for Windows is required to exercise the hook');
        return spawnSync(sh, [path.join('.githooks', 'pre-commit.sh')], {
            cwd: fx.dir,
            encoding: 'utf8',
            // Git variables and the inherited test context are dropped after the merge, so
            // the fixture's own suite runs as a top-level run, not as a skipped recursive run.
            env: (function () {
                const env = Object.assign({}, gitEnv(), { PATH: process.env.PATH, NODE_ENV: 'test' });
                delete env.NODE_TEST_CONTEXT;
                delete env.REDIS_INTEGRATION_PORT;
                return env;
            })(),
            timeout: 120000
        });
    };
    return { dir: fx.dir, run: fx.run, testFile: testFile, runHook: runHook };
}

test('tracked hook: a clean fixture passes every gate in order', async () => {
    const fx = await hookFixture();
    const r = fx.runHook();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const text = r.stdout + r.stderr;
    assert.match(text, /\[relay-gate\] PASS/);
    assert.match(text, /floor-guard: clean/);
    assert.match(text, /check-governance: clean \(index\)/);
    assert.equal(r.stderr.includes('skip-policy:'), false);
    assert.match(text, /ℹ pass 1/);
    assert.doesNotMatch(text, /recursively/);
    assert.ok(text.indexOf('floor-guard: clean') < text.indexOf('check-governance: clean'));
});

test('tracked hook: a staged forbidden test change hidden by a clean working file stops the commit', async () => {
    const fx = await hookFixture();
    // Built by concatenation so this file never carries the literal suppression directive.
    const directive = ['//', 'eslint-' + 'disable-next-line', 'no-undef'].join(' ');
    const forbidden = GOOD_TEST.replace("test('passes', () => {});", directive + "\ntest('passes', () => {});");
    fs.writeFileSync(fx.testFile, forbidden);
    fx.run('add', 'src/sample.test.js');
    fs.writeFileSync(fx.testFile, GOOD_TEST);

    const r = fx.runHook();
    assert.notEqual(r.status, 0, r.stdout + r.stderr);
    const text = r.stdout + r.stderr;
    assert.match(text, /\[relay-gate\] PASS/);
    assert.match(text, /\[silenced-checker\] src\/sample\.test\.js:3/);
    // The hook stops on the first failing gate, so the later gates never report.
    assert.doesNotMatch(text, /check-governance: clean/);
    assert.doesNotMatch(text, /All gates passed/);
});

test('local launcher delegates to the tracked hook: a real commit in the fixture is blocked', async () => {
    const fx = await hookFixture();
    // Install the tracked delegate in the fixture, including on a fresh checkout with no local hook.
    const sh = findSh();
    if (!sh) throw new Error('A POSIX shell is required to exercise the hook installer');
    const env = childEnv();
    if (path.isAbsolute(sh)) env.PATH = path.dirname(sh) + path.delimiter + process.env.PATH;
    const installed = execFileSync(sh, ['.githooks/pre-commit.sh', '--install'], {
        cwd: fx.dir,
        encoding: 'utf8',
        env
    });
    assert.match(installed, /Installed the repo-local launcher/);
    const before = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fx.dir, encoding: 'utf8', env }).trim();
    const forbidden = GOOD_TEST.replace(
        "test('passes', () => {});",
        ['//', 'eslint-' + 'disable-next-line', 'no-undef'].join(' ') + "\ntest('passes', () => {});"
    );
    fs.writeFileSync(fx.testFile, forbidden);
    execFileSync('git', ['add', 'src/sample.test.js'], { cwd: fx.dir, env, stdio: 'pipe' });
    fs.writeFileSync(fx.testFile, GOOD_TEST);

    // Git runs the hook itself, so this proves the launcher resolves and delegates for real.
    const r = spawnSync('git', ['commit', '-q', '-m', 'blocked by gates'], {
        cwd: fx.dir,
        encoding: 'utf8',
        env,
        timeout: 120000
    });
    const after = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fx.dir, encoding: 'utf8', env }).trim();
    assert.notEqual(r.status, 0, r.stdout + r.stderr);
    assert.equal(after, before);
    const text = r.stdout + r.stderr;
    assert.match(text, /\[relay-gate\] PASS/);
    assert.match(text, /\[silenced-checker\] src\/sample\.test\.js:3/);
});
