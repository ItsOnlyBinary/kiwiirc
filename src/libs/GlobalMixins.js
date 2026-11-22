// Add a handy this.listen() fn to Vue instances. Saves on the need to add an event listener
// and then manually remove them all the time.
export const listenerMixin = {
    beforeUnmount() {
        const events = this.listeningEvents || [];
        this.listeningEvents = [];
        events.forEach((fn) => fn());
    },
    methods: {
        listen(source, event, fn) {
            this.listeningEvents = this.listeningEvents || [];
            let active = true;
            const off = () => {
                if (!active) {
                    return;
                }
                active = false;
                const idx = this.listeningEvents.indexOf(off);
                if (idx !== -1) {
                    this.listeningEvents.splice(idx, 1);
                }
                (source.removeEventListener || source.$off || source.off).call(source, event, fn);
            };
            this.listeningEvents.push(off);
            (source.addEventListener || source.$on || source.on).call(source, event, fn);
            return off;
        },
        listenOnce(source, event, _fn) {
            const self = this;
            let fn = _fn;
            this.listeningEvents = this.listeningEvents || [];
            let active = true;
            const off = () => {
                if (!active) {
                    return;
                }
                active = false;
                const idx = self.listeningEvents.indexOf(off);
                if (idx !== -1) {
                    self.listeningEvents.splice(idx, 1);
                }
                (source.removeEventListener || source.$off || source.off).call(source, event, fn);
            };
            this.listeningEvents.push(off);

            if (source.addEventListener) {
                // Create our own once handler as the DOM doesn't support this itself
                fn = function onceFn(...args) {
                    off();
                    _fn.apply(this, args);
                };

                source.addEventListener(event, fn);
            } else {
                fn = function onceFn(...args) {
                    active = false;
                    const idx = self.listeningEvents.indexOf(off);
                    if (idx !== -1) {
                        self.listeningEvents.splice(idx, 1);
                    }
                    _fn.apply(this, args);
                };

                (source.$once || source.once).call(source, event, fn);
            }

            return off;
        },
    },
};

// Timer functions that are auto cleaned up when a component is unmounted
export const timerMixin = {
    beforeUnmount() {
        const timers = this.timerEvents || [];
        this.timerEvents = [];
        timers.forEach(({ id, type }) => {
            if (type === 'interval') {
                clearInterval(id);
            } else {
                clearTimeout(id);
            }
        });
    },
    methods: {
        setInterval(...args) {
            this.timerEvents = this.timerEvents || [];
            const id = setInterval(...args);
            this.timerEvents.push({ id, type: 'interval' });
            return id;
        },
        setTimeout(...args) {
            this.timerEvents = this.timerEvents || [];
            const id = setTimeout(...args);
            this.timerEvents.push({ id, type: 'timeout' });
            return id;
        },
        clearInterval(timerId) {
            return this.clearTimeout(timerId);
        },
        clearTimeout(timerId) {
            this.timerEvents = this.timerEvents || [];
            for (let idx = this.timerEvents.length - 1; idx >= 0; idx--) {
                if (this.timerEvents[idx].id === timerId) {
                    const { type } = this.timerEvents[idx];
                    this.timerEvents.splice(idx, 1);
                    if (type === 'interval') {
                        clearInterval(timerId);
                    } else {
                        clearTimeout(timerId);
                    }
                    return true;
                }
            }
            return false;
        },
    },
};
