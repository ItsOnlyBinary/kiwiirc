import { isProxy, markRaw, nextTick, reactive } from 'vue';
import { mount } from '@vue/test-utils';
import state from '@/libs/state';
import Message from '@/libs/Message';
import ThemeManager from '@/libs/ThemeManager';
import GlobalApi from '@/libs/GlobalApi';
import { listenerMixin, timerMixin } from '@/libs/GlobalMixins';
import {
    rawElementDirective,
    focusDirective,
    resizeObserverDirective
} from '@/libs/Directives';
import InputPrompt from '@/components/utils/InputPrompt.vue';
import MessageList from '@/components/MessageList.vue';
import MessageListMessageModern from '@/components/MessageListMessageModern.vue';
import MessageListMessageCompact from '@/components/MessageListMessageCompact.vue';
import MessageListMessageInline from '@/components/MessageListMessageInline.vue';

function createGlobalConfig(appState, extra = {}) {
    const i18nState = extra.i18n || reactive({ i18nLoadedAt: 1 });
    const translate = extra.$t || ((key) => key);

    return {
        mixins: [listenerMixin, timerMixin],
        directives: {
            rawElement: rawElementDirective,
            focus: focusDirective,
            resizeobserver: resizeObserverDirective,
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

function addMsgDirect(buffer, msgProps, user = null) {
    const normalized = msgProps.id
        ? { ...msgProps, tags: { ...(msgProps.tags || {}), msgid: msgProps.id } }
        : msgProps;
    const msg = new Message(normalized, user);
    buffer.messagesObj.messages.push(msg);
    buffer.messagesObj.messageIds[msg.id] = msg;
    const scrollbackSize = buffer.setting('scrollback_size');
    if (buffer.isMessageTrimming && buffer.messagesObj.messages.length > scrollbackSize) {
        const removed = buffer.messagesObj.messages.splice(
            0,
            buffer.messagesObj.messages.length - scrollbackSize
        );
        removed.forEach((m) => delete buffer.messagesObj.messageIds[m.id]);
    }
    buffer.message_count++;
    return msg;
}

describe('Task 5.2 MessageList & MessageListMessage{Modern,Compact,Inline} (Vue 3 + v-memo)', () => {
    const origVersion = global.__VERSION__;
    const origCommitHash = global.__COMMITHASH__;
    let appState;
    let mountedWrappers;
    let warnSpy;
    let themeMgrSpy;
    let mockThemeMgr;
    let origResizeObserver;
    let origScrollTo;
    let origDeprecationFlag;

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

    function createChannelFixture() {
        const network = appState.addNetwork('TestNet', 'me', { server: 'irc.example.com' });
        network.nick = 'me';
        network.state = 'connected';
        network.ircClient.network.cap.enabled.push('away-notify');
        network.ircClient.network.options.PREFIX = [
            { symbol: '@', mode: 'o' },
            { symbol: '+', mode: 'v' },
        ];
        const buffer = appState.addBuffer(network.id, '#general');
        buffer.joined = true;
        buffer.setting('show_timestamps', true);
        buffer.setting('colour_nicknames_in_messages', true);
        buffer.setting('inline_link_auto_previews', true);

        appState.addMultipleUsersToBuffer(buffer, [
            { user: { nick: 'alice', realname: 'Alice Wonder', away: '' }, modes: ['o'] },
            { user: { nick: 'bob', realname: 'Bob Builder', away: '' }, modes: [] },
            { user: { nick: 'me', realname: 'Self User', away: '' }, modes: [] },
        ]);

        return {
            network,
            buffer,
            alice: appState.getUser(network.id, 'alice'),
            bob: appState.getUser(network.id, 'bob'),
            me: appState.getUser(network.id, 'me'),
        };
    }

    beforeEach(() => {
        appState = state.recreate();
        appState.setting('showAwayStatusIndicators', true);
        mountedWrappers = [];
        origDeprecationFlag = window.kiwi_deprecations_messageTemplate;
        delete window.kiwi_deprecations_messageTemplate;

        origResizeObserver = global.ResizeObserver;
        global.ResizeObserver = class MockResizeObserver {
            observe() {}
            unobserve() {}
            disconnect() {}
        };

        origScrollTo = Element.prototype.scrollTo;
        Element.prototype.scrollTo = jest.fn();

        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

        let lightness = '40';
        mockThemeMgr = {
            currentTheme: jest.fn(() => ({ name: 'Default', url: 'static/themes/default' })),
            setTheme: jest.fn(),
            setCustomThemeUrl: jest.fn(),
            reload: jest.fn(),
            themeVar: jest.fn((key) => {
                if (key === 'nickcolour-lightness') {
                    return lightness;
                }
                return '0';
            }),
            setLightness(val) {
                lightness = val;
            },
        };
        themeMgrSpy = jest.spyOn(ThemeManager, 'instance').mockReturnValue(mockThemeMgr);
    });

    afterEach(async() => {
        mountedWrappers.forEach((wrapper) => {
            wrapper.unmount();
        });
        await nextTick();

        if (origResizeObserver === undefined) {
            delete global.ResizeObserver;
        } else {
            global.ResizeObserver = origResizeObserver;
        }

        Element.prototype.scrollTo = origScrollTo;
        if (origDeprecationFlag === undefined) {
            delete window.kiwi_deprecations_messageTemplate;
        } else {
            window.kiwi_deprecations_messageTemplate = origDeprecationFlag;
        }
        themeMgrSpy.mockRestore();

        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        warnSpy.mockRestore();
        expect(vueWarns).toEqual([]);
    });

    describe('1. All 3 layouts (modern, compact, inline) & core structure', () => {
        it('renders modern, compact, and inline layouts with timestamps, nick colors, mode prefixes, repeat grouping, date/unread separators, v-html body, and MessageInfo open/close', async() => {
            const { buffer, alice, bob } = createChannelFixture();
            // Day 1: 2026-06-10 23:59:40 local time; Day 2: 2026-06-11 00:00:10 local time (30s later, across midnight!)
            const day1Time = new Date(2026, 5, 10, 23, 59, 40).getTime();
            const day1RepeatTime = day1Time + 10000; // 23:59:50 (same day, < 60s)
            const day2CrossMidnightTime = day1Time + 30000; // 00:00:10 next day (< 60s, different day_num)
            const day2BobTime = day2CrossMidnightTime + 5000;

            const m1 = addMsgDirect(buffer, {
                id: 'm1',
                time: day1Time,
                nick: 'alice',
                message: 'Hello **world**',
                type: 'privmsg',
            }, alice);
            const m2 = addMsgDirect(buffer, {
                id: 'm2',
                time: day1RepeatTime,
                nick: 'alice',
                message: 'Second line same day',
                type: 'privmsg',
            }, alice);
            const m3 = addMsgDirect(buffer, {
                id: 'm3',
                time: day2CrossMidnightTime,
                nick: 'alice',
                message: 'After midnight line',
                type: 'privmsg',
            }, alice);
            const m4 = addMsgDirect(buffer, {
                id: 'm4',
                time: day2BobTime,
                nick: 'bob',
                message: 'Hi alice',
                type: 'privmsg',
            }, bob);

            // Set last_read between m3 and m4 so unread separator renders before m4
            buffer.last_read = day2CrossMidnightTime + 1000;
            buffer.setting('messageLayout', 'modern');

            const wrapper = trackMount(MessageList, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });

            // Modern layout assertions
            const modernMsgs = wrapper.findAll('.kiwi-messagelist-message--modern');
            expect(modernMsgs).toHaveLength(4);

            // Timestamps, nick colors, mode prefixes
            expect(modernMsgs[0].find('.kiwi-messagelist-time').exists()).toBe(true);
            expect(modernMsgs[0].find('.kiwi-messagelist-nick').attributes('style')).toContain('color:');
            expect(modernMsgs[0].find('.kiwi-messagelist-nick-prefix').text().trim()).toBe('@');
            expect(modernMsgs[0].classes()).toContain('kiwi-messagelist-message--user-mode-o');
            expect(modernMsgs[0].find('.kiwi-messagelist-nick').classes()).toContain('kiwi-messagelist-nick--mode-o');
            expect(modernMsgs[0].find('.kiwi-messagelist-body').html()).toContain('Hello');

            // Repeat-author grouping in modern: m1 first, m2 repeat, m3 first (different day_num!), m4 first
            expect(modernMsgs[0].classes()).toContain('kiwi-messagelist-message--authorfirst');
            expect(modernMsgs[1].classes()).toContain('kiwi-messagelist-message--authorrepeat');
            expect(modernMsgs[2].classes()).toContain('kiwi-messagelist-message--authorfirst');
            expect(modernMsgs[3].classes()).toContain('kiwi-messagelist-message--authorfirst');

            // Date separators (2 days => 2 date separators) + 1 unread separator
            const separators = wrapper.findAll('.kiwi-messagelist-seperator');
            expect(separators).toHaveLength(3);
            expect(separators[0].text()).toContain(new Date(day1Time).toDateString());
            expect(separators[1].text()).toContain(new Date(day2CrossMidnightTime).toDateString());
            expect(separators[2].text()).toBe('unread_messages');

            // Unread separator MUST be a direct child of the day <div> (not wrapped in .kiwi-messagelist-item)
            const unreadEl = separators[2].element;
            expect(unreadEl.classList.contains('kiwi-messagelist-item')).toBe(false);
            expect(unreadEl.parentElement.classList.contains('kiwi-messagelist-item')).toBe(false);
            expect(unreadEl.nextElementSibling.classList.contains('kiwi-messagelist-item')).toBe(true);
            expect(modernMsgs[3].classes()).toContain('kiwi-messagelist-message--unread');

            // MessageInfo open/close
            wrapper.vm.toggleMessageInfo(m1);
            await nextTick();
            expect(wrapper.vm.message_info_open).toBe(m1);
            expect(isProxy(wrapper.vm.message_info_open)).toBe(false);
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(true);
            expect(wrapper.findAll('.kiwi-messagelist-message--modern')[0].classes()).toContain('kiwi-messagelist-message--info-open');
            expect(wrapper.findAll('.kiwi-messagelist-message--modern')[1].classes()).toContain('kiwi-messagelist-message--blur');

            wrapper.vm.toggleMessageInfo();
            await nextTick();
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(false);
            expect(wrapper.findAll('.kiwi-messagelist-message--modern')[1].classes()).not.toContain('kiwi-messagelist-message--blur');

            // Switch to compact layout
            buffer.setting('messageLayout', 'compact');
            await nextTick();
            const compactMsgs = wrapper.findAll('.kiwi-messagelist-message--compact');
            expect(compactMsgs).toHaveLength(4);
            expect(compactMsgs[0].find('.kiwi-messagelist-time').exists()).toBe(true);
            expect(compactMsgs[0].find('.kiwi-messagelist-nick').attributes('style')).toContain('color:');
            expect(compactMsgs[0].find('.kiwi-messagelist-nick--prefix').text().trim()).toBe('@');
            expect(compactMsgs[0].classes()).toContain('kiwi-messagelist-message--authorfirst');
            expect(compactMsgs[1].classes()).toContain('kiwi-messagelist-message--authorrepeat');
            // Compact does NOT check day_num, so m3 (<60s after m2) is authorrepeat in compact!
            expect(compactMsgs[2].classes()).toContain('kiwi-messagelist-message--authorrepeat');
            expect(compactMsgs[3].classes()).toContain('kiwi-messagelist-message--authorfirst');
            expect(compactMsgs[0].find('.kiwi-awaystatusindicator').exists()).toBe(true);

            // MessageInfo in compact layout
            wrapper.vm.toggleMessageInfo(m2);
            await nextTick();
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(true);
            wrapper.vm.toggleMessageInfo();
            await nextTick();
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(false);

            // Switch to inline layout
            buffer.setting('messageLayout', 'inline');
            await nextTick();
            const inlineMsgs = wrapper.findAll('.kiwi-messagelist-message--text');
            expect(inlineMsgs).toHaveLength(4);
            expect(inlineMsgs[0].find('.kiwi-messagelist-time').exists()).toBe(true);
            expect(inlineMsgs[0].find('.kiwi-messagelist-nick').attributes('style')).toContain('color:');
            expect(inlineMsgs[0].find('.kiwi-messagelist-nick--prefix').text().trim()).toBe('@');
            expect(inlineMsgs[0].find('.kiwi-messagelist-nick a').text().trim()).toBe('alice:');
            expect(inlineMsgs[3].find('.kiwi-messagelist-body').text()).toContain('Hi alice');

            // MessageInfo in inline layout
            wrapper.vm.toggleMessageInfo(m4);
            await nextTick();
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(true);
            wrapper.vm.toggleMessageInfo();
            await nextTick();
            expect(wrapper.find('.kiwi-messageinfo').exists()).toBe(false);
            expect(m3.id).toBe('m3');
        });

        it('computes fallback isRepeatMessage when layout components are rendered without isRepeat prop', () => {
            const { buffer, alice } = createChannelFixture();
            const t = new Date(2026, 5, 10, 12, 0, 0).getTime();
            const m1 = addMsgDirect(buffer, { id: 'f1', time: t, nick: 'alice', message: 'one', type: 'privmsg' }, alice);
            const m2 = addMsgDirect(buffer, { id: 'f2', time: t + 5000, nick: 'alice', message: 'two', type: 'privmsg' }, alice);

            const fakeMl = {
                buffer,
                filteredMessages: [m1, m2],
                ourNick: 'me',
                hover_nick: '',
                message_info_open: null,
                shouldAutoEmbed: false,
                isMessageHighlight: () => false,
                isHoveringOverMessage: () => false,
                bufferSetting: (k) => buffer.setting(k),
                formatTime: () => '12:00:00',
                formatTimeFull: () => '12:00:00',
                formatMessage: (msg) => msg.message,
                userColour: () => '',
                onMessageClick: () => {},
                onMessageDblClick: () => {},
                openUserBox: () => {},
                toggleMessageInfo: () => {},
                isTemplateVue: () => false,
                openEmbedInPreview: () => {},
            };

            const modernStandalone = trackMount(MessageListMessageModern, {
                props: { ml: fakeMl, message: m2, idx: 1 },
                global: createGlobalConfig(appState),
            });
            expect(modernStandalone.find('.kiwi-messagelist-message--modern').classes())
                .toContain('kiwi-messagelist-message--authorrepeat');

            const compactStandalone = trackMount(MessageListMessageCompact, {
                props: { ml: fakeMl, message: m2, idx: 1 },
                global: createGlobalConfig(appState),
            });
            expect(compactStandalone.find('.kiwi-messagelist-message--compact').classes())
                .toContain('kiwi-messagelist-message--authorrepeat');

            const inlineStandalone = trackMount(MessageListMessageInline, {
                props: { ml: fakeMl, message: m2, idx: 1 },
                global: createGlobalConfig(appState),
            });
            expect(inlineStandalone.find('.kiwi-messagelist-message--text').exists()).toBe(true);
        });
    });

    describe('2. v-memo reactive dependency invalidation & non-hovered render isolation', () => {
        it('isolates hover_nick re-renders strictly to the hovered user via v-memo (including across multiple days)', async() => {
            const { buffer, alice, bob } = createChannelFixture();
            const day1 = new Date(2026, 5, 10, 12, 0, 0).getTime();
            const day2 = new Date(2026, 5, 11, 12, 0, 0).getTime();
            addMsgDirect(buffer, { id: 'h1', time: day1, nick: 'alice', message: 'from alice day 1', type: 'privmsg' }, alice);
            addMsgDirect(buffer, { id: 'h2', time: day2, nick: 'bob', message: 'from bob day 2', type: 'privmsg' }, bob);
            buffer.setting('messageLayout', 'modern');

            const updatedNicks = [];
            const origUpdated = MessageListMessageModern.updated;
            MessageListMessageModern.updated = function spyUpdated() {
                updatedNicks.push(this.message.nick);
                if (origUpdated) {
                    origUpdated.call(this);
                }
            };

            try {
                const wrapper = trackMount(MessageList, {
                    props: { buffer },
                    global: createGlobalConfig(appState),
                });
                await nextTick();
                updatedNicks.length = 0;

                // Hover over alice: ONLY alice's message child component should update!
                wrapper.vm.hover_nick = 'alice';
                await nextTick();

                const msgs = wrapper.findAll('.kiwi-messagelist-message--modern');
                expect(msgs[0].classes()).toContain('kiwi-messagelist-message--hover');
                expect(msgs[1].classes()).not.toContain('kiwi-messagelist-message--hover');
                expect(updatedNicks).toEqual(['alice']);

                // Unhover alice: ONLY alice's message updates again
                updatedNicks.length = 0;
                wrapper.vm.hover_nick = '';
                await nextTick();
                expect(msgs[0].classes()).not.toContain('kiwi-messagelist-message--hover');
                expect(updatedNicks).toEqual(['alice']);

                // Appending a new message while advancing buffer.last_read (active visible buffer)
                // must NOT re-render existing unaffected child components or double-render the new one
                updatedNicks.length = 0;
                const t3 = day2 + 70000;
                addMsgDirect(buffer, { id: 'h3', time: t3, nick: 'bob', message: 'third msg', type: 'privmsg' }, bob);
                buffer.last_read = t3;
                await nextTick();
                await nextTick();
                expect(wrapper.findAll('.kiwi-messagelist-message--modern')).toHaveLength(3);
                expect(updatedNicks).toEqual([]);

                // Emitting mediaviewer.opened safely schedules maybeScrollToBottom via $nextTick
                expect(() => appState.$emit('mediaviewer.opened')).not.toThrow();
                await nextTick();
            } finally {
                if (origUpdated === undefined) {
                    delete MessageListMessageModern.updated;
                } else {
                    MessageListMessageModern.updated = origUpdated;
                }
            }
        });

        it('invalidates v-memo on embed.payload, selectedMessages, user.colour/clearNickColours, user.away, avatarCache, user modes, last_read, listType, html/template/bodyTemplate, settings, network.state, and i18nLoadedAt', async() => {
            const { network, buffer, alice, bob } = createChannelFixture();
            const t = new Date(2026, 5, 10, 14, 30, 45).getTime();
            const m1 = addMsgDirect(buffer, { id: 'd1', time: t, nick: 'alice', message: 'hello bob', type: 'privmsg' }, alice);
            const m2 = addMsgDirect(buffer, { id: 'd2', time: t + 10000, nick: 'bob', message: 'reply', type: 'privmsg' }, bob);
            buffer.last_read = t + 5000;
            buffer.setting('messageLayout', 'modern');

            const i18nState = reactive({ i18nLoadedAt: 1 });
            let localePrefix = 'en';

            const wrapper = trackMount(MessageList, {
                props: { buffer },
                global: createGlobalConfig(appState, {
                    i18n: i18nState,
                    $t: (key) => {
                        void i18nState.i18nLoadedAt;
                        return `${localePrefix}:${key}`;
                    },
                    stubs: {
                        UrlEmbed: {
                            name: 'UrlEmbedStub',
                            props: ['url'],
                            template: '<div class="kiwi-urlembed-stub">{{ url }}</div>',
                        },
                    },
                }),
            });

            // 1. message.embed.payload opens/closes inline MediaViewer
            expect(wrapper.find('.kiwi-mediaviewer').exists()).toBe(false);
            m1.embed.payload = 'https://example.com/pic.png';
            await nextTick();
            expect(wrapper.find('.kiwi-mediaviewer').exists()).toBe(true);
            expect(wrapper.find('.kiwi-urlembed-stub').text()).toBe('https://example.com/pic.png');
            m1.embed.payload = '';
            await nextTick();
            expect(wrapper.find('.kiwi-mediaviewer').exists()).toBe(false);

            // 2. selectedMessages[msg.id]
            wrapper.vm.selectedMessages[m1.id] = m1;
            await nextTick();
            expect(isProxy(wrapper.vm.selectedMessages[m1.id])).toBe(false);
            expect(wrapper.findAll('.kiwi-messagelist-item')[0].classes())
                .toContain('kiwi-messagelist-item--selected');
            delete wrapper.vm.selectedMessages[m1.id];
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-item')[0].classes())
                .not.toContain('kiwi-messagelist-item--selected');

            // 3. user.colour & clearNickColours()
            alice.colour = 'rgb(255, 0, 0)';
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-nick')[0].attributes('style'))
                .toContain('rgb(255, 0, 0)');
            mockThemeMgr.setLightness('55');
            appState.clearNickColours();
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-nick')[0].attributes('style'))
                .not.toContain('rgb(255, 0, 0)');

            // 4. user.away
            expect(wrapper.find('.kiwi-avatar-status--away').exists()).toBe(false);
            alice.away = 'Gone fishing';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status--away').exists()).toBe(true);
            alice.away = '';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status--away').exists()).toBe(false);

            // 5. user.avatarCache.small & user.avatarCache.large
            alice.avatarCache = { small: 'https://cdn.example/small.png', large: '' };
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-image').attributes('href')).toBe('https://cdn.example/small.png');
            alice.avatarCache.small = '';
            alice.avatarCache.large = 'https://cdn.example/large.png';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-image').attributes('href')).toBe('https://cdn.example/large.png');
            alice.avatarCache.large = '';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-image').exists()).toBe(false);

            // 6. user channel mode change (user.buffers[buffer.id].modes)
            expect(wrapper.findAll('.kiwi-messagelist-message')[1].classes())
                .not.toContain('kiwi-messagelist-message--user-mode-o');
            bob.buffers[buffer.id].modes.push('o');
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-message')[1].classes())
                .toContain('kiwi-messagelist-message--user-mode-o');
            expect(wrapper.findAll('.kiwi-messagelist-nick-prefix')[1].text().trim()).toBe('@');
            bob.buffers[buffer.id].modes.splice(0, 1);
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-message')[1].classes())
                .not.toContain('kiwi-messagelist-message--user-mode-o');

            // 7. show_realnames (with extended-join cap enabled)
            network.ircClient.network.cap.enabled.push('extended-join');
            expect(wrapper.find('.kiwi-messagelist-realname').exists()).toBe(false);
            buffer.setting('show_realnames', true);
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-realname').exists()).toBe(true);
            expect(wrapper.find('.kiwi-messagelist-realname').text()).toBe('Alice Wonder');
            buffer.setting('show_realnames', false);
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-realname').exists()).toBe(false);

            // 8. timestamp_format & show_timestamps
            buffer.setting('timestamp_format', '%H:%M');
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-time')[0].text().trim()).toBe('14:30');
            buffer.setting('show_timestamps', false);
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-time').exists()).toBe(false);
            buffer.setting('show_timestamps', true);
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-time').exists()).toBe(true);

            // 9. showAwayStatusIndicators & network.state
            expect(wrapper.find('.kiwi-avatar-status').exists()).toBe(true);
            appState.setting('showAwayStatusIndicators', false);
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status').exists()).toBe(false);
            appState.setting('showAwayStatusIndicators', true);
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status').exists()).toBe(true);
            network.state = 'disconnected';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status').exists()).toBe(false);
            network.state = 'connected';
            await nextTick();
            expect(wrapper.find('.kiwi-avatar-status').exists()).toBe(true);

            // 10. locale change ($i18n.i18nLoadedAt) updates unread separator and MessageInfo
            wrapper.vm.toggleMessageInfo(m1);
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-seperator').text()).toBe('en:unread_messages');
            expect(wrapper.find('.kiwi-messageinfo-reply').text()).toBe('en:reply_in_private');

            localePrefix = 'fr';
            i18nState.i18nLoadedAt += 1;
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-seperator').text()).toBe('fr:unread_messages');
            expect(wrapper.find('.kiwi-messageinfo-reply').text()).toBe('fr:reply_in_private');
            wrapper.vm.toggleMessageInfo();
            await nextTick();

            // 11. buffer.last_read removes unread class & unread separator
            expect(wrapper.findAll('.kiwi-messagelist-message')[1].classes())
                .toContain('kiwi-messagelist-message--unread');
            buffer.last_read = t + 20000;
            await nextTick();
            expect(wrapper.find('.kiwi-messagelist-seperator').exists()).toBe(false);
            expect(wrapper.findAll('.kiwi-messagelist-message')[1].classes())
                .not.toContain('kiwi-messagelist-message--unread');

            // 12. message.html mutation
            m1.html = '<span class="kiwi-custom-html">Updated HTML</span>';
            await nextTick();
            expect(wrapper.find('.kiwi-custom-html').text()).toBe('Updated HTML');

            // 13. async message.bodyTemplate & message.template mutations
            const AsyncBodyComp = markRaw({
                name: 'AsyncBodyComp',
                props: ['message'],
                template: '<div class="kiwi-async-body">body:{{ message.id }}</div>',
            });
            m1.bodyTemplate = AsyncBodyComp;
            await nextTick();
            expect(wrapper.find('.kiwi-async-body').text()).toBe('body:d1');
            m1.bodyTemplate = null;
            await nextTick();
            expect(wrapper.find('.kiwi-async-body').exists()).toBe(false);

            const AsyncMsgComp = markRaw({
                name: 'AsyncMsgComp',
                props: ['message'],
                template: '<div class="kiwi-async-template">tpl:{{ message.id }}</div>',
            });
            m2.template = AsyncMsgComp;
            await nextTick();
            expect(wrapper.find('.kiwi-async-template').text()).toBe('tpl:d2');
            m2.template = null;
            await nextTick();
            expect(wrapper.find('.kiwi-async-template').exists()).toBe(false);

            // 14. listType switching (modern <-> compact <-> inline)
            buffer.setting('messageLayout', 'compact');
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-message--compact')).toHaveLength(2);
            buffer.setting('messageLayout', 'inline');
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-message--text')).toHaveLength(2);
            buffer.setting('messageLayout', 'modern');
            await nextTick();
            expect(wrapper.findAll('.kiwi-messagelist-message--modern')).toHaveLength(2);
        });
    });

    describe('3. Custom plugin message.template & message.bodyTemplate (Vue 3 & legacy $el)', () => {
        it('renders Vue 3 component definitions and legacy raw $el objects for message.template and message.bodyTemplate', async() => {
            const { buffer, alice } = createChannelFixture();
            const t = new Date(2026, 5, 10, 12, 0, 0).getTime();

            const Vue3MsgTemplate = {
                name: 'Vue3MsgTemplate',
                props: ['buffer', 'message', 'idx', 'ml', 'extraLabel'],
                template: '<div class="kiwi-vue3-msg-tpl">{{ extraLabel }}|{{ message.id }}|{{ idx }}</div>',
            };
            const Vue3BodyTemplate = {
                name: 'Vue3BodyTemplate',
                props: ['buffer', 'message', 'idx', 'ml', 'badge'],
                template: '<div class="kiwi-vue3-body-tpl">{{ badge }}|{{ message.id }}</div>',
            };

            const legacyMsgEl = document.createElement('div');
            legacyMsgEl.className = 'kiwi-legacy-msg-el';
            legacyMsgEl.textContent = 'Legacy Message DOM';

            const legacyBodyEl = document.createElement('span');
            legacyBodyEl.className = 'kiwi-legacy-body-el';
            legacyBodyEl.textContent = 'Legacy Body DOM';

            const m1 = addMsgDirect(buffer, {
                id: 'p1',
                time: t,
                nick: 'alice',
                message: 'msg1',
                type: 'privmsg',
                template: Vue3MsgTemplate,
                templateProps: { extraLabel: 'custom' },
            }, alice);

            const m2 = addMsgDirect(buffer, {
                id: 'p2',
                time: t + 1000,
                nick: 'alice',
                message: 'msg2',
                type: 'privmsg',
                template: { $el: legacyMsgEl },
            }, alice);

            const m3 = addMsgDirect(buffer, {
                id: 'p3',
                time: t + 2000,
                nick: 'alice',
                message: 'msg3',
                type: 'privmsg',
                bodyTemplate: Vue3BodyTemplate,
                bodyTemplateProps: { badge: 'verified' },
            }, alice);

            const m4 = addMsgDirect(buffer, {
                id: 'p4',
                time: t + 3000,
                nick: 'alice',
                message: 'msg4',
                type: 'privmsg',
                bodyTemplate: { $el: legacyBodyEl },
            }, alice);

            // Also verify GlobalApi 'message.render' hook attaches template cleanly before render
            const HookTemplate = {
                name: 'HookTemplate',
                props: ['message'],
                template: '<div class="kiwi-hook-tpl">hook:{{ message.id }}</div>',
            };
            const onRender = ({ message }) => {
                if (message.id === 'p5' && !message.template) {
                    message.template = HookTemplate;
                }
            };
            GlobalApi.singleton().on('message.render', onRender);

            try {
                addMsgDirect(buffer, {
                    id: 'p5',
                    time: t + 4000,
                    nick: 'alice',
                    message: 'msg5',
                    type: 'privmsg',
                }, alice);

                buffer.setting('messageLayout', 'modern');
                const wrapper = trackMount(MessageList, {
                    props: { buffer },
                    global: createGlobalConfig(appState),
                });

                expect(wrapper.find('.kiwi-vue3-msg-tpl').text()).toBe('custom|p1|0');
                expect(wrapper.find('.kiwi-legacy-msg-el').text()).toBe('Legacy Message DOM');
                expect(wrapper.find('.kiwi-vue3-body-tpl').text()).toBe('verified|p3');
                expect(wrapper.find('.kiwi-legacy-body-el').text()).toBe('Legacy Body DOM');
                expect(wrapper.find('.kiwi-hook-tpl').text()).toBe('hook:p5');

                // Verify bodyTemplate (Vue 3 & legacy $el) also work in compact and inline layouts
                buffer.setting('messageLayout', 'compact');
                await nextTick();
                expect(wrapper.find('.kiwi-vue3-body-tpl').text()).toBe('verified|p3');
                expect(wrapper.find('.kiwi-legacy-body-el').text()).toBe('Legacy Body DOM');

                buffer.setting('messageLayout', 'inline');
                await nextTick();
                expect(wrapper.find('.kiwi-vue3-body-tpl').text()).toBe('verified|p3');
                expect(wrapper.find('.kiwi-legacy-body-el').text()).toBe('Legacy Body DOM');

                expect(isProxy(m1.template)).toBe(false);
                expect(isProxy(m2.template)).toBe(false);
                expect(isProxy(m3.bodyTemplate)).toBe(false);
                expect(isProxy(m4.bodyTemplate)).toBe(false);
            } finally {
                GlobalApi.singleton().off('message.render', onRender);
            }
        });
    });

    describe('4. DOM stability on trimming (scrollback_size) & markAsRead', () => {
        it('keeps all 49 retained .kiwi-messagelist-item DOM nodes identical when scrollback_size=50 trims #1 on append #51', async() => {
            const { buffer, alice } = createChannelFixture();
            buffer.setting('scrollback_size', 50);
            buffer.setting('messageLayout', 'modern');
            buffer.isMessageTrimming = true;

            const baseTime = new Date(2026, 5, 10, 12, 0, 0).getTime();
            for (let i = 1; i <= 50; i++) {
                addMsgDirect(buffer, {
                    id: `trim-${i}`,
                    time: baseTime + (i * 1000),
                    nick: 'alice',
                    message: `Message #${i}`,
                    type: 'privmsg',
                }, alice);
            }

            const wrapper = trackMount(MessageList, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });

            const itemsBefore = Array.from(wrapper.element.querySelectorAll('.kiwi-messagelist-item'));
            expect(itemsBefore).toHaveLength(50);
            const retainedBefore = itemsBefore.slice(1); // messages #2..#50

            // Append message #51 -> trims message #1
            addMsgDirect(buffer, {
                id: 'trim-51',
                time: baseTime + (51 * 1000),
                nick: 'alice',
                message: 'Message #51',
                type: 'privmsg',
            }, alice);
            await nextTick();

            const itemsAfter = Array.from(wrapper.element.querySelectorAll('.kiwi-messagelist-item'));
            expect(itemsAfter).toHaveLength(50);
            const retainedAfter = itemsAfter.slice(0, 49); // messages #2..#50

            for (let i = 0; i < 49; i++) {
                expect(retainedAfter[i]).toBe(retainedBefore[i]);
            }
            expect(itemsAfter[49].textContent).toContain('Message #51');
        });

        it('keeps all retained .kiwi-messagelist-item DOM nodes identical when buffer.last_read advances and removes unread separator', async() => {
            const { buffer, alice, bob } = createChannelFixture();
            buffer.setting('messageLayout', 'modern');

            const baseTime = new Date(2026, 5, 10, 12, 0, 0).getTime();
            for (let i = 1; i <= 6; i++) {
                addMsgDirect(buffer, {
                    id: `unread-${i}`,
                    time: baseTime + (i * 1000),
                    nick: i % 2 === 0 ? 'bob' : 'alice',
                    message: `Line ${i}`,
                    type: 'privmsg',
                }, i % 2 === 0 ? bob : alice);
            }
            // Unread separator appears between message #3 and message #4
            buffer.last_read = baseTime + 3500;

            const wrapper = trackMount(MessageList, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });

            expect(wrapper.findAll('.kiwi-messagelist-seperator')).toHaveLength(1);
            const itemsBefore = Array.from(wrapper.element.querySelectorAll('.kiwi-messagelist-item'));
            expect(itemsBefore).toHaveLength(6);

            // Advance last_read past all messages (markAsRead removes unread separator)
            buffer.last_read = baseTime + 10000;
            await nextTick();

            expect(wrapper.findAll('.kiwi-messagelist-seperator')).toHaveLength(0);
            const itemsAfter = Array.from(wrapper.element.querySelectorAll('.kiwi-messagelist-item'));
            expect(itemsAfter).toHaveLength(6);

            for (let i = 0; i < 6; i++) {
                expect(itemsAfter[i]).toBe(itemsBefore[i]);
            }
        });
    });
});
