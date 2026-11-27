'kiwi public';

import { computed, ref } from 'vue';
import getState from '@/libs/state';
import ThemeManager from '@/libs/ThemeManager';
import { useListener } from './useListener';

export function useTheme() {
    const state = getState();
    const themeManager = ThemeManager.instance(state);
    const themeVersion = ref(0);

    const { listen } = useListener();
    listen(state, 'theme.change', () => {
        themeVersion.value += 1;
    });

    const currentThemeName = computed(() => {
        const version = themeVersion.value;
        if (version < 0) {
            return '';
        }
        return themeManager.activeTheme?.name || themeManager.currentTheme?.()?.name || '';
    });

    const setTheme = (theme) => themeManager.setTheme(theme);
    const reloadTheme = () => themeManager.reload();
    const themeVar = (varName) => themeManager.themeVar(varName);

    return {
        themeManager,
        currentThemeName,
        setTheme,
        reloadTheme,
        themeVar,
    };
}

export default useTheme;
