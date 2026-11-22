const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
};

const DEFAULT_ROOT = path.resolve(__dirname, '../../dist');

function getContentType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return MIME_TYPES[ext] || 'application/octet-stream';
}

function sendStatus(res, statusCode, message) {
    const body = message || http.STATUS_CODES[statusCode] || '';
    res.writeHead(statusCode, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
}

/**
 * Start a lightweight local static file server for serving built KiwiIRC assets.
 * @param {object} [options]
 * @param {number} [options.port]
 * @param {string} [options.host='127.0.0.1']
 * @param {string} [options.rootDir]
 */
function startStaticServer({
    port = Number(process.env.E2E_PORT) || 4173,
    host = '127.0.0.1',
    rootDir = DEFAULT_ROOT,
} = {}) {
    const resolvedRoot = path.resolve(rootDir);

    const server = http.createServer(async(req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            sendStatus(res, 405, 'Method Not Allowed');
            return;
        }

        let pathname;
        try {
            const parsedUrl = new URL(req.url || '/', `http://${host}`);
            pathname = decodeURIComponent(parsedUrl.pathname);
        } catch (err) {
            sendStatus(res, 400, `Bad Request: ${err.message}`);
            return;
        }

        if (pathname.includes('\0')) {
            sendStatus(res, 400, 'Bad Request');
            return;
        }

        const relativePath = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
        let filePath = path.resolve(resolvedRoot, `.${relativePath}`);

        if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
            sendStatus(res, 403, 'Forbidden');
            return;
        }

        let stat;
        try {
            stat = await fs.promises.stat(filePath);
            if (stat.isDirectory()) {
                filePath = path.join(filePath, 'index.html');
                stat = await fs.promises.stat(filePath);
            }
        } catch (err) {
            if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
                sendStatus(res, 404, 'Not Found');
            } else {
                sendStatus(res, 500, 'Internal Server Error');
            }
            return;
        }

        res.writeHead(200, {
            'Content-Type': getContentType(filePath),
            'Content-Length': stat.size,
            'Cache-Control': 'no-store',
        });

        if (req.method === 'HEAD') {
            res.end();
            return;
        }

        const stream = fs.createReadStream(filePath);
        stream.on('error', () => {
            if (!res.headersSent) {
                sendStatus(res, 500, 'Internal Server Error');
            } else {
                res.destroy();
            }
        });
        stream.pipe(res);
    });

    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
            server.off('error', reject);
            const addr = server.address();
            const boundPort = typeof addr === 'object' && addr ? addr.port : port;
            resolve({
                server,
                port: boundPort,
                host,
                url: `http://${host}:${boundPort}`,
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

if (require.main === module) {
    startStaticServer()
        .then((instance) => {
            console.log(`Static E2E server listening at ${instance.url}`);
            const shutdown = () => {
                instance.close().finally(() => process.exit(0));
            };
            process.on('SIGINT', shutdown);
            process.on('SIGTERM', shutdown);
        })
        .catch((err) => {
            console.error('Failed to start static E2E server:', err);
            process.exit(1);
        });
}

module.exports = {
    startStaticServer,
};
