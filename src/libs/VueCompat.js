import * as Vue from 'vue';

const { defineComponent, markRaw, reactive } = Vue;

/**
 * Create a Vue 2 compatibility facade backed by Vue 3 APIs and an optionally bound Vue 3 app.
 * Registrations (component, directive, mixin, use) made before _bindApp(app) are queued
 * and flushed once the Vue 3 app instance is created and bound.
 */
export function createVueCompatFacade() {
    let boundApp = null;
    const pending = [];

    function findPending(method, name) {
        for (let i = pending.length - 1; i >= 0; i--) {
            if (pending[i][0] === method && pending[i][1][0] === name) {
                return pending[i][1][1];
            }
        }
        return undefined;
    }

    const facade = {
        ...Vue,

        extend(opts) {
            return markRaw(defineComponent(opts));
        },

        set(target, key, val) {
            if (target != null) {
                target[key] = val;
                return target[key];
            }
            return val;
        },

        delete(target, key) {
            if (target == null) {
                return;
            }
            if (Array.isArray(target)) {
                const idx = Number(key);
                if (Number.isInteger(idx) && idx >= 0 && String(idx) === String(key)) {
                    target.splice(idx, 1);
                    return;
                }
            }
            delete target[key];
        },

        observable: reactive,

        component(...args) {
            if (boundApp) {
                return boundApp.component(...args);
            }
            if (args.length > 1) {
                pending.push(['component', args]);
                return facade;
            }
            return findPending('component', args[0]);
        },

        directive(...args) {
            if (boundApp) {
                return boundApp.directive(...args);
            }
            if (args.length > 1) {
                pending.push(['directive', args]);
                return facade;
            }
            return findPending('directive', args[0]);
        },

        mixin(...args) {
            if (boundApp) {
                return boundApp.mixin(...args);
            }
            pending.push(['mixin', args]);
            return facade;
        },

        use(...args) {
            if (boundApp) {
                return boundApp.use(...args);
            }
            pending.push(['use', args]);
            return facade;
        },

        _bindApp(app) {
            boundApp = app;
            if (app) {
                pending.splice(0).forEach(([method, args]) => app[method](...args));
            }
        },
    };

    return facade;
}
