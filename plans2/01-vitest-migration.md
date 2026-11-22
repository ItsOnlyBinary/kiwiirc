# Plan 01: Vitest Migration & Baseline Metrics

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Replace Jest and its Babel/Vue-Jest transforms with Vitest (`@vitejs/plugin-vue`, `jsdom`, v8 coverage), migrate all 12 unit test suites, and record baseline production bundle size and performance numbers.

**Architecture:** Introduce `vitest.config.js` using `@vitejs/plugin-vue` and `jsdom` (leaving Webpack 5 / `@vue/cli-service` untouched for app builds), remove Jest/Babel-Istanbul test dependencies, convert `jest.*` calls across `tests/unit/*.spec.js` to `vi.*`, and capture baseline dist asset sizes in `plans2/baseline-metrics.md`.

**Tech Stack:** Vitest, `@vitejs/plugin-vue`, `@vitest/coverage-v8`, `jsdom`, `@vue/test-utils`, ESLint 9, Yarn 4.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Keep Webpack 5 / `@vue/cli-service` build system and CommonJS `'kiwi public'` plugin exports intact.
- Verify and fix all lint/test/build issues in one thorough pass at the end of this plan.
- Delegate mechanical `jest.*` → `vi.*` test conversions to a fast/low-cost model if using subagents.

## Review Focus
- `vi.mock()` hoisting vs `jest.mock()` factory rules (especially `ComponentRegressions.spec.js` mocking `@/components/MessageList`).
- Missing `__VERSION__` / `__COMMITHASH__` globals inside Vitest without Webpack `DefinePlugin` (must be defined in `vitest.config.js` `define`).
- CSS/asset imports (`.less`, `.css`, `.png`, `.svg`) inside `.vue` SFCs resolving cleanly in Vitest without Jest's `fileMock.js`.
- CommonJS `require()` / `exports` references in `GlobalApiPlugins.spec.js` or `build/webpack/*.js` tests running cleanly under Vitest.
- `babel.config.js` removing `env.test` `istanbul` without altering production Babel output.

---

### Task 1: Replace Jest Dependencies with Vitest & Configure `vitest.config.js`

**Files:**
- Modify: `package.json`
- Create: `vitest.config.js`
- Create: `tests/setup.js`
- Delete: `jest.config.js`, `tests/__mocks__/fileMock.js`
- Modify: `babel.config.js` (remove `env.test` `istanbul` block)
- Modify: `eslint.config.js` (ignore `plans2/**`, `docs-temp/**`; replace `jest.config.js` with `vitest.config.js`; configure Vitest globals for `tests/unit/**/*.spec.js`)

**Interfaces:**
- Produces: `yarn test` / `yarn test:unit` / `yarn test:coverage` scripts powered by Vitest; `vitest.config.js` exporting alias `@` → `./src`, `define: { __VERSION__, __COMMITHASH__ }`, `environment: 'jsdom'`, `globals: true`, `setupFiles: ['./tests/setup.js']`.

- [x] **Step 1: Swap Jest packages for Vitest in `package.json`**
  - Remove `jest`, `jest-environment-jsdom`, `@vue/vue3-jest`, `babel-jest`, `babel-plugin-istanbul`.
  - Add latest `vitest`, `@vitejs/plugin-vue`, `@vitest/coverage-v8`, `jsdom`.
  - Update scripts: `"test": "vitest run"`, `"test:unit": "vitest run"`, `"test:watch": "vitest"`, `"test:coverage": "vitest run --coverage"`.
  - Run `yarn install`.

- [x] **Step 2: Create `vitest.config.js` and `tests/setup.js`**
  - Configure `plugins: [vue()]`, `resolve.alias: { '@': path.resolve(__dirname, 'src') }`, `resolve.extensions: ['.mjs', '.js', '.json', '.vue']` (Kiwi imports `.vue` files without extensions in several files!).
  - Define `__VERSION__: JSON.stringify(pkg.version)` and `__COMMITHASH__: JSON.stringify('test-commit')`.
  - Configure `test: { environment: 'jsdom', globals: true, include: ['tests/unit/**/*.spec.js'], setupFiles: ['./tests/setup.js'], css: false, coverage: { provider: 'v8', include: ['src/**/*.{js,vue}'], reportsDirectory: 'tests/coverage' } }`.
  - In `tests/setup.js`, provide lightweight defaults for `window.matchMedia` and ensure `globalThis.global = globalThis` if needed by legacy code.

- [x] **Step 3: Clean up `babel.config.js`, `eslint.config.js`, and remove `jest.config.js`**
  - Remove `env.test` (`istanbul`) from `babel.config.js`.
  - Delete `jest.config.js` and `tests/__mocks__/fileMock.js`.
  - In `eslint.config.js`: add `'plans2/**'`, `'docs-temp/**'` to `ignores`, add `vitest.config.js` to Node config files, and update test globals (`describe`, `it`, `test`, `expect`, `vi`, `beforeAll`, `afterAll`, `beforeEach`, `afterEach`).

---

### Task 2: Migrate All 12 Unit Test Suites from Jest to Vitest

**Files:**
- Modify: `tests/unit/BatchAdd.spec.js`
- Modify: `tests/unit/ComponentRegressions.spec.js`
- Modify: `tests/unit/GlobalApiPlugins.spec.js`
- Modify: `tests/unit/MessageList.spec.js`
- Modify: `tests/unit/MessageParser.spec.js`
- Modify: `tests/unit/Misc.spec.js`
- Modify: `tests/unit/NetworkState.spec.js`
- Modify: `tests/unit/PerformanceBenchmarks.spec.js`
- Modify: `tests/unit/SidebarState.spec.js`
- Modify: `tests/unit/StartupError.spec.js`
- Modify: `tests/unit/StateReactivity.spec.js`
- Modify: `tests/unit/UtilsComponents.spec.js`

**Interfaces:**
- Consumes: Vitest globals (`vi`, `describe`, `it`, `expect`, etc.) from Task 1.
- Produces: All 12 suites passing cleanly under `yarn test:unit`.

- [x] **Step 1: Convert `jest.*` APIs to `vi.*` across all 12 spec files**
  - Replace `jest.fn`, `jest.spyOn`, `jest.mock`, `jest.useFakeTimers`, `jest.useRealTimers`, `jest.advanceTimersByTime`, `jest.runAllTimers`, `jest.runOnlyPendingTimers`, `jest.clearAllMocks`, `jest.restoreAllMocks`, `jest.resetModules` with `vi.*` equivalents.
  - Ensure any `vi.mock('@/components/MessageList', ...)` returns `{ default: { ... } }` as required by Vitest ESM mocking.
  - Verify `ComponentRegressions.spec.js` and `GlobalApiPlugins.spec.js` work with Vitest module resolution.

---

### Task 3: Record Baseline Bundle & Performance Metrics

**Files:**
- Create: `plans2/baseline-metrics.md`

**Interfaces:**
- Produces: `plans2/baseline-metrics.md` documenting exact pre-modernization `dist/` file sizes (raw + gzip for `app.js`, `chunk-vendors.js`, `app.css`, fonts, total dist size) and `PerformanceBenchmarks.spec.js` timings.

- [x] **Step 1: Capture production build asset sizes & benchmark timings**
  - Run `yarn build` and measure raw + gzip byte sizes of all JS/CSS/font assets in `dist/static/`.
  - Record numbers in `plans2/baseline-metrics.md` as the regression reference for Plans 03, 04, 05, 12, 15, 16, and 22.

---

### Task 4: End-of-Plan Verification & Commit

- [x] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build`
  - Expected: 0 ESLint/Stylelint errors, all 12 Vitest suites passing, Webpack production build succeeds cleanly.
  - Fix any failures discovered and re-run once clean.

- [x] **Step 2: Commit**
  - Commit all Plan 01 changes cleanly on `vue3-20261119` (`chore(test): migrate unit tests from Jest to Vitest and record baseline metrics`).
