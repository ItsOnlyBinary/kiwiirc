<template>
    <div
        :class="[
            `kiwi-messagelist-message-${message.type}`,
            message.type_extra
                ? `kiwi-messagelist-message-${message.type}-${message.type_extra}`
                : '',
            ml.isMessageHighlight(message)
                ? 'kiwi-messagelist-message--highlight'
                : '',
            isHoveredMessage
                ? 'kiwi-messagelist-message--hover'
                : '',
            isUnreadMessage
                ? 'kiwi-messagelist-message--unread'
                : '',
            (message.nick || '').toLowerCase() === (ml.ourNick || '').toLowerCase()
                ? 'kiwi-messagelist-message--own'
                : '',
            isInfoOpenMessage
                ? 'kiwi-messagelist-message--info-open'
                : '',
            isBlurredMessage
                ? 'kiwi-messagelist-message--blur'
                : '',
            (message.user && userMode(message.user))
                ? `kiwi-messagelist-message--user-mode-${userMode(message.user)}`
                : '',
        ]"
        :data-message-id="message.id"
        :data-nick="(message.nick || '').toLowerCase()"
        class="kiwi-messagelist-message kiwi-messagelist-message--text"
        @click="ml.onMessageClick($event, message, true)"
        @dblclick="ml.onMessageDblClick($event, message)"
    >
        <div>
            <span
                v-if="ml.bufferSetting('show_timestamps')"
                class="kiwi-messagelist-time"
            >
                {{ ml.formatTime(message.time) }}
            </span>
            <span
                :style="{ color: ml.userColour(message.user) }"
                :class="[
                    'kiwi-messagelist-nick',
                    (message.user && userMode(message.user))
                        ? `kiwi-messagelist-nick--mode-${userMode(message.user)}`
                        : '',
                ]"
                :data-nick="(message.nick || '').toLowerCase()"
                @mouseover="ml.hover_nick = (message.nick || '').toLowerCase();"
                @mouseout="ml.hover_nick = '';"
            >
                <span class="kiwi-messagelist-nick--prefix">
                    {{ message.user ? userModePrefix(message.user) : '' }}
                </span>
                <a :data-nick="(message.nick || '').toLowerCase()">
                    {{ displayNick() }}
                </a>
            </span>
            <div
                v-if="message.bodyTemplate
                    && message.bodyTemplate.$el
                    && ml.isTemplateVue(message.bodyTemplate)"
                v-rawElement="message.bodyTemplate.$el"
                class="kiwi-messagelist-body"
            />
            <component
                :is="message.bodyTemplate"
                v-else-if="message.bodyTemplate"
                v-bind="message.bodyTemplateProps"
                :buffer="ml.buffer"
                :message="message"
                :idx="idx"
                :ml="ml"
                class="kiwi-messagelist-body"
            />
            <div
                v-else
                class="kiwi-messagelist-body"
                v-html="ml.formatMessage(message)"
            />
        </div>

        <message-info
            v-if="isInfoOpenMessage"
            :message="message"
            :buffer="ml.buffer"
            @close="ml.toggleMessageInfo()"
        />

        <div v-if="message.embed.payload && ml.shouldAutoEmbed">
            <media-viewer
                :url="message.embed.payload"
                :show-pin="true"
                @close="message.embed.payload = ''"
                @pin="ml.openEmbedInPreview(message)"
            />
        </div>
    </div>
</template>

<script>
import MediaViewer from './MediaViewer';
import MessageInfo from './MessageInfo';

export default {
    components: {
        MessageInfo,
        MediaViewer,
    },
    props: {
        ml: Object,
        message: Object,
        idx: Number,
        isRepeat: {
            type: Boolean,
            default: undefined,
        },
        isHovered: {
            type: Boolean,
            default: undefined,
        },
        isUnread: {
            type: Boolean,
            default: undefined,
        },
        isInfoOpen: {
            type: Boolean,
            default: undefined,
        },
        isBlurred: {
            type: Boolean,
            default: undefined,
        },
    },
    computed: {
        isHoveredMessage() {
            if (typeof this.isHovered === 'boolean') {
                return this.isHovered;
            }
            return this.ml.isHoveringOverMessage(this.message);
        },
        isUnreadMessage() {
            if (typeof this.isUnread === 'boolean') {
                return this.isUnread;
            }
            return Boolean(this.ml.buffer.last_read && this.message.time > this.ml.buffer.last_read);
        },
        isInfoOpenMessage() {
            if (typeof this.isInfoOpen === 'boolean') {
                return this.isInfoOpen;
            }
            return this.ml.message_info_open === this.message;
        },
        isBlurredMessage() {
            if (typeof this.isBlurred === 'boolean') {
                return this.isBlurred;
            }
            return Boolean(this.ml.message_info_open && this.ml.message_info_open !== this.message);
        },
    },
    methods: {
        displayNick() {
            let suffix = this.message.nick ?
                ':' :
                '';

            return this.message.nick + suffix;
        },
        userMode(user) {
            return this.ml.buffer.userMode(user);
        },
        userModePrefix(user) {
            return this.ml.buffer.userModePrefix(user);
        },
    },
};
</script>

<style lang="less" scoped>

.kiwi-messagelist-message--text {
    position: relative;
    padding: 4px 10px;
    margin: 0;
    text-align: left;
}

//Hide the timestamp unless the user hovers over the message in question
.kiwi-messagelist-message--text .kiwi-messagelist-time {
    position: absolute;
    top: 0;
    right: 0;
    padding: 0 10px;
    display: none;
    opacity: 0.8;
}

//display timestamp when hovering over the message
.kiwi-messagelist-message--text:hover .kiwi-messagelist-time {
    display: block;
    border-radius: 5px 0 0 5px;
}

// Hide the unread message seperator
.kiwi-messagelist-message--text .kiwi-messagelist-seperator {
    display: none;
}

.kiwi-messagelist-message--text .kiwi-messagelist-nick {
    display: inline;
    text-align: left;
    margin-right: 2px;
    padding: 0;
}

.kiwi-messagelist-message--text .kiwi-messagelist-nick:hover {
    max-width: none;
    width: auto;
}

.kiwi-messagelist-message--text .kiwi-messagelist-body {
    display: inline;
    padding: 0;
    white-space: pre-wrap;
}

.kiwi-messagelist-message--text .kiwi-messagelist-body :deep(a) {
    word-break: break-all;
}

.kiwi-messagelist-message--text .kiwi-messagelist-message-privmsg:hover,
.kiwi-messagelist-message--text .kiwi-messagelist-message-action:hover,
.kiwi-messagelist-message--text .kiwi-messagelist-message-notice:hover {
    cursor: pointer;
}

//Channel topic
.kiwi-messagelist-message--text.kiwi-messagelist-message-topic {
    border-radius: 0;
    border-left: 0;
    border-right: 0;
    margin: 10px 0;
}

.kiwi-messagelist-message--text.kiwi-messagelist-message-topic .kiwi-messagelist-body {
    padding-right: 0;
    max-width: 95%;
    margin-left: 20px;
}

.kiwi-messagelist-message--text.kiwi-messagelist-message--unread {
    opacity: 1;
}

.kiwi-messagelist-message--text .kiwi-messagelist-message-traffic .kiwi-messagelist-nick {
    display: none;
}

.kiwi-messagelist-message--text.kiwi-messagelist-message-nick .kiwi-messagelist-nick {
    display: none;
}

@media screen and (max-width: 700px) {
    .kiwi-messagelist-message--text.kiwi-messagelist-message-traffic,
    .kiwi-messagelist-message--text.kiwi-messagelist-message-nick .kiwi-messagelist-body,
    .kiwi-messagelist-message--text .kiwi-messagelist-body {
        padding-right: 0;
    }
}

</style>
