'use strict';

/**
 * [TARGET-LANGUAGE-RULES 2026-11-21 — Mandat Owner] Kontrak placeholder ke-5
 * ${targetLanguageRules}: malay pack membawa rules khusus BM (verbatim Owner),
 * generic pack string kosong (kontrak neutral 433-bahasa), enjin
 * menginterpolasi token pada templat eksperimen sandbox, dan sandbox
 * (resolver + hash8) merangkumi medan ketiga malayTargetLanguageRules.
 *
 * Suite ini ditulis RED-FIRST sebelum sebarang edit produksi (§4.1).
 */

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

const { getLanguagePack, malayPack, genericPack } = require('../services/prompts/languagePacks');
const { TRANSLATION_SYSTEM_TEMPLATE } = require('../services/prompts/trinity/translation/core');

const fixtures = path.join(__dirname, 'fixtures');

// ── 1. Medan pack ─────────────────────────────────────────────────────────

test('TLR-1: malay pack membawa targetLanguageRules verbatim Owner', () => {
    assert.equal(typeof malayPack.targetLanguageRules, 'string');
    assert.ok(malayPack.targetLanguageRules.length > 0, 'rules mesti bukan string kosong');
    // Pin verbatim kandungan Owner (Mandat 2026-11-21).
    assert.ok(malayPack.targetLanguageRules.includes('natural Malaysian Malay'));
    assert.ok(malayPack.targetLanguageRules.includes('(tak, dah, boleh, kereta, telefon)'));
    assert.ok(malayPack.targetLanguageRules.includes('NEVER Indonesian (nggak, udah, bisa, mobil, ponsel)'));
    assert.ok(malayPack.targetLanguageRules.includes('"kita" if listener is included, "kami" if excluded'));
    assert.ok(malayPack.targetLanguageRules.includes('saya/awak, aku/kau, kinship terms'));
});

test('TLR-2: generic pack targetLanguageRules = string kosong (neutral 433-bahasa)', () => {
    assert.equal(genericPack.targetLanguageRules, '');
    assert.equal(getLanguagePack('Japanese').targetLanguageRules, '');
    assert.equal(getLanguagePack('Vietnamese').targetLanguageRules, '');
});

test('TLR-3: medan MONKEY lama kekal dibuang; specificRules tidak kembali', () => {
    for (const pack of [malayPack, genericPack]) {
        for (const field of [
            'honorificMatrix',
            'canonicalAddressMatrix',
            'creditsExample',
            'specificRules',
            'notLockedGuidance'
        ]) {
            assert.equal(pack[field], undefined, `${pack.code}.${field} mesti kekal dibuang`);
        }
    }
});

// ── 2. Templat official ───────────────────────────────────────────────────

test('TLR-4: templat official core.js TIDAK memakai token baharu (VERBATIM Owner)', () => {
    assert.ok(!TRANSLATION_SYSTEM_TEMPLATE.includes('${targetLanguageRules}'));
    // Token klasik kekal.
    assert.ok(TRANSLATION_SYSTEM_TEMPLATE.includes('${sourceLabel}'));
    assert.ok(TRANSLATION_SYSTEM_TEMPLATE.includes('${fewShot}'));
});

// ── 3. Enjin — interpolasi token ke-5 pada wayar eksperimen ───────────────

test('TLR-5: enjin menginterpolasi ${targetLanguageRules} (Malay → rules; lain → kosong)', () => {
    const TranslationEngine = require('../services/translationEngine');
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('../config/promptSandbox');

    const experimental =
        'X ${sourceLabel} -> ${targetLabel} ${targetLabelShort} RULES[${targetLanguageRules}] FS ${fewShot} END';
    // Override DIPASANG SEBELUM new — enjin snapshot pasangan efektif dalam
    // constructor (kontrak v3.38.0: satu pilihan per instance).
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: experimental,
        malayFewShot: 'FS',
        malayTargetLanguageRules: 'SBX-RULES-X'
    });
    let engine;
    try {
        engine = new TranslationEngine({}, 'gemini-2.5-flash', {}, { trinityMode: 'basic', trinityChannel: 'gemini' });
        engine.sourceLanguage = 'English';
        // createXmlBatchPrompt synchronous — memulangkan string system+BOUNDARY+user.
        const wire = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Malay', null, 1);
        assert.ok(wire.includes('RULES[SBX-RULES-X]'), 'Malay: rules eksperimen tersuntik');
        assert.ok(!wire.includes('${targetLanguageRules}'), 'sifar residu token pada wayar');

        // Sasaran generik: sandbox aktif tapi bukan Malay → rules pack generik
        // ('' — token digugurkan bersih, bukan bocor literal).
        const wireGeneric = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Japanese', null, 1);
        assert.ok(wireGeneric.includes('RULES[]'), 'generic: token digugurkan bersih (string kosong)');
        assert.ok(!wireGeneric.includes('${targetLanguageRules}'), 'generic: sifar residu token');
        assert.ok(!wireGeneric.includes('SBX-RULES-X'), 'rules eksperimen BM tidak bocor ke sasaran generik');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── 4. Resolver sandbox — medan ketiga + hash8 merangkumi rules ──────────

test('TLR-6: resolvePromptSandbox menerima malayTargetLanguageRules dan hash8 merangkumi rules', () => {
    const {
        resolvePromptSandbox,
        __setPromptSandboxForTests,
        __resetPromptSandboxForTests
    } = require('../config/promptSandbox');
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: 'T ${sourceLabel} ${targetLabel} ${fewShot}',
        malayFewShot: 'FS',
        malayTargetLanguageRules: 'RULES-X'
    });
    try {
        const out = resolvePromptSandbox({
            officialTemplate: 'OFFICIAL',
            officialMalayFewShot: 'OFF-FS',
            officialMalayTargetLanguageRules: 'OFF-RULES'
        });
        assert.equal(out.malayTargetLanguageRules, 'RULES-X');
        const crypto = require('node:crypto');
        const expected = crypto
            .createHash('sha256')
            // [USER-TEMPLATE v3.46.0] 4-tuple: userTemplate null (tiada medan).
            .update(JSON.stringify(['T ${sourceLabel} ${targetLabel} ${fewShot}', 'FS', 'RULES-X', null]), 'utf8')
            .digest('hex')
            .slice(0, 8);
        assert.equal(out.hash8, expected, 'hash8 = SHA-256([template, fewShot, rules, userTemplate]) 8-hex');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('TLR-7: [OPT-OUT 2026-11-21] rules null semasa eksperimen = TIDAK dihantar, bukan official', () => {
    const {
        resolvePromptSandbox,
        __setPromptSandboxForTests,
        __resetPromptSandboxForTests
    } = require('../config/promptSandbox');
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: 'T ${sourceLabel} ${targetLabel} ${fewShot}',
        malayFewShot: 'FS',
        malayTargetLanguageRules: null
    });
    try {
        const out = resolvePromptSandbox({
            officialTemplate: 'OFFICIAL',
            officialMalayFewShot: 'OFF-FS',
            officialMalayTargetLanguageRules: 'OFF-RULES'
        });
        // Kotak kosong dalam gelung eksperimen = rules digugurkan daripada
        // wayar — JANGAN fallback kepada teks rasmi (mandat Owner opt-out).
        assert.equal(out.malayTargetLanguageRules, '', 'null rules = string kosong (opt-out)');
        assert.equal(out.template, 'T ${sourceLabel} ${targetLabel} ${fewShot}');
        // Hash mengikut wire sebenar (rules = '') — kunci konsisten.
        const crypto = require('node:crypto');
        const expected = crypto
            .createHash('sha256')
            // [USER-TEMPLATE v3.46.0] 4-tuple: userTemplate null (tiada medan).
            .update(JSON.stringify(['T ${sourceLabel} ${targetLabel} ${fewShot}', 'FS', '', null]), 'utf8')
            .digest('hex')
            .slice(0, 8);
        assert.equal(out.hash8, expected, "hash8 mengikut wire sebenar (rules = '')");
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── 5. Live store — persist + sanitize + amaran placeholder ───────────────

test('TLR-8: validateRow menerima malayTargetLanguageRules dan memberi fieldErrors mesra', () => {
    const { validateRow } = require('../services/promptSandboxLiveStore');
    const ok = validateRow({
        enabled: true,
        translationSystemTemplate: 'T ${sourceLabel} ${targetLabel} ${fewShot}',
        malayFewShot: 'FS',
        malayTargetLanguageRules: 'RULES'
    });
    assert.equal(ok.fieldErrors.length, 0);

    const bad = validateRow({
        enabled: true,
        translationSystemTemplate: 'T ${sourceLabel} ${targetLabel} ${fewShot}',
        malayFewShot: 'FS',
        malayTargetLanguageRules: '   '
    });
    assert.ok(
        bad.fieldErrors.some((e) => e.field === 'malayTargetLanguageRules'),
        'rules kosong/whitespace = fieldError mesra'
    );
});

// ── 6. Fail UI — struktur panel ───────────────────────────────────────────

test('TLR-9: sandbox.html membawa kotak ke-3 + placeholder guide 5 token', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'sandbox.html'), 'utf8');
    assert.ok(html.includes('id="malayTargetLanguageRules"'), 'textarea kotak rules hadir');
    assert.ok(html.includes('${targetLanguageRules}</code> — target language rules'), 'guide menyenaraikan token ke-5');
    assert.ok(html.includes('id="rules-count"'), 'counter aksara kotak rules hadir');
    assert.ok(html.includes('id="rules-error"'), 'field-error kotak rules hadir');
});

test('TLR-10: sandbox-panel.js memasang wiring kotak rules — pra-isi panduan TIDAK mematikan opt-out', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'sandbox-panel.js'), 'utf8');
    for (const needle of [
        "'malayTargetLanguageRules'",
        "'rules-count'",
        "'rules-error'",
        'malayTargetLanguageRules:'
    ]) {
        assert.ok(js.includes(needle), `panel JS mesti memasang ${needle}`);
    }
    // [OPT-OUT 2026-11-21] Kontrak opt-out ialah pada NILAI: kotak kosong
    // eksplisit dihantar sebagai '' dan resolver mengekalkannya (U10).
    // [USER-TEMPLATE-PREFILL v3.47.0] Owner memutuskan kotak dipra-isi teks
    // rasmi sebagai panduan, jadi rujukan official DIHARAPKAN di sini —
    // tetapi panel mesti memilih nilai snapshot dahulu, bukan mengabaikannya.
    const saveBody = js.slice(
        js.indexOf('var payload = {'),
        js.indexOf('clearFeedback();', js.indexOf('var payload = {'))
    );
    assert.ok(
        /malayTargetLanguageRules:\s*elements\.malayTargetLanguageRules\.value \|\| null/.test(saveBody),
        'kotak kosong dihantar sebagai null (opt-out kekal), bukan diganti teks rasmi'
    );
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('./promptSandbox');
    try {
        __setPromptSandboxForTests({ enabled: true, malayTargetLanguageRules: '' });
        const { resolvePromptSandbox } = require('./promptSandbox');
        assert.equal(
            resolvePromptSandbox({
                officialTemplate: 'T',
                officialMalayFewShot: 'F',
                officialMalayTargetLanguageRules: 'R'
            }).malayTargetLanguageRules,
            '',
            'kotak kosong eksplisit → tiada rules (bukan kembali rasmi)'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('TLR-11: [OPT-OUT] enjin — sandbox aktif + rules null → token digugurkan, bukan rasmi', () => {
    const TranslationEngine = require('../services/translationEngine');
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('../config/promptSandbox');
    const experimental = 'X ${sourceLabel} RULES[${targetLanguageRules}] FS ${fewShot} END';
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: experimental,
        malayFewShot: 'FS',
        malayTargetLanguageRules: null // kotak kosong
    });
    let engine;
    try {
        engine = new TranslationEngine({}, 'gemini-2.5-flash', {}, { trinityMode: 'basic', trinityChannel: 'gemini' });
        engine.sourceLanguage = 'English';
        const wire = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Malay', null, 1);
        assert.ok(wire.includes('RULES[]'), 'kotak kosong → token digugurkan bersih');
        assert.ok(!wire.includes('${targetLanguageRules}'), 'sifar residu token');
        // Rules RASMI pack (319 aksara) TIDAK bocor masuk.
        const { malayPack } = require('../services/prompts/languagePacks');
        assert.ok(!wire.includes('natural Malaysian Malay'), 'teks rasmi pack tidak dihantar');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── 7. [LINE-COLLAPSE 2026-11-21 — Mandat Owner] Interpolasi adaptif ─────
// [v3.40.3 — Mandat Owner "level up"] Rujukan seksyen yang gugur dalam
// senarai bernombor turut dibuang + dinomborkan semula; baris kosong
// bertindih di persimpangan diratakan kepada satu.

test('TLR-12: token kosong bersendirian → SELURUH baris + header yatim lenyap', () => {
    const TranslationEngine = require('../services/translationEngine');
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('../config/promptSandbox');
    // Templat gaya Owner v2: token di bawah header seksyen sendiri.
    const experimental = [
        'You translate ${sourceLabel} into ${targetLabel}.',
        '### PRIORITY',
        '1. Structure 2. Meaning 3. Target-language rules 4. Style',
        '### TARGET-LANGUAGE RULES',
        '${targetLanguageRules}',
        '### STYLE',
        'Write naturally.',
        '### EXAMPLES',
        '${fewShot}',
        '### OUTPUT',
        'Return ONLY <answer>.'
    ].join('\n');
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: experimental,
        malayFewShot: 'FS-CONTENT',
        malayTargetLanguageRules: null // kotak kosong
    });
    let engine;
    try {
        engine = new TranslationEngine({}, 'gemini-2.5-flash', {}, { trinityMode: 'basic', trinityChannel: 'gemini' });
        engine.sourceLanguage = 'English';
        const wire = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Malay', null, 1);
        // (a) Header yatim + baris token lenyap sepenuhnya.
        assert.ok(!wire.includes('### TARGET-LANGUAGE RULES'), 'header yatim lenyap');
        assert.ok(!/${targetLanguageRules}/.test(wire), 'sifar residu token');
        // (b) Seksyen jiran kekal utuh + berturutan tanpa reruntuhan kosong.
        assert.ok(wire.includes('### STYLE'), 'seksyen STYLE kekal');
        assert.ok(wire.includes('Write naturally.'), 'isi STYLE kekal');
        assert.ok(wire.includes('FS-CONTENT'), 'few-shot diisi → dihantar');
        assert.ok(!/\n[ \t]*\n[ \t]*\n/.test(wire), 'tiada blok baris-kosong bertindih');
        // (d) [v3.40.3 — Mandat Owner "level up"] Rujukan seksyen gugur
        // dalam senarai bernombor PRIORITY turut dibuang + dinomborkan
        // semula ("4. Style" → "3. Style"; item "3. Target-language rules"
        // lenyap).
        assert.ok(!wire.includes('Target-language rules'), 'item senarai rujukan seksyen gugur lenyap');
        assert.ok(wire.includes('3. Style'), 'senarai dinomborkan semula');
        assert.ok(wire.includes('1. Structure'), 'item awal kekal');
        assert.ok(wire.includes('2. Meaning'), 'item tengah kekal');
        // (c) Baris kosong disengajakan di bahagian lain template kekal
        // (hanya reruntuhan pemadaman yang dirawat).
        assert.ok(wire.includes('Return ONLY <answer>.'), 'bahagian akhir kekal');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('TLR-13: token diisi → suntikan verbatim, TIADA pemadaman baris', () => {
    const TranslationEngine = require('../services/translationEngine');
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('../config/promptSandbox');
    const experimental = 'HEAD\n### RULES\n${targetLanguageRules}\nTAIL ${targetLanguageRules} END';
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: experimental,
        malayFewShot: 'FS',
        malayTargetLanguageRules: 'RULES-ACTIVE'
    });
    let engine;
    try {
        engine = new TranslationEngine({}, 'gemini-2.5-flash', {}, { trinityMode: 'basic', trinityChannel: 'gemini' });
        engine.sourceLanguage = 'English';
        const wire = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Malay', null, 1);
        assert.ok(wire.includes('### RULES'), 'header kekal bila diisi');
        assert.ok(wire.includes('RULES-ACTIVE'), 'suntikan verbatim');
        assert.ok(wire.includes('TAIL RULES-ACTIVE END'), 'kemunculan inline disuntik sama');
        assert.ok(wire.includes('HEAD'), 'struktur kekal');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('TLR-14: token kosong INLINE (bukan bersendirian) → digugurkan tanpa padam baris', () => {
    const TranslationEngine = require('../services/translationEngine');
    const { __setPromptSandboxForTests, __resetPromptSandboxForTests } = require('../config/promptSandbox');
    const experimental = 'PREFIX[${targetLanguageRules}] SUFFIX';
    __setPromptSandboxForTests({
        enabled: true,
        translationSystemTemplate: experimental,
        malayFewShot: 'FS',
        malayTargetLanguageRules: null
    });
    let engine;
    try {
        engine = new TranslationEngine({}, 'gemini-2.5-flash', {}, { trinityMode: 'basic', trinityChannel: 'gemini' });
        engine.sourceLanguage = 'English';
        const wire = engine.createXmlBatchPrompt('<s id="1">hello</s>', 'Malay', null, 1);
        assert.ok(wire.includes('PREFIX[] SUFFIX'), 'inline kosong: token digugurkan, baris kekal');
        assert.ok(!/${targetLanguageRules}/.test(wire), 'sifar residu token');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// fixtures helper (tidak wajib digunakan oleh suite lain)
if (!fs.existsSync(fixtures)) fs.mkdirSync(fixtures, { recursive: true });
