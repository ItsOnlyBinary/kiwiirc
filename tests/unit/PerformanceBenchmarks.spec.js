import {
    isProxy,
    isReactive,
    isShallow,
    markRaw,
    nextTick,
    reactive
} from 'vue';
import { mount } from '@vue/test-utils';
import VueVirtualScroller from 'vue-virtual-scroller';
import state from '@/libs/state';
import Message from '@/libs/Message';
import StatePersistence from '@/libs/StatePersistence';
import ThemeManager from '@/libs/ThemeManager';
import { listenerMixin, timerMixin } from '@/libs/GlobalMixins';
import {
    rawElementDirective,
    focusDirective,
    resizeObserverDirective
} from '@/libs/Directives';
import InputPrompt from '@/components/utils/InputPrompt.vue';
import MessageList from '@/components/MessageList.vue';
import MessageListMessageModern from '@/components/MessageListMessageModern.vue';
import Nicklist from '@/components/Nicklist.vue';
import SidebarState from '@/components/SidebarState';

function createGlobalConfig(appState, extra = {}) {
    const i18nState = extra.i18n || reactive({ i18nLoadedAt: 1 });
    const translate = extra.$t || ((key) => key);

    return {
        plugins: [
            ...(extra.plugins || []),
        ],
        mixins: [listenerMixin, timerMixin],
        directives: {
            rawElement: rawElementDirective,
            focus: focusDirective,
            resizeobserver: resizeObserverDirective,
            resizeObserver: resizeObserverDirective,
        },
        components: {
            InputPrompt,
            ...(extra.components || {}),
        },
        mocks: {
            $state: appState,
            $i18n: i18nState,
            $t: translate,
            ...(extra.mocks || {}),
        },
        stubs: {
            ...(extra.stubs || {}),
        },
    };
}

describe('Task 6.2 Vue 3 reactivity and DOM performance stress benchmarks', () => {
    const origVersion = global.__VERSION__;
    const origCommitHash = global.__COMMITHASH__;
    let appState;
    let mountedWrappers;
    let sidebarStates;
    let persistences;
    let warnSpy;
    let errorSpy;
    let themeMgrSpy;
    let origResizeObserver;
    let origScrollTo;

    beforeAll(() => {
        global.__VERSION__ = '1.7.1';
        global.__COMMITHASH__ = 'test-commit';
    });

    afterAll(() => {
        global.__VERSION__ = origVersion;
        global.__COMMITHASH__ = origCommitHash;
    });

    function trackMount(component, options = {}) {
        const wrapper = mount(component, options);
        mountedWrappers.push(wrapper);
        return wrapper;
    }

    function createConnectedNetwork(name = 'StressNet', nick = 'me') {
        const network = appState.addNetwork(name, nick, { server: 'irc.example.com' });
        network.nick = nick;
        network.state = 'connected';
        network.ircClient.network.cap.enabled.push('away-notify');
        network.ircClient.network.options.PREFIX = [
            { symbol: '@', mode: 'o' },
            { symbol: '+', mode: 'v' },
        ];
        return network;
    }

    beforeEach(() => {
        vi.useFakeTimers();

        appState = state.recreate();
        appState.setting('showAwayStatusIndicators', true);
        mountedWrappers = [];
        sidebarStates = [];
        persistences = [];

        origResizeObserver = global.ResizeObserver;
        global.ResizeObserver = class MockResizeObserver {
            observe() {}
            unobserve() {}
            disconnect() {}
        };

        origScrollTo = Element.prototype.scrollTo;
        Element.prototype.scrollTo = vi.fn();

        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const mockThemeMgr = {
            currentTheme: vi.fn(() => ({ name: 'Default', url: 'static/themes/default' })),
            setTheme: vi.fn(),
            setCustomThemeUrl: vi.fn(),
            reload: vi.fn(),
            themeVar: vi.fn((key) => (key === 'nickcolour-lightness' ? '40' : '0')),
        };
        themeMgrSpy = vi.spyOn(ThemeManager, 'instance').mockReturnValue(mockThemeMgr);
    });

    afterEach(async() => {
        mountedWrappers.forEach((wrapper) => {
            wrapper.unmount();
        });
        await nextTick();

        sidebarStates.forEach((sidebarState) => {
            sidebarState.destroy();
        });
        persistences.forEach((persistence) => {
            persistence.stopWatchingState();
        });

        appState._dispose();
        vi.clearAllTimers();
        vi.useRealTimers();

        if (origResizeObserver === undefined) {
            delete global.ResizeObserver;
        } else {
            global.ResizeObserver = origResizeObserver;
        }
        Element.prototype.scrollTo = origScrollTo;
        themeMgrSpy.mockRestore();

        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        const consoleErrors = errorSpy.mock.calls.slice();
        warnSpy.mockRestore();
        errorSpy.mockRestore();

        expect(vueWarns).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });

    it('1. Large MessageList (1,000 messages) + 200 trim-and-append cycles reuses DOM, isolates v-memo hover updates, and keeps messages non-reactive', async() => {
        const network = createConnectedNetwork();
        const buffer = appState.addBuffer(network.id, '#stress-1k');
        buffer.joined = true;
        buffer.isMessageTrimming = true;
        buffer.setting('scrollback_size', 1000);
        buffer.setting('messageLayout', 'modern');
        buffer.setting('show_timestamps', true);

        const otherNicks = ['bob', 'carol', 'dave', 'eve'];
        appState.addMultipleUsersToBuffer(buffer, [
            { user: { nick: 'alice', realname: 'Alice', away: '' }, modes: ['o'] },
            { user: { nick: 'bob', realname: 'Bob', away: '' }, modes: [] },
            { user: { nick: 'carol', realname: 'Carol', away: '' }, modes: [] },
            { user: { nick: 'dave', realname: 'Dave', away: '' }, modes: [] },
            { user: { nick: 'eve', realname: 'Eve', away: '' }, modes: [] },
        ]);

        const usersByNick = {
            alice: appState.getUser(network.id, 'alice'),
            bob: appState.getUser(network.id, 'bob'),
            carol: appState.getUser(network.id, 'carol'),
            dave: appState.getUser(network.id, 'dave'),
            eve: appState.getUser(network.id, 'eve'),
        };

        const nickForIndex = (idx) => (idx % 10 === 0 ? 'alice' : otherNicks[idx % otherNicks.length]);
        const baseTime = new Date(2026, 5, 10, 12, 0, 0).getTime();

        const createMsg = (idx) => {
            const nick = nickForIndex(idx);
            return new Message({
                tags: { msgid: `perf-msg-${idx}` },
                time: baseTime + (idx * 1000),
                nick,
                message: `Stress message #${idx} from ${nick}`,
                type: 'privmsg',
            }, usersByNick[nick]);
        };

        for (let i = 0; i < 1000; i++) {
            buffer.addMessage(createMsg(i));
        }

        expect(buffer.getMessages()).toHaveLength(1000);

        // Spy on MessageListMessageModern lifecycle hooks to verify 0 retained re-mounts & v-memo hover isolation
        const origMounted = MessageListMessageModern.mounted;
        const origUpdated = MessageListMessageModern.updated;
        let modernMountCount = 0;
        let updatedNicks = [];
        let updatedIds = [];

        MessageListMessageModern.mounted = function mountedSpy() {
            modernMountCount++;
            if (typeof origMounted === 'function') {
                origMounted.call(this);
            }
        };
        MessageListMessageModern.updated = function updatedSpy() {
            updatedNicks.push(this.message.nick);
            updatedIds.push(this.message.id);
            if (typeof origUpdated === 'function') {
                origUpdated.call(this);
            }
        };

        try {
            const wrapper = trackMount(MessageList, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });
            await nextTick();

            const initialItems = Array.from(wrapper.element.querySelectorAll('.kiwi-messagelist-item'));
            expect(initialItems).toHaveLength(1000);
            expect(modernMountCount).toBe(1000);

            const itemsContainer = initialItems[0].parentElement;
            // Track the 800 items (indices 200..999) that must survive all 200 trim-and-append cycles
            const longLivedBefore = initialItems.slice(200);
            modernMountCount = 0;

            let prevItems = initialItems;
            for (let cycle = 0; cycle < 200; cycle++) {
                const retainedBefore = prevItems.slice(1);
                buffer.addMessage(createMsg(1000 + cycle));
                await nextTick();

                const nextItems = Array.from(itemsContainer.children);
                expect(nextItems).toHaveLength(1000);

                for (let j = 0; j < 999; j++) {
                    if (nextItems[j] !== retainedBefore[j]) {
                        throw new Error(`DOM node re-mounted at cycle ${cycle}, index ${j}`);
                    }
                }
                expect(nextItems[999].classList.contains('kiwi-messagelist-item')).toBe(true);
                prevItems = nextItems;
            }

            expect(wrapper.element.querySelectorAll('.kiwi-messagelist-item')).toHaveLength(1000);

            // Exactly 200 new MessageListMessageModern mounts (1 per cycle), 0 re-mounts of retained rows
            expect(modernMountCount).toBe(200);
            for (let j = 0; j < 800; j++) {
                expect(prevItems[j]).toBe(longLivedBefore[j]);
            }
            expect(prevItems[999].textContent).toContain('Stress message #1199');

            // Verify v-memo isolates hover_nick updates strictly to Alice's messages (100 of 1,000)
            const expectedAliceCount = buffer.getMessages().filter((m) => m.nick === 'alice').length;
            expect(expectedAliceCount).toBe(100);

            updatedNicks = [];
            updatedIds = [];
            wrapper.vm.hover_nick = 'alice';
            await nextTick();

            expect(updatedIds).toHaveLength(expectedAliceCount);
            expect(updatedNicks.every((nick) => nick === 'alice')).toBe(true);
            expect(wrapper.element.querySelectorAll('.kiwi-messagelist-message--hover')).toHaveLength(
                expectedAliceCount
            );

            // Clearing hover_nick must also only re-render Alice's 100 messages
            updatedNicks = [];
            updatedIds = [];
            wrapper.vm.hover_nick = '';
            await nextTick();

            expect(updatedIds).toHaveLength(expectedAliceCount);
            expect(updatedNicks.every((nick) => nick === 'alice')).toBe(true);
            expect(wrapper.element.querySelectorAll('.kiwi-messagelist-message--hover')).toHaveLength(0);

            // Non-reactivity invariants for buffer.messagesObj and all 1,000 Message instances
            expect(isReactive(buffer.messagesObj)).toBe(false);
            expect(isProxy(buffer.messagesObj)).toBe(false);
            expect(isReactive(buffer.messagesObj.messages)).toBe(false);

            const finalMessages = buffer.getMessages();
            expect(finalMessages).toHaveLength(1000);
            for (let i = 0; i < finalMessages.length; i++) {
                expect(isReactive(finalMessages[i])).toBe(false);
                expect(isProxy(finalMessages[i])).toBe(false);
            }
        } finally {
            if (origMounted === undefined) {
                delete MessageListMessageModern.mounted;
            } else {
                MessageListMessageModern.mounted = origMounted;
            }
            if (origUpdated === undefined) {
                delete MessageListMessageModern.updated;
            } else {
                MessageListMessageModern.updated = origUpdated;
            }
        }
    }, 180000);

    it('2. Large Channel Nicklist (2,000 users) keeps buffer.users shallowReactive, whois/whoFlags raw, and sorts ops first', async() => {
        const network = createConnectedNetwork();
        appState.setting('nicklistGroupAway', true);

        const buffer = appState.addBuffer(network.id, '#mega-2k');
        buffer.joined = true;

        const users2000 = [];
        // 20 ops (inserted in reverse order to ensure sorting is real; 15 online + 5 away)
        for (let i = 19; i >= 0; i--) {
            const padded = String(i).padStart(2, '0');
            users2000.push({
                user: { nick: `op_${padded}`, away: i >= 15 ? 'Away' : '' },
                modes: ['o'],
            });
        }
        // 30 voices (20 online + 10 away)
        for (let i = 29; i >= 0; i--) {
            const padded = String(i).padStart(2, '0');
            users2000.push({
                user: { nick: `voice_${padded}`, away: i >= 20 ? 'Away' : '' },
                modes: ['v'],
            });
        }
        // 1,950 regular users (mixed online and away)
        for (let i = 1949; i >= 0; i--) {
            const padded = String(i).padStart(4, '0');
            users2000.push({
                user: { nick: `user_${padded}`, away: i % 5 === 0 ? 'AFK' : '' },
                modes: [],
            });
        }
        expect(users2000).toHaveLength(2000);

        appState.addMultipleUsersToBuffer(buffer, users2000);

        expect(Object.keys(buffer.users)).toHaveLength(2000);
        expect(isReactive(buffer.users)).toBe(true);
        expect(isShallow(buffer.users)).toBe(true);
        expect(isReactive(network.users)).toBe(true);
        expect(isShallow(network.users)).toBe(true);

        const allUsers = Object.values(buffer.users);
        expect(allUsers).toHaveLength(2000);
        for (let i = 0; i < allUsers.length; i++) {
            const u = allUsers[i];
            expect(isReactive(u)).toBe(true);
            expect(isShallow(u.buffers)).toBe(true);
            expect(isReactive(u.whois)).toBe(false);
            expect(isProxy(u.whois)).toBe(false);
            expect(isReactive(u.whoFlags)).toBe(false);
            expect(isProxy(u.whoFlags)).toBe(false);
        }

        const sidebarState = new SidebarState();
        sidebarStates.push(sidebarState);

        const wrapper = trackMount(Nicklist, {
            props: { network, buffer, sidebarState },
            global: createGlobalConfig(appState, {
                plugins: [VueVirtualScroller],
            }),
        });
        await nextTick();

        expect(wrapper.find('.vue-recycle-scroller').exists()).toBe(true);
        expect(wrapper.vm.allUsersCount).toBe(2000);

        const sortedUsers = wrapper.vm.sortedUsers;
        expect(sortedUsers).toHaveLength(2000);

        // First 20 entries must be the 20 ops (15 online alphabetical, then 5 away alphabetical)
        const expectedOps = [
            ...Array.from({ length: 15 }, (_, i) => `op_${String(i).padStart(2, '0')}`),
            ...Array.from({ length: 5 }, (_, i) => `op_${String(i + 15).padStart(2, '0')}`),
        ];
        expect(sortedUsers.slice(0, 20).map((u) => u.nick)).toEqual(expectedOps);

        // Next 30 entries must be the 30 voices (20 online, then 10 away)
        const expectedVoices = [
            ...Array.from({ length: 20 }, (_, i) => `voice_${String(i).padStart(2, '0')}`),
            ...Array.from({ length: 10 }, (_, i) => `voice_${String(i + 20).padStart(2, '0')}`),
        ];
        expect(sortedUsers.slice(20, 50).map((u) => u.nick)).toEqual(expectedVoices);

        // Regular users follow after voices, with online regular users ranked before away regular users
        expect(sortedUsers[50].nick).toBe('user_0001');
        expect(sortedUsers[50].away).toBe('');
        expect(sortedUsers[1999].nick).toBe('user_1945');
        expect(sortedUsers[1999].away).toBe('AFK');
    }, 30000);

    it('3. Massive /LIST (10,000 channels) registers 0 StatePersistence deep watchers, triggers 0 storage writes, and keeps channel items raw', async() => {
        const network = createConnectedNetwork();
        const mockStorage = {
            get: vi.fn().mockResolvedValue(null),
            set: vi.fn().mockResolvedValue(true),
            remove: vi.fn().mockResolvedValue(true),
            listKeys: vi.fn().mockResolvedValue([]),
        };

        const watchSpy = vi.spyOn(appState, '$watch');
        const persistence = new StatePersistence('kiwi-perf-list', appState, mockStorage, null);
        persistences.push(persistence);
        persistence.watchStateForChanges();

        // Event-driven StatePersistence must register 0 Vue watchers (no deep networks watcher)
        expect(watchSpy).not.toHaveBeenCalled();
        watchSpy.mockRestore();

        // Standalone deep watcher solely to verify markRaw prevents deep traversal of channel_list
        const standaloneDeepWatchSpy = vi.fn();
        const stopStandaloneWatch = appState.$watch('networks', standaloneDeepWatchSpy, { deep: true });

        try {
            // Part A: Direct markRaw assignment of 10,000 channels
            const channels10k = Array.from({ length: 10000 }, (_, i) => ({
                channel: `#list-${i}`,
                num_users: (i % 500) + 1,
                topic: `Topic for channel ${i}`,
            }));

            network.channel_list = markRaw(channels10k);
            await nextTick();

            expect(standaloneDeepWatchSpy.mock.calls.length).toBeLessThanOrEqual(1);
            expect(standaloneDeepWatchSpy).toHaveBeenCalledTimes(1);
            expect(network.channel_list).toHaveLength(10000);
            expect(isReactive(network.channel_list)).toBe(false);
            expect(isProxy(network.channel_list)).toBe(false);
            expect(isReactive(network.channel_list[0])).toBe(false);
            expect(isProxy(network.channel_list[0])).toBe(false);

            for (let i = 0; i < network.channel_list.length; i++) {
                if (isReactive(network.channel_list[i]) || isProxy(network.channel_list[i])) {
                    throw new Error(`Channel item at index ${i} became reactive/proxied`);
                }
            }

            // Deep mutation inside markRaw channel_list must NOT trigger deep watcher
            network.channel_list[0].topic = 'Mutated raw topic';
            await nextTick();
            expect(standaloneDeepWatchSpy).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(1000);
            expect(mockStorage.set).not.toHaveBeenCalled();

            // Part B: Real IrcClient chunked /LIST stream (10 chunks x 1,000 channels = 10,000 channels)
            const client = network.ircClient;
            client.parsed_middleware.handle(['channel list start', {}, client], () => {});
            await nextTick();
            await vi.advanceTimersByTimeAsync(1000);

            standaloneDeepWatchSpy.mockClear();
            mockStorage.set.mockClear();

            for (let chunkIdx = 0; chunkIdx < 10; chunkIdx++) {
                const chunk = Array.from({ length: 1000 }, (_, j) => {
                    const idx = (chunkIdx * 1000) + j;
                    return {
                        channel: `#stream-${idx}`,
                        num_users: (idx % 200) + 1,
                        topic: `Stream topic ${idx}`,
                    };
                });
                client.parsed_middleware.handle(['channel list', chunk, client], () => {});
                await nextTick();
            }

            // Chunk ingestion must NOT trigger deep watcher per chunk
            expect(standaloneDeepWatchSpy).toHaveBeenCalledTimes(0);

            client.parsed_middleware.handle(['channel list end', {}, client], () => {});
            await nextTick();

            expect(standaloneDeepWatchSpy.mock.calls.length).toBeLessThanOrEqual(1);
            expect(standaloneDeepWatchSpy).toHaveBeenCalledTimes(1);
            expect(network.channel_list_state).toBe('updated');
            expect(network.channel_list).toHaveLength(10000);
            expect(isReactive(network.channel_list)).toBe(false);
            expect(isProxy(network.channel_list)).toBe(false);
            expect(isReactive(network.channel_list[0])).toBe(false);
            expect(isProxy(network.channel_list[0])).toBe(false);
            expect(isReactive(network.channel_list[9999])).toBe(false);
            expect(isProxy(network.channel_list[9999])).toBe(false);

            await vi.advanceTimersByTimeAsync(1000);
            expect(mockStorage.set).not.toHaveBeenCalled();
        } finally {
            stopStandaloneWatch();
        }
    }, 30000);

    it('4. Many Open Channels (50 x 500 = 25,000 messages) bounds mounted MessageList DOM to active buffer and leaks zero state listeners on close', async() => {
        const network = createConnectedNetwork();
        appState.setting('buffers.scrollback_size', 500);
        appState.setting('buffers.messageLayout', 'modern');

        // Track every listener registered on appState via $on / $once / $off
        const activeListeners = new Map();
        const getListenerCount = () => {
            let total = 0;
            activeListeners.forEach((set) => {
                total += set.size;
            });
            return total;
        };

        const origOn = appState.$on;
        const origOnce = appState.$once;
        const origOff = appState.$off;

        const addTracked = (event, fn) => {
            const events = Array.isArray(event) ? event : [event];
            events.forEach((evt) => {
                if (!activeListeners.has(evt)) {
                    activeListeners.set(evt, new Set());
                }
                activeListeners.get(evt).add(fn);
            });
        };

        const removeTracked = (event, fn) => {
            if (typeof event === 'undefined') {
                activeListeners.clear();
                return;
            }
            const events = Array.isArray(event) ? event : [event];
            events.forEach((evt) => {
                const set = activeListeners.get(evt);
                if (!set) {
                    return;
                }
                if (fn) {
                    set.delete(fn);
                } else {
                    set.clear();
                }
            });
        };

        vi.spyOn(appState, '$on').mockImplementation((event, fn) => {
            addTracked(event, fn);
            return origOn.call(appState, event, fn);
        });
        vi.spyOn(appState, '$once').mockImplementation((event, fn) => {
            addTracked(event, fn);
            return origOnce.call(appState, event, fn);
        });
        vi.spyOn(appState, '$off').mockImplementation((event, fn) => {
            removeTracked(event, fn);
            return origOff.call(appState, event, fn);
        });

        const baselineListenerCount = getListenerCount();
        expect(baselineListenerCount).toBe(0);

        const alice = appState.addUser(network.id, { nick: 'alice', realname: 'Alice' });
        const bob = appState.addUser(network.id, { nick: 'bob', realname: 'Bob' });
        const baseTime = new Date(2026, 5, 10, 12, 0, 0).getTime();

        const buffers = [];
        let totalMessagesInState = 0;
        for (let ch = 0; ch < 50; ch++) {
            const buffer = appState.addBuffer(network.id, `#chan-${ch}`);
            buffer.joined = true;
            buffer.setting('scrollback_size', 500);
            buffer.setting('messageLayout', 'modern');

            for (let m = 0; m < 500; m++) {
                const isAlice = m % 2 === 0;
                const msg = new Message({
                    tags: { msgid: `ch${ch}-m${m}` },
                    time: baseTime + (m * 1000),
                    nick: isAlice ? 'alice' : 'bob',
                    message: `Channel ${ch} message ${m}`,
                    type: 'privmsg',
                }, isAlice ? alice : bob);
                buffer.messagesObj.messages.push(msg);
                buffer.messagesObj.messageIds[msg.id] = msg;
            }
            buffer.message_count = 500;
            totalMessagesInState += buffer.getMessages().length;
            buffers.push(buffer);
        }

        expect(buffers).toHaveLength(50);
        expect(totalMessagesInState).toBe(25000);
        // Each BufferState registers 3 state listeners: network.connecting, buffer.close, irc.motd
        expect(getListenerCount()).toBe(baselineListenerCount + (50 * 3));

        // Mount an active-buffer host rendering MessageList for ONLY the currently active channel (like Container.vue)
        const ActiveBufferHost = {
            name: 'ActiveBufferHost',
            components: { MessageList },
            computed: {
                activeBuffer() {
                    return this.$state.getActiveBuffer();
                },
            },
            template: '<div class="active-host"><message-list v-if="activeBuffer && !activeBuffer.isServer()" :buffer="activeBuffer" /></div>',
        };

        appState.setActiveBuffer(network.id, buffers[0].name);
        const wrapper = trackMount(ActiveBufferHost, {
            global: createGlobalConfig(appState),
        });
        await nextTick();

        // Switch active buffer across all 50 channels and verify mounted DOM stays strictly bounded to 500 rows
        for (let ch = 0; ch < 50; ch++) {
            appState.setActiveBuffer(network.id, buffers[ch].name);
            await nextTick();

            const domItems = wrapper.element.querySelectorAll('.kiwi-messagelist-item');
            expect(domItems).toHaveLength(500);
            expect(domItems[0].textContent).toContain(`Channel ${ch} message 0`);
            expect(domItems[499].textContent).toContain(`Channel ${ch} message 499`);
        }

        // Close all 50 channel buffers
        network.ircClient.part = vi.fn();
        for (let ch = 0; ch < 50; ch++) {
            appState.removeBuffer(buffers[ch]);
        }
        await nextTick();

        // Only the server buffer '*' remains; MessageList unmounted; DOM has 0 message rows
        expect(network.buffers).toHaveLength(1);
        expect(network.buffers[0].isServer()).toBe(true);
        expect(wrapper.element.querySelectorAll('.kiwi-messagelist-item')).toHaveLength(0);

        // All 50 BufferState listeners + MessageList listeners must be completely cleaned up
        expect(getListenerCount()).toBe(baselineListenerCount);
    }, 120000);
});
