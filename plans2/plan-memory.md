# KiwiIRC Modernization — Cross-Plan Memory & Handoff Notes

Living handoff file shared across plan executions.
- **Start of each plan:** Read this file to inherit verified tooling, architecture, and environment facts from earlier plans.
- **End of each plan:** Append a concise section for the completed plan (key interfaces/changes, gotchas, bundle/perf deltas, and handoff notes for upcoming plans) and update the Completed Plans table. Keep entries terse and factual; prune obsolete notes when superseded.

---

## Completed Plans

| Plan | File | Commit | Summary |
|---|---|---|---|
| **01** | `01-vitest-migration.md` | `a1deb24f` | Migrated Jest → Vitest (`vitest@5.1.1`, `vite@8.3.8`, `jsdom@31.0.1`), 12/12 suites (136 tests) passing, baseline metrics recorded in `plans2/baseline-metrics.md`. |
| **02** | `02-dependency-updates-and-playwright.md` | `cc7fffc5` + follow-up | Upgraded runtime/dev deps, added Playwright (`@playwright/test@1.65.1`) + local mock IRCv3 WS server + 3 offline smoke tests, migrated off `@vue/cli-service` to direct Webpack 5 (`webpack.config.js`, `build/commands/*`, `build/configs/*`, `build/plugins/*`), upgraded to ESLint 10 (`eslint.config.mjs`) & Stylelint 18 (SCSS + `recess-order`), aligned `plans2/`. |

---

## Persistent Environment & Tooling Notes

- **Runtime:** Node `v22.23.5`, Yarn `4.18.1` (`nodeLinker: node-modules` in `.yarnrc.yml`).
- **Sandbox behavior:**
  - `yarn lint`, `yarn test:unit`, `yarn build`, `yarn test:e2e`, `git status`, `git diff` all run cleanly inside the sandbox.
  - Network operations (`yarn add`, `yarn up`, Playwright browser downloads) and `.git` writes (`git add`, `git commit`) require `BypassSandbox: true`.
- **Direct Webpack 5 Build System (replaced `@vue/cli-service`):**
  - Entrypoints: `yarn dev` (`node build/commands/dev.js`), `yarn build` (`node build/commands/build.js`), `yarn stats` (`node build/commands/build.js --stats`).
  - Configs live in `webpack.config.js` and `build/configs/{base,css,dev,prod,terser}.js`; custom plugins/loaders live in `build/plugins/webpack/{convert-locales,exports-loader,svg-loader}.js` and `build/plugins/eslint-rules/`.
  - `build/configs/base.js` defines `__VERSION__`, `__COMMITHASH__`, and `__BUILD_INFO__`, aliases `'vue': 'vue/dist/vue.esm-bundler.js'`, runs `exports-loader` + `babel-loader` (transpiling `irc-framework` & `isomorphic-textencoder`), handles local `.svg` via `vue-loader`+`svg-loader` and `node_modules/**/*.svg` as assets (for FA4 until Plan 04), and runs `eslint-webpack-plugin@6` (`configType: 'flat'`).
  - `build/configs/css.js` already wires `sass` + `sass-loader` (`modern-compiler`) + `postcss-loader` (`autoprefixer`), alongside `.less` until Plan 09 removes Less.
  - `build/configs/prod.js` emits `.gz` (level 9) + `.br` (quality 8) pre-compressed assets and splits `chunk-icons`, `chunk-vendors`, `chunk-common`.
  - `build/plugins/webpack/convert-locales.js` provides virtual `locale:available` & `locale:en-us` modules + emits `static/locales/<lng>.json` assets (no `available.json` generated on disk) and exposes static `convertPoData()` for tests.
- **Vitest conventions:**
  - `vitest.config.js` is CommonJS (`module.exports = defineConfig(...)`) because `package.json` has no `"type": "module"` and Vite 8 warns on ESM syntax in `.js` configs (`configLoader: 'native'`).
  - `vite` is a required non-optional peer dependency of `vitest@5.x` — keep `vite` in `devDependencies`.
  - `vitest.config.js` aliases `'vue': 'vue/dist/vue.esm-bundler.js'`, includes `rawHtmlPlugin()` for `.html` imports and `virtualLocalesPlugin()` for `locale:available` / `locale:en-us`, and defines `__VERSION__`, `__COMMITHASH__`, and `__BUILD_INFO__`.
  - Vitest v5 does not support Jest `(done)` callbacks in `it()`; use `async` functions or return Promises.
  - `vi.mock()` factories for default exports must return `{ default: ... }` (and do not accept Jest's `{ virtual: true }` 3rd argument).
- **Playwright & E2E conventions:**
  - `playwright.config.js`, `tests/e2e/mock-irc-server.js`, `tests/e2e/static-server.js`, and `tests/e2e/*.spec.js` are CommonJS and linted by `eslint.config.mjs` (with `globals.node` + `globals.browser`, `no-console: 'off'`).
  - `yarn test:e2e` serves `dist/` via `tests/e2e/static-server.js` on `http://127.0.0.1:4173` (`E2E_PORT` overrideable); always run `yarn build` before `yarn test:e2e` when app code changed.
  - `createMockIrcServer({ port, caps, isupport, networkName, serverName })` in `tests/e2e/mock-irc-server.js` speaks RFC 1459 + IRCv3 CAP/tags over `ws` (`text.ircv3.net` and plain WS) with `send`, `broadcast`, `onCommand`, `waitForCommand`, and `close`. Default `caps` omit `echo-message` until Plan 07; pass custom `caps` per test when testing IRCv3 features.
  - Keep E2E tests 100% offline: abort non-local requests (`blockExternalRequests`), intercept `**/static/config.json` per test with `startupOptions.state_key: ''`, and wait for async boot/plugin side effects (`waitForFunction` / locator assertions) after `page.goto('/')`.
- **ESLint 10 & Stylelint 18 notes:**
  - `eslint.config.mjs` uses `eslint@10.15.0`, `eslint-plugin-import-x@4.18.1` (with `@/` alias resolver), `eslint-plugin-vue@10.12.1`, `eslint-plugin-vuejs-accessibility@2.6.3`, `eslint-plugin-jsdoc@65.x`, `@stylistic/eslint-plugin@5.10.0`, and `./build/plugins/eslint-rules` (`kiwiirc/class-name-prefix`). Legacy relaxations (including `no-useless-assignment: 'off'`) live in the legacy override block.
  - `.stylelintrc.js` + `.stylelintignore` use `stylelint@18.1.0`, `stylelint-config-standard@41.1.0`, `stylelint-config-standard-scss@18.0.0`, `stylelint-config-recommended-scss@18.0.0`, `stylelint-config-recommended-vue@2.0.0`, `stylelint-config-recess-order@7.10.1`, and `@stylistic/stylelint-plugin@6.0.1`.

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

### Plan 02 + Direct Webpack 5 Build Migration → Plan 03+
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `chunk-vendors.*.js`: `821.09 KiB` raw / `261.15 KiB` gz-9 / `238.64 KiB` br (`-77.09 KiB` raw / `-47.45 KiB` gz-9 vs baseline).
  - `app.*.js`: `504.95 KiB` raw / `110.60 KiB` gz-9 / `96.84 KiB` br (`-13.12 KiB` raw / `-12.01 KiB` gz-9 vs baseline).
  - `app.*.css`: `111.25 KiB` raw / `20.82 KiB` gz-9 / `19.32 KiB` br (`-0.25 KiB` raw / `-0.49 KiB` gz-9 vs baseline).
  - `Browserslist` / `caniuse-lite` build warning resolved (`caniuse-lite@1.0.30001826` deduped).
  - `yarn test:unit`: 12 files / 136 tests in `53.34 s`; `yarn test:e2e`: 3/3 smoke tests in `1.4 s` (Chromium installed in `~/.cache/ms-playwright`).
- **For Plan 03 (`03-deps-and-bundle-cleanup.md`):**
  - Packages intentionally left untouched for removal in Plans 03–04, 09 & 15: `lodash`, `xhr`, `tinycon`, `@babel/runtime-corejs3`, `font-awesome`, `less`, `less-loader`, `vue-virtual-scroller`.
  - `babel.config.js` already uses `@babel/preset-env` directly (no `@vue/cli-plugin-babel/preset`); Plan 03 drops Core-JS 3 polyfills and configures Babel `overrides` + tightens `build/configs/base.js` performance budgets.
  - `tests/e2e/smoke.spec.js` guards `window._kiwi_exports`, `kiwi.require()`, and `kiwi.replaceModule()` in a real production `dist/` build — run `yarn build && yarn test:e2e` after Babel `overrides` changes in Plan 03.
- **For Plan 04 (`04-fontawesome-svg-system.md`):**
  - Option B selected: lightweight `<KiwiIcon>` + `build/plugins/webpack/import-icons.js` (zero `@fortawesome/fontawesome-svg-core`/`@fortawesome/vue-fontawesome`) + `shallowReactive` `kiwi.icons` runtime registry supporting plugin-added icons alongside built-in icons with duplicate-safe multi-plugin registration (`plans2/04-fontawesome-svg-system.md`).
- **For Plan 09 (`09-css-layer-architecture-and-primitives.md`):**
  - `sass`, `sass-loader` (`modern-compiler`), `autoprefixer`, and Stylelint 18 SCSS configs are already wired in `build/configs/css.js` and `.stylelintrc.js` — Plan 09 Task 1 only needs to remove `less` / `less-loader` and the `.less` rule.
