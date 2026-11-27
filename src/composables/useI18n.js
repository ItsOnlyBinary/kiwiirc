'kiwi public';

import { readonly, ref } from 'vue';
import i18next from 'i18next';

const i18nLoadedAt = ref(Date.now());
const boundStores = new WeakSet();
let i18nBound = false;

function markI18nUpdated() {
    const now = Date.now();
    i18nLoadedAt.value = now > i18nLoadedAt.value ? now : i18nLoadedAt.value + 1;
}

function ensureI18nBound() {
    if (!i18nBound && typeof i18next.on === 'function') {
        i18nBound = true;
        i18next.on('loaded', markI18nUpdated);
        i18next.on('added', markI18nUpdated);
        i18next.on('languageChanged', markI18nUpdated);
    }

    if (i18next.store && typeof i18next.store.on === 'function' && !boundStores.has(i18next.store)) {
        boundStores.add(i18next.store);
        i18next.store.on('added', markI18nUpdated);
        i18next.store.on('removed', markI18nUpdated);
    }
}

export function useI18n() {
    ensureI18nBound();

    const t = (key, opts) => {
        ensureI18nBound();
        const loadedAt = i18nLoadedAt.value;
        if (loadedAt < 0) {
            return '';
        }
        return i18next.t(key, opts);
    };

    return {
        t,
        i18next,
        i18nLoadedAt: readonly(i18nLoadedAt),
    };
}

export default useI18n;
