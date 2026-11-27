'kiwi public';

import { reactive, shallowRef, markRaw, toRaw } from 'vue';
import parseMessage from '@/libs/MessageParser';
import toHtml from '@/libs/renderers/Html';
import GlobalApi from '@/libs/GlobalApi';
import getState from './state';

let nextId = 0;

function def(target, key, value) {
    Object.defineProperty(target, key, {
        writable: true,
        value,
    });
}

function maybeMarkRaw(val) {
    return val && (typeof val === 'object' || typeof val === 'function') ? markRaw(val) : val;
}

function hasBotTag(tags) {
    return Boolean(
        tags &&
        typeof tags === 'object' &&
        Object.prototype.hasOwnProperty.call(tags, 'bot')
    );
}

export default class Message {
    constructor(message, user) {
        // instance_num is a running number for all messages created within Kiwi. Used to order
        // messages if the message time is the same.
        def(this, 'instance_num', nextId++);
        def(this, 'msgid', extractMessageId(message) || null);
        def(this, 'id', message.id || this.msgid || nextId++);

        // internal_time is used to allow for a getter/setter
        // so day_num can be updated if the time is changed
        def(this, 'internal_time', null);
        def(this, 'day_num', null);

        // Two different times;
        //   time = time in the users local time (getter/setter)
        //   server_time = time the server gave us
        this.time = message.time || Date.now();
        def(this, 'server_time', message.server_time || this.time);
        def(this, 'nick', message.nick);
        def(this, 'message', message.message);
        def(this, 'tags', message.tags || {});
        def(this, 'type', message.type || 'message');
        def(this, 'type_extra', message.type_extra);
        def(this, 'ignore', false);
        def(this, 'mentioned_urls', []);
        def(this, 'label', message.label || (this.tags && this.tags.label) || null);

        const pendingRef = shallowRef(Boolean(message.pending));
        Object.defineProperty(this, 'pending', {
            enumerable: true,
            configurable: true,
            get() {
                return pendingRef.value;
            },
            set(val) {
                pendingRef.value = Boolean(val);
            },
        });

        const failedRef = shallowRef(Boolean(message.failed));
        Object.defineProperty(this, 'failed', {
            enumerable: true,
            configurable: true,
            get() {
                return failedRef.value;
            },
            set(val) {
                failedRef.value = Boolean(val);
            },
        });

        def(
            this,
            'fromBot',
            Boolean(message.fromBot || hasBotTag(this.tags) || (user && user.isBot))
        );
        def(
            this,
            'replyTo',
            message.replyTo ||
                (this.tags && (this.tags['+reply'] || this.tags['+draft/reply'])) ||
                null
        );
        // Only the `+draft/channel-context` tag is accepted (the unprefixed name MUST NOT be
        // used while the spec is a work in progress). An explicitly passed `channelContext`
        // (including null) always wins over the tag fallback.
        const rawChannelContext = Object.prototype.hasOwnProperty.call(message, 'channelContext') ?
            message.channelContext :
            extractChannelContextTag(this.tags, message.target);
        def(this, 'channelContext', rawChannelContext || null);

        // netsplit / netjoin batch summary data
        const netsplit = message.netsplit || null;
        def(this, 'netsplit', netsplit);
        def(this, 'servers', message.servers || (netsplit && netsplit.servers) || null);
        def(this, 'nicks', message.nicks || (netsplit && netsplit.nicks) || null);

        this.reactions = reactive(
            message.reactions ?
                Object.assign(Object.create(null), message.reactions) :
                Object.create(null)
        );

        const redactedRef = shallowRef(message.redacted || null);
        Object.defineProperty(this, 'redacted', {
            enumerable: true,
            configurable: true,
            get() {
                return redactedRef.value;
            },
            set(val) {
                redactedRef.value = val;
            },
        });

        // If embed.payload is truthy, it will be embedded within the message
        this.embed = reactive({ type: 'url', payload: null });

        const htmlRef = shallowRef('');
        Object.defineProperty(this, 'html', {
            enumerable: true,
            configurable: true,
            get() {
                return htmlRef.value;
            },
            set(val) {
                htmlRef.value = val;
            },
        });

        const blocksRef = shallowRef([]);
        Object.defineProperty(this, 'blocks', {
            enumerable: true,
            configurable: true,
            get() {
                return blocksRef.value;
            },
            set(val) {
                blocksRef.value = val;
            },
        });

        def(this, 'hasRendered', false);
        def(this, 'hasUserLink', false);

        // template should be null or a Vue component to render this message
        const templateRef = shallowRef(maybeMarkRaw(message.template || null));
        Object.defineProperty(this, 'template', {
            enumerable: false,
            configurable: true,
            get() {
                return templateRef.value;
            },
            set(val) {
                templateRef.value = maybeMarkRaw(val);
            },
        });
        def(this, 'templateProps', message.templateProps || {});

        // bodyTemplate should be null or a Vue component to render in the body of the message
        const bodyTemplateRef = shallowRef(maybeMarkRaw(message.bodyTemplate || null));
        Object.defineProperty(this, 'bodyTemplate', {
            enumerable: false,
            configurable: true,
            get() {
                return bodyTemplateRef.value;
            },
            set(val) {
                bodyTemplateRef.value = maybeMarkRaw(val);
            },
        });
        def(this, 'bodyTemplateProps', message.bodyTemplateProps || {});
        def(this, 'isHighlight', false);

        // We don't want the user object to be enumerable
        def(this, 'user', user || null);

        markRaw(this);
    }

    get time() {
        return this.internal_time;
    }

    set time(newTime) {
        this.internal_time = newTime;
        // txOffset is the milliseconds needed to get localtime to UTC
        // eg UTC+1 = -3,600,000
        const tzOffset = (new Date(newTime)).getTimezoneOffset() * 60000;
        // 68400000 equals one day in milliseconds
        this.day_num = Math.floor((newTime - tzOffset) / 86400000);
    }

    render() {
        // Allow plugins to render their own messages if needed
        GlobalApi.singleton().emit('message.render', { message: this });
        return this;
    }

    toHtml(messageList) {
        if (this.hasRendered) {
            return this.html;
        }

        this.hasRendered = true;

        let state = getState();
        let showEmoticons = state.setting('buffers.show_emoticons') && !messageList.buffer.isSpecial();

        this.toBlocks(messageList.buffer, messageList.useExtraFormatting);

        state.$emit('message.prestyle', { message: this, blocks: this.blocks });

        this.hasUserLink = this.blocks.some((block) => block.type === 'user');

        let content = toHtml(this.blocks, showEmoticons);
        this.html = content;

        state.$emit('message.poststyle', { message: this, blocks: this.blocks });
        return this.html;
    }

    toBlocks(buffer, useExtraFormatting) {
        let state = getState();
        let userList = buffer && buffer.users ? toRaw(buffer.users) : Object.create(null);

        let blocks = parseMessage(
            this.message,
            {
                extras: !buffer.isSpecial() && useExtraFormatting && this.type === 'privmsg',
            },
            userList
        );

        this.mentioned_urls = blocks.filter((block) => block.type === 'url').map((block) => block.meta.url);
        this.maybeAutoEmbed();

        state.$emit('message.blocks', { message: this, blocks: blocks });
        this.blocks = blocks;
        return blocks;
    }

    maybeAutoEmbed() {
        if (!this.mentioned_urls || this.mentioned_urls.length === 0) {
            return;
        }

        // Only auto preview links on user messages. Traffic, topics, notices, etc would get
        // annoying as they usually contain links of some sort
        if (this.type !== 'privmsg') {
            return;
        }

        let url = this.mentioned_urls[0];

        let whitelistRegex = getState().setting('buffers.inline_link_auto_preview_whitelist');
        whitelistRegex = (whitelistRegex || '').trim();
        try {
            if (!whitelistRegex || !(new RegExp(whitelistRegex, 'i')).test(url)) {
                return;
            }
        } catch {
            // A bad regex pattern will throw an error
            return;
        }

        this.embed.payload = url;
        this.embed.type = 'url';
    }

    /**
     * Add a reaction from a nick. Deduplicated per-nick per-reaction (case-insensitive).
     * @param {string} nick
     * @param {string} reaction
     * @param {boolean} isSelf
     * @returns {boolean}
     */
    applyReaction(nick, reaction, isSelf = false) {
        if (!nick || !reaction) {
            return false;
        }

        const existing = this.reactions[reaction];
        const nicks = existing && Array.isArray(existing.nicks) ? existing.nicks.slice() : [];
        const nickLower = String(nick).toLowerCase();
        const alreadyReacted = nicks.some((n) => String(n).toLowerCase() === nickLower);
        if (!alreadyReacted) {
            nicks.push(nick);
        }

        // Replace the entry so Vue reactivity triggers cleanly on this.reactions
        this.reactions[reaction] = {
            count: nicks.length,
            nicks,
            selfReacted: Boolean((existing && existing.selfReacted) || isSelf),
        };
        return true;
    }

    /**
     * Remove a reaction from a nick. Removes the reaction entirely once no nicks remain.
     * @param {string} nick
     * @param {string} reaction
     * @param {boolean} isSelf
     * @returns {boolean}
     */
    removeReaction(nick, reaction, isSelf = false) {
        if (!nick || !reaction || !this.reactions[reaction]) {
            return false;
        }

        const existing = this.reactions[reaction];
        const nickLower = String(nick).toLowerCase();
        const nicks = (Array.isArray(existing.nicks) ? existing.nicks : [])
            .filter((n) => String(n).toLowerCase() !== nickLower);

        if (nicks.length === 0) {
            delete this.reactions[reaction];
            return true;
        }

        this.reactions[reaction] = {
            count: nicks.length,
            nicks,
            selfReacted: isSelf ? false : Boolean(existing.selfReacted),
        };
        return true;
    }

    serialise() {
        return {
            id: this.id,
            time: this.time,
            server_time: this.server_time,
            nick: this.nick,
            message: this.message,
            tags: this.tags,
            type: this.type,
            type_extra: this.type_extra,
        };
    }
}

const CHANNEL_PREFIXES = ['#', '&'];

function extractChannelContextTag(tags, target) {
    const raw = tags && tags['+draft/channel-context'];
    if (typeof raw !== 'string' || raw.length < 2 || CHANNEL_PREFIXES.indexOf(raw[0]) === -1) {
        return null;
    }
    // Must only be accepted on private messages, never on channel targets
    if (typeof target === 'string' && target && CHANNEL_PREFIXES.indexOf(target[0]) > -1) {
        return null;
    }
    return raw;
}

function extractMessageId(message) {
    if (!message) {
        return undefined;
    }

    return (
        message.msgid ||
        (message.tags && (message.tags.msgid || message.tags['draft/msgid'])) ||
        undefined
    );
}
