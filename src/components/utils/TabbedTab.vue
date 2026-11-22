<template>
    <div v-if="active" class="u-tabbed-content">
        <slot />
    </div>
</template>

<script>
'kiwi public';

export default {
    inject: {
        tabbedView: {
            from: 'kiwi-tabbed-view',
            default: null,
        },
    },
    props: {
        header: String,
        focus: Boolean,
        name: String,
    },
    data() {
        return {
            active: false,
        };
    },
    created() {
        if (this.tabbedView) {
            this.tabbedView.registerTab(this);
        }
    },
    mounted() {
        if (this.tabbedView && this.tabbedView.syncTabOrder) {
            this.tabbedView.syncTabOrder();
        }
    },
    beforeUnmount() {
        if (this.tabbedView) {
            this.tabbedView.unregisterTab(this);
        }
    },
};
</script>
