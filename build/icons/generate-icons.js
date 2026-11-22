const fs = require('fs');
const path = require('path');

const DEFAULT_EXTRA_ICONS = [
    'plug',
    'puzzle-piece',
    'bell',
    'comment',
    'check',
    'xmark',
    'circle-info',
    'triangle-exclamation',
    'gear',
];

const SOLID_PACKAGE = '@fortawesome/free-solid-svg-icons';
const REGULAR_PACKAGE = '@fortawesome/free-regular-svg-icons';

const VALID_ICON_NAME_RE = /^(?:(?:solid|regular):)?[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAMESPACED_ICON_RE = /^([a-z0-9_-]+):(.+)$/;

/**
 * Convert kebab-case icon name (e.g. 'caret-down') to FA export name ('faCaretDown').
 * @param {string} baseName
 * @returns {string}
 */
function toFaIconExportName(baseName) {
    const pascal = baseName
        .split('-')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('');
    return `fa${pascal}`;
}

/**
 * Parse an icon name into its FA package and export name, or null if plugin-namespaced / invalid.
 * @param {string} rawName
 * @returns {{ iconName: string, packageName: string, exportName: string } | null}
 */
function parseFaIconName(rawName) {
    if (typeof rawName !== 'string') {
        return null;
    }
    const iconName = rawName.trim();
    if (!iconName) {
        return null;
    }

    const nsMatch = iconName.match(NAMESPACED_ICON_RE);
    if (nsMatch) {
        const prefix = nsMatch[1];
        const baseName = nsMatch[2];
        if (prefix === 'regular') {
            return {
                iconName,
                packageName: REGULAR_PACKAGE,
                exportName: toFaIconExportName(baseName),
            };
        }
        if (prefix === 'solid') {
            return {
                iconName,
                packageName: SOLID_PACKAGE,
                exportName: toFaIconExportName(baseName),
            };
        }
        // Plugin-namespaced icon (e.g. 'myplugin:bell') — not a FontAwesome icon
        return null;
    }

    if (!VALID_ICON_NAME_RE.test(iconName)) {
        return null;
    }

    return {
        iconName,
        packageName: SOLID_PACKAGE,
        exportName: toFaIconExportName(iconName),
    };
}

/**
 * Recursively collect all .vue and .js files under dir, skipping ignored paths.
 * @param {string} dir
 * @param {string} skipDir
 * @param {string} outFile
 * @param {string[]} results
 * @returns {string[]}
 */
function collectSourceFiles(dir, skipDir, outFile, results = []) {
    if (!fs.existsSync(dir)) {
        return results;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (path.resolve(fullPath) === skipDir) {
                continue;
            }
            collectSourceFiles(fullPath, skipDir, outFile, results);
        } else if (entry.isFile()) {
            if (path.resolve(fullPath) === outFile) {
                continue;
            }
            const ext = path.extname(entry.name);
            if (ext === '.vue' || ext === '.js') {
                results.push(fullPath);
            }
        }
    }

    return results;
}

/**
 * Extract all <KiwiIcon ...> and <kiwi-icon ...> opening tags, respecting quotes so
 * comparison operators like `>` inside `:name="count > 0 ? 'a' : 'b'"` do not terminate tags early.
 * @param {string} content
 * @returns {string[]}
 */
function extractIconTags(content) {
    const tags = [];
    const tagStartRe = /<(?:KiwiIcon|kiwi-icon)(?=[\s/>])/g;
    let match;

    while ((match = tagStartRe.exec(content)) !== null) {
        let idx = match.index + match[0].length;
        let quote = null;
        while (idx < content.length) {
            const ch = content[idx];
            if (quote) {
                if (ch === '\\') {
                    idx += 2;
                    continue;
                }
                if (ch === quote) {
                    quote = null;
                }
            } else if (ch === '"' || ch === '\'' || ch === '`') {
                quote = ch;
            } else if (ch === '>') {
                tags.push(content.slice(match.index, idx + 1));
                break;
            }
            idx++;
        }
    }

    return tags;
}

/**
 * Extract string literals from a JS expression, stripping comparison/lookup literals
 * such as `type === 'tls'` or `obj['key']` so only candidate icon values remain.
 * @param {string} expr
 * @returns {string[]}
 */
function extractStringLiterals(expr) {
    const cleaned = expr
        .replace(/(?:===|!==|==|!=)\s*(?:'[^']*'|"[^"]*")/g, ' ')
        .replace(/(?:'[^']*'|"[^"]*")\s*(?:===|!==|==|!=)/g, ' ')
        .replace(/\[\s*(?:'[^']*'|"[^"]*")\s*\]/g, ' ')
        .replace(/\.(?:includes|startsWith|endsWith|indexOf)\s*\(\s*(?:'[^']*'|"[^"]*")\s*\)/g, ' ');

    const literals = [];
    const strRe = /'([^'\\]*)'|"([^"\\]*)"/g;
    let m;
    while ((m = strRe.exec(cleaned)) !== null) {
        const val = (m[1] !== undefined ? m[1] : m[2]).trim();
        if (val) {
            literals.push(val);
        }
    }
    return literals;
}

/**
 * Expand template literals like `` `caret-${open ? 'up' : 'down'}` `` into ['caret-up', 'caret-down'].
 * @param {string} templateBody
 * @returns {string[]}
 */
function expandTemplateLiteral(templateBody) {
    const parts = [];
    const exprRe = /\$\{([^}]*)\}/g;
    let lastIndex = 0;
    let match;

    while ((match = exprRe.exec(templateBody)) !== null) {
        parts.push([templateBody.slice(lastIndex, match.index)]);
        const choices = extractStringLiterals(match[1]);
        if (choices.length === 0) {
            return [];
        }
        parts.push(choices);
        lastIndex = match.index + match[0].length;
    }

    parts.push([templateBody.slice(lastIndex)]);

    let combinations = [''];
    for (let i = 0; i < parts.length; i++) {
        const segmentChoices = parts[i];
        const next = [];
        for (let c = 0; c < combinations.length; c++) {
            for (let s = 0; s < segmentChoices.length; s++) {
                next.push(combinations[c] + segmentChoices[s]);
            }
        }
        combinations = next;
    }

    return combinations.map((v) => v.trim()).filter(Boolean);
}

/**
 * Extract candidate icon names from a dynamic `:name="..."` expression.
 * @param {string} expr
 * @returns {string[]}
 */
function extractDynamicNameCandidates(expr) {
    const results = [];
    let remainder = expr;

    // First expand any template literals like `caret-${cond ? 'up' : 'down'}`
    const templateRe = /`([^`]*)`/g;
    let tmplMatch;
    while ((tmplMatch = templateRe.exec(expr)) !== null) {
        const expanded = expandTemplateLiteral(tmplMatch[1]);
        for (let i = 0; i < expanded.length; i++) {
            results.push(expanded[i]);
        }
    }
    remainder = remainder.replace(templateRe, ' ');

    // Then extract remaining quoted string literals from ternaries / arrays / objects
    const literals = extractStringLiterals(remainder);
    for (let i = 0; i < literals.length; i++) {
        results.push(literals[i]);
    }

    return results;
}

/**
 * Scan a single source file's contents for referenced icon names.
 * @param {string} content
 * @returns {string[]}
 */
function scanSourceForIcons(content) {
    const found = new Set();

    // 1. <KiwiIcon ...> and <kiwi-icon ...> tags (static name="..." and dynamic :name="...")
    const tags = extractIconTags(content);
    for (let i = 0; i < tags.length; i++) {
        const tag = tags[i];

        const staticMatch = tag.match(/(?:^|\s)name\s*=\s*(?:"([^"]+)"|'([^']+)')/);
        if (staticMatch) {
            const val = (staticMatch[1] || staticMatch[2] || '').trim();
            if (val) {
                found.add(val);
            }
        }

        const dynamicMatch = tag.match(/(?:^|\s)(?::|v-bind:)name\s*=\s*(?:"([^"]+)"|'([^']+)')/);
        if (dynamicMatch) {
            const expr = dynamicMatch[1] || dynamicMatch[2] || '';
            const candidates = extractDynamicNameCandidates(expr);
            for (let j = 0; j < candidates.length; j++) {
                found.add(candidates[j]);
            }
        }
    }

    // 2. kiwiIcon('foo') and renderIconSvg('foo', ...)
    const fnCallRe = /\b(?:kiwiIcon|renderIconSvg)\s*\(\s*(?:'([^'\\]+)'|"([^"\\]+)")/g;
    let fnMatch;
    while ((fnMatch = fnCallRe.exec(content)) !== null) {
        const val = (fnMatch[1] || fnMatch[2] || '').trim();
        if (val) {
            found.add(val);
        }
    }

    // 3. Comment hints: // svg-icons: ..., /* svg-icons: ... */, <!-- svg-icons: ... -->
    const commentPatterns = [
        /\/\/\s*svg-icons:\s*([^\r\n]+)/g,
        /\/\*\s*svg-icons:\s*([\s\S]*?)\*\//g,
        /<!--\s*svg-icons:\s*([\s\S]*?)-->/g,
    ];
    for (let p = 0; p < commentPatterns.length; p++) {
        const re = commentPatterns[p];
        let cmMatch;
        while ((cmMatch = re.exec(content)) !== null) {
            const tokens = cmMatch[1].split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
            for (let t = 0; t < tokens.length; t++) {
                found.add(tokens[t]);
            }
        }
    }

    return Array.from(found);
}

/**
 * Verify whether a FontAwesome deep-import icon module exists in node_modules.
 * @param {string} rootDir
 * @param {string} packageName
 * @param {string} exportName
 * @returns {boolean}
 */
function faIconExists(rootDir, packageName, exportName) {
    const directPath = path.join(rootDir, 'node_modules', packageName, `${exportName}.js`);
    if (fs.existsSync(directPath)) {
        return true;
    }
    try {
        require.resolve(`${packageName}/${exportName}`, { paths: [rootDir] });
        return true;
    } catch {
        return false;
    }
}

/**
 * Write content to outFile only if the file does not exist or its bytes differ.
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
 * Build the generated ES module source for src/res/generated/icons.js.
 * @param {Array<{ iconName: string, packageName: string, exportName: string }>} resolvedIcons
 * @returns {string}
 */
function renderRegistryModule(resolvedIcons) {
    const lines = [
        '// Auto-generated by build/icons/generate-icons.js — do not edit manually.',
    ];

    for (let i = 0; i < resolvedIcons.length; i++) {
        const item = resolvedIcons[i];
        lines.push(`import { ${item.exportName} as icon_${i} } from '${item.packageName}/${item.exportName}';`);
    }

    lines.push('');
    lines.push('function extractIcon(def) {');
    lines.push('    return {');
    lines.push('        width: def.icon[0],');
    lines.push('        height: def.icon[1],');
    lines.push('        path: def.icon[4],');
    lines.push('    };');
    lines.push('}');
    lines.push('');
    lines.push('export const ICONS = Object.freeze({');

    for (let i = 0; i < resolvedIcons.length; i++) {
        const item = resolvedIcons[i];
        lines.push(`    '${item.iconName}': extractIcon(icon_${i}),`);
    }

    lines.push('});');
    lines.push('');

    return lines.join('\n');
}

/**
 * Scan source files and generate the build-time FontAwesome SVG icon registry.
 * @param {Object} [options]
 * @param {string} [options.rootDir]
 * @param {string} [options.outFile]
 * @param {string[]} [options.extraIcons]
 * @returns {{ icons: string[], warnings: Array<{ iconName: string, files: string[], message: string }>, scannedFiles: string[], written: boolean, outFile: string }}
 */
function generateIconsRegistry(options = {}) {
    const rootDir = path.resolve(options.rootDir || path.resolve(__dirname, '../..'));
    const srcDir = path.join(rootDir, 'src');
    const outFile = path.resolve(options.outFile || path.join(srcDir, 'res/generated/icons.js'));
    const skipDir = path.resolve(path.join(srcDir, 'res/generated'));
    const extraIcons = Array.isArray(options.extraIcons) ? options.extraIcons : DEFAULT_EXTRA_ICONS;

    const scannedFiles = collectSourceFiles(srcDir, skipDir, outFile).sort();
    const iconFileMap = new Map();

    const addIconRef = (iconName, relFile) => {
        if (!iconFileMap.has(iconName)) {
            iconFileMap.set(iconName, new Set());
        }
        if (relFile) {
            iconFileMap.get(iconName).add(relFile);
        }
    };

    for (let i = 0; i < extraIcons.length; i++) {
        addIconRef(extraIcons[i], null);
    }

    for (let i = 0; i < scannedFiles.length; i++) {
        const filePath = scannedFiles[i];
        const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/');
        const content = fs.readFileSync(filePath, 'utf8');
        const foundIcons = scanSourceForIcons(content);
        for (let j = 0; j < foundIcons.length; j++) {
            addIconRef(foundIcons[j], relPath);
        }
    }

    const sortedNames = Array.from(iconFileMap.keys()).sort();
    const resolvedIcons = [];
    const warnings = [];

    for (let i = 0; i < sortedNames.length; i++) {
        const iconName = sortedNames[i];
        const parsed = parseFaIconName(iconName);
        if (!parsed) {
            continue;
        }

        if (!faIconExists(rootDir, parsed.packageName, parsed.exportName)) {
            const files = Array.from(iconFileMap.get(iconName)).sort();
            const filesSuffix = files.length > 0 ? ` (referenced in ${files.join(', ')})` : '';
            warnings.push({
                iconName,
                files,
                message: `Missing FontAwesome icon "${iconName}" (${parsed.packageName}/${parsed.exportName}.js)${filesSuffix}`,
            });
            continue;
        }

        resolvedIcons.push(parsed);
    }

    const outputContent = renderRegistryModule(resolvedIcons);
    const written = writeIfChanged(outFile, outputContent);

    return {
        icons: resolvedIcons.map((item) => item.iconName),
        warnings,
        scannedFiles,
        written,
        outFile,
    };
}

module.exports = {
    DEFAULT_EXTRA_ICONS,
    generateIconsRegistry,
    scanSourceForIcons,
    toFaIconExportName,
    writeIfChanged,
};
