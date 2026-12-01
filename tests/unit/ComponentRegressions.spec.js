vi.mock('@/styles/main.scss', () => ({ default: {} }));
vi.mock('@/thirdparty/about.html', () => ({ default: '<div>About Kiwi</div>' }));
vi.mock('@/components/MessageList', () => ({
    default: {
        name: 'MessageListStub',
        props: ['buffer'],
        template: '<div class="kiwi-messagelist-stub" />',
    },
}));

import fs from 'fs';
import path from 'path';
import { isProxy, isReactive, markRaw, nextTick, reactive } from 'vue';
import { mount } from '@vue/test-utils';
import VueVirtualScroller from 'vue-virtual-scroller';
import state from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import GlobalApi from '@/libs/GlobalApi';
import { listenerMixin, timerMixin } from '@/libs/GlobalMixins';
import {
    rawElementDirective,
    focusDirective,
    resizeObserverDirective
} from '@/libs/Directives';
import TabbedView from '@/components/utils/TabbedView.vue';
import TabbedTab from '@/components/utils/TabbedTab.vue';
import InputText from '@/components/utils/InputText.vue';
import IrcInput from '@/components/utils/IrcInput.vue';
import InputPrompt from '@/components/utils/InputPrompt.vue';
import InputConfirm from '@/components/utils/InputConfirm.vue';
import TransitionExpand from '@/components/utils/TransitionExpand.vue';

import AwayStatusIndicator from '@/components/AwayStatusIndicator.vue';
import TypingStatusIndicator from '@/components/TypingStatusIndicator.vue';
import App from '@/components/App.vue';
import AppSettings from '@/components/AppSettings.vue';
import ControlInput from '@/components/ControlInput.vue';
import ToolEmoji from '@/components/inputtools/Emoji.vue';
import AutoComplete from '@/components/AutoComplete.vue';
import LoadingAnimation from '@/components/LoadingAnimation.vue';
import SettingsAdvanced from '@/components/SettingsAdvanced.vue';
import Personal from '@/components/startups/Personal.vue';
import Welcome from '@/components/startups/Welcome.vue';
import CustomServer from '@/components/startups/CustomServer.vue';
import KiwiBnc from '@/components/startups/KiwiBnc.vue';
import ZncLogin from '@/components/startups/ZncLogin.vue';
import Captcha from '@/components/Captcha.vue';
import ServerSelector from '@/components/ServerSelector.vue';
import SidebarAboutBuffer from '@/components/SidebarAboutBuffer.vue';
import ChannelList from '@/components/ChannelList.vue';
import UrlEmbed from '@/components/UrlEmbed.vue';
import ChannelBanlist from '@/components/ChannelBanlist.vue';
import ChannelInvitelist from '@/components/ChannelInvitelist.vue';
import ServerView from '@/components/ServerView.vue';
import ContainerHeader from '@/components/ContainerHeader.vue';
import MediaViewer from '@/components/MediaViewer.vue';
import MessageInfo from '@/components/MessageInfo.vue';
import Nicklist from '@/components/Nicklist.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import StateBrowser from '@/components/StateBrowser.vue';
import UserBox from '@/components/UserBox.vue';
import SelfUser from '@/components/SelfUser.vue';
import StateBrowserBuffer from '@/components/StateBrowserBuffer.vue';
import SidebarState from '@/components/SidebarState';
import kiwiirccom from '@/thirdparty/kiwiirccom.vue';

function createGlobalConfig(appState, extra = {}) {
    return {
        plugins: [
            ...(extra.plugins || []),
        ],
        mixins: [listenerMixin, timerMixin],
        directives: {
            rawElement: rawElementDirective,
            focus: focusDirective,
            resizeObserver: resizeObserverDirective,
        },
        components: {
            TabbedView,
            TabbedTab,
            InputText,
            IrcInput,
            InputPrompt,
            InputConfirm,
            TransitionExpand,
            ...(extra.components || {}),
        },
        mocks: {
            $state: appState,
            $t: (key) => key,
            ...(extra.mocks || {}),
        },
        stubs: {
            ...(extra.stubs || {}),
        },
    };
}

describe('Task 5.1 Non-MessageList Component Regressions (Vue 3)', () => {
    const origVersion = global.__VERSION__;
    const origCommitHash = global.__COMMITHASH__;
    let appState;
    let mountedWrappers;
    let warnSpy;
    let themeMgrSpy;
    let mockThemeMgr;
    let origExecCommand;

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

    beforeEach(() => {
        appState = state.recreate();
        appState.persistence = {
            includeBuffers: false,
            storageKey: 'kiwi-state',
            watchStateForChanges: vi.fn(),
            forgetState: vi.fn(),
        };
        mountedWrappers = [];
        origExecCommand = document.execCommand;
        document.execCommand = vi.fn();
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

        mockThemeMgr = {
            currentTheme: vi.fn(() => ({ name: 'Default', url: 'static/themes/default' })),
            setTheme: vi.fn(),
            setCustomThemeUrl: vi.fn(),
            reload: vi.fn(),
            themeVar: vi.fn(() => '0'),
        };
        themeMgrSpy = vi.spyOn(ThemeManager, 'instance').mockReturnValue(mockThemeMgr);
    });

    afterEach(async() => {
        mountedWrappers.forEach((wrapper) => {
            wrapper.unmount();
        });
        await nextTick();
        document.execCommand = origExecCommand;
        themeMgrSpy.mockRestore();

        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        warnSpy.mockRestore();
        expect(vueWarns).toEqual([]);
    });

    describe('1. AwayStatusIndicator & TypingStatusIndicator', () => {
        it('mounts AwayStatusIndicator as normal SFC, renders status classes, forwards static class, and toggles self away on click', async() => {
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            network.nick = 'alice';
            network.state = 'connected';
            network.ircClient.raw = vi.fn();
            network.ircClient.network.cap.enabled.push('away-notify');
            appState.setting('showAwayStatusIndicators', true);

            const channel = appState.addBuffer(network.id, '#general');
            appState.addMultipleUsersToBuffer(channel, [
                { user: { nick: 'alice', away: '' }, modes: [] },
                { user: { nick: 'bob', away: 'AFK' }, modes: [] },
            ]);
            const alice = appState.getUser(network.id, 'alice');
            const bob = appState.getUser(network.id, 'bob');

            const selfWrapper = trackMount(AwayStatusIndicator, {
                props: { network, user: alice },
                attrs: { class: 'kiwi-header-awaystatus' },
                global: createGlobalConfig(appState),
            });

            const span = selfWrapper.find('span.kiwi-awaystatusindicator');
            expect(span.exists()).toBe(true);
            expect(span.classes()).toContain('kiwi-header-awaystatus');
            expect(span.classes()).toContain('kiwi-awaystatusindicator--self');
            expect(span.classes()).not.toContain('kiwi-awaystatusindicator--away');
            expect(span.classes()).not.toContain('kiwi-awaystatusindicator--offline');

            await span.trigger('click');
            expect(network.ircClient.raw).toHaveBeenCalledWith('AWAY', 'Currently away');

            alice.away = 'Currently away';
            await nextTick();
            expect(span.classes()).toContain('kiwi-awaystatusindicator--away');

            await span.trigger('click');
            expect(network.ircClient.raw).toHaveBeenCalledWith('AWAY', '');

            const disabledToggleWrapper = trackMount(AwayStatusIndicator, {
                props: { network, user: alice, toggle: false },
                global: createGlobalConfig(appState),
            });
            network.ircClient.raw.mockClear();
            await disabledToggleWrapper.find('span').trigger('click');
            expect(disabledToggleWrapper.find('span').classes()).not.toContain('kiwi-awaystatusindicator--self');
            expect(network.ircClient.raw).not.toHaveBeenCalled();

            const otherWrapper = trackMount(AwayStatusIndicator, {
                props: { network, user: bob },
                global: createGlobalConfig(appState),
            });
            expect(otherWrapper.find('span').classes()).toContain('kiwi-awaystatusindicator--away');
            expect(otherWrapper.find('span').classes()).not.toContain('kiwi-awaystatusindicator--self');
        });

        it('mounts TypingStatusIndicator as normal SFC, renders typing/paused classes, and forwards static class', async() => {
            const buffer = { name: '#general' };
            const stateObj = reactive({ typing: 'active' });
            const user = {
                typingStatus: () => ({ status: stateObj.typing }),
            };

            const wrapper = trackMount(TypingStatusIndicator, {
                props: { user, buffer },
                attrs: { class: 'kiwi-custom-typing' },
                global: createGlobalConfig(appState),
            });

            const span = wrapper.find('span.kiwi-typingstatusindicator');
            expect(span.exists()).toBe(true);
            expect(span.classes()).toContain('kiwi-typing');
            expect(span.classes()).toContain('kiwi-custom-typing');
            expect(span.classes()).not.toContain('kiwi-typingstatusindicator--paused');

            stateObj.typing = 'paused';
            await nextTick();
            expect(span.classes()).toContain('kiwi-typingstatusindicator--paused');

            stateObj.typing = '';
            await nextTick();
            expect(wrapper.find('span').exists()).toBe(false);
        });
    });

    describe('2. App.vue active.component.toggle & sidebarState cleanup', () => {
        it('opens AppSettings on 1st active.component.toggle and closes it on 2nd call without proxying', async() => {
            const StartupStub = { name: 'StartupStub', template: '<div class="startup-stub" />' };
            const wrapper = trackMount(App, {
                props: { startupComponent: markRaw(StartupStub) },
                global: createGlobalConfig(appState, {
                    stubs: {
                        StateBrowser: true,
                        Container: true,
                        ControlInput: true,
                        MediaViewer: true,
                        AvatarCommon: true,
                        AppSettings: true,
                    },
                }),
            });

            wrapper.vm.startUp();
            await nextTick();

            appState.$emit('active.component.toggle', AppSettings);
            await nextTick();
            expect(wrapper.vm.activeComponent).toBe(AppSettings);
            expect(isProxy(wrapper.vm.activeComponent)).toBe(false);

            appState.$emit('active.component.toggle', AppSettings);
            await nextTick();
            expect(wrapper.vm.activeComponent).toBeNull();

            const destroySpy = vi.spyOn(wrapper.vm.sidebarState, 'destroy');
            wrapper.unmount();
            mountedWrappers.pop();
            expect(destroySpy).toHaveBeenCalledTimes(1);
        });

        it('styles #app with height: 100% in index.html and .kiwi-wrap with height: 100% in App.vue without leaking global html/body/#app rules', () => {
            const indexSource = fs.readFileSync(
                path.resolve('index.html'),
                'utf8'
            );
            expect(indexSource).toMatch(/#app\s*\{[^}]*height:\s*100%/);

            const appSource = fs.readFileSync(
                path.resolve('src/components/App.vue'),
                'utf8'
            );
            const styleMatch = appSource.match(/<style[^>]*>([\s\S]*?)<\/style>/);
            expect(styleMatch).not.toBeNull();
            expect(styleMatch[1]).toMatch(/\.kiwi-wrap\s*\{[^}]*height:\s*100%/);
            expect(styleMatch[1]).not.toMatch(/(?:^|\n)\s*(?:html|body|#app)\s*[,{]/);
        });
    });

    describe('3. ControlInput.vue toggleInputTool & computed self', () => {
        it('opens and closes active_tool on repeated toggleInputTool calls and keeps tool/ircinput unproxied', async() => {
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            network.nick = 'alice';
            network.state = 'connected';
            const buffer = appState.addBuffer(network.id, '#general');
            appState.setActiveBuffer(network.id, '#general');
            const sidebarState = new SidebarState();

            const wrapper = trackMount(ControlInput, {
                props: { network, buffer, sidebarState },
                global: createGlobalConfig(appState, {
                    stubs: {
                        AutoComplete: true,
                        SelfUser: true,
                        AwayStatusIndicator: true,
                        TypingUsersList: true,
                    },
                }),
            });

            expect(wrapper.vm.$data.self).toBeUndefined();
            expect(wrapper.vm.self).toBe(wrapper.vm);

            wrapper.vm.toggleInputTool(ToolEmoji);
            await nextTick();
            expect(wrapper.vm.active_tool).toBe(ToolEmoji);
            expect(isProxy(wrapper.vm.active_tool)).toBe(false);
            expect(isProxy(wrapper.vm.active_tool_props.ircinput)).toBe(false);

            wrapper.vm.toggleInputTool(ToolEmoji);
            await nextTick();
            expect(wrapper.vm.active_tool).toBeNull();

            sidebarState.destroy();
        });
    });

    describe('4. AutoComplete.vue click emit & frozen items safety', () => {
        it('emits click exactly once with (value, originalItem) and does not mutate frozen items', async() => {
            const item1 = Object.freeze({ text: 'alice', type: 'user' });
            const item2 = Object.freeze({ text: 'alex', value: 'alex_val', type: 'user' });
            const items = Object.freeze([item1, item2]);

            const onClick = vi.fn();
            const onSelected = vi.fn();
            const Host = {
                components: { AutoComplete },
                data() {
                    return { items };
                },
                methods: {
                    onClick,
                    onSelected,
                },
                template: `
                    <auto-complete
                        :items="items"
                        filter="al"
                        @click="onClick"
                        @selected="onSelected"
                    />
                `,
            };

            const wrapper = trackMount(Host, {
                global: createGlobalConfig(appState),
            });

            const renderedItems = wrapper.findAll('.kiwi-autocomplete-item');
            expect(renderedItems).toHaveLength(2);

            // Click the second item (idx 1) to verify both custom value and non-zero idx selection
            await renderedItems[1].trigger('click');

            expect(onClick).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledWith('alex_val', item2);
            expect(onClick.mock.calls[0][0]).not.toBeInstanceOf(Event);
            expect(onSelected).toHaveBeenCalledWith('alex_val', item2);
            expect('idx' in item1).toBe(false);
            expect('idx' in item2).toBe(false);
        });
    });

    describe('5. LoadingAnimation.vue non-proxied CanvasRenderingContext2D & RAF cleanup', () => {
        it('draws without Illegal invocation on strict CanvasRenderingContext2D and cancels animation frame on unmount', () => {
            const origGetContext = HTMLCanvasElement.prototype.getContext;
            const origRAF = window.requestAnimationFrame;
            const origCancelRAF = window.cancelAnimationFrame;

            const rawCtx = {};
            const guardReceiver = (fn) => function checked(...args) {
                if (this !== rawCtx) {
                    throw new TypeError('Illegal invocation');
                }
                return fn.apply(this, args);
            };
            rawCtx.clearRect = vi.fn(guardReceiver(() => {}));
            rawCtx.drawImage = vi.fn(guardReceiver(() => {}));
            rawCtx.fillText = vi.fn(guardReceiver(() => {}));
            Object.defineProperty(rawCtx, 'globalCompositeOperation', {
                get: guardReceiver(() => 'source-over'),
                set: guardReceiver(() => {}),
                enumerable: true,
                configurable: true,
            });
            Object.defineProperty(rawCtx, 'fillStyle', {
                get: guardReceiver(() => '#000'),
                set: guardReceiver(() => {}),
                enumerable: true,
                configurable: true,
            });
            Object.defineProperty(rawCtx, 'font', {
                get: guardReceiver(() => ''),
                set: guardReceiver(() => {}),
                enumerable: true,
                configurable: true,
            });
            Object.defineProperty(rawCtx, 'globalAlpha', {
                get: guardReceiver(() => 1),
                set: guardReceiver(() => {}),
                enumerable: true,
                configurable: true,
            });

            HTMLCanvasElement.prototype.getContext = vi.fn(() => rawCtx);
            window.requestAnimationFrame = vi.fn(() => 42);
            window.cancelAnimationFrame = vi.fn();

            try {
                const wrapper = trackMount(LoadingAnimation, {
                    global: createGlobalConfig(appState),
                });

                expect(isProxy(wrapper.vm.x)).toBe(false);
                expect(wrapper.vm.x).toBe(rawCtx);

                expect(() => wrapper.vm.logo.onload()).not.toThrow();
                expect(rawCtx.clearRect).toHaveBeenCalledTimes(1);
                expect(rawCtx.drawImage).toHaveBeenCalledTimes(3);
                expect(window.requestAnimationFrame).toHaveBeenCalledWith(wrapper.vm.draw);

                wrapper.unmount();
                mountedWrappers.pop();
                expect(window.cancelAnimationFrame).toHaveBeenCalledWith(42);
            } finally {
                HTMLCanvasElement.prototype.getContext = origGetContext;
                window.requestAnimationFrame = origRAF;
                window.cancelAnimationFrame = origCancelRAF;
            }
        });
    });

    describe('6. AppSettings.vue theme listener teardown on unmount', () => {
        it('registers theme listeners and removes them cleanly on unmount without hook:destroy', async() => {
            const wrapper = trackMount(AppSettings, {
                global: createGlobalConfig(appState, {
                    stubs: {
                        SettingsAliases: true,
                        SettingsAdvanced: true,
                    },
                }),
            });

            mockThemeMgr.currentTheme.mockReturnValue({ name: 'Dark', url: 'static/themes/dark' });
            appState.$emit('theme.change');
            await nextTick();
            expect(wrapper.vm.theme).toBe('Dark');

            wrapper.unmount();
            mountedWrappers.pop();

            mockThemeMgr.currentTheme.mockClear();
            expect(() => appState.$emit('theme.change')).not.toThrow();
            expect(() => appState.$emit('theme.failed')).not.toThrow();
            expect(mockThemeMgr.currentTheme).not.toHaveBeenCalled();
        });
    });

    describe('7. SettingsAdvanced.vue @keydown.enter blur & template keys', () => {
        it('blurs number and text inputs on Enter keydown', async() => {
            const wrapper = trackMount(SettingsAdvanced, {
                global: createGlobalConfig(appState),
            });

            const numberInput = wrapper.find('input[type="number"]');
            const textInput = wrapper.find('.kiwi-settings-advanced-value input:not([type])');
            expect(numberInput.exists()).toBe(true);
            expect(textInput.exists()).toBe(true);

            const numBlurSpy = vi.spyOn(numberInput.element, 'blur');
            const textBlurSpy = vi.spyOn(textInput.element, 'blur');

            await numberInput.trigger('keydown.enter');
            await textInput.trigger('keydown.enter');

            expect(numBlurSpy).toHaveBeenCalledTimes(1);
            expect(textBlurSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe('8. Personal.vue & kiwiirccom.vue fallbackComponent', () => {
        it('emits valid markRaw Vue component definition (not Object) from Personal.vue', async() => {
            window.location.hash = '';
            const wrapper = trackMount(Personal, {
                global: createGlobalConfig(appState),
            });
            await nextTick();

            const startEvents = wrapper.emitted('start');
            expect(startEvents).toBeTruthy();
            const fallback = startEvents[0][0].fallbackComponent;
            expect(fallback).not.toBe(Object);
            expect(typeof fallback).toBe('object');
            expect(typeof fallback.render).toBe('function');
            expect(fallback.methods.init).toBe(Personal.methods.init);
            expect(isReactive(reactive({ c: fallback }).c)).toBe(false);
        });

        it('emits valid markRaw Vue component definition (not Object) from kiwiirccom.vue', async() => {
            const wrapper = trackMount(kiwiirccom, {
                global: createGlobalConfig(appState),
            });
            await nextTick();

            const startEvents = wrapper.emitted('start');
            expect(startEvents).toBeTruthy();
            const fallback = startEvents[0][0].fallbackComponent;
            expect(fallback).not.toBe(Object);
            expect(typeof fallback).toBe('object');
            expect(typeof fallback.render).toBe('function');
            expect(fallback.methods.init).toBe(kiwiirccom.methods.init);
            expect(isReactive(reactive({ c: fallback }).c)).toBe(false);
        });
    });

    describe('9. Welcome.vue + CommonLayout.vue start emission & other startups', () => {
        it('layout.close() emits start upward without falling through to CommonLayout root DOM element', async() => {
            const onStart = vi.fn();
            const Host = {
                components: { Welcome },
                methods: { onStart },
                template: '<welcome ref="welcome" @start="onStart" />',
            };

            const wrapper = trackMount(Host, {
                global: createGlobalConfig(appState, {
                    stubs: {
                        Captcha: true,
                    },
                }),
            });

            const commonLayout = wrapper.vm.$refs.welcome.$refs.layout;
            // Verify onStart did NOT fall through onto CommonLayout's root DOM attrs
            expect(commonLayout.$attrs.onStart).toBeUndefined();

            // Dispatching a native DOM 'start' event on CommonLayout root must NOT trigger onStart
            commonLayout.$el.dispatchEvent(new Event('start'));
            expect(onStart).not.toHaveBeenCalled();

            // Triggering layout.close() + transitionend emits Vue 'start' upward to Host
            commonLayout.close();
            commonLayout.$el.dispatchEvent(new Event('transitionend'));
            await nextTick();

            expect(onStart).toHaveBeenCalledTimes(1);
            expect(appState.persistence.watchStateForChanges).toHaveBeenCalledTimes(1);
        });

        it('declares emits: [start] on CustomServer, KiwiBnc, ZncLogin and avoids window.test & KiwiBnc strict-mode crash', () => {
            expect(CustomServer.emits).toContain('start');
            expect(KiwiBnc.emits).toContain('start');
            expect(ZncLogin.emits).toContain('start');

            delete window.test;
            const zncWrapper = trackMount(ZncLogin, {
                global: createGlobalConfig(appState),
            });
            expect(window.test).toBeUndefined();
            zncWrapper.unmount();
            mountedWrappers.pop();

            const bncWrapper = trackMount(KiwiBnc, {
                global: createGlobalConfig(appState),
            });
            const bncNet = {
                ircClient: {
                    raw: vi.fn(),
                    bnc: {
                        addNetwork: vi.fn(),
                        saveNetwork: vi.fn(),
                        removeNetwork: vi.fn(),
                        closeBuffer: vi.fn(),
                    },
                },
            };
            const net = appState.addNetwork('freenode', 'nick1', {
                server: 'irc.example.com',
            });
            net.nick = 'nick1';
            net.connection.bncname = 'freenode';
            expect(() => bncWrapper.vm.monitorNetworkChanges(bncNet, [])).not.toThrow();

            // Unmount KiwiBnc and confirm session-scoped listeners still work without touching unmounted vm
            bncWrapper.unmount();
            mountedWrappers.pop();

            net.nick = 'nick2';
            expect(() => appState.$emit('network.connecting', { network: net })).not.toThrow();
            expect(bncNet.ircClient.bnc.saveNetwork).toHaveBeenCalledWith('freenode', expect.objectContaining({ nick: 'nick2' }));
        });
    });

    describe('10. Captcha.vue non-proxied URL construction & usage', () => {
        it('constructs URL in created() and calls searchParams / toString() without Proxy(URL) TypeError', () => {
            appState.settings.startupOptions.captchaUrl = 'https://example.com/captcha/api.js';
            const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((el) => el);

            try {
                const wrapper = trackMount(Captcha, {
                    props: { network: null },
                    global: createGlobalConfig(appState),
                });

                expect(wrapper.vm.captchaUrl).toBeInstanceOf(URL);
                expect(isProxy(wrapper.vm.captchaUrl)).toBe(false);
                expect(wrapper.vm.captchaUrl.searchParams.get('onload')).toBe('captchaLoaded');
                expect(wrapper.vm.captchaUrl.searchParams.get('render')).toBe('explicit');

                expect(() => wrapper.vm.loadCaptcha()).not.toThrow();
                expect(appendSpy).toHaveBeenCalledTimes(1);
                const scriptEl = appendSpy.mock.calls[0][0];
                expect(scriptEl.src).toBe('https://example.com/captcha/api.js?onload=captchaLoaded&render=explicit');
            } finally {
                appendSpy.mockRestore();
            }
        });
    });

    describe('11. ServerSelector, SidebarAboutBuffer, ChannelList, UrlEmbed & misc SFCs', () => {
        it('ServerSelector imports presetNetworks without $set, has valid default connection prop, and emits selected', async() => {
            appState.setSetting('settings.presetNetworks', ['TestNet|irc.example.com:+6697']);
            const wrapper = trackMount(ServerSelector, {
                global: createGlobalConfig(appState),
            });

            expect(wrapper.vm.connection).toEqual({});
            expect(wrapper.vm.presetNetworks).toHaveLength(1);
            expect(wrapper.vm.presetNetworks[0].server).toBe('irc.example.com');

            wrapper.vm.presetServer = 0;
            await nextTick();
            expect(wrapper.emitted('selected')).toEqual([[0]]);
        });

        it('SidebarAboutBuffer toggles closedSections reactively without $set and exposes computed self', async() => {
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            const buffer = appState.addBuffer(network.id, '#general');
            const sidebarState = new SidebarState();

            const wrapper = trackMount(SidebarAboutBuffer, {
                props: { network, buffer, sidebarState },
                global: createGlobalConfig(appState, {
                    stubs: {
                        AutoComplete: true,
                    },
                }),
            });

            expect(wrapper.vm.$data.self).toBeUndefined();
            expect(wrapper.vm.self).toBe(wrapper.vm);

            const aboutSection = wrapper.findAll('.kiwi-aboutbuffer-section')[0];
            expect(aboutSection.classes()).not.toContain('kiwi-aboutbuffer-section--closed');

            wrapper.vm.toggleSection('about');
            await nextTick();
            expect(aboutSection.classes()).toContain('kiwi-aboutbuffer-section--closed');

            wrapper.vm.toggleSection('about');
            await nextTick();
            expect(aboutSection.classes()).not.toContain('kiwi-aboutbuffer-section--closed');

            sidebarState.destroy();
        });

        it('ChannelList reacts to network.channel_list = markRaw(...) and triggers watch on list', async() => {
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            const wrapper = trackMount(ChannelList, {
                props: { network },
                global: createGlobalConfig(appState),
            });

            const listWatchSpy = vi.fn();
            const unwatch = wrapper.vm.$watch('list', listWatchSpy);

            expect(wrapper.findAll('.kiwi-channellist-grid')).toHaveLength(0);

            network.channel_list_state = 'updated';
            network.channel_list = markRaw([
                { channel: '#kiwiirc', num_users: 42, topic: 'Welcome' },
                { channel: '#vue3', num_users: 100, topic: 'Vue 3 migration' },
            ]);
            await nextTick();

            expect(listWatchSpy).toHaveBeenCalledTimes(1);
            const rows = wrapper.findAll('.kiwi-channellist-grid');
            expect(rows).toHaveLength(2);
            expect(rows[0].find('.kiwi-channellist-name').text()).toBe('#vue3');
            expect(rows[1].find('.kiwi-channellist-name').text()).toBe('#kiwiirc');

            unwatch();
        });

        it('UrlEmbed keeps embedlyObject non-proxied and cleans up on unmount', async() => {
            const origEmbedly = window.embedly;
            const rawCard = {
                on: vi.fn(),
                remove: vi.fn(),
            };
            window.embedly = vi.fn(() => rawCard);

            try {
                const wrapper = trackMount(UrlEmbed, {
                    props: { url: 'https://example.com', showPin: false },
                    global: createGlobalConfig(appState),
                });
                await nextTick();

                expect(wrapper.vm.embedlyObject).toBe(rawCard);
                expect(isProxy(wrapper.vm.embedlyObject)).toBe(false);
                expect(wrapper.emitted('setHeight')).toEqual([['auto']]);
                expect(wrapper.emitted('setMaxHeight')).toEqual([['54%']]);

                wrapper.unmount();
                mountedWrappers.pop();
                expect(rawCard.remove).toHaveBeenCalledTimes(1);
            } finally {
                window.embedly = origEmbedly;
            }
        });

        it('verifies emits, computed self, and v-bind precedence on migrated plugin/table/view SFCs', async() => {
            expect(MediaViewer.emits).toEqual(expect.arrayContaining(['pin', 'close']));
            expect(SelfUser.emits).toContain('close');
            expect(StateBrowserBuffer.emits).toContain('selected');
            expect(ServerView.watch?.networkConnected).toBeUndefined();

            // Verify ChannelBanlist and ChannelInvitelist render template v-for cleanly
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            network.nick = 'alice';
            network.state = 'connected';
            network.ircClient.banlist = vi.fn((chan, cb) => cb({
                channel: chan,
                bans: [{ banned: '*!*@bad.host', banned_by: 'op', banned_at: 1700000000 }],
            }));
            network.ircClient.inviteList = vi.fn((chan, cb) => cb({
                channel: chan,
                invites: [{ invited: '*!*@friend.host', invited_by: 'op', invited_at: 1700000000 }],
            }));
            const buffer = appState.addBuffer(network.id, '#general');

            const banWrapper = trackMount(ChannelBanlist, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });
            expect(banWrapper.findAll('.kiwi-sidebar-settings-access-mask')).toHaveLength(1);

            const inviteWrapper = trackMount(ChannelInvitelist, {
                props: { buffer },
                global: createGlobalConfig(appState),
            });
            expect(inviteWrapper.findAll('.kiwi-sidebar-settings-access-mask')).toHaveLength(1);

            // Verify v-bind before :plugin-props so explicit :plugin-props wins over plugin.props.pluginProps
            const api = GlobalApi.singleton();
            const origChannelPlugins = api.channelHeaderPlugins.slice();
            const PluginProbe = {
                props: ['pluginProps', 'customProp'],
                template: '<div class="plugin-probe" />',
            };
            api.channelHeaderPlugins.push({
                id: 9999,
                component: markRaw(PluginProbe),
                props: { pluginProps: { hijacked: true }, customProp: 'hello' },
            });
            buffer.joined = true;
            const sidebarState = new SidebarState();
            try {
                const headerWrapper = trackMount(ContainerHeader, {
                    props: { buffer, sidebarState },
                    global: createGlobalConfig(appState, {
                        stubs: { AwayStatusIndicator: true },
                    }),
                });
                const probe = headerWrapper.findComponent(PluginProbe);
                expect(probe.exists()).toBe(true);
                expect(probe.props('customProp')).toBe('hello');
                const containerHeaderProxy = headerWrapper.vm.$.proxy;
                expect(probe.props('pluginProps').containerheader).toBe(containerHeaderProxy);
                expect(probe.props('pluginProps').hijacked).toBeUndefined();
                expect(headerWrapper.vm.$data.self).toBeUndefined();
                expect(headerWrapper.vm.self).toBe(containerHeaderProxy);
            } finally {
                api.channelHeaderPlugins.splice(0, api.channelHeaderPlugins.length, ...origChannelPlugins);
                sidebarState.destroy();
            }

            // Confirm computed self on Nicklist, StateBrowser, UserBox, and v-bind order on MessageInfo
            expect(typeof Nicklist.computed.self).toBe('function');
            expect(typeof StateBrowser.computed.self).toBe('function');
            expect(typeof UserBox.computed.self).toBe('function');
            expect(MessageInfo).toBeDefined();
        });
    });

    describe('12. Nicklist.vue (RecycleScroller) with 500 users, sorting, and filtering', () => {
        it('mounts with VueVirtualScroller and 500 UserState objects, sorts by prefix/away/nick, and filters cleanly', async() => {
            const network = appState.addNetwork('TestNet', 'selfnick', { server: 'irc.example.com' });
            network.nick = 'selfnick';
            network.state = 'connected';
            network.ircClient.network.options.PREFIX = [
                { symbol: '@', mode: 'o' },
                { symbol: '+', mode: 'v' },
            ];
            appState.setting('nicklistGroupAway', true);

            const buffer = appState.addBuffer(network.id, '#bigchan');
            const sidebarState = new SidebarState();

            const usersToAdd = [
                // Ops (online and away, added out of alphabetical order)
                { user: { nick: 'op_charlie', away: 'AFK' }, modes: ['o'] },
                { user: { nick: 'op_bob', away: '' }, modes: ['o'] },
                { user: { nick: 'op_alice', away: '' }, modes: ['o'] },
                // Voices (online and away)
                { user: { nick: 'voice_zoe', away: 'Lunch' }, modes: ['v'] },
                { user: { nick: 'voice_ben', away: '' }, modes: ['v'] },
                { user: { nick: 'voice_amy', away: '' }, modes: ['v'] },
                // Regular users (distinct online and away markers)
                { user: { nick: 'z_away_user', away: 'Sleeping' }, modes: [] },
                { user: { nick: 'a_online_user', away: '' }, modes: [] },
                { user: { nick: 'special_needle_away', away: 'BRB' }, modes: [] },
                { user: { nick: 'special_needle_online', away: '' }, modes: [] },
            ];

            // Fill remaining 490 users to reach 500 total UserState objects
            for (let i = 0; i < 490; i++) {
                const padded = String(i).padStart(3, '0');
                const isAway = i % 5 === 0;
                usersToAdd.push({
                    user: {
                        nick: `member_${padded}`,
                        away: isAway ? 'Away' : '',
                    },
                    modes: [],
                });
            }

            expect(usersToAdd).toHaveLength(500);
            appState.addMultipleUsersToBuffer(buffer, usersToAdd);

            const wrapper = trackMount(Nicklist, {
                props: { network, buffer, sidebarState },
                global: createGlobalConfig(appState, {
                    plugins: [VueVirtualScroller],
                }),
            });
            await nextTick();

            expect(wrapper.find('.vue-recycle-scroller').exists()).toBe(true);
            expect(wrapper.vm.allUsersCount).toBe(500);

            const sortedNicks = wrapper.vm.sortedUsers.map((u) => u.nick);
            expect(sortedNicks).toHaveLength(500);

            // Ops first (online alphabetical, then away), then voices (online alphabetical, then away)
            expect(sortedNicks.slice(0, 6)).toEqual([
                'op_alice',
                'op_bob',
                'op_charlie',
                'voice_amy',
                'voice_ben',
                'voice_zoe',
            ]);

            // Online regular users come before away regular users
            const onlineIdx = sortedNicks.indexOf('a_online_user');
            const needleOnlineIdx = sortedNicks.indexOf('special_needle_online');
            const needleAwayIdx = sortedNicks.indexOf('special_needle_away');
            const awayIdx = sortedNicks.indexOf('z_away_user');
            expect(onlineIdx).toBe(6);
            expect(needleOnlineIdx).toBeGreaterThan(onlineIdx);
            expect(needleAwayIdx).toBeGreaterThan(needleOnlineIdx);
            expect(awayIdx).toBe(499);

            // Open filter and type a filter query
            await wrapper.find('.kiwi-nicklist-filter').trigger('click');
            await nextTick();
            expect(wrapper.classes()).toContain('kiwi-nicklist--filtering');

            const filterInput = wrapper.find('.kiwi-nicklist-filter input');
            await filterInput.setValue('special_needle');
            await nextTick();

            expect(wrapper.vm.sortedUsers.map((u) => u.nick)).toEqual([
                'special_needle_online',
                'special_needle_away',
            ]);
            expect(wrapper.find('.kiwi-nicklist-usercount').text()).toBe('2');

            // Filter by ops prefix
            await filterInput.setValue('op_');
            await nextTick();
            expect(wrapper.vm.sortedUsers.map((u) => u.nick)).toEqual([
                'op_alice',
                'op_bob',
                'op_charlie',
            ]);

            // Close filter restores all 500 users
            await wrapper.find('.kiwi-nicklist-filter').trigger('click');
            await nextTick();
            expect(wrapper.vm.userFilter).toBe('');
            expect(wrapper.vm.sortedUsers).toHaveLength(500);

            sidebarState.destroy();
        });
    });

    describe('13. UserAvatar.vue initials, image error fallback, and away indicator', () => {
        it('renders initials from message/user props, handles image error fallback with user.avatar.failed, and renders away indicator', async() => {
            const network = appState.addNetwork('TestNet', 'alice', { server: 'irc.example.com' });
            network.nick = 'alice';
            network.state = 'connected';
            network.ircClient.raw = vi.fn();
            network.ircClient.network.cap.enabled.push('away-notify');
            appState.setting('showAwayStatusIndicators', true);
            appState.setting('avatars.initials_length', 2);

            const channel = appState.addBuffer(network.id, '#general');
            appState.addMultipleUsersToBuffer(channel, [
                { user: { nick: 'alice', away: '' }, modes: [] },
            ]);
            const alice = appState.getUser(network.id, 'alice');

            // 1. Initials rendering when no image is set, preferring message.nick over user.nick
            const initialsWrapper = trackMount(UserAvatar, {
                props: {
                    user: alice,
                    network,
                    message: { nick: 'Zelda' },
                    allowToggle: true,
                },
                global: createGlobalConfig(appState),
            });

            expect(initialsWrapper.find('svg.kiwi-avatar').exists()).toBe(true);
            expect(initialsWrapper.find('text.kiwi-avatar-initials').text()).toBe('ZE');
            expect(initialsWrapper.find('image.kiwi-avatar-image').exists()).toBe(false);

            // Away status circle is shown and toggles AWAY command on click
            const statusCircle = initialsWrapper.find('circle.kiwi-avatar-status');
            expect(statusCircle.exists()).toBe(true);
            expect(statusCircle.classes()).toContain('kiwi-avatar-status--toggle');
            expect(statusCircle.classes()).not.toContain('kiwi-avatar-status--away');

            await statusCircle.trigger('click');
            expect(network.ircClient.raw).toHaveBeenCalledWith('AWAY', 'Currently away');

            alice.away = 'Currently away';
            await nextTick();
            expect(statusCircle.classes()).toContain('kiwi-avatar-status--away');

            await statusCircle.trigger('click');
            expect(network.ircClient.raw).toHaveBeenCalledWith('AWAY', '');

            // 2. Image rendering and error fallback emitting user.avatar.failed
            alice.away = '';
            alice.avatar.small = 'https://example.com/alice-small.png';
            alice.avatar.large = '';

            const failedSpy = vi.fn();
            appState.$on('user.avatar.failed', failedSpy);

            const imgWrapper = trackMount(UserAvatar, {
                props: {
                    user: alice,
                    network,
                    size: 'small',
                },
                global: createGlobalConfig(appState),
            });
            await nextTick();

            const imgEl = imgWrapper.find('image.kiwi-avatar-image');
            expect(imgEl.exists()).toBe(true);
            expect(imgEl.attributes('href')).toBe('https://example.com/alice-small.png');
            expect(imgWrapper.find('text.kiwi-avatar-initials').exists()).toBe(false);

            // Trigger image error -> clears avatar.small, emits user.avatar.failed, falls back to initials
            await imgEl.trigger('error');
            await nextTick();

            expect(alice.avatar.small).toBe('');
            expect(failedSpy).toHaveBeenCalledTimes(1);
            expect(failedSpy).toHaveBeenCalledWith({
                user: alice,
                network,
                failed: 'https://example.com/alice-small.png',
            });
            expect(imgWrapper.find('image.kiwi-avatar-image').exists()).toBe(false);
            expect(imgWrapper.find('text.kiwi-avatar-initials').text()).toBe('AL');

            appState.$off('user.avatar.failed', failedSpy);
        });
    });
});
