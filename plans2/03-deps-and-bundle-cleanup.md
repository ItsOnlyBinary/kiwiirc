# Plan 03: Dependency Removal & Bundle Optimization under CommonJS

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Eliminate legacy runtime bundle bloat (`lodash`, `xhr`, `tinycon`, and unnecessary Core-JS 3 polyfills) and optimize Babel/Webpack so third-party ESM packages tree-shake cleanly while `'kiwi public'` modules preserve CommonJS `exports-loader` & `kiwi.replaceModule()`.

**Architecture:** Replace full `lodash` (~29 files, ~24 methods) with native ES2022+ JS and a tiny `src/helpers/utils.js` module (`debounce`, `escapeHtml`, `escapeRegExp`, `getByPath`, `setByPath`, `trimChars`, `cloneDeep` via `structuredClone` fallback). Replace `xhr` in `ConfigLoader.js` with native `fetch()`, replace `tinycon` in `App.vue` with a ~35-line canvas `src/libs/FaviconBadge.js`, drop `@babel/runtime-corejs3` polyfill bloat (IE 11 is already dropped), and configure Babel `overrides` so only files needing `'kiwi public'` CommonJS compile to CJS while ESM libraries retain ES modules for Webpack 5 tree-shaking.

**Tech Stack:** Webpack 5, Babel 7, native ES2022+, `fetch`, HTML5 Canvas, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Preserve `build/plugins/webpack/exports-loader.js`, `window._kiwi_exports`, `kiwi.require()`, and `kiwi.replaceModule()`.
- Keep `buffer` and `stream-browserify` while `irc-framework@4.14.0` requires them.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `kiwi.require('helpers/TextFormatting')` and `kiwi.replaceModule(...)` MUST still mutate exported references in-place after Babel `overrides` tuning.
- `debounce()` helper MUST support `.cancel()` (used in `StatePersistence.js:46` and `BouncerProvider.js`).
- `escapeHtml()` MUST match `lodash.escape` semantics (`&`, `<`, `>`, `"`, `'`) to prevent XSS in `renderers/Html.js` and `TextFormatting.js`.
- `ConfigLoader.loadFromUrl()` using `fetch()` MUST preserve JSON5 line/position error formatting and reject on non-2xx HTTP responses.
- `FaviconBadge` MUST safely no-op in headless/jsdom environments where canvas 2D context is null.

---

### Task 1: Create `src/helpers/utils.js` & Remove `lodash` Across `src/`

**Files:**
- Create: `src/helpers/utils.js` (`'kiwi public'`)
- Modify: All ~29 files in `src/` importing `lodash` (including `src/main.js`, `src/libs/GlobalApi.js`, `src/libs/state.js`, `src/libs/state/BufferState.js`, `src/libs/IrcClient.js`, `src/libs/InputHandler.js`, `src/libs/ConfigLoader.js`, `src/libs/StatePersistence.js`, `src/libs/BouncerProvider.js`, `src/libs/ThemeManager.js`, `src/libs/EmojiProvider.js`, `src/libs/MessageParser.js`, `src/libs/renderers/Html.js`, `src/libs/bufferTools.js`, `src/helpers/Misc.js`, `src/helpers/TextFormatting.js`, and component files)
- Modify: `package.json` (remove `lodash`)
- Test: `tests/unit/Utils.spec.js`

**Interfaces:**
- Produces (`src/helpers/utils.js`):
  - `debounce(fn, waitMs)` → debounced function with `.cancel()` and `.flush()`
  - `escapeHtml(str)` → HTML-escaped string (`& < > " '`)
  - `escapeRegExp(str)` → regex-escaped string
  - `getByPath(obj, path, defaultValue)` → dotted-path getter (used by `GlobalApi.require()`)
  - `setByPath(obj, path, value)` → dotted-path setter (used by `Misc.dedotObject()`)
  - `trimChars(str, chars)` → trims leading/trailing characters in `chars`
  - `cloneDeep(val)` → deep plain-object/array clone (handling reactive proxies safely without throwing `DataCloneError`!)

- [ ] **Step 1: Implement `src/helpers/utils.js` and `tests/unit/Utils.spec.js`**
  - Note: Vue reactive proxies throw with `structuredClone`; `cloneDeep` should recursively clone plain objects/arrays/primitives (or unwrap `toRaw` first).
  - Replace all `_.find`, `_.each`, `_.values`, `_.filter`, `_.compact`, `_.isArray`, `_.findIndex`, `_.includes`, `_.pull`, `_.orderBy`, `_.reduce`, `_.clone`, `_.extend`, `_.assign`, `_.debounce`, `_.escape`, `_.escapeRegExp`, `_.trim`, `_.get`, `_.set`, `_.cloneDeep` usages across `src/` with native ES methods or `src/helpers/utils.js`.
  - Remove `lodash` from `package.json`.

---

### Task 2: Replace `xhr` with `fetch()` & `tinycon` with `FaviconBadge.js`

**Files:**
- Modify: `src/libs/ConfigLoader.js`
- Create: `src/libs/FaviconBadge.js` (`'kiwi public'`)
- Modify: `src/components/App.vue` (replace `Tinycon` with `FaviconBadge`)
- Modify: `package.json` (remove `xhr`, `tinycon`)

**Interfaces:**
- Produces (`src/libs/FaviconBadge.js`): `createFaviconBadge(opts)` / `FaviconBadge` with `setCount(count)` and `reset()`, drawing a crisp badge onto a 32×32 canvas and updating `<link rel="icon">`, falling back to title/no-op if canvas context is unavailable.

- [ ] **Step 1: Replace `xhr` in `src/libs/ConfigLoader.js`**
  - Use `fetch(configUrl)` checking `if (!res.ok) throw new Error(...)`, reading `res.text()`, and preserving the exact JSON5 parsing + error formatting.
- [ ] **Step 2: Implement `src/libs/FaviconBadge.js` and wire into `App.vue`**
  - Remove `xhr` and `tinycon` from `package.json`.

---

### Task 3: Tune Babel & Webpack for Modern Browsers + Tree-Shaking with CommonJS Plugins

**Files:**
- Modify: `babel.config.js`
- Modify: `.browserslistrc`
- Modify: `build/configs/base.js`
- Modify: `src/helpers/Misc.js` (remove iOS 9 `Intl.Collator` fallback check)
- Modify: `package.json` (remove `@babel/runtime-corejs3` if unused after Babel cleanup)

**Interfaces:**
- Produces: Explicit 6-year browser support floor in `.browserslistrc` (`chrome >= 88`, `edge >= 88`, `firefox >= 85`, `safari >= 14.1`, `ios_saf >= 14.5`, `not dead`, `not ie 11`) and leaner Babel config (`babel.config.js` already uses `@babel/preset-env` directly with `@vue/cli-plugin-babel/preset` removed) without Core-JS 3 runtime polyfill bloat, using Babel `overrides` so `src/` files stay CommonJS (`modules: 'commonjs'` for `exports-loader.js` & `replaceModule`) while ESM `node_modules` (`virtua`, `lexical`, `vue`, `i18next`) retain ES modules for Webpack 5 tree-shaking.

- [ ] **Step 1: Pin `.browserslistrc` to the 6-year Safari 14.1+ floor, simplify `babel.config.js`, and remove IE11/iOS9 fallbacks in `Misc.js`**
  - Avoid `structuredClone`, `Array.prototype.at`, and `Object.hasOwn` in `src/helpers/utils.js` so Safari 14.1–15.3 work without polyfills.
  - Drop `useBuiltIns: 'entry'`, `corejs: { version: 3, proposals: true }`, and `@babel/plugin-transform-runtime` `corejs: 3` / `@babel/runtime-corejs3`.
  - Configure `overrides` so `src/**/*.{js,vue}` keeps `modules: 'commonjs'`, while `node_modules` stay ESM (`modules: false`) for Webpack 5 tree-shaking.
- [ ] **Step 2: Tighten `build/configs/base.js` performance budgets and inspect bundle delta**
  - Compare new `dist/` raw + gzip sizes against `plans2/baseline-metrics.md` and record the improvement.

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Verify `smoke.spec.js` plugin `kiwi.require` + `kiwi.replaceModule` test passes on the production bundle and `chunk-vendors` size dropped substantially vs Plan 01 baseline.
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 03 changes on `vue3-20261119` (`perf(bundle): remove lodash, xhr, tinycon, and Core-JS 3 bloat while preserving CommonJS plugin exports`).
