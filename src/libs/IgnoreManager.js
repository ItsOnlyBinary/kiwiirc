'kiwi public';

import { reactive, markRaw } from 'vue';
import Logger from './Logger';

const log = Logger.namespace('IgnoreManager');

const GENERIC_HOSTS = new Set([
    '',
    '*',
    'localhost',
    'localhost.localdomain',
    '127.0.0.1',
    '::1',
    '0.0.0.0',
    'unknown',
]);

const GENERIC_IDENTS = new Set([
    '',
    '*',
    'unknown',
    '~',
    '~*',
    '~unknown',
]);

let nextRuleSeq = 0;

function generateRuleId() {
    nextRuleSeq += 1;
    return `ign_${Date.now().toString(36)}_${nextRuleSeq.toString(36)}`;
}

function normalizeAccount(account) {
    if (typeof account !== 'string') {
        return '';
    }
    const trimmed = account.trim();
    if (!trimmed || trimmed === '*' || trimmed === '0') {
        return '';
    }
    return trimmed;
}

function isGenericHost(host) {
    return GENERIC_HOSTS.has(String(host || '').trim().toLowerCase());
}

function isGenericIdent(ident) {
    return GENERIC_IDENTS.has(String(ident || '').trim().toLowerCase());
}

function getNetKey(network) {
    if (!network) {
        return '';
    }
    if (typeof network === 'string') {
        return network.trim().toLowerCase();
    }
    if (typeof network.getStorageKey === 'function') {
        return String(network.getStorageKey() || '').trim().toLowerCase();
    }

    const isupport = (
        network.frameworkClient &&
        network.frameworkClient.network &&
        network.frameworkClient.network.options &&
        network.frameworkClient.network.options.NETWORK
    ) || network.isupportNetwork || '';

    const fallback = isupport || (network.connection && network.connection.server) || network.name || '';
    return String(fallback).trim().toLowerCase();
}

export default class IgnoreManager {
    constructor(state, storage = null, keyPrefix = '') {
        this.state = state;
        this.storage = storage || null;
        this.keyPrefix = keyPrefix || '';

        this.globalRules = reactive([]);
        this.networkRules = reactive(Object.create(null));

        this._regexCache = markRaw(new Map());
        this._pmNotifyTimestamps = markRaw(new Map());
    }

    setStorage(storage, keyPrefix = '') {
        this.storage = storage || null;
        this.keyPrefix = keyPrefix || '';
    }

    _canPersist() {
        return Boolean(this.storage && this.keyPrefix);
    }

    _globalStorageKey() {
        return `${this.keyPrefix}:ignores:global`;
    }

    _networkStorageKey(netKey) {
        return `${this.keyPrefix}:ignores:${netKey}`;
    }

    _ensureNetworkList(netKey) {
        if (!this.networkRules[netKey]) {
            this.networkRules[netKey] = reactive([]);
        }
        return this.networkRules[netKey];
    }

    normalizeMask(mask) {
        if (typeof mask !== 'string') {
            return '';
        }

        const str = mask.trim();
        if (!str) {
            return '';
        }

        if (/^\$a:/i.test(str)) {
            const account = normalizeAccount(str.slice(3));
            return account ? `$a:${account}` : '';
        }

        const bangIdx = str.indexOf('!');
        const atIdx = str.indexOf('@');

        if (bangIdx !== -1 && atIdx !== -1 && bangIdx < atIdx) {
            const nickPart = str.slice(0, bangIdx) || '*';
            const identPart = str.slice(bangIdx + 1, atIdx) || '*';
            const hostPart = str.slice(atIdx + 1) || '*';
            return `${nickPart}!${identPart}@${hostPart}`;
        }

        if (atIdx !== -1 && bangIdx === -1) {
            const identPart = str.slice(0, atIdx) || '*';
            const hostPart = str.slice(atIdx + 1) || '*';
            return `*!${identPart}@${hostPart}`;
        }

        if (bangIdx !== -1 && atIdx === -1) {
            const nickPart = str.slice(0, bangIdx) || '*';
            const identPart = str.slice(bangIdx + 1) || '*';
            return `${nickPart}!${identPart}@*`;
        }

        return `${str}!*@*`;
    }

    deriveSmartMask(network, userOrMask) {
        if (!userOrMask) {
            return '';
        }

        if (typeof userOrMask === 'string') {
            const str = userOrMask.trim();
            if (!str) {
                return '';
            }

            if (/^\$a:/i.test(str)) {
                return this.normalizeMask(str);
            }

            if (/[!@*?]/.test(str)) {
                return this.normalizeMask(str);
            }

            if (network && this.state && typeof this.state.getUser === 'function') {
                const user = this.state.getUser(network.id, str);
                if (user) {
                    return this.deriveSmartMask(network, user);
                }
            }

            return `${str}!*@*`;
        }

        if (typeof userOrMask === 'object') {
            const nick = String(userOrMask.nick || '').trim();
            const ident = String(userOrMask.ident || userOrMask.username || '').trim();
            const host = String(userOrMask.hostname || userOrMask.host || '').trim();
            const account = normalizeAccount(
                userOrMask.account ||
                (userOrMask.tags && userOrMask.tags.account) ||
                ''
            );

            if (account) {
                return `$a:${account}`;
            }

            if (!isGenericHost(host)) {
                if (!isGenericIdent(ident)) {
                    return `*!${ident}@${host}`;
                }
                return `*!*@${host}`;
            }

            if (nick) {
                return `${nick}!*@*`;
            }
        }

        return '';
    }

    _compileGlob(mask) {
        const key = mask.toLowerCase();
        const cached = this._regexCache.get(key);
        if (cached) {
            return cached;
        }

        const escaped = key.replace(/[.+^${}()|[\]\\]/g, '\\$&');
        const pattern = '^' + escaped.replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
        const regex = new RegExp(pattern, 'i');
        this._regexCache.set(key, regex);
        return regex;
    }

    _resolveTarget(network, target) {
        const raw = typeof target === 'string' ? { nick: target } : (target || {});
        const nick = String(raw.nick || '').trim();
        let ident = String(raw.ident || raw.username || '').trim();
        let hostname = String(raw.hostname || raw.host || '').trim();
        let account = normalizeAccount(
            raw.account ||
            (raw.tags && raw.tags.account) ||
            ''
        );

        if (network && nick && this.state && typeof this.state.getUser === 'function') {
            const user = this.state.getUser(network.id, nick);
            if (user) {
                if (!ident && user.username) {
                    ident = String(user.username).trim();
                }
                if (!hostname && user.host) {
                    hostname = String(user.host).trim();
                }
                if (!account && user.account) {
                    account = normalizeAccount(user.account);
                }
            }
        }

        return { nick, ident, hostname, account };
    }

    _ruleMatches(rule, resolvedTarget) {
        if (!rule || !rule.mask) {
            return false;
        }

        if (rule.mask.toLowerCase().indexOf('$a:') === 0) {
            const ruleAccount = rule.mask.slice(3).toLowerCase();
            const targetAccount = resolvedTarget.account.toLowerCase();
            return Boolean(ruleAccount && targetAccount && ruleAccount === targetAccount);
        }

        const fullMask = `${resolvedTarget.nick}!${resolvedTarget.ident}@${resolvedTarget.hostname}`;
        return this._compileGlob(rule.mask).test(fullMask);
    }

    addSmartIgnore(network, userOrMask, opts = {}) {
        const requestedScope = opts.scope === 'global' ? 'global' : 'network';
        const note = typeof opts.note === 'string' ? opts.note.trim() : '';
        const mask = this.deriveSmartMask(network, userOrMask);
        if (!mask) {
            return null;
        }

        const rawNetKey = requestedScope === 'global' ? '' : getNetKey(network);
        const scope = (requestedScope === 'global' || !rawNetKey) ? 'global' : 'network';
        const netKey = scope === 'global' ? '' : rawNetKey;

        const list = scope === 'global' ?
            this.globalRules :
            this._ensureNetworkList(netKey);

        const maskLower = mask.toLowerCase();
        const existing = list.find((rule) => rule.mask.toLowerCase() === maskLower);
        if (existing) {
            this._syncUsersIgnoreFlag(scope === 'global' ? null : network, false);
            return existing;
        }

        const rule = {
            id: generateRuleId(),
            mask,
            scope,
            netKey,
            createdAt: Date.now(),
            note,
        };

        list.push(rule);
        const storedRule = list[list.length - 1];
        this._persistScope(scope, netKey);
        this._syncUsersIgnoreFlag(scope === 'global' ? null : network, false);

        if (this.state && typeof this.state.$emit === 'function') {
            this.state.$emit('ignores.changed', { action: 'add', rule: storedRule });
        }

        return storedRule;
    }

    isIgnored(network, target) {
        const resolved = this._resolveTarget(network, target);
        if (!resolved.nick && !resolved.ident && !resolved.hostname && !resolved.account) {
            return false;
        }

        for (let i = 0; i < this.globalRules.length; i++) {
            if (this._ruleMatches(this.globalRules[i], resolved)) {
                return true;
            }
        }

        const netKey = getNetKey(network);
        const netList = netKey ? this.networkRules[netKey] : null;
        if (netList) {
            for (let i = 0; i < netList.length; i++) {
                if (this._ruleMatches(netList[i], resolved)) {
                    return true;
                }
            }
        }

        return false;
    }

    removeIgnore(id) {
        if (!id) {
            return false;
        }

        const globalIdx = this.globalRules.findIndex((rule) => rule.id === id);
        if (globalIdx !== -1) {
            const [removed] = this.globalRules.splice(globalIdx, 1);
            this._persistScope('global', '');
            this._syncUsersIgnoreFlag(null, true);
            if (this.state && typeof this.state.$emit === 'function') {
                this.state.$emit('ignores.changed', { action: 'remove', rule: removed });
            }
            return true;
        }

        const netKeys = Object.keys(this.networkRules);
        for (let i = 0; i < netKeys.length; i++) {
            const netKey = netKeys[i];
            const list = this.networkRules[netKey];
            const idx = list.findIndex((rule) => rule.id === id);
            if (idx !== -1) {
                const [removed] = list.splice(idx, 1);
                this._persistScope('network', netKey);
                this._syncUsersIgnoreFlag(null, true);
                if (this.state && typeof this.state.$emit === 'function') {
                    this.state.$emit('ignores.changed', { action: 'remove', rule: removed });
                }
                return true;
            }
        }

        return false;
    }

    removeMatchingIgnores(network, query) {
        const trimmed = String(query || '').trim();
        if (!trimmed) {
            return [];
        }

        const queryLower = trimmed.toLowerCase();
        const normalizedQueryLower = this.normalizeMask(trimmed).toLowerCase();
        const isPlainNick = !/^\$a:/i.test(trimmed) && !/[!@*?]/.test(trimmed);
        const resolvedNickTarget = isPlainNick ? this._resolveTarget(network, { nick: trimmed }) : null;

        const candidates = this.listIgnores(network, { includeGlobal: true });
        const matchedIds = new Set();

        candidates.forEach((rule) => {
            const maskLower = rule.mask.toLowerCase();
            if (
                rule.id === trimmed ||
                maskLower === queryLower ||
                (normalizedQueryLower && maskLower === normalizedQueryLower) ||
                (resolvedNickTarget && this._ruleMatches(rule, resolvedNickTarget))
            ) {
                matchedIds.add(rule.id);
            }
        });

        if (matchedIds.size === 0) {
            return [];
        }

        const removed = [];
        const touchedScopes = new Set();

        for (let i = this.globalRules.length - 1; i >= 0; i--) {
            if (matchedIds.has(this.globalRules[i].id)) {
                removed.push(this.globalRules.splice(i, 1)[0]);
                touchedScopes.add('global:');
            }
        }

        const netKey = getNetKey(network);
        const netList = netKey ? this.networkRules[netKey] : null;
        if (netList) {
            for (let i = netList.length - 1; i >= 0; i--) {
                if (matchedIds.has(netList[i].id)) {
                    removed.push(netList.splice(i, 1)[0]);
                    touchedScopes.add(`network:${netKey}`);
                }
            }
        }

        touchedScopes.forEach((entry) => {
            if (entry === 'global:') {
                this._persistScope('global', '');
            } else {
                this._persistScope('network', entry.slice('network:'.length));
            }
        });

        this._syncUsersIgnoreFlag(null, true);

        if (this.state && typeof this.state.$emit === 'function') {
            removed.forEach((rule) => {
                this.state.$emit('ignores.changed', { action: 'remove', rule });
            });
        }

        return removed;
    }

    listIgnores(network, opts = {}) {
        const includeGlobal = opts.includeGlobal !== false;
        const result = [];

        if (network) {
            const netKey = getNetKey(network);
            const netList = netKey ? this.networkRules[netKey] : null;
            if (netList) {
                for (let i = 0; i < netList.length; i++) {
                    result.push(netList[i]);
                }
            }
        }

        if (includeGlobal) {
            for (let i = 0; i < this.globalRules.length; i++) {
                result.push(this.globalRules[i]);
            }
        }

        return result;
    }

    async loadIgnores(network = null) {
        if (this._canPersist()) {
            const globalRules = await this._readRulesFromStorage(this._globalStorageKey(), 'global', '');
            this._mergeRules(this.globalRules, globalRules);
        }

        if (network) {
            await this.loadNetworkIgnores(network);
        } else if (this.state && Array.isArray(this.state.networks)) {
            const seenKeys = new Set();
            for (let i = 0; i < this.state.networks.length; i++) {
                const net = this.state.networks[i];
                const netKey = getNetKey(net);
                if (netKey && !seenKeys.has(netKey)) {
                    seenKeys.add(netKey);
                    await this.loadNetworkIgnores(net);
                }
            }
        }

        this._syncUsersIgnoreFlag(network || null, false);
        return this.listIgnores(network);
    }

    async loadNetworkIgnores(network) {
        const netKey = getNetKey(network);
        if (!netKey) {
            return [];
        }

        if (this._canPersist()) {
            const loaded = await this._readRulesFromStorage(
                this._networkStorageKey(netKey),
                'network',
                netKey
            );
            const list = this._ensureNetworkList(netKey);
            this._mergeRules(list, loaded);
        }

        this._syncUsersIgnoreFlag(network, false);
        return this.networkRules[netKey] ? [...this.networkRules[netKey]] : [];
    }

    async clearIgnores(scope = null) {
        const clearGlobal = !scope || scope === 'all' || scope === 'global';
        const clearNetwork = !scope || scope === 'all' || scope === 'network';

        if (clearGlobal) {
            this.globalRules.splice(0, this.globalRules.length);
            if (this._canPersist()) {
                await this._removeStorageKey(this._globalStorageKey());
            }
        }

        if (clearNetwork) {
            const inMemoryKeys = Object.keys(this.networkRules);
            inMemoryKeys.forEach((netKey) => {
                this.networkRules[netKey].splice(0, this.networkRules[netKey].length);
                delete this.networkRules[netKey];
            });

            if (this._canPersist()) {
                const keysToRemove = new Set(
                    inMemoryKeys.map((netKey) => this._networkStorageKey(netKey))
                );

                if (typeof this.storage.listKeys === 'function') {
                    try {
                        const prefix = `${this.keyPrefix}:ignores:`;
                        const globalKey = this._globalStorageKey();
                        const storedKeys = await this.storage.listKeys(prefix);
                        if (Array.isArray(storedKeys)) {
                            storedKeys.forEach((k) => {
                                if (k !== globalKey) {
                                    keysToRemove.add(k);
                                }
                            });
                        }
                    } catch (err) {
                        log.error('Failed to list ignore storage keys:', err);
                    }
                }

                const removalList = Array.from(keysToRemove);
                for (let i = 0; i < removalList.length; i++) {
                    await this._removeStorageKey(removalList[i]);
                }
            }
        }

        if (clearGlobal && clearNetwork) {
            this._pmNotifyTimestamps.clear();
        }

        this._syncUsersIgnoreFlag(null, true);

        if (this.state && typeof this.state.$emit === 'function') {
            this.state.$emit('ignores.changed', { action: 'clear', scope: scope || 'all' });
        }
    }

    shouldNotifySuppressedPm(network, senderKey, cooldownMs = 300000) {
        const sender = String(senderKey || '').trim().toLowerCase();
        if (!sender) {
            return false;
        }

        const netKey = getNetKey(network);
        const cacheKey = `${netKey}\0${sender}`;
        const now = Date.now();
        const last = this._pmNotifyTimestamps.get(cacheKey);

        if (typeof last === 'number' && (now - last) < cooldownMs) {
            return false;
        }

        this._pmNotifyTimestamps.set(cacheKey, now);
        return true;
    }

    _syncUsersIgnoreFlag(network, resetUnmatched) {
        const networks = network ?
            [network] :
            (this.state && Array.isArray(this.state.networks) ? this.state.networks : []);

        for (let i = 0; i < networks.length; i++) {
            const net = networks[i];
            if (!net || !net.users) {
                continue;
            }

            const users = Object.values(net.users);
            for (let j = 0; j < users.length; j++) {
                const user = users[j];
                if (!user) {
                    continue;
                }

                const ignored = this.isIgnored(net, user);
                if (ignored) {
                    user.ignore = true;
                } else if (resetUnmatched && user.ignore) {
                    user.ignore = false;
                }
            }
        }
    }

    _mergeRules(targetList, incomingRules) {
        if (!Array.isArray(incomingRules) || incomingRules.length === 0) {
            return;
        }

        const seenMasks = new Set(targetList.map((rule) => rule.mask.toLowerCase()));
        incomingRules.forEach((rule) => {
            const maskLower = rule.mask.toLowerCase();
            if (!seenMasks.has(maskLower)) {
                seenMasks.add(maskLower);
                targetList.push(rule);
            }
        });
    }

    async _readRulesFromStorage(storageKey, scope, netKey) {
        if (!this._canPersist() || typeof this.storage.get !== 'function') {
            return [];
        }

        let raw = null;
        try {
            raw = await this.storage.get(storageKey);
        } catch (err) {
            log.error(`Failed to read ignores from storage (${storageKey}):`, err);
            return [];
        }

        if (!raw) {
            return [];
        }

        let parsed = null;
        try {
            parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch (err) {
            log.error(`Failed to parse stored ignores (${storageKey}):`, err);
            return [];
        }

        if (!Array.isArray(parsed)) {
            return [];
        }

        const rules = [];
        for (let i = 0; i < parsed.length; i++) {
            const item = parsed[i];
            if (!item || typeof item.mask !== 'string') {
                continue;
            }

            const mask = this.normalizeMask(item.mask);
            if (!mask) {
                continue;
            }

            rules.push({
                id: typeof item.id === 'string' && item.id ? item.id : generateRuleId(),
                mask,
                scope,
                netKey: scope === 'global' ? '' : netKey,
                createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
                note: typeof item.note === 'string' ? item.note : '',
            });
        }

        return rules;
    }

    _persistScope(scope, netKey) {
        if (!this._canPersist()) {
            return Promise.resolve();
        }

        const isGlobal = scope === 'global';
        if (!isGlobal && !netKey) {
            return Promise.resolve();
        }

        const storageKey = isGlobal ? this._globalStorageKey() : this._networkStorageKey(netKey);
        const list = isGlobal ? this.globalRules : (this.networkRules[netKey] || []);

        if (list.length === 0) {
            return this._removeStorageKey(storageKey);
        }

        const payload = JSON.stringify(list.map((rule) => ({
            id: rule.id,
            mask: rule.mask,
            scope: rule.scope,
            netKey: rule.netKey,
            createdAt: rule.createdAt,
            note: rule.note,
        })));

        try {
            return Promise.resolve(this.storage.set(storageKey, payload)).catch((err) => {
                log.error(`Failed to persist ignores (${storageKey}):`, err);
            });
        } catch (err) {
            log.error(`Failed to persist ignores (${storageKey}):`, err);
            return Promise.resolve();
        }
    }

    async _removeStorageKey(storageKey) {
        if (!this._canPersist()) {
            return;
        }

        try {
            if (typeof this.storage.remove === 'function') {
                await this.storage.remove(storageKey);
            } else if (typeof this.storage.set === 'function') {
                await this.storage.set(storageKey, null);
            }
        } catch (err) {
            log.error(`Failed to remove ignore storage key (${storageKey}):`, err);
        }
    }
}
