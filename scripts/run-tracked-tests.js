#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TEST_ROOTS = ['src', 'public'];

function discoverTestFiles(relativeDirectory) {
    const absoluteDirectory = path.join(PROJECT_ROOT, relativeDirectory);
    const entries = fs.readdirSync(absoluteDirectory, { withFileTypes: true });
    const files = [];

    for (const entry of entries) {
        const relativePath = path.posix.join(relativeDirectory, entry.name);
        if (entry.isDirectory()) {
            files.push(...discoverTestFiles(relativePath));
        } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
            files.push(relativePath);
        }
    }

    return files;
}

const testFiles = TEST_ROOTS.flatMap(discoverTestFiles).sort();
if (testFiles.length === 0) {
    console.error('[test:tracked] No *.test.js files found under src/ or public/.');
    process.exit(1);
}

console.log(`[test:tracked] Discovered ${testFiles.length} test files under ${TEST_ROOTS.join(' and ')}.`);
// [PROMPT-SANDBOX v3.38.0 — pengetatan Owner #1] NODE_ENV=test memastikan
// suite SELALU melihat teks rasmi walaupun promptSandbox.js diaktifkan
// pada branch — CI kekal hijau walau Owner push teks eksperimen ke GitHub.
// A second reporter enforces SSOT §7 per individual test from the runner's own events; the
// default spec report stays on stdout and the suite still runs exactly once.
const result = spawnSync(
    process.execPath,
    [
        '--test',
        '--test-force-exit',
        '--test-reporter=spec',
        '--test-reporter-destination=stdout',
        // A reporter module is resolved as a URL; a bare absolute Windows path is rejected.
        `--test-reporter=${pathToFileURL(path.join(__dirname, 'skip-policy.js')).href}`,
        '--test-reporter-destination=stderr',
        ...testFiles
    ],
    {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        env: { ...process.env, NODE_ENV: 'test' }
    }
);

if (result.error) {
    console.error(`[test:tracked] Failed to launch Node test runner: ${result.error.message}`);
    process.exit(1);
}

process.exit(result.status === null ? 1 : result.status);
