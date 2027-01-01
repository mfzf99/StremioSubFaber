#!/usr/bin/env node
'use strict';

/**
 * check-governance.js — exact-text format gate for the three governance files.
 *
 * Usage: node scripts/check-governance.js [--staged]
 *   --staged   read .roo/rules/*.md, .roomodes and .prettierrc from the Git index (git show :path)
 *   (no args)  read the same files from disk
 * Any other argument is rejected. Exit 0 clean · 1 at least one difference · 2 could not run.
 *
 * Compares exact UTF-8 text against the installed Prettier with the project configuration
 * (explicit YAML parser for .roomodes, Markdown for the two rules files). A CRLF file is a
 * difference, because .prettierrc fixes endOfLine to lf. The files are never rewritten.
 * Independent of CLI ignore matching, so ignored paths are still checked.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// The caller's working directory is the repository whose index or working tree is checked
// (the hook and npm run from the top of the work tree; tests use a disposable repository).
const PROJECT_ROOT = process.cwd();
const CONFIG_PATH = '.prettierrc';
const TARGETS = [
    { file: '.roo/rules/00-subfaber-core-protocol.md', parser: 'markdown' },
    { file: '.roo/rules/01-claude-code-sop.md', parser: 'markdown' },
    { file: '.roomodes', parser: 'yaml' }
];

const bail = (msg) => {
    console.error('check-governance: ' + msg);
    process.exit(2);
};

const args = process.argv.slice(2);
if (args.some((a) => a !== '--staged') || args.length > 1) bail('usage: check-governance.js [--staged]');
const staged = args.length === 1;

let prettier;
try {
    prettier = require('prettier');
} catch (e) {
    bail('installed Prettier could not be loaded: ' + e.message);
}

// Every read is explicit: a missing index entry or unreadable file is a failure, never clean.
const read = (file) => {
    if (!staged) {
        try {
            return fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8');
        } catch (e) {
            return { error: 'missing input: ' + e.code };
        }
    }
    try {
        return execFileSync('git', ['show', ':' + file], {
            cwd: PROJECT_ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        });
    } catch (e) {
        // Exit 128 is Git's "not a repository" class; a missing index entry is a path-specific failure.
        const reason =
            e.status === 128 ? 'could not read the index (not a git work tree?)' : 'missing input: not in the index';
        return { error: reason };
    }
};

async function main() {
    const configText = read(CONFIG_PATH);
    if (typeof configText !== 'string') bail(`${CONFIG_PATH} ${configText.error}`);
    let config;
    try {
        config = JSON.parse(configText);
    } catch (e) {
        bail(`${CONFIG_PATH} bad config: ${e.message}`);
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        bail(`${CONFIG_PATH} bad config: not a JSON object`);
    }

    let bad = 0;
    for (const target of TARGETS) {
        const text = read(target.file);
        if (typeof text !== 'string') {
            console.error(`check-governance: ${target.file}: ${text.error}`);
            bad += 1;
            continue;
        }
        if (text.includes('\r\n')) {
            console.error(`check-governance: ${target.file}: CRLF line endings (project endOfLine is lf)`);
            bad += 1;
            continue;
        }
        let ok;
        try {
            ok = await prettier.check(text, {
                ...config,
                parser: target.parser,
                filepath: path.join(PROJECT_ROOT, target.file)
            });
        } catch (e) {
            console.error(`check-governance: ${target.file}: parse failure: ${e.message.split('\n')[0]}`);
            bad += 1;
            continue;
        }
        if (!ok) {
            console.error(`check-governance: ${target.file}: not formatted with Prettier (${target.parser})`);
            bad += 1;
        }
    }
    if (bad === 0) {
        console.log(`check-governance: clean (${staged ? 'index' : 'working tree'})`);
        process.exit(0);
    }
    console.error(`check-governance: ${bad} governance file(s) failed`);
    process.exit(1);
}

main().catch((e) => bail('unexpected failure: ' + e.message));
