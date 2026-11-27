'kiwi public';

/** @module */

import * as TextFormatting from '@/helpers/TextFormatting';

const SELF_PM_TOMBSTONE_TTL_MS = 30000;
const NUMERIC_ERROR_REGEX = /^[45]\d\d$/;

/**
 * IRCv3 echo-message middleware with optimistic pending message reconciliation
 * and labeled-response self-PM disambiguation.
 * @param {object} state
 * @param {object} network
 */
export function echoMessageMiddleware(state, network) {
    return function middleware(client, rawEvents, parsedEvents) {
        const pendingByLabel = new Map();
        const pendingQueue = [];
        const recentSelfPmEchoes = [];

        function getSelfNick() {
            return (
                (client && client.user && client.user.nick) ||
                (network && network.nick) ||
                ''
            );
        }

        function pruneSelfPmTombstones(now = Date.now()) {
            for (let i = recentSelfPmEchoes.length - 1; i >= 0; i--) {
                if (recentSelfPmEchoes[i].expiresAt <= now) {
                    recentSelfPmEchoes.splice(i, 1);
                }
            }
        }

        function removeEntry(entry) {
            if (!entry) {
                return;
            }
            if (entry.timer) {
                clearTimeout(entry.timer);
                entry.timer = null;
            }
            if (entry.label && pendingByLabel.get(entry.label) === entry) {
                pendingByLabel.delete(entry.label);
            }
            const idx = pendingQueue.indexOf(entry);
            if (idx !== -1) {
                pendingQueue.splice(idx, 1);
            }
        }

        function markEntryFailed(entry) {
            if (!entry) {
                return false;
            }
            removeEntry(entry);
            const pendingMsg = entry.message;
            if (pendingMsg) {
                pendingMsg.pending = false;
                pendingMsg.failed = true;
            }
            if (entry.buffer) {
                entry.buffer.message_count = (entry.buffer.message_count || 0) + 1;
            }
            return true;
        }

        function applyReconciliation(entry, event) {
            removeEntry(entry);

            const pendingMsg = entry.message;
            const buffer = entry.buffer;
            if (!pendingMsg) {
                return null;
            }

            pendingMsg.pending = false;
            pendingMsg.failed = false;

            const eventTags = (event && event.tags) || {};
            pendingMsg.tags = {
                ...(pendingMsg.tags || {}),
                ...eventTags,
            };

            const serverMsgId = eventTags.msgid || eventTags['draft/msgid'] || null;
            if (serverMsgId) {
                const oldId = pendingMsg.id;
                if (buffer && buffer.messagesObj && buffer.messagesObj.messageIds) {
                    if (oldId && buffer.messagesObj.messageIds[oldId] === pendingMsg) {
                        delete buffer.messagesObj.messageIds[oldId];
                    }
                    buffer.messagesObj.messageIds[serverMsgId] = pendingMsg;
                }
                pendingMsg.msgid = serverMsgId;
                pendingMsg.id = serverMsgId;
            }

            if (event && event.time) {
                const localTime = (
                    client &&
                    client.network &&
                    typeof client.network.timeToLocal === 'function'
                )
                    ? client.network.timeToLocal(event.time)
                    : event.time;
                pendingMsg.server_time = event.time;
                pendingMsg.time = localTime;
            }

            if (event && typeof event.message === 'string') {
                let expectedBody = event.message;
                if (entry.formatted) {
                    expectedBody = TextFormatting.formatText(entry.textFormatType, {
                        nick: event.nick,
                        username: event.ident,
                        host: event.hostname,
                        text: event.message,
                    });
                }
                if (pendingMsg.message !== expectedBody) {
                    pendingMsg.message = expectedBody;
                    pendingMsg.hasRendered = false;
                    pendingMsg.html = '';
                }
            }

            if (buffer) {
                buffer.message_count = (buffer.message_count || 0) + 1;
            }

            if (event) {
                event._echoReconciled = true;
            }

            return pendingMsg;
        }

        function reconcile(event) {
            if (!event) {
                return false;
            }
            if (event._echoReconciled) {
                return true;
            }

            // Never reconcile chathistory replay messages against live optimistic messages
            if (event.batch && event.batch.type === 'chathistory') {
                return false;
            }

            const selfNick = getSelfNick();
            if (!selfNick || !event.nick || event.nick.toLowerCase() !== selfNick.toLowerCase()) {
                return false;
            }

            const selfLower = selfNick.toLowerCase();
            const targetLower = String(event.target || '').toLowerCase();
            const isSelfPm = Boolean(targetLower && targetLower === selfLower);
            const eventType = String(event.type || 'privmsg').toLowerCase();
            const eventTags = event.tags || {};
            const eventLabel = eventTags.label || null;

            pruneSelfPmTombstones();

            // 1. Labeled echo match
            if (eventLabel && pendingByLabel.has(eventLabel)) {
                const entry = pendingByLabel.get(eventLabel);
                applyReconciliation(entry, event);

                // In a self-PM with echo-message + labeled-response, the server sends two copies:
                // one echoed with @label and one delivered without @label (in either order).
                if (isSelfPm && !entry._unlabeledSelfPmSeen) {
                    recentSelfPmEchoes.push({
                        targetLower,
                        type: eventType,
                        rawText: entry.rawText,
                        echoText: typeof event.message === 'string' ? event.message : entry.rawText,
                        msgid: eventTags.msgid || eventTags['draft/msgid'] || null,
                        expiresAt: Date.now() + SELF_PM_TOMBSTONE_TTL_MS,
                    });
                }

                return true;
            }

            // 2. Unlabeled duplicate self-PM suppression when echo-message + labeled-response are active
            if (isSelfPm && !eventLabel) {
                // Case 2a: The labeled copy already arrived and left a tombstone
                let tombstoneIdx = -1;
                for (let i = 0; i < recentSelfPmEchoes.length; i++) {
                    const item = recentSelfPmEchoes[i];
                    if (
                        item.targetLower === targetLower &&
                        item.type === eventType &&
                        (item.rawText === event.message || item.echoText === event.message)
                    ) {
                        tombstoneIdx = i;
                        break;
                    }
                }
                if (tombstoneIdx === -1) {
                    for (let i = 0; i < recentSelfPmEchoes.length; i++) {
                        const item = recentSelfPmEchoes[i];
                        if (item.targetLower === targetLower && item.type === eventType) {
                            tombstoneIdx = i;
                            break;
                        }
                    }
                }
                if (tombstoneIdx !== -1) {
                    recentSelfPmEchoes.splice(tombstoneIdx, 1);
                    event._echoReconciled = true;
                    return true;
                }

                // Case 2b: The unlabeled delivery copy arrived BEFORE the labeled echo copy
                let pendingLabeledSelfPm = null;
                for (let i = 0; i < pendingQueue.length; i++) {
                    const item = pendingQueue[i];
                    if (
                        item.label &&
                        !item._unlabeledSelfPmSeen &&
                        item.targetLower === targetLower &&
                        item.type === eventType &&
                        item.rawText === event.message
                    ) {
                        pendingLabeledSelfPm = item;
                        break;
                    }
                }
                if (!pendingLabeledSelfPm) {
                    for (let i = 0; i < pendingQueue.length; i++) {
                        const item = pendingQueue[i];
                        if (
                            item.label &&
                            !item._unlabeledSelfPmSeen &&
                            item.targetLower === targetLower &&
                            item.type === eventType
                        ) {
                            pendingLabeledSelfPm = item;
                            break;
                        }
                    }
                }
                if (pendingLabeledSelfPm) {
                    pendingLabeledSelfPm._unlabeledSelfPmSeen = true;
                    event._echoReconciled = true;
                    return true;
                }
            }

            // 3. Fallback matching when echo-message is active without labeled-response
            // (or if server stripped the label tag)
            let fallbackEntry = null;
            for (let i = 0; i < pendingQueue.length; i++) {
                const item = pendingQueue[i];
                if (
                    item.targetLower === targetLower &&
                    item.type === eventType &&
                    item.rawText === event.message
                ) {
                    fallbackEntry = item;
                    break;
                }
            }
            if (!fallbackEntry) {
                for (let i = 0; i < pendingQueue.length; i++) {
                    const item = pendingQueue[i];
                    if (item.targetLower === targetLower && item.type === eventType) {
                        fallbackEntry = item;
                        break;
                    }
                }
            }

            if (fallbackEntry) {
                applyReconciliation(fallbackEntry, event);
                return true;
            }

            return false;
        }

        const echoMessage = {
            isEnabled() {
                return Boolean(
                    client &&
                    client.network &&
                    client.network.cap &&
                    typeof client.network.cap.isEnabled === 'function' &&
                    client.network.cap.isEnabled('echo-message')
                );
            },

            trackPending(opts = {}) {
                const {
                    message,
                    buffer = null,
                    target = '',
                    type = 'privmsg',
                    rawText = '',
                    formatted = false,
                    textFormatType = null,
                    label = null,
                    timeoutMs = 15000,
                } = opts;

                if (!message) {
                    return null;
                }

                const effectiveLabel = label || message.label || (message.tags && message.tags.label) || null;
                message.pending = true;
                message.failed = false;
                if (effectiveLabel) {
                    message.label = effectiveLabel;
                }

                const resolvedType = String(type || message.type || 'privmsg').toLowerCase();
                let resolvedFormatType = textFormatType;
                if (!resolvedFormatType) {
                    if (resolvedType === 'action') {
                        resolvedFormatType = 'action';
                    } else if (resolvedType === 'notice') {
                        resolvedFormatType = 'notice';
                    } else {
                        resolvedFormatType = 'privmsg';
                    }
                }

                const targetName = String(target || (buffer && buffer.name) || '');
                const entry = {
                    message,
                    buffer,
                    target: targetName,
                    targetLower: targetName.toLowerCase(),
                    type: resolvedType,
                    rawText: String(rawText ?? message.message ?? ''),
                    formatted: Boolean(formatted),
                    textFormatType: resolvedFormatType,
                    label: effectiveLabel,
                    createdAt: Date.now(),
                    timer: null,
                    _unlabeledSelfPmSeen: false,
                };

                if (timeoutMs > 0) {
                    entry.timer = setTimeout(() => {
                        markEntryFailed(entry);
                    }, timeoutMs);
                }

                pendingQueue.push(entry);
                if (effectiveLabel) {
                    pendingByLabel.set(effectiveLabel, entry);
                }

                return entry;
            },

            reconcile,

            failByLabel(label) {
                if (!label || !pendingByLabel.has(label)) {
                    return false;
                }
                return markEntryFailed(pendingByLabel.get(label));
            },

            getPendingCount() {
                return pendingQueue.length;
            },

            clearAll(markFailed = true) {
                recentSelfPmEchoes.length = 0;
                const entries = pendingQueue.slice();
                for (let i = 0; i < entries.length; i++) {
                    if (markFailed) {
                        markEntryFailed(entries[i]);
                    } else {
                        removeEntry(entries[i]);
                    }
                }
            },
        };

        client.echoMessage = echoMessage;

        if (typeof client.on === 'function') {
            client.on('socket close', () => {
                echoMessage.clearAll(true);
            });
        }

        rawEvents.use((command, message, rawLine, clientInstance, next) => {
            const upper = String(command || (message && message.command) || '').toUpperCase();
            const label = message && message.tags && message.tags.label;
            if (
                label &&
                pendingByLabel.has(label) &&
                (NUMERIC_ERROR_REGEX.test(upper) || upper === 'ERROR')
            ) {
                markEntryFailed(pendingByLabel.get(label));
            }
            next();
        });

        parsedEvents.use((command, event, clientInstance, next) => {
            // Note: irc-framework emits both 'message' and 'privmsg'/'notice'/'action'
            // for every incoming message. Only reconcile on 'message' so each incoming
            // IRC line is processed once.
            if (command === 'message') {
                reconcile(event);
                next();
                return;
            }

            if (
                command === 'standard reply' &&
                event &&
                String(event.type || '').toUpperCase() === 'FAIL' &&
                event.tags &&
                event.tags.label &&
                pendingByLabel.has(event.tags.label)
            ) {
                markEntryFailed(pendingByLabel.get(event.tags.label));
            } else if (
                command === 'irc error' &&
                event &&
                event.tags &&
                event.tags.label &&
                pendingByLabel.has(event.tags.label)
            ) {
                markEntryFailed(pendingByLabel.get(event.tags.label));
            }

            next();
        });
    };
}

export default echoMessageMiddleware;
