const fs = require('fs');
const path = require('path');
const { defineConfig } = require('vitest/config');
const vuePlugin = require('@vitejs/plugin-vue');

const vue = vuePlugin.default || vuePlugin;
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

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

module.exports = defineConfig({
    plugins: [vue(), rawHtmlPlugin()],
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
