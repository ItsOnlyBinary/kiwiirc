import {
    isReactive,
    isShallow,
    markRaw,
    nextTick,
    reactive,
    watch
} from 'vue';
import state from '@/libs/state';
import * as bufferTools from '@/libs/bufferTools';
import StatePersistence from '@/libs/StatePersistence';
import NetworkState from '@/libs/state/NetworkState';
import Message from '@/libs/Message';
import ThemeManager from '@/libs/ThemeManager';

describe('Core state reactivity and StatePersistence', () => {
    afterEach(() => {
        vi.useRealTimers();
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

        const cb = vi.fn();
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
        const singletonCb = vi.fn();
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

        const cb = vi.fn();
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
        const cb = vi.fn();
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
        const singleFn = vi.fn();
        const onceFn = vi.fn();
        const multiFn = vi.fn();
        const otherFn = vi.fn();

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
        const wrapper = vi.fn((...args) => origEmit.call(s, ...args));
        s.$emit = wrapper;
        s.$on('wrapped', singleFn);
        s.$emit('wrapped', 'payload');
        expect(wrapper).toHaveBeenCalledWith('wrapped', 'payload');
        expect(singleFn).toHaveBeenCalledTimes(2);
    });

    it('creates nested reactive objects and deletes properties reactively via setSetting', async() => {
        const s = state.create();
        const barCb = vi.fn();
        const deepCb = vi.fn();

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
        const compatCb = vi.fn();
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
        const pluginCb = vi.fn();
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
        vi.useFakeTimers();

        try {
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
                get: vi.fn(),
                set: vi.fn(),
            };

            const persistence = new StatePersistence('k', s, mockStorage, null);
            expect(s.persistence).toBe(persistence);
            expect(isReactive(s.persistence)).toBe(false);

            persistence.watchStateForChanges();

            // Confirm all 3 watchers are active before stopping
            s.user_settings.language = 'fr-fr';
            await nextTick();
            vi.advanceTimersByTime(1000);
            expect(mockStorage.set).toHaveBeenCalledTimes(1);

            s.networks[0].name = 'net-before-stop';
            await nextTick();
            vi.advanceTimersByTime(1000);
            expect(mockStorage.set).toHaveBeenCalledTimes(2);

            s.networks[0].buffers[0].last_read = 42;
            await nextTick();
            vi.advanceTimersByTime(1000);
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
            vi.advanceTimersByTime(2000);
            expect(mockStorage.set).not.toHaveBeenCalled();
        } finally {
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });
});

describe('State classes, Message, ThemeManager, and IrcClient reactivity', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('preserves canonical Proxy identity on NetworkState and BufferState', () => {
        const s = state.create();
        const network = s.addNetwork('TestNet', 'TestNick', {});

        expect(isReactive(network)).toBe(true);
        expect(network).toBe(s.getNetwork(network.id));
        expect(network).toBeInstanceOf(NetworkState);
        expect(network.appState).toBe(s);
        expect(isShallow(network.users)).toBe(true);
        expect(isShallow(network.buffers)).toBe(true);
        expect(isReactive(network.ircClient)).toBe(false);
        expect(isReactive(network.pendingPms)).toBe(false);

        const buffer = s.addBuffer(network.id, '#chan');
        expect(isReactive(buffer)).toBe(true);
        expect(buffer).toBe(s.getBufferByName(network.id, '#chan'));

        s.setActiveBuffer(network.id, '#chan');
        expect(buffer).toBe(s.getActiveBuffer());

        // Clear active buffer so markAsRead timeout is cleared cleanly
        s.setActiveBuffer();
        s._dispose();
    });

    it('cleanly unsubscribes BufferState listeners on state.removeBuffer (Proxy === Proxy)', () => {
        const s = state.create();
        const network = s.addNetwork('TestNet', 'TestNick', {});

        const trackedEvents = ['network.connecting', 'buffer.close', 'irc.motd'];
        const activeListeners = new Map(trackedEvents.map((evt) => [evt, new Set()]));

        const origOn = s.$on;
        const origOff = s.$off;
        vi.spyOn(s, '$on').mockImplementation((event, fn) => {
            const events = Array.isArray(event) ? event : [event];
            events.forEach((evt) => {
                if (activeListeners.has(evt)) {
                    activeListeners.get(evt).add(fn);
                }
            });
            return origOn.call(s, event, fn);
        });
        vi.spyOn(s, '$off').mockImplementation((event, fn) => {
            if (typeof event === 'string' && activeListeners.has(event)) {
                if (fn) {
                    activeListeners.get(event).delete(fn);
                } else {
                    activeListeners.get(event).clear();
                }
            }
            return origOff.call(s, event, fn);
        });

        trackedEvents.forEach((evt) => {
            expect(activeListeners.get(evt).size).toBe(0);
        });

        const buffer = s.addBuffer(network.id, '#close-me');
        trackedEvents.forEach((evt) => {
            expect(activeListeners.get(evt).size).toBe(1);
        });

        buffer.chathistory_request_count = 3;
        s.$emit('network.connecting', { network });
        expect(buffer.chathistory_request_count).toBe(0);

        s.removeBuffer(buffer);
        trackedEvents.forEach((evt) => {
            expect(activeListeners.get(evt).size).toBe(0);
        });

        // Emitting network.connecting after close must not affect closed buffer
        buffer.chathistory_request_count = 5;
        s.$emit('network.connecting', { network });
        expect(buffer.chathistory_request_count).toBe(5);

        s._dispose();
    });

    it('reactively increments buffer.message_count via createMessageBatch(self) and clearMessages()', async() => {
        vi.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#msgs');

            const cb = vi.fn();
            const stop = watch(() => buffer.message_count, cb);

            const msg = new Message({
                nick: 'alice',
                message: 'hello world',
                type: 'privmsg',
            });
            buffer.addMessage(msg);
            await nextTick();

            expect(buffer.message_count).toBe(1);
            expect(cb).toHaveBeenCalledTimes(1);
            expect(cb.mock.calls[0][0]).toBe(1);
            expect(cb.mock.calls[0][1]).toBe(0);

            buffer.clearMessages();
            await nextTick();

            expect(buffer.message_count).toBe(2);
            expect(cb).toHaveBeenCalledTimes(2);
            expect(cb.mock.calls[1][0]).toBe(2);

            stop();
            s._dispose();
        } finally {
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });

    it('keeps messagesObj, messages array, Message, user.whois, and user.whoFlags non-reactive', () => {
        const s = state.create();
        const network = s.addNetwork('TestNet', 'TestNick', {});
        const buffer = s.addBuffer(network.id, '#raw');
        const user = s.addUser(network.id, { nick: 'alice' });
        const msg = new Message({ nick: 'alice', message: 'hi' }, user);

        expect(isReactive(buffer.messagesObj)).toBe(false);
        expect(isReactive(buffer.messagesObj.messages)).toBe(false);
        expect(isReactive(buffer.messageDict)).toBe(false);
        expect(isReactive(buffer.addMessageBatch)).toBe(false);
        expect(isReactive(buffer.addUserBatch)).toBe(false);
        expect(isReactive(msg)).toBe(false);
        expect(isReactive(user)).toBe(true);
        expect(isShallow(user.buffers)).toBe(true);
        expect(isReactive(user.whois)).toBe(false);
        expect(isReactive(user.whoFlags)).toBe(false);

        s._dispose();
    });

    it('makes Message embed/html/blocks/template/bodyTemplate reactive without deep-proxying blocks or templates', async() => {
        const msg = new Message({ nick: 'alice', message: 'check this' });

        const embedCb = vi.fn();
        const htmlCb = vi.fn();
        const blocksCb = vi.fn();
        const templateCb = vi.fn();
        const bodyTemplateCb = vi.fn();

        const stopEmbed = watch(() => msg.embed.payload, embedCb);
        const stopHtml = watch(() => msg.html, htmlCb);
        const stopBlocks = watch(() => msg.blocks, blocksCb);
        const stopTemplate = watch(() => msg.template, templateCb);
        const stopBodyTemplate = watch(() => msg.bodyTemplate, bodyTemplateCb);

        msg.embed.payload = 'https://example.com';
        msg.html = '<b>hello</b>';
        const block = { type: 'text', content: 'hello' };
        msg.blocks = [block];
        const comp = { name: 'CustomMsg', render() {} };
        const bodyComp = { name: 'CustomBody', render() {} };
        msg.template = comp;
        msg.bodyTemplate = bodyComp;

        await nextTick();

        expect(embedCb).toHaveBeenCalledTimes(1);
        expect(embedCb.mock.calls[0][0]).toBe('https://example.com');
        expect(htmlCb).toHaveBeenCalledTimes(1);
        expect(htmlCb.mock.calls[0][0]).toBe('<b>hello</b>');
        expect(blocksCb).toHaveBeenCalledTimes(1);
        expect(isReactive(msg.blocks)).toBe(false);
        expect(isReactive(msg.blocks[0])).toBe(false);
        expect(templateCb).toHaveBeenCalledTimes(1);
        expect(msg.template).toBe(comp);
        expect(isReactive(msg.template)).toBe(false);
        expect(bodyTemplateCb).toHaveBeenCalledTimes(1);
        expect(msg.bodyTemplate).toBe(bodyComp);
        expect(isReactive(msg.bodyTemplate)).toBe(false);

        // Non-object values (string component name / null) must not throw in markRaw guard
        msg.template = 'registered-component';
        msg.bodyTemplate = null;
        await nextTick();
        expect(msg.template).toBe('registered-component');
        expect(msg.bodyTemplate).toBeNull();

        stopEmbed();
        stopHtml();
        stopBlocks();
        stopTemplate();
        stopBodyTemplate();
    });

    it('preserves markRaw identity when storing a Message inside a reactive container', () => {
        const msg = new Message({ nick: 'alice', message: 'raw identity' });
        const box = reactive({ open: null });
        box.open = msg;

        expect(box.open).toBe(msg);
        expect(isReactive(box.open)).toBe(false);
    });

    it('matches Proxy === Proxy for queued users in addUserBatch on changeUserNick and removeUser', () => {
        vi.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#batch');

            // Exceed numInsertsSec (2) across distinct ticks so subsequent users enter the batch queue
            s.addUserToBuffer(buffer, { nick: 'u1' });
            vi.advanceTimersByTime(1);
            s.addUserToBuffer(buffer, { nick: 'u2' });
            vi.advanceTimersByTime(1);
            s.addUserToBuffer(buffer, { nick: 'queued1' });
            s.addUserToBuffer(buffer, { nick: 'queued2' });

            const queued1 = s.getUser(network.id, 'queued1');
            const queued2 = s.getUser(network.id, 'queued2');

            expect(buffer.addUserBatch.queue().includes(queued1)).toBe(true);
            expect(buffer.addUserBatch.queue().includes(queued2)).toBe(true);

            // changeUserNick checks buffer.addUserBatch.queue().includes(user)
            s.changeUserNick(network.id, 'queued1', 'queued1_renamed');
            expect(buffer.addUserBatch.queue().includes(queued1)).toBe(true);
            expect('QUEUED1_RENAMED' in buffer.users).toBe(false);

            // removeUser pulls Proxy userObj from addUserBatch.queue() via _.pull
            buffer.removeUser('queued1_renamed');
            expect(buffer.addUserBatch.queue().includes(queued1)).toBe(false);
            expect(buffer.addUserBatch.queue()).toEqual([queued2]);

            // Flush remaining queued user and verify shallowReactive users dict
            vi.advanceTimersByTime(1000);
            expect(isShallow(buffer.users)).toBe(true);
            expect(buffer.users.QUEUED2).toBe(queued2);

            s._dispose();
        } finally {
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });

    it('keeps buffer.users shallow after addMultipleUsersToBuffer and clears msg html/hasRendered on clearNickColours', async() => {
        vi.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#users');

            s.addMultipleUsersToBuffer(buffer, [
                { user: { nick: 'bob' }, modes: ['o'] },
                { user: { nick: 'carol' }, modes: [] },
            ]);

            expect(isShallow(buffer.users)).toBe(true);
            expect(buffer.users.BOB).toBe(s.getUser(network.id, 'bob'));

            const msg = new Message({ nick: 'alice', message: 'hi bob', type: 'privmsg' });
            msg.hasUserLink = true;
            msg.hasRendered = true;
            msg.html = '<span class="user">bob</span>';
            buffer.addMessage(msg);

            const htmlCb = vi.fn();
            const stop = watch(() => msg.html, htmlCb);

            s.clearNickColours();
            await nextTick();

            expect(msg.hasRendered).toBe(false);
            expect(msg.html).toBe('');
            expect(htmlCb).toHaveBeenCalledTimes(1);
            expect(htmlCb.mock.calls[0][0]).toBe('');

            stop();
            s._dispose();
        } finally {
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });

    it('triggers shallow watch on network.channel_list reassignment while keeping list items raw', async() => {
        const s = state.create();
        const network1 = s.addNetwork('Net1', 'Nick1', {});
        const network2 = s.addNetwork('Net2', 'Nick2', {});

        const cb = vi.fn();
        const stop = watch(() => network1.channel_list, cb);

        const list = markRaw([{ channel: '#a', num_users: 10 }]);
        network1.channel_list = list;
        await nextTick();

        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb.mock.calls[0][0]).toBe(list);
        expect(isReactive(network1.channel_list)).toBe(false);
        expect(isReactive(network1.channel_list[0])).toBe(false);

        // Verify IrcClient per-network channelListCache closure & markRaw assignment
        const client1 = network1.ircClient;
        const client2 = network2.ircClient;
        client1.parsed_middleware.handle(['channel list start', {}, client1], () => {});
        client2.parsed_middleware.handle(['channel list start', {}, client2], () => {});
        client1.parsed_middleware.handle(['channel list', [
            { channel: '#one', num_users: 5 },
            { channel: '*', num_users: 1 },
        ], client1], () => {});
        client2.parsed_middleware.handle(['channel list', [
            { channel: '#two', num_users: 8 },
        ], client2], () => {});
        expect('channel_list_cache' in network1).toBe(false);
        expect('channel_list_cache' in network2).toBe(false);

        client1.parsed_middleware.handle(['channel list end', {}, client1], () => {});
        client2.parsed_middleware.handle(['channel list end', {}, client2], () => {});
        await nextTick();

        expect(cb).toHaveBeenCalledTimes(2);
        expect(network1.channel_list).toEqual([{ channel: '#one', num_users: 5 }]);
        expect(network2.channel_list).toEqual([{ channel: '#two', num_users: 8 }]);
        expect(isReactive(network1.channel_list)).toBe(false);
        expect(isReactive(network1.channel_list[0])).toBe(false);
        expect(isReactive(network2.channel_list)).toBe(false);

        stop();
        s._dispose();
    });

    it('reactively updates UserState.typingStatus without Vue.set/Vue.delete and parses Message.toBlocks with raw users', async() => {
        vi.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#chat');
            const user = s.addUser(network.id, { nick: 'alice', colour: '#ff0000' });
            s.addUserToBuffer(buffer, { nick: 'alice', colour: '#ff0000' });

            const typingCb = vi.fn();
            const stop = watch(() => user.typingStatus('#chat').status, typingCb);

            user.typingStatus('#chat', 'active');
            await nextTick();
            expect(typingCb).toHaveBeenCalledTimes(1);
            expect(typingCb.mock.calls[0][0]).toBe('active');

            user.typingStatus('#chat', 'done');
            await nextTick();
            expect(typingCb).toHaveBeenCalledTimes(2);
            expect(typingCb.mock.calls[1][0]).toBe('');
            expect('#CHAT' in user.typingState).toBe(false);

            const msg = new Message({ nick: 'bob', message: 'hello alice', type: 'privmsg' });
            const blocks = msg.toBlocks(buffer, false);
            expect(Array.isArray(blocks)).toBe(true);
            expect(isReactive(msg.blocks)).toBe(false);

            stop();
            s._dispose();
        } finally {
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });

    it('returns a reactive Proxy from ThemeManager and reactively updates activeTheme', async() => {
        const s = state.create();
        const tm = new ThemeManager(s);

        try {
            expect(isReactive(tm)).toBe(true);
            expect(tm).toBeInstanceOf(ThemeManager);
            expect(tm.activeTheme.name).toBe('Default');

            const cb = vi.fn();
            const stop = watch(() => tm.activeTheme, cb);

            tm.setTheme({ name: 'Dark', url: 'static/themes/dark' });
            expect(tm.loadingElement).toBeTruthy();
            tm.loadingElement.onload();
            await nextTick();

            expect(tm.activeTheme.name).toBe('Dark');
            expect(cb).toHaveBeenCalledTimes(1);
            expect(cb.mock.calls[0][0].name).toBe('Dark');

            stop();
        } finally {
            if (tm.currentElement && tm.currentElement.parentNode) {
                tm.currentElement.parentNode.removeChild(tm.currentElement);
            }
            if (tm.loadingElement && tm.loadingElement.parentNode) {
                tm.loadingElement.parentNode.removeChild(tm.loadingElement);
            }
            s._dispose();
        }
    });
});

describe('Plan 05 state performance overhaul, bugfixes, and parting guard', () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('compares, inserts, and merges sorted messages with instance_num tie-breaking', () => {
        const m1 = new Message({ time: 1000, nick: 'a', message: 'm1', tags: { msgid: 'id1' } });
        const m2 = new Message({ time: 1000, nick: 'a', message: 'm2', tags: { msgid: 'id2' } });
        const m3 = new Message({ time: 2000, nick: 'a', message: 'm3', tags: { msgid: 'id3' } });
        const m0 = new Message({ time: 500, nick: 'a', message: 'm0', tags: { msgid: 'id0' } });
        const mMid = new Message({ time: 1500, nick: 'a', message: 'mMid', tags: { msgid: 'idMid' } });

        expect(bufferTools.compareMessages(m1, m1)).toBe(0);
        expect(bufferTools.compareMessages(m1, m2)).toBe(-1);
        expect(bufferTools.compareMessages(m2, m1)).toBe(1);
        expect(bufferTools.compareMessages(m1, m3)).toBe(-1);
        expect(bufferTools.compareMessages(m3, m1)).toBe(1);

        const list = [];
        expect(bufferTools.insertSortedMessage(list, m1)).toBe(0);
        expect(bufferTools.insertSortedMessage(list, m3)).toBe(1);
        expect(bufferTools.insertSortedMessage(list, m2)).toBe(1);
        expect(bufferTools.insertSortedMessage(list, m0)).toBe(0);
        expect(bufferTools.insertSortedMessage(list, mMid)).toBe(3);
        expect(list.map((m) => m.message)).toEqual(['m0', 'm1', 'm2', 'mMid', 'm3']);

        // mergeSortedMessages: empty incoming is a no-op returning list
        expect(bufferTools.mergeSortedMessages(list, [])).toBe(list);
        expect(bufferTools.mergeSortedMessages(list, null)).toBe(list);

        // Tail-append fast path
        const m4 = new Message({ time: 3000, nick: 'a', message: 'm4', tags: { msgid: 'id4' } });
        const m5 = new Message({ time: 4000, nick: 'a', message: 'm5', tags: { msgid: 'id5' } });
        const mergedTail = bufferTools.mergeSortedMessages(list, [m5, m4]);
        expect(mergedTail).toBe(list);
        expect(list.map((m) => m.message)).toEqual(['m0', 'm1', 'm2', 'mMid', 'm3', 'm4', 'm5']);

        // Interleaved merge path (in-place mutation + return value)
        const mEarly = new Message({ time: 100, nick: 'a', message: 'mEarly', tags: { msgid: 'idE' } });
        const mBetween = new Message({ time: 2500, nick: 'a', message: 'mBetween', tags: { msgid: 'idB' } });
        const mergedInterleaved = bufferTools.mergeSortedMessages(list, [mBetween, mEarly]);
        expect(mergedInterleaved).toBe(list);
        expect(list.map((m) => m.message)).toEqual([
            'mEarly',
            'm0',
            'm1',
            'm2',
            'mMid',
            'm3',
            'mBetween',
            'm4',
            'm5',
        ]);
    });

    it('maintains sorted order and deduplicates within batch in BufferState.createMessageBatch', () => {
        vi.useFakeTimers();
        const s = state.create();
        const network = s.addNetwork('BatchNet', 'me', {});
        const buffer = s.addBuffer(network.id, '#batch-msgs');
        buffer.setting('scrollback_size', 100);

        // First 4 inserts on separate ticks use addSingleMessage
        for (let i = 0; i < 4; i++) {
            buffer.addMessage(new Message({
                time: 2000 + (i * 100),
                nick: 'alice',
                message: `single-${i}`,
                tags: { msgid: `s-${i}` },
            }));
            vi.advanceTimersByTime(1);
        }

        // Next messages enter batched addMultipleMessages queue (include out-of-order, existing dup, in-batch dup)
        const dupExisting = new Message({
            time: 2000,
            nick: 'alice',
            message: 'dup-existing',
            tags: { msgid: 's-0' },
        });
        const earlyMsg = new Message({
            time: 1000,
            nick: 'alice',
            message: 'early-batch',
            tags: { msgid: 'b-early' },
        });
        const lateMsg1 = new Message({
            time: 5000,
            nick: 'alice',
            message: 'late-batch-1',
            tags: { msgid: 'b-late' },
        });
        const lateMsgDup = new Message({
            time: 5000,
            nick: 'alice',
            message: 'late-batch-dup',
            tags: { msgid: 'b-late' },
        });

        buffer.addMessage(dupExisting);
        buffer.addMessage(lateMsg1);
        buffer.addMessage(lateMsgDup);
        buffer.addMessage(earlyMsg);

        expect(buffer.addMessageBatch.queue()).toHaveLength(4);
        const countBefore = buffer.message_count;

        vi.advanceTimersByTime(1000);

        expect(buffer.message_count).toBe(countBefore + 1);
        expect(buffer.getMessages().map((m) => m.message)).toEqual([
            'early-batch',
            'single-0',
            'single-1',
            'single-2',
            'single-3',
            'late-batch-1',
        ]);
        expect(buffer.getMessages()).toBe(buffer.messagesObj.messages);

        s._dispose();
    });

    it('uses zero-copy fast path in orderedMessages when sorted and falls back when unsorted', () => {
        const s = state.recreate();
        const network = s.addNetwork('OrderNet', 'me', {});
        network.nick = 'me';
        const buffer = s.addBuffer(network.id, '#ordered');
        buffer.setting('show_joinparts', true);
        buffer.setting('show_topics', true);
        buffer.setting('show_topic_in_header', false);

        const connMsg = new Message({ time: 100, nick: '', message: 'connected', type: 'connection' });
        const joinMsg = new Message({ time: 200, nick: 'me', message: 'joined', type: 'traffic', type_extra: 'join_self' });
        const topicMsg = new Message({ time: 300, nick: '', message: 'topic!', type: 'topic', type_extra: 'topic_join' });
        const chatMsg = new Message({ time: 400, nick: 'alice', message: 'hi', type: 'privmsg' });

        buffer.messagesObj.messages.push(connMsg, joinMsg, topicMsg, chatMsg);
        buffer.message_count = 4;

        const sliceSpy = vi.spyOn(Array.prototype, 'slice');
        const sortSpy = vi.spyOn(Array.prototype, 'sort');

        try {
            const rendered = bufferTools.orderedMessages(buffer);
            expect(sliceSpy).not.toHaveBeenCalled();
            expect(sortSpy).not.toHaveBeenCalled();
            // First connection message hidden; topic + self-join swapped so topic appears before join
            expect(rendered).toEqual([topicMsg, joinMsg, chatMsg]);

            // Direct plugin mutation making buffer unsorted must fall back to slice + sort
            const oldMsg = new Message({ time: 150, nick: 'bob', message: 'out-of-order', type: 'privmsg' });
            buffer.messagesObj.messages.push(oldMsg);

            const renderedUnsorted = bufferTools.orderedMessages(buffer);
            expect(sliceSpy).toHaveBeenCalledTimes(1);
            expect(sortSpy).toHaveBeenCalledTimes(1);
            expect(renderedUnsorted).toEqual([oldMsg, topicMsg, joinMsg, chatMsg]);
            // Original array not mutated unless inPlace: true
            expect(buffer.messagesObj.messages[buffer.messagesObj.messages.length - 1]).toBe(oldMsg);

            // noFilter + inPlace sorts bufferMessages directly
            const inPlace = bufferTools.orderedMessages(buffer, { inPlace: true, noFilter: true });
            expect(inPlace).toBe(buffer.messagesObj.messages);
            expect(inPlace[1]).toBe(oldMsg);
        } finally {
            sliceSpy.mockRestore();
            sortSpy.mockRestore();
            s._dispose();
        }
    });

    it('updates bufferByLowerName and messagesObj.buffer on BufferState.rename', () => {
        const s = state.create();
        const network = s.addNetwork('RenameNet', 'me', {});
        const buffer = s.addBuffer(network.id, '#oldchan');
        s.setActiveBuffer(network.id, '#oldchan');

        expect(network.bufferByLowerName.get('#oldchan')).toBe(buffer);
        buffer.rename('#NewChan');

        expect(buffer.name).toBe('#NewChan');
        expect(buffer.messagesObj.buffer).toBe('#NewChan');
        expect(network.bufferByLowerName.has('#oldchan')).toBe(false);
        expect(network.bufferByLowerName.get('#newchan')).toBe(buffer);
        expect(s.getBufferByName(network.id, '#NEWCHAN')).toBe(buffer);
        expect(s.getActiveBuffer()).toBe(buffer);
        expect(s.ui.active_buffer).toBe('#NewChan');

        // Case-only rename keeps bufferByLowerName entry pointing to buffer
        buffer.rename('#NEWCHAN');
        expect(network.bufferByLowerName.get('#newchan')).toBe(buffer);
        expect(s.getActiveBuffer()).toBe(buffer);

        s.setActiveBuffer();
        s._dispose();
    });

    it('keeps networkById and bufferByLowerName indexed across importState/resetState and fixes query removeUser(network.id)', () => {
        const s = state.create();
        const network = s.addNetwork('IdxNet', 'me', { server: 'irc.example.com' });
        const chan = s.addBuffer(network.id, '#general');
        const query = s.addBuffer(network.id, 'bob');

        expect(s.getNetwork(network.id)).toBe(network);
        expect(s.getBufferByName(network.id, '#GENERAL')).toBe(chan);
        expect(s.getBufferByName(network.id, '#does-not-exist')).toBeUndefined();
        expect(s.getOrAddBufferByName(network.id, '#general')).toBe(chan);

        // Query buffer user cleanup bugfix (network.d -> network.id)
        s.addUser(network.id, { nick: 'bob' });
        s.addUser(network.id, { nick: 'carol' });
        s.addUserToBuffer(chan, { nick: 'carol' });
        const carolQuery = s.addBuffer(network.id, 'carol');

        expect(s.getUser(network.id, 'bob')).toBeTruthy();
        s.removeBuffer(query);
        // bob had no remaining shared channels -> must be removed from network.users
        expect(s.getUser(network.id, 'bob')).toBeUndefined();

        // carol is still in #general -> must remain in network.users after closing query
        s.removeBuffer(carolQuery);
        expect(s.getUser(network.id, 'carol')).toBeTruthy();

        // exportState -> importState repopulates indexes
        const exported = s.exportState(true);
        s.resetState();
        expect(s.getNetwork(network.id)).toBeUndefined();

        s.importState(exported);
        const restoredNet = s.getNetwork(network.id);
        expect(restoredNet).toBeTruthy();
        expect(restoredNet.bufferByLowerName.get('#general')).toBe(s.getBufferByName(network.id, '#general'));

        // Fallback when plain network object is pushed directly into state.networks
        const plainNet = { id: 999, name: 'Plain', buffers: [{ name: '#plain' }] };
        s.networks.push(plainNet);
        expect(s.getNetwork(999)).toEqual(plainNet);
        expect(s.getBufferByName(999, '#PLAIN')).toEqual({ name: '#plain' });

        s._dispose();
    });

    it('guards parting channels against in-flight IRC events and clears on own PART, JOIN, KICK, addBuffer, join(), socket close, or timeout', () => {
        vi.useFakeTimers();
        const s = state.create();
        const network = s.addNetwork('PartNet', 'me', { server: 'irc.example.com' });
        network.nick = 'me';
        const client = network.ircClient;
        client.user.nick = 'me';
        client.part = vi.fn();
        client.join = vi.fn();

        const chan = s.addBuffer(network.id, '#busy');
        chan.joined = true;

        // removeBuffer marks channel as parting BEFORE sending PART
        let wasPartingWhenPartCalled = false;
        client.part.mockImplementation(() => {
            wasPartingWhenPartCalled = network.isBufferParting('#busy');
        });
        s.removeBuffer(chan);
        expect(wasPartingWhenPartCalled).toBe(true);
        expect(network.isBufferParting('#BUSY')).toBe(true);
        expect(s.getBufferByName(network.id, '#busy')).toBeUndefined();

        const serverMsgCountBefore = network.serverBuffer().getMessages().length;

        // In-flight channel events must all be ignored and never reopen #busy
        client.parsed_middleware.handle(['message', {
            type: 'privmsg',
            nick: 'alice',
            target: '#busy',
            message: 'in-flight msg',
            from_server: false,
        }, client], () => {});
        client.parsed_middleware.handle(['message', {
            type: 'notice',
            nick: 'alice',
            target: '#busy',
            message: 'in-flight notice',
            from_server: false,
        }, client], () => {});
        client.parsed_middleware.handle(['join', {
            nick: 'alice',
            channel: '#busy',
        }, client], () => {});
        client.parsed_middleware.handle(['part', {
            nick: 'alice',
            channel: '#busy',
        }, client], () => {});
        client.parsed_middleware.handle(['kick', {
            nick: 'op',
            kicked: 'alice',
            channel: '#busy',
            message: 'bye',
        }, client], () => {});
        client.parsed_middleware.handle(['mode', {
            nick: 'op',
            target: '#busy',
            modes: [{ mode: '+m' }],
        }, client], () => {});
        client.parsed_middleware.handle(['topic', {
            nick: 'op',
            channel: '#busy',
            topic: 'new topic',
        }, client], () => {});
        client.parsed_middleware.handle(['userlist', {
            channel: '#busy',
            users: [{ nick: 'alice', modes: [] }],
        }, client], () => {});

        expect(s.getBufferByName(network.id, '#busy')).toBeUndefined();
        expect(network.isBufferParting('#busy')).toBe(true);
        expect(network.serverBuffer().getMessages().length).toBe(serverMsgCountBefore);

        // Own PART echo clears parting state without reopening buffer
        client.parsed_middleware.handle(['part', {
            nick: 'me',
            channel: '#busy',
        }, client], () => {});
        expect(network.isBufferParting('#busy')).toBe(false);
        expect(s.getBufferByName(network.id, '#busy')).toBeUndefined();

        // Own JOIN clears parting state and reopens buffer
        network.markBufferParting('#rejoin');
        client.parsed_middleware.handle(['join', {
            nick: 'me',
            channel: '#rejoin',
        }, client], () => {});
        expect(network.isBufferParting('#rejoin')).toBe(false);
        expect(s.getBufferByName(network.id, '#rejoin')).toBeTruthy();

        // Own KICK clears parting state without reopening buffer
        network.markBufferParting('#kicked');
        client.parsed_middleware.handle(['kick', {
            nick: 'op',
            kicked: 'me',
            channel: '#kicked',
            message: 'out',
        }, client], () => {});
        expect(network.isBufferParting('#kicked')).toBe(false);
        expect(s.getBufferByName(network.id, '#kicked')).toBeUndefined();

        // Explicit addBuffer clears parting state
        network.markBufferParting('#explicit');
        const explicitBuf = s.addBuffer(network.id, '#explicit');
        expect(network.isBufferParting('#explicit')).toBe(false);

        // Explicit buffer.join() clears parting state before calling ircClient.join
        network.markBufferParting('#explicit');
        explicitBuf.join();
        expect(network.isBufferParting('#explicit')).toBe(false);
        expect(client.join).toHaveBeenCalledWith('#explicit', '');

        // Default 10s timeout auto-clears parting state
        network.markBufferParting('#timeout');
        expect(network.isBufferParting('#timeout')).toBe(true);
        vi.advanceTimersByTime(9999);
        expect(network.isBufferParting('#timeout')).toBe(true);
        vi.advanceTimersByTime(1);
        expect(network.isBufferParting('#timeout')).toBe(false);

        // socket close clears all parting buffers
        network.markBufferParting('#sock1');
        network.markBufferParting('#sock2');
        client.emit('socket close');
        expect(network.partingBuffers.size).toBe(0);

        s._dispose();
    });

    it('keeps UserState typingTimers non-reactive, supports reactive isBot, and keeps nickUpper/nickLower in sync', async() => {
        vi.useFakeTimers();
        const s = state.create();
        const network = s.addNetwork('UserNet', 'me', {});
        const user = s.addUser(network.id, { nick: 'Alice' });

        // typingTimers is raw/non-enumerable and typingState has no timeout property
        expect(isReactive(user.typingTimers)).toBe(false);
        expect(Object.keys(user)).not.toContain('typingTimers');
        const typing = user.typingStatus('#chat', 'active');
        expect(typing.status).toBe('active');
        expect('timeout' in typing).toBe(false);
        expect(user.typingTimers.has('#CHAT')).toBe(true);

        vi.advanceTimersByTime(6000);
        expect('#CHAT' in user.typingState).toBe(false);
        expect(user.typingTimers.has('#CHAT')).toBe(false);

        // nickUpper / nickLower + reactive enumerable nick
        expect(user.nick).toBe('Alice');
        expect(user.nickUpper).toBe('ALICE');
        expect(user.nickLower).toBe('alice');
        expect('nick' in user).toBe(true);
        expect(Object.keys(user)).toContain('nick');
        expect(Object.keys(user)).not.toContain('_nick');

        const nickCb = vi.fn();
        const stopNick = watch(() => user.nick, nickCb);

        s.changeUserNick(network.id, 'Alice', 'Bob_1');
        await nextTick();
        expect(user.nick).toBe('Bob_1');
        expect(user.nickUpper).toBe('BOB_1');
        expect(user.nickLower).toBe('bob_1');
        expect(nickCb).toHaveBeenCalledTimes(1);
        expect(nickCb.mock.calls[0][0]).toBe('Bob_1');

        // Direct assignment also updates nickUpper/nickLower reactively
        user.nick = 'CarolX';
        await nextTick();
        expect(user.nickUpper).toBe('CAROLX');
        expect(user.nickLower).toBe('carolx');
        expect(nickCb).toHaveBeenCalledTimes(2);
        expect(nickCb.mock.calls[1][0]).toBe('CarolX');
        stopNick();

        // Reactive isBot getter (whoFlags, whois, botTag)
        const botCb = vi.fn();
        const stopBot = watch(() => user.isBot, botCb);
        expect(user.isBot).toBe(false);

        user.whoFlags.bot = true;
        user.hasWhoFlags = true;
        await nextTick();
        expect(user.isBot).toBe(true);
        expect(botCb).toHaveBeenCalledTimes(1);
        expect(botCb.mock.calls[0][0]).toBe(true);

        user.whoFlags.bot = false;
        user.hasWhoFlags = false;
        await nextTick();
        expect(user.isBot).toBe(false);

        user.whois.bot = 'is a Bot';
        user.hasWhois = true;
        await nextTick();
        expect(user.isBot).toBe(true);

        user.whois.bot = '';
        user.hasWhois = false;
        await nextTick();
        expect(user.isBot).toBe(false);

        user.botTag = true;
        await nextTick();
        expect(user.isBot).toBe(true);
        stopBot();

        const taggedBot = s.addUser(network.id, { nick: 'HelperBot', isBot: true });
        expect(taggedBot.isBot).toBe(true);

        s._dispose();
    });
});
