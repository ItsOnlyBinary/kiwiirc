'kiwi public';

/** @module */

import Irc from 'irc-framework';

const CAP_NAME = 'draft/message-redaction';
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
 * Parse an incoming `REDACT <target> <msgid> [<reason>]` message into an event payload.
 * Returns null if the message is malformed.
 * @param {object} message
 * @returns {object|null}
 */
export function parseRedact(message) {
    const params = (message && Array.isArray(message.params)) ? message.params : [];
    const target = params[0] || '';
    const msgid = params[1] || '';
    if (!target || !msgid) {
        return null;
    }

    return {
        nick: (message && message.nick) || '',
        ident: (message && message.ident) || '',
        hostname: (message && message.hostname) || '',
        target,
        msgid,
        reason: params[2] || '',
        time: extractServerTime(message),
        tags: { ...((message && message.tags) || {}) },
        batch: (message && message.batch) || null,
    };
}

/**
 * IRCv3 `draft/message-redaction` middleware.
 */
export function redactionMiddleware() {
    return function middleware(client, rawEvents) {
        if (client && typeof client.requestCap === 'function') {
            client.requestCap(CAP_NAME);
        }

        const redaction = {
            isSupported() {
                const cap = client && client.network && client.network.cap;
                if (!cap || typeof cap.isEnabled !== 'function') {
                    return false;
                }
                if (!cap.isEnabled(CAP_NAME)) {
                    return false;
                }
                // message-redaction depends on message-tags
                const advertisesTags = cap.available &&
                    typeof cap.available.has === 'function' &&
                    cap.available.has('message-tags');
                if (advertisesTags) {
                    return Boolean(cap.isEnabled('message-tags'));
                }
                return true;
            },

            redact(target, msgid, reason) {
                if (!target || !msgid || !redaction.isSupported()) {
                    return false;
                }

                // Clients SHOULD NOT provide a default reason if users do not provide one,
                // so only include the trailing parameter when a reason was given.
                const msg = (typeof reason === 'string' && reason.length > 0) ?
                    new Irc.Message('REDACT', target, String(msgid), reason) :
                    new Irc.Message('REDACT', target, String(msgid));

                client.raw(msg);
                return true;
            },
        };

        client.redaction = redaction;

        if (client && client.command_handler && typeof client.command_handler.addHandler === 'function') {
            // Handles REDACT inside batches (eg. chathistory) so it is emitted in order
            // with its `.batch` metadata when the batch closes.
            client.command_handler.addHandler('REDACT', (ircCommand, handler) => {
                const payload = parseRedact(ircCommand);
                if (payload) {
                    handler.emit('redact', payload);
                }
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            if (upper !== 'REDACT') {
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
                next();
                return;
            }

            const payload = parseRedact(message);
            if (payload) {
                emitParsedEvent(clientInstance || client, 'redact', payload);
            }
        });
    };
}

export default redactionMiddleware;
