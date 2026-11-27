'kiwi public';

/** @module */

import { splitUtf8Lines, utf8ByteLength } from './utf8Split';
import { sendTaggedAction } from './sendTaggedAction';
import { standardRepliesMiddleware, parseStandardReply } from './standardRepliesMiddleware';
import { labeledResponseMiddleware } from './labeledResponseMiddleware';
import { echoMessageMiddleware } from './echoMessageMiddleware';
import { postConnectSaslMiddleware } from './postConnectSaslMiddleware';
import {
    readMarkerMiddleware,
    formatReadMarkerTimestamp,
    parseMarkRead
} from './readMarkerMiddleware';
import { redactionMiddleware, parseRedact } from './redactionMiddleware';
import { reactionsMiddleware, parseReaction } from './reactionsMiddleware';
import {
    netsplitMiddleware,
    normaliseBatchType,
    isCollapsedBatchEvent
} from './netsplitMiddleware';

/**
 * Validate an ISUPPORT draft/ICON (`network-icon`) URL.
 * Only `https:` URLs with a non-empty hostname are permitted.
 * @param {string} rawUrl
 * @returns {string}
 */
export function validateNetworkIconUrl(rawUrl) {
    if (typeof rawUrl !== 'string') {
        return '';
    }
    const trimmed = rawUrl.trim();
    if (!trimmed) {
        return '';
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' || !parsed.hostname) {
            return '';
        }
        return trimmed;
    } catch {
        return '';
    }
}

/**
 * Check if an IRCv3 tags object contains the `bot` tag (`bot-mode` spec).
 * Clients must check tag presence and ignore any tag value.
 * @param {object} tags
 * @returns {boolean}
 */
export function hasBotTag(tags) {
    return Boolean(
        tags &&
        typeof tags === 'object' &&
        Object.prototype.hasOwnProperty.call(tags, 'bot')
    );
}

/**
 * Register all IRCv3 protocol foundation middlewares on an `irc-framework` client.
 * @param {object} ircClient
 * @param {object} state
 * @param {object} network
 * @returns {object}
 */
export function registerIrcV3Middlewares(ircClient, state, network) {
    if (!ircClient || typeof ircClient.use !== 'function') {
        return ircClient;
    }

    ircClient.use(standardRepliesMiddleware());
    ircClient.use(labeledResponseMiddleware());
    ircClient.use(echoMessageMiddleware(state, network));
    ircClient.use(postConnectSaslMiddleware(state, network));
    ircClient.use(readMarkerMiddleware(state, network));
    ircClient.use(redactionMiddleware(state, network));
    ircClient.use(reactionsMiddleware(state, network));
    ircClient.use(netsplitMiddleware(state, network));

    return ircClient;
}

export {
    splitUtf8Lines,
    utf8ByteLength,
    sendTaggedAction,
    standardRepliesMiddleware,
    parseStandardReply,
    labeledResponseMiddleware,
    echoMessageMiddleware,
    postConnectSaslMiddleware,
    readMarkerMiddleware,
    formatReadMarkerTimestamp,
    parseMarkRead,
    redactionMiddleware,
    parseRedact,
    reactionsMiddleware,
    parseReaction,
    netsplitMiddleware,
    normaliseBatchType,
    isCollapsedBatchEvent
};

export default registerIrcV3Middlewares;
