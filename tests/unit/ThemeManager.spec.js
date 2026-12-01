import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import state from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import { configTemplates } from '@/res/configTemplates';
import { buildThemes } from '../../scripts/build-themes';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../..');
const staticThemesDir = path.join(repoRoot, 'static', 'themes');

const EXPECTED_THEMES = [
    { name: 'Default', slug: 'default', url: 'static/themes/default' },
    { name: 'Dark', slug: 'dark', url: 'static/themes/dark' },
    { name: 'Coffee', slug: 'coffee', url: 'static/themes/coffee' },
    { name: 'GrayFox', slug: 'grayfox', url: 'static/themes/grayfox' },
    { name: 'Nightswatch', slug: 'nightswatch', url: 'static/themes/nightswatch' },
    { name: 'Osprey', slug: 'osprey', url: 'static/themes/osprey' },
    { name: 'Radioactive', slug: 'radioactive', url: 'static/themes/radioactive' },
    { name: 'Sky', slug: 'sky', url: 'static/themes/sky' },
    { name: 'Elite', slug: 'elite', url: 'static/themes/elite' },
    { name: 'Midnight', slug: 'midnight', url: 'static/themes/midnight' },
    { name: 'Nordic', slug: 'nordic', url: 'static/themes/nordic' },
    { name: 'High Contrast', slug: 'high-contrast', url: 'static/themes/high-contrast' },
];

const DARK_THEME_SLUGS = [
    'dark',
    'nightswatch',
    'elite',
    'radioactive',
    'midnight',
    'high-contrast',
];

const REQUIRED_TOKENS = [
    'color-scheme',
    'bg-canvas',
    'bg-surface',
    'bg-surface-alt',
    'bg-elevated',
    'text-primary',
    'text-secondary',
    'text-muted',
    'text-on-accent',
    'border-subtle',
    'border-default',
    'accent',
    'accent-hover',
    'danger',
    'warning',
    'success',
    'bg-browser',
    'text-browser',
    'text-link',
    'text-link-hover',
    'border-strong',
    'info',
    'nickcolour-saturation',
    'nickcolour-lightness',
];

const ALL_SURFACES = [
    'bg-canvas',
    'bg-surface',
    'bg-surface-alt',
    'bg-elevated',
    'bg-sidebar',
    'bg-header',
    'bg-input',
    'bg-bubble-in',
    'bg-bubble-out',
];

function extractKiwiWrapTokens(css) {
    const blockMatch = css.match(/\.kiwi-wrap\s*\{([\s\S]*?)\}/);
    if (!blockMatch) {
        return null;
    }

    const tokens = Object.create(null);
    const body = blockMatch[1];
    const declRe = /^\s*--kiwi-([a-z0-9-]+)\s*:\s*([^;]+);/gm;
    let match = declRe.exec(body);
    while (match) {
        tokens[match[1]] = match[2].trim();
        match = declRe.exec(body);
    }

    return tokens;
}

function normalizeHex(hex) {
    const raw = String(hex || '').trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(raw)) {
        return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
    }
    if (/^#[0-9a-f]{6}$/.test(raw)) {
        return raw;
    }
    throw new Error(`Expected 3- or 6-digit hex colour, received "${hex}"`);
}

function hexToRgb(hex) {
    const full = normalizeHex(hex);
    return {
        r: parseInt(full.slice(1, 3), 16),
        g: parseInt(full.slice(3, 5), 16),
        b: parseInt(full.slice(5, 7), 16),
    };
}

function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const linearize = (channel) => {
        const srgb = channel / 255;
        return srgb <= 0.04045
            ? srgb / 12.92
            : Math.pow((srgb + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(hexA, hexB) {
    const lumA = relativeLuminance(hexA);
    const lumB = relativeLuminance(hexB);
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
}

describe('ThemeManager.themeUrl() and ThemeManager.resolveUrl()', () => {
    it('resolves relative directory URLs, trailing slashes, query strings, and existing /theme.css without duplication', () => {
        expect(ThemeManager.themeUrl('static/themes/dark')).toBe('static/themes/dark/theme.css');
        expect(ThemeManager.themeUrl('static/themes/dark/')).toBe('static/themes/dark/theme.css');
        expect(ThemeManager.themeUrl('static/themes/dark///')).toBe('static/themes/dark/theme.css');
        expect(ThemeManager.themeUrl('static/themes/dark?v=1')).toBe('static/themes/dark/theme.css?v=1');
        expect(ThemeManager.themeUrl('static/themes/dark/?v=1&foo=bar')).toBe('static/themes/dark/theme.css?v=1&foo=bar');
        expect(ThemeManager.themeUrl('static/themes/dark/theme.css')).toBe('static/themes/dark/theme.css');
        expect(ThemeManager.themeUrl('static/themes/dark/theme.css?v=2')).toBe('static/themes/dark/theme.css?v=2');
        expect(ThemeManager.themeUrl('static/themes/dark/THEME.CSS')).toBe('static/themes/dark/THEME.CSS');
        expect(ThemeManager.themeUrl('theme.css')).toBe('theme.css');
        expect(ThemeManager.themeUrl({ name: 'Dark', url: 'static/themes/dark' })).toBe('static/themes/dark/theme.css');
        expect(ThemeManager.themeUrl(null)).toBe('');
        expect(ThemeManager.themeUrl('')).toBe('');
        expect(ThemeManager.themeUrl({})).toBe('');
    });

    it('prepends assetBaseUrl cleanly for relative URLs while normalizing trailing slashes and leading ./', () => {
        expect(ThemeManager.resolveUrl('static/themes/dark/theme.css', 'https://cdn.example.com/kiwi'))
            .toBe('https://cdn.example.com/kiwi/static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('static/themes/dark/theme.css', 'https://cdn.example.com/kiwi/'))
            .toBe('https://cdn.example.com/kiwi/static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('static/themes/dark/theme.css', '  https://cdn.example.com/kiwi///  '))
            .toBe('https://cdn.example.com/kiwi/static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('./static/themes/dark/theme.css', 'https://cdn.example.com/kiwi/'))
            .toBe('https://cdn.example.com/kiwi/static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('././custom/theme.css', '/assets/'))
            .toBe('/assets/custom/theme.css');
        expect(ThemeManager.themeUrl('./static/themes/dark/', 'https://cdn.example.com/kiwi/'))
            .toBe('https://cdn.example.com/kiwi/static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('static/themes/dark/theme.css', '   '))
            .toBe('static/themes/dark/theme.css');
        expect(ThemeManager.resolveUrl('', 'https://cdn.example.com/kiwi/')).toBe('');
        expect(ThemeManager.resolveUrl(null, 'https://cdn.example.com/kiwi/')).toBe('');
    });

    it('leaves absolute URLs untouched even when assetBaseUrl is non-empty', () => {
        const base = 'https://cdn.example.com/assets/';
        const absoluteUrls = [
            'https://other.example.org/themes/custom/theme.css',
            'http://other.example.org/themes/custom/theme.css',
            '//other.example.org/themes/custom/theme.css',
            '/themes/custom/theme.css',
            'data:text/css,.kiwi-wrap{--kiwi-accent:#000}',
            'blob:https://example.org/1234-5678',
        ];

        for (let i = 0; i < absoluteUrls.length; i += 1) {
            expect(ThemeManager.resolveUrl(absoluteUrls[i], base)).toBe(absoluteUrls[i]);
        }

        expect(ThemeManager.themeUrl('https://other.example.org/themes/dark', base))
            .toBe('https://other.example.org/themes/dark/theme.css');
        expect(ThemeManager.themeUrl('/static/themes/dark', base))
            .toBe('/static/themes/dark/theme.css');
    });
});

describe('ThemeManager runtime behavior', () => {
    const createdStates = [];
    const createdNodes = [];

    function createTrackedState(themesOverride) {
        const s = state.create();
        const clonedThemes = (themesOverride || configTemplates.default.themes)
            .map((theme) => ({ ...theme }));
        s.settings = {
            ...configTemplates.default,
            themes: clonedThemes,
        };
        createdStates.push(s);
        return s;
    }

    function trackWrapElement() {
        const el = document.createElement('div');
        el.className = 'kiwi-wrap';
        document.body.appendChild(el);
        createdNodes.push(el);
        return el;
    }

    afterEach(() => {
        const links = document.head.querySelectorAll('link[rel="stylesheet"]');
        for (let i = 0; i < links.length; i += 1) {
            if (links[i].parentNode) {
                links[i].parentNode.removeChild(links[i]);
            }
        }

        while (createdNodes.length > 0) {
            const node = createdNodes.pop();
            if (node.parentNode) {
                node.parentNode.removeChild(node);
            }
        }

        while (createdStates.length > 0) {
            const s = createdStates.pop();
            s._dispose();
        }

        ThemeManager.resetInstance();
        vi.restoreAllMocks();
    });

    it('initializes via argTheme, falls back to state setting, then first available theme', () => {
        // 1. argTheme takes precedence (case-insensitive)
        const s1 = createTrackedState();
        s1.setting('theme', 'Coffee');
        const tm1 = new ThemeManager(s1, 'midnight');
        expect(tm1.activeTheme.name).toBe('Midnight');
        expect(tm1.previousTheme.name).toBe('Midnight');
        expect(tm1.currentElement).toBeTruthy();
        expect(tm1.currentElement.parentNode).toBe(document.head);
        expect(tm1.currentElement.getAttribute('href')).toBe('static/themes/midnight/theme.css');

        // 2. state.setting('theme') when argTheme is omitted or unrecognized
        const s2 = createTrackedState();
        s2.setting('theme', 'Nordic');
        const tm2 = new ThemeManager(s2, 'DoesNotExist');
        expect(tm2.activeTheme.name).toBe('Nordic');
        expect(tm2.currentElement.getAttribute('href')).toBe('static/themes/nordic/theme.css');

        // 3. First available theme fallback when neither argTheme nor setting matches
        const s3 = createTrackedState();
        s3.setting('theme', 'NonExistentTheme');
        const tm3 = new ThemeManager(s3);
        expect(tm3.activeTheme.name).toBe('Default');
        expect(tm3.currentElement.getAttribute('href')).toBe('static/themes/default/theme.css');
    });

    it('performs a zero-FOUC link swap on setTheme(), updating state and emitting theme.change after onload', () => {
        const s = createTrackedState();
        const tm = new ThemeManager(s);
        const onChange = vi.fn();
        s.$on('theme.change', onChange);

        const oldLink = tm.currentElement;
        expect(oldLink.parentNode).toBe(document.head);
        expect(tm.activeTheme.name).toBe('Default');

        tm.setTheme('Dark');

        const newLink = tm.loadingElement;
        expect(newLink).toBeTruthy();
        expect(newLink).not.toBe(oldLink);
        expect(newLink.parentNode).toBe(document.head);
        expect(newLink.getAttribute('href')).toBe('static/themes/dark/theme.css');

        // Zero-FOUC invariant: old stylesheet remains attached until new one finishes loading
        expect(oldLink.parentNode).toBe(document.head);
        expect(tm.currentElement).toBe(oldLink);
        expect(tm.activeTheme.name).toBe('Default');
        expect(onChange).not.toHaveBeenCalled();

        // Trigger onload on the new <link>
        newLink.onload();

        expect(oldLink.parentNode).toBeNull();
        expect(newLink.parentNode).toBe(document.head);
        expect(tm.currentElement).toBe(newLink);
        expect(tm.loadingElement).toBeNull();
        expect(tm.activeTheme.name).toBe('Dark');
        expect(tm.previousTheme.name).toBe('Default');
        expect(s.setting('theme')).toBe('Dark');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange.mock.calls[0][0].name).toBe('Dark');
        expect(onChange.mock.calls[0][1].name).toBe('Default');
    });

    it('cancels a pending loadingElement if setTheme() is called again before onload', () => {
        const s = createTrackedState();
        const tm = new ThemeManager(s);
        const initialLink = tm.currentElement;

        tm.setTheme('Dark');
        const firstPending = tm.loadingElement;
        expect(firstPending.parentNode).toBe(document.head);

        tm.setTheme('Elite');
        const secondPending = tm.loadingElement;
        expect(firstPending.parentNode).toBeNull();
        expect(firstPending.onload).toBeNull();
        expect(firstPending.onerror).toBeNull();
        expect(secondPending.parentNode).toBe(document.head);
        expect(initialLink.parentNode).toBe(document.head);

        secondPending.onload();
        expect(initialLink.parentNode).toBeNull();
        expect(tm.activeTheme.name).toBe('Elite');
        expect(tm.previousTheme.name).toBe('Default');
    });

    it('respects layout.assetBaseUrl for built-in and relative custom themes while preserving absolute custom URLs', () => {
        const s = createTrackedState();
        s.setting('layout.assetBaseUrl', 'https://cdn.example.com/kiwi/');
        s.getSetting('settings.themes').push({ name: 'Custom', url: '' });

        const tm = new ThemeManager(s);
        expect(tm.currentElement.getAttribute('href'))
            .toBe('https://cdn.example.com/kiwi/static/themes/default/theme.css');

        // Switch to another built-in theme
        tm.setTheme('Nordic');
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('https://cdn.example.com/kiwi/static/themes/nordic/theme.css');
        tm.loadingElement.onload();

        // Relative custom theme URL gets assetBaseUrl prepended
        tm.setCustomThemeUrl('./custom/my-theme.css');
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('https://cdn.example.com/kiwi/custom/my-theme.css');
        tm.loadingElement.onload();

        // Absolute custom theme URL is preserved untouched
        tm.setCustomThemeUrl('https://themes.other.org/brand.css');
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('https://themes.other.org/brand.css');
        tm.loadingElement.onload();
        expect(tm.activeTheme.name).toBe('Custom');
        expect(tm.activeTheme.url).toBe('https://themes.other.org/brand.css');
    });

    it('handles onerror by removing the failed link, emitting theme.failed, and retrying custom themes with /theme.css', () => {
        const s = createTrackedState();
        s.getSetting('settings.themes').push({ name: 'Custom', url: '' });

        const tm = new ThemeManager(s);
        const onFailed = vi.fn();
        const onChange = vi.fn();
        s.$on('theme.failed', onFailed);
        s.$on('theme.change', onChange);

        const initialLink = tm.currentElement;

        // 1. Standard built-in theme fails -> link removed, theme.failed emitted, old theme stays active
        tm.setTheme('Dark');
        const failedBuiltInLink = tm.loadingElement;
        failedBuiltInLink.onerror();

        expect(failedBuiltInLink.parentNode).toBeNull();
        expect(tm.loadingElement).toBeNull();
        expect(tm.currentElement).toBe(initialLink);
        expect(initialLink.parentNode).toBe(document.head);
        expect(tm.activeTheme.name).toBe('Default');
        expect(onFailed).toHaveBeenCalledTimes(1);
        expect(onFailed.mock.calls[0][0].name).toBe('Dark');
        expect(onFailed.mock.calls[0][1].name).toBe('Default');

        // 2. Custom theme without /theme.css -> retries once with /theme.css before emitting theme.failed
        onFailed.mockClear();
        tm.setCustomThemeUrl('https://themes.example.org/my-custom');
        const firstCustomLink = tm.loadingElement;
        expect(firstCustomLink.getAttribute('href')).toBe('https://themes.example.org/my-custom');

        firstCustomLink.onerror();
        expect(firstCustomLink.parentNode).toBeNull();
        expect(onFailed).not.toHaveBeenCalled();

        const retriedCustomLink = tm.loadingElement;
        expect(retriedCustomLink).toBeTruthy();
        expect(retriedCustomLink.getAttribute('href')).toBe('https://themes.example.org/my-custom/theme.css');

        // If the retried /theme.css URL also fails, it stops retrying and emits theme.failed
        retriedCustomLink.onerror();
        expect(retriedCustomLink.parentNode).toBeNull();
        expect(tm.loadingElement).toBeNull();
        expect(onFailed).toHaveBeenCalledTimes(1);
        expect(onFailed.mock.calls[0][0].url).toBe('https://themes.example.org/my-custom/theme.css');
        expect(onChange).not.toHaveBeenCalled();

        // 3. Custom theme already ending in THEME.CSS (any case) or bare 'theme.css' emits theme.failed without looping
        onFailed.mockClear();
        tm.setCustomThemeUrl('https://themes.example.org/THEME.CSS');
        tm.loadingElement.onerror();
        expect(tm.loadingElement).toBeNull();
        expect(onFailed).toHaveBeenCalledTimes(1);

        onFailed.mockClear();
        tm.setCustomThemeUrl('theme.css');
        tm.loadingElement.onerror();
        expect(tm.loadingElement).toBeNull();
        expect(onFailed).toHaveBeenCalledTimes(1);

        // If a retried custom theme succeeds, it swaps cleanly
        tm.setCustomThemeUrl('https://themes.example.org/working-custom');
        tm.loadingElement.onerror();
        const workingRetryLink = tm.loadingElement;
        expect(workingRetryLink.getAttribute('href')).toBe('https://themes.example.org/working-custom/theme.css');
        workingRetryLink.onload();
        expect(tm.activeTheme.name).toBe('Custom');
        expect(tm.activeTheme.url).toBe('https://themes.example.org/working-custom/theme.css');
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('handles invalid or missing themes safely without throwing and restores drifted theme setting', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const s = createTrackedState();
        const tm = new ThemeManager(s);
        const initialLink = tm.currentElement;

        s.setting('theme', 'NonExistent');
        expect(() => tm.setTheme('NonExistent')).not.toThrow();
        expect(s.setting('theme')).toBe('Default');

        expect(() => tm.setTheme(null)).not.toThrow();
        expect(() => tm.setTheme(undefined)).not.toThrow();
        expect(() => tm.setTheme({})).not.toThrow();
        expect(() => tm.setTheme({ name: 'NoUrl' })).not.toThrow();

        expect(tm.activeTheme.name).toBe('Default');
        expect(tm.currentElement).toBe(initialLink);
        expect(tm.loadingElement).toBeNull();
        expect(errorSpy).toHaveBeenCalled();

        // Empty available themes list does not throw during construction or reload
        const emptyState = createTrackedState([]);
        const emptyTm = new ThemeManager(emptyState);
        expect(emptyTm.activeTheme).toBeNull();
        expect(emptyTm.currentTheme()).toBeNull();
        expect(() => emptyTm.reload()).not.toThrow();
    });

    it('reload() appends and updates a strictly monotonic cb= cache-buster while preserving query params', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1700000000000);

        const s = createTrackedState();
        const defaultTheme = s.getSetting('settings.themes').find((t) => t.name === 'Default');
        defaultTheme.url = 'static/themes/default?v=2';

        const tm = new ThemeManager(s);
        expect(tm.currentElement.getAttribute('href')).toBe('static/themes/default/theme.css?v=2');

        // First reload appends &cb=1700000000000 while keeping v=2
        tm.reload();
        expect(tm.loadingElement).toBeTruthy();
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('static/themes/default/theme.css?v=2&cb=1700000000000');
        tm.loadingElement.onload();

        // Second reload within the exact same millisecond increments cb strictly monotonically
        tm.reload();
        expect(tm.loadingElement).toBeTruthy();
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('static/themes/default/theme.css?v=2&cb=1700000000001');
        tm.loadingElement.onload();

        // Third reload within the same millisecond increments again without duplicating cb=
        tm.reload();
        const thirdHref = tm.loadingElement.getAttribute('href');
        expect(thirdHref).toBe('static/themes/default/theme.css?v=2&cb=1700000000002');
        expect(thirdHref.match(/cb=/g)).toHaveLength(1);
        tm.loadingElement.onload();

        // Theme without existing query params gets ?cb=
        tm.setTheme('Dark');
        tm.loadingElement.onload();
        tm.reload();
        expect(tm.loadingElement.getAttribute('href'))
            .toBe('static/themes/dark/theme.css?cb=1700000000000');
        tm.loadingElement.onload();
    });

    it('themeVar() returns empty string when .kiwi-wrap is absent, reads trimmed values, and re-queries after detachment', () => {
        const s = createTrackedState();
        const tm = new ThemeManager(s);

        // No .kiwi-wrap in DOM
        expect(tm.themeVar('accent')).toBe('');

        // Attach .kiwi-wrap and set custom property with surrounding whitespace
        const firstWrap = trackWrapElement();
        firstWrap.style.setProperty('--kiwi-accent', '  #23785b  ');
        expect(tm.themeVar('accent')).toBe('#23785b');
        expect(tm.varsElement).toBe(firstWrap);

        // Detach cached element -> isConnected === false -> re-queries and returns ''
        firstWrap.parentNode.removeChild(firstWrap);
        expect(firstWrap.isConnected).toBe(false);
        expect(tm.themeVar('accent')).toBe('');
        expect(tm.varsElement).toBeNull();

        // Mount a replacement .kiwi-wrap -> re-queries and reads new element's token
        const secondWrap = trackWrapElement();
        secondWrap.style.setProperty('--kiwi-accent', '#ff9600');
        expect(tm.themeVar('accent')).toBe('#ff9600');
        expect(tm.varsElement).toBe(secondWrap);
    });
});

describe('Config registration and committed theme stylesheets (all 12 themes)', () => {
    const configJsonPath = path.join(repoRoot, 'static', 'config.json');
    const configJson = JSON.parse(fs.readFileSync(configJsonPath, 'utf8'));

    it('registers the exact same 12 built-in themes in static/config.json and configTemplates.default.themes', () => {
        const expectedEntries = EXPECTED_THEMES.map(({ name, url }) => ({ name, url }));

        expect(configJson.themes).toEqual(expectedEntries);
        expect(configTemplates.default.themes).toEqual(expectedEntries);
        expect(configJson.themes).toHaveLength(12);
        expect(configTemplates.default.themes).toHaveLength(12);
    });

    it('confirms legacy static/themes/common/base.css has been removed', () => {
        const legacyBasePath = path.join(staticThemesDir, 'common', 'base.css');
        expect(fs.existsSync(legacyBasePath)).toBe(false);
    });

    it('validates formatting, scoping, disallowed constructs, and required tokens for every committed theme', () => {
        for (let i = 0; i < EXPECTED_THEMES.length; i += 1) {
            const { name, slug } = EXPECTED_THEMES[i];
            const cssPath = path.join(staticThemesDir, slug, 'theme.css');
            expect(fs.existsSync(cssPath), `${slug}: missing ${cssPath}`).toBe(true);

            const css = fs.readFileSync(cssPath, 'utf8');
            const lines = css.split('\n');

            // Multi-line unminified CSS with header comment and 4-space indented custom properties
            expect(lines.length, `${slug}: expected > 80 lines`).toBeGreaterThan(80);
            expect(css, `${slug}: missing header comment`).toContain(`/* KiwiIRC Theme: ${name}`);
            expect(css, `${slug}: missing generated source header`).toContain(
                `Generated from src/styles/themes/${slug}.scss`
            );

            const customPropLines = lines.filter((line) => line.includes('--kiwi-'));
            expect(customPropLines.length, `${slug}: expected --kiwi-* lines`).toBeGreaterThan(50);
            for (let j = 0; j < customPropLines.length; j += 1) {
                const propLine = customPropLines[j];
                // Declarations inside .kiwi-wrap are indented 4 spaces; skip var(--kiwi-...) references in rules
                if (/^\s*--kiwi-/.test(propLine)) {
                    expect(propLine.startsWith('    --kiwi-'), `${slug}: expected 4-space indent on "${propLine}"`)
                        .toBe(true);
                }
            }

            // Disallowed constructs
            expect(css, `${slug}: must not contain !important`).not.toMatch(/!important/i);
            expect(css, `${slug}: must not contain @layer`).not.toMatch(/@layer\b/i);
            expect(css, `${slug}: must not contain :root`).not.toMatch(/:root\b/i);
            expect(css, `${slug}: must not contain position: fixed`).not.toMatch(/position\s*:\s*fixed/i);
            expect(css, `${slug}: must not contain external @import url(`).not.toMatch(/@import\s+url\s*\(/i);

            // Scoped inside .kiwi-wrap with all required tokens present
            const tokens = extractKiwiWrapTokens(css);
            expect(tokens, `${slug}: missing .kiwi-wrap block`).not.toBeNull();

            for (let k = 0; k < REQUIRED_TOKENS.length; k += 1) {
                const token = REQUIRED_TOKENS[k];
                expect(tokens[token], `${slug}: missing --kiwi-${token}`).toBeTruthy();
            }
        }
    });

    it('verifies all 6 dark themes declare color-scheme: dark and 4 strictly distinct surface hex values', () => {
        for (let i = 0; i < DARK_THEME_SLUGS.length; i += 1) {
            const slug = DARK_THEME_SLUGS[i];
            const css = fs.readFileSync(path.join(staticThemesDir, slug, 'theme.css'), 'utf8');
            const tokens = extractKiwiWrapTokens(css);

            expect(tokens['color-scheme'], `${slug}: expected dark color-scheme`).toBe('dark');

            const surfaceHexes = [
                normalizeHex(tokens['bg-canvas']),
                normalizeHex(tokens['bg-surface']),
                normalizeHex(tokens['bg-surface-alt']),
                normalizeHex(tokens['bg-elevated']),
            ];
            const uniqueSurfaces = new Set(surfaceHexes);
            expect(
                uniqueSurfaces.size,
                `${slug}: expected 4 distinct dark surfaces, got ${surfaceHexes.join(', ')}`
            ).toBe(4);
        }
    });

    it('verifies specific theme identities for Nightswatch, Radioactive, Elite, and GrayFox', () => {
        // Nightswatch
        const nightswatchCss = fs.readFileSync(path.join(staticThemesDir, 'nightswatch', 'theme.css'), 'utf8');
        const nightswatch = extractKiwiWrapTokens(nightswatchCss);
        expect(nightswatch['bg-canvas']).toBe('#000');
        expect(nightswatch['bg-surface']).toBe('#050506');
        expect(nightswatch['bg-surface-alt']).toBe('#0c0c0e');
        expect(nightswatch['bg-elevated']).toBe('#141417');
        expect(nightswatch.accent).toBe('#2a2a2f');
        expect(nightswatch['nickcolour-saturation']).toBe('28');
        expect(nightswatch['nickcolour-lightness']).toBe('58');

        // Radioactive
        const radioactiveCss = fs.readFileSync(path.join(staticThemesDir, 'radioactive', 'theme.css'), 'utf8');
        const radioactive = extractKiwiWrapTokens(radioactiveCss);
        expect(radioactive['radius-sm']).toBe('0');
        expect(radioactive['radius-md']).toBe('0');
        expect(radioactive['radius-lg']).toBe('0');
        expect(radioactive['radius-pill']).toBe('0');
        expect(radioactive['nickcolour-saturation']).toBe('80');
        expect(radioactive['nickcolour-lightness']).toBe('80');
        expect(radioactiveCss).toMatch(/\.kiwi-workspace::after\s*\{[\s\S]*?pointer-events:\s*none;/);
        expect(radioactiveCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.kiwi-workspace::after[\s\S]*?display:\s*none;/);

        // Elite
        const eliteCss = fs.readFileSync(path.join(staticThemesDir, 'elite', 'theme.css'), 'utf8');
        const elite = extractKiwiWrapTokens(eliteCss);
        expect(elite['text-on-accent']).toBe('#1a2024');
        expect(elite.accent).toBe('#ff9600');

        // GrayFox
        const grayfoxCss = fs.readFileSync(path.join(staticThemesDir, 'grayfox', 'theme.css'), 'utf8');
        expect(grayfoxCss.toLowerCase()).not.toContain('#bda28e');
    });

    it('meets mathematical WCAG 2.1 contrast thresholds across all 12 themes', () => {
        for (let i = 0; i < EXPECTED_THEMES.length; i += 1) {
            const { slug } = EXPECTED_THEMES[i];
            const css = fs.readFileSync(path.join(staticThemesDir, slug, 'theme.css'), 'utf8');
            const tokens = extractKiwiWrapTokens(css);

            const minTextRatio = slug === 'high-contrast' ? 7.0 : 4.5;
            const minBorderRatio = slug === 'high-contrast' ? 7.0 : 3.0;

            const assertContrast = (fgToken, bgToken, minRatio) => {
                const fgHex = tokens[fgToken];
                const bgHex = tokens[bgToken];
                const ratio = contrastRatio(fgHex, bgHex);
                expect(
                    ratio,
                    `${slug}: ${fgToken} (${fgHex}) on ${bgToken} (${bgHex}) = ${ratio.toFixed(2)}:1 (min ${minRatio}:1)`
                ).toBeGreaterThanOrEqual(minRatio);
            };

            // text-primary on all 9 surfaces
            for (let s = 0; s < ALL_SURFACES.length; s += 1) {
                assertContrast('text-primary', ALL_SURFACES[s], minTextRatio);
            }

            // text-secondary & text-muted on bg-canvas & bg-surface
            assertContrast('text-secondary', 'bg-canvas', minTextRatio);
            assertContrast('text-secondary', 'bg-surface', minTextRatio);
            assertContrast('text-muted', 'bg-canvas', minTextRatio);
            assertContrast('text-muted', 'bg-surface', minTextRatio);

            // text-browser on bg-browser
            assertContrast('text-browser', 'bg-browser', minTextRatio);

            // text-on-accent on accent & accent-hover
            assertContrast('text-on-accent', 'accent', minTextRatio);
            assertContrast('text-on-accent', 'accent-hover', minTextRatio);

            // text-link & text-link-hover on bg-canvas & bg-surface
            assertContrast('text-link', 'bg-canvas', minTextRatio);
            assertContrast('text-link', 'bg-surface', minTextRatio);
            assertContrast('text-link-hover', 'bg-canvas', minTextRatio);
            assertContrast('text-link-hover', 'bg-surface', minTextRatio);

            // Semantic colours on bg-canvas & bg-surface
            const semanticTokens = ['success', 'warning', 'danger', 'info'];
            for (let m = 0; m < semanticTokens.length; m += 1) {
                assertContrast(semanticTokens[m], 'bg-canvas', minTextRatio);
                assertContrast(semanticTokens[m], 'bg-surface', minTextRatio);
            }

            // border-strong on bg-canvas
            assertContrast('border-strong', 'bg-canvas', minBorderRatio);
        }
    });
});

describe('Deterministic buildThemes() compiler output', () => {
    it('writes all 12 themes on first run, 0 on second run, and matches committed CSS byte-for-byte', async() => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiwi-themes-test-'));

        try {
            const firstRun = await buildThemes({ outDir: tmpDir });
            expect(firstRun.themes).toHaveLength(12);
            expect(firstRun.written).toHaveLength(12);
            expect(firstRun.unchanged).toHaveLength(0);

            const secondRun = await buildThemes({ outDir: tmpDir });
            expect(secondRun.themes).toHaveLength(12);
            expect(secondRun.written).toHaveLength(0);
            expect(secondRun.unchanged).toHaveLength(12);

            for (let i = 0; i < EXPECTED_THEMES.length; i += 1) {
                const { slug } = EXPECTED_THEMES[i];
                const builtCss = fs.readFileSync(path.join(tmpDir, slug, 'theme.css'), 'utf8');
                const committedCss = fs.readFileSync(path.join(staticThemesDir, slug, 'theme.css'), 'utf8');
                expect(builtCss, `${slug}: built CSS differs from committed theme.css`).toBe(committedCss);
            }
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
