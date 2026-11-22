<template>
    <svg
        v-if="iconDef"
        class="kiwi-icon"
        :class="{ 'kiwi-icon--spin': spin, 'kiwi-icon--fw': fixedWidth }"
        :viewBox="iconDef.viewBox"
        :aria-hidden="!label ? 'true' : undefined"
        :aria-label="label || undefined"
        role="img"
        focusable="false"
    >
        <template v-if="iconDef.paths">
            <path
                v-for="(d, idx) in iconDef.paths"
                :key="idx"
                :d="d"
                fill="currentColor"
            />
        </template>
        <g v-else-if="iconDef.body" v-html="iconDef.body" />
    </svg>
</template>

<script>
'kiwi public';
</script>

<script setup>
import { computed } from 'vue';
import { getIcon } from '@/helpers/Icons';

const props = defineProps({
    name: {
        type: String,
        required: true,
    },
    spin: {
        type: Boolean,
        default: false,
    },
    fixedWidth: {
        type: Boolean,
        default: false,
    },
    label: {
        type: String,
        default: '',
    },
});

const iconDef = computed(() => getIcon(props.name));
</script>

<style lang="scss">
.kiwi-icon {
    display: inline-block;
    width: auto;
    height: 1em;
    overflow: visible;
    vertical-align: -0.125em;
}

.kiwi-icon--fw {
    width: 1.25em;
}

.kiwi-icon--spin {
    animation: kiwi-icon-spin 1s infinite linear;
}

@keyframes kiwi-icon-spin {
    0% {
        transform: rotate(0deg);
    }

    100% {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .kiwi-icon--spin {
        animation: none;
    }
}
</style>
