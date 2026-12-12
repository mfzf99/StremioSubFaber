/**
 * Sandbox Routes — Panel Visual Prompt Sandbox (Fasa 1, Mandat Owner 2026-11-16, v3.39.0)
 *
 * REST API panel eksperimen Owner. Keselamatan:
 *   - Kunci env SANDBOX_ADMIN_KEY; perbandingan masa-terlar constantTimeCompare
 *     (utils/security). Tidak di-set → 503 (fail-closed, tanpa kebocoran info).
 *   - Kunci HANYA melalui header X-Sandbox-Key — query string ditolak keras
 *     (bocor melalui log/riwayat pelayar).
 *   - Rate limit express-rate-limit (fallback memori automatik bila bukan
 *     Redis; test context TIDAK menyentuh Redis langsung).
 *   - Setiap respons: no-store (pola setNoStore repo). Sifar echo kunci.
 *   - Teks prompt hanya selepas auth lulus; shell halaman kosong tanpa data.
 *
 * Struktur handler: SATU handler async per endpoint yang MENUNGGU penuh
 * (limiter via await-promise; kunci sync boolean) supaya respons ditulis
 * sebelum promise selesai — harness ujian dan Express sama-sama melihat
 * respons final, sifar race tulis-tertunda.
 *
 * Pengetatan Owner Fasa 1:
 *   #1 PUT/reset menyegerakkan snapshot SEBELUM 200 — bacaan terjemahan
 *      seterusnya pada replika ini melihat teks baharu serta-merta.
 *   #2 GET config SENTIASA memulangkan officialTemplate + officialMalayFewShot
 *      (v3.37.0) bersama nilai aktif — kotak UI tidak pernah kelihatan kosong.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { constantTimeCompare } = require('../utils/security');

// ── Konstanta kontrak ───────────────────────────────────────────────────
const SANDBOX_PAGE_PATH = path.join(__dirname, '..', '..', 'public', 'sandbox.html');
const ASSET_VERSION_PLACEHOLDER = '__SBX_ASSET_VERSION__';

// Lazy require berat (live store → storage factory) supaya require modul
// ini kekal murah untuk pendaftaran awal dan ujian unit.
function loadLiveStore() {
    return require('../services/promptSandboxLiveStore');
}
function loadResolver() {
    return require('../config/promptSandbox');
}
function loadTokenMetrics() {
    return require('../services/utils/tokenMetrics');
}

/** Pulangkan true bila kunci sah; false bila respons ralat sudah ditulis. */
function checkSandboxKey(req, res) {
    const adminKey = process.env.SANDBOX_ADMIN_KEY;
    if (!adminKey) {
        res.status(503).json({ error: 'sandbox_admin_key_not_configured' });
        return false;
    }
    // Query string sengaja TIDAK diperiksa — header sahaja diterima.
    const provided = req?.headers?.['x-sandbox-key'];
    if (typeof provided !== 'string' || !constantTimeCompare(provided, adminKey)) {
        res.status(401).json({ error: 'invalid_key' });
        return false;
    }
    return true;
}

/** Tunggu limiter express-rate-limit selesai (increment + headers). */
function runLimiter(limiter, req, res) {
    return new Promise((resolve, reject) => {
        limiter(req, res, (err) => (err ? reject(err) : resolve()));
    });
}

/**
 * Daftar semua laluan sandbox pada app Express.
 * @param {object} app - Instance Express.
 * @param {{log:object, setNoStore:Function, respondStorageUnavailable:Function, packageVersion:string}} deps
 */
function registerSandboxRoutes(app, deps = {}) {
    if (!app) {
        throw new Error('Express app instance is required to register sandbox routes');
    }
    const log = deps.log;
    if (!log || typeof deps.setNoStore !== 'function') {
        throw new Error('Missing dependencies for sandbox routes');
    }
    const setNoStore = deps.setNoStore;
    const respondStorageUnavailable =
        typeof deps.respondStorageUnavailable === 'function' ? deps.respondStorageUnavailable : null;
    const packageVersion = typeof deps.packageVersion === 'string' && deps.packageVersion ? deps.packageVersion : '';

    // Rate limiter: 10 cubaan auth/min, 30 tulisan/min (pola repo). Test
    // context memilih fallback memori — sifar percubaan sambungan Redis pada
    // runner ujian (socket hang). Kegagalan membina limiter TIDAK mematikan
    // panel (auth kekal wajib; tulisan tanpa limiter).
    let authLimiter = null;
    let saveLimiter = null;
    try {
        const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
        const { createRateLimitRedisStore } = require('../utils/rateLimitRedisStore');
        const { isTestContext } = loadResolver();
        const storeFor = (prefix) => {
            if (isTestContext()) return undefined;
            try {
                return createRateLimitRedisStore(prefix, {});
            } catch (_) {
                return undefined;
            }
        };
        // [AUDIT v3.56.0] ipKeyGenerator(ip) mengambil STRING IP, bukan req.
        // Menyerahkannya terus sebagai keyGenerator menjadikan kunci = objek
        // permintaan → "[object Object]": SEMUA pelanggan berkongsi satu kunci
        // (had jadi global, bukan per-IP) dan stor Redis menerima kunci sampah.
        // Bentuk yang betul ialah (req) => ipKeyGenerator(req.ip), seperti
        // semua limiter lain dalam index.js.
        const baseLimiter = {
            standardHeaders: true,
            legacyHeaders: false,
            keyGenerator: (req) => ipKeyGenerator(req.ip)
        };
        authLimiter = rateLimit({ ...baseLimiter, windowMs: 60_000, limit: 10, store: storeFor('sandbox-auth') });
        saveLimiter = rateLimit({ ...baseLimiter, windowMs: 60_000, limit: 30, store: storeFor('sandbox-save') });
    } catch (err) {
        log.warn?.(() => `[SandboxRoutes] Rate limiter tidak tersedia — laluan tanpa limiter: ${err?.message || err}`);
    }

    function replaceAssetVersion(html, version) {
        const safeVersion = String(version || '').replace(/[^0-9a-zA-Z.-]/g, '');
        return String(html).replaceAll(ASSET_VERSION_PLACEHOLDER, safeVersion);
    }

    // ── Pratonton user lane per pintu ────────────────────────────────────
    // [PER-DOOR v3.48.0] SSUT untuk snapshot GET DAN POST /preview: pratonton
    // dijalankan melalui enjin SEBENAR bagi batch contoh (dipin W14/W15), jadi
    // ia tidak boleh menyimpang daripada wayar. Baca-sahaja; tiada AI.
    // [PREVIEW-COST v3.55.0] `eff` diterima daripada pemanggil supaya GET tidak
    // menyelesaikan resolver semula bagi setiap pintu (dahulu 3× per GET).
    function buildUserTemplatePreview(eff, mode = 'basic') {
        const { SANDBOX_DOORS } = loadResolver();
        const TranslationEngine = require('../services/translationEngine');
        const { SUBFABER_PROMPT_BOUNDARY } = require('../services/utils/structuredPrompt');
        const previewMode = mode === 'pro' ? 'pro' : 'basic';
        const preview = {};
        for (const door of SANDBOX_DOORS) {
            try {
                const engine = new TranslationEngine(
                    {
                        translateSubtitle: async () => '',
                        streamTranslateSubtitle: async () => '',
                        estimateTokenCount: () => 10
                    },
                    'gemini-2.5-flash',
                    {},
                    { trinityChannel: door, trinityMode: previewMode }
                );
                engine.sourceLanguage = 'English';
                if (eff && typeof eff.userTemplateFor === 'function') {
                    // Guna resolusi yang sudah dikira (sifar resolve berulang).
                    engine._promptSandbox = {
                        ...engine._promptSandbox,
                        userTemplateFor: (name, requestedMode) =>
                            eff.userTemplateFor(name, requestedMode || previewMode)
                    };
                }
                const prompt = engine.createXmlBatchPrompt(
                    '<s id="1">Hello.</s>\n<s id="2">World.</s>',
                    'Malay',
                    null,
                    2,
                    null,
                    0,
                    1
                );
                const index = prompt.indexOf(SUBFABER_PROMPT_BOUNDARY);
                preview[door] =
                    index >= 0 ? prompt.slice(index + SUBFABER_PROMPT_BOUNDARY.length).replace(/^\s+/, '') : '';
            } catch (_) {
                preview[door] = '';
            }
        }
        return preview;
    }

    // ── Status efektif — SSUT resolver + snapshot live ────────────────────
    function effectiveSnapshot() {
        const liveStore = loadLiveStore();
        const {
            resolvePromptSandbox,
            promptSandboxConfig,
            TUNING_LIMITS,
            USER_TEMPLATE_PLACEHOLDERS,
            USER_TEMPLATE_REQUIRED,
            SANDBOX_DOORS,
            OFFICIAL_USER_TEMPLATES
        } = loadResolver();
        const tokenMetrics = loadTokenMetrics();
        const { TRANSLATION_SYSTEM_TEMPLATE } = require('../services/prompts/trinity/translation/core');
        const { getLanguagePack } = require('../services/prompts/languagePacks');
        const officialTemplate = TRANSLATION_SYSTEM_TEMPLATE;
        const officialMalayFewShot = getLanguagePack('Malay').fewShot;
        const officialMalayTargetLanguageRules = getLanguagePack('Malay').targetLanguageRules;
        const eff = resolvePromptSandbox({ officialTemplate, officialMalayFewShot, officialMalayTargetLanguageRules });
        const liveRow = liveStore.getLiveRow();
        // [TOKEN-METRICS 2026-12-06] BPE lokal sahaja (serta-merta, sifar rangkaian).
        // Token Gemini tepat (countTokens REST) diukur atas permintaan melalui
        // POST /api/sandbox/measure-tokens.
        const bpe = (text) => {
            const content = String(text ?? '');
            const tokens = countTokensEvenEmpty(content);
            return tokens === null ? null : { chars: content.length, tokens };
        };
        // Kotak kosong bermaksud 0 token (bukan token teks official).
        const countTokensEvenEmpty = (content) => {
            if (!content) return 0;
            return tokenMetrics.countTokensLocal(content);
        };
        // [USER-TEMPLATE-PREFILL v3.47.0] Pra-isi ialah PANDUAN untuk bukaan
        // pertama (tiada baris tersimpan), bukan nilai aktif:
        //   - tiada baris → kotak diisi teks rasmi/panduan;
        //   - baris wujud dengan nilai string → nilai itu;
        //   - baris wujud dengan null → kotak KEKAL KOSONG, kerana kosong
        //     ialah opt-out yang disimpan secara eksplisit. Mengisi semula
        //     teks rasmi di sini akan menyebabkan Save seterusnya tanpa sedar
        //     MENGHANTAR rules rasmi dan membatalkan opt-out.
        // Templat user panduan dipin SETARA byte-identik dengan lalai (U9)
        // supaya Save tanpa suntingan tidak menukar wayar.
        const savedText = (field) => (liveRow ? (typeof liveRow[field] === 'string' ? liveRow[field] : '') : null);
        const rulesBox = savedText('malayTargetLanguageRules') ?? officialMalayTargetLanguageRules;
        // [PER-DOOR v3.48.0] [PER-MODE v3.56.0] Kotak user = peta bersarang
        // 3 pintu × 2 mod { pintu: { basic, pro } }. Bentuk wayar yang SAMA
        // dengan resolver (userTemplateFor) dan dengan penerimaan UI; baris lama
        // (string / peta rata) dikembangkan oleh normalizeUserTemplateMap.
        const { normalizeUserTemplateMap } = loadResolver();
        const guideByMode = {};
        for (const door of SANDBOX_DOORS) {
            guideByMode[door] = { basic: OFFICIAL_USER_TEMPLATES[door], pro: OFFICIAL_USER_TEMPLATES[door] };
        }
        const userTemplateBox = {};
        const savedUserMap = liveRow?.translationUserTemplate ?? null;
        const expandedSaved = savedUserMap === null ? null : normalizeUserTemplateMap(savedUserMap);
        const savedIsMap = Boolean(expandedSaved);
        for (const door of SANDBOX_DOORS) {
            const savedDoor = savedIsMap ? expandedSaved[door] : null;
            userTemplateBox[door] = {
                basic:
                    savedDoor && typeof savedDoor.basic === 'string'
                        ? savedDoor.basic
                        : savedIsMap
                          ? ''
                          : guideByMode[door].basic,
                pro:
                    savedDoor && typeof savedDoor.pro === 'string'
                        ? savedDoor.pro
                        : savedIsMap
                          ? ''
                          : guideByMode[door].pro
            };
        }
        // [PREVIEW-COST v3.55.0] Satu helper dikongsi dengan /preview; `eff`
        // sudah diselesaikan di atas, jadi tiada resolve berulang per pintu.
        const userTemplatePreview = buildUserTemplatePreview(eff);
        return {
            officialTemplate,
            officialMalayFewShot,
            officialMalayTargetLanguageRules,
            officialUserTemplate: guideByMode,
            doors: SANDBOX_DOORS,
            enabled: liveRow ? liveRow.enabled === true : promptSandboxConfig.enabled === true,
            translationSystemTemplate: liveRow ? liveRow.translationSystemTemplate : null,
            malayFewShot: liveRow ? liveRow.malayFewShot : null,
            malayTargetLanguageRules: rulesBox,
            // [USER-TEMPLATE v3.46.0] Medan keempat; [PER-DOOR] peta per pintu.
            translationUserTemplate: userTemplateBox,
            userTemplatePreview,
            // Senarai slot untuk panduan UI (SSUT di promptSandbox.js).
            userTemplatePlaceholders: USER_TEMPLATE_PLACEHOLDERS,
            userTemplateRequired: USER_TEMPLATE_REQUIRED,
            // [SANDBOX-TUNING v3.39.7] Medan tuning aktif (null = default
            // enjin) + defaults/julat supaya frontend tidak pernah hardcode.
            batchSize: liveRow ? liveRow.batchSize : null,
            previousContextSize: liveRow ? liveRow.previousContextSize : null,
            futureContextSize: liveRow ? liveRow.futureContextSize : null,
            engineDefaults: { batchSize: 200, previousContextSize: 20, futureContextSize: 10 },
            limits: [
                { field: 'batchSize', min: TUNING_LIMITS.batchSize.min, max: TUNING_LIMITS.batchSize.max },
                {
                    field: 'previousContextSize',
                    min: TUNING_LIMITS.previousContextSize.min,
                    max: TUNING_LIMITS.previousContextSize.max
                },
                {
                    field: 'futureContextSize',
                    min: TUNING_LIMITS.futureContextSize.min,
                    max: TUNING_LIMITS.futureContextSize.max
                }
            ],
            active: eff.active,
            hash8: eff.hash8,
            reasons: eff.reasons,
            source: liveRow ? 'redis' : 'file',
            // [TOKEN-METRICS 2026-12-06] Anggaran BPE (gpt-tokenizer) per medan
            // efektif + teks rasmi; tokenizer rasmi tidak tersedia di sini.
            tokenMetrics: {
                tokenizer: 'gpt-tokenizer',
                exact: false,
                translationSystemTemplate: bpe(eff.template),
                malayFewShot: bpe(eff.malayFewShot),
                // Token dikira atas kandungan KOTAK yang dipaparkan.
                malayTargetLanguageRules: bpe(rulesBox),
                // [PER-DOOR v3.48.0] [PER-MODE v3.56.0] Satu kiraan per pintu ×
                // mod. [AUDIT v3.56.0] Kotak ialah objek { basic, pro } —
                // menghantarnya terus kepada bpe() mengira "[object Object]"
                // (15 aksara / 4 token) bagi setiap pintu.
                translationUserTemplate: Object.fromEntries(
                    SANDBOX_DOORS.map((door) => [
                        door,
                        { basic: bpe(userTemplateBox[door].basic), pro: bpe(userTemplateBox[door].pro) }
                    ])
                ),
                officialTemplate: bpe(officialTemplate),
                officialMalayFewShot: bpe(officialMalayFewShot)
            },
            // [TOKEN-METRICS 2026-12-06] usageMetadata terakhir daripada panggilan
            // Gemini sebenar (null sebelum sebarang terjemahan dalam proses ini).
            lastRun: tokenMetrics.lastRunMetrics()
        };
    }

    // ── GET /sandbox — shell halaman (awam, tanpa data; UI minta kunci) ──
    app.get('/sandbox', async (req, res) => {
        setNoStore(res);
        try {
            const html = fs.readFileSync(SANDBOX_PAGE_PATH, 'utf8');
            res.status(200).send(replaceAssetVersion(html, packageVersion));
        } catch (_) {
            // Fasa 2 (Kimi) membekalkan fail; sebelum itu shell minimum supaya
            // route tetap hidup (200, bukan 500) — tiada data sensitif di dalam.
            res.status(200).send(
                replaceAssetVersion(
                    '<!doctype html><html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SubFaber Sandbox</title></head><body><main data-sandbox-shell="pending-frontend"><h1>Panel Sandbox</h1><p>Halaman frontend belum dipasang (Fasa 2).</p></main></body></html>',
                    packageVersion
                )
            );
        }
    });

    // ── POST /api/sandbox/auth — sahkan kunci, pulangkan sumber ──────────
    app.post('/api/sandbox/auth', async (req, res) => {
        setNoStore(res);
        if (authLimiter) {
            try {
                await runLimiter(authLimiter, req, res);
            } catch (_) {
                /* limiter gagal → teruskan kepada auth (fail-open limiter,
                   fail-closed kunci) */
            }
        }
        if (!checkSandboxKey(req, res)) return;
        const snap = effectiveSnapshot();
        res.status(200).json({ ok: true, source: snap.source });
    });

    // ── GET /api/sandbox/config — nilai aktif + rasmi (kotak sentiasa terisi) ──
    app.get('/api/sandbox/config', async (req, res) => {
        setNoStore(res);
        if (!checkSandboxKey(req, res)) return;
        res.status(200).json(effectiveSnapshot());
    });

    // ── PUT /api/sandbox/config — simpan + snapshot segerak SEBELUM 200 ──
    app.put('/api/sandbox/config', async (req, res) => {
        setNoStore(res);
        if (!checkSandboxKey(req, res)) return;
        if (saveLimiter) {
            try {
                await runLimiter(saveLimiter, req, res);
            } catch (_) {
                /* fail-open limiter, fail-closed kunci */
            }
        }
        const liveStore = loadLiveStore();
        const body = req.body || {};
        const row = {
            enabled: body.enabled,
            translationSystemTemplate: body.translationSystemTemplate ?? null,
            malayFewShot: body.malayFewShot ?? null,
            // [TARGET-LANGUAGE-RULES 2026-11-21] Medan eksperimen ketiga
            // (nullable — klien legasi pra-TLR kekal sah).
            malayTargetLanguageRules: body.malayTargetLanguageRules ?? null,
            // [USER-TEMPLATE v3.46.0] Medan keempat (nullable — klien legasi sah).
            translationUserTemplate: body.translationUserTemplate ?? null,
            // [SANDBOX-TUNING v3.39.7] Medan tuning nullable — klien legasi
            // tanpa medan ini kekal sah (undefined → null = default enjin).
            batchSize: body.batchSize ?? null,
            previousContextSize: body.previousContextSize ?? null,
            futureContextSize: body.futureContextSize ?? null
        };
        try {
            const warnings = liveStore.validateRow(row).warnings;
            await liveStore.saveLiveRow(row); // snapshot disegerakkan di dalam
            const snap = effectiveSnapshot();
            log.info?.(() => `[SandboxRoutes] Config disimpan (active=${snap.active}, hash8=${snap.hash8 ?? '-'})`);
            res.status(200).json({ saved: true, warnings, effective: snap });
        } catch (err) {
            if (err instanceof liveStore.SandboxFieldError) {
                res.status(400).json({ fieldErrors: err.fieldErrors, warnings: [] });
                return;
            }
            // [AUDIT v3.56.0] respondStorageUnavailable hanya menulis respons bila
            // ralat itu memang storan tidak sedia; hasilnya mesti dihormati supaya
            // permintaan tidak tergantung (SandboxPersistError → 503 di bawah).
            log.warn?.(() => `[SandboxRoutes] Simpan gagal: ${err?.message || err}`);
            if (respondStorageUnavailable && respondStorageUnavailable(res, err, 'Sandbox')) return;
            res.status(503).json({ error: 'storage_unavailable' });
        }
    });

    // ── POST /api/sandbox/measure-tokens — ukuran tepat atas permintaan ──
    // [TOKEN-METRICS 2026-12-06] Lokal BPE sentiasa; Gemini (countTokens REST,
    // percuma) hanya bila diminta dan kunci tersedia.
    // Body: { texts?: {field: string}, engines?: ['local','gemini'], geminiApiKey?: string }
    // Tiada teks → guna medan efektif semasa.
    app.post('/api/sandbox/measure-tokens', async (req, res) => {
        setNoStore(res);
        if (!checkSandboxKey(req, res)) return;
        if (saveLimiter) {
            try {
                await runLimiter(saveLimiter, req, res);
            } catch (_) {
                /* fail-open limiter, fail-closed kunci */
            }
        }
        const tokenMetrics = loadTokenMetrics();
        const { resolvePromptSandbox, SANDBOX_DOORS } = loadResolver();
        const { TRANSLATION_SYSTEM_TEMPLATE } = require('../services/prompts/trinity/translation/core');
        const { getLanguagePack } = require('../services/prompts/languagePacks');
        const liveRow = loadLiveStore().getLiveRow();
        const eff = resolvePromptSandbox({
            officialTemplate: TRANSLATION_SYSTEM_TEMPLATE,
            officialMalayFewShot: getLanguagePack('Malay').fewShot,
            officialMalayTargetLanguageRules: getLanguagePack('Malay').targetLanguageRules
        });
        const body = req.body || {};
        const requested = body.texts && typeof body.texts === 'object' ? body.texts : null;
        // [USER-TEMPLATE v3.46.0] Medan keempat; [PER-DOOR v3.52.0] satu kunci
        // per pintu. Gelung di bawah hanya menerima nilai string, jadi peta
        // TIDAK boleh dihantar sebagai satu nilai (ia akan dilaporkan
        // invalid_text secara senyap).
        const userTemplateTexts = Object.fromEntries(
            SANDBOX_DOORS.map((door) => [
                `translationUserTemplate.${door}`,
                eff.userTemplateFor ? (eff.userTemplateFor(door) ?? '') : ''
            ])
        );
        const texts = requested || {
            translationSystemTemplate: eff.template,
            malayFewShot: eff.malayFewShot,
            malayTargetLanguageRules: eff.malayTargetLanguageRules,
            ...userTemplateTexts
        };
        const engines = Array.isArray(body.engines) && body.engines.length > 0 ? body.engines : ['local'];
        const allowed = new Set(['local', 'gemini']);
        const unknown = engines.filter((e) => !allowed.has(e));
        if (unknown.length > 0) {
            res.status(400).json({
                fieldErrors: unknown.map((field) => ({ field, message: `Unknown engine: ${field}` }))
            });
            return;
        }
        const fields = {};
        const validTexts = {};
        for (const [field, value] of Object.entries(texts)) {
            if (typeof value !== 'string') {
                fields[field] = { error: 'invalid_text' };
                continue;
            }
            if (value.length > 50000) {
                fields[field] = { error: 'too_large' };
                continue;
            }
            fields[field] = {};
            validTexts[field] = value;
        }
        // [TOKEN-METRICS 2026-12-06] Kunci API Gemini dari medan panel (sessionStorage
        // pelayar) dihantar per-request sahaja; ia TIDAK PERNAH disimpan di Redis,
        // dilog, atau digemakan semula. Tanpa kunci → provider server (jika ada).
        const requestKey =
            typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim() ? body.geminiApiKey.trim() : '';
        let provider = typeof deps.geminiProvider === 'function' ? deps.geminiProvider() : deps.geminiProvider || null;
        if (requestKey) {
            // Factory boleh disuntik dalam ujian (sifar rangkaian); produksi
            // membina GeminiService sebenar daripada kunci panel.
            const makeProvider =
                typeof deps.createGeminiProvider === 'function'
                    ? deps.createGeminiProvider
                    : (key) => new (require('../services/gemini'))(key, '', {});
            provider = makeProvider(requestKey);
        }
        if (engines.includes('local')) {
            for (const [field, value] of Object.entries(validTexts)) {
                fields[field].local = tokenMetrics.countTokensLocal(value);
            }
        }
        if (engines.includes('gemini')) {
            for (const [field, value] of Object.entries(validTexts)) {
                // Satu panggilan countTokens per medan (endpoint REST, percuma).
                const result = await tokenMetrics.countTokensGemini(provider, value, 'Malay');
                fields[field].gemini = Number.isFinite(result.tokens) ? result.tokens : null;
                if (result.error) fields[field].geminiError = result.error;
            }
        }
        res.status(200).json({
            tokenizer: 'gpt-tokenizer',
            exact: engines.includes('gemini'),
            source: liveRow ? 'redis' : 'file',
            fields,
            lastRun: tokenMetrics.lastRunMetrics()
        });
    });

    // ── POST /api/sandbox/preview — pratonton user lane per pintu ────────
    // [PER-DOOR v3.48.0] Menjalankan draft melalui ENJIN SEBENAR untuk batch
    // contoh, per pintu, supaya pratonton tidak boleh menyimpang daripada wayar
    // (dipin W14). Body: { translationUserTemplate?: {door: string} }.
    // Baca-sahaja: tiada baris disimpan, tiada AI dipanggil.
    app.post('/api/sandbox/preview', async (req, res) => {
        setNoStore(res);
        if (!checkSandboxKey(req, res)) return;
        // [PREVIEW-COST v3.55.0] Limiter yang sama seperti measure/save:
        // setiap pratonton membina enjin, jadi ia tidak boleh disalahguna.
        if (saveLimiter) {
            try {
                await runLimiter(saveLimiter, req, res);
            } catch (_) {
                /* fail-open limiter, fail-closed kunci */
            }
        }
        const { resolvePromptSandbox } = loadResolver();
        const { TRANSLATION_SYSTEM_TEMPLATE } = require('../services/prompts/trinity/translation/core');
        const { getLanguagePack } = require('../services/prompts/languagePacks');
        const eff = resolvePromptSandbox({
            officialTemplate: TRANSLATION_SYSTEM_TEMPLATE,
            officialMalayFewShot: getLanguagePack('Malay').fewShot,
            officialMalayTargetLanguageRules: getLanguagePack('Malay').targetLanguageRules
        });
        const body = req.body || {};
        const requested =
            body.translationUserTemplate && typeof body.translationUserTemplate === 'object'
                ? body.translationUserTemplate
                : null;
        // Draf Owner menggantikan pintu/mod yang dipilih SAHAJA; satu resolver.
        const requestedMode = body.trinityMode === 'pro' ? 'pro' : 'basic';
        const draftSelector = (name, mode) => {
            const requestedDoor = requested && requested[name];
            const modeName = mode || requestedMode;
            if (requestedDoor && typeof requestedDoor === 'object' && typeof requestedDoor[modeName] === 'string') {
                return requestedDoor[modeName];
            }
            if (typeof requestedDoor === 'string') return requestedDoor;
            return eff.userTemplateFor(name, modeName);
        };
        res.status(200).json({
            preview: buildUserTemplatePreview({ userTemplateFor: draftSelector }, requestedMode)
        });
    });

    // ── POST /api/sandbox/reset — padam baris + snapshot segerak ─────────
    app.post('/api/sandbox/reset', async (req, res) => {
        setNoStore(res);
        if (!checkSandboxKey(req, res)) return;
        if (saveLimiter) {
            try {
                await runLimiter(saveLimiter, req, res);
            } catch (_) {
                /* fail-open limiter, fail-closed kunci */
            }
        }
        const liveStore = loadLiveStore();
        try {
            await liveStore.deleteLiveRow(); // invalidate snapshot terbina dalam
            const snap = effectiveSnapshot();
            log.info?.(() => '[SandboxRoutes] Config direset ke lalai (baris Redis dipadam)');
            res.status(200).json({ reset: true, effective: snap });
        } catch (err) {
            log.warn?.(() => `[SandboxRoutes] Reset gagal: ${err?.message || err}`);
            if (respondStorageUnavailable && respondStorageUnavailable(res, err, 'Sandbox')) return;
            res.status(503).json({ error: 'storage_unavailable' });
        }
    });
}

module.exports = { registerSandboxRoutes, SANDBOX_PAGE_PATH, ASSET_VERSION_PLACEHOLDER };
