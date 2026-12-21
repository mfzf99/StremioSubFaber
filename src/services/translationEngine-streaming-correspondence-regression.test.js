/**
 * [PHASE 1A STRUCTURAL CONTRACT COMPLETION — Owner mandate 2026-12-14]
 *
 * Red-first coverage for partial streaming source correspondence (Item 5/F6):
 *   1. The half-batch producer must not publish a payload whose `sourceIds`
 *      disagree with the cues it actually serialized (an omitted empty cue).
 *   2. Both streaming consumers must resolve a source entry by its ACTUAL id,
 *      not by an arithmetic offset, so non-contiguous source ids stay aligned.
 *
 * The half-batch test drives the real auto-chunking branch of `translateBatch`;
 * only `safeEstimateTokens` is stubbed, to force that branch. Everything else is
 * production code. Evidence tag: RUNTIME.
 */
const test = require('node:test');
const assert = require('node:assert');
const TranslationEngine = require('./translationEngine');
const { parseSRT, toSRT } = require('../utils/subtitle');

const NL = String.fromCharCode(10);

function batchOf(ids, prefix = 'Source') {
    return ids.map((id, i) => ({
        id,
        timecode: `00:00:0${i + 1},000 --> 00:00:0${i + 2},000`,
        text: `${prefix} ${id}.`
    }));
}

function srtOf(batch) {
    return batch.map((entry, i) => `${i + 1}\n${entry.timecode}\n${entry.text}\n`).join('\n');
}

function answerXml(pairs) {
    return `<answer>\n${pairs.map(([id, text]) => `<s id="${id}">${text}</s>`).join('\n')}\n</answer>`;
}

function chunkingEngine(reply) {
    const provider = {
        translateSubtitle: async () => reply,
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    engine.allowAutoChunking = true;
    // Force the auto-chunking branch: report every batch as too large.
    engine.safeEstimateTokens = () => engine.maxTokensPerBatch + 1;
    return engine;
}

// ---- 1. Half-batch producer: sourceIds must match the emitted cues ------------
test('Half-batch: an omitted empty cue withholds the payload instead of misaligning sourceIds', async () => {
    // First half = source ids 1,2. Slot 1's reply cleans to empty, so the
    // serializer emits ONE cue (slot 2). The old producer reported [1, 2].
    const reply = answerXml([
        [1, '2>'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const engine = chunkingEngine(reply);
    const payloads = [];
    await engine.translateBatch(batchOf([1, 2, 3, 4]), 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });

    const emitted = payloads.filter((p) => p && p.partialSRT);
    emitted.forEach((payload) => {
        const cueCount = (parseSRT(payload.partialSRT) || []).length;
        assert.equal(
            payload.sourceIds.length,
            cueCount,
            `sourceIds must describe exactly the emitted cues: ${JSON.stringify(payload.sourceIds)} vs ${cueCount} cue(s)`
        );
    });
});

test('Half-batch: a payload with a count mismatch is withheld, never delivered', async () => {
    const reply = answerXml([
        [1, '2>'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const engine = chunkingEngine(reply);
    const payloads = [];
    await engine.translateBatch(batchOf([1, 2, 3, 4]), 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });
    // Whatever is delivered must be internally consistent (asserted above). This
    // test pins that no delivered payload carries the stale [1, 2] against one cue.
    const misaligned = payloads.filter((p) => {
        if (!p || !p.partialSRT) return false;
        return p.sourceIds.length !== (parseSRT(p.partialSRT) || []).length;
    });
    assert.deepEqual(misaligned, [], 'no misaligned payload was delivered');
});

// ---- 2. Consumers resolve source entries by ACTUAL id ------------------------
test('Sequential consumer: non-contiguous source ids stay aligned with their own source', () => {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;

    // Source ids are 10 and 30 (non-contiguous). Cue 30 has a speaker marker.
    const batch = [
        { id: 10, timecode: 't10', text: 'Plain ten.' },
        { id: 30, timecode: 't30', text: '- Thirty here.' }
    ];
    const payload = engine.buildStreamingProgress(
        answerXml([
            [10, 'Sepuluh.'],
            [30, '- Tiga puluh di sini.']
        ]),
        batch
    );
    assert.ok(payload, 'payload produced');
    assert.deepEqual(payload.sourceIds, [10, 30]);
    // The consumer cleans each partial cue against its own source. Source 30 has
    // a dialogue marker, so a missing boundary there is reported; source 10 has none.
    const parsed = parseSRT(payload.partialSRT) || [];
    assert.equal(parsed.length, 2, 'two cues emitted');
    assert.equal(parsed[0].text, 'Sepuluh.', 'cue for source 10 keeps its text');
    assert.equal(parsed[1].text, '- Tiga puluh di sini.', 'cue for source 30 keeps its text');
});

test('Sequential consumer: out-of-order partial entries keep their own source text', () => {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    const batch = [
        { id: 1, timecode: 't1', text: 'One.' },
        { id: 2, timecode: 't2', text: 'Two.' },
        { id: 3, timecode: 't3', text: 'Three.' }
    ];
    // Only slot 3 has arrived; it must not be paired with source 1.
    const payload = engine.buildStreamingProgress(answerXml([[3, 'Tiga.']]), batch);
    assert.deepEqual(payload.sourceIds, [3]);
    const parsed = parseSRT(payload.partialSRT) || [];
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].text, 'Tiga.');
});

// ---- 3. The chunk producer withholds a cue-count mismatch --------------------
test('Chunk producer: a serialized cue-count mismatch withholds the payload', () => {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    const batch = [
        { id: 1, timecode: 't1', text: 'One.' },
        { id: 2, timecode: 't2', text: 'Two.' }
    ];
    // Slot 2's partial text cleans to empty, so the serializer drops it while the
    // producer believes two entries were merged.
    const payload = engine.buildStreamingProgress(
        answerXml([
            [1, 'Satu.'],
            [2, '2>']
        ]),
        batch
    );
    assert.equal(payload, null, 'mismatched partial payload is withheld, not delivered');
});

// ---- 4. The PARALLEL consumer resolves sources by actual id ------------------
test('Parallel consumer: non-contiguous source ids are paired with their own source (real callback path)', async () => {
    const { executeParallelTranslation } = require('../utils/parallelTranslation');

    // Source ids 10 and 30 are NOT contiguous, so `batch[globalId - startId]`
    // would pair cue 30 with the wrong entry (index 29 does not exist).
    const entries = [
        { id: 10, timecode: 't10', text: 'Source ten.' },
        { id: 30, timecode: 't30', text: 'Source thirty.' }
    ];

    const cleanedAgainst = [];
    const engine = {
        batchSize: 200,
        enableStreaming: false,
        advancedSettings: {},
        translationStats: { rateLimitErrors: 0, keyRotationRetries: 0 },
        cleanTranslatedText: (text, source) => {
            cleanedAgainst.push({ text, hasSource: source !== undefined && source !== null, source });
            return text;
        },
        cleanSlotWithDiagnostics: (text) => ({ text, diagnostics: [] }),
        maybeRotateKeyForBatch: async () => {},
        prepareContextForBatch: () => ({
            previousContent: [],
            subsequentContent: [],
            previousMemory: [],
            preflight: null
        }),
        translateBatch: async (batch, _lang, _prompt, _idx, _total, _ctx, options) => {
            // Emit one partial payload through the REAL consumer callback.
            await options.onStreamProgress({
                partialSRT: '1\nt10\nSepuluh.\n\n2\nt30\nTiga puluh.\n',
                batchStartId: 10,
                sourceIds: [10, 30],
                currentBatch: 1,
                totalBatches: 1
            });
            return batch.map((entry) => ({ ...entry, text: `Done ${entry.id}.` }));
        }
    };

    const progress = [];
    await executeParallelTranslation(engine, entries, 'Malay', null, async (p) => progress.push(p));

    // Each partial cue must be cleaned against ITS OWN source text. The
    // consumer hands the cleaner the source entry's text, so the observation
    // is (cue text, source text). Non-contiguous ids 10 and 30 would have been
    // paired wrongly by the old arithmetic lookup.
    assert.deepEqual(
        cleanedAgainst,
        [
            { text: 'Sepuluh.', hasSource: true, source: 'Source ten.' },
            { text: 'Tiga puluh.', hasSource: true, source: 'Source thirty.' }
        ],
        'cue 10 -> source 10, cue 30 -> source 30 (resolved by actual id)'
    );
});

// =============================================================================
// [PHASE 1A V3 — Owner approval 2026-12-18, decision D3] Source order is not
// model arrival order. The tests in this block were observed FAILING against
// the V2 code before the correction. The 1..N partial numbering is preserved.
// =============================================================================

function sourceOrderedBatch() {
    // Source order is [30, 10]: cue 30 comes FIRST on screen. Its id is larger,
    // so a sort by id would list cue 10 first.
    return [
        { id: 30, timecode: '00:00:01,000 --> 00:00:02,000', text: 'A' },
        { id: 10, timecode: '00:00:04,000 --> 00:00:06,000', text: 'B' }
    ];
}

function isolatedEngine() {
    const isolated = Object.create(TranslationEngine.prototype);
    isolated.cleanTranslatedText = (text) => text;
    return isolated;
}

test('V3 streaming: source order wins when IDs are nonmonotonic (source [30, 10])', () => {
    const entries = sourceOrderedBatch();
    // The model emitted slot 10 before slot 30.
    const payload = isolatedEngine().buildStreamingProgress('<s id="10">B</s><s id="30">A</s>', entries);
    assert.ok(payload, 'payload produced');
    assert.deepEqual(payload.sourceIds, [30, 10], 'sourceIds follow SOURCE order, not arrival order');
    const partial = payload.partialSRT;
    assert.ok(partial.includes('\nA\n') && partial.includes('\nB\n'));
    assert.ok(partial.indexOf('\nA\n') < partial.indexOf('\nB\n'), 'cue 30 is listed before cue 10');
});

test('V3 streaming: both arrival orders yield the same source-ordered payload', () => {
    const entries = sourceOrderedBatch();
    const first = isolatedEngine().buildStreamingProgress('<s id="10">B</s><s id="30">A</s>', entries);
    const second = isolatedEngine().buildStreamingProgress('<s id="30">A</s><s id="10">B</s>', entries);
    assert.ok(first && second, 'both payloads produced');
    assert.deepEqual(first.sourceIds, second.sourceIds);
    assert.equal(first.partialSRT, second.partialSRT);
});

test('V3 streaming: a gap keeps source order (only the second source cue arrived)', () => {
    const entries = sourceOrderedBatch();
    const payload = isolatedEngine().buildStreamingProgress('<s id="10">B</s>', entries);
    assert.ok(payload, 'payload produced');
    assert.deepEqual(payload.sourceIds, [10], 'the single arrived cue maps to its own id');
    assert.ok(payload.partialSRT.includes('\nB\n'));
});

test('V3 streaming: an empty partial payload is withheld', () => {
    // Slot 30's partial text is empty, so nothing would be serialized.
    const payload = isolatedEngine().buildStreamingProgress('<s id="30"></s>', sourceOrderedBatch());
    assert.equal(payload, null, 'an empty partial is withheld, not delivered');
});

test('V3 streaming: the sequential consumer delivers cues in source order', async () => {
    // Drive the REAL sequential callback in `translateSubtitle`, with the model
    // replying out of source order through a streaming provider.
    const progressEvents = [];
    const onProgress = async (payload) => progressEvents.push(payload);
    const engine = new TranslationEngine(
        {
            translateSubtitle: async () => '<answer>\n<s id="30">A</s>\n<s id="10">B</s>\n</answer>',
            streamTranslateSubtitle: async (_text, _src, _dst, _prompt, onChunk) => {
                // Two chunks: slot 10 first, then slot 30 completes.
                await onChunk('<s id="10">B</s>');
                await onChunk('<s id="10">B</s><s id="30">A</s>');
                return '<answer>\n<s id="30">A</s><s id="10">B</s>\n</answer>';
            },
            estimateTokenCount: () => 10
        },
        'gemini-2.5-flash',
        {},
        { providerName: 'gemini' }
    );
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    engine.enableStreaming = true;

    // Source position 1 carries id 30 ("One."), source position 2 carries id 10
    // ("Two."). Source order is therefore [30, 10], and every partial must list
    // the text of cue 30 before the text of cue 10 although the model emitted
    // slot 10 first.
    const source = '30\n00:00:01,000 --> 00:00:02,000\nOne.\n\n10\n00:00:04,000 --> 00:00:06,000\nTwo.\n';
    const finalSrt = await engine.translateSubtitle(source, 'Malay', null, onProgress, 'English');

    const partials = progressEvents.filter((p) => p.streaming && p.partialSRT);
    assert.ok(partials.length > 0, 'at least one streaming partial was delivered');
    partials.forEach((p) => {
        const texts = (parseSRT(p.partialSRT) || []).map((c) => c.text);
        if (texts.length === 2) assert.deepEqual(texts, ['A', 'B'], 'each two-cue partial lists cue 30 before cue 10');
    });
    assert.ok(
        partials.some((p) => (parseSRT(p.partialSRT) || []).length === 2),
        'a two-cue partial was delivered'
    );
    const finalCues = parseSRT(finalSrt) || [];
    assert.deepEqual(
        finalCues.map((c) => c.text),
        ['A', 'B'],
        'the final artifact keeps source order'
    );
});

// =============================================================================
// [PHASE 1A V3.2 — H3-B] STRENGTHENED SEQUENTIAL STREAMING CORRESPONDENCE.
// Source order is [30, 10] (non-contiguous ids). Both model arrival orders are
// driven through the REAL `translateSubtitle` callback. The cleaner is observed
// on its exact arguments, and each partial cue is identified by its own source
// timecode.
// =============================================================================

const NONCONTIG_SOURCE = '30\n00:00:01,000 --> 00:00:02,000\nOne.\n\n10\n00:00:04,000 --> 00:00:06,000\nTwo.\n';
const NONCONTIG_FINAL = '<answer>\n<s id="30">A</s>\n<s id="10">B</s>\n</answer>';
const TIMECODE_30 = '00:00:01,000 --> 00:00:02,000';
const TIMECODE_10 = '00:00:04,000 --> 00:00:06,000';

function streamingEngine(chunks, cleanerPairs) {
    const engine = new TranslationEngine(
        {
            translateSubtitle: async () => NONCONTIG_FINAL,
            streamTranslateSubtitle: async (_text, _src, _dst, _prompt, onChunk) => {
                for (const chunk of chunks) await onChunk(chunk);
                return NONCONTIG_FINAL;
            },
            estimateTokenCount: () => 10
        },
        'gemini-2.5-flash',
        {},
        { providerName: 'gemini' }
    );
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    // Observe the cleaner on its exact arguments. Both the producer
    // (`buildStreamingProgress`) and the sequential consumer call this method.
    const realCleaner = engine.cleanTranslatedText.bind(engine);
    engine.cleanTranslatedText = (text, source) => {
        cleanerPairs.push([text, source]);
        return realCleaner(text, source);
    };
    return engine;
}

function containsSequence(list, sequence) {
    const wanted = JSON.stringify(sequence);
    for (let start = 0; start + sequence.length <= list.length; start += 1) {
        if (JSON.stringify(list.slice(start, start + sequence.length)) === wanted) return true;
    }
    return false;
}

function assertUncrossedPairs(pairs) {
    const valid = [
        ['A', 'One.'],
        ['B', 'Two.']
    ];
    pairs.forEach((pair) => {
        assert.ok(
            valid.some((candidate) => JSON.stringify(candidate) === JSON.stringify(pair)),
            `cleaner pair must be (translated, its own source): ${JSON.stringify(pair)}`
        );
    });
}

function streamingPartials(events) {
    return events.filter((p) => p.streaming && p.partialSRT).map((p) => parseSRT(p.partialSRT) || []);
}

test('V3.2 H3-B: cue 10 arriving before cue 30 keeps source order, identity and exact cleaner arguments', async () => {
    const pairs = [];
    const events = [];
    const engine = streamingEngine(['<s id="10">B</s>', '<s id="10">B</s><s id="30">A</s>'], pairs);
    const finalSrt = await engine.translateSubtitle(
        NONCONTIG_SOURCE,
        'Malay',
        null,
        async (p) => events.push(p),
        'English'
    );

    const partials = streamingPartials(events);
    assert.ok(partials.length >= 2, 'at least two streaming partials were delivered');

    // Only the SECOND source cue (id 10) has arrived: it is delivered alone.
    const alone = partials.find((cues) => cues.length === 1);
    assert.ok(alone, 'a one-cue partial was delivered');
    assert.equal(alone[0].text, 'B', 'the lone cue carries the text of source 10');
    // Identity by START time: the serializer may pad the END time of a lone cue.
    assert.ok(alone[0].timecode.startsWith('00:00:04,000 -->'), 'the lone cue is source 10, by its own start time');

    // Both arrived: source position order, cue 30 before cue 10.
    const both = partials.filter((cues) => cues.length === 2);
    assert.ok(both.length > 0, 'a two-cue partial was delivered');
    both.forEach((cues) => {
        assert.deepEqual(
            cues.map((c) => c.text),
            ['A', 'B'],
            'source order [30, 10] is kept'
        );
        assert.ok(cues[0].timecode.startsWith('00:00:01,000 -->'), 'first cue is source 30 by timecode');
        assert.equal(cues[1].timecode, TIMECODE_10, 'second cue is source 10 by timecode');
    });

    // Exact cleaner arguments: never a crossed pair, and the consumer cleaned
    // the delivered cues in source order (cue 30 before cue 10) even though
    // the model emitted slot 10 first.
    assertUncrossedPairs(pairs);
    assert.ok(
        containsSequence(pairs, [
            ['A', 'One.'],
            ['B', 'Two.']
        ]),
        'consumer cleaner arguments follow source order'
    );

    assert.deepEqual(
        (parseSRT(finalSrt) || []).map((c) => c.text),
        ['A', 'B'],
        'final artifact keeps source order'
    );
});

test('V3.2 H3-B: cue 30 arriving before cue 10 keeps source order, identity and exact cleaner arguments', async () => {
    const pairs = [];
    const events = [];
    const engine = streamingEngine(['<s id="30">A</s>', '<s id="30">A</s><s id="10">B</s>'], pairs);
    const finalSrt = await engine.translateSubtitle(
        NONCONTIG_SOURCE,
        'Malay',
        null,
        async (p) => events.push(p),
        'English'
    );

    const partials = streamingPartials(events);
    assert.ok(partials.length >= 2, 'at least two streaming partials were delivered');

    const alone = partials.find((cues) => cues.length === 1);
    assert.ok(alone, 'a one-cue partial was delivered');
    assert.equal(alone[0].text, 'A', 'the lone cue carries the text of source 30');
    // Identity by START time, same rule as the other arrival order.
    assert.ok(alone[0].timecode.startsWith('00:00:01,000 -->'), 'the lone cue is source 30, by its own start time');

    const both = partials.filter((cues) => cues.length === 2);
    assert.ok(both.length > 0, 'a two-cue partial was delivered');
    both.forEach((cues) => {
        assert.deepEqual(
            cues.map((c) => c.text),
            ['A', 'B'],
            'source order [30, 10] is kept'
        );
        assert.ok(cues[0].timecode.startsWith('00:00:01,000 -->'), 'first cue is source 30 by timecode');
        assert.ok(cues[1].timecode.startsWith('00:00:04,000 -->'), 'second cue is source 10 by timecode');
    });

    assertUncrossedPairs(pairs);
    // Exact trace for arrival order 30 then 10: on the two-cue partial the
    // producer cleaned in model arrival order (A then B) and the consumer
    // then cleaned the same cues in source order (A then B). Every call is
    // uncrossed, so no cue was ever paired with the other source.
    assert.ok(
        containsSequence(pairs, [
            ['A', 'One.'],
            ['B', 'Two.'],
            ['A', 'One.'],
            ['B', 'Two.']
        ]),
        'producer (arrival order) then consumer (source order), each cue against its own source'
    );

    assert.deepEqual(
        (parseSRT(finalSrt) || []).map((c) => c.text),
        ['A', 'B'],
        'final artifact keeps source order'
    );
});

test('V3.2 H3-B: when only the second source cue ever streams, no partial carries the first source cue', async () => {
    const pairs = [];
    const events = [];
    const engine = streamingEngine(['<s id="10">B</s>'], pairs);
    const finalSrt = await engine.translateSubtitle(
        NONCONTIG_SOURCE,
        'Malay',
        null,
        async (p) => events.push(p),
        'English'
    );

    const partials = streamingPartials(events);
    assert.ok(partials.length > 0, 'at least one streaming partial was delivered');
    partials.forEach((cues, i) => {
        assert.deepEqual(
            cues.map((c) => c.text),
            ['B'],
            `partial ${i} carries only the arrived cue`
        );
        assert.equal(cues[0].timecode, TIMECODE_10, `partial ${i} identifies the cue as source 10`);
    });
    // The lone streaming cue was cleaned against its OWN source text. The
    // completed-batch preview and the final merge clean both cues again;
    // that is outside this assertion.
    assert.ok(containsSequence(pairs, [['B', 'Two.']]), 'the streaming cleaner saw cue 10 against its own source');
    assert.deepEqual(
        (parseSRT(finalSrt) || []).map((c) => c.text),
        ['A', 'B'],
        'final artifact is still complete and source-ordered'
    );
});

test('V3 streaming: the parallel consumer delivers cues in source order through the real callback', async () => {
    const { executeParallelTranslation } = require('../utils/parallelTranslation');

    // Source position 1 carries id 30, source position 2 carries id 10. The
    // payload below arrives with cue 10 FIRST (the renumbered partial lists it as
    // cue 1), so the consumer must not adopt arrival order.
    const entries = [
        { id: 30, timecode: 't30', text: 'Source thirty.' },
        { id: 10, timecode: 't10', text: 'Source ten.' }
    ];

    for (const arrival of [
        [
            [10, 'B'],
            [30, 'A']
        ],
        [
            [30, 'A'],
            [10, 'B']
        ]
    ]) {
        const cleanedPairs = [];
        const delivered = [];
        const engine = {
            batchSize: 200,
            enableStreaming: false,
            advancedSettings: {},
            translationStats: { rateLimitErrors: 0, keyRotationRetries: 0 },
            cleanTranslatedText: (text, source) => {
                cleanedPairs.push([text, source]);
                return text;
            },
            cleanSlotWithDiagnostics: (text) => ({ text, diagnostics: [] }),
            maybeRotateKeyForBatch: async () => {},
            prepareContextForBatch: () => ({
                previousContent: [],
                subsequentContent: [],
                previousMemory: [],
                preflight: null
            }),
            translateBatch: async (batch, _lang, _prompt, _idx, _total, _ctx, options) => {
                // One partial carrying BOTH cues, numbered 1..N in arrival order.
                const partialSRT = arrival.map(([id, text], i) => `${i + 1}\nt${id}\n${text}\n`).join('\n');
                await options.onStreamProgress({
                    partialSRT,
                    batchStartId: arrival[0][0],
                    sourceIds: arrival.map(([id]) => id),
                    currentBatch: 1,
                    totalBatches: 1
                });
                return batch.map((entry) => ({ ...entry, text: entry.id === 30 ? 'A' : 'B' }));
            }
        };

        await executeParallelTranslation(engine, entries, 'Malay', null, async (p) => {
            if (p.streaming && p.partialSRT) delivered.push(p);
        });

        // Correspondence is by ACTUAL id: each cue is cleaned against its own
        // source, in the order the cues were delivered.
        assert.deepEqual(
            cleanedPairs,
            [
                ['A', 'Source thirty.'],
                ['B', 'Source ten.']
            ],
            `source-ordered cleaner pairs for arrival ${JSON.stringify(arrival.map(([id]) => id))}`
        );
        assert.equal(delivered.length, 1, 'one streaming partial was delivered');
        const deliveredTexts = (parseSRT(delivered[0].partialSRT) || []).map((c) => c.text);
        assert.deepEqual(deliveredTexts, ['A', 'B'], 'the delivered partial lists cue 30 before cue 10');
        // The partial numbering convention is preserved: cues are numbered 1..N.
        assert.deepEqual(
            (parseSRT(delivered[0].partialSRT) || []).map((c) => c.id),
            [1, 2],
            'partial cues keep the 1..N numbering convention'
        );
    }
});

// ---- V3. Half-batch producer: non-vacuous positive and negative fixtures -------

test('V3 half-batch: a clean reply delivers a non-empty payload with the surviving ids, text and time', async () => {
    // All four slots carry real text, so the first half (ids 1, 2) serializes TWO
    // cues. The payload must name both source ids and both translated texts.
    const reply = answerXml([
        [1, 'Satu.'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const payloads = [];
    await chunkingEngine(reply).translateBatch(batchOf([1, 2, 3, 4]), 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });

    assert.ok(payloads.length > 0, 'at least one payload was delivered');
    const half = payloads.find((p) => p && p.sourceIds && p.sourceIds.length === 2);
    assert.ok(half, 'a half-batch payload with two source ids was delivered');
    assert.deepEqual(half.sourceIds, [1, 2]);
    const cues = parseSRT(half.partialSRT) || [];
    assert.equal(cues.length, 2, 'two cues were serialized');
    assert.deepEqual(
        cues.map((c) => c.text),
        ['Satu.', 'Dua.'],
        'the surviving cues carry their own translated text'
    );
    assert.ok(half.partialSRT.includes('00:00:01,000 --> 00:00:02,000'), 'cue 1 keeps its timecode');
});

test('V3 half-batch: a withheld payload (one cue emitted for two non-empty entries) is never delivered', async () => {
    // Slot 1 cleans to empty, so one cue is emitted for two non-empty entries.
    // The producer must withhold it: no payload may carry that partial SRT.
    const reply = answerXml([
        [1, '2>'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const payloads = [];
    await chunkingEngine(reply).translateBatch(batchOf([1, 2, 3, 4]), 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });

    // The ids 1-2 half has ONE non-empty entry (slot 2) against two non-empty
    // source entries, so it is withheld: no payload may carry that half's cues.
    const misaligned = payloads.filter(
        (p) => p && p.partialSRT && (parseSRT(p.partialSRT) || []).length !== p.sourceIds.length
    );
    assert.deepEqual(misaligned, [], 'no half-batch payload with a sourceIds/cue mismatch was delivered');
    payloads.forEach((payload) => {
        const cueCount = (parseSRT(payload.partialSRT) || []).length;
        assert.ok(cueCount > 0, 'an empty partial payload is never delivered');
        assert.equal(payload.sourceIds.length, cueCount, 'sourceIds describe exactly the emitted cues');
    });
    // The stale label is the defect: a ONE-cue partial that claims BOTH ids 1 and
    // 2 must never be delivered. A one-cue partial truthfully labelled [2] is a
    // consistent partial and is legitimate (slot 1 cleaned to empty).
    const staleLabel = payloads.filter((p) => p.sourceIds.length === 2 && p.sourceIds[0] === 1 && p.sourceIds[1] === 2);
    assert.deepEqual(staleLabel, [], 'no one-cue partial claiming both ids 1 and 2 was delivered');
    payloads.forEach((payload) => {
        const cues = parseSRT(payload.partialSRT) || [];
        if (cues.length === 1) {
            assert.equal(payload.sourceIds.length, 1, 'a one-cue partial names exactly one source id');
            assert.ok(
                !payload.sourceIds.includes(1),
                'the empty slot 1 is never named as the source of a delivered cue'
            );
        }
    });
});

// =============================================================================
// [PHASE 1A V3.1 — B2] EMPTY SOURCE PROTECTION. A source slot that is empty by
// origin must stay empty through the whole pipeline, whatever the model returns.
// Each test was observed FAILING against the V3 code before the correction.
// =============================================================================

const INVENTED_REPLY = '<answer><s id="1">Satu.</s><s id="2">Invented.</s></answer>';
const EMPTY_SLOT_SOURCE = '1\n00:00:01,000 --> 00:00:02,000\nOne.\n\n2\n00:00:02,000 --> 00:00:03,000\n\n';

function engineForEmptySlot(withStreaming) {
    const provider = { translateSubtitle: async () => INVENTED_REPLY, estimateTokenCount: () => 10 };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    engine.enableStreaming = withStreaming;
    return engine;
}

test('V3.1 B2: final artifact never carries invented text for an empty source slot (sequential)', async () => {
    const engine = engineForEmptySlot(false);
    const out = await engine.translateSubtitle(EMPTY_SLOT_SOURCE, 'Malay', null, null, 'English');
    const cues = parseSRT(out) || [];
    assert.deepEqual(
        cues.map((c) => [c.id, c.text]),
        [[1, 'Satu.']],
        'only the non-empty source cue is emitted, with its own text'
    );
});

test('V3.1 B2: completed-batch and streaming previews never carry invented text (sequential)', async () => {
    const events = [];
    const engine = engineForEmptySlot(true);
    await engine.translateSubtitle(EMPTY_SLOT_SOURCE, 'Malay', null, async (p) => events.push(p), 'English');
    assert.ok(events.length > 0, 'at least one progress event was delivered');
    events.forEach((p, i) => {
        if (p.partialSRT) {
            assert.ok(!p.partialSRT.includes('Invented.'), `progress event ${i} carries no invented text`);
        }
    });
});

test('V3.1 B2: the chunk producer withholds invented text for an empty source slot', () => {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    engine.cleanSlotWithDiagnostics = (text) => ({ text, diagnostics: [] });
    const batch = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:02,000', text: 'One.' },
        { id: 2, timecode: '00:00:02,000 --> 00:00:03,000', text: '' }
    ];
    const payload = engine.buildStreamingProgress(INVENTED_REPLY, batch);
    if (payload) {
        assert.ok(!payload.partialSRT.includes('Invented.'), 'the partial carries no invented text');
        assert.deepEqual(payload.sourceIds, [1], 'only the non-empty source slot is named');
    }
});

test('V3.1 B2: the parallel lane never carries invented text for an empty source slot', async () => {
    const { executeParallelTranslation } = require('../utils/parallelTranslation');
    const entries = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:02,000', text: 'One.' },
        { id: 2, timecode: '00:00:02,000 --> 00:00:03,000', text: '' }
    ];
    // The model invents text for slot 2 inside the worker's batch result.
    const engine = {
        batchSize: 200,
        enableStreaming: false,
        advancedSettings: {},
        translationStats: { rateLimitErrors: 0, keyRotationRetries: 0 },
        cleanTranslatedText: (text) => text,
        cleanSlotWithDiagnostics: (text) => ({ text, diagnostics: [] }),
        maybeRotateKeyForBatch: async () => {},
        prepareContextForBatch: () => ({
            previousContent: [],
            subsequentContent: [],
            previousMemory: [],
            preflight: null
        }),
        translateBatch: async (batch) =>
            batch.map((entry) => ({ ...entry, text: entry.id === 2 ? 'Invented.' : `Done ${entry.id}.` }))
    };
    const progress = [];
    const result = await executeParallelTranslation(engine, entries, 'Malay', null, async (p) => progress.push(p));
    // The slot is KEPT for internal correspondence but carries NO text. The
    // serializer drops empty cues, so it never reaches the artifact or a preview.
    const slot2 = result.filter((entry) => entry.id === 2);
    assert.equal(slot2.length, 1, 'the empty source slot keeps its slot for correspondence');
    assert.equal(slot2[0].text, '', 'the empty source slot carries no text');
    assert.equal(slot2[0].timecode, '00:00:02,000 --> 00:00:03,000', 'the slot keeps its own timecode');
    progress.forEach((p, i) => {
        if (p.partialSRT) {
            assert.ok(!p.partialSRT.includes('Invented.'), `parallel progress event ${i} carries no invented text`);
        }
    });
});

test('V3.1 B2: the half-batch producer never carries invented text for an empty source slot', async () => {
    // First half = source ids 1, 2. Slot 2 is empty on the SOURCE, and the model
    // invents text for it. The half-batch preview must not carry that text.
    const reply = answerXml([
        [1, 'Satu.'],
        [2, 'Invented.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const batch = batchOf([1, 2, 3, 4]);
    batch[1].text = '';
    const payloads = [];
    await chunkingEngine(reply).translateBatch(batch, 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });
    const half = payloads.filter((p) => p && p.sourceIds && p.sourceIds.includes(1));
    assert.ok(half.length > 0, 'the ids 1-2 half produced a payload');
    half.forEach((payload) => {
        assert.ok(!payload.partialSRT.includes('Invented.'), 'the half-batch preview carries no invented text');
        assert.deepEqual(
            (parseSRT(payload.partialSRT) || []).map((c) => c.text),
            ['Satu.'],
            'only the non-empty source slot is previewed'
        );
    });
});

test('V3.1 B2: a required source cue that cleans to empty still fails closed', async () => {
    // Control for the OTHER direction: a REQUIRED cue may not be silently lost.
    const reply = '<answer><s id="1">Satu.</s><s id="2">2></s></answer>';
    const provider = { translateSubtitle: async () => reply, estimateTokenCount: () => 10 };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    await assert.rejects(
        () => engine.translateSubtitle(srtOf(['One.', 'Two.']), 'Malay', null, null, 'English'),
        (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && /required source cue 2/.test(err.message)
    );
});

// =============================================================================
// [PHASE 1A V3.2 — H3-A] REAL HALF-BATCH COUNT MISMATCH. The half-batch guard
// compares serialized cues with NON-EMPTY entries. A slot that merely cleans
// to empty leaves both counts smaller by one, so the counts stay equal and
// the half is delivered with the surviving id (the V3.1 negative fixture above
// is that case). The counts only disagree when the serializer drops a cue
// that still counts as a non-empty entry: a source entry without a timecode.
// `parseSRT` never produces such an entry, so the guard is defensive against a
// malformed batch; this block pins that it withholds for that exact reason.
// The guard-removal proof is the session-artifact mutation runner recorded in
// the V3.2 acceptance report; the production file is never edited.
// =============================================================================

function batchWithSecondTimecode(timecode) {
    const batch = batchOf([1, 2, 3, 4]);
    batch[1].timecode = timecode;
    return batch;
}

async function halfBatchPayloads(batch, reply) {
    const payloads = [];
    await chunkingEngine(reply).translateBatch(batch, 'Malay', null, 0, 1, null, {
        streaming: true,
        onStreamProgress: async (payload) => payloads.push(payload)
    });
    return payloads.filter((payload) => payload && payload.partialSRT);
}

test('V3.2 H3-A: one serialized cue for two non-empty entries withholds the half-batch partial', async () => {
    const reply = answerXml([
        [1, 'Satu.'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const batch = batchWithSecondTimecode('');

    // The reason, shown with the real serializer: the first half holds two
    // non-empty entries, but only the one with a timecode is serialized.
    const normalized = [
        { id: 1, timecode: batch[0].timecode, text: 'Satu.' },
        { id: 2, timecode: '', text: 'Dua.' }
    ];
    assert.equal((parseSRT(toSRT(normalized)) || []).length, 1, 'the serializer emits one cue for two entries');

    const payloads = await halfBatchPayloads(batch, reply);
    const firstHalf = payloads.filter((payload) => payload.sourceIds.includes(2));
    assert.deepEqual(firstHalf, [], 'the ids 1-2 half is withheld: one cue cannot stand for two entries');
    payloads.forEach((payload, i) => {
        assert.ok(!payload.partialSRT.includes('Dua.'), `payload ${i} carries no cue from the withheld half`);
    });
    assert.ok(payloads.length > 0, 'the other halves still deliver, so nothing was silently dropped');

    // Control: the SAME reply with a timecode on slot 2 serializes two cues
    // and the half is delivered. Only the timecode differs.
    const delivered = await halfBatchPayloads(
        batchWithSecondTimecode(batch[1].timecode || '00:00:02,000 --> 00:00:03,000'),
        reply
    );
    const whole = delivered.find((payload) => payload.sourceIds.length === 2);
    assert.ok(whole, 'the ids 1-2 half is delivered when both cues serialize');
    assert.deepEqual(whole.sourceIds, [1, 2]);
    assert.deepEqual(
        (parseSRT(whole.partialSRT) || []).map((c) => c.text),
        ['Satu.', 'Dua.']
    );
});

test('V3.2 H3-A: a half whose source slots are all empty serializes no cue and is withheld (zero-cue control)', async () => {
    // A model reply with no text falls back to the SOURCE text, so "no cue"
    // can only come from empty source slots. Both slots of the first half
    // are empty on the source: the half serializes zero cues.
    const reply = answerXml([
        [1, 'Satu.'],
        [2, 'Dua.'],
        [3, 'Tiga.'],
        [4, 'Empat.']
    ]);
    const batch = batchOf([1, 2, 3, 4]);
    batch[0].text = '';
    batch[1].text = '';
    const payloads = await halfBatchPayloads(batch, reply);
    const emptyHalves = payloads.filter((payload) => (parseSRT(payload.partialSRT) || []).length === 0);
    assert.deepEqual(emptyHalves, [], 'no empty partial is delivered');
    payloads.forEach((payload, i) => {
        assert.ok(!payload.sourceIds.includes(1) && !payload.sourceIds.includes(2), `payload ${i} names no empty slot`);
    });
    assert.ok(payloads.length > 0, 'the second half still delivers');
});

// =============================================================================
// [PHASE 1A V3.2 — H3-C] GENUINE STREAMING EMPTY-SLOT PROTECTION. The V3.1
// fixture above set `enableStreaming` on an engine whose provider had NO
// streamTranslateSubtitle(), so the real chunk producer never ran. Here the
// provider implements streamTranslateSubtitle() and invokes the real onChunk.
// =============================================================================

test('V3.2 H3-C: a REAL streaming provider never carries invented text for an empty source slot', async () => {
    const chunks = ['<s id="1">Satu.</s>', '<s id="1">Satu.</s><s id="2">Invented.</s>'];
    let streamCalls = 0;
    const provider = {
        translateSubtitle: async () => INVENTED_REPLY,
        streamTranslateSubtitle: async (_text, _src, _dst, _prompt, onChunk) => {
            streamCalls += 1;
            for (const chunk of chunks) await onChunk(chunk);
            return INVENTED_REPLY;
        },
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;

    const events = [];
    const finalSrt = await engine.translateSubtitle(
        EMPTY_SLOT_SOURCE,
        'Malay',
        null,
        async (p) => events.push(p),
        'English'
    );

    assert.equal(engine.enableStreaming, true, 'the production streaming eligibility guard admitted the provider');
    assert.equal(streamCalls, 1, 'the streaming provider method was invoked');
    const streamPartials = events.filter((p) => p.streaming && p.partialSRT);
    assert.ok(streamPartials.length > 0, 'at least one real streaming partial was delivered');

    // The non-empty source cue keeps its correct translation everywhere.
    streamPartials.forEach((p, i) => {
        const cues = parseSRT(p.partialSRT) || [];
        assert.deepEqual(
            cues.map((c) => c.text),
            ['Satu.'],
            `streaming partial ${i} carries only the non-empty source cue, with its own text`
        );
        // Identity by START time: the serializer's smart padding may extend the
        // end of a short cue (unchanged policy, out of scope here).
        assert.ok(cues[0].timecode.startsWith('00:00:01,000 -->'), `streaming partial ${i} keeps the cue start time`);
        assert.ok(!p.partialSRT.includes('Invented.'), `streaming partial ${i} carries no invented text`);
    });
    // Completed-batch previews and every other progress event too.
    events.forEach((p, i) => {
        if (p.partialSRT)
            assert.ok(!p.partialSRT.includes('Invented.'), `progress event ${i} carries no invented text`);
    });
    const finalCues = parseSRT(finalSrt) || [];
    assert.deepEqual(
        finalCues.map((c) => c.text),
        ['Satu.'],
        'the final artifact carries only the translated non-empty cue'
    );
    assert.ok(finalCues[0].timecode.startsWith('00:00:01,000 -->'), 'the final cue keeps its source start time');
    assert.ok(!finalSrt.includes('Invented.'), 'the final SRT carries no invented text');
});

// =============================================================================
// [PHASE 1A V3.3 — F-01] PARALLEL BATCH-0 STREAMING CONSUMER: EMPTY-SOURCE
// PROTECTION AT THE CONSUMER BOUNDARY.
//
// The B2 guard existed in the chunk producer, the half-batch producer, the
// sequential merge and the parallel merge, but NOT in the parallel lane's
// batch-0 onStreamProgress consumer. A syntactically valid partial payload
// that names an empty source id could publish invented text in the preview.
//
// Harness: the real executeParallelTranslation(), the real cleaner, and the
// real preview branch (the throttle publishes at multiples of 30 and at
// firstBatch.length). 31 source slots, empty slot at id 15: a 30-cue partial
// passes the milestone AND contains the invented cue when it is delivered.
// Each test was observed FAILING against the V3.2 consumer before the fix.
// =============================================================================

const V33_EMPTY_ID = 15;
const V33_INVENTED = 'Invented-phantom-text.';
// Unique text per cue; distinct, realistic source timecodes.
const V33_BATCH = Array.from({ length: 31 }, (_, i) => ({
    id: i + 1,
    timecode: `00:00:${String(i).padStart(2, '0')},000 --> 00:00:${String(i).padStart(2, '0')},900`,
    text: i + 1 === V33_EMPTY_ID ? '' : `Source line ${i + 1}.`
}));
const V33_LEGIT_IDS = V33_BATCH.filter((e) => e.text).map((e) => e.id);

/**
 * One partial block per id; text supplied by the caller. Numbered 1..N.
 * `batch` resolves each id's own timecode, so sparse/non-monotonic ids work.
 */
function v33Partial(pairs, batch = V33_BATCH) {
    return (
        pairs.map(([id, text], i) => `${i + 1}\n${batch.find((e) => e.id === id).timecode}\n${text}\n`).join('\n') +
        '\n'
    );
}

const v33Text = (id) => `Terjemahan baris ${id}.`;

/**
 * Real parallel orchestrator + real production cleaner. `translateBatch` is a
 * deterministic stub that injects `partial` through the REAL onStreamProgress
 * callback, then returns a final result (empty source stays empty).
 */
async function v33Run(batch, partial, partialSourceIds) {
    const { executeParallelTranslation } = require('../utils/parallelTranslation');
    const real = Object.create(TranslationEngine.prototype);
    real.isRtlTarget = false;
    const events = [];
    const engine = {
        batchSize: 200,
        enableStreaming: true,
        advancedSettings: {},
        translationStats: { rateLimitErrors: 0, keyRotationRetries: 0 },
        cleanTranslatedText: real.cleanTranslatedText.bind(real),
        cleanSlotWithDiagnostics: real.cleanSlotWithDiagnostics.bind(real),
        maybeRotateKeyForBatch: async () => {},
        prepareContextForBatch: () => ({
            previousContent: [],
            subsequentContent: [],
            previousMemory: [],
            preflight: null
        }),
        translateBatch: async (b, _l, _p, _i, _t, _c, options) => {
            await options.onStreamProgress({
                partialSRT: partial,
                batchStartId: b[0].id,
                sourceIds: partialSourceIds,
                currentBatch: 1,
                totalBatches: 1
            });
            return b.map((entry) => ({
                index: entry.id - 1,
                text: entry.text ? v33Text(entry.id) : V33_INVENTED
            }));
        }
    };
    const result = await executeParallelTranslation(engine, batch, 'Malay', null, async (p) => events.push(p));
    return { events, result, stream: events.filter((p) => p.streaming && p.partialSRT) };
}

// ---- TEST A: meaningful positive streaming control --------------------------
test('V3.3 A: a valid 30-cue partial for 31 slots (one empty) reaches the milestone and publishes faithfully', async () => {
    const pairs = V33_LEGIT_IDS.map((id) => [id, v33Text(id)]);
    const { stream, result } = await v33Run(V33_BATCH, v33Partial(pairs), V33_LEGIT_IDS);

    assert.ok(stream.length >= 1, `at least one streaming preview was delivered: ${stream.length}`);
    const cues = parseSRT(stream[stream.length - 1].partialSRT) || [];
    assert.equal(cues.length, 30, 'the 30-cue milestone is reached');
    assert.deepEqual(
        cues.map((c) => c.text),
        V33_LEGIT_IDS.map(v33Text),
        'exactly the legitimate cues, in source order'
    );
    assert.deepEqual(stream[0].sourceIds || V33_LEGIT_IDS, V33_LEGIT_IDS);
    // Each preview cue keeps its own source timecode: no neighbour is shifted.
    cues.forEach((cue, i) => {
        const src = V33_BATCH[V33_LEGIT_IDS[i] - 1];
        assert.ok(cue.timecode.startsWith(src.timecode.split(' --> ')[0]), `cue ${i} keeps its own start time`);
    });
    assert.ok(!stream.some((p) => p.partialSRT.includes('phantom')), 'no invented text in any preview');
    // Final merge: the empty slot stays empty (B2).
    assert.equal(result.length, 31);
    assert.equal(result.find((e) => e.id === V33_EMPTY_ID).text, '');
});

// ---- TEST B: empty source, invented text injected at the consumer boundary ----
test('V3.3 B: invented text for an empty source slot is never published by the parallel streaming consumer', async () => {
    // 31 ids named, the invented cue sits at id 15.
    const pairs = V33_BATCH.map((e) => [e.id, e.id === V33_EMPTY_ID ? V33_INVENTED : v33Text(e.id)]);
    const { stream, result } = await v33Run(
        V33_BATCH,
        v33Partial(pairs),
        V33_BATCH.map((e) => e.id)
    );

    assert.ok(stream.length >= 1, 'the consumer published a preview (the branch under test was exercised)');
    stream.forEach((p, i) => {
        assert.ok(!p.partialSRT.includes('phantom'), `preview ${i} carries no invented text`);
    });
    // The legitimate 30 cues are all still published, correctly associated.
    const cues = parseSRT(stream[stream.length - 1].partialSRT) || [];
    assert.equal(cues.length, 30, 'the 30 legitimate cues survive');
    assert.deepEqual(
        cues.map((c) => c.text),
        V33_LEGIT_IDS.map(v33Text),
        'legitimate cues keep their own text and order'
    );
    assert.equal(
        result.find((e) => e.id === V33_EMPTY_ID).text,
        '',
        'final merge: no fabricated content for the empty slot'
    );
});

// ---- TEST C: whitespace-only source -----------------------------------------
test('V3.3 C: a whitespace-only source slot receives the same protection', async () => {
    const batch = V33_BATCH.map((e) => (e.id === V33_EMPTY_ID ? { ...e, text: '   ' } : e));
    const pairs = batch.map((e) => [e.id, e.id === V33_EMPTY_ID ? V33_INVENTED : v33Text(e.id)]);
    const { stream, result } = await v33Run(
        batch,
        v33Partial(pairs),
        batch.map((e) => e.id)
    );

    assert.ok(stream.length >= 1, 'the consumer published a preview');
    stream.forEach((p, i) => assert.ok(!p.partialSRT.includes('phantom'), `preview ${i} carries no invented text`));
    assert.equal((parseSRT(stream[stream.length - 1].partialSRT) || []).length, 30);
    assert.equal(String(result.find((e) => e.id === V33_EMPTY_ID).text).trim(), '', 'final merge keeps the slot empty');
});

// ---- TEST D: sparse, non-monotonic source ids -------------------------------
test('V3.3 D: non-monotonic sparse ids keep order, identity and neighbours under the same protection', async () => {
    // Source order carries ids [90, 10, 900, …]; arithmetic offsets cannot resolve them.
    const ids = V33_BATCH.map((_, i) => [90, 10, 900][i % 3] * 7 + i);
    const batch = V33_BATCH.map((e, i) => ({ ...e, id: ids[i] }));
    const emptyId = ids[14]; // the 15th slot stays empty
    const legit = ids.filter((id) => id !== emptyId);
    const pairs = batch.map((e) => [e.id, e.id === emptyId ? V33_INVENTED : v33Text(e.id)]);
    const { stream, result } = await v33Run(batch, v33Partial(pairs, batch), ids);

    assert.ok(stream.length >= 1, 'the consumer published a preview');
    stream.forEach((p, i) => assert.ok(!p.partialSRT.includes('phantom'), `preview ${i} carries no invented text`));
    const cues = parseSRT(stream[stream.length - 1].partialSRT) || [];
    assert.equal(cues.length, 30);
    // Source order and identity: neighbours of the empty slot are adjacent.
    const neighbourIdx = legit.indexOf(ids[13]);
    assert.deepEqual(
        cues.slice(neighbourIdx, neighbourIdx + 2).map((c) => c.text),
        [v33Text(ids[13]), v33Text(ids[15])],
        'the neighbours of the empty slot are published adjacent, in source order, unshifted'
    );
    assert.ok(
        cues.every((c, i) => c.timecode.startsWith(batch.find((b) => b.id === legit[i]).timecode.split(' --> ')[0])),
        'each cue keeps its own timecode'
    );
    assert.equal(result.find((e) => e.id === emptyId).text, '', 'final merge keeps the empty slot empty');
});

// ---- TEST E: producer integration control ----------------------------------
test('V3.3 E: the real buildStreamingProgress producer withholds an invented empty-slot payload (intentional withholding)', async () => {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    // The producer cleans slot 15's model text against its EMPTY source, keeps it
    // out, and then withholds because the emitted count (30) != merged (31).
    const partial = `<answer>\n${V33_BATCH.map((e) => `<s id="${e.id}">${e.id === V33_EMPTY_ID ? V33_INVENTED : v33Text(e.id)}</s>`).join('\n')}\n</answer>`;
    const payload = engine.buildStreamingProgress(partial, V33_BATCH);
    assert.equal(payload, null, 'producer WITHHOLDS the inconsistent partial (intentional, logged)');
    // Positive control: without the invented slot the producer delivers 30 cues.
    const clean = `<answer>\n${V33_LEGIT_IDS.map((id) => `<s id="${id}">${v33Text(id)}</s>`).join('\n')}\n</answer>`;
    const ok = engine.buildStreamingProgress(clean, V33_BATCH);
    assert.ok(ok, 'the same harness delivers a valid 30-cue preview');
    assert.deepEqual(ok.sourceIds, V33_LEGIT_IDS);
    assert.equal((parseSRT(ok.partialSRT) || []).length, 30);
    assert.ok(!ok.partialSRT.includes('phantom'));
});
