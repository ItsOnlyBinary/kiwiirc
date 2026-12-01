'kiwi public';

import { reactive } from 'vue';

import Logger from '@/libs/Logger';

const log = Logger.namespace('ThemeManager');

const ABSOLUTE_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i;

let createdInstance = null;

function removeElement(el) {
    if (el && el.parentNode) {
        el.parentNode.removeChild(el);
    }
}

export default class ThemeManager {
    constructor(state, argTheme) {
        this.state = state;

        this.activeTheme = null;
        this.previousTheme = null;

        this.varsElement = null;
        this.currentElement = null;
        this.loadingElement = null;

        const self = reactive(this);

        const initialTheme = self.findTheme(argTheme)
            || self.findTheme(state?.setting?.('theme'))
            || self.availableThemes()[0];

        self.setTheme(initialTheme);

        return self;
    }

    static resolveUrl(rawUrl, assetBaseUrl = '') {
        if (!rawUrl || typeof rawUrl !== 'string') {
            return '';
        }

        const base = typeof assetBaseUrl === 'string' ? assetBaseUrl.trim() : '';
        if (!base || ABSOLUTE_URL_RE.test(rawUrl)) {
            return rawUrl;
        }

        const normalizedBase = base.replace(/\/+$/, '');
        const normalizedPath = rawUrl.replace(/^(?:\.\/)+/, '');
        return `${normalizedBase}/${normalizedPath}`;
    }

    static themeUrl(theme, assetBaseUrl = '') {
        const rawUrl = typeof theme === 'string' ? theme : theme?.url;
        if (!rawUrl || typeof rawUrl !== 'string') {
            return '';
        }

        const qIndex = rawUrl.indexOf('?');
        let url = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
        const qs = qIndex === -1 ? '' : rawUrl.slice(qIndex + 1);

        if (!/(?:^|\/)theme\.css$/i.test(url)) {
            url = url.replace(/\/+$/, '') + '/theme.css';
        }

        const fullUrl = url + (qs ? '?' + qs : '');
        return ThemeManager.resolveUrl(fullUrl, assetBaseUrl);
    }

    assetBaseUrl() {
        return this.state?.setting?.('layout.assetBaseUrl')
            || this.state?.getSetting?.('settings.layout.assetBaseUrl')
            || '';
    }

    availableThemes() {
        return this.state?.getSetting?.('settings.themes') || [];
    }

    findTheme(name) {
        if (!name || typeof name !== 'string') {
            return null;
        }
        const target = name.toLowerCase();
        return this.availableThemes().find(
            (t) => t && typeof t.name === 'string' && t.name.toLowerCase() === target,
        ) || null;
    }

    currentTheme() {
        const themes = this.availableThemes();
        const theme = this.activeTheme || themes[0];
        if (!theme || !theme.name) {
            return null;
        }
        return this.findTheme(theme.name) || theme;
    }

    setTheme(theme) {
        const nextTheme = Object.assign(
            Object.create(null),
            (typeof theme === 'string')
                ? this.findTheme(theme)
                : theme,
        );

        if (!nextTheme || !nextTheme.url) {
            // Tried to set an invalid theme, abort
            // reset the theme setting name to current if its not valid
            if (this.activeTheme && this.activeTheme.name !== this.state.setting('theme')) {
                this.state.setting('theme', this.activeTheme.name);
            }
            log.error('Invalid theme', nextTheme);
            return;
        }

        if (this.loadingElement) {
            // There is already a loading theme
            // remove it as we are about to load another
            this.loadingElement.onload = null;
            this.loadingElement.onerror = null;
            removeElement(this.loadingElement);
            this.loadingElement = null;
        }

        if (this.activeTheme && this.activeTheme.url === nextTheme.url) {
            // Theme did not change, abort
            return;
        }

        const nextNameLower = (nextTheme.name || '').toLowerCase();
        const themeElement = document.createElement('link');

        if (this.previousTheme) {
            // If previousTheme is not set then this is the initial theme
            // do not check its loading/error state so there is always an
            // active and previous theme set
            themeElement.onload = () => {
                // New theme loaded successfully
                this.previousTheme = this.activeTheme;
                this.activeTheme = nextTheme;

                if (this.currentElement) {
                    // Remove the old theme from the DOM
                    removeElement(this.currentElement);
                }

                // Move our loaded element into current position
                this.currentElement = this.loadingElement;
                this.loadingElement = null;

                if (nextTheme.name && nextTheme.name !== this.state.setting('theme')) {
                    // Reset the theme setting name to current if its not valid
                    this.state.setting('theme', nextTheme.name);
                }

                this.state.$emit('theme.change', nextTheme, this.previousTheme);
            };

            themeElement.onerror = () => {
                // New theme failed to load, remove its loading element
                removeElement(this.loadingElement);
                this.loadingElement = null;

                if (nextNameLower === 'custom') {
                    // For custom themes try appending /theme.css once when it produces a new URL
                    const fallbackUrl = ThemeManager.themeUrl(nextTheme);
                    if (fallbackUrl && fallbackUrl !== nextTheme.url) {
                        this.setCustomThemeUrl(fallbackUrl);
                        return;
                    }
                }

                this.state.$emit('theme.failed', nextTheme, this.activeTheme);
            };

            this.loadingElement = themeElement;
        } else {
            // This is our initial theme set by url param or config
            this.activeTheme = nextTheme;
            this.previousTheme = nextTheme;
            this.currentElement = themeElement;
        }

        const base = this.assetBaseUrl();
        themeElement.rel = 'stylesheet';
        themeElement.type = 'text/css';
        themeElement.href = (nextNameLower !== 'custom')
            ? ThemeManager.themeUrl(nextTheme, base)
            : ThemeManager.resolveUrl(nextTheme.url, base);
        document.head.appendChild(themeElement);
    }

    setCustomThemeUrl(url) {
        const theme = this.findTheme('custom');
        if (!theme) {
            return;
        }

        theme.url = url;
        this.setTheme(theme);
    }

    reload() {
        const theme = this.currentTheme();
        if (!theme || !theme.url) {
            return;
        }

        let url = theme.url;
        const prevMatch = url.match(/(?:^|[?&])cb=([0-9]+)/);
        const prevCb = prevMatch ? parseInt(prevMatch[1], 10) : 0;
        const nextCb = Math.max(Date.now(), prevCb + 1);

        if (prevMatch) {
            url = url.replace(/([?&]|^)cb=[0-9]+/, `$1cb=${nextCb}`);
        } else if (url.indexOf('?') > -1) {
            url += `&cb=${nextCb}`;
        } else {
            url += `?cb=${nextCb}`;
        }

        const listedTheme = this.findTheme(theme.name);
        if (listedTheme) {
            listedTheme.url = url;
            this.setTheme(listedTheme.name);
        } else {
            this.setTheme({ ...theme, url });
        }
    }

    themeVar(varName) {
        if (!this.varsElement || !this.varsElement.isConnected) {
            this.varsElement = document.querySelector('.kiwi-wrap');
        }

        if (!this.varsElement) {
            return '';
        }

        const styles = window.getComputedStyle(this.varsElement);
        const value = styles.getPropertyValue('--kiwi-' + varName);
        return (value || '').trim();
    }
}

ThemeManager.instance = (...args) => {
    if (!createdInstance) {
        createdInstance = new ThemeManager(...args);
    }

    return createdInstance;
};

ThemeManager.resetInstance = () => {
    createdInstance = null;
};
