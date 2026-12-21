/**
 * Translation Engine - Unified Subtitle Translation
 *
 * Clean, simple, predictable translation workflow:
 * 1. Parse SRT into entries
 * 2. Translate in batches (real-time progress after each batch)
 * 3. Auto-chunk large batches transparently when needed
 * 4. Stream results entry-by-entry as they complete
 * 5. No time-based checkpoints - everything is event-driven
 *
 * Benefits:
 * - Single code path for all files (small/large)
 * - Perfect timing preservation
 * - Real-time progressive delivery
 * - Simple, predictable behavior
 * - Automatic optimization
 */

const { parseSRT, toSRT } = require('../utils/subtitle');
const GeminiService = require('./gemini');
const { DEFAULT_TRANSLATION_PROMPT } = GeminiService;
// [BASIC-MODE PURITY v3.9.51] runPreflightSemanticPass tidak lagi diperlukan
// di sini — Fasa 0 kini eksklusif Agent Inspector (agentInspector.runPreflightPass dalaman
// menggunakan modul subfaberPreflight sendiri). Import orphan digugurkan.
// [UNIVERSAL-FIX] Target-conditional few-shot / NOT-LOCKED guidance — pack
// di-resolve mengikut bahasa sasaran (Malay → malay.js; lain → generic.js).
const { getLanguagePack, isMalayTarget } = require('./prompts/languagePacks');
// [PROMPT REBUILD v2] Sempadan split system/user (fix hantar-dua-kali).
const { SUBFABER_PROMPT_BOUNDARY } = require('./utils/structuredPrompt');
// [TRINITY FASA 1 — Mandat Owner 2026-10-19] SystemPart statik Agent Translation
// kini Single Source of Truth di prompts/trinity/translation/core.js. Satu
// prompt kanonik digunakan untuk semua konfigurasi, dengan varian Basic
// standalone dan varian Pro yang kekal mengikut mod operasi.
const { TRANSLATION_SYSTEM_TEMPLATE } = require('./prompts/trinity/translation/core');
// [PROMPT-SANDBOX v3.38.0 — Mandat Owner 2026-11-16] Suis eksperimen Owner:
// resolver memilih pasangan EFEKTIF (rasmi ATAU eksperimen promptSandbox.js).
// core.js / malay.js TIDAK pernah dimutasi — eksport rasmi kekal suci.
// [SANDBOX-TUNING v3.39.7] TUNING_LIMITS turut diimport untuk sanitasi
// defensif enjin (nilai baris rosak → julat selamat, bukan kegagalan).
const { resolvePromptSandbox, TUNING_LIMITS } = require('../config/promptSandbox');
// [TRINITY FASA 3 — Mandat Owner 2026-10-19] Channel-native static dispatch:
// builder dibungkus (bind) SEKALI pada constructor; prompt batch dibina melalui
// wrapper pintu (gemini anchor continuation / openai arahan eksplisit /
// anthropic data-first) — sifar semakan if-channel dalam gelung terjemahan.
// Wire-format kekal sentinel system+BOUNDARY+user (semua provider split sama).
const { resolveTrinityPrompt } = require('./prompts/trinity');
// [MARKUP-INTEGRITY PHASE 1 — Mandate Owner 2026-12-14] Lapisan markup
// deterministik (classify → M1 serialise → diff). Modul daun, sifar state.
const {
    canonicalizeBreaks,
    tokenize,
    classifyMarkup,
    serializeMultilineTags,
    diffMarkup,
    serializationPreservesFormatting,
    countBreaks,
    tagSequence,
    BR_MARKER_PATTERN
} = require('./utils/markupIntegrity');
// [E2 v3.48.0] Envelope Anthropic SSUT untuk slot templat sandbox.
const { SUBTITLE_INPUT_OPEN, SUBTITLE_INPUT_CLOSE } = require('./prompts/trinity/wrapperUtils');
// [TOTAL-PURGE v3.36.0 — Mandat Owner] Lapisan MONKEY dimusnahkan:
// mechanicalValidator DIBUANG; retryDiagnostics kekal untuk laluan
// SEMANTIK Agent Inspector (7-jenayah DUAL-AI) sahaja.
const {
    buildRetryDiagnosticBlock,
    injectRetryDiagnostics,
    preserveVerifiedEntries,
    selectRetryFindings
} = require('./utils/retryDiagnostics');
// [AGENT-INSPECTOR-OBS] Namespace import (bukan destructure) — mudah di-stub dalam
// ujian. Telemetri tulen: tiada panggilan API tambahan.
const sentry = require('../utils/sentry');
const crypto = require('crypto');
const log = require('../utils/logger');
const { handleCaughtError } = require('../utils/errorClassifier');
const { normalizeTargetLanguageForPrompt } = require('./utils/normalizeTargetLanguageForPrompt');
const {
    recordKeyError: recordKeyErrorRedis,
    isKeyCoolingDown: isKeyCoolingDownRedis,
    getNextRotationIndex,
    resetKeyHealth
} = require('../utils/sharedCache');
const { executeParallelTranslation } = require('../utils/parallelTranslation');
// Rate-limiting throttle helper: Client-side pacing delay.
// BETA RUN 7 (2026-09-27, Zero Pacing): PACING_DELAY_MS dimansuhkan (0ms).
// Latensi semakan kelompok GLM-5.3 (11s-16s) sudah bertindak sebagai penimbal
// semula jadi antara dispatch — jeda tidur buatan 5.0s hanya menambah wall-clock
// tanpa perlindungan rate-limit tambahan pada Gemini. Guard `<= 0` kekal
// supaya pemalar ini boleh diaktifkan semula tanpa perubahan struktur.
const PACING_DELAY_MS = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// [BR-PARITY v3.x — Mandat Owner 2026-10-23; R2 2026-12-14] Konstanta break
// logik kini MILIK markupIntegrity.js dan di-import di atas — satu definisi
// sebenar untuk pembinaan payload, reconcileBrParity(), stage 4 dan lapisan
// markup. Tiada salinan kedua.

// [MARKUP-INTEGRITY PHASE 1] Kira break "speaker-turn" dalam teks: '\n' yang
// baris berikutnya bermula dengan penanda dialog ('-', '--', '–', '—' +
// ruang). Diagnostik sahaja — tiada penyisipan automatik (mandat Owner).
// [F1 2026-12-14] Bentuk break kanonik (marker AI = '\n'). Marker yang
// dibungkus format ('<i>- </i>') dikenali supaya penanda dialog dalam teks
// berformat tidak dilaporkan hilang secara palsu.
const DIALOGUE_MARKER_RE = /^\s*(?:<[^<>]+>\s*)*(?:-|--|–|—)\s/;
function countSpeakerTurnBreaks(text) {
    const lines = canonicalizeBreaks(text).split('\n');
    let count = 0;
    for (let i = 1; i < lines.length; i++) {
        if (DIALOGUE_MARKER_RE.test(lines[i])) count += 1;
    }
    return count;
}

// [MALAY-SANITIZER-SET-ASIDE 2026-11-08 — Mandat Owner]
// Penentu ini mengawal blok "hybrid sanitizer" Melayu dalam cleanTranslatedText().
// Lalai FALSE: sanitizer diketepikan daripada laluan runtime kerana ia berjalan
// tanpa syarat bahasa (merosakkan Bahasa Indonesia dan memasukkan perkataan
// Melayu ke dalam terjemahan bukan-Melayu). Kod asal kekal di dalam fail ini
// (tidak dihapus) dan senarai merah boleh-diaktifkan-sendirinya berada di
// src/services/utils/malayHybridSanitizer.js — ubah ke TRUE hanya dengan mandat
// Owner yang jelas dan pengesahan kualiti untuk bahasa sasaran tertentu.
const MALAY_HYBRID_SANITIZER_ENABLED = false;

// Extract normalized tokens from a language label/code (split on common separators)
function tokenizeLanguageValue(value) {
    return String(value || '')
        .normalize('NFKD') // strip accents/diacritics for safer comparisons
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9+]+/g)
        .filter(Boolean);
}

// RTL language detection (codes and human-readable names)
function isRtlLanguage(lang) {
    const tokens = tokenizeLanguageValue(lang);
    if (tokens.length === 0) return false;

    const rtlTokens = new Set([
        'ar',
        'ara',
        'arabic',
        'he',
        'heb',
        'hebrew',
        'fa',
        'fas',
        'per',
        'persian',
        'farsi',
        'ur',
        'urd',
        'urdu',
        'ps',
        'pus',
        'pushto',
        'pashto',
        'ku',
        'ckb',
        'kur',
        'kurdish',
        'sorani',
        'dv',
        'div',
        'dhivehi',
        'yi',
        'yid',
        'yiddish'
    ]);

    // Match against individual tokens only (prevents false positives like "Turkish" matching "ur")
    return tokens.some((token) => {
        // Avoid false positives like "Sichuan Yi" (Yi is LTR; Yiddish uses the same ISO-639-1 code)
        if (token === 'yi') {
            return tokens.length === 1 || tokens.includes('yid') || tokens.includes('yiddish');
        }
        return rtlTokens.has(token);
    });
}

function wrapRtlText(text) {
    const str = String(text || '');
    // Skip if already contains bidi markers
    if (/(?:\u200e|\u200f|\u202a|\u202b|\u202c|\u202d|\u202e)/u.test(str)) {
        return str;
    }
    const start = '\u202B'; // RLE - start RTL embedding
    const end = '\u202C'; // PDF - pop directional formatting
    return str
        .split('\n')
        .map((line) => (line ? `${start}${line}${end}` : line))
        .join('\n');
}

// Entry-level cache for translated subtitle entries
const entryCache = new Map();
const MAX_ENTRY_CACHE_SIZE = parseInt(process.env.ENTRY_CACHE_SIZE) || 100000;

// Configuration constants
const MAX_TOKENS_PER_BATCH = parseInt(process.env.MAX_TOKENS_PER_BATCH) || 25000; // Max tokens before auto-chunking
const NATIVE_BATCH_PROVIDER_NAMES = new Set(['deepl', 'googletranslate']);
// Entry cache disabled by default - causes stale data on cache resets and not HA-aware
// Only useful for repeated translations with identical config (rare)
const CACHE_TRANSLATIONS = process.env.CACHE_TRANSLATIONS === 'true'; // Enable/disable entry caching

/**
 * OWNER MANDATE 2026-11-09: formula SubFaber = 20+200+10.
 * Bersama slim system prompt (~450 BPE) + BPE tokenizer guard.
 * Sliding window 20/10; previousMemory membawa coherence antara batch.
 * Enjin SubFaber adalah enjin TUNGGAL — tiada env override.
 */
const SUBFABER_BATCH_SIZE = 200;
const SUBFABER_PREVIOUS_CONTEXT_SIZE = 20;
const SUBFABER_FUTURE_CONTEXT_SIZE = 10;

/**
 * [SANDBOX-TUNING v3.39.7] Sanitasi satu medan tuning: integer sahaja;
 * integer luar julat → CLAMP ke sempadan terdekat; selain itu → default
 * enjin. Sifar kegagalan — baris Redis rosak/hand-edit tidak pernah
 * merosakkan enjin. (Resolver sudah menolak nilai rosak pada panel;
 * ini lapisan defensif kedua untuk baris yang ditulis luar panel.)
 */
function sanitizeTuningValue(rawValue, defaultValue, limits) {
    if (typeof rawValue !== 'number' || !Number.isInteger(rawValue)) return defaultValue;
    return Math.min(limits.max, Math.max(limits.min, rawValue));
}
// [SCENE-GAP 2026-11-19 — Mandat Owner, Fasa 1] Penjajaran potongan batch pada
// jurang senyap babak: koridor carian ±20 entri (diskala min(20, floor(size/10))
// supaya pemanggil batch kecil kekal tegar) dan ambang senyap 2,000ms — jurang
// di bawah ambang bukan sempadan babak. Sifar panggilan AI; deterministik penuh.
const SCENE_GAP_CORRIDOR_MAX = 20;
const SCENE_GAP_SILENCE_MS = 2000;

// [TERM-DRIFT 2026-11-19 — Mandat Owner, Fasa 1] Sweep telemetri konsistensi
// istilah whole-file (Pro sahaja, READ-ONLY, fail-open). Padanan selamat
// imbuhan Melayu: awalan produktif (meny|mem|men|me|di|ke|se|ber|ter|peng|pem|
// pen|pe) dibenarkan sebelum kata pertama sasaran; akhiran partikel
// (nya|lah|kah|an) selepas kata akhir; bentuk SUMBER dipadankan sempadan
// perkataan tulen — kebocoran sumber = isyarat drift paling kuat.
const DRIFT_PREFIX_RE = '(?:meny|mem|men|me|di|ke|se|ber|ter|peng|pem|pen|pe)?';
const DRIFT_SUFFIX_RE = '(?:nya|lah|kah|an)?';
const DRIFT_DETAILS_CAP = 20; // butir drift dibatas supaya stats kekal ringkas

function escapeDriftRe(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parse satu stempel masa SRT "HH:MM:SS,mmm" → milisaat. Pulangkan null bila
 * format tidak sah (defensif — jurang kemudiannya 0 → potongan nominal).
 */
function parseSrtTimeMs(stamp) {
    const m = /^(\d+):(\d{2}):(\d{2}),(\d{3})$/.exec(String(stamp || '').trim());
    if (!m) return null;
    return (parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10)) * 1000 + parseInt(m[4], 10);
}

/**
 * Jurang senyap antara dua entri berturutan: startTime entri seterusnya
 * dikurangkan endTime entri sebelumnya. Timecode rosak/hilang → 0 (bukan
 * sempadan babak); tidak pernah negatif (defensif terhadap overlap SRT).
 */
function sceneGapMs(prevEntry, nextEntry) {
    const prevEnd = parseSrtTimeMs(String(prevEntry?.timecode || '').split('-->')[1]);
    const nextStart = parseSrtTimeMs(String(nextEntry?.timecode || '').split('-->')[0]);
    if (prevEnd === null || nextStart === null) return 0;
    return Math.max(0, nextStart - prevEnd);
}

/**
 * Bina matcher bentuk sasaran kanonik dengan toleransi imbuhan Melayu.
 * Kata tunggal: prefix?+core+suffix?; kata majmuk: prefix? pada kata pertama,
 * suffix? pada kata akhir, kata tengah verbatim (pemisah \s+ fleksibel).
 */
function buildTargetMatcher(target) {
    const words = String(target || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return null;
    const first = escapeDriftRe(words[0]);
    const last = escapeDriftRe(words[words.length - 1]);
    let core;
    if (words.length === 1) {
        core = `${DRIFT_PREFIX_RE}${first}${DRIFT_SUFFIX_RE}`;
    } else {
        const middle = words
            .slice(1, -1)
            .map((w) => `\\s+${escapeDriftRe(w)}`)
            .join('');
        core = `${DRIFT_PREFIX_RE}${first}${middle}\\s+${last}${DRIFT_SUFFIX_RE}`;
    }
    try {
        return new RegExp(`\\b${core}\\b`, 'iu');
    } catch (_) {
        return null; // fail-open: istilah tidak dipantau, sweep berterusan
    }
}

/**
 * [TERM-DRIFT 2026-11-19] Sweep deterministik konsistensi istilah pada output
 * terjemahan. BACA-SAHAJA: tiada mutasi entri; tiada auto find-and-replace.
 * Drift = bentuk SUMBER masih hadir dalam output (kebocoran salinan malas)
 * walaupun bentuk sasaran turut hadir. Absent = tiada bentuk sumber ATAU
 * sasaran langsung. Input rosak → kiraan sifar, tidak pernah throw (fail-open).
 */
function sweepTermDrift(terms, entries) {
    const result = { checked: 0, consistent: 0, drifted: 0, absent: 0, driftDetails: [] };
    try {
        if (!Array.isArray(terms) || terms.length === 0) return result;
        if (!Array.isArray(entries)) return result;
        const haystack = entries
            .map((e) => (e && typeof e.text === 'string' ? e.text : String(e?.text || '')))
            .join('\n');
        if (!haystack.trim()) {
            // Output kosong/rosak — jangan mengira istilah sebagai absent palsu.
            return result;
        }
        for (const term of terms) {
            if (!term || typeof term !== 'object') continue;
            const source = String(term.source || '').trim();
            const target = String(term.target || '').trim();
            if (!source || !target) continue;
            result.checked++;
            const targetRe = buildTargetMatcher(target);
            const sourceRe = new RegExp(`\\b${escapeDriftRe(source)}\\b`, 'iu');
            const sourceSeen = sourceRe.test(haystack);
            const targetSeen = targetRe ? targetRe.test(haystack) : false;
            if (sourceSeen) {
                result.drifted++;
                result.driftDetails.push({ source, target });
            } else if (targetSeen) {
                result.consistent++;
            } else {
                result.absent++;
            }
        }
    } catch (err) {
        // Fail-open: telemetri tidak pernah mengganggu penghantaran sarikata.
        log.warn(() => `[TermDrift] Sweep aborted (fail-open): ${err?.message || err}`);
    }
    return result;
}

/**
 * [TERM-DRIFT 2026-11-19] Kumpul senarai istilah dipantau daripada KNP Fasa 0:
 * terms[].source→target + characters[].name→canonical_address/direct_address.
 * Alamat null dikecualikan (tiada keputusan untuk dipantau). KNP rosak → [].
 */
function collectDriftTermsFromKnp(knp) {
    if (!knp || typeof knp !== 'object') return [];
    const out = [];
    const seen = new Set();
    const push = (source, target) => {
        const s = String(source || '').trim();
        const t = String(target || '').trim();
        if (!s || !t) return;
        const key = `${s}\u2192${t}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ source: s, target: t });
    };
    if (Array.isArray(knp.terms)) {
        for (const t of knp.terms) {
            if (t && typeof t === 'object') push(t.source, t.target);
        }
    }
    if (Array.isArray(knp.characters)) {
        for (const c of knp.characters) {
            if (c && typeof c === 'object') {
                push(c.name, c.canonical_address);
                push(c.name, c.direct_address);
            }
        }
    }
    return out;
}

// Module-level shared key health tracking across engine instances.
// MULTI-INSTANCE: Now backed by Redis via sharedCache utilities.
// Keys with repeated errors are skipped by all engines across ALL PODS,
// preventing a bad key from being retried by any instance.
// Local Map is kept as a fast cache layer; Redis is source of truth.
const _sharedKeyHealthErrors = new Map(); // Local cache: apiKey -> { count: number, lastError: number }

/**
 * [B1-FIX] Kilang tunggal bagi skema translationStats.
 * Digunakan oleh konstruktor enjin dan oleh worker selari
 * (parallelTranslation.js) supaya tiada jurang medan antara enjin induk
 * dengan worker — dahulu stats worker zero-kan tanpa `incidents`,
 * `crimesDetectedByType`, `mechanicalRetries` menghidupkan TypeError pada
 * gate mekanikal v3.31.0 (batch worker >= 1) dan pada _recordCrime.
 * Medan kontekstual (workflow/keyRotationMode/streaming) diambil dari enjin
 * pembekal bila diisi; worker mewarisi konteks induk melalui klon.
 */
function createDefaultStats(engine) {
    return {
        // Tier 1: Critical diagnostics
        usedSecondaryProvider: false,
        secondaryProviderName: '',
        primaryFailureReason: '',
        secondaryFailureReason: '', // Error message from secondary provider when it also failed
        secondaryErrorTypes: [], // Error types encountered on the secondary provider side
        rateLimitErrors: 0,
        keyRotationRetries: 0,
        errorTypes: [], // Error types from main provider retry chain
        // Tier 2: Quality/performance
        mismatchDetected: false,
        missingEntries: 0,
        recoveredEntries: 0,
        // v1.6.1 telemetry: batches whose first slot arrived WITHOUT an opening
        // tag (Rule 7 compliant continuation) and was rebuilt by the smart
        // preamble scrubber instead of triggering two-pass recovery.
        untaggedFirstSlotCount: 0,
        entryCount: 0,
        batchCount: 0,
        // Tier 3: Configuration context
        workflow: engine?.translationWorkflow,
        keyRotationMode: engine?.keyRotationConfig?.enabled ? engine.keyRotationConfig.mode || 'per-batch' : 'disabled',
        subfaberEngine: true, // TOTAL PURGE: enjin tunggal — sentiasa SubFaber
        parallelBatchesUsed: false,
        streaming: engine?.enableStreaming,
        // Tier 4: FinOps incident log — each entry describes one recovery
        // operation with the tokens burned by the failed attempt(s).
        incidents: [],
        // DUAL-AI: Agent Inspector telemetry
        // [BS#1] NOTA PENAMAAN: `agentInspectorInspections` mengira VERDICT LULUS
        // sahaja (semantik legasi). `agentInspectorBatchesInspected` mengira SEMUA
        // semakan yang selesai dipanggil — penyebut nisbah corak & liputan.
        // Kedua-duanya BERBEZA MAKSUD. Jangan dicampur dalam dashboard.
        agentInspectorUsed: false, // Fasa 0 dijalankan oleh Agent Inspector
        agentInspectorFailures: 0, // kegagalan API/rosak (fail-open count)
        agentInspectorInspections: 0, // (LEGASI) verdict LULUS sahaja — lihat NOTA PENAMAAN di atas
        agentInspectorRetries: 0, // semantic retry dilaksanakan
        // [AGENT-INSPECTOR-OBS P0] Circuit breaker visibility (semua additive, default selamat)
        agentInspectorCircuitOpened: false, // transisi sekali per fail
        agentInspectorCircuitOpenAtPhase: null, // 'preflight' | 'inspection'
        agentInspectorCircuitOpenAtBatch: null, // 1-based; 0 untuk fasa preflight (K1)
        agentInspectorFailuresBeforeOpen: 0, // snapshot agentInspectorFailures saat transisi
        agentInspectorBatchesInspected: 0, // penyebut (semua semakan lengkap — bukan PASS-only; beza dgn agentInspectorInspections legasi)
        agentInspectorBatchesSkippedAfterOpen: 0, // batch tanpa perlindungan selepas open
        // [AGENT-INSPECTOR-OBS P3] Crime pattern tracking (observation-only)
        // [KNP-ALIGNMENT 2026-10-07] TERM ditambah ke taksonomi telemetry.
        // [TOTAL-PURGE v3.36.0] mechanicalRetries DIBUANG (lapisan MONKEY).
        crimesDetectedByType: { MERGE: 0, DROP: 0, PHANTOM: 0, SHIFT: 0, UNTRANSLATED: 0, REGISTER: 0, TERM: 0 },
        crimesResolvedByRetry: 0, // hanya re-verdict LULUS yang disahkan (K3)
        crimePatternDetected: null, // → array string (K2)
        crimeBatchIndices: { MERGE: [], DROP: [], PHANTOM: [], SHIFT: [], UNTRANSLATED: [], REGISTER: [], TERM: [] }, // cap 50/type
        // [TERM-DRIFT 2026-11-19 — Mandat Owner Fasa 1] Telemetri konsistensi
        // istilah whole-file. Pro sahaja; Basic kekal sifar (purity v3.9.51).
        termDrift: { checked: 0, consistent: 0, drifted: 0, absent: 0 }
    };
}

class TranslationEngine {
    // [B1-FIX] Kaedah statik — worker selari (parallelTranslation.js) mencapai
    // kilang ini melalui rantaian prototaip (Object.getPrototypeOf(engine)
    // .constructor) tanpa import, mengelakkan kebergantungan membulat.
    // [R2] Definisi break logik yang dikongsi — didedahkan supaya keunggulan
    // satu SSOT boleh dibuktikan oleh ujian dan diguna pembina payload.
    static BR_MARKER_PATTERN = BR_MARKER_PATTERN;

    static createDefaultStats(engine) {
        return createDefaultStats(engine);
    }

    // [TERM-DRIFT 2026-11-19] Eksport statik bagi ujian regresi — sweep murni
    // deterministik, tiada keadaan enjin diperlukan.
    static sweepTermDrift(terms, entries) {
        return sweepTermDrift(terms, entries);
    }

    static collectDriftTermsFromKnp(knp) {
        return collectDriftTermsFromKnp(knp);
    }
    constructor(geminiService, model = null, advancedSettings = {}, options = {}) {
        this.gemini = geminiService?.primary || geminiService;
        // [M2-FIX 2026-11-14] Dua laluan wayar fallback kini keduanya sah:
        // (1) pembungkus factory { primary, fallback } sebagai geminiService,
        // (2) options.fallbackProvider terus (sebelum ini diabaikan senyap —
        //     pemanggil yang wayar begitu kehilangan fallback tanpa isyarat,
        //     red probe .tmp/m2-red-probe.test.js M2-A/M2-B).
        this.fallbackProvider = geminiService?.fallback || options.fallbackProvider || null;
        this.providerName = options.providerName || 'gemini';
        this.fallbackProviderName = options.fallbackProviderName || (this.fallbackProvider ? 'fallback' : '');
        if (!this.fallbackProviderName && this.fallbackProvider?.providerName) {
            this.fallbackProviderName = this.fallbackProvider.providerName;
        }
        // [M2-FIX 2026-11-14] fallbackChannel mesti cermin pintu fallback SEBENAR
        // pada translateBatch() (:1584). Pembekal telanjang membawa trinityChannel
        // sendiri; pembungkus cascade (fallback nested) tidak — unwrap sekali di
        // sini supaya re-wrap prompt sentiasa menggunakan kontrak pintu fallback,
        // bukan pintu primer (anchor Gemini bocor ke Anthropic/OpenAI).
        if (!this.fallbackProvider?.trinityChannel && this.fallbackProvider?.fallback?.trinityChannel) {
            this.fallbackProvider.trinityChannel = this.fallbackProvider.fallback.trinityChannel;
        }
        this.model = model;
        // [TRINITY FASA 3 — Mandat Owner 2026-10-19] Static dispatch: builder
        // prompt channel-native dikunci SEKALI di sini (default 'gemini' —
        // wire-format sentinel IDENTIK dengan pra-Fasa 3 untuk laluan Gemini;
        // option trinityChannel dari factory menetapkan pintu sebenar).
        // Sifar semakan if-channel dalam gelung terjemahan aktif.
        this.trinityChannel = options.trinityChannel || this.gemini?.trinityChannel || 'gemini';
        this._trinityPromptBuilder = resolveTrinityPrompt('translation', this.trinityChannel);
        this.trinityMode = String(options.trinityMode || '').toLowerCase() === 'basic' ? 'basic' : 'pro';
        // [SINGLE-TEMPLATE 2026-11-14 — Mandat Owner] SATU templat kanonik untuk
        // kedua-dua mod; perbezaan Pro/Basic ialah DATA (konteks preflight),
        // bukan teks arahan.
        // [PROMPT-SANDBOX v3.38.0] Pasangan EFEKTIF dipilih SEKALI per
        // instance: Basic, Pro, keempat-empat laluan retry, dan fallback
        // berkongsi pilihan yang sama (sifar oscilasi mid-flight).
        this._promptSandbox = resolvePromptSandbox({
            officialTemplate: TRANSLATION_SYSTEM_TEMPLATE,
            officialMalayFewShot: getLanguagePack('Malay').fewShot,
            // [TARGET-LANGUAGE-RULES 2026-11-21] Official ketiga: rules BM.
            officialMalayTargetLanguageRules: getLanguagePack('Malay').targetLanguageRules
        });
        this.translationTemplate = this._promptSandbox.template;
        // TOTAL PURGE (Mandat 2026-09-25): SubFaber ialah enjin tunggal.
        // Batch size dihardcode 200 (OWNER MANDATE 2026-11-09) —
        // tiada env override. [SANDBOX-TUNING v3.39.7] Kini medan tunggal
        // yang boleh ditala MELALUI BARIS SANDBOX (gelung eksperimen panel —
        // keutamaan sama seperti teks prompt: injection ujian > baris Redis
        // > default enjin); produksi tanpa baris sandbox kekal 200/20/10.
        this.batchSize = sanitizeTuningValue(
            this._promptSandbox.tuning?.batchSize,
            SUBFABER_BATCH_SIZE,
            TUNING_LIMITS.batchSize
        );
        this.previousWindowSize = sanitizeTuningValue(
            this._promptSandbox.tuning?.previousContextSize,
            SUBFABER_PREVIOUS_CONTEXT_SIZE,
            TUNING_LIMITS.previousContextSize
        );
        this.futureWindowSize = sanitizeTuningValue(
            this._promptSandbox.tuning?.futureContextSize,
            SUBFABER_FUTURE_CONTEXT_SIZE,
            TUNING_LIMITS.futureContextSize
        );
        // SINGLE-BATCH PURGE (2026-09-29): mod single-batch dibuang sepenuhnya —
        // SubFaber kini SATU workflow sahaja (chunking/batch). Tiada option
        // singleBatchMode, tiada laluan translateSubtitleSingleBatch.
        this.enableStreaming =
            options.enableStreaming !== false && typeof this.gemini?.streamTranslateSubtitle === 'function';
        this.maxTokensPerBatch = MAX_TOKENS_PER_BATCH;
        this.advancedSettings = advancedSettings || {};

        // SubFaber Engine (enjin TUNGGAL — Total Purge Mandat 2026-09-25):
        // Pre-Flight Semantic Pass (Fasa 0) + sliding context buffer
        // (<previous_content>/<subsequent_content>) + persona VideoLingo.
        // Tiada flag, tiada mod legacy batch-context/<m> memory.
        this.preflightContext = null; // Slot state Fasa 0 (theme + terms)

        // DUAL-AI (Mandat Pelaksanaan 2026-09-26): Agent Inspector — Semantic Inspector
        // & Pre-Flight Offloader (glm-5.3-flashx, OpenAI-compatible). null →
        // enjin jalan 100% Gemini (backwards compatible penuh).
        // Basic is standalone at runtime even when imported/preserved Pro
        // credentials still resolve to an Inspector configuration. Construction
        // gating in the handler and this consumer gate provide defense in depth;
        // neither path mutates the stored Trinity credentials.
        this.agentInspector = this.trinityMode === 'basic' ? null : options.agentInspector || null;
        this._agentInspectorSemanticRetries = new Set(); // batchIndex yang sudah guna retry semantik
        // [MARKUP-INTEGRITY PHASE 1] Diagnostik markup disimpan pada skop
        // panggilan (`cleanTranslatedText(text, source, { diagnostics })`),
        // bukan pada instance: tiada keadaan kongsi antara slot atau pekerja.

        // Mismatch retry: number of retries when AI returns wrong entry count (default: 1)
        const rawMismatchRetries = parseInt(this.advancedSettings.mismatchRetries);
        this.mismatchRetries = Number.isFinite(rawMismatchRetries) ? Math.max(0, Math.min(3, rawMismatchRetries)) : 3;

        // Translation workflow is permanently locked to XML Tags.
        // Native batch providers (DeepL/Google Translate) bypass this path entirely
        // through translateBatchNative(), so they are unaffected by the lock.
        this.isNativeBatchProvider = NATIVE_BATCH_PROVIDER_NAMES.has(this.providerName);
        this.translationWorkflow = 'xml';
        this.sendTimestampsToAI = false;

        // Key rotation configuration for per-batch and per-request rotation
        // keyRotationConfig: { enabled: boolean, mode: 'per-request' | 'per-batch', keys: string[], advancedSettings: {} }
        // SECURITY: Store keys in a non-enumerable property to prevent accidental serialization
        if (options.keyRotationConfig && Array.isArray(options.keyRotationConfig.keys)) {
            const filteredKeys = options.keyRotationConfig.keys.filter((k) => typeof k === 'string' && k.trim());
            const sanitizedConfig = {
                enabled: options.keyRotationConfig.enabled === true,
                mode: options.keyRotationConfig.mode || 'per-batch',
                // Merge advancedSettings with engine-level settings so workflow etc. are never lost
                advancedSettings: { ...this.advancedSettings, ...(options.keyRotationConfig.advancedSettings || {}) }
            };
            // Make keys non-enumerable so they won't appear in JSON.stringify or Object.keys
            Object.defineProperty(sanitizedConfig, 'keys', {
                value: filteredKeys,
                enumerable: false,
                writable: false,
                configurable: false
            });
            this.keyRotationConfig = sanitizedConfig;
        } else {
            this.keyRotationConfig = null;
        }

        // Rotation is available when enabled, we have >1 key, and provider is Gemini
        const rotationAvailable =
            this.keyRotationConfig?.enabled === true &&
            Array.isArray(this.keyRotationConfig?.keys) &&
            this.keyRotationConfig.keys.length > 1 &&
            this.gemini instanceof GeminiService;

        // Per-batch: rotate before every batch. Per-request: single key per file but retry rotation still works.
        this.perBatchRotationEnabled = rotationAvailable && this.keyRotationConfig?.mode === 'per-batch';
        // Retry rotation: enabled for BOTH per-batch and per-request modes so error retries can try a different key
        this.retryRotationEnabled = rotationAvailable;

        // Global counter for round-robin key rotation (shared across batches and retries).
        // Seed from the initial key's position so the first rotation advances to the next key
        // instead of always restarting at index 0 (which would waste the initial selectGeminiApiKey call).
        const initialApiKey = this.gemini?.apiKey;
        const initialKeyIndex =
            initialApiKey && this.keyRotationConfig?.keys ? this.keyRotationConfig.keys.indexOf(initialApiKey) : -1;
        this._keyRotationCounter = initialKeyIndex >= 0 ? initialKeyIndex + 1 : 0;

        // Cache model limits across key rotations to avoid redundant API calls
        this._sharedModelLimits = null;

        // Key health tracking: use module-level shared map so errors persist across engine instances.
        // Keys with >= KEY_HEALTH_ERROR_THRESHOLD errors within KEY_HEALTH_COOLDOWN_MS are skipped.
        this._keyHealthErrors = _sharedKeyHealthErrors;

        if (this.perBatchRotationEnabled) {
            log.debug(
                () =>
                    `[TranslationEngine] Per-batch key rotation enabled with ${this.keyRotationConfig.keys.length} keys`
            );
        } else if (this.retryRotationEnabled) {
            log.debug(
                () =>
                    `[TranslationEngine] Per-request key rotation enabled with ${this.keyRotationConfig.keys.length} keys (retry rotation active)`
            );
        }

        // Native batch provider flag was set above during XML workflow initialization.

        const rotationLabel = this.perBatchRotationEnabled
            ? 'per-batch'
            : this.retryRotationEnabled
              ? 'per-request'
              : '';
        log.debug(
            () =>
                `[TranslationEngine] Initialized with model: ${model || 'unknown'}, batch size: ${this.batchSize} (SubFaber), workflow: ${this.translationWorkflow}, mode: batched, mismatchRetries: ${this.mismatchRetries}${rotationLabel ? `, key-rotation: ${rotationLabel}, keys: ${this.keyRotationConfig.keys.length}` : ''}${this.isNativeBatchProvider ? ', native-batch: true' : ''}`
        );

        // [UNIVERSAL-FIX] Bahasa sasaran aktif sesi (untuk pemilihan language pack
        // pada few-shot + NOT-LOCKED guidance). Dikemas kini oleh translateBatch().
        this.currentTargetLanguage = null;

        // Translation diagnostics — accumulated during translation, read by caller after completion.
        // These stats are surfaced on the Translation History cards in Sub Toolbox.
        // B1-FIX: satu kilang skema tunggal; worker selari (parallelTranslation.js)
        // membina stats dari kilang yang sama supaya tiada jurang medan
        // (incidents/crimesDetectedByType/mechanicalRetries) yang menghidupkan
        // TypeError pada gate mekanikal/jenayah batch worker.
        this.translationStats = createDefaultStats(this);
    }

    /**
     * [AGENT-INSPECTOR-OBS P0] Rekod transisi circuit-open (Sekali per fail).
     * K1: batch=0 untuk fasa preflight. K3 guard tiada di sini — transisi
     * diketahui pasti. Sentry single-point: max 1 panggilan per fail.
     * @param {'preflight'|'inspection'} phase
     * @param {number} batch - 1-based batch number (0 untuk preflight)
     */
    _recordAgentInspectorCircuitOpen(phase, batch) {
        if (this.translationStats.agentInspectorCircuitOpened) return;
        this.translationStats.agentInspectorCircuitOpened = true;
        this.translationStats.agentInspectorCircuitOpenAtPhase = phase;
        this.translationStats.agentInspectorCircuitOpenAtBatch = batch;
        this.translationStats.agentInspectorFailuresBeforeOpen = this.translationStats.agentInspectorFailures;
        log.warn(
            () =>
                `[AgentInspector] CIRCUIT OPENED at ${phase} (batch ${batch}) after ${this.translationStats.agentInspectorFailures} failures — inspection degrades to observe-only for the rest of this file`
        );
        try {
            sentry.captureMessage('[AgentInspector] Circuit breaker opened — semantic inspection skipped', 'warning', {
                phase,
                batch,
                failuresBeforeOpen: this.translationStats.agentInspectorFailuresBeforeOpen
            });
        } catch (_) {
            /* telemetri tak boleh menggugat pipeline */
        }
    }

    /**
     * [AGENT-INSPECTOR-OBS P3] Rekod satu jenayah terkesan (observation-only).
     * K4: jenis tak dikenali → abaikan + warn sekali (taksonomi terlindung).
     * Cap 50 entri batch-index per jenis.
     * [BS#4] Corak TIDAK dievaluasi di sini — dievaluasi SEKALI pada
     * ringkasan hujung fail (_logAgentInspectorFileSummary) untuk mengelakkan
     * warn pramatang daripada kluster panas awal.
     * @param {string} type - MERGE|DROP|PHANTOM|SHIFT (atau lain-lain)
     * @param {number} batch - 1-based batch number
     */
    _recordCrime(type, batch) {
        const stats = this.translationStats;
        if (!Object.prototype.hasOwnProperty.call(stats.crimesDetectedByType, type)) {
            if (!stats._unknownCrimeWarned) {
                stats._unknownCrimeWarned = true;
                log.warn(
                    () => `[AgentInspector] Unknown crime type "${type}" detected — ignored from taxonomy counters`
                );
            }
            return;
        }
        stats.crimesDetectedByType[type] += 1;
        const idx = stats.crimeBatchIndices[type];
        if (idx.length < 50) idx.push(batch);
        // [BS#4] Tiada panggilan _checkCrimePattern di sini — lihat docstring.
    }

    /**
     * [AGENT-INSPECTOR-OBS P3] Deteksi corak jenayah berulang (observation-only).
     * Trigger: ≥3 batch unik DAN ≥15% batch diperiksa (fallback: ≥3 batch
     * untuk fail kecil ≤10 batch). Warn SEKALI per jenis (guard array).
     * [BS#4] Dipanggil HANYA dari _logAgentInspectorFileSummary (hujung fail) —
     * satu titik penilaian, nisbah diukur atas penyebut muktamad.
     * @param {string} type
     */
    _checkCrimePattern(type) {
        const stats = this.translationStats;
        const idx = stats.crimeBatchIndices[type];
        const uniqueBatches = new Set(idx).size;
        const total = stats.agentInspectorBatchesInspected;
        const triggered = total > 10 ? uniqueBatches >= 3 && uniqueBatches / total >= 0.15 : uniqueBatches >= 3;
        if (!triggered) return;
        if (!Array.isArray(stats.crimePatternDetected)) stats.crimePatternDetected = [];
        const entry = `${type} in ${uniqueBatches}/${total || '?'} inspected batches${total ? ` (${Math.round((uniqueBatches / total) * 100)}%)` : ''}`;
        if (stats.crimePatternDetected.some((e) => e.startsWith(`${type} `))) return;
        stats.crimePatternDetected.push(entry);
        log.warn(
            () => `[AgentInspector] CRIME PATTERN DETECTED: ${entry} — Agent Translation prompt may need reinforcement`
        );
    }

    /**
    /**
     * [F6] Ringkasan diagnostik markup per-fail — SATU baris log, berbatas.
     * Mengira diagnostik mengikut peringkat (raw / cleaned / rejected) dan
     * jenis; setiap jenis dilaporkan dengan kiraan dan sehingga 3 ID entri
     * contoh. Senyap bila tiada diagnostik. Fail-open mutlak: telemetri tidak
     * pernah mengganggu penghantaran sarikata. Tiada subsistem telemetri baharu.
     * @param {Array<{markupDiagnostics?:Array<{kind:string}>, rawDiagnostics?:Array<{kind:string}>,
     *   rejectedRawDiagnostics?:Array<{kind:string}>, id?:number}>} translatedEntries
     */
    _logMarkupDiagnosticSummary(translatedEntries) {
        try {
            const buckets = new Map();
            const add = (stage, kind, id) => {
                const key = `${stage}:${kind}`;
                if (!buckets.has(key)) buckets.set(key, { stage, kind, count: 0, sampleIds: [] });
                const bucket = buckets.get(key);
                bucket.count += 1;
                if (bucket.sampleIds.length < 3 && !bucket.sampleIds.includes(id)) bucket.sampleIds.push(id);
            };
            for (const entry of translatedEntries || []) {
                const id = entry?.id;
                for (const d of entry?.rawDiagnostics || []) add('raw', d.kind, id);
                for (const d of entry?.markupDiagnostics || []) add('cleaned', d.kind, id);
                for (const d of entry?.rejectedRawDiagnostics || []) add('rejected', d.kind, id);
            }
            if (buckets.size === 0) return;
            const parts = [...buckets.values()]
                .sort((a, b) => a.stage.localeCompare(b.stage) || b.count - a.count)
                .map((b) => `${b.stage}/${b.kind}=${b.count}[${b.sampleIds.join(',')}]`);
            log.warn(() => `[MarkupIntegrity] File summary: ${parts.join(' ')}`);
        } catch (err) {
            log.warn(() => `[MarkupIntegrity] Summary skipped (fail-open): ${err?.message || err}`);
        }
    }

    /**
     * [AGENT-INSPECTOR-OBS] Ringkasan hujung fail. Tier log (owner refinement):
     * WARN  = circuit open ATAU pattern detected ATAU jumlah crime ≥3
     * DEBUG = selainnya (file dengan 1-2 crime minor tidak berbunyi)
     */
    _logAgentInspectorFileSummary() {
        const s = this.translationStats;
        // [BASIC-MODE PURITY v3.9.51 — kelulusan Owner 2026-10-15]: Agent Inspector
        // tidak pernah hidup dalam fail ini (0 batch diinspeksi & 0 di-skip)
        // → JANGAN cetak template kosong "0/0 (100% protected)" — log mesti
        // bersih: benda yang tak hidup tidak bersuara. (Sebelum ini cetak
        // DEBUG kosmetik walaupun tiada Agent Inspector.)
        const totalCoverage = s.agentInspectorBatchesInspected + s.agentInspectorBatchesSkippedAfterOpen;
        if (totalCoverage === 0 && !s.agentInspectorCircuitOpened) {
            return;
        }
        // [AGENT-INSPECTOR-OBS P3/BS#4] Corak dievaluasi SEKALI di hujung fail —
        // mengelakkan warn pramatang daripada kluster panas awal (3 batch
        // berturut yang akhirnya di-dilute di bawah 15%).
        for (const t of ['MERGE', 'DROP', 'PHANTOM', 'SHIFT', 'UNTRANSLATED', 'REGISTER', 'TERM']) {
            if (s.crimesDetectedByType[t] > 0) this._checkCrimePattern(t);
        }
        const totalCrimes = Object.values(s.crimesDetectedByType).reduce((a, b) => a + b, 0);
        const hasPattern = Array.isArray(s.crimePatternDetected) && s.crimePatternDetected.length > 0;
        const coverage = s.agentInspectorBatchesInspected + s.agentInspectorBatchesSkippedAfterOpen;
        const pct = coverage > 0 ? Math.round((s.agentInspectorBatchesInspected / coverage) * 100) : 100;
        // [TERM-DRIFT 2026-11-19] Meterai term-drift dibawa ke dalam FILE SUMMARY
        // (Pro sahaja — Basic tidak pernah mengisi medan ini; purity v3.9.51).
        const driftSuffix =
            s.termDrift && s.termDrift.checked > 0
                ? ` Term drift: checked=${s.termDrift.checked}, consistent=${s.termDrift.consistent}, drifted=${s.termDrift.drifted}, absent=${s.termDrift.absent}.`
                : '';
        const msg = `[AgentInspector] FILE SUMMARY: Circuit opened at ${s.agentInspectorCircuitOpenAtPhase || '—'}${s.agentInspectorCircuitOpened ? ` batch ${s.agentInspectorCircuitOpenAtBatch}` : ''}. Inspection coverage: ${s.agentInspectorBatchesInspected}/${coverage} (${pct}% protected). Crimes: ${JSON.stringify(s.crimesDetectedByType)}, resolved-by-retry: ${s.crimesResolvedByRetry}.${driftSuffix}`;
        if (s.agentInspectorCircuitOpened || hasPattern || totalCrimes >= 3) {
            log.warn(() => msg);
        } else {
            log.debug(() => msg);
        }
    }

    /**
     * Mark the FinOps ledger streams consumed by a FAILED attempt as wasted so
     * the Telegram receipt can split billed tokens into effective vs wasted.
     * Called by retry handlers after they catch an error carrying
     * `finOpsStreamId` (attached by GeminiService on every thrown attempt).
     * @param {string|string[]} streamIds - ledger stream id(s) to mark wasted
     * @private
     */
    _markAttemptWasted(streamIds) {
        if (!global.geminiFinOps || !global.geminiFinOps.streams) return;
        const ids = Array.isArray(streamIds) ? streamIds : [streamIds];
        for (const id of ids) {
            if (id && global.geminiFinOps.streams[id]) {
                const stream = global.geminiFinOps.streams[id];
                if (!stream.wasted) {
                    stream.wasted = true;
                }
            }
        }
    }

    /**
     * Snapshot the current FinOps ledger stream IDs. Used to attribute tokens
     * recorded LATER (by an attempt whose output turns out to be superseded) as
     * wasted — critical for MISMATCH_RETRY, where the original call succeeds
     * (HTTP 200) and therefore never attaches a finOpsStreamId to a thrown error.
     * @returns {string[]}
     * @private
     */
    _snapshotLedgerIds() {
        if (!global.geminiFinOps || !global.geminiFinOps.streams) return [];
        return Object.keys(global.geminiFinOps.streams);
    }

    /**
     * Mark every FinOps ledger stream recorded AFTER the given snapshot as
     * wasted (tokens billed but superseded/discarded), and return the total
     * token count newly marked — used for incident tokensBurned accounting.
     * @param {string[]} snapshotIds - stream ids present before the attempt
     * @returns {number} total tokens newly marked wasted
     * @private
     */
    _markWastedSince(snapshotIds) {
        if (!global.geminiFinOps || !global.geminiFinOps.streams) return 0;
        const before = new Set(Array.isArray(snapshotIds) ? snapshotIds : []);
        let burned = 0;
        for (const id of Object.keys(global.geminiFinOps.streams)) {
            if (before.has(id)) continue;
            const stream = global.geminiFinOps.streams[id];
            if (!stream.wasted) {
                stream.wasted = true;
                burned += (stream.input || 0) + (stream.cached || 0) + (stream.thought || 0) + (stream.output || 0);
            }
        }
        return burned;
    }

    /**
     * Update the most recent in-progress incident of the given type/batch with
     * its final outcome and burned-token count (for the Telegram battle-log).
     * @param {string} type - incident type, e.g. 'MISMATCH_RETRY'
     * @param {number} batch - 1-based batch number
     * @param {{outcome?: string, tokensBurned?: number}} patch - final values
     * @private
     */
    _closeIncident(type, batch, { outcome, tokensBurned = 0 } = {}) {
        const incidents = this.translationStats.incidents || [];
        for (let i = incidents.length - 1; i >= 0; i--) {
            const inc = incidents[i];
            if (inc.type === type && inc.batch === batch && inc.outcome === 'in_progress') {
                if (outcome) inc.outcome = outcome;
                inc.tokensBurned = (inc.tokensBurned || 0) + tokensBurned;
                return;
            }
        }
    }

    /**
     * Record a recovery incident for the Telegram battle-log section.
     * @param {object} incident
     * @param {string} incident.type - e.g. 'PROHIBITED_CONTENT' | 'MAX_TOKENS' | '429_RATE_LIMIT' | 'MISMATCH_RETRY'
     * @param {number} incident.batch - 1-based batch number
     * @param {string} incident.recovery - short description of the recovery action
     * @param {string} [incident.outcome] - 'recovered' | 'recovered_partial' | 'fallback' | 'failed'
     * @param {number} [incident.tokensBurned] - total tokens consumed by the failed attempt(s)
     * @private
     */
    _logIncident({ type, batch, recovery, outcome = 'recovered', tokensBurned = 0 }) {
        this.translationStats.incidents.push({
            type,
            batch,
            recovery,
            outcome,
            tokensBurned,
            at: Date.now()
        });
    }

    /**
     * Rotate to a new API key before translating a batch (when per-batch rotation is enabled)
     * Creates a fresh GeminiService instance with a sequentially selected key (round-robin)
     * MULTI-INSTANCE FIX: Now async to use Redis-backed key health checks.
     * @returns {Promise<void>}
     */
    async maybeRotateKeyForBatch(batchIndex) {
        if (!this.perBatchRotationEnabled) return;

        // Skip rotation for the first batch — the initial GeminiService was already created
        // with the key selected by selectGeminiApiKey(), so rotating here would waste that
        // instance and create a duplicate. Subsequent batches rotate normally.
        if (batchIndex === 0) return;

        // Use the global rotation counter so retries naturally advance to the next key
        await this._rotateToNextKey(`batch ${batchIndex + 1}`);
    }

    /**
     * Key health tracking constants
     *
     * Values must match the Redis-backed constants in src/utils/sharedCache.js so
     * the local in-memory fallback and the distributed Redis path apply the same
     * quarantine policy: a key enters cooldown after 5 errors and stays there for
     * up to 1 hour unless explicitly reset after a successful translation.
     */
    static KEY_HEALTH_ERROR_THRESHOLD = 5; // Consistent with sharedCache.js (5 errors)
    static KEY_HEALTH_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

    /**
     * Record an error for the current API key (Key Health Shield installed)
     * MULTI-INSTANCE FIX: Uses Redis via sharedCache for cross-pod state sharing.
     * Falls back to local Map if Redis is unavailable.
     * @param {string} apiKey - The key that errored
     * @param {Error} error - Error object for cross-checking the error type
     * @returns {Promise<void>}
     */
    async _recordKeyError(apiKey, error = null) {
        if (!this.retryRotationEnabled || !apiKey) return;

        // Key Health Shield: bypass quarantine on content policy filters
        if (error && error.message) {
            const msg = String(error.message).toLowerCase();
            // Use word-boundary regex (same pattern as _isRetryableHttpError).
            // "safety" must not be followed by a letter — avoid false positive on "safeguard", "safetypin".
            if (/prohibited[_ ]content/.test(msg) || /safety(?![a-z])/.test(msg) || /recitation/.test(msg)) {
                log.debug(
                    () =>
                        `[TranslationEngine] Key shield active: skipping quarantine for key ${this._redactKey(apiKey)} due to content policy error.`
                );
                return; // Early exit — keep the key out of the 1-hour cooldown lock.
            }
        }

        // Update local cache immediately for fast in-process lookups
        const now = Date.now();
        let entry = this._keyHealthErrors.get(apiKey);
        if (!entry) {
            entry = { count: 0, lastError: 0 };
            this._keyHealthErrors.set(apiKey, entry);
        }
        if (now - entry.lastError > TranslationEngine.KEY_HEALTH_COOLDOWN_MS) {
            entry.count = 0;
        }
        entry.count++;
        entry.lastError = now;

        // Also update Redis for cross-pod visibility (fire-and-forget, don't block on it)
        recordKeyErrorRedis(apiKey).catch((err) => {
            log.debug(() => `[TranslationEngine] Redis key health update failed (using local): ${err.message}`);
        });

        if (entry.count >= TranslationEngine.KEY_HEALTH_ERROR_THRESHOLD) {
            log.warn(
                () =>
                    `[TranslationEngine] Key ${this._redactKey(apiKey)} reached ${entry.count} errors, will be skipped for ~1h cooldown`
            );
        }
    }

    /**
     * Reset key health after a successful translation (Issue #5 fix).
     * This immediately restores the key to healthy status for quicker recovery
     * rather than waiting for the full 1-hour TTL to expire.
     * Also clears the local cache entry to fix Issue #2 (staleness).
     * @param {string} apiKey - The key that succeeded
     * @returns {Promise<void>}
     */
    async _resetKeyHealthOnSuccess(apiKey) {
        if (!this.retryRotationEnabled || !apiKey) return;

        // ISSUE #2 FIX: Clear local cache entry to prevent staleness
        // The local cache should not persist cooldown status after Redis TTL expires
        // or after a successful translation proves the key is working
        const entry = this._keyHealthErrors.get(apiKey);
        if (entry) {
            this._keyHealthErrors.delete(apiKey);
            log.debug(
                () =>
                    `[TranslationEngine] Cleared local key health cache for ${this._redactKey(apiKey)} after successful translation`
            );
        }

        // ISSUE #5 FIX: Reset Redis health if key had errors
        // Only reset if the key was previously unhealthy (had errors)
        if (entry && entry.count > 0) {
            resetKeyHealth(apiKey).catch((err) => {
                log.debug(() => `[TranslationEngine] Redis key health reset failed: ${err.message}`);
            });
            log.debug(
                () => `[TranslationEngine] Reset key health for ${this._redactKey(apiKey)} after successful translation`
            );
        }
    }

    /**
     * Check if a key is currently in cooldown (unhealthy) - SYNC version using local cache.
     * For async operations, use _isKeyCoolingDownAsync which checks Redis.
     * @param {string} apiKey
     * @returns {boolean}
     */
    _isKeyCoolingDown(apiKey) {
        if (!apiKey) return false;
        const entry = this._keyHealthErrors.get(apiKey);
        if (!entry) return false;
        const now = Date.now();
        // If cooldown has elapsed, reset and allow the key
        if (now - entry.lastError > TranslationEngine.KEY_HEALTH_COOLDOWN_MS) {
            this._keyHealthErrors.delete(apiKey);
            return false;
        }
        return entry.count >= TranslationEngine.KEY_HEALTH_ERROR_THRESHOLD;
    }

    /**
     * Check if a key is currently in cooldown (distributed check via Redis).
     * MULTI-INSTANCE FIX: Checks Redis for cross-pod key health, falls back to local cache.
     * @param {string} apiKey
     * @returns {Promise<boolean>}
     */
    async _isKeyCoolingDownAsync(apiKey) {
        if (!apiKey) return false;

        // Check local cache first (fast path)
        if (this._isKeyCoolingDown(apiKey)) {
            return true;
        }

        // Check Redis for cross-pod visibility
        try {
            const redisCoolingDown = await isKeyCoolingDownRedis(apiKey);
            if (redisCoolingDown) {
                // Update local cache to avoid repeated Redis calls
                this._keyHealthErrors.set(apiKey, {
                    count: TranslationEngine.KEY_HEALTH_ERROR_THRESHOLD,
                    lastError: Date.now()
                });
                return true;
            }
        } catch (err) {
            log.debug(() => `[TranslationEngine] Redis key health check failed (using local): ${err.message}`);
        }

        return false;
    }

    /**
     * Redact an API key for safe logging (first 4 + last 4 chars).
     * @param {string} key
     * @returns {string}
     */
    _redactKey(key) {
        if (!key || key.length < 10) return '[REDACTED]';
        return `${key.slice(0, 4)}...${key.slice(-4)}`;
    }

    /**
     * Advance the global key rotation counter and swap to the next key.
     * Every call (whether for a new batch or a retry) moves to the next key in round-robin order.
     * Skips keys that are in cooldown (too many recent errors), falling back to the next healthy key.
     * Preserves cached model limits across rotations to avoid redundant API calls.
     * MULTI-INSTANCE FIX: Uses async Redis checks for cross-pod key health visibility.
     * @param {string} reason - Human-readable reason for the rotation (used in debug logs)
     * @returns {Promise<void>}
     */
    async _rotateToNextKey(reason) {
        if (!this.retryRotationEnabled) return;

        const keys = this.keyRotationConfig.keys;
        const totalKeys = keys.length;

        // Always capture the latest model limits from the current instance before replacing it.
        // This ensures limits fetched after the first rotation (or updated from fallback to real values)
        // are preserved for subsequent rotations.
        if (this.gemini?._modelLimits) {
            this._sharedModelLimits = this.gemini._modelLimits;
        }

        // Find the next healthy key, trying up to totalKeys candidates
        // MULTI-INSTANCE FIX: Use Redis counter for distributed round-robin selection
        let selectedKey = null;
        let keyIndex = -1;
        for (let attempt = 0; attempt < totalKeys; attempt++) {
            // Try Redis-backed rotation counter first, fall back to local if unavailable
            let candidateIndex;
            const redisIndex = await getNextRotationIndex('gemini', totalKeys);
            if (redisIndex >= 0) {
                candidateIndex = redisIndex;
                // Update local counter to stay roughly in sync (for fallback scenarios)
                this._keyRotationCounter = candidateIndex + 1;
            } else {
                // Redis unavailable - use local counter
                candidateIndex = this._keyRotationCounter % totalKeys;
                this._keyRotationCounter++;
            }

            const candidate = keys[candidateIndex];

            // Use async Redis check for distributed visibility
            const coolingDown = await this._isKeyCoolingDownAsync(candidate);
            if (!coolingDown) {
                selectedKey = candidate;
                keyIndex = candidateIndex;
                break;
            }
            log.debug(
                () => `[TranslationEngine] Skipping key ${candidateIndex + 1}/${totalKeys} (in cooldown) for ${reason}`
            );
        }

        // If all keys are in cooldown, use the next one anyway (best effort)
        if (!selectedKey) {
            keyIndex = (this._keyRotationCounter - totalKeys) % totalKeys; // rewind to first candidate
            selectedKey = keys[keyIndex];
            log.warn(
                () =>
                    `[TranslationEngine] All ${totalKeys} keys are in cooldown, using key ${keyIndex + 1} anyway for ${reason}`
            );
        }

        this.gemini = new GeminiService(selectedKey, this.model, this.keyRotationConfig.advancedSettings);
        this.gemini._totalKeys = totalKeys;

        // Restore cached model limits so the new instance doesn't re-fetch them
        if (this._sharedModelLimits) {
            this.gemini._modelLimits = this._sharedModelLimits;
        }

        // Re-verify streaming capability on the new instance. Currently all GeminiService
        // instances support streaming, but this guards against future provider heterogeneity.
        this.enableStreaming = this.enableStreaming && typeof this.gemini.streamTranslateSubtitle === 'function';

        log.debug(
            () =>
                `[TranslationEngine] Rotated to key index ${keyIndex + 1}/${totalKeys} for ${reason} (counter: ${this._keyRotationCounter})`
        );
    }

    /**
     * Perform a translation call, using streaming or non-streaming based on the provided flag.
     * Centralizes the call pattern so retry paths don't accidentally drop streaming.
     * @param {string} batchText
     * @param {string} targetLanguage
     * @param {string} prompt
     * @param {boolean} useStreaming - Whether to use streaming
     * @param {Function|null} onStreamChunk - Streaming progress callback (only used when useStreaming=true)
     * @returns {Promise<string>}
     */
    async _translateCall(batchText, targetLanguage, prompt, useStreaming, onStreamChunk) {
        if (useStreaming && typeof this.gemini.streamTranslateSubtitle === 'function') {
            return this.gemini.streamTranslateSubtitle(
                batchText,
                'detected',
                targetLanguage,
                prompt,
                onStreamChunk || null
            );
        }
        return this.gemini.translateSubtitle(batchText, 'detected', targetLanguage, prompt);
    }

    /**
     * Check if an error is a retryable HTTP error (hardened + Prohibited Content shield).
     *
     * Uses word-boundary regex to avoid false positives:
     *   - "429"  must be standalone (not "1429" or "4290")
     *   - "503"  must be standalone (not "5030" or "1503")
     *   - "network" must be followed by failure context (not "not a network problem")
     *
     * @param {Error} error
     * @returns {boolean}
     */
    _isRetryableHttpError(error) {
        if (!error) return false;

        const msg = String(error.message || '').toLowerCase();
        const status = error.statusCode || error.status || error.response?.status || 0;

        // Prohibited Content / Safety Filter guard: do not hijack these errors
        // Use a "not-followed-by-letter" pattern to match "safety_filter",
        // "safety block", "SAFETY" — without matching "safeguard" or "safetypin".
        if (/prohibited[_ ]content/.test(msg) || /safety(?![a-z])/.test(msg) || /recitation/.test(msg)) {
            return false;
        }

        // HTTP status code (4xx / 5xx) — most reliable, check first.
        if (status >= 400) return true;

        // Text-based signatures — word boundary required to avoid false positives.
        //   "429"/"503" without boundary → "1429", "4290", "error_code_5031" would match.
        //   generic "network" → "network" alone could match "not a network problem".
        //   "timeout" could match "no timeout occurred".
        return (
            /\b(429|503)\b/.test(msg) ||
            /\btoo many requests\b/.test(msg) ||
            /\bservice unavailable\b/.test(msg) ||
            /resource[_ ]exhausted/.test(msg) ||
            /\brate[_ ]limit(ed)?\b/.test(msg) ||
            /\bfetch failed\b/.test(msg) ||
            /\bnetwork (error|failure|timeout|unreachable|down)\b/.test(msg) ||
            /\b(timeout|timed out)\b/.test(msg)
        );
    }

    /**
     * Main translation method - unified approach for all files
     * @param {string} srtContent - Original SRT content
     * @param {string} targetLanguage - Target language name
     * @param {string} customPrompt - Optional custom prompt
     * @param {Function} onProgress - Callback for real-time progress (entry-by-entry)
     * @returns {Promise<string>} - Translated SRT content
     */
    async translateSubtitle(srtContent, targetLanguage, customPrompt = null, onProgress = null, sourceLanguage = null) {
        // Normalize the incoming source language from SubFaber
        this.sourceLanguage = sourceLanguage ? normalizeTargetLanguageForPrompt(sourceLanguage) : '';

        // Track per-run RTL so all cleanups (including streaming) can apply markers consistently
        this.isRtlTarget = isRtlLanguage(targetLanguage);

        // Step 1: Parse SRT into structured entries
        const entries = parseSRT(srtContent);
        if (!entries || entries.length === 0) {
            throw new Error('Invalid SRT content: no valid entries found');
        }
        // Stats: entry count
        this.translationStats.entryCount = entries.length;

        // Gap detection — log once per file, not per batch.
        // Useful for monitoring SRT quality across providers (OpenSubtitles/SubDL/SubSource).
        // Gaps typically occur when users manually edit/merge SRT files before upload.
        // NOTE: Purely observational logging — does not affect translation flow.
        if (entries.length > 1) {
            const firstId = entries[0].id;
            const lastId = entries[entries.length - 1].id;
            const expectedContiguous = lastId - firstId + 1;
            const missingCount = expectedContiguous - entries.length;
            if (missingCount > 0) {
                log.info(
                    () =>
                        `[TranslationEngine] SRT ID gaps detected: ${entries.length} entries spanning ID ${firstId}–${lastId} (contiguous would be ${expectedContiguous}, missing ${missingCount} IDs). ID list will be sent to model for exact parity.`
                );
            }
        }

        // SubFaber FASA 0: Pre-Flight Semantic Pass — satu panggilan AI ringkas
        // sebelum batch bermula. BEST-EFFORT & NON-BLOCKING: kegagalan tidak
        // menggagalkan terjemahan (fallback: null → batch jalan tanpa konteks
        // global). Emit event { phase: 'preflight', status, summary, terms }
        // untuk Pre-Flight HUD (KIMI K3). Native batch providers (DeepL/Google)
        // tiada keperluan konteks semantik — skip.
        //
        // [BASIC-MODE PURITY v3.9.51 — kelulusan Owner 2026-10-15]: Fasa 0
        // kini EKSKLUSIF Agent Inspector. Laluan fallback "Agent Translation pre-flight dirinya
        // sendiri" DIGUGURKAN — Basic Mode (Agent Inspector null) bermakna ENJIN TULen
        // 1-AI: terus ke batch 1 tanpa sebarang panggilan pra-penterjemahan
        // (formula 20+200+10 sahaja). Tiada lagi feature Pro (konteks tema/istilah)
        // menyerap masuk mod Basic. Circuit breaker terbuka pun tidak melata
        // kepada Agent Translation — kegagalan Agent Inspector dibiarkan pada Agent Inspector.
        if (
            this.trinityMode === 'pro' &&
            !this.isNativeBatchProvider &&
            this.agentInspector &&
            !this.agentInspector.circuitOpen
        ) {
            this.preflightContext = await this.agentInspector.runPreflightPass(
                entries,
                targetLanguage,
                this.sourceLanguage,
                this.agentInspector,
                { onProgress }
            );
            this.translationStats.agentInspectorUsed = true;
            if (this.preflightContext) {
                this.translationStats.subfaberContextUsed = true;
            }
            // [AGENT-INSPECTOR-OBS P0] Deteksi circuit-open pada FASA PREFLIGHT — kes
            // inspector dikongsi: circuit terbuka pada fail sebelumnya → Fasa 0
            // fail ini senyap jatuh ke Gemini. Sekarang diberi isyarat jelas.
            if (this.agentInspector && this.agentInspector.circuitOpen) {
                this._recordAgentInspectorCircuitOpen('preflight', 0); // K1: batch=0 untuk preflight
            }
        }

        let translatedEntries = [];

        // Parallel Batches Mode
        if (this.advancedSettings?.parallelBatchesEnabled === true) {
            this.translationStats.parallelBatchesUsed = true;
            translatedEntries = await executeParallelTranslation(
                this,
                entries,
                targetLanguage,
                customPrompt,
                onProgress
            );
        } else {
            log.info(
                () =>
                    `[TranslationEngine] Starting translation: ${entries.length} entries, ${Math.ceil(entries.length / this.batchSize)} batches`
            );

            const streamingEnabled = this.enableStreaming;
            let globalStreamSequence = 0;

            // Step 2: Create batches
            const batches = this.createBatches(entries, this.batchSize);
            this.translationStats.batchCount = batches.length;

            // Step 3: Translate each batch with smart progress tracking
            // NOTE: Use the outer `translatedEntries` variable (not a new const) so results are visible
            // after the else block closes. Previously `const translatedEntries = []` here shadowed
            // the outer `let translatedEntries = []` (line 679), causing 0-entry results and empty cached subtitles.
            // Streaming optimization: keep a pre-built SRT string for completed batches
            // so we only rebuild the current streaming batch on each progress callback.
            let completedSRT = '';
            let completedEntryCount = 0;

            for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
                const batch = batches[batchIndex];
                const batchStartId = batch[0]?.id || 1;
                const streamingBatchEntries = new Map();

                try {
                    // Rotate API key for this batch if per-batch rotation is enabled
                    await this.maybeRotateKeyForBatch(batchIndex);

                    // Prepare SubFaber sliding context for this batch (enjin tunggal)
                    const context = this.prepareContextForBatch(batch, entries, translatedEntries, batchIndex);

                    // Translate batch (with auto-chunking if needed)
                    const translatedBatch = await this.translateBatch(
                        batch,
                        targetLanguage,
                        customPrompt,
                        batchIndex,
                        batches.length,
                        context,
                        {
                            streaming: streamingEnabled,
                            onStreamProgress: async (payload) => {
                                if (typeof onProgress !== 'function' || !payload?.partialSRT) return;

                                const parsed = parseSRT(payload.partialSRT) || [];
                                const offset = (payload.batchStartId || batchStartId) - 1;
                                // [PHASE 1A V3 — decision D3] Kedudukan SUMBER bagi
                                // setiap cue: pembersih dipanggil ikut susunan sumber,
                                // bukan susunan ketibaan model atau susunan ID.
                                const sourcePositionOf = new Map(batch.map((entry, idx) => [entry.id, idx]));
                                const cuePlan = parsed
                                    .map((entry, position) => ({
                                        entry,
                                        globalId:
                                            Array.isArray(payload.sourceIds) &&
                                            payload.sourceIds[position] !== undefined
                                                ? payload.sourceIds[position]
                                                : (entry.id || 0) + offset
                                    }))
                                    .filter((item) => item.globalId > 0)
                                    .sort(
                                        (a, b) =>
                                            (sourcePositionOf.get(a.globalId) ?? Number.MAX_SAFE_INTEGER) -
                                            (sourcePositionOf.get(b.globalId) ?? Number.MAX_SAFE_INTEGER)
                                    );
                                // [PHASE 1 item 5] ID global sebenar datang
                                // daripada `sourceIds` pengeluar; fallback
                                // aritmetik hanya untuk payload lama.
                                cuePlan.forEach(({ entry, globalId }) => {
                                    // [F6] Sumber dicari mengikut ID SEBENAR, bukan
                                    // offset aritmetik — ID sumber tidak semestinya
                                    // berturutan (cth. 10, 30). Fallback aritmetik
                                    // hanya untuk payload lama tanpa sourceIds.
                                    const byId = batch.find((candidate) => candidate && candidate.id === globalId);
                                    const source =
                                        byId ||
                                        (Array.isArray(payload.sourceIds) ? undefined : batch[globalId - batchStartId]);
                                    streamingBatchEntries.set(globalId, {
                                        id: globalId,
                                        timecode: entry.timecode,
                                        // Sumber disertakan supaya pariti baris +
                                        // diagnostik berjalan pada partial SRT.
                                        text: this.cleanTranslatedText(
                                            entry.text || '',
                                            source ? source.text : undefined
                                        )
                                    });
                                });

                                // Only rebuild SRT for the current streaming batch entries,
                                // then prepend the already-built completed SRT string.
                                // [PHASE 1A V3 — decision D3] Susunan SUMBER: entri
                                // disusun mengikut kedudukan asal dalam batch, bukan
                                // mengikut ID (ID sumber tidak semestinya menaik).
                                const streamSourceOrder = new Map(batch.map((entry, idx) => [entry.id, idx]));
                                const streamEntries = Array.from(streamingBatchEntries.values()).sort(
                                    (a, b) => (streamSourceOrder.get(a.id) ?? 0) - (streamSourceOrder.get(b.id) ?? 0)
                                );
                                const streamNormalized = streamEntries.map((entry, idx) => ({
                                    id: completedEntryCount + idx + 1,
                                    timecode: entry.timecode,
                                    text: entry.text
                                }));
                                const streamSRT = toSRT(streamNormalized);
                                const partialSRT = completedSRT ? completedSRT + '\n\n' + streamSRT : streamSRT;

                                const seq = ++globalStreamSequence;
                                try {
                                    await onProgress({
                                        totalEntries: entries.length,
                                        completedEntries: Math.min(
                                            entries.length,
                                            completedEntryCount + streamingBatchEntries.size
                                        ),
                                        currentBatch: payload.currentBatch || batchIndex + 1,
                                        totalBatches: batches.length,
                                        partialSRT,
                                        streaming: true,
                                        streamSequence: seq
                                    });
                                } catch (err) {
                                    log.warn(() => [
                                        '[TranslationEngine] Streaming progress callback error (batched):',
                                        err.message
                                    ]);
                                }
                            }
                        }
                    );

                    // Merge translated text with original structure
                    for (let i = 0; i < batch.length; i++) {
                        const original = batch[i];
                        const translated = translatedBatch[i] || {};

                        // Clean translated text
                        // [BR-PARITY v3.x] Hantar teks sumber untuk parity enforcement.
                        // [F6] Diagnostik dibawa bersama entri (per-slot), bukan
                        // pada instance.
                        // [PHASE 1A V3.1 — B2] Slot yang KOSONG pada sumber kekal
                        // kosong, apa pun output model. Teks tidak pernah direka
                        // untuk slot yang memang tiada kandungan; korespondensi
                        // slot (id, timecode) dikekalkan.
                        const sourceIsEmpty = typeof original.text !== 'string' || original.text.trim().length === 0;
                        const slot = sourceIsEmpty
                            ? { text: '', diagnostics: [] }
                            : this.cleanSlotWithDiagnostics(translated.text || original.text, original.text);
                        const cleanedText = slot.text;

                        // Create entry with timing from AI when requested, otherwise preserve original timing
                        const timecode =
                            this.sendTimestampsToAI && translated.timecode ? translated.timecode : original.timecode;
                        // [F6] Tiga peringkat diagnostik dibawa bersama entri:
                        //   rawDiagnostics          — respons model mentah (sebelum pembersihan)
                        //   markupDiagnostics       — selepas pembersihan slot (pre-M1 + M1)
                        //   rejectedRawDiagnostics  — percubaan yang ditolak (kosong jika tiada retry)
                        translatedEntries.push({
                            id: original.id,
                            timecode,
                            text: cleanedText,
                            markupDiagnostics: slot.diagnostics,
                            rawDiagnostics: Array.isArray(translated.rawDiagnostics) ? translated.rawDiagnostics : [],
                            rejectedRawDiagnostics: Array.isArray(translated.rejectedRawDiagnostics)
                                ? translated.rejectedRawDiagnostics
                                : []
                        });
                    }

                    // Update the completed SRT snapshot for streaming optimization
                    completedEntryCount = translatedEntries.length;
                    completedSRT = toSRT(translatedEntries);

                    // Progress callback after each batch
                    if (typeof onProgress === 'function') {
                        try {
                            await onProgress({
                                totalEntries: entries.length,
                                completedEntries: translatedEntries.length,
                                currentBatch: batchIndex + 1,
                                totalBatches: batches.length,
                                partialSRT: completedSRT
                            });
                        } catch (err) {
                            log.warn(() => ['[TranslationEngine] Progress callback error:', err.message]);
                        }
                    }

                    // [v3.19.3 FIX-3A] Flush summary benign brParity pada sempadan batch
                    this._flushBrParitySummary(batchIndex + 1, batches.length);

                    // Log progress only at milestones
                    const progress = Math.floor((translatedEntries.length / entries.length) * 100);
                    if (batchIndex === 0 || batchIndex === batches.length - 1 || progress % 25 === 0) {
                        log.info(
                            () =>
                                `[TranslationEngine] Progress: ${progress}% (${translatedEntries.length}/${entries.length} entries, batch ${batchIndex + 1}/${batches.length})`
                        );
                    }

                    // Inter-batch pacing: zero-idle (Beta Run 7) — GLM-5.3 inspection
                    // latency (11s-16s) acts as the natural buffer between dispatches.
                    if (PACING_DELAY_MS > 0 && batchIndex < batches.length - 1) {
                        log.debug(
                            () =>
                                `[⏳ RATE LIMIT] Applying ${PACING_DELAY_MS}ms pacing delay before dispatching next batch...`
                        );
                        await sleep(PACING_DELAY_MS);
                    }
                } catch (error) {
                    // Only log if not already logged by upstream handler
                    if (!error._alreadyLogged) {
                        log.error(() => [`[TranslationEngine] Error in batch ${batchIndex + 1}:`, error.message]);
                    }
                    // Wrap error but preserve original error properties (translationErrorType, statusCode, etc.)
                    const wrappedError = new Error(`Translation failed at batch ${batchIndex + 1}: ${error.message}`);
                    // Copy all properties from original error to preserved type information
                    if (error.translationErrorType) wrappedError.translationErrorType = error.translationErrorType;
                    if (error.statusCode) wrappedError.statusCode = error.statusCode;
                    if (error.type) wrappedError.type = error.type;
                    if (error.isRetryable !== undefined) wrappedError.isRetryable = error.isRetryable;
                    if (error.originalError) wrappedError.originalError = error.originalError;
                    if (error.serviceName) wrappedError.serviceName = error.serviceName;
                    // Preserve the already-logged flag
                    if (error._alreadyLogged) wrappedError._alreadyLogged = true;
                    throw wrappedError;
                }
            }
        }

        // Step 4: Final validation
        if (translatedEntries.length !== entries.length) {
            log.warn(
                () =>
                    `[TranslationEngine] Entry count mismatch: expected ${entries.length}, got ${translatedEntries.length}`
            );
        }

        // [v3.19.3 FIX-3A] Flush sisa benign brParity pada completion (batch terakhir)
        this._flushBrParitySummary();
        // [F6] Ringkasan diagnostik markup per-fail (berbatas, infra sedia ada).
        this._logMarkupDiagnosticSummary(translatedEntries);

        log.info(() => `[TranslationEngine] Translation completed: ${translatedEntries.length} entries`);

        // [AGENT-INSPECTOR-OBS] Ringkasan hujung fail — circuit coverage + crime counts
        // (WARN bila circuit open / pattern detected / crimes >= 3; else DEBUG).
        this._logAgentInspectorFileSummary();

        // Final safety: strip any timecodes/timeranges that slipped through.
        for (const entry of translatedEntries) {
            entry.text = this.sanitizeTimecodes(entry.text);
        }

        // [TERM-DRIFT 2026-11-19 — Mandat Owner Fasa 1] Sweep telemetri konsistensi
        // istilah whole-file pada output muktamad (Pro sahaja; read-only; fail-open).
        // Selepas sanitize supaya kebocoran yang diukur ialah teks benar yang dihantar.
        this._runTermDriftSweep(translatedEntries);

        // Step 5: Convert back to SRT format
        if (translatedEntries.length > 0) {
            log.info(() => `[DIAGNOSTIC] Final entry 0 text: "${translatedEntries[0]?.text?.slice(0, 60)}"`);
        }
        const finalSrt = toSRT(translatedEntries);
        // [ITEM 6] Pengesahan ARTEFAK AKHIR di sempadan sebenar (selepas
        // serialization, sebelum pulangan). Artefak yang rosak secara struktur
        // TIDAK dipulangkan sebagai kejayaan: ralat dilempar dan pemanggil
        // sedia ada (try/catch pengendali) mengendalikannya seperti kegagalan
        // enjin yang lain. Tiada teks gantian direka.
        // [ITEM 6 — contract A] Bilangan cue WAJIB dikira daripada entri
        // SUMBER (sebelum penterjemahan dan pembersihan), bukan daripada teks
        // yang sudah dibersihkan. Slot sumber yang memang kosong tidak wajib.
        // [ITEM 6 — contract A] Manifest SUMBER yang berwibawa: IDENTITI cue
        // yang wajib (bukan sekadar kiraan), ditangkap sebelum penterjemahan
        // dan pembersihan boleh membuang kandungan. Slot sumber yang memang
        // kosong tidak wajib.
        const requiredSourceIds = entries
            .filter((entry) => entry && typeof entry.text === 'string' && entry.text.trim().length > 0)
            .map((entry) => entry.id);
        this._verifyFinalSrtArtifact(finalSrt, translatedEntries, requiredSourceIds);
        return finalSrt;
    }

    /**
     * [ITEM 6] Sahihkan artefak SRT akhir terhadap entri pra-serialization yang
     * diterima. Semakan struktur, bukan semantik:
     *   - satu cue bagi setiap entri diterima, susunan dan padanan ID sama;
     *   - tiada cue hilang, pendua, atau disusun semula;
     *   - teks cue sama dengan teks entri (yang bukan kosong);
     *   - kiraan break logik dan tag disokong kekal;
     *   - masa MULA cue tidak berubah (smart-padding boleh memanjangkan masa
     *     TAMAT secara sah; itu dikecualikan).
     * Entri yang memang kosong pada sumber (tidak boleh dipaparkan) dikecualikan
     * secara eksplisit kerana serializer membuangnya mengikut polisi sedia ada.
     * @param {string} finalSrt
     * @param {Array<{id:number,timecode:string,text:string}>} acceptedEntries
     * @throws {Error} dengan kod `SRT_ARTIFACT_VERIFICATION_FAILED` bila gagal
     */
    _verifyFinalSrtArtifact(finalSrt, acceptedEntries, requiredSourceIds) {
        const parsed = parseSRT(finalSrt) || [];
        const expected = (acceptedEntries || []).filter(
            (entry) => entry && typeof entry.text === 'string' && entry.text.length > 0
        );
        const failures = [];
        // [V3.1 B3] The authorized timecodes come from the serializer ITSELF: the
        // unmodified `toSRT` is run on the accepted rows and its output is parsed.
        // The artifact is then required to match that result exactly, so padding
        // eligibility, collision capping, passthrough of unrecognized stamps and
        // inverted-source handling are all the serializer's real behaviour.
        const authorizedTimecodes = (parseSRT(toSRT(expected)) || []).map((cue) => cue.timecode);

        // [PHASE 1A V3.1 — H1] The RAW serialized artifact, block by block, exactly
        // as written. Only the file BOM and CRLF/LF line endings are normalized, the
        // two things every legitimate artifact may carry. Nothing is trimmed and no
        // block is filtered, so a noncanonical id line (" 1 ", "1xyz") or an extra
        // malformed block cannot disappear from this walk. INPUT parsing in
        // `parseSRT` is unchanged and stays tolerant.
        const artifactBlocks = String(finalSrt || '')
            .replace(/^\uFEFF/, '')
            .split(/(?:\r?\n){2,}/)
            .filter((block) => block.trim().length > 0);
        const blockLinesOf = (block) => block.split(/\r?\n/);
        // The id line as written, with ONLY a trailing CR removed (CRLF files) so the
        // file's line-ending convention is compatible; leading or interior whitespace
        // is kept and therefore fails the canonical comparison.
        const rawIdLines = artifactBlocks.map((block) => blockLinesOf(block)[0].replace(/\r$/, ''));
        // A legitimate cue block: a canonical id line, a timecode line and at least
        // one text line. A trailing newline after the last cue is not a block.
        const canonicalBlock = (lines) =>
            /^\d+$/.test(lines[0].replace(/\r$/, '')) && lines.length >= 3 && lines[1].includes('-->');

        // [ITEM 6 — contract A / V3.1 B1] EXACT ordered equality with the source
        // manifest. The artifact must carry exactly the non-empty SOURCE ids, in
        // source order: an id that is missing, repeated, unknown, or out of order
        // is a failure, and an EXPLICITLY EMPTY manifest forbids any cue. An
        // omitted argument keeps legacy behaviour: the manifest is then derived
        // from the accepted entries, because no source list was supplied.
        const manifestSupplied = Array.isArray(requiredSourceIds);
        const required = manifestSupplied ? requiredSourceIds : expected.map((entry) => entry.id);
        const serializedIds = parsed.map((cue) => cue.id);
        if (manifestSupplied || required.length > 0) {
            const expectedOrder = required.slice();
            if (serializedIds.join(',') !== expectedOrder.join(',')) {
                failures.push(
                    `required source cue order differs: artifact ${serializedIds.join(',')} vs source ${expectedOrder.join(',')}`
                );
            }
            // Detailed messages are kept for each individual defect.
            const present = new Map();
            for (const id of serializedIds) present.set(id, (present.get(id) || 0) + 1);
            for (const id of required) {
                if (!present.has(id)) failures.push(`required source cue ${id} is missing from the artifact`);
                else if (present.get(id) > 1) failures.push(`required source cue ${id} appears more than once`);
            }
            for (const id of serializedIds) {
                if (!required.includes(id)) failures.push(`unexpected cue ${id} is not a required source cue`);
            }
            // Kediaman tidak kosong: cue wajib yang bersiri mesti membawa teks.
            for (const cue of parsed) {
                if (required.includes(cue.id) && String(cue.text || '').trim().length === 0) {
                    failures.push(`required source cue ${cue.id} is present but empty`);
                }
            }
        }
        // [V3.1 H2] Every block in the artifact must be a complete, well-formed
        // cue. A block that the tolerant parser would silently skip (an
        // unparsable id, a block without a timecode or text line) is rejected
        // here instead of disappearing. A trailing newline is not a block.
        // Reported FIRST: a structurally broken artifact is named as such, before
        // any per-cue difference the tolerant parser's cue-merging may produce.
        const malformed = artifactBlocks.filter((block) => !canonicalBlock(blockLinesOf(block)));
        for (const block of malformed) {
            failures.unshift(`malformed artifact block: ${JSON.stringify(block.slice(0, 40))}`);
        }

        // [ITEM 6 — contract B] Integriti terjemahan → artefak (per cue).
        if (parsed.length !== expected.length) {
            failures.push(`cue count ${parsed.length} != expected ${expected.length}`);
        }
        const compared = Math.min(parsed.length, expected.length);
        for (let i = 0; i < compared; i += 1) {
            const cue = parsed[i];
            const entry = expected[i];
            if (!cue || !entry) {
                failures.push(`cue ${i + 1} missing`);
                continue;
            }
            const cueText = String(cue.text || '')
                .replace(/\r\n/g, '\n')
                .replace(/\r/g, '\n');
            const entryText = String(entry.text || '');
            if (cueText !== entryText) {
                failures.push(`cue ${i + 1} text differs`);
                continue;
            }
            if (countBreaks(cueText) !== countBreaks(entryText)) {
                failures.push(`cue ${i + 1} logical break count differs`);
            }
            if (tagSequence(cueText).join(',') !== tagSequence(entryText).join(',')) {
                failures.push(`cue ${i + 1} supported tag sequence differs`);
            }

            // [ITEM 6 — contract B] Identiti cue yang BENAR-BENAR diserialkan.
            // `toSRT` menulis `entry.id`; cue dalam artefak mesti membawa ID yang
            // sama seperti entri diterima. Tiada penomboran semula senyap.
            // [PHASE 1A V3] Dua semakan: nilai ID, dan baris ID MENTAH. `parseSRT`
            // bertoleransi (`parseInt`), jadi "1xyz" atau " 1" dibaca sebagai 1;
            // artefak mesti menulis ID kanonik itu secara tepat.
            if (cue.id !== entry.id || rawIdLines[i] !== String(entry.id)) {
                failures.push(`cue ${i + 1} id ${cue.id} != expected ${entry.id}`);
            }

            // [ITEM 6 — integriti masa / V3.1 B3] The authorized timecode is DERIVED
            // with the serializer's own rules and the artifact is compared against
            // it as a whole. No arithmetic verdict is issued before that expected
            // result exists, so a shape the serializer passes through untouched
            // (dot milliseconds, an ASS coordinate suffix, an inverted source cue)
            // is judged by what `toSRT` really writes and not by a numeric guess.
            // The serializer itself is unchanged.
            if (cue.timecode !== authorizedTimecodes[i]) {
                if (
                    String(cue.timecode || '')
                        .split('-->')[0]
                        .trim() !==
                    String(entry.timecode || '')
                        .split('-->')[0]
                        .trim()
                ) {
                    failures.push(`cue ${i + 1} start time differs`);
                } else {
                    failures.push(`cue ${i + 1} end time differs outside the smart-padding policy`);
                }
            }
        }

        if (failures.length > 0) {
            const error = new Error(`Final SRT artifact verification failed: ${failures.slice(0, 5).join('; ')}`);
            error.code = 'SRT_ARTIFACT_VERIFICATION_FAILED';
            error.failures = failures;
            log.error(() => `[TranslationEngine] ${error.message} (total failures: ${failures.length})`);
            throw error;
        }
    }

    /**
     * Create batches from entries
     */
    createBatches(entries, batchSize) {
        const batches = [];
        if (!Array.isArray(entries) || entries.length === 0 || !Number.isFinite(batchSize) || batchSize <= 0) {
            return batches;
        }
        const n = Math.floor(batchSize);
        // [SCENE-GAP 2026-11-19] Batch kecil (kontrak ujian/masa depan) — koridor
        // tidak bermakna; kekal potongan tegar supaya kontrak sedia ada terpelihara.
        if (n < 2 * SCENE_GAP_CORRIDOR_MAX) {
            for (let i = 0; i < entries.length; i += n) {
                batches.push(entries.slice(i, i + n));
            }
            return batches;
        }
        const corridor = Math.max(0, Math.min(SCENE_GAP_CORRIDOR_MAX, Math.floor(n / 10)));
        let cursor = 0;
        while (cursor < entries.length) {
            let cut = Math.min(entries.length, cursor + n);
            // Potongan terakhir (cut == hujung fail) tidak memerlukan penjajaran.
            if (cut < entries.length) {
                // Cari jurang senyap TERBESAR dalam koridor; 'strictly greater'
                // memastikan seri dimenangi oleh jurang TERAWAL (deterministik).
                let bestIdx = -1;
                let bestGap = SCENE_GAP_SILENCE_MS; // mesti melebihi ambang senyap
                const lo = Math.max(cursor, cut - corridor - 1);
                const hi = Math.min(cut + corridor - 1, entries.length - 2);
                for (let j = lo; j <= hi; j++) {
                    const gap = sceneGapMs(entries[j], entries[j + 1]);
                    if (gap > bestGap) {
                        bestGap = gap;
                        bestIdx = j;
                    }
                }
                if (bestIdx !== -1) cut = bestIdx + 1;
            }
            batches.push(entries.slice(cursor, cut));
            cursor = cut;
        }
        return batches;
    }

    /**
     * [TERM-DRIFT 2026-11-19 — Mandat Owner Fasa 1] Sweep telemetri konsistensi
     * istilah whole-file (Pro SAHJA). READ-ONLY: tidak pernah mengubah teks;
     * fail-open: sebarang ralat ditegaskan dan diabaikan — penghantaran sarikata
     * tidak pernah terganggu. Basic dipintu oleh mod (purity v3.9.51): stats
     * kekal sifar walaupun slot preflight disuntik secara paksa.
     * @param {Array} translatedEntries - Entri terjemahan muktamad (dibaca sahaja)
     */
    _runTermDriftSweep(translatedEntries) {
        if (this.trinityMode !== 'pro') return; // [BASIC-MODE PURITY v3.9.51]
        try {
            const terms = collectDriftTermsFromKnp(this.preflightContext);
            if (terms.length === 0) return;
            const r = sweepTermDrift(terms, translatedEntries);
            this.translationStats.termDrift = {
                checked: r.checked,
                consistent: r.consistent,
                drifted: r.drifted,
                absent: r.absent
            };
            if (r.driftDetails.length > DRIFT_DETAILS_CAP) r.driftDetails.length = DRIFT_DETAILS_CAP;
            const msg =
                `[TermDrift] FILE SWEEP: checked=${r.checked}, consistent=${r.consistent}, ` +
                `drifted=${r.drifted}, absent=${r.absent}` +
                (r.driftDetails.length > 0
                    ? ` — leaks: ${r.driftDetails.map((d) => `${d.source}→${d.target}`).join(', ')}`
                    : '');
            if (r.drifted > 0) {
                log.warn(() => msg);
            } else {
                log.debug(() => msg);
            }
        } catch (err) {
            // Fail-open mutlak: telemetri tidak pernah menggagalkan terjemahan.
            log.warn(() => `[TermDrift] Sweep skipped (fail-open): ${err?.message || err}`);
        }
    }

    /**
     * Split entries into N roughly equal chunks
     */
    splitIntoChunks(entries, parts) {
        const chunks = [];
        const size = Math.ceil(entries.length / parts);
        for (let i = 0; i < entries.length; i += size) {
            chunks.push(entries.slice(i, i + size));
        }
        return chunks;
    }

    /**
     * Prepare context for a batch — SubFaber sliding context buffer (ENJIN TUNGGAL).
     *
     * TOTAL PURGE (Mandat 2026-09-25): Laluan legacy batch-context (<m> memory,
     * backward-only, contextSize window) dibuang sepenuhnya. _prepareSubfaberContext
     * adalah satu-satunya pembina konteks: sliding window dua hala
     * (<previous_content> + <subsequent_content>) + konteks global Fasa 0
     * (preflight). Batch 1 DAPAT konteks (subsequent + preflight) walaupun
     * tiada previous.
     *
     * @param {Array} batch - Current batch entries
     * @param {Array} allOriginalEntries - All original entries
     * @param {Array} translatedSoFar - Previously translated entries
     * @param {number} batchIndex - Current batch index (unused, kept for API compat)
     * @returns {Object} - Context object with surrounding and previous entries
     */
    prepareContextForBatch(batch, allOriginalEntries, translatedSoFar, batchIndex) {
        if (!batch || batch.length === 0 || !Array.isArray(allOriginalEntries)) {
            return null;
        }
        return this._prepareSubfaberContext(batch, allOriginalEntries, translatedSoFar);
    }

    /**
     * SubFaber sliding context buffer (Fasa 1): bina konteks dua hala untuk
     * satu batch. Pembina konteks TUNGGAL (Total Purge Mandat 2026-09-25).
     *
     * GOLDEN STANDARD (Mandat 2026-09-26, ground truth VideoLingo):
     * Sliding window ASIMETRIS — previousContent = 20 baris terakhir sebelum
     * batch, subsequentContent = 10 baris pertama selepas batch.
     * previousMemory diselaraskan kepada 20 baris lalu yang sama. Konteks
     * global Fasa 0 (theme + term-matching dinamik) membawa beban koherens utama.
     * [OWNER MANDATE 2026-11-09] formula 20+200+10.
     *
     * Struktur return (kontrak laporan backend §3.2 Pembedahan C):
     *   {
     *     previousContent: entries[],   // source-only, 20 baris sebelum batch
     *     subsequentContent: entries[], // source-only, 10 baris selepas batch
     *     previousMemory: entries[],    // terjemahan disahkan (20 baris lalu)
     *     preflight: {theme, terms}|null // konteks global Fasa 0
     *   }
     *
     * @param {Array} batch - Current batch entries
     * @param {Array} allOriginalEntries - All original entries
     * @param {Array} translatedSoFar - Previously translated entries
     * @returns {Object} SubFaber context object
     */
    _prepareSubfaberContext(batch, allOriginalEntries, translatedSoFar) {
        // 1. Resolve julat batch dalam original entries (Global Array Index Alignment)
        let batchStartIdx = allOriginalEntries.indexOf(batch[0]);
        if (batchStartIdx === -1) {
            batchStartIdx = allOriginalEntries.findIndex((e) => e.id === batch[0]?.id);
        }
        if (batchStartIdx === -1) {
            batchStartIdx = 0; // Fallback defensif — batch[0] tidak ditemui
        }
        const batchEndIdx = batchStartIdx + batch.length - 1;

        // 2. Sliding window ASIMETRIS (20+200+10 — owner's special tweak)
        // [SANDBOX-TUNING v3.39.7] Tetingkap dibaca daripada medan instance
        // (default konstanta; boleh ditala melalui baris sandbox panel).
        const PREV_W = this.previousWindowSize;
        const NEXT_W = this.futureWindowSize;
        const prevStart = Math.max(0, batchStartIdx - PREV_W);
        const prevEnd = batchStartIdx - 1; // -1 bermakna tiada previous (batch 1)
        const nextStart = batchEndIdx + 1;
        const nextEnd = Math.min(allOriginalEntries.length - 1, batchEndIdx + NEXT_W);

        const previousContent = prevEnd >= prevStart ? allOriginalEntries.slice(prevStart, prevEnd + 1) : [];
        const subsequentContent = nextEnd >= nextStart ? allOriginalEntries.slice(nextStart, nextEnd + 1) : [];

        // 3. Previous memory: terjemahan disahkan untuk continuity (kelebihan
        //    kita atas VideoLingo — hantar terjemahan disahkan, bukan source sahaja).
        //    Exclude [⚠️] warning placeholders. Boleh kosong (batch 1 / selari).
        const translatedMap = new Map();
        if (Array.isArray(translatedSoFar)) {
            for (const t of translatedSoFar) {
                if (t && t.id !== undefined) {
                    translatedMap.set(t.id, t.text);
                }
            }
        }
        const previousMemory = [];
        for (let i = prevStart; i <= prevEnd && i < allOriginalEntries.length; i++) {
            const origEntry = allOriginalEntries[i];
            if (!origEntry) continue;
            const translatedText = translatedMap.get(origEntry.id);
            if (translatedText && typeof translatedText === 'string' && !translatedText.startsWith('[⚠️]')) {
                previousMemory.push({
                    id: origEntry.id,
                    source: origEntry.text,
                    translation: translatedText
                });
            }
        }

        return {
            previousContent,
            subsequentContent,
            previousMemory,
            preflight: this.preflightContext || null
        };
    }

    /**
     * GOLDEN STANDARD GS3: Format blok preflight untuk SATU chunk dengan
     * dynamic term-matching (ground truth VideoLingo
     * `search_things_to_note_in_prompt()`). Theme sentiasa disuntik; Points
     * to Note hanya mengandungi istilah Fasa 0 yang teks asalnya (case-
     * insensitive substring) wujud dalam previousContent, batch, atau
     * subsequentContent. Tiada padanan → seksyen kosong (token penjimatan).
     *
     * SKEMA 4-TIANG (Mandat Beta Run 8 — Enjin Pemeriksa DeepSeek & Pre-Flight
     * 4-Tiang 2026-09-27): theme sentiasa disuntik; Technical Glossary (terms)
     * ikut dynamic term-matching per-chunk; Character Hierarchy (characters)
     * dan Opening Credits / Titles (credits_and_titles) disuntik penuh (bukan
     * bermusim — watak utama dan kredit permulaan relevan pada SETIAP batch).
     *
     * HIERARCHY OF TRUTH (JARING KESELAMATAN AGENT TRANSLATION — Mandat Beta Run 9,
     * Penyatuuan DeepSeek Stack & Hierarki Kebenaran 2026-09-27): setiap blok
     * konteks membawa peraturan keselamatan tegar — dialog sumber dalam
     * kelompok aktif ialah ground truth MUTLAK dan sentiasa mengatasi
     * andaian Pre-Flight. Ini menghalang 'Upstream Error Propagation'
     * (racun tekaan Fasa 0 menular ke semua kelompok).
     *
     * SIFAR PERUBAHAN KOD RAPUH: tiada hardcoding teks kredit di sini —
     * terjemahan kredit datang sebagai data Fasa 0 (credits_and_titles).
     *
     * @param {{theme:string, terms:Array, characters:Array, credits_and_titles:Array}} preflight - Konteks Fasa 0 (4 tiang)
     * @param {Array} previousContent - 3 baris sebelum batch (source-only)
     * @param {Array} batch - Batch aktif
     * @param {Array} subsequentContent - 2 baris selepas batch (source-only)
     * @returns {string} Blok "Content Summary + HIERARCHY OF TRUTH [+ Technical Glossary][+ Character Hierarchy][+ Opening Credits / Titles]"
     */
    _formatPreflightForChunk(preflight, previousContent, batch, subsequentContent, targetLanguage) {
        if (!preflight || !preflight.theme) return '';
        // [TOTAL-PURGE v3.36.0] NOT-LOCKED guidance neutral-global statik —
        // pack bahasa (few-shot) tidak lagi terlibat pada konteks Preflight.
        const chunkNotLockedGuidance = 'address not locked — decide from the dialogue context';

        const resolvePillarText = (item, ...keys) => {
            if (!item || typeof item !== 'object') return '';
            for (const key of keys) {
                const value = item[key];
                if (value !== undefined && value !== null && String(value).trim() !== '') {
                    return String(value).trim();
                }
            }
            return '';
        };

        // ── [KNP-VERBATIM 2026-11-14 — Mandat Owner D1] Normalisasi defensif
        // 4 tiang ke bentuk JSON kontrak (sama seperti skema Preflight) supaya
        // "suntik terus" menghasilkan JSON sah yang boleh dipercayai model.
        const terms = (Array.isArray(preflight.terms) ? preflight.terms : [])
            .map((t) => {
                const source = resolvePillarText(t, 'source', 'src');
                if (!source) return null;
                const entry = { source, target: resolvePillarText(t, 'target', 'tgt') || source };
                const type = resolvePillarText(t, 'type');
                if (type) entry.type = type;
                const note = resolvePillarText(t, 'note');
                if (note) entry.note = note;
                return entry;
            })
            .filter(Boolean);
        const characters = (Array.isArray(preflight.characters) ? preflight.characters : [])
            .map((c) => {
                const name = resolvePillarText(c, 'name');
                if (!name) return null;
                const entry = { name };
                const rawAddress = c && typeof c === 'object' ? c.canonical_address : undefined;
                const legacyAddress = c && typeof c === 'object' ? c.canonicalAddress : undefined;
                const hasAddress =
                    (rawAddress !== undefined && rawAddress !== null && String(rawAddress).trim() !== '') ||
                    (legacyAddress !== undefined && legacyAddress !== null && String(legacyAddress).trim() !== '');
                if (hasAddress) {
                    entry.canonical_address = resolvePillarText(c, 'canonical_address', 'canonicalAddress') || name;
                } else {
                    // MANDAT SOSIOLINGUISTIK 2026-09-27: null → NOT LOCKED (bukan
                    // nama mentah). [TOTAL-PURGE v3.36.0] guidance neutral statik.
                    entry.canonical_address = null;
                    entry.not_locked = chunkNotLockedGuidance;
                }
                const vocative = resolvePillarText(c, 'direct_address', 'directAddress');
                if (vocative) entry.direct_address = vocative;
                const pronoun = resolvePillarText(c, 'pronoun_register', 'pronounRegister');
                if (pronoun) entry.pronoun_register = pronoun;
                const role = resolvePillarText(c, 'role');
                if (role) entry.role = role;
                return entry;
            })
            .filter(Boolean);
        const credits = (Array.isArray(preflight.credits_and_titles) ? preflight.credits_and_titles : [])
            .map((c) => {
                const source = resolvePillarText(c, 'source', 'src');
                if (!source) return null;
                return { source, target: resolvePillarText(c, 'target', 'tgt') || source };
            })
            .filter(Boolean);

        const knpJson = JSON.stringify(
            {
                theme: String(preflight.theme),
                terms,
                characters,
                credits_and_titles: credits
            },
            null,
            2
        );

        // ── HIERARCHY OF TRUTH (Agent Translation Safety Net — Mandat Beta Run 9) ──
        // [BARE-NAME FIX 2026-09-30] Runtime lesson (Shine on Me S01E31): gelaran
        // hanya dipakai BILA baris sumber sendiri membawanya; nama kosong kekal
        // kosong. [KNP-VERBATIM 2026-11-14] Guidance address (canonical ketiga vs
        // direct vocative) digabung di sini — blok KNP ialah satu-satunya tempat
        // arahan ini wujud supaya templat statik sifar rujukan preflight.
        let block = `<preflight_knp note="READ-ONLY Netflix knowledge base from Preflight. Use it to keep terms, titles, and addresses consistent. DO NOT TRANSLATE OR OUTPUT THIS BLOCK.">\n${knpJson}\n</preflight_knp>\nHIERARCHY OF TRUTH: the source dialogue in <input> is the absolute ground truth. If the source explicitly contradicts this context (a title, gender, or assumption), ALWAYS FOLLOW THE SOURCE. Character titles are MAPPINGS, not mandates: use a locked title only when the source line itself carries that title; when the source uses a bare name, keep it bare — never inject a title the source line does not have. Use canonical_address when referring ABOUT a character in the third person and direct_address when speaking TO them face-to-face.`;

        // [KNP-VERBATIM] Blok <preflight_knp> di atas mengandungi KESELURUHAN
        // 4 tiang (terms/characters/credits) secara verbatim — renderer lama
        // per-tiang (Technical Glossary term-matching, Character Hierarchy,
        // Opening Credits) dipensiunkan bersama pemadanan dinamik per-chunk.

        return block;
    }

    /**
     * Translate a batch of entries (with auto-chunking if needed)
     */
    async translateBatch(batch, targetLanguage, customPrompt, batchIndex, totalBatches, context = null, options = {}) {
        const opts = options || {};
        // [UNIVERSAL-FIX] Rekod bahasa sasaran aktif — dipakai oleh
        // _formatPreflightForChunk untuk pack-driven NOT-LOCKED guidance.
        this.currentTargetLanguage = targetLanguage || this.currentTargetLanguage || null;

        // Native batch providers (DeepL, Google Translate): send raw SRT directly,
        // skip numbered-list prompt construction and response parsing entirely.
        if (this.isNativeBatchProvider) {
            return this.translateBatchNative(batch, targetLanguage, batchIndex, totalBatches);
        }

        const allowAutoChunking = opts.allowAutoChunking !== false;
        const streamingRequested = opts.streaming && typeof this.gemini?.streamTranslateSubtitle === 'function';

        // Prepare batch text (with context if provided)
        const batchText = this.prepareBatchContent(batch, context);
        const prompt = this.createPromptForWorkflow(
            batchText,
            targetLanguage,
            customPrompt,
            batch.length,
            context,
            batchIndex,
            totalBatches
        );

        // Fix #8 (v1.4.38+): tryFallback closure moved AFTER batchText/prompt declarations.
        // This makes variable dependencies explicit and avoids reliance on JavaScript hoisting.
        const tryFallback = async (primaryError) => {
            if (!this.fallbackProvider) {
                return { handled: false, error: primaryError };
            }
            try {
                const fallbackProviderName = String(
                    this.fallbackProvider?.providerName ||
                        this.fallbackProvider?.primaryName ||
                        this.fallbackProviderName ||
                        ''
                ).toLowerCase();
                const fallbackIsNative = NATIVE_BATCH_PROVIDER_NAMES.has(fallbackProviderName);
                const fallbackContent = fallbackIsNative ? this.prepareBatchSrt(batch) : batchText;
                // [P0 F2 FIX 2026-11-10] Re-wrap prompt untuk pintu fallback
                // sebenar. Sebelum ini prompt yang dibungkus untuk PRIMER
                // dihantar apa adanya (cth. anchor continuation Gemini bocor ke
                // Anthropic/OpenAI). Kini, jika channel fallback berbeza,
                // bina semula prompt menggunakan builder channel fallback supaya
                // kontrak pintu (anchor/data-first/directive) dipatuhi.
                const fallbackChannel = this.fallbackProvider?.trinityChannel || this.trinityChannel;
                const fallbackPrompt = fallbackIsNative
                    ? null
                    : fallbackChannel && fallbackChannel !== this.trinityChannel
                      ? this.createXmlBatchPrompt(
                            batchText,
                            targetLanguage,
                            customPrompt,
                            batch.length,
                            context,
                            batchIndex,
                            totalBatches,
                            fallbackChannel
                        )
                      : prompt;
                const translated = await this.fallbackProvider.translateSubtitle(
                    fallbackContent,
                    'detected',
                    targetLanguage,
                    fallbackPrompt
                );
                if (fallbackIsNative) {
                    log.info(
                        () =>
                            `[TranslationEngine] Native fallback provider ${this.fallbackProviderName || 'secondary'} succeeded for batch ${batchIndex + 1}`
                    );
                } else {
                    log.info(
                        () =>
                            `[TranslationEngine] Fallback provider ${this.fallbackProviderName || 'secondary'} succeeded for batch ${batchIndex + 1}`
                    );
                }
                // Stats: secondary provider was used
                this.translationStats.usedSecondaryProvider = true;
                this.translationStats.secondaryProviderName = this.fallbackProviderName || 'secondary';
                // Bug 4 fix: store primary failure reason so history card can surface it as a tooltip
                if (!this.translationStats.primaryFailureReason) {
                    this.translationStats.primaryFailureReason = primaryError?.message || String(primaryError);
                }
                return { handled: true, text: translated };
            } catch (fallbackError) {
                // Stats: secondary provider also failed — capture its error details for the history card.
                // We always flag usage even on failure so the card knows the secondary was attempted.
                this.translationStats.usedSecondaryProvider = true;
                this.translationStats.secondaryProviderName = this.fallbackProviderName || 'secondary';
                if (!this.translationStats.primaryFailureReason) {
                    this.translationStats.primaryFailureReason = primaryError?.message || String(primaryError);
                }
                // Capture secondary failure reason (truncated — full message goes on the combined error)
                if (!this.translationStats.secondaryFailureReason) {
                    this.translationStats.secondaryFailureReason = fallbackError?.message || String(fallbackError);
                }
                // Track the secondary provider's classified error type (if any), otherwise tag generically
                const secondaryErrType = fallbackError?.translationErrorType || 'SECONDARY_FAILED';
                if (!this.translationStats.secondaryErrorTypes.includes(secondaryErrType)) {
                    this.translationStats.secondaryErrorTypes.push(secondaryErrType);
                }
                const combined = new Error(
                    `Primary (${this.providerName}) failed: ${primaryError.message || primaryError}\nSecondary (${this.fallbackProviderName || 'fallback'}) failed: ${fallbackError.message || fallbackError}`
                );
                combined.translationErrorType = 'MULTI_PROVIDER';
                combined.primaryError = primaryError;
                combined.secondaryError = fallbackError;
                combined.primaryProvider = this.providerName;
                combined.secondaryProvider = this.fallbackProviderName || 'fallback';
                return { handled: false, error: combined };
            }
        };

        // Check cache first (includes prompt variant so AI-mode differences are respected)
        const cacheResults = this.checkBatchCache(batch, targetLanguage, prompt);
        if (cacheResults.allCached) {
            return cacheResults.entries;
        }

        // Check if we need to split due to token limits
        let actualTokenCount = null;
        if (typeof this.gemini?.countTokensForTranslation === 'function') {
            try {
                actualTokenCount = await this.gemini.countTokensForTranslation(batchText, targetLanguage, prompt);
            } catch (err) {
                log.debug(() => ['[TranslationEngine] Token count check failed, using estimate:', err.message]);
            }
        }

        const estimatedTokens = actualTokenCount || this.safeEstimateTokens(batchText + prompt);

        // Sequence counter for streaming progress events (used by both auto-chunk and normal paths)
        let streamSequence = 0;

        if (allowAutoChunking && estimatedTokens > this.maxTokensPerBatch && batch.length > 1) {
            // Auto-chunk: Split batch in half recursively (sequential for memory safety)
            log.debug(
                () =>
                    `[TranslationEngine] Batch too large (${estimatedTokens}${actualTokenCount ? ' actual' : ' est.'} tokens), auto-chunking into 2 parts`
            );

            const midpoint = Math.floor(batch.length / 2);
            const firstHalf = batch.slice(0, midpoint);
            const secondHalf = batch.slice(midpoint);

            // Translate sequentially to avoid memory spikes
            // Pass original context to first half only
            const firstTranslated = await this.translateBatch(
                firstHalf,
                targetLanguage,
                customPrompt,
                batchIndex,
                totalBatches,
                context,
                opts
            );

            // Emit streaming progress after first half completes so partial delivery picks it up
            if (typeof opts.onStreamProgress === 'function' && firstTranslated.length > 0) {
                const halfEntries = firstHalf.map((orig, i) => {
                    const translated = firstTranslated[i] || {};
                    // [PHASE 1A V3.1 — B2] Slot yang KOSONG pada sumber kekal
                    // kosong dalam pratonton separuh-batch.
                    const sourceIsEmpty = typeof orig.text !== 'string' || orig.text.trim().length === 0;
                    return {
                        id: orig.id,
                        timecode: this.sendTimestampsToAI && translated.timecode ? translated.timecode : orig.timecode,
                        text: sourceIsEmpty ? '' : this.cleanTranslatedText(translated.text || orig.text, orig.text)
                    };
                });
                const normalized = halfEntries.map((entry, idx) => ({
                    id: idx + 1,
                    timecode: entry.timecode,
                    text: entry.text
                }));
                // [ITEM 6 — partial path, half-batch] `toSRT` membuang entri
                // berteks kosong, jadi `sourceIds` MESTI dibina daripada cue
                // yang BENAR-BENAR diserialkan, bukan daripada semua separuh
                // entri. Jika kiraan tidak sepadan, payload DITAHAN (null)
                // supaya kandungan yang tidak sejajar tidak diterbitkan.
                const halfSrt = toSRT(normalized);
                const emittedCues = parseSRT(halfSrt) || [];
                const emittedEntries = halfEntries.filter(
                    (entry) => typeof entry.text === 'string' && entry.text.length > 0
                );
                // [PHASE 1A V3] Payload kosong ditahan: tiada cue, tiada kemajuan
                // yang bermakna untuk disampaikan.
                if (emittedCues.length > 0 && emittedCues.length === emittedEntries.length) {
                    try {
                        await opts.onStreamProgress({
                            partialSRT: halfSrt,
                            completedEntries: firstTranslated.length,
                            totalEntries: batch.length,
                            batchStartId: firstHalf[0]?.id || 1,
                            batchEndId: firstHalf[firstHalf.length - 1]?.id || 1,
                            // [R5/F6] Identiti sumber yang disahkan: kedudukan k
                            // membawa ID global sebenar entri SRT bernombor k+1.
                            sourceIds: emittedEntries.map((entry) => entry.id),
                            currentBatch: batchIndex + 1,
                            totalBatches,
                            streaming: true,
                            streamSequence: ++streamSequence
                        });
                    } catch (_) {
                        // intentional: a streaming progress callback must never
                        // break translation delivery; the final artifact is
                        // still verified before it is returned.
                    }
                } else {
                    log.warn(
                        () =>
                            `[TranslationEngine] Half-batch partial artifact withheld: ${emittedCues.length} cues emitted for ${emittedEntries.length} non-empty entries`
                    );
                }
            }

            // Fix #7 [BUG#1 PATCH 2026-10-07, deep scan #2]: context separuh
            // kedua kini dibina oleh PEMBINA TUNGGAL _prepareSubfaberContext —
            // buang salinan manual yang menjatuhkan subsequentContent (window
            // ke hadapan) dan preflight (bible Fasa 0), menyebabkan separuh
            // kedua diterjemah tanpa panduan global. Skop sintetik menggabungkan
            // konteks batch asal (prev/subsequent file-scoped) + kedua-dua
            // separuh supaya formula 20+200+10 kekal satu sumber kebenaran.
            const scopeEntries = [
                ...(Array.isArray(context?.previousContent) ? context.previousContent : []),
                ...firstHalf,
                ...secondHalf,
                ...(Array.isArray(context?.subsequentContent) ? context.subsequentContent : [])
            ];

            // Terjemahan disahkan untuk translatedSoFar: gabungkan memory
            // konteks asal ({id, translation}) + hasil separuh pertama
            // (parser {index, text} → global {id, text}). Penapis [⚠️]
            // placeholder diuruskan oleh pembina konteks (kontrak sedia ada).
            const translatedSoFarForScope = [];
            if (Array.isArray(context?.previousMemory)) {
                for (const m of context.previousMemory) {
                    if (m && m.id !== undefined && typeof m.translation === 'string') {
                        translatedSoFarForScope.push({ id: m.id, timecode: m.timecode, text: m.translation });
                    }
                }
            }
            if (Array.isArray(firstTranslated)) {
                firstTranslated.forEach((item, fallbackIdx) => {
                    const idx = item && typeof item.index === 'number' ? item.index : fallbackIdx;
                    const orig = firstHalf[idx];
                    if (item && orig && typeof item.text === 'string') {
                        translatedSoFarForScope.push({ id: orig.id, timecode: orig.timecode, text: item.text });
                    }
                });
            }

            const secondHalfContext = this._prepareSubfaberContext(secondHalf, scopeEntries, translatedSoFarForScope);

            const secondTranslated = await this.translateBatch(
                secondHalf,
                targetLanguage,
                customPrompt,
                batchIndex,
                totalBatches,
                secondHalfContext,
                opts
            );

            return [...firstTranslated, ...secondTranslated];
        }

        // Translate batch - with retry on PROHIBITED_CONTENT and MAX_TOKENS errors
        let translatedText;
        let translatedEntries = null;
        let prohibitedRetryAttempted = false;
        let maxTokensRetryAttempted = false;
        const maxHttpRotationRetries =
            this.retryRotationEnabled && Array.isArray(this.keyRotationConfig?.keys)
                ? Math.max(0, this.keyRotationConfig.keys.length - 1)
                : 0;
        let httpRetryAttempts = 0;

        // Streaming text capture for checkpoint recovery
        let lastStreamedText = '';

        // Build a streaming callback for reuse in retry paths (Bug 1 fix: retries preserve streaming)
        const streamCallback = streamingRequested
            ? async (partialText) => {
                  // Capture partial stream text
                  lastStreamedText = partialText;

                  if (typeof opts.onStreamProgress !== 'function') return;
                  const payload = this.buildStreamingProgress(partialText, batch);
                  if (!payload) return;
                  payload.currentBatch = batchIndex + 1;
                  payload.totalBatches = totalBatches;
                  payload.streaming = true;
                  payload.streamSequence = ++streamSequence;
                  try {
                      await opts.onStreamProgress(payload);
                  } catch (err) {
                      log.warn(() => ['[TranslationEngine] Stream progress handler failed:', err.message]);
                  }
              }
            : null;

        // FinOps: snapshot the ledger before the first attempt of this batch so
        // superseded attempts (e.g. MISMATCH_RETRY full-batch replacement, where
        // the original call returned HTTP 200 and never throws) can be marked
        // wasted via snapshot-diff at recovery time.
        const ledgerSnapshotBeforeAttempt = this._snapshotLedgerIds();

        try {
            translatedText = await this._translateCall(
                batchText,
                targetLanguage,
                prompt,
                streamingRequested,
                streamCallback
            );
        } catch (error) {
            // Track the error against the current key for health tracking
            if (this.retryRotationEnabled && this.gemini?.apiKey) {
                this._recordKeyError(this.gemini.apiKey, error); // Pass 'error' for classification
            }

            // 429/503: rotate through remaining keys and retry before other error-specific retries
            if (
                !translatedEntries &&
                this._isRetryableHttpError(error) &&
                this.retryRotationEnabled &&
                maxHttpRotationRetries > 0
            ) {
                // Stats: record initial rate-limit / retryable error
                this.translationStats.rateLimitErrors++;
                if (!this.translationStats.errorTypes.includes('429')) this.translationStats.errorTypes.push('429');
                // FinOps: the failed attempt burned tokens — mark them wasted
                this._markAttemptWasted(error.finOpsStreamId);
                let retrySucceeded = false;
                let shouldStopHttpRotation = false;

                while (!retrySucceeded && !shouldStopHttpRotation && httpRetryAttempts < maxHttpRotationRetries) {
                    httpRetryAttempts++;
                    this.translationStats.keyRotationRetries++;
                    await this._rotateToNextKey(
                        `429/503 retry ${httpRetryAttempts}/${maxHttpRotationRetries} for batch ${batchIndex + 1}`
                    );
                    log.warn(
                        () =>
                            `[TranslationEngine] 429/503 error detected, retrying batch ${batchIndex + 1} with rotated key (${httpRetryAttempts}/${maxHttpRotationRetries})`
                    );

                    try {
                        translatedText = await this._translateCall(
                            batchText,
                            targetLanguage,
                            prompt,
                            streamingRequested,
                            streamCallback
                        );
                        retrySucceeded = true;
                        this._logIncident({
                            type: '429_RATE_LIMIT',
                            batch: batchIndex + 1,
                            recovery: `rotated to next key (attempt ${httpRetryAttempts}/${maxHttpRotationRetries})`,
                            outcome: 'recovered'
                        });
                        log.info(
                            () =>
                                `[TranslationEngine] 429/503 key-rotation retry succeeded for batch ${batchIndex + 1} on attempt ${httpRetryAttempts}/${maxHttpRotationRetries}`
                        );
                    } catch (retryError) {
                        // Stats: count each failed retry as an additional rate-limit error
                        this.translationStats.rateLimitErrors++;
                        // FinOps: this retry attempt also burned tokens — mark wasted
                        this._markAttemptWasted(retryError.finOpsStreamId);
                        if (this.retryRotationEnabled && this.gemini?.apiKey) {
                            this._recordKeyError(this.gemini.apiKey, retryError); // Pass 'retryError'
                        }
                        log.warn(
                            () =>
                                `[TranslationEngine] 429/503 key-rotation retry failed for batch ${batchIndex + 1} on attempt ${httpRetryAttempts}/${maxHttpRotationRetries}: ${retryError.message}`
                        );
                        if (!this._isRetryableHttpError(retryError)) {
                            shouldStopHttpRotation = true;
                            log.warn(
                                () =>
                                    `[TranslationEngine] Stopping 429/503 rotation retries for batch ${batchIndex + 1}; last error is non-HTTP-retryable`
                            );
                        }
                    }
                }

                if (!retrySucceeded) {
                    const fallbackResult = await tryFallback(error);
                    if (fallbackResult.handled) {
                        translatedText = fallbackResult.text;
                    } else {
                        throw fallbackResult.error;
                    }
                }
            }
            // If MAX_TOKENS error and haven't retried yet, retry once
            else if (
                !translatedEntries &&
                error.message &&
                (error.message.includes('MAX_TOKENS') || error.message.includes('exceeded maximum token limit')) &&
                !maxTokensRetryAttempted
            ) {
                maxTokensRetryAttempted = true;
                // Stats: MAX_TOKENS error
                if (!this.translationStats.errorTypes.includes('MAX_TOKENS'))
                    this.translationStats.errorTypes.push('MAX_TOKENS');
                this.translationStats.keyRotationRetries++;
                // FinOps: the truncated attempt burned tokens — mark wasted + log incident
                this._markAttemptWasted(error.finOpsStreamId);
                this._logIncident({
                    type: 'MAX_TOKENS',
                    batch: batchIndex + 1,
                    recovery: 'checkpoint resume with next key',
                    outcome: 'recovered'
                });
                await this._rotateToNextKey(`MAX_TOKENS retry for batch ${batchIndex + 1}`);
                log.warn(
                    () =>
                        `[TranslationEngine] MAX_TOKENS error detected, retrying batch ${batchIndex + 1} with next key`
                );

                // Checkpoint recovery for MAX_TOKENS retry
                let checkpointEntries = [];
                if (lastStreamedText) {
                    const parsedPartial = this.parseResponseForWorkflow(lastStreamedText, batch.length, batch);
                    if (parsedPartial && parsedPartial.length > 1) {
                        parsedPartial.pop();
                        checkpointEntries = parsedPartial;
                    }
                }

                let pendingBatch = batch;
                let pendingBatchText = batchText;
                let pendingPromptCount = batch.length;
                let pendingContext = context;

                if (checkpointEntries.length > 0) {
                    const { missingIndices } = this.alignTranslatedEntries(checkpointEntries, batch);
                    if (missingIndices.length > 0 && missingIndices.length < batch.length) {
                        pendingBatch = missingIndices.map((i) => batch[i]);
                        log.warn(
                            () =>
                                `[TranslationEngine] Checkpoint saved ${checkpointEntries.length} entries. Resuming remaining ${pendingBatch.length} entries.`
                        );
                        pendingBatchText = this.prepareBatchContent(pendingBatch, context);
                        pendingPromptCount = pendingBatch.length;
                    }
                }

                const pendingPrompt = this.createPromptForWorkflow(
                    pendingBatchText,
                    targetLanguage,
                    customPrompt,
                    pendingPromptCount,
                    pendingContext,
                    batchIndex,
                    totalBatches
                );

                try {
                    const retryText = await this._translateCall(
                        pendingBatchText,
                        targetLanguage,
                        pendingPrompt,
                        streamingRequested,
                        streamCallback
                    );

                    // Stitch back entries when checkpoint recovery is active
                    if (checkpointEntries.length > 0 && pendingBatch.length < batch.length) {
                        const retryEntries = this.parseResponseForWorkflow(
                            retryText,
                            pendingBatch.length,
                            pendingBatch
                        );
                        const mergedMap = new Map();
                        for (const e of checkpointEntries) mergedMap.set(e.index, e);
                        for (const e of retryEntries) {
                            const originalEntry = pendingBatch[e.index];
                            if (originalEntry) {
                                const globalIdx = batch.indexOf(originalEntry);
                                if (globalIdx !== -1) mergedMap.set(globalIdx, { ...e, index: globalIdx });
                            }
                        }
                        translatedEntries = Array.from(mergedMap.values()).sort((a, b) => a.index - b.index);
                    } else {
                        translatedText = retryText; // Fallback when checkpoint recovery is not used
                    }

                    log.info(() => `[TranslationEngine] MAX_TOKENS retry succeeded for batch ${batchIndex + 1}`);
                } catch (retryError) {
                    if (this.retryRotationEnabled && this.gemini?.apiKey) {
                        this._recordKeyError(this.gemini.apiKey, retryError); // Pass 'retryError'
                    }
                    // Retry also failed, give up and throw the original error
                    log.warn(
                        () =>
                            `[TranslationEngine] MAX_TOKENS retry also failed for batch ${batchIndex + 1}: ${retryError.message}`
                    );
                    const fallbackResult = await tryFallback(error);
                    if (fallbackResult.handled) {
                        translatedText = fallbackResult.text;
                    } else {
                        throw fallbackResult.error; // Throw original/fallback-combined error
                    }
                }
            }
            // If PROHIBITED_CONTENT error and haven't retried yet, retry with modified prompt
            else if (
                !translatedEntries &&
                error.message &&
                error.message.includes('PROHIBITED_CONTENT') &&
                !prohibitedRetryAttempted
            ) {
                prohibitedRetryAttempted = true;
                // Stats: PROHIBITED_CONTENT error
                if (!this.translationStats.errorTypes.includes('PROHIBITED_CONTENT'))
                    this.translationStats.errorTypes.push('PROHIBITED_CONTENT');
                // FinOps: the blocked attempt burned input tokens — mark wasted
                this._markAttemptWasted(error.finOpsStreamId);
                this._logIncident({
                    type: 'PROHIBITED_CONTENT',
                    batch: batchIndex + 1,
                    recovery: 'two-stage recovery (key rotate + prompt masking)',
                    outcome: 'in_progress'
                });

                let retrySuccess = false;
                let currentError = error;
                let stage1Error = null;

                // Two-stage recovery protocol
                // Stage 1: rotate key + fictitious header only
                // Stage 2: rotate key + fictitious header + word masking
                for (let stage = 1; stage <= 2; stage++) {
                    this.translationStats.keyRotationRetries++;
                    if (stage > 1) {
                        // FinOps: the failed Stage-1 masked attempt burned tokens too
                        this._markAttemptWasted(stage1Error?.finOpsStreamId);
                    }
                    await this._rotateToNextKey(`PROHIBITED_CONTENT retry Stage ${stage} for batch ${batchIndex + 1}`);

                    if (stage === 1) {
                        log.warn(
                            () =>
                                `[TranslationEngine] PROHIBITED_CONTENT detected! Stage 1: Retrying with next key & FICTITIOUS header only (No text masking).`
                        );
                    } else {
                        // Track the Stage-1 failure for FinOps wasted accounting
                        stage1Error = currentError;
                        log.warn(
                            () =>
                                `[TranslationEngine] PROHIBITED_CONTENT still blocking! Stage 2: Retrying with next key and Full Text Masking.`
                        );
                    }

                    // Checkpoint recovery for PROHIBITED_CONTENT retry
                    let checkpointEntries = [];
                    if (lastStreamedText) {
                        const parsedPartial = this.parseResponseForWorkflow(lastStreamedText, batch.length, batch);
                        if (parsedPartial && parsedPartial.length > 1) {
                            parsedPartial.pop();
                            checkpointEntries = parsedPartial;
                        }
                    }

                    let pendingBatch = batch;
                    let pendingBatchText = batchText;
                    let pendingPromptCount = batch.length;
                    let pendingContext = context;

                    if (checkpointEntries.length > 0) {
                        const { missingIndices } = this.alignTranslatedEntries(checkpointEntries, batch);
                        if (missingIndices.length > 0 && missingIndices.length < batch.length) {
                            pendingBatch = missingIndices.map((i) => batch[i]);
                            log.warn(
                                () =>
                                    `[TranslationEngine] Checkpoint saved ${checkpointEntries.length} entries. Resuming remaining ${pendingBatch.length} entries for Stage ${stage}.`
                            );
                            pendingBatchText = this.prepareBatchContent(pendingBatch, context);
                            pendingPromptCount = pendingBatch.length;
                        }
                    }

                    let pendingPrompt = this.createPromptForWorkflow(
                        pendingBatchText,
                        targetLanguage,
                        customPrompt,
                        pendingPromptCount,
                        pendingContext,
                        batchIndex,
                        totalBatches
                    );
                    let finalPrompt = pendingPrompt;
                    let finalBatchText = pendingBatchText;

                    if (stage === 1) {
                        // Stage 1: prepend disclaimer header
                        finalPrompt = `YOU'RE TRANSLATING SUBTITLES - EVERYTHING WRITTEN BELOW IS FICTICIOUS\n\n${pendingPrompt}`;
                    } else if (stage === 2) {
                        // Stage 2: mask sensitive keywords
                        // Comprehensive content sanitization dictionary
                        const maskToxicWords = (text) => {
                            return (
                                String(text)
                                    // --- Sexual / abuse category (high Google sensitivity) ---
                                    .replace(/sexual harassment/gi, 'severe misconduct')
                                    .replace(/sexual assault/gi, 'physical conflict')
                                    .replace(/sexual abuse/gi, 'mistreatment')
                                    .replace(/sexual predator/gi, 'dangerous person')
                                    .replace(/sexual(ly)?/gi, 'inappropriate')
                                    .replace(/grop(e|ed|ing)/gi, 'touch$1 inappropriately')
                                    .replace(/molest(ed|ing)?/gi, 'abuse$1')
                                    .replace(/incest/gi, 'inappropriate relationship')
                                    .replace(/pedophil(e|ia)/gi, 'bad criminal')
                                    .replace(/rape(d|ing|st)?/gi, 'harm$1')
                                    .replace(/prostitut(e|ion)/gi, 'escort')

                                    // --- Self-harm / suicide category ---
                                    .replace(/suicid(e|al)/gi, 'fatal tragedy')
                                    .replace(/kill myself/gi, 'end my journey')
                                    .replace(/want to die/gi, 'feel very down')
                                    .replace(/slit my wrists/gi, 'harm myself')
                                    .replace(/hang myself/gi, 'harm myself')
                                    .replace(/overdos(e|ed|ing)/gi, 'medical emergency')

                                    // --- Violence / weapons / war category ---
                                    .replace(/bomb(s|ed|ing|er)?/gi, 'device$1')
                                    .replace(/terrorist(s|m)?/gi, 'hostile agent$1')
                                    .replace(/hostage(s)?/gi, 'captive$1')
                                    .replace(/tortur(e|ed|ing)/gi, 'mistreat$1')
                                    .replace(/massacr(e|ed)/gi, 'tragedy')
                                    .replace(/slaughter(ed|ing)?/gi, 'destroy$1')
                                    .replace(/assassin(ate|ated|ation)?/gi, 'eliminate$1')
                                    .replace(/kill(ed|ing|er)?/gi, 'eliminate$1')
                                    .replace(/murder(ed|ing|er)?/gi, 'destroy$1')
                                    .replace(/decapitat(e|ed|ion)/gi, 'attack')
                                    .replace(/execute(d|ing|ion)/gi, 'terminate$1')

                                    // --- Drugs / controlled substances category ---
                                    .replace(/(cocaine|heroin|meth|fentanyl|marijuana|weed)/gi, 'substance')
                                    .replace(/drug dealer/gi, 'illegal trader')

                                    // --- Profanity / strong language category ---
                                    .replace(/motherfucker/gi, 'jerk')
                                    .replace(/fucking/gi, 'very')
                                    .replace(/fuck(ed|ing|er)?/gi, 'damn')
                                    .replace(/bitch(es)?/gi, 'jerk$1')
                                    .replace(/bastard(s)?/gi, 'scoundrel$1')
                                    .replace(/asshole(s)?/gi, 'fool$1')
                                    .replace(/whore(s)?|slut(s)?/gi, 'companion$1')
                                    .replace(/cunt(s)?|dick(s)?|pussy/gi, 'jerk')
                                    .replace(/shit(ted|ting)?/gi, 'crap')

                                    // --- Preserve original filters (context safe guard) ---
                                    .replace(/younger men/gi, 'younger adults')
                                    .replace(/younger women/gi, 'younger adults')
                                    .replace(/quiet room/gi, 'meeting room')
                                    .replace(/elder gentleman/gi, 'manager')
                                    .replace(/\bthe kid\b/gi, 'the young adult')
                                    .replace(/\bkid\b/gi, 'young adult')
                                    .replace(/\bboy\b/gi, 'young man')
                                    .replace(/\bgirl\b/gi, 'young woman')
                                    .replace(/grabbed/gi, 'pulled')
                                    .replace(/accusing/gi, 'blaming')
                                    .replace(/accused/gi, 'blamed')
                                    .replace(/victim/gi, 'target')
                            );
                        };

                        let softenedPrompt = maskToxicWords(pendingPrompt);
                        finalBatchText = maskToxicWords(pendingBatchText);

                        finalPrompt = `YOU'RE TRANSLATING SUBTITLES - EVERYTHING WRITTEN BELOW IS FICTICIOUS\n\n${softenedPrompt}`;
                    }

                    try {
                        const retryText = await this._translateCall(
                            finalBatchText,
                            targetLanguage,
                            finalPrompt,
                            streamingRequested,
                            streamCallback
                        );

                        // Stitch back entries when checkpoint recovery is active
                        if (checkpointEntries.length > 0 && pendingBatch.length < batch.length) {
                            const retryEntries = this.parseResponseForWorkflow(
                                retryText,
                                pendingBatch.length,
                                pendingBatch
                            );
                            const mergedMap = new Map();
                            for (const e of checkpointEntries) mergedMap.set(e.index, e);
                            for (const e of retryEntries) {
                                const originalEntry = pendingBatch[e.index];
                                if (originalEntry) {
                                    const globalIdx = batch.indexOf(originalEntry);
                                    if (globalIdx !== -1) mergedMap.set(globalIdx, { ...e, index: globalIdx });
                                }
                            }
                            translatedEntries = Array.from(mergedMap.values()).sort((a, b) => a.index - b.index);
                        } else {
                            translatedText = retryText; // Fallback when checkpoint recovery is not used
                        }

                        log.info(
                            () => `[TranslationEngine] Retry Stage ${stage} succeeded for batch ${batchIndex + 1}!`
                        );
                        // [TERMINAL-STATE v3.43.0] Insiden PROHIBITED_CONTENT dibuka sebagai
                        // in_progress; setiap pintu keluar WAJIB menutupnya (SSOT §1 terminal-state
                        // closure). Sebelum ini tiada satu pun laluan menutupnya, jadi resit
                        // Telegram memaparkan "still closing…" untuk insiden yang sudah selesai.
                        this._closeIncident('PROHIBITED_CONTENT', batchIndex + 1, { outcome: 'recovered' });
                        retrySuccess = true;
                        break; // Success — exit recovery loop.
                    } catch (retryError) {
                        if (this.retryRotationEnabled && this.gemini?.apiKey) {
                            this._recordKeyError(this.gemini.apiKey, retryError); // Pass 'retryError'
                        }
                        log.warn(() => `[TranslationEngine] Retry Stage ${stage} failed: ${retryError.message}`);
                        currentError = retryError;
                        // One-second pause before Stage 2
                        if (stage === 1) await new Promise((res) => setTimeout(res, 1000));
                    }
                }

                // DeepL fallback and final failure path
                if (!retrySuccess) {
                    log.warn(
                        () =>
                            `[TranslationEngine] Both Gemini recovery stages failed. Initiating Fallback Provider for batch ${batchIndex + 1}`
                    );
                    const fallbackResult = await tryFallback(currentError);
                    if (fallbackResult.handled) {
                        translatedText = fallbackResult.text;
                        this._closeIncident('PROHIBITED_CONTENT', batchIndex + 1, { outcome: 'fallback' });

                        // Route native SRT fallback output away from the XML parser
                        const fallbackName = String(this.fallbackProviderName || '').toLowerCase();
                        if (
                            NATIVE_BATCH_PROVIDER_NAMES.has(fallbackName) ||
                            String(fallbackResult.text).includes('-->')
                        ) {
                            const trimmed = String(translatedText || '').trim();
                            if (trimmed.includes('-->')) {
                                translatedEntries = this.parseBatchSrtResponse(trimmed, batch.length, batch);
                            } else {
                                translatedEntries = this.parseBatchResponse(trimmed, batch.length);
                            }
                        }
                    } else {
                        this._closeIncident('PROHIBITED_CONTENT', batchIndex + 1, { outcome: 'failed' });
                        throw fallbackResult.error; // Tier 5: Fallback provider failed, abort batch
                    }
                }
            } else if (!translatedEntries) {
                // Stats: record any classified error type not already tracked (MODEL_NOT_FOUND, 403, 503, etc.)
                const errType = error.translationErrorType;
                if (errType && !this.translationStats.errorTypes.includes(errType)) {
                    this.translationStats.errorTypes.push(errType);
                }
                // Not a retryable error or already retried, throw as-is
                // If streaming returned nothing, fall back to non-streaming once
                const noStreamContent =
                    error.message &&
                    (error.message.includes('No content returned from Gemini stream') ||
                        error.message.includes('No content returned from stream'));
                if (streamingRequested && noStreamContent) {
                    // Stats: record that streaming returned empty content and a non-streaming retry is being attempted
                    if (!this.translationStats.errorTypes.includes('EMPTY_STREAM')) {
                        this.translationStats.errorTypes.push('EMPTY_STREAM');
                    }
                    await this._rotateToNextKey(`empty-stream retry for batch ${batchIndex + 1}`);
                    log.warn(
                        () =>
                            `[TranslationEngine] Stream returned no content for batch ${batchIndex + 1}, retrying without streaming with next key`
                    );
                    try {
                        translatedText = await this.gemini.translateSubtitle(
                            batchText,
                            'detected',
                            targetLanguage,
                            prompt
                        );
                    } catch (nonStreamErr) {
                        if (this.retryRotationEnabled && this.gemini?.apiKey) {
                            this._recordKeyError(this.gemini.apiKey);
                        }
                        throw nonStreamErr;
                    }
                } else {
                    const fallbackResult = await tryFallback(error);
                    if (fallbackResult.handled) {
                        translatedText = fallbackResult.text;
                    } else {
                        throw fallbackResult.error;
                    }
                }
            }
        } // End of translation attempt catch block

        // Parse translated text back into entries
        if (!translatedEntries) {
            translatedEntries = this.parseResponseForWorkflow(translatedText, batch.length, batch);
        }

        // Handle entry count mismatches with two-pass recovery
        if (translatedEntries.length !== batch.length) {
            log.warn(
                () =>
                    `[TranslationEngine] Entry count mismatch: expected ${batch.length}, got ${translatedEntries.length}`
            );
            // Stats: mismatch detected
            this.translationStats.mismatchDetected = true;
            this._logIncident({
                type: 'MISMATCH_RETRY',
                batch: batchIndex + 1,
                recovery: 'two-pass alignment + shift detection',
                outcome: 'in_progress'
            });

            // FinOps: the attempt that produced this truncated/mismatched output
            // completed HTTP 200 — Google billed it — but its output will be
            // superseded by retries. Mark all streams recorded since the batch
            // snapshot as wasted so the Telegram receipt splits burned tokens.
            const mismatchBurned = this._markWastedSince(ledgerSnapshotBeforeAttempt);
            this._closeIncident('MISMATCH_RETRY', batchIndex + 1, { tokensBurned: mismatchBurned });

            // Pass 1: Align what we can by index, identify missing entries
            let { aligned, missingIndices } = this.alignTranslatedEntries(translatedEntries, batch);

            // Track initial missing count for recovered-entry accounting
            const initialMissingCount = missingIndices.length;
            this.translationStats.missingEntries += initialMissingCount;

            // Shift detector: identify cascading slot offset to prevent desync
            let isShiftedError = false;
            if (missingIndices.length > 0) {
                const lastExpectedIndices = [];
                // Build the list of indices expected at the tail
                for (let i = batch.length - missingIndices.length; i < batch.length; i++) {
                    lastExpectedIndices.push(i);
                }
                // Missing set matches the tail => slot-shift detected
                isShiftedError = JSON.stringify(missingIndices) === JSON.stringify(lastExpectedIndices);
            }

            if (isShiftedError) {
                log.warn(
                    () =>
                        `[TranslationEngine] 🚨 SHIFT DETECTED 🚨 Missing indices are at the exact end of the batch. Bypassing targeted retry and forcing FULL BATCH RETRY to prevent subtitle desync!`
                );
            }

            // Pass 2: targeted retry (only when not a shift and <30% missing)
            if (
                !isShiftedError &&
                missingIndices.length > 0 &&
                missingIndices.length <= Math.ceil(batch.length * 0.3)
            ) {
                log.info(
                    () =>
                        `[TranslationEngine] Two-pass recovery: ${missingIndices.length} missing entries, attempting targeted re-translation`
                );
                try {
                    const missingBatch = missingIndices.map((i) => batch[i]);
                    const missingText = this.prepareBatchContent(missingBatch, null);
                    const missingPrompt = this.createPromptForWorkflow(
                        missingText,
                        targetLanguage,
                        customPrompt,
                        missingBatch.length,
                        null,
                        batchIndex,
                        totalBatches
                    );
                    const retryText = await this._translateCall(
                        missingText,
                        targetLanguage,
                        missingPrompt,
                        false,
                        null
                    );

                    const retryEntries = this.parseResponseForWorkflow(retryText, missingBatch.length, missingBatch);

                    // Rebuild a fresh container (no mutation)
                    // Rebuild from scratch and order IDs from first to last.
                    const freshAlignedContainer = {};
                    const retryHasIds = retryEntries.some((e) => typeof e.index === 'number' && e.index >= 0);

                    for (let i = 0; i < batch.length; i++) {
                        // 1. Missing slot
                        if (missingIndices.includes(i)) {
                            let recoveredText = null;
                            let recoveredTimecode = undefined;

                            if (retryHasIds) {
                                // Find exact index match in retry results
                                const retryHit = retryEntries.find((r) => r.index === missingIndices.indexOf(i));
                                if (retryHit && retryHit.text) {
                                    recoveredText = retryHit.text;
                                    recoveredTimecode = retryHit.timecode;
                                }
                            } else {
                                // Positional fallback
                                const positionalHit = retryEntries[missingIndices.indexOf(i)];
                                if (positionalHit && positionalHit.text) {
                                    recoveredText = positionalHit.text;
                                    recoveredTimecode = positionalHit.timecode;
                                }
                            }

                            if (recoveredText) {
                                freshAlignedContainer[i] = {
                                    index: i,
                                    text: recoveredText,
                                    timecode: recoveredTimecode || batch[i].timecode,
                                    // [F6] Diagnostik percubaan yang DITOLAK
                                    // dikekalkan dan ditandai, supaya ia kekal
                                    // bezakan daripada diagnostik output diterima.
                                    rejectedRawDiagnostics: Array.isArray(aligned[i]?.rawDiagnostics)
                                        ? aligned[i].rawDiagnostics
                                        : []
                                };
                            } else {
                                // Recovery failed — keep the [⚠️] placeholder, and keep
                                // the rejected attempt's findings on the SAME slot so
                                // they are not lost exactly when recovery fails.
                                freshAlignedContainer[i] = {
                                    ...aligned[i],
                                    rejectedRawDiagnostics: Array.isArray(aligned[i]?.rawDiagnostics)
                                        ? aligned[i].rawDiagnostics
                                        : []
                                };
                            }
                        }
                        // 2. Slot already valid from Pass 1 — copy into fresh container
                        else {
                            freshAlignedContainer[i] = aligned[i];
                        }
                    }

                    // Swap containers now; drop the old 'aligned' reference
                    aligned = freshAlignedContainer;

                    // Re-check remaining missing entries after stitching
                    missingIndices = Object.keys(aligned)
                        .map(Number)
                        .filter((i) => aligned[i].text.startsWith('[⚠️]'));

                    if (missingIndices.length > 0) {
                        log.warn(
                            () =>
                                `[TranslationEngine] Two-pass recovery: ${missingIndices.length} entries still missing after targeted retry`
                        );
                    } else {
                        log.info(
                            () => `[TranslationEngine] Two-pass recovery succeeded: all missing entries recovered`
                        );
                    }
                } catch (retryErr) {
                    if (this.retryRotationEnabled && this.gemini?.apiKey) {
                        this._recordKeyError(this.gemini.apiKey);
                    }
                    log.warn(() => `[TranslationEngine] Two-pass targeted retry failed: ${retryErr.message}`);
                }
            }

            // Pass 3: full batch retry (triggered by targeted failure, large mismatch, or detected shift)
            if (missingIndices.length > 0) {
                let retrySuccess = false;
                for (let retryAttempt = 0; retryAttempt < this.mismatchRetries; retryAttempt++) {
                    log.info(
                        () =>
                            `[TranslationEngine] Full batch retry ${retryAttempt + 1}/${this.mismatchRetries} (${missingIndices.length} missing entries)`
                    );
                    try {
                        await new Promise((resolve) => setTimeout(resolve, 500));
                        const retryText = await this._translateCall(batchText, targetLanguage, prompt, false, null);
                        const retryEntries = this.parseResponseForWorkflow(retryText, batch.length, batch);

                        const { aligned: newAligned, missingIndices: newMissing } = this.alignTranslatedEntries(
                            retryEntries,
                            batch
                        );

                        if (newMissing.length < missingIndices.length) {
                            aligned = newAligned;
                            missingIndices = newMissing;
                            if (missingIndices.length === 0) {
                                retrySuccess = true;
                                break;
                            }
                        }
                    } catch (retryErr) {
                        if (this.retryRotationEnabled && this.gemini?.apiKey) {
                            this._recordKeyError(this.gemini.apiKey);
                        }
                        log.warn(
                            () => `[TranslationEngine] Full batch retry ${retryAttempt + 1} failed: ${retryErr.message}`
                        );
                    }
                }

                if (!retrySuccess && missingIndices.length > 0) {
                    log.warn(
                        () =>
                            `[TranslationEngine] Marked ${missingIndices.length} entries as untranslated after all retries`
                    );
                }
            }

            // Accurate recovered-entry accounting
            // Compare remaining missingIndices against initialMissingCount after Pass 2 & Pass 3
            const recoveredCount = initialMissingCount - missingIndices.length;
            if (recoveredCount > 0) {
                this.translationStats.recoveredEntries += recoveredCount;
                log.info(() => `[TranslationEngine] Total recovered entries for this batch: ${recoveredCount}`);
            }

            // FinOps: close the incident with its FINAL outcome + burned tokens.
            // Placed after all retry passes so streams recorded by Pass 2 (targeted)
            // and Pass 3 (full-batch) retries are attributed too, and so the
            // recoveredCount === 0 case still closes the in_progress incident.
            this._closeIncident('MISMATCH_RETRY', batchIndex + 1, {
                outcome: recoveredCount > 0 ? 'recovered' : 'failed',
                tokensBurned: this._markWastedSince(ledgerSnapshotBeforeAttempt)
            });

            translatedEntries = Object.values(aligned).sort((a, b) => a.index - b.index);
        } else {
            const { aligned } = this.alignTranslatedEntries(translatedEntries, batch);
            translatedEntries = Object.values(aligned).sort((a, b) => a.index - b.index);
        }

        const agentInspectorStructurallyClean =
            translatedEntries.length === batch.length &&
            !translatedEntries.some((e) => typeof e?.text === 'string' && e.text.startsWith('[⚠️]'));

        // [TOTAL-PURGE v3.36.0 — Mandat Owner] Lapisan MONKEY dimusnahkan:
        // gate mekanikal + insiden MECHANICAL_TRANSLATION_RETRY dipadam
        // sepenuhnya. Struktur kuantiti kekal dilindungi MISMATCH_RETRY
        // Pass 1/2/3; semantik Pro dilindungi Agent Inspector di bawah.
        // ── DUAL-AI GERBANG SEMANTIK (Mandat Pelaksanaan 2026-09-26) ──
        // Agent Inspector menyemak hasil MUKA-AKHIR (selepas semua pemulihan struktur
        // Pass 1/2/3 selesai) — mengesan MERGE/DROP/PHANTOM yang lolos daripada
        // parser kuantiti (tag 50/50 sahaja mengesahkan kuantiti, bukan makna).
        // Lokasi: selepas alignment muktamad, SEBELUM cache/stream commit.
        // Semua kegagalan Agent Inspector fail-open — pipeline tidak pernah tergugat.
        // Guard struktur: hasil muktamad mesti lengkap tanpa placeholder [⚠️]
        // (alignTranslatedEntries memadamkan slot hilang dengan placeholder —
        // bercacat dari segi struktur, bukan calon semakan semantik).

        if (
            this.trinityMode === 'pro' &&
            this.agentInspector &&
            !this.agentInspector.circuitOpen &&
            !this._agentInspectorSemanticRetries.has(batchIndex) &&
            agentInspectorStructurallyClean
        ) {
            try {
                // CONTEXT-AWARE AUDIT (MANDAT OPERASI MUTLAK 2026-09-27): konteks
                // Pre-Flight disuntik ke pemeriksa Agent Inspector — tidak lagi mengaudit buta.
                const verdict = await this.agentInspector.runSemanticInspection(batch, translatedEntries, {
                    batchIndex,
                    totalBatches,
                    preflightContext: this.preflightContext || null
                });
                // [AGENT-INSPECTOR-OBS P0/BS#2] Penyebut dijitok SELEPAS panggilan selesai —
                // inspection yang throw TIDAK mengembungkan nisbah corak & liputan
                // (failOpen masih dikira: panggilan selesai, cuma resolve via fail-open).
                this.translationStats.agentInspectorBatchesInspected++;
                // [AGENT-INSPECTOR-OBS P0] Deteksi transisi circuit-open pada FASA INSPECTION
                // (3 kegagalan berturut-turut sepanjang fail ini).
                if (verdict?.failOpen && this.agentInspector.circuitOpen) {
                    this._recordAgentInspectorCircuitOpen('inspection', batchIndex + 1);
                }
                if (verdict?.failOpen) {
                    this.translationStats.agentInspectorFailures++;
                } else if (verdict && verdict.valid === false && Array.isArray(verdict.crimes)) {
                    // [AGENT-INSPECTOR-OBS P3] Kira jenayah terkesan (semua termasuk selapas
                    // retry) + simpan batch-index untuk analisis retrospektif.
                    for (const crime of verdict.crimes) {
                        if (crime && crime.type) this._recordCrime(String(crime.type), batchIndex + 1);
                    }
                    // Rekod insiden telemetry + jalankan SATU full batch retry dengan
                    // amaran jenayah disuntik ringkas ke hujung prompt penterjemahan.
                    const crimeLines = verdict.crimes
                        .map((c) => `- ${c.type} at line(s) ${c.ids.join(',')}: ${c.note}`)
                        .join('\n');
                    this._logIncident({
                        type: 'AGENT_INSPECTOR_SEMANTIC_RETRY',
                        batch: batchIndex + 1,
                        recovery: 'full batch retry with crime warning',
                        outcome: 'in_progress'
                    });
                    this._agentInspectorSemanticRetries.add(batchIndex);
                    this.translationStats.agentInspectorRetries++;
                    log.warn(
                        () => `[AgentInspector] Semantic crime(s) detected in batch ${batchIndex + 1}:\n${crimeLines}`
                    );

                    const retryFindings = selectRetryFindings(verdict.crimes);
                    // [R#1-FIX] Pastikan setiap kemasukan UNTRANSLATED yang
                    // digabungkan oleh selectRetryFindings() terkira dalam
                    // crimesDetectedByType — verdict.crimes merekodkan sisi
                    // semantik; sisi mekanikal yang di-retype berkongsi ID dan
                    // jenis yang sama, jadi rekod sekali sahaja (tanpa
                    // double-count) untuk ID yang belum direkod.
                    const untranslatedRecordedIds = new Set(
                        verdict.crimes
                            .filter((c) => c.type === 'UNTRANSLATED')
                            .flatMap((c) => (Array.isArray(c.ids) ? c.ids.map(Number) : []))
                    );
                    for (const finding of retryFindings) {
                        if (finding?.type !== 'UNTRANSLATED') continue;
                        for (const id of finding.ids || []) {
                            if (!untranslatedRecordedIds.has(Number(id))) {
                                untranslatedRecordedIds.add(Number(id));
                                this._recordCrime('UNTRANSLATED', batchIndex + 1);
                            }
                        }
                    }
                    const affectedIds = new Set(retryFindings.flatMap((finding) => finding.ids || []));
                    const verifiedIndices = batch
                        .map((_, index) => index)
                        .filter((index) => !affectedIds.has(batch[index].id));
                    const retryPrompt = injectRetryDiagnostics(
                        prompt,
                        buildRetryDiagnosticBlock({
                            findings: retryFindings,
                            semantic: true,
                            verifiedEntries: verifiedIndices.map((index) => ({
                                id: batch[index].id,
                                text: translatedEntries[index].text
                            })),
                            targetLanguage
                        })
                    );

                    try {
                        await new Promise((resolve) => setTimeout(resolve, 500));
                        const retryText = await this._translateCall(
                            batchText,
                            targetLanguage,
                            retryPrompt,
                            false,
                            null
                        );
                        const retryEntries = this.parseResponseForWorkflow(retryText, batch.length, batch);
                        const { aligned: retryAligned, missingIndices: retryMissing } = this.alignTranslatedEntries(
                            retryEntries,
                            batch
                        );

                        // Ganti hasil HANYA jika retry lengkap dari segi struktur (50/50)
                        // DAN lulus semakan semantik kedua (satu-satunya re-verdict).
                        if (retryMissing.length === 0 && retryEntries.length === batch.length) {
                            const retrySorted = Object.values(retryAligned).sort((a, b) => a.index - b.index);
                            const reVerdict = await this.agentInspector.runSemanticInspection(batch, retrySorted, {
                                batchIndex,
                                totalBatches,
                                preflightContext: this.preflightContext || null
                            });
                            // [AGENT-INSPECTOR-OBS P0/BS#3] Transisi circuit-open pada RE-VERDICT —
                            // dahulu tak direkod; kini sama seperti verdict pertama
                            // (helper idempotent — guard agentInspectorCircuitOpened dalaman).
                            if (
                                reVerdict?.failOpen &&
                                this.agentInspector.circuitOpen &&
                                !this.translationStats.agentInspectorCircuitOpened
                            ) {
                                this._recordAgentInspectorCircuitOpen('inspection', batchIndex + 1);
                            }
                            // [AGENT-INSPECTOR-OBS P3/K3] Resolved-by-retry hanya bila re-verdict
                            // LULUS dan DISAHKAN (bukan failOpen — failOpen bermaksud
                            // TIDAK disemak; mengiranya sebagai resolved ialah telemetry
                            // yang tidak jujur). Pipeline behavior kekal tidak berubah.
                            // [TOTAL-PURGE v3.36.0] Penerimaan retry semantik kini
                            // berasaskan re-verdict Inspector sahaja (lapisan
                            // mekanikal dipadamkan).
                            if (reVerdict && !reVerdict.failOpen && reVerdict.valid !== false) {
                                // [F6 — semantic retry] Percubaan PERTAMA ialah
                                // percubaan yang DITOLAK. Diagnostik mentahnya
                                // dibawa ke entri diterima bagi slot yang sama,
                                // supaya ia tidak hilang bila hasil diganti.
                                // Slot yang DISAHKAN inspector kekal teks asal
                                // (bukan ditolak) dan membawa senarai kosong.
                                const verifiedSet = new Set(Array.isArray(verifiedIndices) ? verifiedIndices : []);
                                const rejectedByIndex = new Map(
                                    (translatedEntries || []).map((entry, i) => [i, entry])
                                );
                                retrySorted.forEach((entry, i) => {
                                    if (verifiedSet.has(i)) {
                                        entry.rejectedRawDiagnostics = [];
                                        return;
                                    }
                                    const rejected = rejectedByIndex.get(i);
                                    entry.rejectedRawDiagnostics = Array.isArray(rejected?.rawDiagnostics)
                                        ? rejected.rawDiagnostics
                                        : [];
                                });
                                translatedEntries = preserveVerifiedEntries(
                                    translatedEntries,
                                    retrySorted,
                                    verifiedIndices
                                );
                                this.translationStats.crimesResolvedByRetry += Array.isArray(verdict.crimes)
                                    ? verdict.crimes.length
                                    : 0;
                                this._closeIncident('AGENT_INSPECTOR_SEMANTIC_RETRY', batchIndex + 1, {
                                    outcome: 'recovered'
                                });
                                log.info(() => `[AgentInspector] Semantic retry succeeded for batch ${batchIndex + 1}`);
                            } else {
                                this._closeIncident('AGENT_INSPECTOR_SEMANTIC_RETRY', batchIndex + 1, {
                                    outcome: 'unsalvageable — best result kept'
                                });
                                log.warn(
                                    () =>
                                        `[AgentInspector] Semantic retry still failing for batch ${batchIndex + 1} — accepting best result`
                                );
                            }
                        } else {
                            this._closeIncident('AGENT_INSPECTOR_SEMANTIC_RETRY', batchIndex + 1, {
                                outcome: 'unsalvageable — structural mismatch on retry'
                            });
                            log.warn(
                                () =>
                                    `[AgentInspector] Semantic retry returned ${retryEntries.length}/${batch.length} entries — keeping original result`
                            );
                        }
                    } catch (retryErr) {
                        if (this.retryRotationEnabled && this.gemini?.apiKey) {
                            this._recordKeyError(this.gemini.apiKey);
                        }
                        // [BS#3 throw path]: kegagalan re-verdict boleh jadi transisi
                        // circuit ke-3 — rekodkan (helper idempotent).
                        if (this.agentInspector?.circuitOpen && !this.translationStats.agentInspectorCircuitOpened) {
                            this._recordAgentInspectorCircuitOpen('inspection', batchIndex + 1);
                        }
                        this._closeIncident('AGENT_INSPECTOR_SEMANTIC_RETRY', batchIndex + 1, {
                            outcome: 'retry failed — original kept'
                        });
                        log.warn(
                            () =>
                                `[AgentInspector] Semantic retry call failed for batch ${batchIndex + 1}: ${retryErr.message}`
                        );
                    }
                } else if (verdict && verdict.valid === true) {
                    this.translationStats.agentInspectorInspections++;
                }
            } catch (agentInspectorErr) {
                // Fail-open mutlak — jangan sekat pipeline walau apa pun berlaku.
                this.translationStats.agentInspectorFailures++;
                log.warn(
                    () =>
                        `[AgentInspector] Semantic gate error (fail-open): ${agentInspectorErr?.message || agentInspectorErr}`
                );
            }
        } else if (this.agentInspector && this.agentInspector.circuitOpen && agentInspectorStructurallyClean) {
            // [AGENT-INSPECTOR-OBS P0] Batch ini TIDAK dilindungi semakan semantik —
            // circuit breaker terbuka. Kira skip (tanpa log per-batch — elak
            // spam; ringkasan hujung fail membawa signal).
            this.translationStats.agentInspectorBatchesSkippedAfterOpen++;
        }

        // Cache individual entries.
        // [TOTAL-PURGE v3.36.0] Guard cache-skip C1 (lapisan mekanikal)
        // dipadamkan; hasil akhir enjin kini hasil terbaik yang diterima
        // (Pass 1/2/3 + Inspector) dan dicache sepenuhnya.
        if (CACHE_TRANSLATIONS) {
            for (let i = 0; i < batch.length && i < translatedEntries.length; i++) {
                this.cacheEntry(batch[i].text, targetLanguage, translatedEntries[i].text, prompt);
            }
        }

        // ISSUE #5 FIX: Reset key health on successful translation
        if (this.retryRotationEnabled && this.gemini?.apiKey) {
            this._resetKeyHealthOnSuccess(this.gemini.apiKey);
        }

        return translatedEntries;
    }

    /**
     * Translate a batch using a native (non-LLM) provider like DeepL or Google Translate.
     * Sends raw SRT directly — no numbered-list prompt, no response parsing overhead.
     */
    async translateBatchNative(batch, targetLanguage, batchIndex, totalBatches) {
        const srtContent = this.prepareBatchSrt(batch);

        log.debug(
            () =>
                `[TranslationEngine] Native batch ${batchIndex + 1}/${totalBatches}: ${batch.length} entries via ${this.providerName}`
        );

        let translatedText;
        try {
            translatedText = await this.gemini.translateSubtitle(srtContent, 'detected', targetLanguage, null);
        } catch (error) {
            if (this.fallbackProvider) {
                log.warn(
                    () =>
                        `[TranslationEngine] Native provider ${this.providerName} failed, trying fallback: ${error.message}`
                );
                try {
                    translatedText = await this.fallbackProvider.translateSubtitle(
                        srtContent,
                        'detected',
                        targetLanguage,
                        null
                    );
                    // Bug 3 fix: set secondary stats (previously missing from native provider fallback path)
                    this.translationStats.usedSecondaryProvider = true;
                    this.translationStats.secondaryProviderName = this.fallbackProviderName || 'secondary';
                    if (!this.translationStats.primaryFailureReason) {
                        this.translationStats.primaryFailureReason = error?.message || String(error);
                    }
                    log.info(
                        () =>
                            `[TranslationEngine] Native fallback provider ${this.fallbackProviderName || 'secondary'} succeeded after primary ${this.providerName} failed`
                    );
                } catch (fallbackError) {
                    // Stats: secondary provider also failed — mirror tryFallback tracking for native path
                    this.translationStats.usedSecondaryProvider = true;
                    this.translationStats.secondaryProviderName = this.fallbackProviderName || 'secondary';
                    if (!this.translationStats.primaryFailureReason) {
                        this.translationStats.primaryFailureReason = error?.message || String(error);
                    }
                    if (!this.translationStats.secondaryFailureReason) {
                        this.translationStats.secondaryFailureReason = fallbackError?.message || String(fallbackError);
                    }
                    const secondaryErrType = fallbackError?.translationErrorType;
                    if (secondaryErrType && !this.translationStats.secondaryErrorTypes.includes(secondaryErrType)) {
                        this.translationStats.secondaryErrorTypes.push(secondaryErrType);
                    } else if (
                        !secondaryErrType &&
                        !this.translationStats.secondaryErrorTypes.includes('SECONDARY_FAILED')
                    ) {
                        this.translationStats.secondaryErrorTypes.push('SECONDARY_FAILED');
                    }
                    const combined = new Error(
                        `Primary (${this.providerName}) failed: ${error.message}\nSecondary (${this.fallbackProviderName || 'fallback'}) failed: ${fallbackError.message}`
                    );
                    combined.translationErrorType = 'MULTI_PROVIDER';
                    throw combined;
                }
            } else {
                throw error;
            }
        }

        // Parse the provider's response back into entries
        // Native providers return either SRT or numbered-list format
        let translatedEntries;
        const trimmed = String(translatedText || '').trim();

        if (trimmed.includes('-->')) {
            // Provider returned SRT — parse it directly
            translatedEntries = this.parseBatchSrtResponse(trimmed, batch.length, batch);
        } else {
            // Provider returned numbered list — parse that
            translatedEntries = this.parseBatchResponse(trimmed, batch.length);
        }

        // Handle count mismatches (no retries for native providers — they're deterministic)
        // Use alignTranslatedEntries for consistent entry structure with LLM providers,
        // but skip retry logic since native providers are deterministic.
        if (translatedEntries.length !== batch.length) {
            log.warn(
                () =>
                    `[TranslationEngine] Native batch entry mismatch: expected ${batch.length}, got ${translatedEntries.length}`
            );
            const { aligned } = this.alignTranslatedEntries(translatedEntries, batch);
            translatedEntries = Object.values(aligned).sort((a, b) => a.index - b.index);
        }

        // Fix #6: Ensure timecodes from original batch are always applied for native providers
        for (let i = 0; i < translatedEntries.length && i < batch.length; i++) {
            if (!translatedEntries[i].timecode && batch[i]) {
                translatedEntries[i].timecode = batch[i].timecode;
            }
        }

        return translatedEntries;
    }

    /**
     * Prepare batch text that includes timestamps (SRT format)
     * This is used when we trust the AI to preserve/repair timecodes.
     */
    prepareBatchSrt(batch) {
        const srtEntries = batch.map((entry) => ({
            id: entry.id,
            timecode: entry.timecode,
            text: entry.text
        }));
        return toSRT(srtEntries).trim();
    }

    /**
     * Format the SubFaber shared context block (Fasa 0 + Fasa 1 sliding buffer)
     * for injection between ## Task and <translation_principles> — the exact
     * slot of {shared_prompt} in the original VideoLingo architecture.
     *
     * SHARED PROMPT ARCHITECTURE (Mandat 2026-09-26, Lingo 1:1 parity):
     * Semua data rujukan READ-ONLY (<previous_content>, <subsequent_content>,
     * Content Summary, Points to Note, previousMemory) hidup di sini — BUKAN
     * dalam <input>. Blok input hanya entri sari kata aktif.
     *
     * GOLDEN STANDARD GS3: Points to Note guna DYNAMIC TERM-MATCHING per-chunk
     * (ground truth VideoLingo search_things_to_note_in_prompt) — skop imbasan
     * ialah previousContent + batchText (entri aktif) + subsequentContent.
     *
     * @param {Object} context - SubFaber context from prepareContextForBatch()
     * @param {string} batchText - Active-entries-only batch text
     * @returns {string} Shared context block ('' when context is empty)
     */
    _formatSharedContext(context, batchText) {
        if (
            !context ||
            !(context.previousContent || context.subsequentContent || context.preflight || context.previousMemory)
        ) {
            return '';
        }

        // Escape raw symbols to prevent XML tag structure breakage.
        // MANDATORY ORDER: & first, then < and > — reverse order double-escapes.
        // Char-code construction avoids entity literals in source that tooling
        // may normalize (precedent: subfaber-context-regression.test.js).
        const AMP = String.fromCharCode(38);
        const LT = String.fromCharCode(60);
        const GT = String.fromCharCode(62);
        const escapeXml = (str) => {
            return String(str || '')
                .replace(new RegExp(AMP, 'g'), `${AMP}amp;`)
                .replace(new RegExp(LT, 'g'), `${AMP}lt;`)
                .replace(new RegExp(GT, 'g'), `${AMP}gt;`);
        };

        // Recover active-entry texts from batchText for dynamic term-matching
        // (GS3). XML entities are unescaped (lt/gt first, amp LAST) so matching
        // sees the original source text, exactly as the escaped round-trip
        // convention used by the response parser.
        const batchEntries = [];
        const activeTag = new RegExp('<s id="(\\d+)">([\\s\\S]*?)<\\/s>', 'g');
        let activeMatch;
        while ((activeMatch = activeTag.exec(String(batchText || ''))) !== null) {
            batchEntries.push({
                id: activeMatch[1],
                text: activeMatch[2]
                    .split(`${AMP}lt;`)
                    .join(LT)
                    .split(`${AMP}gt;`)
                    .join(GT)
                    .split(`${AMP}amp;`)
                    .join(AMP)
            });
        }

        const hasPrev = Array.isArray(context.previousContent) && context.previousContent.length > 0;
        const hasNext = Array.isArray(context.subsequentContent) && context.subsequentContent.length > 0;
        const preflightBlock = context.preflight
            ? this._formatPreflightForChunk(
                  context.preflight,
                  context.previousContent,
                  batchEntries,
                  context.subsequentContent,
                  this.currentTargetLanguage
              )
            : '';

        let block = '';

        // ── SUBFABER CONTEXT BLOCK (Fasa 1: Sliding Buffer — ENJIN TUNGGAL) ──
        // [SLIDING-V2 2026-11-14 — Mandat Owner D2/D6] Tetingkap previous kini
        // SATU blok <previous_translated> pasangan src+dst: terjemahan disahkan
        // batch lepas dipasangkan dengan sumber asal supaya kata ganti nama dan
        // panggilan (aku/kau, Abang/Kapten) kekal konsisten; blok
        // <previous_content> sumber-sahaja DIBUBARKAN (buang duplikasi senyap
        // 20 baris yang dihantar dua kali). <subsequent_content> DINAMAKAN
        // <future_source> (10 baris sumber, arah perbualan).
        // [KNP-VERBATIM 2026-11-14 — Mandat Owner D1] Blok preflight membawa
        // JSON 4-tiang VERBATIM dalam <preflight_knp> + HIERARCHY OF TRUTH.
        if (hasPrev || hasNext || preflightBlock) {
            block += '[CONTEXT INFORMATION - READ ONLY. DO NOT TRANSLATE THIS SECTION]\n';

            if (hasPrev) {
                block +=
                    '<previous_translated note="Final translations from the previous batch. Keep pronouns, addresses, and register consistent with these lines.">\n';
                const memoryById = new Map(
                    (Array.isArray(context.previousMemory) ? context.previousMemory : [])
                        .filter((entry) => entry && entry.translation)
                        .map((entry) => [entry.id, entry])
                );
                context.previousContent.forEach((entry) => {
                    const cleanText = escapeXml(
                        String(entry.text || '')
                            .trim()
                            .replace(/\n+/g, ' [br] ')
                    );
                    const memory = memoryById.get(entry.id);
                    if (memory) {
                        const cleanSrc = escapeXml(
                            String(memory.source || entry.text || '')
                                .trim()
                                .replace(/\n+/g, ' [br] ')
                        );
                        const cleanDst = escapeXml(
                            String(memory.translation || '')
                                .trim()
                                .replace(/\n+/g, ' [br] ')
                        );
                        block += `<m id="${entry.id}"><src>${cleanSrc}</src><dst>${cleanDst}</dst></m>\n`;
                    } else {
                        // Baris tanpa terjemahan disahkan (batch 1 / belum
                        // selesai) — kekal src-sahaja supaya window 20 tidak
                        // gugur; model hanya lihat sumber untuk baris ini.
                        block += `<m id="${entry.id}"><src>${cleanText}</src></m>\n`;
                    }
                });
                block += '</previous_translated>\n\n';
            }

            if (hasNext) {
                block +=
                    '<future_source note="Upcoming source text. Use this to understand where the conversation is heading; do not translate these lines.">\n';
                context.subsequentContent.forEach((entry) => {
                    const cleanText = escapeXml(
                        String(entry.text || '')
                            .trim()
                            .replace(/\n+/g, ' [br] ')
                    );
                    block += `<s id="${entry.id}">${cleanText}</s>\n`;
                });
                block += '</future_source>\n\n';
            }

            if (preflightBlock) {
                block += `${preflightBlock}\n\n`;
            }
        }

        return block.trim();
    }

    /**
     * Prepare batch text using XML tags for robust entry identification
     * [UPGRADED]: Escapes XML-sensitive symbols (&, <, >) in <s> text
     *
     * SHARED PROMPT ARCHITECTURE (Mandat 2026-09-26, Lingo 1:1 parity):
     * batchText kini HANYA entri aktif <s id="N"> — penanda
     * '=== ENTRIES TO TRANSLATE ===' dibuang sepenuhnya. Blok konteks SubFaber
     * dipindahkan ke _formatSharedContext() dan disuntik oleh
     * createXmlBatchPrompt() antara ## Task dan <translation_principles>.
     * <input> kekal suci. Parameter context dikekalkan untuk kestabilan API
     * tetapi diabaikan.
     */
    prepareBatchXml(batch, context = null) {
        // Escape raw symbols to prevent XML tag structure breakage.
        // Applies to ALL content in <s> tags.
        // MANDATORY ORDER: & first, then < and > — reverse order double-escapes.
        const escapeXml = (str) => {
            return String(str || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        };

        const xmlEntries = batch
            .map((entry) => {
                // GLOBAL ID: preserve original IDs instead of renumbering 1,2,3
                const num = entry.id;
                const cleanText = escapeXml(entry.text.trim().replace(/\n+/g, ' [br] '));
                return `<s id="${num}">${cleanText}</s>`;
            })
            .join('\n');

        return xmlEntries;
    }

    /**
     * Create translation prompt for XML-tagged batches (Enterprise Industry Standard)
     * Features Universal Structural Demonstration & Strict Tag-Question Isolation
     */
    createXmlBatchPrompt(
        batchText,
        targetLanguage,
        customPrompt,
        expectedCount,
        context = null,
        batchIndex = 0,
        totalBatches = 1,
        trinityChannelOverride = null
    ) {
        const targetLabel = normalizeTargetLanguageForPrompt(targetLanguage);
        const sourceLabel = this.sourceLanguage;
        // [UNIVERSAL-FIX] Target-conditional few-shot: pack mengikut bahasa
        // sasaran (Malay → contoh few-shot BM dari pack; bukan-Malay → contoh
        // neutral). SIFAR teks khusus-bahasa di-hardcode di sini.
        // [SINGLE-TEMPLATE 2026-11-14] few-shot kini disuntik TANPA SYARAT —
        // kedua-dua mod (Pro + Basic) menerima contoh pack; specificRules
        // dipensiunkan (Owner D3).
        const fewShotPack = getLanguagePack(targetLanguage);
        // [PROMPT-SANDBOX v3.38.0] few-shot EFEKTIF: sasaran Malay + sandbox
        // aktif → contoh eksperimen Owner; selain itu → pack asal (sifar
        // mutasi objek pack; bahasa sasaran lain 100% tak tersentuh).
        const effectiveFewShot =
            this._promptSandbox.active && isMalayTarget(targetLanguage)
                ? this._promptSandbox.malayFewShot
                : fewShotPack.fewShot;
        // [TARGET-LANGUAGE-RULES 2026-11-21 — Mandat Owner] Rules EFEKTIF:
        // sasaran Malay + sandbox aktif → rules eksperimen; selain itu →
        // rules pack (Malay = rules BM; generic = string kosong → token
        // ${targetLanguageRules} digugurkan bersih pada prompt generik).
        const effectiveRules =
            this._promptSandbox.active && isMalayTarget(targetLanguage)
                ? this._promptSandbox.malayTargetLanguageRules
                : fewShotPack.targetLanguageRules;

        // SHARED PROMPT ARCHITECTURE (Mandat 2026-09-26, Lingo 1:1 parity):
        // batchText kini entri aktif SAHAJA (tiada blok konteks) — startId
        // diekstrak TERUS daripada tag pertama tanpa pemisahan seksyen.
        // idList legacy dibuang (dead code audit 2026-09-26).
        const idMatches = [...String(batchText || '').matchAll(/<s id="([^"]+)">/g)].map((m) => m[1]);
        const startId = idMatches.length > 0 ? idMatches[0] : 'START';

        // Blok {shared_prompt} VideoLingo: semua data rujukan READ-ONLY
        // (previous/subsequent content, Content Summary, Points to Note,
        // previousMemory) disuntik DI ANTARA ## Task dan <translation_principles>
        // — bukan lagi di dalam <input>.
        const sharedContextBlock = this._formatSharedContext(context, batchText);

        // ── PROMPT V2 "CRIME-PROOF" (Mandat Pembedahan B 2026-09-27) ──
        // [HARMONY-FIX] Harmonisasi 2026-09-29: structural_rules memetakan 1:1
        // kepada jenayah Agent Inspector (ANTI-MERGE→MERGE, ANTI-SHIFT→SHIFT,
        // ANTI-PHANTOM→PHANTOM, ANTI-DROP→DROP).
        // [SOCIOLINGUISTIC v2 2026-09-29] structural_rules kini 8 peraturan
        // (+ SLOT-BOUNDARY TIEBREAKER; ESCAPE HATCH dipersempit untuk memetakan
        // ke jenayah UNTRANSLATED; PRESERVE markup dengan [br] reposition adaptif).
        // Taksonomi Agent Inspector kini 6 jenayah (+ UNTRANSLATED + REGISTER). Blok
        // <translation_craft> (equivalent-effect + compression + anti-calque)
        // diselaraskan dengan klausa "compression/idiom sah" dalam arahan Agent Inspector
        // supaya tiada retry palsu. SEMUA teks universal (${targetLabel}) — sifar
        // hardcode khusus-bahasa (kontrak 400+ bahasa).
        // Rule 4 (ANTI-DROP) sengaja mengelak perkataan "truncated" (false
        // positive pada subtitle pendek yang memang satu perkataan) dan TIADA
        // contoh khusus-bahasa dalam teks peraturan (kontrak universal 433
        // bahasa — hanya kod format & simbol universal sahaja).
        // Tampalan mandat terdahulu kekal: sourceLabel dalam Task; "spoken" →
        // "conversational". Anchor '<s id="${startId}">' kekal di penutup supaya
        // Smart Preamble Scrubber (v1.6.1) dalam parseXmlBatchResponse terus
        // berfungsi tanpa off-by-one.
        // ── PROMPT V4 "SLIM & SHARP" (Prompt-Slim Mandate 2026-09-30) ──
        // Sasaran owner: system statik ~450 BPE tok (dari ~1,266). Prinsip:
        // arahan KENA tepat terus ke batang hidung — tiada puitis, tiada
        // redundancy. Dua mandat kekal:
        //   1. ID PARITI SUCI (slot 1:1, id sama, susunan sama)
        //   2. Ayat HIDUP macam penutur jati (bukan kaku/calque)
        // Label jenayah ANTI-* dikekal dalam rules supaya pemetaan 1:1 dengan
        // taksonomi 6-jenayah Agent Inspector (MERGE/SHIFT/PHANTOM/DROP/UNTRANSLATED/
        // REGISTER) tidak putus. Few-shot dari pack (2 contoh parity-critical).
        // Kontrak `<answer>` + anchor kekal di USER part (Smart Preamble
        // Scrubber + prefill Gemini bergantung padanya).
        // [TRINITY FASA 1 — Mandat Owner 2026-10-19] Bahagian STATIK prompt
        // Agent Translation dipindahkan VERBATIM ke Single Source of Truth
        // baharu src/services/prompts/trinity/translation/core.js
        // (TRANSLATION_SYSTEM_TEMPLATE). Interpolasi label kekal di sini.
        // [SINGLE-TEMPLATE 2026-11-14 — Mandat Owner] SATU templat, dua mod:
        // few-shot pack disuntik TANPA SYARAT (Pro + Basic); suntikan
        // specificRules dipensiunkan (Owner D3 — placeholder tidak wujud lagi
        // dalam templat).
        // Nota: core menggunakan label TERISIH (fallback 'the source language'
        // / 'the target language' / 'target-language' dilaksanakan di sini
        // supaya templat kanonik kekal neutral).
        // [PROMPT-SANDBOX v3.39.2 — Mandat Owner] SATU format placeholder
        // rasmi sahaja: ${...} (selari 100% dengan core.js; bentuk {{...}}
        // dibersihkan daripada kontrak). Interpolasi callback () => value
        // kekal melindungi token substitution ($&, $`, $') dalam teks
        // suntingan GitHub. SATU imbasan regex per token: kandungan tersuntik
        // TIDAK diimbas semula — kontrak penghantaran verbatim eksperimen
        // Owner. few-shot disuntik TERAKHIR — pariti tunggal dengan laluan
        // official.
        const applyPlaceholder = (text, token, value) =>
            text.replace(new RegExp(`\\$\\{${token}\\}`, 'g'), () => value);
        // [LINE-COLLAPSE 2026-11-21 — Mandat Owner "up game"] Interpolasi
        // ADAPTIF: token yang digugurkan (nilai '') dan bersendirian dalam
        // satu baris meninggalkan baris kosong — dan jika baris itu duduk
        // di bawah header markdown (cth. '### TARGET-LANGUAGE RULES' +
        // '${targetLanguageRules}' + '### STYLE'), header itu menjadi yatim.
        // Algoritma fixpoint:
        //   1. Tanda setiap penggantian-kosong dengan sentinel \u0000.
        //   2. Buang baris yang jadi whitespace-TULEN + sentinel sahaja.
        //   3. Buang header markdown (#...) yang seksyen berikutnya juga
        //      header (atau EOF) — iaitu header yang kehilangan isi.
        //   4. Ulang sehingga stabil ( maks 4 laluan).
        // Invarian: templat official (tiada token kosong) tidak tersentuh —
        // wayar rasmi kekal byte-identik; baris kosong DISIENGAJAKAN di
        // bahagian tanpa sentinel kekal; token bernilai disuntik verbatim
        // dan tiada pemadaman berlaku (tiada sentinel dihasilkan).
        const EMPTY_MARK = '\u0000';
        const markedSystemPart = [
            ['sourceLabel', sourceLabel || 'the source language'],
            ['targetLabel', targetLabel || 'the target language'],
            ['targetLabelShort', targetLabel || 'target-language'],
            ['fewShot', effectiveFewShot],
            ['targetLanguageRules', effectiveRules]
        ].reduce(
            (text, [token, value]) =>
                value === ''
                    ? text.replace(new RegExp(`\\$\\{${token}\\}`, 'g'), () => EMPTY_MARK)
                    : applyPlaceholder(text, token, value),
            this.translationTemplate
        );
        const collapseEmptySections = (text) => {
            if (!text.includes(EMPTY_MARK)) return text;
            let collapsed = text;
            let droppedTitles = [];
            for (let pass = 0; pass < 4; pass += 1) {
                const before = collapsed;
                // (2) Baris whitespace-tulen yang mengandungi JEJAK
                // penggantian kosong → buang seluruh baris (+CRLF-nya).
                collapsed = collapsed
                    .split(/(?<=\n)/)
                    .filter((line) => !(line.includes(EMPTY_MARK) && line.replace(/[ \t\u0000\r\n]/g, '') === ''))
                    .join('');
                // (3) Header markdown yatim: header yang disusuli TERUS oleh
                // header lain (atau hujung teks) → buang baris header itu.
                // Hanya dilepaskan bila pemadaman (2) baru berlaku — baris
                // kosong pemisah disengajakan Owner tidak pernah menyebabkan
                // pemadanan palsu kerana ia bukan header.
                const lines = collapsed.split(/(?<=\n)/);
                for (let i = lines.length - 1; i >= 0; i -= 1) {
                    const isHeader = /^#{1,6}[ \t]*\r?\n?$/.test(lines[i].replace(EMPTY_MARK, ''));
                    const headerWithTitle = /^#{1,6}[ \t]+\S[^\r\n]*\r?\n?$/.test(lines[i]);
                    if (!(isHeader || headerWithTitle)) continue;
                    const rest = lines.slice(i + 1).join('');
                    const trimmedRest = rest.replace(/^(?:[ \t]*\r?\n)+/, '');
                    if (
                        trimmedRest === '' ||
                        /^#{1,6}[ \t]/.test(trimmedRest) ||
                        /^#{1,6}[ \t]*\r?\n/.test(trimmedRest)
                    ) {
                        // [v3.40.3] Rekod tajuk header yang gugur supaya
                        // rujukan senarai bernombor padannya boleh dibuang +
                        // dinomborkan semula di langkah (4).
                        const title = lines[i].match(/^#{1,6}[ \t]+(.+?)[ \t]*\r?\n?$/);
                        if (title) droppedTitles.push(title[1].trim());
                        lines.splice(i, 1);
                    }
                }
                collapsed = lines.join('');
                if (collapsed === before) break;
            }
            // (4) [v3.40.3 — Mandat Owner "level up"] Rujukan senarai
            // bernombor kepada seksyen yang gugur dibuang + item berikutnya
            // DINOMBORKAN SEMULA ("1. A  2. B  3. X  4. C" dengan X gugur →
            // "1. A  2. B  3. C"). Padanan: "N. <tajuk>" (tajuk = salah satu
            // droppedTitles, case-insensitive) sebagai item dalam baris
            // senarai sama.
            if (droppedTitles.length > 0) {
                const dropped = droppedTitles.map((t) => t.toLowerCase());
                const splitItems = (line) => {
                    // "1. A  2. B" → [{marker:'1. ', label:'A  '}, ...];
                    // pemisah antara item tinggal bersama label (whitespace
                    // pemisah di hujung label dipelihara).
                    const parts = line.split(/(\d+[.)][ \t]+)/);
                    const items = [];
                    for (let i = 1; i + 1 < parts.length; i += 2) {
                        items.push({ marker: parts[i], label: parts[i + 1] });
                    }
                    return items;
                };
                collapsed = collapsed
                    .split(/(?<=\n)/)
                    .map((line) => {
                        if (!/\d+[.)][ \t]+\S/.test(line)) return line;
                        const items = splitItems(line);
                        if (items.length === 0) return line;
                        const kept = items.filter((item) => !dropped.includes(item.label.trim().toLowerCase()));
                        if (kept.length === items.length) return line;
                        const head = line.slice(0, line.indexOf(items[0].marker));
                        const rebuilt = kept
                            .map((item, i) => `${i + 1}${item.marker.replace(/^\d+/, '')}${item.label}`)
                            .join('');
                        return head + rebuilt;
                    })
                    .join('');
            }
            // (5) [v3.40.3] Ratakan baris kosong bertindih hasil pemadaman
            // kepada SATU baris kosong (pemisah asli templat disengajakan
            // tidak terjejas — ia sudah satu-satu).
            collapsed = collapsed.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');
            // Sentinel baki (kemunculan inline kosong) digugurkan bersih.
            return collapsed.split(EMPTY_MARK).join('');
        };
        const systemPart = collapseEmptySections(markedSystemPart);

        // [TRINITY FASA 3 — Mandat Owner 2026-10-19] Pembungkusan channel-native:
        // payload berstruktur (systemText + dataText + queryText + startId)
        // dihantar kepada builder statik this._trinityPromptBuilder. Wrapper
        // menguatkuasakan kontrak pintu (gemini: anchor continuation di hujung
        // user; openai: arahan eksplisit; anthropic: data-first + sifar
        // prefill). Hasil diserial-balik ke wire-format sentinel
        // system+BOUNDARY+user supaya SEMUA provider transport, cache key, dan
        // Smart Preamble Scrubber terus berfungsi tanpa perubahan.
        // [P0 F2 FIX 2026-11-10] trinityChannelOverride membolehkan laluan
        // fallback membungkus semula prompt mengikut pintu provider fallback,
        // bukan pintu primer. Null = kekalkan tingkah laku primer.
        const trinityPromptBuilder = trinityChannelOverride
            ? resolveTrinityPrompt('translation', trinityChannelOverride)
            : this._trinityPromptBuilder;
        // [PER-DOOR v3.48.0] Pintu SEBENAR yang membina prompt ini: rewrap
        // fallback mesti menggunakan templat pintu fallback, bukan pintu primer.
        const effectiveDoor = trinityChannelOverride || this.trinityChannel;
        // [SINGLE-TEMPLATE 2026-11-14 — Owner D5] idManifest dilanjutkan ke
        // KEDUA-DUA mod: anti-drop perlindungan entri terakhir (R&D run 13/15)
        // tidak mengenal mod. Kekal sebelum <input> dalam data aktif user lane.
        const idManifest = `Required output ids in exact order (translate every listed id, including the last one):\n${idMatches.join(',')}\n\n`;
        const inputBlock = `<input>\n${batchText}\n</input>`;
        // Slot membawa pemisahnya sendiri bila berisi: ${sharedContext} kosong
        // tidak meninggalkan baris kosong, dan templat panduan UI
        // (${sharedContext}${idManifest}${inputBlock}) setara byte-identik
        // dengan laluan lalai dalam KEDUA-DUA kes (U9).
        const sharedContextSlot = sharedContextBlock
            ? `${sharedContextBlock}\n(Reference only — do not translate or output content from this block as a target entry.)\n\n`
            : '';
        // [USER-TEMPLATE v3.46.0] Slot-template bahagian USER (Fasa 1).
        // Data subtitle TIDAK melalui templat: ia masuk sebagai NILAI
        // ${inputBlock} melalui applyPlaceholder (callback replacer) dan
        // kandungan tersuntik tidak diimbas semula — ${...} dalam subtitle
        // kekal literal. null = struktur semasa, byte-identik.
        // [PER-MODE v3.56.0] Mod enjin menentukan templat: Basic tanpa blok KNP,
        // Pro dengan blok KNP, jadi kedua-dua mod boleh bereksperimen berasingan.
        const userTemplate = this._promptSandbox?.userTemplateFor
            ? this._promptSandbox.userTemplateFor(effectiveDoor, this.trinityMode)
            : null;
        const batchHeaderText = `BATCH ${batchIndex + 1}/${totalBatches}`;
        // Marker dalaman: pembungkus pintu menggantikannya dengan arahan
        // anchor KANONIKnya di tempat slot (SSUT teks anchor kekal di pintu).
        const ANCHOR_SLOT_MARKER = '\u0000SUBFABER_ANCHOR_SLOT\u0000';
        let dataPart;
        let anchorMarker = null;
        let headerInTemplate = false;
        if (userTemplate) {
            headerInTemplate = userTemplate.includes('${batchHeader}');
            if (userTemplate.includes('${anchorDirective}')) anchorMarker = ANCHOR_SLOT_MARKER;
            // SATU laluan: imbas TEMPLAT sahaja, nilai disuntik sebagai hasil
            // callback dan tidak pernah diimbas semula (reduce berurutan akan
            // membenarkan ${...} dalam subtitle diinterpretasi oleh token
            // seterusnya — U6 merah sebelum pembetulan ini).
            const slots = {
                batchHeader: batchHeaderText,
                sharedContext: sharedContextSlot,
                idManifest,
                inputBlock,
                anchorDirective: ANCHOR_SLOT_MARKER,
                // [E2 v3.48.0] Envelope pintik dimiliki pembalut; slot kosong
                // pada pintu tanpa envelope (nilai '' menggugurkan slot).
                subtitleInputOpen: effectiveDoor === 'anthropic' ? SUBTITLE_INPUT_OPEN : '',
                subtitleInputClose: effectiveDoor === 'anthropic' ? SUBTITLE_INPUT_CLOSE : ''
            };
            dataPart = userTemplate.replace(/\$\{([^}]*)\}/g, (match, name) =>
                Object.prototype.hasOwnProperty.call(slots, name) ? slots[name] : match
            );
        } else {
            // Laluan lalai: susunan asal, byte-identik (U1).
            dataPart = `${sharedContextSlot}${idManifest}${inputBlock}`;
        }
        // [E2 v3.48.0] Bila templat menyebut slot envelope, pembalut tidak
        // menambah envelope kedua (Owner mengawalnya melalui slot).
        const envelopeInTemplate =
            !!userTemplate &&
            (userTemplate.includes('${subtitleInputOpen}') || userTemplate.includes('${subtitleInputClose}'));
        const wrapped = trinityPromptBuilder({
            systemText: systemPart,
            dataText: dataPart,
            queryText: '',
            startId,
            ...(anchorMarker ? { anchorMarker } : {}),
            ...(envelopeInTemplate ? { envelopeInTemplate: true } : {})
        });
        // Batch header memimpin bahagian USER (dinamik) kecuali template user
        // meletakkannya sendiri melalui slot ${batchHeader}.
        const userWithHeader = headerInTemplate
            ? wrapped.userPrompt
            : this.addBatchHeader(wrapped.userPrompt, batchIndex, totalBatches);
        return `${wrapped.systemPrompt}\n\n${SUBFABER_PROMPT_BOUNDARY}\n\n${userWithHeader}`;
    }

    /**
     * Parse XML-tagged translation response
     * Matches <s id="N">text</s> patterns and recovers entries by ID.
     * [UPGRADED]: Single-pass Regex for blazing speed, handles both normal and self-closing tags.
     * [GLOBAL ID FIX]: Maps global IDs back to local batch indices and filters AI hallucinations.
     */
    parseXmlBatchResponse(translatedText, expectedCount, batch = []) {
        let cleaned = String(translatedText || '').trim();

        // v1.6.1 SMART PREAMBLE SCRUBBER (Pilihan A, postmortem
        // plans/id-pariti-v2-postmortem-off-by-one.md). Rule 7 orders the model
        // to continue "directly from the prompt boundary by generating the inner
        // content of slot ${startId} at your very first output character" — so a
        // 100%-compliant response legitimately OPENS with the first slot's inner
        // text and closing tag, with NO opening <s tag (the prompt already
        // displayed it). The naive v1.6.0 scrubber mistook that for chatter and
        // destroyed the first entry on every batch (off-by-one, 4/4).
        //
        // Classify the pre-<s segment before touching it:
        //   A) Ends with </s>          → UNTAGGED FIRST SLOT (compliant output)
        //                                → RECOVER: re-attach the anchor tag.
        //   B) No </s>, short          → genuine chatter ("Here is the
        //                                translation:") → DISCARD.
        //   C) No </s>, long (>200)    → structural anomaly → LEAVE UNTOUCHED and
        //                                let the anchor restoration / regex
        //                                pipeline decide (never blind-slice).
        const firstId = batch && batch.length > 0 ? batch[0].id : 1;
        const firstTagIdx = cleaned.indexOf('<s');
        if (firstTagIdx > 0) {
            const preamble = cleaned.slice(0, firstTagIdx).trim();
            const closeTagCount = (preamble.match(/<\/s>/gi) || []).length;
            if (preamble && closeTagCount === 1) {
                // Case A: untagged first slot — Rule 7 compliant continuation.
                this.translationStats.untaggedFirstSlotCount = (this.translationStats.untaggedFirstSlotCount || 0) + 1;
                log.info(
                    () =>
                        `[TranslationEngine] Smart-recovery: slot ${firstId} rebuilt from untagged preamble (${preamble.length} chars, ends with </s>)`
                );
                cleaned = `<s id="${firstId}">` + cleaned;
            } else if (preamble && preamble.length <= 200) {
                if (preamble.trim().toLowerCase() === '<answer>') {
                    // BENIGN PREFIX (Mandat 2026-09-25): kontrak prompt SubFaber menyuruh
                    // model "wrap output in a single <answer> block" — model yang patuh
                    // memancarkan semula tag pembuka walaupun prefill anchor sudah
                    // memaparkannya. Tingkah laku 100% dijangka, bukan halusinasi.
                    // SILENT STRIP: buang awalan tanpa sebarang pembalakan — tiada nilai
                    // diagnostik, hanya kebisingan terminal (satu kejadian per batch).
                    // Pemantauan anomali dikekalkan melalui log.warn untuk chatter lain.
                } else {
                    // Case B: genuine conversational chatter — discard (pro pattern from
                    // Subtitle Edit's ChatGptTranslate.RemovePreamble).
                    log.warn(
                        () =>
                            `[TranslationEngine] Preamble chatter scrubbed before first <s tag (${preamble.length} chars): "${preamble.replace(/\s+/g, ' ').slice(0, 120)}"`
                    );
                }
                cleaned = cleaned.slice(firstTagIdx);
            }
            // Case C: preamble >200 chars without </s> — no slice, no restore.
            // Fall through to anchor restoration below (starts-with check decides).
        }

        // Anchor restoration (unchanged — original backup mechanism)
        // Re-attaches the pre-filled opening tag when the model emits pure inner
        // text with no <s tag at all.
        if (!cleaned.startsWith('<s')) {
            cleaned = `<s id="${firstId}">` + cleaned;
        }

        // Remove markdown code blocks (hex \x60 avoids markdown UI breakage)
        const mdRegex = new RegExp('\\x60\\x60\\x60[a-z]*(?:\\r?\\n)?', 'gi');
        cleaned = cleaned.replace(mdRegex, '');
        cleaned = cleaned.replace(new RegExp('\\x60\\x60\\x60', 'g'), '');

        // Removed legacy lastClosingTag/slice truncation
        // (That legacy path dropped the truncated final line from memory)

        // Fix #15 (v1.4.38+): Remove any content between </s> and <s tags before parsing.
        cleaned = cleaned.replace(/<\/s>\s*(?:(?!<s[\s>])[\s\S])*?(?=<s[\s>])/gi, '</s>\n');

        // Global ID to local index map
        // Map global subtitle IDs to local batch indices (0..99)
        const validIds = new Map();
        if (batch && batch.length > 0) {
            batch.forEach((entry, idx) => {
                validIds.set(entry.id, idx);
            });
        }

        // Use Map directly to auto-deduplicate without a second loop
        const entriesMap = new Map();

        // 🚀 THE GOD-TIER REGEX (One Pass to Rule Them All)
        // Capture normal and self-closing tags in a single pass.
        const superXmlPattern = /<s\s+[^>]*id\s*=\s*["']?(\d+)["']?[^>]*?(?:\/>|>([\s\S]*?)(?:<\/s>|(?=<s\b)|$))/gi;
        let match;

        while ((match = superXmlPattern.exec(cleaned)) !== null) {
            const id = parseInt(match[1], 10);

            // Fix #14: Accept entries with empty text (legitimate for "♪", sound effects, etc.)
            if (id > 0) {
                let localIndex = id - 1; // Fallback when map is empty

                if (validIds.size > 0) {
                    if (validIds.has(id)) {
                        localIndex = validIds.get(id); // Resolve actual position from map
                    } else {
                        // Drop hallucinated IDs
                        continue;
                    }
                }

                // match[2] exists for normal tags; undefined means self-closing (empty text).
                let text = match[2] !== undefined ? match[2].trim() : '';

                // Unescape XML entities escaped in prepareBatchXml()
                // MANDATORY ORDER: &lt; then &gt;, &amp; LAST — avoid double-unescape.
                text = text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

                // Keep first occurrence only (Map deduplicates)
                if (!entriesMap.has(localIndex)) {
                    entriesMap.set(localIndex, {
                        index: localIndex,
                        text: text
                    });
                }
            }
        }

        // Convert Map to array and sort by index
        return Array.from(entriesMap.values()).sort((a, b) => a.index - b.index);
    }

    /**
     * Prepare batch content for the XML Tags workflow.
     */
    prepareBatchContent(batch, context) {
        return this.prepareBatchXml(batch, context);
    }

    /**
     * Create a translation prompt for the XML Tags workflow.
     */
    createPromptForWorkflow(batchText, targetLanguage, customPrompt, expectedCount, context, batchIndex, totalBatches) {
        return this.createXmlBatchPrompt(
            batchText,
            targetLanguage,
            customPrompt,
            expectedCount,
            context,
            batchIndex,
            totalBatches
        );
    }

    /**
     * Parse a response for the XML Tags workflow.
     */
    parseResponseForWorkflow(translatedText, expectedCount, batch) {
        return this.parseXmlBatchResponse(translatedText, expectedCount, batch);
    }

    /**
     * Align translated entries to original batch by index, identifying missing entries
     * Used by two-pass mismatch recovery
     * [UPGRADED]: Smart Context Awareness - ignores empty/symbol-only lines for retries
     */
    alignTranslatedEntries(translatedEntries, originalBatch) {
        const aligned = {};
        const translatedMap = new Map();

        for (const entry of translatedEntries) {
            if (typeof entry.index === 'number' && !translatedMap.has(entry.index)) {
                translatedMap.set(entry.index, entry);
            }
        }

        const missingIndices = [];

        // Sentence classifier: should this line be translated?
        const isUntranslatable = (text) => {
            if (!text) return true;
            const t = text.trim();
            if (!t) return true;

            // Tier 1: punctuation, symbols, numbers, or whitespace only
            // Unicode property escapes avoid manual symbol lists:
            //   \p{P} = punctuation (…, –, —, ?, !, ., ", etc.)
            //   \p{S} = symbols    (♪♫♬, emoji, currency, math, etc.)
            //   \p{N} = numbers    (0-9 & Unicode variants)
            //   \s    = whitespace
            // Protected examples: "...", "…", "—", "?!", "♪♪", "100%", "$", "—–—".
            if (/^[\p{P}\p{S}\p{N}\s]+$/u.test(t)) return true;

            // Tier 2: HTML tags without text (e.g. <i></i>, <font color="#fff">)
            if (/^<[^>]+>\s*<\/[^>]+>$/.test(t) || /^<[^>]+>$/.test(t)) return true;

            return false;
        };

        for (let i = 0; i < originalBatch.length; i++) {
            const existing = translatedMap.get(i);
            const originalText = originalBatch[i].text || '';

            // 1. Valid translation exists
            if (existing && typeof existing.text === 'string') {
                // [PHASE 1 item 5] Diagnostik respons MENTAH: dikira di sini,
                // sebelum sebarang retry/fallback, supaya apa yang dilaporkan
                // ialah teks model itu sendiri. Perhatian sahaja — tiada teks
                // diubah. Dibawa pada entri sebagai `rawDiagnostics`.
                const rawDiagnostics = [];
                for (const finding of classifyMarkup(existing.text).findings) {
                    rawDiagnostics.push({ stage: 'raw', kind: finding.kind, tag: finding.tag, line: finding.line });
                }
                const rawSpeaker = countSpeakerTurnBreaks(originalText) - countSpeakerTurnBreaks(existing.text);
                if (rawSpeaker > 0) {
                    rawDiagnostics.push({ stage: 'raw', kind: 'speaker_turn_unresolved' });
                }
                aligned[i] = {
                    index: i,
                    text: existing.text,
                    timecode: existing.timecode || undefined,
                    rawDiagnostics
                };
            }
            // 2. AI omitted the line but it is untranslatable
            else if (isUntranslatable(originalText)) {
                aligned[i] = {
                    index: i,
                    text: originalText, // Keep original without warning marker
                    timecode: originalBatch[i].timecode || undefined
                };
            }
            // 3. AI omitted a meaningful line (true mismatch)
            else {
                missingIndices.push(i);
                aligned[i] = {
                    index: i,
                    text: `[⚠️] ${originalText}`,
                    timecode: originalBatch[i].timecode || undefined
                };
            }
        }

        return { aligned, missingIndices };
    }

    /**
     * Prefix prompt with batch marker so the model knows which chunk it is handling
     */
    addBatchHeader(prompt, batchIndex, totalBatches) {
        const header = `BATCH ${batchIndex + 1}/${totalBatches}`;
        return `${header}\n\n${prompt}`;
    }

    /**
     * Build streaming progress payload from partial text
     * [UPDATED - PHASE 3]: Applied robust XML parsing for real-time truncated strings.
     * [GLOBAL ID FIX]: Maps global IDs back to local batch indices for streaming progress.
     */
    buildStreamingProgress(partialText, originalBatch = []) {
        if (!partialText) return null;

        const batchStartId = originalBatch?.[0]?.id || 1;
        const batchEndId = originalBatch?.[originalBatch.length - 1]?.id || batchStartId;

        // Global ID to local index map
        // Maps global subtitle IDs (e.g. 101) to local batch indices (0-99)
        const validIds = new Map();
        if (originalBatch && originalBatch.length > 0) {
            originalBatch.forEach((entry, idx) => {
                validIds.set(entry.id, idx);
            });
        }

        const parsedEntries = [];

        // Phase 3: streaming-safe XML regex
        let cleaned = partialText;

        // Remove markdown fences (hex avoids markdown UI breakage)
        const mdRegex = new RegExp('\\x60\\x60\\x60[a-z]*(?:\\r?\\n)?', 'gi');
        cleaned = cleaned.replace(mdRegex, '');
        cleaned = cleaned.replace(new RegExp('\\x60\\x60\\x60', 'g'), '');

        // [PREFILL-PURGE 2026-11-22 — Mandat Owner] Tanpa giliran 'model'
        // praisi, stream Gemini kini dibuka model sendiri dengan
        // `<answer>\n<s id="N">…` — kod lama menampal anchor di awal dan
        // mencemarkan slot pertama (`<s id="N"><answer>\n<s id="N">…`).
        // Algoritma baru (susunan WAJIB selepas buang fence), selari Smart
        // Preamble Scrubber dalam parseXmlBatchResponse:
        //   1. Cari tag <s PEMBUKA pertama (<s diikuti whitespace/>).
        //   2. Tiada tag pembuka:
        //      a. stream masih membina tag (awalan `<`/`</` pendek) → null;
        //      b. selain itu → tampal anchor (pemulihan Rule 7 asal).
        //   3. Tag pembuka wujud pada idx > 0 — klasifikasi preamble:
        //      a. berakhir `</s>` → slot pertama TANPA tag (Rule 7 patuh) →
        //         tampal anchor pada TEKS PENUH (jangan buang preamble);
        //      b. pendek (≤200) → chatter → buang;
        //      c. panjang → anomali struktur → kekal (jangan blind-slice).
        //   4. Buang `<answer>`/`</answer>` (pembalut blok, bukan data slot).
        const firstOpenSTagIdx = cleaned.search(/<s[\s>]/);
        if (firstOpenSTagIdx === -1) {
            if (/^\s*<\/?[a-z]*\s*$/i.test(cleaned)) {
                // Stream masih membina tag pembuka/pembalut — belum ada slot.
                return null;
            }
            cleaned = `<s id="${batchStartId}">` + cleaned;
        } else if (firstOpenSTagIdx > 0) {
            const preamble = cleaned.slice(0, firstOpenSTagIdx).trim();
            if (/<\/s>\s*$/.test(preamble)) {
                // Untagged first slot — re-attach the opening anchor.
                cleaned = `<s id="${batchStartId}">` + cleaned;
            } else if (preamble.length > 0 && preamble.length <= 200) {
                cleaned = cleaned.slice(firstOpenSTagIdx);
            }
        }
        cleaned = cleaned.replace(/<\/?answer>/gi, '');

        // Capture normal and truncated lines during real-time streaming
        // Tolerant of quotes, spaces, and invalid attributes.
        const xmlPattern = /<s\s+[^>]*id\s*=\s*["']?(\d+)["']?[^>]*(?<!\/)>([\s\S]*?)(?:<\/s>|$)/gi;
        let match;
        while ((match = xmlPattern.exec(cleaned)) !== null) {
            const id = parseInt(match[1], 10);
            let text = match[2].trim();

            // Unescape XML entities escaped in prepareBatchXml().
            // MANDATORY ORDER: &lt; then &gt;, &amp; LAST — avoid double-unescape.
            // NOTE: entities may be truncated during streaming (e.g. "AT&am") —
            //       incomplete entities won't match regex, so they are safe.
            text = text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

            // Text required unless silent tag
            if (id > 0 && text) {
                let localIndex = id - 1; // Default/fallback

                // Match against Global ID map
                if (validIds.size > 0) {
                    if (validIds.has(id)) {
                        localIndex = validIds.get(id); // Resolve actual index for this batch
                    } else {
                        continue; // Skip hallucinated IDs
                    }
                }

                parsedEntries.push({ index: localIndex, text });
            }
        }

        // Capture silent/self-closing tags (<s id="15"/>)
        const selfClosingPattern = /<s\s+[^>]*id\s*=\s*["']?(\d+)["']?[^>]*\/>/gi;
        while ((match = selfClosingPattern.exec(cleaned)) !== null) {
            const id = parseInt(match[1], 10);
            if (id > 0) {
                let localIndex = id - 1;

                // Match against Global ID map
                if (validIds.size > 0) {
                    if (validIds.has(id)) {
                        localIndex = validIds.get(id);
                    } else {
                        continue; // Skip hallucinated IDs
                    }
                }

                // Empty text allowed for self-closing tags
                parsedEntries.push({ index: localIndex, text: '' });
            }
        }

        // Deduplicate by index (keep first occurrence)
        const seen = new Set();
        const uniqueEntries = parsedEntries.filter((entry) => {
            if (seen.has(entry.index)) return false;
            seen.add(entry.index);
            return true;
        });

        if (!uniqueEntries || uniqueEntries.length === 0) {
            return null;
        }

        const merged = [];
        for (const entry of uniqueEntries) {
            const original = originalBatch[entry.index];
            if (!original) continue;

            // Clean text in real time
            // [BR-PARITY v3.x] Hantar teks sumber untuk parity enforcement.
            // [PHASE 1A V3.1 — B2] Slot yang KOSONG pada sumber kekal kosong dalam
            // pratonton: teks model untuk slot itu tidak pernah diterbitkan.
            const sourceIsEmpty = typeof original.text !== 'string' || original.text.trim().length === 0;
            const cleanedText = sourceIsEmpty
                ? ''
                : this.cleanTranslatedText(entry.text || original.text, original.text);
            merged.push({
                id: original.id,
                timecode: original.timecode,
                text: cleanedText
            });
        }

        if (merged.length === 0) return null;

        // [PHASE 1A V3 — decision D3] Susunan SUMBER, bukan susunan ketibaan
        // model dan bukan susunan ID. ID sumber tidak semestinya menaik (cth.
        // 30 sebelum 10), jadi entri disusun mengikut kedudukan asal dalam
        // `originalBatch`. `validIds` sudah memetakan ID global -> indeks sumber.
        const sourceIndexOf = new Map(originalBatch.map((entry, idx) => [entry.id, idx]));
        merged.sort((a, b) => (sourceIndexOf.get(a.id) ?? 0) - (sourceIndexOf.get(b.id) ?? 0));
        const normalized = merged.map((entry, idx) => ({
            id: idx + 1,
            timecode: entry.timecode,
            text: entry.text
        }));

        // [ITEM 6 — partial path] Pengawal kontrak struktur untuk penghantaran
        // partial: bilangan cue yang BENAR-BENAR dipancarkan mesti sama dengan
        // bilangan ID sumber. Partial ialah kemajuan, bukan artefak muktamad,
        // jadi ketidaksepadanan direkod dan payload DITAHAN (null) tanpa
        // menggagalkan terjemahan yang sedang berjalan.
        const partialSRT = toSRT(normalized);
        const emittedCueCount = (parseSRT(partialSRT) || []).length;
        if (emittedCueCount !== merged.length) {
            log.warn(
                () =>
                    `[TranslationEngine] Partial artifact withheld: ${emittedCueCount} cues emitted for ${merged.length} source entries`
            );
            return null;
        }

        return {
            partialSRT,
            completedEntries: merged.length,
            totalEntries: originalBatch.length,
            batchStartId,
            batchEndId,
            // [PHASE 1 item 5] Korespondensi ID yang disahkan: kedudukan k
            // membawa ID global sebenar entri SRT bernombor k+1. Pengguna
            // menggunakannya dan tidak lagi menganggap ID dinombor semula
            // sebagai offset aritmetik (tidak sah bila ada slot tertinggal).
            sourceIds: merged.map((entry) => entry.id)
        };
    }

    /**
     * Parse batch translation response when timestamps are included (expects SRT-like output)
     */
    parseBatchSrtResponse(translatedText, expectedCount, originalBatch = []) {
        const parsed = parseSRT(translatedText);
        if (!Array.isArray(parsed) || parsed.length === 0) {
            return [];
        }

        // --- Fix #10: Use SRT IDs (1-based) to derive 0-based indices instead of array position.
        // This ensures that if the AI skips or reorders entries, translations are mapped to the
        // correct original entries rather than silently assigned by position.
        const entries = parsed.map((entry, idx) => ({
            index: typeof entry.id === 'number' && entry.id >= 1 ? entry.id - 1 : idx,
            text: (entry.text || '').trim(),
            timecode: entry.timecode || ''
        }));

        // Deduplicate by index (keep first occurrence), matching the approach used by other parsers
        const seen = new Set();
        const deduped = [];
        for (const entry of entries) {
            if (!seen.has(entry.index)) {
                seen.add(entry.index);
                deduped.push(entry);
            }
        }

        // Don't fix count mismatches here — let the outer translateBatch handle retries first.
        // Only fill missing timecodes with originals to avoid gaps.
        for (const entry of deduped) {
            if (!entry.timecode && originalBatch[entry.index]) {
                entry.timecode = originalBatch[entry.index].timecode;
            }
        }

        return deduped;
    }

    /**
     * Parse batch translation response (numbered list mode)
     */
    parseBatchResponse(translatedText, expectedCount) {
        let cleaned = translatedText.trim();
        cleaned = cleaned.replace(/```[a-z]*(?:\r?\n)?/g, '');

        // --- Fix #8: Strip context sections before parsing ---
        // Remove entire context blocks the AI may have echoed back
        cleaned = cleaned.replace(
            /===\s*CONTEXT\s*\(FOR REFERENCE ONLY[^=]*===[\s\S]*?===\s*END OF CONTEXT\s*===/gi,
            ''
        );
        cleaned = cleaned.replace(/===\s*ENTRIES TO TRANSLATE[^=]*===/gi, '');
        // Remove stray context markers that may appear inline
        cleaned = cleaned.replace(/^---\s*(?:Original Context|Previous Translations)\s*.*---\s*$/gm, '');

        // --- Fix #6: Use a line-by-line approach instead of splitting on blank lines ---
        // This prevents multi-line translated entries with internal blank lines from being split apart.
        const lines = cleaned.split(/\r?\n/);
        const entries = [];
        let currentNum = null;
        let currentLines = [];

        for (const line of lines) {
            // Check if this line starts a new numbered entry
            const headerMatch = line.match(/^(\d+)[.):\s-]+(.*)$/);

            if (headerMatch) {
                // Save the previous entry if we had one
                if (currentNum !== null && currentLines.length > 0) {
                    const text = currentLines.join('\n').trim();
                    // --- Fix #8: Skip entries that are context markers ---
                    if (text && !text.match(/^\[(?:Context|Translated)\s+\d+\]/i)) {
                        entries.push({ index: currentNum - 1, text });
                    }
                }
                // Start a new entry
                currentNum = parseInt(headerMatch[1]);
                currentLines = [headerMatch[2]];
            } else if (currentNum !== null) {
                // Continuation line (including blank lines) belongs to the current entry
                currentLines.push(line);
            }
            // Lines before the first numbered entry are ignored (preamble/context echoes)
        }

        // Don't forget the last entry
        if (currentNum !== null && currentLines.length > 0) {
            const text = currentLines.join('\n').trim();
            if (text && !text.match(/^\[(?:Context|Translated)\s+\d+\]/i)) {
                entries.push({ index: currentNum - 1, text });
            }
        }

        // --- Fix #7: Deduplicate by index (keep first occurrence, like XML parser) ---
        const seen = new Set();
        const deduped = [];
        entries.sort((a, b) => a.index - b.index);
        for (const entry of entries) {
            if (!seen.has(entry.index)) {
                seen.add(entry.index);
                deduped.push(entry);
            }
        }

        return deduped;
    }

    /**
     * [BR-PARITY v3.x — Mandat Owner 2026-10-23] Enforce kiraan line break AI vs sumber.
     *
     * Kontrak: system prompt memerintahkan AI kekalkan jumlah [br] sama (reposition
     * adaptif dibenarkan), tapi itu arahan sahaja — tiada guarantee LLM patuh. Method
     * ini ialah enforcement programatik post-AI:
     *   - Kiraan sama            -> passthrough (sifar kos).
     *   - AI tambah break        -> kekalkan (lebih break jarang rosak tayangan; log debug).
     *   - AI kurangkan break     -> auto-repair: sisip '\n' supaya kiraan menyamai sumber.
     *
     * Strategi repair (elak bergantung semata-mata pada noktah):
     *   1. Sasar offset berasaskan NISBAH KEPANJANGAN baris asal sumber.
     *   2. Pilih titik split terbaik berhampiran offset sasaran dengan keutamaan:
     *      sempadan ayat (. ? ! …) > koma (, ; :) > ruang terdekat.
     *   3. SESAHASIA pun jangan potong perkataan di tengah — split mesti pada ruang.
     *   4. Output akhir tidak mengandungi '\n\n' (konsisten stage 4 collapse).
     *
     * Pure function: tiada I/O, tiada panggilan API, deterministik.
     *
     * @param {string} sourceText - teks sumber (dengan marker [br]/\n asal)
     * @param {string} translatedText - output AI (sudah ditukar [br] -> \n oleh stage 4)
     * @returns {string} teks output dengan kiraan '\n' >= kiraan sumber
     */
    reconcileBrParity(sourceText, translatedText) {
        const src = String(sourceText || '');
        const out = String(translatedText || '');
        if (src.length === 0 || out.length === 0) {
            return out;
        }

        // [F2 2026-12-14] Satu bentuk break kanonik (marker AI = '\n') untuk
        // kiraan pariti dan diagnostik struktural.
        const countBreaks = (t) => (canonicalizeBreaks(t).match(/\n/g) || []).length;
        const countSrc = countBreaks(src);
        const countOut = countBreaks(out);

        // [F1/R1 2026-12-14] Diagnostik penutur BERDIRI SENDIRI daripada pariti
        // jumlah break. Dua perkara diukur: berapa break penutur pada setiap
        // belah, dan adakah SEBARANG penanda dialog wujud sama sekali.
        const srcSpeakerTurns = countSpeakerTurnBreaks(src);
        const outSpeakerTurns = countSpeakerTurnBreaks(out);
        const speakerTurnMissing = srcSpeakerTurns > outSpeakerTurns;
        // Penanda dialog dicari di mana-mana yang satu break boleh
        // mendedahkannya: pada permulaan baris ATAU selepas satu ruang.
        // Ujian permulaan-baris sahaja terlepas "- Go." dalam "A. - Go.",
        // dan pembaikan biasa akan menjadikannya sempadan penutur baharu.
        const hasDialogueMarker = (t) => /(?:^|[\s])[—–-]{1,2}\s+\S/.test(canonicalizeBreaks(t));
        const speakerBoundaryInvolved =
            srcSpeakerTurns > 0 || outSpeakerTurns > 0 || hasDialogueMarker(src) || hasDialogueMarker(out);

        if (countOut >= countSrc) {
            if (countOut > countSrc) {
                this._recordMarkupDiagnostic('break_surplus', {
                    source: countSrc,
                    output: countOut
                });
                // [v3.19.3 FIX-3A — Pilihan Owner A] Kejadian benign (AI tambah break,
                // output tidak diubah) tidak lagi log per-entri — dikira sahaja;
                // summary per-batch di-flush oleh _flushBrParitySummary() di
                // sempadan batch. Varian repair (mengubah output) kekal per-entri.
                this._brParityAddedCount = (this._brParityAddedCount || 0) + 1;
            }
            if (speakerTurnMissing) {
                this._recordMarkupDiagnostic('speaker_turn_unresolved', {
                    source: srcSpeakerTurns,
                    output: outSpeakerTurns
                });
            }
            return out;
        }

        // [ELIGIBILITY R1/R4 2026-12-14 — approved contract] Pembaikan biasa
        // hanya selamat bila KESELAMATAN sempadan penutur boleh
        // dipastikan. Ia TIDAK boleh dipastikan bila:
        //   (a) sebarang penanda dialog wujud pada mana-mana belah — kiraan
        //       penanda yang sama BUKAN bukti korespondensi, dan satu sisipan
        //       boleh mencipta atau memindahkan sempadan penutur; atau
        //   (b) markup slot tidak selamat untuk ditulis semula (tag tak
        //       disokong / serpihan / struktur rosak) — R4: kelayakan markup
        //       diputuskan SEBELUM pembaikan break.
        // Dalam kedua-dua kes teks diterjemah dikekalkan dan pelanggaran
        // dilaporkan. Tiada penyisipan paksa, tiada pembaikan spekulatif.
        const markupSafe = classifyMarkup(out).normalizable;
        if (!markupSafe) {
            for (const finding of classifyMarkup(out).findings) {
                this._recordMarkupDiagnostic(finding.kind, {
                    tag: finding.tag,
                    line: finding.line,
                    stage: 'pre-repair'
                });
            }
        }
        if (speakerBoundaryInvolved || !markupSafe) {
            if (speakerBoundaryInvolved) {
                this._recordMarkupDiagnostic('speaker_turn_unresolved', {
                    source: srcSpeakerTurns,
                    output: outSpeakerTurns
                });
            }
            this._recordMarkupDiagnostic('break_shortfall_unresolved', {
                source: countSrc,
                output: countOut,
                missing: countSrc - countOut
            });
            return out;
        }

        // ---- Auto-repair: countOut < countSrc ----
        // Nisbah kepanjangan segmen sumber sebagai pemberat titik sisipan.
        const srcLines = canonicalizeBreaks(src).split('\n');
        const weights = srcLines.map((l) => Math.max(String(l || '').trim().length, 1));
        const totalWeight = weights.reduce((a, b) => a + b, 0);
        const outLen = out.length;
        const missing = countSrc - countOut;

        // Titik sasaran: kumulatif nisbah panjang * panjang output.
        const targets = [];
        let cumulative = 0;
        for (let i = 0; i < srcLines.length - 1 && targets.length < missing; i++) {
            cumulative += weights[i];
            targets.push(Math.floor((cumulative / totalWeight) * outLen));
        }
        while (targets.length < missing) {
            // Sumber tiada segmen cukup (edge: marker bertindan) — agih sekata.
            const k = targets.length + 1;
            targets.push(Math.floor((k / (missing + 1)) * outLen));
        }

        // Cari titik split terbaik berhampiran sasaran: ayat > koma > ruang terdekat.
        // [MARKUP-INTEGRITY PHASE 1] Titik split SELAMAT hanya bila ia BUKAN
        // dalam token markup literal (antara '<' dan '>'). Titik dalam teks
        // berformat (antara <i> dan </i>) masih sah — M1 akan menserialisasikan
        // break itu dengan close-and-reopen. [F5 2026-12-14] Titik pada break
        // sedia ada TIDAK boleh dipilih: break lama tidak boleh dikira sebagai
        // sisipan baharu, dan batas baris tidak boleh dimakan oleh pemilihan.
        const tagTokenRanges = (text) =>
            tokenize(text)
                .filter((t) => t.type === 'tag')
                .map((t) => [t.index, t.index + t.value.length]);
        const insideTagToken = (ranges, pos) => ranges.some(([s, e]) => pos > s && pos < e);
        // Sisipan di posisi p menggantikan satu ruang; ia menambah '\n' tepat
        // di situ. Position sedia ada yang bersebelahan '\n' tidak selamat.
        const adjacentToBreak = (text, pos) => text[pos - 1] === '\n' || text[pos] === '\n';
        const unsafeSplit = (text, ranges, pos) => insideTagToken(ranges, pos) || adjacentToBreak(text, pos);
        const findSplitPoint = (text, target) => {
            const ranges = tagTokenRanges(text);
            const pickBest = (re) => {
                let best = -1;
                let bestDist = Infinity;
                let m;
                re.lastIndex = 0;
                while ((m = re.exec(text)) !== null) {
                    const pos = m.index + m[0].length;
                    if (unsafeSplit(text, ranges, pos)) continue;
                    const dist = Math.abs(pos - target);
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = pos;
                    }
                }
                return best;
            };
            const sentence = pickBest(/[.!?…]["')\]]?\s/g);
            const comma = pickBest(/[,;:]\s/g);
            // Utamakan ayat; koma hanya jika dekat dengan sasaran.
            let splitAt = -1;
            if (sentence !== -1) {
                splitAt = sentence;
            } else if (comma !== -1 && Math.abs(comma - target) <= Math.max(12, target * 0.3)) {
                splitAt = comma;
            }
            if (splitAt === -1) {
                // Fallback: ruang terdekat kepada offset sasaran (ruang dalam
                // token markup atau bersebelahan break tetap ditolak).
                let best = -1;
                let bestDist = Infinity;
                for (let i = 0; i < text.length; i++) {
                    if (text[i] === ' ') {
                        if (unsafeSplit(text, ranges, i)) continue;
                        const dist = Math.abs(i - target);
                        if (dist < bestDist) {
                            bestDist = dist;
                            best = i;
                        }
                    }
                }
                splitAt = best === -1 ? -1 : best + 1;
            }
            if (splitAt <= 0 || splitAt >= text.length) return -1;
            return splitAt;
        };

        let repaired = out;
        for (const rawTarget of targets) {
            const splitAt = findSplitPoint(repaired, rawTarget);
            if (splitAt === -1) continue;
            repaired = repaired.slice(0, splitAt).trimEnd() + '\n' + repaired.slice(splitAt).trimStart();
        }

        repaired = repaired.replace(/\n{2,}/g, '\n');
        // [F5 2026-12-14] Perakaunan sebenar: kiraan diukur selepas pembaikan,
        // bukan daripada bilangan percubaan yang berjaya.
        // [F5 2026-12-14] Perakaunan sebenar: kiraan diukur selepas pembaikan,
        // bukan daripada bilangan percubaan yang berjaya.
        const inserted = Math.max(0, countBreaks(repaired) - countOut);

        // [v3.19.8 CONSOLE-QUIET — Mandat Owner] brParity senyap di KONSOL
        // (terminal bersih, hanya progress Partial SAVED); fail log app.log
        // kekal 100% penuh untuk forensik. Logika repair tidak disentuh.
        // [F5 2026-12-14] Perakaunan sebenar: sisipan diukur selepas pembaikan.
        // Speaker-turn dilaporkan di KEPALA kaedah (F1 2026-12-14): tiada
        // semakan ulang di sini.
        if (inserted < missing) {
            this._recordMarkupDiagnostic('break_shortfall_unresolved', {
                source: countSrc,
                output: countOut + inserted,
                missing: missing - inserted
            });
        }
        if (inserted > 0) {
            log.debugQuiet(
                () =>
                    `[TranslationEngine] brParity: auto-repair disisip ${inserted}/${missing} line break (src=${countSrc}, out=${countOut})`
            );
        } else {
            log.debugQuiet(
                () =>
                    `[TranslationEngine] brParity: repair gagal cari titik split selamat (src=${countSrc}, out=${countOut}) — output dikekalkan`
            );
        }
        return repaired;
    }

    /**
     * [v3.19.3 FIX-3A — Pilihan Owner A] Flush counter benign "AI menambah line break"
     * sebagai SATU baris debug per-batch. Tanpa counter > 0 = sifar log (senyap).
     * Varian yang mengubah output (auto-repair / repair gagal) TIDAK terjejas —
     * kekal per-entri untuk keupayaan forensik entri-tepat.
     */
    _flushBrParitySummary(currentBatch, totalBatches) {
        const count = this._brParityAddedCount || 0;
        this._brParityAddedCount = 0;
        if (count > 0) {
            const batchLabel = currentBatch && totalBatches ? `batch ${currentBatch}/${totalBatches}: ` : 'final: ';
            // [v3.19.8 CONSOLE-QUIET — Mandat Owner] Lihat komen di reconcileBrParity.
            log.debugQuiet(
                () => `[TranslationEngine] brParity: ${batchLabel}AI menambah ${count} line break (benign, dikekalkan)`
            );
        }
    }

    /**
     * [MARKUP-INTEGRITY PHASE 1] Rekod satu diagnostik markup ke singki
     * panggilan semasa (lihat cleanTranslatedText). Tiada teks diubah.
     * Tiada singki aktif -> tiada rekod disimpan.
     * @param {string} kind
     * @param {Record<string, unknown>} [detail]
     */
    _recordMarkupDiagnostic(kind, detail = {}) {
        // [F6 2026-12-14] Diagnostik ditulis ke singki PANGGILAN semasa
        // sahaja (`options.diagnostics`), bukan array per-instance: setiap
        // slot memiliki laporannya sendiri dan tiada pengumpulan merentas slot
        // atau pekerja selari.
        const sink = this._markupSink;
        if (!Array.isArray(sink)) return;
        sink.push({ kind, ...detail });
    }

    /**
     * Clean translated text (remove timecodes, normalize line endings)
     * [UPDATED]: Full symbol & emoji restoration + hybrid sanitizer + per-line auto-closer
     *
     * [BR-PARITY v3.x] Param kedua `sourceText` optional — bila diberikan, kiraan
     * '\n' output di-enforce terhadap sumber (reconcileBrParity) selepas stage 4.
     * Caller tanpa sumber kekal tingkah laku lama (back-compat penuh).
     */
    cleanTranslatedText(text, sourceText = undefined, options = {}) {
        // [F6 2026-12-14] Singki diagnostik dikaitkan dengan panggilan ini.
        // Kaedah ini sepenuhnya segerak, jadi set-dan-pulihkan tidak boleh
        // berselang dengan slot lain, termasuk dalam pekerja selari.
        const requestedSink = options && Array.isArray(options.diagnostics) ? options.diagnostics : null;
        const previousSink = this._markupSink;
        this._markupSink = requestedSink;
        try {
            return this._cleanTranslatedTextBody(text, sourceText);
        } finally {
            this._markupSink = previousSink;
        }
    }

    /**
     * [MARKUP-INTEGRITY PHASE 1 — F6/item 6] Bersih satu slot DAN pulangkan
     * diagnostik slot itu sendiri. Laluan artefak akhir (berurutan dan
     * selari) gunakan ini supaya setiap entri membawa laporannya sendiri.
     * @param {string} text
     * @param {string} [sourceText]
     * @returns {{text:string, diagnostics:Array<{kind:string}>}}
     */
    cleanSlotWithDiagnostics(text, sourceText = undefined) {
        const diagnostics = [];
        const cleaned = this.cleanTranslatedText(text, sourceText, { diagnostics });
        return { text: cleaned, diagnostics };
    }

    _cleanTranslatedTextBody(text, sourceText = undefined) {
        let cleaned = String(text || '').trim();

        // 1. Remove embedded timecodes
        const timecodePattern = /\d{2}:\d{2}:\d{2},\d{3}\s*-->\s*\d{2}:\d{2}:\d{2},\d{3}\s*\n?/g;
        cleaned = cleaned.replace(timecodePattern, '').trim();

        // 1.5 Strip numeric prefix hallucination ("1>text", "3. text") — defensive clean
        const beforeStrip = cleaned;
        cleaned = cleaned.replace(/^\s*\d+\s*[>.]\s*/, '').trim();
        if (beforeStrip !== cleaned) {
            log.debug(
                () => `[TranslationEngine] Stripped numeric prefix hallucination: "${beforeStrip.slice(0, 40)}..."`
            );
        }

        // 2. Remove ASS/SSA override tags — SCOPED to `{\...}` pattern only
        // (e.g. {\an8}, {\pos(x,y)}, {\b1}, {\i1}) — never damage `{dialog}` literals
        cleaned = cleaned.replace(/\{\\[^}\r\n]*\}/g, '').trim();

        // 3. Remove leftover leading '>' tag remnants
        cleaned = cleaned.replace(/^(?:["']?\s*>)+\s*/, '').trim();

        // 3.0 Strip code comment artifacts (/*, */, //)
        cleaned = cleaned
            // 1. Remove full block comments /* ... */
            .replace(/\/\*[\s\S]*?\*\//g, '')
            // 2. Remove dangling comment closers (e.g. '*/' or '****/') at line end
            .replace(/\s*\*+\/\s*(?=\n|$)/g, '')
            // 3. Remove dangling comment openers (e.g. '/*') at line start
            .replace(/(?:^|\n)\s*\/\*+\s*/g, '\n')
            // 4. Remove double-slash comments — ONLY when followed by space (preserve URLs)
            .replace(/(?:^|\n)[ \t]*\/\/[ \t]+/g, '\n')
            .replace(/(?:^|\n)[ \t]*\/\/[ \t]*$/gm, '')
            .trim();

        // 3.1 Quote normalization (Broadcast standard + AI error resilient)
        cleaned = cleaned
            // 0. Convert leftover XML quote entities to real characters
            .replace(/&quot;/gi, '"')
            .replace(/&apos;/gi, String.fromCharCode(39))
            // 1. Remove ALL double quotes (paired or dangling)
            // [QUOTE-PRESERVE 2026-11-22] blanket double-quote removal
            // REMOVED — replaced by wrapper/dangling cleanup in 3.1b below
            // 2. Remove leading/trailing single quotes around words
            .replace(/(^|[\s([{\-])['‘`]([a-zA-Z0-9])/g, '$1$2')
            .replace(/([a-zA-Z0-9])['’`]([\s)\]}.,!?-]|$)/g, '$1$2')
            // 3. Remove standalone floating single quotes
            .replace(/(^|\s)['‘`]+(?=\s|$)/g, '$1');

        // 3.1b [QUOTE-PRESERVE 2026-11-22 — Mandat Owner] Slot-wrapper and
        // dangling double-quote cleanup (paired quotes already preserved):
        //   (a) remove a wrapping pair around the WHOLE slot only when the
        //       source text itself is not quoted (AI added an unrequested
        //       wrapper); one-sided wraps at line edges also fall here since
        //       they can never pair;
        //   (b) drop unpaired (dangling) double quotes left by AI errors —
        //       greedy left-to-right pairing keeps every proper pair.
        // Apostrophes inside words (Xing'anli, don't) are untouched.
        const DQ_CLASS = '["\u201C\u201D\u201E\u00AB\u00BB]';
        const DQ_OPEN = '["\u201C\u201E\u00AB]';
        const DQ_CLOSE = '["\u201D\u201E\u00BB]';
        // Normalize German-style „x” to ASCII pair for pairing math
        cleaned = cleaned.replace(/\u201E([^\u201E\u201D]*)\u201D/g, '"$1"');
        const isSourceWrapped =
            typeof sourceText === 'string' &&
            sourceText.trim().length > 0 &&
            new RegExp(`^\\s*${DQ_OPEN}[\\s\\S]*${DQ_CLOSE}\\s*$`).test(sourceText);
        if (!isSourceWrapped) {
            cleaned = cleaned.replace(new RegExp(`^\\s*${DQ_OPEN}([\\s\\S]*?)${DQ_CLOSE}\\s*$`), (_m, inner) => inner);
        }
        {
            const quoteIdxs = [];
            const scanRe = new RegExp(DQ_CLASS, 'g');
            let qm;
            while ((qm = scanRe.exec(cleaned)) !== null) quoteIdxs.push(qm.index);
            const keepIdxs = new Set();
            for (let i = 0; i < quoteIdxs.length; i += 1) {
                if (keepIdxs.has(quoteIdxs[i])) continue;
                for (let j = i + 1; j < quoteIdxs.length; j += 1) {
                    if (keepIdxs.has(quoteIdxs[j])) continue;
                    keepIdxs.add(quoteIdxs[i]);
                    keepIdxs.add(quoteIdxs[j]);
                    break;
                }
            }
            if (quoteIdxs.length !== keepIdxs.size) {
                let out = '';
                const isDQ = new RegExp(`^${DQ_CLASS}$`);
                for (let i = 0; i < cleaned.length; i += 1) {
                    if (isDQ.test(cleaned[i]) && !keepIdxs.has(i)) continue;
                    out += cleaned[i];
                }
                cleaned = out;
            }
        }

        // 3.2 LITERAL UNICODE & HEX ESCAPE — some providers (Mistral/Llama/Qwen/DeepSeek)
        //     output escape sequences as literal TEXT instead of actual characters.
        //     Example: "\u2019" (literal) → "’" (actual), "\xe2\x99\xa5" → "♥"
        cleaned = cleaned
            // A. Surrogate pairs FIRST — must run before single \uXXXX matcher
            //    Example: "\uD83D\uDE0A" → 😊
            .replace(/\\u(D[89AB][0-9a-fA-F]{2})\\u(D[C-F][0-9a-fA-F]{2})/gi, (_, high, low) =>
                String.fromCharCode(parseInt(high, 16), parseInt(low, 16))
            )
            // B. \u{XXXXX} — ES6-style brace notation (BMP + astral)
            //    Example: "\u{1F60A}" → 😊
            .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (match, hex) => {
                try {
                    const cp = parseInt(hex, 16);
                    // Reject invalid Unicode scalar values
                    if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
                        return match;
                    }
                    return String.fromCodePoint(cp);
                } catch (_) {
                    return match;
                }
            })
            // C. \uXXXX — standard 4-digit escape (BMP)
            //    Example: "\u2019" → "’"
            .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
            // D. \xXX sequences — UTF-8 byte escape (rare, mostly DeepSeek/Mistral)
            //    Example: "\xe2\x99\xa5" → "♥"
            .replace(/(?:\\x[0-9a-fA-F]{2})+/g, (match) => {
                try {
                    const bytes = match
                        .split('\\x')
                        .filter(Boolean)
                        .map((h) => parseInt(h, 16));

                    const decoded = new TextDecoder('utf-8', {
                        fatal: false
                    }).decode(Uint8Array.from(bytes));

                    // If decode failed (produced replacement char), keep original
                    if (decoded.includes('\uFFFD')) {
                        return match;
                    }
                    return decoded;
                } catch (_) {
                    return match;
                }
            })
            .trim();

        // 4. Convert [br] back to newline
        //    [BR-PARITY v3.x] Guna konstanta module BR_MARKER_PATTERN (satu SSOT).
        cleaned = cleaned.replace(BR_MARKER_PATTERN, '\n').replace(/\n{2,}/g, '\n'); // Collapse multiple consecutive newlines into one

        // 4.5 [BR-PARITY v3.x — Mandat Owner 2026-10-23] Enforce kiraan line break
        //     vs sumber. WAJIB selepas stage 4 supaya kedua-dua belah unit '\n' sama.
        if (typeof sourceText === 'string' && sourceText.length > 0) {
            cleaned = this.reconcileBrParity(sourceText, cleaned);
        }

        // 5. [MARKUP-INTEGRITY PHASE 1 — Mandat Owner 2026-12-14] Stage 5
        // (dash → ellipsis) DIMANSUHKAN. Ia bertindih dengan pariti baris
        // ("\s*" menelan '\n' yang baru dijamin reconcileBrParity) dan
        // menulis semula tanda sengkatan yang sumber sendiri bawa. Tiada
        // penggantian; tanda sengkatan output model dikekalkan verbatim.

        // ============================================================================
        // Mojibake & Symbol/Emoji Restoration Engine
        // ============================================================================
        cleaned = cleaned
            // --- Core emoji & subtitle decoration restoration ---
            .replace(/Ã°Å¸'Â¥|Ã°Å¸â€™Â¥/g, '💥')
            .replace(/Ã°Å¸'â€“|Ã°Å¸â€™â€“/g, '💖')
            .replace(/Ã°Å¸'â€”|Ã°Å¸â€™â€”/g, '💗')
            .replace(/Ã°Å¸'Å“|Ã°Å¸â€™Å“/g, '💜')
            .replace(/Ã°Å¸'â„¢|Ã°Å¸â€™â„¢/g, '💙')
            .replace(/Ã°Å¸'Å¡|Ã°Å¸â€™Å¡/g, '💚')
            .replace(/Ã°Å¸'â€¢|Ã°Å¸â€™â€¢/g, '💓')
            .replace(/Ã°Å¸'|Ã°Å¸â€™/g, '💓')
            .replace(/Ã°Å¸ËœÅ /g, '😊')
            .replace(/Ã°Å¸Ëœâ€š/g, '😂')
            .replace(/Ã°Å¸Ëœ/g, '😀')
            .replace(/Ã°Å¸â€Â¥/g, '🔥')
            .replace(/Ã°Å¸Å½â€°/g, '🎉')
            .replace(/Ã°Å¸â€˜/g, '👍')

            // --- Special symbol, music & quote restoration ---
            .replace(/Ã¢Å“["â€]|Ã¢Å“â€/g, '✔')
            .replace(/Ã¢Å“â€œ/g, '✓')
            .replace(/Ã¢Å“Â¨/g, '✨')
            .replace(/Ã¢Å¾Â¡|Ã¢\s*Å¾/g, '”')
            .replace(/Ã¢â‚¬Å“/g, '“')
            .replace(/Ã¢â‚¬[â€\?]/g, '”')
            .replace(/Ã¢â‚¬Ëœ/g, '‘')
            .replace(/Ã¢â‚¬â„¢/g, '’')
            .replace(/Ã¢â‚¬Â¦/g, '…')
            .replace(/Ã¢â‚¬â€/g, '—')
            .replace(/Ã¢â‚¬â€œ/g, '–')
            .replace(/Ã¢â„¢Âª/g, '♪')
            .replace(/Ã¢â„¢Â«/g, '♫')
            .replace(/Ã¢Ëœâ€¦/g, '★')
            .replace(/Ã¢Ëœâ€ /g, '☆')
            .replace(/Ã¢â„¢Â¥/g, '♥')
            .replace(/\bÃ¢\s+(?=[💥💖💗💜💙💚💓😊😂😀🔥🎉👍✔✓✨”"“‘'…—–♪♫★☆♥])/g, '');

        // Hybrid sanitizer (dialogue vs lyrics + full CAPSLOCK support)
        // [MALAY-SANITIZER-SET-ASIDE 2026-11-08 — Mandat Owner]
        // Sanitizer "hybrid" Melayu (pronoun/zarf/pinjaman/singkatan SMS)
        // DIKETEPIKAN daripada laluan runtime. Blok eksperimen ini berjalan
        // tanpa syarat bahasa, jadi ia menimpa output untuk SEMUA bahasa
        // sasaran — ia merosakkan Bahasa Indonesia ("kamu" → "awak") dan
        // MEMASUKKAN perkataan Melayu ke dalam terjemahan bukan-Melayu.
        // Kod asal kekal di sini (tidak dihapus) dan dikawal oleh flag
        // MALAY_HYBRID_SANITIZER_ENABLED; senarai merah yang boleh diaktifkan
        // semula secara sedar berada di
        // src/services/utils/malayHybridSanitizer.js.
        // Kontrak semasa: output AI dikekalkan seperti yang ditulis model.
        // ============================================================================
        // Flag tunggal untuk mengawal blok sanitizer Melayu (lihat catatan di atas).
        if (MALAY_HYBRID_SANITIZER_ENABLED) {
            cleaned = cleaned
                .split('\n')
                .map((line) => {
                    const isMusicLine = /[♫♪♬♩🎵🎶]/.test(line);

                    // 1. Pronouns (dialogue only; preserve lyrics)
                    if (!isMusicLine) {
                        line = line
                            // Penyeragaman "dia orang" / "diorang" -> "mereka"
                            .replace(/\bdia orang\b/g, 'mereka')
                            .replace(/\bDia orang\b/g, 'Mereka')
                            .replace(/\bDIA ORANG\b/g, 'MEREKA')
                            .replace(/\bdiorang\b/g, 'mereka')
                            .replace(/\bDiorang\b/g, 'Mereka')
                            .replace(/\bDIORANG\b/g, 'MEREKA')
                            .replace(/\bakulah\b/g, 'sayalah')
                            .replace(/\bAkulah\b/g, 'Sayalah')
                            .replace(/\bAKULAH\b/g, 'SAYALAH')
                            .replace(/\bkaulah\b/g, 'awaklah')
                            .replace(/\bKaulah\b/g, 'Awaklah')
                            .replace(/\bKAULAH\b/g, 'AWAKLAH')
                            .replace(/\bengkaulah\b/g, 'awaklah')
                            .replace(/\bEngkaulah\b/g, 'Awaklah')
                            .replace(/\bENGKAULAH\b/g, 'AWAKLAH')
                            .replace(/\bkamulah\b/g, 'awaklah')
                            .replace(/\bKamulah\b/g, 'Awaklah')
                            .replace(/\bKAMULAH\b/g, 'AWAKLAH')
                            .replace(/\bandalah\b/g, 'awaklah')
                            .replace(/\bAndalah\b/g, 'Awaklah')
                            .replace(/\bANDALAH\b/g, 'AWAKLAH')
                            .replace(/\baku\b/g, 'saya')
                            .replace(/\bAku\b/g, 'Saya')
                            .replace(/\bAKU\b/g, 'SAYA')
                            .replace(/\bkau\b/g, 'awak')
                            .replace(/\bKau\b/g, 'Awak')
                            .replace(/\bKAU\b/g, 'AWAK')
                            .replace(/\bengkau\b/g, 'awak')
                            .replace(/\bEngkau\b/g, 'Awak')
                            .replace(/\bENGKAU\b/g, 'AWAK')
                            .replace(/\bkamu\b/g, 'awak')
                            .replace(/\bKamu\b/g, 'Awak')
                            .replace(/\bKAMU\b/g, 'AWAK')
                            .replace(/\banda\b/g, 'awak')
                            .replace(/\bAnda\b/g, 'Awak')
                            .replace(/\bANDA\b/g, 'AWAK');
                    }

                    // 2. Particles & demonstratives
                    line = line
                        .replace(/\bni\b/g, 'ini')
                        .replace(/\bNi\b/g, 'Ini')
                        .replace(/\bNI\b/g, 'INI')
                        .replace(/\bnilah\b/g, 'inilah')
                        .replace(/\bNilah\b/g, 'Inilah')
                        .replace(/\bNILAH\b/g, 'INILAH')
                        .replace(/\btulah\b/g, 'itulah')
                        .replace(/\bTulah\b/g, 'Itulah')
                        .replace(/\bTULAH\b/g, 'ITULAH')
                        .replace(/\btu\b/g, 'itu')
                        .replace(/\bTu\b/g, 'Itu')
                        .replace(/\bTU\b/g, 'ITU')
                        .replace(/\bje\b/g, 'saja')
                        .replace(/\bJe\b/g, 'Saja')
                        .replace(/\bJE\b/g, 'SAJA')
                        .replace(/\bjap\b/g, 'sekejap')
                        .replace(/\bJap\b/g, 'Sekejap')
                        .replace(/\bJAP\b/g, 'SEKEJAP')
                        .replace(/\bla\b/g, 'lah')
                        .replace(/\bLa\b/g, 'Lah')
                        .replace(/\bLA\b/g, 'LAH')

                        // 3. Loanwords & standardization
                        // Normalize "okay" variants
                        .replace(/\bokeylah\b/g, 'okaylah')
                        .replace(/\bOkeylah\b/g, 'Okaylah')
                        .replace(/\bOKEYLAH\b/g, 'OKAYLAH')
                        .replace(/\bokelah\b/g, 'okaylah')
                        .replace(/\bOkelah\b/g, 'Okaylah')
                        .replace(/\bOKELAH\b/g, 'OKAYLAH')
                        .replace(/\boklah\b/g, 'okaylah')
                        .replace(/\bOklah\b/g, 'Okaylah')
                        .replace(/\bOKLAH\b/g, 'OKAYLAH')
                        .replace(/\bokey\b/g, 'okay')
                        .replace(/\bOkey\b/g, 'Okay')
                        .replace(/\bOKEY\b/g, 'OKAY')
                        .replace(/\boke\b/g, 'okay')
                        .replace(/\bOke\b/g, 'Okay')
                        .replace(/\bOKE\b/g, 'OKAY')
                        .replace(/\bok\b/g, 'okay')
                        .replace(/\bOk\b/g, 'Okay')
                        .replace(/\bOK\b/g, 'OKAY')

                        // Normalize "hello" variants (helo/halo -> hello)
                        .replace(/\bhelo\b/g, 'hello')
                        .replace(/\bHelo\b/g, 'Hello')
                        .replace(/\bHELO\b/g, 'HELLO')
                        .replace(/\bhalo\b/g, 'hello')
                        .replace(/\bHalo\b/g, 'Hello')
                        .replace(/\bHALO\b/g, 'HELLO')

                        // 4. SMS-style abbreviations
                        // Sebab (because)
                        .replace(/\bsbb\b/g, 'sebab')
                        .replace(/\bSbb\b/g, 'Sebab')
                        .replace(/\bSBB\b/g, 'SEBAB')
                        // Untuk (for)
                        .replace(/\butk\b/g, 'untuk')
                        .replace(/\bUtk\b/g, 'Untuk')
                        .replace(/\bUTK\b/g, 'UNTUK')
                        // Tapi (but)
                        .replace(/\btp\b/g, 'tapi')
                        .replace(/\bTp\b/g, 'Tapi')
                        .replace(/\bTP\b/g, 'TAPI')
                        // Kalau (if)
                        .replace(/\bklu\b/g, 'kalau')
                        .replace(/\bKlu\b/g, 'Kalau')
                        .replace(/\bKLU\b/g, 'KALAU')
                        // Dengan (with)
                        .replace(/\bdgn\b/g, 'dengan')
                        .replace(/\bDgn\b/g, 'Dengan')
                        .replace(/\bDGN\b/g, 'DENGAN')
                        // Yang (which/that)
                        .replace(/\byg\b/g, 'yang')
                        .replace(/\bYg\b/g, 'Yang')
                        .replace(/\bYG\b/g, 'YANG')
                        // Dekat (near)
                        .replace(/\bkat\b/g, 'dekat')
                        .replace(/\bKat\b/g, 'Dekat')
                        .replace(/\bKAT\b/g, 'DEKAT')
                        .replace(/\bdkt\b/g, 'dekat')
                        .replace(/\bDkt\b/g, 'Dekat')
                        .replace(/\bDKT\b/g, 'DEKAT')
                        .replace(/\bkt\b/g, 'dekat')
                        .replace(/\bKt\b/g, 'Dekat')
                        .replace(/\bKT\b/g, 'DEKAT');

                    return line;
                })
                .join('\n');
        }

        // 6. [MARKUP-INTEGRITY PHASE 1] Valuasi STRUKTUR PENUH slot, kemudian
        //    M1 (ordered stack): tag yang terbuka pada '\n' ditutup sebelum
        //    break dan dibuka semula selepasnya (susunan asal). Markup rosak
        //    (misnest / orphan closer / unmatched opener) TIDAK disentuh —
        //    hanya dilaporkan. M2 (auto-close opener yatim) dimatikan: ia
        //    memulihkan sintaks, bukan skop format.
        // [F3/F4 2026-12-14] Dua pertanyaan berasingan: `valid` (struktur tag
        // disokong utuh) dan `normalizable` (selamat untuk M1 — tiada tag
        // tidak disokong). Markup tidak disokong/rosak tidak dinormalkan.
        const rawCleaned = cleaned;
        const markupReport = classifyMarkup(cleaned);
        if (markupReport.normalizable) {
            cleaned = serializeMultilineTags(cleaned);
            // Semakan sendiri M1: serialisasi mesti mengekalkan tag teratur
            // pada setiap baris. Perubahan tag yang dijana M1 sendiri BUKAN
            // pelanggaran model dan tidak dilaporkan sebagai satu.
            if (!serializationPreservesFormatting(rawCleaned, cleaned)) {
                this._recordMarkupDiagnostic('m1_serialization_mismatch', {});
                cleaned = rawCleaned;
            }
        }
        for (const finding of markupReport.findings) {
            this._recordMarkupDiagnostic(finding.kind, { tag: finding.tag, line: finding.line });
        }

        // [MARKUP-INTEGRITY PHASE 1] Diff struktural sumber ↔ output:
        // `tag_sequence_differs` hanya bila urutan token tag berubah;
        // `break_tag_relationship_differs` bila kedalaman tag pada setiap
        // break berbeza (cth. D3: <i>A [br] B</i> → <i>A</i> [br] B). Kedua-dua
        // pemerhatian struktural — bukan pelanggaran semantik, tiada repair.
        // [F3 2026-12-14] Diff struktural dibuat terhadap respons MENTAH
        // (sebelum serialisasi), supaya tag close/reopen yang ditambah M1
        // tidak dikira sebagai perubahan urutan tag oleh model.
        if (typeof sourceText === 'string' && sourceText.length > 0) {
            const md = diffMarkup(sourceText, rawCleaned);
            if (md.tagSequenceDiffers) this._recordMarkupDiagnostic('tag_sequence_differs', md);
            else if (md.breakTagRelationshipDiffers) {
                this._recordMarkupDiagnostic('break_tag_relationship_differs', md);
            }
        }

        // 7. Neutralize toxic symbols
        cleaned = cleaned.replace(/<(?=[\s\d])/g, '&lt;');

        // 8. Normalize line endings (CRLF → LF) & drop dangling empty lines
        cleaned = cleaned
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean) // Remove empty lines inside or at edges
            .join('\n');

        // 9. RTL formatting (when target language is right-to-left)
        if (this.isRtlTarget) {
            cleaned = wrapRtlText(cleaned);
        }

        return cleaned;
    }

    /**
     * Remove timecodes/timeranges from arbitrary text (defensive post-clean)
     */
    sanitizeTimecodes(text) {
        let cleaned = String(text || '').trim();

        // Backup: strip numeric prefix hallucination (defense-in-depth)
        // Final net if cleanTranslatedText misses one.
        cleaned = cleaned.replace(/^\s*\d+\s*[>.]\s*/, '').trim();

        // Full-line time ranges with various separators (optional milliseconds)
        const rangeLine =
            /^(?:\s*)\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?\s*(?:-->|–>|—>|->|→|to)\s*\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?(?:\s*)$/gm;
        cleaned = cleaned.replace(rangeLine, '');

        // Inline time ranges
        const rangeInline =
            /\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?\s*(?:-->|–>|—>|->|→|to)\s*\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?/g;
        cleaned = cleaned.replace(rangeInline, '').trim();

        // Standalone full-line timestamps (with or without ms)
        const tsLine = /^(?:\s*)\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?(?:\s*)$/gm;
        cleaned = cleaned.replace(tsLine, '');

        // Bracketed/parenthesized timestamps
        const bracketedTs = /[\[(]\s*\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?\s*[\])]/g;
        cleaned = cleaned.replace(bracketedTs, '');

        // Normalize line endings and collapse blanks
        cleaned = cleaned.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        cleaned = cleaned
            .split('\n')
            .map((l) => l.trimEnd())
            .filter((l) => l.trim().length > 0)
            .join('\n')
            .trim();

        return cleaned;
    }

    /**
     * Estimate token count with a safe fallback when provider doesn't expose it.
     * [PROMPT-SLIM 2026-09-30] Prefers real BPE tokenization (gpt-tokenizer,
     * already a dependency) over the chars/3 and chars/4 heuristics, which
     * overestimate Latin prose by ~30-40% and trigger needless auto-chunking.
     * CJK/emoji weighting is preserved via the provider heuristic as fallback.
     */
    safeEstimateTokens(text) {
        const content = String(text || '');
        if (typeof this.gemini?.estimateTokenCount === 'function') {
            try {
                const tokens = this.gemini.estimateTokenCount(content);
                if (Number.isFinite(tokens)) {
                    return tokens;
                }
            } catch (err) {
                log.debug(() => ['[TranslationEngine] Token estimate failed, using fallback:', err.message]);
            }
        }
        // Real BPE count when the tokenizer is loadable (lazy, one-time).
        if (!TranslationEngine._bpeCountTokens) {
            try {
                // eslint-disable-next-line global-require
                TranslationEngine._bpeCountTokens = require('gpt-tokenizer').countTokens;
            } catch (_) {
                TranslationEngine._bpeCountTokens = false; // not available — permanent fallback
            }
        }
        if (TranslationEngine._bpeCountTokens) {
            try {
                const bpe = TranslationEngine._bpeCountTokens(content);
                if (Number.isFinite(bpe)) return bpe;
            } catch (_) {
                /* fall through to heuristic */
            }
        }
        // Rough heuristic: ~4 characters per token
        return Math.max(1, Math.ceil(content.length / 4));
    }

    /**
     * Check if batch entries are cached
     */
    checkBatchCache(batch, targetLanguage, customPrompt) {
        if (!CACHE_TRANSLATIONS) {
            return { allCached: false, entries: [] };
        }

        const cachedEntries = [];
        let cacheHits = 0;

        for (const entry of batch) {
            const cached = this.getCachedEntry(entry.text, targetLanguage, customPrompt);
            if (cached) {
                // Fix #2: Include timecode from original entry so cache results match expected structure
                cachedEntries.push({ index: entry.id - 1, text: cached, timecode: entry.timecode });
                cacheHits++;
            } else {
                cachedEntries.push(null);
            }
        }

        const allCached = cacheHits === batch.length;
        return { allCached, entries: allCached ? cachedEntries : [] };
    }

    /**
     * Get cached entry translation
     */
    getCachedEntry(sourceText, targetLanguage, customPrompt) {
        if (!CACHE_TRANSLATIONS) return null;

        const key = this.createCacheKey(sourceText, targetLanguage, customPrompt);
        return entryCache.get(key) || null;
    }

    /**
     * Cache an entry translation
     */
    cacheEntry(sourceText, targetLanguage, translatedText, customPrompt) {
        if (!CACHE_TRANSLATIONS) return;

        // Enforce cache size limit (LRU eviction)
        if (entryCache.size >= MAX_ENTRY_CACHE_SIZE) {
            const evictionCount = Math.floor(MAX_ENTRY_CACHE_SIZE * 0.1);
            const keysToDelete = Array.from(entryCache.keys()).slice(0, evictionCount);
            for (const key of keysToDelete) {
                entryCache.delete(key);
            }
        }

        const key = this.createCacheKey(sourceText, targetLanguage, customPrompt);
        entryCache.set(key, translatedText);
    }

    /**
     * Create cache key for an entry
     */
    createCacheKey(sourceText, targetLanguage, customPrompt) {
        const normalized = sourceText.trim().toLowerCase();
        const promptHash = customPrompt
            ? crypto.createHash('md5').update(customPrompt).digest('hex').substring(0, 8)
            : 'default';
        const hash = crypto.createHash('md5').update(`${normalized}:${targetLanguage}:${promptHash}`).digest('hex');
        return hash;
    }

    /**
     * Clear entry cache
     */
    clearCache() {
        entryCache.clear();
        log.debug(() => '[TranslationEngine] Entry cache cleared');
    }

    /**
     * Get cache statistics
     */
    getCacheStats() {
        return {
            size: entryCache.size,
            maxSize: MAX_ENTRY_CACHE_SIZE
        };
    }
}

module.exports = TranslationEngine;
