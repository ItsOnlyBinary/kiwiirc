import { isReactive, nextTick } from 'vue';
import state from '@/libs/state';
import StatePersistence from '@/libs/StatePersistence';

describe('Core state reactivity and StatePersistence', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    it('watches dotted paths like user_settings.language, stops on unwatch, and stops on state.recreate()', async() => {
        const s = state.create();
        expect(s.$data).toBe(s);
        expect(Object.keys(s)).toEqual([
            'persistence',
            'settings',
            'user_settings',
            'connection',
            'ui',
            'networks',
        ]);

        const cb = jest.fn();
        const unwatch = s.$watch('user_settings.language', cb);

        s.setting('language', 'fr-fr');
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb.mock.calls[0][0]).toBe('fr-fr');
        expect(cb.mock.calls[0][1]).toBeUndefined();

        unwatch();
        s.setting('language', 'de-de');
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(1);

        // Verify singleton watchers stop on state.recreate()
        const singleton1 = state.recreate();
        const singletonCb = jest.fn();
        singleton1.$watch('user_settings.language', singletonCb);

        singleton1.setting('language', 'fr-fr');
        await nextTick();
        expect(singletonCb).toHaveBeenCalledTimes(1);

        const singleton2 = state.recreate();
        expect(singleton2).not.toBe(singleton1);
        expect(state()).toBe(singleton2);

        singleton1.setting('language', 'es-es');
        singleton2.setting('language', 'it-it');
        await nextTick();
        expect(singletonCb).toHaveBeenCalledTimes(1);
    });

    it('supports deep watching on state.networks', async() => {
        const s = state.create();
        s.networks.push({
            id: 1,
            name: 'net',
            buffers: [
                {
                    name: '#a',
                    settings: {},
                    joined: true,
                    enabled: true,
                    last_read: 0,
                },
            ],
        });

        const cb = jest.fn();
        s.$watch('networks', cb, { deep: true });

        s.networks[0].buffers[0].joined = false;
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(1);

        s.networks[0].buffers[0].settings.muted = true;
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(2);
    });

    it('supports function getter watchers like () => state.ui.favicon_counter', async() => {
        const s = state.create();
        const cb = jest.fn();
        const unwatch = s.$watch(() => s.ui.favicon_counter, cb);

        s.ui.favicon_counter++;
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb.mock.calls[0][0]).toBe(1);
        expect(cb.mock.calls[0][1]).toBe(0);

        unwatch();
        s.ui.favicon_counter++;
        await nextTick();
        expect(cb).toHaveBeenCalledTimes(1);
    });

    it('supports $on, $once, $off, and $emit with single events, event arrays, and 0/1-arg $off', () => {
        const s = state.create();
        const singleFn = jest.fn();
        const onceFn = jest.fn();
        const multiFn = jest.fn();
        const otherFn = jest.fn();

        expect(s.$on('single', singleFn)).toBe(s);
        expect(s.$once('only-once', onceFn)).toBe(s);
        expect(s.$on(['a', 'b'], multiFn)).toBe(s);
        expect(s.$on('a', otherFn)).toBe(s);

        expect(s.$emit('single', 'hello', 123)).toBe(s);
        expect(singleFn).toHaveBeenCalledTimes(1);
        expect(singleFn).toHaveBeenCalledWith('hello', 123);

        s.$emit('only-once', 'first');
        s.$emit('only-once', 'second');
        expect(onceFn).toHaveBeenCalledTimes(1);
        expect(onceFn).toHaveBeenCalledWith('first');

        s.$emit('a', 'from-a');
        s.$emit('b', 'from-b');
        expect(multiFn).toHaveBeenCalledTimes(2);
        expect(multiFn).toHaveBeenNthCalledWith(1, 'from-a');
        expect(multiFn).toHaveBeenNthCalledWith(2, 'from-b');
        expect(otherFn).toHaveBeenCalledTimes(1);

        // Single-arg $off removes all listeners for that event only
        expect(s.$off('a')).toBe(s);
        s.$emit('a', 'ignored');
        s.$emit('b', 'still-active');
        expect(otherFn).toHaveBeenCalledTimes(1);
        expect(multiFn).toHaveBeenCalledTimes(3);
        expect(multiFn).toHaveBeenNthCalledWith(3, 'still-active');

        // Zero-arg $off removes all listeners for all events
        expect(s.$off()).toBe(s);
        s.$emit('single', 'ignored');
        s.$emit('b', 'ignored');
        expect(singleFn).toHaveBeenCalledTimes(1);
        expect(multiFn).toHaveBeenCalledTimes(3);

        // $emit must remain writable & configurable for GlobalApi.setState wrapping
        const origEmit = s.$emit;
        const wrapper = jest.fn((...args) => origEmit.call(s, ...args));
        s.$emit = wrapper;
        s.$on('wrapped', singleFn);
        s.$emit('wrapped', 'payload');
        expect(wrapper).toHaveBeenCalledWith('wrapped', 'payload');
        expect(singleFn).toHaveBeenCalledTimes(2);
    });

    it('creates nested reactive objects and deletes properties reactively via setSetting', async() => {
        const s = state.create();
        const barCb = jest.fn();
        const deepCb = jest.fn();

        s.$watch('user_settings.foo.bar', barCb);
        s.$watch('user_settings.deep.nested.leaf', deepCb);

        s.setSetting('user_settings.foo.bar', 42);
        await nextTick();
        expect(s.user_settings.foo.bar).toBe(42);
        expect(isReactive(s.user_settings.foo)).toBe(true);
        expect(barCb).toHaveBeenCalledTimes(1);
        expect(barCb.mock.calls[0][0]).toBe(42);

        // Multi-level creation must keep intermediate objects reactive
        s.setSetting('user_settings.deep.nested.leaf', 'ok');
        await nextTick();
        expect(isReactive(s.user_settings.deep)).toBe(true);
        expect(isReactive(s.user_settings.deep.nested)).toBe(true);
        expect(deepCb).toHaveBeenCalledTimes(1);
        expect(deepCb.mock.calls[0][0]).toBe('ok');

        // Deleting with null must be reactive
        s.setSetting('user_settings.foo.bar', null);
        await nextTick();
        expect('bar' in s.user_settings.foo).toBe(false);
        expect(s.getSetting('user_settings.foo.bar')).toBeUndefined();
        expect(barCb).toHaveBeenCalledTimes(2);
        expect(barCb.mock.calls[1][0]).toBeUndefined();

        // Compat shims $set / $delete
        const compatCb = jest.fn();
        s.$watch('user_settings.compatKey', compatCb);
        expect(s.$set(s.user_settings, 'compatKey', 'val')).toBe('val');
        await nextTick();
        expect(compatCb).toHaveBeenCalledTimes(1);
        expect(compatCb.mock.calls[0][0]).toBe('val');

        s.$delete(s.user_settings, 'compatKey');
        await nextTick();
        expect('compatKey' in s.user_settings).toBe(false);
        expect(compatCb).toHaveBeenCalledTimes(2);
        expect(compatCb.mock.calls[1][0]).toBeUndefined();
    });

    it('returns reactive Proxy from $set for chained plugin mutations and validates array index in $delete', async() => {
        const s = state.create();
        const pluginCb = jest.fn();
        s.$watch('user_settings.pluginObj.enabled', pluginCb);

        const returned = s.$set(s.user_settings, 'pluginObj', {});
        expect(isReactive(returned)).toBe(true);
        expect(returned).toBe(s.user_settings.pluginObj);

        returned.enabled = true;
        await nextTick();
        expect(pluginCb).toHaveBeenCalledTimes(1);
        expect(pluginCb.mock.calls[0][0]).toBe(true);

        // $delete on arrays should only splice valid non-negative integer indices
        const list = s.$set(s.user_settings, 'items', ['a', 'b', 'c']);
        s.$delete(list, 'notAnIndex');
        s.$delete(list, -1);
        expect(list).toEqual(['a', 'b', 'c']);
        s.$delete(list, 1);
        expect(list).toEqual(['a', 'c']);
    });

    it('marks StatePersistence raw on state and stops all 3 watchers in stopWatchingState()', async() => {
        jest.useFakeTimers();

        const s = state.create();
        s.networks.push({
            id: 1,
            name: 'net',
            connection: {
                nick: 'tester',
                server: 'irc.example.com',
                port: 6667,
                tls: false,
                path: '',
                password: '',
                direct: false,
                encoding: 'utf8',
                bncnetid: '',
            },
            auto_commands: '',
            settings: {},
            username: '',
            gecos: '',
            password: '',
            hidden: false,
            is_bnc: false,
            buffers: [
                {
                    name: '#a',
                    key: '',
                    settings: {},
                    joined: true,
                    enabled: true,
                    last_read: 0,
                    latest_messages: [],
                },
            ],
        });

        const mockStorage = {
            get: jest.fn(),
            set: jest.fn(),
        };

        const persistence = new StatePersistence('k', s, mockStorage, null);
        expect(s.persistence).toBe(persistence);
        expect(isReactive(s.persistence)).toBe(false);

        persistence.watchStateForChanges();

        // Confirm all 3 watchers are active before stopping
        s.user_settings.language = 'fr-fr';
        await nextTick();
        jest.advanceTimersByTime(1000);
        expect(mockStorage.set).toHaveBeenCalledTimes(1);

        s.networks[0].name = 'net-before-stop';
        await nextTick();
        jest.advanceTimersByTime(1000);
        expect(mockStorage.set).toHaveBeenCalledTimes(2);

        s.networks[0].buffers[0].last_read = 42;
        await nextTick();
        jest.advanceTimersByTime(1000);
        expect(mockStorage.set).toHaveBeenCalledTimes(3);

        // Stop all 3 watchers
        persistence.stopWatchingState();
        mockStorage.set.mockClear();

        // 1. Mutate networks watcher target
        s.networks[0].name = 'renamed-net';
        // 2. Mutate user_settings watcher target
        s.user_settings.language = 'de-de';
        // 3. Mutate buffer summary watcher target
        s.networks[0].buffers[0].joined = false;
        s.networks[0].buffers[0].last_read = 9999;

        await nextTick();
        jest.advanceTimersByTime(2000);
        expect(mockStorage.set).not.toHaveBeenCalled();
    });
});
