'kiwi public';

/** @module */

const sharedEncoder = new TextEncoder();

/**
 * Compute the UTF-8 byte length of a string.
 * @param {string} str
 * @returns {number}
 */
export function utf8ByteLength(str) {
    const s = String(str ?? '');
    return sharedEncoder.encode(s).length;
}

/**
 * Split a single line into chunks of at most `maxBytes` UTF-8 bytes without
 * ever splitting inside a multi-byte UTF-8 sequence or UTF-16 surrogate pair.
 * Prefers breaking on space boundaries when possible.
 * @param {string} line
 * @param {number} maxBytes
 * @returns {string[]}
 */
function splitSingleLineUtf8(line, maxBytes) {
    if (utf8ByteLength(line) <= maxBytes) {
        return [line];
    }

    const codepoints = Array.from(line);
    const cpBytes = codepoints.map((cp) => utf8ByteLength(cp));
    const chunks = [];
    let start = 0;

    while (start < codepoints.length) {
        let end = start;
        let bytes = 0;
        let lastSpace = -1;
        let hasNonSpaceBeforeLastSpace = false;
        let seenNonSpace = false;

        while (end < codepoints.length) {
            const nextBytes = cpBytes[end];
            if (bytes + nextBytes > maxBytes) {
                if (end === start) {
                    // Single codepoint exceeds maxBytes (e.g. 4-byte emoji with maxBytes < 4);
                    // emit it as its own chunk to prevent an infinite loop.
                    end = start + 1;
                }
                break;
            }

            bytes += nextBytes;
            if (codepoints[end] === ' ') {
                if (seenNonSpace) {
                    lastSpace = end;
                    hasNonSpaceBeforeLastSpace = true;
                }
            } else {
                seenNonSpace = true;
            }
            end++;
        }

        if (end >= codepoints.length) {
            chunks.push(codepoints.slice(start, end).join(''));
            break;
        }

        if (codepoints[end] === ' ' && seenNonSpace) {
            chunks.push(codepoints.slice(start, end).join(''));
            start = (end + 1 < codepoints.length) ? end + 1 : end;
        } else if (lastSpace > start && hasNonSpaceBeforeLastSpace) {
            chunks.push(codepoints.slice(start, lastSpace).join(''));
            start = lastSpace + 1;
        } else {
            chunks.push(codepoints.slice(start, end).join(''));
            start = end;
        }
    }

    return chunks;
}

/**
 * Split outgoing text into lines and UTF-8 byte-bounded chunks.
 * @param {string} text
 * @param {number} [maxBytes=350]
 * @returns {string[]}
 */
export function splitUtf8Lines(text, maxBytes = 350) {
    if (text === null || typeof text === 'undefined') {
        return [];
    }

    const str = String(text);
    if (str === '') {
        return [];
    }

    const limit = Math.max(1, Number(maxBytes) || 350);
    const rawLines = str.split(/\r\n|\n|\r/);
    const lines = rawLines.filter((line) => line.length > 0);
    const chunks = [];

    for (let i = 0; i < lines.length; i++) {
        const lineChunks = splitSingleLineUtf8(lines[i], limit);
        for (let j = 0; j < lineChunks.length; j++) {
            chunks.push(lineChunks[j]);
        }
    }

    return chunks;
}

export default splitUtf8Lines;
