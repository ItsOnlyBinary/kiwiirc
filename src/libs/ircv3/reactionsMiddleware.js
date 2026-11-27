'kiwi public';

/** @module */

import Irc from 'irc-framework';

const REACT_TAG = '+draft/react';
const UNREACT_TAG = '+draft/unreact';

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

function isNonEmptyString(val) {
    return typeof val === 'string' && val.length > 0;
}

/**
 * Extract a validated reaction payload from a parsed `tagmsg` / `message` event.
 * Returns null when the event carries no reaction or a malformed one:
 *  - both `+draft/react` and `+draft/unreact` present
 *  - missing `+reply` (or `+draft/reply`)
 *  - empty reaction value or missing sender nick
 * @param {object} event
 * @returns {object|null}
 */
export function parseReaction(event) {
    if (!event || !event.tags || typeof event.tags !== 'object') {
        return null;
    }

    const tags = event.tags;
    const hasReact = Object.prototype.hasOwnProperty.call(tags, REACT_TAG);
    const hasUnreact = Object.prototype.hasOwnProperty.call(tags, UNREACT_TAG);

    // Neither present, or both present (spec violation)
    if (hasReact === hasUnreact) {
        return null;
    }

    const replyMsgId = tags['+reply'] || tags['+draft/reply'] || '';
    const reaction = hasReact ? tags[REACT_TAG] : tags[UNREACT_TAG];

    if (!isNonEmptyString(replyMsgId) || !isNonEmptyString(reaction) || !event.nick) {
        return null;
    }

    return {
        type: hasReact ? 'react' : 'unreact',
        target: event.target || '',
        msgid: replyMsgId,
        reaction,
        nick: event.nick,
        ident: event.ident || '',
        hostname: event.hostname || '',
        time: event.time,
        tags: { ...tags },
        batch: event.batch || null,
    };
}

/**
 * IRCv3 `+draft/react` / `+draft/unreact` client tag middleware.
 */
export function reactionsMiddleware() {
    return function middleware(client, rawEvents, parsedEvents) {
        function sendReactionTag(target, msgid, reaction, tagName) {
            if (
                !isNonEmptyString(target) ||
                !msgid ||
                !isNonEmptyString(reaction) ||
                !reactions.isSupported()
            ) {
                return false;
            }

            const tags = {
                '+reply': String(msgid),
                [tagName]: String(reaction),
            };

            if (typeof client.tagmsg === 'function') {
                client.tagmsg(target, tags);
            } else {
                const MessageCtor = client.Message || Irc.Message;
                const msg = new MessageCtor('TAGMSG', target);
                msg.tags = tags;
                client.raw(msg);
            }
            return true;
        }

        const reactions = {
            isSupported() {
                const network = client && client.network;
                if (!network) {
                    return false;
                }
                if (typeof network.supportsTag === 'function') {
                    return Boolean(network.supportsTag('draft/react'));
                }
                return Boolean(
                    network.cap &&
                    typeof network.cap.isEnabled === 'function' &&
                    network.cap.isEnabled('message-tags')
                );
            },

            react(target, msgid, reaction) {
                return sendReactionTag(target, msgid, reaction, REACT_TAG);
            },

            unreact(target, msgid, reaction) {
                return sendReactionTag(target, msgid, reaction, UNREACT_TAG);
            },
        };

        client.reactions = reactions;

        // Handled on parsed events so both live messages and chathistory batch playback
        // (which irc-framework replays on BATCH -id) are processed in chronological order.
        // irc-framework emits both 'privmsg'/'notice'/'action' and 'message' for each
        // message, so only 'message' is inspected to process each line once.
        parsedEvents.use((command, event, clientInstance, next) => {
            if (command === 'tagmsg' || command === 'message') {
                const payload = parseReaction(event);
                if (payload) {
                    emitParsedEvent(clientInstance || client, 'reaction', payload);
                }
            }
            next();
        });
    };
}

export default reactionsMiddleware;
