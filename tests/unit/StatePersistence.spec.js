import { configTemplates } from '@/res/configTemplates';
import state from '@/libs/state';
import StatePersistence from '@/libs/StatePersistence';
import * as LocalStorage from '@/libs/storage/Local';
import Message from '@/libs/Message';

function createMemoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        get: vi.fn(async(key) => (map.has(key) ? map.get(key) : null)),
        set: vi.fn(async(key, val) => {
            if (val === null || typeof val === 'undefined') {
                map.delete(key);
                return true;
            }
            map.set(key, val);
            return true;
        }),
        remove: vi.fn(async(key) => {
            map.delete(key);
            return true;
        }),
        listKeys: vi.fn(async(prefix = '') => {
            const keys = [];
            map.forEach((_, key) => {
                if (!prefix || key.indexOf(prefix) === 0) {
                    keys.push(key);
                }
            });
            return keys;
        }),
    };
}

describe('configTemplates storage defaults & State mutation events', () => {
    it('defines default storage options under configTemplates.default', () => {
        expect(configTemplates.default.storage).toEqual({
            keyPrefix: 'kiwi-state',
            saveGlobalSettings: true,
            saveNetworks: true,
            saveNetworkSettings: true,
            saveBufferSettings: true,
            saveLatestMessages: false,
        });
    });

    it('resolves NetworkState.getStorageKey() with 005 priority without instantiating ircClient', () => {
        const s = state.create();
        try {
            const net = s.addNetwork('  MyNet  ', 'me', { server: '  IRC.Example.COM  ' });
            // Simulate uninitialized client to verify getStorageKey() does not lazily trigger ircClient getter
            net.frameworkClient = null;
            expect(net.isupportNetwork).toBe('');

            // Falls back to connection.server before 005 arrives
            expect(net.getStorageKey()).toBe('irc.example.com');
            expect(net.frameworkClient).toBeNull();

            // Falls back to name if server is empty
            net.connection.server = '';
            expect(net.getStorageKey()).toBe('mynet');
            expect(net.frameworkClient).toBeNull();

            // Uses isupportNetwork when set
            net.isupportNetwork = '  Libera.Chat  ';
            expect(net.getStorageKey()).toBe('libera.chat');
            expect(net.frameworkClient).toBeNull();

            // Prefers frameworkClient.network.options.NETWORK over isupportNetwork
            net.frameworkClient = {
                network: {
                    options: {
                        NETWORK: '  OFTC  ',
                    },
                },
            };
            expect(net.getStorageKey()).toBe('oftc');
        } finally {
            s._dispose();
        }
    });

    it('emits network.setting.changed, buffer.setting.changed, and buffer.rename, and deletes on null', () => {
        const s = state.create();
        try {
            const net = s.addNetwork('Net', 'me', { server: 'irc.example.com' });
            const buf = s.addBuffer(net.id, '#General');

            const netEvents = [];
            const bufEvents = [];
            const renameEvents = [];
            s.$on('network.setting.changed', (e) => netEvents.push(e));
            s.$on('buffer.setting.changed', (e) => bufEvents.push(e));
            s.$on('buffer.rename', (e) => renameEvents.push(e));

            net.setting('custom_net_opt', 'hello');
            expect(net.settings.custom_net_opt).toBe('hello');
            expect(netEvents).toHaveLength(1);
            expect(netEvents[0]).toEqual({ network: net, name: 'custom_net_opt', value: 'hello' });

            net.setting('custom_net_opt', null);
            expect('custom_net_opt' in net.settings).toBe(false);
            expect(netEvents).toHaveLength(2);
            expect(netEvents[1]).toEqual({ network: net, name: 'custom_net_opt', value: null });

            buf.setting('mute_sound', true);
            expect(buf.settings.mute_sound).toBe(true);
            expect(buf.setting('mute_sound')).toBe(true);
            expect(bufEvents).toHaveLength(1);
            expect(bufEvents[0]).toEqual({ buffer: buf, network: net, name: 'mute_sound', value: true });

            buf.setting('mute_sound', null);
            expect('mute_sound' in buf.settings).toBe(false);
            expect(buf.setting('mute_sound')).toBe(false);
            expect(bufEvents).toHaveLength(2);
            expect(bufEvents[1]).toEqual({ buffer: buf, network: net, name: 'mute_sound', value: null });

            buf.rename('#Renamed');
            expect(buf.name).toBe('#Renamed');
            expect(renameEvents).toHaveLength(1);
            expect(renameEvents[0]).toEqual({ buffer: buf, oldName: '#General', newName: '#Renamed' });
        } finally {
            s._dispose();
        }
    });
});

describe('storage/Local.js', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        window.localStorage.clear();
    });

    it('supports get, set, remove, listKeys, and removing on null/undefined', async() => {
        expect(await LocalStorage.set('kiwi:a', '1')).toBe(true);
        expect(await LocalStorage.set('kiwi:b', '2')).toBe(true);
        expect(await LocalStorage.set('other:c', '3')).toBe(true);

        expect(await LocalStorage.get('kiwi:a')).toBe('1');
        expect(await LocalStorage.get('missing')).toBeNull();

        const kiwiKeys = await LocalStorage.listKeys('kiwi:');
        expect(kiwiKeys.sort()).toEqual(['kiwi:a', 'kiwi:b']);

        const allKeys = await LocalStorage.listKeys();
        expect(allKeys.sort()).toEqual(['kiwi:a', 'kiwi:b', 'other:c']);

        expect(await LocalStorage.remove('kiwi:a')).toBe(true);
        expect(await LocalStorage.get('kiwi:a')).toBeNull();

        // set(key, null) and set(key, undefined) remove cleanly
        expect(await LocalStorage.set('kiwi:b', null)).toBe(true);
        expect(await LocalStorage.get('kiwi:b')).toBeNull();

        expect(await LocalStorage.set('other:c', undefined)).toBe(true);
        expect(await LocalStorage.get('other:c')).toBeNull();
    });

    it('degrades gracefully without throwing on QuotaExceededError and SecurityError', async() => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        // Seed one entry so localStorage is non-empty and availability check passes
        await LocalStorage.set('seed', '1');

        const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError');
        const setSpy = vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => {
            throw quotaErr;
        });

        expect(await LocalStorage.set('big-key', 'payload')).toBe(false);
        expect(errorSpy).toHaveBeenCalled();
        setSpy.mockRestore();

        const secErr = new DOMException('Access denied', 'SecurityError');
        const getSpy = vi.spyOn(window.Storage.prototype, 'getItem').mockImplementation(() => {
            throw secErr;
        });
        const removeSpy = vi.spyOn(window.Storage.prototype, 'removeItem').mockImplementation(() => {
            throw secErr;
        });
        const keySpy = vi.spyOn(window.Storage.prototype, 'key').mockImplementation(() => {
            throw secErr;
        });

        expect(await LocalStorage.get('seed')).toBeNull();
        expect(await LocalStorage.remove('seed')).toBe(false);
        expect(await LocalStorage.listKeys('seed')).toEqual([]);

        getSpy.mockRestore();
        removeSpy.mockRestore();
        keySpy.mockRestore();
    });
});

describe('Decoupled StatePersistence', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('disables all scopes when storageKey is empty and no explicit overrides are provided', async() => {
        const s = state.create();
        const storage = createMemoryStorage();
        const persistence = new StatePersistence('', s, storage, null);

        try {
            expect(persistence.keyPrefix).toBe('');
            expect(persistence.options.saveGlobalSettings).toBe(false);
            expect(persistence.options.saveNetworks).toBe(false);
            expect(persistence.options.saveNetworkSettings).toBe(false);
            expect(persistence.options.saveBufferSettings).toBe(false);

            persistence.watchStateForChanges();
            expect(persistence.isPersisting).toBe(false);

            const net = s.addNetwork('Net', 'me', { server: 'irc.example.com' });
            const buf = s.addBuffer(net.id, '#chan');
            s.setting('theme', 'Dark');
            net.setting('show_raw_caps', true);
            buf.setting('mute_sound', true);

            await vi.advanceTimersByTimeAsync(2000);
            expect(storage.set).not.toHaveBeenCalled();
        } finally {
            persistence.stopWatchingState();
            s._dispose();
        }
    });

    it('persists and restores buffer settings when saveNetworks is false and saveBufferSettings is true (without saving credentials/networks)', async() => {
        const storage = createMemoryStorage({
            'kiwi-state:bufsettings:libera.chat': JSON.stringify({
                '#preexisting': { show_topics: false },
            }),
        });

        // Session 1: embedded/single-server mode (saveNetworks: false)
        const s1 = state.create();
        const p1 = new StatePersistence('kiwi-state', s1, storage, null, {
            saveGlobalSettings: false,
            saveNetworks: false,
            saveNetworkSettings: false,
            saveBufferSettings: true,
        });

        try {
            await p1.loadStateIfExists();
            p1.watchStateForChanges();

            const net1 = s1.addNetwork('Libera', 'alice', {
                server: 'irc.libera.chat',
                password: 'secret-server-password',
            });
            net1.password = 'secret-sasl-password';
            net1.isupportNetwork = 'Libera.Chat';

            const chan1 = s1.addBuffer(net1.id, '#KiwiIRC');
            const chan2 = s1.addBuffer(net1.id, '#VueJS');

            // Change settings on both channels concurrently within the same debounce window
            chan1.setting('mute_sound', true);
            chan1.setting('show_joinparts', false);
            chan2.setting('alert_on', 'never');
            s1.setting('theme', 'Dark');
            net1.setting('show_raw_caps', true);

            await vi.advanceTimersByTimeAsync(1000);

            // Networks, global settings, and network settings must NOT be saved
            expect(storage.map.has('kiwi-state:networks')).toBe(false);
            expect(storage.map.has('kiwi-state:global')).toBe(false);
            expect(storage.map.has('kiwi-state:netsettings:libera.chat')).toBe(false);

            // Buffer settings MUST be saved under normalized lowercase netKey & channel names
            // and MUST preserve #preexisting from storage!
            const savedBufMap = JSON.parse(storage.map.get('kiwi-state:bufsettings:libera.chat'));
            expect(savedBufMap).toEqual({
                '#preexisting': { show_topics: false },
                '#kiwiirc': { mute_sound: true, show_joinparts: false },
                '#vuejs': { alert_on: 'never' },
            });
        } finally {
            p1.stopWatchingState();
            s1._dispose();
        }

        // Session 2: fresh state (simulating page reload), different casing for network & channels
        const s2 = state.create();
        const p2 = new StatePersistence('kiwi-state', s2, storage, null, {
            saveGlobalSettings: false,
            saveNetworks: false,
            saveNetworkSettings: false,
            saveBufferSettings: true,
        });

        try {
            await p2.loadStateIfExists();
            // No networks auto-imported because saveNetworks is false
            expect(s2.networks).toHaveLength(0);

            p2.watchStateForChanges();

            const net2 = s2.addNetwork('LiberaReloaded', 'alice', { server: 'irc.libera.chat' });
            const chanReloaded = s2.addBuffer(net2.id, '#kiwiirc');

            // Before 005 arrives, key is irc.libera.chat, so Libera.Chat settings are not hydrated yet
            expect(chanReloaded.settings.mute_sound).toBeUndefined();

            // 005 RPL_ISUPPORT NETWORK arrives with different casing
            net2.isupportNetwork = 'LIBERA.CHAT';
            s2.$emit('network.isupport.network', { network: net2, isupportNetwork: 'LIBERA.CHAT' });
            await vi.advanceTimersByTimeAsync(0);

            expect(chanReloaded.setting('mute_sound')).toBe(true);
            expect(chanReloaded.setting('show_joinparts')).toBe(false);

            // Joining #VUEJS after 005 immediately hydrates on buffer.new
            const vueReloaded = s2.addBuffer(net2.id, '#VUEJS');
            await vi.advanceTimersByTimeAsync(0);
            expect(vueReloaded.setting('alert_on')).toBe('never');
        } finally {
            p2.stopWatchingState();
            s2._dispose();
        }
    });

    it('supports all scope toggle combinations independently (saveGlobalSettings, saveNetworks, saveNetworkSettings, saveBufferSettings, saveLatestMessages)', async() => {
        const storage = createMemoryStorage();
        const s1 = state.create();
        const p1 = new StatePersistence('kiwi', s1, storage, null, {
            saveGlobalSettings: true,
            saveNetworks: true,
            saveNetworkSettings: false,
            saveBufferSettings: false,
            saveLatestMessages: false,
        });

        try {
            p1.watchStateForChanges();
            s1.setting('language', 'es-es');
            const net = s1.addNetwork('TestNet', 'bob', { server: 'irc.test.net' });
            net.setting('show_raw_caps', true);
            const buf = s1.addBuffer(net.id, '#chat');
            buf.setting('mute_sound', true);

            const msg = new Message({ nick: 'alice', message: 'hello', type: 'privmsg' });
            buf.updateLatestMessages(msg);
            s1.$emit('message.new', { message: msg, buffer: buf });

            await vi.advanceTimersByTimeAsync(1000);

            expect(JSON.parse(storage.map.get('kiwi:global'))).toEqual({ language: 'es-es' });
            const savedNets = JSON.parse(storage.map.get('kiwi:networks'));
            expect(savedNets.networks).toHaveLength(1);
            // Buffer & network settings must NOT leak into :networks when disabled
            expect(savedNets.networks[0].settings).toEqual({});
            expect(savedNets.networks[0].buffers[1].settings).toEqual({});
            // latest_messages excluded when saveLatestMessages is false
            expect(savedNets.networks[0].buffers[1].latest_messages).toEqual([]);
            expect(storage.map.has('kiwi:netsettings:irc.test.net')).toBe(false);
            expect(storage.map.has('kiwi:bufsettings:irc.test.net')).toBe(false);
        } finally {
            p1.stopWatchingState();
            s1._dispose();
        }

        // Now test saveLatestMessages: true
        const storage2 = createMemoryStorage();
        const s2 = state.create();
        const p2 = new StatePersistence('kiwi2', s2, storage2, null, {
            saveGlobalSettings: false,
            saveNetworks: true,
            saveNetworkSettings: false,
            saveBufferSettings: false,
            saveLatestMessages: true,
        });

        try {
            p2.watchStateForChanges();
            const net = s2.addNetwork('MsgNet', 'bob', { server: 'irc.msg.net' });
            const buf = s2.addBuffer(net.id, '#msgs');
            await vi.advanceTimersByTimeAsync(1000);
            storage2.set.mockClear();

            const msg = new Message({ nick: 'alice', message: 'saved msg', type: 'privmsg', time: 12345 });
            buf.updateLatestMessages(msg);
            s2.$emit('message.new', { message: msg, buffer: buf });

            await vi.advanceTimersByTimeAsync(1000);
            expect(storage2.set).toHaveBeenCalledWith('kiwi2:networks', expect.stringContaining('saved msg'));
            const parsed = JSON.parse(storage2.map.get('kiwi2:networks'));
            expect(parsed.networks[0].buffers[1].latest_messages).toHaveLength(1);
        } finally {
            p2.stopWatchingState();
            s2._dispose();
        }
    });

    it('merges 005 NETWORK hydration without clobbering session-modified keys and persists merged settings under 005 key', async() => {
        const storage = createMemoryStorage({
            // Stored with mixed case keys to also test case-insensitive lookup
            'kiwi-state:netsettings:Libera.Chat': JSON.stringify({
                show_raw_caps: true,
                custom_net: 'from-storage',
                cleared_in_session: 'should-not-resurrect',
            }),
            'kiwi-state:bufsettings:Libera.Chat': JSON.stringify({
                '#KiwiIRC': {
                    mute_sound: true,
                    show_joinparts: false,
                    alert_on: 'never',
                },
            }),
        });

        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, null);

        try {
            p.watchStateForChanges();

            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const buf = s.addBuffer(net.id, '#kiwiirc');

            // User modifies settings BEFORE 005 arrives
            net.setting('show_raw_caps', false);
            net.setting('cleared_in_session', null);
            buf.setting('mute_sound', false);
            buf.setting('alert_on', null);

            // Track that hydration itself does not emit setting.changed loops
            const bufChangedSpy = vi.fn();
            const netChangedSpy = vi.fn();
            s.$on('buffer.setting.changed', bufChangedSpy);
            s.$on('network.setting.changed', netChangedSpy);

            // 005 RPL_ISUPPORT NETWORK arrives
            net.isupportNetwork = 'libera.chat';
            s.$emit('network.isupport.network', { network: net, isupportNetwork: 'libera.chat' });
            await vi.advanceTimersByTimeAsync(0);

            // Hydration did NOT emit setting.changed events
            expect(bufChangedSpy).not.toHaveBeenCalled();
            expect(netChangedSpy).not.toHaveBeenCalled();

            // Stored keys merged, session-modified keys preserved (including null resets!)
            expect(net.settings.custom_net).toBe('from-storage');
            expect(net.settings.show_raw_caps).toBe(false);
            expect('cleared_in_session' in net.settings).toBe(false);

            expect(buf.settings.show_joinparts).toBe(false);
            expect(buf.settings.mute_sound).toBe(false);
            expect('alert_on' in buf.settings).toBe(false);

            // Merged settings were persisted under the normalized lowercase 005 key
            // and the stale mixed-case netsettings/bufsettings keys were cleaned up
            expect(storage.map.has('kiwi-state:netsettings:Libera.Chat')).toBe(false);
            expect(storage.map.has('kiwi-state:bufsettings:Libera.Chat')).toBe(false);

            const persistedNet = JSON.parse(storage.map.get('kiwi-state:netsettings:libera.chat'));
            expect(persistedNet).toEqual({
                show_raw_caps: false,
                custom_net: 'from-storage',
            });

            const persistedBuf = JSON.parse(storage.map.get('kiwi-state:bufsettings:libera.chat'));
            expect(persistedBuf['#kiwiirc']).toEqual({
                show_joinparts: false,
                mute_sound: false,
            });
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('cleans up mixed-case netsettings key on null reset and flushes pending buffer settings on immediate buffer.close', async() => {
        const storage = createMemoryStorage({
            'kiwi-state:netsettings:Libera.Chat': JSON.stringify({
                show_raw_caps: true,
            }),
        });

        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, null);

        try {
            p.watchStateForChanges();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.isupportNetwork = 'libera.chat';

            // Resetting network's only setting to null removes the old mixed-case key too
            net.setting('show_raw_caps', null);
            await vi.advanceTimersByTimeAsync(1000);
            expect(storage.map.has('kiwi-state:netsettings:Libera.Chat')).toBe(false);
            expect(storage.map.has('kiwi-state:netsettings:libera.chat')).toBe(false);

            // Toggling a buffer setting and immediately closing the buffer within debounce window must flush
            const buf = s.addBuffer(net.id, '#closing-soon');
            buf.setting('mute_sound', true);
            // Close immediately (0ms elapsed, well before 1000ms debounce)
            s.removeBuffer(buf);
            await vi.advanceTimersByTimeAsync(0);

            expect(storage.map.has('kiwi-state:bufsettings:libera.chat')).toBe(true);
            const savedBufMap = JSON.parse(storage.map.get('kiwi-state:bufsettings:libera.chat'));
            expect(savedBufMap['#closing-soon']).toEqual({ mute_sound: true });
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('removes buffer/network entries cleanly when settings are reset with null', async() => {
        const storage = createMemoryStorage();
        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, null);

        try {
            p.watchStateForChanges();
            const net = s.addNetwork('Net', 'me', { server: 'irc.example.com' });
            net.isupportNetwork = 'ExampleNet';
            const buf1 = s.addBuffer(net.id, '#one');
            const buf2 = s.addBuffer(net.id, '#two');

            buf1.setting('mute_sound', true);
            buf2.setting('show_joinparts', false);
            await vi.advanceTimersByTimeAsync(1000);

            expect(JSON.parse(storage.map.get('kiwi-state:bufsettings:examplenet'))).toEqual({
                '#one': { mute_sound: true },
                '#two': { show_joinparts: false },
            });

            // Reset #one's only setting -> deletes #one from stored map, keeps #two
            buf1.setting('mute_sound', null);
            await vi.advanceTimersByTimeAsync(1000);

            expect(JSON.parse(storage.map.get('kiwi-state:bufsettings:examplenet'))).toEqual({
                '#two': { show_joinparts: false },
            });

            // Reset #two's only setting -> removes the entire bufsettings key
            buf2.setting('show_joinparts', null);
            await vi.advanceTimersByTimeAsync(1000);

            expect(storage.map.has('kiwi-state:bufsettings:examplenet')).toBe(false);

            // Reset network's settings to empty -> removes netsettings key
            net.setting('show_raw_caps', true);
            await vi.advanceTimersByTimeAsync(1000);
            expect(storage.map.has('kiwi-state:netsettings:examplenet')).toBe(true);

            net.setting('show_raw_caps', null);
            await vi.advanceTimersByTimeAsync(1000);
            expect(storage.map.has('kiwi-state:netsettings:examplenet')).toBe(false);
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('hydrates stored buffer settings on buffer.rename', async() => {
        const storage = createMemoryStorage({
            'kiwi-state:bufsettings:libera.chat': JSON.stringify({
                '#target': { mute_sound: true },
            }),
        });

        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, null);

        try {
            p.watchStateForChanges();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.isupportNetwork = 'Libera.Chat';
            const buf = s.addBuffer(net.id, '#initial');

            expect(buf.settings.mute_sound).toBeUndefined();
            buf.rename('#Target');
            await vi.advanceTimersByTimeAsync(0);

            expect(buf.settings.mute_sound).toBe(true);
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('performs one-way migration from legacy monolithic kiwi-state blob when v2 keys are absent', async() => {
        const legacyBlob = {
            user_settings: {
                language: 'fr-fr',
                theme: 'Dark',
            },
            networks: [
                {
                    id: 1,
                    name: 'Libera',
                    connection: {
                        nick: 'legacyNick',
                        server: 'irc.libera.chat',
                        port: 6697,
                        tls: true,
                        path: '',
                        password: '',
                        direct: false,
                        encoding: 'utf8',
                        bncnetid: '',
                    },
                    auto_commands: '',
                    settings: { show_raw_caps: true },
                    username: '',
                    gecos: '',
                    password: '',
                    hidden: false,
                    is_bnc: false,
                    buffers: [
                        {
                            name: '*',
                            key: '',
                            enabled: true,
                            settings: {},
                            latest_messages: [],
                        },
                        {
                            name: '#KiwiIRC',
                            key: 'chanpass',
                            enabled: true,
                            settings: { mute_sound: true, show_joinparts: false },
                            latest_messages: [],
                        },
                    ],
                },
            ],
        };

        const storage = createMemoryStorage({
            'kiwi-state': JSON.stringify(legacyBlob),
        });

        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, null);

        try {
            await p.loadStateIfExists();

            // State imported cleanly (both networks AND global user_settings preserved!)
            expect(s.user_settings).toEqual({ language: 'fr-fr', theme: 'Dark' });
            expect(s.networks).toHaveLength(1);
            expect(s.networks[0].settings.show_raw_caps).toBe(true);
            const chan = s.getBufferByName(1, '#kiwiirc');
            expect(chan).toBeTruthy();
            expect(chan.settings).toEqual({ mute_sound: true, show_joinparts: false });

            // v2 keys were created from legacy blob
            expect(JSON.parse(storage.map.get('kiwi-state:global'))).toEqual({
                language: 'fr-fr',
                theme: 'Dark',
            });
            expect(JSON.parse(storage.map.get('kiwi-state:netsettings:irc.libera.chat'))).toEqual({
                show_raw_caps: true,
            });
            expect(JSON.parse(storage.map.get('kiwi-state:bufsettings:irc.libera.chat'))).toEqual({
                '#kiwiirc': { mute_sound: true, show_joinparts: false },
            });
            expect(storage.map.has('kiwi-state:networks')).toBe(true);

            // Second reload must read v2 keys and NOT re-migrate legacy blob
            storage.map.set('kiwi-state:global', JSON.stringify({ language: 'de-de' }));
            const s2 = state.create();
            const p2 = new StatePersistence('kiwi-state', s2, storage, null);
            try {
                await p2.loadStateIfExists();
                expect(s2.user_settings).toEqual({ language: 'de-de' });
            } finally {
                p2.stopWatchingState();
                s2._dispose();
            }
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('degrades gracefully on corrupt JSON and storage QuotaExceededError without crashing', async() => {
        const logger = vi.fn();
        logger.error = vi.fn();

        const storage = createMemoryStorage({
            'kiwi-state:global': '{not valid json',
            'kiwi-state:networks': '{{{broken',
            'kiwi-state:netsettings:irc.example.com': 'corrupt!',
            'kiwi-state:bufsettings:irc.example.com': '[[bad',
        });

        const s = state.create();
        const p = new StatePersistence('kiwi-state', s, storage, logger);

        try {
            await expect(p.loadStateIfExists()).resolves.toBeUndefined();
            expect(logger.error).toHaveBeenCalled();
            expect(s.networks).toHaveLength(0);

            const net = s.addNetwork('Net', 'me', { server: 'irc.example.com' });
            const buf = s.addBuffer(net.id, '#chan');
            await expect(p.hydrateNetworkSettings(net)).resolves.toBe(false);
            await expect(p.hydrateBufferSettings(buf)).resolves.toBe(false);

            // Simulate QuotaExceededError on set
            storage.set.mockRejectedValueOnce(new DOMException('Quota exceeded', 'QuotaExceededError'));
            await expect(p.saveGlobalSettings()).resolves.toBe(false);
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });

    it('clears all scopes on forgetState() and only requested scopes on forgetState(scopes)', async() => {
        const storage = createMemoryStorage({
            'kiwi-state': '{"legacy":true}',
            'kiwi-state:global': JSON.stringify({ language: 'fr-fr' }),
            'kiwi-state:networks': JSON.stringify({ networks: [] }),
            'kiwi-state:netsettings:libera.chat': JSON.stringify({ show_raw_caps: true }),
            'kiwi-state:bufsettings:libera.chat': JSON.stringify({ '#chat': { mute_sound: true } }),
            'kiwi-state:ignores:global': JSON.stringify([]),
            'kiwi-state:ignores:libera.chat': JSON.stringify([]),
            'unrelated-key': 'keep-me',
        });

        const s = state.create();
        const clearIgnores = vi.fn().mockResolvedValue(undefined);
        const setStorage = vi.fn();
        const loadIgnores = vi.fn().mockResolvedValue(undefined);
        const loadNetworkIgnores = vi.fn().mockResolvedValue(undefined);
        s.ignores = { setStorage, loadIgnores, loadNetworkIgnores, clearIgnores };

        const p = new StatePersistence('kiwi-state', s, storage, null);
        expect(setStorage).toHaveBeenCalledWith(storage, 'kiwi-state');

        try {
            await p.loadStateIfExists();
            expect(loadIgnores).toHaveBeenCalledTimes(1);

            // Scoped forget: only global
            await p.forgetState('global');
            expect(storage.map.has('kiwi-state:global')).toBe(false);
            expect(s.user_settings).toEqual({});
            expect(storage.map.has('kiwi-state:networks')).toBe(true);
            expect(storage.map.has('kiwi-state:bufsettings:libera.chat')).toBe(true);
            expect(clearIgnores).not.toHaveBeenCalled();

            // Scoped forget: array of bufferSettings + networkSettings
            await p.forgetState(['bufferSettings', 'networkSettings']);
            expect(storage.map.has('kiwi-state:bufsettings:libera.chat')).toBe(false);
            expect(storage.map.has('kiwi-state:netsettings:libera.chat')).toBe(false);
            expect(storage.map.has('kiwi-state:networks')).toBe(true);
            expect(storage.map.has('kiwi-state:ignores:global')).toBe(true);

            // Scoped forget: ignores
            await p.forgetState('ignores');
            expect(storage.map.has('kiwi-state:ignores:global')).toBe(false);
            expect(storage.map.has('kiwi-state:ignores:libera.chat')).toBe(false);
            expect(clearIgnores).toHaveBeenCalledTimes(1);

            // Re-seed all keys and run full forgetState()
            storage.map.set('kiwi-state:global', '{"language":"de-de"}');
            storage.map.set('kiwi-state:netsettings:libera.chat', '{"a":1}');
            storage.map.set('kiwi-state:bufsettings:libera.chat', '{"#a":{"mute_sound":true}}');
            storage.map.set('kiwi-state:ignores:global', '[]');
            s.addNetwork('Net', 'me', { server: 'irc.example.com' });

            await p.forgetState();
            expect(s.networks).toHaveLength(0);
            expect(storage.map.has('kiwi-state')).toBe(false);
            expect(storage.map.has('kiwi-state:global')).toBe(false);
            expect(storage.map.has('kiwi-state:networks')).toBe(false);
            expect(storage.map.has('kiwi-state:netsettings:libera.chat')).toBe(false);
            expect(storage.map.has('kiwi-state:bufsettings:libera.chat')).toBe(false);
            expect(storage.map.has('kiwi-state:ignores:global')).toBe(false);
            expect(storage.map.get('unrelated-key')).toBe('keep-me');
            expect(clearIgnores).toHaveBeenCalledTimes(2);
        } finally {
            p.stopWatchingState();
            s._dispose();
        }
    });
});
