const fs = require('fs');
const path = require('path');
const sass = require('sass');
const postcss = require('postcss');
const autoprefixer = require('autoprefixer');

const DEFAULT_THEMES_DIR = path.resolve(__dirname, '../src/styles/themes');
const DEFAULT_OUT_DIR = path.resolve(__dirname, '../static/themes');

const THEME_DISPLAY_NAMES = {
    grayfox: 'GrayFox',
};

const GENERIC_FONT_KEYWORDS = new Set([
    'serif',
    'sans-serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-serif',
    'ui-sans-serif',
    'ui-monospace',
    'ui-rounded',
    'emoji',
    'math',
    'fangsong',
    '-apple-system',
    'blinkmacsystemfont',
]);

/**
 * Convert a theme file slug (e.g. 'high-contrast', 'grayfox') to a human-readable display name.
 * @param {string} slug
 * @returns {string}
 */
function getThemeDisplayName(slug) {
    const key = String(slug || '').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(THEME_DISPLAY_NAMES, key)) {
        return THEME_DISPLAY_NAMES[key];
    }

    return String(slug || '')
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

/**
 * Convert CSS double-quoted string literals to single-quoted string literals while
 * leaving comments and already single-quoted strings untouched.
 * @param {string} css
 * @returns {string}
 */
function convertDoubleQuotesToSingle(css) {
    let out = '';
    let i = 0;

    while (i < css.length) {
        const ch = css[i];
        const next = css[i + 1];

        // Preserve CSS block comments verbatim
        if (ch === '/' && next === '*') {
            const endIdx = css.indexOf('*/', i + 2);
            if (endIdx === -1) {
                out += css.slice(i);
                break;
            }
            out += css.slice(i, endIdx + 2);
            i = endIdx + 2;
            continue;
        }

        // Preserve single-quoted string literals verbatim
        if (ch === '\'') {
            out += ch;
            i += 1;
            while (i < css.length) {
                const c = css[i];
                out += c;
                if (c === '\\' && i + 1 < css.length) {
                    out += css[i + 1];
                    i += 2;
                    continue;
                }
                i += 1;
                if (c === '\'') {
                    break;
                }
            }
            continue;
        }

        // Convert double-quoted string literals to single-quoted string literals
        if (ch === '"') {
            out += '\'';
            i += 1;
            while (i < css.length) {
                const c = css[i];
                if (c === '\\' && i + 1 < css.length) {
                    const escaped = css[i + 1];
                    if (escaped === '"') {
                        out += '"';
                    } else {
                        out += c + escaped;
                    }
                    i += 2;
                    continue;
                }
                if (c === '"') {
                    out += '\'';
                    i += 1;
                    break;
                }
                if (c === '\'') {
                    out += '\\\'';
                } else {
                    out += c;
                }
                i += 1;
            }
            continue;
        }

        out += ch;
        i += 1;
    }

    return out;
}

/**
 * Split a comma-separated CSS value respecting quoted string literals.
 * @param {string} value
 * @returns {string[]}
 */
function splitCommaList(value) {
    const parts = [];
    let current = '';
    let quote = null;

    for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        if (quote) {
            current += ch;
            if (ch === '\\' && i + 1 < value.length) {
                current += value[i + 1];
                i += 1;
                continue;
            }
            if (ch === quote) {
                quote = null;
            }
        } else if (ch === '\'' || ch === '"') {
            quote = ch;
            current += ch;
        } else if (ch === ',') {
            parts.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }

    if (current.trim()) {
        parts.push(current.trim());
    }

    return parts;
}

/**
 * Normalize a font-family list inside a --kiwi-font-* custom property so multi-word
 * and capitalized font names use single quotes and generic/system keywords are lowercase.
 * @param {string} value
 * @returns {string}
 */
function normalizeFontFamilyValue(value) {
    const entries = splitCommaList(value);
    const formatted = entries.map((entry) => {
        if (
            (entry.startsWith('\'') && entry.endsWith('\'')) ||
            (entry.startsWith('"') && entry.endsWith('"'))
        ) {
            const inner = entry.slice(1, -1).replace(/\\"/g, '"');
            const escaped = inner.replace(/(^|[^\\])'/g, '$1\\\'');
            return `'${escaped}'`;
        }

        const lower = entry.toLowerCase();
        if (GENERIC_FONT_KEYWORDS.has(lower)) {
            return lower;
        }

        if (/\s|[A-Z]/.test(entry)) {
            return `'${entry.replace(/'/g, '\\\'')}'`;
        }

        return entry;
    });

    return formatted.join(', ');
}

/**
 * Normalize a hex colour literal to lowercase and shortest valid form (Stylelint compliant).
 * @param {string} hex
 * @returns {string}
 */
function shortenHexColor(hex) {
    const lower = hex.toLowerCase();
    if (lower.length === 7) {
        if (lower[1] === lower[2] && lower[3] === lower[4] && lower[5] === lower[6]) {
            return `#${lower[1]}${lower[3]}${lower[5]}`;
        }
    } else if (lower.length === 9) {
        if (
            lower[1] === lower[2] &&
            lower[3] === lower[4] &&
            lower[5] === lower[6] &&
            lower[7] === lower[8]
        ) {
            return `#${lower[1]}${lower[3]}${lower[5]}${lower[7]}`;
        }
    }
    return lower;
}

/**
 * Normalize hex colours inside a CSS declaration value outside quoted strings.
 * @param {string} value
 * @returns {string}
 */
function normalizeValueHexColors(value) {
    let out = '';
    let i = 0;

    while (i < value.length) {
        const ch = value[i];
        if (ch === '\'' || ch === '"') {
            const quote = ch;
            out += ch;
            i += 1;
            while (i < value.length) {
                const c = value[i];
                out += c;
                if (c === '\\' && i + 1 < value.length) {
                    out += value[i + 1];
                    i += 2;
                    continue;
                }
                i += 1;
                if (c === quote) {
                    break;
                }
            }
            continue;
        }

        if (ch === '#') {
            const match = value.slice(i).match(/^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F_-])/);
            if (match) {
                out += shortenHexColor(match[0]);
                i += match[0].length;
                continue;
            }
        }

        out += ch;
        i += 1;
    }

    return out;
}

/**
 * Convert Sass's 2-space indentation to 4-space indentation while preserving
 * multiline block-comment asterisk alignment (` * ...`).
 * @param {string} line
 * @returns {string}
 */
function convertLineIndentTo4Spaces(line) {
    const trimmedRight = line.replace(/[ \t]+$/, '');
    if (!trimmedRight) {
        return '';
    }

    const commentContinuation = trimmedRight.match(/^((?: {2})*) \*(.*)$/);
    if (commentContinuation) {
        const indentUnits = commentContinuation[1].length / 2;
        return `${'    '.repeat(indentUnits)} *${commentContinuation[2]}`;
    }

    return trimmedRight.replace(/^(?: {2})+/, (spaces) => '    '.repeat(spaces.length / 2));
}

/**
 * Format compiled theme CSS into unminified, 4-space-indented, Stylelint-compliant CSS
 * with a descriptive 3-line header comment.
 * @param {string} rawCss
 * @param {string} slug
 * @returns {string}
 */
function formatThemeCss(rawCss, slug) {
    const displayName = getThemeDisplayName(slug);
    const header = [
        `/* KiwiIRC Theme: ${displayName}`,
        ` * Generated from src/styles/themes/${slug}.scss — edit custom properties below to customize.`,
        ' * Load a customized copy via config.json (\'themes\') or the Custom Theme URL setting. */',
    ].join('\n');

    let css = String(rawCss || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/^\uFEFF?@charset\s+['"][^'"]+['"];\s*/i, '')
        .trim();

    css = convertDoubleQuotesToSingle(css);

    const rawLines = css.split('\n').map((line) => {
        let converted = convertLineIndentTo4Spaces(line);

        const fontPropMatch = converted.match(/^(\s*--kiwi-font-[a-z0-9-]+\s*:\s*)(.+);$/i);
        if (fontPropMatch) {
            converted = `${fontPropMatch[1]}${normalizeFontFamilyValue(fontPropMatch[2])};`;
        } else {
            const declMatch = converted.match(/^(\s*[a-z-]+\s*:\s*)(.+);$/i);
            if (declMatch) {
                converted = `${declMatch[1]}${normalizeValueHexColors(declMatch[2])};`;
            }
        }

        return converted;
    });

    // Enforce Stylelint-compliant blank lines around section comments and top-level blocks
    const formattedLines = [];
    for (let i = 0; i < rawLines.length; i += 1) {
        const line = rawLines[i];
        const trimmed = line.trim();

        if (!trimmed) {
            // Skip duplicate blank lines and blank lines directly after '{'
            const prev = formattedLines.length > 0 ? formattedLines[formattedLines.length - 1] : '';
            if (prev === '' || prev.trim().endsWith('{')) {
                continue;
            }
            formattedLines.push('');
            continue;
        }

        // Remove blank line immediately before a closing brace
        if (trimmed === '}' && formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
            formattedLines.pop();
        }

        const isCommentStart = trimmed.startsWith('/*');
        if (isCommentStart && formattedLines.length > 0) {
            const prev = formattedLines[formattedLines.length - 1];
            const prevTrimmed = prev.trim();

            if (prevTrimmed.endsWith('{')) {
                // First nested comment inside a block must NOT have a blank line before it
            } else if (prev === '') {
                // Check if the line before the blank line ended with '{'
                const prevNonEmpty = formattedLines.length > 1
                    ? formattedLines[formattedLines.length - 2].trim()
                    : '';
                if (prevNonEmpty.endsWith('{')) {
                    formattedLines.pop();
                }
            } else if (!prevTrimmed.endsWith('*/')) {
                // Non-first nested comment requires a blank line before it
                formattedLines.push('');
            }
        } else if (formattedLines.length > 0) {
            const prev = formattedLines[formattedLines.length - 1];
            const prevTrimmed = prev.trim();
            // Ensure a blank line between consecutive blocks when closing '}' is followed by a new rule/at-rule
            if (prevTrimmed === '}' && trimmed !== '}') {
                formattedLines.push('');
            }
        }

        formattedLines.push(line);
    }

    while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
        formattedLines.pop();
    }

    const body = formattedLines.join('\n');
    return body ? `${header}\n\n${body}\n` : `${header}\n`;
}

/**
 * Compile a single SCSS theme file using Dart Sass (expanded) and Autoprefixer,
 * returning formatted, unminified CSS.
 * @param {string} filePath
 * @param {Object} [options={}]
 * @param {string} [options.themesDir]
 * @param {string[]} [options.loadPaths]
 * @returns {Promise<string>}
 */
async function compileThemeFile(filePath, options = {}) {
    const resolvedFile = path.resolve(filePath);
    const themesDir = path.resolve(options.themesDir || path.dirname(resolvedFile));
    const loadPaths = options.loadPaths || [path.resolve(themesDir, '..')];
    const slug = path.basename(resolvedFile, '.scss');

    const sassResult = sass.compile(resolvedFile, {
        style: 'expanded',
        loadPaths,
    });

    const postcssResult = await postcss([
        autoprefixer({ cascade: false }),
    ]).process(sassResult.css, {
        from: resolvedFile,
    });

    return formatThemeCss(postcssResult.css, slug);
}

/**
 * Collect all *.scss files in a directory (sorted alphabetically).
 * @param {string} dir
 * @returns {string[]}
 */
function listScssFiles(dir) {
    if (!fs.existsSync(dir)) {
        return [];
    }

    return fs.readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.scss'))
        .map((entry) => path.join(dir, entry.name))
        .sort();
}

/**
 * Write UTF-8 content to outFile only if it does not exist or its bytes differ.
 * @param {string} outFile
 * @param {string} content
 * @returns {boolean} True if file was written
 */
function writeIfChanged(outFile, content) {
    if (fs.existsSync(outFile)) {
        const existing = fs.readFileSync(outFile, 'utf8');
        if (existing === content) {
            return false;
        }
    }

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, content, 'utf8');
    return true;
}

/**
 * Compile all non-partial *.scss theme files in themesDir into unminified
 * <outDir>/<slug>/theme.css files, writing only when output bytes change.
 * @param {Object} [options={}]
 * @param {string} [options.themesDir]
 * @param {string} [options.tokensDir]
 * @param {string} [options.outDir]
 * @returns {Promise<{ themes: string[], written: string[], unchanged: string[], sourceFiles: string[] }>}
 */
async function buildThemes(options = {}) {
    const themesDir = path.resolve(options.themesDir || DEFAULT_THEMES_DIR);
    const tokensDir = path.resolve(options.tokensDir || path.resolve(themesDir, '../tokens'));
    const outDir = path.resolve(options.outDir || DEFAULT_OUT_DIR);

    const allThemeDirFiles = listScssFiles(themesDir);
    const tokenFiles = listScssFiles(tokensDir);
    const sourceFiles = Array.from(new Set([...allThemeDirFiles, ...tokenFiles])).sort();

    const entryFiles = allThemeDirFiles.filter((filePath) => !path.basename(filePath).startsWith('_'));

    const themes = [];
    const written = [];
    const unchanged = [];

    for (let i = 0; i < entryFiles.length; i += 1) {
        const filePath = entryFiles[i];
        const slug = path.basename(filePath, '.scss');
        const css = await compileThemeFile(filePath, { themesDir });
        const outFile = path.join(outDir, slug, 'theme.css');

        themes.push(slug);
        if (writeIfChanged(outFile, css)) {
            written.push(slug);
        } else {
            unchanged.push(slug);
        }
    }

    return {
        themes,
        written,
        unchanged,
        sourceFiles,
    };
}

if (require.main === module) {
    buildThemes()
        .then((result) => {
            console.log(
                `Built ${result.themes.length} themes (${result.written.length} written, ${result.unchanged.length} unchanged)`
            );
        })
        .catch((err) => {
            console.error(err);
            process.exitCode = 1;
        });
}

module.exports = {
    buildThemes,
    compileThemeFile,
    formatThemeCss,
    getThemeDisplayName,
};
