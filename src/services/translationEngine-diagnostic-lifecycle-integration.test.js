/**
 * [PHASE 1A CLOSURE — Gap A — Owner mandate 2026-12-14]
 *
 * Integration coverage for the rejected-attempt diagnostic lifecycle through
 * the REAL two-pass targeted retry in `translateBatch` (Pass 2). No engine
 * method is mocked: a provider answers the first call with one slot missing
 * and the targeted retry with that slot, so the production recovery path
 * builds the accepted entry.
 *
 * Pins:
 *   1. Rejected-attempt findings survive recovery.
 *   2. Accepted-response findings stay distinguishable from rejected ones.
 *   3. Diagnostics keep their slot identity.
 *   4. Rejected findings are never attributed to the accepted translation.
 *
 * Evidence tag: RUNTIME for every assertion (observed through translateBatch).
 */
const test = require('node:test');
const assert = require('node:assert');
const TranslationEngine = require('./translationEngine');

function makeBatch() {
    return Array.from({ length: 5 }, (_, i) => ({
        id: i + 1,
        timecode: `00:00:0${i + 1},000 --> 00:00:0${i + 2},000`,
        text: `Source ${i + 1}.`
    }));
}

function answerXml(pairs) {
    return `<answer>\n${pairs.map(([id, text]) => `<s id="${id}">${text}</s>`).join('\n')}\n</answer>`;
}

function engineWithProvider(provider) {
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    return engine;
}

test('Gap A: rejected-attempt diagnostics survive the real targeted retry and stay separate from accepted findings', async () => {
    const batch = makeBatch();
    const calls = [];
    const provider = {
        estimateTokenCount: () => 10,
        translateSubtitle: async (content) => {
            calls.push(content);
            // First call: the full batch, with slot 2 missing. It is not at the
            // tail, so the shift detector does not force a full-batch retry and
            // Pass 2 (targeted retry) runs instead.
            if (calls.length === 1) {
                return answerXml([
                    [1, 'Satu.'],
                    // Slot 2 omitted.
                    [3, 'Tiga.'],
                    [4, 'Empat - lima.'], // a dialogue marker, mid-line: a speaker boundary
                    [5, 'Lima.']
                ]);
            }
            // Targeted retry: supplies the missing slot. This is the ACCEPTED
            // text for slot 2.
            return answerXml([[2, 'Dua.']]);
        }
    };
    const engine = engineWithProvider(provider);

    const result = await engine.translateBatch(batch, 'Malay', null, 0, 1, null, {});

    assert.ok(Array.isArray(result), 'translateBatch returns the aligned entries');
    assert.equal(result.length, batch.length, 'every slot is present after recovery');
    assert.equal(calls.length, 2, 'exactly one targeted retry call was made');

    const byIndex = new Map(result.map((entry) => [entry.index, entry]));

    // --- Slot 2: the recovered slot -------------------------------------------------
    const recovered = byIndex.get(1);
    assert.ok(recovered, 'slot 2 is present');
    assert.equal(recovered.text, 'Dua.', 'slot 2 carries the ACCEPTED retry text, not a placeholder');
    assert.ok(
        !String(recovered.text).startsWith('[⚠️]'),
        'the rejected placeholder was replaced by the recovered translation'
    );
    assert.ok(
        Array.isArray(recovered.rejectedRawDiagnostics),
        'the recovered slot carries a rejected-attempt diagnostic list'
    );

    // --- Slot 4: a slot accepted on the FIRST attempt, with its own finding ---------
    const firstPass = byIndex.get(3);
    assert.ok(firstPass, 'slot 4 is present');
    assert.equal(firstPass.text, 'Empat - lima.', 'slot 4 keeps its first-pass text');
    assert.ok(Array.isArray(firstPass.rawDiagnostics), 'slot 4 carries raw diagnostics');
    const slot4Kinds = firstPass.rawDiagnostics.map((d) => d.kind);
    assert.ok(
        slot4Kinds.length === 0 || !slot4Kinds.includes('speaker_turn_unresolved'),
        `slot 4 has no missing speaker boundary on its own: ${JSON.stringify(slot4Kinds)}`
    );

    // --- Cross-slot attribution ------------------------------------------------------
    // The recovery rebuilt slot 2 from the retry. Whatever the rejected attempt
    // reported must live ONLY on slot 2's rejected list, and must never appear
    // on another slot's accepted diagnostics.
    for (const entry of result) {
        if (entry.index === 1) continue;
        assert.deepEqual(
            entry.rejectedRawDiagnostics || [],
            [],
            `slot ${entry.index + 1} has no rejected-attempt diagnostics of its own`
        );
    }

    // Slot identity: every entry maps back to its own source slot.
    result.forEach((entry) => {
        assert.ok(entry.index >= 0 && entry.index < batch.length, `valid index on ${JSON.stringify(entry)}`);
    });
    assert.equal(new Set(result.map((e) => e.index)).size, batch.length, 'no duplicated or missing slot index');
});

// [Gap A — strengthened, Owner mandate] Attempts to produce a KNOWN NON-EMPTY
// rejected finding on a recovered slot, so the lifecycle is proven with real
// diagnostic content rather than field presence alone.
//
// Design: the first response returns real text for every slot, where slot 2's
// text carries a markup violation (`<i>A</b>`), so its raw diagnostics are
// non-empty. The semantic inspector rejects that first response, the engine
// retranslates, and the retry returns clean text. The first response is the
// REJECTED attempt; the retry is the ACCEPTED one.
test('Gap A strengthened: a first attempt with a real markup violation is preserved as a rejected finding, separate from the accepted retry', async () => {
    const batch = makeBatch();
    const calls = [];
    const provider = {
        estimateTokenCount: () => 10,
        translateSubtitle: async () => {
            calls.push(1);
            if (calls.length === 1) {
                // REJECTED attempt: slot 2 has a misnested tag.
                return answerXml([
                    [1, 'Satu.'],
                    [2, '<i>Dua.</b>'],
                    [3, 'Tiga.'],
                    [4, 'Empat.'],
                    [5, 'Lima.']
                ]);
            }
            // ACCEPTED retry: all slots clean.
            return answerXml([
                [1, 'Satu.'],
                [2, 'Dua.'],
                [3, 'Tiga.'],
                [4, 'Empat.'],
                [5, 'Lima.']
            ]);
        }
    };
    const engine = engineWithProvider(provider);
    let inspections = 0;
    engine.agentInspector = {
        circuitOpen: false,
        runSemanticInspection: async () => {
            inspections += 1;
            // Reject the first response, accept everything after.
            return inspections === 1
                ? { valid: false, crimes: [{ type: 'SHIFT', ids: [2], note: 'reject first attempt' }] }
                : { valid: true };
        }
    };

    const result = await engine.translateBatch(batch, 'Malay', null, 0, 1, null, {});
    const slot2 = result.find((entry) => entry.index === 1);

    assert.ok(slot2, 'slot 2 is present');
    assert.ok(inspections >= 2, `the semantic retry path was exercised (inspections: ${inspections})`);
    assert.equal(slot2.text, 'Dua.', 'slot 2 carries the ACCEPTED retry text');
    assert.ok(
        !String(slot2.text).includes('<i>'),
        'the rejected markup violation did not survive into the accepted output'
    );

    // The observation this test exists to make: the KNOWN rejected finding is
    // preserved exactly, on the correct slot, and is separate from the
    // accepted response's findings.
    const rejected = slot2.rejectedRawDiagnostics;
    const accepted = slot2.rawDiagnostics;
    assert.ok(Array.isArray(rejected), 'the recovered slot carries a rejected-attempt list');
    assert.ok(Array.isArray(accepted), 'the recovered slot carries an accepted-response list');

    // `<i>Dua.</b>` produces TWO real findings: the misnested closer and the
    // opener it leaves unclosed. Both must be preserved exactly.
    assert.deepEqual(
        rejected,
        [
            { stage: 'raw', kind: 'misnest', tag: 'b', line: 1 },
            { stage: 'raw', kind: 'unmatched_opener', tag: 'i', line: 1 }
        ],
        'the rejected findings are preserved exactly, with kind, tag, stage and line'
    );

    // The ACCEPTED retry is clean, so it carries no markup finding.
    assert.deepEqual(accepted, [], `the clean accepted retry carries no markup findings: ${JSON.stringify(accepted)}`);

    // Slot attribution: a slot that was clean in the rejected attempt carries
    // no rejected finding of its own.
    const slot1 = result.find((entry) => entry.index === 0);
    assert.deepEqual(
        slot1.rejectedRawDiagnostics,
        [],
        `a clean slot has no rejected findings attributed to it: ${JSON.stringify(slot1.rejectedRawDiagnostics)}`
    );
});

test('Gap A: when recovery fails the rejected diagnostics are retained and the slot is marked unresolved', async () => {
    const batch = makeBatch();
    const provider = {
        estimateTokenCount: () => 10,
        translateSubtitle: async () => {
            // Always omit slot 2, so recovery never succeeds.
            return answerXml([
                [1, 'Satu.'],
                [3, 'Tiga.'],
                [4, 'Empat.'],
                [5, 'Lima.']
            ]);
        }
    };
    const engine = engineWithProvider(provider);
    engine.mismatchRetries = 1;

    const result = await engine.translateBatch(batch, 'Malay', null, 0, 1, null, {});
    const slot2 = result.find((entry) => entry.index === 1);

    assert.ok(slot2, 'slot 2 is present');
    assert.ok(String(slot2.text).startsWith('[⚠️]'), `unrecovered slot is marked, not silently filled: ${slot2.text}`);
    assert.ok(
        Array.isArray(slot2.rejectedRawDiagnostics),
        'an unrecovered slot still carries its rejected-attempt list (possibly empty)'
    );
    assert.ok(!String(slot2.text).includes('Dua.'), 'no translation text was invented for the failed slot');
});
