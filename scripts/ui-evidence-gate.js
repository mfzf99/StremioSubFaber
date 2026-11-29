#!/usr/bin/env node
'use strict';

/**
 * ui-evidence-gate.js — fail-closed gate for UI evidence (Owner mandate 2026-11-29).
 *
 * Rule: a commit that touches files under public/ must carry at least one screenshot
 * (.png under .playwright-mcp/) that is NEWER than the newest touched public/ file.
 * "Newer than the newest edit" means the screenshot was taken AFTER the code was
 * last changed, i.e. it is an after-screenshot and not a stale one from an earlier run.
 *
 * Honest limit: a file's modification time can be faked by touching it. This gate
 * cannot prove that an agent LOOKED at the page; it only blocks a UI commit that
 * carries no screenshot at all. The live-look rule itself stays a judgement clause
 * (core protocol §4 item 1, RELEASE_PIPELINE_REFERENCE §3.1).
 *
 * WHERE IT RUNS: the local pre-commit hook only (.git/hooks/pre-commit), on --staged.
 * It is deliberately NOT wired into CI: .playwright-mcp/ is git-ignored (.gitignore:75), so
 * the runner never has the screenshots and a CI step would reject every valid UI commit.
 * The local hook is where the evidence exists; CI keeps the floor guard and the full suite.
 *
 * Exit codes (same contract as floor-guard.js):
 *   0 — pass (no public/ change, or a fresh screenshot exists)
 *   1 — rule violated
 *   2 — the gate could not run (git failed, unreadable directory) — never silent
 *
 * Usage:
 *   node scripts/ui-evidence-gate.js --staged
 *   node scripts/ui-evidence-gate.js --committed <git-range>
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Resolve from the working directory, like floor-guard.js, so the gate runs on the
// repository it is invoked in (the pre-commit hook cds to the repo root first).
const ROOT = process.cwd();
const SHOTS_DIR = path.join(ROOT, '.playwright-mcp');
const PUBLIC_PREFIX = 'public/';

function fail(message) {
    console.error(`[ui-evidence-gate] ${message}`);
    return 1;
}

function cannotRun(message) {
    console.error(`[ui-evidence-gate] cannot run: ${message}`);
    return 2;
}

/** @returns {string[]} changed file paths, or null when git failed */
function changedFiles(mode, range) {
    const args =
        mode === '--staged'
            ? ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']
            : ['diff', '--name-only', '-z', '--diff-filter=ACMR', range];
    const out = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    if (out.error) return null;
    if (out.status !== 0) return null;
    return out.stdout
        .split('\0')
        .map((s) => s.trim())
        .filter(Boolean);
}

function newestMtime(files) {
    let newest = 0;
    for (const rel of files) {
        const abs = path.join(ROOT, rel);
        let st;
        try {
            st = fs.statSync(abs);
        } catch {
            continue; // deleted or renamed away: nothing to compare against
        }
        if (st.mtimeMs > newest) newest = st.mtimeMs;
    }
    return newest;
}

function newestShotMtime() {
    let names;
    try {
        names = fs.readdirSync(SHOTS_DIR);
    } catch {
        return { mtime: 0, count: 0 };
    }
    let newest = 0;
    let count = 0;
    for (const name of names) {
        if (!name.toLowerCase().endsWith('.png')) continue;
        count++;
        let st;
        try {
            st = fs.statSync(path.join(SHOTS_DIR, name));
        } catch {
            continue;
        }
        if (st.mtimeMs > newest) newest = st.mtimeMs;
    }
    return { mtime: newest, count };
}

function main(argv) {
    const mode = argv[0];
    if (mode !== '--staged' && mode !== '--committed') {
        return cannotRun('expected --staged or --committed <range>');
    }
    if (mode === '--committed' && !argv[1]) {
        return cannotRun('--committed needs a git range');
    }

    const files = changedFiles(mode, argv[1]);
    if (files === null) {
        return cannotRun('git diff failed — refusing to pass without evidence');
    }

    const publicFiles = files.filter((f) => f.startsWith(PUBLIC_PREFIX));
    if (publicFiles.length === 0) {
        console.log('[ui-evidence-gate] clean — no public/ file changed');
        return 0;
    }

    const editTime = newestMtime(publicFiles);
    const shot = newestShotMtime();

    if (shot.count === 0) {
        return fail(
            `${publicFiles.length} public/ file(s) changed but .playwright-mcp/ holds no screenshot. ` +
                'Look at the page through MCP Playwright and keep the before and after screenshots ' +
                '(RELEASE_PIPELINE_REFERENCE §3.1).'
        );
    }

    if (shot.mtime < editTime) {
        const ageSec = Math.round((editTime - shot.mtime) / 1000);
        return fail(
            `${publicFiles.length} public/ file(s) changed but the newest screenshot ` +
                `(${shot.count} found) is ${ageSec}s OLDER than the last public/ edit. ` +
                'The after-screenshot must be taken after the code was last changed.'
        );
    }

    console.log(
        `[ui-evidence-gate] clean — ${publicFiles.length} public/ file(s) changed, ` +
            `newest of ${shot.count} screenshot(s) is fresh`
    );
    return 0;
}

if (require.main === module) {
    process.exit(main(process.argv.slice(2)));
}

module.exports = { main, changedFiles, newestMtime, newestShotMtime };
