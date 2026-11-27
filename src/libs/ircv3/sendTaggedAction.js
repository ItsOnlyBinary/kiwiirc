'kiwi public';

/** @module */

import Irc from 'irc-framework';
import { splitUtf8Lines } from './utf8Split';

/**
 * Send a CTCP ACTION message with optional IRCv3 message tags, working around
 * irc-framework@4.14.0's `client.action()` which does not forward tags.
 * @param {object} ircClient
 * @param {string} target
 * @param {string} message
 * @param {object} [tags={}]
 * @returns {string[]}
 */
export function sendTaggedAction(ircClient, target, message, tags = {}) {
    if (!ircClient || !target || message === null || typeof message === 'undefined') {
        return [];
    }

    const maxMessageLength = (ircClient.options && ircClient.options.message_max_length) || 350;
    // Subtract non-content CTCP framing bytes: "\x01ACTION \x01" (9 bytes)
    const maxBytes = Math.max(1, maxMessageLength - 9);
    const blocks = splitUtf8Lines(message, maxBytes);
    const MessageCtor = ircClient.Message || Irc.Message;
    const hasTags = Boolean(tags && typeof tags === 'object' && Object.keys(tags).length > 0);

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        const ircMsg = new MessageCtor('PRIVMSG', target, '\x01ACTION ' + block + '\x01');
        if (hasTags) {
            ircMsg.tags = { ...tags };
        }
        ircClient.raw(ircMsg);
    }

    return blocks;
}

export default sendTaggedAction;
