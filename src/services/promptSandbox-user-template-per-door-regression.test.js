/**
 * Prompt Sandbox User Template PER DOOR (E2) — red-first regression.
 *
 * Kontrak: `translationUserTemplate` ialah PETA per pintu
 * { gemini, openai, anthropic } yang boleh disunting seperti kotak system.
 * E2: envelope pintu juga boleh diubah melalui slot
 * ${subtitleInputOpen}/${subtitleInputClose} (Anthropic).
 *
 * Setiap wayar dipin satu-satu supaya tiada sambungan putus secara senyap:
 *   W1  resolver memilih templat pintu yang diminta
 *   W2  fallback rewrap: templat pintu FALLBACK, bukan pintu primer
 *   W3  pintu tidak dikenali → gemini (lalai)
 *   W4  hash merangkumi KETIGA-TIGA pintu
 *   W5  ubah satu pintu sahaja → hash dan cache key berubah
 *   W6  enjin: Gemini/OpenAI guna templat masing-masing
 *   W7  enjin: Anthropic guna templatnya + ${subtitleInputOpen}/${subtitleInputClose}
 *   W8  laluan lalai (peta null) kekal byte-identik dengan baseline 12 lorong
 *   W9  keserasian: string tunggal lama = satu templat untuk KETIGA-TIGA pintu
 *   W10 live store: pengesahan per pintu (slot wajib, senarai putih, sentinel)
 *   W11 live store: persist peta dan sanitize baris lama
 *   W12 cache key: hash8 dalam namespace cache ikut peta
 *   W13 route: GET/PUT/measure membawa peta dan pratonton 3 pintu
 *   W14 pratonton identik dengan enjin sebenar (sifar penyimpangan)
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
const baseline = require('./promptSandbox-user-lane-baseline.json');

const DOORS = ['gemini', 'openai', 'anthropic'];
const GEMINI_ANCHOR = (id) =>
    `Begin your output with the <answer> block, starting with the first entry <s id="${id}">.`;
const ANTHROPIC_ANCHOR = (id) =>
    `Write your answer inside a single <answer> block: one <s id="N"> per input id, same ids, same order, beginning with <s id="${id}">.`;
const DATA_SLOTS = '${sharedContext}${idManifest}${inputBlock}';
const GUIDE = {
    gemini: DATA_SLOTS,
    openai: DATA_SLOTS,
    anthropic: DATA_SLOTS
};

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
    const marker = '<<<SUBFABER_SYSTEM_USER_BOUNDARY>>>';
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

const official = {
    officialTemplate: 'OFFICIAL SYSTEM',
    officialMalayFewShot: 'OFFICIAL FEWSHOT',
    officialMalayTargetLanguageRules: 'OFFICIAL RULES'
};

test.afterEach(() => {
    __resetPromptSandboxForTests();
    liveStore.__resetLiveRowForTests();
});

// ── W1–W3: resolver memilih pintu ────────────────────────────────────────
test('W1: the resolver returns the template of the requested door', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: { ...GUIDE, anthropic: 'A ${idManifest} ${inputBlock}' }
        });
        assert.equal(resolvePromptSandbox(official).userTemplateFor('gemini'), DATA_SLOTS, 'gemini');
        assert.equal(resolvePromptSandbox(official).userTemplateFor('openai'), DATA_SLOTS, 'openai');
        assert.equal(
            resolvePromptSandbox(official).userTemplateFor('anthropic'),
            'A ${idManifest} ${inputBlock}',
            'anthropic'
        );
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('W2: a fallback rewrap uses the FALLBACK door template, not the primary one', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: {
                gemini: 'G ${idManifest} ${inputBlock}',
                openai: 'O ${idManifest} ${inputBlock}',
                anthropic: 'A ${idManifest} ${inputBlock}'
            }
        });
        // Enjin dibina untuk Gemini (pintu primer), tetapi rewrap berlaku untuk pintu fallback Anthropic.
        const engine = makeEngine('gemini', 'basic');
        const prompt = engine.createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1, 'anthropic');
        const user = userPart(prompt);
        assert.ok(user.includes('A '), 'templat Anthropic digunakan dalam rewrap');
        assert.ok(!user.includes('G '), 'templat Gemini (primer) tidak bocor ke rewrap fallback');
        assert.ok(user.includes(ANTHROPIC_ANCHOR(1)), 'anchor pintu fallback');
        assert.equal(countOccurrences(user, '<subtitle_input>'), 1, 'envelope pintu fallback');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('W3: an unknown door name falls back to the gemini template', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: { ...GUIDE, gemini: 'G ${idManifest} ${inputBlock}' }
        });
        assert.equal(resolvePromptSandbox(official).userTemplateFor('nope'), 'G ${idManifest} ${inputBlock}');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── W4–W5: hash ──────────────────────────────────────────────────────────
test('W4: the hash covers all three door templates (one hash8)', () => {
    const crypto = require('crypto');
    try {
        const map = { ...GUIDE, anthropic: 'A2 ${idManifest} ${inputBlock}' };
        __setPromptSandboxForTests({
            enabled: true,
            translationSystemTemplate: 'T',
            malayFewShot: 'F',
            malayTargetLanguageRules: 'R',
            translationUserTemplate: map
        });
        const out = resolvePromptSandbox(official);
        const expected = crypto
            .createHash('sha256')
            .update(
                JSON.stringify(['T', 'F', 'R', { gemini: map.gemini, openai: map.openai, anthropic: map.anthropic }]),
                'utf8'
            )
            .digest('hex')
            .slice(0, 8);
        assert.equal(out.hash8, expected, 'hash8 merangkumi ketiga-tiga pintu');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('W5: editing one door changes hash8 and the cache key', () => {
    try {
        // Kunci cache memilih templat ikut pintu konfigurasi (_ch-<door>), dan
        // hash dikira atas teks rasmi SEBENAR (sama seperti laluan produksi),
        // jadi ujian membandingkan kunci itu sendiri, bukan hash luaran.
        const config = { trinityChannel: 'gemini' };
        __setPromptSandboxForTests({ enabled: true, translationUserTemplate: { ...GUIDE } });
        const before = resolvePromptSandbox(official).userTemplateFor('gemini');
        const keyBefore = generateCacheKeys(config, 'tt1', 'Malay').baseKey;
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: { ...GUIDE, gemini: 'CHANGED ${idManifest} ${inputBlock}' }
        });
        const after = resolvePromptSandbox(official).userTemplateFor('gemini');
        const keyAfter = generateCacheKeys(config, 'tt1', 'Malay').baseKey;
        assert.notEqual(before, after, 'satu pintu berubah → templat berubah');
        assert.notEqual(keyBefore, keyAfter, 'cache key berubah');
        assert.ok(keyAfter.includes('universal-v7-sbx-'), 'namespace cache sandbox aktif');
        assert.match(keyAfter, /universal-v7-sbx-[0-9a-f]{8}_ch-gemini$/, 'namespace cache ikut hash8');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── W6–W7: enjin per pintu ──────────────────────────────────────────────
test('W6: Gemini and OpenAI use their own door templates', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: {
                gemini: 'G-ONLY ${idManifest} ${inputBlock}',
                openai: 'O-ONLY ${idManifest} ${inputBlock}',
                anthropic: 'A-ONLY ${idManifest} ${inputBlock}'
            }
        });
        const geminiUser = userPart(
            makeEngine('gemini', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        const openaiUser = userPart(
            makeEngine('openai', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        assert.ok(geminiUser.includes('G-ONLY'), 'gemini guna templat gemini');
        assert.ok(!geminiUser.includes('O-ONLY'), 'sifar bocor openai ke gemini');
        assert.ok(geminiUser.includes(GEMINI_ANCHOR(1)), 'anchor gemini');
        assert.ok(openaiUser.includes('O-ONLY'), 'openai guna templat openai');
        assert.ok(!openaiUser.includes('G-ONLY'), 'sifar bocor gemini ke openai');
        assert.ok(openaiUser.includes(GEMINI_ANCHOR(1)), 'anchor openai sama teks');
    } finally {
        __resetPromptSandboxForTests();
    }
});

test('W7: Anthropic uses its door template with ${subtitleInputOpen}/${subtitleInputClose} slots (E2)', () => {
    try {
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: {
                ...GUIDE,
                anthropic: '${subtitleInputOpen}${idManifest}${inputBlock}${subtitleInputClose}\n\n${anchorDirective}'
            }
        });
        const user = userPart(
            makeEngine('anthropic', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        // Header batch kekal di depan (templat ini tidak menyebut ${batchHeader}).
        assert.ok(
            user.includes('<subtitle_input>Required output ids'),
            'envelope buka dari slot, tanpa newline tambahan'
        );
        assert.ok(user.includes('</subtitle_input>'), 'envelope tutup dari slot');
        assert.equal(countOccurrences(user, '<subtitle_input>'), 1, 'satu envelope sahaja (tiada dwi-pembatas)');
        assert.ok(user.includes(ANTHROPIC_ANCHOR(1)), 'anchor anthropic');
        assert.equal(countOccurrences(user, '<subtitle_input>'), 1, 'envelope tepat sekali');

        // Envelope boleh diubah: bila slot diletakkan di HUJUNG (bukan
        // membalut data), envelope muncul di tempat Owner, bukan membalut data
        // (amaran, bukan blok).
        __setPromptSandboxForTests({
            enabled: true,
            translationUserTemplate: {
                ...GUIDE,
                anthropic:
                    '${idManifest}${inputBlock}\n\nENV:${subtitleInputOpen}${subtitleInputClose}\n\n${anchorDirective}'
            }
        });
        const bare = userPart(
            makeEngine('anthropic', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        assert.ok(bare.indexOf('<input>') < bare.indexOf('ENV:'), 'data input dahulu, envelope di tempat Owner');
        assert.ok(bare.includes('ENV:<subtitle_input></subtitle_input>'), 'envelope di tempat slot, satu sahaja');
        assert.ok(bare.includes('<input>'), 'data input kekal');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── W8: laluan lalai byte-identik ───────────────────────────────────────
test('W8: a null map keeps the default path byte-identical (12 lanes)', () => {
    for (const key of Object.keys(baseline)) {
        const [channel, mode, kind] = key.split('/');
        const engine = makeEngine(channel, mode);
        const prompt = engine.createXmlBatchPrompt(
            '<s id="1">Hello.</s>\n<s id="2">World.</s>',
            'Malay',
            null,
            2,
            kind === 'ctx' ? CONTEXT : null,
            0,
            1
        );
        assert.equal(userPart(prompt), baseline[key], `${key}: byte-identik`);
    }
});

// ── W9: keserasian baris lama (string tunggal) ─────────────────────────
test('W9: a legacy single-string template applies to all three doors', () => {
    try {
        __setPromptSandboxForTests({ enabled: true, translationUserTemplate: 'LEGACY ${idManifest} ${inputBlock}' });
        const out = resolvePromptSandbox(official);
        for (const door of DOORS) {
            assert.equal(out.userTemplateFor(door), 'LEGACY ${idManifest} ${inputBlock}', `${door}: templat lama`);
        }
        const user = userPart(
            makeEngine('anthropic', 'basic').createXmlBatchPrompt('<s id="1">Hello.</s>', 'Malay', null, 1, null, 0, 1)
        );
        assert.ok(user.includes('LEGACY'), 'enjin Anthropic guna templat lama');
    } finally {
        __resetPromptSandboxForTests();
    }
});

// ── W10–W11: live store ───────────────────────────────────────────────
test('W10: validateRow checks each door and names the door in the error', () => {
    const ok = liveStore.validateRow({ enabled: true, translationUserTemplate: { ...GUIDE } });
    assert.equal(ok.fieldErrors.length, 0, 'peta sah diterima');
    const missing = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: { ...GUIDE, openai: 'ONLY ${idManifest}' }
    });
    assert.ok(
        missing.fieldErrors.some((entry) => entry.field === 'translationUserTemplate' && entry.door === 'openai'),
        'ralat menamakan pintu openai'
    );
    const unknown = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: { ...GUIDE, gemini: '${idManifest} ${inputBlock} ${nope}' }
    });
    assert.ok(
        unknown.fieldErrors.some((entry) => entry.door === 'gemini'),
        'placeholder tidak dikenali per pintu'
    );
    // Sentinel boundary dalam templat pintu ditolak oleh live store (setiap
    // templat pintu disemak); resolver pula kekal verbatim untuk subtitle
    // (U6: data tersuntik tidak diinterpretasi).
    const sentinel = liveStore.validateRow({
        enabled: true,
        translationUserTemplate: {
            ...GUIDE,
            anthropic:
                '<subtitle_input>${idManifest}${inputBlock}</subtitle_input> ' + '<<<SUBFABER_SYSTEM_USER_BOUNDARY>>>'
        }
    });
    assert.ok(
        sentinel.fieldErrors.some(
            (entry) =>
                entry.field === 'translationUserTemplate.anthropic' && entry.code === 'boundary_sentinel_forbidden'
        ),
        'sentinel per pintu ditolak'
    );
});

test('W11: saveLiveRow persists the map and sanitizeRow keeps legacy rows valid', async () => {
    const store = new Map();
    liveStore.__resetLiveRowForTests();
    // Adapter ditetapkan SEBELUM sebarang save/read supaya tiada promise
    // produksi di-cache dari laluan lain dalam proses ujian yang sama.
    liveStore.__setAdapterForTests({
        get: async (key) => (store.has(key) ? store.get(key) : null),
        set: async (key, value) => store.set(key, value),
        delete: async (key) => store.delete(key)
    });
    const map = { ...GUIDE, anthropic: 'A ${idManifest} ${inputBlock}' };
    const saved = await liveStore.saveLiveRow({ enabled: true, translationUserTemplate: map });
    assert.deepEqual(saved.translationUserTemplate, map, 'peta dipersist');
    assert.deepEqual(liveStore.getLiveRow().translationUserTemplate, map, 'snapshot disegerakkan');

    // Baris lama: string tunggal (v3.46/3.47) kekal sah dan terbaca sebagai peta penuh.
    liveStore.__setLiveRowForTests({ enabled: true, translationUserTemplate: 'OLD ${idManifest} ${inputBlock}' });
    const legacy = liveStore.getLiveRow().translationUserTemplate;
    assert.equal(legacy.gemini, 'OLD ${idManifest} ${inputBlock}', 'lama → gemini');
    assert.equal(legacy.openai, 'OLD ${idManifest} ${inputBlock}', 'lama → openai');
    assert.equal(legacy.anthropic, 'OLD ${idManifest} ${inputBlock}', 'lama → anthropic');
    liveStore.__resetLiveRowForTests();
});

// ── W13–W14: route + pratonton ────────────────────────────────────────
test('W13: the config snapshot carries the per-door map and a 3-door preview', async () => {
    const { registerSandboxRoutes } = require('../routes/sandboxRoutes');
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const { res } = await dispatch(app, 'get', '/api/sandbox/config', { headers: { 'x-sandbox-key': ADMIN_KEY } });
        assert.equal(res.statusCode, 200);
        const body = res.body;
        assert.equal(typeof body.translationUserTemplate, 'object', 'peta per pintu dipulangkan');
        for (const door of DOORS) {
            assert.equal(typeof body.translationUserTemplate[door], 'string', `${door}: templat hadir`);
        }
        assert.ok(body.userTemplatePreview && typeof body.userTemplatePreview === 'object', 'pratonton hadir');
        for (const door of DOORS) {
            assert.equal(typeof body.userTemplatePreview[door], 'string', `${door}: pratonton hadir`);
        }
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('W14: the server preview is identical to the real engine output for each door', async () => {
    const { registerSandboxRoutes } = require('../routes/sandboxRoutes');
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const { res } = await dispatch(app, 'get', '/api/sandbox/config', { headers: { 'x-sandbox-key': ADMIN_KEY } });
        for (const door of DOORS) {
            // Batch contoh SAMA seperti pratonton server (dua entri).
            const engineUser = userPart(
                makeEngine(door, 'basic').createXmlBatchPrompt(
                    '<s id="1">Hello.</s>\n<s id="2">World.</s>',
                    'Malay',
                    null,
                    2,
                    null,
                    0,
                    1
                )
            );
            assert.equal(
                res.body.userTemplatePreview[door],
                engineUser,
                `${door}: pratonton mesti sama dengan enjin sebenar (sifar penyimpangan)`
            );
        }
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

// ── W15: kos pratonton + limiter (#7) ─────────────────────────────────
test('W15: GET and POST /preview agree for the saved row, and /preview honours the draft', async () => {
    const { registerSandboxRoutes } = require('../routes/sandboxRoutes');
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        // Satu resolver yang diselesaikan: GET dan /preview mesti sepadan.
        const config = await dispatch(app, 'get', '/api/sandbox/config', { headers: { 'x-sandbox-key': ADMIN_KEY } });
        const preview = await dispatch(app, 'post', '/api/sandbox/preview', {
            headers: { 'x-sandbox-key': ADMIN_KEY },
            body: {}
        });
        assert.equal(preview.res.statusCode, 200);
        for (const door of DOORS) {
            assert.equal(
                preview.res.body.preview[door],
                config.res.body.userTemplatePreview[door],
                `${door}: pratonton /preview = pratonton snapshot (satu laluan enjin)`
            );
        }
        // Draf menghormati pintu yang dipilih sahaja.
        const draft = await dispatch(app, 'post', '/api/sandbox/preview', {
            headers: { 'x-sandbox-key': ADMIN_KEY },
            body: { translationUserTemplate: { ...GUIDE, anthropic: 'DRAFT ${idManifest} ${inputBlock}' } }
        });
        assert.ok(draft.res.body.preview.anthropic.includes('DRAFT'), 'draf Anthropic dipakai');
        assert.ok(!draft.res.body.preview.gemini.includes('DRAFT'), 'pintu lain tidak terjejas');
        // Kunci wajib.
        const unauthorized = await dispatch(app, 'post', '/api/sandbox/preview', { body: {} });
        assert.equal(unauthorized.res.statusCode, 401, 'tanpa kunci → 401');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

// ── Harness route minimum (pola sandbox-routes-regression.test.js) ────
const ADMIN_KEY = 'test-sandbox-admin-key';

function baseDeps() {
    return {
        log: { info() {}, warn() {}, error() {} },
        setNoStore() {},
        packageVersion: 'test'
    };
}

function makeApp() {
    const routes = [];
    return {
        get: (path, handler) => routes.push({ method: 'get', path, handler }),
        put: (path, handler) => routes.push({ method: 'put', path, handler }),
        post: (path, handler) => routes.push({ method: 'post', path, handler }),
        __routes: routes
    };
}

async function dispatch(app, method, url, { headers = {}, body = null } = {}) {
    const route = app.__routes.find((entry) => entry.method === method && entry.path === url);
    assert.ok(route, `route ${method.toUpperCase()} ${url} mesti wujud`);
    const req = { method: method.toUpperCase(), url, headers, body };
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
        send(payload) {
            this.body = payload;
            return this;
        },
        sendStatus(code) {
            this.statusCode = code;
            return this;
        },
        set() {
            return this;
        },
        setHeader() {
            return this;
        },
        getHeader() {
            return undefined;
        },
        removeHeader() {},
        end() {}
    };
    await route.handler(req, res);
    return { req, res };
}
