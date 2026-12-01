<template>
    <div :class="{ connecting: shouldShowLoading }" class="kiwi-notconnected kiwi-warning-block">
        <template v-if="!shouldShowLoading">
            <div class="kiwi-notconnected-caption">
                <span>{{ $t('not_connected') }}</span>
                <KiwiIcon v-if="!shouldShowLoading" name="regular:face-frown" />
            </div>
            <div class="kiwi-notconnected-buttons">
                <template v-if="isChannel()">
                    <span
                        :disabled="!readyToStart"
                        class="kiwi-notconnected-button"
                        @click="reconnect"
                    >
                        <KiwiIcon name="regular:circle-right" />
                        {{ $t('reconnect_channel', { channel: buffer.name }) }}
                    </span>
                </template>
                <template v-else-if="isServer()">
                    <span
                        :disabled="!readyToStart"
                        class="kiwi-notconnected-button"
                        @click="reconnect"
                    >
                        <KiwiIcon name="regular:circle-right" />
                        {{ $t('reconnect_network', { network: buffer.getNetwork().name }) }}
                    </span>
                </template>
                <template v-else-if="isQuery()">
                    <span
                        :disabled="!readyToStart"
                        class="kiwi-notconnected-button"
                        @click="reconnect"
                    >
                        <KiwiIcon name="regular:circle-right" />
                        {{ $t('reconnect_query', { user: buffer.name }) }}
                    </span>
                </template>

                <a
                    v-if="!restrictedServer"
                    class="kiwi-notconnected-button kiwi-notconnected-button-settings"
                    @click="showNetworkSettings"
                >
                    <KiwiIcon name="gears" />
                </a>
            </div>
        </template>
        <div v-else class="kiwi-notconnected-caption">
            {{ $t('connecting') }}
            <KiwiIcon
                name="arrows-rotate"
                :spin="true"
                class="kiwi-notconnected-bigicon"
            />
        </div>

        <captcha
            class="kiwi-notconnected-captcha"
            :network="network"
        />
    </div>
</template>

<script>

'kiwi public';

import Captcha from '@/components/Captcha';

export default {
    components: {
        Captcha,
    },
    props: ['buffer', 'network'],
    data() {
        return {
            forceLoader: false,
        };
    },
    computed: {
        netStatus() {
            return this.buffer.getNetwork().state;
        },
        shouldShowLoading() {
            this.maybeForceLoader();

            if (this.network.state !== 'disconnected' || this.forceLoader) {
                return true;
            }

            return false;
        },
        restrictedServer() {
            return this.$state.setting('restricted');
        },
        readyToStart() {
            return true;
        },
    },
    methods: {
        maybeForceLoader() {
            // The connection can fail almost imediately making it look like
            // the connection attempt didn't try anything. Make the connection
            // loder stay visible for at elast X seconds to indicate it's actually
            // tried something.
            let minimumLoaderViewtime = 2000;
            let networkState = this.network.state;

            if (networkState !== 'disconnected' && !this.forceLoader) {
                this.forceLoader = true;
                setTimeout(() => {
                    this.forceLoader = false;
                }, minimumLoaderViewtime);
            }
        },
        isChannel() {
            return this.buffer.isChannel();
        },
        isServer() {
            return this.buffer.isServer();
        },
        isQuery() {
            return this.buffer.isQuery();
        },
        reconnect() {
            if (!this.readyToStart) {
                return;
            }
            if (this.buffer.isChannel()) {
                this.buffer.enabled = true;
            }
            this.buffer.getNetwork().ircClient.connect();
        },
        showNetworkSettings() {
            let network = this.buffer.getNetwork();
            network.showServerBuffer('settings');
        },
    },
};
</script>

<style lang="scss">
.kiwi-notconnected {
    box-sizing: border-box;
    padding: 5px 20px;
    transition: background-color 0.3s;
    display: flex;
    align-items: center;
    justify-content: center;
}

.kiwi-notconnected.connecting {
    text-align: center;
}

.kiwi-notconnected-caption {
    display: inline-block;
    width: auto;
    cursor: default;
    line-height: 50px;
    font-size: 1.2em;
    font-weight: 900;
}

.kiwi-notconnected-caption .kiwi-icon {
    font-weight: normal;
    font-size: 1.5em;
    position: relative;
    right: -3px;
    top: 3px;
}

.kiwi-notconnected-captcha {
    display: inline-block;
    margin-left: 3em;
}

.kiwi-notconnected-buttons {
    float: right;
    width: auto;
    text-align: center;
}

.kiwi-notconnected-button {
    width: auto;
    display: inline-block;
    padding: 5px 10px;
    border-radius: 7px;
    cursor: pointer;
    border: 2px solid;
    margin: 6px 0 0 10px;
    height: 37px;
    overflow: hidden;
    box-sizing: border-box;
    transition: opacity 0.3s, color 0.3s, background-color 0.3s;
}

.kiwi-notconnected-button:hover[disabled] {
    cursor: not-allowed;
    opacity: 0.65;
}

.kiwi-notconnected-button:hover {
    opacity: 1;
    transition: opacity 0.2s, color 0.2s, background-color 0.2s, border-color 0.2s;
}

.kiwi-notconnected-button .kiwi-icon {
    float: left;
    font-size: 1.6em;
    line-height: 24px;
    margin-right: 5px;
}

.kiwi-notconnected-button-settings {
    opacity: 0.8;
    border: none;
}

.kiwi-notconnected-button-settings .kiwi-icon {
    margin-right: 0;
}

@media screen and (max-width: 1024px) {
    .kiwi-notconnected-caption {
        font-size: 1em;
        width: 100%;
        text-align: center;
    }

    .kiwi-notconnected-buttons {
        width: 100%;
    }

    .kiwi-notconnected-button {
        margin: 0;
        font-size: 1em;
        padding: 0 10px;
        line-height: 33px;
        width: auto;
        box-sizing: border-box;
    }

    .kiwi-notconnected-button .kiwi-icon {
        line-height: 36px;
    }
}

@media screen and (max-width: 769px) {
    .kiwi-notconnected {
        font-size: 0.8em;
        padding: 0 10px;
    }

    .kiwi-notconnected-caption {
        width: 100%;
        text-align: center;
        font-size: 1.3em;
    }

    .kiwi-notconnected-buttons {
        width: 100%;
    }

    .kiwi-notconnected-button {
        font-size: 1.2em;
        display: inline-block;
    }
}

</style>
