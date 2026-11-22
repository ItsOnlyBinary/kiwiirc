const { WebSocketServer } = require('ws');

const DEFAULT_CAPS = [
    'cap-notify',
    'batch',
    'multi-prefix',
    'message-tags',
    'server-time',
    'away-notify',
    'account-notify',
    'account-tag',
    'extended-join',
    'userhost-in-names',
    'chghost',
    'setname',
];

const TAG_UNESCAPE_MAP = {
    ':': ';',
    's': ' ',
    '\\': '\\',
    'r': '\r',
    'n': '\n',
};

function unescapeTagValue(val) {
    return val.replace(/\\(.)/g, (match, ch) => (
        Object.prototype.hasOwnProperty.call(TAG_UNESCAPE_MAP, ch) ? TAG_UNESCAPE_MAP[ch] : ch
    ));
}

/**
 * Parse a single RFC 1459 / IRCv3 line into structured fields.
 * @param {string} rawLine
 * @returns {{ raw: string, tags: Record<string, string>, prefix: string | null, command: string, params: string[] }}
 */
function parseIrcLine(rawLine) {
    const raw = rawLine.replace(/\r?\n$/, '');
    let line = raw;
    const tags = Object.create(null);
    let prefix = null;

    if (line.startsWith('@')) {
        const spaceIdx = line.indexOf(' ');
        const tagPart = spaceIdx === -1 ? line.slice(1) : line.slice(1, spaceIdx);
        line = spaceIdx === -1 ? '' : line.slice(spaceIdx + 1).replace(/^ +/, '');

        if (tagPart) {
            tagPart.split(';').forEach((entry) => {
                if (!entry) {
                    return;
                }
                const eqIdx = entry.indexOf('=');
                if (eqIdx === -1) {
                    tags[entry] = '';
                } else {
                    const key = entry.slice(0, eqIdx);
                    const val = entry.slice(eqIdx + 1);
                    tags[key] = unescapeTagValue(val);
                }
            });
        }
    }

    if (line.startsWith(':')) {
        const spaceIdx = line.indexOf(' ');
        prefix = spaceIdx === -1 ? line.slice(1) : line.slice(1, spaceIdx);
        line = spaceIdx === -1 ? '' : line.slice(spaceIdx + 1).replace(/^ +/, '');
    }

    let command = '';
    const params = [];

    if (line) {
        const cmdSpaceIdx = line.indexOf(' ');
        if (cmdSpaceIdx === -1) {
            command = line.toUpperCase();
            line = '';
        } else {
            command = line.slice(0, cmdSpaceIdx).toUpperCase();
            line = line.slice(cmdSpaceIdx + 1).replace(/^ +/, '');
        }
    }

    while (line.length > 0) {
        if (line.startsWith(':')) {
            params.push(line.slice(1));
            break;
        }
        const spaceIdx = line.indexOf(' ');
        if (spaceIdx === -1) {
            params.push(line);
            break;
        }
        params.push(line.slice(0, spaceIdx));
        line = line.slice(spaceIdx + 1).replace(/^ +/, '');
    }

    return {
        raw,
        tags,
        prefix,
        command,
        params,
    };
}

function normalizeIsupport(networkName, customIsupport) {
    const tokens = [
        `NETWORK=${networkName}`,
        'CHANTYPES=#',
        'PREFIX=(ov)@+',
        'CASEMAPPING=rfc1459',
        'CHANMODES=b,k,l,imnpst',
    ];

    if (!customIsupport) {
        return tokens;
    }

    if (Array.isArray(customIsupport)) {
        customIsupport.forEach((entry) => {
            if (entry) {
                tokens.push(String(entry));
            }
        });
    } else if (typeof customIsupport === 'string') {
        customIsupport.split(/\s+/).forEach((entry) => {
            if (entry) {
                tokens.push(entry);
            }
        });
    } else if (typeof customIsupport === 'object') {
        Object.entries(customIsupport).forEach(([key, val]) => {
            if (val === true || val === '') {
                tokens.push(key);
            } else if (val !== false && val !== null && typeof val !== 'undefined') {
                tokens.push(`${key}=${val}`);
            }
        });
    }

    return tokens;
}

/**
 * Create a local mock IRCv3 WebSocket server for deterministic E2E testing.
 * @param {object} [options]
 * @param {number} [options.port=0]
 * @param {string} [options.host='127.0.0.1']
 * @param {string[]} [options.caps]
 * @param {string[]|string|Record<string, string|boolean>} [options.isupport]
 * @param {string} [options.networkName='MockNet']
 * @param {string} [options.serverName='mock.irc.local']
 * @param {Record<string, { topic?: string, users?: string[] }>} [options.channels]
 */
function createMockIrcServer({
    port = 0,
    host = '127.0.0.1',
    caps = DEFAULT_CAPS,
    isupport,
    networkName = 'MockNet',
    serverName = 'mock.irc.local',
    channels = {},
} = {}) {
    const availableCaps = Array.isArray(caps) ? [...caps] : [...DEFAULT_CAPS];
    const availableCapNames = new Set(availableCaps.map((cap) => cap.split('=')[0]));
    const isupportTokens = normalizeIsupport(networkName, isupport);

    const clients = new Set();
    const commandHandlers = new Map();
    const pendingWaiters = new Set();

    function getChannelConfig(chanName) {
        if (!channels) {
            return null;
        }
        if (Object.prototype.hasOwnProperty.call(channels, chanName)) {
            return channels[chanName];
        }
        const lower = chanName.toLowerCase();
        const foundKey = Object.keys(channels).find((k) => k.toLowerCase() === lower);
        return foundKey ? channels[foundKey] : null;
    }

    function maybeRegister(client) {
        if (client.registered || client.capNegotiating || !client.nick || !client.user) {
            return;
        }

        client.registered = true;
        const nick = client.nick;
        const user = client.user;

        client.send(`:${serverName} 001 ${nick} :Welcome to the ${networkName} IRC Network ${nick}!${user}@${client.host}`);
        client.send(`:${serverName} 002 ${nick} :Your host is ${serverName}, running version mock-ircd-1.0`);
        client.send(`:${serverName} 003 ${nick} :This server was created just now`);
        client.send(`:${serverName} 004 ${nick} ${serverName} mock-ircd-1.0 o o`);
        client.send(`:${serverName} 005 ${nick} ${isupportTokens.join(' ')} :are supported by this server`);
    }

    function handleDefaultCommand(parsed) {
        const { command, params, client } = parsed;
        const nick = client.nick || '*';
        const user = client.user || nick;
        const prefix = `${nick}!${user}@${client.host}`;

        switch (command) {
            case 'CAP': {
                const subCmd = (params[0] || '').toUpperCase();
                if (subCmd === 'LS') {
                    client.capNegotiating = true;
                    client.send(`:${serverName} CAP ${nick} LS :${availableCaps.join(' ')}`);
                } else if (subCmd === 'REQ') {
                    const requested = (params[1] || '').trim().split(/\s+/).filter(Boolean);
                    const acked = [];
                    const naked = [];

                    requested.forEach((reqCap) => {
                        const isDisable = reqCap.startsWith('-');
                        const capName = isDisable ? reqCap.slice(1) : reqCap;
                        if (availableCapNames.has(capName)) {
                            acked.push(reqCap);
                            if (isDisable) {
                                client.enabledCaps.delete(capName);
                            } else {
                                client.enabledCaps.add(capName);
                            }
                        } else {
                            naked.push(reqCap);
                        }
                    });

                    if (acked.length > 0) {
                        client.send(`:${serverName} CAP ${nick} ACK :${acked.join(' ')}`);
                    }
                    if (naked.length > 0) {
                        client.send(`:${serverName} CAP ${nick} NAK :${naked.join(' ')}`);
                    }
                } else if (subCmd === 'END') {
                    client.capNegotiating = false;
                    client.capEnded = true;
                    maybeRegister(client);
                }
                break;
            }

            case 'NICK': {
                const newNick = params[0];
                if (!newNick) {
                    break;
                }
                if (client.registered && client.nick && client.nick !== newNick) {
                    const oldPrefix = `${client.nick}!${user}@${client.host}`;
                    client.nick = newNick;
                    client.send(`:${oldPrefix} NICK :${newNick}`);
                } else {
                    client.nick = newNick;
                    maybeRegister(client);
                }
                break;
            }

            case 'USER': {
                client.user = params[0] || client.nick || 'user';
                client.realname = params[3] || client.user;
                maybeRegister(client);
                break;
            }

            case 'PING': {
                const token = params[0] || serverName;
                client.send(`:${serverName} PONG ${serverName} :${token}`);
                break;
            }

            case 'JOIN': {
                const chanList = (params[0] || '').split(',').map((c) => c.trim()).filter(Boolean);
                chanList.forEach((chan) => {
                    client.channels.add(chan);

                    if (client.enabledCaps.has('extended-join')) {
                        client.send(`:${prefix} JOIN ${chan} * :${client.realname || nick}`);
                    } else {
                        client.send(`:${prefix} JOIN ${chan}`);
                    }

                    const chanCfg = getChannelConfig(chan);
                    if (chanCfg && chanCfg.topic) {
                        client.send(`:${serverName} 332 ${nick} ${chan} :${chanCfg.topic}`);
                    }

                    const selfEntry = client.enabledCaps.has('userhost-in-names') ? prefix : nick;
                    const names = [selfEntry];
                    if (chanCfg && Array.isArray(chanCfg.users)) {
                        chanCfg.users.forEach((entry) => {
                            if (entry && !names.includes(entry)) {
                                names.push(entry);
                            }
                        });
                    }

                    client.send(`:${serverName} 353 ${nick} = ${chan} :${names.join(' ')}`);
                    client.send(`:${serverName} 366 ${nick} ${chan} :End of /NAMES list.`);
                });
                break;
            }

            case 'PART': {
                const chan = params[0];
                const reason = params[1] || '';
                if (!chan) {
                    break;
                }
                client.channels.delete(chan);
                const reasonPart = reason ? ` :${reason}` : '';
                client.send(`:${prefix} PART ${chan}${reasonPart}`);
                break;
            }

            case 'PRIVMSG':
            case 'TAGMSG': {
                // Recorded and dispatched to onCommand / waitForCommand listeners.
                break;
            }

            case 'WHO': {
                const target = params[0] || '*';
                const targetLower = target.toLowerCase();
                const isSelfNick = client.nick && targetLower === client.nick.toLowerCase();
                const isJoinedChan = [...client.channels].some((c) => c.toLowerCase() === targetLower);

                if (isSelfNick || isJoinedChan) {
                    const whoChan = isJoinedChan ? target : '*';
                    client.send(
                        `:${serverName} 352 ${nick} ${whoChan} ${user} ${client.host} ` +
                        `${serverName} ${nick} H :0 ${client.realname || nick}`
                    );

                    const chanCfg = isJoinedChan ? getChannelConfig(target) : null;
                    if (chanCfg && Array.isArray(chanCfg.users)) {
                        chanCfg.users.forEach((rawEntry) => {
                            const cleanNick = rawEntry.replace(/^[@+%~&]+/, '').split('!')[0];
                            if (cleanNick && cleanNick.toLowerCase() !== nick.toLowerCase()) {
                                client.send(
                                    `:${serverName} 352 ${nick} ${whoChan} ${cleanNick} ${client.host} ` +
                                    `${serverName} ${cleanNick} H :0 ${cleanNick}`
                                );
                            }
                        });
                    }
                }

                client.send(`:${serverName} 315 ${nick} ${target} :End of /WHO list.`);
                break;
            }

            case 'MODE': {
                const target = params[0];
                if (target && target.startsWith('#') && params.length === 1) {
                    client.send(`:${serverName} 324 ${nick} ${target} +nt`);
                }
                break;
            }

            case 'QUIT': {
                client.close();
                break;
            }

            default:
                break;
        }
    }

    function dispatchCommand(client, rawLine) {
        const parsed = parseIrcLine(rawLine);
        if (!parsed.command) {
            return;
        }

        const event = {
            ...parsed,
            client,
        };

        let skipDefault = false;
        const specificHandlers = commandHandlers.get(parsed.command) || [];
        const wildcardHandlers = commandHandlers.get('*') || [];
        const handlers = [...specificHandlers, ...wildcardHandlers];

        handlers.forEach((handler) => {
            const result = handler(event);
            if (result === true) {
                skipDefault = true;
            }
        });

        if (!skipDefault) {
            handleDefaultCommand(event);
        }

        [...pendingWaiters].forEach((waiter) => {
            if (waiter.command === '*' || waiter.command === parsed.command) {
                pendingWaiters.delete(waiter);
                clearTimeout(waiter.timer);
                waiter.resolve(event);
            }
        });
    }

    const wss = new WebSocketServer({
        host,
        port,
        handleProtocols(protocols) {
            if (protocols.has('text.ircv3.net')) {
                return 'text.ircv3.net';
            }
            if (protocols.size === 0) {
                return undefined;
            }
            return false;
        },
    });

    wss.on('connection', (ws) => {
        const client = {
            ws,
            nick: null,
            user: null,
            realname: null,
            host: 'mock.host',
            registered: false,
            capNegotiating: false,
            capEnded: false,
            enabledCaps: new Set(),
            channels: new Set(),
            send(line) {
                if (ws.readyState === ws.OPEN) {
                    ws.send(String(line));
                }
            },
            close() {
                if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
                    ws.close();
                }
            },
        };

        clients.add(client);

        ws.on('message', (data) => {
            const text = typeof data === 'string' ? data : data.toString('utf8');
            const lines = text.split(/\r?\n/);
            lines.forEach((line) => {
                if (line.length > 0) {
                    dispatchCommand(client, line);
                }
            });
        });

        ws.on('close', () => {
            clients.delete(client);
        });
    });

    function onCommand(cmd, handler) {
        const key = String(cmd).toUpperCase();
        if (!commandHandlers.has(key)) {
            commandHandlers.set(key, []);
        }
        const list = commandHandlers.get(key);
        list.push(handler);

        return () => {
            const idx = list.indexOf(handler);
            if (idx !== -1) {
                list.splice(idx, 1);
            }
        };
    }

    function waitForCommand(cmd, timeoutMs = 10000) {
        const key = String(cmd).toUpperCase();
        return new Promise((resolve, reject) => {
            const waiter = {
                command: key,
                resolve,
                reject,
                timer: null,
            };

            waiter.timer = setTimeout(() => {
                pendingWaiters.delete(waiter);
                reject(new Error(`Timed out after ${timeoutMs}ms waiting for IRC command "${key}"`));
            }, timeoutMs);

            pendingWaiters.add(waiter);
        });
    }

    function send(line) {
        for (const client of clients) {
            if (client.ws.readyState === client.ws.OPEN) {
                client.send(line);
                return;
            }
        }
    }

    function broadcast(line) {
        clients.forEach((client) => {
            client.send(line);
        });
    }

    function close() {
        pendingWaiters.forEach((waiter) => {
            clearTimeout(waiter.timer);
            waiter.reject(new Error('Mock IRC server closed before command was received'));
        });
        pendingWaiters.clear();

        clients.forEach((client) => {
            client.close();
        });
        clients.clear();

        return new Promise((resolve, reject) => {
            wss.close((err) => {
                if (err) {
                    reject(err);
                } else {
                    resolve();
                }
            });
        });
    }

    return new Promise((resolve, reject) => {
        wss.once('error', reject);
        wss.once('listening', () => {
            wss.off('error', reject);
            const addr = wss.address();
            const boundPort = typeof addr === 'object' && addr ? addr.port : port;
            resolve({
                port: boundPort,
                url: `ws://${host}:${boundPort}`,
                clients,
                send,
                broadcast,
                onCommand,
                waitForCommand,
                close,
            });
        });
    });
}

module.exports = {
    createMockIrcServer,
    parseIrcLine,
};
