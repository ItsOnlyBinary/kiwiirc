/** @module */

import { reactive, shallowReactive, markRaw } from 'vue';
import { def } from './common';
import batchedAdd from '../batchedAdd';
import * as bufferTools from '../bufferTools';
import { splitUtf8Lines, sendTaggedAction } from '../ircv3';

let nextBufferId = 0;

/** The IRC buffer instance */
export default class BufferState {
    constructor(name, networkid, state, messageDict) {
        // Enumerable properties that become reactive under Vue
        this.id = nextBufferId++;
        this.networkid = networkid;
        this.name = name;
        this.topics = [];
        this.topic_by = '';
        this.topic_when = 0;
        this.key = '';
        this.joined = false;
        this.enabled = true;
        this.created_at = null;
        this.users = shallowReactive(Object.create(null));
        this.modes = Object.create(null);
        this.flags = {
            unread: 0,
            highlight: false,
            has_opened: false,
            channel_badkey: false,
            chathistory_available: true,
            requested_modes: false,
            requested_banlist: false,
            requested_invitelist: false,
            is_visible: false,
            is_requesting_chathistory: false,
        };
        this.settings = { };
        this.last_read = 0;
        // Server time (ms) of the last `draft/read-marker` value sent to / received from the server
        this.remote_last_read = 0;
        this.active_tab = null;
        this.active_timeout = null;
        this.message_count = 0;
        this.current_input = '';
        this.input_history = [];
        this.input_history_pos = 0;
        this.show_input = true;
        this.latest_messages = [];

        // Counter for chathistory requests. While this value is 0, it means that this buffer is
        // still loading messages
        this.chathistory_request_count = 0;

        // Some non-enumerable properties (vues $watch won't cover these properties)
        def(this, 'state', state, false);
        def(this, 'messageDict', markRaw(messageDict), false);

        let messagesObj = markRaw({
            networkid: this.networkid,
            buffer: this.name,
            messages: [],
            messageIds: Object.create(null),
        });
        this.messageDict.push(messagesObj);
        def(this, 'messagesObj', messagesObj, false);

        def(this, 'isMessageTrimming', true, true);

        const self = reactive(this);

        def(this, 'addMessageBatch', markRaw(createMessageBatch(self)), false);
        def(this, 'addUserBatch', markRaw(createUserBatch(self)), false);

        // poll who to update away status if away-notify is not enabled
        if (self.isChannel()) {
            maybeStartWhoLoop(self);
        }

        // When the network re-connects, we reset the chathistory request counter.
        // This will make the `getLoadingState()` stay as 'loading' while the chathistory reloads.
        function onNetworkConnecting(event) {
            if (event.network === this.getNetwork()) {
                this.chathistory_request_count = 0;
            }
        }

        function onNetworkMotd(event, network) {
            const bufferNetwork = this.getNetwork();
            if (
                network !== bufferNetwork
                || !bufferNetwork.ircClient.chathistory.isSupported()
                || !this.isQuery()
            ) {
                return;
            }

            if (['all', 'queries'].includes(this.setting('auto_request_history'))) {
                this.requestLatestScrollback();
            }
        }

        // Clean up the previous event and itself when the buffer is closed.
        function onBufferClose(event) {
            if (event.buffer === this) {
                this.state.$off('network.connecting', onNetworkConnectingBound);
                this.state.$off('buffer.close', onBufferCloseBound);
                this.state.$off('irc.motd', onNetworkMotdBound);
            }
        }

        const onNetworkConnectingBound = onNetworkConnecting.bind(self);
        const onBufferCloseBound = onBufferClose.bind(self);
        const onNetworkMotdBound = onNetworkMotd.bind(self);

        state.$on('network.connecting', onNetworkConnectingBound);
        state.$on('buffer.close', onBufferCloseBound);
        state.$on('irc.motd', onNetworkMotdBound);

        return self;
    }

    get topic() {
        return this.topics[0] ?? '';
    }

    set topic(newVal) {
        const maxLength = 5;
        this.topics.unshift(newVal);
        if (this.topics.length > maxLength) {
            this.topics.length = maxLength;
        }
    }

    get isVisible() {
        return this.flag('is_visible');
    }

    set isVisible(_newVal) {
        let newVal = _newVal;

        if (this.active_tab && this.active_tab !== 'messages') {
            // Prevent newVal from being true if we are on a tabbed buffer
            // and the active tab is not 'messages'
            newVal = false;
        }

        this.flag('is_visible', newVal);

        if (newVal) {
            this.flag('unread', 0);
            this.flag('highlight', false);
            this.markAsRead(true);

            return;
        }

        // Buffer is no longer visible
        if (this.active_timeout) {
            this.markAsRead(false);
        }
    }

    getNetwork() {
        return this.state.getNetwork(this.networkid);
    }

    getMessages() {
        return this.messagesObj ?
            this.messagesObj.messages :
            [];
    }

    getLastMessage() {
        let messages = this.getMessages();
        if (messages.length === 0) {
            return undefined;
        }
        return messages[messages.length - 1];
    }

    clearMessages() {
        this.messagesObj.messages.splice(0, this.messagesObj.messages.length);
        this.messagesObj.messageIds = Object.create(null);
        this.message_count++;
    }

    // Remove a block of messages between a time (server-time) range. Inclusive.
    clearMessageRange(startTime, endTime) {
        this.messagesObj.messages = this.messagesObj.messages.filter((message) => {
            if (message.server_time < startTime || message.server_time > endTime) {
                return true;
            }

            // This message will be removed
            delete this.messagesObj.messageIds[message.id];
            return false;
        });

        // Mark that something changed
        this.message_count++;
    }

    isServer() {
        return this.name === '*';
    }

    isRaw() {
        return this.name === '*raw';
    }

    isChannel() {
        let chanPrefixes = ['#', '&'];
        let ircNetwork = this.getNetwork().ircClient.network;
        if (ircNetwork && ircNetwork.options.CHANTYPES) {
            chanPrefixes = ircNetwork.options.CHANTYPES;
        }

        return chanPrefixes.indexOf(this.name[0]) > -1;
    }

    isQuery() {
        let chanPrefixes = ['#', '&'];
        let ircNetwork = this.getNetwork().ircClient.network;
        if (ircNetwork && ircNetwork.options.CHANTYPES) {
            chanPrefixes = ircNetwork.options.CHANTYPES;
        }

        return chanPrefixes.indexOf(this.name[0]) === -1 &&
            !this.isSpecial() &&
            !this.isServer();
    }

    isSpecial() {
        // Special buffer names (Usually controller queries, like *status or *raw).
        // Server buffer '*' is not included in this classification.
        let name = this.name;
        return name[0] === '*' && name.length > 1;
    }

    isUserAnOp(nick) {
        let user = this.state.getUser(this.networkid, nick);
        if (!user) {
            return false;
        }

        let userBufferInfo = user.buffers[this.id];
        if (!userBufferInfo) {
            return false;
        }

        let modes = userBufferInfo.modes;
        let opModes = ['Y', 'y', 'q', 'a', 'o', 'h'];
        let hasOp = (modes || []).find((mode) => opModes.indexOf(mode.toLowerCase()) > -1);

        return !!hasOp;
    }

    /**
     * Get a users prefix symbol on a buffer from its modes
     * @param {Object} user The user object
     */
    userModePrefix(user) {
        // The user may not be on the buffer
        if (!user.buffers[this.id]) {
            return '';
        }

        let modes = user.buffers[this.id].modes;
        if (modes.length === 0) {
            return '';
        }

        let network = this.getNetwork();
        let netPrefixes = network.ircClient.network.options.PREFIX;
        // Find the first (highest) netPrefix in the users buffer modes
        let prefix = (netPrefixes || []).find((p) => modes.indexOf(p.mode) > -1);

        return prefix ?
            prefix.symbol :
            '';
    }

    /**
     * Get a users mode on a buffer
     * @param user {Object} The user object
     */
    userMode(user) {
        // The user may not be on the buffer
        if (!user.buffers[this.id]) {
            return '';
        }

        let modes = user.buffers[this.id].modes;
        if (modes.length === 0) {
            return '';
        }

        // if there is only one mode just return it
        if (modes.length === 1) {
            return modes[0];
        }

        let network = this.getNetwork();
        let netPrefixes = network.ircClient.network.options.PREFIX;
        // Find the first (highest) netPrefix in the users buffer modes
        let prefix = (netPrefixes || []).find((p) => modes.indexOf(p.mode) > -1);

        return prefix ?
            prefix.mode :
            '';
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
            if (this.state && typeof this.state.$emit === 'function') {
                this.state.$emit('buffer.setting.changed', {
                    buffer: this,
                    network: this.getNetwork(),
                    name,
                    value: val,
                });
            }
            return val;
        }

        // Check the buffer specific settings before reverting to global settings
        let result = this.settings && typeof this.settings[name] !== 'undefined' ?
            this.settings[name] :
            this.state.setting('buffers.' + name);

        return result;
    }

    rename(newName) {
        let network = this.getNetwork();
        let oldName = this.name;
        let setActive = this.state.getActiveBuffer() === this;

        if (network && network.bufferByLowerName) {
            let oldLower = oldName.toLowerCase();
            if (network.bufferByLowerName.get(oldLower) === this) {
                network.bufferByLowerName.delete(oldLower);
            }
            network.bufferByLowerName.set(newName.toLowerCase(), this);
        }

        this.name = newName;
        if (this.messagesObj) {
            this.messagesObj.buffer = newName;
        }

        if (setActive) {
            this.state.setActiveBuffer(network.id, newName);
        }

        if (this.state && typeof this.state.$emit === 'function') {
            this.state.$emit('buffer.rename', {
                buffer: this,
                oldName,
                newName,
            });
        }
    }

    flag(name, val) {
        if (typeof val !== 'undefined') {
            this.flags[name] = val;
            return val;
        }

        return this.flags[name];
    }

    requestScrollback(_direction) {
        let direction = _direction || 'backward';
        let time = '';
        let chathistoryFuncName = 'before';

        // Going backwards takes the earliest message we already have and requests messages
        // before it. Going forward takes the last message we have and requests messages after
        // it.

        if (direction === 'backward') {
            let lastMessage = this.getMessages().reduce((earliest, current) => {
                let ignoreTypes = ['traffic', 'topic', 'connection', 'presence'];
                let validType = ignoreTypes.indexOf(earliest.type) === -1;
                if (validType && earliest.time && earliest.time < current.time) {
                    return earliest;
                }
                return current;
            }, this.getMessages()[0]);

            chathistoryFuncName = 'before';
            time = lastMessage ?
                new Date(lastMessage.server_time) :
                new Date();
        } else if (direction === 'forward') {
            let firstMessage = this.getMessages().reduce((latest, current) => {
                let ignoreTypes = ['traffic', 'topic', 'connection', 'presence'];
                let validType = ignoreTypes.indexOf(latest.type) === -1;
                if (validType && latest.time && latest.time > current.time) {
                    return latest;
                }
                return current;
            }, this.getMessages()[0]);

            chathistoryFuncName = 'after';
            time = firstMessage ?
                new Date(firstMessage.server_time) :
                new Date();
        } else {
            throw new Error('Invalid direction for requestScrollback(): ' + _direction);
        }

        getBufferHistory(this, chathistoryFuncName, time);
    }

    requestLatestScrollback() {
        getBufferHistory(this, 'latest', '*');
    }

    markAsRead(delayed) {
        if (this.active_timeout) {
            clearTimeout(this.active_timeout);
            this.active_timeout = null;
        }
        if (delayed) {
            this.active_timeout = setTimeout(
                this.markAsRead.bind(this),
                10000,
                false
            );
        } else {
            this.last_read = Math.max(this.last_read || 0, Date.now());

            // If running under a bouncer, set it on the server-side too
            let network = this.getNetwork();
            let allowedUpdate = !network ? false : this.isChannel() || this.isQuery();
            if (allowedUpdate && network.connection.bncnetid) {
                network.ircClient.bnc.bufferSeen(network.connection.bncnetid, this.name);
            }

            if (allowedUpdate) {
                this.syncReadMarker();
            }
        }
    }

    /**
     * Find the newest message in this buffer carrying a server provided `time` tag.
     * @returns {{ iso: string, ms: number }|null}
     */
    getLatestServerTimestamp() {
        let messages = this.getMessages();
        let latest = null;
        for (let i = messages.length - 1; i >= 0; i--) {
            let msg = messages[i];
            let timeTag = msg && msg.tags && msg.tags.time;
            if (typeof timeTag !== 'string' || !timeTag) {
                continue;
            }
            let ms = Date.parse(timeTag);
            if (Number.isNaN(ms) || ms <= 0) {
                continue;
            }
            if (!latest || ms > latest.ms) {
                latest = { iso: timeTag, ms };
            }
        }
        return latest;
    }

    /**
     * Send a `draft/read-marker` MARKREAD for the newest server timestamped message in this
     * buffer. The timestamp always corresponds to a real message `time` tag and is never `*`.
     * Only sent when newer than the last known remote read marker to avoid duplicates.
     * @param {Date|number|string} [timestamp] Optional explicit server timestamp
     * @returns {boolean}
     */
    syncReadMarker(timestamp) {
        let network = this.getNetwork();
        let ircClient = network && network.ircClient;
        if (
            !ircClient ||
            !ircClient.readMarker ||
            typeof ircClient.readMarker.isSupported !== 'function' ||
            !ircClient.readMarker.isSupported()
        ) {
            return false;
        }
        if (!this.isChannel() && !this.isQuery()) {
            return false;
        }

        let candidate = null;
        if (timestamp && timestamp !== '*') {
            let ms = NaN;
            if (timestamp instanceof Date) {
                ms = timestamp.getTime();
            } else if (typeof timestamp === 'number') {
                ms = timestamp;
            } else {
                ms = Date.parse(String(timestamp).replace(/^timestamp=/, ''));
            }
            if (typeof ms === 'number' && !Number.isNaN(ms) && ms > 0) {
                candidate = { iso: timestamp, ms };
            }
        } else {
            candidate = this.getLatestServerTimestamp();
        }

        if (!candidate || candidate.ms <= (this.remote_last_read || 0)) {
            return false;
        }

        let sent = ircClient.readMarker.set(this.name, candidate.iso);
        if (sent) {
            this.remote_last_read = candidate.ms;
        }
        return sent;
    }

    /**
     * O(1) lookup of a message by its id / msgid. Falls back to the pending batch queue in case
     * the message has not been flushed into the buffer yet.
     * @param {string} msgid
     * @returns {Message|undefined}
     */
    getMessageById(msgid) {
        if (!msgid) {
            return undefined;
        }
        let found = this.messagesObj &&
            this.messagesObj.messageIds &&
            this.messagesObj.messageIds[msgid];
        if (found) {
            return found;
        }

        let queue = this.addMessageBatch && typeof this.addMessageBatch.queue === 'function' ?
            this.addMessageBatch.queue() :
            [];
        for (let i = queue.length - 1; i >= 0; i--) {
            let msg = queue[i];
            if (msg && (msg.id === msgid || msg.msgid === msgid)) {
                return msg;
            }
        }
        return undefined;
    }

    /**
     * Redact (delete) a message via `draft/message-redaction`.
     * No default reason is sent when none is given.
     * @param {string} msgid
     * @param {string} [reason]
     * @returns {boolean}
     */
    redactMessage(msgid, reason) {
        let network = this.getNetwork();
        let ircClient = network && network.ircClient;
        if (!ircClient || !ircClient.redaction) {
            return false;
        }
        return ircClient.redaction.redact(this.name, msgid, reason);
    }

    /**
     * React to a message with `+draft/react`. Applied optimistically; applying again when
     * the echo arrives is idempotent since reactions are deduplicated per nick.
     * @param {string} msgid
     * @param {string} reaction
     * @returns {boolean}
     */
    reactToMessage(msgid, reaction) {
        let network = this.getNetwork();
        let ircClient = network && network.ircClient;
        if (!ircClient || !ircClient.reactions) {
            return false;
        }
        let sent = ircClient.reactions.react(this.name, msgid, reaction);
        if (sent) {
            let targetMsg = this.getMessageById(msgid);
            if (targetMsg && typeof targetMsg.applyReaction === 'function') {
                targetMsg.applyReaction(network.nick, reaction, true);
                this.message_count++;
            }
        }
        return sent;
    }

    /**
     * Remove a reaction from a message with `+draft/unreact`. Applied optimistically.
     * @param {string} msgid
     * @param {string} reaction
     * @returns {boolean}
     */
    unreactToMessage(msgid, reaction) {
        let network = this.getNetwork();
        let ircClient = network && network.ircClient;
        if (!ircClient || !ircClient.reactions) {
            return false;
        }
        let sent = ircClient.reactions.unreact(this.name, msgid, reaction);
        if (sent) {
            let targetMsg = this.getMessageById(msgid);
            if (targetMsg && typeof targetMsg.removeReaction === 'function') {
                targetMsg.removeReaction(network.nick, reaction, true);
                this.message_count++;
            }
        }
        return sent;
    }

    /**
     * Send a reply to a message using the `+reply` client tag.
     * @param {string} msgid
     * @param {string} text
     * @param {object} opts
     */
    replyToMessage(msgid, text, opts = {}) {
        if (!msgid) {
            this.say(text, opts);
            return;
        }
        this.say(text, {
            ...opts,
            tags: {
                ...(opts.tags || {}),
                '+reply': String(msgid),
            },
        });
    }

    incrementFlag(flagName) {
        this.flags[flagName] = (this.flags[flagName] || 0) + 1;
    }

    addUser(user) {
        this.addUserBatch(user);
    }

    hasNick(nick) {
        let nickUpper = nick.toUpperCase();
        return (
            nickUpper in this.users
            || this.addUserBatch.queue().some((u) => u.nick.toUpperCase() === nickUpper)
            || (this.isQuery() && this.name.toUpperCase() === nickUpper)
        );
    }

    hasMode(mode) {
        return Object.keys(this.modes).indexOf(mode) > -1;
    }

    shouldShareTyping() {
        let network = this.getNetwork();
        if (!this.setting('share_typing')) {
            // Feature disabled
            return false;
        }
        if (!this.isChannel() && !this.isQuery()) {
            // Qnly share tying with channels and queries
            return false;
        }
        if (this.isChannel() && !this.joined) {
            // Channel is in an unjoined state
            return false;
        }
        if (this.hasMode('m') && !this.userMode(network.currentUser())) {
            // Channel is moderated (+m) and we do not have a user mode +v or above
            return false;
        }
        return true;
    }

    banUser(user) {
        if (!user.username || !user.host) {
            return;
        }

        let banMask = user.createBanMask();
        this.getNetwork().ircClient.raw('MODE', this.name, '+b', banMask);
    }

    kickUser(user, _reason) {
        let reason = _reason || this.state.setting('buffers.default_kick_reason');
        this.getNetwork().ircClient.raw('KICK', this.name, user.nick, reason);
    }

    banKickUser(user, reason) {
        this.banUser(user);
        this.kickUser(user, reason);
    }

    removeUser(nick) {
        let userObj = this.state.getUser(this.networkid, nick);

        // A user could be queued to be added, so make sure it's not there as it
        // would just be added again. Eg. user joins/parts during a flood
        let queue = this.addUserBatch.queue();
        for (let i = queue.length - 1; i >= 0; i--) {
            if (queue[i] === userObj) {
                queue.splice(i, 1);
            }
        }

        delete this.users[nick.toUpperCase()];

        if (userObj) {
            delete userObj.buffers[this.id];
        }
    }

    clearUsers() {
        // Users could be queued to be added, so make sure to clear them as they
        // would just be added again. Eg. user joins/parts during a flood
        this.addUserBatch && this.addUserBatch.queue().splice(0);

        Object.values(this.users).forEach((userObj) => {
            delete userObj.buffers[this.id];
        });

        this.users = shallowReactive(Object.create(null));
    }

    addMessage(message) {
        this.addMessageBatch(message);
    }

    updateLatestMessages(message) {
        if (!['privmsg', 'notice'].includes(message.type)) {
            return;
        }

        const isNewer = (msg) => this.latest_messages[0].time <= msg.time &&
            this.latest_messages[0].instance_num < msg.instance_num;

        if (!this.latest_messages[0] || isNewer(message)) {
            this.latest_messages.unshift(message);
        }

        if (this.latest_messages.length > 5) {
            // restrict array to 5 elements
            this.latest_messages.length = 5;
        }
    }

    getLatestMessage() {
        return this.latest_messages[0];
    }

    say(message, opts = {}) {
        let network = this.getNetwork();
        let ircClient = network.ircClient;
        let type = opts.type || 'privmsg';

        if (type === 'tagmsg') {
            let newMessage = {
                time: Date.now(),
                nick: network.nick,
                message: message,
                tags: opts.tags || {},
                type: type,
            };

            this.state.addMessage(this, newMessage);
            ircClient.tagmsg(this.name, opts.tags);
            return;
        }

        let maxBytes = Math.max(
            1,
            ((ircClient && ircClient.options && ircClient.options.message_max_length) || 350) -
                (type === 'action' ? 9 : 0)
        );
        let chunks = splitUtf8Lines(message, maxBytes);
        if (chunks.length === 0 && message) {
            chunks = [String(message)];
        }

        let echoEnabled = Boolean(
            ircClient &&
            ircClient.echoMessage &&
            typeof ircClient.echoMessage.isEnabled === 'function' &&
            ircClient.echoMessage.isEnabled()
        );
        let labeledEnabled = Boolean(
            echoEnabled &&
            ircClient &&
            ircClient.labeled &&
            typeof ircClient.labeled.isSupported === 'function' &&
            ircClient.labeled.isSupported()
        );

        chunks.forEach((chunk) => {
            let chunkTags = { ...(opts.tags || {}) };
            if (labeledEnabled && !chunkTags.label) {
                chunkTags.label = ircClient.labeled.nextLabel();
            }

            let newMessage = {
                time: Date.now(),
                nick: network.nick,
                message: chunk,
                tags: chunkTags,
                type: type,
                pending: echoEnabled,
                label: chunkTags.label || null,
            };

            let addedMsg = this.state.addMessage(this, newMessage);
            if (echoEnabled && addedMsg && ircClient.echoMessage) {
                ircClient.echoMessage.trackPending({
                    message: addedMsg,
                    buffer: this,
                    target: this.name,
                    type: type,
                    rawText: chunk,
                    formatted: false,
                    label: chunkTags.label || null,
                });
            }

            if (type === 'action') {
                sendTaggedAction(ircClient, this.name, chunk, chunkTags);
            } else if (type === 'notice') {
                ircClient.notice(
                    this.name,
                    chunk,
                    Object.keys(chunkTags).length > 0 ? chunkTags : opts.tags
                );
            } else {
                ircClient.say(
                    this.name,
                    chunk,
                    Object.keys(chunkTags).length > 0 ? chunkTags : opts.tags
                );
            }
        });
    }

    join() {
        if (!this.isChannel()) {
            return;
        }

        let network = this.getNetwork();
        if (typeof network.clearBufferParting === 'function') {
            network.clearBufferParting(this.name);
        }
        network.ircClient.join(this.name, this.key || '');
    }

    part(reason) {
        if (!this.isChannel()) {
            return;
        }

        let network = this.getNetwork();
        network.ircClient.part(this.name, reason || '');
    }

    scrollToMessage(id) {
        this.state.$emit('messagelist.scrollto', { id: id });
    }

    getLoadingState() {
        const networkState = this.getNetwork().state;
        const historySupport = !!this.getNetwork().ircClient.chathistory.isSupported();
        const messagesInBatchQueue = this.addMessageBatch.queue().length;
        // Hack; We need to make vue aware that we depend on message_count in order to
        // update the loading state.
        // eslint-disable-next-line no-unused-vars
        const messageCount = this.message_count;

        if (networkState === 'disconnected') {
            return 'disconnected';
        } else if (networkState === 'connecting') {
            return 'connecting';
        } else if (
            networkState === 'connected' &&
            this.enabled &&
            (
                historySupport &&
                (this.flags.is_requesting_chathistory ||
                    // If chathistory is supported then a request will always be made when first
                    // joining a channel. If request_count===0 then we're still waiting for it
                    // to happen.
                    this.chathistory_request_count === 0 ||
                    // keep in loading state while the batch is being processed
                    messagesInBatchQueue > 0
                )
            )
        ) {
            return 'loading';
        }
        return 'done';
    }

    isReady() {
        return this.getLoadingState() === 'done';
    }
}

/**
 * Batch up floods of addUsers for a huge performance gain.
 * Generally happens when reconnecting to a BNC
 */
function createUserBatch(bufferState) {
    let addSingleUser = (u) => {
        bufferState.users[u.nick.toUpperCase()] = u;
    };
    let addMultipleUsers = (users) => {
        let o = Object.assign(Object.create(null), bufferState.users);
        users.forEach((u) => {
            o[u.nick.toUpperCase()] = u;
        });
        bufferState.users = shallowReactive(o);
    };

    return batchedAdd(addSingleUser, addMultipleUsers, 2);
}

/**
 * batch up floods of new messages for a huge performance gain
 */
function createMessageBatch(bufferState) {
    let trimMessages = () => {
        let scrollbackSize = bufferState.setting('scrollback_size');
        let length = bufferState.messagesObj.messages.length;
        if (length > scrollbackSize) {
            let removed = bufferState.messagesObj.messages.splice(0, length - scrollbackSize);
            removed.forEach((msg) => delete bufferState.messagesObj.messageIds[msg.id]);
        }
    };
    let addSingleMessage = (newMessage) => {
        if (bufferState.messagesObj.messageIds[newMessage.id]) {
            return;
        }
        bufferState.updateLatestMessages(newMessage);
        bufferTools.insertSortedMessage(bufferState.messagesObj.messages, newMessage);
        bufferState.messagesObj.messageIds[newMessage.id] = newMessage;
        if (bufferState.isMessageTrimming) {
            trimMessages();
        }
        bufferState.message_count++;
    };
    let addMultipleMessages = (newMessages) => {
        let toAdd = [];
        let seenIds = new Set();
        for (let i = 0; i < newMessages.length; i++) {
            let msg = newMessages[i];
            if (!bufferState.messagesObj.messageIds[msg.id] && !seenIds.has(msg.id)) {
                seenIds.add(msg.id);
                toAdd.push(msg);
            }
        }
        if (toAdd.length > 0) {
            bufferTools.mergeSortedMessages(bufferState.messagesObj.messages, toAdd);
            toAdd.forEach((msg) => {
                bufferState.updateLatestMessages(msg);
                bufferState.messagesObj.messageIds[msg.id] = msg;
            });
            if (bufferState.isMessageTrimming) {
                trimMessages();
            }
        }
        // Trigger Vue's reactivity on the buffer whether messages were added or not, just in case
        // anything was depending on the batch queue which has now been emptied.
        bufferState.message_count++;
    };

    return batchedAdd(addSingleMessage, addMultipleMessages, 4);
}

// Update our user list status every 30seconds to get each users current away status
function maybeStartWhoLoop(bufferState) {
    let network = bufferState.state.getNetwork(bufferState.networkid);

    if (network.state === 'connected') {
        // network is connected start the loop if its needed
        nextLoop();
    } else {
        // Network is not coonnected. Wait until it is
        let on001 = (command, event, eventNetwork) => {
            if (eventNetwork === network) {
                bufferState.state.$off('irc.raw.001', on001);
                nextLoop();
            }
        };
        bufferState.state.$on('irc.raw.001', on001);
    }

    function nextLoop() {
        setTimeout(updateWhoStatusLoop, 30000);
    }

    function updateWhoStatusLoop() {
        network = bufferState.state.getNetwork(bufferState.networkid);

        // Make sure the network still exists
        if (!network) {
            return;
        }

        // Make sure the buffer still exists
        if (!network.bufferByName(bufferState.name)) {
            return;
        }

        let whoLoop = bufferState.setting('who_loop');
        let isJoined = bufferState.joined;
        let hasAwayNotify = network.ircClient.network.cap.isEnabled('away-notify');
        let networkConnected = network.state === 'connected';

        if (whoLoop && networkConnected && isJoined && !hasAwayNotify) {
            network.ircClient.who(bufferState.name, () => {
                nextLoop();
            });
        } else {
            nextLoop();
        }
    }
}

function getBufferHistory(buffer, chathistoryFuncName, time) {
    let ircClient = buffer.getNetwork().ircClient;
    buffer.flag('is_requesting_chathistory', true);
    buffer.chathistory_request_count += 1;
    let existingMessageIds = Object.assign({}, buffer.messagesObj.messageIds);
    ircClient.chathistory[chathistoryFuncName](buffer.name, time).then((event) => {
        if (!event) {
            buffer.flag('chathistory_available', false);
            return;
        }

        // The BNC server may reply with messages that are already in the buffer.
        // If we get no new messages that we didn't already have, assume that we have
        // all the available history
        let hasNewMessages = event.commands.some(
            (msg) => msg.tags.msgid && !existingMessageIds[msg.tags.msgid]
        );

        // If there are new messages, then there could be more in the backlog.
        // If there are no new messages, then the chat history is empty.
        buffer.flag('chathistory_available', hasNewMessages);
    }).finally(() => {
        buffer.flag('is_requesting_chathistory', false);
    });
}
