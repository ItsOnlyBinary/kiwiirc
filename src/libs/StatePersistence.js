'kiwi public';

import { markRaw, toRaw } from 'vue';
import { debounce, cloneDeep } from '@/helpers/utils';
import Logger from '@/libs/Logger';

const fallbackLog = Logger.namespace('StatePersistence');

const SCOPE_OPTION_KEYS = [
    'saveGlobalSettings',
    'saveNetworks',
    'saveNetworkSettings',
    'saveBufferSettings',
    'saveLatestMessages',
];

function isPlainObject(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export default class StatePersistence {
    constructor(storageKey, state, storage, logger, options = {}) {
        const opts = isPlainObject(options) ? options : {};
        const normalizedStorageKey = typeof storageKey === 'string' ? storageKey.trim() : '';
        const hasExplicitPrefix = typeof opts.keyPrefix === 'string' && opts.keyPrefix.trim().length > 0;
        const hasAnyEnabledOverride = SCOPE_OPTION_KEYS.some((k) => opts[k] === true);
        const disabledByEmptyKey = !normalizedStorageKey && !hasExplicitPrefix;

        let resolvedPrefix = '';
        if (hasExplicitPrefix) {
            resolvedPrefix = opts.keyPrefix.trim();
        } else if (normalizedStorageKey) {
            resolvedPrefix = normalizedStorageKey;
        } else if (typeof opts.keyPrefix === 'undefined' && hasAnyEnabledOverride) {
            resolvedPrefix = 'kiwi-state';
        }

        this.options = {
            keyPrefix: resolvedPrefix,
            saveGlobalSettings: typeof opts.saveGlobalSettings === 'boolean' ?
                opts.saveGlobalSettings :
                !disabledByEmptyKey,
            saveNetworks: typeof opts.saveNetworks === 'boolean' ?
                opts.saveNetworks :
                !disabledByEmptyKey,
            saveNetworkSettings: typeof opts.saveNetworkSettings === 'boolean' ?
                opts.saveNetworkSettings :
                !disabledByEmptyKey,
            saveBufferSettings: typeof opts.saveBufferSettings === 'boolean' ?
                opts.saveBufferSettings :
                !disabledByEmptyKey,
            saveLatestMessages: typeof opts.saveLatestMessages === 'boolean' ?
                opts.saveLatestMessages :
                false,
            debounceMs: typeof opts.debounceMs === 'number' && opts.debounceMs >= 0 ?
                opts.debounceMs :
                1000,
        };

        this._storageKey = resolvedPrefix;
        this.keyPrefix = resolvedPrefix;
        this.state = state;
        this.storage = storage;
        this.logger = logger;
        this.isPersisting = false;
        this.includeBuffers = typeof opts.includeBuffers === 'boolean' ? opts.includeBuffers : true;
        this.watcher = null;
        this.watchers = [];
        this.listeners = [];

        this.debouncedSaveGlobal = null;
        this.debouncedSaveNetworks = null;
        this.networkSettingsDebouncers = new Map();
        this.bufferSettingsDebouncers = new Map();

        this.modifiedNetworkSettings = new WeakMap();
        this.modifiedBufferSettings = new WeakMap();

        this.netSettingsWriteQueues = new Map();
        this.bufSettingsWriteQueues = new Map();

        this.state.persistence = markRaw(this);

        if (this.state && this.state.ignores && typeof this.state.ignores.setStorage === 'function') {
            this.state.ignores.setStorage(this.storage, this.keyPrefix);
        }
    }

    get storageKey() {
        return this._storageKey;
    }

    set storageKey(val) {
        this._storageKey = val;
        this.keyPrefix = typeof val === 'string' ? val.trim() : '';
        this.options.keyPrefix = this.keyPrefix;
        if (this.state && this.state.ignores && typeof this.state.ignores.setStorage === 'function') {
            this.state.ignores.setStorage(this.storage, this.keyPrefix);
        }
    }

    logInfo(...args) {
        if (typeof this.logger === 'function') {
            this.logger(...args);
        }
    }

    logError(...args) {
        if (this.logger && typeof this.logger.error === 'function') {
            this.logger.error(...args);
        } else if (typeof this.logger === 'function') {
            this.logger(...args);
        } else {
            fallbackLog.error(...args);
        }
    }

    getGlobalKey() {
        return `${this.keyPrefix}:global`;
    }

    getNetworksKey() {
        return `${this.keyPrefix}:networks`;
    }

    getNetworkSettingsKey(netKey) {
        return `${this.keyPrefix}:netsettings:${String(netKey || '').trim().toLowerCase()}`;
    }

    getBufferSettingsKey(netKey) {
        return `${this.keyPrefix}:bufsettings:${String(netKey || '').trim().toLowerCase()}`;
    }

    getNetworkStorageKey(network) {
        if (!network) {
            return '';
        }
        if (typeof network === 'string') {
            return network.trim().toLowerCase();
        }
        if (typeof network.getStorageKey === 'function') {
            return network.getStorageKey();
        }
        const raw = (typeof network.isupportNetwork === 'string' && network.isupportNetwork.trim()) ||
            (network.connection && typeof network.connection.server === 'string' && network.connection.server.trim()) ||
            (typeof network.name === 'string' && network.name.trim()) ||
            '';
        return raw.toLowerCase();
    }

    getBufferStorageKey(buffer) {
        if (!buffer) {
            return '';
        }
        if (typeof buffer === 'string') {
            return buffer.trim().toLowerCase();
        }
        return typeof buffer.name === 'string' ? buffer.name.trim().toLowerCase() : '';
    }

    async readKey(key) {
        if (!this.storage || typeof this.storage.get !== 'function' || !key) {
            return null;
        }
        try {
            const val = await this.storage.get(key);
            return typeof val === 'undefined' ? null : val;
        } catch (err) {
            this.logError(`Failed to read storage key "${key}":`, err);
            return null;
        }
    }

    async writeKey(key, value) {
        if (!this.storage || !key) {
            return false;
        }
        if (value === null || typeof value === 'undefined') {
            return this.removeKey(key);
        }
        try {
            const serialized = typeof value === 'string' ? value : JSON.stringify(value);
            const result = await this.storage.set(key, serialized);
            return result !== false;
        } catch (err) {
            this.logError(`Failed to write storage key "${key}":`, err);
            return false;
        }
    }

    async removeKey(key) {
        if (!this.storage || !key) {
            return false;
        }
        try {
            if (typeof this.storage.remove === 'function') {
                const result = await this.storage.remove(key);
                return result !== false;
            }
            if (typeof this.storage.set === 'function') {
                await this.storage.set(key, null);
                return true;
            }
            return false;
        } catch (err) {
            this.logError(`Failed to remove storage key "${key}":`, err);
            return false;
        }
    }

    async listStorageKeys(prefix) {
        if (!this.storage || typeof this.storage.listKeys !== 'function') {
            return [];
        }
        try {
            const keys = await this.storage.listKeys(prefix);
            return Array.isArray(keys) ? keys : [];
        } catch (err) {
            this.logError(`Failed to list storage keys for prefix "${prefix}":`, err);
            return [];
        }
    }

    async readScopedByNetKey(scopeName, netKey) {
        const normalizedNetKey = String(netKey || '').trim().toLowerCase();
        if (!this.keyPrefix || !normalizedNetKey) {
            return { key: '', raw: null };
        }

        const canonicalKey = `${this.keyPrefix}:${scopeName}:${normalizedNetKey}`;
        const direct = await this.readKey(canonicalKey);
        if (direct !== null) {
            return { key: canonicalKey, raw: direct };
        }

        const scopePrefix = `${this.keyPrefix}:${scopeName}:`;
        const allKeys = await this.listStorageKeys(scopePrefix);
        for (let i = 0; i < allKeys.length; i++) {
            const candidate = allKeys[i];
            const suffix = candidate.slice(scopePrefix.length).trim().toLowerCase();
            if (suffix === normalizedNetKey) {
                const raw = await this.readKey(candidate);
                return { key: candidate, raw };
            }
        }

        return { key: canonicalKey, raw: null };
    }

    parseJson(raw, label) {
        if (raw === null || typeof raw === 'undefined' || raw === '') {
            return null;
        }
        if (typeof raw !== 'string') {
            return raw;
        }
        try {
            return JSON.parse(raw);
        } catch (err) {
            this.logError(`Failed to parse stored ${label || 'JSON'}:`, err);
            return null;
        }
    }

    enqueueWrite(queueMap, key, task) {
        const prev = queueMap.get(key) || Promise.resolve();
        const next = prev.then(() => task(), () => task());
        const tracked = next.finally(() => {
            if (queueMap.get(key) === tracked) {
                queueMap.delete(key);
            }
        });
        queueMap.set(key, tracked);
        return next;
    }

    recordModifiedNetworkSetting(network, name) {
        if (!network || !name) {
            return;
        }
        const rawNet = toRaw(network);
        let modifiedSet = this.modifiedNetworkSettings.get(rawNet);
        if (!modifiedSet) {
            modifiedSet = new Set();
            this.modifiedNetworkSettings.set(rawNet, modifiedSet);
        }
        modifiedSet.add(name);
    }

    recordModifiedBufferSetting(buffer, name) {
        if (!buffer || !name) {
            return;
        }
        const rawBuf = toRaw(buffer);
        let modifiedSet = this.modifiedBufferSettings.get(rawBuf);
        if (!modifiedSet) {
            modifiedSet = new Set();
            this.modifiedBufferSettings.set(rawBuf, modifiedSet);
        }
        modifiedSet.add(name);
    }

    exportNetworksPayload() {
        const networks = this.state.networks.map((network) => {
            const networkObj = {
                id: network.id,
                name: network.name,
                connection: {
                    nick: network.connection.nick,
                    server: network.connection.server,
                    port: network.connection.port,
                    tls: network.connection.tls,
                    path: network.connection.path,
                    password: network.connection.password,
                    direct: network.connection.direct,
                    encoding: network.connection.encoding,
                    bncnetid: network.connection.bncnetid,
                },
                auto_commands: network.auto_commands,
                settings: {},
                username: network.username,
                gecos: network.gecos,
                password: network.password,
                hidden: network.hidden,
                is_bnc: network.is_bnc,
                buffers: [],
            };

            if (network.isupportNetwork) {
                networkObj.isupportNetwork = network.isupportNetwork;
            }

            networkObj.buffers = (network.buffers || []).map((buffer) => {
                const bufferObj = {
                    name: buffer.name,
                    key: buffer.key,
                    enabled: !!buffer.enabled,
                    settings: {},
                    latest_messages: [],
                };

                if (this.options.saveLatestMessages && Array.isArray(buffer.latest_messages)) {
                    buffer.latest_messages.forEach((msg) => {
                        if (msg && typeof msg.serialise === 'function') {
                            bufferObj.latest_messages.push(msg.serialise());
                        }
                    });
                }

                return bufferObj;
            });

            return networkObj;
        });

        return { networks };
    }

    async saveGlobalSettings() {
        if (!this.keyPrefix || !this.options.saveGlobalSettings) {
            return false;
        }
        this.logInfo('Saving global user settings');
        const payload = cloneDeep(this.state.user_settings || {});
        return this.writeKey(this.getGlobalKey(), payload);
    }

    async saveNetworks() {
        if (!this.keyPrefix || !this.options.saveNetworks || !this.includeBuffers) {
            return false;
        }
        this.logInfo('Saving networks state');
        const payload = this.exportNetworksPayload();
        return this.writeKey(this.getNetworksKey(), payload);
    }

    async saveNetworkSettings(network) {
        if (!this.keyPrefix || !this.options.saveNetworkSettings || !network) {
            return false;
        }
        const netKey = this.getNetworkStorageKey(network);
        if (!netKey) {
            return false;
        }

        return this.enqueueWrite(this.netSettingsWriteQueues, netKey, async() => {
            const storageKey = this.getNetworkSettingsKey(netKey);
            const { key: foundKey } = await this.readScopedByNetKey('netsettings', netKey);
            const cleaned = {};
            const source = isPlainObject(network.settings) ? network.settings : {};
            Object.keys(source).forEach((k) => {
                const val = source[k];
                if (typeof val !== 'undefined' && val !== null) {
                    cleaned[k] = cloneDeep(val);
                }
            });

            if (foundKey && foundKey !== storageKey) {
                await this.removeKey(foundKey);
            }

            if (Object.keys(cleaned).length === 0) {
                return this.removeKey(storageKey);
            }
            this.logInfo(`Saving network settings for "${netKey}"`);
            return this.writeKey(storageKey, cleaned);
        });
    }

    async saveBufferSettings(network, buffer) {
        if (!this.keyPrefix || !this.options.saveBufferSettings || !buffer) {
            return false;
        }
        const targetNetwork = network || (typeof buffer.getNetwork === 'function' ? buffer.getNetwork() : null);
        const netKey = this.getNetworkStorageKey(targetNetwork);
        const bufKey = this.getBufferStorageKey(buffer);
        if (!netKey || !bufKey) {
            return false;
        }

        return this.enqueueWrite(this.bufSettingsWriteQueues, netKey, async() => {
            const canonicalKey = this.getBufferSettingsKey(netKey);
            const { key: foundKey, raw } = await this.readScopedByNetKey('bufsettings', netKey);
            const existing = this.parseJson(raw, 'buffer settings');

            const mergedMap = {};
            if (isPlainObject(existing)) {
                Object.keys(existing).forEach((k) => {
                    const entry = existing[k];
                    if (isPlainObject(entry)) {
                        mergedMap[k.trim().toLowerCase()] = cloneDeep(entry);
                    }
                });
            }

            const cleanedBufSettings = {};
            const source = isPlainObject(buffer.settings) ? buffer.settings : {};
            Object.keys(source).forEach((k) => {
                const val = source[k];
                if (typeof val !== 'undefined' && val !== null) {
                    cleanedBufSettings[k] = cloneDeep(val);
                }
            });

            if (Object.keys(cleanedBufSettings).length === 0) {
                delete mergedMap[bufKey];
            } else {
                mergedMap[bufKey] = cleanedBufSettings;
            }

            if (foundKey && foundKey !== canonicalKey) {
                await this.removeKey(foundKey);
            }

            if (Object.keys(mergedMap).length === 0) {
                return this.removeKey(canonicalKey);
            }

            this.logInfo(`Saving buffer settings for "${netKey}" / "${bufKey}"`);
            return this.writeKey(canonicalKey, mergedMap);
        });
    }

    async hydrateNetworkSettings(network) {
        if (!this.keyPrefix || !this.options.saveNetworkSettings || !network) {
            return false;
        }
        const netKey = this.getNetworkStorageKey(network);
        if (!netKey) {
            return false;
        }

        const { raw } = await this.readScopedByNetKey('netsettings', netKey);
        const stored = this.parseJson(raw, 'network settings');
        if (!isPlainObject(stored)) {
            return false;
        }

        const modified = this.modifiedNetworkSettings.get(toRaw(network));
        if (!isPlainObject(network.settings)) {
            network.settings = {};
        }

        Object.keys(stored).forEach((k) => {
            if (modified && modified.has(k)) {
                return;
            }
            network.settings[k] = cloneDeep(stored[k]);
        });

        return true;
    }

    async hydrateBufferSettings(buffer, networkOverride = null) {
        if (!this.keyPrefix || !this.options.saveBufferSettings || !buffer) {
            return false;
        }
        const targetNetwork = networkOverride || (typeof buffer.getNetwork === 'function' ? buffer.getNetwork() : null);
        const netKey = this.getNetworkStorageKey(targetNetwork);
        const bufKey = this.getBufferStorageKey(buffer);
        if (!netKey || !bufKey) {
            return false;
        }

        const { raw } = await this.readScopedByNetKey('bufsettings', netKey);
        const storedMap = this.parseJson(raw, 'buffer settings');
        if (!isPlainObject(storedMap)) {
            return false;
        }

        let storedBufSettings = null;
        if (Object.prototype.hasOwnProperty.call(storedMap, bufKey)) {
            storedBufSettings = storedMap[bufKey];
        } else {
            const keys = Object.keys(storedMap);
            for (let i = 0; i < keys.length; i++) {
                if (keys[i].trim().toLowerCase() === bufKey) {
                    storedBufSettings = storedMap[keys[i]];
                    break;
                }
            }
        }

        if (!isPlainObject(storedBufSettings)) {
            return false;
        }

        const modified = this.modifiedBufferSettings.get(toRaw(buffer));
        if (!isPlainObject(buffer.settings)) {
            buffer.settings = {};
        }

        Object.keys(storedBufSettings).forEach((k) => {
            if (modified && modified.has(k)) {
                return;
            }
            buffer.settings[k] = cloneDeep(storedBufSettings[k]);
        });

        return true;
    }

    async onIsupportNetwork(network) {
        if (!network) {
            return;
        }

        if (this.options.saveNetworkSettings) {
            await this.hydrateNetworkSettings(network);
            const modifiedNet = this.modifiedNetworkSettings.get(toRaw(network));
            if (modifiedNet && modifiedNet.size > 0) {
                await this.saveNetworkSettings(network);
            }
        }

        if (this.options.saveBufferSettings && Array.isArray(network.buffers)) {
            for (let i = 0; i < network.buffers.length; i++) {
                const buffer = network.buffers[i];
                await this.hydrateBufferSettings(buffer, network);
                const modifiedBuf = this.modifiedBufferSettings.get(toRaw(buffer));
                if (modifiedBuf && modifiedBuf.size > 0) {
                    await this.saveBufferSettings(network, buffer);
                }
            }
        }

        if (this.state && this.state.ignores && typeof this.state.ignores.loadNetworkIgnores === 'function') {
            await this.state.ignores.loadNetworkIgnores(network);
        }
    }

    importNetworksList(networksList) {
        const sanitizedNetworks = networksList
            .filter((net) => isPlainObject(net))
            .map((net) => {
                const buffers = Array.isArray(net.buffers) ?
                    net.buffers
                        .filter((buf) => isPlainObject(buf) && typeof buf.name === 'string')
                        .map((buf) => ({
                            name: buf.name,
                            key: buf.key || '',
                            enabled: !!buf.enabled,
                            settings: {},
                            latest_messages: this.options.saveLatestMessages && Array.isArray(buf.latest_messages) ?
                                buf.latest_messages :
                                [],
                        })) :
                    [];

                return {
                    ...net,
                    connection: isPlainObject(net.connection) ? net.connection : {},
                    settings: {},
                    buffers,
                };
            });

        this.state.importState(JSON.stringify({ networks: sanitizedNetworks }));

        // Restore isupportNetwork on imported NetworkState instances if present
        sanitizedNetworks.forEach((importNet, idx) => {
            if (typeof importNet.isupportNetwork === 'string' && importNet.isupportNetwork) {
                const target = this.state.getNetwork(importNet.id) || this.state.networks[idx];
                if (target) {
                    target.isupportNetwork = importNet.isupportNetwork;
                }
            }
        });
    }

    async migrateFromLegacy(legacyRaw) {
        const legacyObj = this.parseJson(legacyRaw, 'legacy state');
        if (!isPlainObject(legacyObj)) {
            return;
        }

        this.logInfo('Migrating legacy state to modular storage namespaces');

        // Extract and persist per-network and per-buffer settings from legacy blob
        if (Array.isArray(legacyObj.networks)) {
            const migratedNetSettings = Object.create(null);
            const migratedBufSettings = Object.create(null);

            legacyObj.networks.forEach((legacyNet) => {
                if (!isPlainObject(legacyNet)) {
                    return;
                }
                const netKey = this.getNetworkStorageKey(legacyNet);
                if (!netKey) {
                    return;
                }

                if (
                    this.options.saveNetworkSettings &&
                    isPlainObject(legacyNet.settings) &&
                    Object.keys(legacyNet.settings).length > 0
                ) {
                    migratedNetSettings[netKey] = {
                        ...(migratedNetSettings[netKey] || {}),
                        ...cloneDeep(legacyNet.settings),
                    };
                }

                if (this.options.saveBufferSettings && Array.isArray(legacyNet.buffers)) {
                    legacyNet.buffers.forEach((legacyBuf) => {
                        if (!isPlainObject(legacyBuf) || !legacyBuf.name) {
                            return;
                        }
                        const bufKey = String(legacyBuf.name).trim().toLowerCase();
                        if (
                            bufKey &&
                            isPlainObject(legacyBuf.settings) &&
                            Object.keys(legacyBuf.settings).length > 0
                        ) {
                            if (!migratedBufSettings[netKey]) {
                                migratedBufSettings[netKey] = {};
                            }
                            migratedBufSettings[netKey][bufKey] = cloneDeep(legacyBuf.settings);
                        }
                    });
                }
            });

            const netSettingsKeys = Object.keys(migratedNetSettings);
            for (let i = 0; i < netSettingsKeys.length; i++) {
                const netKey = netSettingsKeys[i];
                await this.writeKey(this.getNetworkSettingsKey(netKey), migratedNetSettings[netKey]);
            }

            const bufSettingsKeys = Object.keys(migratedBufSettings);
            for (let i = 0; i < bufSettingsKeys.length; i++) {
                const netKey = bufSettingsKeys[i];
                await this.writeKey(this.getBufferSettingsKey(netKey), migratedBufSettings[netKey]);
            }

            // Import networks BEFORE applying global user_settings because importState calls resetState()
            if (this.options.saveNetworks && this.includeBuffers) {
                this.importNetworksList(legacyObj.networks);
                await this.saveNetworks();
            }
        }

        if (this.options.saveGlobalSettings && isPlainObject(legacyObj.user_settings)) {
            this.state.user_settings = cloneDeep(legacyObj.user_settings);
            await this.writeKey(this.getGlobalKey(), this.state.user_settings);
        }

        await this.hydrateAllExisting();
    }

    async hydrateAllExisting() {
        for (let i = 0; i < this.state.networks.length; i++) {
            const network = this.state.networks[i];
            await this.hydrateNetworkSettings(network);
            if (Array.isArray(network.buffers)) {
                for (let j = 0; j < network.buffers.length; j++) {
                    await this.hydrateBufferSettings(network.buffers[j], network);
                }
            }
        }
    }

    async loadStateIfExists() {
        if (!this.keyPrefix) {
            return;
        }

        const globalRaw = await this.readKey(this.getGlobalKey());
        const networksRaw = await this.readKey(this.getNetworksKey());
        const v2Keys = await this.listStorageKeys(`${this.keyPrefix}:`);
        const hasV2 = globalRaw !== null || networksRaw !== null || v2Keys.length > 0;

        if (!hasV2) {
            const legacyRaw = await this.readKey(this.keyPrefix);
            if (legacyRaw !== null) {
                await this.migrateFromLegacy(legacyRaw);
            }
        } else {
            // Load networks FIRST because state.importState() calls resetState() which clears user_settings
            if (this.options.saveNetworks && this.includeBuffers && networksRaw !== null) {
                const networksObj = this.parseJson(networksRaw, 'networks');
                if (isPlainObject(networksObj) && Array.isArray(networksObj.networks)) {
                    this.logInfo('Importing networks state');
                    this.importNetworksList(networksObj.networks);
                }
            }

            if (this.options.saveGlobalSettings && globalRaw !== null) {
                const globalObj = this.parseJson(globalRaw, 'global settings');
                if (isPlainObject(globalObj)) {
                    this.logInfo('Importing global user settings');
                    this.state.user_settings = cloneDeep(globalObj);
                }
            }

            await this.hydrateAllExisting();
        }

        if (this.state && this.state.ignores && typeof this.state.ignores.loadIgnores === 'function') {
            await this.state.ignores.loadIgnores();
        }
    }

    scheduleGlobalSave() {
        if (!this.keyPrefix || !this.options.saveGlobalSettings) {
            return;
        }
        if (!this.debouncedSaveGlobal) {
            this.debouncedSaveGlobal = debounce(() => {
                this.saveGlobalSettings();
            }, this.options.debounceMs);
        }
        this.debouncedSaveGlobal();
    }

    scheduleNetworksSave() {
        if (!this.keyPrefix || !this.options.saveNetworks || !this.includeBuffers) {
            return;
        }
        if (!this.debouncedSaveNetworks) {
            this.debouncedSaveNetworks = debounce(() => {
                this.saveNetworks();
            }, this.options.debounceMs);
        }
        this.debouncedSaveNetworks();
    }

    scheduleNetworkSettingsSave(network) {
        if (!this.keyPrefix || !this.options.saveNetworkSettings || !network) {
            return;
        }
        const rawNet = toRaw(network);
        let debouncedFn = this.networkSettingsDebouncers.get(rawNet);
        if (!debouncedFn) {
            debouncedFn = debounce((targetNet) => {
                this.saveNetworkSettings(targetNet);
            }, this.options.debounceMs);
            this.networkSettingsDebouncers.set(rawNet, debouncedFn);
        }
        debouncedFn(network);
    }

    scheduleBufferSettingsSave(network, buffer) {
        if (!this.keyPrefix || !this.options.saveBufferSettings || !buffer) {
            return;
        }
        const rawBuf = toRaw(buffer);
        let debouncedFn = this.bufferSettingsDebouncers.get(rawBuf);
        if (!debouncedFn) {
            debouncedFn = debounce((targetNet, targetBuf) => {
                this.saveBufferSettings(targetNet, targetBuf);
            }, this.options.debounceMs);
            this.bufferSettingsDebouncers.set(rawBuf, debouncedFn);
        }
        debouncedFn(network, buffer);
    }

    cancelNetworkDebouncers(network) {
        if (!network) {
            return;
        }
        const rawNet = toRaw(network);
        const netDebouncer = this.networkSettingsDebouncers.get(rawNet);
        if (netDebouncer) {
            netDebouncer.cancel();
            this.networkSettingsDebouncers.delete(rawNet);
        }
        if (Array.isArray(network.buffers)) {
            network.buffers.forEach((buffer) => {
                this.cancelBufferDebouncer(buffer);
            });
        }
    }

    cancelBufferDebouncer(buffer) {
        if (!buffer) {
            return;
        }
        const rawBuf = toRaw(buffer);
        const bufDebouncer = this.bufferSettingsDebouncers.get(rawBuf);
        if (bufDebouncer) {
            bufDebouncer.cancel();
            this.bufferSettingsDebouncers.delete(rawBuf);
        }
    }

    flushBufferDebouncer(buffer) {
        if (!buffer) {
            return;
        }
        const rawBuf = toRaw(buffer);
        const bufDebouncer = this.bufferSettingsDebouncers.get(rawBuf);
        if (bufDebouncer) {
            bufDebouncer.flush();
            this.bufferSettingsDebouncers.delete(rawBuf);
        }
    }

    addListener(event, handler) {
        this.state.$on(event, handler);
        this.listeners.push({ event, handler });
    }

    stopWatchingState() {
        this.listeners.forEach(({ event, handler }) => {
            this.state.$off(event, handler);
        });
        this.listeners = [];

        this.watchers.forEach((unwatch) => {
            if (typeof unwatch === 'function') {
                unwatch();
            }
        });
        this.watchers = [];
        this.watcher = null;

        if (this.debouncedSaveGlobal) {
            this.debouncedSaveGlobal.cancel();
            this.debouncedSaveGlobal = null;
        }
        if (this.debouncedSaveNetworks) {
            this.debouncedSaveNetworks.cancel();
            this.debouncedSaveNetworks = null;
        }
        this.networkSettingsDebouncers.forEach((fn) => fn.cancel());
        this.networkSettingsDebouncers.clear();
        this.bufferSettingsDebouncers.forEach((fn) => fn.cancel());
        this.bufferSettingsDebouncers.clear();

        this.isPersisting = false;
    }

    watchStateForChanges() {
        if (!this.keyPrefix) {
            return;
        }

        this.stopWatchingState();

        this.addListener('setting.changed', () => {
            this.scheduleGlobalSave();
        });

        this.addListener('network.new', (event) => {
            this.scheduleNetworksSave();
            const network = event && event.network;
            if (network) {
                this.hydrateNetworkSettings(network);
                if (this.state && this.state.ignores && typeof this.state.ignores.loadNetworkIgnores === 'function') {
                    this.state.ignores.loadNetworkIgnores(network);
                }
            }
        });

        this.addListener('network.removed', (event) => {
            const network = event && event.network;
            this.cancelNetworkDebouncers(network);
            this.scheduleNetworksSave();
        });

        this.addListener('buffer.new', (event) => {
            this.scheduleNetworksSave();
            const buffer = event && event.buffer;
            if (buffer) {
                this.hydrateBufferSettings(buffer);
            }
        });

        this.addListener('buffer.close', (event) => {
            const buffer = event && event.buffer;
            this.flushBufferDebouncer(buffer);
            this.scheduleNetworksSave();
        });

        this.addListener('buffer.rename', (event) => {
            this.scheduleNetworksSave();
            const buffer = event && event.buffer;
            if (buffer) {
                this.hydrateBufferSettings(buffer);
            }
        });

        this.addListener('network.setting.changed', (event) => {
            const network = event && event.network;
            const name = event && event.name;
            if (network && name) {
                this.recordModifiedNetworkSetting(network, name);
                this.scheduleNetworkSettingsSave(network);
            }
        });

        this.addListener('buffer.setting.changed', (event) => {
            const buffer = event && event.buffer;
            const network = (event && event.network) || (buffer && typeof buffer.getNetwork === 'function' ? buffer.getNetwork() : null);
            const name = event && event.name;
            if (buffer && name) {
                this.recordModifiedBufferSetting(buffer, name);
                this.scheduleBufferSettingsSave(network, buffer);
            }
        });

        this.addListener('network.isupport.network', (event) => {
            const network = event && event.network;
            if (network) {
                this.onIsupportNetwork(network);
            }
        });

        this.addListener('message.new', (event) => {
            const message = event && event.message;
            if (
                this.options.saveLatestMessages &&
                this.options.saveNetworks &&
                this.includeBuffers &&
                message &&
                ['privmsg', 'notice'].includes(message.type)
            ) {
                this.scheduleNetworksSave();
            }
        });

        // Hydrate any networks/buffers already created before watchStateForChanges() ran
        this.state.networks.forEach((network) => {
            this.hydrateNetworkSettings(network);
            if (Array.isArray(network.buffers)) {
                network.buffers.forEach((buffer) => {
                    this.hydrateBufferSettings(buffer, network);
                });
            }
            if (this.state && this.state.ignores && typeof this.state.ignores.loadNetworkIgnores === 'function') {
                this.state.ignores.loadNetworkIgnores(network);
            }
        });

        this.isPersisting = true;
    }

    async forgetState(scopes) {
        const knownNetKeys = new Set();
        this.state.networks.forEach((network) => {
            const netKey = this.getNetworkStorageKey(network);
            if (netKey) {
                knownNetKeys.add(netKey);
            }
        });

        if (typeof scopes === 'undefined' || scopes === null) {
            if (this.debouncedSaveGlobal) {
                this.debouncedSaveGlobal.cancel();
            }
            if (this.debouncedSaveNetworks) {
                this.debouncedSaveNetworks.cancel();
            }
            this.networkSettingsDebouncers.forEach((fn) => fn.cancel());
            this.networkSettingsDebouncers.clear();
            this.bufferSettingsDebouncers.forEach((fn) => fn.cancel());
            this.bufferSettingsDebouncers.clear();
            this.modifiedNetworkSettings = new WeakMap();
            this.modifiedBufferSettings = new WeakMap();

            this.state.resetState();

            if (this.keyPrefix) {
                const keysToRemove = new Set([
                    this.keyPrefix,
                    this.getGlobalKey(),
                    this.getNetworksKey(),
                ]);
                knownNetKeys.forEach((netKey) => {
                    keysToRemove.add(this.getNetworkSettingsKey(netKey));
                    keysToRemove.add(this.getBufferSettingsKey(netKey));
                });

                const listed = await this.listStorageKeys(`${this.keyPrefix}:`);
                listed.forEach((k) => keysToRemove.add(k));

                for (const key of keysToRemove) {
                    await this.removeKey(key);
                }
            }

            if (this.state && this.state.ignores && typeof this.state.ignores.clearIgnores === 'function') {
                await this.state.ignores.clearIgnores();
            }
            return;
        }

        const scopeSet = new Set(Array.isArray(scopes) ? scopes : [scopes]);

        if (scopeSet.has('global')) {
            if (this.debouncedSaveGlobal) {
                this.debouncedSaveGlobal.cancel();
            }
            this.state.user_settings = {};
            if (this.keyPrefix) {
                await this.removeKey(this.getGlobalKey());
            }
        }

        if (scopeSet.has('networks')) {
            if (this.debouncedSaveNetworks) {
                this.debouncedSaveNetworks.cancel();
            }
            if (this.keyPrefix) {
                await this.removeKey(this.getNetworksKey());
            }
        }

        if (scopeSet.has('networkSettings')) {
            this.networkSettingsDebouncers.forEach((fn) => fn.cancel());
            this.networkSettingsDebouncers.clear();
            this.modifiedNetworkSettings = new WeakMap();
            if (this.keyPrefix) {
                const keysToRemove = new Set();
                knownNetKeys.forEach((netKey) => {
                    keysToRemove.add(this.getNetworkSettingsKey(netKey));
                });
                const listed = await this.listStorageKeys(`${this.keyPrefix}:netsettings:`);
                listed.forEach((k) => keysToRemove.add(k));
                for (const key of keysToRemove) {
                    await this.removeKey(key);
                }
            }
        }

        if (scopeSet.has('bufferSettings')) {
            this.bufferSettingsDebouncers.forEach((fn) => fn.cancel());
            this.bufferSettingsDebouncers.clear();
            this.modifiedBufferSettings = new WeakMap();
            if (this.keyPrefix) {
                const keysToRemove = new Set();
                knownNetKeys.forEach((netKey) => {
                    keysToRemove.add(this.getBufferSettingsKey(netKey));
                });
                const listed = await this.listStorageKeys(`${this.keyPrefix}:bufsettings:`);
                listed.forEach((k) => keysToRemove.add(k));
                for (const key of keysToRemove) {
                    await this.removeKey(key);
                }
            }
        }

        if (scopeSet.has('ignores')) {
            if (this.keyPrefix) {
                const listed = await this.listStorageKeys(`${this.keyPrefix}:ignores:`);
                for (let i = 0; i < listed.length; i++) {
                    await this.removeKey(listed[i]);
                }
            }
            if (this.state && this.state.ignores && typeof this.state.ignores.clearIgnores === 'function') {
                await this.state.ignores.clearIgnores();
            }
        }
    }
}
