# KiwiIRC Modernization — Decisions & Issues to Revisit

Track trade-offs, temporary workarounds, minor deviations, and non-blocking issues encountered while executing Plans 01–22 so they can be reviewed and resolved cleanly after all plans finish.

---

## Template for New Entries

```markdown
### [Plan XX] Short Title
- **Area / Files:** `path/to/file.js`
- **Decision / Issue:** What was decided, worked around, or deferred and why.
- **Revisit Action:** Concrete check or cleanup to perform after all plans complete.
- **Status:** Open | Resolved (Plan YY / commit)
```

---

## Open Items

### [Plan 01] `rawHtmlPlugin` in `vitest.config.js` & `html-loader`
- **Area / Files:** `vitest.config.js`, `vue.config.js`, `src/thirdparty/kiwiirccom.vue`
- **Decision / Issue:** Added a small `rawHtmlPlugin()` in `vitest.config.js` so `.html` imports (`import aboutContent from './about.html'`) resolve identically to Webpack's `html-loader`.
- **Revisit Action:** After Plan 20 introduces `AboutKiwi.vue`, check whether any `.html` imports remain in `src/`. If none remain, remove `rawHtmlPlugin()` from `vitest.config.js` and `html-loader` from `vue.config.js` / `package.json`.
- **Status:** Open

### [Plan 01] `vue` Runtime-Compiler Alias in `vitest.config.js`
- **Area / Files:** `vitest.config.js`
- **Decision / Issue:** Aliased `'vue'` to `'vue/dist/vue.esm-bundler.js'` in `vitest.config.js` so tests mounting inline `{ template: '...' }` plugin/host components work (mirroring `runtimeCompiler: true` in `vue.config.js`).
- **Revisit Action:** Confirm during Plan 22 that production app code does not accidentally rely on runtime template compilation outside explicit plugin compatibility surfaces (`GlobalApi` / `VueCompat`).
- **Status:** Open

### [Plan 01] Real-Timer Delays in `tests/unit/BatchAdd.spec.js`
- **Area / Files:** `tests/unit/BatchAdd.spec.js`
- **Decision / Issue:** Converted Jest `(done)` callbacks to Promises without switching real `setTimeout(..., 1200)` calls to fake timers to preserve original test semantics during migration. This leaves `BatchAdd.spec.js` taking ~5.6 s per run.
- **Revisit Action:** Consider converting `BatchAdd.spec.js` to `vi.useFakeTimers()` + `vi.advanceTimersByTime()` post-roadmap to speed up the unit test suite.
- **Status:** Open

### [Plan 01] Redundant `global.__VERSION__` / `global.__COMMITHASH__` Setup in Legacy Specs
- **Area / Files:** `tests/unit/ComponentRegressions.spec.js`, `tests/unit/GlobalApiPlugins.spec.js`, `tests/unit/MessageList.spec.js`, `tests/unit/PerformanceBenchmarks.spec.js`
- **Decision / Issue:** These 4 specs still mutate `global.__VERSION__` and `global.__COMMITHASH__` in `beforeAll`/`afterAll` even though `vitest.config.js` now defines `__VERSION__` and `__COMMITHASH__` via Vite `define`. Harmless today, left intact to minimize diff during migration.
- **Revisit Action:** Remove the redundant `global.__VERSION__` / `global.__COMMITHASH__` hooks during test cleanup or when touching those specs.
- **Status:** Open

### [Plan 01] Yarn Peer Requirement Warning for `@vue/compiler-dom`
- **Area / Files:** `package.json`
- **Decision / Issue:** Pre-existing Yarn 4 warning: `kiwiirc@workspace:. doesn't provide @vue/compiler-dom, requested by @vue/test-utils`. Confirmed still present after upgrading to `@vue/test-utils@2.6.0` (which declares a non-optional `"@vue/compiler-dom": "3.x"` peer dependency). Tests pass cleanly because `vue` re-exports/bundles it.
- **Revisit Action:** Decide post-roadmap whether to add `@vue/compiler-dom` to `devDependencies` (or suppress via Yarn `packageExtensions`) to eliminate the warning.
- **Status:** Open

### [Plan 02] ESLint 10 Legacy Override & `@stylistic/eslint-plugin` 6
- **Area / Files:** `package.json`, `eslint.config.mjs`
- **Decision / Issue:** Upgraded to `eslint@10.15.0` / `@eslint/js@10.0.1` + `eslint-plugin-import-x@4.18.1` + `eslint-plugin-vuejs-accessibility@2.6.3` + `eslint-plugin-jsdoc@65.x` + `@kiwiirc/eslint-plugin` (`build/plugins/eslint-rules`), placing `'no-useless-assignment': 'off'` (47 legacy `src/` sites) and legacy Vue/a11y relaxations in the legacy override block. Held `@stylistic/eslint-plugin` at `^5.10.0` because `eslint-plugin-vue@10.12.1` declares optional peer range `^2..^5`.
- **Revisit Action:** Re-enable `no-useless-assignment` and tighten the legacy override block in `eslint.config.mjs` after components are rewritten in Plans 11–21, and upgrade `@stylistic/eslint-plugin` to v6 once `eslint-plugin-vue` adds v6 peer support.
- **Status:** Open (ESLint 10 upgrade resolved in Plan 02 follow-up)

### [Plan 02] Stylelint 18 & Babel 8
- **Area / Files:** `package.json`, `.stylelintrc.js`, `babel.config.js`
- **Decision / Issue:** Removing `@vue/cli-service` and `stylelint-webpack-plugin` unlocked Stylelint 18 (`stylelint@18.1.0`, `stylelint-config-standard@41.1.0`, `stylelint-config-standard-scss@18.0.0`, `stylelint-config-recommended-scss@18.0.0`, `stylelint-config-recommended-vue@2.0.0`, `stylelint-config-recess-order@7.10.1`, `@stylistic/stylelint-plugin@6.0.1`). Babel remains on v7.x (`@babel/core@7`, `@babel/preset-env@7`, `@babel/plugin-transform-runtime@7`) until Plan 03 drops Core-JS 3 / evaluates Babel 8.
- **Revisit Action:** Evaluate upgrading Babel 7 → Babel 8 in Plan 03 or post-roadmap hygiene once `@babel/runtime-corejs3` is removed.
- **Status:** Open (Stylelint 18 resolved in Plan 02 follow-up; Babel 8 deferred)

### [Plan 02] `i18next-http-backend` Pinned to `4.1.0` (Yarn Quarantine on `4.1.1`)
- **Area / Files:** `package.json`, `yarn.lock`
- **Decision / Issue:** `i18next-http-backend@4.1.1` was published on 2026-11-22 and tripped Yarn 4's minimum release-age quarantine, so `^4.1.0` (`4.1.0`) was installed.
- **Revisit Action:** Refresh `i18next-http-backend` on the next dependency sweep once `4.1.1` ages past quarantine.
- **Status:** Open
