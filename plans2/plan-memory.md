# KiwiIRC Modernization — Cross-Plan Memory & Handoff Notes

Living handoff file shared across plan executions.
- **Start of each plan:** Read this file to inherit verified tooling, architecture, and environment facts from earlier plans.
- **End of each plan:** Append a concise section for the completed plan (key interfaces/changes, gotchas, bundle/perf deltas, and handoff notes for upcoming plans) and update the Completed Plans table. Keep entries terse and factual; prune obsolete notes when superseded.

---

## Completed Plans

| Plan | File | Commit | Summary |
|---|---|---|---|
| **01** | `01-vitest-migration.md` | `a1deb24f` | Migrated Jest → Vitest (`vitest@5.1.1`, `vite@8.3.8`, `jsdom@31.0.1`), 12/12 suites (136 tests) passing, baseline metrics recorded in `plans2/baseline-metrics.md`. |

---

## Persistent Environment & Tooling Notes

- **Runtime:** Node `v22.23.5`, Yarn `4.18.1` (`nodeLinker: node-modules` in `.yarnrc.yml`).
- **Sandbox behavior:**
  - `yarn lint`, `yarn test:unit`, `yarn build`, `git status`, `git diff` all run cleanly inside the sandbox.
  - Network operations (`yarn add`, `yarn up`, Playwright browser downloads) and `.git` writes (`git add`, `git commit`) require `BypassSandbox: true`.
- **Vitest conventions:**
  - `vitest.config.js` is CommonJS (`module.exports = defineConfig(...)`) because `package.json` has no `"type": "module"` and Vite 8 warns on ESM syntax in `.js` configs (`configLoader: 'native'`).
  - `vite` is a required non-optional peer dependency of `vitest@5.x` — keep `vite` in `devDependencies`.
  - `vitest.config.js` aliases `'vue': 'vue/dist/vue.esm-bundler.js'` (matching `runtimeCompiler: true` in `vue.config.js`) and includes `rawHtmlPlugin()` for `.html` imports.
  - Vitest v5 does not support Jest `(done)` callbacks in `it()`; use `async` functions or return Promises.
  - `vi.mock()` factories for default exports must return `{ default: ... }` (and do not accept Jest's `{ virtual: true }` 3rd argument).
  - `eslint.config.js` ignores `plans2/**` and `docs-temp/**`, includes `vitest.config.js` in the CommonJS Node config block, and provides Vitest globals for `tests/unit/**/*.spec.js` and `tests/setup.js`.

---

## Plan-by-Plan Handoff Notes

### Plan 01 → Plan 02+
- **Baseline metrics (`plans2/baseline-metrics.md`):**
  - `chunk-vendors.*.js`: `898.18 KiB` raw (`313.66 KiB` Vue CLI gz / `308.60 KiB` gz-9)
  - `app.*.js`: `518.07 KiB` raw (`123.96 KiB` Vue CLI gz / `122.61 KiB` gz-9)
  - `vendor.*.js`: `10.44 KiB` raw (`3.55 KiB` Vue CLI gz)
  - `app.*.css`: `111.50 KiB` raw (`21.48 KiB` Vue CLI gz)
  - FontAwesome 4.7 assets (fonts + svg): `928.57 KiB` raw (`495.64 KiB` gz-9)
  - Total `dist/` (excl. `.map`): `3,687.32 KiB` raw (`9,601.82 KiB` incl. `.map`)
  - Unit tests: 12 files / 136 tests in `53.49 s` (`PerformanceBenchmarks.spec.js` = `50.60 s` due to unvirtualized `MessageList`; 11 other files = `~8.9 s`).
- **For Plan 02 (`02-dependency-updates-and-playwright.md`):**
  - `caniuse-lite` is 15 months old (triggers a `Browserslist` warning during `yarn build`); refresh it during dependency updates.
  - Keep `vite` in `devDependencies`, keep `vitest.config.js` in CommonJS, and preserve the `vue/dist/vue.esm-bundler.js` alias when upgrading dependencies.
  - Remember to ignore `playwright-report/**` and `test-results/**` in `.gitignore` and `eslint.config.js` as needed, and add Playwright test files (`tests/e2e/**`) to `eslint.config.js` with Node/ESM globals.
