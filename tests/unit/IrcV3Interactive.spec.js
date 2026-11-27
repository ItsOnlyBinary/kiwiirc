import { computed, effectScope } from 'vue';
import Irc from 'irc-framework';
import state from '@/libs/state';
import Message from '@/libs/Message';
import {
    formatReadMarkerTimestamp,
    parseMarkRead,
    parseRedact,
    parseReaction,
    normaliseBatchType,
    isCollapsedBatchEvent
} from '@/libs/ircv3';

function flushRaf() {
    return new Promise((resolve) => {
        window.requestAnimationFrame(() => resolve());
    });
}

describe('IRCv3 Interactive Features (Plan 08)', () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    describe('draft/read-marker (MARKREAD)', () => {
        it('supports formatReadMarkerTimestamp and parseMarkRead helpers', () => {
            expect(formatReadMarkerTimestamp('*')).toBe('');
            expect(formatReadMarkerTimestamp(null)).toBe('');
            expect(formatReadMarkerTimestamp(undefined)).toBe('');
            expect(formatReadMarkerTimestamp('')).toBe('');
            expect(formatReadMarkerTimestamp('   ')).toBe('');
            expect(formatReadMarkerTimestamp('timestamp=*')).toBe('');
            expect(formatReadMarkerTimestamp(0)).toBe('');
            expect(formatReadMarkerTimestamp(-100)).toBe('');
            expect(formatReadMarkerTimestamp(NaN)).toBe('');
            expect(formatReadMarkerTimestamp(new Date('invalid'))).toBe('');
            expect(formatReadMarkerTimestamp('not-a-date')).toBe('');

            const iso = '2026-11-27T15:30:45.123Z';
            expect(formatReadMarkerTimestamp(iso)).toBe(iso);
            expect(formatReadMarkerTimestamp(`timestamp=${iso}`)).toBe(iso);
            expect(formatReadMarkerTimestamp(new Date(iso))).toBe(iso);
            expect(formatReadMarkerTimestamp(Date.parse(iso))).toBe(iso);

            expect(parseMarkRead(null)).toBeNull();
            expect(parseMarkRead({ params: [] })).toBeNull();
            expect(parseMarkRead({ params: ['#kiwi'] })).toBeNull();
            expect(parseMarkRead({ params: ['#kiwi', 'timestamp=not-a-date'] })).toBeNull();

            const unsetPayload = parseMarkRead({
                params: ['#kiwi', '*'],
                tags: { time: iso },
            });
            expect(unsetPayload).toEqual({
                target: '#kiwi',
                timestamp: '*',
                time: null,
                tags: { time: iso },
            });

            const validPayload = parseMarkRead({
                params: ['#kiwi', `timestamp=${iso}`],
                tags: {},
            });
            expect(validPayload).toEqual({
                target: '#kiwi',
                timestamp: iso,
                time: Date.parse(iso),
                tags: {},
            });
        });

        it('never sends * as timestamp and supports get/set when draft/read-marker cap is enabled', () => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;

            const rawCalls = [];
            vi.spyOn(client, 'raw').mockImplementation((...args) => {
                rawCalls.push(args);
            });

            // Disabled by default when cap is not enabled
            expect(client.readMarker.isSupported()).toBe(false);
            expect(client.readMarker.get('#kiwi')).toBe(false);
            expect(client.readMarker.set('#kiwi', '2026-11-27T15:00:00.000Z')).toBe(false);
            expect(rawCalls).toHaveLength(0);

            // Enable draft/read-marker cap
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'draft/read-marker');
            expect(client.readMarker.isSupported()).toBe(true);

            // Client MUST NEVER send * or invalid timestamps
            expect(client.readMarker.set('#kiwi', '*')).toBe(false);
            expect(client.readMarker.set('#kiwi', 'timestamp=*')).toBe(false);
            expect(client.readMarker.set('#kiwi', null)).toBe(false);
            expect(client.readMarker.set('#kiwi', 0)).toBe(false);
            expect(client.readMarker.set('#kiwi', 'invalid-date')).toBe(false);
            expect(client.readMarker.set('', '2026-11-27T15:00:00.000Z')).toBe(false);
            expect(rawCalls).toHaveLength(0);

            // Valid get(target)
            expect(client.readMarker.get('#kiwi')).toBe(true);
            expect(rawCalls).toHaveLength(1);
            expect(rawCalls[0]).toEqual(['MARKREAD', '#kiwi']);

            // Valid set(target, dateOrIso)
            const iso = '2026-11-27T15:00:00.000Z';
            expect(client.readMarker.set('#kiwi', iso)).toBe(true);
            expect(rawCalls).toHaveLength(2);
            expect(rawCalls[1]).toEqual(['MARKREAD', '#kiwi', `timestamp=${iso}`]);

            s._dispose();
        });

        it('syncs MARKREAD from buffer.markAsRead(false) using latest message time tag and deduplicates via remote_last_read', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'draft/read-marker');
            const rawCalls = [];
            vi.spyOn(client, 'raw').mockImplementation((...args) => {
                rawCalls.push(args);
            });

            const chan = s.addBuffer(net.id, '#general');

            // No messages with server time tag yet -> markAsRead(false) should not send MARKREAD
            chan.markAsRead(false);
            expect(rawCalls).toHaveLength(0);

            // Receive two messages with server time tags
            const t1 = '2026-11-27T16:00:00.000Z';
            const t2 = '2026-11-27T16:05:00.000Z';
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'example.org',
                target: '#general',
                message: 'first message',
                type: 'privmsg',
                time: Date.parse(t1),
                tags: { time: t1, msgid: 'm1' },
            }, client], () => {});
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'bob',
                ident: 'bob',
                hostname: 'example.org',
                target: '#general',
                message: 'second message',
                type: 'privmsg',
                time: Date.parse(t2),
                tags: { time: t2, msgid: 'm2' },
            }, client], () => {});
            await flushRaf();

            chan.markAsRead(false);
            expect(rawCalls).toHaveLength(1);
            expect(rawCalls[0]).toEqual(['MARKREAD', '#general', `timestamp=${t2}`]);
            expect(chan.remote_last_read).toBe(Date.parse(t2));

            // Calling markAsRead(false) again without newer messages is deduplicated
            chan.markAsRead(false);
            expect(rawCalls).toHaveLength(1);

            s._dispose();
        });

        it('updates buffer.last_read monotonically on incoming MARKREAD, ignores *, and clears unread/highlight flags', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chan = s.addBuffer(net.id, '#chat');
            chan.isVisible = false;

            const t1 = '2026-11-27T17:00:00.000Z';
            const t2 = '2026-11-27T17:05:00.000Z';
            const t3 = '2026-11-27T17:10:00.000Z';

            // Add 2 unread messages (one with highlight)
            s.addMessage(chan, {
                time: Date.parse(t1),
                server_time: Date.parse(t1),
                nick: 'alice',
                message: 'hello me!',
                type: 'privmsg',
                tags: { time: t1, msgid: 'msg-1' },
            });
            s.addMessage(chan, {
                time: Date.parse(t3),
                server_time: Date.parse(t3),
                nick: 'bob',
                message: 'later message',
                type: 'privmsg',
                tags: { time: t3, msgid: 'msg-2' },
            });
            await flushRaf();

            expect(chan.flag('unread')).toBe(2);
            expect(chan.flag('highlight')).toBe(true);

            // Incoming MARKREAD at t2 marks msg-1 (at t1) as read, leaving msg-2 (at t3) unread and clearing highlight
            const markReadT2 = new Irc.Message('MARKREAD', '#chat', `timestamp=${t2}`);
            client.raw_middleware.handle([
                'MARKREAD',
                markReadT2,
                `:server MARKREAD #chat timestamp=${t2}`,
                client,
            ], () => {});

            expect(chan.last_read).toBe(Date.parse(t2));
            expect(chan.remote_last_read).toBe(Date.parse(t2));
            expect(chan.flag('unread')).toBe(1);
            expect(chan.flag('highlight')).toBe(false);

            // Incoming MARKREAD with older timestamp t1 MUST NOT move last_read backward
            const markReadT1 = new Irc.Message('MARKREAD', '#chat', `timestamp=${t1}`);
            client.raw_middleware.handle([
                'MARKREAD',
                markReadT1,
                `:server MARKREAD #chat timestamp=${t1}`,
                client,
            ], () => {});
            expect(chan.last_read).toBe(Date.parse(t2));
            expect(chan.remote_last_read).toBe(Date.parse(t2));

            // Incoming MARKREAD #chat * (unset) MUST NOT clobber positive buffer.last_read
            const markReadStar = new Irc.Message('MARKREAD', '#chat', '*');
            client.raw_middleware.handle([
                'MARKREAD',
                markReadStar,
                ':server MARKREAD #chat *',
                client,
            ], () => {});
            expect(chan.last_read).toBe(Date.parse(t2));
            expect(chan.flag('unread')).toBe(1);

            // Incoming MARKREAD at t3 clears remaining unread counter
            const markReadT3 = new Irc.Message('MARKREAD', '#chat', `timestamp=${t3}`);
            client.raw_middleware.handle([
                'MARKREAD',
                markReadT3,
                `:server MARKREAD #chat timestamp=${t3}`,
                client,
            ], () => {});
            expect(chan.last_read).toBe(Date.parse(t3));
            expect(chan.flag('unread')).toBe(0);
            expect(chan.flag('highlight')).toBe(false);

            s._dispose();
        });
    });

    describe('draft/message-redaction (REDACT)', () => {
        it('sends 2-parameter REDACT without default reason when reason is omitted, and 3-parameter REDACT when given', () => {
            expect(parseRedact(null)).toBeNull();
            expect(parseRedact({ params: ['#dev'] })).toBeNull();
            expect(parseRedact({
                nick: 'alice',
                ident: 'a',
                hostname: 'h',
                params: ['#dev', 'msg-1', 'typo'],
                tags: { time: '2026-11-27T18:00:00.000Z' },
            })).toEqual({
                nick: 'alice',
                ident: 'a',
                hostname: 'h',
                target: '#dev',
                msgid: 'msg-1',
                reason: 'typo',
                time: Date.parse('2026-11-27T18:00:00.000Z'),
                tags: { time: '2026-11-27T18:00:00.000Z' },
                batch: null,
            });
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;

            const sentRaw = [];
            vi.spyOn(client, 'raw').mockImplementation((msg) => {
                sentRaw.push(msg);
            });

            client.network.cap.available = new Set(['draft/message-redaction', 'message-tags']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => (
                ['draft/message-redaction', 'message-tags'].includes(cap)
            ));

            expect(client.redaction.isSupported()).toBe(true);

            const chan = s.addBuffer(net.id, '#dev');

            // Without reason -> 2 params only: REDACT #dev msg-100
            expect(chan.redactMessage('msg-100')).toBe(true);
            expect(sentRaw).toHaveLength(1);
            expect(sentRaw[0]).toBeInstanceOf(Irc.Message);
            expect(sentRaw[0].command).toBe('REDACT');
            expect(sentRaw[0].params).toEqual(['#dev', 'msg-100']);

            // Empty string reason -> also 2 params (never send trailing empty reason)
            expect(chan.redactMessage('msg-101', '')).toBe(true);
            expect(sentRaw).toHaveLength(2);
            expect(sentRaw[1].params).toEqual(['#dev', 'msg-101']);

            // With explicit reason -> 3 params: REDACT #dev msg-102 : accidental leak
            expect(chan.redactMessage('msg-102', 'accidental leak')).toBe(true);
            expect(sentRaw).toHaveLength(3);
            expect(sentRaw[2].params).toEqual(['#dev', 'msg-102', 'accidental leak']);

            s._dispose();
        });

        it('ignores REDACT for unknown msgids or msgids belonging to a different buffer, and redacts matching message in-place', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chanA = s.addBuffer(net.id, '#chan-a');
            const chanB = s.addBuffer(net.id, '#chan-b');

            s.addMessage(chanA, {
                time: 1764250000000,
                nick: 'alice',
                message: 'secret in chan A https://example.com',
                type: 'privmsg',
                tags: { msgid: 'msgid-chan-a' },
            });
            s.addMessage(chanB, {
                time: 1764250001000,
                nick: 'bob',
                message: 'message in chan B',
                type: 'privmsg',
                tags: { msgid: 'msgid-chan-b' },
            });
            await flushRaf();

            const msgA = chanA.getMessageById('msgid-chan-a');
            const msgB = chanB.getMessageById('msgid-chan-b');
            expect(msgA).toBeTruthy();
            expect(msgB).toBeTruthy();

            // Simulate pre-rendered HTML and embed payload on msgA
            msgA.html = '<span>secret in chan A</span>';
            msgA.blocks = [{ type: 'text', content: 'secret in chan A' }];
            msgA.mentioned_urls = ['https://example.com'];
            msgA.embed.payload = 'https://example.com';
            msgA.hasRendered = true;

            // 1. Cross-channel REDACT attempting to redact #chan-a's msgid via #chan-b MUST be ignored!
            const crossRedact = new Irc.Message('REDACT', '#chan-b', 'msgid-chan-a', 'spoof');
            crossRedact.nick = 'mallory';
            client.raw_middleware.handle([
                'REDACT',
                crossRedact,
                ':mallory!m@host REDACT #chan-b msgid-chan-a :spoof',
                client,
            ], () => {});

            expect(msgA.redacted).toBeNull();
            expect(msgA.message).toBe('secret in chan A https://example.com');
            expect(msgA.embed.payload).toBe('https://example.com');

            // 2. REDACT on #chan-a for unknown msgid is ignored safely
            const unknownRedact = new Irc.Message('REDACT', '#chan-a', 'non-existent-id');
            unknownRedact.nick = 'alice';
            client.raw_middleware.handle([
                'REDACT',
                unknownRedact,
                ':alice!a@host REDACT #chan-a non-existent-id',
                client,
            ], () => {});
            expect(msgA.redacted).toBeNull();

            // 3. Valid REDACT on #chan-a for msgid-chan-a updates msgA in-place and clears content/html/embed
            const validRedact = new Irc.Message('REDACT', '#chan-a', 'msgid-chan-a', 'posted wrong link');
            validRedact.nick = 'alice';
            validRedact.tags = { time: '2026-11-27T18:00:00.000Z' };
            client.raw_middleware.handle([
                'REDACT',
                validRedact,
                '@time=2026-11-27T18:00:00.000Z :alice!a@host REDACT #chan-a msgid-chan-a :posted wrong link',
                client,
            ], () => {});

            expect(msgA.redacted).toEqual({
                by: 'alice',
                reason: 'posted wrong link',
                time: Date.parse('2026-11-27T18:00:00.000Z'),
            });
            expect(msgA.message).toBe('');
            expect(msgA.html).toBe('');
            expect(msgA.blocks).toEqual([]);
            expect(msgA.mentioned_urls).toEqual([]);
            expect(msgA.embed.payload).toBeNull();

            s._dispose();
        });

        it('handles REDACT inside a chathistory batch and redacts reaction TAGMSGs by undoing the reaction', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chan = s.addBuffer(net.id, '#history');

            // Replay a chathistory batch containing a message and a REDACT for that message
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: '#history',
                message: 'will be redacted in batch',
                type: 'privmsg',
                time: 1764251000000,
                tags: { msgid: 'hist-msg-1', batch: 'ch1' },
                batch: { id: 'ch1', type: 'chathistory', params: ['#history'] },
            }, client], () => {});

            client.parsed_middleware.handle(['redact', {
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: '#history',
                msgid: 'hist-msg-1',
                reason: 'deleted in history',
                time: 1764251005000,
                tags: { batch: 'ch1' },
                batch: { id: 'ch1', type: 'chathistory', params: ['#history'] },
            }, client], () => {});

            // Also add a live message, apply a reaction TAGMSG with its own msgid, then REDACT the reaction's msgid
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'bob',
                ident: 'bob',
                hostname: 'host',
                target: '#history',
                message: 'react to me',
                type: 'privmsg',
                time: 1764251010000,
                tags: { msgid: 'hist-msg-2' },
            }, client], () => {});

            client.parsed_middleware.handle(['tagmsg', {
                nick: 'carol',
                ident: 'carol',
                hostname: 'host',
                target: '#history',
                time: 1764251012000,
                tags: {
                    'msgid': 'react-tagmsg-99',
                    '+reply': 'hist-msg-2',
                    '+draft/react': '🔥',
                },
            }, client], () => {});
            await flushRaf();

            const msg1 = chan.getMessageById('hist-msg-1');
            const msg2 = chan.getMessageById('hist-msg-2');
            expect(msg1.redacted).toEqual({
                by: 'alice',
                reason: 'deleted in history',
                time: 1764251005000,
            });
            expect(msg1.message).toBe('');
            expect(msg2.reactions['🔥']).toEqual({
                count: 1,
                nicks: ['carol'],
                selfReacted: false,
            });

            // Now REDACT the reaction TAGMSG's msgid -> removes carol's 🔥 reaction from msg2
            const redactReaction = new Irc.Message('REDACT', '#history', 'react-tagmsg-99');
            redactReaction.nick = 'carol';
            client.raw_middleware.handle([
                'REDACT',
                redactReaction,
                ':carol!c@host REDACT #history react-tagmsg-99',
                client,
            ], () => {});

            expect(msg2.reactions['🔥']).toBeUndefined();

            s._dispose();
        });
    });

    describe('+reply & +draft/channel-context', () => {
        it('sends +reply via buffer.replyToMessage and resolves parent message in O(1) via buffer.getMessageById', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const sentSay = [];
            vi.spyOn(client, 'say').mockImplementation((target, text, tags) => {
                sentSay.push({ target, text, tags });
            });

            const chan = s.addBuffer(net.id, '#kiwi');

            s.addMessage(chan, {
                time: 1764252000000,
                nick: 'alice',
                message: 'parent message',
                type: 'privmsg',
                tags: { msgid: 'parent-42' },
            });

            // getMessageById resolves even before flushRaf
            const parentMsg = chan.getMessageById('parent-42');
            expect(parentMsg).toBeTruthy();
            expect(parentMsg.msgid).toBe('parent-42');

            chan.replyToMessage('parent-42', 'here is my reply');
            await flushRaf();

            expect(sentSay).toHaveLength(1);
            expect(sentSay[0]).toEqual({
                target: '#kiwi',
                text: 'here is my reply',
                tags: { '+reply': 'parent-42' },
            });

            // Incoming reply message populates message.replyTo
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'bob',
                ident: 'bob',
                hostname: 'host',
                target: '#kiwi',
                message: 'bob replying to alice',
                type: 'privmsg',
                time: 1764252005000,
                tags: {
                    'msgid': 'reply-43',
                    '+reply': 'parent-42',
                },
            }, client], () => {});
            await flushRaf();

            const replyMsg = chan.getMessageById('reply-43');
            expect(replyMsg).toBeTruthy();
            expect(replyMsg.replyTo).toBe('parent-42');
            expect(chan.getMessageById(replyMsg.replyTo)).toBe(parentMsg);

            s._dispose();
        });

        it('accepts +draft/channel-context only on private PRIVMSG/NOTICE with a valid channel name and ignores on channel targets or unprefixed tag', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chan = s.addBuffer(net.id, '#general');
            const pmAlice = s.addBuffer(net.id, 'alice');

            // 1. Valid +draft/channel-context on a private message to user 'me'
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: 'me',
                message: 'continuing from #general',
                type: 'privmsg',
                time: 1764253000000,
                tags: {
                    'msgid': 'pm-1',
                    '+draft/channel-context': '#general',
                },
            }, client], () => {});

            // 2. +draft/channel-context on a channel message MUST be ignored (channelContext = null)
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: '#general',
                message: 'in a channel',
                type: 'privmsg',
                time: 1764253001000,
                tags: {
                    'msgid': 'chan-1',
                    '+draft/channel-context': '#other',
                },
            }, client], () => {});

            // 3. Invalid channel name in +draft/channel-context on PM MUST be ignored
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: 'me',
                message: 'invalid channel context value',
                type: 'privmsg',
                time: 1764253002000,
                tags: {
                    'msgid': 'pm-2',
                    '+draft/channel-context': 'notachannel',
                },
            }, client], () => {});

            // 4. Unprefixed +channel-context MUST be ignored per spec
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'alice',
                ident: 'alice',
                hostname: 'host',
                target: 'me',
                message: 'unprefixed tag',
                type: 'privmsg',
                time: 1764253003000,
                tags: {
                    'msgid': 'pm-3',
                    '+channel-context': '#general',
                },
            }, client], () => {});

            await flushRaf();

            expect(pmAlice.getMessageById('pm-1').channelContext).toBe('#general');
            expect(chan.getMessageById('chan-1').channelContext).toBeNull();
            expect(pmAlice.getMessageById('pm-2').channelContext).toBeNull();
            expect(pmAlice.getMessageById('pm-3').channelContext).toBeNull();

            // Also verify direct Message constructor enforcement
            const directChanMsg = new Message({
                nick: 'alice',
                target: '#general',
                message: 'direct',
                tags: { '+draft/channel-context': '#other' },
            });
            expect(directChanMsg.channelContext).toBeNull();

            const directUnprefixedMsg = new Message({
                nick: 'alice',
                target: 'me',
                message: 'direct',
                tags: { '+channel-context': '#general' },
            });
            expect(directUnprefixedMsg.channelContext).toBeNull();

            s._dispose();
        });
    });

    describe('+draft/react & +draft/unreact', () => {
        it('validates reaction events with parseReaction and rejects missing +reply, empty value, or dual react+unreact tags', () => {
            expect(parseReaction(null)).toBeNull();
            expect(parseReaction({ nick: 'alice', tags: {} })).toBeNull();

            // Missing +reply
            expect(parseReaction({
                nick: 'alice',
                target: '#kiwi',
                tags: { '+draft/react': '👍' },
            })).toBeNull();

            // Empty reaction value
            expect(parseReaction({
                nick: 'alice',
                target: '#kiwi',
                tags: { '+reply': 'msg-1', '+draft/react': '' },
            })).toBeNull();

            // Both +draft/react and +draft/unreact present on the same message -> spec violation, must return null
            expect(parseReaction({
                nick: 'alice',
                target: '#kiwi',
                tags: {
                    '+reply': 'msg-1',
                    '+draft/react': '👍',
                    '+draft/unreact': '👍',
                },
            })).toBeNull();

            // Valid react
            expect(parseReaction({
                nick: 'alice',
                ident: 'a',
                hostname: 'h',
                target: '#kiwi',
                time: 12345,
                tags: {
                    '+reply': 'msg-1',
                    '+draft/react': '🎉',
                },
            })).toEqual({
                type: 'react',
                target: '#kiwi',
                msgid: 'msg-1',
                reaction: '🎉',
                nick: 'alice',
                ident: 'a',
                hostname: 'h',
                time: 12345,
                tags: {
                    '+reply': 'msg-1',
                    '+draft/react': '🎉',
                },
                batch: null,
            });

            // Valid unreact with +draft/reply fallback
            expect(parseReaction({
                nick: 'bob',
                target: '#kiwi',
                tags: {
                    '+draft/reply': 'msg-1',
                    '+draft/unreact': '🎉',
                },
            })).toMatchObject({
                type: 'unreact',
                target: '#kiwi',
                msgid: 'msg-1',
                reaction: '🎉',
                nick: 'bob',
            });
        });

        it('aggregates, deduplicates, and removes reactions reactively via TAGMSG and buffer.reactToMessage / unreactToMessage', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'message-tags');
            const sentTagmsgs = [];
            vi.spyOn(client, 'tagmsg').mockImplementation((target, tags) => {
                sentTagmsgs.push({ target, tags });
            });

            const chan = s.addBuffer(net.id, '#reactions');
            s.addMessage(chan, {
                time: 1764254000000,
                nick: 'alice',
                message: 'ship it!',
                type: 'privmsg',
                tags: { msgid: 'msg-ship' },
            });
            await flushRaf();

            const targetMsg = chan.getMessageById('msg-ship');
            expect(targetMsg).toBeTruthy();

            // Track reactivity via computed inside effectScope
            const scope = effectScope();
            let thumbsSummary = '';
            scope.run(() => {
                const comp = computed(() => {
                    const entry = targetMsg.reactions['👍'];
                    if (!entry) {
                        return 'none';
                    }
                    return `${entry.count}:${entry.nicks.join(',')}:${entry.selfReacted}`;
                });

                thumbsSummary = comp.value;
                expect(thumbsSummary).toBe('none');

                // 1. Optimistic self reaction via buffer.reactToMessage
                expect(chan.reactToMessage('msg-ship', '👍')).toBe(true);
                expect(sentTagmsgs).toHaveLength(1);
                expect(sentTagmsgs[0]).toEqual({
                    target: '#reactions',
                    tags: { '+reply': 'msg-ship', '+draft/react': '👍' },
                });
                expect(comp.value).toBe('1:me:true');

                // 2. Server echo of our own reaction arrives (different casing 'Me') -> deduplicated!
                client.parsed_middleware.handle(['tagmsg', {
                    nick: 'Me',
                    ident: 'me',
                    hostname: 'host',
                    target: '#reactions',
                    tags: { '+reply': 'msg-ship', '+draft/react': '👍' },
                }, client], () => {});
                expect(comp.value).toBe('1:me:true');

                // 3. Another user reacts with the same emoji
                client.parsed_middleware.handle(['tagmsg', {
                    nick: 'bob',
                    ident: 'bob',
                    hostname: 'host',
                    target: '#reactions',
                    tags: { '+reply': 'msg-ship', '+draft/react': '👍' },
                }, client], () => {});
                expect(comp.value).toBe('2:me,bob:true');

                // 4. Malformed reaction with both +draft/react and +draft/unreact is ignored
                client.parsed_middleware.handle(['tagmsg', {
                    nick: 'mallory',
                    ident: 'm',
                    hostname: 'host',
                    target: '#reactions',
                    tags: {
                        '+reply': 'msg-ship',
                        '+draft/react': '👍',
                        '+draft/unreact': '👍',
                    },
                }, client], () => {});
                expect(comp.value).toBe('2:me,bob:true');

                // 5. Optimistic self unreact via buffer.unreactToMessage
                expect(chan.unreactToMessage('msg-ship', '👍')).toBe(true);
                expect(sentTagmsgs).toHaveLength(2);
                expect(sentTagmsgs[1]).toEqual({
                    target: '#reactions',
                    tags: { '+reply': 'msg-ship', '+draft/unreact': '👍' },
                });
                expect(comp.value).toBe('1:bob:false');

                // 6. Bob unreacts -> reaction key is deleted cleanly when count hits 0
                client.parsed_middleware.handle(['tagmsg', {
                    nick: 'BOB',
                    ident: 'bob',
                    hostname: 'host',
                    target: '#reactions',
                    tags: { '+reply': 'msg-ship', '+draft/unreact': '👍' },
                }, client], () => {});
                expect(comp.value).toBe('none');
                expect(targetMsg.reactions['👍']).toBeUndefined();
            });
            scope.stop();

            s._dispose();
        });
    });

    describe('netsplit & netjoin batch collapsing', () => {
        it('collapses QUIT events inside a netsplit batch into a single summary message per affected channel while updating user presence', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            // Ensure join/part traffic messages are not hidden
            s.setting('skipHiddenMessages', false);

            const chan1 = s.addBuffer(net.id, '#chan1');
            const chan2 = s.addBuffer(net.id, '#chan2');

            // Populate users across channels: alice & bob in #chan1, bob & carol in #chan2
            s.addUserToBuffer(chan1, { nick: 'alice', username: 'a', host: 'h' });
            s.addUserToBuffer(chan1, { nick: 'bob', username: 'b', host: 'h' });
            s.addUserToBuffer(chan2, { nick: 'bob', username: 'b', host: 'h' });
            s.addUserToBuffer(chan2, { nick: 'carol', username: 'c', host: 'h' });
            await flushRaf();

            expect(chan1.hasNick('alice')).toBe(true);
            expect(chan1.hasNick('bob')).toBe(true);
            expect(chan2.hasNick('bob')).toBe(true);
            expect(chan2.hasNick('carol')).toBe(true);

            // Start netsplit batch
            const batchMeta = {
                id: 'ns1',
                type: 'netsplit',
                params: ['hub.irc.org', 'leaf.irc.org'],
            };
            client.parsed_middleware.handle(['batch start', batchMeta, client], () => {});

            // 3 users quit inside the netsplit batch
            ['alice', 'bob', 'carol'].forEach((nick) => {
                client.parsed_middleware.handle(['quit', {
                    nick,
                    ident: nick,
                    hostname: 'host',
                    message: 'hub.irc.org leaf.irc.org',
                    time: 1764255000000,
                    batch: batchMeta,
                }, client], () => {});
            });

            // Before batch end, individual quit rows must have been suppressed, and users removed
            expect(chan1.hasNick('alice')).toBe(false);
            expect(chan1.hasNick('bob')).toBe(false);
            expect(chan2.hasNick('bob')).toBe(false);
            expect(chan2.hasNick('carol')).toBe(false);
            expect(chan1.getMessages()).toHaveLength(0);
            expect(chan2.getMessages()).toHaveLength(0);

            // End netsplit batch -> emits single summary message per affected channel
            client.parsed_middleware.handle(['batch end', batchMeta, client], () => {});
            await flushRaf();

            expect(chan1.getMessages()).toHaveLength(1);
            const msg1 = chan1.getMessages()[0];
            expect(msg1.type).toBe('traffic');
            expect(msg1.type_extra).toBe('netsplit');
            expect(msg1.servers).toEqual(['hub.irc.org', 'leaf.irc.org']);
            expect(msg1.nicks).toEqual(['alice', 'bob']);
            expect(msg1.message).toContain('Netsplit (hub.irc.org <-> leaf.irc.org): 2 users quit (alice, bob)');

            expect(chan2.getMessages()).toHaveLength(1);
            const msg2 = chan2.getMessages()[0];
            expect(msg2.type).toBe('traffic');
            expect(msg2.type_extra).toBe('netsplit');
            expect(msg2.servers).toEqual(['hub.irc.org', 'leaf.irc.org']);
            expect(msg2.nicks).toEqual(['bob', 'carol']);
            expect(msg2.message).toContain('Netsplit (hub.irc.org <-> leaf.irc.org): 2 users quit (bob, carol)');

            s._dispose();
        });

        it('collapses JOIN events inside a netjoin (and uppercase NETJOIN) batch into a single summary message per channel', async() => {
            expect(normaliseBatchType('NETSPLIT')).toBe('netsplit');
            expect(normaliseBatchType({ type: 'NETJOIN' })).toBe('netjoin');
            expect(isCollapsedBatchEvent({ batch: { type: 'NETSPLIT' } }, 'netsplit')).toBe(true);
            expect(isCollapsedBatchEvent({ batch: { type: 'NETJOIN' } }, 'netjoin')).toBe(true);

            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            s.setting('skipHiddenMessages', false);

            const chan1 = s.addBuffer(net.id, '#chan1');
            const chan2 = s.addBuffer(net.id, '#chan2');

            // Test uppercase NETJOIN batch type compatibility per spec errata
            const batchMeta = {
                id: 'nj1',
                type: 'NETJOIN',
                params: ['hub.irc.org', 'leaf.irc.org'],
            };
            client.parsed_middleware.handle(['batch start', batchMeta, client], () => {});

            const joins = [
                { nick: 'alice', channel: '#chan1' },
                { nick: 'bob', channel: '#chan1' },
                { nick: 'bob', channel: '#chan2' },
            ];
            joins.forEach(({ nick, channel }) => {
                client.parsed_middleware.handle(['join', {
                    nick,
                    ident: nick,
                    hostname: 'host',
                    gecos: nick,
                    channel,
                    time: 1764255010000,
                    batch: batchMeta,
                }, client], () => {});
            });

            // Individual join messages are suppressed while users are added to channel userlists
            expect(chan1.getMessages()).toHaveLength(0);
            expect(chan2.getMessages()).toHaveLength(0);

            client.parsed_middleware.handle(['batch end', batchMeta, client], () => {});
            await flushRaf();

            expect(chan1.hasNick('alice')).toBe(true);
            expect(chan1.hasNick('bob')).toBe(true);
            expect(chan2.hasNick('bob')).toBe(true);

            expect(chan1.getMessages()).toHaveLength(1);
            const msg1 = chan1.getMessages()[0];
            expect(msg1.type).toBe('traffic');
            expect(msg1.type_extra).toBe('netjoin');
            expect(msg1.servers).toEqual(['hub.irc.org', 'leaf.irc.org']);
            expect(msg1.nicks).toEqual(['alice', 'bob']);
            expect(msg1.message).toContain('Netjoin (hub.irc.org <-> leaf.irc.org): 2 users joined (alice, bob)');

            expect(chan2.getMessages()).toHaveLength(1);
            const msg2 = chan2.getMessages()[0];
            expect(msg2.type).toBe('traffic');
            expect(msg2.type_extra).toBe('netjoin');
            expect(msg2.servers).toEqual(['hub.irc.org', 'leaf.irc.org']);
            expect(msg2.nicks).toEqual(['bob']);
            expect(msg2.message).toContain('Netjoin (hub.irc.org <-> leaf.irc.org): 1 user joined (bob)');

            s._dispose();
        });
    });
});
