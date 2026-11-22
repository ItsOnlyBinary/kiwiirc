<template>
    <span
        v-if="user && status() !== ''"
        :class="{
            'kiwi-typingstatusindicator--paused': status() === 'paused',
        }"
        class="kiwi-typingstatusindicator kiwi-typing"
    />
</template>

<script>
'kiwi public';

export default {
    props: {
        user: Object,
        buffer: Object,
    },
    methods: {
        status() {
            if (!this.user || !this.buffer) {
                return '';
            }

            return this.user.typingStatus(this.buffer.name).status;
        },
    },
};
</script>
