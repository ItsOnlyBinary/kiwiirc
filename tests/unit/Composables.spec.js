import { defineComponent, effectScope, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import EventEmitter from 'eventemitter3';
import i18next from 'i18next';

import getState from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import * as composables from '@/composables';
import useStateDefault, { useState } from '@/composables/useState';
import useListenerDefault, { useListener } from '@/composables/useListener';
import useTimerDefault, { useTimer } from '@/composables/useTimer';
import useThemeDefault, { useTheme } from '@/composables/useTheme';
import useI18nDefault, { useI18n } from '@/composables/useI18n';
import useLayoutDefault, { useLayout } from '@/composables/useLayout';

describe('Vue 3 Composables', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe('barrel and default exports', () => {
        it('exports all 6 composables from src/composables/index.js', () => {
            expect(composables.useState).toBe(useState);
            expect(composables.useListener).toBe(useListener);
            expect(composables.useTimer).toBe(useTimer);
            expect(composables.useTheme).toBe(useTheme);
            expect(composables.useI18n).toBe(useI18n);
            expect(composables.useLayout).toBe(useLayout);
            expect(Object.keys(composables).sort()).toEqual([
                'useI18n',
                'useLayout',
                'useListener',
                'useState',
                'useTheme',
                'useTimer',
            ]);
        });

        it('provides matching default exports for kiwi.require compatibility', () => {
            expect(useStateDefault).toBe(useState);
            expect(useListenerDefault).toBe(useListener);
            expect(useTimerDefault).toBe(useTimer);
            expect(useThemeDefault).toBe(useTheme);
            expect(useI18nDefault).toBe(useI18n);
            expect(useLayoutDefault).toBe(useLayout);
        });
    });

    describe('useState', () => {
        it('returns the current singleton reactive state and reflects state.recreate()', async() => {
            const state1 = getState.recreate();
            expect(useState()).toBe(state1);

            const Comp = defineComponent({
                setup() {
                    const state = useState();
                    return { state };
                },
                template: '<div>{{ state.connection.status }}</div>',
            });

            const wrapper = mount(Comp);
            expect(wrapper.text()).toBe('connected');

            state1.connection.status = 'disconnected';
            await nextTick();
            expect(wrapper.text()).toBe('disconnected');
            wrapper.unmount();

            const state2 = getState.recreate();
            expect(state2).not.toBe(state1);
            expect(useState()).toBe(state2);
        });
    });

    describe('useListener', () => {
        it('supports DOM EventTarget with optional options and idempotent off()', () => {
            const target = new EventTarget();
            const addSpy = vi.spyOn(target, 'addEventListener');
            const removeSpy = vi.spyOn(target, 'removeEventListener');
            const handler = vi.fn();
            const options = { capture: true };

            const scope = effectScope();
            let off;
            scope.run(() => {
                const { listen } = useListener();
                off = listen(target, 'ping', handler, options);
            });

            expect(addSpy).toHaveBeenCalledWith('ping', handler, options);

            target.dispatchEvent(new Event('ping'));
            expect(handler).toHaveBeenCalledTimes(1);

            off();
            off();
            expect(removeSpy).toHaveBeenCalledTimes(1);
            expect(removeSpy).toHaveBeenCalledWith('ping', handler, options);

            target.dispatchEvent(new Event('ping'));
            expect(handler).toHaveBeenCalledTimes(1);

            scope.stop();
        });

        it('supports EventEmitter listen and listenOnce with manual cancel before fire', () => {
            const emitter = new EventEmitter();
            const onHandler = vi.fn();
            const onceHandler = vi.fn();
            const cancelledOnceHandler = vi.fn();

            const scope = effectScope();
            let offOn;
            let offOnce;
            let offCancelled;

            scope.run(() => {
                const { listen, listenOnce } = useListener();
                offOn = listen(emitter, 'msg', onHandler);
                offOnce = listenOnce(emitter, 'one', onceHandler);
                offCancelled = listenOnce(emitter, 'cancel', cancelledOnceHandler);
            });

            emitter.emit('msg', 'a');
            emitter.emit('msg', 'b');
            expect(onHandler).toHaveBeenCalledTimes(2);
            expect(onHandler).toHaveBeenLastCalledWith('b');

            offOn();
            offOn();
            emitter.emit('msg', 'c');
            expect(onHandler).toHaveBeenCalledTimes(2);

            emitter.emit('one', 1);
            emitter.emit('one', 2);
            expect(onceHandler).toHaveBeenCalledTimes(1);
            expect(onceHandler).toHaveBeenCalledWith(1);
            offOnce();

            offCancelled();
            offCancelled();
            emitter.emit('cancel', 'nope');
            expect(cancelledOnceHandler).not.toHaveBeenCalled();

            scope.stop();
        });

        it('supports Kiwi state ($on/$once/$off) and DOM listenOnce', () => {
            const state = getState.recreate();
            const target = new EventTarget();
            const stateHandler = vi.fn();
            const stateOnceHandler = vi.fn();
            const domOnceHandler = vi.fn();
            const domCancelledOnce = vi.fn();

            const scope = effectScope();
            let cancelDom;
            scope.run(() => {
                const { listen, listenOnce } = useListener();
                listen(state, 'custom.event', stateHandler);
                listenOnce(state, 'custom.once', stateOnceHandler);
                listenOnce(target, 'boom', domOnceHandler);
                cancelDom = listenOnce(target, 'never', domCancelledOnce, { capture: true });
            });

            state.$emit('custom.event', 'first');
            state.$emit('custom.once', 'only');
            state.$emit('custom.once', 'second');
            target.dispatchEvent(new Event('boom'));
            target.dispatchEvent(new Event('boom'));

            cancelDom();
            target.dispatchEvent(new Event('never'));

            expect(stateHandler).toHaveBeenCalledTimes(1);
            expect(stateOnceHandler).toHaveBeenCalledTimes(1);
            expect(domOnceHandler).toHaveBeenCalledTimes(1);
            expect(domCancelledOnce).not.toHaveBeenCalled();

            scope.stop();

            state.$emit('custom.event', 'after-stop');
            expect(stateHandler).toHaveBeenCalledTimes(1);
        });

        it('auto-cleans all active listeners on component unmount and effectScope.stop()', () => {
            const target = new EventTarget();
            const emitter = new EventEmitter();
            const state = getState.recreate();

            const domFn = vi.fn();
            const emitterFn = vi.fn();
            const stateFn = vi.fn();
            const pendingOnceFn = vi.fn();

            const Comp = defineComponent({
                setup() {
                    const { listen, listenOnce } = useListener();
                    listen(target, 'ev', domFn);
                    listen(emitter, 'ev', emitterFn);
                    listen(state, 'ev', stateFn);
                    listenOnce(emitter, 'later', pendingOnceFn);
                    return {};
                },
                template: '<div />',
            });

            const wrapper = mount(Comp);
            target.dispatchEvent(new Event('ev'));
            emitter.emit('ev');
            state.$emit('ev');
            expect(domFn).toHaveBeenCalledTimes(1);
            expect(emitterFn).toHaveBeenCalledTimes(1);
            expect(stateFn).toHaveBeenCalledTimes(1);

            wrapper.unmount();

            target.dispatchEvent(new Event('ev'));
            emitter.emit('ev');
            state.$emit('ev');
            emitter.emit('later');

            expect(domFn).toHaveBeenCalledTimes(1);
            expect(emitterFn).toHaveBeenCalledTimes(1);
            expect(stateFn).toHaveBeenCalledTimes(1);
            expect(pendingOnceFn).not.toHaveBeenCalled();
        });

        it('does not warn when called outside a Vue scope', () => {
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const emitter = new EventEmitter();
            const fn = vi.fn();

            const { listen } = useListener();
            const off = listen(emitter, 'test', fn);
            emitter.emit('test');
            off();

            expect(fn).toHaveBeenCalledTimes(1);
            expect(warnSpy).not.toHaveBeenCalled();
        });
    });

    describe('useTimer', () => {
        it('executes setTimeout/setInterval and returns accurate clearTimeout/clearInterval booleans', () => {
            vi.useFakeTimers();

            const timeoutCb = vi.fn();
            const intervalCb = vi.fn();
            const cancelledTimeoutCb = vi.fn();

            const scope = effectScope();
            let api;
            scope.run(() => {
                api = useTimer();
            });

            const t1 = api.setTimeout(timeoutCb, 100, 'arg1');
            const t2 = api.setTimeout(cancelledTimeoutCb, 200);
            const i1 = api.setInterval(intervalCb, 50, 'tick');

            expect(api.clearTimeout(t2)).toBe(true);
            expect(api.clearTimeout(t2)).toBe(false);
            expect(api.clearTimeout(999999)).toBe(false);

            vi.advanceTimersByTime(125);
            expect(timeoutCb).toHaveBeenCalledTimes(1);
            expect(timeoutCb).toHaveBeenCalledWith('arg1');
            expect(cancelledTimeoutCb).not.toHaveBeenCalled();
            expect(intervalCb).toHaveBeenCalledTimes(2);
            expect(intervalCb).toHaveBeenCalledWith('tick');

            // t1 already fired naturally so it was removed from tracking
            expect(api.clearTimeout(t1)).toBe(false);

            expect(api.clearInterval(i1)).toBe(true);
            expect(api.clearInterval(i1)).toBe(false);

            vi.advanceTimersByTime(200);
            expect(intervalCb).toHaveBeenCalledTimes(2);

            scope.stop();
        });

        it('cleans up pending timeouts and intervals on component unmount', () => {
            vi.useFakeTimers();

            const timeoutCb = vi.fn();
            const intervalCb = vi.fn();

            const Comp = defineComponent({
                setup() {
                    const { setTimeout, setInterval } = useTimer();
                    setTimeout(timeoutCb, 100);
                    setInterval(intervalCb, 40);
                    return {};
                },
                template: '<div />',
            });

            const wrapper = mount(Comp);
            vi.advanceTimersByTime(50);
            expect(intervalCb).toHaveBeenCalledTimes(1);
            expect(timeoutCb).not.toHaveBeenCalled();

            wrapper.unmount();
            vi.advanceTimersByTime(500);
            expect(intervalCb).toHaveBeenCalledTimes(1);
            expect(timeoutCb).not.toHaveBeenCalled();
        });

        it('cleans up pending timeouts and intervals on effectScope.stop()', () => {
            vi.useFakeTimers();

            const timeoutCb = vi.fn();
            const intervalCb = vi.fn();

            const scope = effectScope();
            scope.run(() => {
                const { setTimeout, setInterval } = useTimer();
                setTimeout(timeoutCb, 100);
                setInterval(intervalCb, 30);
            });

            vi.advanceTimersByTime(35);
            expect(intervalCb).toHaveBeenCalledTimes(1);

            scope.stop();
            vi.advanceTimersByTime(300);
            expect(intervalCb).toHaveBeenCalledTimes(1);
            expect(timeoutCb).not.toHaveBeenCalled();
        });

        it('does not warn when called outside a Vue scope', () => {
            vi.useFakeTimers();
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const cb = vi.fn();

            const { setTimeout, clearTimeout } = useTimer();
            const id = setTimeout(cb, 50);
            expect(clearTimeout(id)).toBe(true);
            expect(warnSpy).not.toHaveBeenCalled();
        });
    });

    describe('useTheme', () => {
        it('reactively tracks currentThemeName on theme.change and delegates actions', async() => {
            const state = getState.recreate();
            const mockThemeManager = {
                activeTheme: { name: 'Default', url: 'static/themes/default' },
                currentTheme: vi.fn(() => mockThemeManager.activeTheme),
                setTheme: vi.fn((theme) => {
                    const nextName = typeof theme === 'string' ? theme : theme.name;
                    mockThemeManager.activeTheme = { name: nextName, url: `static/themes/${nextName.toLowerCase()}` };
                    state.$emit('theme.change', mockThemeManager.activeTheme);
                }),
                reload: vi.fn(),
                themeVar: vi.fn((name) => (name === 'brand-primary' ? '#42b983' : '')),
            };

            vi.spyOn(ThemeManager, 'instance').mockReturnValue(mockThemeManager);

            let exposed;
            const Comp = defineComponent({
                setup() {
                    exposed = useTheme();
                    return {
                        currentThemeName: exposed.currentThemeName,
                    };
                },
                template: '<div class="theme-name">{{ currentThemeName }}</div>',
            });

            const wrapper = mount(Comp);
            expect(ThemeManager.instance).toHaveBeenCalledWith(state);
            expect(exposed.themeManager).toBe(mockThemeManager);
            expect(wrapper.text()).toBe('Default');

            exposed.setTheme('Dark');
            await nextTick();
            expect(mockThemeManager.setTheme).toHaveBeenCalledWith('Dark');
            expect(wrapper.text()).toBe('Dark');

            exposed.reloadTheme();
            expect(mockThemeManager.reload).toHaveBeenCalledTimes(1);

            expect(exposed.themeVar('brand-primary')).toBe('#42b983');
            expect(mockThemeManager.themeVar).toHaveBeenCalledWith('brand-primary');

            wrapper.unmount();
        });
    });

    describe('useI18n', () => {
        it('reactively updates t() and i18nLoadedAt on languageChanged and addResourceBundle', async() => {
            await i18next.init({
                lng: 'en',
                fallbackLng: 'en',
                resources: {
                    en: {
                        translation: {
                            greeting: 'Hello {{name}}',
                            farewell: 'Goodbye',
                        },
                    },
                    fr: {
                        translation: {
                            greeting: 'Bonjour {{name}}',
                        },
                    },
                },
                interpolation: {
                    escapeValue: false,
                },
            });

            const name = ref('Kiwi');
            let loadedAtRef;

            const Comp = defineComponent({
                setup() {
                    const { t, i18next: i18n, i18nLoadedAt } = useI18n();
                    loadedAtRef = i18nLoadedAt;
                    expect(i18n).toBe(i18next);
                    return { t, name };
                },
                template: '<div class="i18n-out">{{ t("greeting", { name }) }} | {{ t("dynamic_key") }}</div>',
            });

            const wrapper = mount(Comp);
            const initialLoadedAt = loadedAtRef.value;
            expect(wrapper.text()).toBe('Hello Kiwi | dynamic_key');

            await i18next.changeLanguage('fr');
            await nextTick();
            expect(loadedAtRef.value).toBeGreaterThan(initialLoadedAt);
            expect(wrapper.text()).toBe('Bonjour Kiwi | dynamic_key');

            const afterLangChange = loadedAtRef.value;
            i18next.addResourceBundle('fr', 'translation', {
                dynamic_key: 'Dynamique',
            }, true, true);
            await nextTick();
            expect(loadedAtRef.value).toBeGreaterThan(afterLangChange);
            expect(wrapper.text()).toBe('Bonjour Kiwi | Dynamique');

            wrapper.unmount();
        });
    });
});
