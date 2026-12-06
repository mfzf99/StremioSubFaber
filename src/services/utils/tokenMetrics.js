/**
 * [TOKEN-METRICS 2026-12-06 - Mandat Owner] SSUT untuk kiraan token:
 *   - countTokensLocal(text)   : gpt-tokenizer (BPE OpenAI) - percuma, offline,
 *                                ANGGARAN (bukan tokenizer Gemini).
 *   - countTokensGemini(provider, text, targetLanguage)
 *                              : countTokens REST rasmi Gemini (PERCUMA, tepat).
 *   - countTokensLocalTokenizer(text)
 *                              : LocalTokenizer rasmi Google melalui skrip
 *                                Python scripts/gemini-token-count.py (tepat,
 *                                offline selepas aset HF di-cache).
 *   - lastRunMetrics() / recordLastRunUsage(usage, meta)
 *                              : rekod usageMetadata terakhir (promptTokenCount,
 *                                candidatesTokenCount, thoughtsTokenCount) untuk
 *                                paparan R&D sandbox.
 *
 * Setiap fungsi fail-open: ralat dikembalikan sebagai { error } atau null,
 * tidak pernah melempar ke laluan terjemahan.
 */

'use strict';

const path = require('path');
const { execFile } = require('child_process');

// Laluan skrip Python rasmi (dalam repo supaya UI + ujian berkongsi satu kontrak).
const LOCAL_TOKENIZER_SCRIPT = path.join(__dirname, '..', '..', '..', 'scripts', 'gemini-token-count.py');
const LOCAL_TOKENIZER_TIMEOUT_MS = 30000;

let _bpeCountTokens;

/**
 * Kiraan BPE lokal (gpt-tokenizer). Anggaran, bukan tokenizer Gemini.
 * @param {string} text
 * @returns {number|null}
 */
function countTokensLocal(text) {
    const content = String(text ?? '');
    if (!content) return 0;
    if (_bpeCountTokens === undefined) {
        try {
            _bpeCountTokens = require('gpt-tokenizer').countTokens;
        } catch (_) {
            _bpeCountTokens = false;
        }
    }
    if (!_bpeCountTokens) return null;
    try {
        const tokens = _bpeCountTokens(content);
        return Number.isFinite(tokens) ? tokens : null;
    } catch (_) {
        return null;
    }
}

/**
 * Kiraan tepat melalui countTokens REST Gemini (percuma, tidak makan kuota
 * inferens). Provider mesti menyediakan countTokensForTranslation().
 * @param {object} provider - GeminiService atau provider wrapper
 * @param {string} text
 * @param {string} targetLanguage
 * @returns {Promise<{tokens:number}|{error:string}>}
 */
async function countTokensGemini(provider, text, targetLanguage) {
    // Medan peringkat atas wrapper (TranslationProviderFactory) ialah this.primary.
    const target = provider && provider.primary ? provider.primary : provider;
    if (!target || typeof target !== 'object') {
        return { error: 'count_tokens_unavailable' };
    }
    try {
        let tokens = null;
        if (typeof target.countTokensForText === 'function') {
            // Kiraan TULEN: contents sahaja, tiada prompt lalai/systemInstruction
            // (countTokens REST, percuma).
            tokens = await target.countTokensForText(String(text ?? ''));
        } else if (typeof target.countTokensForTranslation === 'function') {
            // Fallback: laluan lama menyertakan prompt lalai untuk bahasa sasaran.
            tokens = await target.countTokensForTranslation(String(text ?? ''), targetLanguage || 'Malay', null);
        }
        if (Number.isFinite(tokens)) return { tokens };
        return { error: 'count_tokens_unavailable' };
    } catch (err) {
        return { error: err?.message || 'count_tokens_failed' };
    }
}

/**
 * Kiraan tepat offline melalui LocalTokenizer rasmi Google (SDK Python).
 * Skrip membaca teks dari stdin dan mencetak JSON { tokens }.
 * @param {string} text
 * @returns {Promise<{tokens:number}|{error:string}>}
 */
// Nota: countTokensLocalTokenizerBatch ditakrifkan di bawah (function
// declaration - sah untuk dipanggil dari sini).
function countTokensLocalTokenizer(text) {
    const content = String(text ?? '');
    if (!content) return Promise.resolve({ tokens: 0 });
    return countTokensLocalTokenizerBatch({ text: content }).then((result) =>
        Number.isFinite(result.tokens?.text) ? { tokens: result.tokens.text } : { error: result.error }
    );
}

/**
 * Kiraan tepat untuk BEBERAPA medan dalam SATU subprocess (tokenizer dimuat
 * sekali sahaja - muatan aset boleh mengambil puluhan saat).
 * @param {Record<string,string>} texts
 * @returns {Promise<{tokens:Record<string,number>}|{error:string}>}
 */
function countTokensLocalTokenizerBatch(texts) {
    const fields = {};
    for (const [name, value] of Object.entries(texts || {})) fields[name] = String(value ?? '');
    if (Object.keys(fields).length === 0) return Promise.resolve({ tokens: {} });
    if (Object.values(fields).every((value) => !value)) {
        return Promise.resolve({ tokens: Object.fromEntries(Object.keys(fields).map((k) => [k, 0])) });
    }
    const python = process.env.GEMINI_TOKENIZER_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
    // Aset tokenizer (HF_HOME) mesti kekal merentas container: default ke
    // data/hf-cache repo bila env tidak ditetapkan.
    const env = { ...process.env };
    if (!env.HF_HOME) {
        env.HF_HOME = path.join(__dirname, '..', '..', '..', 'data', 'hf-cache');
    }
    return new Promise((resolve) => {
        const child = execFile(
            python,
            [LOCAL_TOKENIZER_SCRIPT],
            { timeout: LOCAL_TOKENIZER_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, env },
            (err, stdout) => {
                if (err) {
                    resolve({
                        error: err.killed ? 'local_tokenizer_timeout' : err.message || 'local_tokenizer_failed'
                    });
                    return;
                }
                try {
                    const parsed = JSON.parse(String(stdout).trim());
                    if (parsed?.error) {
                        resolve({ error: String(parsed.error) });
                        return;
                    }
                    if (parsed?.tokens && typeof parsed.tokens === 'object') {
                        const tokens = {};
                        for (const name of Object.keys(fields)) {
                            const value = parsed.tokens[name];
                            tokens[name] = Number.isFinite(value) ? value : null;
                        }
                        resolve({ tokens });
                        return;
                    }
                    resolve({ error: 'local_tokenizer_invalid_response' });
                } catch (_) {
                    resolve({ error: 'local_tokenizer_invalid_response' });
                }
            }
        );
        if (child?.stdin) {
            child.stdin.write(JSON.stringify({ texts: fields }));
            child.stdin.end();
        }
    });
}

// ── Last-run Gemini usage (usageMetadata) ────────────────────────────────
let _lastRun = null;

/**
 * Rekod usageMetadata terakhir daripada panggilan Gemini sebenar.
 * @param {object} usage - usageMetadata (promptTokenCount, candidatesTokenCount, thoughtsTokenCount, cachedContentTokenCount)
 * @param {{model?:string, at?:number}} [meta]
 */
function recordLastRunUsage(usage, meta = {}) {
    if (!usage || typeof usage !== 'object') return;
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    _lastRun = {
        model: typeof meta.model === 'string' && meta.model ? meta.model : null,
        at: Number.isFinite(meta.at) ? meta.at : Date.now(),
        promptTokenCount: num(usage.promptTokenCount),
        candidatesTokenCount: num(usage.candidatesTokenCount),
        thoughtsTokenCount: num(usage.thoughtsTokenCount || usage.thoughtTokenCount),
        cachedContentTokenCount: num(usage.cachedContentTokenCount),
        totalTokenCount: num(usage.totalTokenCount)
    };
}

/** @returns {object|null} salinan usageMetadata terakhir */
function lastRunMetrics() {
    return _lastRun ? { ..._lastRun } : null;
}

/** Kosongkan rekod last-run (ujian). */
function __resetLastRunForTests() {
    _lastRun = null;
}

module.exports = {
    LOCAL_TOKENIZER_SCRIPT,
    countTokensLocal,
    countTokensGemini,
    countTokensLocalTokenizer,
    countTokensLocalTokenizerBatch,
    countTokensLocalTokenizerBatch,
    recordLastRunUsage,
    lastRunMetrics,
    __resetLastRunForTests
};
