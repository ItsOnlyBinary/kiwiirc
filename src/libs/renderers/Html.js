'kiwi public';

import { escapeHtml } from '@/helpers/utils';
import { renderIconSvg } from '@/helpers/Icons';
import { getIrcColourClass, getIrcColourStyle } from '@/helpers/IrcColours';
import getState from '@/libs/state';
import * as EmojiProvider from '@/libs/EmojiProvider';

export default render;

function render(blocks, renderEmoticons) {
    const state = getState();
    const showEmoticons = typeof renderEmoticons === 'undefined' ?
        state.setting('buffers.show_emoticons') :
        !!renderEmoticons;

    const retHtml = blocks.reduce((html, block) => {
        let style = '';
        let classes = '';
        const textDecorations = [];

        Object.keys(block.styles).forEach((s) => {
            if (s === 'underline') {
                textDecorations.push('underline');
            } else if (s === 'strikethrough') {
                classes += 'kiwi-irc-strikethrough ';
                textDecorations.push('line-through');
            } else if (s === 'bold') {
                style += 'font-weight:bold;';
            } else if (s === 'italic') {
                style += 'font-style:italic;';
            } else if (s === 'monospace') {
                classes += 'kiwi-irc-monospace ';
                style += 'font-family:monospace;';
            } else if (s === 'reverse') {
                classes += 'kiwi-irc-reverse ';
            } else if (s === 'quote') {
                classes += 'kiwi-formatting-extras-quote ';
            } else if (s === 'block') {
                classes += 'kiwi-formatting-extras-block ';
            } else if (s === 'color') {
                const fgClass = getIrcColourClass(block.styles[s], false);
                if (fgClass) {
                    classes += `${fgClass} `;
                }
                style += getIrcColourStyle(block.styles[s], false);
            } else if (s === 'background') {
                const bgClass = getIrcColourClass(block.styles[s], true);
                if (bgClass) {
                    classes += `${bgClass} `;
                }
                style += getIrcColourStyle(block.styles[s], true);
            }
        });

        if (textDecorations.length > 0) {
            style = `text-decoration:${textDecorations.join(' ')};` + style;
        }

        let content;
        switch (block.type) {
            case 'url':
                content = linkifyUrl(block, {
                    addHandle: state.setting('buffers.show_link_previews'),
                    handleClass: 'u-link kiwi-messagelist-message-linkhandle',
                    handleContent: renderIconSvg(
                        'arrow-up-right-from-square',
                        'kiwi-messagelist-message-linkhandle-icon'
                    ),
                });
                break;
            case 'user':
                content = linkifyUser(block);
                break;
            case 'channel':
                content = linkifyChannel(block);
                break;
            case 'emoji':
                content = EmojiProvider.blockToHtml(block, blocks.length === 1, showEmoticons);
                break;
            default:
                content = escapeHtml(block.content);
        }

        return html + buildSpan(content, classes, style);
    }, '');

    return `${retHtml}`;
}

function linkifyUrl(block, _opts) {
    let opts = _opts || {};
    let nice = '';

    // Shorten the displayed URL if it's going to be too long
    if (block.content.length > 100) {
        nice = escapeHtml(block.content.substr(0, 100)) + '...';
    } else {
        nice = escapeHtml(block.content);
    }

    // Make the link clickable
    let href = block.meta.url.replace(/"/g, '%22');
    let out = `<a target="_blank" href="${href}" rel="noopener noreferrer" class="u-link">${nice}</a>`;

    if (opts.addHandle) {
        let cssClass = opts.handleClass || '';
        let content = opts.handleContent || '';
        out += `<a data-url="${escapeHtml(block.meta.url)}" class="${cssClass}">${content}</a>`;
    }

    return out;
}

function linkifyUser(block) {
    let escaped = escapeHtml(block.meta.user);
    let colour = block.meta.colour;

    return `<a class="kiwi-nick" data-nick="${escaped}"` +
        (colour ? ` style="color:${colour};"` : '') +
        `>${escaped}</a>`;
}

function linkifyChannel(block) {
    return `<a class="u-link kiwi-channel" data-channel-name="${escapeHtml(block.meta.channel)}">${escapeHtml(block.content)}</a>`;
}

function buildSpan(content, classes, style) {
    if (style === '' && classes === '') {
        return content;
    }

    return (
        '<span' +
        (style !== '' ? ` style="${style}"` : '') +
        (classes !== '' ? ` class="${classes}"` : '') +
        `>${content}</span>`
    );
}
