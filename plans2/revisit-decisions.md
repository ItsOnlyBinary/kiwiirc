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

### [Plan 02] ESLint 10 & `@stylistic/eslint-plugin` 6 Held at v9 / v5
- **Area / Files:** `package.json`, `eslint.config.js`
- **Decision / Issue:** Held `eslint` / `@eslint/js` at `^9.39.5` because `@eslint/js@10.0.1`'s `js.configs.recommended` enables `no-useless-assignment`, triggering 47 errors across legacy `src/` files. Held `@stylistic/eslint-plugin` at `^5.10.0` because `eslint-plugin-vue@10.12.1` declares optional peer range `^2..^5`.
- **Revisit Action:** Re-evaluate upgrading to ESLint 10 (fixing remaining `no-useless-assignment` occurrences after component rewrites) and `@stylistic/eslint-plugin` 6 (once `eslint-plugin-vue` supports it) during Plan 22 or post-roadmap hygiene.
- **Status:** Open

### [Plan 02] Stylelint 18 & Babel 8 Held at v17 / v7
- **Area / Files:** `package.json`
- **Decision / Issue:** Upgraded Stylelint stack to v17 (`stylelint@17.16.0`, `stylelint-config-standard@40.0.0`, `stylelint-config-recommended-vue@2.0.0`, `@stylistic/stylelint-plugin@5.3.1`), holding back Stylelint 18 because `stylelint-webpack-plugin@5.1.0` supports `stylelint ^13..^17`. Held Babel packages at v7.x because `@vue/cli-plugin-babel@5.0.9` requires Babel 7.
- **Revisit Action:** Upgrade Stylelint to v18 if `stylelint-webpack-plugin` adds Stylelint 18 peer support (or if Stylelint moves purely to CLI/lint-staged). Keep Babel 7 while on `@vue/cli-service@5`.
- **Status:** Open

### [Plan 02] `i18next-http-backend` Pinned to `4.1.0` (Yarn Quarantine on `4.1.1`)
- **Area / Files:** `package.json`, `yarn.lock`
- **Decision / Issue:** `i18next-http-backend@4.1.1` was published on 2026-11-22 and tripped Yarn 4's minimum release-age quarantine, so `^4.1.0` (`4.1.0`) was installed.
- **Revisit Action:** Refresh `i18next-http-backend` on the next dependency sweep once `4.1.1` ages past quarantine.
- **Status:** Open
