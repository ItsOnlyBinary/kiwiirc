<template>
    <div class="u-input-confirm">
        <div v-if="state === 'pre'" @click="prompt"><slot /></div>

        <template v-if="state === 'prompt'">
            <span class="u-input-confirm-label">{{ label }}</span>
            <a :class="[`u-button-${connoteCss.yes}`]" class="u-button" @click="complete(true)">
                {{ $t('yes') }}
            </a>
            <a :class="[`u-button-${connoteCss.no}`]" class="u-button" @click="complete(false)">
                {{ $t('no') }}
            </a>
        </template>
    </div>
</template>

<script>
'kiwi public';

import { hasRenderedSlot } from '@/helpers/SlotUtils';

export default {
    props: ['label', 'flipConnotation'],
    emits: ['ok', 'cancel', 'submit'],
    data: function data() {
        return {
            state: 'pre',
        };
    },
    computed: {
        hasChildren() {
            return hasRenderedSlot(this.$slots.default);
        },
        connoteCss() {
            return {
                yes: this.flipConnotation ? 'warning' : 'primary',
                no: this.flipConnotation ? 'primary' : 'warning',
            };
        },
    },
    created() {
        if (!this.hasChildren) {
            this.state = 'prompt';
        }
    },
    methods: {
        prompt() {
            this.state = 'prompt';
        },
        complete(val) {
            this.$emit(val ? 'ok' : 'cancel');
            this.$emit('submit', val);
            this.state = 'pre';
        },
    },
};
</script>

<style lang="scss">
.u-input-confirm {
    display: inline-block;
    padding: 10px;
}

.u-input-confirm > a {
    margin-right: 10px;
}

.u-input-confirm > a:last-of-type {
    margin-right: 0;
}
</style>
