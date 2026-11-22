const { test, expect } = require('@playwright/test');
const { createMockIrcServer } = require('./mock-irc-server');

const LOCAL_URL_PREFIXES = [
    'http://127.0.0.1',
    'http://localhost',
    'ws://127.0.0.1',
    'ws://localhost',
    'data:',
    'blob:',
];

async function blockExternalRequests(page) {
    await page.route('**/*', (route) => {
        const url = route.request().url();
        const isLocal = LOCAL_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
        if (isLocal) {
            return route.continue();
        }
        return route.abort();
    });
}

function buildMockConfig(mockPort, overrides = {}) {
    return {
        windowTitle: 'Kiwi IRC E2E',
        startupScreen: 'welcome',
        restricted: false,
        theme: 'Default',
        themes: [
            { name: 'Default', url: 'static/themes/default' },
        ],
        startupOptions: {
            server: '127.0.0.1',
            port: mockPort,
            tls: false,
            direct: true,
            channel: '#test',
            nick: 'e2euser',
            state_key: '',
            ...(overrides.startupOptions || {}),
        },
        embedly: {
            key: '',
        },
        plugins: overrides.plugins || [],
    };
}

async function mockConfigRoute(page, config) {
    await page.route(/\/static\/config\.json(\?.*)?$/, (route) => (
        route.fulfill({
            status: 200,
            contentType: 'application/json; charset=utf-8',
            body: JSON.stringify(config),
        })
    ));
}

test.describe('KiwiIRC baseline E2E smoke tests', () => {
    let mockServer;

    test.beforeEach(async() => {
        mockServer = await createMockIrcServer();
    });

    test.afterEach(async() => {
        if (mockServer) {
            await mockServer.close();
            mockServer = null;
        }
    });

    test('boots against dist/ and renders the welcome startup screen with zero pageerrors', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        await blockExternalRequests(page);
        await mockConfigRoute(page, buildMockConfig(mockServer.port));

        await page.goto('/');

        const form = page.locator('.kiwi-welcome-simple-form');
        await expect(form).toBeVisible();

        const inputs = form.locator('input.u-input');
        await expect(inputs.nth(0)).toHaveValue('e2euser');
        await expect(inputs.nth(1)).toHaveValue('#test');

        const startButton = page.locator('.kiwi-welcome-simple-start');
        await expect(startButton).toBeVisible();
        await expect(startButton).toBeEnabled();

        expect(pageErrors).toEqual([]);
    });

    test('connects to mock IRC server, joins #test, receives and sends PRIVMSG', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        await blockExternalRequests(page);
        await mockConfigRoute(page, buildMockConfig(mockServer.port));

        await page.goto('/');

        const joinPromise = mockServer.waitForCommand('JOIN');
        await page.locator('.kiwi-welcome-simple-start').click();

        const joinCmd = await joinPromise;
        expect(joinCmd.params[0]).toBe('#test');

        const editor = page.locator('.kiwi-controlinput-input .kiwi-ircinput-editor');
        await expect(editor).toBeVisible();
        await expect(page.locator('.kiwi-header-name')).toContainText('#test');

        mockServer.broadcast(':alice!alice@mock.host PRIVMSG #test :Hello from mock IRC!');

        const messageList = page.locator('.kiwi-messagelist');
        await expect(messageList).toContainText('alice');
        await expect(messageList).toContainText('Hello from mock IRC!');

        const privmsgPromise = mockServer.waitForCommand('PRIVMSG');
        await editor.click();
        await page.keyboard.type('Hello back from Playwright!');
        await page.keyboard.press('Enter');

        const privmsgCmd = await privmsgPromise;
        expect(privmsgCmd.params[0]).toBe('#test');
        expect(privmsgCmd.params[1]).toBe('Hello back from Playwright!');

        await expect(messageList).toContainText('Hello back from Playwright!');
        expect(pageErrors).toEqual([]);
    });

    test('loads runtime plugin using kiwi.require() and kiwi.replaceModule()', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        const pluginUrl = 'static/plugins/e2e-replace-plugin.js';
        const pluginScript = `
window.kiwi.plugin('e2e-replace-plugin', function(kiwi) {
    var textFormatting = kiwi.require('helpers/TextFormatting');
    var containerHeader = kiwi.require('components/ContainerHeader');

    window.__e2ePluginState = {
        ran: true,
        hasTextFormatting: Boolean(textFormatting && typeof textFormatting.formatNumber === 'function'),
        formattedNumber: textFormatting ? textFormatting.formatNumber(1234567) : null,
        hasContainerHeader: Boolean(containerHeader),
    };

    kiwi.replaceModule('components/ContainerHeader', {
        props: ['buffer', 'sidebarState'],
        render: function() {
            return kiwi.Vue.h(
                'div',
                {
                    class: 'kiwi-header kiwi-e2e-replaced-header',
                    'data-e2e-replaced': 'true',
                },
                'Replaced Header: ' + (this.buffer ? this.buffer.name : '')
            );
        },
    });
});
`;

        await blockExternalRequests(page);
        await mockConfigRoute(
            page,
            buildMockConfig(mockServer.port, {
                plugins: [
                    { name: 'e2e-replace-plugin', url: pluginUrl },
                ],
            })
        );
        await page.route(/\/static\/plugins\/e2e-replace-plugin\.js(\?.*)?$/, (route) => (
            route.fulfill({
                status: 200,
                contentType: 'application/javascript; charset=utf-8',
                body: pluginScript,
            })
        ));

        await page.goto('/');

        await page.waitForFunction(() => Boolean(window.__e2ePluginState));
        const pluginState = await page.evaluate(() => window.__e2ePluginState);
        expect(pluginState).toEqual({
            ran: true,
            hasTextFormatting: true,
            formattedNumber: '1,234,567',
            hasContainerHeader: true,
        });

        const joinPromise = mockServer.waitForCommand('JOIN');
        await page.locator('.kiwi-welcome-simple-start').click();
        await joinPromise;

        const replacedHeader = page.locator('.kiwi-e2e-replaced-header[data-e2e-replaced="true"]');
        await expect(replacedHeader).toBeVisible();
        await expect(replacedHeader).toHaveText('Replaced Header: #test');
        expect(pageErrors).toEqual([]);
    });
});
