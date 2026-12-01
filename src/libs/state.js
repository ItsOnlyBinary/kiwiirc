'kiwi public';

import { reactive, shallowReactive, watch, effectScope, markRaw } from 'vue';
import EventEmitter from 'eventemitter3';

import * as Misc from '@/helpers/Misc';
import * as TextFormatting from '@/helpers/TextFormatting';
import { cloneDeep } from '@/helpers/utils';
import { configTemplates } from '@/res/configTemplates';
import { getFixedChannel, isFixedChannelLocked } from '@/composables/useLayout';
import NetworkState from './state/NetworkState';
import BufferState from './state/BufferState';
import UserState from './state/UserState';
import Message from './Message';
import IgnoreManager from './IgnoreManager';

function createNewState() {
    const stateObj = {
        // May be set by a StatePersistence instance
        persistence: null,

        // Settings may be overridden via config.json
        settings: cloneDeep(configTemplates.default),
        user_settings: {
        },
        connection: {
            // disconnected / connecting / connected
            status: 'connected',
            sessionId: '',
        },
        ui: {
            active_network: 0,
            active_buffer: '',
            last_active_buffers: [],
            app_has_focus: true,
            app_is_visible: true,
            app_width: 0,
            app_height: 0,
            is_touch: false,
            is_narrow: false,
            favicon_counter: 0,
            current_input: '',
            input_history: [],
            input_history_pos: 0,
            show_advanced_tab: false,
        },
        networks: [],
    };

    const userDict = {
        /*
        (network id): {
            (lowercase nick): UserState,
            (lowercase nick): UserState,
        },
        */
        networks: shallowReactive(Object.create(null)),
    };

    const bufferDict = {
        /*
        (network id): [
            BufferState,
            BufferState,
        ]
        */
        networks: shallowReactive(Object.create(null)),
    };

    // Messages are seperate from the above state object to keep them from being reactive. Saves CPU
    const messages = markRaw([
        /* {
            networkid: 1,
            buffer: '#kiwiirc',
            messages: [
                Message,
                Message
            ],
        }, */
    ]);

    const availableStartups = Object.create(null);
    const networkById = markRaw(new Map());

    const state = reactive(stateObj);
    const emitter = new EventEmitter();
    const scope = effectScope(true);

    Object.defineProperty(state, '$data', {
        get() {
            return state;
        },
        enumerable: false,
        configurable: true,
    });

    Object.defineProperty(state, 'ignores', {
        value: markRaw(new IgnoreManager(state)),
        enumerable: false,
        writable: true,
        configurable: true,
    });

    const stateMethods = {
        $on(event, fn) {
            if (Array.isArray(event)) {
                for (let i = 0; i < event.length; i++) {
                    state.$on(event[i], fn);
                }
            } else {
                emitter.on(event, fn);
            }
            return state;
        },

        $once(event, fn) {
            if (Array.isArray(event)) {
                for (let i = 0; i < event.length; i++) {
                    state.$once(event[i], fn);
                }
            } else {
                emitter.once(event, fn);
            }
            return state;
        },

        $off(event, fn) {
            if (arguments.length === 0) {
                emitter.removeAllListeners();
                return state;
            }

            if (Array.isArray(event)) {
                for (let i = 0; i < event.length; i++) {
                    state.$off(event[i], fn);
                }
                return state;
            }

            if (!fn) {
                emitter.removeAllListeners(event);
            } else {
                emitter.off(event, fn);
            }
            return state;
        },

        $emit(event, ...args) {
            emitter.emit(event, ...args);
            return state;
        },

        $watch(expOrFn, cb, opts) {
            let source = expOrFn;
            if (typeof expOrFn === 'string') {
                const parts = expOrFn.split('.');
                source = () => parts.reduce((acc, k) => (acc != null ? acc[k] : undefined), state);
            }
            return scope.run(() => watch(source, cb, opts)) || (() => {});
        },

        $set(target, key, val) {
            if (target != null) {
                target[key] = val;
                return target[key];
            }
            return val;
        },

        $delete(target, key) {
            if (target == null) {
                return;
            }
            if (Array.isArray(target)) {
                const idx = Number(key);
                if (Number.isInteger(idx) && idx >= 0 && String(idx) === String(key)) {
                    target.splice(idx, 1);
                    return;
                }
            }
            delete target[key];
        },

        _dispose() {
            scope.stop();
            emitter.removeAllListeners();
        },
        // Export enough state so that it can be imported in future to resume
        exportState(includeBuffers) {
            let toExport = {};

            if (includeBuffers) {
                toExport.networks = state.networks.map((network) => {
                    let networkObj = {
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
                        settings: cloneDeep(network.settings),
                        username: network.username,
                        gecos: network.gecos,
                        password: network.password,
                        hidden: network.hidden,
                        is_bnc: network.is_bnc,
                        buffers: [],
                    };

                    networkObj.buffers = network.buffers.map((buffer) => {
                        let bufferObj = {
                            name: buffer.name,
                            key: buffer.key,
                            enabled: !!buffer.enabled,
                            settings: cloneDeep(buffer.settings),
                            latest_messages: [],
                        };

                        buffer.latest_messages.forEach((msg) => {
                            bufferObj.latest_messages.push(msg.serialise());
                        });

                        return bufferObj;
                    });

                    return networkObj;
                });
            }

            toExport.user_settings = state.user_settings;

            return JSON.stringify(toExport);
        },

        // Import a previously exported state to continue that state
        importState(stateStr) {
            let importObj = JSON.parse(stateStr);
            if (importObj && importObj.networks) {
                this.resetState();
                importObj.networks.forEach((importNetwork) => {
                    let network = new NetworkState(
                        importNetwork.id,
                        state,
                        userDict,
                        bufferDict
                    );
                    network.name = importNetwork.name;
                    network.connection = { ...network.connection, ...importNetwork.connection };
                    network.auto_commands = importNetwork.auto_commands || '';
                    network.settings = importNetwork.settings;
                    // First check importNetwork.nick as this was used in older versions
                    // TODO: Eventually remove this importNetwork.nick check
                    network.nick = importNetwork.nick || importNetwork.connection.nick;
                    if (!network.connection.nick && importNetwork.nick) {
                        network.connection.nick = importNetwork.nick;
                    }
                    network.username = importNetwork.username;
                    network.gecos = importNetwork.gecos;
                    network.password = importNetwork.password;
                    network.hidden = importNetwork.hidden;
                    network.is_bnc = importNetwork.is_bnc;

                    this.networks.push(network);
                    networkById.set(network.id, network);

                    importNetwork.buffers.forEach((impBuffer) => {
                        let buffer = new BufferState(
                            impBuffer.name,
                            network.id,
                            state,
                            messages
                        );
                        buffer.key = impBuffer.key;
                        buffer.enabled = !!impBuffer.enabled;
                        buffer.settings = impBuffer.settings;

                        let latestMessages = impBuffer.latest_messages || [];
                        latestMessages.forEach((msg) => {
                            buffer.latest_messages.push(new Message(msg));
                        });

                        network.buffers.push(buffer);
                        if (network.bufferByLowerName) {
                            network.bufferByLowerName.set(buffer.name.toLowerCase(), buffer);
                        }
                    });
                });
            }

            if (importObj && importObj.user_settings) {
                this.user_settings = importObj.user_settings;
            }
        },

        resetState() {
            this.networks.forEach((network) => {
                if (network && typeof network.clearAllPartingBuffers === 'function') {
                    network.clearAllPartingBuffers();
                }
            });
            networkById.clear();
            this.user_settings = {};
            this.networks = [];
            messages.splice(0);
        },

        setting(name, val) {
            if (typeof val !== 'undefined') {
                let result;
                if (val === this.getSetting('settings.' + name)) {
                    // Remove setting from user_settings if its the default
                    result = this.setSetting('user_settings.' + name, null);
                } else {
                    // Setting any setting always goes into the user own settings space
                    result = this.setSetting('user_settings.' + name, val);
                }
                this.$emit('setting.changed', { name, value: val });
                return result;
            }

            // Check the user specific settings before reverting to global settings
            let userSetting = this.getSetting('user_settings.' + name);
            let result = typeof userSetting !== 'undefined' ?
                userSetting :
                this.getSetting('settings.' + name);

            return result;
        },

        // Accept 'dotted.notation' to read a state property of any depth
        getSetting(name) {
            let parts = name.split('.');
            let val = this.$data;

            for (let i = 0; i < parts.length; i++) {
                val = val[parts[i]];
                if (typeof val === 'undefined') {
                    break;
                }
            }

            return val;
        },

        // Accept 'dotted.notation' to set a state property of any depth
        setSetting(name, newVal) {
            let parts = name.split('.');
            let val = this.$data;

            for (let i = 0; i < parts.length; i++) {
                let propName = parts[i];
                let nextVal = val[propName];

                if (i < parts.length - 1 && typeof nextVal === 'undefined') {
                    val[propName] = {};
                    nextVal = val[propName];
                } else if (i === parts.length - 1) {
                    if (newVal === null) {
                        delete val[propName];
                    } else {
                        val[propName] = newVal;
                    }
                }

                val = nextVal;
            }

            return val;
        },

        getActiveNetwork() {
            return this.getNetwork(this.ui.active_network);
        },

        getNetwork(networkid) {
            let network = networkById.get(networkid);
            if (network) {
                return network;
            }

            return this.networks.find((net) => net.id === networkid);
        },

        getNetworkFromAddress(netAddr) {
            return this.networks.find((net) => {
                let isMatch = netAddr.toLowerCase() === net.connection.server.toLowerCase();
                return isMatch;
            });
        },

        getNetworkFromBncNetId(bncnetid) {
            return this.networks.find((net) => bncnetid === net.connection.bncnetid);
        },

        addNetwork(name, nick, serverInfo) {
            // Find the current largest ID and increment it by 1
            function networkidReduce(currentMax, network) {
                return network.id > currentMax ?
                    network.id :
                    currentMax;
            }
            let networkid = serverInfo.channelId ?
                parseInt(serverInfo.channelId, 10) :
                this.networks.reduce(networkidReduce, 0) + 1;

            let network = new NetworkState(networkid, state, userDict, bufferDict);
            network.name = name;
            network.username = serverInfo.username;
            network.gecos = serverInfo.gecos;
            network.password = serverInfo.account_password || '';
            network.connection.password = serverInfo.password;
            network.connection.nick = nick;
            network.connection.server = serverInfo.server || '';
            network.connection.port = serverInfo.port || 6667;
            network.connection.tls = serverInfo.tls || false;
            network.connection.path = serverInfo.path || '';
            network.connection.direct = !!serverInfo.direct;
            network.connection.path = serverInfo.path || '';
            network.connection.encoding = serverInfo.encoding || 'utf8';
            network.connection.bncnetid = serverInfo.bncnetid || '';

            if (serverInfo.services) {
                network.services = serverInfo.services;
            }

            this.networks.push(network);
            networkById.set(network.id, network);

            // Add the server server buffer
            this.addBuffer(network.id, '*').joined = true;

            let eventObj = { network };
            state.$emit('network.new', eventObj);

            return network;
        },

        removeNetwork(networkid) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return;
            }

            if (network.state === 'connected') {
                network.ircClient.quit();
            }

            while (network.buffers.length > 0) {
                this.removeBuffer(network.buffers[0]);
            }

            let findNewNetwork = false;
            if (network === this.getActiveNetwork()) {
                findNewNetwork = true;
            }

            let idx = this.networks.indexOf(network);
            if (idx > -1) {
                this.networks.splice(idx, 1);
            }
            if (typeof network.clearAllPartingBuffers === 'function') {
                network.clearAllPartingBuffers();
            }
            networkById.delete(network.id);

            if (findNewNetwork) {
                this.openLastActiveBuffer();
            }

            let eventObj = { network };
            state.$emit('network.removed', eventObj);
        },

        getActiveBuffer() {
            return this.getBufferByName(this.ui.active_network, this.ui.active_buffer);
        },

        setActiveBuffer(networkid, bufferName) {
            if (this.ui.active_network && this.ui.active_buffer) {
                const oldBuffer = this.getBufferByName(
                    this.ui.active_network,
                    this.ui.active_buffer,
                );
                if (oldBuffer) {
                    oldBuffer.isVisible = false;
                }
            }

            if (!networkid) {
                this.ui.active_network = 0;
                this.ui.active_buffer = '';
                return;
            }

            let targetBufferName = bufferName;
            if (isFixedChannelLocked(this)) {
                const fixedChannel = getFixedChannel(this);
                if (!targetBufferName || targetBufferName.toLowerCase() !== fixedChannel.toLowerCase()) {
                    const fixedBuffer = this.getOrAddBufferByName(networkid, fixedChannel);
                    targetBufferName = fixedBuffer ? fixedBuffer.name : fixedChannel;
                }
            }

            if (this.setting('useBufferHistory') && this.ui.active_network) {
                // Keep track of last 20 viewed buffers. When closing buffers we can go back
                // to one of the previous ones
                this.ui.last_active_buffers.push({
                    networkid: this.ui.active_network,
                    bufferName: this.ui.active_buffer,
                });

                let lastActive = this.ui.last_active_buffers;
                this.ui.last_active_buffers = lastActive.splice(lastActive.length - 20);
            }

            this.ui.active_network = networkid;
            this.ui.active_buffer = targetBufferName;

            let buffer = this.getBufferByName(networkid, targetBufferName);
            if (buffer) {
                buffer.isVisible = true;
            }
        },

        openLastActiveBuffer: function openLastActiveBuffer() {
            // if not using buffer history, just unset the active buffer
            if (!this.settings.useBufferHistory) {
                this.setActiveBuffer();
                return;
            }

            let targetNetwork;
            let targetBuffer;
            let lastActive = this.ui.last_active_buffers;

            // Find the last buffer in our history that still exists
            for (let i = lastActive.length - 1; i >= 0; i--) {
                let network = this.getNetwork(lastActive[i].networkid);
                if (!network) {
                    continue;
                }

                let buffer = network.bufferByName(lastActive[i].bufferName);
                if (!buffer) {
                    continue;
                }

                targetNetwork = network;
                targetBuffer = buffer;

                // Trim the buffer history to this point
                lastActive.splice(i);
                break;
            }

            // Try to find a suitable buffer
            if (!targetBuffer) {
                let network = this.getActiveNetwork() || this.networks[0];
                if (network) {
                    targetNetwork = network;
                    let buffer = network.buffers[1];
                    if (buffer) {
                        targetBuffer = buffer;
                    } else {
                        targetBuffer = network.serverBuffer();
                    }
                }
            }

            if (targetBuffer) {
                this.setActiveBuffer(targetNetwork.id, targetBuffer.name);
            } else {
                this.setActiveBuffer();
            }
        },

        updateBufferLastRead(networkid, bufferName) {
            let buffer = this.getBufferByName(networkid, bufferName);
            if (buffer) {
                buffer.last_read = Date.now();
                buffer.active_timeout = null;
            }
        },

        getOrAddBufferByName(networkid, bufferName) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return null;
            }

            let buffer = this.getBufferByName(networkid, bufferName);

            if (!buffer) {
                buffer = this.addBuffer(networkid, bufferName);
            }

            return buffer;
        },

        getBufferByName(networkid, bufferName) {
            if (!bufferName) {
                return null;
            }

            let network = this.getNetwork(networkid);
            if (!network) {
                return null;
            }

            let toMatch = bufferName.toLowerCase();
            if (network.bufferByLowerName) {
                let buffer = network.bufferByLowerName.get(toMatch);
                if (buffer) {
                    return buffer;
                }
                if (network.bufferByLowerName.size === network.buffers.length) {
                    return undefined;
                }
            }

            let buffer = network.buffers.find((b) => b.name.toLowerCase() === toMatch);

            return buffer;
        },

        addBuffer(networkid, bufferName) {
            if (!bufferName) {
                return false;
            }

            // Make sure we at least have this network
            let network = this.getNetwork(networkid);
            if (!network) {
                return false;
            }

            if (typeof network.clearBufferParting === 'function') {
                network.clearBufferParting(bufferName);
            }

            // If we already have this buffer, don't re-add it
            let buffer = this.getBufferByName(networkid, bufferName);
            if (buffer) {
                return buffer;
            }

            buffer = new BufferState(bufferName, network.id, state, messages);
            network.buffers.push(buffer);
            if (network.bufferByLowerName) {
                network.bufferByLowerName.set(bufferName.toLowerCase(), buffer);
            }

            let eventObj = { buffer };
            state.$emit('buffer.new', eventObj);

            return buffer;
        },

        removeBuffer(buffer) {
            let isActiveBuffer = (this.getActiveBuffer() === buffer);

            let network = this.getNetwork(buffer.networkid);
            if (!network) {
                return;
            }

            let eventObj = { buffer };
            state.$emit('buffer.close', eventObj);

            let bufferIdx = network.buffers.indexOf(buffer);
            if (bufferIdx > -1) {
                network.buffers.splice(bufferIdx, 1);
            }

            if (network.bufferByLowerName) {
                let lowerName = buffer.name.toLowerCase();
                if (network.bufferByLowerName.get(lowerName) === buffer) {
                    network.bufferByLowerName.delete(lowerName);
                }
            }

            let messageIdx = buffer.messagesObj ?
                messages.indexOf(buffer.messagesObj) :
                -1;
            if (messageIdx === -1) {
                messageIdx = messages.findIndex(
                    (m) => m.networkid === network.id && m.buffer === buffer.name
                );
            }
            if (messageIdx > -1) {
                messages.splice(messageIdx, 1);
            }

            if (buffer.isChannel() && buffer.joined) {
                if (typeof network.markBufferParting === 'function') {
                    network.markBufferParting(buffer.name);
                }
                network.ircClient.part(buffer.name);
            }

            // Remove the user from network state if no remaining common channels
            if (buffer.isQuery()) {
                let remainingBuffers = state.getBuffersWithUser(network.id, buffer.name);
                if (remainingBuffers.length === 0) {
                    state.removeUser(network.id, {
                        nick: buffer.name,
                    });
                }
            }

            if (isActiveBuffer) {
                this.openLastActiveBuffer();
            }

            // Remove this buffer from any users
            Object.keys(buffer.users).forEach((nick) => {
                let user = buffer.users[nick];
                delete user.buffers[buffer.id];
            });
        },

        addMessage(buffer, message) {
            // Some messages try to be added after a network has been removed, meaning no buffer
            // will be available
            let network = buffer ? buffer.getNetwork() : null;
            if (!buffer || !network) {
                return;
            }

            let user = message.nick ? this.getUser(buffer.networkid, message.nick) : null;
            let bufferMessage = message instanceof Message ?
                message :
                new Message(message, user);
            if (message instanceof Message && user && !bufferMessage.user) {
                bufferMessage.user = user;
                if (user.isBot) {
                    bufferMessage.fromBot = true;
                }
            }
            let isSystemOrSelf = (
                !message.nick ||
                message.nick === '*' ||
                (network.nick && message.nick.toLowerCase() === network.nick.toLowerCase())
            );
            if (!isSystemOrSelf) {
                if (user && user.ignore) {
                    bufferMessage.ignore = true;
                } else if (this.ignores && this.ignores.isIgnored(network, {
                    nick: message.nick,
                    ident: message.ident || (user && user.username) || '',
                    hostname: message.hostname || (user && user.host) || '',
                    account: (
                        message.account ||
                        (message.tags && message.tags.account) ||
                        (user && user.account) ||
                        ''
                    ),
                })) {
                    bufferMessage.ignore = true;
                }
            }

            buffer.addMessage(bufferMessage);

            // Increment the unread counter if this buffer is not active
            let includeAsActivity = false;
            let typesForActivty = ['privmsg', 'action', 'notice', 'wallops'];
            if (buffer.setting('traffic_as_activity') && message.type === 'traffic') {
                typesForActivty.push('traffic');
            }

            if (typesForActivty.indexOf(message.type) > -1) {
                includeAsActivity = true;
            }

            if (buffer.setting('server_as_activity') && buffer.isServer()) {
                includeAsActivity = true;
            }

            let isNewMessage = message.time >= buffer.last_read;
            let isHighlight = !network || buffer.isRaw() ?
                false :
                Misc.mentionsNick(bufferMessage.message, network.ircClient.user.nick);

            if (message.type && message.type === 'invite') {
                // Invites should be treated as highlights
                isHighlight = true;
            }

            // Check for extra custom highlight words
            let extraHighlights = (state.setting('highlights') || '').toLowerCase().split(' ');
            if (!isHighlight && !buffer.isRaw() && extraHighlights.length > 0) {
                extraHighlights.forEach((word) => {
                    if (!word) {
                        return;
                    }

                    if (bufferMessage.message.toLowerCase().indexOf(word) > -1) {
                        isHighlight = true;
                    }
                });
            }

            if (!buffer.isRaw() && state.setting('teamHighlights')) {
                let m = bufferMessage.message;
                let patterns = {
                    everyone: /(^|\s)@everybody($|\s|[,.;])/,
                    channel: /(^|\s)@channel($|\s|[,.;])/,
                    here: /(^|\s)@here($|\s|[,.;])/,
                };
                if (m.match(patterns.everyone) || m.match(patterns.channel)) {
                    isHighlight = true;
                }

                if (m.match(patterns.here) && network && !network.away) {
                    isHighlight = true;
                }
            }

            bufferMessage.isHighlight = isHighlight;

            if (isNewMessage && buffer.isVisible) {
                buffer.last_read = message.time;
            }

            // Handle buffer flags
            if (
                isNewMessage &&
                    includeAsActivity &&
                    !buffer.isVisible &&
                    !bufferMessage.ignore
            ) {
                buffer.incrementFlag('unread');
                if (isHighlight) {
                    buffer.flag('highlight', true);
                }
            }

            // Handle any notifications
            let settingAlertOn = buffer.setting('alert_on');
            let isSelf = !network ? false : message.nick === network.nick;
            if (
                isNewMessage &&
                    settingAlertOn !== 'never' &&
                    message.type !== 'nick' &&
                    message.type !== 'mode' &&
                    message.type !== 'traffic' &&
                    !buffer.isSpecial() &&
                    !bufferMessage.ignore &&
                    !isSelf
            ) {
                let notifyTitle = '';
                let notifyMessage = message.nick ?
                    message.nick + ': ' :
                    '';
                notifyMessage += message.message;

                if (isHighlight) {
                    notifyTitle = TextFormatting.t('notification_mentioned', { channel: buffer.name });
                } else if (settingAlertOn === 'message' && !isHighlight) {
                    notifyTitle = buffer.name;
                }

                if (notifyTitle) {
                    this.$emit('notification.show', notifyMessage, {
                        title: notifyTitle,
                        onclick: () => {
                            state.setActiveBuffer(buffer.networkid, buffer.name);

                            // Newer webkit browser use parent.focus() while older webkit uses
                            // window.focus()
                            if (parent && parent.focus) {
                                parent.focus();
                            }
                            if (window.focus) {
                                window.focus();
                            }
                        },
                    });
                }
            }

            if (
                !state.ui.app_has_focus &&
                    message.type !== 'traffic' &&
                    (
                        (buffer.setting('flash_title') === 'message') ||
                        (buffer.setting('flash_title') === 'highlight' && isHighlight)
                    )
            ) {
                this.$emit('notification.title', true);
            }

            this.$emit('message.new', { message: bufferMessage, buffer });
            return bufferMessage;
        },

        addMessageNoRepeat(buffer, message) {
            // Add a message to the buffer only if it does not match the previous message

            if (!buffer || !buffer.getNetwork()) {
                // Some messages try to be added after a network has been removed,
                // meaning no buffer will be available
                return;
            }

            let lastMessage = buffer.getLastMessage();
            if (lastMessage && lastMessage.message === message.message) {
                return;
            }

            this.addMessage(buffer, message);
        },

        getUser(networkid, nick, usersArr_) {
            let user = null;
            let users = usersArr_;

            if (!users) {
                let network = this.getNetwork(networkid);
                if (network) {
                    users = network.users;
                }
            }

            if (users) {
                user = users[nick.toUpperCase()];
            }

            return user;
        },

        // Modify a networks user array without hitting vues reactive system until fn()
        // has completed. Good for making large changes in bulk
        usersTransaction(networkid, fn) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return;
            }

            let users = Object.assign(Object.create(null), network.users);
            fn(users);
            network.users = users;
        },

        addUser(networkid, user, usersArr_) {
            let network = null;

            // Accept either a network ID or a direct network object
            if (typeof networkid === 'number') {
                network = this.getNetwork(networkid);
            } else {
                network = networkid;
            }

            if (!network) {
                return null;
            }

            let usersArr = usersArr_ || network.users;
            let userObj = null;

            if (!usersArr[user.nick.toUpperCase()]) {
                userObj = new UserState(network.id, user, state);
                usersArr[user.nick.toUpperCase()] = userObj;
            } else {
                // Update the existing user object with any new info we have
                userObj = state.getUser(network.id, user.nick, usersArr);
                Object.entries(user).forEach(([prop, val]) => {
                    if (typeof val !== 'undefined') {
                        userObj[prop] = val;
                    }
                });
            }

            if (userObj && this.ignores && this.ignores.isIgnored(network, userObj)) {
                userObj.ignore = true;
            }

            return userObj;
        },

        removeUser(networkid, user) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return;
            }

            let buffers = state.getBuffersWithUser(networkid, user.nick);
            buffers.forEach((buffer) => {
                state.removeUserFromBuffer(buffer, user.nick);
            });

            delete network.users[user.nick.toUpperCase()];
        },

        addMultipleUsersToBuffer(buffer, newUsers) {
            let network = this.getNetwork(buffer.networkid);
            let bufUsers = Object.assign(Object.create(null), buffer.users);

            state.usersTransaction(network.id, (users) => {
                newUsers.forEach((newUser) => {
                    let user = newUser.user;
                    let modes = newUser.modes;
                    let userObj = state.getUser(network.id, user.nick, users);

                    if (!userObj) {
                        userObj = this.addUser(network, user, users);
                    }
                    bufUsers[userObj.nick.toUpperCase()] = userObj;

                    // Add the buffer to the users buffer list
                    if (!userObj.buffers[buffer.id]) {
                        userObj.buffers[buffer.id] = reactive({
                            modes: modes || [],
                            buffer: buffer,
                        });
                    } else {
                        userObj.buffers[buffer.id].modes = modes || [];
                    }
                });
            });

            buffer.users = shallowReactive(bufUsers);
        },

        addUserToBuffer(buffer, user, modes) {
            let network = this.getNetwork(buffer.networkid);
            let userObj = state.getUser(network.id, user.nick);

            if (!userObj) {
                userObj = this.addUser(network, user);
            } else {
                // Verify the user object is correct
                Object.entries(user).forEach(([prop, val]) => {
                    if (userObj[prop] !== val) {
                        userObj[prop] = val;
                    }
                });
                if (this.ignores && this.ignores.isIgnored(network, userObj)) {
                    userObj.ignore = true;
                }
            }

            buffer.addUser(userObj);

            // Add the buffer to the users buffer list
            if (!userObj.buffers[buffer.id]) {
                userObj.buffers[buffer.id] = reactive({
                    modes: modes || [],
                    buffer: buffer,
                });
            } else {
                userObj.buffers[buffer.id].modes = modes || [];
            }
        },

        removeUserFromBuffer(buffer, nick) {
            buffer.removeUser(nick);
        },

        getBuffersWithUser(networkid, nick) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return [];
            }

            let buffers = [];
            network.buffers.forEach((buffer) => {
                if (buffer.hasNick(nick)) {
                    buffers.push(buffer);
                } else if (nick === network.nick && buffer.isQuery()) {
                    buffers.push(buffer);
                }
            });

            return buffers;
        },

        clearNickColours() {
            this.networks.forEach((network) => {
                // Clear user colours
                Object.values(network.users).forEach((user) => {
                    user.colour = '';
                });

                // Re-render messages with user colours
                Object.values(network.buffers).forEach((buffer) => {
                    buffer.getMessages().forEach((msg) => {
                        if (msg.hasUserLink) {
                            msg.hasRendered = false;
                            msg.html = '';
                        }
                    });
                });
            });
        },

        changeUserNick(networkid, oldNick, newNick) {
            let network = this.getNetwork(networkid);
            if (!network) {
                return;
            }

            let user = state.getUser(network.id, oldNick);
            if (!user) {
                return;
            }

            let normalisedNew = newNick.toUpperCase();
            let normalisedOld = oldNick.toUpperCase();

            user.key = normalisedNew;
            user.nick = newNick;
            user.colour = '';

            // If the nick has completely changed (ie. not just a case change) then update all
            // associated buffers user lists
            if (normalisedOld !== normalisedNew) {
                network.users[normalisedNew] = network.users[normalisedOld];
                delete network.users[normalisedOld];

                Object.keys(user.buffers).forEach((bufferId) => {
                    let buffer = user.buffers[bufferId].buffer;
                    if (!buffer.addUserBatch.queue().includes(user)) {
                        // The user is not in the queue to be added to the buffer
                        buffer.users[normalisedNew] = buffer.users[normalisedOld];
                        delete buffer.users[normalisedOld];
                    }
                });
            }

            if (this.ignores && this.ignores.isIgnored(network, user)) {
                user.ignore = true;
            }

            let buffer = this.getBufferByName(network.id, oldNick);
            if (buffer) {
                buffer.rename(newNick);
            }
        },

        getStartups() {
            return availableStartups;
        },
    };

    Object.keys(stateMethods).forEach((name) => {
        Object.defineProperty(state, name, {
            value: stateMethods[name].bind(state),
            enumerable: false,
            writable: true,
            configurable: true,
        });
    });

    return state;
}

let instance = null;
function singleton() {
    instance = instance || createNewState();
    return instance;
}

singleton.create = function createState() {
    return createNewState();
};

singleton.recreate = function recreateState() {
    if (instance) {
        instance._dispose();
        instance.resetState();
    }

    instance = createNewState();
    return instance;
};

export default singleton;
