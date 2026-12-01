'kiwi public';

import * as TextFormatting from '@/helpers/TextFormatting';
import * as Misc from '@/helpers/Misc';
import { getFixedChannel, isFixedChannelLocked } from '@/composables/useLayout';
import AliasRewriter from './AliasRewriter';
import { splitUtf8Lines, sendTaggedAction } from './ircv3';

// Map of commandName=commandHandlerFn
const inputCommands = {};

function addFixedChannelNotice(state, buffer, message) {
    if (!buffer) {
        return;
    }

    state.addMessage(buffer, {
        nick: '*',
        message: message || 'Cannot switch channels in fixed-channel mode.',
        type: 'error',
    });
}

export default class InputHandler {
    constructor(state) {
        this.state = state;
        this.aliasRewriter = new AliasRewriter();

        // Load the aliases from general settings
        this.aliasRewriter.importFromString(state.setting('aliases'));

        // Only watch the user setting changes in order to reload them
        state.$watch('user_settings.aliases', () => {
            this.aliasRewriter.importFromString(state.setting('aliases'));
        });

        this.listenForInput();
    }

    defaultContext() {
        return {
            network: this.state.getActiveNetwork(),
            buffer: this.state.getActiveBuffer(),
        };
    }

    validateContext(context) {
        if (
            typeof context !== 'object' ||
            !Object.prototype.hasOwnProperty.call(context, 'buffer') ||
            !Object.prototype.hasOwnProperty.call(context, 'network') ||
            typeof context.buffer !== 'object' ||
            typeof context.network !== 'object'
        ) {
            throw new TypeError('context must contain both network and buffer properties');
        }
    }

    listenForInput() {
        this.state.$on('input.raw', (input, context = this.defaultContext()) => {
            let lines = input.split('\n');
            lines.forEach((line) => this.processLine(line, context));
        });
    }

    processLine(rawLine, context = this.defaultContext()) {
        this.validateContext(context);
        const { network, buffer } = context;
        let line = rawLine;
        let stylesStrippedLine = Misc.stripStyles(line);

        // If no command specified, server buffers = send raw, channels/queries = send message
        let escapedCommand = stylesStrippedLine.substr(0, 2) === '//';
        if (stylesStrippedLine[0] !== '/' || escapedCommand) {
            if (escapedCommand) {
                line = line.substr(1);
            }

            if (buffer.isServer()) {
                line = '/quote ' + line;
            } else {
                line = '/msg ' + buffer.name + ' ' + line;
            }
        } else if (stylesStrippedLine[0] === '/' && line[0] !== '/') {
            // If attempting to send a /command but it has a colour code in front, use the
            // style stripped version of the line
            line = stylesStrippedLine;
        }

        let aliasVars = {
            network: network.name,
            server: network.connection.server,
            channel: network.isChannelName(buffer.name) ? buffer.name : '',
            query: network.isChannelName(buffer.name) ? '' : buffer.name,
            destination: buffer.name,
            nick: network.nick,
        };
        line = this.aliasRewriter.process(line, aliasVars);

        // An alias rewrite may have cancelled out the input
        if (!line) {
            return;
        }

        // Remove the / from the start of the line
        line = line.substr(1);

        let spaceIdx = line.indexOf(' ');
        if (spaceIdx === -1) spaceIdx = line.length;

        let command = line.substr(0, spaceIdx);
        let params = line.substr(spaceIdx + 1);

        let eventObj = {
            handled: false,
            raw: rawLine,
            command: command,
            params: params,
        };

        // Plugins may tap into this event to handle a command themselves
        this.state.$emit('input.command.' + command, eventObj, command, params, context);
        if (eventObj.handled) {
            return;
        }

        if (inputCommands[command.toLowerCase()]) {
            inputCommands[command.toLowerCase()].call(this, eventObj, command, params, context);
        }

        if (!eventObj.handled) {
            network.ircClient.raw(line);
        }
    }
}

/**
 * The actual handler functions for commands. Called in context of the InputHandler instance
 * inputCommand['the /command name'] = function(){};
 */

// /lines allows aliases to send multiple commands, separated by |
inputCommands.lines = function inputCommandLines(event, command, line) {
    event.handled = true;

    line.split('|').forEach((subLine) => {
        this.processLine(subLine.trim());
    });
};

function handleMessage(type, event, command, line, context) {
    event.handled = true;

    const { network } = context;

    let spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) spaceIdx = line.length;

    let bufferName = line.substr(0, spaceIdx);
    let message = line.substr(spaceIdx + 1);

    // Only trim whitespace from the end if we have existing content. Some people enjoy sending
    // pure whitespace messages which we don't want to interfere with
    if (message.replace(/\s+/g, '') !== '') {
        message = message.trimEnd();
    } else {
        // Windows uses \r\n for new lines as we split on \n trim \r from the end
        message = message.replace(/[\r]+$/, '');
    }

    // Make sure we have some text to actually send
    if (!message) {
        return;
    }

    let localBuffer = bufferName;
    let extractedTarget = network.ircClient.network.extractTargetGroup(bufferName);
    if (extractedTarget) {
        localBuffer = extractedTarget.target;
    }

    let buffer = localBuffer.length && this.state.getOrAddBufferByName(network.id, localBuffer);
    let textFormatType = 'privmsg';
    if (type === 'action') {
        textFormatType = 'action';
    } else if (type === 'notice') {
        textFormatType = 'notice';
    }

    let maxBytes = Math.max(
        1,
        ((network.ircClient &&
            network.ircClient.options &&
            network.ircClient.options.message_max_length) ||
            350) - (type === 'action' ? 9 : 0)
    );
    let chunks = splitUtf8Lines(message, maxBytes);
    if (chunks.length === 0 && message) {
        chunks = [String(message)];
    }

    let echoEnabled = Boolean(
        network.ircClient &&
        network.ircClient.echoMessage &&
        typeof network.ircClient.echoMessage.isEnabled === 'function' &&
        network.ircClient.echoMessage.isEnabled()
    );
    let labeledEnabled = Boolean(
        echoEnabled &&
        network.ircClient.labeled &&
        typeof network.ircClient.labeled.isSupported === 'function' &&
        network.ircClient.labeled.isSupported()
    );

    chunks.forEach((chunk) => {
        let chunkTags = {};
        if (labeledEnabled) {
            chunkTags.label = network.ircClient.labeled.nextLabel();
        }

        if (buffer) {
            let messageBody = TextFormatting.formatText(textFormatType, {
                nick: network.nick,
                text: chunk,
            });

            let newMessage = {
                time: Date.now(),
                nick: network.nick,
                message: messageBody,
                type: type,
                tags: chunkTags,
                pending: echoEnabled,
                label: chunkTags.label || null,
            };

            let addedMsg = this.state.addMessage(buffer, newMessage);
            if (echoEnabled && addedMsg && network.ircClient.echoMessage) {
                network.ircClient.echoMessage.trackPending({
                    message: addedMsg,
                    buffer,
                    target: bufferName,
                    type,
                    rawText: chunk,
                    formatted: true,
                    textFormatType,
                    label: chunkTags.label || null,
                });
            }
        }

        if (type === 'action') {
            sendTaggedAction(network.ircClient, bufferName, chunk, chunkTags);
        } else if (type === 'notice') {
            network.ircClient.notice(
                bufferName,
                chunk,
                Object.keys(chunkTags).length > 0 ? chunkTags : undefined
            );
        } else {
            network.ircClient.say(
                bufferName,
                chunk,
                Object.keys(chunkTags).length > 0 ? chunkTags : undefined
            );
        }
    });
}

inputCommands.msg = function inputCommandMsg(event, command, line, context) {
    handleMessage.call(this, 'privmsg', event, command, line, context);
};
inputCommands.action = function inputCommandMsg(event, command, line, context) {
    handleMessage.call(this, 'action', event, command, line, context);
};
inputCommands.notice = function inputCommandMsg(event, command, line, context) {
    handleMessage.call(this, 'notice', event, command, line, context);
};
inputCommands.dice = function inputCommandDice(event, command, line, context) {
    // /dice 100

    event.handled = true;
    const { network, buffer } = context;

    let sides = line.replace(/\D/g, '');
    sides = parseInt(sides || '0', 10);
    if (sides <= 0) {
        sides = 6;
    }
    let rndNumber = Math.floor(Math.random() * sides) + 1;

    let msg = TextFormatting.t('dice_roll', {
        sides: TextFormatting.formatNumber(sides),
        number: TextFormatting.formatNumber(rndNumber),
    });

    let echoEnabled = Boolean(
        network.ircClient &&
        network.ircClient.echoMessage &&
        typeof network.ircClient.echoMessage.isEnabled === 'function' &&
        network.ircClient.echoMessage.isEnabled()
    );
    let labeledEnabled = Boolean(
        echoEnabled &&
        network.ircClient.labeled &&
        typeof network.ircClient.labeled.isSupported === 'function' &&
        network.ircClient.labeled.isSupported()
    );
    let chunkTags = {};
    if (labeledEnabled) {
        chunkTags.label = network.ircClient.labeled.nextLabel();
    }

    let addedMsg = this.state.addMessage(buffer, {
        time: Date.now(),
        nick: network.nick,
        message: msg,
        type: 'action',
        tags: chunkTags,
        pending: echoEnabled,
        label: chunkTags.label || null,
    });
    if (echoEnabled && addedMsg && network.ircClient.echoMessage) {
        network.ircClient.echoMessage.trackPending({
            message: addedMsg,
            buffer,
            target: buffer.name,
            type: 'action',
            rawText: msg,
            formatted: false,
            label: chunkTags.label || null,
        });
    }
    sendTaggedAction(network.ircClient, buffer.name, msg, chunkTags);
};

inputCommands.sasl = function inputCommandSasl(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    const trimmed = (line || '').trim();
    if (!trimmed) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Usage: /sasl <account> <password>',
            type: 'error',
        });
        return;
    }

    const tokens = trimmed.split(/\s+/);
    let mechanism = 'PLAIN';
    let account = '';
    let password = '';

    const firstUpper = tokens[0].toUpperCase();
    if (firstUpper === 'EXTERNAL') {
        mechanism = 'EXTERNAL';
        account = tokens[1] || '';
        password = tokens.slice(2).join(' ');
    } else if (firstUpper === 'PLAIN' && tokens.length >= 3) {
        mechanism = 'PLAIN';
        account = tokens[1];
        password = tokens.slice(2).join(' ');
    } else {
        account = tokens[0];
        password = tokens.slice(1).join(' ');
    }

    if (mechanism !== 'EXTERNAL' && (!account || !password)) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Usage: /sasl <account> <password>',
            type: 'error',
        });
        return;
    }

    if (
        !network.ircClient ||
        !network.ircClient.sasl ||
        typeof network.ircClient.sasl.isSupported !== 'function' ||
        !network.ircClient.sasl.isSupported()
    ) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'SASL authentication is not available on this network.',
            type: 'error',
        });
        return;
    }

    const res = network.ircClient.sasl.authenticate(account, password, mechanism);
    if (res && typeof res.catch === 'function') {
        res.catch(() => {});
    }
};

inputCommands.ctcp = function inputCommandCtcp(event, command, line, context) {
    event.handled = true;
    const { network } = context;

    let params = line.split(' ');
    let target = params.shift();
    let ctcpType = params.shift();

    if (!ctcpType || !target) {
        return;
    }

    network.ircClient.ctcpRequest(...[target, ctcpType].concat(params));
};

inputCommands.join = function inputCommandJoin(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let bufferObjs = Misc.extractBuffers(line);
    const locked = isFixedChannelLocked(this.state);
    const fixedChannel = locked ? getFixedChannel(this.state) : '';

    // handle join without any buffers specified
    if (bufferObjs.length === 0) {
        // join the active channel if its not joined
        if (buffer.isChannel() && !buffer.joined) {
            if (!locked || buffer.name.toLowerCase() === fixedChannel.toLowerCase()) {
                network.ircClient.join(buffer.name, buffer.key);
                return;
            }
            addFixedChannelNotice(this.state, buffer);
            return;
        }

        // report an error if the user tries to join without specifying the channel
        this.state.addMessage(buffer, {
            nick: '*',
            message: TextFormatting.t('error_no_channel_join'),
            type: 'error',
        });
        return;
    }

    // Only switch to the first channel we join if multiple are being joined
    let hasSwitchedActiveBuffer = false;
    let notifiedLocked = false;
    bufferObjs.forEach((bufferObj) => {
        // /join 0 parts all channels and is only ever used to troll IRC newbies.
        // Just disable it entirely.
        if (bufferObj.name === '0') {
            return;
        }

        // Prepend a # channel prefix if not specified already
        let chanName = network.isChannelName(bufferObj.name) ?
            bufferObj.name :
            '#' + bufferObj.name;

        if (locked && chanName.toLowerCase() !== fixedChannel.toLowerCase()) {
            if (!notifiedLocked) {
                addFixedChannelNotice(this.state, buffer);
                notifiedLocked = true;
            }
            return;
        }

        let newBuffer = this.state.addBuffer(network.id, chanName);

        if (newBuffer && !hasSwitchedActiveBuffer) {
            this.state.setActiveBuffer(network.id, newBuffer.name);
            hasSwitchedActiveBuffer = true;
        }

        if (bufferObj.key) {
            newBuffer.key = bufferObj.key;
        }

        network.ircClient.join(chanName, bufferObj.key);
    });
};

inputCommands.part = function inputCommandPart(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let bufferNames = [];
    let message = '';

    if (line === '') {
        // /part
        bufferNames = [buffer.name];
    } else {
        let lineParts = line.split(' ');
        if (network.isChannelName(lineParts[0])) {
            // /part #channel,#possible_channel possible part message
            bufferNames = lineParts[0].split(',').filter(Boolean);
            message = lineParts.slice(1).join(' ');
        } else {
            // /part possible part message
            bufferNames = [buffer.name];
            message = line;
        }
    }

    const locked = isFixedChannelLocked(this.state);
    const fixedChannel = locked ? getFixedChannel(this.state) : '';
    let notifiedLocked = false;

    bufferNames.forEach((bufferName) => {
        if (locked && bufferName && bufferName.toLowerCase() === fixedChannel.toLowerCase()) {
            if (!notifiedLocked) {
                addFixedChannelNotice(this.state, buffer, 'Cannot leave the fixed channel.');
                notifiedLocked = true;
            }
            return;
        }
        network.ircClient.part(bufferName, message);
    });
};

inputCommands.quit = function inputCommandQuit(event, command, line, context) {
    event.handled = true;

    const { network } = context;
    network.ircClient.quit(line);
};

inputCommands.topic = function inputCommandTopic(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let bufferName = '';
    let newTopic = '';

    if (line === '') {
        // /topic
        return;
    }

    let lineParts = line.split(' ');
    if (network.isChannelName(lineParts[0])) {
        // /topic #channel a topic
        bufferName = lineParts[0];
        newTopic = lineParts.slice(1).join(' ');
    } else {
        // /topic a topic
        bufferName = buffer.name;
        newTopic = line;
    }

    network.ircClient.setTopic(bufferName, newTopic);
};

inputCommands.kick = function inputCommandKick(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let toKick = '';
    let bufferName = '';
    let kickReason = '';

    if (line === '') {
        // No params given
        return;
    }

    let lineParts = line.split(' ');

    if (network.isChannelName(lineParts[0])) {
        bufferName = lineParts.shift();
    }

    toKick = lineParts.shift();
    kickReason = lineParts.join(' ');

    if (!bufferName) {
        bufferName = buffer.name;
    }
    if (!toKick) {
        return;
    }

    network.ircClient.raw('KICK', bufferName, toKick, kickReason);
};

inputCommands.ignore = function inputCommandIgnore(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    const trimmed = (line || '').trim();
    if (!trimmed) {
        const rules = this.state.ignores ? this.state.ignores.listIgnores(network) : [];
        if (rules.length === 0) {
            this.state.addMessage(buffer, {
                nick: '*',
                message: 'No active ignore rules.',
                type: 'message',
            });
            return;
        }

        const lines = rules.map((rule) => {
            const scopeLabel = rule.scope === 'global' ? 'global' : (rule.netKey || 'network');
            const noteSuffix = rule.note ? ` — ${rule.note}` : '';
            return `[${rule.id}] ${rule.mask} (${scopeLabel})${noteSuffix}`;
        });

        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Active ignores:\n' + lines.join('\n'),
            type: 'message',
        });
        return;
    }

    const tokens = trimmed.split(/\s+/);
    let scope = 'network';
    let target = '';
    let noteTokens = [];

    if (tokens[0] === '--global' || tokens[0] === '-g') {
        scope = 'global';
        target = tokens[1] || '';
        noteTokens = tokens.slice(2);
    } else {
        target = tokens[0] || '';
        if (tokens[1] === '--global' || tokens[1] === '-g') {
            scope = 'global';
            noteTokens = tokens.slice(2);
        } else {
            noteTokens = tokens.slice(1);
        }
    }

    if (!target) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Usage: /ignore [--global|-g] <nick|mask|$a:account> [note]',
            type: 'message',
        });
        return;
    }

    const note = noteTokens.join(' ');
    if (this.state.ignores) {
        const rule = this.state.ignores.addSmartIgnore(network, target, { scope, note });
        if (rule) {
            const scopeLabel = rule.scope === 'global' ? 'global' : 'network';
            this.state.addMessage(buffer, {
                nick: '*',
                message: `Ignoring ${rule.mask} (${scopeLabel})`,
                type: 'message',
            });
        } else {
            this.state.addMessage(buffer, {
                nick: '*',
                message: `Invalid ignore mask: ${target}`,
                type: 'error',
            });
        }
        return;
    }

    let user = this.state.getUser(network.id, target);
    if (user) {
        user.ignore = true;
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Ignoring ' + user.nick,
            type: 'message',
        });
    }
};

inputCommands.unignore = function inputCommandUnignore(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    const query = (line || '').trim().split(/\s+/)[0];
    if (!query) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'Usage: /unignore <id|nick|mask|$a:account>',
            type: 'message',
        });
        return;
    }

    let removed = [];
    if (this.state.ignores) {
        removed = this.state.ignores.removeMatchingIgnores(network, query);
    }

    let user = this.state.getUser(network.id, query);
    let clearedUserFlag = false;
    if (user && user.ignore) {
        const stillIgnored = this.state.ignores ? this.state.ignores.isIgnored(network, user) : false;
        if (!stillIgnored) {
            user.ignore = false;
            clearedUserFlag = true;
        }
    }

    if (removed.length > 0) {
        const masks = removed.map((r) => r.mask).join(', ');
        this.state.addMessage(buffer, {
            nick: '*',
            message: `No longer ignoring ${masks}`,
            type: 'message',
        });
    } else if (clearedUserFlag && user) {
        this.state.addMessage(buffer, {
            nick: '*',
            message: 'No longer ignoring ' + user.nick,
            type: 'message',
        });
    } else {
        this.state.addMessage(buffer, {
            nick: '*',
            message: `No matching ignore rule found for ${query}`,
            type: 'message',
        });
    }
};

inputCommands.close = function inputCommandClose(event, command, line, context) {
    event.handled = true;
    const { network, buffer: contextBuffer } = context;

    let bufferNames = line.split(/[, ]/).filter(Boolean);
    if (bufferNames.length === 0) {
        const activeBuffer = this.state.getActiveBuffer();
        if (activeBuffer) {
            bufferNames = [activeBuffer.name];
        }
    }

    const locked = isFixedChannelLocked(this.state);
    const fixedChannel = locked ? getFixedChannel(this.state) : '';
    let notifiedLocked = false;

    bufferNames.forEach((bufferName) => {
        if (locked && bufferName && bufferName.toLowerCase() === fixedChannel.toLowerCase()) {
            if (!notifiedLocked) {
                addFixedChannelNotice(
                    this.state,
                    contextBuffer || this.state.getActiveBuffer(),
                    'Cannot close the fixed channel.'
                );
                notifiedLocked = true;
            }
            return;
        }

        let buffer = network.bufferByName(bufferName);
        if (!buffer) {
            return;
        }

        this.state.removeBuffer(buffer);
    });
};

inputCommands.query = function inputCommandQuery(event, command, line, context) {
    event.handled = true;
    const { network, buffer: contextBuffer } = context;

    if (isFixedChannelLocked(this.state)) {
        addFixedChannelNotice(
            this.state,
            contextBuffer || this.state.getActiveBuffer(),
            'Cannot switch channels in fixed-channel mode.'
        );
        return;
    }

    let pos = line.indexOf(' ');
    if (pos === -1) {
        pos = line.length;
    }

    let nick = line.substr(0, pos);
    let message = line.substr(pos + 1);

    let buffer = this.state.getOrAddBufferByName(network.id, nick);

    this.state.setActiveBuffer(network.id, buffer.name);

    if (message) {
        this.state.$emit('input.raw', '/msg ' + buffer.name + ' ' + message);
    }
};

inputCommands.invite = function inputCommandInvite(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let lineParts = line.split(' ');
    let nick = lineParts.shift();
    let channel = lineParts.shift();

    if (!channel) {
        channel = buffer.name;
    }

    if (!network.isChannelName(channel)) {
        return;
    }

    network.ircClient.raw('INVITE', nick, channel);
    this.state.addMessage(buffer, {
        nick: '*',
        message: `Invited ${nick} to ${channel}`,
        type: 'message',
    });
};

inputCommands.nick = function inputCommandNick(event, command, line, context) {
    event.handled = true;
    const { network } = context;

    let spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) spaceIdx = line.length;

    let newNick = line.substr(0, spaceIdx);
    network.ircClient.changeNick(newNick);
};

inputCommands.away = function inputCommandAway(event, command, line) {
    event.handled = true;

    let network = this.state.getActiveNetwork();
    network.ircClient.raw('AWAY', line || 'Currently away');
};

inputCommands.back = function inputCommandBack(event) {
    event.handled = true;

    let network = this.state.getActiveNetwork();
    network.ircClient.raw('AWAY');
};

inputCommands.quote = function inputCommandQuote(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    // Sending a manual CAP command triggers raw CAPs to be shown in the server tab
    if (line.split(' ')[0].toLowerCase() === 'cap') {
        network.setting('show_raw_caps', true);
    }

    if (buffer.isServer()) {
        this.state.addMessage(buffer, {
            time: Date.now(),
            nick: '',
            message: line,
        });
    }

    network.ircClient.raw(line);
};

inputCommands.whois = function inputCommandWhois(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let parts = line.split(' ');

    network.ircClient.whois(parts[0], parts[0], (whoisData) => {
        if (whoisData.error) {
            let messageBody = TextFormatting.formatText('whois_error', {
                nick: whoisData.nick,
                text: whoisData.error,
            });
            this.state.addMessage(buffer, {
                time: Date.now(),
                nick: '',
                message: messageBody,
                type: 'error',
            });
            return;
        }

        let out = [];
        let display = (message) => {
            if (!message) {
                return;
            }

            out.push(message);
        };
        let formats = {
            mask: 'is {{nick}}!{{user}}@{{host}} * ({{real_name}})',
            from: 'is connecting from {{actual_hostname}} {{actual_ip}}',
            channels: 'is on {{channels}}',
            server: 'is using {{server}} ({{server_info}})',
            operator: '{{operator}}',
            modes: '{{modes}}',
            account: 'is logged in as {{account}}',
            registered_nick: '{{registered_nick}}',
            secure: 'is using a secure connection',
            idle: 'has been idle for {{idle}}',
            country: '{{country}}',
            certfp: '{{certfp}}',
            logon: 'connected on {{logon}}',

            // The following entries will be ignored from whoisData as display() ignores
            // empty lines.
            nick: '',
            user: '',
            ident: '',
            hostname: '',
            real_name: '',
            actual_ip: '',
            server_info: '',
            actual_hostname: '',
            country_code: '',
        };

        // Display a select few entries first to keep a consistent order, and then
        // show any extra information at the end
        if (whoisData.nick && whoisData.hostname) {
            display(formats.mask
                .replace('{{nick}}', whoisData.nick)
                .replace('{{user}}', whoisData.ident)
                .replace('{{host}}', whoisData.hostname)
                .replace('{{real_name}}', whoisData.real_name));
        }
        if (whoisData.actual_hostname && whoisData.actual_ip) {
            display(formats.from
                .replace('{{actual_hostname}}', whoisData.actual_hostname)
                .replace('{{actual_ip}}', whoisData.actual_ip));
        }
        if (whoisData.country) {
            display(formats.country.replace('{{country}}', whoisData.country));
        }
        if (whoisData.channels) {
            display(formats.channels.replace('{{channels}}', whoisData.channels.trim()));
        }
        if (whoisData.server) {
            display(formats.server
                .replace('{{server}}', whoisData.server)
                .replace('{{server_info}}', whoisData.server_info));
        }
        if (whoisData.operator) {
            display(formats.operator.replace('{{operator}}', whoisData.operator));
        }
        if (whoisData.modes) {
            display(formats.modes.replace('{{modes}}', whoisData.modes));
        }
        if (whoisData.account) {
            display(formats.account.replace('{{account}}', whoisData.account));
        }
        if (whoisData.registered_nick) {
            display(formats.registered_nick.replace('{{registered_nick}}', whoisData.registered_nick));
        }
        if (whoisData.secure) {
            display(formats.secure);
        }
        if (whoisData.certfp) {
            display(formats.certfp.replace('{{certfp}}', whoisData.certfp));
        }
        if (whoisData.idle) {
            let idleSeconds = Math.floor(parseInt(whoisData.idle, 10));
            display(formats.idle.replace('{{idle}}', TextFormatting.formatDuration(idleSeconds)));
        }
        if (whoisData.logon) {
            let logonTime = parseInt(whoisData.logon, 10);
            if (!Number.isNaN(logonTime)) {
                let logonDate = new Date(logonTime * 1000);
                display(formats.logon.replace('{{logon}}', logonDate));
            }
        }

        Object.entries(whoisData).forEach(([key, val]) => {
            // Only include lines we haven't already used
            if (typeof formats[key] === 'undefined') {
                // Some keys such as `special` are arrays of values
                if (Array.isArray(val)) {
                    val.forEach((v) => display(`${key}: ${v}`));
                } else {
                    display(`${key}: ${val}`);
                }
            }
        });

        this.state.addMessage(buffer, {
            nick: whoisData.nick,
            message: out.join('\n'),
            type: 'whois',
        });
    });
};

inputCommands.whowas = function inputCommandWhowas(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    let parts = line.split(' ');

    network.ircClient.whowas(parts[0], parts[0], (whowasData) => {
        if (whowasData.error) {
            let messageBody = TextFormatting.formatText('whowas_error', {
                nick: whowasData.nick,
                text: whowasData.error,
            });
            this.state.addMessage(buffer, {
                time: Date.now(),
                nick: '',
                message: messageBody,
                type: 'whowas',
            });
            return;
        }

        ['whowas_ident', 'whowas_server'].forEach((prop) => {
            let messageBody = TextFormatting.formatText(prop, {
                nick: whowasData.nick,
                ident: whowasData.ident,
                host: whowasData.hostname,
                name: whowasData.real_name,
                server: whowasData.server,
                info: whowasData.server_info,
            });

            this.state.addMessage(buffer, {
                time: Date.now(),
                nick: whowasData.nick,
                message: messageBody,
                type: 'whowas',
            });
        });
    });
};

inputCommands.mode = function inputCommandMode(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    // /mode [target] [+-modes]
    let target = buffer.isChannel() ?
        buffer.name :
        network.nick;

    let parts = line.split(' ').filter(Boolean);

    if (line && line[0] !== '+' && line[0] !== '-') {
        target = parts.shift();
    }

    if (parts[0]) {
        // parts[0] = the mode(s)
        // parts[1] = optional mode arguments

        // If we're asking for a ban or invite list, show the response in the active channel
        if (['+b', '+I'].includes(parts[0]) && !parts[1]) {
            let flagKey = (parts[0] === '+b')
                ? 'requested_banlist'
                : 'requested_invitelist';

            buffer.flag(flagKey, true);

            // An IRCd may fuck up and simply not reply to a MODE command. Give a few seconds
            // for it to reply and if not, ignore our request was sent
            setTimeout(() => {
                buffer.flag(flagKey, false);
            }, 4000);
        }

        network.ircClient.mode(target, parts[0], parts.splice(1));
    } else {
        // No modes specified will request the modes for the target
        network.ircClient.mode(target);

        if (target === buffer.name) {
            // If we have requested modes for the active channel then flag it to show
            // the response in the buffer itself. Wait a few seconds before removing
            // the flag as there is no way to determine that everything has been received.
            buffer.flags.requested_modes = true;
            setTimeout(() => {
                buffer.flags.requested_modes = false;
            }, 4000);
        }
    }
};

inputCommands.names = function inputCommandNames(event, command, line, context) {
    event.handled = true;
    const { network, buffer } = context;

    // /names [#channel]

    let args = line;

    if (!args) {
        args = buffer.name;
    }

    network.ircClient.raw('NAMES ' + args);
};

inputCommands.inject = function inputCommandInject(event, command, line, context) {
    event.handled = true;
    const { network } = context;

    let connection = network.ircClient.connection;
    connection.addReadBuffer(line);
};

inputCommands.clear = function inputCommandClear(event, command, line, context) {
    event.handled = true;
    const { buffer } = context;

    buffer.clearMessages();

    this.state.addMessage(buffer, {
        nick: '*',
        message: 'Scrollback cleared',
    });
};

inputCommands.echo = function inputCommandEcho(event, command, line, context) {
    event.handled = true;
    const { buffer } = context;

    this.state.addMessage(buffer, {
        nick: '*',
        message: line,
    });
};

inputCommands.set = function inputCommandSet(event, command, line, context) {
    event.handled = true;
    const { buffer } = context;

    let setting = '';
    let spacePos = line.indexOf(' ');

    if (spacePos > -1) {
        // Anything after the space becomes the new setting value
        // false = boolean false
        // true = boolean true
        // off = boolean false
        // on = boolean true
        // "false" = string false
        // "true" = string true
        setting = line.substr(0, spacePos);
        let value = line.substr(spacePos + 1).trim();
        switch (value.toLowerCase().trim()) {
            case 'true':
            case 'on':
                value = true;
                break;
            case 'false':
            case 'off':
                value = false;
                break;
            default:
        }

        // Unquote any quoted values
        // ie.  "true" should jsut be the string true
        if (value[0] === '"' && value[value.length - 1] === '"') {
            value = value.substr(1, value.length - 2);
        }

        this.state.setting(setting, value);
    } else {
        setting = line;
    }

    this.state.addMessage(buffer, {
        nick: '*',
        message: `${setting} = ${this.state.setting(setting)}`,
    });
};

inputCommands.list = function inputCommandList(event, command, line, context) {
    event.handled = true;
    const { network } = context;

    if (!network.channel_list.length && network.channel_list_state !== 'updating') {
        network.channel_list_state = 'updating';
        network.ircClient.raw('LIST ' + line);
    }

    network.showServerBuffer('channels');
};

inputCommands.server = function inputCommandServer(event, command, line) {
    event.handled = true;

    if (this.state.getSetting('settings.restricted')) {
        return;
    }

    let parts = line.split(' ');
    let serverAddr = parts[0];
    let serverPort = parts[1] || 6667;
    let serverTls = false;
    let serverPassword = parts[2];
    let nick = parts[3] || 'ircuser';

    if (serverPort[0] === '+') {
        serverTls = true;
        serverPort = parseInt(serverPort.substr(1), 10);
    } else {
        serverTls = false;
        serverPort = parseInt(serverPort, 10);
    }

    this.state.addNetwork(serverAddr, nick, {
        server: serverAddr,
        port: serverPort,
        tls: serverTls,
        password: serverPassword,
    });
};

inputCommands.beep = function inputCommandBeep(event) {
    event.handled = true;
    this.state.$emit('audio.bleep');
};

inputCommands.notify = function inputCommandNotify(event, command, line) {
    event.handled = true;
    this.state.$emit('notification.show', line);
};
