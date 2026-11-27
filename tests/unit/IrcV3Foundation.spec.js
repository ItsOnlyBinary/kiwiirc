import { computed, effectScope, isReactive } from 'vue';
import Irc from 'irc-framework';
import state from '@/libs/state';
import Message from '@/libs/Message';
import InputHandler from '@/libs/InputHandler';
import {
    registerIrcV3Middlewares,
    validateNetworkIconUrl,
    hasBotTag,
    splitUtf8Lines,
    utf8ByteLength,
    sendTaggedAction,
    standardRepliesMiddleware,
    parseStandardReply,
    labeledResponseMiddleware,
    echoMessageMiddleware,
    postConnectSaslMiddleware
} from '@/libs/ircv3';

function flushRaf() {
    return new Promise((resolve) => {
        window.requestAnimationFrame(() => resolve());
    });
}

describe('IRCv3 Protocol Foundation (Plan 07)', () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    describe('Message model IRCv3 metadata & reactivity', () => {
        it('keeps Message instance markRaw while exposing targeted reactive IRCv3 fields', () => {
            const msg = new Message({
                nick: 'alice',
                message: 'hello world',
                type: 'privmsg',
                tags: {
                    'msgid': 'srv-msg-1',
                    'label': 'kiwi-42',
                    'bot': '',
                    '+reply': 'parent-msg-99',
                    '+draft/channel-context': '#general',
                },
            });

            expect(isReactive(msg)).toBe(false);
            expect(msg.msgid).toBe('srv-msg-1');
            expect(msg.id).toBe('srv-msg-1');
            expect(msg.label).toBe('kiwi-42');
            expect(msg.fromBot).toBe(true);
            expect(msg.replyTo).toBe('parent-msg-99');
            expect(msg.channelContext).toBe('#general');
            expect(msg.pending).toBe(false);
            expect(msg.failed).toBe(false);
            expect(msg.redacted).toBeNull();
            expect(isReactive(msg.reactions)).toBe(true);
            expect(Object.getPrototypeOf(msg.reactions)).toBeNull();

            // Verify shallowRef reactivity on pending, failed, redacted, and reactive reactions
            const scope = effectScope();
            let statusSnapshot = '';
            let reactionCount = 0;

            scope.run(() => {
                const statusComp = computed(() => (
                    `${msg.pending ? 'pending' : 'sent'}:${msg.failed ? 'failed' : 'ok'}:${msg.redacted ? msg.redacted.by : 'live'}`
                ));
                const reactComp = computed(() => (msg.reactions['👍'] ? msg.reactions['👍'].count : 0));

                statusSnapshot = statusComp.value;
                reactionCount = reactComp.value;
                expect(statusSnapshot).toBe('sent:ok:live');
                expect(reactionCount).toBe(0);

                msg.pending = true;
                expect(statusComp.value).toBe('pending:ok:live');

                msg.pending = false;
                msg.failed = true;
                expect(statusComp.value).toBe('sent:failed:live');

                msg.redacted = { by: 'alice', reason: 'typo', time: 1700000000000 };
                expect(statusComp.value).toBe('sent:failed:alice');

                msg.reactions['👍'] = { count: 2, nicks: ['bob', 'carol'], selfReacted: false };
                expect(reactComp.value).toBe(2);
            });

            scope.stop();
        });

        it('supports draft/msgid fallback and user.isBot inference', () => {
            const botUser = { nick: 'helperbot', isBot: true };
            const msg = new Message({
                nick: 'helperbot',
                message: 'automated response',
                tags: {
                    'draft/msgid': 'draft-id-7',
                    '+draft/reply': 'draft-parent-1',
                },
            }, botUser);

            expect(msg.msgid).toBe('draft-id-7');
            expect(msg.id).toBe('draft-id-7');
            expect(msg.replyTo).toBe('draft-parent-1');
            expect(msg.fromBot).toBe(true);
        });
    });

    describe('utf8-only & splitUtf8Lines byte-safe UTF-8 chunking', () => {
        it('computes accurate UTF-8 byte lengths and never cuts inside multi-byte sequences or surrogate pairs', () => {
            // 1-byte ASCII, 2-byte Latin/Cyrillic, 3-byte CJK, 4-byte astral emoji (surrogate pair)
            expect(utf8ByteLength('abc')).toBe(3);
            expect(utf8ByteLength('éü')).toBe(4);
            expect(utf8ByteLength('日本語')).toBe(9);
            expect(utf8ByteLength('🚀🎉')).toBe(8);

            // Continuous 4-byte emojis with no spaces, maxBytes = 10 -> 2 emojis (8 bytes) per chunk
            const emojiStream = '🚀🎉🔥💎🌟';
            const emojiChunks = splitUtf8Lines(emojiStream, 10);
            expect(emojiChunks).toEqual(['🚀🎉', '🔥💎', '🌟']);
            emojiChunks.forEach((chunk) => {
                expect(utf8ByteLength(chunk)).toBeLessThanOrEqual(10);
                // Ensure no orphaned UTF-16 surrogates exist
                expect(chunk).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/);
            });

            // Continuous 3-byte CJK characters with maxBytes = 7 -> 2 CJK chars (6 bytes) per chunk
            const cjkStream = 'アイウエオ';
            const cjkChunks = splitUtf8Lines(cjkStream, 7);
            expect(cjkChunks).toEqual(['アイ', 'ウエ', 'オ']);
            cjkChunks.forEach((chunk) => {
                expect(utf8ByteLength(chunk)).toBeLessThanOrEqual(7);
            });

            // Prefers breaking at space boundaries when possible
            const spaced = 'hello 世界 🌍 test';
            const spacedChunks = splitUtf8Lines(spaced, 13);
            expect(spacedChunks).toEqual(['hello 世界', '🌍 test']);
            spacedChunks.forEach((chunk) => {
                expect(utf8ByteLength(chunk)).toBeLessThanOrEqual(13);
            });

            // Splitting on \r\n, \n, \r and handling empty/whitespace strings
            expect(splitUtf8Lines('')).toEqual([]);
            expect(splitUtf8Lines(null)).toEqual([]);
            expect(splitUtf8Lines('   ', 10)).toEqual(['   ']);
            expect(splitUtf8Lines('line1\r\nline2\nline3\r', 50)).toEqual(['line1', 'line2', 'line3']);

            // Edge case: maxBytes smaller than a single 4-byte codepoint still emits codepoint without infinite loop
            expect(splitUtf8Lines('🚀a', 2)).toEqual(['🚀', 'a']);
        });

        it('sets network.utf8Only = true and forces utf8 encoding on 005 UTF8ONLY', () => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', {
                server: 'irc.libera.chat',
                encoding: 'iso-8859-15',
            });
            const client = net.ircClient;

            expect(net.utf8Only).toBe(false);
            expect(net.connection.encoding).toBe('iso-8859-15');

            client.network.options.UTF8ONLY = true;
            client.parsed_middleware.handle([
                'server options',
                { options: { UTF8ONLY: true } },
                client,
            ], () => {});

            expect(net.utf8Only).toBe(true);
            expect(net.connection.encoding).toBe('utf8');
            expect(client.options.encoding).toBe('utf8');

            s._dispose();
        });
    });

    describe('sendTaggedAction CTCP ACTION with IRCv3 tags', () => {
        it('sends PRIVMSG with \\x01ACTION ...\\x01 framing and preserves tags across chunks', () => {
            const rawCalls = [];
            const mockClient = {
                options: { message_max_length: 20 }, // maxBytes = 20 - 9 = 11
                Message: Irc.Message,
                raw: vi.fn((msg) => rawCalls.push(msg)),
            };

            const blocks = sendTaggedAction(
                mockClient,
                '#kiwi',
                'waves hello there',
                { 'label': 'kiwi-7', '+reply': 'msg-123' }
            );

            expect(blocks).toEqual(['waves hello', 'there']);
            expect(rawCalls).toHaveLength(2);

            expect(rawCalls[0]).toBeInstanceOf(Irc.Message);
            expect(rawCalls[0].command).toBe('PRIVMSG');
            expect(rawCalls[0].params).toEqual(['#kiwi', '\x01ACTION waves hello\x01']);
            expect(rawCalls[0].tags).toEqual({ 'label': 'kiwi-7', '+reply': 'msg-123' });

            expect(rawCalls[1].command).toBe('PRIVMSG');
            expect(rawCalls[1].params).toEqual(['#kiwi', '\x01ACTION there\x01']);
            expect(rawCalls[1].tags).toEqual({ 'label': 'kiwi-7', '+reply': 'msg-123' });
        });
    });

    describe('network-icon (draft/ICON) validation & NetworkState integration', () => {
        it('accepts valid https: URLs and rejects http:, javascript:, data:, relative URLs, and unprefixed ICON', () => {
            expect(validateNetworkIconUrl('https://libera.chat/favicon.png')).toBe('https://libera.chat/favicon.png');
            expect(validateNetworkIconUrl('  https://example.org/icon.svg  ')).toBe('https://example.org/icon.svg');

            expect(validateNetworkIconUrl('http://example.org/icon.png')).toBe('');
            expect(validateNetworkIconUrl('javascript:alert(1)')).toBe('');
            expect(validateNetworkIconUrl('data:image/png;base64,AAAA')).toBe('');
            expect(validateNetworkIconUrl('/relative/icon.png')).toBe('');
            expect(validateNetworkIconUrl('//example.org/icon.png')).toBe('');
            expect(validateNetworkIconUrl('')).toBe('');
            expect(validateNetworkIconUrl(null)).toBe('');

            const s = state.create();
            const net = s.addNetwork('TestNet', 'me', { server: 'irc.example.org' });
            const client = net.ircClient;

            // Unprefixed ICON must be ignored
            client.network.options = { ICON: 'https://example.org/unprefixed.png' };
            client.parsed_middleware.handle(['server options', { options: client.network.options }, client], () => {});
            expect(net.iconUrl).toBe('');

            // Unsafe draft/ICON must be rejected
            client.network.options = { 'draft/ICON': 'javascript:alert(document.domain)' };
            client.parsed_middleware.handle(['server options', { options: client.network.options }, client], () => {});
            expect(net.iconUrl).toBe('');

            // Valid https: draft/ICON is stored on network.iconUrl
            client.network.options = { 'draft/ICON': 'https://example.org/logo.png' };
            client.parsed_middleware.handle(['server options', { options: client.network.options }, client], () => {});
            expect(net.iconUrl).toBe('https://example.org/logo.png');

            s._dispose();
        });
    });

    describe('bot-mode specification compliance', () => {
        it('checks bare bot tag presence regardless of value and updates user.botTag / message.fromBot', () => {
            expect(hasBotTag({ bot: '' })).toBe(true);
            expect(hasBotTag({ bot: true })).toBe(true);
            expect(hasBotTag({ bot: 'ignored-value' })).toBe(true);
            expect(hasBotTag({ other: '1' })).toBe(false);
            expect(hasBotTag(null)).toBe(false);

            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chan = s.addBuffer(net.id, '#bots');
            const botUser = s.addUser(net.id, { nick: 'TriviaBot', username: 'bot', host: 'bots.example.org' });
            expect(botUser.isBot).toBe(false);

            // Incoming message with bare @bot tag marks both message.fromBot and existingUser.botTag
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'TriviaBot',
                ident: 'bot',
                hostname: 'bots.example.org',
                target: '#bots',
                message: 'Question 1: What is IRCv3?',
                type: 'privmsg',
                tags: { bot: '' },
            }, client], () => {});

            expect(botUser.botTag).toBe(true);
            expect(botUser.isBot).toBe(true);
            expect(chan.getLastMessage().fromBot).toBe(true);

            // Subsequent message from the same bot WITHOUT @bot tag still gets fromBot = true via user.isBot
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'TriviaBot',
                ident: 'bot',
                hostname: 'bots.example.org',
                target: '#bots',
                message: 'Time is up!',
                type: 'privmsg',
                tags: {},
            }, client], () => {});

            expect(chan.getMessages()).toHaveLength(2);
            expect(chan.getLastMessage().fromBot).toBe(true);

            // User with WHO/WHOIS bot flag also marks message.fromBot = true
            const whoisBot = s.addUser(net.id, { nick: 'ChanServ' });
            whoisBot.whois.bot = 'is a network service';
            whoisBot.hasWhois = true;
            expect(whoisBot.isBot).toBe(true);

            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'ChanServ',
                ident: 'services',
                hostname: 'services.org',
                target: '#bots',
                message: 'Channel modes restored',
                type: 'notice',
                tags: {},
            }, client], () => {});

            expect(chan.getLastMessage().fromBot).toBe(true);

            s._dispose();
        });
    });

    describe('standard-replies middleware (FAIL / WARN / NOTE) & ChathistoryMiddleware integration', () => {
        it('parses FAIL, WARN, NOTE without falling through to unknown command and routes to target/active buffer', () => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            const chan = s.addBuffer(net.id, '#secret');
            s.setActiveBuffer(net.id, '#secret');

            const stdEvents = [];
            const unknownEvents = [];
            s.$on('irc.standard reply', (ev) => stdEvents.push(ev));
            s.$on('irc.unknown command', (ev) => unknownEvents.push(ev));

            // 1. FAIL with context channel (#secret)
            const failMsg = new Irc.Message('FAIL', 'PRIVMSG', 'CANNOT_SEND', '#secret', 'You need voice (+v) to speak');
            failMsg.tags = { time: '2026-11-27T14:00:00.000Z' };
            client.raw_middleware.handle(['FAIL', failMsg, ':server FAIL PRIVMSG CANNOT_SEND #secret :You need voice (+v) to speak', client], () => {});

            expect(unknownEvents).toHaveLength(0);
            expect(stdEvents).toHaveLength(1);
            expect(stdEvents[0]).toMatchObject({
                type: 'FAIL',
                command: 'PRIVMSG',
                code: 'CANNOT_SEND',
                context: ['#secret'],
                description: 'You need voice (+v) to speak',
            });

            const lastChanMsg = chan.getLastMessage();
            expect(lastChanMsg.type).toBe('error');
            expect(lastChanMsg.type_extra).toBe('fail');
            expect(lastChanMsg.message).toBe('[FAIL PRIVMSG CANNOT_SEND] You need voice (+v) to speak');

            // 2. NOTE without channel context routes to active buffer as notice
            const noteMsg = new Irc.Message('NOTE', '*', ' MAINTENANCE', 'Server maintenance in 10 minutes');
            noteMsg.params = ['*', 'MAINTENANCE', 'Server maintenance in 10 minutes'];
            client.raw_middleware.handle(['NOTE', noteMsg, ':server NOTE * MAINTENANCE :Server maintenance in 10 minutes', client], () => {});

            expect(chan.getLastMessage().type).toBe('notice');
            expect(chan.getLastMessage().type_extra).toBe('note');
            expect(chan.getLastMessage().message).toBe('[NOTE MAINTENANCE] Server maintenance in 10 minutes');

            // 3. WARN with multiple context parameters
            const parsedWarn = parseStandardReply('WARN', {
                command: 'WARN',
                params: [' Account', 'DEPRECATED_CMD', 'arg1', 'arg2', 'Use new command instead'].map((p) => p.trim()),
                tags: { label: 'l1' },
            });
            expect(parsedWarn.type).toBe('WARN');
            expect(parsedWarn.command).toBe('Account');
            expect(parsedWarn.code).toBe('DEPRECATED_CMD');
            expect(parsedWarn.context).toEqual(['arg1', 'arg2']);
            expect(parsedWarn.description).toBe('Use new command instead');

            s._dispose();
        });

        it('resolves ChathistoryMiddleware batchCallbacks on FAIL CHATHISTORY and suppresses INVALID_TARGET UI error', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;
            client.user.nick = 'me';
            net.nick = 'me';

            // Enable draft/chathistory support
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'draft/chathistory');
            vi.spyOn(client, 'raw').mockImplementation(() => {});

            const chan = s.addBuffer(net.id, '#history');
            s.setActiveBuffer(net.id, '#history');

            // Request chathistory BEFORE
            const historyPromise = client.chathistory.before('#history', '*');

            // Server replies with FAIL CHATHISTORY INVALID_TARGET BEFORE #history :Target has no history
            const failHistory = new Irc.Message(
                'FAIL',
                'CHATHISTORY',
                'INVALID_TARGET',
                'BEFORE',
                '#history',
                'Target has no history'
            );
            client.raw_middleware.handle([
                'FAIL',
                failHistory,
                ':server FAIL CHATHISTORY INVALID_TARGET BEFORE #history :Target has no history',
                client,
            ], () => {});

            await expect(historyPromise).resolves.toBeUndefined();
            // INVALID_TARGET must be suppressed from adding an error message to the buffer
            expect(chan.getMessages()).toHaveLength(0);

            s._dispose();
        });
    });

    describe('labeled-response middleware (ACK, single reply, batch, FAIL, timeout)', () => {
        it('correlates ACK, single tagged reply, labeled-response batch, standard-reply FAIL, and timeout', async() => {
            vi.useFakeTimers();

            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            const client = net.ircClient;

            const sentMessages = [];
            vi.spyOn(client, 'raw').mockImplementation((msg) => {
                sentMessages.push(msg);
            });

            // Capability support checks
            client.network.cap.available = new Set(['labeled-response', 'batch', 'message-tags']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => (
                ['labeled-response', 'batch', 'message-tags'].includes(cap)
            ));
            expect(client.labeled.isSupported()).toBe(true);

            // 1. ACK response
            const ackPromise = client.labeled.send(new Irc.Message('TAGMSG', '#chat'));
            const ackSent = sentMessages[sentMessages.length - 1];
            expect(ackSent.tags.label).toBeTruthy();
            expect(client.labeled.hasPending(ackSent.tags.label)).toBe(true);

            const ackIncoming = new Irc.Message('ACK');
            ackIncoming.tags = { label: ackSent.tags.label };
            client.raw_middleware.handle(['ACK', ackIncoming, `@label=${ackSent.tags.label} :server ACK`, client], () => {});

            const ackResult = await ackPromise;
            expect(ackResult.ack).toBe(true);
            expect(ackResult.label).toBe(ackSent.tags.label);
            expect(client.labeled.hasPending(ackSent.tags.label)).toBe(false);

            // 2. Single tagged reply
            const pingPromise = client.labeled.send(['PING', 'token123']);
            const pingSent = sentMessages[sentMessages.length - 1];
            const pongReply = new Irc.Message('PONG', 'server', 'token123');
            pongReply.tags = { label: pingSent.tags.label };
            client.raw_middleware.handle(['PONG', pongReply, `@label=${pingSent.tags.label} :server PONG server :token123`, client], () => {});

            const pingResult = await pingPromise;
            expect(pingResult.ack).toBe(false);
            expect(pingResult.reply).toBe(pongReply);

            // 3. Labeled batch response (BATCH +id labeled-response ... BATCH -id)
            const whoisPromise = client.labeled.send('WHOIS alice');
            const whoisSent = sentMessages[sentMessages.length - 1];
            const batchLabel = whoisSent.tags.label;

            const batchStart = new Irc.Message('BATCH', '+b1', 'labeled-response');
            batchStart.tags = { label: batchLabel };
            client.raw_middleware.handle(['BATCH', batchStart, `@label=${batchLabel} :server BATCH +b1 labeled-response`, client], () => {});

            // Intermediate command inside the batch must NOT prematurely resolve the promise
            const innerMsg = new Irc.Message('311', 'me', 'alice', 'ident', 'host', '*', 'Alice');
            innerMsg.tags = { batch: 'b1' };
            client.raw_middleware.handle(['311', innerMsg, '@batch=b1 :server 311 me alice ident host * :Alice', client], () => {});
            expect(client.labeled.hasPending(batchLabel)).toBe(true);

            // Closing the batch resolves the promise with batch metadata
            const batchEnd = new Irc.Message('BATCH', '-b1');
            client.raw_middleware.handle(['BATCH', batchEnd, ':server BATCH -b1', client], () => {});

            const batchResult = await whoisPromise;
            expect(batchResult.ack).toBe(false);
            expect(batchResult.batch).toBeTruthy();
            expect(batchResult.batch.id).toBe('b1');
            expect(batchResult.batch.label).toBe(batchLabel);

            // 4. Standard reply FAIL with matching @label resolves with standardReply populated
            const failCmdPromise = client.labeled.send(new Irc.Message('CHATHISTORY', 'LATEST', '#nope', '*', '10'));
            const failCmdSent = sentMessages[sentMessages.length - 1];
            const failReply = new Irc.Message('FAIL', 'CHATHISTORY', 'INVALID_TARGET', 'LATEST', '#nope', 'No such channel');
            failReply.tags = { label: failCmdSent.tags.label };
            client.raw_middleware.handle(['FAIL', failReply, `@label=${failCmdSent.tags.label} :server FAIL CHATHISTORY INVALID_TARGET LATEST #nope :No such channel`, client], () => {});

            const failResult = await failCmdPromise;
            expect(failResult.standardReply).toBeTruthy();
            expect(failResult.standardReply.type).toBe('FAIL');
            expect(failResult.standardReply.code).toBe('INVALID_TARGET');

            // 5. Timeout rejection when server never responds
            const timeoutPromise = client.labeled.send(new Irc.Message('WHO', '#silent'), { timeoutMs: 5000 });
            vi.advanceTimersByTime(5001);
            await expect(timeoutPromise).rejects.toMatchObject({
                code: 'ETIMEDOUT',
            });

            s._dispose();
        });
    });

    describe('echo-message optimistic sending, reconciliation, failure & self-PM disambiguation', () => {
        it('sends immediately with pending: false when echo-message is NOT enabled', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';

            vi.spyOn(client, 'say').mockImplementation(() => {});
            vi.spyOn(client.network.cap, 'isEnabled').mockReturnValue(false);

            const chan = s.addBuffer(net.id, '#chat');
            chan.say('Hello without echo-message');
            await flushRaf();

            const msgs = chan.getMessages();
            expect(msgs).toHaveLength(1);
            expect(msgs[0].message).toBe('Hello without echo-message');
            expect(msgs[0].pending).toBe(false);
            expect(msgs[0].failed).toBe(false);

            s._dispose();
        });

        it('reconciles pending message in-place on labeled echo (updating msgid, id, messageIds, time, pending=false, and server-modified text)', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';

            const sentSay = [];
            vi.spyOn(client, 'say').mockImplementation((target, text, tags) => {
                sentSay.push({ target, text, tags });
            });
            client.network.cap.available = new Set(['echo-message', 'labeled-response', 'batch', 'message-tags']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => (
                ['echo-message', 'labeled-response', 'batch', 'message-tags'].includes(cap)
            ));

            const chan = s.addBuffer(net.id, '#chat');
            chan.say('hello unfiltered world');
            await flushRaf();

            expect(sentSay).toHaveLength(1);
            const sentLabel = sentSay[0].tags.label;
            expect(sentLabel).toBeTruthy();

            const msgs = chan.getMessages();
            expect(msgs).toHaveLength(1);
            const optimisticMsg = msgs[0];
            const oldTempId = optimisticMsg.id;

            expect(optimisticMsg.pending).toBe(true);
            expect(optimisticMsg.failed).toBe(false);
            expect(optimisticMsg.label).toBe(sentLabel);
            expect(chan.messagesObj.messageIds[oldTempId]).toBe(optimisticMsg);

            // Simulate rendering before echo arrives so we can verify re-render invalidation on server text modification
            optimisticMsg.hasRendered = true;
            optimisticMsg.html = '<span>hello unfiltered world</span>';

            // Server echoes the message with @label, @msgid, server time, and stripped/censored text
            const serverTimestamp = 1764252000000;
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: '#chat',
                message: 'hello *** world',
                type: 'privmsg',
                time: serverTimestamp,
                tags: {
                    label: sentLabel,
                    msgid: 'server-msgid-555',
                },
            }, client], () => {});
            await flushRaf();

            // Must NOT add a second message; must update the existing Message instance in-place!
            expect(chan.getMessages()).toHaveLength(1);
            expect(chan.getMessages()[0]).toBe(optimisticMsg);
            expect(optimisticMsg.pending).toBe(false);
            expect(optimisticMsg.failed).toBe(false);
            expect(optimisticMsg.msgid).toBe('server-msgid-555');
            expect(optimisticMsg.id).toBe('server-msgid-555');
            expect(optimisticMsg.server_time).toBe(serverTimestamp);
            expect(optimisticMsg.message).toBe('hello *** world');
            expect(optimisticMsg.hasRendered).toBe(false);
            expect(optimisticMsg.html).toBe('');

            // buffer.messagesObj.messageIds must be re-keyed from oldTempId to server-msgid-555
            expect(chan.messagesObj.messageIds[oldTempId]).toBeUndefined();
            expect(chan.messagesObj.messageIds['server-msgid-555']).toBe(optimisticMsg);

            s._dispose();
        });

        it('reconciles pending message without labeled-response using fallback target + type + body matching', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';

            vi.spyOn(client, 'say').mockImplementation(() => {});
            // Only echo-message is enabled, NOT labeled-response
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'echo-message');

            const chan = s.addBuffer(net.id, '#nolabel');
            chan.say('fallback echo test');
            await flushRaf();

            const optimisticMsg = chan.getMessages()[0];
            expect(optimisticMsg.pending).toBe(true);
            expect(optimisticMsg.label).toBeNull();

            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: '#nolabel',
                message: 'fallback echo test',
                type: 'privmsg',
                time: 1764252005000,
                tags: {
                    msgid: 'unlabeled-msgid-9',
                },
            }, client], () => {});
            await flushRaf();

            expect(chan.getMessages()).toHaveLength(1);
            expect(optimisticMsg.pending).toBe(false);
            expect(optimisticMsg.id).toBe('unlabeled-msgid-9');
            expect(chan.messagesObj.messageIds['unlabeled-msgid-9']).toBe(optimisticMsg);

            s._dispose();
        });

        it('marks pending message as pending=false, failed=true when FAIL standard-reply arrives for its label', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';

            let sentTags = null;
            vi.spyOn(client, 'say').mockImplementation((target, text, tags) => {
                sentTags = tags;
            });
            client.network.cap.available = new Set(['echo-message', 'labeled-response', 'batch', 'message-tags']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => (
                ['echo-message', 'labeled-response', 'batch', 'message-tags'].includes(cap)
            ));

            const chan = s.addBuffer(net.id, '#moderated');
            chan.say('blocked message');
            await flushRaf();

            const optimisticMsg = chan.getMessages()[0];
            expect(optimisticMsg.pending).toBe(true);
            expect(optimisticMsg.failed).toBe(false);

            // Server rejects the message with a labeled FAIL standard reply
            const failMsg = new Irc.Message('FAIL', 'PRIVMSG', 'CANNOT_SEND', '#moderated', 'Cannot send to channel');
            failMsg.tags = { label: sentTags.label };
            client.raw_middleware.handle([
                'FAIL',
                failMsg,
                `@label=${sentTags.label} :server FAIL PRIVMSG CANNOT_SEND #moderated :Cannot send to channel`,
                client,
            ], () => {});

            expect(optimisticMsg.pending).toBe(false);
            expect(optimisticMsg.failed).toBe(true);

            s._dispose();
        });

        it('never duplicates or drops self-PMs with echo-message + labeled-response in BOTH arrival orders', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';

            const sentSay = [];
            vi.spyOn(client, 'say').mockImplementation((target, text, tags) => {
                sentSay.push({ target, text, tags });
            });
            client.network.cap.available = new Set(['echo-message', 'labeled-response', 'batch', 'message-tags']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => (
                ['echo-message', 'labeled-response', 'batch', 'message-tags'].includes(cap)
            ));

            const selfBuffer = s.addBuffer(net.id, 'me');

            // Case A: Labeled echo copy arrives FIRST, followed by unlabeled delivery copy
            selfBuffer.say('note to self 1');
            await flushRaf();
            const label1 = sentSay[0].tags.label;
            expect(selfBuffer.getMessages()).toHaveLength(1);
            expect(selfBuffer.getMessages()[0].pending).toBe(true);

            // 1a. Labeled echo arrives
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: 'me',
                message: 'note to self 1',
                type: 'privmsg',
                time: 1764253000000,
                tags: { label: label1, msgid: 'self-pm-1-echo' },
            }, client], () => {});
            await flushRaf();

            expect(selfBuffer.getMessages()).toHaveLength(1);
            expect(selfBuffer.getMessages()[0].pending).toBe(false);
            expect(selfBuffer.getMessages()[0].msgid).toBe('self-pm-1-echo');

            // 1b. Unlabeled delivery copy arrives second -> must be suppressed, zero duplication!
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: 'me',
                message: 'note to self 1',
                type: 'privmsg',
                time: 1764253000000,
                tags: { msgid: 'self-pm-1-delivery' },
            }, client], () => {});
            await flushRaf();

            expect(selfBuffer.getMessages()).toHaveLength(1);

            // Case B: Unlabeled delivery copy arrives FIRST, followed by labeled echo copy
            selfBuffer.say('note to self 2');
            await flushRaf();
            const label2 = sentSay[1].tags.label;
            expect(selfBuffer.getMessages()).toHaveLength(2);
            const msg2 = selfBuffer.getMessages()[1];
            expect(msg2.pending).toBe(true);

            // 2a. Unlabeled delivery copy arrives before the labeled echo
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: 'me',
                message: 'note to self 2',
                type: 'privmsg',
                time: 1764253010000,
                tags: { msgid: 'self-pm-2-delivery' },
            }, client], () => {});
            await flushRaf();

            // Still only 2 messages total in the buffer
            expect(selfBuffer.getMessages()).toHaveLength(2);

            // 2b. Labeled echo copy arrives second -> reconciles msg2 in-place, zero duplication!
            client.parsed_middleware.handle(['message', {
                from_server: false,
                nick: 'me',
                ident: 'me',
                hostname: 'my.host',
                target: 'me',
                message: 'note to self 2',
                type: 'privmsg',
                time: 1764253010000,
                tags: { label: label2, msgid: 'self-pm-2-echo' },
            }, client], () => {});
            await flushRaf();

            expect(selfBuffer.getMessages()).toHaveLength(2);
            expect(msg2.pending).toBe(false);
            expect(msg2.msgid).toBe('self-pm-2-echo');

            s._dispose();
        });
    });

    describe('Post-connect SASL 3.2 authentication (postConnectSaslMiddleware & /sasl)', () => {
        it('authenticates post-connect via /sasl, chunks 400-byte base64 payloads with trailing +, and handles 900/903/904/906/907', async() => {
            const s = state.create();
            const net = s.addNetwork('Libera', 'me', { server: 'irc.libera.chat' });
            net.nick = 'me';
            const client = net.ircClient;
            client.user.nick = 'me';
            client.network.cap.negotiating = false;
            client.network.cap.available = new Set(['sasl']);
            vi.spyOn(client.network.cap, 'isEnabled').mockImplementation((cap) => cap === 'sasl');

            const rawSent = [];
            vi.spyOn(client, 'raw').mockImplementation((...args) => {
                rawSent.push(args);
            });

            const chan = s.addBuffer(net.id, '#general');
            s.setActiveBuffer(net.id, '#general');
            const inputHandler = new InputHandler(s);

            // 1. Trigger post-connect SASL via /sasl alice secretpass
            inputHandler.processLine('/sasl alice secretpass', { network: net, buffer: chan });
            expect(rawSent).toHaveLength(1);
            expect(rawSent[0]).toEqual(['AUTHENTICATE', 'PLAIN']);

            // Server sends AUTHENTICATE +
            const authPlus = new Irc.Message('AUTHENTICATE', '+');
            client.raw_middleware.handle(['AUTHENTICATE', authPlus, 'AUTHENTICATE +', client], () => {});

            expect(rawSent).toHaveLength(2);
            const expectedB64 = btoa('alice\0alice\0secretpass');
            expect(rawSent[1]).toEqual(['AUTHENTICATE', expectedB64]);

            // Server sends 900 RPL_LOGGEDIN and 903 RPL_SASLSUCCESS
            const rpl900 = new Irc.Message('900', 'me', 'me!ident@host', 'alice', 'You are now logged in as alice');
            client.raw_middleware.handle(['900', rpl900, ':server 900 me me!ident@host alice :You are now logged in as alice', client], () => {});
            expect(net.account.account).toBe('alice');

            const rpl903 = new Irc.Message('903', 'me', 'SASL authentication successful');
            client.raw_middleware.handle(['903', rpl903, ':server 903 me :SASL authentication successful', client], () => {});

            // 2. Test exact 400-byte multiple payload chunking (must send trailing AUTHENTICATE +)
            rawSent.length = 0;
            // Base64 length is 400 when input UTF-8 byte length is 300.
            // "acct\0acct\0" is 10 bytes, so a 290-byte password gives exactly 300 bytes -> 400 base64 chars!
            const pass290 = 'p'.repeat(290);
            const authPromise400 = client.sasl.authenticate('acct', pass290, 'PLAIN');
            expect(rawSent[0]).toEqual(['AUTHENTICATE', 'PLAIN']);

            client.raw_middleware.handle(['AUTHENTICATE', authPlus, 'AUTHENTICATE +', client], () => {});
            expect(rawSent).toHaveLength(3);
            expect(rawSent[1][0]).toBe('AUTHENTICATE');
            expect(rawSent[1][1]).toHaveLength(400);
            expect(rawSent[2]).toEqual(['AUTHENTICATE', '+']);

            // Resolve with 904 ERR_SASLFAIL
            const rpl904 = new Irc.Message('904', 'me', 'SASL authentication failed');
            client.raw_middleware.handle(['904', rpl904, ':server 904 me :SASL authentication failed', client], () => {});
            await expect(authPromise400).resolves.toMatchObject({
                success: false,
                code: '904',
                reason: 'fail',
            });

            // 3. Test 906 (aborted) and 907 (already authenticated) emit 'sasl failed' and resolve cleanly
            const saslFailedEvents = [];
            s.$on('irc.sasl failed', (ev) => saslFailedEvents.push(ev));

            const authPromise907 = client.sasl.authenticate('alice', 'secretpass');
            const rpl907 = new Irc.Message('907', 'me', 'You have already authenticated using SASL');
            client.raw_middleware.handle(['907', rpl907, ':server 907 me :You have already authenticated using SASL', client], () => {});

            await expect(authPromise907).resolves.toMatchObject({
                success: false,
                code: '907',
                reason: 'already_authenticated',
            });
            expect(saslFailedEvents).toHaveLength(1);
            expect(saslFailedEvents[0].reason).toBe('already_authenticated');

            s._dispose();
        });
    });

    describe('registerIrcV3Middlewares barrel exports', () => {
        it('exports all middlewares and helpers cleanly', () => {
            expect(typeof registerIrcV3Middlewares).toBe('function');
            expect(typeof standardRepliesMiddleware).toBe('function');
            expect(typeof labeledResponseMiddleware).toBe('function');
            expect(typeof echoMessageMiddleware).toBe('function');
            expect(typeof postConnectSaslMiddleware).toBe('function');
        });
    });
});
