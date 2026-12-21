/**
 * [PHASE 1A CLOSURE — Gap B — Owner mandate 2026-12-14]
 *
 * RUNTIME coverage for final-artifact verification failure at the engine
 * boundary. Drives the real `translateSubtitle`; nothing in the engine is
 * mocked. The provider returns a reply whose second slot cleans to empty text
 * (a bare numeric-prefix hallucination is stripped by the cleaner), so the SRT
 * serializer drops that cue and the accepted manifest no longer matches the
 * artifact.
 *
 * What this file PROVES by execution:
 *   - the engine rejects with code `SRT_ARTIFACT_VERIFICATION_FAILED`;
 *   - the rejection is a rejected promise, not a returned string;
 *   - no partially corrupt SRT is returned as a successful translation.
 *
 * What this file does NOT execute (documented limitation, by Owner decision):
 *   the production caller `performTranslation()` in src/handlers/subtitles.js.
 *   Its control flow is covered by static inspection in the acceptance report.
 *
 * Evidence tag: RUNTIME for every assertion below.
 */
const test = require('node:test');
const assert = require('node:assert');
const TranslationEngine = require('./translationEngine');

function srtOf(slots) {
    return slots.map((slot, i) => `${i + 1}\n00:00:0${i + 1},000 --> 00:00:0${i + 2},000\n${slot}\n`).join('\n');
}

function engineWithReply(reply) {
    const provider = {
        translateSubtitle: async () => reply,
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;
    return engine;
}

test('Gap B: a structurally corrupt final artifact is rejected, never returned as success', async () => {
    // Two accepted slots. Slot 2's reply is only a numeric prefix, which the
    // cleaner strips, leaving empty text. The serializer drops empty cues.
    const reply = '<answer>\n<s id="1">Satu.</s>\n<s id="2">2></s>\n</answer>';
    const engine = engineWithReply(reply);

    let settled = null;
    try {
        settled = await engine.translateSubtitle(srtOf(['One.', 'Two.']), 'Malay', null, null, 'English');
    } catch (err) {
        settled = err;
    }

    assert.ok(settled instanceof Error, `the call rejected instead of returning a string: ${JSON.stringify(settled)}`);
    assert.equal(settled.code, 'SRT_ARTIFACT_VERIFICATION_FAILED', 'the specific verification error code');
    assert.ok(
        /Final SRT artifact verification failed/.test(settled.message),
        `verification message is present: ${settled.message}`
    );
    assert.ok(Array.isArray(settled.failures) && settled.failures.length > 0, 'the concrete failures are attached');
});

test('Gap B: a faithful artifact still resolves normally (control)', async () => {
    const reply = '<answer>\n<s id="1">Satu.</s>\n<s id="2">Dua.</s>\n</answer>';
    const engine = engineWithReply(reply);
    const out = await engine.translateSubtitle(srtOf(['One.', 'Two.']), 'Malay', null, null, 'English');
    assert.equal(typeof out, 'string', 'a faithful artifact resolves to a string');
    assert.ok(out.includes('Satu.') && out.includes('Dua.'), 'both cues are present');
});

test('Gap B: a legitimately empty source slot is not required and does not fail the artifact', async () => {
    // Source slot 2 is empty by origin (non-displayable). It is excluded from
    // the required manifest, so its absence from the artifact is legitimate.
    const source = `1\n00:00:01,000 --> 00:00:02,000\nOne.\n\n2\n00:00:02,000 --> 00:00:03,000\n\n`;
    const reply = '<answer>\n<s id="1">Satu.</s>\n<s id="2"></s>\n</answer>';
    const engine = engineWithReply(reply);
    const out = await engine.translateSubtitle(source, 'Malay', null, null, 'English');
    assert.equal(typeof out, 'string', 'an artifact with a legitimately empty source slot resolves');
    assert.ok(out.includes('Satu.'), 'the required cue is present');
});

test('Gap B: a required source slot that cleans to empty is rejected, not silently dropped', async () => {
    // Mirrors the original defect: source slot 2 has real content, its reply
    // cleans to empty, and the artifact loses the cue.
    const reply = '<answer>\n<s id="1">Satu.</s>\n<s id="2">2></s>\n</answer>';
    const engine = engineWithReply(reply);
    await assert.rejects(
        () => engine.translateSubtitle(srtOf(['One.', 'Two.']), 'Malay', null, null, 'English'),
        // The verifier now names the missing cue by its source id.
        (err) =>
            err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && /required source cue 2 is missing/.test(err.message),
        'the lost required cue is reported explicitly, by its source id'
    );
});
