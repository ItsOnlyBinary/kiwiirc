'kiwi public';

/** @module */

const NUMBER_REGEX = /^[0-9.]+$/;
const sharedEncoder = new TextEncoder();
const SASL_FAIL_REASONS = {
    902: 'nick_locked',
    904: 'fail',
    905: 'too_long',
    906: 'aborted',
    907: 'already_authenticated',
};

function encodeUtf8Base64(str) {
    const bytes = sharedEncoder.encode(String(str ?? ''));
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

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
 * IRCv3 SASL 3.2 post-connect authentication middleware.
 * @param {object} state
 * @param {object} network
 */
export function postConnectSaslMiddleware(state, network) {
    return function middleware(client, rawEvents) {
        let activeSession = null;

        function finishSession(result) {
            if (!activeSession) {
                return;
            }
            const session = activeSession;
            activeSession = null;
            if (session.timer) {
                clearTimeout(session.timer);
            }
            session.resolve(result);
        }

        const sasl = {
            isSupported() {
                const cap = client && client.network && client.network.cap;
                if (!cap) {
                    return false;
                }
                const enabled = typeof cap.isEnabled === 'function' && cap.isEnabled('sasl');
                const available = cap.available &&
                    typeof cap.available.has === 'function' &&
                    cap.available.has('sasl');
                return Boolean(enabled || available);
            },

            isEnabled() {
                const cap = client && client.network && client.network.cap;
                return Boolean(cap && typeof cap.isEnabled === 'function' && cap.isEnabled('sasl'));
            },

            authenticate(account, password = '', mechanism = 'PLAIN', options = {}) {
                const mech = String(mechanism || 'PLAIN').toUpperCase();
                const acct = String(account || '');
                const pass = String(password || '');
                const timeoutMs = (options && typeof options.timeoutMs === 'number')
                    ? options.timeoutMs
                    : 15000;

                if (mech !== 'EXTERNAL' && !acct) {
                    return Promise.resolve({
                        success: false,
                        code: 'ERR_INVALID_ARGS',
                        reason: 'missing_account',
                        message: 'Account is required for SASL authentication.',
                    });
                }

                if (!sasl.isSupported()) {
                    return Promise.resolve({
                        success: false,
                        code: 'ERR_CAP_MISSING',
                        reason: 'capability_missing',
                        message: 'SASL authentication is not available on this network.',
                    });
                }

                if (network) {
                    network.account = {
                        ...(network.account || {}),
                        account: acct,
                        password: pass,
                    };
                }
                if (client && client.options) {
                    client.options.account = { account: acct, password: pass };
                }
                if (client && client.connection && client.connection.options) {
                    client.connection.options.account = { account: acct, password: pass };
                }

                if (activeSession) {
                    finishSession({
                        success: false,
                        code: 'ERR_SUPERSEDED',
                        reason: 'superseded',
                        message: 'SASL authentication superseded by a new request.',
                    });
                }

                return new Promise((resolve) => {
                    let timer = null;
                    if (timeoutMs > 0) {
                        timer = setTimeout(() => {
                            finishSession({
                                success: false,
                                code: 'ETIMEDOUT',
                                reason: 'timeout',
                                message: 'SASL authentication timed out.',
                            });
                        }, timeoutMs);
                    }

                    activeSession = {
                        account: acct,
                        password: pass,
                        mechanism: mech,
                        awaitingCapAck: false,
                        timer,
                        resolve,
                    };

                    if (sasl.isEnabled()) {
                        client.raw('AUTHENTICATE', mech);
                    } else {
                        activeSession.awaitingCapAck = true;
                        const cap = client.network && client.network.cap;
                        if (cap && Array.isArray(cap.requested) && cap.requested.indexOf('sasl') === -1) {
                            cap.requested.push('sasl');
                        }
                        client.raw('CAP', 'REQ', 'sasl');
                    }
                });
            },
        };

        client.sasl = sasl;

        if (typeof client.on === 'function') {
            client.on('socket close', () => {
                if (activeSession) {
                    finishSession({
                        success: false,
                        code: 'ECONNCLOSED',
                        reason: 'connection_closed',
                        message: 'Connection closed during SASL authentication.',
                    });
                }
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            const isNegotiating = Boolean(
                client &&
                client.network &&
                client.network.cap &&
                client.network.cap.negotiating
            );

            if (!activeSession || isNegotiating) {
                next();
                return;
            }

            if (activeSession.awaitingCapAck && upper === 'CAP' && message && Array.isArray(message.params)) {
                const subCmd = String(message.params[1] || '').toUpperCase();
                const rawCaps = String(message.params[message.params.length - 1] || '')
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((token) => token.replace(/^[-~=]/, '').split('=')[0].toLowerCase());

                if (rawCaps.indexOf('sasl') !== -1) {
                    if (subCmd === 'ACK') {
                        next();
                        if (activeSession) {
                            activeSession.awaitingCapAck = false;
                            client.raw('AUTHENTICATE', activeSession.mechanism);
                        }
                        return;
                    }
                    if (subCmd === 'NAK') {
                        next();
                        finishSession({
                            success: false,
                            code: 'CAP_NAK',
                            reason: 'capability_rejected',
                            message: 'SASL capability request was rejected.',
                        });
                        return;
                    }
                }
            }

            if (upper === 'AUTHENTICATE') {
                const param = (message && Array.isArray(message.params) && message.params[0]) || '';
                if (param === '+') {
                    if (activeSession.mechanism === 'EXTERNAL') {
                        client.raw('AUTHENTICATE', '+');
                    } else {
                        const authStr = `${activeSession.account}\0${activeSession.account}\0${activeSession.password}`;
                        const b64 = encodeUtf8Base64(authStr);
                        const chunkSize = 400;

                        if (b64.length === 0) {
                            client.raw('AUTHENTICATE', '+');
                        } else {
                            for (let offset = 0; offset < b64.length; offset += chunkSize) {
                                client.raw('AUTHENTICATE', b64.slice(offset, offset + chunkSize));
                            }
                            if (b64.length % chunkSize === 0) {
                                client.raw('AUTHENTICATE', '+');
                            }
                        }
                    }
                }
                // Do not call next(): prevent irc-framework's pre-registration AUTHENTICATE
                // handler from running post-connect.
                return;
            }

            if (upper === '900') {
                const loggedInAccount = (message && message.params && message.params[2]) ||
                    activeSession.account ||
                    '';
                if (network) {
                    network.account = {
                        ...(network.account || {}),
                        account: loggedInAccount,
                        password: activeSession.password,
                    };
                }
                next();
                return;
            }

            if (upper === '901') {
                if (network && network.account) {
                    network.account = {
                        ...network.account,
                        account: '',
                    };
                }
                next();
                return;
            }

            if (upper === '903') {
                const params = (message && Array.isArray(message.params)) ? message.params : [];
                const text = params.length > 0 ? params[params.length - 1] : '';
                const acct = activeSession.account;
                const pass = activeSession.password;

                if (network) {
                    network.account = {
                        ...(network.account || {}),
                        account: acct,
                        password: pass,
                    };
                }

                finishSession({
                    success: true,
                    code: '903',
                    account: acct,
                    message: text,
                });
                next();
                return;
            }

            if (Object.prototype.hasOwnProperty.call(SASL_FAIL_REASONS, upper)) {
                const reason = SASL_FAIL_REASONS[upper];
                const params = (message && Array.isArray(message.params)) ? message.params : [];
                const text = params.length > 0 ? params[params.length - 1] : '';

                // irc-framework emits 'sasl failed' for 902, 904, 905, but no-ops on 906 and 907
                if (upper === '906' || upper === '907') {
                    emitParsedEvent(clientInstance || client, 'sasl failed', {
                        reason,
                        message: text,
                        nick: params[0] || '',
                        time: extractServerTime(message),
                        tags: { ...((message && message.tags) || {}) },
                    });
                }

                finishSession({
                    success: false,
                    code: upper,
                    reason,
                    message: text,
                });
                next();
                return;
            }

            next();
        });
    };
}

export default postConnectSaslMiddleware;
