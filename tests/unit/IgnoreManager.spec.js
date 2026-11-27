import { isReactive } from 'vue';
import state from '@/libs/state';
import IgnoreManager from '@/libs/IgnoreManager';
import InputHandler from '@/libs/InputHandler';

function createMemoryStorage(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        store,
        get: vi.fn(async(key) => (store.has(key) ? store.get(key) : null)),
        set: vi.fn(async(key, val) => {
            if (val === null || typeof val === 'undefined') {
                store.delete(key);
            } else {
                store.set(key, val);
            }
            return true;
        }),
        remove: vi.fn(async(key) => {
            store.delete(key);
        }),
        listKeys: vi.fn(async(prefix = '') => Array.from(store.keys()).filter((k) => k.indexOf(prefix) === 0)),
    };
}

describe('IgnoreManager and persistent smart ignores', () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('attaches markRaw IgnoreManager as non-enumerable state.ignores with reactive rule lists', () => {
        const s = state.create();

        expect(s.ignores).toBeInstanceOf(IgnoreManager);
        expect(isReactive(s.ignores)).toBe(false);
        expect(isReactive(s.ignores.globalRules)).toBe(true);
        expect(isReactive(s.ignores.networkRules)).toBe(true);
        expect(Object.keys(s)).toEqual([
            'persistence',
            'settings',
            'user_settings',
            'connection',
            'ui',
            'networks',
        ]);

        s._dispose();
    });

    it('emits setting.changed on state.setting updates and default resets', () => {
        const s = state.create();
        const cb = vi.fn();
        s.$on('setting.changed', cb);

        s.setting('language', 'fr-fr');
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenLastCalledWith({ name: 'language', value: 'fr-fr' });

        const defaultLang = s.getSetting('settings.language');
        s.setting('language', defaultLang);
        expect(cb).toHaveBeenCalledTimes(2);
        expect(cb).toHaveBeenLastCalledWith({ name: 'language', value: defaultLang });

        s.setting('language', null);
        expect(cb).toHaveBeenCalledTimes(3);
        expect(cb).toHaveBeenLastCalledWith({ name: 'language', value: null });

        s._dispose();
    });

    it('derives smart masks accurately for accounts, hostmasks, generic hosts, and explicit wildcards', () => {
        const s = state.create();
        const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });

        // Authenticated account takes top priority
        expect(s.ignores.deriveSmartMask(net, {
            nick: 'troll',
            username: 'badident',
            host: 'user/troll',
            account: 'TrollAccount',
        })).toBe('$a:TrollAccount');

        // Unauthenticated '*' or '0' account falls back to *!ident@host
        expect(s.ignores.deriveSmartMask(net, {
            nick: 'troll',
            username: '~bad',
            host: 'pool-1.isp.example.com',
            account: '*',
        })).toBe('*!~bad@pool-1.isp.example.com');

        expect(s.ignores.deriveSmartMask(net, {
            nick: 'troll',
            ident: 'bad',
            hostname: 'host.example.org',
            account: '0',
        })).toBe('*!bad@host.example.org');

        // Generic/empty ident with real host -> *!*@host
        expect(s.ignores.deriveSmartMask(net, {
            nick: 'troll',
            username: '*',
            host: 'unique.example.net',
        })).toBe('*!*@unique.example.net');

        expect(s.ignores.deriveSmartMask(net, {
            nick: 'troll',
            username: '',
            host: 'unique.example.net',
        })).toBe('*!*@unique.example.net');

        // Generic hosts fall back to nick!*@*
        ['localhost', '127.0.0.1', '::1', '0.0.0.0', 'unknown', '*', ''].forEach((genericHost) => {
            expect(s.ignores.deriveSmartMask(net, {
                nick: 'guest1',
                username: 'guest',
                host: genericHost,
            })).toBe('guest1!*@*');
        });

        // Plain nick resolves from network users when present, else nick!*@*
        s.addUser(net.id, { nick: 'spammer', username: 'sp', host: 'evil.example.com', account: 'spamacc' });
        expect(s.ignores.deriveSmartMask(net, 'spammer')).toBe('$a:spamacc');
        expect(s.ignores.deriveSmartMask(net, 'offlineNick')).toBe('offlineNick!*@*');

        // Explicit wildcard masks & $a: account normalization
        expect(s.ignores.normalizeMask('$A:SomeUser')).toBe('$a:SomeUser');
        expect(s.ignores.normalizeMask('ident@*.example.com')).toBe('*!ident@*.example.com');
        expect(s.ignores.normalizeMask('nick!ident')).toBe('nick!ident@*');
        expect(s.ignores.normalizeMask('bad*')).toBe('bad*!*@*');
        expect(s.ignores.normalizeMask('n?ck!u*@*.host.tld')).toBe('n?ck!u*@*.host.tld');

        s._dispose();
    });

    it('survives quit/part/rejoin and nick changes for both hostmask and $a:account rules', () => {
        const s = state.create();
        const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
        net.nick = 'me';
        const chan = s.addBuffer(net.id, '#chat');

        // Hostmask-based smart ignore
        const troll = s.addUser(net.id, {
            nick: 'troll',
            username: 'bad',
            host: 'troll.example.com',
        });
        const rule1 = s.ignores.addSmartIgnore(net, 'troll');
        expect(rule1.mask).toBe('*!bad@troll.example.com');
        expect(troll.ignore).toBe(true);

        // Deduplicates identical rule
        const dup = s.ignores.addSmartIgnore(net, '*!BAD@TROLL.EXAMPLE.COM');
        expect(dup).toBe(rule1);
        expect(s.ignores.listIgnores(net)).toHaveLength(1);

        // User quits and rejoins under a different nick with same ident@host
        s.removeUser(net.id, { nick: 'troll' });
        expect(s.getUser(net.id, 'troll')).toBeUndefined();

        const rejoined = s.addUser(net.id, {
            nick: 'troll_alt',
            username: 'bad',
            host: 'troll.example.com',
        });
        expect(rejoined.ignore).toBe(true);

        // Nick change survival
        s.changeUserNick(net.id, 'troll_alt', 'troll_new');
        expect(s.getUser(net.id, 'troll_new').ignore).toBe(true);

        // Account-based smart ignore survives nick change + host change + rejoin
        const accUser = s.addUser(net.id, {
            nick: 'annoy',
            username: 'u1',
            host: 'host1.example.com',
            account: 'BadAcc',
        });
        const rule2 = s.ignores.addSmartIgnore(net, accUser);
        expect(rule2.mask).toBe('$a:BadAcc');
        expect(accUser.ignore).toBe(true);

        s.removeUser(net.id, { nick: 'annoy' });
        const accRejoined = s.addUser(net.id, {
            nick: 'completely_new',
            username: 'u2',
            host: 'different.isp.net',
            account: 'badacc',
        });
        expect(accRejoined.ignore).toBe(true);

        // Channel message from ignored user is marked msg.ignore = true and doesn't increment unread
        s.addMessage(chan, {
            time: Date.now() + 1000,
            nick: 'completely_new',
            ident: 'u2',
            hostname: 'different.isp.net',
            account: 'badacc',
            message: 'spam message',
            type: 'privmsg',
        });
        const msgs = chan.getMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].ignore).toBe(true);
        expect(chan.flags.unread).toBe(0);

        // Self messages and '*' system messages are never ignored even under a catch-all mask
        s.ignores.addSmartIgnore(net, '*!*@*');
        s.addMessage(chan, {
            time: Date.now() + 2000,
            nick: 'me',
            message: 'my own message',
            type: 'privmsg',
        });
        s.addMessage(chan, {
            time: Date.now() + 2001,
            nick: '*',
            message: 'system notice',
            type: 'notice',
        });
        expect(chan.getMessages()[1].ignore).toBe(false);
        expect(chan.getMessages()[2].ignore).toBe(false);

        s._dispose();
    });

    it('persists ignores keyed by case-insensitive 005 NETWORK across reloads even with saveNetworks: false', async() => {
        const storage = createMemoryStorage();

        // Session 1: receive 005 NETWORK = 'Libera.Chat' and add network + global ignores
        const s1 = state.create();
        s1.ignores.setStorage(storage, 'kiwi-state');
        const net1 = s1.addNetwork('CustomLabel', 'me', { server: 'irc.eu.libera.chat' });
        const isupportEvents = [];
        s1.$on('network.isupport.network', (payload) => isupportEvents.push(payload));

        const client1 = net1.ircClient;
        client1.network.options.NETWORK = 'Libera.Chat';
        client1.parsed_middleware.handle(['server options', { options: { NETWORK: 'Libera.Chat' } }, client1], () => {});

        expect(net1.isupportNetwork).toBe('Libera.Chat');
        expect(isupportEvents).toHaveLength(1);
        expect(isupportEvents[0].storageKey).toBe('libera.chat');

        s1.ignores.addSmartIgnore(net1, '*!bad@*.spam.org', { note: 'channel spam' });
        s1.ignores.addSmartIgnore(net1, '$a:GlobalTroll', { scope: 'global' });

        await Promise.resolve();
        expect(storage.store.has('kiwi-state:ignores:libera.chat')).toBe(true);
        expect(storage.store.has('kiwi-state:ignores:global')).toBe(true);
        // No networks blob saved (simulating saveNetworks: false)
        expect(storage.store.has('kiwi-state:networks')).toBe(false);
        s1._dispose();

        // Session 2: fresh state reload connecting to a different Libera server with uppercase 005 NETWORK
        const s2 = state.create();
        s2.ignores.setStorage(storage, 'kiwi-state');
        const net2 = s2.addNetwork('FreshNet', 'me', { server: 'irc.us.libera.chat' });
        const client2 = net2.ircClient;
        client2.network.options.NETWORK = 'LIBERA.CHAT';
        client2.parsed_middleware.handle(['server options', { options: { NETWORK: 'LIBERA.CHAT' } }, client2], () => {});

        await s2.ignores.loadIgnores();

        expect(s2.ignores.isIgnored(net2, {
            nick: 'whoever',
            ident: 'bad',
            hostname: 'node1.spam.org',
        })).toBe(true);

        expect(s2.ignores.isIgnored(net2, {
            nick: 'someone',
            account: 'globaltroll',
        })).toBe(true);

        // Network-scoped rule does NOT affect another network, while global rule DOES
        const otherNet = s2.addNetwork('OFTC', 'me', { server: 'irc.oftc.net' });
        expect(s2.ignores.isIgnored(otherNet, {
            nick: 'whoever',
            ident: 'bad',
            hostname: 'node1.spam.org',
        })).toBe(false);
        expect(s2.ignores.isIgnored(otherNet, {
            nick: 'someone',
            account: 'globaltroll',
        })).toBe(true);
        expect(s2.ignores.listIgnores(net2, { includeGlobal: false })).toHaveLength(1);
        expect(s2.ignores.listIgnores(net2, { includeGlobal: true })).toHaveLength(2);

        // Scoped clearIgnores
        await s2.ignores.clearIgnores('network');
        expect(s2.ignores.listIgnores(net2, { includeGlobal: false })).toHaveLength(0);
        expect(s2.ignores.listIgnores(net2, { includeGlobal: true })).toHaveLength(1);
        expect(storage.store.has('kiwi-state:ignores:libera.chat')).toBe(false);
        expect(storage.store.has('kiwi-state:ignores:global')).toBe(true);

        await s2.ignores.clearIgnores();
        expect(s2.ignores.listIgnores(net2)).toHaveLength(0);
        expect(storage.store.has('kiwi-state:ignores:global')).toBe(false);

        s2._dispose();
    });

    it('degrades gracefully on corrupt JSON and storage errors', async() => {
        const errorSpy = vi.spyOn(window.console, 'error').mockImplementation(() => {});
        const s = state.create();
        const net = s.addNetwork('Net', 'me', { server: 'irc.example.net' });

        try {
            const brokenStorage = {
                get: vi.fn(async(key) => (key.endsWith(':global') ? '{not-valid-json' : Promise.reject(new Error('read fail')))),
                set: vi.fn(async() => {
                    throw new Error('QuotaExceededError');
                }),
                remove: vi.fn(async() => {
                    throw new Error('remove fail');
                }),
                listKeys: vi.fn(async() => {
                    throw new Error('list fail');
                }),
            };

            s.ignores.setStorage(brokenStorage, 'kiwi-state');
            await expect(s.ignores.loadIgnores(net)).resolves.toEqual([]);

            const rule = s.ignores.addSmartIgnore(net, 'bad!*@*');
            expect(rule).toBeTruthy();
            await expect(s.ignores.clearIgnores()).resolves.toBeUndefined();
            expect(errorSpy).toHaveBeenCalled();
        } finally {
            errorSpy.mockRestore();
            s._dispose();
        }
    });

    it('suppresses PM buffer creation for ignored users and logs a single rate-limited status note in *', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-27T12:00:00Z'));

        const s = state.create();
        const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
        const client = net.ircClient;
        client.user.nick = 'me';

        s.ignores.addSmartIgnore(net, '*!spam@evil.example.com');

        const whoisSpy = vi.spyOn(client, 'whois').mockImplementation(() => {});
        const pmEvent = {
            from_server: false,
            nick: 'evilbot',
            ident: 'spam',
            hostname: 'evil.example.com',
            target: 'me',
            message: 'buy crypto now',
            type: 'privmsg',
            tags: {},
        };

        // 1st PM: no PM buffer created, no WHOIS sent, 1 status note in *
        client.parsed_middleware.handle(['message', pmEvent, client], () => {});
        expect(net.bufferByName('evilbot')).toBeFalsy();
        expect(whoisSpy).not.toHaveBeenCalled();

        const serverMsgsAfter1 = net.serverBuffer().getMessages();
        expect(serverMsgsAfter1).toHaveLength(1);
        expect(serverMsgsAfter1[0].nick).toBe('*');
        expect(serverMsgsAfter1[0].message).toContain('Suppressed private message from ignored user evilbot');

        // 2nd PM within cooldown: still no PM buffer AND no duplicate * spam
        vi.advanceTimersByTime(60000);
        client.parsed_middleware.handle(['message', { ...pmEvent, message: 'second spam' }, client], () => {});
        expect(net.bufferByName('evilbot')).toBeFalsy();
        expect(net.serverBuffer().getMessages()).toHaveLength(1);

        // 3rd PM after 5-minute cooldown: logs a new status note, still no PM buffer
        vi.advanceTimersByTime(300000);
        client.parsed_middleware.handle(['message', { ...pmEvent, message: 'later spam' }, client], () => {});
        expect(net.bufferByName('evilbot')).toBeFalsy();
        expect(net.serverBuffer().getMessages()).toHaveLength(2);

        // Channel message from the same ignored user still reaches channel with msg.ignore = true
        const chan = s.addBuffer(net.id, '#general');
        client.parsed_middleware.handle(['message', {
            from_server: false,
            nick: 'evilbot',
            ident: 'spam',
            hostname: 'evil.example.com',
            target: '#general',
            message: 'channel spam',
            type: 'privmsg',
            tags: {},
        }, client], () => {});

        const chanMsgs = chan.getMessages();
        expect(chanMsgs).toHaveLength(1);
        expect(chanMsgs[0].ignore).toBe(true);

        // Case-insensitive self-nick exemption on PM suppression even with a catch-all mask
        client.user.nick = 'Me';
        net.nick = 'Me';
        s.ignores.addSmartIgnore(net, '*!*@*');
        client.parsed_middleware.handle(['message', {
            from_server: false,
            nick: 'me',
            ident: 'me',
            hostname: 'self.example.com',
            target: 'Me',
            message: 'self pm',
            type: 'privmsg',
            tags: {},
        }, client], () => {});
        const selfPmBuffer = net.bufferByName('me');
        expect(selfPmBuffer).toBeTruthy();
        expect(selfPmBuffer.getMessages()).toHaveLength(1);
        expect(selfPmBuffer.getMessages()[0].ignore).toBe(false);

        s._dispose();
    });

    it('supports /ignore, /ignore --global, /ignore listing, and /unignore via InputHandler', () => {
        const s = state.create();
        const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
        const chan = s.addBuffer(net.id, '#test');
        s.setActiveBuffer(net.id, '#test');

        const inputHandler = new InputHandler(s);
        const context = { network: net, buffer: chan };

        // Empty list
        inputHandler.processLine('/ignore', context);
        expect(chan.getLastMessage().message).toContain('No active ignore rules');

        // Smart ignore an online user
        const troll = s.addUser(net.id, {
            nick: 'troll',
            username: 'tr',
            host: 'troll.host',
        });
        inputHandler.processLine('/ignore troll spamming chat', context);
        expect(troll.ignore).toBe(true);
        expect(chan.getLastMessage().message).toContain('*!tr@troll.host');
        expect(chan.getLastMessage().message).toContain('network');

        // Global ignore with flag
        inputHandler.processLine('/ignore --global $a:GlobalBad cross-network troll', context);
        expect(chan.getLastMessage().message).toContain('$a:GlobalBad');
        expect(chan.getLastMessage().message).toContain('global');

        // List active ignores
        inputHandler.processLine('/ignore', context);
        const listMsg = chan.getLastMessage().message;
        expect(listMsg).toContain('*!tr@troll.host');
        expect(listMsg).toContain('spamming chat');
        expect(listMsg).toContain('$a:GlobalBad');
        expect(listMsg).toContain('cross-network troll');

        // Unignore by nick removes matching smart mask and clears user.ignore
        inputHandler.processLine('/unignore troll', context);
        expect(troll.ignore).toBe(false);
        expect(chan.getLastMessage().message).toContain('No longer ignoring *!tr@troll.host');

        // Unignore remaining global rule by id
        const [globalRule] = s.ignores.listIgnores(net);
        inputHandler.processLine(`/unignore ${globalRule.id}`, context);
        expect(s.ignores.listIgnores(net)).toHaveLength(0);
        expect(chan.getLastMessage().message).toContain('No longer ignoring $a:GlobalBad');

        // Unignore missing query
        inputHandler.processLine('/unignore nobody', context);
        expect(chan.getLastMessage().message).toContain('No matching ignore rule found for nobody');

        // Invalid ignore masks show error feedback instead of returning silently
        inputHandler.processLine('/ignore $a:', context);
        expect(chan.getLastMessage().type).toBe('error');
        expect(chan.getLastMessage().message).toContain('Invalid ignore mask: $a:');

        inputHandler.processLine('/ignore $a:*', context);
        expect(chan.getLastMessage().type).toBe('error');
        expect(chan.getLastMessage().message).toContain('Invalid ignore mask: $a:*');

        s._dispose();
    });
});
