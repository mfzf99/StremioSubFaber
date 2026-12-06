# Pelan Pembedahan: User Prompt dalam Prompt Sandbox (Fasa 1, slot-template)

Tarikh pelan: 2026-12-06 · Status: **PLAN SAHAJA, belum dilaksanakan** · Pemilik: @mfzf99

## 0. Ringkasan Eksekutif

Idea Owner: panel sandbox kini hanya membenarkan R&D bahagian **system** prompt. Full prompt body = system + user, jadi bahagian user juga perlu boleh dieksperimen supaya kedua-duanya harmoni 100%.

Keputusan reka bentuk: **JANGAN** dedahkan seluruh user prompt sebagai teks bebas. Sebaliknya tambah **`translationUserTemplate`** (slot-template) dengan placeholder wajib yang diisi enjin dengan data sebenar. Ini membenarkan eksperimen susunan/wording tanpa memecahkan kontrak output (`<s id>`, `<input>`, `<answer>`) yang parser bergantung padanya.

## 1. Keadaan Sebenar dalam Kod (dikaji 2026-12-06)

### 1.1 Bagaimana user prompt dibina sekarang
`src/services/translationEngine.js`:

- `createXmlBatchPrompt()` (:3328-3571) membina:
  1. batch header `BATCH n/N` dari `addBatchHeader()` (:3811-3814);
  2. shared context dari `_formatSharedContext(context, batchText)` (:3161-3287) → `<previous_translated>` (pasangan `<m id><src/><dst/></m>`), `<future_source>`, `<preflight_knp>` + HIERARCHY OF TRUTH (Pro sahaja);
  3. `idManifest` = `Required output ids in exact order (translate every listed id, including the last one):\n${ids}\n\n` (:3558);
  4. `<input>\n${batchText}\n</input>` (:3559-3561);
  5. anchor directive dari pintu (Trinity wrapper) — Gemini/OpenAI: `Begin your output with the <answer> block, starting with the first entry <s id="N">.`; Anthropic: `Write your answer inside a single <answer> block: one <s id="N"> per input id, same ids, same order, beginning with <s id="N">.`
- Pembungkus pintu: `src/services/prompts/trinity/translation/{gemini,openai,anthropic}.js`.
- Penghantaran: Gemini `systemInstruction` + `contents`; OpenAI messages system + user; Anthropic medan `system` + `<subtitle_input>` data-first.

### 1.2 Bagaimana system prompt dipasang melalui sandbox
- `resolvePromptSandbox()` (`src/config/promptSandbox.js:159-263`): keutamaan injection ujian > baris live Redis > fail konfigurasi > official; `effectiveTemplate = sbxTemplate ?? officialTemplate` (:221); `hash8 = computeHash8(effectiveTemplate, effectiveMalayFewShot, effectiveRules)` (:136-142, :238).
- `translationEngine.js:3443-3456`: ganti `${sourceLabel}`, `${targetLabel}`, `${targetLabelShort}`, `${fewShot}`, `${targetLanguageRules}` dengan callback replacer (`applyPlaceholder`, :3426-3427) untuk melindungi token `$&` dsb.
- :3457-3538: collapse baris kosong + header yatim + renumber senarai.

### 1.2a Gotcha struktur yang WAJIB diingat
- Templat live system sekarang (2552 aksara) mengandungi `</rules>` TANPA `<rules>` pembuka. Ia kosmetik tetapi menunjukkan betapa mudahnya sistem/user menjadi tidak harmoni.
- `src/services/utils/structuredPrompt.js:36-40`: `splitStructuredPrompt` hanya membuang whitespace di hujung system; bahagian user TIDAK di-trim di hujung kerana anchor mesti kekal verbatim.
- `promptSandboxLiveStore.js:161`: sentinel `SUBFABER_PROMPT_BOUNDARY` diharamkan dalam mana-mana teks medan sandbox (system DAN user nanti) kerana ia memecahkan split system/user.

### 1.3 Storan dan pengesahan
- `src/services/promptSandboxLiveStore.js`: `validateRow()` (:144-242), `sanitizeRow()` (:250-278), `saveLiveRow()` (:286-...), had `MAX_FIELD_CHARS = 50000` (:47).
- `src/routes/sandboxRoutes.js`: `GET /api/sandbox/config` (`effectiveSnapshot`, :117-157), `PUT /api/sandbox/config` (:200-...), `POST /api/sandbox/measure-tokens` (:284-...).
- `src/utils/cacheKeys.js:204-224`: kunci cache = `universal-v7-sbx-${hash8}${tuningSuffix}` + saluran + mod. Hash8 mesti merangkumi user template juga supaya eksperimen user tidak berkongsi cache dengan system lama.

### 1.4 Permukaan ujian yang bergantung pada struktur user (49 padanan)
Fail utama: `subfaber-context-regression.test.js`, `tri-door-wire-parity-regression.test.js`, `trinity-prompt-setup-regression.test.js`, `promptSandbox-wire-parity.test.js`, `fallback-rewrap-regression.test.js`, `channels-triDoor-phaseC-regression.test.js`, `transport-wrapper-parity-regression.test.js`, `sandbox-tuning-regression.test.js`, `translationEngine-bugfix2-regression.test.js`, `subfaber-beta-run7-regression.test.js`, `trinity-prompt-matrix-regression.test.js`.
Sebab: ujian memin `Required output ids`, `<input>`, `<previous_translated>`, `<future_source>`, `<preflight_knp>`, `<subtitle_input>`.

## 2. Reka Bentuk (Fasa 1)

### 2.1 Medan baharu
`translationUserTemplate` (string | null), placeholder yang dikenali:

| Placeholder | Diisi oleh | Wajib? |
|---|---|---|
| `${batchHeader}` | `addBatchHeader` (`BATCH n/N`) | tidak |
| `${sharedContext}` | `_formatSharedContext` (konteks read-only) | tidak |
| `${idManifest}` | manifest ID aktif | **ya** |
| `${inputBlock}` | `<input>...</input>` dengan entri aktif | **ya** |
| `${anchorDirective}` | arahan penutup pintu (Gemini/OpenAI/Anthropic) | tidak (jika tiada, wrapper menambahnya seperti biasa) |

Default (`null`) = struktur sekarang, byte-identik.

### 2.2 Pengesahan
`validateRow` menolak dengan `fieldErrors[]` jika:
- template mengandungi `${inputBlock}` atau `${idManifest}` lebih daripada sekali;
- salah satu placeholder wajib tiada;
- template mengandungi placeholder tidak dikenali `${...}` (senarai putih);
- mengandungi sentinel boundary;
- melebihi 50,000 aksara.

Amaran (bukan ralat): `${sharedContext}` tiada sedangkan system menyebut `previous_translated`/`future_source`; `${anchorDirective}` tiada.

### 2.3 Hashing dan cache
`computeHash8` dinaik taraf kepada 4-tuple `[template, fewShot, rules, userTemplate]`. Kesan: semua hash8 berubah sekali → cache lama tidak diservis (dijangka; CHANGELOG mesti nyatakan).

### 2.4 Interpolasi selamat
Guna corak `applyPlaceholder` sedia ada (callback replacer). Data pengguna (subtitle) TIDAK melalui template user langsung; ia dimasukkan melalui `${inputBlock}` sebagai nilai, jadi `${...}` dalam subtitle tidak pernah diinterpretasi.

## 3. Langkah Pelaksanaan (A-Z)

**A. Red tests dahulu** (protokol repo):
1. `promptSandbox-user-template-regression.test.js` (baru):
   - U1: `null` user template → user part byte-identik dengan sekarang untuk 3 pintu × Basic/Pro.
   - U2: template dengan semua slot → susunan mengikut template.
   - U3: `${inputBlock}` hilang → `validateRow` 400 `fieldErrors`.
   - U4: `${idManifest}` hilang → 400.
   - U5: placeholder tidak dikenali → 400.
   - U6: `${...}` dalam teks subtitle tidak diinterpretasi.
   - U7: hash8 berubah bila user template berubah (dan cache key berubah).
   - U8: sentinel boundary dalam user template → ditolak.

**B. promptSandbox.js** — tambah `translationUserTemplate` sebagai medan keempat; `resolvePromptSandbox` pulangkan `userTemplate`; naik taraf `computeHash8` ke 4-tuple; alasan (reasons) untuk medan rosak.

**C. promptSandboxLiveStore.js** — `validateRow` (slot wajib, placeholder putih, sentinel, saiz), `sanitizeRow` (medan legasi → null), `saveLiveRow` persist, `TUNING_FIELDS` tidak berubah.

**D. translationEngine.js** — `createXmlBatchPrompt` membina objek slot `{batchHeader, sharedContext, idManifest, inputBlock, anchorDirective}`; jika `this._promptSandbox.userTemplate` ada, guna `applyPlaceholder` untuk setiap slot; kemudian serahkan hasil ke pembungkus pintu (anchor disuntik ke slot bila template menyebutnya). Pastikan laluan default tidak berubah.

**E. sandboxRoutes.js** — `effectiveSnapshot` tambah `translationUserTemplate` + metrik BPE/Gemini untuknya; `PUT` terima medan keempat; `measure-tokens` terima medan keempat; `officialUserTemplate` dalam snapshot.

**F. Public sandbox.html** — kotak editor keempat "User Prompt (Batch Data Layout)" dengan panduan placeholder, kiraan aksara + BPE + Gemini.

**G. public/js/sandbox-panel.js** — daftar elemen, hantar medan keempat dalam PUT, papar token, `draftText()` masukkan medan keempat.

**H. public/css/sandbox-panel.css** — gaya kotak keempat.

**I. Ujian regresi sedia ada** — sesuaikan hanya jika benar-benar perlu; template default mesti byte-identik supaya 49 pin user lane kekal hijau.

**J. Ujian live UI** (wajib, seperti mandat Owner):
- Skrip headless Playwright: unlock → edit user template → Test key → Measure exact untuk medan keempat → simpan.
- Screenshot `.playwright-mcp/sandbox-user-template.png` disimpan untuk gate bukti UI (sebelum commit, bukan selepas: gate menolak screenshot lama).

**K. Gate penuh**:
- `npm test` (932+ tests, 0 fail).
- `npx prettier --check .`
- `npx eslint .` (0 error; amaran pra-wujud dibenarkan).
- `node scripts/floor-guard.js` bersih (jangan buang ujian sedia ada tanpa waiver).

**L. SemVer + CHANGELOG + push**:
- Feature → minor bump (3.45.4 → **3.46.0**), entri CHANGELOG dengan kesan cache-hash.
- Commit mesej: `feat(sandbox): user prompt slot template for full-body R&D (v3.46.0)`.
- `git push origin main`.

**M. Deploy** (Owner lakukan sendiri di VPS).

## 4. Risiko dan Cara Mengelakkannya

| Risiko | Kesan | Mitigasi |
|---|---|---|
| Slot wajib dibuang | Parser gagal, entri tercicir | Tolak simpanan dengan `fieldErrors`; ujian U3/U4 |
| Hash8 tidak dikemas kini | Cache lama diservis | 4-tuple hash + ujian U7 |
| Data subtitle diinterpretasi | Prompt injection | Interpolasi nilai sebagai slot, bukan template |
| Kunci API bocor | Keselamatan | Tiada kunci dalam teks; ujian zero-secret sedia ada |
| Ujian user lane patah | CI merah | Template default byte-identik (U1) |
| Panel dan enjin tidak seiring | UI mengelirukan | GET/PUT/measure semua membawa medan yang sama |

## 5. Keputusan yang Perlu Owner Sahkan Sebelum Mula

1. Set placeholder Fasa 1 (`batchHeader`, `sharedContext`, `idManifest`, `inputBlock`, `anchorDirective`) — cukup atau perlu lebih?
2. Bump versi: minor 3.46.0 (cadangan) atau lain?
3. Adakah Fasa 2 (amaran harmoni system↔user) dan Fasa 3 (preview prompt penuh) termasuk dalam skop tugasan baharu, atau Fasa 1 sahaja dahulu?
4. Adakah user template turut terpakai dalam mod Basic DAN Pro? (Cadangan: ya, kedua-dua.)

## 6. Apa yang TIDAK Berubah

- Kontrak output `<answer>`/`<s id>` dan parser.
- `SUBFABER_PROMPT_BOUNDARY` split.
- Kunci API Gemini (sessionStorage pelayar sahaja).
- Laluan `countTokens` dan token metrics sedia ada.
- Data masa jalan (previous/future/KNP/subtitle) kekal read-only dan tidak boleh diedit melalui template user.

## 7. Handoff untuk Sesi Baharu

Sesi baharu tidak membawa konteks chat lama. Rujuk fail ini (`plans/sandbox-user-prompt-surgery-plan-2026-12-06.md`) dan `docs/SESSION_LEDGER.md` untuk semakan terkini sebelum mula.
