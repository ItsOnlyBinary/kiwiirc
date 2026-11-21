import {
    isReactive,
    isShallow,
    markRaw,
    nextTick,
    reactive,
    watch
} from 'vue';
import state from '@/libs/state';
import StatePersistence from '@/libs/StatePersistence';
import NetworkState from '@/libs/state/NetworkState';
import Message from '@/libs/Message';
import ThemeManager from '@/libs/ThemeManager';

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
        } finally {
            jest.clearAllTimers();
            jest.useRealTimers();
        }
    });
});

describe('State classes, Message, ThemeManager, and IrcClient reactivity', () => {
    afterEach(() => {
        jest.useRealTimers();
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
        jest.spyOn(s, '$on').mockImplementation((event, fn) => {
            const events = Array.isArray(event) ? event : [event];
            events.forEach((evt) => {
                if (activeListeners.has(evt)) {
                    activeListeners.get(evt).add(fn);
                }
            });
            return origOn.call(s, event, fn);
        });
        jest.spyOn(s, '$off').mockImplementation((event, fn) => {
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
        jest.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#msgs');

            const cb = jest.fn();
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
            jest.clearAllTimers();
            jest.useRealTimers();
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

        const embedCb = jest.fn();
        const htmlCb = jest.fn();
        const blocksCb = jest.fn();
        const templateCb = jest.fn();
        const bodyTemplateCb = jest.fn();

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
        jest.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#batch');

            // Exceed numInsertsSec (2) across distinct ticks so subsequent users enter the batch queue
            s.addUserToBuffer(buffer, { nick: 'u1' });
            jest.advanceTimersByTime(1);
            s.addUserToBuffer(buffer, { nick: 'u2' });
            jest.advanceTimersByTime(1);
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
            jest.advanceTimersByTime(1000);
            expect(isShallow(buffer.users)).toBe(true);
            expect(buffer.users.QUEUED2).toBe(queued2);

            s._dispose();
        } finally {
            jest.clearAllTimers();
            jest.useRealTimers();
        }
    });

    it('keeps buffer.users shallow after addMultipleUsersToBuffer and clears msg html/hasRendered on clearNickColours', async() => {
        jest.useFakeTimers();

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

            const htmlCb = jest.fn();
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
            jest.clearAllTimers();
            jest.useRealTimers();
        }
    });

    it('triggers shallow watch on network.channel_list reassignment while keeping list items raw', async() => {
        const s = state.create();
        const network1 = s.addNetwork('Net1', 'Nick1', {});
        const network2 = s.addNetwork('Net2', 'Nick2', {});

        const cb = jest.fn();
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
        jest.useFakeTimers();

        try {
            const s = state.create();
            const network = s.addNetwork('TestNet', 'TestNick', {});
            const buffer = s.addBuffer(network.id, '#chat');
            const user = s.addUser(network.id, { nick: 'alice', colour: '#ff0000' });
            s.addUserToBuffer(buffer, { nick: 'alice', colour: '#ff0000' });

            const typingCb = jest.fn();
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
            jest.clearAllTimers();
            jest.useRealTimers();
        }
    });

    it('returns a reactive Proxy from ThemeManager and reactively updates activeTheme', async() => {
        const s = state.create();
        const tm = new ThemeManager(s);

        try {
            expect(isReactive(tm)).toBe(true);
            expect(tm).toBeInstanceOf(ThemeManager);
            expect(tm.activeTheme.name).toBe('Default');

            const cb = jest.fn();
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
