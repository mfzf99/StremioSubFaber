/**
 * [TOKEN-METRICS 2026-12-06 - Mandat Owner] SSUT untuk kiraan token:
 *   - countTokensLocal(text)   : gpt-tokenizer (BPE OpenAI) - percuma, offline,
 *                                ANGGARAN (bukan tokenizer Gemini).
 *   - countTokensGemini(provider, text, targetLanguage)
 *                              : countTokens REST rasmi Gemini (PERCUMA, tepat).
 *                                Kunci API datang dari medan panel per-request
 *                                (sessionStorage pelayar) atau provider server.
 *   - lastRunMetrics() / recordLastRunUsage(usage, meta)
 *                              : rekod usageMetadata terakhir (promptTokenCount,
 *                                candidatesTokenCount, thoughtsTokenCount) untuk
 *                                paparan R&D sandbox.
 *
 * Setiap fungsi fail-open: ralat dikembalikan sebagai { error } atau null,
 * tidak pernah melempar ke laluan terjemahan.
 */

'use strict';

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
 * inferens). Provider mesti menyediakan countTokensForText() atau
 * countTokensForTranslation().
 * @param {object} provider - GeminiService atau provider wrapper
 * @param {string} text
 * @param {string} targetLanguage
 * @returns {Promise<{tokens:number}|{error:string}>}
 */
async function countTokensGemini(provider, text, targetLanguage) {
    // Teks kosong = 0 token; tiada panggilan API diperlukan.
    if (!String(text ?? '').trim()) return { tokens: 0 };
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
    countTokensLocal,
    countTokensGemini,
    recordLastRunUsage,
    lastRunMetrics,
    __resetLastRunForTests
};
