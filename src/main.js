import { createApp } from 'vue';
import JSON5 from 'json5';
import i18next from 'i18next';
import I18NextVue from 'i18next-vue';
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css';

import StartupError from '@/components/StartupError';
import Logger from '@/libs/Logger';
import ConfigLoader from '@/libs/ConfigLoader';
import getState from '@/libs/state';
import StatePersistence from '@/libs/StatePersistence';
import * as Storage from '@/libs/storage/Local';
import GlobalApi from '@/libs/GlobalApi';
import {
    applyKiwiConfig,
    createKiwiApp,
    createMountLifecycle,
    initInputCommands,
    initLocales,
    initSound,
    initThemes,
    resolveMountElement
} from '@/embed';

let logLevelMatch = window.location.href.match(/kiwi-loglevel=(\d)/);
if (logLevelMatch && logLevelMatch[1]) {
    let newLevel = parseInt(logLevelMatch[1], 10);
    Logger.setLevel(newLevel);
    Logger('Logging level set to', newLevel);
}

let log = Logger.namespace('main');

// Add the global API as soon as possible so that things can start listening to it
let api = window.kiwi = GlobalApi.singleton();
api.createKiwiApp = createKiwiApp;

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
        .then(() => initInputCommands(getState()))
        .then(() => initLocales(getState(), api))
        .then(() => initThemes(getState(), api, getQueryVariable('theme')))
        .then(loadPlugins)
        .then(() => initSound(getState()))
        .then(startApp)
        .catch(showError);
}

let rawStorageConfig = {};

function applyConfig(config) {
    const result = applyKiwiConfig(config, getState());
    rawStorageConfig = result.rawStorageConfig;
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

function startApp() {
    let state = getState();

    const lifecycle = createMountLifecycle(state, api, { initAlreadyEmitted: true });
    api.setLifecycleHandlers({
        mount: lifecycle.mount,
        unmount: lifecycle.unmount,
    });

    api.emit('init');

    if (state.setting('layout.autoMount') !== false) {
        lifecycle.mount(state.setting('layout.mountTarget') || '#app');
    }
}

function showError(err) {
    if (err) {
        log.error('Error starting Kiwi IRC:', err);
    } else {
        log.error('Unknown error starting Kiwi IRC');
    }

    let state = getState();
    let configuredTarget = (state && typeof state.setting === 'function')
        ? state.setting('layout.mountTarget')
        : '';
    let mountEl = resolveMountElement(configuredTarget) || resolveMountElement('#app');
    if (!mountEl) {
        return;
    }

    const app = createApp(StartupError, { error: err });
    if (i18next.isInitialized) {
        app.use(I18NextVue, { i18next });
    } else {
        app.config.globalProperties.$t = (key) => key;
    }
    app.mount(mountEl);
}
