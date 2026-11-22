import { reactive, isReactive } from 'vue';
import {
    debounce,
    throttle,
    escapeHtml,
    escapeRegExp,
    getByPath,
    setByPath,
    trimChars,
    cloneDeep
} from '@/helpers/utils';
import FaviconBadge, { createFaviconBadge } from '@/libs/FaviconBadge';
import ConfigLoader from '@/libs/ConfigLoader';

describe('helpers/utils.js', () => {
    describe('debounce', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('delays execution and uses latest arguments and this context', () => {
            const calls = [];
            const fn = function debouncedTarget(arg) {
                calls.push({ self: this, arg });
                return `${this.prefix}:${arg}`;
            };
            const debounced = debounce(fn, 100);
            const ctx1 = { prefix: 'first' };
            const ctx2 = { prefix: 'second' };

            debounced.call(ctx1, 'a');
            vi.advanceTimersByTime(50);
            debounced.call(ctx2, 'b');
            vi.advanceTimersByTime(99);
            expect(calls).toHaveLength(0);

            vi.advanceTimersByTime(1);
            expect(calls).toHaveLength(1);
            expect(calls[0]).toEqual({ self: ctx2, arg: 'b' });
        });

        it('supports cancel() to prevent pending invocation', () => {
            const fn = vi.fn();
            const debounced = debounce(fn, 200);

            debounced('hello');
            vi.advanceTimersByTime(100);
            debounced.cancel();
            vi.advanceTimersByTime(300);

            expect(fn).not.toHaveBeenCalled();
        });

        it('supports flush() to invoke immediately and return result', () => {
            const fn = vi.fn((x) => x * 2);
            const debounced = debounce(fn, 200);

            debounced(21);
            expect(fn).not.toHaveBeenCalled();

            const result = debounced.flush();
            expect(result).toBe(42);
            expect(fn).toHaveBeenCalledTimes(1);
            expect(fn).toHaveBeenCalledWith(21);

            // Subsequent timer expiry should not re-invoke
            vi.advanceTimersByTime(300);
            expect(fn).toHaveBeenCalledTimes(1);

            // Flushing when nothing is pending returns lastResult without invoking
            expect(debounced.flush()).toBe(42);
            expect(fn).toHaveBeenCalledTimes(1);
        });
    });

    describe('throttle', () => {
        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('invokes leading immediately, returns latest result, and fires trailing once', () => {
            const fn = vi.fn((x) => `res:${x}`);
            const throttled = throttle(fn, 100);

            // Leading call fires immediately
            expect(throttled('a')).toBe('res:a');
            expect(fn).toHaveBeenCalledTimes(1);
            expect(fn).toHaveBeenLastCalledWith('a');

            // Calls within window return previous result and queue trailing
            vi.advanceTimersByTime(30);
            expect(throttled('b')).toBe('res:a');
            vi.advanceTimersByTime(30);
            expect(throttled('c')).toBe('res:a');
            expect(fn).toHaveBeenCalledTimes(1);

            // Remaining 40ms elapses -> trailing invokes with latest args
            vi.advanceTimersByTime(40);
            expect(fn).toHaveBeenCalledTimes(2);
            expect(fn).toHaveBeenLastCalledWith('c');

            // Next call within new cooldown window returns updated trailing result
            vi.advanceTimersByTime(10);
            expect(throttled('d')).toBe('res:c');
        });

        it('preserves this context on leading and trailing invocations', () => {
            const seen = [];
            const throttled = throttle(function target(val) {
                seen.push([this.id, val]);
                return `${this.id}-${val}`;
            }, 100);

            expect(throttled.call({ id: 1 }, 'first')).toBe('1-first');
            vi.advanceTimersByTime(20);
            throttled.call({ id: 2 }, 'second');
            vi.advanceTimersByTime(80);

            expect(seen).toEqual([
                [1, 'first'],
                [2, 'second'],
            ]);
        });

        it('supports cancel() and resets throttle window', () => {
            const fn = vi.fn((x) => x);
            const throttled = throttle(fn, 200);

            expect(throttled(1)).toBe(1);
            vi.advanceTimersByTime(50);
            throttled(2);
            throttled.cancel();
            vi.advanceTimersByTime(300);
            expect(fn).toHaveBeenCalledTimes(1);

            // After cancel, next call is treated as a fresh leading call
            expect(throttled(3)).toBe(3);
            expect(fn).toHaveBeenCalledTimes(2);
            expect(fn).toHaveBeenLastCalledWith(3);
        });

        it('supports flush() to invoke pending trailing call immediately', () => {
            const fn = vi.fn((x) => x * 10);
            const throttled = throttle(fn, 200);

            expect(throttled(1)).toBe(10);
            vi.advanceTimersByTime(50);
            throttled(5);

            expect(throttled.flush()).toBe(50);
            expect(fn).toHaveBeenCalledTimes(2);
            expect(fn).toHaveBeenLastCalledWith(5);

            vi.advanceTimersByTime(300);
            expect(fn).toHaveBeenCalledTimes(2);
        });
    });

    describe('escapeHtml', () => {
        it('escapes HTML and XSS characters matching lodash.escape', () => {
            expect(escapeHtml('<script>alert("xss" & \'test\')</script>'))
                .toBe('&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;test&#39;)&lt;/script&gt;');
            expect(escapeHtml('plain text 123')).toBe('plain text 123');
        });

        it('handles nullish and non-string values safely', () => {
            expect(escapeHtml(null)).toBe('');
            expect(escapeHtml(undefined)).toBe('');
            expect(escapeHtml(42)).toBe('42');
        });
    });

    describe('escapeRegExp', () => {
        it('escapes all RegExp special characters', () => {
            const special = '\\^$.*+?()[]{}|';
            const escaped = escapeRegExp(special);
            expect(escaped).toBe('\\\\\\^\\$\\.\\*\\+\\?\\(\\)\\[\\]\\{\\}\\|');
            expect(new RegExp(`^${escaped}$`).test(special)).toBe(true);
        });

        it('handles nullish values safely', () => {
            expect(escapeRegExp(null)).toBe('');
            expect(escapeRegExp(undefined)).toBe('');
        });
    });

    describe('getByPath', () => {
        it('resolves dotted string and array paths', () => {
            const obj = {
                a: {
                    b: {
                        c: 123,
                        zero: 0,
                        empty: '',
                        bool: false,
                        nil: null,
                    },
                },
                list: ['first', { name: 'second' }],
            };

            expect(getByPath(obj, 'a.b.c')).toBe(123);
            expect(getByPath(obj, ['a', 'b', 'c'])).toBe(123);
            expect(getByPath(obj, 'a.b.zero', 99)).toBe(0);
            expect(getByPath(obj, 'a.b.empty', 'fallback')).toBe('');
            expect(getByPath(obj, 'a.b.bool', true)).toBe(false);
            expect(getByPath(obj, 'a.b.nil', 'fallback')).toBeNull();
            expect(getByPath(obj, ['list', 1, 'name'])).toBe('second');
            expect(getByPath(obj, 'list.1.name')).toBe('second');
        });

        it('returns defaultValue for missing paths or nullish roots', () => {
            expect(getByPath(null, 'a.b', 'def')).toBe('def');
            expect(getByPath(undefined, 'a.b', 'def')).toBe('def');
            expect(getByPath({ a: null }, 'a.b.c', 'def')).toBe('def');
            expect(getByPath({ a: {} }, 'a.missing', 'def')).toBe('def');
            expect(getByPath({ a: 1 }, [], 'def')).toBe('def');
            expect(getByPath({ a: 1 }, null, 'def')).toBe('def');
        });
    });

    describe('setByPath', () => {
        it('sets nested values via dotted string or array path and creates intermediates', () => {
            const target = {};
            const returned = setByPath(target, 'a.b.c', 42);
            expect(returned).toBe(target);
            expect(target).toEqual({ a: { b: { c: 42 } } });

            setByPath(target, ['a', 'd', 'e'], 'ok');
            expect(target.a.d.e).toBe('ok');

            // Overwrites non-object intermediate values with plain object
            setByPath(target, 'a.b.c.nested', true);
            expect(target.a.b.c).toEqual({ nested: true });
        });

        it('blocks prototype pollution keys (__proto__, constructor, prototype)', () => {
            const target = {};
            setByPath(target, '__proto__.polluted', 'yes');
            setByPath(target, 'constructor.prototype.polluted', 'yes');
            setByPath(target, 'safe.prototype.polluted', 'yes');
            setByPath(target, ['a', '__proto__', 'polluted'], 'yes');

            expect(({}).polluted).toBeUndefined();
            expect(target.safe).toBeUndefined();
            expect(target.a).toBeUndefined();
        });

        it('handles non-object targets safely', () => {
            expect(setByPath(null, 'a.b', 1)).toBeNull();
            expect(setByPath(undefined, 'a.b', 1)).toBeUndefined();
        });
    });

    describe('trimChars', () => {
        it('trims whitespace when chars is undefined', () => {
            expect(trimChars('  hello world \t\n ')).toBe('hello world');
        });

        it('returns original string when chars is empty string', () => {
            expect(trimChars('  hello  ', '')).toBe('  hello  ');
        });

        it('trims specified leading and trailing characters', () => {
            expect(trimChars('---hello---', '-')).toBe('hello');
            expect(trimChars('-_-abc-_-', '_-')).toBe('abc');
            expect(trimChars('[[value]]', '[]')).toBe('value');
            expect(trimChars('***', '*')).toBe('');
        });

        it('handles null and undefined safely', () => {
            expect(trimChars(null)).toBe('');
            expect(trimChars(undefined, '-')).toBe('');
        });
    });

    describe('cloneDeep', () => {
        it('deeply clones primitives, Date, RegExp, arrays, plain objects, and null-proto objects', () => {
            const date = new Date('2026-05-01T12:00:00.000Z');
            const regex = /foo\d+/gi;
            regex.lastIndex = 3;
            const nullProto = Object.create(null);
            nullProto.key = 'val';

            const original = {
                str: 'abc',
                num: 42,
                bool: true,
                nil: null,
                undef: undefined,
                date,
                regex,
                arr: [1, { nested: [2, 3] }],
                nullProto,
            };

            const cloned = cloneDeep(original);
            expect(cloned).toEqual(original);
            expect(cloned).not.toBe(original);
            expect(cloned.date).not.toBe(date);
            expect(cloned.date.getTime()).toBe(date.getTime());
            expect(cloned.regex).not.toBe(regex);
            expect(cloned.regex.source).toBe(regex.source);
            expect(cloned.regex.flags).toBe(regex.flags);
            expect(cloned.regex.lastIndex).toBe(3);
            expect(cloned.arr).not.toBe(original.arr);
            expect(cloned.arr[1]).not.toBe(original.arr[1]);
            expect(Object.getPrototypeOf(cloned.nullProto)).toBeNull();
            expect(cloned.nullProto.key).toBe('val');

            cloned.arr[1].nested.push(4);
            expect(original.arr[1].nested).toEqual([2, 3]);
        });

        it('clones Vue reactive() proxies without throwing and returns non-reactive copies', () => {
            const state = reactive({
                user: { nick: 'alice', modes: ['o', 'v'] },
                count: 1,
            });

            const copy = cloneDeep(state);
            expect(isReactive(copy)).toBe(false);
            expect(isReactive(copy.user)).toBe(false);
            expect(copy).toEqual({
                user: { nick: 'alice', modes: ['o', 'v'] },
                count: 1,
            });

            copy.user.nick = 'bob';
            copy.user.modes.push('h');
            expect(state.user.nick).toBe('alice');
            expect(state.user.modes).toEqual(['o', 'v']);
        });

        it('handles circular references safely', () => {
            const obj = { name: 'root', children: [] };
            obj.self = obj;
            obj.children.push(obj);

            const cloned = cloneDeep(obj);
            expect(cloned).not.toBe(obj);
            expect(cloned.name).toBe('root');
            expect(cloned.self).toBe(cloned);
            expect(cloned.children[0]).toBe(cloned);
        });
    });
});

describe('libs/FaviconBadge.js', () => {
    let iconLink;

    beforeEach(() => {
        document.head.innerHTML = '';
        iconLink = document.createElement('link');
        iconLink.setAttribute('rel', 'icon');
        iconLink.setAttribute('href', 'static/favicon.png');
        document.head.appendChild(iconLink);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        document.head.innerHTML = '';
    });

    it('safely no-ops in jsdom when canvas 2D context is null', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const badge = createFaviconBadge({ background: '#b32d2d', color: '#ffffff' });

        expect(() => badge.setCount(5)).not.toThrow();
        expect(iconLink.getAttribute('href')).toBe('static/favicon.png');
        expect(() => badge.reset()).not.toThrow();
    });

    it('safely no-ops when no favicon link element exists', () => {
        document.head.innerHTML = '';
        const badge = new FaviconBadge();

        expect(() => badge.setCount(3)).not.toThrow();
        expect(() => badge.reset()).not.toThrow();
    });

    it('draws badge onto mocked canvas, updates link href, formats >99 as 99+, and restores on reset()', () => {
        const mockCtx = {
            clearRect: vi.fn(),
            drawImage: vi.fn(),
            beginPath: vi.fn(),
            moveTo: vi.fn(),
            lineTo: vi.fn(),
            quadraticCurveTo: vi.fn(),
            closePath: vi.fn(),
            fill: vi.fn(),
            fillText: vi.fn(),
            fillStyle: '',
            font: '',
            textAlign: '',
            textBaseline: '',
        };

        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
            .mockReturnValue('data:image/png;base64,MOCKED_BADGE');

        const badge = createFaviconBadge({
            color: '#ffffff',
            background: '#b32d2d',
        });

        badge.setCount(7);
        expect(mockCtx.clearRect).toHaveBeenCalledWith(0, 0, 32, 32);
        expect(mockCtx.fill).toHaveBeenCalled();
        expect(mockCtx.fillText).toHaveBeenCalledWith('7', expect.any(Number), expect.any(Number));
        expect(iconLink.getAttribute('href')).toBe('data:image/png;base64,MOCKED_BADGE');

        // > 99 renders as '99+'
        badge.setCount(150);
        expect(mockCtx.fillText).toHaveBeenLastCalledWith('99+', expect.any(Number), expect.any(Number));

        // reset() restores original href
        badge.reset();
        expect(iconLink.getAttribute('href')).toBe('static/favicon.png');

        // setCount(0) also resets back to original href
        badge.setCount(3);
        expect(iconLink.getAttribute('href')).toBe('data:image/png;base64,MOCKED_BADGE');
        badge.setCount(0);
        expect(iconLink.getAttribute('href')).toBe('static/favicon.png');
    });
});

describe('libs/ConfigLoader.js', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
        vi.restoreAllMocks();
    });

    it('loads valid JSON5 config via fetch and applies value replacements', async() => {
        const json5Body = `{
            // JSON5 comment
            windowTitle: '{{appName}} Chat',
            port: '{{defaultPort}}',
            nested: {
                items: ['a', '{{appName}}'],
                empty: null,
            },
        }`;

        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            text: vi.fn().mockResolvedValue(json5Body),
        });

        const loader = new ConfigLoader();
        loader
            .addValueReplacement('appName', 'KiwiIRC')
            .addValueReplacement('defaultPort', 6697);

        const cfg = await loader.loadFromUrl('static/config.json');

        expect(global.fetch).toHaveBeenCalledWith('static/config.json');
        expect(cfg.windowTitle).toBe('KiwiIRC Chat');
        expect(cfg.port).toBe(6697);
        expect(cfg.nested).toEqual({
            items: ['a', 'KiwiIRC'],
            empty: null,
        });
    });

    it('rejects on non-2xx HTTP responses', async() => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 404,
            text: vi.fn().mockResolvedValue('Not Found'),
        });

        const loader = new ConfigLoader();
        await expect(loader.loadFromUrl('static/missing.json')).rejects.toThrow(/404/);
    });

    it('rejects with formatted JSON5 line/position error on parse failure', async() => {
        const invalidJson5 = '{\n    "a": 1,\n    "b": }\n';

        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            text: vi.fn().mockResolvedValue(invalidJson5),
        });

        const loader = new ConfigLoader();
        await expect(loader.loadFromUrl('static/bad.json'))
            .rejects.toMatch(/^Config file error: .*line \d+, position \d+/);
    });
});
