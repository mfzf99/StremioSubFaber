/**
 * Prompt Sandbox SYSTEM lane wire audit (v3.49.0).
 *
 * Tujuan: buktikan SETIAP wayar lorong system bersambung, satu demi satu,
 * dengan tingkah laku yang benar-benar dikuatkuasakan (bukan andaian).
 *
 *   S1  ${sourceLabel} kosong → token diganti dengan teks lalai
 *       'the source language' (bukan kekal kosong)
 *   S2  ${targetLabelShort} membawa bentuk PENDEK, bukan label penuh
 *   S3  satu laluan: ${...} dalam teks tersuntik (fewShot/rules) tidak
 *       diinterpretasi semula
 *   S4  medan system null (kotak dikosongkan) → teks rasmi dipulihkan
 *   S5  setiap medan bebas: medan rosak tidak menjatuhkan rakan yang sihat
 *   S6  rules: kotak kosong = opt-out; kotak berisi = teks kotak
 *   S7  hash8 merangkumi rules DAN user template
 *   S8  UI: kotak system/few-shot dipra-isi teks rasmi dan dihantar semula
 *       dalam PUT
 *   S9  medan yang tidak dikenali dalam baris live diabaikan (sifar bocor)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.ENTRY_CACHE_SIZE = '100';

const TranslationEngine = require('./translationEngine');
const {
    resolvePromptSandbox,
    __setPromptSandboxForTests,
    __resetPromptSandboxForTests
} = require('../config/promptSandbox');
const liveStore = require('./promptSandboxLiveStore');
const { SUBFABER_PROMPT_BOUNDARY } = require('./utils/structuredPrompt');

const OFFICIAL = {
    officialTemplate: 'OFFICIAL ${sourceLabel} ${targetLabel} ${targetLabelShort} ${fewShot} ${targetLanguageRules}',
    officialMalayFewShot: 'OFFICIAL-FS',
    officialMalayTargetLanguageRules: 'OFFICIAL-RULES'
};

function makeEngine(channel = 'gemini') {
    const dummyProvider = {
        translateSubtitle: async () => '',
        streamTranslateSubtitle: async () => '',
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(
        dummyProvider,
        'gemini-2.5-flash',
        {},
        { trinityChannel: channel, trinityMode: 'basic' }
    );
    engine.sourceLanguage = 'English';
    return engine;
}

function systemPart(prompt) {
    const index = String(prompt).indexOf(SUBFABER_PROMPT_BOUNDARY);
    assert.ok(index >= 0, 'prompt mesti mengandungi sentinel boundary');
    return String(prompt).slice(0, index);
}

test.afterEach(() => {
    __resetPromptSandboxForTests();
    liveStore.__resetLiveRowForTests();
});

// ── S1: label kosong → teks lalai ───────────────────────────────────────
test('S1: an empty or undefined source label is replaced by the default text, never left empty', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'FROM[${sourceLabel}] TO[${targetLabel}]'
        });
        for (const value of ['', undefined, null]) {
            const engine = makeEngine();
            engine.sourceLanguage = value;
            const system = systemPart(engine.createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1));
            assert.ok(
                system.includes('FROM[the source language]'),
                `source label ${JSON.stringify(value)} → teks lalai`
            );
            assert.ok(!system.includes('FROM[]'), 'token tidak boleh kekal kosong');
        }
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S2: targetLabelShort bentuk pendek ──────────────────────────────────
test('S2: ${targetLabelShort} carries the short target form, not the full label', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'FULL[${targetLabel}] SHORT[${targetLabelShort}]'
        });
        const system = systemPart(makeEngine().createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1));
        const full = system.match(/FULL\[([^\]]*)\]/)?.[1];
        const short = system.match(/SHORT\[([^\]]*)\]/)?.[1];
        assert.ok(full, 'label penuh hadir');
        assert.ok(short, 'label pendek hadir');
        assert.ok(short.length <= full.length, 'bentuk pendek tidak lebih panjang daripada penuh');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S3: satu laluan ────────────────────────────────────────────────────
test('S3: ${...} inside injected system values is not interpreted again', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'FS[${fewShot}] TL[${targetLabel}]',
            malayFewShot: 'literal ${targetLabel} stays'
        });
        const system = systemPart(makeEngine().createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1));
        assert.ok(system.includes('FS[literal ${targetLabel} stays]'), 'fewShot disuntik verbatim');
        assert.equal(system.split('TL[').length - 1, 1, 'tiada token tambahan dihasilkan');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S4: medan null → rasmi ────────────────────────────────────────────
test('S4: a null system field restores the official text', () => {
    try {
        __setPromptSandboxForTests({ enabled: true, translationSystemTemplate: 'EXPERIMENT' });
        assert.equal(resolvePromptSandbox(OFFICIAL).template, 'EXPERIMENT', 'eksperimen aktif');
        __setPromptSandboxForTests({ enabled: true, translationSystemTemplate: null });
        assert.equal(resolvePromptSandbox(OFFICIAL).template, OFFICIAL.officialTemplate, 'null → rasmi semula');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S5: medan bebas ───────────────────────────────────────────────────
test('S5: one broken field never takes a healthy field down with it', () => {
    try {
        __setPromptSandboxForTests({ enabled: true, translationSystemTemplate: 12345, malayFewShot: 'HEALTHY FS' });
        const out = resolvePromptSandbox(OFFICIAL);
        assert.equal(out.template, OFFICIAL.officialTemplate, 'medan rosak → rasmi');
        assert.equal(out.malayFewShot, 'HEALTHY FS', 'rakan sihat kekal dipakai');
        assert.ok(
            out.reasons.some((reason) => /translationSystemTemplate/.test(reason)),
            'reason dinamakan'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S6: rules opt-out ──────────────────────────────────────────────────
test('S6: an empty rules box is an opt-out, a filled one is sent verbatim', () => {
    try {
        __setPromptSandboxForTests({ enabled: true, malayTargetLanguageRules: '' });
        assert.equal(resolvePromptSandbox(OFFICIAL).malayTargetLanguageRules, '', 'kosong → opt-out');
        __setPromptSandboxForTests({ enabled: true, malayTargetLanguageRules: 'MY RULES' });
        assert.equal(resolvePromptSandbox(OFFICIAL).malayTargetLanguageRules, 'MY RULES', 'isi → verbatim');
        __setPromptSandboxForTests({ enabled: false });
        assert.equal(
            resolvePromptSandbox(OFFICIAL).malayTargetLanguageRules,
            OFFICIAL.officialMalayTargetLanguageRules,
            'sandbox off → rasmi'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S7: hash merangkumi rules + user template ─────────────────────────
test('S7: hash8 changes when rules or the user template change', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R1'
        });
        const a = resolvePromptSandbox(OFFICIAL).hash8;
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R2'
        });
        const b = resolvePromptSandbox(OFFICIAL).hash8;
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R1',
            translationUserTemplate: 'U ${idManifest} ${inputBlock}'
        });
        const c = resolvePromptSandbox(OFFICIAL).hash8;
        assert.notEqual(a, b, 'rules berubah → hash berubah');
        assert.notEqual(a, c, 'user template berubah → hash berubah');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── S8: UI system boxes ──────────────────────────────────────────────
test('S8: the panel pre-fills the system/few-shot boxes and sends them back on save', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'sandbox-panel.js'), 'utf8');
    assert.ok(
        /translationSystemTemplate\.value\s*=\s*[\s\S]{0,200}officialTemplate/.test(js),
        'kotak system: nilai tersimpan ATAU teks rasmi'
    );
    assert.ok(
        /malayFewShot\.value\s*=\s*[\s\S]{0,160}officialMalayFewShot/.test(js),
        'kotak few-shot: nilai tersimpan ATAU teks rasmi'
    );
    assert.ok(/translationSystemTemplate:\s*elements\.translationSystemTemplate\.value/.test(js), 'PUT membawa system');
    assert.ok(/malayFewShot:\s*elements\.malayFewShot\.value/.test(js), 'PUT membawa few-shot');
    assert.ok(/malayTargetLanguageRules:\s*elements\.malayTargetLanguageRules\.value/.test(js), 'PUT membawa rules');
    // [v3.52.0] Satu takrifan sahaja: salinan kedua menang secara senyap.
    for (const declaration of [
        /var GEMINI_KEY_STORAGE\s*=/g,
        /function readGeminiKey\s*\(/g,
        /function storeGeminiKey\s*\(/g
    ]) {
        const count = (js.match(declaration) || []).length;
        assert.equal(count, 1, `tepat satu takrifan untuk ${declaration.source}`);
    }
});

// ── S9: medan tidak dikenali diabaikan ────────────────────────────────
test('S9: an unknown field in a live row is ignored by the sanitizer (no leak)', () => {
    liveStore.__setLiveRowForTests({ enabled: true, translationSystemTemplate: 'T', unknownWire: 'SHOULD NOT LEAK' });
    const row = liveStore.getLiveRow();
    assert.ok(!JSON.stringify(row).includes('SHOULD NOT LEAK'), 'medan tidak dikenali tidak bocor');
    liveStore.__resetLiveRowForTests();
});
