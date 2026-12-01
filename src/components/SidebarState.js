'kiwi public';

import { reactive, markRaw, nextTick } from 'vue';
import getState from '@/libs/state';
import {
    BREAKPOINTS,
    isEmbeddedMode,
    isSidebarAllowed
} from '@/composables/useLayout';

export default class SidebarState {
    constructor() {
        this.sidebarOpen = false;
        // sidebarSection may contain: '', 'user', 'settings', 'nicklist', 'about', 'component'
        this.sidebarSection = '';
        this.sidebarUser = null;
        this.activeComponent = null;
        this.activeComponentProps = null;

        const self = reactive(this);

        const onSidebarComponent = (component, props) => {
            self.resetSidebarState();
            if (!isSidebarAllowed(getState())) {
                return;
            }
            self.sidebarOpen = !!component;
            self.activeComponent = component ? markRaw(component) : null;
            self.activeComponentProps = props || {};
            self.sidebarSection = component ? 'component' : '';
        };

        Object.defineProperty(this, '_onSidebarComponent', {
            value: onSidebarComponent,
            enumerable: false,
            configurable: true,
        });
        Object.defineProperty(this, '_destroyed', {
            value: false,
            writable: true,
            enumerable: false,
            configurable: true,
        });

        getState().$on('sidebar.component', this._onSidebarComponent);

        // Allow forcing the sidebar open at startup (never in embedded mode)
        nextTick(() => {
            if (self._destroyed) {
                return;
            }
            // nextTick is needed because app_width is 0 on setup()
            const state = getState();
            const sidebarDefault = state.setting('sidebarDefault');
            if (
                sidebarDefault &&
                !isEmbeddedMode(state) &&
                isSidebarAllowed(state) &&
                state.ui.app_width >= BREAKPOINTS.md
            ) {
                self.sidebarOpen = true;
                self.sidebarSection = sidebarDefault;
            }
        });

        return self;
    }

    get isDrawn() {
        return Boolean(
            this.sidebarOpen &&
            this.section() &&
            getState().ui.app_width < BREAKPOINTS.md
        );
    }

    get isOpen() {
        return Boolean(
            this.sidebarOpen &&
            this.section() &&
            getState().ui.app_width >= BREAKPOINTS.md
        );
    }

    destroy() {
        this._destroyed = true;
        getState().$off('sidebar.component', this._onSidebarComponent);
    }

    section() {
        const state = getState();
        if (!this.sidebarOpen || !isSidebarAllowed(state)) {
            return '';
        }

        const section = this.sidebarSection;
        if (section === 'component') {
            return section;
        }

        const buffer = state.getActiveBuffer();
        if (!buffer) {
            return '';
        }

        if (buffer.isQuery()) {
            // This is a query with only one possible sidebar; don't change the current state
            // instead attempt to show the user, allowing channels to keep showing their nicklist
            const user = state.getUser(buffer.getNetwork().id, buffer.name);
            if (user) {
                this.sidebarUser = user;
                return 'user';
            }
            return '';
        }

        // The following code is for channels only
        if (!buffer.isChannel()) {
            return '';
        }

        if (section === 'user' && this.sidebarUser) {
            if (buffer.hasNick(this.sidebarUser.nick)) {
                return 'user';
            }
            // This was going to show a user that is not even present in the current channel;
            // permanently switch back to nicklist so it does not jump back to user
            // when they switch to a channel with that user
            this.sidebarSection = 'nicklist';
            return this.sidebarSection;
        } else if (section === 'nicklist') {
            return 'nicklist';
        } else if (section === 'settings') {
            return 'settings';
        } else if (section === 'about') {
            return 'about';
        }

        return '';
    }

    resetSidebarState() {
        this.sidebarOpen = false;
        this.sidebarSection = '';
        this.sidebarUser = null;
        this.activeComponent = null;
        this.activeComponentProps = null;
    }

    close() {
        this.resetSidebarState();
    }

    showUser(user) {
        this.resetSidebarState();
        if (!isSidebarAllowed(getState())) {
            return;
        }
        this.sidebarOpen = true;
        this.sidebarUser = user;
        this.sidebarSection = 'user';
    }

    showNicklist() {
        this.resetSidebarState();
        if (!isSidebarAllowed(getState())) {
            return;
        }
        this.sidebarOpen = true;
        this.sidebarSection = 'nicklist';
    }

    showBufferSettings() {
        this.resetSidebarState();
        if (!isSidebarAllowed(getState())) {
            return;
        }
        this.sidebarOpen = true;
        this.sidebarSection = 'settings';
    }

    showAbout() {
        this.resetSidebarState();
        if (!isSidebarAllowed(getState())) {
            return;
        }
        this.sidebarOpen = true;
        this.sidebarSection = 'about';
    }

    toggleUser(user) {
        this.section() === 'user' ?
            this.close() :
            this.showUser(user);
    }

    toggleNicklist() {
        this.section() === 'nicklist' ?
            this.close() :
            this.showNicklist();
    }

    toggleBufferSettings() {
        this.section() === 'settings' ?
            this.close() :
            this.showBufferSettings();
    }

    toggleAbout() {
        this.section() === 'about' ?
            this.close() :
            this.showAbout();
    }
}
