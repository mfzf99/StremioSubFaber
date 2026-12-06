/**
 * Prompt Sandbox User Template Regression (Fasa 1, red-first).
 *
 * Kontrak: `translationUserTemplate` (slot-template) ialah medan keempat
 * sandbox. Ia membenarkan eksperimen susunan/wording bahagian USER prompt
 * tanpa memecahkan kontrak output (<answer>/<s id>) kerana data sebenar
 * hanya masuk melalui slot, bukan melalui teks bebas.
 *
 *   U1  null user template → user part BYTE-IDENTIK dengan output pra-fitur
 *       (3 pintu × Basic/Pro × tanpa/dengan konteks = 12 lorong dipin).
 *   U2  template dengan semua slot → susunan mengikut template; anchor
 *       muncul TEPAT sekali bila template menyebutnya.
 *   U3  ${inputBlock} hilang / berulang → validateRow menolak (fieldErrors).
 *   U4  ${idManifest} hilang / berulang → validateRow menolak.
 *   U5  placeholder tidak dikenali → ditolak; template sah tanpa
 *       sharedContext/anchor → AMARAN (bukan ralat).
 *   U6  ${...} dalam teks subtitle TIDAK diinterpretasi (satu pass sahaja).
 *   U7  hash8 4-tuple: berubah bila user template berubah; cache key ikut.
 *   U8  sentinel SUBFABER_PROMPT_BOUNDARY dalam user template → ditolak.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.ENTRY_CACHE_SIZE = '100';

const TranslationEngine = require('./translationEngine');
const liveStore = require('./promptSandboxLiveStore');
const {
    resolvePromptSandbox,
    __setPromptSandboxForTests,
    __resetPromptSandboxForTests
} = require('../config/promptSandbox');
const { generateCacheKeys } = require('../utils/cacheKeys');
const { SUBFABER_PROMPT_BOUNDARY } = require('./utils/structuredPrompt');
const baseline = require('./promptSandbox-user-lane-baseline.json');

const ANCHOR_GEMINI_OPENAI = (startId) =>
    `Begin your output with the <answer> block, starting with the first entry <s id="${startId}">.`;

const CONTEXT = {
    previousContent: [{ id: 1, text: 'Baris lama.' }],
    subsequentContent: [{ id: 3, text: 'Baris akan datang.' }],
    previousMemory: [{ id: 1, source: 'Old line.', translation: 'Baris lama.' }]
};

function makeEngine(channel, mode) {
    const dummyProvider = {
        translateSubtitle: async () => '',
        streamTranslateSubtitle: async () => '',
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(
        dummyProvider,
        'gemini-2.5-flash',
        {},
        { trinityChannel: channel, trinityMode: mode }
    );
    engine.sourceLanguage = 'English';
    return engine;
}

function userPart(prompt) {
    const marker = SUBFABER_PROMPT_BOUNDARY;
    const index = String(prompt).indexOf(marker);
    assert.ok(index >= 0, 'prompt mesti mengandungi sentinel boundary');
    return String(prompt)
        .slice(index + marker.length)
        .replace(/^\s+/, '');
}

function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    let count = 0;
    let index = 0;
    while ((index = String(haystack).indexOf(needle, index)) !== -1) {
        count += 1;
        index += needle.length;
    }
    return count;
}

const VALID_TEMPLATE = 'IDS:\n${idManifest}\nDATA:\n${inputBlock}';

test.afterEach(() => {
    __resetPromptSandboxForTests();
    liveStore.__resetLiveRowForTests();
});

const PROBE_BATCH = '<s id="1">Hello.</s>\n<s id="2">World.</s>';
const OFFICIAL_USER_TEMPLATE = '${sharedContext}${idManifest}${inputBlock}';

function promptFor(channel, mode, { context = null, batch = PROBE_BATCH } = {}) {
    const engine = makeEngine(channel, mode);
    return engine.createXmlBatchPrompt(batch, 'Malay', null, 2, context, 0, 1);
}

// ── U1: null user template → byte-identik ───────────────────────────────
test('U1: null user template → user part byte-identical to the pre-feature output (12 lanes pinned)', () => {
    const keys = Object.keys(baseline);
    assert.equal(keys.length, 12, 'fixture mesti memin 3 pintu × 2 mod × 2 jenis konteks');
    for (const key of keys) {
        const [channel, mode, kind] = key.split('/');
        assert.equal(
            userPart(promptFor(channel, mode, { context: kind === 'ctx' ? CONTEXT : null })),
            baseline[key],
            `${key}: user part mesti byte-identik`
        );
    }
    // Injection aktif dengan user template null juga kekal pada laluan lalai.
    try {
        __setPromptSandboxForTests({ enabled: true, translationUserTemplate: null });
        assert.equal(
            userPart(promptFor('gemini', 'basic')),
            baseline['gemini/basic/noctx'],
            'userTemplate null → laluan lalai'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── U9: templat panduan UI = lalai, byte-identik ─────────────────────────
test('U9: the guide template pre-filled in the UI reproduces the default lane byte-identically (3 doors × 2 modes × 2 context kinds)', () => {
    for (const channel of ['gemini', 'openai', 'anthropic']) {
        for (const mode of ['basic', 'pro']) {
            for (const kind of ['noctx', 'ctx']) {
                try {
                    __setPromptSandboxForTests({ enabled: true, translationUserTemplate: OFFICIAL_USER_TEMPLATE });
                    const guide = userPart(promptFor(channel, mode, { context: kind === 'ctx' ? CONTEXT : null }));
                    assert.equal(
                        guide,
                        baseline[`${channel}/${mode}/${kind}`],
                        `${channel}/${mode}/${kind}: templat panduan mesti setara dengan lalai`
                    );
                } finally {
                    __resetPromptSandboxForTests();
                }
            }
        }
    }
});

// ── U10: Rules kosong = opt-out, bukan kembali rasmi ─────────────────────
test('U10: an explicitly empty Rules box stays an opt-out (no official fallback), and a filled one is used', () => {
    const official = {
        officialTemplate: 'OFF',
        officialMalayFewShot: 'OFF-F',
        officialMalayTargetLanguageRules: 'OFFICIAL RULES'
    };
    try {
        __setPromptSandboxForTests({ enabled: true, malayTargetLanguageRules: '' });
        const empty = resolvePromptSandbox(official);
        assert.equal(empty.malayTargetLanguageRules, '', 'kotak kosong → tiada rules dihantar');
        assert.equal(empty.active, true, 'opt-out masih gelung eksperimen aktif');

        __setPromptSandboxForTests({ enabled: true, malayTargetLanguageRules: 'CUSTOM RULES' });
        assert.equal(resolvePromptSandbox(official).malayTargetLanguageRules, 'CUSTOM RULES', 'teks kotak dipakai');

        __setPromptSandboxForTests({ enabled: true });
        assert.equal(
            resolvePromptSandbox(official).malayTargetLanguageRules,
            '',
            'medan tak diisi dalam gelung → opt-out'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── U2: susunan mengikut template ─────────────────────────────────────
test('U2: a template with every slot drives the order and the anchor appears exactly once', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate:
                '${batchHeader}\n\nHEAD:${sharedContext}\nMANIFEST:\n${idManifest}\nINPUT:\n${inputBlock}\nANCHOR:\n${anchorDirective}'
        });
        const engine = makeEngine('gemini', 'basic');
        const user = userPart(
            engine.createXmlBatchPrompt('<s id="1">Hello.</s>\n<s id="2">World.</s>', 'Malay', null, 2, CONTEXT, 0, 1)
        );
        const order = [
            'BATCH 1/1',
            'HEAD:',
            '[CONTEXT INFORMATION',
            '<previous_translated',
            '<future_source',
            'MANIFEST:',
            'Required output ids in exact order',
            'INPUT:',
            '<input>',
            '<s id="1">Hello.</s>',
            'ANCHOR:',
            ANCHOR_GEMINI_OPENAI(1)
        ];
        let cursor = -1;
        for (const needle of order) {
            const found = user.indexOf(needle, cursor + 1);
            assert.ok(found > cursor, `"${needle}" mesti hadir selepas bahagian sebelumnya`);
            cursor = found;
        }
        assert.equal(countOccurrences(user, ANCHOR_GEMINI_OPENAI(1)), 1, 'anchor tepat sekali');
        assert.equal(countOccurrences(user, 'BATCH 1/1'), 1, 'batch header tepat sekali');
        assert.equal(countOccurrences(user, '<input>'), 1, 'input block tepat sekali');

        // Tanpa slot anchor, wrapper tetap menambah anchor di hujung.
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: 'IDS:\n${idManifest}\nDATA:\n${inputBlock}'
        });
        const withoutSlot = userPart(
            makeEngine('gemini', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        assert.equal(countOccurrences(withoutSlot, ANCHOR_GEMINI_OPENAI(1)), 1, 'anchor lalai tetap di hujung');
        assert.ok(withoutSlot.startsWith('BATCH 1/1\n\n'), 'batch header lalai kekal di depan');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── U3/U4: slot wajib ─────────────────────────────────────────────────
test('U3: missing or repeated ${inputBlock} is rejected with fieldErrors', () => {
    const missing = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: 'IDS only:\n${idManifest}'
    });
    assert.ok(
        missing.fieldErrors.some((entry) => entry.field === 'translationUserTemplate'),
        'template tanpa ${inputBlock} → fieldErrors'
    );
    const repeated = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: '${idManifest}\n${inputBlock}\n${inputBlock}'
    });
    assert.ok(
        repeated.fieldErrors.some((entry) => entry.field === 'translationUserTemplate'),
        '${inputBlock} berulang → fieldErrors'
    );
    const ok = liveStore.validateRow({ enabled: true, translationUserTemplate: VALID_TEMPLATE });
    assert.equal(ok.fieldErrors.length, 0, 'template dengan kedua-dua slot wajib diterima');
});

test('U4: missing or repeated ${idManifest} is rejected with fieldErrors', () => {
    const missing = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: 'DATA only:\n${inputBlock}'
    });
    assert.ok(
        missing.fieldErrors.some((entry) => entry.field === 'translationUserTemplate'),
        'template tanpa ${idManifest} → fieldErrors'
    );
    const repeated = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: '${idManifest}\n${idManifest}\n${inputBlock}'
    });
    assert.ok(
        repeated.fieldErrors.some((entry) => entry.field === 'translationUserTemplate'),
        '${idManifest} berulang → fieldErrors'
    );
    const ok = liveStore.validateRow({ enabled: true, translationUserTemplate: VALID_TEMPLATE });
    assert.equal(ok.fieldErrors.length, 0, 'template sah diterima');
});

// ── U5: placeholder putih ─────────────────────────────────────────────
test('U5: unknown placeholders are rejected; a valid template without sharedContext/anchor warns', () => {
    const unknown = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: '${idManifest}\n${inputBlock}\n${sourceLabel}'
    });
    assert.ok(
        unknown.fieldErrors.some((entry) => entry.field === 'translationUserTemplate'),
        'placeholder tidak dikenali → fieldErrors'
    );
    const warned = liveStore.validateRow({ enabled: true, translationUserTemplate: VALID_TEMPLATE });
    assert.equal(warned.fieldErrors.length, 0, 'tiada ralat untuk template sah');
    assert.ok(
        warned.warnings.some((warning) => warning.field === 'translationUserTemplate'),
        'tanpa ${sharedContext}/${anchorDirective} → amaran mesra'
    );
});

// ── U6: teks subtitle tidak diinterpretasi ────────────────────────────
test('U6: ${...} inside the subtitle text is never interpreted as a slot', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: '${inputBlock}\n\n${anchorDirective}'
        });
        const engine = makeEngine('gemini', 'basic');
        const user = userPart(
            engine.createXmlBatchPrompt(
                '<s id="1">Literal ${anchorDirective} and ${inputBlock} stay.</s>',
                'Malay',
                null,
                1,
                null,
                0,
                1
            )
        );
        assert.ok(
            user.includes('<s id="1">Literal ${anchorDirective} and ${inputBlock} stay.</s>'),
            'literal dalam subtitle kekal verbatim'
        );
        assert.equal(countOccurrences(user, '<input>'), 1, 'tiada blok input berganda');
        // Satu laluan sahaja: nilai yang disuntik tidak diimbas semula, jadi
        // ${anchorDirective} literal DALAM subtitle tidak menjadi anchor kedua.
        assert.equal(countOccurrences(user, ANCHOR_GEMINI_OPENAI(1)), 1, 'anchor tepat sekali');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── U7: hash 4-tuple + cache key ──────────────────────────────────────
test('U7: hash8 covers the user template (4-tuple) and the cache key follows it', () => {
    const crypto = require('crypto');
    const official = {
        officialTemplate: 'OFF',
        officialMalayFewShot: 'OFF-F',
        officialMalayTargetLanguageRules: 'OFF-R'
    };
    const userTemplate = 'U ${idManifest} ${inputBlock}';
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R',
            translationUserTemplate: userTemplate
        });
        const a = resolvePromptSandbox(official);
        const keyA = generateCacheKeys({}, 'tt1', 'Malay').baseKey;
        // [PER-DOOR v3.48.0] Hash 4-tuple membawa peta 3 pintu (string tunggal
        // dikembangkan oleh normalizeUserTemplateMap).
        const expected = crypto
            .createHash('sha256')
            .update(
                JSON.stringify([
                    'T',
                    'F',
                    'R',
                    { gemini: userTemplate, openai: userTemplate, anthropic: userTemplate }
                ]),
                'utf8'
            )
            .digest('hex')
            .slice(0, 8);
        assert.equal(a.userTemplateFor('gemini'), userTemplate, 'userTemplate efektif dipulangkan per pintu');
        assert.equal(a.hash8, expected, 'hash8 = SHA-256([template, fewShot, rules, userTemplate])');
        assert.ok(keyA.includes(`universal-v7-sbx-${a.hash8}`), 'cache key membawa hash8 baharu');

        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R',
            translationUserTemplate: 'U2 ${idManifest} ${inputBlock}'
        });
        const b = resolvePromptSandbox(official);
        const keyB = generateCacheKeys({}, 'tt1', 'Malay').baseKey;
        assert.notEqual(a.hash8, b.hash8, 'user template berubah → hash berubah');
        assert.notEqual(keyA, keyB, 'user template berubah → cache key berubah');

        // User template SAHAJA mengaktifkan gelung eksperimen.
        __setPromptSandboxForTests({ enabled: true, translationUserTemplate: userTemplate });
        const only = resolvePromptSandbox(official);
        assert.equal(only.active, true, 'user template sahaja → aktif');
        assert.equal(only.template, 'OFF', 'system kekal official');
        assert.equal(only.userTemplateFor('gemini'), userTemplate, 'user template efektif per pintu');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── U11: tag penutup yatim dalam system template ─────────────────────
test('U11: an orphan closing tag in the system template is warned, while the official template is clean', () => {
    const orphan = liveStore.validateRow({
        enabled: true,
        translationSystemTemplate: 'RULES GONE:\n</rules>\nSTYLE: keep it short.'
    });
    assert.ok(
        orphan.warnings.some((w) => w.code === 'orphan_closing_tag' && w.tag === 'rules'),
        'amaran tag penutup yatim (</rules> tanpa <rules>)'
    );
    const { TRANSLATION_SYSTEM_TEMPLATE } = require('./prompts/trinity/translation/core');
    const official = liveStore.validateRow({ enabled: true, translationSystemTemplate: TRANSLATION_SYSTEM_TEMPLATE });
    assert.ok(
        !official.warnings.some((w) => w.code === 'orphan_closing_tag'),
        'templat rasmi bersih (rujukan <input> dalam prosa bukan tag penutup yatim)'
    );
    const balanced = liveStore.validateRow({
        enabled: true,
        translationSystemTemplate: '<rules>\nBe natural.\n</rules>'
    });
    assert.ok(!balanced.warnings.some((w) => w.code === 'orphan_closing_tag'), 'tag seimbang tidak memberi amaran');
});

// ── U8: sentinel boundary ────────────────────────────────────────────
test('U8: the boundary sentinel inside the user template is rejected', () => {
    const result = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: `${VALID_TEMPLATE}\n${SUBFABER_PROMPT_BOUNDARY}\nmore`
    });
    assert.ok(
        result.fieldErrors.some((entry) => String(entry.field).startsWith('translationUserTemplate')),
        'sentinel boundary → fieldErrors'
    );
});
