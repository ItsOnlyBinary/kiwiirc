/** @module */

import { reactive, shallowReactive, markRaw, isReactive } from 'vue';
import { def } from './common';
import * as IrcClient from '../IrcClient';

/** The IRC network instance */
export default class NetworkState {
    constructor(id, appState, userDict, bufferDict) {
        // Enumerable properties that become reactive under Vue
        this.id = id;
        this.name = '';
        this.editable_name = false;
        // State of the transport
        this.state = 'disconnected';
        this.state_error = '';
        // Last error from the IRC server. Resets on reconnect
        this.last_error = '';
        this.auto_commands = '';
        this.is_znc = false;
        this.is_bnc = false;
        this.hidden = false;
        this.channel_list = markRaw([]);
        this.channel_list_state = '';
        // The IRCd type as mentioned in the 002 numeric
        this.ircd = '';
        // Network name reported by IRC 005 RPL_ISUPPORT NETWORK
        this.isupportNetwork = '';
        // Validated https: icon URL reported by IRC 005 RPL_ISUPPORT draft/ICON
        this.iconUrl = '';
        // Whether the server advertised UTF8ONLY in IRC 005 RPL_ISUPPORT
        this.utf8Only = false;
        this.connection = {
            server: '',
            port: 6667,
            tls: false,
            path: '',
            // Server password
            password: '',
            direct: false,
            encoding: 'utf8',
            bncnetid: '',
            nick: '',
        };
        this.settings = {
            show_raw_caps: false,
        };
        this.nick = '';
        this.username = '';
        this.gecos = '';
        // SASL password
        this.account = {
            account: '',
            password: '',
        };
        this.password = '';
        this.away = '';

        // Some non-enumerable properties (vues $watch won't cover these properties)
        def(this, 'appState', appState, false);
        def(this, 'userDict', markRaw(userDict), false);
        def(this, 'bufferDict', markRaw(bufferDict), false);
        def(this, 'frameworkClient', null, true);

        // Pending private messages awaiting whois operator check
        def(this, 'pendingPms', markRaw([]), false);

        // O(1) lowercase buffer name index and in-flight parting channel guard
        def(this, 'bufferByLowerName', markRaw(new Map()), false);
        def(this, 'partingBuffers', markRaw(new Map()), false);

        userDict.networks[this.id] = shallowReactive(Object.create(null));
        bufferDict.networks[this.id] = shallowReactive([]);

        const self = reactive(this);
        return self;
    }

    get users() {
        return this.userDict.networks[this.id];
    }

    set users(newVal) {
        this.userDict.networks[this.id] = isReactive(newVal) ? newVal : shallowReactive(newVal);
    }

    get ircClient() {
        if (!this.frameworkClient) {
            this.frameworkClient = markRaw(IrcClient.create(this.appState, this));
        }

        return this.frameworkClient;
    }

    get buffers() {
        return this.bufferDict.networks[this.id];
    }

    connect(...args) {
        this.ircClient.connect(...args);
    }

    bufferByName(name) {
        return this.appState.getBufferByName(this.id, name);
    }

    serverBuffer() {
        return this.appState.getBufferByName(this.id, '*');
    }

    getStorageKey() {
        const ircNetworkName = this.frameworkClient &&
            this.frameworkClient.network &&
            this.frameworkClient.network.options &&
            this.frameworkClient.network.options.NETWORK;

        const rawKey = (typeof ircNetworkName === 'string' && ircNetworkName.trim()) ||
            (typeof this.isupportNetwork === 'string' && this.isupportNetwork.trim()) ||
            (this.connection && typeof this.connection.server === 'string' && this.connection.server.trim()) ||
            (typeof this.name === 'string' && this.name.trim()) ||
            '';

        return rawKey.toLowerCase();
    }

    setting(name, val) {
        if (typeof val !== 'undefined') {
            if (!this.settings) {
                this.settings = {};
            }
            if (val === null) {
                delete this.settings[name];
            } else {
                this.settings[name] = val;
            }
            if (this.appState && typeof this.appState.$emit === 'function') {
                this.appState.$emit('network.setting.changed', {
                    network: this,
                    name,
                    value: val,
                });
            }
            return val;
        }

        return this.settings ? this.settings[name] : undefined;
    }

    maybeUpdateChannelList() {
        if (['requested', 'updating'].includes(this.channel_list_state)) {
            return;
        }

        this.channel_list_state = 'requested';
        this.ircClient.raw('LIST');
    }

    isChannelName(input) {
        if (typeof input !== 'string' || !input) {
            return false;
        }

        let chanPrefixes = this.ircClient.network.supports('CHANTYPES') || '#&';
        return chanPrefixes.indexOf(input[0]) > -1;
    }

    showServerBuffer(tabName) {
        this.appState.$emit('active.component', null);
        this.appState.setActiveBuffer(this.id, this.serverBuffer().name);
        // Hacky, but the server buffer component listens for events to switch
        // between tabs
        setTimeout(() => {
            this.appState.$emit('server.tab.show', tabName || 'settings');
        }, 0);
    }

    /**
     * Check if a nick is exempt from block PM's
     * @param {String} nick of the user to check
     * @returns {Boolean} If the boolean is null a whois check is required
     */
    isNickExemptFromPmBlocks(nick) {
        // Check if nick is op of shared channel
        let buffers = this.appState.getBuffersWithUser(this.id, nick);
        for (let i = 0; i < buffers.length; i++) {
            let buffer = buffers[i];
            if (buffer.isUserAnOp(nick)) {
                return true;
            }
        }

        let user = this.appState.getUser(this.id, nick);
        if (!user || !user.hasWhois) {
            // if we have not seen or whois the user they might be a network oper
            // so return null then a whois can be performed
            return null;
        }

        if (user.operator) {
            return true;
        }
        return false;
    }

    currentUser() {
        return this.appState.getUser(this.id, this.nick);
    }

    userByName(nick) {
        return this.appState.getUser(this.id, nick);
    }

    markBufferParting(channelName, timeoutMs = 10000) {
        if (!channelName) {
            return;
        }

        let lowerName = channelName.toLowerCase();
        let existing = this.partingBuffers.get(lowerName);
        if (existing && existing.timer) {
            clearTimeout(existing.timer);
        }

        let timer = setTimeout(() => {
            this.partingBuffers.delete(lowerName);
        }, timeoutMs);

        this.partingBuffers.set(lowerName, { timer });
    }

    clearBufferParting(channelName) {
        if (!channelName) {
            return;
        }

        let lowerName = channelName.toLowerCase();
        let existing = this.partingBuffers.get(lowerName);
        if (existing) {
            if (existing.timer) {
                clearTimeout(existing.timer);
            }
            this.partingBuffers.delete(lowerName);
        }
    }

    isBufferParting(channelName) {
        if (!channelName) {
            return false;
        }

        return this.partingBuffers.has(channelName.toLowerCase());
    }

    clearAllPartingBuffers() {
        this.partingBuffers.forEach((entry) => {
            if (entry && entry.timer) {
                clearTimeout(entry.timer);
            }
        });
        this.partingBuffers.clear();
    }
}
