import { nextTick } from 'vue';
import state from '@/libs/state';
import InputHandler from '@/libs/InputHandler';
import WindowTitle from '@/libs/WindowTitle';
import GlobalApi from '@/libs/GlobalApi';
import {
    BREAKPOINTS,
    resolveContainerSize,
    applyLayoutDefaults,
    useLayout
} from '@/composables/useLayout';
import {
    extractLayoutQueryOverrides,
    applyKiwiConfig,
    createKiwiApp
} from '@/embed';

describe('Layout, Container Breakpoints, Fixed-Channel Guards & Embed Lifecycle', () => {
    let appState;
    let originalTitle;

    beforeEach(() => {
        appState = state.recreate();
        originalTitle = document.title;
    });

    afterEach(() => {
        document.title = originalTitle;
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    describe('resolveContainerSize()', () => {
        it('maps container widths to exact xs / sm / md / lg breakpoint buckets', () => {
            expect(BREAKPOINTS).toEqual({ xs: 380, sm: 560, md: 900 });
            expect(resolveContainerSize(0)).toBe('lg');
            expect(resolveContainerSize(-10)).toBe('lg');
            expect(resolveContainerSize(undefined)).toBe('lg');

            expect(resolveContainerSize(320)).toBe('xs');
            expect(resolveContainerSize(379)).toBe('xs');
            expect(resolveContainerSize(380)).toBe('sm');
            expect(resolveContainerSize(559)).toBe('sm');
            expect(resolveContainerSize(560)).toBe('md');
            expect(resolveContainerSize(899)).toBe('md');
            expect(resolveContainerSize(900)).toBe('lg');
            expect(resolveContainerSize(1440)).toBe('lg');
        });
    });

    describe('applyLayoutDefaults()', () => {
        it('applies embedded defaults when keys are omitted while honoring explicit overrides', () => {
            const embeddedDefaults = applyLayoutDefaults(
                { mode: 'embedded' },
                {
                    mode: 'embedded',
                    showStateBrowser: true,
                    showHeader: true,
                    showSidebar: true,
                    defaultMessageLayout: '',
                    allowChannelSwitch: true,
                    fixedChannel: '',
                }
            );

            expect(embeddedDefaults.showStateBrowser).toBe(false);
            expect(embeddedDefaults.showHeader).toBe('minimal');
            expect(embeddedDefaults.showSidebar).toBe(false);
            expect(embeddedDefaults.defaultMessageLayout).toBe('stream');
            expect(embeddedDefaults.allowChannelSwitch).toBe(true);

            const embeddedOverrides = applyLayoutDefaults(
                {
                    mode: 'embedded',
                    showSidebar: true,
                    showHeader: false,
                    showStateBrowser: true,
                    defaultMessageLayout: 'compact',
                },
                {
                    mode: 'embedded',
                    showStateBrowser: true,
                    showHeader: false,
                    showSidebar: true,
                    defaultMessageLayout: 'compact',
                    allowChannelSwitch: true,
                    fixedChannel: '',
                }
            );

            expect(embeddedOverrides.showStateBrowser).toBe(true);
            expect(embeddedOverrides.showHeader).toBe(false);
            expect(embeddedOverrides.showSidebar).toBe(true);
            expect(embeddedOverrides.defaultMessageLayout).toBe('compact');
        });

        it('locks allowChannelSwitch to false for fixedChannel unless explicitly overridden', () => {
            const locked = applyLayoutDefaults(
                { fixedChannel: '  #stream  ' },
                {
                    mode: 'full',
                    fixedChannel: '  #stream  ',
                    allowChannelSwitch: true,
                }
            );

            expect(locked.fixedChannel).toBe('#stream');
            expect(locked.allowChannelSwitch).toBe(false);

            const unlocked = applyLayoutDefaults(
                {
                    fixedChannel: '#stream',
                    allowChannelSwitch: true,
                },
                {
                    mode: 'full',
                    fixedChannel: '#stream',
                    allowChannelSwitch: true,
                }
            );

            expect(unlocked.fixedChannel).toBe('#stream');
            expect(unlocked.allowChannelSwitch).toBe(true);
        });
    });

    describe('extractLayoutQueryOverrides()', () => {
        it('parses allowed layout.* params with boolean coercion and ignores unrelated host params', () => {
            const parsed = extractLayoutQueryOverrides(
                '?utm_source=portal&channel=ignored&layout.mode=embedded&layout.showSidebar=true' +
                '&layout.showStateBrowser=false&layout.showHeader=minimal&layout.fixedChannel=%23stream' +
                '&layout.allowChannelSwitch=false&layout.autoMount=false&layout.unknownKey=123'
            );

            expect(parsed).toEqual({
                mode: 'embedded',
                showSidebar: true,
                showStateBrowser: false,
                showHeader: 'minimal',
                fixedChannel: '#stream',
                allowChannelSwitch: false,
                autoMount: false,
            });

            expect(extractLayoutQueryOverrides('?foo=bar&baz=1')).toEqual({});
            expect(extractLayoutQueryOverrides('')).toEqual({});
        });
    });

    describe('useLayout() reactive computed flags', () => {
        it('reactively computes layout flags, containerSize, and isNarrow', () => {
            const layout = useLayout(appState);

            expect(layout.mode.value).toBe('full');
            expect(layout.isEmbedded.value).toBe(false);
            expect(layout.showStateBrowser.value).toBe(true);
            expect(layout.headerMode.value).toBe('full');
            expect(layout.showSidebar.value).toBe(true);
            expect(layout.fixedChannel.value).toBe('');
            expect(layout.allowChannelSwitch.value).toBe(true);
            expect(layout.isFixedChannel.value).toBe(false);
            expect(layout.containerSize.value).toBe('lg');
            expect(layout.isNarrow.value).toBe(false);

            applyKiwiConfig({
                layout: {
                    mode: 'embedded',
                    fixedChannel: '#stream',
                },
            }, appState, { readUrlQuery: false });

            expect(layout.mode.value).toBe('embedded');
            expect(layout.isEmbedded.value).toBe(true);
            expect(layout.showStateBrowser.value).toBe(false);
            expect(layout.headerMode.value).toBe('minimal');
            expect(layout.showSidebar.value).toBe(false);
            expect(layout.fixedChannel.value).toBe('#stream');
            expect(layout.allowChannelSwitch.value).toBe(false);
            expect(layout.isFixedChannel.value).toBe(true);

            appState.settings.layout.showHeader = 'none';
            expect(layout.headerMode.value).toBe(false);
            appState.settings.layout.showHeader = false;
            expect(layout.headerMode.value).toBe(false);
            appState.settings.layout.showHeader = true;
            expect(layout.headerMode.value).toBe('full');

            appState.ui.app_width = 320;
            expect(layout.containerSize.value).toBe('xs');
            expect(layout.isNarrow.value).toBe(true);

            appState.ui.app_width = 559;
            expect(layout.containerSize.value).toBe('sm');
            expect(layout.isNarrow.value).toBe(true);

            appState.ui.app_width = 560;
            expect(layout.containerSize.value).toBe('md');
            expect(layout.isNarrow.value).toBe(false);

            appState.ui.app_width = 900;
            expect(layout.containerSize.value).toBe('lg');
            expect(layout.isNarrow.value).toBe(false);
        });
    });

    describe('fixedChannel + allowChannelSwitch: false runtime guards', () => {
        function setupFixedChannelNetwork() {
            applyKiwiConfig({
                layout: {
                    mode: 'embedded',
                    fixedChannel: '#stream',
                    allowChannelSwitch: false,
                },
            }, appState, { readUrlQuery: false });

            const network = appState.addNetwork('MockNet', 'viewer1', {
                server: '127.0.0.1',
                port: 6667,
            });
            const streamBuffer = appState.addBuffer(network.id, '#stream');
            streamBuffer.joined = true;
            appState.setActiveBuffer(network.id, '#stream');

            return { network, streamBuffer };
        }

        it('locks state.setActiveBuffer() to the fixed channel when switching to #other or *', () => {
            const { network } = setupFixedChannelNetwork();
            appState.addBuffer(network.id, '#other');

            appState.setActiveBuffer(network.id, '#other');
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(appState.ui.active_buffer).toBe('#stream');

            appState.setActiveBuffer(network.id, '*');
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(appState.ui.active_buffer).toBe('#stream');
        });

        it('blocks /join #other, /part, /query bob, and /close in InputHandler while allowing /join rejoin on #stream', () => {
            const { network, streamBuffer } = setupFixedChannelNetwork();
            const inputHandler = new InputHandler(appState);

            const joinSpy = vi.spyOn(network.ircClient, 'join').mockImplementation(() => {});
            const partSpy = vi.spyOn(network.ircClient, 'part').mockImplementation(() => {});
            const rawSpy = vi.spyOn(network.ircClient, 'raw').mockImplementation(() => {});

            const context = { network, buffer: streamBuffer };

            // /join #other is blocked
            inputHandler.processLine('/join #other', context);
            expect(joinSpy).not.toHaveBeenCalled();
            expect(network.bufferByName('#other')).toBeUndefined();
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(streamBuffer.getMessages().some(
                (m) => m.type === 'error' && m.message.includes('fixed-channel')
            )).toBe(true);

            // /part is blocked
            const countBeforePart = streamBuffer.getMessages().length;
            inputHandler.processLine('/part', context);
            expect(partSpy).not.toHaveBeenCalled();
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(streamBuffer.getMessages().length).toBeGreaterThan(countBeforePart);
            expect(streamBuffer.getMessages()[streamBuffer.getMessages().length - 1].message)
                .toContain('fixed channel');

            // /query bob is blocked
            const countBeforeQuery = streamBuffer.getMessages().length;
            inputHandler.processLine('/query bob', context);
            expect(network.bufferByName('bob')).toBeUndefined();
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(streamBuffer.getMessages().length).toBeGreaterThan(countBeforeQuery);

            // /close is blocked
            const countBeforeClose = streamBuffer.getMessages().length;
            inputHandler.processLine('/close', context);
            expect(network.bufferByName('#stream')).toBe(streamBuffer);
            expect(appState.getActiveBuffer().name).toBe('#stream');
            expect(streamBuffer.getMessages().length).toBeGreaterThan(countBeforeClose);

            // /join without args when disconnected/not-joined on #stream rejoins #stream
            streamBuffer.joined = false;
            inputHandler.processLine('/join', context);
            expect(joinSpy).toHaveBeenCalledTimes(1);
            expect(joinSpy).toHaveBeenCalledWith('#stream', streamBuffer.key);
            expect(rawSpy).not.toHaveBeenCalled();
        });

        it('routes registered, server notices, irc error, and standard reply inline to #stream in IrcClient', () => {
            applyKiwiConfig({
                layout: {
                    mode: 'embedded',
                    fixedChannel: '#stream',
                    allowChannelSwitch: false,
                },
            }, appState, { readUrlQuery: false });

            const network = appState.addNetwork('MockNet', 'viewer1', {
                server: '127.0.0.1',
                port: 6667,
            });
            const ircClient = network.ircClient;
            const joinSpy = vi.spyOn(ircClient, 'join').mockImplementation(() => {});
            vi.spyOn(ircClient, 'raw').mockImplementation(() => {});

            // 1. registered -> creates & activates #stream and joins it
            ircClient.connection.addReadBuffer(':mock.irc 001 viewer1 :Welcome to MockNet');
            const streamBuffer = network.bufferByName('#stream');
            expect(streamBuffer).toBeDefined();
            expect(appState.getActiveBuffer()).toBe(streamBuffer);
            expect(joinSpy).toHaveBeenCalledWith('#stream', streamBuffer.key);

            const serverBuffer = network.serverBuffer();
            expect(serverBuffer.getMessages()).toHaveLength(0);

            // 2. server notice -> routes inline to #stream rather than *
            ircClient.connection.addReadBuffer(':mock.irc NOTICE viewer1 :Server maintenance soon');
            expect(streamBuffer.getMessages().some(
                (m) => m.type === 'notice' && m.message.includes('Server maintenance soon')
            )).toBe(true);
            expect(serverBuffer.getMessages()).toHaveLength(0);

            // 3. irc error for another channel -> routes inline to #stream without creating #other
            ircClient.connection.addReadBuffer(':mock.irc 473 viewer1 #other :Cannot join channel (+i)');
            expect(network.bufferByName('#other')).toBeUndefined();
            expect(streamBuffer.getMessages().some(
                (m) => m.type === 'error' && m.message.includes('Cannot join channel (+i)')
            )).toBe(true);
            expect(serverBuffer.getMessages()).toHaveLength(0);

            // 4. standard reply referencing #other -> routes inline to #stream without creating #other
            ircClient.connection.addReadBuffer(':mock.irc FAIL JOIN CHANNEL_LOCKED #other :Channel switch disabled');
            expect(network.bufferByName('#other')).toBeUndefined();
            expect(streamBuffer.getMessages().some(
                (m) => m.type === 'error' && m.message.includes('Channel switch disabled')
            )).toBe(true);
            expect(serverBuffer.getMessages()).toHaveLength(0);
        });
    });

    describe('WindowTitle.destroy()', () => {
        it('clears alert interval, stops watchers, and detaches notification.title listener', async() => {
            vi.useFakeTimers();
            document.title = 'Initial Title';
            appState.settings.windowTitle = 'Kiwi IRC';

            const windowTitle = new WindowTitle(appState);
            expect(document.title).toBe('Kiwi IRC');

            appState.$emit('notification.title', true);
            vi.advanceTimersByTime(1000);
            expect(document.title).toBe('* Kiwi IRC');

            windowTitle.destroy();
            expect(document.title).toBe('Kiwi IRC');

            // Subsequent timer ticks must not mutate document.title
            document.title = 'Host Page Title';
            vi.advanceTimersByTime(5000);
            expect(document.title).toBe('Host Page Title');

            // Subsequent windowTitle setting watch changes must not mutate document.title
            appState.settings.windowTitle = 'Updated Kiwi Title';
            await nextTick();
            expect(document.title).toBe('Host Page Title');

            // Subsequent notification.title events must not restart the alert interval
            appState.$emit('notification.title', true);
            vi.advanceTimersByTime(3000);
            expect(document.title).toBe('Host Page Title');

            // Subsequent app_has_focus watch changes must not mutate document.title
            appState.ui.app_has_focus = false;
            await nextTick();
            appState.ui.app_has_focus = true;
            await nextTick();
            expect(document.title).toBe('Host Page Title');
        });
    });

    describe('createKiwiApp() mount / unmount / remount lifecycle', () => {
        let mountContainer;
        let kiwiApp;

        beforeEach(() => {
            mountContainer = document.createElement('div');
            mountContainer.id = 'kiwi-embed-unit-root';
            document.body.appendChild(mountContainer);
            kiwiApp = null;
        });

        afterEach(() => {
            if (kiwiApp) {
                kiwiApp.unmount();
                kiwiApp = null;
            }
            if (mountContainer && mountContainer.parentNode) {
                mountContainer.parentNode.removeChild(mountContainer);
            }
            mountContainer = null;
        });

        it('mounts isolated embedded app without mutating document.title, unmounts cleanly, and remounts', async() => {
            document.title = 'Host App Title';

            const api = GlobalApi.singleton();
            const bindAppSpy = vi.spyOn(api.Vue, '_bindApp');

            kiwiApp = createKiwiApp({
                windowTitle: 'Kiwi Should Not Touch Title',
                startupScreen: 'welcome',
                layout: {
                    mode: 'embedded',
                    fixedChannel: '#stream',
                },
                startupOptions: {
                    channel: '#stream',
                    nick: 'viewer1',
                    autoConnect: false,
                    state_key: '',
                },
            }, {
                state: appState,
                api,
                initThemes: false,
                initSound: false,
                readUrlQuery: false,
            });

            expect(kiwiApp.isMounted()).toBe(false);
            expect(kiwiApp.getApp()).toBeNull();
            expect(mountContainer.querySelector('.kiwi-wrap')).toBeNull();

            // Mount #1
            const firstVueApp = kiwiApp.mount(mountContainer);
            await nextTick();

            expect(kiwiApp.isMounted()).toBe(true);
            expect(kiwiApp.getApp()).toBe(firstVueApp);
            expect(bindAppSpy).toHaveBeenCalledWith(firstVueApp);
            expect(api.Vue.component('kiwi-icon')).toBeDefined();

            const firstWrap = mountContainer.querySelector('.kiwi-wrap');
            expect(firstWrap).not.toBeNull();
            expect(firstWrap.classList.contains('kiwi-wrap--embedded')).toBe(true);
            expect(firstWrap.classList.contains('kiwi-wrap--no-statebrowser')).toBe(true);
            expect(document.title).toBe('Host App Title');

            // Unmount
            kiwiApp.unmount();
            await nextTick();

            expect(kiwiApp.isMounted()).toBe(false);
            expect(kiwiApp.getApp()).toBeNull();
            expect(bindAppSpy).toHaveBeenCalledWith(null);
            expect(api.Vue.component('kiwi-icon')).toBeUndefined();
            expect(mountContainer.querySelector('.kiwi-wrap')).toBeNull();

            // Remount cleanly without throwing or duplicating listeners
            let readyCount = 0;
            const onReady = () => {
                readyCount++;
            };
            api.on('ready', onReady);

            const secondVueApp = kiwiApp.mount(mountContainer);
            await nextTick();

            api.off('ready', onReady);
            expect(readyCount).toBe(1);
            expect(kiwiApp.isMounted()).toBe(true);
            expect(kiwiApp.getApp()).toBe(secondVueApp);
            expect(secondVueApp).not.toBe(firstVueApp);
            expect(mountContainer.querySelector('.kiwi-wrap')).not.toBeNull();
            expect(document.title).toBe('Host App Title');

            bindAppSpy.mockRestore();
        });
    });
});
