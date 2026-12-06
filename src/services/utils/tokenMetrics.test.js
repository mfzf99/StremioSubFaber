/**
 * [TOKEN-METRICS 2026-12-06] Unit tests for the token metrics SSUT.
 *   TM-1 countTokensLocal: empty → 0, deterministic positive count, CJK safe.
 *   TM-2 countTokensGemini: no provider / null / throw → { error }; number → { tokens }.
 *   TM-2b pure countTokensForText is preferred over the default-prompt path, and
 *         the TranslationProviderFactory wrapper (this.primary) is unwrapped.
 *   TM-6 empty/whitespace text counts 0 without an API call.
 * All tests are hermetic: no Python, no network, no real API key.
 *   TM-4 last-run usage: recorded verbatim, missing fields default to 0, reset.
 */

const test = require('node:test');
const assert = require('node:assert');

const {
    countTokensLocal,
    countTokensGemini,
    recordLastRunUsage,
    lastRunMetrics,
    __resetLastRunForTests
} = require('./tokenMetrics');

test('TM-1: countTokensLocal — kosong 0, teks memberi kiraan positif deterministik', () => {
    assert.equal(countTokensLocal(''), 0);
    assert.equal(countTokensLocal(null), 0);
    const a = countTokensLocal('Hello there, captain.');
    const b = countTokensLocal('Hello there, captain.');
    assert.ok(Number.isInteger(a) && a > 0, `kiraan positif: ${a}`);
    assert.equal(a, b, 'deterministik');
    const cjk = countTokensLocal('彼女は昨日、友達と映画を見に行った。');
    assert.ok(Number.isInteger(cjk) && cjk > 0, `CJK selamat: ${cjk}`);
});

test('TM-2: countTokensGemini — provider tiada/null/throw → error; nombor → tokens', async () => {
    assert.deepEqual(await countTokensGemini(null, 'x', 'Malay'), { error: 'count_tokens_unavailable' });
    assert.deepEqual(await countTokensGemini({ countTokensForTranslation: async () => null }, 'x', 'Malay'), {
        error: 'count_tokens_unavailable'
    });
    assert.deepEqual(
        await countTokensGemini(
            {
                countTokensForTranslation: async () => {
                    throw new Error('boom');
                }
            },
            'x',
            'Malay'
        ),
        { error: 'boom' }
    );
    assert.deepEqual(await countTokensGemini({ countTokensForTranslation: async () => 42 }, 'x', 'Malay'), {
        tokens: 42
    });
});

test('TM-2b: countTokensGemini menggunakan countTokensForText TULEN bila ada (bukan prompt lalai)', async () => {
    const calls = [];
    const provider = {
        countTokensForText: async (text) => {
            calls.push(['text', text]);
            return 2;
        },
        countTokensForTranslation: async () => {
            calls.push(['translation']);
            return 137;
        }
    };
    assert.deepEqual(await countTokensGemini(provider, 'Hello world', 'Malay'), { tokens: 2 });
    assert.deepEqual(calls, [['text', 'Hello world']], 'laluan tulen sahaja digunakan');
    // Wrapper TranslationProviderFactory: medan utama ialah this.primary.
    const wrapped = {
        primary: { countTokensForText: async () => 7 },
        countTokensForTranslation: async () => 999
    };
    assert.deepEqual(await countTokensGemini(wrapped, 'Hello', 'Malay'), { tokens: 7 });
});

// TM-6..TM-8: kontrak countTokens penuh.
// (Menggantikan TM-3/TM-5 lama yang menguji LocalTokenizer yang dibuang.)
test('TM-6: countTokensGemini — kosong 0 sifar panggilan; bukan kosong guna laluan tulen', async () => {
    const calls = [];
    const provider = {
        countTokensForText: async (text) => {
            calls.push(text);
            return 5;
        },
        countTokensForTranslation: async () => {
            calls.push('translation-path');
            return 137;
        }
    };
    assert.deepEqual(await countTokensGemini(provider, '', 'Malay'), { tokens: 0 });
    assert.deepEqual(await countTokensGemini(provider, '   \n ', 'Malay'), { tokens: 0 });
    assert.deepEqual(calls, [], 'tiada panggilan API untuk teks kosong');
    assert.deepEqual(await countTokensGemini(provider, 'Hello', 'Malay'), { tokens: 5 });
    assert.deepEqual(calls, ['Hello'], 'laluan tulen sahaja digunakan, bukan prompt lalai');
});

test('TM-7: countTokensGemini — wrapper primary, fallback translation, null dan throw', async () => {
    // Wrapper factory: kiraan diambil dari this.primary.
    const wrapped = {
        primary: { countTokensForText: async () => 7 },
        countTokensForTranslation: async () => 999
    };
    assert.deepEqual(await countTokensGemini(wrapped, 'Hello', 'Malay'), { tokens: 7 });
    // Tiada kaedah tulen → fallback ke countTokensForTranslation.
    const legacy = {
        countTokensForTranslation: async (text, lang, prompt) => {
            assert.equal(lang, 'Malay');
            assert.equal(prompt, null);
            return 11;
        }
    };
    assert.deepEqual(await countTokensGemini(legacy, 'Hello', 'Malay'), { tokens: 11 });
    // Provider memulangkan null → unavailable.
    assert.deepEqual(await countTokensGemini({ countTokensForText: async () => null }, 'Hello', 'Malay'), {
        error: 'count_tokens_unavailable'
    });
    // Provider melempar → mesej ralat asal, fail-open.
    assert.deepEqual(
        await countTokensGemini(
            {
                countTokensForText: async () => {
                    throw new Error('API_KEY_INVALID');
                }
            },
            'Hello',
            'Malay'
        ),
        { error: 'API_KEY_INVALID' }
    );
    // Tiada provider langsung.
    assert.deepEqual(await countTokensGemini(null, 'Hello', 'Malay'), { error: 'count_tokens_unavailable' });
});

test('TM-4: last-run usage direkod verbatim, medan hilang → 0, reset', () => {
    __resetLastRunForTests();
    assert.equal(lastRunMetrics(), null);
    recordLastRunUsage(
        {
            promptTokenCount: 1948,
            candidatesTokenCount: 320,
            thoughtsTokenCount: 15,
            cachedContentTokenCount: 0,
            totalTokenCount: 2283
        },
        { model: 'gemini-2.5-flash', at: 123 }
    );
    assert.deepEqual(lastRunMetrics(), {
        model: 'gemini-2.5-flash',
        at: 123,
        promptTokenCount: 1948,
        candidatesTokenCount: 320,
        thoughtsTokenCount: 15,
        cachedContentTokenCount: 0,
        totalTokenCount: 2283
    });
    recordLastRunUsage({ promptTokenCount: 'abc' });
    const partial = lastRunMetrics();
    assert.equal(partial.promptTokenCount, 0, 'nilai bukan nombor → 0');
    assert.equal(partial.thoughtsTokenCount, 0, 'medan hilang → 0');
    recordLastRunUsage(null);
    assert.equal(lastRunMetrics().promptTokenCount, 0, 'null usage tidak mengubah rekod');
    __resetLastRunForTests();
    assert.equal(lastRunMetrics(), null);
});
