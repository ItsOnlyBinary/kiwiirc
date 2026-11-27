'kiwi public';

/** @module */

const CAP_NAME = 'draft/read-marker';
const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

function emitParsedEvent(client, eventName, payload) {
    if (client && client.command_handler && typeof client.command_handler.emit === 'function') {
        client.command_handler.emit(eventName, payload);
        return;
    }
    if (client && client.parsed_middleware && typeof client.parsed_middleware.handle === 'function') {
        client.parsed_middleware.handle([eventName, payload, client], (err) => {
            if (!err && typeof client.emit === 'function') {
                client.emit(eventName, payload);
            }
        });
        return;
    }
    if (client && typeof client.emit === 'function') {
        client.emit(eventName, payload);
    }
}

/**
 * Normalise a Date, epoch milliseconds, or ISO-8601 string (optionally prefixed with
 * `timestamp=`) into an ISO-8601 server-time string. Returns '' if invalid or `*`.
 * @param {Date|number|string} dateOrIso
 * @returns {string}
 */
export function formatReadMarkerTimestamp(dateOrIso) {
    if (dateOrIso === null || typeof dateOrIso === 'undefined' || dateOrIso === '*') {
        return '';
    }

    if (typeof dateOrIso === 'string') {
        let raw = dateOrIso.trim();
        if (raw.indexOf('timestamp=') === 0) {
            raw = raw.slice(10);
        }
        if (!raw || raw === '*') {
            return '';
        }
        const parsed = Date.parse(raw);
        if (Number.isNaN(parsed) || parsed <= 0) {
            return '';
        }
        // Keep the exact server provided value when it is already in server-time format so
        // the timestamp matches the original message `time` tag precisely.
        if (ISO_TIMESTAMP_REGEX.test(raw)) {
            return raw;
        }
        return new Date(parsed).toISOString();
    }

    let ms = NaN;
    if (dateOrIso instanceof Date) {
        ms = dateOrIso.getTime();
    } else if (typeof dateOrIso === 'number') {
        ms = dateOrIso;
    }

    if (typeof ms !== 'number' || Number.isNaN(ms) || !Number.isFinite(ms) || ms <= 0) {
        return '';
    }

    const date = new Date(ms);
    if (Number.isNaN(date.getTime()) || date.getTime() <= 0) {
        return '';
    }
    return date.toISOString();
}

/**
 * Parse an incoming `MARKREAD <target> <timestamp>` message into an event payload.
 * Returns null if the message is malformed.
 * @param {object} message
 * @returns {object|null}
 */
export function parseMarkRead(message) {
    const params = (message && Array.isArray(message.params)) ? message.params : [];
    const target = params[0] || '';
    const rawTs = typeof params[1] === 'string' ? params[1].trim() : '';
    const tags = { ...((message && message.tags) || {}) };

    if (!target || !rawTs) {
        return null;
    }

    if (rawTs === '*') {
        return {
            target,
            timestamp: '*',
            time: null,
            tags,
        };
    }

    // Accept a bare ISO string in case a server omits the `timestamp=` prefix
    const isoStr = rawTs.indexOf('timestamp=') === 0 ? rawTs.slice(10) : rawTs;
    const parsedMs = Date.parse(isoStr);
    if (!isoStr || Number.isNaN(parsedMs)) {
        return null;
    }

    return {
        target,
        timestamp: isoStr,
        time: parsedMs,
        tags,
    };
}

/**
 * IRCv3 `draft/read-marker` middleware.
 */
export function readMarkerMiddleware() {
    return function middleware(client, rawEvents) {
        if (client && typeof client.requestCap === 'function') {
            client.requestCap(CAP_NAME);
        }

        const readMarker = {
            isSupported() {
                const network = client && client.network;
                if (!network) {
                    return false;
                }
                if (network.cap && typeof network.cap.isEnabled === 'function') {
                    return Boolean(network.cap.isEnabled(CAP_NAME));
                }
                return false;
            },

            get(target) {
                if (!target || !readMarker.isSupported()) {
                    return false;
                }
                client.raw('MARKREAD', target);
                return true;
            },

            set(target, dateOrIso) {
                // The client MUST NOT send a literal `*` as the timestamp
                if (!target || !dateOrIso || dateOrIso === '*' || !readMarker.isSupported()) {
                    return false;
                }
                const iso = formatReadMarkerTimestamp(dateOrIso);
                if (!iso) {
                    return false;
                }
                client.raw('MARKREAD', target, 'timestamp=' + iso);
                return true;
            },
        };

        client.readMarker = readMarker;

        if (client && client.command_handler && typeof client.command_handler.addHandler === 'function') {
            client.command_handler.addHandler('MARKREAD', (ircCommand, handler) => {
                const payload = parseMarkRead(ircCommand);
                if (payload) {
                    handler.emit('markread', payload);
                }
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            if (upper !== 'MARKREAD') {
                next();
                return;
            }

            const batchId = message && message.tags && message.tags.batch;
            const inOpenBatch = Boolean(
                batchId &&
                clientInstance &&
                clientInstance.command_handler &&
                typeof clientInstance.command_handler.hasCache === 'function' &&
                clientInstance.command_handler.hasCache('batch.' + batchId)
            );

            if (inOpenBatch) {
                // Let the command_handler queue it inside the open batch
                next();
                return;
            }

            const payload = parseMarkRead(message);
            if (payload) {
                emitParsedEvent(clientInstance || client, 'markread', payload);
            }
        });
    };
}

export default readMarkerMiddleware;
