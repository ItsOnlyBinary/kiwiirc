export default class WindowTitle {
    constructor(state) {
        this.state = state;
        this.title = state.settings.windowTitle || '';
        this.alert = false;
        this.alertTmr = null;
        this.destroyed = false;

        // Update the window title if we have one
        if (state.settings.windowTitle) {
            this.updateTitle();
        }

        this.unwatchTitle = state.$watch('settings.windowTitle', (newVal) => {
            this.updateTitle(newVal);
        });

        this.unwatchFocus = state.$watch('ui.app_has_focus', (newVal) => {
            if (newVal && this.alertTmr) {
                this.stopAlert();
            }
        });

        this.onNotificationTitle = (enable) => {
            if (enable) {
                this.startAlert();
            } else {
                this.stopAlert();
            }
        };
        state.$on('notification.title', this.onNotificationTitle);
    }

    startAlert() {
        if (this.destroyed || this.alertTmr) {
            return;
        }

        this.alertTmr = setInterval(() => {
            this.updateTitle();
        }, 1000);
    }

    stopAlert() {
        if (this.alertTmr) {
            clearInterval(this.alertTmr);
            this.alertTmr = null;
        }

        if (!this.destroyed) {
            this.updateTitle();
        }
    }

    updateTitle(newTitle) {
        if (typeof newTitle === 'string') {
            this.title = newTitle;
        }

        if (this.alertTmr && !this.alert) {
            window.document.title = '* ' + this.title;
            this.alert = true;
        } else {
            window.document.title = this.title;
            this.alert = false;
        }
    }

    destroy() {
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;

        if (this.alertTmr) {
            clearInterval(this.alertTmr);
            this.alertTmr = null;
        }

        if (this.alert) {
            window.document.title = this.title;
            this.alert = false;
        }

        if (typeof this.unwatchTitle === 'function') {
            this.unwatchTitle();
            this.unwatchTitle = null;
        }

        if (typeof this.unwatchFocus === 'function') {
            this.unwatchFocus();
            this.unwatchFocus = null;
        }

        if (this.state && this.onNotificationTitle) {
            this.state.$off('notification.title', this.onNotificationTitle);
            this.onNotificationTitle = null;
        }
    }
}
