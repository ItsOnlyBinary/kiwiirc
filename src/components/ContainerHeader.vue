<template>
    <header
        class="kiwi-header kiwi-theme-bg"
        :class="{
            'kiwi-header--minimal': isMinimal,
        }"
        @click="onHeaderClick"
    >
        <button
            v-if="showStateBrowserToggle"
            type="button"
            class="kiwi-container-toggledraw-statebrowser"
            :aria-label="t('container_statebrowser')"
            @click.stop="toggleStateBrowser"
        >
            <KiwiIcon name="bars" />
            <span
                v-if="unreadMessages.count > 0"
                :class="{
                    'kiwi-container-toggledraw-statebrowser-messagecount--highlight': unreadMessages.highlight,
                }"
                class="kiwi-container-toggledraw-statebrowser-messagecount"
            >
                {{ unreadMessages.count > 999 ? '999+' : unreadMessages.count }}
            </span>
        </button>

        <template v-if="isChannel()">
            <div class="kiwi-header-name-container">
                <div class="kiwi-header-name">{{ buffer.name }}</div>
                <div class="kiwi-header-name-full" aria-hidden="true">{{ buffer.name }}</div>
            </div>

            <div class="kiwi-header-center">
                <div v-if="shouldShowTopic" class="kiwi-header-topic-wrap">
                    <div class="kiwi-header-topic" v-html="formattedTopic" />
                    <div class="kiwi-header-topic-full" v-html="formattedTopic" />
                </div>
            </div>

            <div
                v-if="isJoined && isConnected"
                :key="buffer.id"
                class="kiwi-header-options"
            >
                <template v-if="!isMinimal && !layout.isNarrow.value">
                    <div
                        v-if="layout.showSidebar.value"
                        :class="{
                            'kiwi-header-option--active': sidebarSection === 'settings',
                        }"
                        class="kiwi-header-option kiwi-header-option-settings"
                    >
                        <button
                            type="button"
                            class="kiwi-header-option-btn"
                            :title="t('channel_settings')"
                            :aria-label="t('channel_settings')"
                            :aria-pressed="String(sidebarSection === 'settings')"
                            @click="sidebarState.toggleBufferSettings()"
                        >
                            <KiwiIcon name="gear" />
                        </button>
                    </div>
                    <div
                        v-if="layout.showSidebar.value"
                        :class="{
                            'kiwi-header-option--active': sidebarSection === 'about',
                        }"
                        class="kiwi-header-option kiwi-header-option-about"
                    >
                        <button
                            type="button"
                            class="kiwi-header-option-btn"
                            :title="t('more_information')"
                            :aria-label="t('more_information')"
                            :aria-pressed="String(sidebarSection === 'about')"
                            @click="sidebarState.toggleAbout()"
                        >
                            <KiwiIcon name="circle-info" />
                        </button>
                    </div>
                    <component
                        :is="plugin.component"
                        v-for="plugin in pluginUiChannelElements"
                        :key="plugin.id"
                        v-bind="plugin.props"
                        :plugin-props="{
                            buffer,
                            containerheader: self,
                        }"
                        :network="network"
                        :buffer="buffer"
                        :sidebar-state="sidebarState"
                        class="kiwi-header-option"
                    />
                </template>

                <div
                    v-if="layout.showSidebar.value"
                    :class="{
                        'kiwi-header-option--active': sidebarSection === 'nicklist'
                            || sidebarSection === 'user',
                    }"
                    class="kiwi-header-option kiwi-header-option-nicklist"
                >
                    <button
                        type="button"
                        class="kiwi-header-option-btn"
                        :title="t('person', { count: userCount })"
                        :aria-label="t('person', { count: userCount })"
                        :aria-pressed="String(sidebarSection === 'nicklist' || sidebarSection === 'user')"
                        @click="sidebarState.toggleNicklist()"
                    >
                        <KiwiIcon name="users" />
                        <span class="kiwi-header-option-count">{{ userCount }}</span>
                    </button>
                </div>

                <div
                    v-if="hasChannelOverflow"
                    class="kiwi-header-overflow"
                >
                    <button
                        type="button"
                        class="kiwi-header-option-btn kiwi-header-overflow-btn"
                        aria-haspopup="menu"
                        :aria-expanded="String(overflowOpen)"
                        :aria-label="t('more_information')"
                        @click.stop="toggleOverflow"
                    >
                        <KiwiIcon name="ellipsis-vertical" />
                    </button>
                    <div
                        v-show="overflowOpen"
                        class="kiwi-header-overflow-menu"
                        role="menu"
                        @click.stop
                    >
                        <button
                            v-if="layout.showSidebar.value"
                            type="button"
                            role="menuitem"
                            class="kiwi-header-overflow-item kiwi-header-option-settings"
                            :class="{
                                'kiwi-header-overflow-item--active': sidebarSection === 'settings',
                            }"
                            @click="onOverflowSettings"
                        >
                            <KiwiIcon name="gear" />
                            <span>{{ t('channel_settings') }}</span>
                        </button>
                        <button
                            v-if="layout.showSidebar.value"
                            type="button"
                            role="menuitem"
                            class="kiwi-header-overflow-item kiwi-header-option-about"
                            :class="{
                                'kiwi-header-overflow-item--active': sidebarSection === 'about',
                            }"
                            @click="onOverflowAbout"
                        >
                            <KiwiIcon name="circle-info" />
                            <span>{{ t('more_information') }}</span>
                        </button>
                        <component
                            :is="plugin.component"
                            v-for="plugin in pluginUiChannelElements"
                            :key="plugin.id"
                            v-bind="plugin.props"
                            :plugin-props="{
                                buffer,
                                containerheader: self,
                            }"
                            :network="network"
                            :buffer="buffer"
                            :sidebar-state="sidebarState"
                            class="kiwi-header-option kiwi-header-overflow-plugin"
                        />
                    </div>
                </div>
            </div>

            <div v-if="!isJoined && isConnected" class="kiwi-header-notjoined">
                <button
                    type="button"
                    class="u-button u-button-primary kiwi-header-join-channel-button"
                    @click="joinCurrentBuffer"
                >
                    {{ t('container_join') }}
                </button>
            </div>
        </template>

        <template v-else-if="isServer()">
            <div class="kiwi-header-name-container">
                <div class="kiwi-header-name">{{ network.name }}</div>
                <div class="kiwi-header-name-full" aria-hidden="true">{{ network.name }}</div>
            </div>
            <div class="kiwi-header-center" />
            <div class="kiwi-header-server-connection">
                <button
                    v-if="network.state === 'disconnected'"
                    type="button"
                    class="u-button u-button-primary"
                    @click="onConnectButtonClick"
                >
                    {{ t('connect') }}
                </button>
                <span
                    v-else-if="network.state === 'connecting'"
                    class="kiwi-header-server-connecting"
                >
                    <KiwiIcon name="spinner" :spin="true" />
                    {{ t('connecting') }}
                </span>
            </div>
        </template>

        <template v-else-if="isQuery()">
            <div class="kiwi-header-name-container">
                <div class="kiwi-header-name">
                    <AwayStatusIndicator
                        :network="network"
                        :user="queryUser"
                        class="kiwi-header-awaystatus"
                    />
                    <span class="kiwi-header-name-text">{{ buffer.name }}</span>
                </div>
                <div class="kiwi-header-name-full" aria-hidden="true">
                    <AwayStatusIndicator
                        :network="network"
                        :user="queryUser"
                        class="kiwi-header-awaystatus"
                    />
                    <span>{{ buffer.name }}</span>
                </div>
            </div>
            <div class="kiwi-header-center" />
            <div :key="buffer.id" class="kiwi-header-options">
                <template v-if="!isMinimal && !layout.isNarrow.value">
                    <component
                        :is="plugin.component"
                        v-for="plugin in pluginUiQueryElements"
                        :key="plugin.id"
                        v-bind="plugin.props"
                        :plugin-props="{
                            buffer,
                            containerheader: self,
                        }"
                        :network="network"
                        :buffer="buffer"
                        :sidebar-state="sidebarState"
                        class="kiwi-header-option"
                    />
                </template>

                <div
                    v-if="userOnline && layout.showSidebar.value"
                    :class="{
                        'kiwi-header-option--active': sidebarSection === 'user',
                    }"
                    class="kiwi-header-option kiwi-header-option-user"
                >
                    <button
                        type="button"
                        class="kiwi-header-option-btn"
                        :title="buffer.name"
                        :aria-label="buffer.name"
                        :aria-pressed="String(sidebarSection === 'user')"
                        @click="toggleUser()"
                    >
                        <KiwiIcon name="user" />
                    </button>
                </div>

                <div
                    v-if="hasQueryOverflow"
                    class="kiwi-header-overflow"
                >
                    <button
                        type="button"
                        class="kiwi-header-option-btn kiwi-header-overflow-btn"
                        aria-haspopup="menu"
                        :aria-expanded="String(overflowOpen)"
                        :aria-label="t('more_information')"
                        @click.stop="toggleOverflow"
                    >
                        <KiwiIcon name="ellipsis-vertical" />
                    </button>
                    <div
                        v-show="overflowOpen"
                        class="kiwi-header-overflow-menu"
                        role="menu"
                        @click.stop
                    >
                        <component
                            :is="plugin.component"
                            v-for="plugin in pluginUiQueryElements"
                            :key="plugin.id"
                            v-bind="plugin.props"
                            :plugin-props="{
                                buffer,
                                containerheader: self,
                            }"
                            :network="network"
                            :buffer="buffer"
                            :sidebar-state="sidebarState"
                            class="kiwi-header-option kiwi-header-overflow-plugin"
                        />
                    </div>
                </div>
            </div>
        </template>

        <template v-else-if="isSpecial()">
            <div class="kiwi-header-name-container">
                <div class="kiwi-header-name">{{ buffer.name }}</div>
                <div class="kiwi-header-name-full" aria-hidden="true">{{ buffer.name }}</div>
            </div>
            <div class="kiwi-header-center" />
            <div class="kiwi-header-options" />
        </template>
    </header>
</template>

<script>
'kiwi public';
</script>

<script setup>
import { computed, getCurrentInstance, ref, watch } from 'vue';
import { useI18n, useListener, useState } from '@/composables';
import { useLayout } from '@/composables/useLayout';
import GlobalApi from '@/libs/GlobalApi';
import toHtml from '@/libs/renderers/Html';
import parseMessage from '@/libs/MessageParser';
import AwayStatusIndicator from './AwayStatusIndicator';

const props = defineProps({
    buffer: {
        type: Object,
        required: true,
    },
    sidebarState: {
        type: Object,
        required: true,
    },
    unreadMessages: {
        type: Object,
        default: () => ({ count: 0, highlight: false }),
    },
});

const state = useState();
const { listen } = useListener();
const { t } = useI18n();
const layout = useLayout(state);

const instance = getCurrentInstance();
const self = computed(() => instance?.proxy);

const pluginUiChannelElements = GlobalApi.singleton().channelHeaderPlugins;
const pluginUiQueryElements = GlobalApi.singleton().queryHeaderPlugins;

const overflowOpen = ref(false);

const network = computed(() => props.buffer.getNetwork());
const isMinimal = computed(() => layout.headerMode.value === 'minimal');
const showStateBrowserToggle = computed(() => layout.showStateBrowser.value && layout.isNarrow.value);
const isConnected = computed(() => network.value.state === 'connected');
const isJoined = computed(() => isConnected.value && props.buffer.joined);
const sidebarSection = computed(() => props.sidebarState.section());
const userCount = computed(() => Object.keys(props.buffer.users || {}).length);

const queryUser = computed(() => (
    network.value && typeof network.value.userByName === 'function'
        ? network.value.userByName(props.buffer.name)
        : null
));

const userOnline = computed(() => Boolean(state.getUser(network.value.id, props.buffer.name)));

const shouldShowTopic = computed(() => (
    !isMinimal.value &&
    !layout.isNarrow.value &&
    Boolean(props.buffer.topic && props.buffer.topic.trim()) &&
    Boolean(props.buffer.setting('show_topic_in_header'))
));

const formattedTopic = computed(() => {
    const blocks = parseMessage(props.buffer.topic, { extras: false });
    return toHtml(blocks);
});

const hasChannelOverflow = computed(() => (
    !isMinimal.value &&
    layout.isNarrow.value &&
    (layout.showSidebar.value || pluginUiChannelElements.length > 0)
));

const hasQueryOverflow = computed(() => (
    !isMinimal.value &&
    layout.isNarrow.value &&
    pluginUiQueryElements.length > 0
));

function isChannel() {
    return props.buffer.isChannel();
}

function isServer() {
    return props.buffer.isServer();
}

function isQuery() {
    return props.buffer.isQuery();
}

function isSpecial() {
    return props.buffer.isSpecial();
}

function toggleStateBrowser() {
    state.$emit('statebrowser.toggle');
}

function toggleOverflow() {
    overflowOpen.value = !overflowOpen.value;
}

function onOverflowSettings() {
    overflowOpen.value = false;
    props.sidebarState.toggleBufferSettings();
}

function onOverflowAbout() {
    overflowOpen.value = false;
    props.sidebarState.toggleAbout();
}

function onConnectButtonClick() {
    const activeNet = props.buffer.getNetwork();
    if (!activeNet.connection.server) {
        activeNet.showServerBuffer('settings');
    } else {
        activeNet.ircClient.connect();
    }
}

function toggleUser() {
    const user = state.getUser(props.buffer.getNetwork().id, props.buffer.name);
    props.sidebarState.toggleUser(user);
}

function joinCurrentBuffer() {
    const activeNet = props.buffer.getNetwork();
    props.buffer.enabled = true;
    activeNet.ircClient.join(props.buffer.name);
}

function onHeaderClick(event) {
    const channelName = event.target && event.target.getAttribute
        ? event.target.getAttribute('data-channel-name')
        : null;

    if (!channelName) {
        return;
    }

    if (
        layout.isFixedChannel.value &&
        channelName.toLowerCase() !== layout.fixedChannel.value.toLowerCase()
    ) {
        return;
    }

    const activeNet = props.buffer.getNetwork();
    state.addBuffer(props.buffer.networkid, channelName);
    activeNet.ircClient.join(channelName);
}

listen(state, 'document.clicked', () => {
    overflowOpen.value = false;
});

listen(state, 'document.keydown', (event) => {
    if (event.key === 'Escape') {
        overflowOpen.value = false;
    }
});

watch(
    () => props.buffer,
    () => {
        overflowOpen.value = false;
    }
);

watch(
    () => layout.isNarrow.value,
    (narrow) => {
        if (!narrow) {
            overflowOpen.value = false;
        }
    }
);

defineExpose({
    self,
});
</script>

<style lang="scss">
@use '@/styles/tokens/breakpoints';
@use '@/styles/tokens/mixins';

.kiwi-header {
    position: relative;
    z-index: var(--kiwi-z-header);
    box-sizing: border-box;
    display: flex;
    flex-shrink: 0;
    gap: var(--kiwi-space-2);
    align-items: center;
    min-height: 48px;
    padding: 0 var(--kiwi-space-3);
    color: var(--kiwi-text-primary);
    background-color: var(--kiwi-bg-header);
    border-bottom: 1px solid var(--kiwi-border-subtle);
    transition:
        background-color var(--kiwi-duration-normal) var(--kiwi-ease-out),
        border-color var(--kiwi-duration-normal) var(--kiwi-ease-out);

    @include mixins.reduced-motion;

    @include breakpoints.wrap-below('sm') {
        gap: var(--kiwi-space-1);
        padding: 0 var(--kiwi-space-2);
    }
}

.kiwi-header--minimal {
    min-height: 40px;
    padding: 0 var(--kiwi-space-2);
}

.kiwi-container-toggledraw-statebrowser {
    position: relative;
    box-sizing: border-box;
    display: inline-flex;
    flex-shrink: 0;
    gap: var(--kiwi-space-1);
    align-items: center;
    justify-content: center;
    min-width: 36px;
    height: 36px;
    padding: 0 var(--kiwi-space-2);
    font-size: 1.05em;
    color: var(--kiwi-text-primary);
    cursor: pointer;
    background-color: transparent;
    border: none;
    border-radius: var(--kiwi-radius-sm);
    transition: background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;
}

.kiwi-container-toggledraw-statebrowser-messagecount {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 var(--kiwi-space-1);
    font-size: 0.72em;
    font-weight: 700;
    line-height: 1;
    color: var(--kiwi-text-on-accent);
    white-space: nowrap;
    background-color: var(--kiwi-accent);
    border-radius: var(--kiwi-radius-pill);
}

@keyframes kiwi-wiggle {
    0%,
    100% {
        transform: translateX(0);
    }

    25% {
        transform: translateX(-2px);
    }

    75% {
        transform: translateX(2px);
    }
}

.kiwi-container-toggledraw-statebrowser-messagecount--highlight {
    background-color: var(--kiwi-danger);
    animation: kiwi-wiggle 0.25s ease-in-out 4;

    &:hover {
        animation: none;
    }

    @include mixins.reduced-motion;
}

.kiwi-header-name-container {
    position: relative;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 45%;
    text-align: left;

    &:hover .kiwi-header-name-full,
    &:focus-within .kiwi-header-name-full {
        display: flex;
    }

    @include breakpoints.wrap-below('sm') {
        flex: 1 1 auto;
        max-width: none;
    }
}

.kiwi-header-name {
    display: flex;
    gap: var(--kiwi-space-1);
    align-items: center;
    font-size: 1.15em;
    font-weight: 700;
    line-height: 1.3;
    color: var(--kiwi-text-primary);
    cursor: default;

    @include mixins.text-truncate;

    .kiwi-header--minimal & {
        font-size: 1em;
    }
}

.kiwi-header-name-text {
    @include mixins.text-truncate;
}

.kiwi-header-awaystatus {
    display: inline-block;
    flex-shrink: 0;
}

.kiwi-header-name-full {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: var(--kiwi-z-popover);
    display: none;
    gap: var(--kiwi-space-1);
    align-items: center;
    width: max-content;
    max-width: min(360px, 80vw);
    padding: var(--kiwi-space-1) var(--kiwi-space-2);
    margin-top: var(--kiwi-space-1);
    font-size: 0.95em;
    font-weight: 600;
    line-height: 1.35;
    color: var(--kiwi-text-primary);
    overflow-wrap: anywhere;
    pointer-events: none;
    background-color: var(--kiwi-bg-elevated);
    border: 1px solid var(--kiwi-border-default);
    border-radius: var(--kiwi-radius-md);
    box-shadow: var(--kiwi-shadow-md);
}

.kiwi-header-center {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    text-align: left;

    @include breakpoints.wrap-below('sm') {
        flex: 0 1 0;
    }
}

.kiwi-header-topic-wrap {
    position: relative;
    min-width: 0;

    &:hover .kiwi-header-topic-full,
    &:focus-within .kiwi-header-topic-full {
        display: block;
    }
}

.kiwi-header-topic {
    display: -webkit-box;
    overflow: hidden;
    text-overflow: ellipsis;
    -webkit-line-clamp: 2;
    font-size: 0.9em;
    line-height: 1.35;
    color: var(--kiwi-text-secondary);
    cursor: default;
    -webkit-box-orient: vertical;
}

.kiwi-header-topic-full {
    position: absolute;
    top: 100%;
    right: 0;
    left: 0;
    z-index: var(--kiwi-z-popover);
    display: none;
    max-height: 12rem;
    padding: var(--kiwi-space-2) var(--kiwi-space-3);
    margin-top: var(--kiwi-space-1);
    overflow-y: auto;
    font-size: 0.9em;
    line-height: 1.45;
    color: var(--kiwi-text-primary);
    overflow-wrap: anywhere;
    background-color: var(--kiwi-bg-elevated);
    border: 1px solid var(--kiwi-border-default);
    border-radius: var(--kiwi-radius-md);
    box-shadow: var(--kiwi-shadow-md);

    @include mixins.custom-scrollbar;
}

.kiwi-header-options {
    display: flex;
    flex-shrink: 0;
    gap: var(--kiwi-space-1);
    align-items: center;
}

.kiwi-header-option {
    display: inline-flex;
    align-items: center;
}

.kiwi-header-option-btn {
    box-sizing: border-box;
    display: inline-flex;
    gap: var(--kiwi-space-1);
    align-items: center;
    justify-content: center;
    min-width: 34px;
    height: 34px;
    padding: 0 var(--kiwi-space-2);
    font-size: 0.9em;
    font-weight: 600;
    color: var(--kiwi-text-secondary);
    cursor: pointer;
    background-color: transparent;
    border: none;
    border-radius: var(--kiwi-radius-sm);
    transition:
        color var(--kiwi-duration-fast) var(--kiwi-ease-out),
        background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        color: var(--kiwi-text-primary);
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;

    .kiwi-icon {
        font-size: 1.1em;
    }
}

.kiwi-header-option a {
    box-sizing: border-box;
    display: inline-flex;
    gap: var(--kiwi-space-1);
    align-items: center;
    justify-content: center;
    min-width: 34px;
    height: 34px;
    padding: 0 var(--kiwi-space-2);
    font-size: 0.9em;
    font-weight: 600;
    color: var(--kiwi-text-secondary);
    text-decoration: none;
    cursor: pointer;
    border-radius: var(--kiwi-radius-sm);
    transition:
        color var(--kiwi-duration-fast) var(--kiwi-ease-out),
        background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        color: var(--kiwi-text-primary);
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;
}

.kiwi-header-option--active .kiwi-header-option-btn,
.kiwi-header-option--active a {
    color: var(--kiwi-text-on-accent);
    background-color: var(--kiwi-accent);

    &:hover {
        color: var(--kiwi-text-on-accent);
        background-color: var(--kiwi-accent-hover);
    }
}

.kiwi-header-option-count {
    font-size: 0.85em;
    font-variant-numeric: tabular-nums;
}

.kiwi-header-overflow {
    position: relative;
    display: inline-flex;
    align-items: center;
}

.kiwi-header-overflow-menu {
    position: absolute;
    top: 100%;
    right: 0;
    z-index: var(--kiwi-z-popover);
    display: flex;
    flex-direction: column;
    gap: var(--kiwi-space-1);
    min-width: 180px;
    max-width: min(260px, 90vw);
    padding: var(--kiwi-space-1);
    margin-top: var(--kiwi-space-1);
    background-color: var(--kiwi-bg-elevated);
    border: 1px solid var(--kiwi-border-default);
    border-radius: var(--kiwi-radius-md);
    box-shadow: var(--kiwi-shadow-md);
}

.kiwi-header-overflow-item {
    box-sizing: border-box;
    display: flex;
    gap: var(--kiwi-space-2);
    align-items: center;
    width: 100%;
    min-height: 36px;
    padding: var(--kiwi-space-1) var(--kiwi-space-2);
    font-size: 0.9em;
    font-weight: 500;
    color: var(--kiwi-text-primary);
    text-align: left;
    cursor: pointer;
    background-color: transparent;
    border: none;
    border-radius: var(--kiwi-radius-sm);
    transition: background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;
}

.kiwi-header-overflow-item--active {
    color: var(--kiwi-text-on-accent);
    background-color: var(--kiwi-accent);

    &:hover {
        color: var(--kiwi-text-on-accent);
        background-color: var(--kiwi-accent-hover);
    }
}

.kiwi-header-overflow-plugin {
    width: 100%;
}

.kiwi-header-notjoined {
    display: flex;
    flex-shrink: 0;
    align-items: center;
}

.kiwi-header-join-channel-button {
    font-size: 0.85em;
    text-transform: uppercase;
    letter-spacing: 0.06em;
}

.kiwi-header-server-connection {
    display: flex;
    flex-shrink: 0;
    align-items: center;
}

.kiwi-header-server-connecting {
    display: inline-flex;
    gap: var(--kiwi-space-2);
    align-items: center;
    font-size: 0.9em;
    color: var(--kiwi-text-secondary);
}
</style>
