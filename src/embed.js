'kiwi public';

import { createApp, markRaw } from 'vue';
import i18next from 'i18next';
import i18nextHTTP from 'i18next-http-backend';
import I18NextVue from 'i18next-vue';
import VueVirtualScroller from 'vue-virtual-scroller';
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css';

import App from '@/components/App';
import startupWelcome from '@/components/startups/Welcome';
import startupZncLogin from '@/components/startups/ZncLogin';
import startupCustomServer from '@/components/startups/CustomServer';
import startupKiwiBnc from '@/components/startups/KiwiBnc';
import startupPersonal from '@/components/startups/Personal';
import getState from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import InputHandler from '@/libs/InputHandler';
import GlobalApi from '@/libs/GlobalApi';
import { AudioManager } from '@/libs/AudioManager';
import { SoundBleep } from '@/libs/SoundBleep';
import WindowTitle from '@/libs/WindowTitle';
import { configTemplates } from '@/res/configTemplates';
import * as Misc from '@/helpers/Misc';
import { cloneDeep } from '@/helpers/utils';
import { useI18n } from '@/composables/useI18n';
import { applyLayoutDefaults, isEmbeddedMode } from '@/composables/useLayout';

import AvailableLocales from 'locale:available';
import FallbackLocale from 'locale:en-us';

// Global utilities
import TabbedView from '@/components/utils/TabbedView';
import TabbedTab from '@/components/utils/TabbedTab';
import InputText from '@/components/utils/InputText';
import IrcInput from '@/components/utils/IrcInput';
import InputPrompt from '@/components/utils/InputPrompt';
import InputConfirm from '@/components/utils/InputConfirm';
import TransitionExpand from '@/components/utils/TransitionExpand';
import KiwiIcon from '@/components/utils/KiwiIcon';
import { rawElementDirective, focusDirective, resizeObserverDirective } from '@/libs/Directives';
import { listenerMixin, timerMixin } from '@/libs/GlobalMixins';

const ALLOWED_LAYOUT_QUERY_KEYS = new Set([
    'mode',
    'mountTarget',
    'autoMount',
    'assetBaseUrl',
    'showStateBrowser',
    'showHeader',
    'showSidebar',
    'allowChannelSwitch',
    'fixedChannel',
    'defaultMessageLayout',
]);

const SUPPORTED_MESSAGE_LAYOUTS = ['modern', 'compact', 'inline'];

const inputHandlerStates = new WeakSet();
const soundInitializedStates = new WeakSet();
const localeWatchedStates = new WeakSet();

let localesInitialized = false;
let activeLocaleState = null;
let activeLocaleApi = null;

export function extractLayoutQueryOverrides(searchStr) {
    const rawSearch = typeof searchStr === 'string'
        ? searchStr
        : ((typeof window !== 'undefined' && window.location && window.location.search) || '');
    const overrides = {};
    if (!rawSearch) {
        return overrides;
    }

    const query = rawSearch.charAt(0) === '?' ? rawSearch.slice(1) : rawSearch;
    const params = new URLSearchParams(query);
    params.forEach((rawValue, key) => {
        if (key.indexOf('layout.') !== 0) {
            return;
        }
        const layoutKey = key.slice('layout.'.length);
        if (!ALLOWED_LAYOUT_QUERY_KEYS.has(layoutKey)) {
            return;
        }

        if (rawValue === 'true') {
            overrides[layoutKey] = true;
        } else if (rawValue === 'false') {
            overrides[layoutKey] = false;
        } else {
            overrides[layoutKey] = rawValue;
        }
    });

    return overrides;
}

// Recursively merge an object onto another
export function applyConfigObj(obj, target, rootSettings = target) {
    // Keys in the newObjects array will get new objects created (empty) before merging from config
    const newObjects = ['emojis', 'autocompleteTokens'];
    if (!obj || typeof obj !== 'object') {
        return;
    }
    Object.entries(obj).forEach(([key, val]) => {
        if (val !== null && typeof val === 'object') {
            if (
                // Key does not exist or is not the correct data type
                target[key] === null ||
                typeof target[key] !== 'object' ||
                // Key requires a new object/array before merging config data
                (target === rootSettings && newObjects.includes(key))
            ) {
                // Create the correct type of object
                target[key] = Array.isArray(val) ? [] : {};
            }
            applyConfigObj(val, target[key], rootSettings);
        } else {
            target[key] = val;
        }
    });
}

export function applyKiwiConfig(config, state, options = {}) {
    const targetState = state || getState();
    const conf = (config && typeof config === 'object') ? config : {};

    Misc.dedotObject(conf);

    const templateObj = (
        conf.template &&
        conf.template !== 'default' &&
        configTemplates[conf.template]
    ) ? configTemplates[conf.template] : null;

    const templateStorage = (
        templateObj &&
        templateObj.storage &&
        typeof templateObj.storage === 'object'
    ) ? templateObj.storage : {};
    const userStorage = (
        conf.storage &&
        typeof conf.storage === 'object'
    ) ? conf.storage : {};
    const rawStorageConfig = { ...templateStorage, ...userStorage };

    const templateLayout = (
        templateObj &&
        templateObj.layout &&
        typeof templateObj.layout === 'object'
    ) ? templateObj.layout : {};
    const userLayout = (
        conf.layout &&
        typeof conf.layout === 'object'
    ) ? conf.layout : {};
    const queryLayout = options.readUrlQuery === false
        ? {}
        : extractLayoutQueryOverrides(options.search);
    const rawLayoutConfig = {
        ...templateLayout,
        ...userLayout,
        ...queryLayout,
    };

    const hasExplicitMessageLayout = Boolean(
        conf.buffers &&
        typeof conf.buffers === 'object' &&
        Object.prototype.hasOwnProperty.call(conf.buffers, 'messageLayout') &&
        conf.buffers.messageLayout
    );

    // If we have a config template, apply that before other configs
    if (conf.template && configTemplates[conf.template]) {
        applyConfigObj(configTemplates[conf.template], targetState.settings, targetState.settings);
    }
    applyConfigObj(conf, targetState.settings, targetState.settings);

    if (!targetState.settings.layout || typeof targetState.settings.layout !== 'object') {
        targetState.settings.layout = cloneDeep(configTemplates.default.layout);
    }
    if (Object.keys(queryLayout).length > 0) {
        applyConfigObj(queryLayout, targetState.settings.layout, targetState.settings);
    }

    applyLayoutDefaults(rawLayoutConfig, targetState.settings.layout);

    if (
        targetState.settings.layout.fixedChannel &&
        targetState.settings.startupOptions &&
        !targetState.settings.startupOptions.channel
    ) {
        targetState.settings.startupOptions.channel = targetState.settings.layout.fixedChannel;
    }

    if (
        SUPPORTED_MESSAGE_LAYOUTS.includes(targetState.settings.layout.defaultMessageLayout) &&
        !hasExplicitMessageLayout &&
        targetState.settings.buffers
    ) {
        targetState.settings.buffers.messageLayout = targetState.settings.layout.defaultMessageLayout;
    }

    return {
        rawStorageConfig,
        rawLayoutConfig,
    };
}

export function initLocales(state, api) {
    const targetState = state || getState();
    const targetApi = api || GlobalApi.singleton();

    activeLocaleState = targetState;
    activeLocaleApi = targetApi;

    if (!localesInitialized) {
        localesInitialized = true;
        if (!i18next.isInitialized) {
            i18next.use(i18nextHTTP);
            i18next.init({
                supportedLngs: AvailableLocales,
                fallbackLng: 'en-us',
                lowerCaseLng: true,
                returnEmptyString: false,
                returnNull: false,
                showSupportNotice: false,
                backend: {
                    loadPath: (langs, namespaces) => {
                        // If allowMultiLoading is false, langs and namespaces will have only one element
                        const namespace = namespaces[0];
                        const assetBaseUrl = (
                            activeLocaleState &&
                            typeof activeLocaleState.setting === 'function'
                        ) ? activeLocaleState.setting('layout.assetBaseUrl') : '';

                        if (namespace === 'translation') {
                            return ThemeManager.resolveUrl('static/locales/{{lng}}.json', assetBaseUrl);
                        }

                        const nsUrl = activeLocaleApi && activeLocaleApi.translationUrls
                            ? activeLocaleApi.translationUrls[namespace]
                            : '';
                        return nsUrl ? ThemeManager.resolveUrl(nsUrl, assetBaseUrl) : nsUrl;
                    },

                    // allow cross domain requests
                    crossDomain: false,

                    // allow credentials on cross domain requests
                    withCredentials: false,

                    // your backend server supports multiloading
                    allowMultiLoading: false,
                },
                interpolation: {
                    // We let vuejs handle HTML output escaping
                    escapeValue: false,
                },
            });
        }

        // Build in the english translation so it can be used as a fallback
        if (!i18next.hasResourceBundle('en-us', 'translation')) {
            i18next.addResourceBundle('en-us', 'translation', FallbackLocale);
        }
    }

    // Reuse the single shared i18nLoadedAt ref from useI18n() so only one set of listeners exists
    const { i18nLoadedAt } = useI18n();

    // Make the translation services available via the global API
    targetApi.i18n = i18next;
    targetApi.vueI18n = {
        i18next,
        get i18nLoadedAt() {
            return i18nLoadedAt.value;
        },
    };

    const setDefaultLanguage = () => {
        const defaultLang = targetState.setting('language');
        const preferredLangs = window.navigator && window.navigator.languages
            ? [...window.navigator.languages]
            : [];

        // Our config's default lang overrides all others
        if (defaultLang) {
            preferredLangs.unshift(defaultLang);
        }

        // Set a default language
        i18next.changeLanguage('en-us');

        // Go through our browser languages until we find one that we support
        for (let idx = 0; idx < preferredLangs.length; idx++) {
            const lang = preferredLangs[idx];

            // If this is a language such as 'fr', add a following one of 'fr-fr' to cover
            // both cases
            if (lang.length === 2) {
                preferredLangs.splice(idx + 1, 0, lang + '-' + lang);
            }

            if (AvailableLocales.includes(lang.toLowerCase())) {
                i18next.changeLanguage(lang, (err) => {
                    if (err) {
                        // Setting the language failed so set default again
                        i18next.changeLanguage('en-us');
                    }
                });
                break;
            }
        }
    };
    setDefaultLanguage();

    // Update the language if the setting changes (bind once per state instance)
    if (!localeWatchedStates.has(targetState)) {
        localeWatchedStates.add(targetState);
        targetState.$watch('user_settings.language', (lang) => {
            if (!lang && !targetState.setting('language')) {
                setDefaultLanguage();
            } else {
                i18next.changeLanguage(lang || targetState.setting('language') || 'en-us');
            }
        });
    }
}

export function initThemes(state, api, themeArg) {
    const targetState = state || getState();
    const targetApi = api || GlobalApi.singleton();
    const themeMgr = ThemeManager.instance(targetState, themeArg);
    if (themeMgr && themeMgr.state !== targetState) {
        themeMgr.state = targetState;
    }
    targetApi.setThemeManager(themeMgr);
    return themeMgr;
}

export function initInputCommands(state) {
    const targetState = state || getState();
    if (inputHandlerStates.has(targetState)) {
        return;
    }
    inputHandlerStates.add(targetState);
    new InputHandler(targetState);
}

export function initSound(state) {
    const targetState = state || getState();
    if (soundInitializedStates.has(targetState)) {
        return;
    }
    soundInitializedStates.add(targetState);

    const sound = new SoundBleep();
    const bleep = new AudioManager(sound);
    bleep.listen(targetState);
    bleep.watchForMessages(targetState);
}

export function resolveMountElement(elOrSelector) {
    if (!elOrSelector) {
        return null;
    }
    if (typeof elOrSelector === 'string') {
        return document.querySelector(elOrSelector);
    }
    return elOrSelector;
}

export function resolveStartupComponent(state) {
    const startupScreens = {
        welcome: startupWelcome,
        customServer: startupCustomServer,
        kiwiBnc: startupKiwiBnc,
        znc: startupZncLogin,
        personal: startupPersonal,
    };
    const extraStartupScreens = state.getStartups();
    const startupName = state.getSetting('settings.startupScreen') || 'personal';
    const startup = extraStartupScreens[startupName] || startupScreens[startupName];

    if (!startup) {
        throw new Error(`Startup screen "${startupName}" does not exist`);
    }

    return startup;
}

export function configureKiwiApp(app, state, api) {
    const targetState = state || getState();
    const targetApi = api || GlobalApi.singleton();

    app.use(VueVirtualScroller);
    app.use(I18NextVue, { i18next });
    app.config.globalProperties.$state = targetState;
    app.config.globalProperties.$i18n = targetApi.vueI18n;
    app.mixin(listenerMixin);
    app.mixin(timerMixin);
    app.directive('rawElement', rawElementDirective);
    app.directive('focus', focusDirective);
    app.directive('resizeobserver', resizeObserverDirective);
    app.component('tabbed-view', TabbedView);
    app.component('tabbed-tab', TabbedTab);
    app.component('input-text', InputText);
    app.component('irc-input', IrcInput);
    app.component('input-prompt', InputPrompt);
    app.component('input-confirm', InputConfirm);
    app.component('transition-expand', TransitionExpand);
    app.component('KiwiIcon', KiwiIcon);
    app.component('kiwi-icon', KiwiIcon);
    targetApi.setApp(app);
}

export function createMountLifecycle(state, api, options = {}) {
    const targetState = state || getState();
    const targetApi = api || GlobalApi.singleton();

    let mountedApp = null;
    let windowTitle = null;
    let emittedInit = Boolean(options.initAlreadyEmitted);

    function unmount() {
        if (windowTitle) {
            windowTitle.destroy();
            windowTitle = null;
        }

        if (mountedApp) {
            const appToUnmount = mountedApp;
            mountedApp = null;
            appToUnmount.unmount();
        }

        targetApi.setApp(null);
    }

    function mount(elOrSelector) {
        if (mountedApp) {
            unmount();
        }

        const targetSpec = elOrSelector || targetState.setting('layout.mountTarget') || '#app';
        const targetEl = resolveMountElement(targetSpec);
        if (!targetEl) {
            throw new Error(`Kiwi mount target not found: ${String(targetSpec)}`);
        }

        if (!emittedInit) {
            emittedInit = true;
            targetApi.emit('init');
        }

        if (!isEmbeddedMode(targetState) && !windowTitle) {
            windowTitle = new WindowTitle(targetState);
        }

        const startup = resolveStartupComponent(targetState);
        const app = createApp(App, { startupComponent: markRaw(startup) });
        configureKiwiApp(app, targetState, targetApi);
        app.mount(targetEl);
        mountedApp = app;

        targetApi.emit('ready');
        return app;
    }

    function getApp() {
        return mountedApp;
    }

    function isMounted() {
        return Boolean(mountedApp);
    }

    return {
        mount,
        unmount,
        getApp,
        isMounted,
    };
}

export function createKiwiApp(config = {}, options = {}) {
    const preparedConfig = (config && typeof config === 'object') ? cloneDeep(config) : {};
    Misc.dedotObject(preparedConfig);

    if (!preparedConfig.layout || typeof preparedConfig.layout !== 'object') {
        preparedConfig.layout = {};
    }
    if (
        !Object.prototype.hasOwnProperty.call(preparedConfig.layout, 'mode') ||
        !preparedConfig.layout.mode
    ) {
        preparedConfig.layout.mode = 'embedded';
    }

    const state = options.state || getState();
    if (!options.preserveSettings) {
        state.settings = cloneDeep(configTemplates.default);
    }

    applyKiwiConfig(preparedConfig, state, options);

    const api = options.api || GlobalApi.singleton();
    api.setState(state);

    initInputCommands(state);
    initLocales(state, api);

    if (options.initThemes !== false) {
        initThemes(state, api, options.theme);
    }

    if (options.initSound !== false) {
        initSound(state);
    }

    const lifecycle = createMountLifecycle(state, api, { initAlreadyEmitted: false });
    api.setLifecycleHandlers({
        mount: lifecycle.mount,
        unmount: lifecycle.unmount,
    });
    api.createKiwiApp = createKiwiApp;

    return {
        mount: lifecycle.mount,
        unmount: lifecycle.unmount,
        state,
        api,
        getApp: lifecycle.getApp,
        isMounted: lifecycle.isMounted,
    };
}

export default createKiwiApp;
