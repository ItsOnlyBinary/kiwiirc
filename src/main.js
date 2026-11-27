import { createApp, markRaw, ref } from 'vue';
import JSON5 from 'json5';
import i18next from 'i18next';
import i18nextHTTP from 'i18next-http-backend';
import I18NextVue from 'i18next-vue';
import VueVirtualScroller from 'vue-virtual-scroller';
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css';

import App from '@/components/App';
import StartupError from '@/components/StartupError';
import startupWelcome from '@/components/startups/Welcome';
import startupZncLogin from '@/components/startups/ZncLogin';
import startupCustomServer from '@/components/startups/CustomServer';
import startupKiwiBnc from '@/components/startups/KiwiBnc';
import startupPersonal from '@/components/startups/Personal';
import Logger from '@/libs/Logger';
import ConfigLoader from '@/libs/ConfigLoader';
import getState from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import InputHandler from '@/libs/InputHandler';
import StatePersistence from '@/libs/StatePersistence';
import * as Storage from '@/libs/storage/Local';
import * as Misc from '@/helpers/Misc';
import GlobalApi from '@/libs/GlobalApi';
import { AudioManager } from '@/libs/AudioManager';
import { SoundBleep } from '@/libs/SoundBleep';
import WindowTitle from '@/libs/WindowTitle';
import { configTemplates } from '@/res/configTemplates';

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

let logLevelMatch = window.location.href.match(/kiwi-loglevel=(\d)/);
if (logLevelMatch && logLevelMatch[1]) {
    let newLevel = parseInt(logLevelMatch[1], 10);
    Logger.setLevel(newLevel);
    Logger('Logging level set to', newLevel);
}

let log = Logger.namespace('main');

// Add the global API as soon as possible so that things can start listening to it
let api = window.kiwi = GlobalApi.singleton();

// Third party imports now have access to the state and api
import '@/thirdparty/';

function getQueryVariable(variable) {
    let query = window.location.search.substring(1);
    let vars = query.split('&');
    for (let i = 0; i < vars.length; i++) {
        let pair = vars[i].split('=');
        if (pair[0] === variable) {
            return pair[1];
        }
    }

    return false;
}

loadApp();

function loadApp() {
    let configFile = 'static/config.json';
    let configObj = null;

    /**
     * Finding the config file
     * In order, looks in the following places:
     *   1. If a 'config' argument is in the query string, static/config_THEVALUE_.json
     *   2. If a window.kiwiConfig function exists, use it's return value as the config object.
     *   3. If a <meta name="kiwiconfig" content=""> is found, then the content becomes the config
     *      URL.
     *   4. If a <script name="kiwiconfig" type="application/json"></script> is found, then the
     *      content becomes the config JSON without making another web request.
     */
    if (getQueryVariable('config')) {
        configFile = 'static/config_' + getQueryVariable('config') + '.json';
    } else if (typeof window.kiwiConfig === 'function') {
        try {
            configObj = window.kiwiConfig();
        } catch (err) {
            log.error('Config file: ' + err.stack);
            showError();
        }
    } else if (document.querySelector('meta[name="kiwiconfig"]')) {
        configFile = document.querySelector('meta[name="kiwiconfig"]').content;
    } else if (document.querySelector('script[name="kiwiconfig"]')) {
        let configContents = document.querySelector('script[name="kiwiconfig"]').innerHTML;

        try {
            configObj = JSON5.parse(configContents);
        } catch (parseErr) {
            log.error('Config file: ' + parseErr.stack);
            showError();
        }
    }

    let configLoader = new ConfigLoader();
    configLoader
        .addValueReplacement('protocol', window.location.protocol)
        .addValueReplacement('wsprotocol', window.location.protocol === 'https:' ? 'wss:' : 'ws:')
        .addValueReplacement('tls', window.location.protocol === 'https:')
        .addValueReplacement('hostname', window.location.hostname)
        .addValueReplacement('host', window.location.host)
        .addValueReplacement('port', window.location.port || (
            window.location.protocol === 'https:' ?
                443 :
                80
        ))
        .addValueReplacement('hash', (window.location.hash || '').substr(1))
        .addValueReplacement('query', (window.location.search || '').substr(1))
        .addValueReplacement('referrer', window.document.referrer);

    (configObj ? configLoader.loadFromObj(configObj) : configLoader.loadFromUrl(configFile))
        .then(applyConfig)
        .then(initState)
        .then(initInputCommands)
        .then(initLocales)
        .then(initThemes)
        .then(loadPlugins)
        .then(initSound)
        .then(startApp)
        .catch(showError);
}

let rawStorageConfig = {};

function applyConfig(config) {
    Misc.dedotObject(config);
    const templateStorage = (
        config &&
        config.template &&
        config.template !== 'default' &&
        configTemplates[config.template] &&
        configTemplates[config.template].storage &&
        typeof configTemplates[config.template].storage === 'object'
    ) ? configTemplates[config.template].storage : {};
    const userStorage = (
        config &&
        config.storage &&
        typeof config.storage === 'object'
    ) ? config.storage : {};
    rawStorageConfig = { ...templateStorage, ...userStorage };

    // if we have a config template apply that before other configs
    if (configTemplates[config.template]) {
        applyConfigObj(configTemplates[config.template], getState().settings);
    }
    applyConfigObj(config, getState().settings);
}

// Recursively merge an object onto another
function applyConfigObj(obj, target) {
    // Keys in the newObjects array will get new objects created (empty) before merging from config
    let newObjects = ['emojis', 'autocompleteTokens'];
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
                (target === getState().settings && newObjects.includes(key))
            ) {
                // Create the correct type of object
                let newVal = Array.isArray(val) ?
                    [] :
                    {};

                target[key] = newVal;
            }
            applyConfigObj(val, target[key]);
        } else {
            target[key] = val;
        }
    });
}

function loadPlugins() {
    return new Promise((resolve) => {
        let plugins = getState().settings.plugins || [];
        let pluginIdx = -1;

        loadNextScript();

        function loadNextScript() {
            let plugin = plugins[++pluginIdx];

            if (!plugin) {
                resolve();
                return;
            }

            if (plugin.url.indexOf('.js') > -1) {
                // The plugin is a .js file so inject it as a script
                let scr = document.createElement('script');
                scr.onerror = () => {
                    log.error(`Error loading plugin '${plugin.name}' from '${plugin.url}'`);
                    loadNextScript();
                };
                scr.onload = () => {
                    loadNextScript();
                };

                document.body.appendChild(scr);
                scr.src = plugin.url;
            } else {
                // Treat the plugin as a HTML document and just inject it into the document
                fetch(plugin.url)
                    .then((response) => {
                        if (!response.ok) {
                            throw new Error(response.status + ' ' + response.statusText);
                        }
                        return response.text();
                    })
                    .then((pluginRaw) => {
                        let el = document.createElement('div');
                        el.id = 'kiwi_plugin_' + plugin.name.replace(/[ "']/g, '');
                        el.style.display = 'none';
                        el.innerHTML = pluginRaw;

                        // The browser won't execute any script elements so we need to extract them
                        // and place them into the DOM using our own script elements
                        let scripts = [...el.querySelectorAll('script')];

                        scripts.forEach((limitedScr) => {
                            limitedScr.parentElement.removeChild(limitedScr);
                            let scr = document.createElement('script');
                            scr.text = limitedScr.text;
                            el.appendChild(scr);
                        });

                        document.body.appendChild(el);
                        loadNextScript();
                    }).catch(() => {
                        log.error(`Error loading plugin '${plugin.name}' from '${plugin.url}'`);
                        loadNextScript();
                    });
            }
        }
    });
}

function initLocales() {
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

                return (namespace === 'translation') ?
                    'static/locales/{{lng}}.json' :
                    api.translationUrls[namespace];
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

    // Build in the english translation so it can be used as a fallback
    i18next.addResourceBundle('en-us', 'translation', FallbackLocale);

    const i18nLoadedAt = ref(Date.now());
    const markI18nUpdated = () => {
        const now = Date.now();
        i18nLoadedAt.value = now > i18nLoadedAt.value ? now : i18nLoadedAt.value + 1;
    };
    i18next.on('loaded', markI18nUpdated);
    i18next.on('added', markI18nUpdated);
    i18next.on('languageChanged', markI18nUpdated);
    if (i18next.store) {
        i18next.store.on('added', markI18nUpdated);
        i18next.store.on('removed', markI18nUpdated);
    }

    // Make the translation services available via the global API
    api.i18n = i18next;
    api.vueI18n = {
        i18next,
        get i18nLoadedAt() {
            return i18nLoadedAt.value;
        },
    };

    const setDefaultLanguage = () => {
        let defaultLang = getState().setting('language');
        let preferredLangs = window.navigator && window.navigator.languages ?
            [...window.navigator.languages] :
            [];

        // our configs default lang overrides all others
        if (defaultLang) {
            preferredLangs.unshift(defaultLang);
        }

        // set a default language
        i18next.changeLanguage('en-us');

        // Go through our browser languages until we find one that we support
        for (let idx = 0; idx < preferredLangs.length; idx++) {
            let lang = preferredLangs[idx];

            // if this is a language such as 'fr', add a following one of 'fr-fr' to cover
            // both cases
            if (lang.length === 2) {
                preferredLangs.splice(idx + 1, 0, lang + '-' + lang);
            }

            if (AvailableLocales.includes(lang.toLowerCase())) {
                i18next.changeLanguage(lang, (err) => {
                    if (err) {
                        // setting the language failed so set default again
                        i18next.changeLanguage('en-us');
                    }
                });
                break;
            }
        }
    };
    setDefaultLanguage();

    // Update the language if the setting changes.
    getState().$watch('user_settings.language', (lang) => {
        if (!lang && !getState().setting('language')) {
            setDefaultLanguage();
        } else {
            i18next.changeLanguage(lang || getState().setting('language') || 'en-us');
        }
    });
}

async function initState() {
    let settings = getState().settings;
    let startupOptions = settings.startupOptions || {};
    let storageCfg = settings.storage || {};
    let stateKey = startupOptions.state_key;

    // Default to a preset key if it wasn't set
    if (typeof stateKey === 'undefined') {
        stateKey = 'kiwi-state';
    }

    let stateKeyDisabled = stateKey === '' || stateKey === null;
    let hasExplicitKeyPrefix = typeof rawStorageConfig.keyPrefix === 'string' && rawStorageConfig.keyPrefix.trim() !== '';

    let scopeKeys = [
        'saveGlobalSettings',
        'saveNetworks',
        'saveNetworkSettings',
        'saveBufferSettings',
        'saveLatestMessages',
    ];

    let storageOptions = {};
    scopeKeys.forEach((key) => {
        if (typeof rawStorageConfig[key] === 'boolean') {
            storageOptions[key] = rawStorageConfig[key];
        } else if (stateKeyDisabled) {
            storageOptions[key] = false;
        } else {
            storageOptions[key] = !!storageCfg[key];
        }
    });

    let hasAnyEnabledScope = scopeKeys.some((key) => storageOptions[key]);

    let keyPrefix = '';
    if (hasExplicitKeyPrefix) {
        keyPrefix = rawStorageConfig.keyPrefix.trim();
    } else if (!stateKeyDisabled) {
        keyPrefix = String(stateKey).trim();
    } else if (hasAnyEnabledScope) {
        keyPrefix = (typeof storageCfg.keyPrefix === 'string' && storageCfg.keyPrefix.trim()) || 'kiwi-state';
    }

    storageOptions.keyPrefix = keyPrefix;

    let persistLog = Logger.namespace('StatePersistence');
    let persist = new StatePersistence(keyPrefix, getState(), Storage, persistLog, storageOptions);
    persist.includeBuffers = !!startupOptions.remember_buffers;

    if (keyPrefix) {
        await persist.loadStateIfExists();
    }

    api.setState(getState());
}

function initThemes() {
    let argTheme = getQueryVariable('theme');
    let themeMgr = ThemeManager.instance(getState(), argTheme);
    api.setThemeManager(themeMgr);
}

function initSound() {
    let sound = new SoundBleep();
    let bleep = new AudioManager(sound);

    bleep.listen(getState());
    bleep.watchForMessages(getState());
}

function initInputCommands() {
    new InputHandler(getState());
}

function configureApp(app) {
    app.use(VueVirtualScroller);
    app.use(I18NextVue, { i18next });
    app.config.globalProperties.$state = getState();
    app.config.globalProperties.$i18n = api.vueI18n;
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
    api.setApp(app);
}

function startApp() {
    let state = getState();

    new WindowTitle(state);

    api.emit('init');

    // Decide which startup screen to use depending on the config
    let startupScreens = {
        welcome: startupWelcome,
        customServer: startupCustomServer,
        kiwiBnc: startupKiwiBnc,
        znc: startupZncLogin,
        personal: startupPersonal,
    };
    let extraStartupScreens = state.getStartups();

    let startupName = state.getSetting('settings.startupScreen') || 'personal';
    let startup = extraStartupScreens[startupName] || startupScreens[startupName];

    if (!startup) {
        throw new Error(`Startup screen "${startupName}" does not exist`);
    }

    const app = createApp(App, { startupComponent: markRaw(startup) });
    configureApp(app);
    app.mount('#app');

    api.emit('ready');
}

function showError(err) {
    if (err) {
        log.error('Error starting Kiwi IRC:', err);
    } else {
        log.error('Unknown error starting Kiwi IRC');
    }

    const app = createApp(StartupError, { error: err });
    if (i18next.isInitialized) {
        app.use(I18NextVue, { i18next });
    } else {
        app.config.globalProperties.$t = (key) => key;
    }
    app.mount('#app');
}
