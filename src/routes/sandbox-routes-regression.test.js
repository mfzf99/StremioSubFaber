/**
 * Sandbox Routes Regression — Fasa 1 Panel Visual (v3.39.0, red-first)
 *
 * Ujian kontrak `src/routes/sandboxRoutes.js` — pengesahan Owner, kod ralat,
 * dan bentuk respons (mock Express ringkas; sifar rangkaian):
 *   SBX-API-1  Pendaftaran: registerSandboxRoutes(app, deps) fail-fast.
 *   SBX-API-2  GET /sandbox: shell awam tanpa auth; no-store; versi aset diganti.
 *   SBX-API-3  Auth: tanpa kunci / salah → 401; env tidak di-set → 503
 *               sandbox_admin_key_not_configured; betul → 200 { ok, source }.
 *   SBX-API-4  Kunci TIDAK diterima melalui query string (hanya header).
 *   SBX-API-5  GET /api/sandbox/config: sentiasa memulangkan officialTemplate +
 *               officialMalayFewShot (v3.37.0) bersama nilai aktif (pengetatan
 *               Owner #2 — kotak UI sentiasa terisi penuh).
 *   SBX-API-6  PUT config: 400 medan (enabled bukan boolean / sentinel / kosong /
 *               saiz) dengan fieldErrors[]; 200 bahagia membawa warnings[]
 *               placeholder-missing mesra; snapshot disegerakkan SEBELUM 200
 *               (pengetatan Owner #1 — refreshRow dipanggil dalam pengendali).
 *   SBX-API-7  POST /reset: 200 { reset:true } → baris dipadam + snapshot
 *               disegerakkan; 503 storage bila adapter gagal.
 *   SBX-API-8  Semua respons sandbox: no-store; tiada nilai kunci dalam mana-mana
 *               respons/log; 401 tidak membocorkan sama ada kunci hampir betul.
 */

const test = require('node:test');
const assert = require('node:assert');

const { registerSandboxRoutes } = require('./sandboxRoutes');
const { SUBFABER_PROMPT_BOUNDARY } = require('../services/utils/structuredPrompt');
const {
    __setLiveRowForTests,
    __resetLiveRowForTests,
    __setAdapterForTests
} = require('../services/promptSandboxLiveStore');
const { __setTestContextForTests, promptSandboxConfig } = require('../config/promptSandbox');

const ADMIN_KEY = 'sbx-test-admin-key-0123456789';

function makeRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        setHeader(k, v) {
            this.headers[k.toLowerCase()] = v;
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
        sendFile() {
            this.body = '<file>';
            return this;
        },
        redirect() {
            this.statusCode = 302;
            return this;
        }
    };
    return res;
}

function makeApp() {
    const routes = [];
    return {
        routes,
        get(path, ...handlers) {
            routes.push({ method: 'get', path, handlers });
        },
        post(path, ...handlers) {
            routes.push({ method: 'post', path, handlers });
        },
        put(path, ...handlers) {
            routes.push({ method: 'put', path, handlers });
        },
        use(..._args) {
            /* middleware mounting — tidak dipakai dalam harness */
        }
    };
}

async function dispatch(app, method, path, { headers = {}, query = {}, body = null } = {}) {
    const route = app.routes.find((r) => r.method === method && r.path === path);
    if (!route) throw new Error(`route not found: ${method} ${path}`);
    const req = { headers, query, body: body || {}, params: {} };
    const res = makeRes();
    for (const handler of route.handlers) {
        await new Promise((resolve, reject) => {
            const p = handler(req, res, (err) => (err ? reject(err) : resolve()));
            if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
    }
    return { req, res };
}

function baseDeps() {
    return {
        log: {
            info: () => {},
            warn: () => {},
            error: () => {},
            debug: () => {}
        },
        setNoStore: (res) => res.setHeader('Cache-Control', 'no-store, must-revalidate'),
        respondStorageUnavailable: (res) => {
            res.status(503).json({ error: 'storage_unavailable' });
            return true;
        },
        packageVersion: '3.39.0-test'
    };
}

function authHeaders() {
    return { 'x-sandbox-key': ADMIN_KEY };
}

function makeFakeAdapter() {
    const store = new Map();
    return {
        store,
        calls: [],
        async get(key, type) {
            this.calls.push(['get', key, type]);
            const id = `${type}:${key}`;
            return store.has(id) ? JSON.parse(JSON.stringify(store.get(id))) : null;
        },
        async set(key, value, type, ttl) {
            this.calls.push(['set', key, type, ttl]);
            store.set(`${type}:${key}`, JSON.parse(JSON.stringify(value)));
            return true;
        },
        async delete(key, type) {
            this.calls.push(['delete', key, type]);
            store.delete(`${type}:${key}`);
            return true;
        }
    };
}

test('SBX-API-1: registerSandboxRoutes fail-fast tanpa app/deps', () => {
    assert.throws(() => registerSandboxRoutes(null, baseDeps()), /app instance/);
    const app = makeApp();
    assert.throws(() => registerSandboxRoutes(app, { ...baseDeps(), log: null }), /dependencies/i);
});

test('SBX-API-2: GET /sandbox — shell awam, no-store, versi aset diganti', async () => {
    const prev = process.env.SANDBOX_ADMIN_KEY;
    process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const { res } = await dispatch(app, 'get', '/sandbox');
    try {
        assert.ok([200, 500].includes(res.statusCode), `status shell: ${res.statusCode}`);
        assert.equal(res.headers['cache-control'], 'no-store, must-revalidate', 'shell no-store');
        const html = typeof res.body === 'string' ? res.body : '';
        assert.ok(!html.includes('__SBX_ASSET_VERSION__'), 'placeholder versi diganti sepenuhnya');
        // Fasa 1: fail Kimi belum wujud → shell fallback; Fasa 2 akan membawa
        // versi pakej terbenam pada aset. Terima kedua-dua keadaan.
        assert.ok(
            html.includes('3.39.0-test') || html.includes('Fasa 2'),
            'shell fallback Fasa 1 ATAU versi pakej terbenam'
        );
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-3: auth — 503 tanpa env; 401 kunci salah; 200 kunci betul', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());

    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        delete process.env.SANDBOX_ADMIN_KEY;
        const missing = await dispatch(app, 'post', '/api/sandbox/auth', { headers: authHeaders() });
        assert.equal(missing.res.statusCode, 503, 'env tidak di-set → 503');
        assert.equal(missing.res.body.error, 'sandbox_admin_key_not_configured');
        assert.equal(missing.res.headers['cache-control'], 'no-store, must-revalidate');

        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const wrong = await dispatch(app, 'post', '/api/sandbox/auth', { headers: { 'x-sandbox-key': 'salah-total' } });
        assert.equal(wrong.res.statusCode, 401, 'kunci salah → 401');
        assert.equal(wrong.res.body.error, 'invalid_key');
        assert.ok(!JSON.stringify(wrong.res.body).includes('salah-total'), '401 tidak echo kunci');

        const ok = await dispatch(app, 'post', '/api/sandbox/auth', { headers: authHeaders() });
        assert.equal(ok.res.statusCode, 200);
        assert.equal(ok.res.body.ok, true);
        assert.ok(['redis', 'file'].includes(ok.res.body.source), 'source dipulangkan');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-4: kunci dalam query string TIDAK diterima', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const viaQuery = await dispatch(app, 'get', '/api/sandbox/config', {
            query: { key: ADMIN_KEY },
            headers: {}
        });
        assert.equal(viaQuery.res.statusCode, 401, 'kunci query string → ditolak (401)');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-5: GET config sentiasa membawa officialTemplate + officialMalayFewShot terisi penuh', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        // Baris live hanya malayFewShot — System Prompt kotak mesti tetap terisi official.
        __setLiveRowForTests({ enabled: true, translationSystemTemplate: null, malayFewShot: 'LIVE F' });
        const { res } = await dispatch(app, 'get', '/api/sandbox/config', { headers: authHeaders() });
        assert.equal(res.statusCode, 200);
        const b = res.body;
        assert.ok(b.officialTemplate && b.officialTemplate.length > 50, 'officialTemplate (v3.37.0) sentiasa hadir');
        assert.ok(
            b.officialTemplate.includes('professional Netflix subtitle translator.'),
            'officialTemplate = teks rasmi sebenar'
        );
        assert.ok(
            b.officialMalayFewShot && b.officialMalayFewShot.includes('<bad_textbook>'),
            'officialMalayFewShot rasmi hadir'
        );
        assert.equal(b.translationSystemTemplate, null, 'medan aktif null dipulangkan apa adanya');
        assert.equal(b.malayFewShot, 'LIVE F');
        assert.equal(b.enabled, true);
        assert.equal(b.active, true);
        assert.ok(/^[0-9a-f]{8}$/.test(b.hash8), 'hash8 aktif hadir');
        assert.ok(Array.isArray(b.reasons));
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
    }
});

test('SBX-API-6: PUT config — 400 medan, warnings placeholder, snapshot segerak sebelum 200', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        __resetLiveRowForTests();
        const adapter = makeFakeAdapter();
        __setAdapterForTests(adapter);

        // (a) enabled bukan boolean → 400 fieldErrors.
        const badEnabled = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: 'on', translationSystemTemplate: null, malayFewShot: null }
        });
        assert.equal(badEnabled.res.statusCode, 400);
        assert.ok(badEnabled.res.body.fieldErrors.some((f) => f.field === 'enabled'));

        // (b) sentinel → 400 kod khusus.
        const sentinel = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: `X ${SUBFABER_PROMPT_BOUNDARY}`, malayFewShot: null }
        });
        assert.equal(sentinel.res.statusCode, 400);
        assert.ok(
            sentinel.res.body.fieldErrors.some((f) => f.code === 'boundary_sentinel_forbidden'),
            'kod sentinel mesra frontend'
        );

        // (c) Saiz besar → 400 (medan terlalu besar).
        const big = 'x'.repeat(50001);
        const tooBig = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: big, malayFewShot: null }
        });
        assert.equal(tooBig.res.statusCode, 400);

        // (d) Bahagia + warning placeholder tertinggal (bukan ralat — mesej mesra).
        const saved = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: 'TEKS TANPA PLACEHOLDER SAMA SEKALI', malayFewShot: null }
        });
        assert.equal(saved.res.statusCode, 200, 'save tanpa placeholder tetap diterima');
        assert.equal(saved.res.body.saved, true);
        assert.ok(
            saved.res.body.warnings.some((w) => w.code === 'placeholder_missing'),
            'warning mesra placeholder wajib hadir'
        );
        // Pengetatan Owner #1: snapshot disegerakkan DALAM pengendali sebelum 200 —
        // resolve() selepas respons mesti melihat teks baharu tanpa refresh manual.
        const { resolvePromptSandbox } = require('../config/promptSandbox');
        const eff = resolvePromptSandbox({ officialTemplate: 'OFF', officialMalayFewShot: 'OFF-F' });
        assert.equal(eff.template, 'TEKS TANPA PLACEHOLDER SAMA SEKALI', 'snapshot selepas 200 sudah baru');

        // (e) [v3.39.2] Teks dengan SEMUA placeholder rasmi ${...} → TIADA
        // amaran placeholder (pembetulan tersalah-lapor: dahulu bentuk ${...}
        // sah disalahlaporkan hilang; pengesan kini menyemak ${...} tunggal).
        const withPlaceholders = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: {
                enabled: true,
                translationSystemTemplate: 'TEXT ${sourceLabel} -> ${targetLabel} ${targetLabelShort} ${fewShot}',
                malayFewShot: null
            }
        });
        assert.equal(withPlaceholders.res.statusCode, 200, 'save dengan ${...} diterima');
        assert.equal(
            withPlaceholders.res.body.warnings.filter((w) => w.code === 'placeholder_missing').length,
            0,
            'placeholder ${...} lengkap pada templat → sifar amaran pada medan templat'
        );

        // (e) 401 tanpa kunci pada PUT.
        const unauth = await dispatch(app, 'put', '/api/sandbox/config', {
            body: { enabled: true, translationSystemTemplate: 'X', malayFewShot: null }
        });
        assert.equal(unauth.res.statusCode, 401);
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
        __setAdapterForTests(null);
    }
});

test('SBX-API-7: POST /reset — baris dipadam + snapshot segerak; 503 bila storan gagal', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    const failing = {
        async get() {
            throw new Error('redis down');
        },
        async set() {
            throw new Error('redis down');
        },
        async delete() {
            throw new Error('redis down');
        }
    };
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        const adapter = makeFakeAdapter();
        __setAdapterForTests(adapter);
        __resetLiveRowForTests();
        // Baris diisi melalui ADAPTER (bukan __setLiveRowForTests — suntikan
        // itu memintas pemadaman snapshot) supaya reset menghapus baris sebenar.
        const { StorageAdapter: SA } = require('../storage');
        adapter.store.set(`${SA.CACHE_TYPES.SESSION}:sandbox:prompt-config`, {
            schema: 1,
            enabled: true,
            translationSystemTemplate: 'ROW',
            malayFewShot: null,
            savedAt: new Date().toISOString()
        });

        const ok = await dispatch(app, 'post', '/api/sandbox/reset', { headers: authHeaders() });
        assert.equal(ok.res.statusCode, 200, 'reset lalai berjaya');
        assert.equal(ok.res.body.reset, true);
        // Pin tingkah-laku gate (bukan nilai literal fail — preseden v3.38.0
        // SBX-1/SBX-2): reset memadam baris Redis dan KEMBALI kepada keadaan
        // konfigurasi fail, apa pun keadaannya (eksperimen GitHub aktif atau lalai).
        const fileActive = promptSandboxConfig.enabled === true;
        assert.equal(ok.res.body.effective.source, 'file', 'selepas reset sumber kembali ke fail');
        assert.equal(ok.res.body.effective.active, fileActive, 'selepas reset aktif selari dengan fail');
        assert.equal(ok.res.body.effective.hash8 === null, !fileActive, 'hash8 selari dengan keadaan fail');
        assert.equal(ok.res.body.effective.translationSystemTemplate, null, 'baris Redis dipadam sepenuhnya');

        // Reset saat storan gagal → 503 storage_unavailable (fail-closed jelas).
        __setAdapterForTests(failing);
        const fail = await dispatch(app, 'post', '/api/sandbox/reset', { headers: authHeaders() });
        assert.equal(fail.res.statusCode, 503);
        assert.equal(fail.res.body.error, 'storage_unavailable');

        // [AUDIT v3.56.0] Simpan/padaman DITOLAK adapter (false, bukan lontaran)
        // mesti → 503, bukan 200 palsu.respondStorageUnavailable yang tidak
        // menulis respons (ralat bukan storan-tidak-sedia) mesti jatuh ke 503
        // tempatan — permintaan tidak boleh tergantung tanpa respons.
        const rejecting = { ...makeFakeAdapter(), set: async () => false, delete: async () => false };
        __setAdapterForTests(rejecting);
        const putRejected = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: 'NOT PERSISTED', malayFewShot: null }
        });
        assert.equal(putRejected.res.statusCode, 503, 'set(false) → 503, bukan 200 "saved"');
        assert.equal(putRejected.res.body.error, 'storage_unavailable');
        const resetRejected = await dispatch(app, 'post', '/api/sandbox/reset', { headers: authHeaders() });
        assert.equal(resetRejected.res.statusCode, 503, 'delete(false) → 503, bukan "reset" palsu');
        const noWrite = makeApp();
        registerSandboxRoutes(noWrite, { ...baseDeps(), respondStorageUnavailable: () => false });
        const fallback = await dispatch(noWrite, 'post', '/api/sandbox/reset', { headers: authHeaders() });
        assert.equal(fallback.res.statusCode, 503, 'respond=false → 503 ditulis oleh laluan');
        assert.equal(fallback.res.body.error, 'storage_unavailable');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
        __setAdapterForTests(null);
    }
});

test('SBX-API-9: dua PUT berulang pada templat rasmi → warnings sentiasa kosong', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        __setAdapterForTests(makeFakeAdapter());
        __resetLiveRowForTests();
        const { TRANSLATION_SYSTEM_TEMPLATE } = require('../services/prompts/trinity/translation/core');
        const body = {
            enabled: true,
            translationSystemTemplate: TRANSLATION_SYSTEM_TEMPLATE,
            malayFewShot: null
        };
        for (let call = 1; call <= 2; call++) {
            const saved = await dispatch(app, 'put', '/api/sandbox/config', { headers: authHeaders(), body });
            assert.equal(saved.res.statusCode, 200, `panggilan ${call} diterima`);
            assert.deepEqual(saved.res.body.warnings, [], `panggilan ${call} tidak menghasilkan amaran`);
        }
        // Control yang mengasingkan Owner false-positive: sourceLabel hadir
        // walaupun fewShot dan targetLabelShort sengaja tiada.
        body.translationSystemTemplate =
            '1. Translate the text inside each <s id="N"> tag from ${sourceLabel} into${targetLabel}. Use appropriate colloquialisms.';
        const control = await dispatch(app, 'put', '/api/sandbox/config', { headers: authHeaders(), body });
        assert.equal(control.res.statusCode, 200);
        assert.ok(
            !control.res.body.warnings.some((w) => w.placeholder === 'sourceLabel'),
            'sourceLabel hadir → tiada amaran sourceLabel'
        );
        body.translationSystemTemplate = 'TEXT ${targetLabel} ${fewShot}';
        body.malayFewShot = '${sourceLabel} ONLY IN FEWSHOT';
        const missingSource = await dispatch(app, 'put', '/api/sandbox/config', { headers: authHeaders(), body });
        assert.ok(
            missingSource.res.body.warnings.some((w) => w.placeholder === 'sourceLabel'),
            'sourceLabel benar-benar tiada → amaran wajib kekal'
        );
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
        __setAdapterForTests(null);
    }
});

test('SBX-API-TUNING-1: PUT config dengan medan tuning — 200, persist membawa tuning, GET memulangkan nilai + defaults enjin', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        const adapter = makeFakeAdapter();
        __setAdapterForTests(adapter);
        __resetLiveRowForTests();

        const saved = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: {
                enabled: true,
                translationSystemTemplate: null,
                malayFewShot: null,
                batchSize: 40,
                previousContextSize: 5,
                futureContextSize: 3
            }
        });
        assert.equal(saved.res.statusCode, 200, 'PUT dengan tuning sah diterima');
        const { StorageAdapter: SA } = require('../storage');
        const persisted = adapter.store.get(`${SA.CACHE_TYPES.SESSION}:sandbox:prompt-config`);
        assert.equal(persisted.batchSize, 40, 'persist membawa batchSize');
        assert.equal(persisted.previousContextSize, 5, 'persist membawa previousContextSize');
        assert.equal(persisted.futureContextSize, 3, 'persist membawa futureContextSize');

        const got = await dispatch(app, 'get', '/api/sandbox/config', { headers: authHeaders() });
        assert.equal(got.res.statusCode, 200);
        const b = got.res.body;
        assert.equal(b.batchSize, 40, 'GET memulangkan batchSize aktif');
        assert.equal(b.previousContextSize, 5, 'GET memulangkan previousContextSize aktif');
        assert.equal(b.futureContextSize, 3, 'GET memulangkan futureContextSize aktif');
        assert.deepEqual(
            b.engineDefaults,
            { batchSize: 200, previousContextSize: 20, futureContextSize: 10 },
            'GET membawa defaults enjin (frontend tidak pernah hardcode)'
        );
        assert.ok(Array.isArray(b.limits), 'GET membawa limits julat untuk UI');

        // Baris aktif TIADA teks prompt (kedua-duanya null) — eksperimen tuning
        // sahaja; hash8 prompt kekal null (tiada perubahan teks prompt).
        assert.equal(b.active, false, 'tuning sahaja tidak mengaktifkan namespace prompt');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
        __setAdapterForTests(null);
    }
});

test('SBX-API-TUNING-2: PUT tuning luar julat / bukan integer → 400 fieldErrors[]', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        __setAdapterForTests(makeFakeAdapter());
        __resetLiveRowForTests();

        const tooBig = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: null, malayFewShot: null, batchSize: 401 }
        });
        assert.equal(tooBig.res.statusCode, 400, 'batchSize 401 → 400');
        assert.ok(
            tooBig.res.body.fieldErrors.some((f) => f.field === 'batchSize'),
            'fieldErrors membawa batchSize'
        );

        const notInt = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: null, malayFewShot: null, previousContextSize: 'abc' }
        });
        assert.equal(notInt.res.statusCode, 400, 'bukan integer → 400');
        assert.ok(
            notInt.res.body.fieldErrors.some((f) => f.field === 'previousContextSize'),
            'fieldErrors membawa previousContextSize'
        );

        // Legasi: PUT TANPA medan tuning (klien lama) kekal diterima penuh.
        const legacy = await dispatch(app, 'put', '/api/sandbox/config', {
            headers: authHeaders(),
            body: { enabled: true, translationSystemTemplate: 'X ${sourceLabel}', malayFewShot: null }
        });
        assert.equal(legacy.res.statusCode, 200, 'PUT legasi tanpa tuning kekal sah');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
        __setAdapterForTests(null);
    }
});

// [TOKEN-METRICS 2026-12-06] Kontrak kiraan token: GET config membawa
// tokenMetrics BPE + lastRun; measure-tokens memerlukan kunci, memuliakan
// enjin lokal serta-merta, dan hanya menjalankan Gemini/LocalTokenizer bila
// diminta DAN tersedia (sifar rangkaian dalam ujian).
test('SBX-API-TOKEN-1: GET config membawa tokenMetrics BPE + lastRun (aditif)', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const { res } = await dispatch(app, 'get', '/api/sandbox/config', { headers: authHeaders() });
        assert.equal(res.statusCode, 200);
        const tm = res.body.tokenMetrics;
        assert.ok(tm && typeof tm === 'object', 'tokenMetrics hadir');
        assert.equal(tm.tokenizer, 'gpt-tokenizer');
        assert.equal(tm.exact, false);
        for (const field of ['translationSystemTemplate', 'malayFewShot', 'officialTemplate', 'officialMalayFewShot']) {
            assert.ok(tm[field] && Number.isInteger(tm[field].tokens), `${field} membawa token integer`);
            assert.ok(tm[field].chars > 0, `${field} membawa kiraan aksara`);
        }
        // [USER-TEMPLATE-PREFILL v3.47.0] Kotak Rules dipra-isi teks rasmi pack
        // sebagai panduan (tiada baris live) → token dikira atas kandungan kotak.
        const { getLanguagePack } = require('../services/prompts/languagePacks');
        const officialRules = getLanguagePack('Malay').targetLanguageRules;
        assert.ok(tm.malayTargetLanguageRules.tokens > 0, 'rules panduan dikira, bukan 0');
        assert.equal(tm.malayTargetLanguageRules.chars, officialRules.length, 'aksara = teks rasmi');
        // Kotak keempat juga dipra-isi templat panduan (setara dengan lalai),
        // satu kiraan per pintu × mod (assertions di bawah).
        // [AUDIT v3.56.0] Kotak user ialah { basic, pro } sejak v3.56.0. Sebelum
        // audit, String(objek) → "[object Object]" (15 aksara / 4 token) dan
        // metrik dilaporkan bagi SEMUA pintu. Kiraan mesti datang daripada teks
        // panduan sebenar (${sharedContext}${idManifest}${inputBlock} = 42 aksara).
        for (const door of ['gemini', 'openai', 'anthropic']) {
            const metric = tm.translationUserTemplate[door];
            assert.ok(!JSON.stringify(metric).includes('[object Object]'), `${door}: bukan objek di-string-kan`);
            const entry = metric && typeof metric === 'object' ? metric : null;
            assert.ok(entry, `${door}: metrik objek`);
            assert.ok(
                entry.basic && entry.basic.chars === 42 && entry.basic.tokens > 0,
                `${door}: basic dikira atas teks panduan sebenar, bukan "[object Object]"`
            );
            assert.ok(
                entry.pro && entry.pro.chars === 42 && entry.pro.tokens > 0,
                `${door}: pro dikira atas teks panduan sebenar`
            );
        }
        assert.ok('lastRun' in res.body, 'lastRun hadir (null dibenarkan)');
        assert.equal(res.body.lastRun, null, 'tiada terjemahan dalam ujian → lastRun null');
        // Opt-out kekal: baris live dengan Rules kosong eksplisit → 0 token.
        const liveStore = require('../services/promptSandboxLiveStore');
        const { __setTestContextForTests } = require('../config/promptSandbox');
        try {
            __setTestContextForTests(false);
            liveStore.__setLiveRowForTests({ enabled: true, malayTargetLanguageRules: '' });
            const empty = await dispatch(app, 'get', '/api/sandbox/config', { headers: authHeaders() });
            assert.deepEqual(
                empty.res.body.tokenMetrics.malayTargetLanguageRules,
                { chars: 0, tokens: 0 },
                'Rules kosong eksplisit = opt-out → 0/0'
            );
            // [USER-TEMPLATE-PREFILL v3.47.0] Opt-out yang tersimpan TIDAK boleh
            // dipra-isi semula dengan teks rasmi: Save seterusnya tanpa sedar
            // akan menghantar rules rasmi dan membatalkan opt-out.
            assert.equal(empty.res.body.malayTargetLanguageRules, '', 'kotak kekal kosong bila opt-out tersimpan');
        } finally {
            liveStore.__resetLiveRowForTests();
            __setTestContextForTests(null);
        }
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-TOKEN-2b: measure-tokens tanpa texts mengukur medan keempat PER PINTU (bukan invalid_text)', async () => {
    // [PER-DOOR v3.48.0] translationUserTemplate ialah peta; laluan lalai
    // measure-tokens mesti mengukur satu kunci per pintu, bukan menandakan
    // peta sebagai invalid_text.
    const { registerSandboxRoutes } = require('./sandboxRoutes');
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        __setTestContextForTests(false);
        __resetLiveRowForTests();
        const { res } = await dispatch(app, 'post', '/api/sandbox/measure-tokens', {
            headers: authHeaders(),
            body: { engines: ['local'] }
        });
        assert.equal(res.statusCode, 200);
        for (const door of ['gemini', 'openai', 'anthropic']) {
            const entry = res.body.fields[`translationUserTemplate.${door}`];
            assert.ok(entry, `${door}: kunci per pintu hadir`);
            assert.ok(Number.isInteger(entry.local), `${door}: BPE lokal diukur, bukan invalid_text`);
        }
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
        __setTestContextForTests(null);
        __resetLiveRowForTests();
    }
});

test('SBX-API-TOKEN-2: measure-tokens — 401 tanpa kunci; 400 enjin tidak dikenali; 200 lokal', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const unauth = await dispatch(app, 'post', '/api/sandbox/measure-tokens', { body: {} });
        assert.equal(unauth.res.statusCode, 401, 'kunci wajib');

        const badEngine = await dispatch(app, 'post', '/api/sandbox/measure-tokens', {
            headers: authHeaders(),
            body: { texts: { a: 'Hello' }, engines: ['pintuX'] }
        });
        assert.equal(badEngine.res.statusCode, 400, 'enjin tidak dikenali → 400');
        assert.ok(Array.isArray(badEngine.res.body.fieldErrors), 'fieldErrors[]');

        const ok = await dispatch(app, 'post', '/api/sandbox/measure-tokens', {
            headers: authHeaders(),
            body: { texts: { a: 'Hello world', b: '' }, engines: ['local'] }
        });
        assert.equal(ok.res.statusCode, 200);
        assert.equal(ok.res.body.exact, false, 'lokal bukan tepat');
        assert.ok(Number.isInteger(ok.res.body.fields.a.local) && ok.res.body.fields.a.local > 0, 'BPE dikira');
        assert.equal(ok.res.body.fields.b.local, 0, 'teks kosong → 0');
        assert.ok(!JSON.stringify(ok.res.body).includes(ADMIN_KEY), 'sifar echo kunci');
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-TOKEN-3: measure-tokens Gemini tanpa provider → geminiError, bukan 500', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps()); // tiada geminiProvider
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const { res } = await dispatch(app, 'post', '/api/sandbox/measure-tokens', {
            headers: authHeaders(),
            body: { texts: { a: 'Hello' }, engines: ['gemini'] }
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.fields.a.gemini, null);
        assert.equal(res.body.fields.a.geminiError, 'count_tokens_unavailable');

        // dihantar per-request: provider dibina daripada kunci itu, BUKAN dari
        // deps. Kunci tidak pernah digemakan semula dalam respons. (Sifar
        // rangkaian: panggilan countTokens gagal/ null dalam harness.)
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

test('SBX-API-TOKEN-4: kunci panel per-request membina provider melalui factory (sifar rangkaian)', async () => {
    const app = makeApp();
    const seenKeys = [];
    registerSandboxRoutes(app, {
        ...baseDeps(),
        // Factory disuntik: ujian mengesahkan kunci sampai ke pembinaan
        // provider tanpa pernah membuat panggilan API sebenar.
        createGeminiProvider: (key) => {
            seenKeys.push(key);
            return { countTokensForTranslation: async () => 123 };
        }
    });
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const { res } = await dispatch(app, 'post', '/api/sandbox/measure-tokens', {
            headers: authHeaders(),
            body: { texts: { a: 'Hello' }, engines: ['gemini'], geminiApiKey: 'AIzaTestKeyFromPanel000000000' }
        });
        assert.equal(res.statusCode, 200);
        assert.deepEqual(seenKeys, ['AIzaTestKeyFromPanel000000000'], 'kunci panel sampai ke factory');
        assert.equal(res.body.fields.a.gemini, 123, 'kiraan provider palsu dipulangkan');
        assert.ok(
            !JSON.stringify(res.body).includes('AIzaTestKeyFromPanel000000000'),
            'kunci panel tidak digemakan semula dalam respons'
        );
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});

// [AUDIT v3.56.0] ipKeyGenerator(ip) mengambil STRING IP. Ia pernah diserahkan
// terus sebagai keyGenerator, jadi kunci ialah OBJEK permintaan: setiap klien
// berkongsi satu kunci ("[object Object]") dan stor Redis menerima kunci sampah
// (dilihat hidup pada pelayan STORAGE_TYPE=redis). Kunci mesti string IP yang
// berbeza antara pelanggan.
test('SBX-API-10: keyGenerator limiter sandbox ialah IP per pelanggan (string, bukan objek permintaan)', () => {
    const erl = require('express-rate-limit');
    const orig = erl.rateLimit;
    const generators = [];
    erl.rateLimit = (options) => {
        generators.push(options.keyGenerator);
        return orig({ ...options, validate: { default: false } });
    };
    try {
        registerSandboxRoutes(makeApp(), baseDeps());
    } finally {
        erl.rateLimit = orig;
    }
    assert.equal(generators.length, 2, 'dua limiter dibina (auth + save)');
    for (const keyGenerator of generators) {
        const keyA = keyGenerator({ ip: '203.0.113.9' });
        const keyB = keyGenerator({ ip: '203.0.113.10' });
        assert.equal(typeof keyA, 'string', 'kunci mesti string');
        assert.ok(!keyA.includes('[object Object]'), 'kunci bukan objek yang di-string-kan');
        assert.notEqual(keyA, keyB, 'pelanggan berbeza → kunci berbeza');
        assert.equal(
            keyGenerator({ ip: '2001:db8:abcd:0012:0000:0000:0000:0001' }),
            keyGenerator({ ip: '2001:db8:abcd:0012::9' }),
            'IPv6 diseragamkan mengikut subnet (tingkah laku ipKeyGenerator)'
        );
    }
});

test('SBX-API-8: semua respons API sandbox membawa no-store + tiada kebocoran kunci', async () => {
    const app = makeApp();
    registerSandboxRoutes(app, baseDeps());
    const prev = process.env.SANDBOX_ADMIN_KEY;
    try {
        process.env.SANDBOX_ADMIN_KEY = ADMIN_KEY;
        const results = await Promise.all([
            dispatch(app, 'get', '/api/sandbox/config', { headers: authHeaders() }),
            dispatch(app, 'post', '/api/sandbox/auth', { headers: authHeaders() })
        ]);
        for (const { res } of results) {
            assert.equal(res.headers['cache-control'], 'no-store, must-revalidate', 'no-store pada setiap respons API');
            assert.ok(
                !JSON.stringify(res.body).includes(ADMIN_KEY),
                'kunci tidak pernah muncul dalam mana-mana respons'
            );
        }
    } finally {
        if (prev === undefined) delete process.env.SANDBOX_ADMIN_KEY;
        else process.env.SANDBOX_ADMIN_KEY = prev;
    }
});
