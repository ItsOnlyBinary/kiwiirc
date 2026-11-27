'kiwi public';

/** @module */

import * as Colours from '@/helpers/Colours';

export const IRC_COLOUR_NAMES = {
    0: 'white',
    1: 'black',
    2: 'blue',
    3: 'green',
    4: 'light-red',
    5: 'brown',
    6: 'purple',
    7: 'orange',
    8: 'yellow',
    9: 'light-green',
    10: 'cyan',
    11: 'light-cyan',
    12: 'light-blue',
    13: 'pink',
    14: 'grey',
    15: 'light-grey',
};

export const IRC_COLOUR_DEFAULT_HEX = {
    0: '#ffffff',
    1: '#000000',
    2: '#00007f',
    3: '#009300',
    4: '#ff0000',
    5: '#7f0000',
    6: '#9c009c',
    7: '#fc7f00',
    8: '#ffff00',
    9: '#00fc00',
    10: '#009393',
    11: '#00ffff',
    12: '#0000fc',
    13: '#ff00ff',
    14: '#7f7f7f',
    15: '#d2d2d2',
};

const EXTENDED_HEX = {
    16: '#470000',
    17: '#472100',
    18: '#474700',
    19: '#324700',
    20: '#004700',
    21: '#00472c',
    22: '#004747',
    23: '#002747',
    24: '#000047',
    25: '#2e0047',
    26: '#470047',
    27: '#47002a',
    28: '#740000',
    29: '#743a00',
    30: '#747400',
    31: '#517400',
    32: '#007400',
    33: '#007449',
    34: '#007474',
    35: '#004074',
    36: '#000074',
    37: '#4b0074',
    38: '#740074',
    39: '#740045',
    40: '#b50000',
    41: '#b56300',
    42: '#b5b500',
    43: '#7db500',
    44: '#00b500',
    45: '#00b571',
    46: '#00b5b5',
    47: '#0063b5',
    48: '#0000b5',
    49: '#7500b5',
    50: '#b500b5',
    51: '#b5006b',
    52: '#ff0000',
    53: '#ff8c00',
    54: '#ffff00',
    55: '#b2ff00',
    56: '#00ff00',
    57: '#00ff9c',
    58: '#00ffff',
    59: '#008cff',
    60: '#0000ff',
    61: '#a500ff',
    62: '#ff00ff',
    63: '#ff0098',
    64: '#ff5959',
    65: '#ffb459',
    66: '#ffff71',
    67: '#cfff60',
    68: '#6fff6f',
    69: '#65ffc9',
    70: '#6dffff',
    71: '#59b4ff',
    72: '#5959ff',
    73: '#c459ff',
    74: '#ff66ff',
    75: '#ff59bc',
    76: '#ff9c9c',
    77: '#ffd39c',
    78: '#ffff9c',
    79: '#e2ff9c',
    80: '#9cff9c',
    81: '#9cffdb',
    82: '#9cffff',
    83: '#9cd3ff',
    84: '#9c9cff',
    85: '#dc9cff',
    86: '#ff9cff',
    87: '#ff94d3',
    88: '#000000',
    89: '#131313',
    90: '#282828',
    91: '#363636',
    92: '#4d4d4d',
    93: '#656565',
    94: '#818181',
    95: '#9f9f9f',
    96: '#bcbcbc',
    97: '#e2e2e2',
    98: '#ffffff',
};

const NAME_TO_CODE = Object.create(null);
Object.keys(IRC_COLOUR_NAMES).forEach((codeStr) => {
    const code = parseInt(codeStr, 10);
    NAME_TO_CODE[IRC_COLOUR_NAMES[code]] = code;
});
NAME_TO_CODE.default = 99;

export const IRC_COLOURS = Object.create(null);
for (let code = 0; code <= 15; code++) {
    IRC_COLOURS[code] = {
        code,
        name: IRC_COLOUR_NAMES[code],
        hex: IRC_COLOUR_DEFAULT_HEX[code],
    };
}
for (let code = 16; code <= 98; code++) {
    IRC_COLOURS[code] = {
        code,
        name: String(code),
        hex: EXTENDED_HEX[code],
    };
}
IRC_COLOURS[99] = {
    code: 99,
    name: 'default',
    hex: null,
};

export const IRC_COLOUR_LIST = Array.from({ length: 100 }, (_, i) => IRC_COLOURS[i]);
export const IRC_STANDARD_COLOURS = IRC_COLOUR_LIST.slice(0, 16);
export const IRC_EXTENDED_COLOURS = IRC_COLOUR_LIST.slice(16, 99);

/**
 * Normalize an IRC colour code or name to an integer 0..99, or null if invalid.
 * @param {number|string|null|undefined} code
 * @returns {number|null}
 */
export function normalizeIrcColourCode(code) {
    if (code === null || typeof code === 'undefined' || code === '') {
        return null;
    }

    if (typeof code === 'number') {
        if (Number.isInteger(code) && code >= 0 && code <= 99) {
            return code;
        }
        return null;
    }

    if (typeof code === 'string') {
        const trimmed = code.trim().toLowerCase();
        if (typeof NAME_TO_CODE[trimmed] === 'number') {
            return NAME_TO_CODE[trimmed];
        }
        if (/^[0-9]{1,2}$/.test(trimmed)) {
            const num = parseInt(trimmed, 10);
            if (num >= 0 && num <= 99) {
                return num;
            }
        }
    }

    return null;
}

/**
 * Return the Kiwi CSS class name for an IRC colour code (0..98) or colour name.
 * Returns '' for 99 (default), raw hex strings, or invalid values.
 * @param {number|string} code
 * @param {boolean} [isBg=false]
 * @returns {string}
 */
export function getIrcColourClass(code, isBg = false) {
    const prefix = isBg ? 'irc-bg-colour-' : 'irc-fg-colour-';
    const num = normalizeIrcColourCode(code);
    if (num === null || num === 99) {
        return '';
    }
    if (num >= 0 && num <= 15) {
        return `${prefix}${IRC_COLOUR_NAMES[num]}`;
    }
    return `${prefix}${num}`;
}

/**
 * Return the hex string (#rrggbb) for an IRC colour code (0..98) or raw #rrggbb hex string,
 * or null for 99 / invalid.
 * @param {number|string} code
 * @returns {string|null}
 */
export function getIrcColourHex(code) {
    if (typeof code === 'string' && /^#[0-9a-fA-F]{6}$/.test(code.trim())) {
        return code.trim().toLowerCase();
    }
    const num = normalizeIrcColourCode(code);
    if (num === null || num === 99) {
        return null;
    }
    return IRC_COLOURS[num] ? IRC_COLOURS[num].hex : null;
}

/**
 * Return inline CSS declaration for extended IRC colours (16..98) or raw #rrggbb hex strings.
 * For 0..15, returns '' because theme CSS styles .irc-fg-colour-<name> / .irc-bg-colour-<name>.
 * @param {number|string} code
 * @param {boolean} [isBg=false]
 * @returns {string}
 */
export function getIrcColourStyle(code, isBg = false) {
    const prop = isBg ? 'background-color' : 'color';
    if (typeof code === 'string' && /^#[0-9a-fA-F]{6}$/.test(code.trim())) {
        return `${prop}:${code.trim().toLowerCase()};`;
    }
    const num = normalizeIrcColourCode(code);
    if (num === null || num < 16 || num > 98) {
        return '';
    }
    const hex = IRC_COLOURS[num].hex;
    return hex ? `${prop}:${hex};` : '';
}

/**
 * Map a CSS colour string (#rgb, #rrggbb, rgb(...), or IRC colour name) to the nearest 0..98 IRC colour code.
 * Helpful for HTML paste normalization in Plan 12.
 * @param {string} cssColour
 * @returns {number|null}
 */
export function findNearestIrcColourCode(cssColour) {
    if (!cssColour || typeof cssColour !== 'string') {
        return null;
    }
    const direct = normalizeIrcColourCode(cssColour);
    if (direct !== null) {
        return direct;
    }

    let rgb = null;
    const trimmed = cssColour.trim().toLowerCase();
    if (trimmed.startsWith('#')) {
        rgb = Colours.hex2rgb(trimmed);
    } else {
        const m = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (m) {
            rgb = {
                r: parseInt(m[1], 10),
                g: parseInt(m[2], 10),
                b: parseInt(m[3], 10),
            };
        }
    }

    if (!rgb) {
        return null;
    }

    let bestCode = 0;
    let bestDist = Infinity;
    for (let code = 0; code <= 98; code++) {
        const targetRgb = Colours.hex2rgb(IRC_COLOURS[code].hex);
        if (!targetRgb) {
            continue;
        }
        const dr = rgb.r - targetRgb.r;
        const dg = rgb.g - targetRgb.g;
        const db = rgb.b - targetRgb.b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
            bestDist = dist;
            bestCode = code;
            if (dist === 0) {
                break;
            }
        }
    }

    return bestCode;
}
