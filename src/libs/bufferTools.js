'kiwi public';

import getState from '@/libs/state';

export function orderBuffers(buffers) {
    // Since vuejs will sort in-place and update views when .sort is called
    // on an array, clone it first so that we have a plain array to sort
    let list = buffers.map((b) => b);

    list = list.filter((buffer) => !buffer.isServer());
    list = list.sort((a, b) => {
        let order = 0;
        if (a.isChannel() && b.isQuery()) {
            order = -1;
        } else if (a.isQuery() && b.isChannel()) {
            order = 1;
        } else {
            order = a.name.localeCompare(b.name);
        }

        return order;
    });

    return list;
}

export function compareMessages(a, b) {
    if (a.time > b.time) {
        return 1;
    }
    if (b.time > a.time) {
        return -1;
    }
    if (a.instance_num > b.instance_num) {
        return 1;
    }
    if (b.instance_num > a.instance_num) {
        return -1;
    }
    return 0;
}

export function insertSortedMessage(list, msg) {
    if (list.length === 0 || compareMessages(list[list.length - 1], msg) <= 0) {
        list.push(msg);
        return list.length - 1;
    }

    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        let mid = (lo + hi) >>> 1;
        if (compareMessages(list[mid], msg) <= 0) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }

    list.splice(lo, 0, msg);
    return lo;
}

export function mergeSortedMessages(list, incoming) {
    if (!incoming || incoming.length === 0) {
        return list;
    }

    let sortedIncoming = incoming.slice().sort(compareMessages);
    if (list.length === 0 || compareMessages(list[list.length - 1], sortedIncoming[0]) <= 0) {
        for (let i = 0; i < sortedIncoming.length; i++) {
            list.push(sortedIncoming[i]);
        }
        return list;
    }

    let merged = new Array(list.length + sortedIncoming.length);
    let i = 0;
    let j = 0;
    let k = 0;
    while (i < list.length && j < sortedIncoming.length) {
        if (compareMessages(list[i], sortedIncoming[j]) <= 0) {
            merged[k++] = list[i++];
        } else {
            merged[k++] = sortedIncoming[j++];
        }
    }
    while (i < list.length) {
        merged[k++] = list[i++];
    }
    while (j < sortedIncoming.length) {
        merged[k++] = sortedIncoming[j++];
    }

    list.length = merged.length;
    for (let idx = 0; idx < merged.length; idx++) {
        list[idx] = merged[idx];
    }

    return list;
}

function isSortedMessages(list) {
    for (let i = 1; i < list.length; i++) {
        if (compareMessages(list[i - 1], list[i]) > 0) {
            return false;
        }
    }
    return true;
}

export function orderedMessages(buffer, opts = {}) {
    let state = getState();
    let network = buffer.getNetwork();
    let currentNick = network ? network.nick : '';
    let bufferMessages = buffer.getMessages();

    // Hack; We need to make vue aware that we depend on buffer.message_count in order to
    // get the messagelist to update its DOM, as the change of message_count alerts
    // us that the messages have changed. This is done so that vue does not have to make
    // every emssage reactive which gets very expensive.
    /* eslint-disable no-unused-vars */
    let ignoredVar = buffer.message_count;

    let sorted = isSortedMessages(bufferMessages);

    if (opts.noFilter) {
        if (opts.inPlace) {
            if (!sorted) {
                bufferMessages.sort(compareMessages);
            }
            return bufferMessages;
        }

        let messages = bufferMessages.slice(0, bufferMessages.length);
        if (!sorted) {
            messages.sort(compareMessages);
        }
        return messages;
    }

    let messages = bufferMessages;
    if (!sorted) {
        messages = opts.inPlace ?
            bufferMessages :
            bufferMessages.slice(0, bufferMessages.length);
        messages.sort(compareMessages);
    }

    let messageTypesToShowSetting = {
        // message.type: 'settings_name'
        traffic: 'show_joinparts',
        topic: 'show_topics',
        nick: 'show_nick_changes',
        mode: 'show_mode_changes',
        presence: 'show_presence_changes',
    };

    let hiddenMessageTypes = Object.keys(messageTypesToShowSetting)
        .filter((type) => !buffer.setting(messageTypesToShowSetting[type]));

    let typeExtraIncludesSelf = (message) => message.type_extra &&
        message.type_extra.endsWith('_self');

    let settingShowTopicInHeader = buffer.setting('show_topic_in_header');

    let list = [];
    for (let i = messages.length - 1; i >= 0; i--) {
        // don't include hidden message types
        if (hiddenMessageTypes.includes(messages[i].type) && !typeExtraIncludesSelf(messages[i])) {
            continue;
        }

        // Ignored users have the ignore flag set
        if (messages[i].ignore) {
            continue;
        }

        // Don't show the first connection message. Channels are only interested in
        // the joining message at first. Dis/connection messages are only relevant here
        // if the dis/connection happens between messages (during a conversation)
        if (messages[i].type === 'connection' && i === 0) {
            continue;
        }

        if (
            messages[i].type === 'topic' &&
            messages[i].type_extra === 'topic_join' &&
            !state.ui.is_narrow &&
            settingShowTopicInHeader
        ) {
            continue;
        }

        // When we join a channel the topic is usually sent next. But this looks
        // ugly when rendered. So we switch the topic + join messages around so
        // that the topic is first in the message list.
        if (
            messages[i].type === 'topic' &&
            messages[i - 1] &&
            messages[i - 1].type === 'traffic' &&
            messages[i - 1].nick === currentNick
        ) {
            list.push(messages[i - 1]);
            list.push(messages[i]);
            i--;
        } else {
            list.push(messages[i]);
        }
    }

    return list.reverse();
}

export function getNextBuffer() {
    return getBufferFromDirection(1);
}

export function getPreviousBuffer() {
    return getBufferFromDirection(-1);
}

function getBufferFromDirection(direction) {
    let state = getState();
    let network = state.getActiveNetwork();
    let buffer = state.getActiveBuffer();

    if (!network || !buffer) {
        return null;
    }

    let ordered = orderBuffers(network.buffers);
    let index = ordered.findIndex((b) => b.name === buffer.name) + direction;

    if (index >= ordered.length || index < 0) {
        network = getNetworkFromDirection(direction);
        ordered = orderBuffers(network.buffers);
        buffer = (direction === 1) ? ordered[0] : ordered[ordered.length - 1];
    } else {
        buffer = ordered[index];
    }
    return buffer;
}

function getNetworkFromDirection(direction) {
    let state = getState();
    let network = state.getActiveNetwork();
    for (let i = 0; i < state.networks.length; i++) {
        let index = state.networks.findIndex((n) => n.id === network.id) + direction;

        if (index >= state.networks.length && state.networks.length >= 0) {
            network = state.networks[0];
        } else if (index < 0) {
            network = state.networks[state.networks.length - 1];
        } else {
            network = state.networks[index];
        }
        if (network.buffers.length > 1) {
            return network;
        }
    }
    return network;
}
