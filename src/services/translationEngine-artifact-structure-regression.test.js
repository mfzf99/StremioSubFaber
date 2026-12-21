/**
 * [PHASE 1A STRUCTURAL CONTRACT COMPLETION — Owner mandate 2026-12-14]
 *
 * Red-first coverage for three incomplete structural checks in the final SRT
 * artifact verifier:
 *   1. Contract A — the required SOURCE cue identities (not merely a count).
 *   2. Contract B — the SERIALIZED cue identity (the number `toSRT` emits).
 *   3. Timestamp integrity — the end time under the existing smart-padding rule.
 *
 * Each test was observed FAILING against the previous verifier before the
 * correction was applied. Evidence tag: RUNTIME.
 */
const test = require('node:test');
const assert = require('node:assert');
const TranslationEngine = require('./translationEngine');
const { toSRT, parseSRT } = require('../utils/subtitle');

const NL = String.fromCharCode(10);

function makeEngine() {
    const engine = Object.create(TranslationEngine.prototype);
    engine.isRtlTarget = false;
    engine.translationStats = { incidents: [] };
    engine._brParityAddedCount = 0;
    return engine;
}

function verify(srt, accepted, requiredSourceIds) {
    makeEngine()._verifyFinalSrtArtifact(srt, accepted, requiredSourceIds);
}

const rejects = (pattern) => (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && pattern.test(err.message);

function entries(list) {
    return list.map(([id, text], i) => ({
        id,
        timecode: `00:00:0${i + 1},000 --> 00:00:0${i + 1},500`,
        text
    }));
}

// ---- 1. Contract A: authoritative source manifest ---------------------------
test('Contract A: a required source cue cannot be replaced numerically by a later cue (reviewer fixture)', () => {
    // Source: ID 1 required, ID 2 required, ID 3 legitimately empty.
    // Accepted: ID 2 lost its translation; ID 3 unexpectedly has text.
    // The artifact holds two cues, so a COUNT check passes. The required
    // identity 2 is missing and must be rejected.
    const accepted = entries([
        [1, 'Satu.'],
        [2, ''],
        [3, 'Tiga.']
    ]);
    const srt = toSRT(accepted);
    assert.equal((srt.match(/\n00:/g) || []).length, 2, 'fixture sanity: two cues serialized');
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/required source cue 2/));
});

test('Contract A: required IDs must appear in order and exactly once', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, 'Dua.']
    ]);
    const srt = toSRT(accepted);
    assert.doesNotThrow(() => verify(srt, accepted, [1, 2]), 'faithful artifact with a full manifest passes');

    // Serialized order reversed relative to the required order.
    const reversed = toSRT([accepted[1], accepted[0]]);
    assert.throws(() => verify(reversed, [accepted[1], accepted[0]], [1, 2]), rejects(/order/));

    // Required cue 1 absent entirely.
    const one = toSRT([accepted[1]]);
    assert.throws(() => verify(one, [accepted[1]], [1, 2]), rejects(/required source cue 1/));
});

test('Contract A: a legitimately empty source cue is not required', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, '']
    ]);
    const srt = toSRT(accepted);
    assert.doesNotThrow(() => verify(srt, accepted, [1]), 'empty source cue 2 is excluded from the manifest');
});

test('Contract A: a required cue that is present but empty is rejected', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, 'Dua.']
    ]);
    const srt = toSRT(accepted).replace('Satu.', '');
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/required source cue 1/));
});

// ---- 2. Contract B: serialized cue identity ---------------------------------
test('Contract B: a duplicated serialized cue ID is rejected', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, 'Dua.']
    ]);
    const srt = toSRT(accepted).replace(`${NL}2${NL}00:00:02,000`, `${NL}1${NL}00:00:02,000`);
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/id 1 != expected 2|cue 2 id/));
});

test('Contract B: an incorrect serialized cue ID is rejected', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, 'Dua.']
    ]);
    const srt = toSRT(accepted).replace(`${NL}2${NL}00:00:02,000`, `${NL}99${NL}00:00:02,000`);
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/id 99 != expected 2|cue 2 id/));
});

test('Contract B: the existing text, break and markup checks are retained', () => {
    // Cue 1 carries a real logical break; cue 2 carries a real supported tag.
    const accepted = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:03,000', text: `Satu.${NL}Dua.` },
        { id: 2, timecode: '00:00:04,000 --> 00:00:06,000', text: '<i>Tiga.</i>' }
    ];
    const base = toSRT(accepted);
    // Fixture sanity: the break and the tag are really in the artifact.
    assert.ok(base.includes(`Satu.${NL}Dua.`), 'break present before mutation');
    assert.ok(base.includes('<i>Tiga.</i>'), 'tag present before mutation');

    const noBreak = base.replace(`Satu.${NL}Dua.`, 'Satu. Dua.');
    assert.notEqual(noBreak, base, 'break mutation changed the artifact');
    assert.throws(() => verify(noBreak, accepted, [1, 2]), rejects(/break|text differs/));

    const noTag = base.replace('<i>Tiga.</i>', 'Tiga.');
    assert.notEqual(noTag, base, 'tag mutation changed the artifact');
    assert.throws(() => verify(noTag, accepted, [1, 2]), rejects(/tag sequence|text differs/));

    const retext = base.replace('Satu.', 'SATU');
    assert.notEqual(retext, base, 'text mutation changed the artifact');
    assert.throws(() => verify(retext, accepted, [1, 2]), rejects(/text differs/));
});

// ---- 3. Timestamp integrity under the existing padding policy --------------
test('Timestamps: an end time earlier than the start time is rejected', () => {
    const accepted = entries([
        [1, 'Satu.'],
        [2, 'Dua.']
    ]);
    const base = toSRT(accepted);
    // Cue 2 starts at 00:00:02,000; move its end BEFORE its start. The probe
    // showed the serializer pads it to 00:00:03,200, so that is the real text.
    const srt = base.replace('--> 00:00:03,200', '--> 00:00:01,900');
    assert.notEqual(srt, base, 'fixture sanity: the end time was really changed');
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/end time/));
});

test('Timestamps: an inversion already present in the accepted entry is reproduced faithfully, not rejected', () => {
    // The verifier validates SERIALIZATION. If the accepted entry itself has an
    // end earlier than its start, the artifact reproduces its input exactly;
    // that is a property of the source, not a defect serialization introduced.
    const accepted = [
        { id: 1, timecode: '00:00:59,000 --> 00:00:00,000', text: 'Satu.' },
        { id: 2, timecode: '00:00:05,000 --> 00:00:07,000', text: 'Dua.' }
    ];
    const srt = toSRT(accepted);
    assert.ok(srt.includes('00:00:59,000 --> 00:00:00,000'), 'fixture sanity: the inverted cue is serialized as given');
    assert.doesNotThrow(() => verify(srt, accepted, [1, 2]), 'a faithfully reproduced inverted source cue is accepted');
});

test('Timestamps: an unauthorized end-time extension is rejected', () => {
    const accepted = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:03,000', text: 'Satu.' },
        { id: 2, timecode: '00:00:04,000 --> 00:00:06,000', text: 'Dua.' }
    ];
    // Original duration is 2s, so no padding applies; any end change is corrupt.
    const srt = toSRT(accepted).replace('--> 00:00:03,000', '--> 00:59:59,000');
    assert.throws(() => verify(srt, accepted, [1, 2]), rejects(/end time/));
});

test('Timestamps: legitimate smart padding is still accepted', () => {
    // 500ms cue: the serializer pads the END to 1.2s. That is authorized.
    const accepted = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:01,500', text: 'Satu.' },
        { id: 2, timecode: '00:00:05,000 --> 00:00:05,500', text: 'Dua.' }
    ];
    const srt = toSRT(accepted);
    assert.ok(srt.includes('00:00:02,200'), 'fixture sanity: end was padded to 2.200');
    assert.doesNotThrow(() => verify(srt, accepted, [1, 2]));
});

// =============================================================================
// [PHASE 1A V3 — Owner approval 2026-12-18] Findings of the independent review.
// Each test below was observed FAILING against the V2 verifier before the
// correction. The serializer `toSRT` and its timing policy are unchanged.
// =============================================================================

const engine = Object.create(TranslationEngine.prototype);
const cue = (id, from, to) => ({ id, text: 'Text' + id, timecode: '00:00:' + from + ' --> 00:00:' + to });
const one = cue(1, '01,000', '01,500');
const roundTrip = (entries) =>
    engine._verifyFinalSrtArtifact(
        toSRT(entries),
        entries,
        entries.map((e) => e.id)
    );
const stamp = (t) => '0' + Math.floor(t / 1000) + ',' + String(t % 1000).padStart(3, '0');
const rejectsArtifact = (entries, srt, pattern) =>
    assert.throws(
        () =>
            engine._verifyFinalSrtArtifact(
                srt,
                entries,
                entries.map((e) => e.id)
            ),
        (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && pattern.test(err.message)
    );
// The same assertion with an EXPLICIT source manifest, which may differ from the
// accepted entries' ids. `toSRT` serializes the accepted rows; `required` is the
// authoritative list of non-empty SOURCE ids.
const verifyWithManifest = (rows, required, srt = toSRT(rows)) => engine._verifyFinalSrtArtifact(srt, rows, required);
const acceptsManifest = (rows, required, srt) => assert.doesNotThrow(() => verifyWithManifest(rows, required, srt));
const rejectsManifest = (rows, required, pattern, srt = toSRT(rows)) =>
    assert.throws(
        () => verifyWithManifest(rows, required, srt),
        (err) => err.code === 'SRT_ARTIFACT_VERIFICATION_FAILED' && pattern.test(err.message)
    );

function rejectChange(entries, before, after) {
    const base = toSRT(entries);
    const changed = base.replace(before, after);
    assert.notEqual(changed, base);
    rejectsArtifact(entries, changed, /end time/);
}

// ---- V3. Timestamp integrity: the exact end the serializer authorizes --------
test('V3 timestamps: the real serializer round trips across 1,100 next-cue starts', () => {
    // The V2 verifier capped the padding bound whenever a next cue existed, but
    // `toSRT` caps only on collision. It rejected the 99 next starts 2.201-2.299 s.
    const rejected = [];
    for (let t = 1501; t <= 2600; t += 1) {
        const entries = [one, cue(2, stamp(t), '05,000')];
        const srt = toSRT(entries);
        if (t === 2250) assert.ok(srt.includes('--> 00:00:02,200'));
        try {
            roundTrip(entries);
        } catch (err) {
            if (err.code !== 'SRT_ARTIFACT_VERIFICATION_FAILED') throw err;
            rejected.push(t);
        }
    }
    assert.deepEqual(rejected, []);
});

test('V3 timestamps: collision boundaries 2.199, 2.200, 2.201, 2.299 and 2.300 s round trip', () => {
    for (const t of [2199, 2200, 2201, 2299, 2300]) {
        const entries = [one, cue(2, stamp(t), '05,000')];
        const srt = toSRT(entries);
        const end = srt.split('-->')[1].trim().split('\n')[0];
        // Below 2.201 the padded end collides, so the cap (next start - 100 ms)
        // applies; from 2.201 on the full 1.2 s padding fits.
        assert.equal(
            end,
            t <= 2200 ? `00:00:${stamp(t - 100)}` : '00:00:02,200',
            `next start ${stamp(t)}: serialized end`
        );
        assert.doesNotThrow(() => roundTrip(entries), `next start ${stamp(t)} is accepted`);
    }
});

test('V3 timestamps: an arbitrary intermediate extension is rejected', () => {
    // The serializer pads 1.500 to 2.200. 1.600 lies inside the old permitted
    // RANGE but is not the end the serializer writes.
    rejectChange([one], '02,200', '01,600');
});

test('V3 timestamps: a zero-start cue is exempt from smart padding', () => {
    rejectChange([cue(1, '00,000', '00,500')], '00,500', '00,800');
});

test('V3 timestamps: an unchanged inversion survives but a different inversion fails', () => {
    const entries = [cue(1, '59,000', '00,000')];
    assert.doesNotThrow(() => roundTrip(entries), 'a faithfully reproduced inversion is accepted');
    rejectChange(entries, '--> 00:00:00,000', '--> 00:00:10,000');
});

test('V3 timestamps: padding never shortens a cue', () => {
    // The serializer pads 1.300 to 2.200; an artifact claiming 1.400 is not it.
    rejectChange([cue(1, '01,000', '01,300')], '02,200', '01,400');
});

test('V3 timestamps: a padded cue left unpadded is not the authorized artifact', () => {
    rejectChange([one], '02,200', '01,500');
});

// ---- V3. Contract B: the raw serialized ID line --------------------------------
test('V3 identity: a malformed serialized ID cannot pass via parseInt', () => {
    // The BOM precedes the first id line, so the mutation must target it directly.
    const base = toSRT([one]);
    const changed = base.replace('1\n00:00:01,000', '1xyz\n00:00:01,000');
    assert.notEqual(changed, base);
    rejectsArtifact([one], changed, /id/);
});

// =============================================================================
// [PHASE 1A V3.1 — Owner approval 2026-12-18] Findings of the independent V3
// review. B1 exact source identity, B3 serializer-compatible timestamps,
// H1 strict raw serialized id, H2 malformed extra blocks. Each test was observed
// FAILING against the V3 code before the correction. The serializer is unchanged.
// =============================================================================

const a = { id: 1, text: 'Satu.', timecode: '00:00:01,000 --> 00:00:01,500' };
const invented = { id: 2, text: 'Invented.', timecode: '00:00:05,000 --> 00:00:07,000' };

test('V3.1 controls: a required cue plus an empty one, and an all-empty list, both pass', () => {
    acceptsManifest([a, { ...invented, text: '' }], [1]);
    acceptsManifest([{ ...invented, text: '' }], []);
});

// ---- B1: exact source identity ----------------------------------------------
test('V3.1 B1: a formerly empty source slot cannot acquire text', () => {
    rejectsManifest([a, invented], [1], /required|unexpected/);
});

test('V3.1 B1: an unknown cue is rejected even if the accepted entries contain it', () => {
    rejectsManifest([a, { ...invented, id: 99 }], [1], /required|unexpected/);
});

test('V3.1 B1: an explicitly empty manifest forbids invented cues', () => {
    rejectsManifest([invented], [], /required|unexpected/);
});

// ---- B3: serializer-compatible timestamps ----------------------------------
test('V3.1 B3: a dot-separated short cue round trips unchanged', () => {
    assert.doesNotThrow(() => roundTrip([{ ...a, timecode: '00:00:01.000 --> 00:00:01.500' }], [1]));
});

test('V3.1 B3: retained cue coordinates round trip unchanged', () => {
    assert.doesNotThrow(() =>
        roundTrip([{ ...invented, timecode: invented.timecode + ' X1:10 X2:20 Y1:40 Y2:60' }], [2])
    );
});

test('V3.1 B3: a faithful collision cap on an inverted cue still before its start', () => {
    const rows = [
        { ...a, timecode: '00:00:03,000 --> 00:00:01,500' },
        { ...invented, timecode: '00:00:03,020 --> 00:00:07,000' }
    ];
    const srt = toSRT(rows);
    assert.ok(srt.includes('--> 00:00:02,920'), 'fixture sanity: the serializer capped the end at 2.920');
    assert.doesNotThrow(() => roundTrip(rows, [1, 2]));
});

test('V3.1 B3: a padded inversion cannot revert to the original inverted end', () => {
    const inverted = { ...a, timecode: '00:00:03,000 --> 00:00:01,500' };
    const base = toSRT([inverted]);
    assert.ok(base.includes('--> 00:00:04,200'), 'fixture sanity: the serializer padded the end to 4.200');
    const damaged = base.replace('04,200', '01,500');
    assert.notEqual(damaged, base, 'fixture sanity: the mutation applied');
    rejectsArtifact([inverted], damaged, /end time/);
});

// ---- H1: strict raw serialized id ------------------------------------------
test('V3.1 H1: a raw id line with whitespace differs from the canonical id', () => {
    const srt = toSRT([a]).replace('1\n', ' 1 \n');
    assert.equal((parseSRT(srt) || [])[0].id, 1, 'fixture sanity: the tolerant parser still reads id 1');
    // The id line is noncanonical, so the block itself is malformed and is named first.
    rejectsArtifact([a], srt, /malformed artifact block/);
});

// ---- H2: malformed extra blocks ---------------------------------------------
test('V3.1 H2: an appended malformed cue block must not disappear in the verifier', () => {
    // A SEPARATE block (preceded by a blank line) whose id line is not a number.
    // The tolerant parser would skip it; the verifier must name it instead.
    rejectsArtifact([a], toSRT([a]) + '\nx\n00:00:03,000 --> 00:00:04,000\nextra\n', /malformed artifact block/);
});

test('V3.1 H2: a block appended without a blank line is still rejected', () => {
    // Here the stray text is absorbed INTO cue 1 as an extra text line. It is not
    // a separate block, so the per-cue text comparison rejects it.
    rejectsArtifact([a], toSRT([a]) + 'x\n00:00:03,000 --> 00:00:04,000\nextra\n', /text differs/);
});

test('V3 identity: a required ID may not appear outside its source position', () => {
    // Required [1, 2]; the artifact carries a THIRD cue numbered 1. Membership
    // alone is satisfied (1 and 2 are both present), so a count check is what
    // separates this artifact from a faithful one.
    const accepted = [one, cue(2, '05,000', '06,000')];
    const extra = toSRT([one, one, accepted[1]]);
    rejectsArtifact(accepted, extra, /cue count/);
});

test('Timestamps: padding capped by the next cue start is still accepted', () => {
    // Next cue starts 800ms after this one, so padding is capped at start+700ms.
    const accepted = [
        { id: 1, timecode: '00:00:01,000 --> 00:00:01,300', text: 'Satu.' },
        { id: 2, timecode: '00:00:01,800 --> 00:00:03,000', text: 'Dua.' }
    ];
    const srt = toSRT(accepted);
    assert.ok(srt.includes('00:00:01,700'), 'fixture sanity: padding capped before the next cue');
    assert.doesNotThrow(() => verify(srt, accepted, [1, 2]));
});
