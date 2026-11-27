'kiwi public';

/** @module */

import Irc from 'irc-framework';

const NUMBER_REGEX = /^[0-9.]+$/;

function extractServerTime(message) {
    if (!message) {
        return undefined;
    }
    if (typeof message.getServerTime === 'function') {
        return message.getServerTime();
    }
    const timeTag = message.tags && (message.tags.time || message.tags.TIME);
    if (!timeTag) {
        return undefined;
    }
    const parsed = Date.parse(timeTag);
    if (!Number.isNaN(parsed)) {
        return parsed;
    }
    if (NUMBER_REGEX.test(timeTag)) {
        return new Date(Number(timeTag) * 1000).getTime();
    }
    return undefined;
}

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
 * IRCv3 labeled-response middleware.
 */
export function labeledResponseMiddleware() {
    return function middleware(client, rawEvents, parsedEvents) {
        if (client && typeof client.requestCap === 'function') {
            client.requestCap('labeled-response');
        }

        let seq = 0;
        const pending = new Map();
        const batchLabels = new Map();

        function buildAckPayload(message) {
            const tags = { ...((message && message.tags) || {}) };
            return {
                label: tags.label || '',
                tags,
                time: extractServerTime(message),
            };
        }

        function resolvePending(label, result) {
            if (!label || !pending.has(label)) {
                return false;
            }
            const entry = pending.get(label);
            entry.resolve(result);
            return true;
        }

        function clearAllPending(reason = 'Connection closed') {
            batchLabels.clear();
            const entries = Array.from(pending.values());
            pending.clear();
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                if (entry.timer) {
                    clearTimeout(entry.timer);
                }
                const err = new Error(reason);
                err.code = 'ECONNCLOSED';
                err.label = entry.label;
                entry.reject(err);
            }
        }

        if (client && client.command_handler && typeof client.command_handler.addHandler === 'function') {
            client.command_handler.addHandler('ACK', (ircCommand, handler) => {
                const ackPayload = buildAckPayload(ircCommand);
                handler.emit('ack', ackPayload);
                if (ackPayload.label) {
                    resolvePending(ackPayload.label, {
                        label: ackPayload.label,
                        ack: true,
                        batch: null,
                        reply: ackPayload,
                        standardReply: null,
                    });
                }
            });
        }

        const labeled = {
            isSupported() {
                const cap = client && client.network && client.network.cap;
                if (!cap || typeof cap.isEnabled !== 'function') {
                    return false;
                }
                if (!cap.isEnabled('labeled-response')) {
                    return false;
                }
                const requiresBatchAndTags = cap.available &&
                    typeof cap.available.has === 'function' &&
                    (cap.available.has('batch') || cap.available.has('message-tags'));
                if (requiresBatchAndTags) {
                    return Boolean(cap.isEnabled('batch') && cap.isEnabled('message-tags'));
                }
                return true;
            },

            nextLabel(prefix = 'kiwi') {
                seq = (seq + 1) % 1000000000;
                const safePrefix = String(prefix || 'kiwi').replace(/[^A-Za-z0-9_-]/g, '') || 'kiwi';
                const candidate = `${safePrefix}-${seq}`;
                return candidate.length > 64 ? candidate.slice(0, 64) : candidate;
            },

            hasPending(label) {
                return pending.has(label);
            },

            getPendingCount() {
                return pending.size;
            },

            send(ircMessageOrCommand, options = {}) {
                const timeoutMs = (options && typeof options.timeoutMs === 'number')
                    ? options.timeoutMs
                    : 15000;
                const MessageCtor = (client && client.Message) || Irc.Message;
                let msg = null;

                if (ircMessageOrCommand instanceof MessageCtor) {
                    msg = ircMessageOrCommand;
                } else if (Array.isArray(ircMessageOrCommand)) {
                    msg = new MessageCtor(...ircMessageOrCommand);
                } else if (
                    ircMessageOrCommand &&
                    typeof ircMessageOrCommand === 'object' &&
                    ircMessageOrCommand.command
                ) {
                    msg = new MessageCtor(
                        ircMessageOrCommand.command,
                        ...(Array.isArray(ircMessageOrCommand.params) ? ircMessageOrCommand.params : [])
                    );
                    msg.tags = { ...(ircMessageOrCommand.tags || {}) };
                } else if (typeof ircMessageOrCommand === 'string') {
                    const parsed = Irc.ircLineParser(ircMessageOrCommand);
                    if (parsed instanceof MessageCtor) {
                        msg = parsed;
                    } else if (parsed && parsed.command) {
                        msg = new MessageCtor(parsed.command, ...(parsed.params || []));
                        msg.tags = { ...(parsed.tags || {}) };
                    } else {
                        msg = new MessageCtor(ircMessageOrCommand);
                    }
                } else {
                    return Promise.reject(new TypeError('Invalid IRC message for labeled.send'));
                }

                const existingTags = (msg.tags && typeof msg.tags === 'object') ? msg.tags : {};
                const label = existingTags.label || labeled.nextLabel();
                msg.tags = { ...existingTags, label };

                return new Promise((resolve, reject) => {
                    let timer = null;
                    if (timeoutMs > 0) {
                        timer = setTimeout(() => {
                            pending.delete(label);
                            const err = new Error(`Labeled response timed out for label "${label}"`);
                            err.code = 'ETIMEDOUT';
                            err.label = label;
                            reject(err);
                        }, timeoutMs);
                    }

                    pending.set(label, {
                        label,
                        timer,
                        resolve(result) {
                            if (timer) {
                                clearTimeout(timer);
                            }
                            pending.delete(label);
                            resolve(result);
                        },
                        reject(err) {
                            if (timer) {
                                clearTimeout(timer);
                            }
                            pending.delete(label);
                            reject(err);
                        },
                    });

                    client.raw(msg);
                });
            },
        };

        client.labeled = labeled;

        if (typeof client.on === 'function') {
            client.on('socket close', () => {
                clearAllPending('Socket closed before labeled response arrived');
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            const tags = (message && message.tags) || {};
            const label = tags.label || '';
            const batchTag = tags.batch || '';

            if (upper === 'ACK') {
                if (
                    batchTag &&
                    clientInstance &&
                    clientInstance.command_handler &&
                    typeof clientInstance.command_handler.hasCache === 'function' &&
                    clientInstance.command_handler.hasCache('batch.' + batchTag)
                ) {
                    next();
                    return;
                }

                const ackPayload = buildAckPayload(message);
                emitParsedEvent(clientInstance || client, 'ack', ackPayload);
                if (ackPayload.label) {
                    resolvePending(ackPayload.label, {
                        label: ackPayload.label,
                        ack: true,
                        batch: null,
                        reply: ackPayload,
                        standardReply: null,
                    });
                }
                return;
            }

            if (upper === 'BATCH' && message && Array.isArray(message.params) && message.params[0]) {
                const rawRef = String(message.params[0]);
                const isStart = rawRef.charAt(0) === '+';
                const batchId = rawRef.slice(1);

                if (isStart && batchId) {
                    if (label) {
                        batchLabels.set(batchId, {
                            label,
                            tags: { ...tags },
                            type: message.params[1] || '',
                            params: message.params.slice(2),
                        });
                    }
                    next();
                    return;
                }

                if (!isStart && batchId) {
                    const info = batchLabels.get(batchId) || null;
                    next();
                    if (info) {
                        batchLabels.delete(batchId);
                        if (info.label && pending.has(info.label)) {
                            resolvePending(info.label, {
                                label: info.label,
                                ack: false,
                                batch: {
                                    id: batchId,
                                    type: info.type,
                                    params: info.params,
                                    label: info.label,
                                    tags: info.tags,
                                    commands: [],
                                },
                                reply: null,
                                standardReply: null,
                            });
                        }
                    }
                    return;
                }
            }

            // If this message belongs to an open labeled batch, wait for BATCH -id
            if (batchTag && batchLabels.has(batchTag)) {
                next();
                return;
            }

            // Let standard-replies middleware or command_handler run first so parsedEvents can
            // resolve with the structured parsed event when available.
            next();

            if (label && pending.has(label)) {
                resolvePending(label, {
                    label,
                    ack: false,
                    batch: null,
                    reply: message,
                    standardReply: null,
                });
            }
        });

        parsedEvents.use((command, event, clientInstance, next) => {
            if (
                (command === 'batch start' || command.indexOf('batch start ') === 0) &&
                event &&
                event.id &&
                batchLabels.has(event.id)
            ) {
                const info = batchLabels.get(event.id);
                event.label = info.label;
                event.tags = { ...info.tags, ...(event.tags || {}) };
            }

            if (
                (command === 'batch end' || command.indexOf('batch end ') === 0) &&
                event &&
                event.id &&
                batchLabels.has(event.id)
            ) {
                const info = batchLabels.get(event.id);
                event.label = info.label;
                event.tags = { ...info.tags, ...(event.tags || {}) };
                if (command === 'batch end') {
                    batchLabels.delete(event.id);
                }
                if (info.label && pending.has(info.label)) {
                    resolvePending(info.label, {
                        label: info.label,
                        ack: false,
                        batch: event,
                        reply: null,
                        standardReply: null,
                    });
                }
                next();
                return;
            }

            const eventBatchId = event && event.batch && event.batch.id;
            if (eventBatchId && batchLabels.has(eventBatchId)) {
                next();
                return;
            }

            const label = event && event.tags && event.tags.label;
            if (label && pending.has(label)) {
                if (command === 'standard reply') {
                    resolvePending(label, {
                        label,
                        ack: false,
                        batch: null,
                        reply: event,
                        standardReply: event,
                    });
                } else if (command === 'ack') {
                    resolvePending(label, {
                        label,
                        ack: true,
                        batch: null,
                        reply: event,
                        standardReply: null,
                    });
                } else {
                    resolvePending(label, {
                        label,
                        ack: false,
                        batch: null,
                        reply: event,
                        standardReply: null,
                    });
                }
            }

            next();
        });
    };
}

export default labeledResponseMiddleware;
