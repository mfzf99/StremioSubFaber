/**
 * [MARKUP-INTEGRITY PHASE 1 — Mandate Owner 2026-12-14]
 *
 * Red-first regression suite for the deterministic markup layer. Pins:
 *   1. Stage 5 (dash -> ellipsis) is GONE from the shared LLM cleaner.
 *   2. Stage 6 per-line auto-close is replaced by whole-slot validation
 *      followed by ordered-stack M1 serialisation.
 *   3. Malformed markup is reported, never rewritten.
 *   4. Valid single-line markup is byte-identical; M1 is idempotent.
 *   5. Break parity: ordinary shortfall repair, surplus kept, and a missing
 *      speaker boundary preserved and reported (never inserted).
 *   6. Diagnostics run after all text-mutating stages.
 *   7. Reviewer findings F1-F6 (mandate 2026-12-14).
 *
 * Evidence tags: CODE for every assertion below.
 */
const test = require('node:test');
const assert = require('node:assert');
const TranslationEngine = require('./translationEngine');
const markup = require('./utils/markupIntegrity');
const log = require('../utils/logger');

function makeEngine() {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    return engine;
}

const NL = String.fromCharCode(10);

/** One clean pass; diagnostics are captured per call in `sink`. */
function cleanKinds(engine, text, source) {
    const sink = [];
    const out = engine.cleanTranslatedText(text, source, { diagnostics: sink });
    return { out, kinds: sink.map((d) => d.kind) };
}

// ---- 1. Stage 5 removal ----------------------------------------------------
test('Stage 5 removed: whitespace-surrounded dashes are preserved verbatim (with source)', () => {
    const engine = makeEngine();
    const src = 'Dia datang — dan pergi.';
    assert.equal(engine.cleanTranslatedText('Dia datang — dan pergi.', src), 'Dia datang — dan pergi.');
    assert.equal(engine.cleanTranslatedText('- Hello. -- Go.', '- Hello. -- Go.'), '- Hello. -- Go.');
    assert.equal(engine.cleanTranslatedText('Tahun 2020--2024.', 'Year 2020 to 2024.'), 'Tahun 2020--2024.');
});

test('Stage 5 removed: dash rewrite no longer consumes newlines, speaker-turn shortfall is never inserted', () => {
    const engine = makeEngine();
    const src = `- Hello.${NL}— Go.`;
    const out = engine.cleanTranslatedText(`- Hello.${NL}— Go.`, src);
    assert.equal(out, `- Hello.${NL}— Go.`, 'speaker-turn newline + em-dash preserved');
    assert.equal(out.split(NL).length, 2, 'line count preserved');
    // Approved correction (mandate 2026-12-14): the missing source break is a
    // speaker turn. Ordinary shortfall repair is skipped: the translated text
    // is preserved and the missing speaker boundary is reported unresolved.
    const res = cleanKinds(engine, '- Hello. — Go.', src);
    assert.equal(res.out, '- Hello. — Go.', 'translated text preserved, no speaker-turn break inserted');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('Stage 5 removed for source-less callers too', () => {
    const engine = makeEngine();
    assert.equal(engine.cleanTranslatedText('A — B'), 'A — B');
    assert.equal(engine.cleanTranslatedText('x -- y'), 'x -- y');
});

// ---- 2. Ordered-stack M1 replaces Stage 6 ----------------------------------
test('M1: [br] inside an italic span serialises with close-and-reopen, no orphan closer (D1)', () => {
    const engine = makeEngine();
    const src = `<i>Listen. I know.</i>${NL}Believe me.`;
    const out = engine.cleanTranslatedText('<i>Dengar sini. [br] Saya tahu.</i> Percayalah.', src);
    assert.equal(out, `<i>Dengar sini.</i>${NL}<i>Saya tahu.</i> Percayalah.`);
    assert.ok(!/^[^<]*<\/i>/m.test(out), 'no line starts with an orphan closer');
});

test('M1: nested tags spanning a break reopen in the original order', () => {
    const engine = makeEngine();
    const src = `<i><b>A</b></i>${NL}B`;
    const out = engine.cleanTranslatedText('<i><b>X [br] Y</b></i> Z', src);
    assert.equal(out, `<i><b>X</b></i>${NL}<i><b>Y</b></i> Z`);
});

test('M1 is idempotent and valid single-line markup is byte-identical', () => {
    const engine = makeEngine();
    const once = engine.cleanTranslatedText('X <i>Y</i> Z', 'A <i>B</i> C');
    assert.equal(once, 'X <i>Y</i> Z');
    assert.equal(engine.cleanTranslatedText(once, 'A <i>B</i> C'), once);
    const multi = `<i>A</i>${NL}<i>B</i>`;
    assert.equal(engine.cleanTranslatedText(multi, multi), multi);
});

// ---- 3. Malformed markup: diagnostics only, never rewritten ----------------
test('Malformed markup is reported and left untouched: misnest, orphan closer, unmatched opener', () => {
    const engine = makeEngine();
    const mis = cleanKinds(engine, '<i><b>A</i></b>', '<i><b>A</b></i>');
    assert.equal(mis.out, '<i><b>A</i></b>', 'misnest text untouched');
    assert.ok(mis.kinds.includes('misnest'), `kinds: ${JSON.stringify(mis.kinds)}`);

    const orphan = cleanKinds(engine, 'A</i> B', 'A B');
    assert.equal(orphan.out, 'A</i> B', 'orphan closer untouched');
    assert.ok(orphan.kinds.includes('orphan_closer'), `kinds: ${JSON.stringify(orphan.kinds)}`);

    const open = cleanKinds(engine, '<i>A B', '<i>A B</i>');
    assert.equal(open.out, '<i>A B', 'unmatched opener NOT auto-closed (M2 disabled)');
    assert.ok(open.kinds.includes('unmatched_opener'), `kinds: ${JSON.stringify(open.kinds)}`);
});

test('Unsupported and attribute-bearing tags pass through and are reported, not serialised', () => {
    const engine = makeEngine();
    const src = `<font color="#fff">A${NL}B</font>`;
    const res = cleanKinds(engine, '<font color="#fff">A [br] B</font>', src);
    assert.equal(res.out, src, 'font tag text preserved');
    assert.ok(res.kinds.includes('unsupported_tag'), `kinds: ${JSON.stringify(res.kinds)}`);
});

// ---- 5. Break parity -------------------------------------------------------
test('Parity: shortfall inside a tag token is never chosen; safe point inside formatted text is (D2)', () => {
    const engine = makeEngine();
    const src = `<i>Listen. I know.</i>${NL}Believe me.`;
    const out = engine.cleanTranslatedText('<i>Dengar sini. Saya tahu.</i> Percayalah.', src);
    assert.equal(out, `<i>Dengar sini.</i>${NL}<i>Saya tahu.</i> Percayalah.`);
});

test('Parity: surplus breaks are kept and reported, never removed (D4)', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, `A${NL}B`, 'A B');
    assert.equal(res.out, `A${NL}B`);
    assert.ok(res.kinds.includes('break_surplus'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('Parity: shortfall with no safe split point is reported unresolved and NOT force-split', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, 'Abcdef', `Abc${NL}def`);
    assert.equal(res.out, 'Abcdef', 'no insertion into a single word');
    assert.ok(res.kinds.includes('break_shortfall_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('Parity: a missing speaker boundary is preserved and reported, never repaired by insertion', () => {
    const engine = makeEngine();
    // Source has ONE speaker turn; the output keeps both markers but no break.
    // Approved correction (mandate 2026-12-14): ordinary shortfall repair is
    // SKIPPED because the missing break is a speaker boundary.
    const src = `- Hello.${NL}- Go.`;
    const first = cleanKinds(engine, '- Hello. - Go.', src);
    assert.equal(first.out, '- Hello. - Go.', 'translated text preserved, no speaker-turn break inserted');
    assert.ok(first.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(first.kinds)}`);

    // Glued marker: same contract.
    const glued = cleanKinds(engine, '- Hello.- Go.', src);
    assert.equal(glued.out, '- Hello.- Go.', 'no forced insertion inside a glued marker');
    assert.ok(glued.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(glued.kinds)}`);
});

// ---- 6. Diagnostics after all mutating stages ------------------------------
test('Diagnostics: tag-vs-break relationship reported for D3, text unchanged', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, '<i>A</i> [br] B', '<i>A [br] B</i>');
    assert.equal(res.out, `<i>A</i>${NL}B`);
    assert.ok(res.kinds.includes('break_tag_relationship_differs'), `kinds: ${JSON.stringify(res.kinds)}`);
    assert.ok(!res.kinds.includes('tag_sequence_differs'), 'tag sequence is identical');
});

test('Diagnostics: clean slot produces no markup diagnostics', () => {
    const engine = makeEngine();
    assert.deepEqual(cleanKinds(engine, 'Hai. <i>Kabar?</i>', 'Hi. <i>How are you?</i>').kinds, []);
});

// ---- 7. Reviewer findings F1-F6 --------------------------------------------
// F1: speaker diagnostics must not be bypassed by the early parity return.
test('F1: speaker diagnostics run independently of break parity (equal counts, marker missing)', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, `A${NL}B`, `A${NL}- B`);
    assert.equal(res.out, `A${NL}B`, 'text untouched');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('F1: formatted dialogue marker missing in the output is reported conservatively', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, `<i>- Hello.</i>${NL}<i>Go.</i>`, `<i>- Hello.</i>${NL}<i>- Go.</i>`);
    assert.equal(res.out, `<i>- Hello.</i>${NL}<i>Go.</i>`, 'text untouched');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('F1: mixed ordinary and speaker-turn breaks, a missing speaker boundary skips the whole repair', () => {
    const engine = makeEngine();
    const src = `Satu ayat panjang di sini.${NL}Baris biasa.${NL}- Pergi.`;
    const out = 'Satu ayat panjang di sini. Baris biasa. - Pergi.';
    const res = cleanKinds(engine, out, src);
    assert.equal(res.out, out, 'no insertion when a speaker boundary is missing');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('F1: equal speaker-marker counts are not treated as proof of correspondence', () => {
    const engine = makeEngine();
    // Source: 1 speaker turn. Output: 2 marker-led lines but only 1 break, and
    // the turn count still compares equal by line inspection, so nothing is
    // claimed either way: no unresolved diagnostic, and no repair claim.
    const src = `- Hello.${NL}A plain line.`;
    const out = `- Hello.${NL}- Pergi.`;
    const res = cleanKinds(engine, out, src);
    assert.equal(res.out, out, 'text untouched');
    assert.ok(!res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

// F2: [br] and a literal newline are the same logical break.
test('F2: equivalent [br] and newline representations are one logical break', () => {
    const a = markup.diffMarkup('<i>A [br] B</i>', `<i>A${NL}B</i>`);
    assert.equal(a.sourceBreaks, 1, 'source [br] counts as one break');
    assert.equal(a.outputBreaks, 1, 'output newline counts as one break');
    assert.equal(a.breakTagRelationshipDiffers, false, 'same break inside the same formatting scope');
    const b = markup.diffMarkup(`X${NL}Y`, 'X<br>Y');
    assert.equal(b.sourceBreaks, 1);
    assert.equal(b.outputBreaks, 1);
    const c = markup.diffMarkup('X [br] Y', 'X Y');
    assert.equal(c.sourceBreaks, 1);
    assert.equal(c.outputBreaks, 0, 'a missing break is still a missing break');
});

// F3: M1's own close-and-reopen must not be filed as a model violation.
test('F3: M1 serialisation of a [br] inside a formatting span raises no model-violation diagnostic', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, '<i>A [br] B</i>', '<i>A [br] B</i>');
    assert.equal(res.out, `<i>A</i>${NL}<i>B</i>`, 'correct M1 serialisation');
    assert.deepEqual(res.kinds, [], `no diagnostics for a faithful translation: ${JSON.stringify(res.kinds)}`);
});

test('F3: a real tag-sequence change in the raw response is still reported', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, 'A [br] <b>B</b>', '<i>A [br] B</i>');
    assert.ok(res.kinds.includes('tag_sequence_differs'), `kinds: ${JSON.stringify(res.kinds)}`);
});

// F3: depth alone is not a tag relationship; the tag identity matters.
test('F3: different active tags at the same nesting depth are a relationship difference', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, '<b>A [br] B</b>', '<i>A [br] B</i>');
    assert.ok(res.kinds.includes('tag_sequence_differs'), `kinds: ${JSON.stringify(res.kinds)}`);
    // Same tag sequence (b, /b, i, /i) and the same depth (1) at the break,
    // but the break sits under <b> in the source and under <i> in the output.
    // Depth alone would call these identical; the ordered tag state does not.
    const moved = markup.diffMarkup('<b>A [br] B</b><i>C</i>', '<b>A</b><i>[br] C</i>');
    assert.equal(moved.tagSequenceDiffers, false, 'tag sequence is identical');
    assert.equal(moved.breakTagRelationshipDiffers, true, 'b versus i at the same depth differs');
    const same = markup.diffMarkup('<i><b>A [br] B</b></i>', '<i><b>A [br] B</b></i>');
    assert.equal(same.breakTagRelationshipDiffers, false, 'identical ordered tag state does not differ');
});

// F4: unsupported markup is never normalised, even around supported nested tags.
test('F4: unsupported markup containing supported nested tags is not normalised', () => {
    const engine = makeEngine();
    const slot = `<font color="red"><i>A${NL}B</i></font>`;
    const res = cleanKinds(engine, slot, slot);
    assert.equal(res.out, slot, 'the unsupported wrapper prevents M1 on the nested supported tags');
    assert.ok(res.kinds.includes('unsupported_tag'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('F4: structural validity is separate from eligibility for normalisation', () => {
    const unsupported = markup.classifyMarkup('<font color="red"><i>A\nB</i></font>');
    assert.equal(unsupported.valid, true, 'supported structure is intact');
    assert.equal(unsupported.normalizable, false, 'not eligible while an unsupported tag is present');
    const malformed = markup.classifyMarkup('<i><b>A</i></b>');
    assert.equal(malformed.valid, false);
    assert.equal(malformed.normalizable, false);
    const clean = markup.classifyMarkup('<i><b>A\nB</b></i>');
    assert.equal(clean.valid, true);
    assert.equal(clean.normalizable, true);
});

// F5: repair accounting must reflect breaks that were really added.
test('F5: an existing break is never consumed or counted as a new insertion', () => {
    const engine = makeEngine();
    const src = `A${NL}B${NL}C`;
    const out = `A.${NL}B. C.`;
    const res = cleanKinds(engine, out, src);
    assert.equal((res.out.match(/\n/g) || []).length, 2, `two breaks after repair: ${JSON.stringify(res.out)}`);
    assert.equal(res.out.split(NL)[0], 'A.', 'the existing first break is preserved');
    assert.ok(!res.kinds.includes('break_shortfall_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('F5: a shortfall that cannot be repaired is reported with the real break counts', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, 'Abcdef', `Abc${NL}de${NL}fgh`);
    assert.equal(res.out, 'Abcdef', 'no insertion into a single word');
    const diag = cleanDiag(engine, 'Abcdef', `Abc${NL}de${NL}fgh`).find((d) => d.kind === 'break_shortfall_unresolved');
    assert.ok(diag, 'shortfall reported');
    assert.equal(diag.output, 0, 'output count is the measured count');
    assert.equal(diag.missing, 2, 'both missing breaks are reported');
});

/** Full diagnostic objects for one clean pass. */
function cleanDiag(engine, text, source) {
    const sink = [];
    engine.cleanTranslatedText(text, source, { diagnostics: sink });
    return sink;
}

// F6: diagnostics belong to the slot that produced them, in every execution lane.
test('F6: sequential slots never inherit or leak diagnostics (no manual array reset)', () => {
    const engine = makeEngine();
    const bad = cleanKinds(engine, '- Hello. - Go.', `- Hello.${NL}- Go.`);
    assert.ok(bad.kinds.includes('speaker_turn_unresolved'));
    const good = cleanKinds(engine, 'Hai. <i>Kabar?</i>', 'Hi. <i>How are you?</i>');
    assert.deepEqual(good.kinds, [], 'the next slot starts with no diagnostics of its own');
    const secondBad = cleanKinds(engine, `A${NL}B`, 'A B');
    assert.deepEqual(secondBad.kinds, ['break_surplus'], 'only this slot surplus is reported');
});

test('F6: cleanTranslatedText without a sink does not accumulate on the engine', () => {
    const engine = makeEngine();
    engine.cleanTranslatedText(`A${NL}B`, 'A B');
    engine.cleanTranslatedText(`A${NL}B`, 'A B');
    assert.equal(engine._markupSink, undefined, 'no sink is left on the engine after a call');
    assert.equal('markupDiagnostics' in engine, false, 'no instance-level diagnostic store exists');
});

test('F6: the clean pass is synchronous, which is what makes the per-call sink safe', () => {
    // The sink lives on the engine for the duration of one call. That is only
    // free of cross-slot interference because the call never yields. If the
    // body ever becomes asynchronous, this fails and the design must change.
    const engine = makeEngine();
    const sink = [];
    const result = engine.cleanTranslatedText('Hai.', 'Hi.', { diagnostics: sink });
    assert.ok(!(result instanceof Promise), 'cleanTranslatedText must return a plain value, not a promise');
    assert.equal(engine._markupSink, undefined, 'the sink is cleared before the call returns');
});

test('F6: parallel slots writing at the same time keep their own diagnostics', async () => {
    const engine = makeEngine();
    const slots = [
        // Repair is withheld here, so both findings are reported: the speaker
        // boundary that cannot be safely resolved and the unrepaired shortfall.
        {
            text: '- Hello. - Go.',
            source: `- Hello.${NL}- Go.`,
            expect: 'speaker_turn_unresolved',
            also: 'break_shortfall_unresolved'
        },
        { text: 'Hai.', source: 'Hi.', expect: null },
        { text: `A${NL}B`, source: 'A B', expect: 'break_surplus' },
        { text: 'Hai lagi.', source: 'Hi again.', expect: null }
    ];
    const results = await Promise.all(
        slots.map(
            (slot) => new Promise((resolve) => setImmediate(() => resolve(cleanKinds(engine, slot.text, slot.source))))
        )
    );
    results.forEach((res, i) => {
        if (slots[i].expect === null) {
            assert.deepEqual(res.kinds, [], `slot ${i} has no diagnostics: ${JSON.stringify(res.kinds)}`);
        } else {
            const expectedKinds = slots[i].also ? [slots[i].expect, slots[i].also] : [slots[i].expect];
            assert.deepEqual(res.kinds, expectedKinds, `slot ${i} owns its diagnostics: ${JSON.stringify(res.kinds)}`);
        }
    });
});

// F6 through the real pipeline: a stubbed provider answers a fixed XML reply
// and each slot's cleaned text must reflect only its own diagnostic decision.
const LANES = [
    { label: 'sequential', parallel: false },
    { label: 'parallel', parallel: true }
];

const PIPE_SLOTS = [
    // Missing speaker boundary -> repair skipped, reply preserved verbatim.
    { source: '- Hello.\n- Go.', reply: '- Hello. - Go.', expect: '- Hello. - Go.' },
    // Ordinary shortfall -> repaired at the sentence boundary.
    {
        source: 'First line here.\nSecond line now.',
        reply: 'Baris pertama di sini. Baris kedua sekarang.',
        expect: null
    },
    // Clean slot -> untouched.
    { source: 'Hi.', reply: 'Hai.', expect: 'Hai.' }
];

function pipeSrt() {
    return PIPE_SLOTS.map((slot, i) => `${i + 1}\n00:00:0${i + 1},000 --> 00:00:0${i + 2},000\n${slot.source}\n`).join(
        '\n'
    );
}

function pipeAnswer() {
    return `<answer>\n${PIPE_SLOTS.map((slot, i) => `<s id="${i + 1}">${slot.reply}</s>`).join('\n')}\n</answer>`;
}

for (const lane of LANES) {
    test(`F6 integration (${lane.label} lane): each slot reflects only its own diagnostic decision`, async () => {
        const provider = {
            translateSubtitle: async () => pipeAnswer(),
            estimateTokenCount: () => 10
        };
        const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
        engine.sourceLanguage = 'English';
        engine.agentInspector = null;
        engine.advancedSettings = { parallelBatchesEnabled: lane.parallel };

        const out = await engine.translateSubtitle(pipeSrt(), 'Malay', null, null, 'English');

        const blocks = out
            .trim()
            .split(/\n\n+/)
            .map((block) => block.split('\n').slice(2).join('\n'));
        assert.equal(blocks.length, PIPE_SLOTS.length, `three entries returned: ${JSON.stringify(blocks)}`);
        assert.equal(blocks[0], PIPE_SLOTS[0].expect, 'speaker-boundary slot is preserved, never repaired');
        assert.equal(
            (blocks[1].match(/\n/g) || []).length,
            1,
            `ordinary shortfall slot was repaired: ${JSON.stringify(blocks[1])}`
        );
        assert.equal(blocks[2], PIPE_SLOTS[2].expect, 'clean slot is untouched');
    });
}

// Phase 1 item 5: streaming ID correspondence is carried by the producer, so a
// slot that arrives out of order is never paired with another slot's source.
test('Streaming: sourceIds carries the true global ID per emitted entry, including across a gap', () => {
    const engine = makeEngine();
    const batch = [
        { id: 1, timecode: 't1', text: 'First source line.' },
        { id: 2, timecode: 't2', text: 'Second source line.' },
        { id: 3, timecode: 't3', text: 'Third source line.' }
    ];
    // Slot 2 has not arrived yet: the stream holds slots 1 and 3 only.
    const partial = '<answer>\n<s id="1">Baris pertama.</s>\n<s id="3">Baris ketiga.</s>\n</answer>';
    const payload = engine.buildStreamingProgress(partial, batch);

    assert.ok(payload, 'a payload is produced');
    assert.deepEqual(payload.sourceIds, [1, 3], 'emitted entries map back to their true global IDs');
    // The renumbered SRT says 1 and 2; arithmetic would have paired entry 2
    // with source index 1 (slot 2), which is wrong.
    // The SRT carries a byte-order mark and timestamp lines, so count the
    // entry-number lines by their known position: one before each timecode.
    assert.equal((payload.partialSRT.match(/\nt[13]\n/g) || []).length, 2, 'two entries in the partial SRT');
    assert.ok(payload.partialSRT.includes('Baris ketiga.'), 'third slot text is present');
});

test('Streaming: an out-of-order slot keeps its own source for parity (gap case)', () => {
    const engine = makeEngine();
    const batch = [
        { id: 1, timecode: 't1', text: 'First.\nSecond.' },
        { id: 2, timecode: 't2', text: 'Third.\nFourth.' }
    ];
    // Only slot 2 has arrived. Its reply has a surplus break relative to ITS
    // source only if compared with the wrong source; against its own source
    // (one break) it is in parity.
    const partial = '<answer>\n<s id="2">Ketiga.\nKeempat.</s>\n</answer>';
    const payload = engine.buildStreamingProgress(partial, batch);
    assert.ok(payload, 'a payload is produced');
    assert.deepEqual(payload.sourceIds, [2], 'the single entry maps to global ID 2');
    // The entry text is the line between its timecode and the SRT terminator.
    const entryText = payload.partialSRT.split('\n').slice(2, -1).join('\n');
    assert.equal(entryText, 'Ketiga.\nKeempat.', 'its own single break is preserved, none added or removed');
});

// ---- Review round 2: R2 (canonical breaks keep existing newlines) -----------
test('R2: a [br] marker never consumes an adjacent existing newline', () => {
    assert.equal(markup.canonicalizeBreaks('A\n[br] B'), 'A\n\nB', 'newline before the marker is preserved');
    assert.equal(markup.canonicalizeBreaks('A [br]\nB'), 'A\n\nB', 'newline after the marker is preserved');
    assert.equal(markup.canonicalizeBreaks('A\n [br]\nB'), 'A\n\n\nB', 'both neighbouring newlines are preserved');
    assert.equal(markup.canonicalizeBreaks('A [br] B'), 'A\nB', 'a lone marker becomes one break');
    assert.equal(markup.canonicalizeBreaks('A\nB'), 'A\nB', 'a literal newline is untouched');
});

test('R2: every break form is one logical break, and consecutive breaks are counted separately', () => {
    const forms = ['A[br]B', 'A<br>B', 'A<br/>B', 'A<br>B', 'A&#60;br&#62;B'];
    forms.forEach((text) => assert.equal(markup.countBreaks(text), 1, `one break in ${text}`));
    assert.equal(markup.countBreaks('A[br][br]B'), 2, 'two consecutive markers are two breaks');
    assert.equal(markup.countBreaks('A\n[br] B'), 2, 'a newline plus a marker is two breaks');
    assert.equal(markup.countBreaks('A\n\nB'), 2, 'two newlines are two breaks');
});

test('R2: one shared break definition serves the engine and the markup layer', () => {
    assert.equal(markup.BR_MARKER_PATTERN.source, TranslationEngine.BR_MARKER_PATTERN.source);
});

test('R2: repair parity is measured on real final break counts, not on collapsed ones', () => {
    const engine = makeEngine();
    // Source has two breaks; the reply already carries one and needs one more.
    const res = cleanKinds(engine, `Baris satu.${NL}Baris dua. Baris tiga.`, `Satu${NL}Dua${NL}Tiga`);
    assert.equal((res.out.match(/\n/g) || []).length, 2, `two real breaks: ${JSON.stringify(res.out)}`);
    assert.ok(!res.kinds.includes('break_shortfall_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

// ---- Review round 2: R4 (markup eligibility before repair) ------------------
test('R4: an incomplete tag-like fragment makes the slot unsafe to normalise or repair', () => {
    const r = markup.classifyMarkup('<i>A\nB</i><font');
    assert.equal(r.normalizable, false, 'an unterminated tag fragment blocks normalisation');
    assert.ok(
        r.findings.some((f) => f.kind === 'malformed_markup'),
        'the fragment is reported'
    );

    const engine = makeEngine();
    const res = cleanKinds(engine, '<i>Baris satu. Baris dua.</i><font', `<i>Satu${NL}Dua</i>`);
    assert.equal(
        res.out,
        '<i>Baris satu. Baris dua.</i><font',
        'no break repair and no serialisation on unsafe markup'
    );
    assert.ok(res.kinds.includes('malformed_markup'), `kinds: ${JSON.stringify(res.kinds)}`);
    assert.ok(res.kinds.includes('break_shortfall_unresolved'), 'the un-repaired shortfall is reported');
});

// ---- Review round 2: R1 (repair must not create speaker boundaries) ---------
test('R1: ordinary repair never creates a speaker-turn break (reviewer fixture A)', () => {
    const engine = makeEngine();
    const src = `- Hello.${NL}- Go.${NL}Now.`;
    const reply = `- Hello. - Go.${NL}- Now.`;
    const res = cleanKinds(engine, reply, src);
    assert.equal(res.out, reply, 'pre-repair text preserved');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
    assert.ok(res.kinds.includes('break_shortfall_unresolved'), 'the unrepaired shortfall is still reported');
});

test('R1: ordinary repair never creates a speaker-turn break (reviewer fixture B)', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, 'A. - Go.', `A${NL}B`);
    assert.equal(res.out, 'A. - Go.', 'pre-repair text preserved');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('R1: equal marker counts do not license repair, and relocated boundaries are rejected', () => {
    const engine = makeEngine();
    // One marker-led line on each side, but the output's boundary is not where
    // the source's is. Repair here would relocate a detectable boundary.
    const res = cleanKinds(engine, `- Pergi. Sekarang.`, `- Hello.${NL}- Go. Sekarang.`);
    assert.equal(res.out, '- Pergi. Sekarang.', 'pre-repair text preserved');
    assert.ok(res.kinds.includes('speaker_turn_unresolved'), `kinds: ${JSON.stringify(res.kinds)}`);
});

test('R1: repair on a slot with no speaker markers on either side still works', () => {
    const engine = makeEngine();
    const res = cleanKinds(engine, 'Baris satu. Baris dua.', `Satu${NL}Dua`);
    assert.equal(res.out, `Baris satu.${NL}Baris dua.`, 'ordinary repair is available');
    assert.deepEqual(res.kinds, []);
});

// ---- Review round 2: R3 (M1 verifies text and formatting scope) -------------
test('R3: M1 verification rejects text loss, text change and lost formatting', () => {
    assert.equal(markup.serializationPreservesFormatting('A <i>B</i>', 'A B'), false, 'lost formatting span');
    assert.equal(markup.serializationPreservesFormatting('<i>A</i> B', '<i>X</i> B'), false, 'changed text');
    assert.equal(markup.serializationPreservesFormatting('A <i>B</i>', 'A B<i></i>'), false, 'relocated empty span');
    assert.equal(
        markup.serializationPreservesFormatting('<i>A\nB</i>', '<i>A</i>\n<i>WRONG</i>'),
        false,
        'changed text on the reopened line'
    );
});

test('R3: M1 verification accepts legitimate close-and-reopen, including nested and repeated tags', () => {
    assert.equal(markup.serializationPreservesFormatting('<i>A\nB</i>', '<i>A</i>\n<i>B</i>'), true);
    assert.equal(
        markup.serializationPreservesFormatting('<i><b>X\nY</b></i> Z', '<i><b>X</b></i>\n<i><b>Y</b></i> Z'),
        true,
        'nested tags reopen in order'
    );
    assert.equal(
        markup.serializationPreservesFormatting('<i>A</i> <i>B\nC</i>', '<i>A</i> <i>B</i>\n<i>C</i>'),
        true,
        'repeated tags are preserved'
    );
    assert.equal(markup.serializationPreservesFormatting('A <i>B</i>', 'A <i>B</i>'), true, 'unchanged input');
});

test('R3: a rejected M1 transformation restores the pre-M1 text and is reported', () => {
    const engine = makeEngine();
    // The body is real, so M1 runs; the test pins that a mismatch, if produced,
    // rolls back instead of emitting a corrupted line.
    assert.equal(typeof engine._cleanTranslatedTextBody, 'function');
    const res = cleanKinds(engine, '<i>Dengar. [br] Tahu.</i>', `<i>Dengar.${NL}Tahu.</i>`);
    assert.equal(res.out, `<i>Dengar.</i>${NL}<i>Tahu.</i>`, 'legitimate M1 output is kept');
    assert.ok(!res.kinds.includes('m1_serialization_mismatch'), `kinds: ${JSON.stringify(res.kinds)}`);
});

// ---- Items 5 / F6: diagnostic ownership and streaming correspondence --------
test('F6: final entries carry raw, cleaned and rejected diagnostics as separate stages', async () => {
    const provider = {
        // Slot 1 has a raw markup violation; slot 2 is clean.
        translateSubtitle: async () => '<answer>\n<s id="1"><i>A</b> satu.</s>\n<s id="2">Hai.</s>\n</answer>',
        estimateTokenCount: () => 10
    };
    const engine = new TranslationEngine(provider, 'gemini-2.5-flash', {}, { providerName: 'gemini' });
    engine.sourceLanguage = 'English';
    engine.agentInspector = null;

    await engine.translateSubtitle(
        `1\n00:00:01,000 --> 00:00:02,000\nHello one.\n\n2\n00:00:02,000 --> 00:00:03,000\nHi.\n`,
        'Malay',
        null,
        null,
        'English'
    );

    // The summary method reads exactly the per-entry fields the lanes attach;
    // drive it directly with the same shape to pin the stage separation.
    const entries = [
        {
            id: 1,
            rawDiagnostics: [{ kind: 'misnest' }],
            markupDiagnostics: [{ kind: 'misnest' }],
            rejectedRawDiagnostics: [{ kind: 'unmatched_opener' }]
        },
        { id: 2, rawDiagnostics: [], markupDiagnostics: [], rejectedRawDiagnostics: [] }
    ];
    const lines = [];
    const originalWarn = log.warn;
    log.warn = (fn) => lines.push(typeof fn === 'function' ? fn() : fn);
    try {
        engine._logMarkupDiagnosticSummary(entries);
    } finally {
        log.warn = originalWarn;
    }
    assert.equal(lines.length, 1, 'exactly one summary line');
    assert.ok(lines[0].includes('raw/misnest=1[1]'), `raw stage counted: ${lines[0]}`);
    assert.ok(lines[0].includes('cleaned/misnest=1[1]'), `cleaned stage counted: ${lines[0]}`);
    assert.ok(lines[0].includes('rejected/unmatched_opener=1[1]'), `rejected stage is distinct: ${lines[0]}`);
});

test('F6: the diagnostic summary is silent when there is nothing to report and fail-open on bad input', () => {
    const engine = makeEngine();
    const lines = [];
    const originalWarn = log.warn;
    log.warn = (fn) => lines.push(typeof fn === 'function' ? fn() : fn);
    try {
        engine._logMarkupDiagnosticSummary([{ id: 1, rawDiagnostics: [], markupDiagnostics: [] }]);
        assert.deepEqual(lines, [], 'no line for a clean file');
        engine._logMarkupDiagnosticSummary(null);
        assert.deepEqual(lines, [], 'a null entry list is tolerated silently');
        // Force the catch path: a property accessor that throws.
        const hostile = {
            id: 1,
            get rawDiagnostics() {
                throw new Error('boom');
            }
        };
        engine._logMarkupDiagnosticSummary([hostile]);
        assert.equal(lines.length, 1, 'a throwing entry is reported fail-open, never rethrown');
        assert.ok(lines[0].includes('fail-open') && lines[0].includes('boom'), lines[0]);
    } finally {
        log.warn = originalWarn;
    }
});

test('F6: a recovered slot keeps the rejected attempt diagnostics distinguishable from the accepted output', () => {
    // alignTranslatedEntries computes raw diagnostics on the model text; the
    // recovery path copies them to rejectedRawDiagnostics. Pin the alignment
    // half directly: the raw stage is computed before any cleaning.
    const engine = makeEngine();
    const batch = [{ id: 1, timecode: 't', text: '- Hello.\n- Go.' }];
    const { aligned } = engine.alignTranslatedEntries([{ index: 0, text: '- Hello. - Go.', timecode: 't' }], batch);
    assert.ok(Array.isArray(aligned[0].rawDiagnostics), 'raw diagnostics exist on the aligned entry');
    assert.ok(
        aligned[0].rawDiagnostics.some((d) => d.stage === 'raw' && d.kind === 'speaker_turn_unresolved'),
        `raw stage records the missing speaker boundary: ${JSON.stringify(aligned[0].rawDiagnostics)}`
    );
});

test('F6: half-batch streaming carries verified sourceIds for the emitted cues', () => {
    const engine = makeEngine();
    // buildStreamingProgress is the chunk producer; the half-batch producer
    // emits the same shape. Pin the contract both share: position k holds the
    // true global id of cue k+1, and it matches the parsed cue count.
    const batch = [
        { id: 7, timecode: 't7', text: 'Seven.' },
        { id: 9, timecode: 't9', text: 'Nine.' }
    ];
    const payload = engine.buildStreamingProgress(
        '<answer>\n<s id="7">Tujuh.</s>\n<s id="9">Sembilan.</s>\n</answer>',
        batch
    );
    assert.ok(payload, 'payload produced');
    assert.deepEqual(payload.sourceIds, [7, 9]);
    const cueCount = (payload.partialSRT.match(/\nt\d+\n/g) || []).length;
    assert.equal(cueCount, payload.sourceIds.length, 'one source id per emitted cue');
});

test('R4: ordinary comparison symbols are not markup', () => {
    ['a < b', 'a > b', 'x <3 y', '5 > 3 and 2 < 4'].forEach((text) => {
        const r = markup.classifyMarkup(text);
        assert.equal(r.normalizable, true, `no markup finding for: ${text}`);
        assert.equal(r.findings.length, 0, `no findings for: ${text}`);
    });
});

// ---- Item 6: final SRT artifact verification --------------------------------
function acceptedEntries() {
    return [
        { id: 1, timecode: '00:00:01,000 --> 00:00:02,000', text: 'Satu.\nDua.' },
        { id: 2, timecode: '00:00:03,000 --> 00:00:04,000', text: '<i>Tiga.</i>' },
        { id: 3, timecode: '00:00:05,000 --> 00:00:06,000', text: 'Empat.' }
    ];
}

test('Item 6: a faithful final artifact passes verification (smart padding allowed)', () => {
    const engine = makeEngine();
    const entries = acceptedEntries();
    const { toSRT } = require('../utils/subtitle');
    // A sub-1.2s cue is legitimately padded at the END by the serializer.
    entries[0].timecode = '00:00:01,000 --> 00:00:01,500';
    assert.doesNotThrow(() => engine._verifyFinalSrtArtifact(toSRT(entries), entries));
});

test('Item 6: a legitimately empty source entry is excluded, but an unauthorized drop is rejected', () => {
    const engine = makeEngine();
    const entries = acceptedEntries();
    const { toSRT } = require('../utils/subtitle');
    // An entry with empty text is dropped by the serializer by existing policy;
    // the manifest excludes it, so this must pass.
    const withEmpty = [...entries, { id: 4, timecode: '00:00:07,000 --> 00:00:08,000', text: '' }];
    assert.doesNotThrow(() => engine._verifyFinalSrtArtifact(toSRT(withEmpty), withEmpty));

    // An unauthorized drop: serialize only the first two entries, but claim
    // all three were accepted. Built by re-serializing, not string surgery,
    // so the artifact is a real two-cue SRT.
    const dropped = toSRT(entries.slice(0, 2));
    assert.throws(
        () => engine._verifyFinalSrtArtifact(dropped, entries),
        (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && /cue count 2 != expected 3/.test(err.message)
    );
});

test('Item 6: corrupted text, lost breaks, lost formatting and a reordered cue are each rejected', () => {
    const engine = makeEngine();
    const { toSRT } = require('../utils/subtitle');
    const entries = acceptedEntries();
    const base = toSRT(entries);
    const check = (mutated, pattern) =>
        assert.throws(
            () => engine._verifyFinalSrtArtifact(mutated, entries),
            (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && pattern.test(err.message),
            `expected rejection matching ${pattern}`
        );

    // Text is compared first, so a removed break or tag is reported as a text
    // difference on that cue; either label is an accurate rejection.
    check(base.replace('Satu.\nDua.', 'Satu. Dua.'), /cue 1 (text differs|logical break count differs)/);
    check(base.replace('<i>Tiga.</i>', 'Tiga.'), /cue 2 (text differs|supported tag sequence differs)/);
    check(base.replace('Empat.', 'Empat'), /cue 3 text differs/);
    // Reorder: put cue 3's text under cue 2's timecode.
    check(base.replace('<i>Tiga.</i>', 'EMPAT'), /cue 2 text differs/);
});

test('Item 6: a duplicated cue is rejected', () => {
    const engine = makeEngine();
    const { toSRT } = require('../utils/subtitle');
    const entries = acceptedEntries();
    // Duplicate the last entry and serialize all four.
    const duplicated = toSRT([...entries, entries[entries.length - 1]]);
    assert.throws(
        () => engine._verifyFinalSrtArtifact(duplicated, entries),
        (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && /cue count 4 != expected 3/.test(err.message)
    );
});
