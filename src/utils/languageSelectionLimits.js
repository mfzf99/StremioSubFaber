// Language selection limits shared by config normalization and the Configure renderer.
function parseLanguageLimit(envVar, fallback, min = 1, max = 50) {
    const parsed = parseInt(process.env[envVar], 10);
    if (Number.isFinite(parsed) && parsed >= min) {
        return Math.min(max, parsed);
    }
    return fallback;
}

function getLanguageSelectionLimits() {
    return {
        maxSourceLanguages: parseLanguageLimit('MAX_SOURCE_LANGUAGES', 3),
        maxTargetLanguages: parseLanguageLimit('MAX_TARGET_LANGUAGES', 6),
        maxNoTranslationLanguages: parseLanguageLimit('MAX_NO_TRANSLATION_LANGUAGES', 9)
    };
}

module.exports = { getLanguageSelectionLimits };
