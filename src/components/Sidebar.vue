<template>
    <aside
        :class="[`kiwi-sidebar-section-${section}`]"
        class="kiwi-sidebar kiwi-theme-bg"
    >
        <div v-if="sidebarState.isDrawn" class="kiwi-sidebar-options">
            <button
                type="button"
                class="kiwi-sidebar-close"
                :aria-label="t('close')"
                @click="sidebarState.close()"
            >
                <span>{{ t('close') }}</span>
                <KiwiIcon name="xmark" />
            </button>
        </div>

        <template v-if="sidebarState.activeComponent">
            <component
                :is="sidebarState.activeComponent"
                v-bind="sidebarState.activeComponentProps"
                :network="network"
                :buffer="buffer"
                :sidebar-state="sidebarState"
            />
        </template>
        <template v-else-if="buffer">
            <template v-if="buffer.isChannel()">
                <SidebarSectionSettings
                    v-if="section === 'settings'"
                    :network="network"
                    :buffer="buffer"
                    :sidebar-state="sidebarState"
                />

                <div
                    v-else-if="section === 'user'"
                    class="kiwi-sidebar-userbox"
                    @click.stop
                >
                    <UserBox
                        :network="network"
                        :buffer="buffer"
                        :user="sidebarState.sidebarUser"
                        :sidebar-state="sidebarState"
                    />
                </div>

                <Nicklist
                    v-else-if="section === 'nicklist'"
                    :network="network"
                    :buffer="buffer"
                    :sidebar-state="sidebarState"
                />

                <SidebarAboutBuffer
                    v-else-if="section === 'about'"
                    :network="network"
                    :buffer="buffer"
                    :sidebar-state="sidebarState"
                />
            </template>
            <template v-else-if="buffer.isQuery()">
                <div
                    v-if="section === 'user'"
                    class="kiwi-sidebar-userbox"
                    @click.stop
                >
                    <UserBox
                        :network="network"
                        :buffer="buffer"
                        :user="sidebarState.sidebarUser"
                        :sidebar-state="sidebarState"
                    />
                </div>
            </template>
        </template>
        <div v-else class="kiwi-sidebar-empty">
            {{ t('side_buffer') }}
        </div>
    </aside>
</template>

<script>
'kiwi public';

import SidebarState from './SidebarState';

export { SidebarState as State };
</script>

<script setup>
import { computed, ref } from 'vue';
import { useState, useListener, useI18n } from '@/composables';
import UserBox from '@/components/UserBox';
import SidebarAboutBuffer from './SidebarAboutBuffer';
import SidebarSectionSettings from './SidebarSectionSettings';
import Nicklist from './Nicklist';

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
const tabsRef = ref(null);

const section = computed(() => {
    if (props.sidebarState.activeComponent) {
        return 'component';
    }

    return props.sidebarState.section();
});

function showTab(tabName) {
    if (tabsRef.value && typeof tabsRef.value.setActiveByName === 'function') {
        tabsRef.value.setActiveByName(tabName);
    }
}

listen(state, 'sidebar.tab.show', (tabName) => {
    showTab(tabName);
});
</script>

<style lang="scss">
@use '@/styles/tokens/breakpoints';
@use '@/styles/tokens/mixins';

.kiwi-sidebar {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    color: var(--kiwi-text-primary);
    background-color: var(--kiwi-bg-sidebar);

    &.kiwi-sidebar-section-settings {
        width: 440px;
        max-width: 100%;

        @include breakpoints.wrap-above('md') {
            flex-basis: 420px;
            max-width: 480px;
        }
    }

    .u-form textarea {
        min-width: 100%;
        max-width: 100%;
        min-height: 80px;
        resize: vertical;
    }

    @include breakpoints.wrap-below('md') {
        .u-tabbed-view-tab {
            width: 100%;
        }

        .u-tabbed-view-tab.u-tabbed-view-tab--active {
            margin-bottom: 0;
            border-bottom: 3px solid var(--kiwi-accent);
        }

        .u-form input[type='checkbox'] {
            margin-right: var(--kiwi-space-1);
        }

        .u-form label span {
            margin-right: 0;
            margin-left: 0;
        }
    }

    @include breakpoints.wrap-below('sm') {
        &.kiwi-sidebar-section-settings {
            width: 100%;
            max-width: 100%;
        }
    }
}

.kiwi-sidebar-userbox {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}

.kiwi-sidebar-empty {
    padding: var(--kiwi-space-4);
    color: var(--kiwi-text-secondary);
}

.kiwi-sidebar-options {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: flex-end;
    width: 100%;
    background-color: var(--kiwi-bg-surface);
    border-bottom: 1px solid var(--kiwi-border-subtle);
}

.kiwi-sidebar-close {
    box-sizing: border-box;
    display: inline-flex;
    gap: var(--kiwi-space-2);
    align-items: center;
    justify-content: flex-end;
    width: 100%;
    min-height: 44px;
    padding: 0 var(--kiwi-space-4);
    font-size: 0.875em;
    font-weight: 600;
    color: var(--kiwi-text-primary);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    cursor: pointer;
    background-color: transparent;
    border: none;
    transition: background-color var(--kiwi-duration-fast) var(--kiwi-ease-out);

    &:hover {
        background-color: var(--kiwi-bg-surface-alt);
    }

    @include mixins.focus-ring;
    @include mixins.reduced-motion;

    .kiwi-icon {
        font-size: 1.25em;
    }
}
</style>
