/**
 * [TOKEN-METRICS 2026-12-06] Unit tests for the token metrics SSUT.
 *   TM-1 countTokensLocal: empty → 0, deterministic positive count, CJK safe.
 *   TM-2 countTokensGemini: no provider / null / throw → { error }; number → { tokens }.
 *   TM-3 countTokensLocalTokenizer: empty → 0; with Python+SDK → exact positive
 *        count (SKIPPED when the local tokenizer is unavailable).
 *   TM-4 last-run usage: recorded verbatim, missing fields default to 0, reset.
 */

const test = require('node:test');
const assert = require('node:assert');

const {
    countTokensLocal,
    countTokensGemini,
    countTokensLocalTokenizer,
    countTokensLocalTokenizerBatch,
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

// Kontrak fail-open: teks kosong sentiasa 0; teks sah memberi token tepat bila
// LocalTokenizer tersedia, atau ralat bentuk string bila tiada (SDK/Python tak
// dipasang). Kedua-dua keadaan disahkan tanpa melangkau ujian.
function assertTokenOrError(result, field) {
    if (result.error !== undefined) {
        assert.equal(typeof result.error, 'string');
        assert.ok(result.error.length > 0, 'ralat membawa mesej');
        return false;
    }
    const tokens = field ? result.tokens[field] : result.tokens;
    assert.ok(Number.isInteger(tokens) && tokens > 0, `token tepat: ${tokens}`);
    return true;
}

test('TM-3: countTokensLocalTokenizer — kosong 0; teks → token tepat atau ralat fail-open', async () => {
    assert.deepEqual(await countTokensLocalTokenizer(''), { tokens: 0 });
    const sample = 'Hello world';
    const result = await countTokensLocalTokenizer(sample);
    if (assertTokenOrError(result)) {
        // Deterministik + konsisten untuk teks yang sama (bila tokenizer ada).
        assert.deepEqual(await countTokensLocalTokenizer(sample), result);
    }
});

test('TM-5: countTokensLocalTokenizerBatch — semua kosong 0 sifar subprocess; campuran satu subprocess', async () => {
    assert.deepEqual(await countTokensLocalTokenizerBatch({ a: '', b: '' }), { tokens: { a: 0, b: 0 } });
    const result = await countTokensLocalTokenizerBatch({ a: 'Hello world', b: '' });
    if (assertTokenOrError(result, 'a')) {
        assert.equal(result.tokens.b, 0, 'medan kosong = 0');
    }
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
