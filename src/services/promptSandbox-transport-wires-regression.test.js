/**
 * TRANSPORT / PROVIDER lane wire audit (v3.50.0).
 *
 * Forensik: memandu provider transport SEBENAR (GeminiService,
 * OpenAICompatibleProvider, AnthropicProvider); HANYA lapisan axios dimock;
 * setiap wayar muktamad ditangkap sebelum keluar ke rangkaian.
 *
 *   T1  ketiga-tiga transport membahagi sempadan: system/user berasingan,
 *       sentinel TIDAK pernah bocor ke wayar
 *   T2  Gemini: systemInstruction top-level, contents[0] role user, sifar
 *       giliran model praisi (prefill-purge)
 *   T3  OpenAI: messages[0] system, satu giliran user, sifar assistant
 *   T4  Anthropic: system akar string, data-first <subtitle_input> SEKALI,
 *       idempoten bila data sudah dibalut, sifar prefill
 *   T5  prompt tanpa sempadan (legasi) tidak dipecah dan tidak dirosakkan
 *   T6  retry diagnostics: blok sebelum anchor bila anchor wujud;
 *       TANPA anchor ia mendahului prompt (tingkah laku lalai, dipin)
 *   T7  retry diagnostics: sifar blok bila tiada finding sah
 *   T8  verified slots: entri tidak terjejas dikekalkan verbatim
 *   T9  SSE: hujung [DONE] tidak dihantar sebagai teks terjemahan
 *   T10 kunci API tidak pernah muncul dalam URL atau body
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const axios = require('axios');

const GeminiService = require('./gemini');
const OpenAICompatibleProvider = require('./providers/openaiCompatible');
const AnthropicProvider = require('./providers/anthropic');
const { SUBFABER_PROMPT_BOUNDARY, splitStructuredPrompt } = require('./utils/structuredPrompt');
const { injectRetryDiagnostics, buildRetryDiagnosticBlock } = require('./utils/retryDiagnostics');

const captured = [];
const realPost = axios.post;
const realGet = axios.get;
axios.get = async () => {
    throw new Error('network disabled in transport audit');
};
axios.post = async (url, body, config = {}) => {
    captured.push({ url: String(url), headers: config.headers || {}, body });
    const target = String(url);
    if (target.includes(':generateContent')) {
        return {
            data: {
                candidates: [{ content: { parts: [{ text: '<answer>\n<s id="1">Hai.</s>\n</answer>' }] } }],
                usageMetadata: {}
            }
        };
    }
    if (target.includes(':streamGenerateContent')) {
        const stream = new PassThrough();
        stream.write(
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '<answer>\n<s id="1">Hai.</s>' }] } }] })}\n\n`
        );
        stream.write('data: [DONE]\n\n');
        stream.end();
        return { data: stream };
    }
    if (target.includes('/messages')) {
        return { data: { content: [{ type: 'text', text: '<answer>\n<s id="1">Hai.</s>\n</answer>' }] } };
    }
    if (target.includes('/chat/completions') && config.responseType === 'stream') {
        const stream = new PassThrough();
        stream.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: '<answer>\n<s id="1">Hai.</s>' } }] })}\n\n`
        );
        stream.write('data: [DONE]\n\n');
        stream.end();
        return { data: stream };
    }
    if (target.includes('/chat/completions')) {
        return { data: { choices: [{ message: { content: '<answer>\n<s id="1">Hai.</s>\n</answer>' } }] } };
    }
    return { data: {} };
};

test.after(() => {
    axios.post = realPost;
    axios.get = realGet;
});

function resetCapture() {
    captured.length = 0;
}

const PROMPT = `STATIC SYSTEM INSTRUCTIONS\n\n${SUBFABER_PROMPT_BOUNDARY}\n\n<input>\n<s id="1">Hello.</s>\n</input>\n\nBegin your output with the <answer> block, starting with the first entry <s id="1">.`;

function makeGemini() {
    return new GeminiService('AIzaSyTransportAuditFakeKey00000', 'gemini-2.5-flash', { maxRetries: 0 });
}
function makeOpenAI() {
    return new OpenAICompatibleProvider({
        apiKey: 'sk-transport-audit-fake',
        baseUrl: 'https://api.transport.test/v1',
        model: 'kimi-k3',
        providerName: 'openai',
        maxRetries: 0
    });
}
function makeAnthropic() {
    return new AnthropicProvider({
        apiKey: 'sk-ant-api03-transport-fake',
        baseUrl: 'https://api.anthropic.transport.test/v1',
        model: 'claude-sonnet-4',
        providerName: 'anthropic',
        enableJsonOutput: false,
        maxRetries: 0
    });
}

const json = (o) => JSON.stringify(o);

// ── T1: split + no sentinel leak on all three transports ────────────────
test('T1: all three transports split the boundary and never leak the sentinel onto the wire', async () => {
    const cases = [
        { name: 'gemini', provider: makeGemini(), match: ':generateContent' },
        { name: 'openai', provider: makeOpenAI(), match: '/chat/completions' },
        { name: 'anthropic', provider: makeAnthropic(), match: '/messages' }
    ];
    for (const { name, provider, match } of cases) {
        resetCapture();
        await provider.translateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT);
        const record = captured.find((r) => r.url.includes(match) && !r.url.includes(':stream'));
        assert.ok(record, `${name}: request ditangkap`);
        assert.ok(!json(record.body).includes(SUBFABER_PROMPT_BOUNDARY), `${name}: sentinel tidak bocor`);
        // Teks statik dihantar SEKALI sahaja: milik saluran system, bukan
        // diduplikasi ke dalam user content.
        const bodyText = json(record.body);
        assert.equal(
            bodyText.split('STATIC SYSTEM INSTRUCTIONS').length - 1,
            1,
            `${name}: arahan statik dihantar tepat sekali (system sahaja)`
        );
        const userText =
            name === 'gemini'
                ? record.body.contents?.[0]?.parts?.[0]?.text || ''
                : name === 'openai'
                  ? record.body.messages?.find((m) => m.role === 'user')?.content || ''
                  : record.body.messages?.[0]?.content || '';
        assert.ok(
            !String(userText).includes('STATIC SYSTEM INSTRUCTIONS'),
            `${name}: arahan statik bukan dalam user data`
        );
    }
});

// ── T2: Gemini prefill-purge ──────────────────────────────────────────
test('T2: Gemini sends systemInstruction top-level and a single user turn (zero prefill)', async () => {
    resetCapture();
    await makeGemini().translateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT);
    const { body } = captured.find((r) => r.url.includes(':generateContent'));
    assert.ok(body.systemInstruction?.parts?.[0]?.text, 'systemInstruction top-level');
    assert.equal(body.contents.length, 1, 'satu giliran');
    assert.equal(body.contents[0].role, 'user', 'giliran user');
    assert.ok(!json(body.contents).includes('"role":"model"'), 'sifar giliran model');
});

// ── T3: OpenAI messages ──────────────────────────────────────────────
test('T3: OpenAI sends a system message first and one user turn, no assistant prefill', async () => {
    resetCapture();
    await makeOpenAI().translateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT);
    const { body } = captured.find((r) => r.url.includes('/chat/completions'));
    assert.equal(body.messages[0].role, 'system', 'mesej system dahulu');
    assert.equal(body.messages.filter((m) => m.role === 'user').length, 1, 'satu giliran user');
    assert.ok(!body.messages.some((m) => m.role === 'assistant'), 'sifar assistant prefill');
});

// ── T4: Anthropic envelope ───────────────────────────────────────────
test('T4: Anthropic keeps the system at the root, wraps data once, and is idempotent', async () => {
    const provider = makeAnthropic();
    resetCapture();
    await provider.translateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT);
    const first = captured.find((r) => r.url.includes('/messages'));
    assert.equal(typeof first.body.system, 'string', 'system akar string');
    const firstUser = first.body.messages[0].content;
    assert.ok(firstUser.startsWith('<subtitle_input>'), 'data-first');
    assert.equal(firstUser.split('<subtitle_input>').length - 1, 1, 'satu envelope');
    assert.ok(!first.body.messages.some((m) => m.role === 'assistant'), 'sifar prefill');

    // Idempoten: data yang sudah dibalut tidak dibalut semula.
    resetCapture();
    const wrapped = `${SUBFABER_PROMPT_BOUNDARY}\n\n<subtitle_input>\n<input>\n<s id="1">Hi.</s>\n</input>\n</subtitle_input>`;
    await provider.translateSubtitle('<s id="1">Hi.</s>', 'detected', 'Malay', wrapped);
    const second = captured.find((r) => r.url.includes('/messages'));
    assert.equal(second.body.messages[0].content.split('<subtitle_input>').length - 1, 1, 'tidak dibalut dua kali');
});

// ── T5: legacy no-boundary prompt ─────────────────────────────────────
test('T5: a legacy prompt without the boundary is not split and not damaged', () => {
    const legacy = 'Translate everything into Malay nicely.';
    const parts = splitStructuredPrompt(legacy);
    assert.equal(parts, null, 'prompt legasi tidak dipecah');
    const provider = makeGemini();
    const { userPrompt, systemPrompt } = provider.buildUserPrompt('Hello world', 'Malay', legacy);
    assert.ok(String(systemPrompt).includes('Translate everything into Malay'), 'systemPrompt legasi kekal');
    assert.ok(String(userPrompt).includes('Hello world'), 'subtitle legasi dilayan');
});

// ── T6: retry diagnostics placement ───────────────────────────────────
test('T6: retry diagnostics go before the anchor when one exists; without one they precede the prompt (pinned default)', () => {
    const block = buildRetryDiagnosticBlock({
        findings: [{ type: 'MERGE', ids: [2] }],
        targetLanguage: 'Malay',
        verifiedEntries: [{ id: 1, text: 'Hai.' }]
    });
    const withAnchor = `SYS\n\n${SUBFABER_PROMPT_BOUNDARY}\n\nDATA\n\nBegin your output with the <answer> block, starting with the first entry <s id="1">.`;
    const a = injectRetryDiagnostics(withAnchor, block);
    assert.ok(a.indexOf(block) < a.indexOf('Begin your output'), 'blok sebelum anchor');
    assert.ok(a.indexOf(block) > a.indexOf('DATA'), 'blok selepas data');

    const noAnchor = `SYS\n\n${SUBFABER_PROMPT_BOUNDARY}\n\nDATA ONLY`;
    const b = injectRetryDiagnostics(noAnchor, block);
    // Prompt berstruktur tanpa anchor: system kekal di depan, blok pembaikan
    // di HUJUNG user part (selepas data), bukan mendahului system.
    assert.ok(b.indexOf(block) > b.indexOf('DATA ONLY'), 'tanpa anchor: blok selepas data');
    assert.ok(b.indexOf('SYS') < b.indexOf(block), 'tanpa anchor: system kekal di depan');
    const parts = splitStructuredPrompt(b);
    assert.ok(parts, 'sempadan kekal selepas suntikan');
    assert.ok(!parts.system.includes(block), 'blok tidak berada dalam system lane');
    assert.ok(parts.user.includes(block), 'blok berada dalam user lane');
    // Prompt legasi tanpa sempadan kekal pada tingkah laku asal (prepend).
    const legacy = 'LEGACY PROMPT';
    assert.ok(injectRetryDiagnostics(legacy, block).startsWith(block), 'legasi: prepend kekal');
});

// ── T7: no findings → no block ────────────────────────────────────────
test('T7: no valid finding produces no diagnostic block and the prompt is unchanged', () => {
    assert.equal(buildRetryDiagnosticBlock({ findings: [] }), '', 'tiada finding → blok kosong');
    const prompt = `SYS\n\n${SUBFABER_PROMPT_BOUNDARY}\n\nDATA`;
    assert.equal(injectRetryDiagnostics(prompt, ''), prompt, 'prompt tidak berubah');
});

// ── T8: verified slots verbatim ───────────────────────────────────────
test('T8: unaffected verified entries are kept verbatim in the diagnostic block', () => {
    const block = buildRetryDiagnosticBlock({
        findings: [{ type: 'DROP', ids: [2] }],
        targetLanguage: 'Malay',
        verifiedEntries: [
            { id: 1, text: 'Kekal <i>verbatim</i>.' },
            { id: 2, text: 'Terjejas.' }
        ]
    });
    assert.ok(block.includes('Kekal <i>verbatim</i>.'), 'entri tidak terjejas dikekalkan');
    assert.ok(!block.includes('Terjejas.'), 'entri terjejas tidak diisytihar verified');
});

// ── T9: SSE does not yield [DONE] ─────────────────────────────────────
test('T9: the SSE terminator is never delivered as translation text', async () => {
    const chunks = [];
    const provider = makeOpenAI();
    await provider.streamTranslateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT, (chunk) => {
        if (typeof chunk === 'string') chunks.push(chunk);
    });
    const joined = chunks.join('');
    assert.ok(!joined.includes('[DONE]'), 'hujung SSE tidak menjadi teks');
    assert.ok(!joined.includes('data:'), 'bingkai SSE tidak bocor');
});

// ── T10: fake key never echoed into the wire ──────────────────────────
test('T10: the API key never appears in the URL or the body', async () => {
    for (const [name, provider, match] of [
        ['gemini', makeGemini(), ':generateContent'],
        ['openai', makeOpenAI(), '/chat/completions'],
        ['anthropic', makeAnthropic(), '/messages']
    ]) {
        resetCapture();
        await provider.translateSubtitle('<s id="1">Hello.</s>', 'detected', 'Malay', PROMPT);
        const record = captured.find((r) => r.url.includes(match));
        assert.ok(!record.url.includes('AIzaSy') && !record.url.includes('sk-'), `${name}: kunci tiada dalam URL`);
        assert.ok(
            !json(record.body).includes('AIzaSy') && !json(record.body).includes('sk-transport'),
            `${name}: kunci tiada dalam body`
        );
        assert.ok(
            record.headers['x-goog-api-key'] || record.headers.Authorization || record.headers['x-api-key'],
            `${name}: kunci hanya melalui header`
        );
    }
});
