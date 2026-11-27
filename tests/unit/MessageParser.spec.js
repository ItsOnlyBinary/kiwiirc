import parseMessage from '@/libs/MessageParser';
import formatIrcMessage from '@/libs/MessageFormatter';
import toHtml from '@/libs/renderers/Html';
import * as Misc from '@/helpers/Misc';
import {
    IRC_COLOUR_NAMES,
    IRC_COLOURS,
    IRC_COLOUR_LIST,
    IRC_STANDARD_COLOURS,
    IRC_EXTENDED_COLOURS,
    normalizeIrcColourCode,
    getIrcColourClass,
    getIrcColourHex,
    getIrcColourStyle,
    findNearestIrcColourCode
} from '@/helpers/IrcColours';

describe('MessageParser.js', () => {
    it('should return valid channel blocks', () => {
        let tests = [
            ['#channel', '#channel'],
            ['#channel;', '#channel'],
            ['#chan;nel', '#chan;nel'],
            ['#channel.', '#channel'],
            ['#chan;el;', '#chan;el'],
            ['#channel),', '#channel'],
            ['#chan(n)el,', '#chan(n)el'],
            ['#chan(n)el),', '#chan(n)el'],
            ['#chan(nel),', '#chan(nel)'],
            ['#chan[n]el,', '#chan[n]el'],
            ['#chan[n]el],', '#chan[n]el'],
            ['#chan[nel],', '#chan[nel]'],
            ['#channel.name,', '#channel.name'],
            ['#channel.name.,', '#channel.name'],
            ['#channel.,', '#channel'],
            ['#channel-name,', '#channel-name'],
            ['#channel_name,', '#channel_name'],
            ['#channel&name,', '#channel&name'],
            ['@#channel:', '#channel'],
            ['@&channel,', '&channel'],
            ['&@#channel,', '#channel'],
            ['&@&channel,', '&channel'],
        ];

        tests.forEach((c) => {
            let blocks = parseMessage(c[0]);
            let channelBlocks = blocks.filter((b) => b.type === 'channel');

            expect(channelBlocks.length).toStrictEqual(1);
            expect(channelBlocks[0].meta.channel).toStrictEqual(c[1]);
        });
    });

    it('should return valid url blocks', () => {
        let tests = [
            ['www.example.com', 'http://www.example.com'],
            ['http://example.com'],
            ['http://127.0.0.1'],
            ['http://example.com:8080'],
            ['http://127.0.0.1:8001'],
            ['http://example.com/test.html?test=foo#bar'],
            ['http://example.computer/some/path/test.html?test=foo#bar'],
            ['http://127.0.0.1/test.html?test=foo#bar'],
            ['https://www.example.com'],
            ['https://127.0.0.1/test.html?test=foo#bar'],
            ['http://2001:0000:1234:0000:0000:C1C0:ABCD:0876/'],
            ['http://[2001:db8:1f70::999:de8:7648:6e8]:100/'],
            ['ldap://[2001:db8::7]/c=GB?objectClass?one'],
            ['(http://example.com)', 'http://example.com', '(', ')'],
            ['test text http://example.com more testings', 'http://example.com'],
            ['test text [http://example.com] more testings', 'http://example.com'],
            ['test text "http://example.com" more testings', 'http://example.com'],
            ['test text (test test: http://example.com) more testings', 'http://example.com'],
            ['test text http://example.com#(test) more testings', 'http://example.com#(test)'],
            ['test (text http://example.com#(te)st) more testings', 'http://example.com#(te)st'],
            ['test (text http://example.com#(test)) more testings', 'http://example.com#(test)'],
        ];

        tests.forEach((c) => {
            let blocks = parseMessage(c[0]);
            let urlIndex = blocks.findIndex((b) => b.type === 'url');
            let urlBlocks = blocks.filter((b) => b.type === 'url');
            let compare = c.length >= 2 ? c[1] : c[0];

            expect(urlBlocks.length).toStrictEqual(1);
            expect(urlBlocks[0].meta.url).toStrictEqual(compare);
            // check prefix and suffix
            if (c.length >= 3) {
                expect(blocks[urlIndex - 1].content).toStrictEqual(c[2]);
            }
            if (c.length >= 4) {
                expect(blocks[urlIndex + 1].content).toStrictEqual(c[3]);
            }
        });
    });

    it('should reject invalid urls', () => {
        let tests = ['test', 'example.com', 'test:8080', '127.0.0.1/test.html'];

        tests.forEach((c) => {
            let blocks = parseMessage(c[0]);
            let urlBlocks = blocks.filter((b) => b.type === 'url');
            expect(urlBlocks.length).toStrictEqual(0);
        });
    });

    it('should return valid user blocks', () => {
        let createMockUser = (user) => ({
            nick: user.nick,
            username: user.username,
            colour: user.colour || '',
            getColour: function getColour() { return this.colour; },
        });

        // mock users list
        let users = {
            'TESTNICK1': createMockUser({ nick: 'TestNick1', username: 'testnick1', colour: '#a1fc5d' }),
            'TESTNICK2': createMockUser({ nick: 'TestNick2', username: 'testnick2', colour: '#7363fe' }),
            'TESTNICK3': createMockUser({ nick: 'TestNick3', username: 'testnick3' }),
            'TESTNICK4_': createMockUser({ nick: 'Test-Nick4_', username: 'testnick4' }),
            'TEST-NICK5': createMockUser({ nick: 'Test-Nick5', username: 'testnick5' }),
            'TESTNICK6-': createMockUser({ nick: 'TestNick6-', username: 'testnick6' }),
        };
        let tests = [
            ['testnick1', 'testnick1'],
            ['TestNick1'],
            ['TestNick2'],
            ['Testnick3', 'Testnick3'],
            ['testnick1:', 'testnick1'],
            ['@testnick2', 'testnick2'],
            ['@TestNick2:', 'TestNick2'],
            ['tEsTnIcK4_.', 'tEsTnIcK4_'],
            ['test-nick5'],
            ['testnick6-'],
        ];

        tests.forEach((c) => {
            let blocks = parseMessage(c[0], {}, users);
            let userBlocks = blocks.filter((b) => b.type === 'user');
            let compare = c.length === 2 ? c[1] : c[0];
            let user = users[compare.toUpperCase()];

            expect(userBlocks.length).toStrictEqual(1);
            expect(userBlocks[0].meta.user).toStrictEqual(compare);
            expect(userBlocks[0].meta.colour).toStrictEqual(user.getColour());
        });
    });

    it('should reject invalid users', () => {
        // mock users list
        let users = {
            TESTNICK1: { nick: 'TestNick1', username: 'testnick1' },
            TESTNICK2: { nick: 'TestNick2', username: 'testnick2' },
        };
        let tests = ['notauser', 'ttestnick', 'testnick11', 'ttestnick11'];

        tests.forEach((c) => {
            let blocks = parseMessage(c[0], {}, users);
            let userBlocks = blocks.filter((b) => b.type === 'user');

            expect(userBlocks.length).toStrictEqual(0);
        });
    });
});

describe('IrcColours.js', () => {
    it('should expose the 0-98 colour table and the 99 default', () => {
        expect(IRC_COLOUR_LIST.length).toStrictEqual(100);
        expect(IRC_STANDARD_COLOURS.length).toStrictEqual(16);
        expect(IRC_EXTENDED_COLOURS.length).toStrictEqual(83);

        for (let code = 0; code <= 98; code++) {
            expect(IRC_COLOURS[code].code).toStrictEqual(code);
            expect(IRC_COLOURS[code].hex).toMatch(/^#[0-9a-f]{6}$/);
        }

        expect(IRC_COLOURS[0]).toStrictEqual({ code: 0, name: 'white', hex: '#ffffff' });
        expect(IRC_COLOURS[4].name).toStrictEqual('light-red');
        expect(IRC_COLOURS[15].name).toStrictEqual('light-grey');
        expect(IRC_COLOURS[16]).toStrictEqual({ code: 16, name: '16', hex: '#470000' });
        expect(IRC_COLOURS[52].hex).toStrictEqual('#ff0000');
        expect(IRC_COLOURS[88].hex).toStrictEqual('#000000');
        expect(IRC_COLOURS[98].hex).toStrictEqual('#ffffff');
        expect(IRC_COLOURS[99]).toStrictEqual({ code: 99, name: 'default', hex: null });
        expect(Object.keys(IRC_COLOUR_NAMES).length).toStrictEqual(16);
    });

    it('should normalize colour codes', () => {
        expect(normalizeIrcColourCode(0)).toStrictEqual(0);
        expect(normalizeIrcColourCode(99)).toStrictEqual(99);
        expect(normalizeIrcColourCode('00')).toStrictEqual(0);
        expect(normalizeIrcColourCode('04')).toStrictEqual(4);
        expect(normalizeIrcColourCode('52')).toStrictEqual(52);
        expect(normalizeIrcColourCode('light-red')).toStrictEqual(4);
        expect(normalizeIrcColourCode('White')).toStrictEqual(0);
        expect(normalizeIrcColourCode('default')).toStrictEqual(99);
        expect(normalizeIrcColourCode(100)).toBeNull();
        expect(normalizeIrcColourCode(-1)).toBeNull();
        expect(normalizeIrcColourCode(1.5)).toBeNull();
        expect(normalizeIrcColourCode('100')).toBeNull();
        expect(normalizeIrcColourCode('nope')).toBeNull();
        expect(normalizeIrcColourCode('')).toBeNull();
        expect(normalizeIrcColourCode(null)).toBeNull();
        expect(normalizeIrcColourCode(undefined)).toBeNull();
    });

    it('should return colour classes', () => {
        expect(getIrcColourClass(4)).toStrictEqual('irc-fg-colour-light-red');
        expect(getIrcColourClass('light-red')).toStrictEqual('irc-fg-colour-light-red');
        expect(getIrcColourClass(2, true)).toStrictEqual('irc-bg-colour-blue');
        expect(getIrcColourClass(52)).toStrictEqual('irc-fg-colour-52');
        expect(getIrcColourClass(88, true)).toStrictEqual('irc-bg-colour-88');
        expect(getIrcColourClass(99)).toStrictEqual('');
        expect(getIrcColourClass(150)).toStrictEqual('');
        expect(getIrcColourClass('#ff0000')).toStrictEqual('');
    });

    it('should return colour hex values', () => {
        expect(getIrcColourHex(4)).toStrictEqual('#ff0000');
        expect(getIrcColourHex('04')).toStrictEqual('#ff0000');
        expect(getIrcColourHex(52)).toStrictEqual('#ff0000');
        expect(getIrcColourHex(88)).toStrictEqual('#000000');
        expect(getIrcColourHex('#FF5500')).toStrictEqual('#ff5500');
        expect(getIrcColourHex(99)).toBeNull();
        expect(getIrcColourHex('nope')).toBeNull();
    });

    it('should return inline colour styles for extended and hex colours only', () => {
        expect(getIrcColourStyle(52)).toStrictEqual('color:#ff0000;');
        expect(getIrcColourStyle(88, true)).toStrictEqual('background-color:#000000;');
        expect(getIrcColourStyle('#FF5500')).toStrictEqual('color:#ff5500;');
        expect(getIrcColourStyle('#001122', true)).toStrictEqual('background-color:#001122;');
        expect(getIrcColourStyle(4)).toStrictEqual('');
        expect(getIrcColourStyle('light-red', true)).toStrictEqual('');
        expect(getIrcColourStyle(99)).toStrictEqual('');
        expect(getIrcColourStyle(null)).toStrictEqual('');
    });

    it('should find the nearest colour code', () => {
        expect(findNearestIrcColourCode('light-red')).toStrictEqual(4);
        expect(findNearestIrcColourCode('#ffffff')).toStrictEqual(0);
        expect(findNearestIrcColourCode('#000000')).toStrictEqual(1);
        expect(findNearestIrcColourCode('rgb(0, 0, 0)')).toStrictEqual(1);
        expect(findNearestIrcColourCode('rgba(255, 255, 255, 0.5)')).toStrictEqual(0);
        expect(findNearestIrcColourCode('#00ff9c')).toStrictEqual(57);
        expect(findNearestIrcColourCode('garbage')).toBeNull();
        expect(findNearestIrcColourCode('')).toBeNull();
        expect(findNearestIrcColourCode(null)).toBeNull();
    });
});

describe('MessageFormatter.js', () => {
    const contentOf = (blocks) => blocks.map((b) => b.content).join('');
    const last = (blocks) => blocks[blocks.length - 1];

    it('should parse style toggles', () => {
        const cases = [
            ['\x02', 'bold'],
            ['\x1D', 'italic'],
            ['\x1F', 'underline'],
            ['\x1E', 'strikethrough'],
            ['\x11', 'monospace'],
            ['\x16', 'reverse'],
        ];

        cases.forEach(([code, style]) => {
            const blocks = formatIrcMessage(`a${code}b${code}c`);
            expect(blocks.map((b) => b.content)).toStrictEqual(['a', 'b', 'c']);
            expect(blocks[0].styles).toStrictEqual({});
            expect(blocks[1].styles[style]).toStrictEqual(true);
            expect(blocks[2].styles[style]).toBeUndefined();
        });
    });

    it('should reset all styles and colours with \\x0F', () => {
        const blocks = formatIrcMessage('\x02\x1D\x1F\x1E\x11\x16\x034,2a\x0Fb');
        expect(blocks.length).toStrictEqual(2);
        expect(blocks[0].content).toStrictEqual('a');
        expect(Object.keys(blocks[0].styles).sort()).toStrictEqual([
            'background',
            'bold',
            'color',
            'italic',
            'monospace',
            'reverse',
            'strikethrough',
            'underline',
        ]);
        expect(blocks[1].content).toStrictEqual('b');
        expect(blocks[1].styles).toStrictEqual({});

        // Open tokens are cleared, so the next toggle opens rather than closes
        const again = formatIrcMessage('\x02a\x0F\x02b');
        expect(last(again).styles.bold).toStrictEqual(true);
    });

    it('should parse 0-15 colours into names', () => {
        let blocks = formatIrcMessage('\x034,2text');
        expect(last(blocks).styles.color).toStrictEqual('light-red');
        expect(last(blocks).styles.background).toStrictEqual('blue');
        expect(last(blocks).content).toStrictEqual('text');

        blocks = formatIrcMessage('\x0300,15text');
        expect(last(blocks).styles.color).toStrictEqual('white');
        expect(last(blocks).styles.background).toStrictEqual('light-grey');
    });

    it('should parse 16-98 colours into numeric codes', () => {
        const blocks = formatIrcMessage('\x0352,88text');
        expect(last(blocks).styles.color).toStrictEqual(52);
        expect(last(blocks).styles.background).toStrictEqual(88);
        expect(last(blocks).content).toStrictEqual('text');
    });

    it('should handle 99 default and bare colour resets', () => {
        let blocks = formatIrcMessage('\x034,2a\x0399b');
        expect(last(blocks).styles.color).toBeUndefined();
        expect(last(blocks).styles.background).toStrictEqual('blue');
        expect(last(blocks).content).toStrictEqual('b');

        blocks = formatIrcMessage('\x034,2a\x034,99b');
        expect(last(blocks).styles.color).toStrictEqual('light-red');
        expect(last(blocks).styles.background).toBeUndefined();

        blocks = formatIrcMessage('\x034,2a\x0399,04b');
        expect(last(blocks).styles.color).toBeUndefined();
        expect(last(blocks).styles.background).toStrictEqual('light-red');

        blocks = formatIrcMessage('\x034,2a\x03b');
        expect(last(blocks).styles.color).toBeUndefined();
        expect(last(blocks).styles.background).toBeUndefined();
        expect(last(blocks).content).toStrictEqual('b');
    });

    it('should not eat a trailing comma that is not followed by a digit', () => {
        let blocks = formatIrcMessage('\x034,hello');
        expect(contentOf(blocks)).toStrictEqual(',hello');
        expect(last(blocks).styles.color).toStrictEqual('light-red');
        expect(last(blocks).styles.background).toBeUndefined();

        blocks = formatIrcMessage('\x0312,world');
        expect(contentOf(blocks)).toStrictEqual(',world');
        expect(last(blocks).styles.color).toStrictEqual('light-blue');
        expect(last(blocks).styles.background).toBeUndefined();
    });

    it('should not corrupt adjacent digits', () => {
        const blocks = formatIrcMessage('\x03042');
        expect(contentOf(blocks)).toStrictEqual('2');
        expect(last(blocks).styles.color).toStrictEqual('light-red');
    });

    it('should parse \\x04 hex colours', () => {
        let blocks = formatIrcMessage('\x04ff5500,001122text\x04');
        expect(blocks[0].content).toStrictEqual('text');
        expect(blocks[0].styles.color).toStrictEqual('#ff5500');
        expect(blocks[0].styles.background).toStrictEqual('#001122');
        expect(last(blocks).styles.color).toBeUndefined();
        expect(last(blocks).styles.background).toBeUndefined();

        blocks = formatIrcMessage('\x04FF5500text');
        expect(last(blocks).styles.color).toStrictEqual('#ff5500');
        expect(last(blocks).styles.background).toBeUndefined();
        expect(last(blocks).content).toStrictEqual('text');
    });
});

describe('renderers/Html.js formatting', () => {
    const render = (str) => toHtml(formatIrcMessage(str), false);

    it('should render bold, italic and underline', () => {
        expect(render('\x02a\x02')).toStrictEqual('<span style="font-weight:bold;">a</span>');
        expect(render('\x1Da\x1D')).toStrictEqual('<span style="font-style:italic;">a</span>');
        expect(render('\x1Fa\x1F')).toStrictEqual('<span style="text-decoration:underline;">a</span>');
    });

    it('should render strikethrough', () => {
        const html = render('\x1Ea\x1E');
        expect(html).toContain('kiwi-irc-strikethrough');
        expect(html).toContain('text-decoration:line-through;');
    });

    it('should render combined underline and strikethrough', () => {
        const html = render('\x1F\x1Ea');
        expect(html).toContain('text-decoration:underline line-through;');
        expect(html).toContain('kiwi-irc-strikethrough');
    });

    it('should render monospace', () => {
        const html = render('\x11a\x11');
        expect(html).toContain('kiwi-irc-monospace');
        expect(html).toContain('font-family:monospace;');
    });

    it('should render reverse', () => {
        expect(render('\x16a\x16')).toContain('kiwi-irc-reverse');
    });

    it('should render nothing special after reset', () => {
        expect(render('\x02\x1E\x034,2\x0Fplain')).toStrictEqual('plain');
    });

    it('should render themed 0-15 colour classes', () => {
        const html = render('\x034,2text');
        expect(html).toContain('irc-fg-colour-light-red');
        expect(html).toContain('irc-bg-colour-blue');
        expect(html).not.toContain('color:#');
    });

    it('should render extended colours with classes and inline hex fallback', () => {
        const html = render('\x0352,88text');
        expect(html).toContain('irc-fg-colour-52');
        expect(html).toContain('irc-bg-colour-88');
        expect(html).toContain('color:#ff0000;');
        expect(html).toContain('background-color:#000000;');
    });

    it('should render 99 as default colour', () => {
        const html = render('\x034,2a\x0399b');
        const spans = html.split('</span>');
        expect(spans[0]).toContain('irc-fg-colour-light-red');
        expect(spans[1]).toContain('irc-bg-colour-blue');
        expect(spans[1]).not.toContain('irc-fg-colour');
        expect(spans[1]).not.toContain('colour-99');

        const bgOnly = render('\x0399,04text');
        expect(bgOnly).toContain('irc-bg-colour-light-red');
        expect(bgOnly).not.toContain('irc-fg-colour');
    });

    it('should preserve a non-digit trailing comma in rendered output', () => {
        expect(render('\x034,hello')).toContain('>,hello</span>');
        expect(render('\x0312,world')).toContain('>,world</span>');
    });

    it('should render \\x04 hex colours', () => {
        const html = render('\x04ff5500,001122text\x04');
        expect(html).toContain('color:#ff5500;');
        expect(html).toContain('background-color:#001122;');
        expect(html).toContain('>text</span>');
    });

    it('should escape html in formatted content', () => {
        expect(render('\x02<b>\x02')).toContain('&lt;b&gt;');
    });
});

describe('Misc.stripStyles()', () => {
    it('should strip colour codes without corrupting adjacent text', () => {
        const tests = [
            ['\x034text', 'text'],
            ['\x0304text', 'text'],
            ['\x034,2text', 'text'],
            ['\x0304,02text', 'text'],
            ['\x0399,99text', 'text'],
            ['\x0352,88text', 'text'],
            ['\x03text', 'text'],
            ['a\x03b\x03c', 'abc'],
            ['\x030442', '42'],
            ['\x034,hello', ',hello'],
            ['\x0312,world', ',world'],
        ];

        tests.forEach(([input, expected]) => {
            expect(Misc.stripStyles(input)).toStrictEqual(expected);
        });
    });

    it('should strip hex colour codes', () => {
        const tests = [
            ['\x04ff5500text', 'text'],
            ['\x04FF5500,001122text', 'text'],
            ['\x04ff5500,001122text\x04', 'text'],
            ['\x04text', 'text'],
            ['\x04ff5500,hello', ',hello'],
        ];

        tests.forEach(([input, expected]) => {
            expect(Misc.stripStyles(input)).toStrictEqual(expected);
        });
    });

    it('should strip formatting control characters', () => {
        ['\x02', '\x1D', '\x1F', '\x1E', '\x11', '\x16', '\x0F'].forEach((code) => {
            expect(Misc.stripStyles(`a${code}b${code}c`)).toStrictEqual('abc');
        });
        expect(Misc.stripStyles('\x02\x1D\x1F\x1E\x11\x16\x0Fplain')).toStrictEqual('plain');
    });

    it('should leave unformatted text untouched', () => {
        expect(Misc.stripStyles('plain, text 12,34')).toStrictEqual('plain, text 12,34');
        expect(Misc.stripStyles('')).toStrictEqual('');
    });
});
