'kiwi public';

import { getCurrentScope, onScopeDispose } from 'vue';

export function useTimer() {
    const timers = new Map();

    const clearTimer = (timerId) => {
        if (!timers.has(timerId)) {
            return false;
        }
        const type = timers.get(timerId);
        timers.delete(timerId);
        if (type === 'interval') {
            globalThis.clearInterval(timerId);
        } else {
            globalThis.clearTimeout(timerId);
        }
        return true;
    };

    if (getCurrentScope()) {
        onScopeDispose(() => {
            timers.forEach((type, id) => {
                if (type === 'interval') {
                    globalThis.clearInterval(id);
                } else {
                    globalThis.clearTimeout(id);
                }
            });
            timers.clear();
        });
    }

    const setTimeout = (fn, delay, ...args) => {
        let id;
        const wrapped = (...cbArgs) => {
            timers.delete(id);
            fn(...cbArgs);
        };
        id = globalThis.setTimeout(wrapped, delay, ...args);
        timers.set(id, 'timeout');
        return id;
    };

    const setInterval = (fn, delay, ...args) => {
        const id = globalThis.setInterval(fn, delay, ...args);
        timers.set(id, 'interval');
        return id;
    };

    const clearTimeout = (timerId) => clearTimer(timerId);
    const clearInterval = (timerId) => clearTimer(timerId);

    return {
        setTimeout,
        setInterval,
        clearTimeout,
        clearInterval,
    };
}

export default useTimer;
