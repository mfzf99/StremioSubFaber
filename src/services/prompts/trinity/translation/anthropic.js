/**
 * Trinity Wrapper — Agent Translation × Anthropic Messages (Fasa 2, Mandat Owner 2026-10-19)
 *
 * Kontrak rasmi pintu (plans/trinity-channel-native-prompts.md §2.3):
 *   - systemText → medan `system` top-level.
 *   - SUSUNAN DATA-DAHULU: <subtitle_input> (Bible context + batch aktif) di
 *     BAHAGIAN ATAS; arahan penutup di BAHAGIAN HUJUNG.
 *   - SIFAR PREFILL: dilarang assistant prefill (patuh Claude 4.6+ & mod
 *     thinking). Anchor <answer> dijahit sebagai arahan eksplisit dalam
 *     arahan penutup — bukan mekanisme continuation.
 *   - Tag XML eksplisit sebagai pembatas data.
 *
 * Output: { channel, systemPrompt, userPrompt }.
 */

const {
    assertTrinityPayload,
    assertStartId,
    placeAnchor,
    SUBTITLE_INPUT_OPEN,
    SUBTITLE_INPUT_CLOSE
} = require('../wrapperUtils');

const channel = 'anthropic';

/**
 * @param {{systemText:string, dataText:string, queryText?:string, startId:string|number}} payload
 * @returns {{channel:string, systemPrompt:string, userPrompt:string}}
 */
function buildTranslationAnthropicPrompt(payload) {
    assertTrinityPayload(payload, 'translation/anthropic');
    assertStartId(payload);
    // Data-first: data dinamik dibalut tag XML pembatas di atas (SSUT).
    // [E2 v3.48.0] Bila templat Owner menyebut slot envelope
    // (${subtitleInputOpen}/${subtitleInputClose}), Owner mengawal envelope
    // SEPENUHNYA dan pembalut tidak menambah yang kedua. Tanpa itu, envelope
    // ditambah seperti biasa (laluan lalai byte-identik); bila anchor masuk
    // melalui slot, hanya bahagian DATA yang dibalut supaya anchor kekal di
    // luar envelope.
    const rawData = String(payload.dataText);
    const marker = typeof payload.anchorMarker === 'string' ? payload.anchorMarker : '';
    const markerIndex = marker ? rawData.indexOf(marker) : -1;
    let dataBlock;
    if (payload.envelopeInTemplate === true) {
        dataBlock = rawData;
    } else if (markerIndex >= 0) {
        const before = rawData.slice(0, markerIndex).replace(/\s+$/, '');
        dataBlock = `${SUBTITLE_INPUT_OPEN}\n${before}\n${SUBTITLE_INPUT_CLOSE}${rawData.slice(markerIndex)}`;
    } else {
        dataBlock = `${SUBTITLE_INPUT_OPEN}\n${rawData}\n${SUBTITLE_INPUT_CLOSE}`;
    }
    const query = String(payload.queryText || '').trim();
    // Anchor eksplisit — arahan teks (sifar prefill), query di hujung.
    const anchorDirective = `Write your answer inside a single <answer> block: one <s id="N"> per input id, same ids, same order, beginning with <s id="${payload.startId}">.`;
    // [USER-TEMPLATE v3.46.0] Marker (jika ada) → anchor di tempat slot.
    const base = query ? `${dataBlock}\n\n${query}` : dataBlock;
    const userPrompt = placeAnchor(base, anchorDirective, payload.anchorMarker);
    return {
        channel,
        systemPrompt: String(payload.systemText),
        userPrompt
    };
}

module.exports = {
    channel,
    buildTranslationAnthropicPrompt
};
