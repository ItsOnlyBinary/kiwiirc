<template>
    <div class="u-tabbed-view">
        <div v-if="showTabs" class="u-tabbed-view-tabs">
            <a
                v-for="c in tabs"
                :key="c.name || c.header"
                :class="{
                    'u-tabbed-view-tab': true,
                    'u-tabbed-view-tab--active': c.active,
                }"
                @click="setActive(c)"
            >{{ c.header }}</a>
        </div>
        <slot />
    </div>
</template>

<script>
'kiwi public';

import { shallowReactive } from 'vue';
import TabbedTab from './TabbedTab.vue';

export { TabbedTab };

export default {
    provide() {
        return {
            'kiwi-tabbed-view': {
                registerTab: this.registerTab,
                unregisterTab: this.unregisterTab,
                syncTabOrder: this.syncTabOrder,
            },
        };
    },
    props: {
        modelValue: String,
        showTabs: {
            type: Boolean,
            default: true,
        },
    },
    emits: ['changed', 'update:modelValue'],
    data() {
        return {
            tabs: shallowReactive([]),
        };
    },
    watch: {
        modelValue(newValue) {
            const active = this.getActive();
            if (!active || active.name !== newValue) {
                this.setActiveByName(newValue);
            }
        },
    },
    created() {
        this.isUnmounting = false;
    },
    mounted() {
        this.syncTabOrder();
        this.setActiveCheck();
    },
    updated() {
        this.syncTabOrder();
    },
    beforeUnmount() {
        this.isUnmounting = true;
    },
    methods: {
        registerTab(tab) {
            if (this.tabs.includes(tab)) {
                return;
            }
            this.tabs.push(tab);

            const matchesModel = this.modelValue !== undefined
                && tab.name !== undefined
                && tab.name === this.modelValue;

            if (matchesModel) {
                this.tabs.forEach((child) => {
                    child.active = child === tab;
                });
            } else if (tab.focus && !this.getActive()) {
                tab.active = true;
            }
        },
        unregisterTab(tab) {
            const idx = this.tabs.indexOf(tab);
            if (idx !== -1) {
                this.tabs.splice(idx, 1);
            }
            if (this.isUnmounting) {
                return;
            }
            if (tab.active && this.tabs.length > 0) {
                this.setActiveCheck();
                if (!this.getActive()) {
                    this.setActive(this.tabs[0]);
                }
            }
        },
        syncTabOrder() {
            if (this.tabs.length < 2) {
                return;
            }
            if (this.tabs.some((t) => !t.$el || !t.$el.parentNode)) {
                return;
            }
            const sorted = [...this.tabs].sort((a, b) => {
                if (a.$el === b.$el) {
                    return 0;
                }
                const pos = a.$el.compareDocumentPosition(b.$el);
                if (pos & Node.DOCUMENT_POSITION_DISCONNECTED) {
                    return 0;
                }
                if (pos & Node.DOCUMENT_POSITION_FOLLOWING) {
                    return -1;
                }
                if (pos & Node.DOCUMENT_POSITION_PRECEDING) {
                    return 1;
                }
                return 0;
            });
            const changed = sorted.some((tab, idx) => tab !== this.tabs[idx]);
            if (changed) {
                this.tabs.splice(0, this.tabs.length, ...sorted);
            }
        },
        getActive: function getActive() {
            let foundChild = null;
            this.tabs.forEach((child) => {
                if (child.active) {
                    foundChild = child;
                }
            });

            return foundChild;
        },
        setActive: function setActive(c) {
            if (!c) {
                return;
            }
            this.tabs.forEach((child) => {
                if (child !== c) {
                    child.active = false;
                }
            });
            c.active = true;

            this.$emit('changed', c.name);
            this.$emit('update:modelValue', c.name);
        },
        setActiveByName: function setActiveByName(name) {
            this.tabs.forEach((child) => {
                if (child.name === name) {
                    this.setActive(child);
                }
            });
        },
        setActiveCheck: function setActiveCheck() {
            let target = null;
            if (this.modelValue !== undefined) {
                target = this.tabs.find(
                    (t) => t.name !== undefined && t.name === this.modelValue
                ) || null;
            }
            if (!target) {
                this.tabs.forEach((t) => {
                    if (t.focus) {
                        target = t;
                    }
                });
            }
            if (target) {
                this.setActive(target);
            }
        },
    },
};
</script>

<style lang="scss">
.u-tabbed-view {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.u-tabbed-view-tabs {
    padding-top: 15px;
}

.u-tabbed-view-tab {
    display: inline-block;
    cursor: pointer;
    border-width: 0;
    border-style: solid;
    background: #fff;
    font-weight: 600;
    opacity: 1;
    z-index: 1;
    margin-bottom: -3px;
    position: relative;
    width: auto;
    text-align: left;
    box-sizing: border-box;
    padding: 0.5em 1em;
    border-bottom: 3px solid rgba(0, 0, 0, 0.1);
    transition: border 0.3s;
}

.u-tabbed-view-tab:hover,
.u-tabbed-view-tab--active {
    border-bottom-width: 3px;
}

.u-tabbed-view-tab:last-of-type {
    z-index: 1;
    border-radius: 0 4px 0 0;
}

.u-tabbed-content {
    overflow: auto;
    height: 100%;
}

@media screen and (max-width: 769px) {
    .u-tabbed-view-tabs {
        padding-top: 0;
    }

    .u-tabbed-view-tab {
        padding: 10px 20px;
        width: auto;
    }
}
</style>
