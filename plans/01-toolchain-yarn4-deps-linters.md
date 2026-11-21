# Phase 1 Implementation Plan: Toolchain, Yarn 4 (Corepack + `node_modules`), Vue 3.5, Jest 29, ESLint 9 & Stylelint 16

> **Master Plan:** [vue3-migration.md](./vue3-migration.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Upgrade the package manager to Yarn 4 via Corepack (`nodeLinker: node-modules`), upgrade core Vue/Webpack/Babel/Jest/ESLint/Stylelint and all compatible dependencies, and establish a working Vue 3.5 test + lint + Webpack 5 CommonJS toolchain before refactoring application code.

**Exit Gate:** `yarn install` succeeds cleanly under Yarn 4 (`node_modules/` populated, no PnP), `yarn test:unit tests/unit/StartupError.spec.js tests/unit/BatchAdd.spec.js` passes under Jest 29 + `@vue/vue3-jest` + Vue 3.5, `yarn lint:stylelint` runs under Stylelint 16, and ESLint 9 flat config parses `.js` and `.vue` files including the custom `rulesdir/class-name-prefix` rule.

---

## Global Constraints for Phase 1

- Keep `nodeLinker: node-modules` in `.yarnrc.yml` (no PnP).
- Keep Webpack 5 (`@vue/cli-service@~5.0.x`, `vue-cli-service build --no-module`) and CommonJS output (`babel.config.js` `modules: 'commonjs'`) for `build/webpack/exports-loader.js` and the Kiwi plugin system.
- Keep `runtimeCompiler: true` in `vue.config.js` (`vue/dist/vue.esm-bundler.js`).
- Keep Kiwi's coding style as close as possible when migrating to ESLint 9 + `@stylistic/eslint-plugin` and Stylelint 16 + `@stylistic/stylelint-plugin`.

---

## Task 1.1: Upgrade to Yarn 4 via Corepack (`nodeLinker: node-modules`) & Update CI

**Files:**
- Modify: `.yarnrc.yml`
- Modify: `package.json` (`packageManager`, `engines`)
- Modify: `.gitignore`
- Modify: `.github/workflows/push.yml`
- Inspect/Modify: `.github/workflows/release.yml`, `.github/workflows/release_manual.yml`

**Interfaces:**
- Produces: Corepack-managed Yarn 4 workspace with `nodeLinker: node-modules` and Yarn 4-compatible CI commands.

- [ ] **Step 1: Verify `.yarnrc.yml` and enable Yarn 4 via Corepack**

Confirm `.yarnrc.yml` retains:
```yaml
nodeLinker: node-modules
```
Run:
```bash
corepack enable
yarn set version stable
```
Verify `package.json` now has `"packageManager": "yarn@4.x.x+..."` and `yarn -v` prints `4.x.x`. Update `engines.node` in `package.json` to `">= 20.11.0"` (or `">= 18.18.0"` if all installed v9/v16/v4 packages support 18.18; Node 20+ is recommended for ESLint 9 + Stylelint 16 + Yarn 4).

- [ ] **Step 2: Update `.gitignore` for Yarn 4**

Append to `.gitignore`:
```gitignore
# Yarn Berry (Corepack)
.pnp.*
.yarn/*
!.yarn/patches
!.yarn/plugins
!.yarn/releases
!.yarn/sdks
!.yarn/versions
```

- [ ] **Step 3: Update GitHub Actions workflows**

In `.github/workflows/push.yml`:
- Upgrade `actions/checkout@v3` -> `actions/checkout@v4`.
- Upgrade `actions/setup-node@v3` -> `actions/setup-node@v4` with `node-version: '22.x'` (or `'20.x'`) and `cache: 'yarn'`.
- Add step `run: corepack enable` before dependency install.
- Replace `yarn --frozen-lockfile --non-interactive --prefer-offline` (Yarn 1 flags that error in Yarn 4) with `yarn install --immutable`.
- Inspect `.github/workflows/release.yml` and `release_manual.yml` for any Yarn 1 flags or Node version pins.

- [ ] **Step 4: Commit Yarn 4 bootstrap**

```bash
git add .yarnrc.yml .gitignore package.json .github/workflows/
git commit -m "Upgrade to Yarn 4 with Corepack and node_modules linker"
```

---

## Task 1.2: Upgrade Dependencies in `package.json` & Regenerate `yarn.lock`

**Files:**
- Modify: `package.json`
- Regenerate: `yarn.lock`

**Interfaces:**
- Produces: Clean `node_modules/` with Vue 3.5, `i18next-vue@^5`, `vue-virtual-scroller@^3` (or `^2.0.0-beta.8` fallback), Jest 29 + `@vue/vue3-jest@^29`, ESLint 9 + `eslint-plugin-vue@^10` + `@stylistic/eslint-plugin`, Stylelint 16 + `@stylistic/stylelint-plugin` + `stylelint-webpack-plugin@^5`, and updated runtime/build dependencies.

- [ ] **Step 1: Remove Vue 2, IE11, unused, and legacy ESLint 8 / Jest 27 packages**

Remove from `dependencies`:
- `vue-template-compiler` (devDep)
- `@panter/vue-i18next`
- `event-emitter` (unused; code imports `eventemitter3`)
- `whatwg-fetch` (IE11 polyfill)
- `intersection-observer` (IE11 polyfill)

Remove from `devDependencies`:
- `@vue/vue2-jest`
- `@vue/cli-plugin-unit-jest` (replaced by standalone Jest 29 runner)
- `@vue/cli-plugin-eslint` (replaced by direct `eslint` v9 CLI)
- `eslint-plugin-rulesdir` (replaced by inline local plugin in `eslint.config.js`)
- `@vue/eslint-config-airbnb`
- `eslint-config-standard`
- `eslint-plugin-import`, `eslint-plugin-n`, `eslint-plugin-node`, `eslint-plugin-promise`, `eslint-plugin-standard`, `eslint-plugin-vuejs-accessibility`
- `vue-eslint-parser` (let `eslint-plugin-vue@^10` pull its exact compatible version, or keep explicit only if imported directly)
- `postcss-import`, `postcss-url` (unused)

- [ ] **Step 2: Add / upgrade Vue 3, runtime, testing, build, and linter packages**

Update `dependencies`:
- `vue`: `^3.5.x` (latest)
- `i18next-vue`: `^5.x` (latest Vue 3 + i18next 25 compatible)
- `vue-virtual-scroller`: `^3.0.5` (latest v3; fallback to `^2.0.0-beta.8` ONLY if Webpack 5 or Jest hits an unresolvable ESM/CSS blocker)
- `lodash`: `^4.17.21` (promote phantom dependency to explicit)
- `eventemitter3`: `^5.0.1` (promote phantom dependency to explicit)
- Update all other runtime deps to latest compatible versions: `@babel/runtime-corejs3`, `buffer`, `compare-versions`, `font-awesome` (stay `^4.7.0` — CSS icon names `fa-*` are used across templates!), `htmlparser2`, `i18next`, `i18next-http-backend`, `ip-regex`, `irc-framework`, `json5`, `murmurhash3js`, `sockjs-client`, `stream-browserify`, `strftime`, `tinycon`, `xhr`.

Update `devDependencies`:
- Build: `@vue/cli-service@~5.0.9` (latest 5.0.x), `@vue/cli-plugin-babel@~5.0.9`, `webpack` (latest `^5.x`), `copy-webpack-plugin`, `html-loader`, `i18next-conv`, `less`, `less-loader`, `postcss`, `postcss-html`, `npm-run-all2` (or `npm-run-all`), `jsdoc`, `@babel/core`, `@babel/plugin-transform-runtime` (note: `@babel/eslint-parser` only needed if `eslint.config.js` uses Babel parser features beyond native Espree/ES2024 — Kiwi uses standard ES2022 JS so native `espree` + `vue-eslint-parser` works faster with zero Babel parser overhead!).
- Testing: `jest@^29.7.0`, `babel-jest@^29.7.0`, `jest-environment-jsdom@^29.7.0`, `@vue/vue3-jest@^29.2.6`, `@vue/test-utils@^2.4.6`, `babel-plugin-istanbul` (explicitly declare what `babel.config.js` references under `env.test`).
- ESLint 9+: `eslint@^9.x` (latest), `@eslint/js@^9.x`, `globals@^15.x` (latest), `eslint-plugin-vue@^10.x` (latest), `@stylistic/eslint-plugin` (latest).
- Stylelint 16+: `stylelint@^16.x` (latest), `stylelint-config-standard` (latest for v16), `stylelint-config-recommended-vue` (latest for v16), `@stylistic/stylelint-plugin` (latest), `stylelint-webpack-plugin@^5.x` (required for Stylelint 16!).

Update `scripts` in `package.json`:
```json
"scripts": {
  "build": "vue-cli-service build --no-module",
  "test:unit": "jest",
  "lint": "npm-run-all lint:*",
  "lint:eslint": "eslint .",
  "lint:stylelint": "stylelint \"src/**/*.{vue,htm,html,css,sss,less,scss}\"",
  "dev": "vue-cli-service serve",
  "test": "jest",
  "gendocs": "rm -rf srcdocs/ && jsdoc -c jsdoc.json"
}
```

- [ ] **Step 3: Run `yarn install` and inspect key package exports**

Run: `yarn install`
Check installed package metadata:
1. `node -p "JSON.stringify(require('./node_modules/vue-virtual-scroller/package.json').exports)"` — record exact CSS export path (`dist/vue-virtual-scroller.css` vs `index.css`) for Phase 4 (`src/main.js`).
2. `node -p "JSON.stringify(require('./node_modules/i18next-vue/package.json').exports)"` — confirm whether ESM-only for Jest `transformIgnorePatterns`.
3. `node -p "require('./node_modules/vue/package.json').version"` — confirm `3.5.x`.
4. `node -p "require('./node_modules/vue-loader/package.json').version"` — confirm `17.x`.

---

## Task 1.3: Update Webpack 5 (`vue.config.js`), Jest 29 (`jest.config.js`), `jsconfig.json` & `.browserslistrc`

**Files:**
- Modify: `vue.config.js:13-119`
- Modify: `jest.config.js:1-10`
- Modify: `jsconfig.json:1-5`
- Modify: `.browserslistrc:1-3`

**Interfaces:**
- Produces: Webpack 5 config with Vue 3 `esm-bundler` runtime compiler, compile-time feature flags, CommonJS `exports-loader` on `jsRule`, Stylelint 16 webpack plugin, and standalone Jest 29 config.

- [ ] **Step 1: Update `vue.config.js`**

Exact edits:
1. Delete `alias: { vue$: 'vue/dist/vue.common.js' }` (lines 25–27). Keep `runtimeCompiler: true` (line 16) so `@vue/cli-service@5` aliases `vue$` to `vue/dist/vue.esm-bundler.js`.
2. In `DefinePlugin` (lines 50–53), add:
   ```js
   __VUE_OPTIONS_API__: JSON.stringify(true),
   __VUE_PROD_DEVTOOLS__: JSON.stringify(false),
   __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: JSON.stringify(false),
   ```
3. Verify `new StyleLintPlugin({ files: ['src/**/*.{vue,htm,html,css,sss,less,scss}'] })` matches `stylelint-webpack-plugin@^5` API (note v5 defaults `stylelintPath` and supports `files` glob array).
4. In `chainWebpack` (lines 87–96):
   - **Delete** lines 87–91 (`vueRule` `exports-loader` injection — `vue-loader@17` emits ESM for the outer SFC orchestrator and never contains `'kiwi public'`).
   - **Keep** lines 93–96 (`jsRule` with `exports-loader` after `babel-loader`), which runs on both `.js` modules and `?vue&type=script` SFC script sub-requests compiled to CommonJS by `babel.config.js`.
5. Delete IE11 `core-js` entrypoints (lines 108–115), keeping `config.entry('app').add('./src/main.js')`.

- [ ] **Step 2: Rewrite `jest.config.js` for standalone Jest 29 + `@vue/vue3-jest`**

Replace `jest.config.js` with:
```js
module.exports = {
    testEnvironment: 'jsdom',
    testEnvironmentOptions: {
        customExportConditions: ['node', 'node-addons'],
    },
    moduleFileExtensions: ['js', 'jsx', 'json', 'vue'],
    transform: {
        '^.+\\.vue$': '@vue/vue3-jest',
        '^.+\\.jsx?$': 'babel-jest',
    },
    moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
    },
    transformIgnorePatterns: [
        '/node_modules/(?!(ip-regex|vue-virtual-scroller|i18next-vue)/)',
    ],
    collectCoverage: true,
    collectCoverageFrom: ['src/**/*.{js,jsx,vue}'],
    coverageDirectory: 'tests/coverage/',
    coverageReporters: ['html', 'text-summary'],
};
```

- [ ] **Step 3: Update `jsconfig.json` and `.browserslistrc`**

- `jsconfig.json`:
  ```json
  {
      "vueCompilerOptions": {
          "target": 3
      }
  }
  ```
- `.browserslistrc`:
  ```
  > 1%
  last 2 versions
  not dead
  not ie 11
  ```

---

## Task 1.4: Migrate ESLint 9+ Flat Config (`eslint.config.js`), Custom Rule, and Stylelint 16+ (`.stylelintrc.js`)

**Files:**
- Create: `eslint.config.js`
- Delete: `.eslintrc.js`, `.eslintignore`
- Modify: `build/eslint/rules/class-name-prefix.js:11-20`
- Modify: `.stylelintrc.js:1-21`
- Verify: `scripts/pre-commit`

**Interfaces:**
- Produces: ESLint 9+ flat config & Stylelint 16+ config preserving Kiwi's existing style rules.

- [ ] **Step 1: Update `build/eslint/rules/class-name-prefix.js` for ESLint 9**

In `create(context)`:
- Replace `context.parserServices.defineTemplateBodyVisitor` with `const parserServices = context.sourceCode?.parserServices || context.parserServices;`.
- Guard `if (!parserServices?.defineTemplateBodyVisitor) return {};`.
- Inside `"VAttribute[key.name='class']"(node)`: guard `if (!node.value || !node.value.value) return;`.

- [ ] **Step 2: Create `eslint.config.js` and delete `.eslintrc.js` / `.eslintignore`**

Create `eslint.config.js` (CommonJS `module.exports = [...]` since `package.json` has no `"type": "module"`):
- Ignores: `['dist/**', 'build/*.js', 'config/*.js', 'tests/coverage/**', 'tests/unit/coverage/**', 'srcdocs/**', '.yarn/**', 'plans/**']`.
- Base configs: `js.configs.recommended`, `...pluginVue.configs['flat/recommended']`.
- Language options: `ecmaVersion: 'latest'`, `sourceType: 'module'`, `globals: { ...globals.browser, global: 'readonly', __VERSION__: 'readonly', __COMMITHASH__: 'readonly' }` (`global: 'readonly'` covers `src/helpers/Misc.js:472` `if (global.Intl)`).
- Plugins: `plugins: { rulesdir: { rules: { 'class-name-prefix': classNamePrefixRule } }, '@stylistic': stylistic }`.
- Rules preserving Kiwi's exact existing style:
  - `'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off'`
  - `'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off'`
  - `'rulesdir/class-name-prefix': 'warn'`
  - `'no-param-reassign': ['error', { props: false }]`
  - `'no-control-regex': 'off'`
  - `'no-prototype-builtins': 'off'`
  - `'@stylistic/indent': ['error', 4]`
  - `'@stylistic/quotes': ['error', 'single', { avoidEscape: true }]`
  - `'@stylistic/semi': ['error', 'always']`
  - `'@stylistic/space-before-function-paren': ['error', 'never']`
  - `'@stylistic/comma-dangle': ['error', { arrays: 'always-multiline', objects: 'always-multiline', imports: 'never', exports: 'never', functions: 'ignore' }]`
  - `'@stylistic/quote-props': ['error', 'consistent-as-needed']`
  - `'@stylistic/eol-last': ['error', 'always']`
  - `'@stylistic/no-trailing-spaces': 'error'`
  - `'vue/html-indent': ['error', 4]`
  - `'vue/component-definition-name-casing': 'off'`, `'vue/max-attributes-per-line': 'off'`, `'vue/multi-word-component-names': 'off'`, `'vue/multiline-html-element-content-newline': 'off'`, `'vue/no-mutating-props': 'off'`, `'vue/no-unused-components': 'off'`, `'vue/no-v-html': 'off'`, `'vue/one-component-per-file': 'off'`, `'vue/require-default-prop': 'off'`, `'vue/require-prop-types': 'off'`, `'vue/singleline-html-element-content-newline': 'off'`.
- Override block for `files: ['**/__tests__/*.{j,t}s?(x)', '**/tests/unit/**/*.spec.{j,t}s?(x)']` with `languageOptions: { globals: { ...globals.jest } }`.
- Override block for `files: ['build/**/*.js', 'vue.config.js', 'babel.config.js', 'jest.config.js', 'eslint.config.js', '.stylelintrc.js']` with `languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }`.

Verify `scripts/pre-commit` line 24 (`"$ESLINT" "$FILE"`) executes cleanly with ESLint 9.

- [ ] **Step 3: Update `.stylelintrc.js` for Stylelint 16+ and `@stylistic/stylelint-plugin`**

```js
module.exports = {
    extends: ['stylelint-config-standard', 'stylelint-config-recommended-vue'],
    plugins: ['@stylistic/stylelint-plugin'],
    overrides: [
        {
            files: ['**/*.html'],
            customSyntax: 'postcss-html',
        },
    ],
    rules: {
        'alpha-value-notation': null,
        'color-function-notation': null,
        'declaration-no-important': true,
        'no-descending-specificity': null,
        'property-no-vendor-prefix': null,
        'selector-class-pattern': null,
        'shorthand-property-no-redundant-values': null,
        '@stylistic/indentation': 4,
        '@stylistic/string-quotes': 'single',
        '@stylistic/no-empty-first-line': null,
    },
};
```
*(Adjust any newly introduced Stylelint 16 standard rules like `media-feature-range-notation` or `import-notation` to `null` only if they conflict with Kiwi's Less `@import "~font-awesome/..."` or legacy media query style without changing CSS semantics.)*

---

## Task 1.5: Migrate `StartupError.spec.js` & Verify Phase 1 Gate

**Files:**
- Modify: `tests/unit/StartupError.spec.js:1-20`

- [ ] **Step 1: Rewrite `tests/unit/StartupError.spec.js` with `@vue/test-utils` v2**

```js
import { mount } from '@vue/test-utils';
import StartupError from '@/components/StartupError';

describe('StartupError.vue', () => {
    it('should render correct contents', () => {
        const wrapper = mount(StartupError, {
            props: { error: 'some error' },
            global: {
                mocks: {
                    $t: (key) => key,
                },
            },
        });
        expect(wrapper.find('span.kiwi-error-text').text()).toEqual('some error');
    });
});
```

- [ ] **Step 2: Run Phase 1 verification commands**

Run:
```bash
yarn test:unit tests/unit/StartupError.spec.js tests/unit/BatchAdd.spec.js
yarn lint:stylelint
yarn eslint src/components/StartupError.vue tests/unit/StartupError.spec.js
```
Expected:
- Both Jest 29 suites PASS under Vue 3.5 + `@vue/vue3-jest`.
- Stylelint 16 runs cleanly (0 errors, or record any v16 rule adjustments needed).
- ESLint 9 runs cleanly on migrated files with zero config/plugin errors.

- [ ] **Step 3: Commit & Review (`Gemini 4 Hydrogen`)**

```bash
git add package.json yarn.lock vue.config.js jest.config.js eslint.config.js build/eslint/rules/class-name-prefix.js .stylelintrc.js jsconfig.json .browserslistrc tests/unit/StartupError.spec.js
git rm .eslintrc.js .eslintignore
git commit -m "Upgrade to Vue 3.5, Jest 29, ESLint 9 flat config, and Stylelint 16"
```
Request Phase 1 review from **`Gemini 4 Hydrogen`** before proceeding to [Phase 2](./02-core-state-reactivity.md).
