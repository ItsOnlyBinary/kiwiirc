import Logger from '@/libs/Logger';

const log = Logger.namespace('storage/Local');

let supportedStorageRef = null;
let supportedCached = null;

export function get(name) {
    if (!isSupported()) {
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        try {
            resolve(window.localStorage.getItem(name));
        } catch (err) {
            log.error(`Failed to read key "${name}" from localStorage:`, err);
            resolve(null);
        }
    });
}

export function set(name, val) {
    if (val === null || typeof val === 'undefined') {
        return remove(name);
    }
    if (!isSupported()) {
        return Promise.resolve(false);
    }
    return new Promise((resolve) => {
        try {
            window.localStorage.setItem(name, val);
            resolve(true);
        } catch (err) {
            log.error(`Failed to write key "${name}" to localStorage:`, err);
            resolve(false);
        }
    });
}

export function remove(name) {
    if (!isSupported()) {
        return Promise.resolve(false);
    }
    return new Promise((resolve) => {
        try {
            window.localStorage.removeItem(name);
            resolve(true);
        } catch (err) {
            log.error(`Failed to remove key "${name}" from localStorage:`, err);
            resolve(false);
        }
    });
}

export function listKeys(prefix = '') {
    if (!isSupported()) {
        return Promise.resolve([]);
    }
    return new Promise((resolve) => {
        try {
            const keys = [];
            const len = window.localStorage.length;
            for (let i = 0; i < len; i++) {
                const key = window.localStorage.key(i);
                if (typeof key === 'string' && (!prefix || key.indexOf(prefix) === 0)) {
                    keys.push(key);
                }
            }
            resolve(keys);
        } catch (err) {
            log.error(`Failed to list keys with prefix "${prefix}" from localStorage:`, err);
            resolve([]);
        }
    });
}

function isSupported() {
    let currentStorage = null;
    try {
        currentStorage = typeof window !== 'undefined' ? window.localStorage : null;
    } catch (err) {
        log.error('localStorage access failed:', err);
        return false;
    }

    if (!currentStorage) {
        return false;
    }

    if (supportedCached === true && supportedStorageRef === currentStorage) {
        return true;
    }

    const available = storageAvailable('localStorage');
    if (available) {
        supportedStorageRef = currentStorage;
        supportedCached = true;
    }
    return available;
}

// https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API/Using_the_Web_Storage_API#Testing_for_availability
function storageAvailable(type) {
    let storage;
    try {
        let x = '__storage_test__';
        storage = window[type];
        if (!storage) {
            return false;
        }
        storage.setItem(x, x);
        storage.removeItem(x);
        return true;
    } catch (e) {
        return (
            typeof DOMException !== 'undefined' &&
            e instanceof DOMException &&
            (
                // everything except Firefox
                e.code === 22 ||
                // Firefox
                e.code === 1014 ||
                // test name field too, because code might not be present
                // everything except Firefox
                e.name === 'QuotaExceededError' ||
                // Firefox
                e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
            ) &&
            // acknowledge QuotaExceededError only if there's something already stored
            !!storage &&
            storage.length !== 0
        );
    }
}
