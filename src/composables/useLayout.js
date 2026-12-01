'kiwi public';

import { computed } from 'vue';
import getState from '@/libs/state';

export const BREAKPOINTS = Object.freeze({
    xs: 380,
    sm: 560,
    md: 900,
});

export function resolveContainerSize(width) {
    if (!width || width <= 0) {
        return 'lg';
    }
    if (width < BREAKPOINTS.xs) {
        return 'xs';
    }
    if (width < BREAKPOINTS.sm) {
        return 'sm';
    }
    if (width < BREAKPOINTS.md) {
        return 'md';
    }
    return 'lg';
}

export function getLayoutConfig(state) {
    if (!state) {
        return {};
    }

    const baseLayout = (
        state.settings &&
        state.settings.layout &&
        typeof state.settings.layout === 'object'
    ) ? state.settings.layout : null;

    const settingLayout = typeof state.setting === 'function'
        ? state.setting('layout')
        : null;

    if (
        baseLayout &&
        settingLayout &&
        typeof settingLayout === 'object' &&
        settingLayout !== baseLayout
    ) {
        return { ...baseLayout, ...settingLayout };
    }

    if (settingLayout && typeof settingLayout === 'object') {
        return settingLayout;
    }

    if (baseLayout) {
        return baseLayout;
    }

    return {};
}

export function isEmbeddedMode(state) {
    return getLayoutConfig(state).mode === 'embedded';
}

export function getFixedChannel(state) {
    const raw = getLayoutConfig(state).fixedChannel;
    return typeof raw === 'string' ? raw.trim() : '';
}

export function isFixedChannelLocked(state) {
    return Boolean(getFixedChannel(state)) && getLayoutConfig(state).allowChannelSwitch === false;
}

export function isStateBrowserVisible(state) {
    return getLayoutConfig(state).showStateBrowser !== false;
}

export function isSidebarAllowed(state) {
    return getLayoutConfig(state).showSidebar !== false;
}

export function getHeaderMode(state) {
    const showHeader = getLayoutConfig(state).showHeader;
    if (showHeader === false || showHeader === 'none') {
        return false;
    }
    if (showHeader === 'minimal') {
        return 'minimal';
    }
    return 'full';
}

export function applyLayoutDefaults(rawLayout = {}, targetLayout = {}) {
    const raw = (rawLayout && typeof rawLayout === 'object') ? rawLayout : {};
    const target = (targetLayout && typeof targetLayout === 'object') ? targetLayout : {};
    const hasExplicit = (key) => (
        Object.prototype.hasOwnProperty.call(raw, key) &&
        typeof raw[key] !== 'undefined'
    );

    if (target.mode === 'embedded') {
        if (!hasExplicit('showStateBrowser')) {
            target.showStateBrowser = false;
        }
        if (!hasExplicit('showHeader')) {
            target.showHeader = 'minimal';
        }
        if (!hasExplicit('showSidebar')) {
            target.showSidebar = false;
        }
        if (!hasExplicit('defaultMessageLayout')) {
            target.defaultMessageLayout = 'stream';
        }
    }

    if (typeof target.fixedChannel === 'string' && target.fixedChannel.trim() !== '') {
        target.fixedChannel = target.fixedChannel.trim();
        if (!hasExplicit('allowChannelSwitch')) {
            target.allowChannelSwitch = false;
        }
    }

    return target;
}

export function useLayout(stateOverride) {
    const state = stateOverride || getState();

    const mode = computed(() => (isEmbeddedMode(state) ? 'embedded' : 'full'));
    const isEmbedded = computed(() => isEmbeddedMode(state));
    const showStateBrowser = computed(() => isStateBrowserVisible(state));
    const headerMode = computed(() => getHeaderMode(state));
    const showSidebar = computed(() => isSidebarAllowed(state));
    const fixedChannel = computed(() => getFixedChannel(state));
    const allowChannelSwitch = computed(() => getLayoutConfig(state).allowChannelSwitch !== false);
    const isFixedChannel = computed(() => isFixedChannelLocked(state));
    const defaultMessageLayout = computed(() => {
        const val = getLayoutConfig(state).defaultMessageLayout;
        return typeof val === 'string' ? val : '';
    });
    const containerSize = computed(() => resolveContainerSize(
        state && state.ui ? state.ui.app_width : 0
    ));
    const isNarrow = computed(() => (
        containerSize.value === 'xs' || containerSize.value === 'sm'
    ));

    return {
        mode,
        isEmbedded,
        showStateBrowser,
        headerMode,
        showSidebar,
        fixedChannel,
        allowChannelSwitch,
        isFixedChannel,
        defaultMessageLayout,
        containerSize,
        isNarrow,
    };
}

export default useLayout;
