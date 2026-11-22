'kiwi public';

import { toRaw } from 'vue';

const htmlEscapes = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
};

const reUnescapedHtml = /[&<>"']/g;
const reRegExpChar = /[\\^$.*+?()[\]{}|]/g;
const UNSAFE_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Create a debounced function that delays invoking `fn` until after `waitMs`
 * milliseconds have elapsed since the last invocation.
 * Supports `.cancel()` and `.flush()` methods.
 * @param {Function} fn
 * @param {number} [waitMs=0]
 * @returns {Function}
 */
export function debounce(fn, waitMs = 0) {
    let timerId = null;
    let lastThis;
    let lastArgs;
    let lastResult;

    function invoke() {
        const ctx = lastThis;
        const args = lastArgs;
        lastThis = undefined;
        lastArgs = undefined;
        timerId = null;
        lastResult = fn.apply(ctx, args);
        return lastResult;
    }

    function debounced(...args) {
        lastThis = this;
        lastArgs = args;

        if (timerId !== null) {
            clearTimeout(timerId);
        }
        timerId = setTimeout(invoke, waitMs);

        return lastResult;
    }

    debounced.cancel = function cancel() {
        if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
        }
        lastThis = undefined;
        lastArgs = undefined;
    };

    debounced.flush = function flush() {
        if (timerId === null) {
            return lastResult;
        }
        clearTimeout(timerId);
        return invoke();
    };

    return debounced;
}

/**
 * Create a throttled function that invokes `fn` at most once per `waitMs`
 * milliseconds (leading + trailing by default, matching `_.throttle`).
 * Supports `.cancel()` and `.flush()` methods and returns the latest result.
 * @param {Function} fn
 * @param {number} [waitMs=0]
 * @returns {Function}
 */
export function throttle(fn, waitMs = 0) {
    let timerId = null;
    let lastInvokeTime = null;
    let lastThis;
    let lastArgs;
    let lastResult;
    let hasPending = false;

    function invokeNow(ctx, args, now) {
        lastInvokeTime = now;
        lastThis = undefined;
        lastArgs = undefined;
        hasPending = false;
        lastResult = fn.apply(ctx, args);
        return lastResult;
    }

    function trailingInvoke() {
        timerId = null;
        if (hasPending) {
            invokeNow(lastThis, lastArgs, Date.now());
        }
    }

    function throttled(...args) {
        const now = Date.now();
        const remaining = lastInvokeTime === null ? 0 : waitMs - (now - lastInvokeTime);

        if (lastInvokeTime === null || remaining <= 0 || remaining > waitMs) {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
            }
            return invokeNow(this, args, now);
        }

        lastThis = this;
        lastArgs = args;
        hasPending = true;

        if (timerId === null) {
            timerId = setTimeout(trailingInvoke, remaining);
        }

        return lastResult;
    }

    throttled.cancel = function cancel() {
        if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
        }
        lastInvokeTime = null;
        lastThis = undefined;
        lastArgs = undefined;
        hasPending = false;
    };

    throttled.flush = function flush() {
        if (timerId === null || !hasPending) {
            return lastResult;
        }
        clearTimeout(timerId);
        timerId = null;
        return invokeNow(lastThis, lastArgs, Date.now());
    };

    return throttled;
}

/**
 * Escape HTML special characters (`&`, `<`, `>`, `"`, `'`), matching `lodash.escape`.
 * @param {*} str
 * @returns {string}
 */
export function escapeHtml(str) {
    if (str === null || str === undefined) {
        return '';
    }
    return String(str).replace(reUnescapedHtml, (chr) => htmlEscapes[chr]);
}

/**
 * Escape RegExp special characters, matching `lodash.escapeRegExp`.
 * @param {*} str
 * @returns {string}
 */
export function escapeRegExp(str) {
    if (str === null || str === undefined) {
        return '';
    }
    return String(str).replace(reRegExpChar, '\\$&');
}

function toPathArray(path) {
    if (Array.isArray(path)) {
        return path;
    }
    if (path === null || path === undefined) {
        return [];
    }
    return String(path).split('.');
}

/**
 * Safely resolve a dotted-string or array path on an object.
 * Returns `defaultValue` when the resolved value is `undefined`.
 * @param {*} obj
 * @param {string|Array<string|number>} path
 * @param {*} [defaultValue]
 * @returns {*}
 */
export function getByPath(obj, path, defaultValue) {
    if (obj === null || obj === undefined) {
        return defaultValue;
    }

    const segments = toPathArray(path);
    if (segments.length === 0) {
        return defaultValue;
    }

    let current = obj;
    for (let i = 0; i < segments.length; i++) {
        if (current === null || current === undefined) {
            return defaultValue;
        }
        current = current[segments[i]];
    }

    return current === undefined ? defaultValue : current;
}

/**
 * Set a value at a dotted-string or array path on an object, creating
 * intermediate plain objects as needed. Ignores prototype-pollution keys.
 * @param {*} obj
 * @param {string|Array<string|number>} path
 * @param {*} value
 * @returns {*}
 */
export function setByPath(obj, path, value) {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }

    const segments = toPathArray(path);
    if (segments.length === 0) {
        return obj;
    }

    for (let i = 0; i < segments.length; i++) {
        if (UNSAFE_PATH_KEYS.has(String(segments[i]))) {
            return obj;
        }
    }

    let current = obj;
    for (let i = 0; i < segments.length - 1; i++) {
        const key = segments[i];
        const next = Object.prototype.hasOwnProperty.call(current, key) ? current[key] : undefined;
        if (next === null || typeof next !== 'object') {
            current[key] = {};
        }
        current = current[key];
    }

    current[segments[segments.length - 1]] = value;
    return obj;
}

/**
 * Trim whitespace (when `chars === undefined`) or any leading/trailing
 * characters in `chars` from `str`.
 * @param {*} str
 * @param {string} [chars]
 * @returns {string}
 */
export function trimChars(str, chars) {
    if (str === null || str === undefined) {
        return '';
    }

    const s = String(str);
    if (chars === undefined) {
        return s.trim();
    }

    const charSet = String(chars);
    if (charSet === '') {
        return s;
    }

    let start = 0;
    let end = s.length;
    while (start < end && charSet.indexOf(s[start]) !== -1) {
        start++;
    }
    while (end > start && charSet.indexOf(s[end - 1]) !== -1) {
        end--;
    }

    return s.slice(start, end);
}

function cloneDeepInternal(val, seen) {
    if (val === null || typeof val !== 'object') {
        return val;
    }

    const raw = toRaw(val);

    if (seen.has(raw)) {
        return seen.get(raw);
    }

    if (raw instanceof Date) {
        return new Date(raw.getTime());
    }

    if (raw instanceof RegExp) {
        const clonedRegExp = new RegExp(raw.source, raw.flags);
        clonedRegExp.lastIndex = raw.lastIndex;
        return clonedRegExp;
    }

    if (Array.isArray(raw)) {
        const arrCopy = [];
        seen.set(raw, arrCopy);
        for (let i = 0; i < raw.length; i++) {
            arrCopy[i] = cloneDeepInternal(raw[i], seen);
        }
        return arrCopy;
    }

    if (raw instanceof Map) {
        const mapCopy = new Map();
        seen.set(raw, mapCopy);
        raw.forEach((v, k) => {
            mapCopy.set(cloneDeepInternal(k, seen), cloneDeepInternal(v, seen));
        });
        return mapCopy;
    }

    if (raw instanceof Set) {
        const setCopy = new Set();
        seen.set(raw, setCopy);
        raw.forEach((v) => {
            setCopy.add(cloneDeepInternal(v, seen));
        });
        return setCopy;
    }

    const objCopy = Object.getPrototypeOf(raw) === null ? Object.create(null) : {};
    seen.set(raw, objCopy);

    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (Object.prototype.hasOwnProperty.call(raw, key)) {
            objCopy[key] = cloneDeepInternal(raw[key], seen);
        }
    }

    return objCopy;
}

/**
 * Recursively deep-clone primitives, Date, RegExp, plain objects, and arrays.
 * Unwraps Vue reactive proxies via `toRaw` and preserves circular references.
 * @param {*} val
 * @returns {*}
 */
export function cloneDeep(val) {
    return cloneDeepInternal(val, new WeakMap());
}
