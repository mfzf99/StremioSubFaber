#!/usr/bin/env node
'use strict';

/**
 * floor-guard.js — diff-scoped enforcement of the CONSTRAINTS.md floor.
 *
 * Adapted from the reference guard shipped with the `constraint-driven-development`
 * skill (Addy Osmani, agent-skills, MIT). Contract kept identical; the patterns are
 * scoped to this repository:
 *   - only `*.js` / `*.mjs` / `*.cjs` lines are scanned for suppressions, stubs and
 *     skips, so prose that merely mentions `eslint-disable` is not a violation;
 *   - an intentional empty catch is allowed when its own line carries an
 *     `// intentional:` reason.
 *
 * Usage: node scripts/floor-guard.js [--staged | --committed <base>..<head> | --base <ref>]
 * With no mode, review the working tree against its merge base with origin/main.
 * Exit 0 clean · 1 at least one floor violation · 2 the guard could not run.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const bail = (msg) => {
    console.error('floor-guard: ' + msg);
    process.exit(2);
};
const valueOptions = new Set(['--base', '--committed', '--approve-exceptions']);
const options = new Map();
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (options.has(key)) bail('duplicate option ' + key);
    if (key === '--staged') options.set(key, true);
    else if (valueOptions.has(key) && args[i + 1] && !args[i + 1].startsWith('-')) options.set(key, args[++i]);
    else bail('unknown option or missing value: ' + key);
}
const staged = options.has('--staged');
const committed = options.get('--committed');
const base = options.get('--base') || 'origin/main';
if ([staged, !!committed, options.has('--base')].filter(Boolean).length > 1) bail('choose one diff mode');

// `git diff --no-index` exits 1 whenever the two sides differ, which is the normal case for a
// new file, so that output is kept. Any other failure is null, and null never reads as clean.
const git = (args, { diffExit = false } = {}) => {
    try {
        return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
        return diffExit && e.status === 1 && typeof e.stdout === 'string' ? e.stdout : null;
    }
};

// Run from the top of the work tree so the diff and the untracked list cover the whole tree.
const top = git(['rev-parse', '--show-toplevel'])?.trim();
if (!top) bail('not inside a git work tree');
process.chdir(top);

const diffArgs = ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv', '--unified=0'];
let committedHead;
const diffOf = () => {
    if (staged) {
        if (git(['ls-files', '--unmerged']) !== '') bail('index contains unresolved entries or could not be read');
        const tracked = git([...diffArgs, '--cached', '--']);
        if (tracked === null) bail('could not diff the index');
        return tracked;
    }
    if (committed) {
        const range = /^([^\s.][^\s]*?)\.\.([^\s.][^\s]*)$/.exec(committed);
        if (!range) bail('--committed expects the form <base>..<head>');
        const resolve = (ref) => git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])?.trim();
        const from = resolve(range[1]);
        committedHead = resolve(range[2]);
        if (!from || !committedHead) bail('could not resolve committed range');
        const tracked = git([...diffArgs, `${from}...${committedHead}`, '--']);
        if (tracked === null) bail('could not diff committed range');
        return tracked;
    }
    // Merge base; bail to exit 2 rather than pretending a shallow/rootless clone is clean.
    const mergeBase = git(['merge-base', base, 'HEAD'])?.trim();
    if (!mergeBase) bail('no merge base against ' + base);

    // Unified diff plus untracked files (git diff alone cannot see new files).
    const tracked = git([...diffArgs, mergeBase, '--']);
    if (tracked === null) bail('could not diff against ' + mergeBase);
    const untrackedFiles = git(['ls-files', '--others', '--exclude-standard', '-z']);
    if (untrackedFiles === null) bail('could not list untracked files');
    const untracked = untrackedFiles
        .split('\0')
        .filter(Boolean)
        .map((f) => {
            const d = git([...diffArgs, '--no-index', '--', '/dev/null', f], { diffExit: true });
            if (d === null) bail('could not diff untracked file ' + f);
            return d;
        })
        .join('\n');
    return tracked + '\n' + untracked;
};
const diff = diffOf();

// Walk the diff. `---` and `+++` are file headers only between a file's `diff` line and its
// first `@@` hunk; inside a hunk every line is content. Each `@@ -old +new @@` header sets the
// line numbers, so a finding can name its location without repeating the line's text.
const added = [];
const removed = [];
const deleted = [];
const pathOf = (header) => {
    const value = header.replace(/\t$/, '');
    if (!value.startsWith('"')) return value.replace(/^[ab]\//, '');
    const escapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' };
    return value
        .slice(1, -1)
        .replace(/\\([abtnvfr"\\])/g, (_, c) => escapes[c] ?? c)
        .replace(/^[ab]\//, '');
};
let file = '';
let oldFile = '';
let inHeader = false;
let oldLine = 0;
let newLine = 0;
for (const line of diff.split('\n')) {
    if (line.startsWith('diff ')) inHeader = true;
    else if (line.startsWith('@@')) {
        inHeader = false;
        const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
        if (m) {
            oldLine = Number(m[1]);
            newLine = Number(m[2]);
        }
    } else if (inHeader) {
        if (line.startsWith('--- ')) oldFile = pathOf(line.slice(4));
        else if (line.startsWith('+++ ')) {
            const newFile = pathOf(line.slice(4));
            file = newFile === '/dev/null' ? oldFile : newFile;
            if (newFile === '/dev/null') deleted.push(file);
        }
    } else if (line.startsWith('+')) added.push({ file, line: newLine++, text: line.slice(1) });
    else if (line.startsWith('-')) removed.push({ file, oldPath: oldFile, line: oldLine++, text: line.slice(1) });
    else if (line.startsWith(' ')) {
        oldLine++;
        newLine++;
    }
}

// Read policy from the same snapshot as the changes. Distinguish absence from a failed read.
function readPolicy(file) {
    if (staged || committedHead) {
        const entries = git(staged ? ['ls-files', '--stage', '--', file] : ['ls-tree', committedHead, '--', file]);
        if (entries === null) bail(`could not locate ${file} in the reviewed snapshot`);
        if (!entries) return '';
        if (!/^100(?:644|755) /.test(entries)) bail(`${file} must be a regular file in the reviewed snapshot`);
        const text = git(['show', `${committedHead || ''}:${file}`]);
        if (text === null) bail(`could not read ${file} from the reviewed snapshot`);
        return text;
    }
    try {
        if (!fs.lstatSync(file).isFile()) bail(`${file} must be a regular file`);
        return fs.readFileSync(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        bail(`could not read ${file}: ${error.code || 'unknown error'}`);
    }
}

// A finding carries the file and line, never the line's text: a suppressed line is often the
// one holding a secret-like value, and the report ends up in terminals and agent logs.
const findings = [];
const flag = (rule, where) => findings.push({ rule, where });
const at = (l) => `${l.file}:${l.line}`;
const atBase = (l) => `${l.oldPath}:${l.line} (removed)`;
const isCode = (f) => /\.(?:js|mjs|cjs)$/.test(f);
const isTest = (f) => /\.(test|spec)\.|_test\.|test_/.test(f);
const isConstraints = (f) => /CONSTRAINTS\.md$/.test(f);

// 1. Silenced checker.
const SUPPRESSIONS =
    /@ts-ignore|@ts-nocheck|eslint-disable|biome-ignore|# *noqa|# *type: *ignore|istanbul ignore|nosemgrep|gitleaks:allow|Stryker disable/;
// 4. Unfinished work. An empty catch with an `// intentional:` reason on the same line is allowed.
const EMPTY_CATCH = /catch\s*(\(\w*\))?\s*\{\s*\}/;
const STUBS = /throw new (Error|NotImplemented).*[Nn]ot implemented|\bTODO\b|\bpass\s*# *stub/;
// 2. A test made easier (added skips).
const SKIPS = /\.(skip|todo)\b|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|t\.Skip\(/;
const INTENTIONAL = /\/\/\s*intentional:/;

const exceptionId = (line) => /^\|\s*([WE]\d+)\s*\|/.exec(line.trim())?.[1];
const waiverRules = new Map([
    ['suppression', 'silenced-checker'],
    ['stub', 'unfinished-work'],
    ['skip', 'test-made-easier']
]);
const approvedExceptions = new Set(
    (options.get('--approve-exceptions') || '')
        .split(',')
        .map((id) => id.trim().toUpperCase())
        .filter(Boolean)
);
const approvalEcho = new Set();
const pending = new Set();
for (const l of added) {
    const id = l.file === 'CONSTRAINTS.md' && exceptionId(l.text);
    if (!id) continue;
    if (approvedExceptions.has(id)) approvalEcho.add(id);
    else {
        pending.add(id);
        flag('new-exception', at(l));
    }
}

const today = new Date().toISOString().slice(0, 10);
const rows = new Map();
let inExceptions = false;
for (const [i, raw] of readPolicy('CONSTRAINTS.md').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (/^#{1,2}\s/.test(line)) inExceptions = line === '## Exceptions';
    const id = inExceptions && exceptionId(line);
    if (!id) continue;
    const [, , rule, file, reason, owner, expiry, end, ...extra] = line.split('|').map((cell) => cell.trim());
    const kinds = /^Floor: (.+) patterns$/.exec(rule)?.[1].split(/\s*\/\s*/) || [];
    const exact = /^`([^`*?\[\]\\\s]+)`$/.exec(file)?.[1];
    const expires = expiry && Date.parse(expiry + 'T00:00:00Z');
    const where = `CONSTRAINTS.md:${i + 1} (${id})`;
    const duplicate = rows.has(id);
    if (
        duplicate ||
        end !== '' ||
        extra.length ||
        !exact ||
        exact.split('/').some((part) => !part || part === '.' || part === '..') ||
        !kinds.length ||
        kinds.some((kind) => !waiverRules.has(kind)) ||
        new Set(kinds).size !== kinds.length ||
        !reason ||
        !/^@[\w-]+$/.test(owner) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
        !Number.isFinite(expires) ||
        new Date(expires).toISOString().slice(0, 10) !== expiry
    ) {
        flag('invalid-waiver', where);
        rows.set(id, null);
    } else if (expiry < today) {
        flag('expired-waiver', where);
        rows.set(id, { file: exact, rules: [] });
    } else {
        rows.set(id, { file: exact, rules: pending.has(id) ? [] : kinds.map((kind) => waiverRules.get(kind)) });
    }
}

const paired = new Map();
for (const [i, raw] of readPolicy('.constraintsignore').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [, id, file] = /^([WE]\d+)\s+(\S+)$/.exec(line) || [];
    const row = rows.get(id);
    if (!row || row.file !== file || paired.has(id)) flag('invalid-waiver', `.constraintsignore:${i + 1}`);
    else paired.set(id, row);
}
for (const [id, row] of rows) {
    if (row && !paired.has(id))
        flag('invalid-waiver', `CONSTRAINTS.md (${id} has no matching .constraintsignore entry)`);
}
const exempt = (rule, file) => [...paired.values()].some((row) => row.file === file && row.rules.includes(rule));
const checkLine = (l, rule) => {
    if (!exempt(rule, l.file)) flag(rule, at(l));
};
for (const l of added) {
    if (!isCode(l.file)) continue;
    const { text } = l;
    if (SUPPRESSIONS.test(text)) checkLine(l, 'silenced-checker');
    if (STUBS.test(text) || (EMPTY_CATCH.test(text) && !INTENTIONAL.test(text))) checkLine(l, 'unfinished-work');
    if (SKIPS.test(text)) checkLine(l, 'test-made-easier');
}

// 2b. A test file deleted, or assertions removed from a test file that still exists. Git shows
// an edited line as one removal plus one addition, so line-by-line pairing cannot tell a
// rewritten assertion from a dropped one. The guard therefore counts assertions per file: a test
// file that ends with fewer assertions than it had is a weakening, whatever the line pairing.
for (const f of deleted) if (isTest(f)) flag('test-deleted', `${f} (file deleted)`);
const ASSERTION = /\b(?:assert(?:\.\w+|\()|expect\(|should\b)/;
const isLiveTestLine = (l) => isCode(l.file) && isTest(l.file) && !deleted.includes(l.file);
const delta = new Map();
for (const l of added) {
    if (isLiveTestLine(l) && ASSERTION.test(l.text)) {
        delta.set(l.file, (delta.get(l.file) || 0) + 1);
    }
}
for (const l of removed) {
    if (isLiveTestLine(l) && ASSERTION.test(l.text)) {
        delta.set(l.file, (delta.get(l.file) || 0) - 1);
    }
}
for (const l of removed) {
    if (!isLiveTestLine(l) || !ASSERTION.test(l.text)) continue;
    if (delta.get(l.file) < 0) flag('assertion-removed', atBase(l));
}

// 1b/2c. A rule in CONSTRAINTS.md weakened or removed. A rule is a floor bullet or a table row,
// identified by the bullet's text before its first colon or by the row's first cell. Each number
// carries a direction read from the words around it; a number whose direction cannot be read is
// reported whenever it changes, because staying quiet is the wrong default.
const ruleKey = (t) => {
    const s = t.trim();
    if (s.startsWith('|'))
        return (
            s
                .split('|')
                .map((c) => c.trim())
                .filter(Boolean)[0] ?? ''
        );
    if (/^[-*] /.test(s)) return s.slice(2).split(':')[0].trim();
    return null; // prose, headings, dates: not a rule
};
const isException = (t) => /^\| *(W|E)\d+ *\|/.test(t.trim());
const MIN_BEFORE = /(>=|>|≥|at least|minimum|\bmin\b|no less than|not fall|not drop)\s*$/;
const MAX_BEFORE = /(<=|<|≤|at most|maximum|\bmax\b|no more than|under|below|not grow|not exceed)\s*$/;
// The direction may sit in the very next cell (`903 | must not fall`) or after one short word
// (`903 or more`). `\S*` is greedy and would swallow the cell separator, so the separator is
// matched on its own first and the "one short word" alternative second.
const DIRECTION_AFTER =
    /^\s*(?:\|\s*)?(?:\S{1,12}\s+)?(must not fall|must not drop|must not grow|must not exceed|or more|or higher|or less|or lower)\b/;
const MIN_AFTER = new RegExp(
    DIRECTION_AFTER.source.replace(
        '(must not fall|must not drop|must not grow|must not exceed|or more|or higher|or less|or lower)',
        '(must not fall|must not drop|or more|or higher)'
    )
);
const MAX_AFTER = new RegExp(
    DIRECTION_AFTER.source.replace(
        '(must not fall|must not drop|must not grow|must not exceed|or more|or higher|or less|or lower)',
        '(must not grow|must not exceed|or less|or lower)'
    )
);
const thresholds = (t) => {
    const out = [];
    // A version label (`v3.43.0`, `3.41.3`) or a date (`2027-02-27`) is metadata, not a threshold:
    // its digits would otherwise be read as extra values and paired against the wrong direction.
    const scrubbed = t
        .replace(/\(\s*v?\d+(?:\.\d+){2}\s*\)/g, ' ')
        .replace(/\(\s*\d{4}-\d{2}-\d{2}\s*\)/g, ' ')
        .replace(/\bv?\d+(?:\.\d+){2}\b/g, ' ')
        .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
    const re = /\d+(?:\.\d+)?/g;
    let m;
    while ((m = re.exec(scrubbed))) {
        const before = scrubbed.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
        const after = scrubbed.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
        const dir =
            MIN_BEFORE.test(before) || MIN_AFTER.test(after)
                ? 'min'
                : MAX_BEFORE.test(before) || MAX_AFTER.test(after)
                  ? 'max'
                  : null;
        out.push({ n: Number(m[0]), dir });
    }
    return out;
};
const removedRules = removed.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null && !isException(l.text));
const addedRules = added.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
for (const r of removedRules) {
    const a = addedRules.find((x) => ruleKey(x.text) === ruleKey(r.text));
    if (!a) {
        if (!isException(r.text)) flag('rule-removed', atBase(r)); // dropping an exception tightens
        continue;
    }
    const before = thresholds(r.text);
    const after = thresholds(a.text);
    let verdict = null;
    for (const dir of ['min', 'max', null]) {
        const was = before.filter((x) => x.dir === dir);
        const now = after.filter((x) => x.dir === dir);
        was.forEach((b, i) => {
            const n = now[i];
            if (verdict) return;
            if (!n) verdict = 'threshold-removed';
            else if (n.n === b.n) return;
            else if (dir === 'min' ? n.n < b.n : dir === 'max' ? n.n > b.n : true) {
                verdict = dir ? 'threshold-loosened' : 'threshold-changed';
            }
        });
    }
    if (verdict) flag(verdict, `${atBase(r)} -> ${at(a)}`);
}

if (findings.length === 0) {
    console.log(
        'floor-guard: clean' +
            (approvalEcho.size ? ` (Owner-approved exceptions: ${[...approvalEcho].join(', ')})` : '')
    );
    process.exit(0);
}
console.error('floor-guard: ' + findings.length + ' floor violation(s):');
for (const f of findings) console.error(`  [${f.rule}] ${f.where}`);
console.error('\nEach is a move that lowers the bar. Fix the code, or route it through a tracked exception.');
process.exit(1);
