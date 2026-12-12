'use strict';

/**
 * Ujian kontrak untuk `src/utils/languageSelectionLimits.js`.
 *
 * Fail ini dipindahkan keluar dari `src/utils/config.js` supaya Configure
 * renderer boleh membaca had bahasa tanpa memuatkan config yang berat.
 * Ujian ini mengunci:
 *   - Had lalai 3 / 6 / 9 apabila pemboleh ubah persekitaran tiada.
 *   - Nilai env yang sah mengatasi had lalai.
 *   - Nilai yang terlalu besar di-clamp kepada 50, nilai 0/negatif/bukan angka
 *     kembali kepada had lalai.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { getLanguageSelectionLimits } = require('./languageSelectionLimits');

const ENV_KEYS = ['MAX_SOURCE_LANGUAGES', 'MAX_TARGET_LANGUAGES', 'MAX_NO_TRANSLATION_LANGUAGES'];

function withEnv(values, fn) {
    const saved = {};
    for (const key of ENV_KEYS) {
        saved[key] = process.env[key];
        if (values[key] === undefined) delete process.env[key];
        else process.env[key] = values[key];
    }
    try {
        return fn();
    } finally {
        for (const key of ENV_KEYS) {
            if (saved[key] === undefined) delete process.env[key];
            else process.env[key] = saved[key];
        }
    }
}

test('[languageSelectionLimits] returns the documented defaults when no env var is set', () => {
    const limits = withEnv({}, () => getLanguageSelectionLimits());
    assert.deepStrictEqual(limits, {
        maxSourceLanguages: 3,
        maxTargetLanguages: 6,
        maxNoTranslationLanguages: 9
    });
});

test('[languageSelectionLimits] a valid env value overrides the default', () => {
    const limits = withEnv(
        {
            MAX_SOURCE_LANGUAGES: '5',
            MAX_TARGET_LANGUAGES: '12',
            MAX_NO_TRANSLATION_LANGUAGES: '20'
        },
        () => getLanguageSelectionLimits()
    );
    assert.deepStrictEqual(limits, {
        maxSourceLanguages: 5,
        maxTargetLanguages: 12,
        maxNoTranslationLanguages: 20
    });
});

test('[languageSelectionLimits] values above 50 are clamped to 50', () => {
    const limits = withEnv({ MAX_TARGET_LANGUAGES: '999' }, () => getLanguageSelectionLimits());
    assert.equal(limits.maxTargetLanguages, 50);
});

test('[languageSelectionLimits] zero, negative and non-numeric values fall back to the default', () => {
    for (const bad of ['0', '-4', 'abc', '']) {
        const limits = withEnv({ MAX_SOURCE_LANGUAGES: bad }, () => getLanguageSelectionLimits());
        assert.equal(limits.maxSourceLanguages, 3, `MAX_SOURCE_LANGUAGES=${JSON.stringify(bad)}`);
    }
});

test('[languageSelectionLimits] config.js keeps re-exporting the same function', () => {
    const config = require('./config');
    assert.strictEqual(
        config.getLanguageSelectionLimits,
        getLanguageSelectionLimits,
        'index.js imports getLanguageSelectionLimits from ./config, so the re-export must stay'
    );
});

test('[languageSelectionLimits] configurePageGenerator imports the limits module directly', () => {
    const src = fs.readFileSync(path.join(__dirname, 'configurePageGenerator.js'), 'utf8');
    assert.ok(
        src.includes("require('./languageSelectionLimits')"),
        'the Configure renderer must not load the heavy config module just for the limits'
    );
    assert.ok(
        !/const \{ getLanguageSelectionLimits \} = require\('\.\/config'\)/.test(src),
        'the Configure renderer must not import the limits from ./config anymore'
    );
});
