<template>
    <div
        ref="wrapRef"
        :class="wrapClasses"
        :style="wrapStyle"
        :data-theme="currentThemeAttr"
        :data-activebuffer="buffer ? buffer.name.toLowerCase() : ''"
        class="kiwi-wrap kiwi-theme-bg"
        tabindex="-1"
        @click="emitDocumentClick"
        @keydown="onWrapKeyDown"
        @paste.capture="emitBufferPaste"
    >
        <div
            v-if="!hasStarted || (!fallbackComponent && networks.length === 0)"
            class="kiwi-wrap-startup"
        >
            <component :is="startupComponent" @start="startUp" />
        </div>
        <template v-else>
            <StateBrowser
                v-if="layout.showStateBrowser.value"
                :networks="networks"
                :sidebar-state="sidebarState"
            />
            <div
                v-if="showDrawerBackdrop"
                class="kiwi-wrap-backdrop"
                aria-hidden="true"
                @click="closeDrawers"
            />
            <div
                :class="{
                    'kiwi-workspace--disconnected': isDisconnected,
                }"
                class="kiwi-workspace"
                @click="stateBrowserDrawOpen = false"
            >
                <div
                    class="kiwi-workspace-status"
                    :class="{
                        'kiwi-workspace-status--disconnected': isDisconnected,
                    }"
                    aria-hidden="true"
                />
                <div class="kiwi-workspace-background" />

                <template v-if="!activeComponent && network">
                    <Container
                        :network="network"
                        :buffer="buffer"
                        :sidebar-state="sidebarState"
                    >
                        <template v-if="mediaviewerOpen" #before>
                            <MediaViewer
                                :url="mediaviewerUrl"
                                :component="mediaviewerComponent"
                                :component-props="mediaviewerComponentProps"
                                :is-iframe="mediaviewerIframe"
                                class="kiwi-main-mediaviewer"
                                @close="state.$emit('mediaviewer.hide', { source: 'user' })"
                            />
                        </template>
                    </Container>
                    <ControlInput
                        v-if="buffer && buffer.show_input"
                        :network="network"
                        :buffer="buffer"
                        :sidebar-state="sidebarState"
                    />
                </template>
                <component
                    :is="fallbackComponent"
                    v-else-if="!activeComponent"
                    v-bind="fallbackComponentProps"
                />
                <component :is="activeComponent" v-else v-bind="activeComponentProps" />
            </div>
        </template>
        <AvatarCommon />
    </div>
</template>

<script>
'kiwi public';
</script>

<script setup>
import {
    computed,
    markRaw,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch
} from 'vue';
import '@/styles/main.scss';
import FaviconBadge from '@/libs/FaviconBadge';
import {
    useI18n,
    useListener,
    useState,
    useTheme
} from '@/composables';
import { BREAKPOINTS, useLayout } from '@/composables/useLayout';

import StateBrowser from '@/components/StateBrowser';
import AppSettings from '@/components/AppSettings';
import Container from '@/components/Container';
import ControlInput from '@/components/ControlInput';
import MediaViewer from '@/components/MediaViewer';
import AvatarCommon from '@/components/UserAvatarCommon';
import { State as SidebarState } from '@/components/Sidebar';
import * as Notifications from '@/libs/Notifications';
import * as bufferTools from '@/libs/bufferTools';
import Logger from '@/libs/Logger';

const log = Logger.namespace('App.vue');

defineProps({
    startupComponent: {
        type: [Object, Function, String],
        default: null,
    },
});

const state = useState();
const { listen, listenOnce } = useListener();
const { currentThemeName } = useTheme();
const { t } = useI18n();
const layout = useLayout(state);

const wrapRef = ref(null);
const hasStarted = ref(false);
// When on narrow containers, the statebrowser turns into a drawer
const stateBrowserDrawOpen = ref(false);
// If set, will become the main view instead of a buffer/nicklist container
const activeComponent = shallowRef(null);
const activeComponentProps = ref({});
// If set, will become the main view when no networks are available to be shown
// and there is no active component set
const fallbackComponent = shallowRef(null);
const fallbackComponentProps = ref({});
const mediaviewerOpen = ref(false);
const mediaviewerUrl = ref('');
const mediaviewerComponent = shallowRef(null);
const mediaviewerComponentProps = ref({});
const mediaviewerIframe = ref(false);
const sidebarState = new SidebarState();

let resizeObserver = null;
let stopFaviconWatch = null;
let stopDocumentKeydown = null;

const networks = computed(() => state.networks);
const network = computed(() => state.getActiveNetwork());
const buffer = computed(() => state.getActiveBuffer());
const isDisconnected = computed(() => Boolean(network.value && network.value.state !== 'connected'));
const currentThemeAttr = computed(() => (currentThemeName.value ? currentThemeName.value.toLowerCase() : ''));

const showDrawerBackdrop = computed(() => (
    layout.isNarrow.value &&
    stateBrowserDrawOpen.value &&
    layout.showStateBrowser.value
));

const wrapClasses = computed(() => {
    const size = layout.containerSize.value;
    return {
        'kiwi-wrap--size-xs': size === 'xs',
        'kiwi-wrap--size-sm': size === 'sm',
        'kiwi-wrap--size-md': size === 'md',
        'kiwi-wrap--size-lg': size === 'lg',
        'kiwi-wrap--embedded': layout.isEmbedded.value,
        'kiwi-wrap--no-statebrowser': !layout.showStateBrowser.value,
        'kiwi-wrap--statebrowser-drawopen': stateBrowserDrawOpen.value && layout.showStateBrowser.value,
        'kiwi-wrap--monospace': Boolean(state.setting('useMonospace')),
        'kiwi-wrap--touch': Boolean(state.ui.is_touch),
    };
});

const wrapStyle = computed(() => {
    const rawFontSize = state.setting('fontSize');
    let fontSizeValue = '14px';

    if (typeof rawFontSize === 'string' && rawFontSize.trim()) {
        const trimmed = rawFontSize.trim();
        const parsed = Number(trimmed);
        if (!Number.isNaN(parsed) && /^\d+(\.\d+)?$/.test(trimmed)) {
            const clamped = Math.min(28, Math.max(10, parsed));
            fontSizeValue = `${clamped}px`;
        } else {
            fontSizeValue = trimmed;
        }
    } else if (typeof rawFontSize === 'number' && Number.isFinite(rawFontSize)) {
        const clamped = Math.min(28, Math.max(10, rawFontSize));
        fontSizeValue = `${clamped}px`;
    }

    return {
        '--kiwi-font-size-base': fontSizeValue,
    };
});

function closeDrawers() {
    if (stateBrowserDrawOpen.value) {
        stateBrowserDrawOpen.value = false;
    }
    if (sidebarState.isDrawn) {
        sidebarState.close();
    }
}

function updateContainerDimensions(width, height) {
    const nextWidth = Math.max(0, Math.round(width || 0));
    const nextHeight = Math.max(0, Math.round(height || 0));
    state.ui.app_width = nextWidth;
    state.ui.app_height = nextHeight;
    state.ui.is_narrow = nextWidth > 0 && nextWidth < BREAKPOINTS.sm;
}

function measureContainer() {
    const el = wrapRef.value;
    if (!el) {
        return;
    }
    updateContainerDimensions(el.clientWidth, el.clientHeight);
}

function warnOnPageClose() {
    if (layout.isEmbedded.value) {
        return;
    }

    listen(window, 'beforeunload', (event) => {
        if (state.setting('warnOnExit')) {
            const message = t('window_unload');
            event.preventDefault();
            event.returnValue = message;
            return message;
        }
        return undefined;
    });

    listen(window, 'unload', () => {
        state.networks.forEach((net) => {
            if (net.connection.direct && net.state === 'connected') {
                net.ircClient.raw('QUIT', state.setting('quitMessage') || 'Client Closed Connection');
            }
        });
    });
}

// Triggered by a startup screen event
function startUp(opts) {
    log('startUp()');
    if (opts && opts.fallbackComponent) {
        fallbackComponent.value = markRaw(opts.fallbackComponent);
    }
    if (opts && opts.fallbackComponentProps) {
        fallbackComponentProps.value = opts.fallbackComponentProps;
    }

    // Make sure a startup screen can't trigger these more than once
    if (!hasStarted.value) {
        warnOnPageClose();

        // Wait for a click or sending a message before asking for notification permission.
        // Not doing this on an input event will get it blocked by some browsers.
        let offClick = null;
        let offInput = null;
        const requestNotificationPermission = () => {
            if (offClick) {
                offClick();
                offClick = null;
            }
            if (offInput) {
                offInput();
                offInput = null;
            }

            Notifications.requestPermission(state);
            Notifications.listenForNewMessages(state);
        };

        offClick = listenOnce(state, 'document.clicked', requestNotificationPermission);
        offInput = listenOnce(state, 'input.raw', requestNotificationPermission);
    }

    hasStarted.value = true;
}

function configureFavicon() {
    if (layout.isEmbedded.value) {
        return;
    }

    const faviconBadge = new FaviconBadge({
        width: 7,
        height: 9,
        color: '#ffffff',
        background: '#b32d2d',
        fallback: true,
    });

    stopFaviconWatch = state.$watch('ui.favicon_counter', (newVal) => {
        if (newVal) {
            faviconBadge.setCount(newVal);
        } else {
            faviconBadge.reset();
        }
    });

    listen(state, 'message.new', (event) => {
        const message = event.message;
        if (!message.isHighlight || message.ignore || state.ui.app_has_focus) {
            return;
        }

        state.ui.favicon_counter++;
    });
}

function emitBufferPaste(event) {
    // Bail if no buffer is active, or the buffer is hidden by another component
    if (!state.getActiveBuffer() || activeComponent.value !== null) {
        return;
    }

    // Bail if the target is an input-like element
    if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement
    ) {
        return;
    }

    state.$emit('buffer.paste', event);
}

function emitDocumentClick(event) {
    state.$emit('document.clicked', event);
}

function onTouchStart() {
    // Parts of the UI adjust themselves if we're known to be using a touchscreen
    state.ui.is_touch = true;
}

function onBlur() {
    state.ui.app_has_focus = false;
}

function onFocus() {
    state.ui.app_has_focus = true;
    state.ui.favicon_counter = 0;
}

function onVisibilityChange() {
    const newState = document.visibilityState === 'visible';

    const activeBuffer = state.getActiveBuffer();
    if (activeBuffer) {
        activeBuffer.isVisible = newState;
    }

    state.ui.app_is_visible = newState;
}

function onKeyDown(event) {
    state.$emit('document.keydown', event);

    if (event.key === 'Escape') {
        closeDrawers();
        return;
    }

    let meta = false;
    const platform = (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || '';

    if (/(Mac|iPhone|iPod|iPad)/i.test(platform)) {
        meta = event.metaKey;
    } else {
        // Non-English languages use ctrl + alt to access extended chars;
        // make sure we do not interfere with that by only acting on ctrl
        meta = event.ctrlKey && !event.altKey;
    }

    if (meta && event.key === ']') {
        if (!layout.isFixedChannel.value) {
            const nextBuffer = bufferTools.getNextBuffer();
            if (nextBuffer) {
                state.setActiveBuffer(nextBuffer.networkid, nextBuffer.name);
            }
        }
        event.preventDefault();
    } else if (meta && event.key === '[') {
        if (!layout.isFixedChannel.value) {
            const prevBuffer = bufferTools.getPreviousBuffer();
            if (prevBuffer) {
                state.setActiveBuffer(prevBuffer.networkid, prevBuffer.name);
            }
        }
        event.preventDefault();
    } else if (meta && event.key === 'o') {
        state.$emit('active.component.toggle', AppSettings);
        event.preventDefault();
    } else if (meta && event.key === 's') {
        if (!layout.isFixedChannel.value) {
            const activeNetwork = state.getActiveNetwork();
            if (activeNetwork) {
                activeNetwork.showServerBuffer('settings');
            }
        }
        event.preventDefault();
    }
}

function onWrapKeyDown(event) {
    if (layout.isEmbedded.value) {
        onKeyDown(event);
    }
}

// Active component listeners
listen(state, 'active.component', (component, props) => {
    activeComponent.value = null;
    if (component) {
        activeComponentProps.value = props || {};
        activeComponent.value = markRaw(component);
    }
});

listen(state, 'active.component.toggle', (component, props) => {
    if (component === activeComponent.value) {
        activeComponent.value = null;
    } else if (component) {
        activeComponentProps.value = props || {};
        activeComponent.value = markRaw(component);
    }
});

// Theme changes
listen(state, 'theme.change', () => {
    state.clearNickColours();
});

// StateBrowser drawer listeners
listen(state, 'statebrowser.toggle', () => {
    if (!layout.showStateBrowser.value) {
        stateBrowserDrawOpen.value = false;
        return;
    }
    stateBrowserDrawOpen.value = !stateBrowserDrawOpen.value;
});

listen(state, 'statebrowser.show', () => {
    if (!layout.showStateBrowser.value) {
        return;
    }
    stateBrowserDrawOpen.value = true;
});

listen(state, 'statebrowser.hide', () => {
    stateBrowserDrawOpen.value = false;
});

// MediaViewer listeners
listen(state, 'mediaviewer.show', (url) => {
    const opts = typeof url === 'string' ? { url } : (url || {});
    mediaviewerUrl.value = opts.url || '';
    mediaviewerComponent.value = opts.component ? markRaw(opts.component) : null;
    mediaviewerComponentProps.value = opts.componentProps || {};
    mediaviewerIframe.value = Boolean(opts.iframe);
    mediaviewerOpen.value = true;
});

listen(state, 'mediaviewer.hide', () => {
    mediaviewerOpen.value = false;
});

configureFavicon();

listen(document, 'visibilitychange', onVisibilityChange);
listen(window, 'focus', onFocus);
listen(window, 'blur', onBlur);
listen(window, 'touchstart', onTouchStart);

watch(
    () => layout.isEmbedded.value,
    (embedded) => {
        if (embedded) {
            if (stopDocumentKeydown) {
                stopDocumentKeydown();
                stopDocumentKeydown = null;
            }
        } else if (!stopDocumentKeydown) {
            stopDocumentKeydown = listen(document, 'keydown', onKeyDown);
        }
    },
    { immediate: true }
);

watch(
    () => layout.isNarrow.value,
    (narrow) => {
        if (!narrow) {
            stateBrowserDrawOpen.value = false;
        }
    }
);

onMounted(() => {
    measureContainer();

    if (typeof ResizeObserver === 'function' && wrapRef.value) {
        resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) {
                return;
            }
            const box = entry.contentRect;
            if (box && (box.width || box.height)) {
                updateContainerDimensions(box.width, box.height);
            } else {
                measureContainer();
            }
        });
        resizeObserver.observe(wrapRef.value);
    }

    listen(window, 'resize', measureContainer);
});

onBeforeUnmount(() => {
    if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
    }
    if (stopFaviconWatch) {
        stopFaviconWatch();
        stopFaviconWatch = null;
    }
    if (stopDocumentKeydown) {
        stopDocumentKeydown();
        stopDocumentKeydown = null;
    }
    sidebarState.destroy();
});

defineExpose({
    startUp,
    activeComponent,
    sidebarState,
});
</script>

<style lang="scss">
@use '@/styles/tokens/breakpoints';
@use '@/styles/tokens/mixins';

.kiwi-wrap {
    position: relative;
    display: flex;
    flex-direction: row;
    width: 100%;
    height: 100%;
    overflow: hidden;

    &:focus {
        outline: none;
    }
}

.kiwi-wrap-startup {
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
}

.kiwi-wrap-backdrop {
    position: absolute;
    inset: 0;
    z-index: var(--kiwi-z-backdrop);
    background-color: var(--kiwi-bg-overlay);
}

.kiwi-workspace {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.kiwi-workspace-status {
    flex-shrink: 0;
    width: 100%;
    height: 3px;
    background-color: var(--kiwi-accent);
    transition: background-color var(--kiwi-duration-normal) var(--kiwi-ease-out);

    @include mixins.reduced-motion;
}

.kiwi-workspace-status--disconnected {
    background-color: var(--kiwi-danger);
}

.kiwi-workspace-background {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
}

.kiwi-main-mediaviewer {
    flex-shrink: 0;
    max-height: 70%;
    overflow: auto;
    border-bottom: 1px solid var(--kiwi-border-default);
}

/* StateBrowser shell layout (container-driven; keeps legacy StateBrowser compatible until Plan 17) */
.kiwi-wrap > .kiwi-statebrowser {
    box-sizing: border-box;
    height: 100%;

    &::after {
        display: none;
    }

    @include breakpoints.wrap-above('sm') {
        position: relative;
        inset: auto;
        z-index: var(--kiwi-z-base);
        visibility: visible;
        flex: 0 0 220px;
        width: 220px;
        max-width: 220px;
        pointer-events: auto;
        transform: none;
    }

    @include breakpoints.wrap-below('sm') {
        position: absolute;
        top: 0;
        right: auto;
        bottom: 0;
        left: 0;
        z-index: var(--kiwi-z-drawer);
        visibility: hidden;
        width: min(260px, 82%);
        max-width: 100%;
        pointer-events: none;
        transform: translateX(-100%);
        transition:
            transform var(--kiwi-duration-normal) var(--kiwi-ease-out),
            visibility var(--kiwi-duration-normal) var(--kiwi-ease-out);

        @include mixins.reduced-motion;
    }
}

.kiwi-wrap.kiwi-wrap--statebrowser-drawopen > .kiwi-statebrowser {
    @include breakpoints.wrap-below('sm') {
        left: 0;
        z-index: var(--kiwi-z-drawer);
        visibility: visible;
        width: min(260px, 82%);
        pointer-events: auto;
        box-shadow: var(--kiwi-shadow-lg);
        transform: translateX(0);
    }

    &::after {
        display: none;
    }
}
</style>
