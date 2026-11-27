'kiwi public';

/** @module */

const COLLAPSE_TYPES = ['netsplit', 'netjoin'];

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
 * Normalise a batch type. The `netsplit.md` errata renamed `NETSPLIT`/`NETJOIN` to lower case
 * so accept both.
 * @param {object|string} batchOrType
 * @returns {string}
 */
export function normaliseBatchType(batchOrType) {
    const rawType = (batchOrType && typeof batchOrType === 'object') ?
        batchOrType.type :
        batchOrType;
    return String(rawType || '').toLowerCase();
}

/**
 * Check if a parsed event belongs to a `netsplit` or `netjoin` batch.
 * @param {object} event
 * @param {string} [type] Optional specific type to check for
 * @returns {boolean}
 */
export function isCollapsedBatchEvent(event, type) {
    if (!event || !event.batch) {
        return false;
    }
    const batchType = normaliseBatchType(event.batch);
    if (type) {
        return batchType === type;
    }
    return COLLAPSE_TYPES.indexOf(batchType) > -1;
}

/**
 * IRCv3 `netsplit` / `netjoin` batch collapsing middleware.
 *
 * irc-framework emits 'batch start', then each batched QUIT/JOIN with `.batch` metadata, then
 * 'batch end'. This middleware records which nicks were affected in which buffers (before the
 * user is removed from state by the client handler) and, on 'batch end', emits a single
 * 'netsplit' event: { type, servers, buffers: [{ name, nicks }], time, batch }.
 * @param {object} state
 * @param {object} network
 */
export function netsplitMiddleware(state, network) {
    return function middleware(client, rawEvents, parsedEvents) {
        const openBatches = new Map();

        function getSelfNick() {
            return (
                (client && client.user && client.user.nick) ||
                (network && network.nick) ||
                ''
            );
        }

        function recordNick(entry, bufferName, nick) {
            if (!bufferName || !nick) {
                return;
            }
            const key = bufferName.toLowerCase();
            let bufferEntry = entry.buffers.get(key);
            if (!bufferEntry) {
                bufferEntry = { name: bufferName, nicks: [] };
                entry.buffers.set(key, bufferEntry);
            }
            const nickLower = nick.toLowerCase();
            if (!bufferEntry.nicks.some((n) => n.toLowerCase() === nickLower)) {
                bufferEntry.nicks.push(nick);
            }
        }

        if (typeof client.on === 'function') {
            client.on('socket close', () => {
                openBatches.clear();
            });
        }

        parsedEvents.use((command, event, clientInstance, next) => {
            if (command === 'batch start' && event && event.id) {
                const batchType = normaliseBatchType(event.type);
                if (COLLAPSE_TYPES.indexOf(batchType) > -1) {
                    openBatches.set(event.id, {
                        id: event.id,
                        type: batchType,
                        servers: Array.isArray(event.params) ? event.params.slice(0, 2) : [],
                        buffers: new Map(),
                        time: undefined,
                    });
                }
                next();
                return;
            }

            if (command === 'batch end' && event && event.id && openBatches.has(event.id)) {
                const entry = openBatches.get(event.id);
                openBatches.delete(event.id);
                next();

                const buffers = [];
                entry.buffers.forEach((bufferEntry) => {
                    if (bufferEntry.nicks.length > 0) {
                        buffers.push({ name: bufferEntry.name, nicks: bufferEntry.nicks.slice() });
                    }
                });
                if (buffers.length === 0) {
                    return;
                }

                emitParsedEvent(clientInstance || client, 'netsplit', {
                    type: entry.type,
                    servers: entry.servers.slice(),
                    buffers,
                    time: entry.time,
                    batch: {
                        id: entry.id,
                        type: entry.type,
                        params: entry.servers.slice(),
                    },
                });
                return;
            }

            if (
                (command === 'quit' || command === 'join') &&
                event &&
                event.batch &&
                event.batch.id &&
                openBatches.has(event.batch.id)
            ) {
                const entry = openBatches.get(event.batch.id);
                const selfNick = getSelfNick().toLowerCase();
                const isSelf = Boolean(event.nick && event.nick.toLowerCase() === selfNick);

                if (!entry.time && event.time) {
                    entry.time = event.time;
                }

                if (!isSelf && command === 'quit' && entry.type === 'netsplit') {
                    // Record affected buffers BEFORE the user is removed from state
                    const affected = (state && network) ?
                        state.getBuffersWithUser(network.id, event.nick) :
                        [];
                    (affected || []).forEach((buffer) => {
                        if (buffer) {
                            recordNick(entry, buffer.name, event.nick);
                        }
                    });
                } else if (!isSelf && command === 'join' && entry.type === 'netjoin') {
                    recordNick(entry, event.channel, event.nick);
                }
            }

            next();
        });
    };
}

export default netsplitMiddleware;
