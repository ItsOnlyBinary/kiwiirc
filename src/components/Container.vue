<template>
    <div
        ref="containerRef"
        :class="containerClasses"
        class="kiwi-container"
    >
        <template v-if="buffer">
            <ContainerHeader
                v-if="layout.headerMode.value !== false"
                :buffer="buffer"
                :sidebar-state="sidebarState"
                :unread-messages="unreadMessages"
            />
            <button
                v-else-if="layout.showStateBrowser.value && layout.isNarrow.value"
                type="button"
                class="kiwi-container-floating-toggle"
                :aria-label="t('container_statebrowser')"
                @click.stop="toggleStateBrowser"
            >
                <KiwiIcon name="bars" />
                <span
                    v-if="unreadMessages.count > 0"
                    class="kiwi-container-floating-toggle-badge"
                    :class="{
                        'kiwi-container-floating-toggle-badge--highlight': unreadMessages.highlight,
                    }"
                >
                    {{ unreadMessages.count > 999 ? '999+' : unreadMessages.count }}
                </span>
            </button>

            <slot name="before" />

            <NotConnected
                v-if="buffer.getNetwork().state !== 'connected' && !buffer.isServer()"
                :buffer="buffer"
                :network="buffer.getNetwork()"
            />

            <div class="kiwi-container-content">
                <template v-if="buffer.isServer()">
                    <ServerView :network="network" />
                </template>
                <template v-else>
                    <MessageList :buffer="buffer" />
                    <div
                        v-if="showSidebar && sidebarState.isDrawn"
                        class="kiwi-container-sidebar-backdrop"
                        aria-hidden="true"
                        @click="sidebarState.close()"
                    />
                    <Sidebar
                        v-if="showSidebar"
                        :network="network"
                        :buffer="buffer"
                        :sidebar-state="sidebarState"
                    />
                </template>

                <slot name="after" />
            </div>
        </template>
        <template v-else>
            <div class="kiwi-container-empty">
                <h4>{{ t('container_welcome') }}</h4>
                <button
                    v-if="layout.showStateBrowser.value"
                    type="button"
                    class="u-button u-button-primary"
                    @click.stop="toggleStateBrowser"
                >
                    {{ t('container_statebrowser') }}
                </button>
            </div>
        </template>
    </div>
</template>

<script>
'kiwi public';
</script>

<script setup>
import { computed, ref } from 'vue';
import { useI18n, useListener, useState } from '@/composables';
import { useLayout } from '@/composables/useLayout';
import ContainerHeader from './ContainerHeader';
import Sidebar from './Sidebar';
import NotConnected from './NotConnected';
import MessageList from './MessageList';
import ServerView from './ServerView';

const props = defineProps({
    network: {
        type: Object,
        default: null,
    },
    buffer: {
        type: Object,
        default: null,
    },
    sidebarState: {
        type: Object,
        required: true,
    },
});

const state = useState();
const { listen } = useListener();
const { t } = useI18n();
const layout = useLayout(state);

const containerRef = ref(null);

const showSidebar = computed(() => (
    layout.showSidebar.value &&
    Boolean(props.buffer && !props.buffer.isSpecial())
));

const containerClasses = computed(() => ({
    'kiwi-container--sidebar-drawn': Boolean(props.sidebarState && props.sidebarState.isDrawn),
    'kiwi-container--sidebar-open': Boolean(props.sidebarState && props.sidebarState.isOpen),
    'kiwi-container--no-sidebar': !layout.showSidebar.value || Boolean(props.buffer && props.buffer.isSpecial()),
}));

const unreadMessages = computed(() => {
    let count = 0;
    let highlight = false;
    state.networks.forEach((net) => {
        net.buffers.forEach((buf) => {
            count += (buf.flags.unread || 0);
            if (buf.flags.highlight) {
                highlight = true;
            }
        });
    });
    return { count, highlight };
});

function toggleStateBrowser() {
    state.$emit('statebrowser.toggle');
}

listen(state, 'sidebar.toggle', () => {
    if (!layout.showSidebar.value) {
        return;
    }
    const isCurrentlyVisible = Boolean(props.sidebarState.isDrawn || props.sidebarState.isOpen);
    state.$emit('sidebar.' + (isCurrentlyVisible ? 'hide' : 'show'));
});

listen(state, 'sidebar.show', () => {
    if (!layout.showSidebar.value) {
        return;
    }
    props.sidebarState.showNicklist();
});

listen(state, 'sidebar.hide', () => {
    props.sidebarState.close();
});

listen(state, 'userbox.show', (user) => {
    if (!layout.showSidebar.value) {
        return;
    }
    props.sidebarState.showUser(user);
});

listen(state, 'userbox.hide', () => {
    props.sidebarState.close();
});

listen(state, 'document.keydown', (ev) => {
    // Return if not Page Up or Page Down keys
    if (ev.key !== 'PageUp' && ev.key !== 'PageDown') {
        return;
    }

    const root = containerRef.value;
    if (!root) {
        return;
    }

    // If no messagelist, select the first tabbed content to allow channel list scrolling
    const messageList = root.querySelector('.kiwi-messagelist') ||
        root.querySelector('.u-tabbed-content');

    if (!messageList) {
        return;
    }

    ev.preventDefault();

    const scrollDistance = messageList.clientHeight - (0.1 * messageList.clientHeight);
    let scrollTop = messageList.scrollTop;
    const scrollMax = messageList.scrollHeight;

    if (ev.key === 'PageUp') {
        scrollTop = Math.max(0, scrollTop - scrollDistance);
    } else {
        scrollTop = Math.min(scrollMax, scrollTop + scrollDistance);
    }

    messageList.scrollTop = scrollTop;
});
</script>

<style lang="scss">
@use '@/styles/tokens/breakpoints';
@use '@/styles/tokens/mixins';

.kiwi-container {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.kiwi-container-content {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: row;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.kiwi-container-content > .kiwi-messagelist,
.kiwi-container-content > .kiwi-serverview {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
}

.kiwi-container-sidebar-backdrop {
    position: absolute;
    inset: 0;
    z-index: var(--kiwi-z-backdrop);
    background-color: var(--kiwi-bg-overlay);
}

.kiwi-container-content > .kiwi-sidebar {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: var(--kiwi-z-drawer);
    visibility: hidden;
    width: min(340px, 100%);
    max-width: 100%;
    pointer-events: none;
    transform: translateX(100%);
    transition:
        transform var(--kiwi-duration-normal) var(--kiwi-ease-out),
        visibility var(--kiwi-duration-normal) var(--kiwi-ease-out);

    @include mixins.reduced-motion;
}

.kiwi-container--sidebar-drawn > .kiwi-container-content > .kiwi-sidebar {
    visibility: visible;
    pointer-events: auto;
    border-left: 1px solid var(--kiwi-border-subtle);
    box-shadow: var(--kiwi-shadow-lg);
    transform: translateX(0);

    &.kiwi-sidebar-section-settings {
        width: min(440px, 100%);
    }

    @include breakpoints.wrap-below('sm') {
        width: 100%;
        max-width: 100%;
        border-left: none;
    }
}

.kiwi-container--sidebar-open > .kiwi-container-content > .kiwi-sidebar {
    position: relative;
    inset: auto;
    z-index: var(--kiwi-z-base);
    visibility: visible;
    flex: 0 0 280px;
    width: 280px;
    max-width: 420px;
    pointer-events: auto;
    border-left: 1px solid var(--kiwi-border-subtle);
    box-shadow: none;
    transform: none;

    &.kiwi-sidebar-section-settings {
        flex: 0 0 420px;
        width: 420px;
        max-width: 480px;
    }
}

.kiwi-container-floating-toggle {
    position: absolute;
    top: var(--kiwi-space-2);
    left: var(--kiwi-space-2);
    z-index: var(--kiwi-z-header);
    display: inline-flex;
    gap: var(--kiwi-space-1);
    align-items: center;
    justify-content: center;
    min-width: 36px;
    min-height: 36px;
    padding: 0 var(--kiwi-space-2);
    color: var(--kiwi-text-primary);
    cursor: pointer;
    background-color: var(--kiwi-bg-elevated);
    border: 1px solid var(--kiwi-border-default);
    border-radius: var(--kiwi-radius-md);
    box-shadow: var(--kiwi-shadow-sm);
    transition: background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;
}

.kiwi-container-floating-toggle-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 var(--kiwi-space-1);
    font-size: 0.75em;
    font-weight: 700;
    line-height: 1;
    color: var(--kiwi-text-on-accent);
    background-color: var(--kiwi-accent);
    border-radius: var(--kiwi-radius-pill);
}

.kiwi-container-floating-toggle-badge--highlight {
    background-color: var(--kiwi-danger);
}

.kiwi-container-empty {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--kiwi-space-3);
    align-items: center;
    justify-content: center;
    padding: var(--kiwi-space-4);
    text-align: center;
}
</style>
