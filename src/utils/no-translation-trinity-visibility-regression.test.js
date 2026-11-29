/**
 * Regression: Just Fetch (No Translation) mode must hide EVERY translation
 * credential card inside #apiKeysSection — including the dynamic Trinity
 * parent card (#trinityRoot) that public/js/trinity-agents.js mounts as the
 * replacement for the legacy #geminiCard.
 *
 * Defect (2026-11-29): toggleNoTranslationMode() hid only the legacy
 * #geminiCard. Because mount() hides #geminiCard permanently and mounts
 * #trinityRoot in its place, the "Translation API Keys" card stayed visible
 * to Just Fetch users, for whom it is irrelevant.
 *
 * Seam: the real function body, executed in a vm context against a minimal
 * DOM that mirrors the live #apiKeysSection structure.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const configSource = fs.readFileSync(path.join(ROOT, 'public', 'config.js'), 'utf8');
const trinitySource = fs.readFileSync(path.join(ROOT, 'public', 'js', 'trinity-agents.js'), 'utf8');

function extractFunction(source, name) {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `${name} must exist`);
    const bodyStart = source.indexOf('{', start);
    let depth = 0;
    for (let i = bodyStart; i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}') depth--;
        if (depth === 0) return source.slice(start, i + 1);
    }
    throw new Error(`${name} has no complete body`);
}

// Minimal element: records inline style.display and class toggles only.
function makeEl(id, extraClass = '') {
    const el = {
        id,
        style: {},
        classList: {
            _set: new Set(extraClass.split(/\s+/).filter(Boolean)),
            add(...c) {
                c.forEach((x) => this._set.add(x));
            },
            remove(...c) {
                c.forEach((x) => this._set.delete(x));
            },
            contains(c) {
                return this._set.has(c);
            }
        },
        querySelector: () => null,
        querySelectorAll: () => []
    };
    return el;
}

function buildDom() {
    const ids = [
        'noTranslationCard',
        'sourceCard',
        'targetCard',
        'geminiCard',
        'translationSettingsCard',
        'betaMode',
        'trinityRoot'
    ];
    const byId = {};
    ids.forEach((id) => {
        byId[id] = makeEl(id, 'card');
    });
    const document = {
        getElementById: (id) => (Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null),
        querySelector: () => null,
        querySelectorAll: () => []
    };
    return { byId, document };
}

function runToggle(enabled) {
    const { byId, document } = buildDom();
    const currentConfig = {
        noTranslationMode: !enabled,
        sourceLanguages: ['en'],
        targetLanguages: ['ms'],
        noTranslationLanguages: ['en']
    };
    const noop = () => {};
    const context = vm.createContext({
        document,
        window: {},
        currentConfig,
        translationModeBackup: null,
        noTranslationBackup: ['en'],
        betaModeLastState: null,
        setLanguagesSectionDescriptionKey: noop,
        toggleOtherSettingsVisibilityForNoTranslation: noop,
        isBetaModeEnabled: () => false,
        toggleBetaModeUI: noop,
        updateSelectedChips: noop,
        syncGridSelection: noop,
        validateNoTranslationSelection: noop,
        normalizeLanguageCodes: (l) => l,
        enforceLanguageLimits: noop,
        resolveTranslationModeRestoreState: () => ({ sourceLanguages: [], targetLanguages: [] }),
        console
    });
    vm.runInContext(
        `${extractFunction(configSource, 'toggleNoTranslationMode')}; this.__toggle = toggleNoTranslationMode;`,
        context
    );
    context.__toggle(enabled);
    return byId;
}

test('[NT1] mount() in trinity-agents.js replaces the legacy #geminiCard with #trinityRoot (precondition)', () => {
    // If this precondition ever breaks, the rest of this file is meaningless.
    assert.match(trinitySource, /parentCard\.id = 'trinityRoot'/);
    assert.match(trinitySource, /var legacyCard = \$\('geminiCard'\)/);
    assert.match(trinitySource, /if \(legacyCard\) legacyCard\.style\.display = 'none'/);
});

test('[NT2] enabling Just Fetch hides #trinityRoot alongside #geminiCard', () => {
    const byId = runToggle(true);
    assert.equal(byId.geminiCard.style.display, 'none', '#geminiCard must be hidden');
    assert.equal(byId.trinityRoot.style.display, 'none', '#trinityRoot (Translation API Keys) must be hidden');
    assert.equal(byId.noTranslationCard.style.display, 'block', '#noTranslationCard must be shown');
});

test('[NT3] disabling Just Fetch shows #trinityRoot again and hides #noTranslationCard', () => {
    const byId = runToggle(false);
    assert.notEqual(byId.trinityRoot.style.display, 'none', '#trinityRoot must be restored');
    assert.equal(byId.geminiCard.style.display, 'block', '#geminiCard restore path is unchanged');
    assert.equal(byId.noTranslationCard.style.display, 'none', '#noTranslationCard must be hidden');
});

test('[NT4] mount() rebuilds #trinityRoot hidden when Just Fetch is already active (re-mount leak)', () => {
    // Live finding 2026-11-29: mount() removes and rebuilds #trinityRoot with a
    // fresh style, so a later re-mount would re-expose the card. The mount
    // itself must honour the live mode via getEffectiveConfig().
    assert.match(
        trinitySource,
        /noTranslationMode === true[\s\S]{0,200}root\.style\.display = 'none'/,
        'mount() must set the rebuilt Trinity root hidden when noTranslationMode is active'
    );
});

test('[NT5] the hide list in toggleNoTranslationMode names #trinityRoot explicitly (source pin)', () => {
    const fn = extractFunction(configSource, 'toggleNoTranslationMode');
    assert.match(fn, /getElementById\('trinityRoot'\)/, 'toggleNoTranslationMode must resolve #trinityRoot');
    // Both branches must address it: hide when enabled, restore when disabled.
    const references = fn.match(/trinityRoot/g) || [];
    assert.ok(references.length >= 3, 'trinityRoot must be referenced in resolve, hide, and restore');
});
