/**
 * [MARKUP-INTEGRITY PHASE 1 — Mandate Owner 2026-12-14]
 *
 * Deterministic markup layer for translated subtitle slots. Pure functions; no
 * provider, config, or engine state is touched. Three responsibilities:
 *
 *   1. CLASSIFY — validate the complete tag structure of a slot before any
 *      normalisation. A closing tag must match the TOP of the ordered stack
 *      (true nesting), not merely exist somewhere on it. Every structural
 *      violation is reported; none is rewritten.
 *   2. SERIALISE (M1) — only for a structurally valid slot: a tag that is open
 *      when a line break is reached is closed before the break and reopened
 *      after it, in the original opening order. Text between tags is never
 *      touched, so the formatting span over the translated text is preserved.
 *      M1 is idempotent: each output line is balanced, so a second pass finds
 *      nothing to do.
 *   3. DIFF — compare source and output markup token sequences and break
 *      counts, and report structural observations. Nothing here claims semantic
 *      equivalence of formatting between two languages; `tag_sequence_differs`
 *      and `break_tag_relationship_differs` are structural facts only.
 *
 * Supported inline tags: <i> <b> <u> (the set Stage 6 historically handled).
 * Anything else — unknown names, attributes — is left as text and reported as
 * `unsupported_tag`. M2 (closing an unmatched opener) is deliberately NOT
 * implemented: it restores syntax, not formatting scope.
 */

const SUPPORTED_TAGS = Object.freeze(['i', 'b', 'u']);
const TAG_TOKEN_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]*)?)>/g;
// [MARKUP-INTEGRITY PHASE 1 — F2/R2] THE single definition of a logical
// break. The engine imports this constant; there is no second copy. Every AI
// line-break marker form and the literal newline are the same logical break.
// [R2] Only spaces and tabs surround a marker. A newline is never consumed by
// a marker, so "A\n[br] B" keeps both the existing newline and the marker's
// own break. Consecutive breaks are therefore preserved and counted.
const BR_MARKER_PATTERN = /[ \t]*(?:\[br\]|<br\s*\/?>|&(?:lt|#60);br\s*\/?&(?:gt|#62);)[ \t]*/gi;

/** Canonical form of a slot: every break marker is a literal newline. */
function canonicalizeBreaks(text) {
    return String(text || '').replace(BR_MARKER_PATTERN, '\n');
}

/**
 * Tokenise a slot into text, tag tokens, and line breaks.
 * @returns {Array<{type:'text'|'tag'|'break', value:string, closing?:boolean, name?:string, attrs?:string, index:number}>}
 */
function tokenize(text) {
    const tokens = [];
    const src = String(text || '');
    let last = 0;
    TAG_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TAG_TOKEN_RE.exec(src)) !== null) {
        if (m.index > last) tokens.push({ type: 'text', value: src.slice(last, m.index), index: last });
        tokens.push({
            type: 'tag',
            value: m[0],
            closing: m[1] === '/',
            name: m[2].toLowerCase(),
            attrs: m[3] || '',
            index: m.index
        });
        last = m.index + m[0].length;
    }
    if (last < src.length) tokens.push({ type: 'text', value: src.slice(last), index: last });

    // Split text tokens on line breaks so breaks become first-class tokens.
    const out = [];
    for (const tok of tokens) {
        if (tok.type !== 'text') {
            out.push(tok);
            continue;
        }
        const parts = tok.value.split('\n');
        parts.forEach((part, i) => {
            if (i > 0) out.push({ type: 'break', value: '\n', index: tok.index });
            if (part) out.push({ type: 'text', value: part, index: tok.index });
        });
    }
    return out;
}

/**
 * Validate the complete tag structure. Never mutates.
 *
 * `valid` answers one question only: is the SUPPORTED tag structure intact
 * (true nesting, nothing unmatched)? `normalizable` answers a second one:
 * may M1 rewrite this slot at all? It is false whenever an unsupported or
 * malformed tag is present, because the complete formatting structure
 * cannot then be established safely (reviewer finding F4).
 *
 * @param {string} text slot text (may contain \n)
 * @returns {{valid:boolean, normalizable:boolean, findings:Array<{kind:string, tag?:string, line:number}>, unsupported:string[]}}
 */
function classifyMarkup(text) {
    const findings = [];
    const unsupported = [];
    const stack = [];
    let line = 1;
    const tokens = tokenize(canonicalizeBreaks(text));

    for (const tok of tokens) {
        if (tok.type === 'break') {
            line += 1;
            continue;
        }
        if (tok.type !== 'tag') continue;

        const isSupported = SUPPORTED_TAGS.includes(tok.name) && tok.attrs.trim() === '';
        if (!isSupported) {
            if (!unsupported.includes(tok.name)) unsupported.push(tok.name);
            findings.push({ kind: 'unsupported_tag', tag: tok.name, line });
            continue;
        }

        if (!tok.closing) {
            stack.push({ name: tok.name, line });
            continue;
        }

        const top = stack[stack.length - 1];
        if (!top) {
            findings.push({ kind: 'orphan_closer', tag: tok.name, line });
        } else if (top.name !== tok.name) {
            findings.push({ kind: 'misnest', tag: tok.name, expected: top.name, line });
            // Pop nothing: the structure is already invalid; keep reporting the rest.
        } else {
            stack.pop();
        }
    }

    for (const open of stack) findings.push({ kind: 'unmatched_opener', tag: open.name, line: open.line });

    // [R4 2026-12-14] Serpihan tag tak lengkap ("<font" tanpa '>'). Tokenizer
    // hanya mengenali tag yang bertutup, jadi serpihan ini terlepas. Semakan
    // konservatif: '<' diikuti terus nama tag (pilihan '/' + huruf) dan tiada
    // '>' selepasnya hingga akhir teks. Perbandingan literal seperti "a < b"
    // atau "x <3" tidak terjejas kerana aksara selepas '<' ialah ruang/digit.
    const fragment = /<(\/?[a-zA-Z][a-zA-Z0-9]*)[^\n>]*$/g;
    let frag;
    while ((frag = fragment.exec(text)) !== null) {
        findings.push({ kind: 'malformed_markup', tag: frag[1], line: countBreaks(text.slice(0, frag.index)) + 1 });
    }

    const structurallyValid = findings.every((f) => f.kind === 'unsupported_tag');
    const fragmentFree = !findings.some((f) => f.kind === 'malformed_markup');
    return {
        valid: structurallyValid && fragmentFree,
        normalizable: structurallyValid && fragmentFree && unsupported.length === 0,
        findings,
        unsupported
    };
}

/**
 * M1 — close-and-reopen serialisation for a slot that is safe to normalise.
 * Runs only when the supported structure is intact AND no unsupported tag is
 * present; otherwise the input is returned unchanged and the caller decides
 * what to do with the findings.
 * @param {string} text
 * @returns {string}
 */
function serializeMultilineTags(text) {
    const source = String(text || '');
    const { normalizable } = classifyMarkup(source);
    if (!normalizable) return source;

    const out = [];
    const stack = [];
    const tokens = tokenize(canonicalizeBreaks(source));

    for (const tok of tokens) {
        if (tok.type === 'break') {
            if (stack.length > 0) {
                for (let i = stack.length - 1; i >= 0; i -= 1) out.push(`</${stack[i]}>`);
                out.push('\n');
                for (const name of stack) out.push(`<${name}>`);
            } else {
                out.push('\n');
            }
            continue;
        }
        if (tok.type === 'tag') {
            const isSupported = SUPPORTED_TAGS.includes(tok.name) && tok.attrs.trim() === '';
            if (isSupported) {
                if (tok.closing) stack.pop();
                else stack.push(tok.name);
            }
            out.push(tok.value);
            continue;
        }
        out.push(tok.value);
    }
    return out.join('');
}

function countBreaks(text) {
    return (canonicalizeBreaks(text).match(/\n/g) || []).length;
}

/** Ordered sequence of supported tag tokens; text ignored. */
function tagSequence(text) {
    return tokenize(canonicalizeBreaks(text))
        .filter((t) => t.type === 'tag' && SUPPORTED_TAGS.includes(t.name) && t.attrs.trim() === '')
        .map((t) => `${t.closing ? '/' : ''}${t.name}`);
}

/**
 * Ordered state of open supported tags at each line break, outermost first.
 * Two breaks share a tag relationship only when these lists are identical:
 * the same tags, in the same order. Depth alone is not enough — <i> and <b>
 * both sit at depth 1 (reviewer finding F3).
 * @returns {string[]} one entry per break, e.g. 'i>b'
 */
function breakTagStates(text) {
    const states = [];
    const stack = [];
    for (const tok of tokenize(canonicalizeBreaks(text))) {
        if (tok.type === 'break') {
            states.push(stack.join('>'));
        } else if (tok.type === 'tag' && SUPPORTED_TAGS.includes(tok.name) && tok.attrs.trim() === '') {
            if (tok.closing) stack.pop();
            else stack.push(tok.name);
        }
    }
    return states;
}

/**
 * Structural diff between a source slot and a RAW model response.
 * Reports observations only; never claims semantic formatting equivalence.
 * @param {string} sourceText
 * @param {string} rawText untranslated model output, before any serialisation
 * @returns {{tagSequenceDiffers:boolean, breakTagRelationshipDiffers:boolean, sourceBreaks:number, outputBreaks:number}}
 */
function diffMarkup(sourceText, rawText) {
    const srcSeq = tagSequence(sourceText);
    const outSeq = tagSequence(rawText);
    const sameSeq = srcSeq.length === outSeq.length && srcSeq.every((t, i) => t === outSeq[i]);

    // Relationship: every break must sit in the same ordered tag state.
    let relationshipDiffers = false;
    if (sameSeq && srcSeq.length > 0) {
        const srcStates = breakTagStates(sourceText);
        const outStates = breakTagStates(rawText);
        relationshipDiffers =
            srcStates.length !== outStates.length || srcStates.some((state, i) => state !== outStates[i]);
    }

    return {
        tagSequenceDiffers: !sameSeq,
        breakTagRelationshipDiffers: relationshipDiffers,
        sourceBreaks: countBreaks(sourceText),
        outputBreaks: countBreaks(rawText)
    };
}

/**
 * M1 self-check: did close-and-reopen preserve the formatting of every line?
 * Compares the RAW response with its serialised form. The serialised text
 * legitimately carries extra close/reopen tags, so a token-sequence diff is
 * the wrong test; what must hold is that each output line carries exactly
 * the ordered tags that were open at the corresponding point of the input.
 * @param {string} rawText
 * @param {string} serializedText
 * @returns {boolean} true when formatting is preserved
 */
function serializationPreservesFormatting(rawText, serializedText) {
    // [R3 2026-12-14] Perbandingan PER AKSARA, bukan per baris. Setiap teks
    // dikurangkan kepada urutan pasangan (aksara, keadaan tag teratur). Kedua-
    // duanya mesti serupa. M1 hanya menambah pasangan tutup/buka semula di
    // sekitar break; pasangan itu tidak menambah aksara, jadi ia terbatalkan
    // sendiri dan serialisasi yang sah lulus. Sebarang perubahan teks, kehilangan
    // span format atau perubahan keadaan pada satu aksara gagal.
    const outline = (text) => {
        const pairs = [];
        const stack = [];
        for (const tok of tokenize(canonicalizeBreaks(text))) {
            if (tok.type === 'break') {
                // Keadaan tag pada break memang DIBUANG oleh M1 (tutup sebelum,
                // buka semula selepas). Break dibanding mengikut kedudukan sahaja;
                // keadaan pada aksara sebelum dan selepasnya mesti kekal.
                pairs.push(['\n', '']);
            } else if (tok.type === 'tag') {
                if (!SUPPORTED_TAGS.includes(tok.name) || tok.attrs.trim() !== '') continue;
                if (tok.closing) stack.pop();
                else stack.push(tok.name);
            } else {
                for (const ch of tok.value) pairs.push([ch, stack.join('>')]);
            }
        }
        return pairs;
    };
    const a = outline(rawText);
    const b = outline(serializedText);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
    }
    return true;
}

module.exports = {
    SUPPORTED_TAGS,
    BR_MARKER_PATTERN,
    canonicalizeBreaks,
    countBreaks,
    tokenize,
    classifyMarkup,
    serializeMultilineTags,
    tagSequence,
    breakTagStates,
    diffMarkup,
    serializationPreservesFormatting
};
