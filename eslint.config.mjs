import fs from 'fs';
import path from 'path';
import globals from 'globals';
import js from '@eslint/js';
import vueParser from 'vue-eslint-parser';
import jsdoc from 'eslint-plugin-jsdoc';

import pluginVue from 'eslint-plugin-vue';
import pluginVueA11y from 'eslint-plugin-vuejs-accessibility';
import pluginImport, { createNodeResolver } from 'eslint-plugin-import-x';
import pluginStylistic from '@stylistic/eslint-plugin';
import kiwiirc from './build/plugins/eslint-rules/index.js';

import utils from './build/utils.js';

const srcDir = utils.pathResolve('src');
const resolveExtensions = ['.js', '.mjs', '.cjs', '.vue', '.json'];

function tryResolveFile(candidate) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
    }
    for (const ext of resolveExtensions) {
        const withExt = candidate + ext;
        if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
            return withExt;
        }
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        for (const ext of resolveExtensions) {
            const indexFile = path.join(candidate, 'index' + ext);
            if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
                return indexFile;
            }
        }
    }
    return null;
}

const kiwiAliasResolver = {
    interfaceVersion: 3,
    name: 'kiwi-alias',
    resolve(modulePath, sourceFile) {
        if (modulePath.startsWith('@/')) {
            const target = path.resolve(srcDir, modulePath.slice(2));
            const found = tryResolveFile(target);
            if (found) {
                return { found: true, path: found };
            }
        }
        if (modulePath.startsWith('./') || modulePath.startsWith('../')) {
            const target = path.resolve(path.dirname(sourceFile), modulePath);
            const found = tryResolveFile(target);
            if (found) {
                return { found: true, path: found };
            }
        }
        return { found: false };
    },
};

export default [
    {
        ignores: [
            'dist/**',
            'src/res/generated/**',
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
    pluginImport.flatConfigs.recommended,
    ...pluginVueA11y.configs['flat/recommended'],
    ...pluginVue.configs['flat/recommended'],
    ...kiwiirc.configs.recommended,

    {
        plugins: {
            jsdoc,
            '@stylistic': pluginStylistic,
        },

        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            parser: vueParser,
            parserOptions: {
                ecmaVersion: 'latest',
                sourceType: 'module',
                extraFileExtensions: ['.vue'],
            },
            globals: {
                ...globals.browser,
                global: 'readonly',
                __VERSION__: 'readonly',
                __COMMITHASH__: 'readonly',
                __BUILD_INFO__: 'readonly',
            },
        },

        settings: {
            'import-x/resolver-next': [
                kiwiAliasResolver,
                createNodeResolver({
                    extensions: resolveExtensions,
                }),
            ],
        },

        rules: {
            'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off',
            'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',

            'no-control-regex': 'off',
            'no-param-reassign': ['error', { props: false }],
            'no-prototype-builtins': 'off',

            /*
                Import Rules
            */
            'import-x/no-cycle': 'off',
            'import-x/no-named-as-default': 'off',
            'import-x/no-named-as-default-member': 'off',
            'import-x/no-unresolved': ['error', {
                ignore: [
                    // virtual path to locales
                    '^locale:',
                ],
            }],
            'import-x/prefer-default-export': 'off',

            /*
                Stylistic Rules (KiwiIRC canonical style)
            */
            '@stylistic/indent': ['error', 4],
            '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
            '@stylistic/semi': ['error', 'always'],
            // Match ESLint 8 space-before-function-paren: 'never' while preserving Kiwi's `catch (err)` spacing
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

            /*
                Vue Rules
            */
            'vue/html-indent': ['error', 4],
            'vue/no-v-html': 'off',

            /*
                Accessibility Rules
            */
            'vuejs-accessibility/click-events-have-key-events': 'off',
            'vuejs-accessibility/interactive-supports-focus': 'off',
            'vuejs-accessibility/mouse-events-have-key-events': 'off',
        },
    },

    // Legacy relaxations for existing codebase (to be tightened progressively during redesign)
    {
        linterOptions: {
            reportUnusedDisableDirectives: 'off',
        },
        rules: {
            'no-useless-assignment': 'off',

            /*
                Vue Rules (legacy)
            */
            'vue/component-definition-name-casing': 'off',
            'vue/max-attributes-per-line': 'off',
            'vue/multi-word-component-names': 'off',
            'vue/multiline-html-element-content-newline': 'off',
            'vue/no-mutating-props': 'off',
            'vue/no-unused-components': 'off',
            'vue/one-component-per-file': 'off',
            'vue/require-default-prop': 'off',
            'vue/require-explicit-emits': 'off',
            'vue/require-prop-types': 'off',
            'vue/singleline-html-element-content-newline': 'off',
            'vue/v-on-event-hyphenation': 'off',

            /*
                Accessibility Rules (legacy)
            */
            'vuejs-accessibility/anchor-has-content': 'off',
            'vuejs-accessibility/form-control-has-label': 'off',
            'vuejs-accessibility/iframe-has-title': 'off',
            'vuejs-accessibility/label-has-for': 'off',
            'vuejs-accessibility/no-static-element-interactions': 'off',
        },
    },

    // Vitest unit test files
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
        rules: {
            'import-x/default': 'off',
        },
    },

    // CommonJS Node config & build scripts
    {
        files: [
            'build/**/*.js',
            'scripts/**/*.js',
            'webpack.config.js',
            'babel.config.js',
            'vitest.config.js',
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
            'import-x/no-unresolved': 'off',
        },
    },

    // ESM Node config
    {
        files: [
            'eslint.config.mjs',
        ],
        languageOptions: {
            sourceType: 'module',
            globals: {
                ...globals.node,
            },
        },
        rules: {
            'no-console': 'off',
            'import-x/no-unresolved': 'off',
        },
    },

    // Playwright config & E2E tests (CommonJS Node + browser)
    {
        files: [
            'playwright.config.js',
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
            'import-x/no-unresolved': 'off',
        },
    },
];
