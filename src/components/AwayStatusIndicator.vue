<template>
    <span
        v-if="shouldShowStatus()"
        :class="{
            'kiwi-awaystatusindicator--offline': !user || user.isOffline(),
            'kiwi-awaystatusindicator--away': user && user.isAway(),
            'kiwi-awaystatusindicator--self': isUserSelf(),
        }"
        class="kiwi-awaystatusindicator"
        @click="toggleSelfAway"
    />
</template>

<script>
'kiwi public';

import getState from '@/libs/state';

export default {
    props: {
        network: Object,
        user: Object,
        toggle: {
            type: Boolean,
            default: true,
        },
    },
    methods: {
        toggleSelfAway() {
            if (this.isUserSelf()) {
                let val = this.user.isAway();
                this.network.ircClient.raw('AWAY', val ? '' : 'Currently away');
            }
        },
        isUserSelf() {
            if (this.toggle === false) {
                return false;
            }
            let user = getState().getUser(this.network.id, this.network.nick);
            return this.user === user;
        },
        shouldShowStatus() {
            if (!getState().setting('showAwayStatusIndicators')) {
                return false;
            }

            if (this.network.state !== 'connected') {
                return false;
            }

            let awayNotifyEnabled = this.network.ircClient.network.cap.isEnabled('away-notify');
            return getState().setting('buffers.who_loop') || awayNotifyEnabled;
        },
    },
};
</script>

<style lang="scss">

.kiwi-awaystatusindicator {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin: 0 4px 0 0;
    transition: background-color 0.5s;
}

.kiwi-awaystatusindicator--self {
    cursor: pointer;
}

</style>
