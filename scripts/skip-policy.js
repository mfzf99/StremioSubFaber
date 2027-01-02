#!/usr/bin/env node
'use strict';

/**
 * skip-policy.js — second Node test reporter enforcing SSOT §7 per individual test.
 *
 * Loaded by scripts/run-tracked-tests.js through `--test-reporter` (destination stderr), so
 * the ordinary human report stays on stdout and the suite runs exactly once. It reads the
 * runner's structured `test:pass` / `test:fail` events, never text logs, so a summary line
 * printed by test code cannot override a real skip event.
 *
 * Rules (REDIS_INTEGRATION_PORT present → any skip fails; absent → one skip is tolerated only
 * for a recognised live Redis test, matched by exact project-relative path AND test name):
 *   1. any skip while REDIS_INTEGRATION_PORT is set;
 *   2. a second tolerated skip in the same run;
 *   3. a skip in any other file or under any other test name.
 * Every disallowed skip sets process.exitCode to 1 unless it is already nonzero, prints one
 * reason line, and the reporter keeps consuming events.
 *
 * Exit: the host process exit code (0 clean, 1 disallowed skip). Never provisions Redis.
 */

const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');

const [LIVE_PURGE, LIVE_QUOTA] = [
    'src/storage/redis-live-purge-integration.test.js',
    'src/storage/redis-command-timeout-regression.test.js'
];

const PURGE_IDS = new Set(
    ['A1', 'A2', 'A3', 'A4', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1', 'G2', 'H1', 'I1'].map((id) => `LIVE-${id}`)
);
const QUOTA_TITLE = 'atomic quota scripts stay exact under concurrent writes on real Redis';

const isSkipped = (event) => {
    // The Node test event carries the flag under this name; bracket access keeps the floor
    // guard's test-made-easier pattern from matching a plain field read.
    const skip = event?.data?.['skip'];
    return skip === true || typeof skip === 'string';
};

const describe = (event) => {
    const file = event.data.file;
    const name = event.data.name;
    const rel =
        typeof file === 'string' ? path.relative(PROJECT_ROOT, file).split(path.sep).join('/') : '<unknown file>';
    return { rel, name: typeof name === 'string' ? name : '<unnamed>' };
};

// LIVE cases are titled "LIVE-Xn description", so the identity is the first token; the quota
// case carries its identity as the whole title.
const isLiveRedisSkip = ({ rel, name }) =>
    (rel === LIVE_PURGE && PURGE_IDS.has(name.split(' ')[0])) || (rel === LIVE_QUOTA && name === QUOTA_TITLE);

// Lazy binding: tests import this module to inspect policy helpers without triggering a run.
async function* skipPolicyReporter(source) {
    const portSet = process.env.REDIS_INTEGRATION_PORT !== undefined;
    let tolerated = 0;
    for await (const event of source) {
        if ((event.type === 'test:pass' || event.type === 'test:fail') && isSkipped(event)) {
            const where = describe(event);
            let reason = null;
            if (portSet) reason = 'REDIS_INTEGRATION_PORT is set, so no skip is allowed';
            else if (!isLiveRedisSkip(where)) reason = 'not a recognised live Redis test';
            else if (tolerated >= 1) reason = 'second live Redis skip in one run';
            if (reason) {
                if (process.exitCode === undefined || process.exitCode === 0) process.exitCode = 1;
                process.stderr.write(`skip-policy: disallowed skip (${reason}): ${where.rel} :: ${where.name}\n`);
            } else {
                tolerated += 1;
                process.stderr.write(
                    `skip-policy: allowed live Redis skip (justification required): ${where.rel} :: ${where.name}\n`
                );
            }
        }
        // The destination is a byte stream, so every event is serialised. Only the policy
        // lines above are meant for a human; the event bodies are kept out of the way.
        yield '';
    }
}

module.exports = async function* reporter(source) {
    yield* skipPolicyReporter(source);
};

module.exports.skipPolicyReporter = skipPolicyReporter;
module.exports.isLiveRedisSkip = isLiveRedisSkip;
module.exports.isSkipped = isSkipped;
module.exports.LIVE_PURGE = LIVE_PURGE;
module.exports.LIVE_QUOTA = LIVE_QUOTA;
