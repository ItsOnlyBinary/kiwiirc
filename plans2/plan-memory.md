# KiwiIRC Modernization — Cross-Plan Memory & Handoff Notes

Living handoff file shared across plan executions.
- **Start of each plan:** Read this file to inherit verified tooling, architecture, and environment facts from earlier plans.
- **End of each plan:** Append a concise section for the completed plan (key interfaces/changes, gotchas, bundle/perf deltas, and handoff notes for upcoming plans) and update the Completed Plans table. Keep entries terse and factual; prune obsolete notes when superseded.

---

## Completed Plans

| Plan | File | Commit | Summary |
|---|---|---|---|
| **01** | `01-vitest-migration.md` | `a1deb24f` | Migrated Jest → Vitest (`vitest@5.1.1`, `vite@8.3.8`, `jsdom@31.0.1`), 12/12 suites (136 tests) passing, baseline metrics recorded in `plans2/baseline-metrics.md`. |
| **02** | `02-dependency-updates-and-playwright.md` | *(this commit)* | Upgraded safe runtime/dev deps (`htmlparser2@12`, `i18next@27`, `stylelint@17`, `@vue/test-utils@2.6`, `caniuse-lite` refreshed), added Playwright (`@playwright/test@1.65.1`) + local mock IRCv3 WS server + 3 passing offline smoke tests, updated CI workflow. |

---

## Persistent Environment & Tooling Notes

- **Runtime:** Node `v22.23.5`, Yarn `4.18.1` (`nodeLinker: node-modules` in `.yarnrc.yml`).
- **Sandbox behavior:**
  - `yarn lint`, `yarn test:unit`, `yarn build`, `yarn test:e2e`, `git status`, `git diff` all run cleanly inside the sandbox.
  - Network operations (`yarn add`, `yarn up`, Playwright browser downloads) and `.git` writes (`git add`, `git commit`) require `BypassSandbox: true`.
- **Vitest conventions:**
  - `vitest.config.js` is CommonJS (`module.exports = defineConfig(...)`) because `package.json` has no `"type": "module"` and Vite 8 warns on ESM syntax in `.js` configs (`configLoader: 'native'`).
  - `vite` is a required non-optional peer dependency of `vitest@5.x` — keep `vite` in `devDependencies`.
  - `vitest.config.js` aliases `'vue': 'vue/dist/vue.esm-bundler.js'` (matching `runtimeCompiler: true` in `vue.config.js`) and includes `rawHtmlPlugin()` for `.html` imports.
  - Vitest v5 does not support Jest `(done)` callbacks in `it()`; use `async` functions or return Promises.
  - `vi.mock()` factories for default exports must return `{ default: ... }` (and do not accept Jest's `{ virtual: true }` 3rd argument).
- **Playwright & E2E conventions:**
  - `playwright.config.js`, `tests/e2e/mock-irc-server.js`, `tests/e2e/static-server.js`, and `tests/e2e/*.spec.js` are CommonJS and linted by `eslint.config.js` (with `globals.node` + `globals.browser`, `no-console: 'off'`).
  - `yarn test:e2e` serves `dist/` via `tests/e2e/static-server.js` on `http://127.0.0.1:4173` (`E2E_PORT` overrideable); always run `yarn build` before `yarn test:e2e` when app code changed.
  - `createMockIrcServer({ port, caps, isupport, networkName, serverName })` in `tests/e2e/mock-irc-server.js` speaks RFC 1459 + IRCv3 CAP/tags over `ws` (`text.ircv3.net` and plain WS) with `send`, `broadcast`, `onCommand`, `waitForCommand`, and `close`. Default `caps` omit `echo-message` until Plan 07; pass custom `caps` per test when testing IRCv3 features.
  - Keep E2E tests 100% offline: abort non-local requests (`blockExternalRequests`), intercept `**/static/config.json` per test with `startupOptions.state_key: ''`, and wait for async boot/plugin side effects (`waitForFunction` / locator assertions) after `page.goto('/')`.
- **ESLint / Stylelint notes:**
  - `eslint.config.js` ignores `plans2/**`, `docs-temp/**`, `test-results/**`, `playwright-report/**`.
  - Stylelint is on v17 (`stylelint-config-html@2` & `stylelint-config-recommended@18` declared directly in `devDependencies`, old `resolutions` removed). ESLint/Babel/Stylelint held on v9/v7/v17 for peer compatibility (`plans2/revisit-decisions.md`).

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

### Plan 02 → Plan 03+
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `chunk-vendors.*.js`: `817.72 KiB` raw / `274.51 KiB` Vue CLI gz (`-80.46 KiB` raw / `-39.15 KiB` gz vs baseline).
  - `app.*.js`: `516.11 KiB` raw / `123.17 KiB` Vue CLI gz (`-1.96 KiB` raw / `-0.79 KiB` gz vs baseline).
  - `app.*.css`: `111.50 KiB` raw / `21.48 KiB` Vue CLI gz (unchanged).
  - `Browserslist` / `caniuse-lite` build warning resolved (`caniuse-lite@1.0.30001826` deduped).
  - `yarn test:unit`: 12 files / 136 tests in `52.10 s`; `yarn test:e2e`: 3/3 smoke tests in `1.4 s` (Chromium installed in `~/.cache/ms-playwright`).
- **For Plan 03 (`03-deps-and-bundle-cleanup.md`):**
  - Packages intentionally left untouched for removal in Plans 03–04 & 15: `lodash`, `xhr`, `tinycon`, `@babel/runtime-corejs3`, `font-awesome`, `less`, `less-loader`, `vue-virtual-scroller`.
  - `tests/e2e/smoke.spec.js` now guards `window._kiwi_exports`, `kiwi.require()`, and `kiwi.replaceModule()` in a real production `dist/` build — run `yarn build && yarn test:e2e` after Babel `overrides` changes in Plan 03 to verify CommonJS plugin compatibility end-to-end.
