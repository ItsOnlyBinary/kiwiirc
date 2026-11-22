const fs = require('fs');
const path = require('path');
const { defineConfig } = require('vitest/config');
const vuePlugin = require('@vitejs/plugin-vue');
const ConvertLocalesPlugin = require('./build/plugins/webpack/convert-locales');
const { generateIconsRegistry } = require('./build/icons/generate-icons');

const vue = vuePlugin.default || vuePlugin;
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

function generateIconsPlugin() {
    const run = () => {
        generateIconsRegistry({ rootDir: __dirname });
    };
    run();
    return {
        name: 'kiwi-generate-icons',
        configResolved: run,
        buildStart: run,
    };
}

function rawHtmlPlugin() {
    return {
        name: 'kiwi-raw-html',
        transform(code, id) {
            if (id.endsWith('.html')) {
                return {
                    code: `export default ${JSON.stringify(code)};`,
                    map: null,
                };
            }
            return null;
        },
    };
}

function virtualLocalesPlugin() {
    const localesDir = path.resolve(__dirname, 'src/res/locales');
    const localeRegexp = /^app\.([a-z0-9_-]+)\.po$/i;

    return {
        name: 'kiwi-virtual-locales',
        resolveId(id) {
            if (id.startsWith('locale:')) {
                return '\0' + id;
            }
            return null;
        },
        async load(id) {
            if (!id.startsWith('\0locale:')) {
                return null;
            }

            const key = id.slice('\0locale:'.length);
            if (key === 'available') {
                const langs = fs.readdirSync(localesDir)
                    .map((file) => file.match(localeRegexp)?.[1]?.toLowerCase())
                    .filter(Boolean)
                    .sort();
                return `export default ${JSON.stringify(langs)};`;
            }

            const matcher = new RegExp(`^.+\\.${key}\\.po$`, 'i');
            const files = fs.readdirSync(localesDir).filter((file) => matcher.test(file));
            if (files.length === 0) {
                return 'export default {};';
            }

            const data = Buffer.concat(
                files.map((file) => fs.readFileSync(path.join(localesDir, file)))
            );
            const json = await ConvertLocalesPlugin.convertPoData(key, data);
            return `export default ${json};`;
        },
    };
}

module.exports = defineConfig({
    plugins: [generateIconsPlugin(), vue(), rawHtmlPlugin(), virtualLocalesPlugin()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, 'src'),
            'vue': 'vue/dist/vue.esm-bundler.js',
        },
        extensions: ['.mjs', '.js', '.json', '.vue'],
    },
    define: {
        __VERSION__: JSON.stringify(pkg.version),
        __COMMITHASH__: JSON.stringify('test-commit'),
        __BUILD_INFO__: JSON.stringify({
            date: '1970-01-01T00:00:00.000Z',
            version: pkg.version,
            commit: 'test-commit',
        }),
    },
    test: {
        environment: 'jsdom',
        globals: true,
        include: ['tests/unit/**/*.spec.js'],
        setupFiles: ['./tests/setup.js'],
        css: false,
        coverage: {
            provider: 'v8',
            include: ['src/**/*.{js,vue}'],
            reportsDirectory: 'tests/coverage',
        },
    },
});
