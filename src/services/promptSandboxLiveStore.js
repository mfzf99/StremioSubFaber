/**
 * Prompt Sandbox Live Store (Fasa 1 Panel Visual — Mandat Owner 2026-11-16, v3.39.0)
 *
 * Snapshot module-level bagi baris Redis live `sandbox:prompt-config`
 * (jenis SESSION — no-expiry, kalis purge terjemahan/pembersihan storan)
 * supaya panel web Owner menukar teks eksperimen SECARA LIVE tanpa restart.
 *
 * Reka bentuk (Rangka A–Z diluluskan + pengetatan Owner):
 *   - HOT PATH SIFAR REDIS: `getLiveRow()` SYNC — dibaca oleh resolver
 *     promptSandbox pada setiap pembinaan enjin/kunci cache.
 *   - Micro-cache 2 saat (`refreshIfStale`, fire-and-forget) untuk konverjens
 *     lintas-replica; simpan/reset pada REPLIKA INI menyegerakkan snapshot
 *     TERUS (pengetatan Owner #1 — bacaan seterusnya serta-merta).
 *   - GATE MUTLAK: dalam test context (`isTestContext`), baris live TIDAK
 *     PERNAH dibaca — CI/ujian kekal 100% teks rasmi walau Redis aktif
 *     (jaminan v3.38.0 terpelihara).
 *   - Fall-back selamat: Redis tiada/gagal → null → laluan fail → official.
 *     Terjemahan tidak pernah gagal kerana sandbox.
 *
 * Antara muka:
 *   getLiveRow()            — sync snapshot (null bila tiada/test context)
 *   refreshRow()            — baca adapter + kemas kini snapshot; null selamat
 *   refreshIfStale()        — fire-and-forget ber-TTL 2s; NO-OP test context
 *   invalidate()            — kosongkan snapshot (paksa bacaan seterusnya)
 *   saveLiveRow(row)        — pengesahan penuh + persist SESSION (TTL null)
 *                             + SNAPSHOT DISGERAKAN SEBELUM resolve (Owner #1)
 *   deleteLiveRow()         — reset: padam baris + kosongkan snapshot
 *   __setLiveRowForTests    — suntikan snapshot uji-sahaja (bypass gate pada
 *                             lapisan ini; resolver masih menghormati
 *                             isTestContext untuk pengeluaran)
 *   __setAdapterForTests    — suntikan adapter palsu untuk unit test
 */

'use strict';

const log = require('../utils/logger');
const { StorageAdapter, StorageFactory } = require('../storage');
const { SUBFABER_PROMPT_BOUNDARY } = require('./utils/structuredPrompt');
// Gate SSUT KONGSI dari resolver — override uji-sahaja (__setTestContextForTests)
// menyegerakkan kedua-dua lapisan. Kitaran require selamat: promptSandbox
// hanya lazy-mem-require modul ini DALAM resolvePromptSandbox.
// [SANDBOX-TUNING v3.39.7] TUNING_LIMITS turut dikongsi (SSUT julat medan).
// [USER-TEMPLATE v3.46.0] Slot putih/wajib juga SSUT dari resolver.
const {
    isTestContext,
    TUNING_LIMITS,
    USER_TEMPLATE_PLACEHOLDERS,
    USER_TEMPLATE_REQUIRED,
    SANDBOX_DOORS,
    normalizeUserTemplateMap
} = require('../config/promptSandbox');

const SANDBOX_REDIS_KEY = 'sandbox:prompt-config';
const SNAPSHOT_TTL_MS = 2000; // Tetingkap micro-cache lintas-replica
const MAX_FIELD_CHARS = 50000; // Had aksara per medan (413/400 terlalu besar)

/** Ralat pengesahan medan sandbox — membawa fieldErrors[] mesra frontend. */
class SandboxFieldError extends Error {
    constructor(fieldErrors) {
        super('Sandbox field validation failed');
        this.name = 'SandboxFieldError';
        this.fieldErrors = fieldErrors;
    }
}

/**
 * [AUDIT v3.56.0 2026-12-12] Ralat ketahanan storan — tulisan/padaman baris
 * sandbox DITOLAK oleh adapter (Redis/Filesystem memulangkan false; kedua-dua
 * TIDAK melontar). Dilontar supaya laluan menukarnya kepada 503
 * storage_unavailable dan snapshot tidak berubah.
 */
class SandboxPersistError extends Error {
    constructor(operation) {
        super(`Sandbox row ${operation} was rejected by the storage adapter`);
        this.name = 'SandboxPersistError';
        this.operation = operation;
    }
}

// ── Snapshot module-level ────────────────────────────────────────────────
// { row: {schema,enabled,translationSystemTemplate,malayFewShot,savedAt}|null,
//   fetchedAt: number }
let snapshot = { row: null, fetchedAt: 0 };
let testRow = null; // Suntikan uji-sahaja (__setLiveRowForTests)
let testAdapter = null; // Adapter palsu uji-sahaja (__setAdapterForTests)
let adapterPromise = null; // Adapter produksi lazy-sekali
let lastWarnAt = 0; // Throttle WARN kegagalan storan (pola rateLimitRedisStore)

async function resolveAdapter() {
    if (testAdapter) return testAdapter;
    if (!adapterPromise) {
        adapterPromise = StorageFactory.getStorageAdapter().catch((err) => {
            adapterPromise = null;
            throw err;
        });
    }
    return adapterPromise;
}

function warnThrottled(message) {
    const now = Date.now();
    if (now - lastWarnAt < 60_000) return;
    lastWarnAt = now;
    log.warn(() => `[PromptSandboxLiveStore] ${message}`);
}

/**
 * Baca snapshot semasa — SYNC, sifar rangkaian.
 * [GATE MILIK RESOLVER] getLiveRow TIDAK di-gate: ia pembacaan memori sahaja;
 * resolver promptSandbox.js yang mengabaikan baris live dalam test context
 * (`liveRow = isTestContext() ? null : getLiveRow()`) — jaminan CI 100% teks
 * rasmi kekal utuh di lapisan yang betul, manakala snapshot boleh diuji unit.
 */
function getLiveRow() {
    if (testRow) return testRow;
    return snapshot.row;
}

/**
 * Baca baris Redis dan kemas kini snapshot. Baris rosak → null (defensive).
 * @returns {Promise<Object|null>}
 */
async function refreshRow() {
    if (isTestContext()) return null;
    try {
        const adapter = await resolveAdapter();
        const raw = await adapter.get(SANDBOX_REDIS_KEY, StorageAdapter.CACHE_TYPES.SESSION);
        const row = sanitizeRow(raw);
        snapshot = { row, fetchedAt: Date.now() };
        return row;
    } catch (err) {
        // RESILIENSI: kegagalan BACA memelihara snapshot aktif — Redis down
        // tidak boleh menukar teks wayar secara tiba-tiba; hanya baris sah
        // yang dibaca (atau baris rosak sanitize→null) mengemas kini snapshot.
        warnThrottled(`bacaan live gagal (snapshot aktif dipelihara): ${err?.message || err}`);
        return null;
    }
}

/**
 * Fire-and-forget dengan tetingkap TTL: dipanggil di SATU titik laluan
 * terjemahan (permintaan baharu) — paling banyak satu bacaan Redis setiap
 * 2 saat merentas keseluruhan proses. Tidak pernah melempar.
 */
async function refreshIfStale() {
    if (isTestContext()) return;
    if (Date.now() - snapshot.fetchedAt < SNAPSHOT_TTL_MS) return;
    try {
        await refreshRow();
    } catch (_) {
        /* refreshRow sudah swallow + log — kontrak tidak melempar */
    }
}

/** Kosongkan snapshot — bacaan semula d paksa pada refreshIfStale seterusnya. */
function invalidate() {
    snapshot = { row: null, fetchedAt: 0 };
}

/**
 * Pengesahan baris (dipakai oleh saveLiveRow dan sanitizeRow pembacaan).
 * @returns {{fieldErrors: Array, warnings: Array}} keputusan pengesahan.
 */
const TUNING_FIELDS = ['batchSize', 'previousContextSize', 'futureContextSize'];
// [USER-TEMPLATE v3.46.0] Satu-satunya bentuk placeholder yang sah ialah
// ${name}; sebarang ${...} lain ditolak (senarai putih).
const USER_TEMPLATE_PLACEHOLDER_RE = /\$\{([^}]*)\}/g;

/** Kira bilangan kemunculan literal `${name}`. */
function countPlaceholder(text, name) {
    return text.split(`\${${name}}`).length - 1;
}

function validateRow(row) {
    const fieldErrors = [];
    const warnings = [];
    const checkTextField = (field, value) => {
        if (value === null || value === undefined) return true; // sah: kembali official
        if (typeof value !== 'string') {
            fieldErrors.push({ field, code: 'invalid_type', message: `${field} must be a string or null.` });
            return false;
        }
        if (value.trim().length === 0) {
            fieldErrors.push({
                field,
                code: 'empty_or_whitespace',
                message: `${field} cannot be empty (use null to fall back to the official text).`
            });
            return false;
        }
        if (value.includes(SUBFABER_PROMPT_BOUNDARY)) {
            fieldErrors.push({
                field,
                code: 'boundary_sentinel_forbidden',
                message: `${field} contains a forbidden system boundary — it would break the instruction split.`
            });
            return false;
        }
        if (value.length > MAX_FIELD_CHARS) {
            fieldErrors.push({
                field,
                code: 'too_large',
                message: `${field} exceeds the ${MAX_FIELD_CHARS}-character limit.`
            });
            return false;
        }
        return true;
    };
    // [SANDBOX-TUNING v3.39.7] Medan integer: null/undefined = default enjin
    // (sah); integer dalam julat sah; selain itu ditolak dengan fieldErrors[]
    // mesra frontend. 0 ialah nilai sah EKSPLISIT bagi medan konteks (blok
    // context gugur) — bukan keadaan kosong.
    const checkCountField = (field, value) => {
        if (value === null || value === undefined) return true;
        const limits = TUNING_LIMITS[field];
        if (typeof value !== 'number' || !Number.isInteger(value)) {
            fieldErrors.push({
                field,
                code: 'invalid_type',
                message: `${field} must be a whole number between ${limits.min} and ${limits.max} (or empty for the engine default).`
            });
            return false;
        }
        if (value < limits.min || value > limits.max) {
            fieldErrors.push({
                field,
                code: 'out_of_range',
                message: `${field} must be between ${limits.min} and ${limits.max} (got ${value}).`
            });
            return false;
        }
        return true;
    };
    for (const field of TUNING_FIELDS) {
        checkCountField(field, row?.[field]);
    }

    if (typeof row?.enabled !== 'boolean') {
        fieldErrors.push({
            field: 'enabled',
            code: 'invalid_type',
            message: 'enabled must be a boolean (true / false).'
        });
    }
    const templateOk = checkTextField('translationSystemTemplate', row?.translationSystemTemplate);
    checkTextField('malayFewShot', row?.malayFewShot);
    // [TARGET-LANGUAGE-RULES 2026-11-21] Medan teks ketiga — semantik sama
    // seperti malayFewShot (null = rasmi; whitespace ditolak mesra).
    checkTextField('malayTargetLanguageRules', row?.malayTargetLanguageRules);
    // [USER-TEMPLATE v3.46.0] Medan keempat: semakan teks asas (jenis,
    // kosong, sentinel, saiz) + kontrak slot.
    // [PER-DOOR v3.48.0] Nilai ialah peta 3 pintu (atau string tunggal lama).
    // Setiap templat pintu disemak secara berasingan dan ralat membawa pintu.
    const rawUserTemplate = row?.translationUserTemplate;
    const userTemplateMap =
        rawUserTemplate === null || rawUserTemplate === undefined ? null : normalizeUserTemplateMap(rawUserTemplate);
    if (rawUserTemplate !== null && rawUserTemplate !== undefined && userTemplateMap === null) {
        if (typeof rawUserTemplate === 'string' || typeof rawUserTemplate === 'object') {
            fieldErrors.push({
                field: 'translationUserTemplate',
                code: 'empty_or_whitespace',
                message: 'translationUserTemplate cannot be empty (use null to fall back to the default layout).'
            });
        } else {
            fieldErrors.push({
                field: 'translationUserTemplate',
                code: 'invalid_type',
                message: 'translationUserTemplate must be a string, a per-door object or null.'
            });
        }
    }
    // [PER-MODE v3.56.0] Peta bersarang { pintu: { basic, pro } }: setiap
    // templat disemak berasingan dan ralat menamakan pintu DAN mod.
    const checkModes = ['basic', 'pro'];
    const userTemplateOk =
        userTemplateMap === null ||
        SANDBOX_DOORS.every(
            (door) =>
                !userTemplateMap[door] ||
                checkModes.every((mode) =>
                    checkTextField(`translationUserTemplate.${door}.${mode}`, userTemplateMap[door]?.[mode])
                )
        );

    // AMARAN MESRA (bukan ralat): placeholder tertinggal — terjemahan tetap
    // berjalan; Owner kekal bebas (keputusan D4). Bila kedua-dua medan rosak,
    // skip semakan placeholder (tiada apa yang akan disimpan).
    if (templateOk && typeof row?.translationSystemTemplate === 'string' && row.translationSystemTemplate.length > 0) {
        // [TAG-BALANCE v3.54.0] Tag penutup yatim (cth. </rules> tanpa <rules>)
        // ialah tanda struktur prompt tidak harmoni. AMARAN sahaja: teks tetap
        // dihantar verbatim (Owner kekal bebas). Prosa yang menyebut tag
        // (contohnya `<input>` dalam ayat) dikira sebagai pembuka, jadi ia
        // tidak memberi amaran palsu; imbasan hanya untuk tag penutup.
        const systemText = row.translationSystemTemplate;
        const opened = new Set();
        const reported = new Set();
        for (const match of systemText.matchAll(/<(\/?)([a-z][a-z0-9_-]*)>/gi)) {
            const isClosing = match[1] === '/';
            const tag = match[2].toLowerCase();
            if (!isClosing) {
                opened.add(tag);
            } else if (!opened.has(tag) && !reported.has(tag)) {
                reported.add(tag);
                warnings.push({
                    code: 'orphan_closing_tag',
                    field: 'translationSystemTemplate',
                    tag,
                    message: `</${tag}> has no matching <${tag}> before it — check whether a section opener was deleted by mistake. The text is still sent verbatim.`
                });
            }
        }
        // [v3.39.3 — Mandat Owner] Semakan template sahaja, dengan tiga
        // placeholder rasmi dan String.includes() deterministik. Malaya fewShot
        // tidak diperiksa dan targetLabelShort bukan amaran wajib.
        const template = row.translationSystemTemplate;
        for (const placeholder of ['sourceLabel', 'targetLabel', 'fewShot']) {
            if (!template.includes(`\${${placeholder}}`)) {
                warnings.push({
                    code: 'placeholder_missing',
                    field: 'translationSystemTemplate',
                    placeholder,
                    message: `The \${${placeholder}} placeholder is missing — translation will still run, but this instruction will not be adjusted automatically.`
                });
            }
        }
    }

    // [USER-TEMPLATE v3.46.0] Kontrak slot user lane, PER PINTU DAN MOD.
    // Hanya dijalankan bila semakan teks asas lulus.
    if (userTemplateOk && userTemplateMap) {
        const validateOne = (userTemplate, door, mode) => {
            if (typeof userTemplate !== 'string' || userTemplate.length === 0) return;
            const where = mode ? `${door}.${mode}` : door;
            // (a) Senarai putih: setiap ${...} mesti nama yang dikenali.
            const unknown = new Set();
            for (const match of userTemplate.matchAll(USER_TEMPLATE_PLACEHOLDER_RE)) {
                if (!USER_TEMPLATE_PLACEHOLDERS.includes(match[1])) unknown.add(match[1]);
            }
            for (const name of unknown) {
                fieldErrors.push({
                    field: `translationUserTemplate.${where}`,
                    door,
                    mode,
                    code: 'unknown_placeholder',
                    placeholder: name,
                    message: `[${where}] \${${name}} is not a known user-prompt slot. Use only: ${USER_TEMPLATE_PLACEHOLDERS.map((p) => `\${${p}}`).join(', ')}.`
                });
            }
            // (b) Slot wajib hadir TEPAT sekali.
            for (const name of USER_TEMPLATE_REQUIRED) {
                const count = countPlaceholder(userTemplate, name);
                if (count === 0) {
                    fieldErrors.push({
                        field: `translationUserTemplate.${where}`,
                        door,
                        mode,
                        code: 'required_placeholder_missing',
                        placeholder: name,
                        message: `[${where}] \${${name}} is required in the user template.`
                    });
                } else if (count > 1) {
                    fieldErrors.push({
                        field: `translationUserTemplate.${where}`,
                        door,
                        mode,
                        code: 'duplicate_placeholder',
                        placeholder: name,
                        message: `[${where}] \${${name}} may appear only once (found ${count}).`
                    });
                }
            }
        };
        for (const door of SANDBOX_DOORS) {
            const doorMap = userTemplateMap[door];
            if (!doorMap) continue;
            for (const mode of checkModes) {
                const userTemplate = doorMap[mode];
                validateOne(userTemplate, door, mode);
                if (typeof userTemplate !== 'string' || userTemplate.length === 0) continue;
                const where = `${door}.${mode}`;
                // (c) Amaran mesra: slot pilihan tertinggal.
                if (!userTemplate.includes('${sharedContext}')) {
                    warnings.push({
                        code: 'placeholder_missing',
                        field: `translationUserTemplate.${where}`,
                        door,
                        mode,
                        placeholder: 'sharedContext',
                        message: `[${where}] The \${sharedContext} placeholder is missing — previous/future context will not reach the user prompt through this template.`
                    });
                }
                if (!userTemplate.includes('${anchorDirective}')) {
                    warnings.push({
                        code: 'placeholder_missing',
                        field: `translationUserTemplate.${where}`,
                        door,
                        mode,
                        placeholder: 'anchorDirective',
                        message: `[${where}] The \${anchorDirective} placeholder is missing — the channel anchor is appended at the end instead.`
                    });
                }
                // (d) E2 amaran: envelope Anthropic dibuang melalui slot.
                if (door === 'anthropic' && !userTemplate.includes('${subtitleInputOpen}')) {
                    warnings.push({
                        code: 'envelope_removed',
                        field: `translationUserTemplate.${where}`,
                        door,
                        mode,
                        placeholder: 'subtitleInputOpen',
                        message:
                            '[anthropic] The <subtitle_input> envelope is not in this template — the provider wraps the data again when it is missing.'
                    });
                }
            }
        }
    }

    return { fieldErrors, warnings };
}

/**
 * Sanitasi baris yang dibaca dari storan (edisi tangan / replika lama).
 * [SANDBOX-TUNING v3.39.7] Medan tuning: integer dalam julat dikekalkan;
 * selain itu (termasuk baris LEGASI pra-v3.39.7 tanpa medan) → null =
 * default enjin. Baris legasi kekal 100% sah — tiada migrasi diperlukan.
 */
function sanitizeRow(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.enabled !== 'boolean') return null;
    const t = raw.translationSystemTemplate;
    const f = raw.malayFewShot;
    const r = raw.malayTargetLanguageRules;
    // [USER-TEMPLATE v3.46.0] Baris legasi tanpa medan → null (laluan lalai).
    // [PER-DOOR v3.48.0] String tunggal lama dan peta kedua-duanya diterima.
    const ut = raw.translationUserTemplate;
    if (t !== null && t !== undefined && typeof t !== 'string') return null;
    if (f !== null && f !== undefined && typeof f !== 'string') return null;
    if (r !== null && r !== undefined && typeof r !== 'string') return null;
    if (ut !== null && ut !== undefined && typeof ut !== 'string' && (typeof ut !== 'object' || Array.isArray(ut))) {
        return null;
    }
    const tuning = {};
    for (const field of TUNING_FIELDS) {
        const v = raw[field];
        const limits = TUNING_LIMITS[field];
        tuning[field] = typeof v === 'number' && Number.isInteger(v) && v >= limits.min && v <= limits.max ? v : null;
    }
    return {
        schema: 1,
        enabled: raw.enabled,
        translationSystemTemplate: typeof t === 'string' ? t : null,
        malayFewShot: typeof f === 'string' ? f : null,
        // [TARGET-LANGUAGE-RULES 2026-11-21] Baris legasi tanpa medan → null
        // (fall-back rasmi pack) — kompatibel ke belakang.
        malayTargetLanguageRules: typeof r === 'string' ? r : null,
        // [USER-TEMPLATE v3.46.0] Baris legasi tanpa medan → null.
        // [PER-DOOR v3.48.0] Sentiasa peta 3 pintu ternormal (string lama
        // dikembangkan; pintu hilang mewarisi Gemini) supaya snapshot dan UI
        // tidak pernah melihat peta separa.
        translationUserTemplate: normalizeUserTemplateMap(ut),
        batchSize: tuning.batchSize,
        previousContextSize: tuning.previousContextSize,
        futureContextSize: tuning.futureContextSize,
        savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : null
    };
}

/**
 * Simpan baris: pengesahan → persist (SESSION, TIDAK TTL) → SNAPSHOT
 * DISGERAKAN SEBELUM pulangan (pengetatan Owner #1) supaya bacaan
 * terjemahan seterusnya pada replika ini melihat teks baharu serta-merta.
 * @throws {SandboxFieldError} bila pengesahan gagal (400 route).
 */
async function saveLiveRow(row) {
    const { fieldErrors } = validateRow(row);
    if (fieldErrors.length > 0) throw new SandboxFieldError(fieldErrors);

    const adapter = await resolveAdapter();
    const persist = {
        schema: 1,
        enabled: row.enabled === true,
        translationSystemTemplate: row.translationSystemTemplate ?? null,
        malayFewShot: row.malayFewShot ?? null,
        // [TARGET-LANGUAGE-RULES 2026-11-21] Persist rules eksperimen.
        malayTargetLanguageRules: row.malayTargetLanguageRules ?? null,
        // [USER-TEMPLATE v3.46.0] Persist user lane (null = struktur lalai).
        translationUserTemplate: row.translationUserTemplate ?? null,
        // [SANDBOX-TUNING v3.39.7] Persist medan tuning (null = default enjin);
        // validateRow di atas sudah menolak nilai luar julat sebelum ke sini.
        batchSize: row.batchSize ?? null,
        previousContextSize: row.previousContextSize ?? null,
        futureContextSize: row.futureContextSize ?? null,
        savedAt: new Date().toISOString()
    };
    // [AUDIT v3.56.0] Kedua-dua adapter sebenar memulangkan false bila tulisan
    // gagal (kuota, ralat Redis, belum sedia) — ia TIDAK melontar. Hasil mesti
    // disemak: tanpa ini baris "disimpan" mengaktifkan teks eksperimen yang
    // tidak pernah bertahan (hilang selepas restart).
    const persisted = await adapter.set(SANDBOX_REDIS_KEY, persist, StorageAdapter.CACHE_TYPES.SESSION, null);
    if (persisted === false) {
        log.warn(() => '[PromptSandboxLiveStore] simpanan ditolak adapter — snapshot tidak diubah');
        throw new SandboxPersistError('save');
    }

    // Pengetatan Owner #1: snapshot segerak DALAM pengendali save — jangan
    // tunggu tetingkap TTL. (resolveAdapter boleh gagal di atas — pengendali
    // route menukar ia kepada 503; snapshot tidak disentuh bila gagal.)
    snapshot = { row: sanitizeRow(persist), fetchedAt: Date.now() };
    return snapshot.row;
}

/** Reset: padam baris + kosongkan snapshot (kembali kepada fail → official). */
async function deleteLiveRow() {
    const adapter = await resolveAdapter();
    // [AUDIT v3.56.0] delete(false) = baris TIDAK dipadam. Tanpa semakan ini
    // reset dilaporkan berjaya sedangkan baris kekal dan akan hidup semula
    // pada bacaan berikutnya. Snapshot aktif dipelihara supaya teks wayar
    // tidak berubah secara tiba-tiba.
    const deleted = await adapter.delete(SANDBOX_REDIS_KEY, StorageAdapter.CACHE_TYPES.SESSION);
    if (deleted === false) {
        log.warn(() => '[PromptSandboxLiveStore] padaman ditolak adapter — snapshot tidak diubah');
        throw new SandboxPersistError('delete');
    }
    invalidate();
}

// ── Suntikan uji-sahaja ────────────────────────────────────────────────

function __setLiveRowForTests(row) {
    testRow = sanitizeRow(row);
}

function __resetLiveRowForTests() {
    testRow = null;
    invalidate();
}

function __setAdapterForTests(adapter) {
    testAdapter = adapter;
    adapterPromise = null;
}

module.exports = {
    getLiveRow,
    refreshRow,
    refreshIfStale,
    invalidate,
    saveLiveRow,
    deleteLiveRow,
    validateRow,
    SandboxFieldError,
    SandboxPersistError,
    SANDBOX_REDIS_KEY,
    SNAPSHOT_TTL_MS,
    MAX_FIELD_CHARS,
    __setLiveRowForTests,
    __resetLiveRowForTests,
    __setAdapterForTests
};
