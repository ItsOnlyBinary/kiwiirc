'kiwi public';

import { getCurrentScope, onScopeDispose } from 'vue';

export function useListener() {
    const cleanups = new Set();

    const disposeAll = () => {
        const fns = Array.from(cleanups);
        cleanups.clear();
        fns.forEach((off) => off());
    };

    if (getCurrentScope()) {
        onScopeDispose(disposeAll);
    }

    const listen = (source, event, fn, options) => {
        let active = true;

        const off = () => {
            if (!active) {
                return;
            }
            active = false;
            cleanups.delete(off);
            if (source.removeEventListener) {
                if (options !== undefined) {
                    source.removeEventListener(event, fn, options);
                } else {
                    source.removeEventListener(event, fn);
                }
            } else {
                (source.$off || source.off).call(source, event, fn);
            }
        };

        cleanups.add(off);

        if (source.addEventListener) {
            if (options !== undefined) {
                source.addEventListener(event, fn, options);
            } else {
                source.addEventListener(event, fn);
            }
        } else {
            (source.$on || source.on).call(source, event, fn);
        }

        return off;
    };

    const listenOnce = (source, event, _fn, options) => {
        let fn = _fn;
        let active = true;

        const off = () => {
            if (!active) {
                return;
            }
            active = false;
            cleanups.delete(off);
            if (source.removeEventListener) {
                if (options !== undefined) {
                    source.removeEventListener(event, fn, options);
                } else {
                    source.removeEventListener(event, fn);
                }
            } else {
                (source.$off || source.off).call(source, event, fn);
            }
        };

        cleanups.add(off);

        if (source.addEventListener) {
            fn = function onceFn(...args) {
                if (!active) {
                    return;
                }
                off();
                _fn.apply(this, args);
            };
            if (options !== undefined) {
                source.addEventListener(event, fn, options);
            } else {
                source.addEventListener(event, fn);
            }
        } else {
            fn = function onceFn(...args) {
                if (!active) {
                    return;
                }
                active = false;
                cleanups.delete(off);
                _fn.apply(this, args);
            };
            (source.$once || source.once).call(source, event, fn);
        }

        return off;
    };

    return {
        listen,
        listenOnce,
    };
}

export default useListener;
