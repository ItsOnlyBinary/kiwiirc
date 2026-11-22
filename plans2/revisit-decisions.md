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
- **Decision / Issue:** Pre-existing Yarn 4 warning: `kiwiirc@workspace:. doesn't provide @vue/compiler-dom, requested by @vue/test-utils`. Tests pass cleanly because `vue` re-exports/bundles it.
- **Revisit Action:** Verify during Plan 02 dependency updates or post-roadmap hygiene whether updating `@vue/test-utils` resolves the warning or if `@vue/compiler-dom` should be declared in `devDependencies`.
- **Status:** Open
