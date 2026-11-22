'kiwi public';

import { shallowReactive } from 'vue';
import Logger from '@/libs/Logger';
import { escapeHtml } from '@/helpers/utils';
import { ICONS as BUILTIN_ICONS } from '@/res/generated/icons';

const runtimeIcons = shallowReactive(Object.create(null));
const normalizedBuiltinCache = Object.create(null);

function warnIcon(message) {
    if (typeof Logger.warn === 'function') {
        Logger.warn(`[Icons] ${message}`);
    } else {
        Logger.error(`[Icons] ${message}`);
    }
}

function sanitizeSvgBody(rawBody) {
    if (typeof rawBody !== 'string') {
        return null;
    }

    const sanitized = rawBody
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<script\b[^>]*\/?>/gi, '')
        .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
        .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript\s*:/gi, '')
        .trim();

    return sanitized || null;
}

function normalizePaths(rawPath) {
    if (typeof rawPath === 'string') {
        const trimmed = rawPath.trim();
        return trimmed ? [trimmed] : null;
    }

    if (Array.isArray(rawPath) && rawPath.length > 0) {
        const paths = [];
        for (let i = 0; i < rawPath.length; i++) {
            if (typeof rawPath[i] !== 'string' || !rawPath[i].trim()) {
                return null;
            }
            paths.push(rawPath[i].trim());
        }
        return paths;
    }

    return null;
}

/**
 * Normalize an icon definition into `{ viewBox, paths, body }`, or return `null` if invalid.
 * Accepts:
 * - FontAwesome icon object: `{ icon: [w, h, ..., path] }`
 * - `{ width, height, path }` (`path` as string or string[])
 * - `{ viewBox, paths }` or `{ viewBox, path }`
 * - `{ viewBox, body }` (sanitized SVG geometry markup)
 * @param {Object} def
 * @returns {{ viewBox: string, paths: string[] | null, body: string | null } | null}
 */
export function normalizeIconDef(def) {
    if (!def || typeof def !== 'object') {
        return null;
    }

    // FontAwesome icon object: { icon: [width, height, ligatures, unicode, svgPathData] }
    if (Array.isArray(def.icon) && def.icon.length >= 5) {
        const width = Number(def.icon[0]);
        const height = Number(def.icon[1]);
        const paths = normalizePaths(def.icon[4]);
        if (width > 0 && height > 0 && paths) {
            return Object.freeze({
                viewBox: `0 0 ${width} ${height}`,
                paths: Object.freeze(paths),
                body: null,
            });
        }
        return null;
    }

    // { width, height, path } or { width, height, paths }
    if (def.width !== undefined && def.height !== undefined) {
        const width = Number(def.width);
        const height = Number(def.height);
        const rawPath = def.path !== undefined ? def.path : def.paths;
        const paths = normalizePaths(rawPath);
        if (width > 0 && height > 0 && paths) {
            return Object.freeze({
                viewBox: `0 0 ${width} ${height}`,
                paths: Object.freeze(paths),
                body: null,
            });
        }
        return null;
    }

    // { viewBox, paths } / { viewBox, path } / { viewBox, body }
    if (typeof def.viewBox === 'string' && def.viewBox.trim()) {
        const viewBox = def.viewBox.trim();
        const rawPath = def.paths !== undefined ? def.paths : def.path;
        if (rawPath !== undefined) {
            const paths = normalizePaths(rawPath);
            if (paths) {
                return Object.freeze({
                    viewBox,
                    paths: Object.freeze(paths),
                    body: null,
                });
            }
            return null;
        }

        if (typeof def.body === 'string') {
            const body = sanitizeSvgBody(def.body);
            if (body) {
                return Object.freeze({
                    viewBox,
                    paths: null,
                    body,
                });
            }
        }
    }

    return null;
}

function getBuiltinIcon(name) {
    if (!Object.prototype.hasOwnProperty.call(BUILTIN_ICONS, name)) {
        return null;
    }
    if (!normalizedBuiltinCache[name]) {
        normalizedBuiltinCache[name] = normalizeIconDef(BUILTIN_ICONS[name]);
    }
    return normalizedBuiltinCache[name];
}

/**
 * Compare two normalized icon definitions for structural equality.
 * @param {Object|null} a
 * @param {Object|null} b
 * @returns {boolean}
 */
export function areIconDefsEqual(a, b) {
    if (!a || !b) {
        return false;
    }
    if (a.viewBox !== b.viewBox || a.body !== b.body) {
        return false;
    }
    if (a.paths === null && b.paths === null) {
        return true;
    }
    if (!Array.isArray(a.paths) || !Array.isArray(b.paths)) {
        return false;
    }
    if (a.paths.length !== b.paths.length) {
        return false;
    }
    for (let i = 0; i < a.paths.length; i++) {
        if (a.paths[i] !== b.paths[i]) {
            return false;
        }
    }
    return true;
}

/**
 * Look up a normalized icon definition by name.
 * Reads `runtimeIcons[name]` first so Vue 3 tracks reactive property access even when
 * an icon is registered after a `<KiwiIcon>` component mounts.
 * @param {string} name
 * @returns {{ viewBox: string, paths: string[] | null, body: string | null } | null}
 */
export function getIcon(name) {
    if (typeof name !== 'string' || !name) {
        return null;
    }

    const runtimeDef = runtimeIcons[name];
    if (runtimeDef) {
        return runtimeDef;
    }

    return getBuiltinIcon(name);
}

/**
 * Check whether an icon is registered (either at runtime or built-in).
 * @param {string} name
 * @returns {boolean}
 */
export function hasIcon(name) {
    return Boolean(getIcon(name));
}

/**
 * List all registered icon names (built-in + runtime), sorted alphabetically.
 * @returns {string[]}
 */
export function listIcons() {
    const names = new Set([
        ...Object.keys(BUILTIN_ICONS),
        ...Object.keys(runtimeIcons),
    ]);
    return Array.from(names).sort();
}

/**
 * Register a custom SVG icon at runtime.
 * Multi-plugin duplicate handling:
 * - Identical normalized definition: idempotent no-op, no warning.
 * - Conflicting definition (without `{ overwrite: true }`): warns and keeps existing definition.
 * @param {string} name
 * @param {Object} def
 * @param {Object} [opts={}]
 * @param {boolean} [opts.overwrite=false]
 * @returns {{ registered: boolean, duplicate: false | 'identical' | 'conflict' | 'overwritten', invalid?: boolean, name: string }}
 */
export function registerIcon(name, def, opts = {}) {
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const normalized = normalizeIconDef(def);

    if (!trimmedName || !normalized) {
        warnIcon(`Invalid icon registration for "${String(name)}".`);
        return {
            registered: false,
            duplicate: false,
            invalid: true,
            name: trimmedName,
        };
    }

    const existing = runtimeIcons[trimmedName] || getBuiltinIcon(trimmedName);
    if (existing) {
        if (areIconDefsEqual(existing, normalized)) {
            return {
                registered: false,
                duplicate: 'identical',
                name: trimmedName,
            };
        }

        if (!opts.overwrite) {
            warnIcon(
                `Icon "${trimmedName}" is already registered with a different definition. ` +
                `Use a plugin-namespaced name like "myplugin:${trimmedName}" or pass { overwrite: true } to replace it.`
            );
            return {
                registered: false,
                duplicate: 'conflict',
                name: trimmedName,
            };
        }
    }

    runtimeIcons[trimmedName] = normalized;
    return {
        registered: true,
        duplicate: existing ? 'overwritten' : false,
        name: trimmedName,
    };
}

/**
 * Batch-register a map of `{ [name]: def }` icons.
 * @param {Object<string, Object>} map
 * @param {Object} [opts={}]
 * @returns {Object<string, Object>}
 */
export function registerIcons(map, opts = {}) {
    const results = Object.create(null);
    if (!map || typeof map !== 'object') {
        return results;
    }

    Object.entries(map).forEach(([name, def]) => {
        results[name] = registerIcon(name, def, opts);
    });

    return results;
}

/**
 * Remove a runtime-registered icon (does not remove built-in icons).
 * @param {string} name
 * @returns {boolean}
 */
export function unregisterIcon(name) {
    if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(runtimeIcons, name)) {
        delete runtimeIcons[name];
        return true;
    }
    return false;
}

/**
 * Clear all runtime-registered icons (intended for tests).
 */
export function _resetRuntimeIcons() {
    Object.keys(runtimeIcons).forEach((key) => {
        delete runtimeIcons[key];
    });
}

/**
 * Identity helper & build-time scanner marker for dynamic icon names.
 * @param {string} name
 * @returns {string}
 */
export function kiwiIcon(name) {
    return name;
}

/**
 * Render an inline `<svg>` HTML string for a built-in or runtime-registered icon.
 * Returns an empty string if the icon is not found.
 * @param {string} name
 * @param {string} [extraClass='']
 * @returns {string}
 */
export function renderIconSvg(name, extraClass = '') {
    const iconDef = getIcon(name);
    if (!iconDef) {
        return '';
    }

    const extra = typeof extraClass === 'string' ? extraClass.trim() : '';
    const className = extra ? `kiwi-icon ${extra}` : 'kiwi-icon';

    let inner = '';
    if (iconDef.paths) {
        inner = iconDef.paths
            .map((d) => `<path d="${escapeHtml(d)}" fill="currentColor"></path>`)
            .join('');
    } else if (iconDef.body) {
        inner = `<g>${iconDef.body}</g>`;
    }

    return `<svg class="${escapeHtml(className)}" viewBox="${escapeHtml(iconDef.viewBox)}" aria-hidden="true" role="img" focusable="false">${inner}</svg>`;
}

export default {
    registerIcon,
    registerIcons,
    unregisterIcon,
    hasIcon,
    getIcon,
    listIcons,
    kiwiIcon,
    renderIconSvg,
    normalizeIconDef,
    areIconDefsEqual,
    _resetRuntimeIcons,
};
