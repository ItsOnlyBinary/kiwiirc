const js = require('@eslint/js');
const globals = require('globals');
const pluginVue = require('eslint-plugin-vue');
const stylistic = require('@stylistic/eslint-plugin');
const classNamePrefixRule = require('./build/eslint/rules/class-name-prefix');

module.exports = [
    {
        ignores: [
            'dist/**',
            'build/*.js',
            'config/*.js',
            'tests/coverage/**',
            'tests/unit/coverage/**',
            'srcdocs/**',
            '.yarn/**',
            'plans/**',
            'plans2/**',
            'docs-temp/**',
            'test-results/**',
            'playwright-report/**',
        ],
    },
    js.configs.recommended,
    ...pluginVue.configs['flat/recommended'],
    {
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                global: 'readonly',
                __VERSION__: 'readonly',
                __COMMITHASH__: 'readonly',
            },
        },
        plugins: {
            'rulesdir': {
                rules: {
                    'class-name-prefix': classNamePrefixRule,
                },
            },
            '@stylistic': stylistic,
        },
        rules: {
            'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off',
            'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
            'rulesdir/class-name-prefix': 'warn',
            'no-param-reassign': ['error', { props: false }],
            'no-control-regex': 'off',
            'no-prototype-builtins': 'off',
            '@stylistic/indent': ['error', 4],
            '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
            '@stylistic/semi': ['error', 'always'],
            // Match ESLint 8 space-before-function-paren: 'never' while preserving Kiwi's `catch (err)` spacing
            // (@stylistic/eslint-plugin v5 extends space-before-function-paren to `catch` clauses)
            '@stylistic/space-before-function-paren': ['error', {
                anonymous: 'never',
                named: 'never',
                asyncArrow: 'never',
                catch: 'always',
            }],
            '@stylistic/comma-dangle': ['error', {
                arrays: 'always-multiline',
                objects: 'always-multiline',
                imports: 'never',
                exports: 'never',
                functions: 'ignore',
            }],
            '@stylistic/quote-props': ['error', 'consistent-as-needed'],
            '@stylistic/eol-last': ['error', 'always'],
            '@stylistic/no-trailing-spaces': 'error',
            'vue/html-indent': ['error', 4],
            'vue/component-definition-name-casing': 'off',
            'vue/max-attributes-per-line': 'off',
            'vue/multi-word-component-names': 'off',
            'vue/multiline-html-element-content-newline': 'off',
            'vue/no-mutating-props': 'off',
            'vue/no-unused-components': 'off',
            'vue/no-v-html': 'off',
            'vue/one-component-per-file': 'off',
            'vue/require-default-prop': 'off',
            'vue/require-prop-types': 'off',
            'vue/singleline-html-element-content-newline': 'off',
        },
    },
    {
        files: [
            '**/__tests__/*.{j,t}s?(x)',
            '**/tests/unit/**/*.spec.{j,t}s?(x)',
            'tests/setup.js',
        ],
        languageOptions: {
            globals: {
                describe: 'readonly',
                it: 'readonly',
                test: 'readonly',
                expect: 'readonly',
                vi: 'readonly',
                beforeAll: 'readonly',
                afterAll: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
            },
        },
    },
    {
        files: [
            'build/**/*.js',
            'vue.config.js',
            'babel.config.js',
            'vitest.config.js',
            'playwright.config.js',
            'eslint.config.js',
            '.prettierrc.js',
            '.stylelintrc.js',
        ],
        languageOptions: {
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
            },
        },
        rules: {
            'no-console': 'off',
        },
    },
    {
        files: [
            'tests/e2e/**/*.js',
        ],
        languageOptions: {
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
                ...globals.browser,
            },
        },
        rules: {
            'no-console': 'off',
        },
    },
];
