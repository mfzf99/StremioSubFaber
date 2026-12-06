/**
 * Trinity Wrapper Utils (Fasa 2, Mandat Owner 2026-10-19)
 *
 * Util validasi payload BERSAMA bagi ketiga-tiga pembungkus pintu setiap agen.
 * Bukan wrapper — hanya helper. Disiplin DRY: wrapper dilarang menyalin
 * taksonomi core; ia hanya membungkus dan menguatkuasakan format pintu.
 *
 * Kontrak payload input (dijana pemanggil daripada core + data runtime):
 *   {
 *     systemText: string,   // arahan statik TERINTERPOLASI daripada core agent
 *     dataText: string,     // blok data dinamik (dibalut tag XML oleh pemanggil)
 *     queryText?: string,   // arahan penutup ringkas (data-first Anthropic)
 *     startId?: string|number, // Translation sahaja — anchor prefill/eksplisit
 *   }
 *
 * Kontrak output wrapper (semua pintu):
 *   {
 *     channel: 'gemini'|'openai'|'anthropic',
 *     systemPrompt: string,        // → systemInstruction / system role / system field
 *     userPrompt: string,          // kandungan user (susunan ikut pintu)
 *     prefill?: string,            // EKSKLUSIF Gemini Translation (anchor continuation)
 *     responseFormat?: object,     // EKSKLUSIF OpenAI JSON agents (json_schema strict)
 *     systemRole?: 'system'|'developer' // OpenAI sahaja
 *   }
 */

/**
 * Validasi payload asas untuk semua wrapper. Fail-fast — sifar silent fallback.
 * @param {Object} payload
 * @param {string} agent - nama agent (untuk mesej ralat)
 */
function assertTrinityPayload(payload, agent) {
    if (!payload || typeof payload !== 'object') {
        throw new Error(`[trinity/${agent}] payload mesti objek`);
    }
    if (typeof payload.systemText !== 'string' || !payload.systemText.trim()) {
        throw new Error(`[trinity/${agent}] systemText (string tak kosong) wajib`);
    }
    if (typeof payload.dataText !== 'string') {
        throw new Error(`[trinity/${agent}] dataText (string) wajib`);
    }
    if (payload.queryText !== undefined && typeof payload.queryText !== 'string') {
        throw new Error(`[trinity/${agent}] queryText mesti string apabila diisi`);
    }
}

/**
 * Validasi tambahan wrapper Translation: startId wajib (anchor).
 * @param {Object} payload
 */
function assertStartId(payload) {
    const id = payload?.startId;
    const ok = typeof id === 'string' ? id.trim().length > 0 : Number.isFinite(id);
    if (!ok) {
        throw new Error('[trinity/translation] startId wajib (string tak kosong / nombor terhingga)');
    }
}

// [E2 v3.48.0] Envelope data-first Anthropic sebagai SSUT: pembalut dan slot
// templat sandbox (${subtitleInputOpen}/${subtitleInputClose}) membaca nilai
// yang SAMA, jadi envelope yang dipaparkan tidak boleh menyimpang. Tag sahaja
// (tanpa newline) supaya Owner mengawal pemisah melalui templat; lalai
// menggabungkannya sebagai `${open}\n${data}\n${close}`.
const SUBTITLE_INPUT_OPEN = '<subtitle_input>';
const SUBTITLE_INPUT_CLOSE = '</subtitle_input>';

/**
 * Gabung kandungan user: data dahulu, query di hujung (Anthropic data-first;
 * susunan sama selamat untuk Gemini/OpenAI — arahan statik sudah berada di
 * saluran system, bukan dalam user content).
 * @param {Object} payload
 * @returns {string}
 */
function joinUserContent(payload) {
    const data = String(payload.dataText || '');
    const query = String(payload.queryText || '').trim();
    return query ? `${data}\n\n${query}` : data;
}

/**
 * [USER-TEMPLATE v3.46.0] Tempatkan arahan anchor pada user content.
 * Lalai (tiada anchorMarker, atau marker tidak hadir): anchor ditambah di
 * hujung dengan dua newline — tingkah laku asal, byte-identik. Bila template
 * user menyebut ${anchorDirective}, enjin menghantar anchorMarker dan teks
 * anchor KANONIK pintu ini menggantikannya DI TEMPATNYA.
 * @param {string} base - kandungan user sebelum anchor
 * @param {string} anchorDirective - teks anchor kanonik pintu
 * @param {string} [anchorMarker] - marker dalaman dari enjin
 * @returns {string}
 */
function placeAnchor(base, anchorDirective, anchorMarker) {
    const text = String(base);
    if (typeof anchorMarker === 'string' && anchorMarker && text.includes(anchorMarker)) {
        return text.split(anchorMarker).join(anchorDirective);
    }
    return `${text}\n\n${anchorDirective}`;
}

module.exports = {
    assertTrinityPayload,
    assertStartId,
    joinUserContent,
    placeAnchor,
    SUBTITLE_INPUT_OPEN,
    SUBTITLE_INPUT_CLOSE
};
