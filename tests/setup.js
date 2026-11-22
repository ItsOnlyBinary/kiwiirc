import { config } from '@vue/test-utils';
import KiwiIcon from '@/components/utils/KiwiIcon.vue';

if (typeof globalThis.global === 'undefined') {
    globalThis.global = globalThis;
}

config.global.components = {
    ...config.global.components,
    KiwiIcon,
    'kiwi-icon': KiwiIcon,
};

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
    window.matchMedia = (query) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
            return false;
        },
    });
}
