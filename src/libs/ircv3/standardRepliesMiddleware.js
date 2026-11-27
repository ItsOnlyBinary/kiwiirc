'kiwi public';

/** @module */

const STANDARD_REPLY_TYPES = ['FAIL', 'WARN', 'NOTE'];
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

/**
 * Parse a FAIL, WARN, or NOTE IRC message into a structured standard reply event.
 * Format: TYPE <command> <code> [context...] <description>
 * @param {string} command
 * @param {object} message
 * @returns {object}
 */
export function parseStandardReply(command, message) {
    const type = String(command || (message && message.command) || '').toUpperCase();
    const params = (message && Array.isArray(message.params)) ? message.params : [];
    const targetCommand = params[0] || '*';
    const code = params[1] || '';
    const context = params.length > 3 ? params.slice(2, params.length - 1) : [];
    const description = params.length >= 3 ? params[params.length - 1] : (params[2] || '');

    return {
        type,
        command: targetCommand,
        code,
        context,
        description,
        tags: { ...((message && message.tags) || {}) },
        time: extractServerTime(message),
        batch: (message && message.batch) || null,
        nick: (message && message.nick) || '',
        ident: (message && message.ident) || '',
        hostname: (message && message.hostname) || '',
        prefix: (message && message.prefix) || '',
    };
}

function emitStandardReply(client, payload) {
    if (client && client.command_handler && typeof client.command_handler.emit === 'function') {
        client.command_handler.emit('standard reply', payload);
        return;
    }
    if (client && client.parsed_middleware && typeof client.parsed_middleware.handle === 'function') {
        client.parsed_middleware.handle(['standard reply', payload, client], (err) => {
            if (!err && typeof client.emit === 'function') {
                client.emit('standard reply', payload);
            }
        });
        return;
    }
    if (client && typeof client.emit === 'function') {
        client.emit('standard reply', payload);
    }
}

/**
 * IRCv3 standard-replies middleware (`FAIL`, `WARN`, `NOTE`).
 */
export function standardRepliesMiddleware() {
    return function middleware(client, rawEvents) {
        if (client && typeof client.requestCap === 'function') {
            client.requestCap('standard-replies');
        }

        if (client && client.command_handler && typeof client.command_handler.addHandler === 'function') {
            STANDARD_REPLY_TYPES.forEach((replyType) => {
                client.command_handler.addHandler(replyType, (ircCommand, handler) => {
                    const payload = parseStandardReply(replyType, ircCommand);
                    handler.emit('standard reply', payload);
                });
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            if (STANDARD_REPLY_TYPES.indexOf(upper) === -1) {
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
                // Delegate to command_handler so the reply is queued inside the open batch
                // and emitted with `.batch` metadata when BATCH -id closes.
                next();
                return;
            }

            const payload = parseStandardReply(upper, message);
            emitStandardReply(clientInstance || client, payload);
        });
    };
}

export default standardRepliesMiddleware;
