const fs = require('fs');
const http = require('http');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { createMockIrcServer } = require('./mock-irc-server');

const DIST_ROOT = path.resolve(__dirname, '../../dist');
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg',
};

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

function extractBuiltAssetTags() {
    const distHtmlPath = path.resolve(__dirname, '../../dist/index.html');
    const distHtml = fs.readFileSync(distHtmlPath, 'utf8');
    const stylesheetTags = distHtml.match(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi) || [];
    const scriptTags = distHtml.match(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*><\/script>/gi) || [];
    return {
        stylesheetTags,
        scriptTags,
    };
}

function buildHostEmbedHtml(config) {
    const { stylesheetTags, scriptTags } = extractBuiltAssetTags();
    const serializedConfig = JSON.stringify(config).replace(/</g, '\\u003c');

    return [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '    <meta charset="utf-8">',
        '    <title>Host Video Portal</title>',
        `    ${stylesheetTags.join('\n    ')}`,
        '</head>',
        '<body>',
        '    <h1 id="host-title" style="font-size: 32px; color: rgb(18, 52, 86); margin: 24px 0;">Live Stream</h1>',
        '    <input id="host-search" type="text" placeholder="Search host..." />',
        '    <div id="kiwi-host" style="width: 320px; height: 540px; border: 1px solid #ccc;"></div>',
        `    <script>window.kiwiConfig = function() { return ${serializedConfig}; };</script>`,
        `    ${scriptTags.join('\n    ')}`,
        '</body>',
        '</html>',
    ].join('\n');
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
        layout: {
            ...(overrides.layout || {}),
        },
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

function createEmbedHostServer(config) {
    const html = buildHostEmbedHtml(config);
    const server = http.createServer((req, res) => {
        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(parsedUrl.pathname);

        if (pathname === '/embed-host.html') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
            });
            res.end(html);
            return;
        }

        const filePath = path.resolve(DIST_ROOT, `.${pathname}`);
        if (filePath !== DIST_ROOT && !filePath.startsWith(`${DIST_ROOT}${path.sep}`)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
        }

        fs.readFile(filePath, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('Not Found');
                return;
            }
            const ext = path.extname(filePath).toLowerCase();
            res.writeHead(200, {
                'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
                'Cache-Control': 'no-store',
            });
            res.end(data);
        });
    });

    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', reject);
            const addr = server.address();
            resolve({
                url: `http://127.0.0.1:${addr.port}`,
                close() {
                    return new Promise((resClose, rejClose) => {
                        server.close((err) => {
                            if (err) {
                                rejClose(err);
                            } else {
                                resClose();
                            }
                        });
                    });
                },
            });
        });
    });
}

test.describe('Container-responsive shell & embedded/fixed-channel mode E2E', () => {
    let mockServer;
    let hostServer;

    test.beforeEach(async() => {
        mockServer = await createMockIrcServer();
        hostServer = null;
    });

    test.afterEach(async() => {
        if (hostServer) {
            await hostServer.close();
            hostServer = null;
        }
        if (mockServer) {
            await mockServer.close();
            mockServer = null;
        }
    });

    test('renders 320px embedded fixed-channel mode cleanly on a 1280px desktop host page', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        const joinedChannels = [];
        mockServer.onCommand('JOIN', (evt) => {
            if (evt.params && evt.params[0]) {
                joinedChannels.push(evt.params[0]);
            }
        });

        await page.setViewportSize({ width: 1280, height: 800 });
        await blockExternalRequests(page);

        const embedConfig = buildMockConfig(mockServer.port, {
            layout: {
                mode: 'embedded',
                mountTarget: '#kiwi-host',
                fixedChannel: '#stream',
                allowChannelSwitch: false,
            },
            startupOptions: {
                channel: '#stream',
                nick: 'viewer1',
                autoConnect: true,
                state_key: '',
            },
        });
        hostServer = await createEmbedHostServer(embedConfig);

        const initialJoinPromise = mockServer.waitForCommand('JOIN');
        await page.goto(`${hostServer.url}/embed-host.html`);

        const initialJoin = await initialJoinPromise;
        expect(initialJoin.params[0]).toBe('#stream');

        const kiwiWrap = page.locator('#kiwi-host .kiwi-wrap');
        await expect(kiwiWrap).toBeVisible();

        const editor = page.locator('#kiwi-host .kiwi-controlinput-input .kiwi-ircinput-editor');
        await expect(editor).toBeVisible();

        // Host document.title is untouched by embedded KiwiIRC
        expect(await page.title()).toBe('Host Video Portal');

        // Host typography & layout styles are untouched by KiwiIRC stylesheets
        const hostTitleStyles = await page.locator('#host-title').evaluate((el) => {
            const style = window.getComputedStyle(el);
            return {
                fontSize: style.fontSize,
                color: style.color,
                marginTop: style.marginTop,
            };
        });
        expect(hostTitleStyles).toEqual({
            fontSize: '32px',
            color: 'rgb(18, 52, 86)',
            marginTop: '24px',
        });

        // Container-responsive classes reflect 320px host container, NOT 1280px desktop viewport
        await expect(kiwiWrap).toHaveClass(/kiwi-wrap--embedded/);
        await expect(kiwiWrap).toHaveClass(/kiwi-wrap--size-xs/);
        await expect(kiwiWrap).toHaveClass(/kiwi-wrap--no-statebrowser/);

        const wrapBox = await kiwiWrap.boundingBox();
        expect(wrapBox).not.toBeNull();
        expect(wrapBox.width).toBeGreaterThanOrEqual(310);
        expect(wrapBox.width).toBeLessThanOrEqual(330);

        // StateBrowser hidden; minimal header displays #stream
        await expect(page.locator('#kiwi-host .kiwi-statebrowser')).toHaveCount(0);
        const header = page.locator('#kiwi-host .kiwi-header');
        await expect(header).toHaveClass(/kiwi-header--minimal/);
        await expect(header.locator('.kiwi-header-name')).toContainText('#stream');

        // Send a message referencing #other; clicking #other and running /join #other stay locked to #stream
        mockServer.broadcast(':alice!alice@mock.host PRIVMSG #stream :Check out #other sometime');
        const messageList = page.locator('#kiwi-host .kiwi-messagelist');
        await expect(messageList).toContainText('Check out #other sometime');

        const otherChannelLink = messageList.locator('a[data-channel-name="#other"]').first();
        await expect(otherChannelLink).toBeVisible();
        await otherChannelLink.click();

        await editor.click();
        await page.keyboard.type('/join #other');
        await page.keyboard.press('Enter');

        await expect(messageList).toContainText('Cannot switch channels in fixed-channel mode.');
        await expect(header.locator('.kiwi-header-name')).toContainText('#stream');
        await expect(kiwiWrap).toHaveAttribute('data-activebuffer', '#stream');
        expect(joinedChannels).not.toContain('#other');

        // Server notices route inline into #stream
        mockServer.broadcast(':mock.irc NOTICE viewer1 :Server maintenance soon');
        await expect(messageList).toContainText('Server maintenance soon');

        // Keyboard shortcuts outside .kiwi-wrap do not hijack host inputs
        const hostSearch = page.locator('#host-search');
        await hostSearch.focus();
        await page.keyboard.press('Control+o');
        await expect(page.locator('#kiwi-host .kiwi-appsettings')).toHaveCount(0);

        expect(pageErrors).toEqual([]);
    });

    test('supports deferred autoMount: false with window.kiwi.mount() / unmount() / remount lifecycle', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        await page.setViewportSize({ width: 1280, height: 800 });
        await blockExternalRequests(page);

        const deferredConfig = buildMockConfig(mockServer.port, {
            layout: {
                mode: 'embedded',
                autoMount: false,
                fixedChannel: '#stream',
            },
            startupOptions: {
                channel: '#stream',
                nick: 'viewer1',
                autoConnect: true,
                state_key: '',
            },
        });
        hostServer = await createEmbedHostServer(deferredConfig);

        await page.goto(`${hostServer.url}/embed-host.html`);

        await page.waitForFunction(() => (
            Boolean(window.kiwi && typeof window.kiwi.mount === 'function' && window.kiwi.isReady)
        ));

        const kiwiWrap = page.locator('#kiwi-host .kiwi-wrap');
        await expect(kiwiWrap).toHaveCount(0);

        // First mount
        const firstJoinPromise = mockServer.waitForCommand('JOIN');
        await page.evaluate(() => {
            window.kiwi.mount('#kiwi-host');
        });

        const firstJoin = await firstJoinPromise;
        expect(firstJoin.params[0]).toBe('#stream');
        await expect(kiwiWrap).toBeVisible();
        await expect(page.locator('#kiwi-host .kiwi-header-name')).toContainText('#stream');

        // Unmount
        await page.evaluate(() => {
            window.kiwi.unmount();
        });
        await expect(kiwiWrap).toHaveCount(0);

        // Remount cleanly
        const secondJoinPromise = mockServer.waitForCommand('JOIN');
        await page.evaluate(() => {
            window.kiwi.mount('#kiwi-host');
        });

        const secondJoin = await secondJoinPromise;
        expect(secondJoin.params[0]).toBe('#stream');
        await expect(kiwiWrap).toBeVisible();
        await expect(page.locator('#kiwi-host .kiwi-header-name')).toContainText('#stream');
        expect(pageErrors).toEqual([]);
    });

    test('renders mobile 375x667 full mode with zero header overflow and confined drawers', async({ page }) => {
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err));

        await page.setViewportSize({ width: 375, height: 667 });
        await blockExternalRequests(page);

        const mobileConfig = buildMockConfig(mockServer.port, {
            layout: {
                mode: 'full',
            },
            startupOptions: {
                channel: '#test',
                nick: 'mobileuser',
                autoConnect: true,
                state_key: '',
            },
        });
        await mockConfigRoute(page, mobileConfig);

        const joinPromise = mockServer.waitForCommand('JOIN');
        await page.goto('/');

        const joinCmd = await joinPromise;
        expect(joinCmd.params[0]).toBe('#test');

        const kiwiWrap = page.locator('.kiwi-wrap');
        await expect(kiwiWrap).toBeVisible();
        await expect(kiwiWrap).toHaveClass(/kiwi-wrap--size-xs/);

        const header = page.locator('.kiwi-header');
        await expect(header).toBeVisible();
        await expect(header.locator('.kiwi-header-name')).toContainText('#test');

        const overflowBtn = header.locator('.kiwi-header-overflow-btn');
        await expect(overflowBtn).toBeVisible();

        // Verify zero horizontal overflow and that all visible header buttons fit within the header box
        const headerMetrics = await header.evaluate((headerEl) => {
            const headerRect = headerEl.getBoundingClientRect();
            const buttons = [...headerEl.querySelectorAll('button')];
            const visibleButtons = [];

            buttons.forEach((btn) => {
                const style = window.getComputedStyle(btn);
                const rect = btn.getBoundingClientRect();
                if (
                    style.display !== 'none' &&
                    style.visibility !== 'hidden' &&
                    rect.width > 0 &&
                    rect.height > 0
                ) {
                    visibleButtons.push({
                        className: btn.className,
                        left: rect.left,
                        right: rect.right,
                    });
                }
            });

            return {
                scrollWidth: headerEl.scrollWidth,
                clientWidth: headerEl.clientWidth,
                headerLeft: headerRect.left,
                headerRight: headerRect.right,
                visibleButtons,
            };
        });

        expect(headerMetrics.scrollWidth).toBeLessThanOrEqual(headerMetrics.clientWidth);
        expect(headerMetrics.visibleButtons.length).toBeGreaterThan(0);
        headerMetrics.visibleButtons.forEach((btn) => {
            expect(btn.left).toBeGreaterThanOrEqual(headerMetrics.headerLeft - 1);
            expect(btn.right).toBeLessThanOrEqual(headerMetrics.headerRight + 1);
        });

        // Open header overflow menu and verify menu items are visible and clickable inside viewport
        await overflowBtn.click();

        const overflowMenu = header.locator('.kiwi-header-overflow-menu');
        await expect(overflowMenu).toBeVisible();

        const menuItems = overflowMenu.locator('button[role="menuitem"]');
        const menuItemCount = await menuItems.count();
        expect(menuItemCount).toBeGreaterThan(0);

        for (let i = 0; i < menuItemCount; i++) {
            const item = menuItems.nth(i);
            await expect(item).toBeVisible();
            const itemBox = await item.boundingBox();
            expect(itemBox).not.toBeNull();
            expect(itemBox.x).toBeGreaterThanOrEqual(0);
            expect(itemBox.x + itemBox.width).toBeLessThanOrEqual(375);
            expect(itemBox.y).toBeGreaterThanOrEqual(0);
            expect(itemBox.y + itemBox.height).toBeLessThanOrEqual(667);
        }

        // Click an overflow menu item (About) and verify it opens the sidebar drawer cleanly
        await overflowMenu.locator('.kiwi-header-option-about').click();
        await expect(overflowMenu).toBeHidden();
        await expect(page.locator('.kiwi-container')).toHaveClass(/kiwi-container--sidebar-drawn/);
        await page.keyboard.press('Escape');
        await expect(page.locator('.kiwi-container')).not.toHaveClass(/kiwi-container--sidebar-drawn/);

        // Open StateBrowser drawer and verify confined absolute backdrop closes it
        const stateBrowserToggle = header.locator('.kiwi-container-toggledraw-statebrowser');
        await expect(stateBrowserToggle).toBeVisible();
        await stateBrowserToggle.click();

        await expect(kiwiWrap).toHaveClass(/kiwi-wrap--statebrowser-drawopen/);

        const backdrop = page.locator('.kiwi-wrap-backdrop');
        await expect(backdrop).toBeVisible();
        const backdropPosition = await backdrop.evaluate((el) => window.getComputedStyle(el).position);
        expect(backdropPosition).toBe('absolute');

        // Click the exposed right strip of the backdrop outside the drawer
        await backdrop.click({ position: { x: 340, y: 300 } });
        await expect(kiwiWrap).not.toHaveClass(/kiwi-wrap--statebrowser-drawopen/);
        await expect(backdrop).toHaveCount(0);

        expect(pageErrors).toEqual([]);
    });
});
