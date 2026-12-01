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
| **03** | `03-deps-and-bundle-cleanup.md` | `2a6d0fe2` | Removed `lodash`, `xhr`, `tinycon`, `@babel/runtime-corejs3`, `@babel/plugin-transform-runtime`; added `src/helpers/utils.js` & `src/libs/FaviconBadge.js`; switched `ConfigLoader` to `fetch()`; pinned `.browserslistrc` to Safari 14.1+ floor; configured Babel `overrides` (CJS for `src/`, ESM for `node_modules`); tightened Webpack budgets (`1.45 MiB` / `850 KiB`). |
| **04** | `04-fontawesome-svg-system.md` | `06274105` | Replaced `font-awesome@4.7.0` (~496 KiB gz webfonts + CSS) with build-time discovered `@fortawesome/free-{solid,regular}-svg-icons@7.3.1` (`build/icons/generate-icons.js`, `ImportIconsPlugin`), `<KiwiIcon>`, reactive multi-plugin `kiwi.icons` registry, migrated all 41 icons + 4 CSS `::before` glyphs, removed `fa` ESLint exemption. |
| **05** | `05-core-state-and-composables.md` | `0c7aef36` | Added O(1) `networkById` & `bufferByLowerName` indexes, sorted `insertSortedMessage`/`mergeSortedMessages` & zero-copy `orderedMessages` fast path, O(1) `BufferState.getMessages()`/`rename()`, `state.removeBuffer()` `network.id` fix, `network.partingBuffers` race guard, `UserState` raw `typingTimers`/`isBot`/`nickUpper`/`nickLower`, and `'kiwi public'` Vue 3 composables (`src/composables/`). |
| **06** | `06-decoupled-storage-persistence.md` | `fb6ffcb5` | Decoupled `StatePersistence` into event-driven scopes (`<prefix>:global`, `:networks`, `:netsettings:<netKey>`, `:bufsettings:<netKey>`) keyed by IRC `005 NETWORK` & lowercase buffer names with one-way legacy migration, added `storage/Local.js` `remove`/`listKeys`/quota guards, and built persistent smart `IgnoreManager` with PM buffer suppression & upgraded `/ignore`/`/unignore`. |
| **07** | `07-ircv3-protocol-foundation.md` | `6cbcfbd3` | Added modular `src/libs/ircv3/` middleware registry (`standard-replies`, `labeled-response`, `echo-message`, `postConnectSaslMiddleware`, `utf8Split`, `sendTaggedAction`), extended `Message` (`msgid`, `label`, `pending`, `failed`, `fromBot`, `replyTo`, `channelContext`, `reactions`, `redacted`) and `NetworkState` (`iconUrl`, `utf8Only`), wired `bot-mode`, `utf8-only`, `draft/ICON`, and `/sasl`. |
| **08** | `08-ircv3-interactive-features.md` | `efba051d` | Added `readMarkerMiddleware`, `redactionMiddleware`, `reactionsMiddleware`, and `netsplitMiddleware` under `src/libs/ircv3/`, wired `MARKREAD`, `REDACT`, `+reply`, `+draft/channel-context`, `+draft/react`/`+draft/unreact`, and `netsplit`/`netjoin` batch collapsing into `BufferState`, `Message`, and `IrcClient`, and added `src/helpers/IrcColours.js` + full modern IRC formatting (`\x1E`, `\x11`, `\x16`, 0–99 colours, `\x04` hex) in `MessageFormatter.js`, `Html.js`, and `Misc.stripStyles()`. |
| **09** | `09-css-layer-architecture-and-primitives.md` | `2c944c68` | Removed `less` / `less-loader`, established `src/styles/` SCSS architecture (`tokens/{_schema,_breakpoints,_mixins}.scss`, `base/{_reset,_utilities,_irc-colours}.scss`, `main.scss`), moved standalone `html, body, #app` viewport height to `index.html`, converted all 58 SFC `<style>` blocks to unscoped `<style lang="scss">` (zero `scoped`, zero `position: fixed`, zero `transition: all`, zero `-ms-*`), and fixed `UserAvatar.vue` `@font-face` & `UserAvatarCommon.vue`. |
| **10** | `10-built-in-themes-rebuild.md` | `b93357f1` | Added `src/styles/themes/_builder.scss`, deterministic unminified `scripts/build-themes.js` (`yarn build:themes`), and `ThemeCompilerPlugin`; authored 12 WCAG-checked SCSS themes (`Default`, `Dark`, `Coffee`, `GrayFox`, `Nightswatch`, `Osprey`, `Radioactive`, `Sky`, `Elite`, `Midnight`, `Nordic`, `High Contrast`) compiled to committed 4-space `.kiwi-wrap` CSS; deleted `static/themes/common/base.css`; modernized `ThemeManager.js` (`assetBaseUrl`, monotonic `reload()`, safe `themeVar()`). |
| **11** | `11-responsive-shell-and-embedded-mode.md` | `(this commit)` | Added `layout` config & `fontSize`, `useLayout` composable (`ResizeObserver` `xs/sm/md/lg` container buckets), `src/embed.js` (`createKiwiApp` / `kiwi.mount` / `kiwi.unmount`) + `docs/embedding.md`, embedded host isolation & `fixedChannel` guards (`state.js`, `InputHandler.js`, `IrcClient.js`, `MessageList.vue`, `UserBox.vue`), redesigned `App`, `Container`, `ContainerHeader` (with mobile overflow menu & non-shifting popovers), `Sidebar`, and `SidebarState` (`>= 900` / `< 900`) in `<script setup>`, and added unit + Playwright embedded/mobile E2E tests. |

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
  - `build/configs/css.js` wires `sass` + `sass-loader` (`modern-compiler`) + `postcss-loader` (`autoprefixer`) for `.css` and `.s[ac]ss` (`less` / `less-loader` removed in Plan 09).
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
- **Remaining legacy deps scheduled for removal in upcoming plans:** `vue-virtual-scroller` (Plan 15).

### Plan 03 → Plan 04+
- **New public helpers & interfaces:**
  - `src/helpers/utils.js` (`'kiwi public'`): `debounce` (with `.cancel()` / `.flush()`), `throttle` (leading+trailing, returns last result, `.cancel()` / `.flush()`), `escapeHtml`, `escapeRegExp`, `getByPath`, `setByPath` (prototype-pollution guarded), `trimChars`, `cloneDeep` (`toRaw` + `WeakMap`, Safari 14.1+-safe with zero `structuredClone`/`Object.hasOwn`/`Array.prototype.at`).
  - `src/libs/FaviconBadge.js` (`'kiwi public'`): `FaviconBadge` + `createFaviconBadge(opts)` with `setCount(count)` / `reset()` and safe jsdom/headless no-op.
  - `src/libs/ConfigLoader.js`: uses native `fetch()`, rejects on `!res.ok`, preserves JSON5 line/position error formatting.
- **Babel, Browserslist & Webpack budgets:**
  - `.browserslistrc` pinned to `chrome >= 88`, `edge >= 88`, `firefox >= 85`, `safari >= 14.1`, `ios_saf >= 14.5`, `not dead`, `not ie 11`.
  - `babel.config.js` dropped Core-JS 3 / `@babel/plugin-transform-runtime`; top-level `modules: false` keeps `node_modules` (incl. `irc-framework/src/`) as ESM for Webpack 5 tree-shaking, while `overrides` (`test: /[\\/]src[\\/]/`, `exclude: /[\\/]node_modules[\\/]/`) keeps `src/` as CommonJS for `exports-loader` / `kiwi.replaceModule()`.
  - `build/configs/base.js` performance budgets tightened to `maxEntrypointSize: 1.45 * utils.MiB`, `maxAssetSize: 850 * utils.KiB`.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz9 / `234.90 KiB` br (`-107.04 KiB` raw / `-53.99 KiB` gz9 vs baseline; note `irc-framework@4.14.0` still transitively pulls `lodash@4.17.21` + `core-js@3.45.0`, tracked in `revisit-decisions.md`).
  - `app.*.js`: `508.49 KiB` raw / `113.51 KiB` gz9 / `99.08 KiB` br (`-9.58 KiB` raw / `-9.10 KiB` gz9 vs baseline).
  - Total JS (excl. `.map`): `1,299.63 KiB` raw / `368.11 KiB` gz9 (`-127.06 KiB` raw / `-66.63 KiB` gz9 vs baseline).
  - `yarn test:unit`: 13 files / 165 tests passed; `yarn test:e2e`: 3/3 passed against `dist/`.

### Plan 04 → Plan 05+
- **New public interfaces & build tooling:**
  - `build/icons/generate-icons.js` (`generateIconsRegistry`, `DEFAULT_EXTRA_ICONS`) + `build/plugins/webpack/import-icons.js` (`ImportIconsPlugin` in `build/configs/base.js`) + Vite plugin in `vitest.config.js`: auto-discovers `<KiwiIcon>` / `<kiwi-icon>`, ternaries/template literals, `kiwiIcon('...')`, `renderIconSvg('...')`, and `// svg-icons:` hints across `src/**/*.{vue,js}`, emitting gitignored `src/res/generated/icons.js` with per-icon deep imports (`@fortawesome/free-{solid,regular}-svg-icons@7.3.1`, zero `@fortawesome/fontawesome-svg-core` / `@fortawesome/vue-fontawesome`).
  - `src/helpers/Icons.js` (`'kiwi public'`, exposed as `kiwi.icons`): `shallowReactive` runtime registry layered over generated `ICONS` (`registerIcon`, `registerIcons`, `unregisterIcon`, `hasIcon`, `getIcon`, `listIcons`, `kiwiIcon`, `renderIconSvg`); identical duplicates are silent no-ops, conflicting duplicates warn and keep first unless `{ overwrite: true }`.
  - `src/components/utils/KiwiIcon.vue` (`'kiwi public'`, globally registered in `src/main.js` & `tests/setup.js`, exposed as `kiwi.components.KiwiIcon`): props `name`, `spin`, `fixedWidth`, `label`; unscoped `.kiwi-icon` / `.kiwi-icon--fw` / `.kiwi-icon--spin` SCSS.
  - `build/plugins/eslint-rules/class-name-prefix.js`: legacy `fa` / `fa-` exemption removed; `eslint.config.mjs` ignores `src/res/generated/**`.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `dist/static/fonts/`: **0** `fontawesome-webfont.*` files (eliminated `928.57 KiB` raw / `495.64 KiB` gz-9 FA4 webfonts + SVG).
  - `chunk-icons.*.js`: `32.8 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (**46** discovered+allowlist icons).
  - `app.*.css`: `82.98 KiB` raw / `14.28 KiB` gz-9 / `13.36 KiB` br (`-28.52 KiB` raw / `-7.20 KiB` gz-9 vs baseline after dropping FA4 Less/CSS).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.89 KiB` br (`-107.04 KiB` raw / `-53.99 KiB` gz-9 vs baseline).
  - `app.*.js`: `512.62 KiB` raw / `115.17 KiB` gz-9 / `100.37 KiB` br (`-5.45 KiB` raw / `-7.44 KiB` gz-9 vs baseline).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 14 files / 179 tests passed; `yarn build`: 0 warnings; `yarn test:e2e`: 3/3 passed.

### Plan 05 → Plan 06+
- **New public helpers, state indexes & composables:**
  - `src/libs/bufferTools.js` (`'kiwi public'`): exports `compareMessages(a, b)`, `insertSortedMessage(list, msg)` (O(1) tail push + binary search splice), `mergeSortedMessages(list, incoming)` (O(k) tail append or O(N+k) two-pointer in-place merge), and zero-copy/zero-sort `orderedMessages()` fast path via linear `isSortedMessages` check.
  - `src/libs/state/BufferState.js`: `getMessages()` returns `this.messagesObj.messages` in O(1); `rename()` updates `network.bufferByLowerName` and `this.messagesObj.buffer` before `setActiveBuffer`; `createMessageBatch` uses sorted insert + batch-deduplicated merge; `join()` clears `partingBuffers`.
  - `src/libs/state/NetworkState.js` & `src/libs/state.js` & `src/libs/IrcClient.js`:
    - O(1) `networkById` Map in `state.js` and non-enumerable `markRaw(new Map())` `bufferByLowerName` on `NetworkState` kept in sync across `addNetwork`, `removeNetwork`, `addBuffer`, `removeBuffer`, `rename`, `importState`, and `resetState` (with fallback for plain mock objects).
    - Fixed latent `state.removeBuffer()` query user cleanup bug (`network.d` → `network.id`).
    - `network.partingBuffers` (`markRaw(new Map())`) + `markBufferParting` / `clearBufferParting` / `isBufferParting` / `clearAllPartingBuffers`: suppresses in-flight `message`/`join`/`part`/`kick`/`mode`/`topic`/`userlist` events for parting channels until own `PART` confirmation or 10s safety timeout (cleared immediately on `addBuffer`, `BufferState.join()`, own `join`/`kick`, `socket close`, `removeNetwork`, `resetState`).
  - `src/libs/state/UserState.js`: typing timers moved to non-enumerable `markRaw(new Map())` `typingTimers` (zero `timeout` on `typingState[target]`); reactive `botTag` + `isBot` getter (`hasWhoFlags`/`hasWhois`/`botTag` ready for Plan 07); enumerable reactive `nick` getter/setter keeping `nickUpper`/`nickLower` in sync automatically.
  - `src/composables/` (all `'kiwi public'`): `useState`, `useListener` (DOM `EventTarget` + `EventEmitter` + `state` `$on`/`$once`/`$off`, `onScopeDispose` guarded by `getCurrentScope()`), `useTimer`, `useTheme`, `useI18n`, plus `index.js` barrel. (`listenerMixin`/`timerMixin` remain registered for external plugins.)
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `516.19 KiB` raw / `116.11 KiB` gz-9 / `101.24 KiB` br (`-1.88 KiB` raw / `-6.50 KiB` gz-9 vs baseline; `+3.57 KiB` raw / `+0.94 KiB` gz-9 vs Plan 04).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.89 KiB` br (unchanged vs Plan 04).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged vs Plan 04).
  - `app.*.css`: `82.98 KiB` raw / `14.28 KiB` gz-9 / `13.36 KiB` br (unchanged vs Plan 04).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 15 files / 201 tests passed (`StateReactivity.spec.js`: 25 tests in `86 ms`; `PerformanceBenchmarks.spec.js`: `55.26 s`, still dominated by unvirtualized jsdom `MessageList` DOM mounting until Plan 16 `virtua`); `yarn build`: 0 warnings; `yarn test:e2e`: 3/3 passed (`1.7 s`).

### Plan 06 → Plan 07+
- **New public interfaces & persistence architecture:**
  - `src/res/configTemplates.js`: added `storage: { keyPrefix: 'kiwi-state', saveGlobalSettings: true, saveNetworks: true, saveNetworkSettings: true, saveBufferSettings: true, saveLatestMessages: false }`; `src/main.js` resolves `storage` options while preserving legacy `startupOptions.state_key` (`''`/`null` disables all scopes unless explicitly overridden in `config.storage.*`) and `remember_buffers`.
  - Explicit state mutation events: `state.setting()` → `setting.changed`, `network.setting()` → `network.setting.changed` (`null` deletes key), `buffer.setting()` → `buffer.setting.changed` (`null` deletes key), `buffer.rename()` → `buffer.rename`, `IrcClient` `server options` → sets `network.isupportNetwork` (reset on `connecting`) and emits `network.isupport.network`.
  - `NetworkState.getStorageKey()`: returns trimmed lowercase `005 NETWORK` (reading `frameworkClient` directly to avoid lazy `IrcClient` instantiation), falling back to `connection.server || name`.
  - `src/libs/storage/Local.js`: async `get`, `set`, `remove`, `listKeys(prefix)` with `try/catch` guards against `QuotaExceededError` / `SecurityError`.
  - `src/libs/StatePersistence.js` (`'kiwi public'`): purely event-driven debounced writers across `<prefix>:global`, `<prefix>:networks`, `<prefix>:netsettings:<netKey>`, and `<prefix>:bufsettings:<netKey>` (zero `deep: true` / `JSON.stringify` Vue watchers); serialized per-`netKey` merge queues; non-clobbering case-insensitive hydration (`hydrateNetworkSettings`, `hydrateBufferSettings`, `onIsupportNetwork`) tracked via `toRaw()` `WeakMap`s; one-way legacy `kiwi-state` migration; full and scoped `forgetState(scopes?)`.
  - `src/libs/IgnoreManager.js` (`'kiwi public'`, attached non-enumerably as `markRaw` `state.ignores`): persistent smart ignores (`<prefix>:ignores:<netKey>` and `<prefix>:ignores:global`) supporting `$a:account` and `nick!ident@host` wildcards, `addSmartIgnore`, `isIgnored`, `removeIgnore`, `removeMatchingIgnores`, `listIgnores`, `loadIgnores`, `loadNetworkIgnores`, `clearIgnores`, and `shouldNotifySuppressedPm` cooldown rate-limiter. Wired into `IrcClient.js` (suppressing new PM buffers from ignored senders with a single rate-limited `*` status note), `state.js` (`addMessage`, `addUser`, `addUserToBuffer`, `changeUserNick`), and `InputHandler.js` (`/ignore` listing/adding/`--global` and `/unignore`).
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `550.82 KiB` raw / `124.18 KiB` gz-9 / `108.33 KiB` br (`+32.75 KiB` raw / `+1.57 KiB` gz-9 vs baseline; `+34.63 KiB` raw / `+8.07 KiB` gz-9 vs Plan 05; well under `850 KiB` asset budget).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.89 KiB` br (unchanged vs Plan 05).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged vs Plan 05).
  - `app.*.css`: `82.98 KiB` raw / `14.28 KiB` gz-9 / `13.36 KiB` br (unchanged vs Plan 05).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 17 files / 224 tests passed (`54.93 s`); `yarn build`: 0 warnings (`15.78 s`); `yarn test:e2e`: 3/3 passed (`1.4 s`).

### Plan 07 → Plan 08+
- **New public interfaces & IRCv3 middleware architecture (`src/libs/ircv3/`, all `'kiwi public'`):**
  - `src/libs/ircv3/index.js`: `registerIrcV3Middlewares(ircClient, state, network)` (registered in `IrcClient.create()` with `rawEvents` running after `clientMiddleware`'s `rawEventsHandler` and `parsedEvents` running before `clientMiddleware`'s `parsedEventsHandler`), `validateNetworkIconUrl(rawUrl)`, `hasBotTag(tags)`, and re-exports of all `src/libs/ircv3/*` modules.
  - `src/libs/ircv3/utf8Split.js`: `utf8ByteLength(str)` + `splitUtf8Lines(text, maxBytes = 350)` (codepoint-safe via `Array.from(line)` + `TextEncoder`, preferring space boundaries and never cutting inside multi-byte UTF-8 sequences or UTF-16 surrogate pairs).
  - `src/libs/ircv3/sendTaggedAction.js`: `sendTaggedAction(ircClient, target, message, tags = {})` sending CTCP `\x01ACTION ...\x01` via `new Irc.Message('PRIVMSG', ...)` with `.tags` preserved across UTF-8 byte-split chunks.
  - `src/libs/ircv3/standardRepliesMiddleware.js`: requests `standard-replies` cap, intercepts `FAIL`/`WARN`/`NOTE` (including inside batches) and emits `'standard reply'` (`{ type, command, code, context, description, tags, time, batch }`) without falling through to `'unknown command'`; wired into `IrcClient.js` and `ChathistoryMiddleware.js` (`FAIL CHATHISTORY`).
  - `src/libs/ircv3/labeledResponseMiddleware.js`: requests `labeled-response` cap and attaches `client.labeled` (`isSupported`, `nextLabel`, `send(ircMsg, { timeoutMs })`, `hasPending`, `getPendingCount`), correlating `ACK`, single tagged replies, `standard reply`, and `BATCH +id`/`-id` (`labeled-response` or other batch types tagged with `@label` on `BATCH +`).
  - `src/libs/ircv3/echoMessageMiddleware.js`: attaches `client.echoMessage` (`isEnabled`, `trackPending`, `reconcile`, `failByLabel`, `getPendingCount`, `clearAll`). Reconciles pending optimistic `Message` instances in-place (updating `msgid`, `id`, `buffer.messagesObj.messageIds`, `server_time`/`time`, `tags`, `pending = false`, re-rendering if server modified text), handles self-PM disambiguation under `echo-message` + `labeled-response` in both arrival orders without duplicating or dropping messages, supports unlabeled fallback matching, and sets `pending = false, failed = true` on `FAIL` / numeric error.
  - `src/libs/ircv3/postConnectSaslMiddleware.js`: attaches `client.sasl` (`isSupported`, `isEnabled`, `authenticate(account, password, mechanism)`), supporting post-registration SASL 3.2 `AUTHENTICATE` (with on-demand `CAP REQ sasl` if advertised in `cap.available`), 400-byte base64 framing, numerics `900`–`907` (including emitting `'sasl failed'` for `906`/`907`), and `/sasl <account> <password>` in `InputHandler.js`.
  - `src/libs/Message.js`, `src/libs/state/NetworkState.js`, `src/libs/state.js`:
    - `Message` remains `markRaw(this)` with `msgid`, `label`, `pending` (`shallowRef` getter/setter), `failed` (`shallowRef` getter/setter), `fromBot` (`hasBotTag(tags)` or `user.isBot`), `replyTo` (`+reply` / `+draft/reply`), `channelContext` (`+draft/channel-context`), `reactions` (`reactive(Object.create(null))`), and `redacted` (`shallowRef` getter/setter), ready for Plan 08 interactive features.
    - `NetworkState` adds reactive `iconUrl` (HTTPS-validated `draft/ICON` / `DRAFT/ICON` from `005`) and `utf8Only` (`005 UTF8ONLY`, forcing `'utf8'` encoding).
    - `state.addMessage(buffer, message)` accepts existing `Message` instances and returns `bufferMessage`.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `578.17 KiB` raw / `131.60 KiB` gz-9 / `114.71 KiB` br (`+60.10 KiB` raw / `+8.99 KiB` gz-9 vs baseline; `+27.35 KiB` raw / `+7.42 KiB` gz-9 vs Plan 06; well under `850 KiB` asset budget).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.89 KiB` br (unchanged).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged).
  - `app.*.css`: `82.98 KiB` raw / `14.28 KiB` gz-9 / `13.36 KiB` br (unchanged).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 18 files / 241 tests passed; `yarn build`: 0 warnings; `yarn test:e2e`: 3/3 passed.

### Plan 08 → Plan 09+
- **New public interfaces & IRCv3 interactive middlewares (`src/libs/ircv3/` & `src/helpers/IrcColours.js`, all `'kiwi public'`):**
  - `src/libs/ircv3/readMarkerMiddleware.js`: requests `draft/read-marker`, attaches `client.readMarker` (`isSupported`, `get(target)`, `set(target, dateOrIso)` — never sends `*`), exports `formatReadMarkerTimestamp` & `parseMarkRead`, and emits `'markread'` (`{ target, timestamp, time, tags }`). Wired into `BufferState.markAsRead(false)` (`syncReadMarker()` using the newest message's server `time` tag, deduplicated via `buffer.remote_last_read`) and `IrcClient.js` (monotonic `buffer.last_read` update via `timeToLocal` + unread/highlight recalculation).
  - `src/libs/ircv3/redactionMiddleware.js`: requests `draft/message-redaction`, attaches `client.redaction` (`isSupported`, `redact(target, msgid, reason?)` sending 2-param `REDACT` when `reason` is omitted), exports `parseRedact`, and emits `'redact'` (`{ nick, ident, hostname, target, msgid, reason, time, tags, batch }`, including inside `chathistory` batches). Wired into `BufferState.redactMessage(msgid, reason)` / `BufferState.getMessageById(msgid)` (O(1) `messageIds` lookup + batch queue fallback) and `IrcClient.js` (ignoring unknown or cross-channel `msgid`s, mutating target `Message` in-place with `redacted = { by, reason, time }` and clearing `message`, `html`, `blocks`, `mentioned_urls`, and `embed.payload`, plus undoing reactions when a reaction `TAGMSG`'s `msgid` is redacted).
  - `src/libs/ircv3/reactionsMiddleware.js`: attaches `client.reactions` (`isSupported`, `react(target, msgid, reaction)`, `unreact(target, msgid, reaction)` via `TAGMSG` with `+reply`), exports `parseReaction` (enforcing `+reply` presence and rejecting messages carrying both `+draft/react` and `+draft/unreact`), and emits `'reaction'`. Wired into `Message.applyReaction(nick, reaction, isSelf)` / `Message.removeReaction(nick, reaction, isSelf)`, `BufferState.reactToMessage` / `unreactToMessage` / `replyToMessage`, and `IrcClient.js`.
  - `src/libs/ircv3/netsplitMiddleware.js`: tracks `QUIT`s inside `netsplit` batches and `JOIN`s inside `netjoin` batches (case-insensitive batch type matching per spec errata), suppresses individual per-user quit/join traffic lines while updating user presence normally, and emits a single collapsed `type: 'traffic', type_extra: 'netsplit' | 'netjoin'` message per affected channel with `servers: [srv1, srv2]`, `nicks: [...]`, and `netsplit: { type, servers, nicks }` (ready for Plan 16 `MessageNetsplit.vue`).
  - `+draft/channel-context`: strictly validated in `Message.js` and `IrcClient.js` — accepted only from `+draft/channel-context` on private `PRIVMSG`/`NOTICE` when the value is a valid channel name; ignored on channel targets, invalid channel names, and unprefixed `+channel-context`.
  - `src/helpers/IrcColours.js`: exports `IRC_COLOUR_NAMES` (0–15 canonical class suffixes), `IRC_COLOUR_DEFAULT_HEX`, `IRC_COLOURS` (0–99 table with exact modern IRC spec hex values for 16–98 and 99 = default), `IRC_COLOUR_LIST`, `IRC_STANDARD_COLOURS`, `IRC_EXTENDED_COLOURS`, `normalizeIrcColourCode`, `getIrcColourClass`, `getIrcColourHex`, `getIrcColourStyle`, and `findNearestIrcColourCode` (ready for Plan 09 SCSS, Plan 12 Lexical `IrcTextNode`/`htmlToIrcAst`, and Plan 14 `TextStyle.vue`).
  - `src/libs/MessageFormatter.js`, `src/libs/renderers/Html.js`, `src/helpers/Misc.js`: upgraded to parse, render, and strip `\x1E` (`strikethrough` → `kiwi-irc-strikethrough` + combined `text-decoration`), `\x11` (`monospace` → `kiwi-irc-monospace` + `font-family:monospace;`), `\x16` (`reverse` → `kiwi-irc-reverse`), `\x03` 0–99 fg/bg colours (preserving 0–15 named classes, 16–98 numeric classes + inline hex fallback, 99 default reset, bare `\x03` reset, and trailing non-digit comma safety), and `\x04` 6-digit hex colours.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `599.74 KiB` raw / `136.99 KiB` gz-9 / `119.46 KiB` br (`+81.67 KiB` raw / `+14.38 KiB` gz-9 vs baseline; `+21.57 KiB` raw / `+5.39 KiB` gz-9 vs Plan 07; well under `850 KiB` asset budget).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.89 KiB` br (unchanged).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged).
  - `app.*.css`: `82.98 KiB` raw / `14.28 KiB` gz-9 / `13.36 KiB` br (unchanged).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 19 files / 284 tests passed; `yarn build`: 0 warnings; `yarn test:e2e`: 3/3 passed (`1.7 s`).

### Plan 09 → Plan 10+
- **SCSS architecture & token contract (`src/styles/`):**
  - `src/styles/tokens/_schema.scss`: exports `$kiwi-token-defaults` (full Default theme fallback map: `color-scheme`, 4-layer surfaces `bg-canvas`/`bg-surface`/`bg-surface-alt`/`bg-elevated` + component surfaces, text hierarchy + `text-on-accent`, borders, semantic/brand statuses, `nickcolour-saturation`/`lightness`, typography + `font-size-base`/`nick-col-width`, `space-1..8`, `radius-sm/md/lg/pill`, `shadow-sm/md/lg`, `z-base: 1`..`z-crt: 60`, motion `ease-out`/`duration-*`, `irc-0..15`), `$kiwi-required-theme-keys`, `resolve-theme($overrides, $strict: false)` (errors on unknown keys, and on missing required keys when `$strict: true`), and `emit-theme-vars($theme-map, $selector: '.kiwi-wrap', $strict: false)` — ready for Plan 10's `src/styles/themes/_builder.scss`.
  - `src/styles/tokens/_breakpoints.scss`: exports Safari 14.1+-safe container-width mixins `wrap-below('xs'|'sm'|'md')` and `wrap-above('xs'|'sm'|'md'|'lg')` with strictly disjoint `.kiwi-wrap--size-*` buckets (`xs < 380px`, `sm 380–559px`, `md 560–899px`, `lg >= 900px`), `@at-root` compound-selector unification, and zero viewport `@media` leakage into embeds.
  - `src/styles/tokens/_mixins.scss`: `custom-scrollbar`, `focus-ring` (separate `:focus` and `:focus-visible` rules for Safari 14.1–15.3), `text-truncate`, `surface-card`, `flex-center`, `flex-between`, `reduced-motion($preserve-transitionend: false)` (`0.01ms` when `transitionend` is required).
  - `src/styles/base/_reset.scss`: `.kiwi-wrap` base typography/surface/color-scheme + `:where(.kiwi-wrap)` scoped element resets and `<select>`/`<option>` dark-mode contrast rules (zero global `html`/`body`/`#app` in bundle; standalone full-height rules live in `index.html`).
  - `src/styles/base/_utilities.scss` & `src/styles/base/_irc-colours.scss`: float-free `.u-*` primitives (Flexbox `order: -1` checkbox/radio normalization for `.u-checkbox-wrapper` & `.u-form label.u-checkbox-wrapper`) + 0–15 `--kiwi-irc-*` vars, 16–98 extended IRC colours matching `src/helpers/IrcColours.js`, and `.kiwi-irc-{monospace,reverse,strikethrough}`.
  - `src/styles/main.scss`: imported by `App.vue` (replacing deleted `src/res/globalStyle.css`); emits bundled Default theme fallback tokens on `.kiwi-wrap` + temporary `--brand-*`/`--comp-*` bridge aliases (to remove in Plan 22).
- **SFC & toolchain migration:**
  - `less` and `less-loader` removed from `package.json`, `yarn.lock`, `build/configs/css.js`, and `lint:stylelint`; legacy `@fa-font-path` removed from `.stylelintrc.js`.
  - All 58 SFC `<style>` blocks converted to unscoped `<style lang="scss">` (zero `scoped`, zero `:deep()`, zero `position: fixed`, zero `transition: all`, zero `-ms-*`). Fixed `UserAvatar.vue` `@font-face` comma and `UserAvatarCommon.vue` inline `position: absolute`.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.css`: `97.67 KiB` raw / `17.03 KiB` gz-9 / `15.83 KiB` br (`-13.83 KiB` raw / `-4.45 KiB` gz-9 vs baseline; `+14.69 KiB` raw / `+2.75 KiB` gz-9 vs Plan 08 due to bundled Default tokens + `--brand-*` bridge + 16–98 IRC colours).
  - `app.*.js`: `599.65 KiB` raw / `136.94 KiB` gz-9 / `119.43 KiB` br (essentially unchanged vs Plan 08).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.90 KiB` br (unchanged).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 19 files / 284 tests passed; `yarn build`: exit 0 (temporary `app` entrypoint warning `1.49 MiB > 1.45 MiB` tracked in `revisit-decisions.md`); `yarn test:e2e`: 3/3 passed (`1.5 s`).

### Plan 10 → Plan 11+
- **SCSS Theme Builder & Build Pipeline:**
  - `src/styles/themes/_builder.scss`: exports `@mixin build-theme($overrides: (), $strict: true)` calling `schema.resolve-theme($overrides, $strict)` and emitting `.kiwi-wrap` custom properties grouped into 9 readable comment sections (plus an `Additional Tokens` fallback and optional `@content`).
  - `scripts/build-themes.js` (`yarn build:themes`) & `build/plugins/webpack/theme-compiler-plugin.js` (registered in `build/configs/base.js` before `CopyPlugin`): compiles all non-partial `src/styles/themes/*.scss` using Dart Sass (`style: 'expanded'`) + `autoprefixer`, formats to unminified 4-space single-quoted CSS with a 3-line customization header comment (Stylelint 18 clean), and writes `static/themes/<slug>/theme.css` only when bytes differ (zero git churn on rebuilds). `CopyPlugin` (`info: { minimized: true }`) preserves unminified `dist/static/themes/*/theme.css` byte-for-byte.
  - `package.json`: added `build:themes` and included `static/themes/**/*.css` in `lint:stylelint`; `eslint.config.mjs`: added `scripts/**/*.js` to the CommonJS Node override block.
- **12 Built-In Themes & `ThemeManager`:**
  - Authored `src/styles/themes/{default,dark,coffee,grayfox,nightswatch,osprey,radioactive,sky,elite,midnight,nordic,high-contrast}.scss` and committed unminified `static/themes/<slug>/theme.css`; deleted `static/themes/common/base.css`. All 12 themes pass WCAG AA (`>= 4.5:1` text/link/accent/semantic, `>= 3:1` borders; `high-contrast` passes AAA `>= 7:1`); all 6 dark/HC themes set `color-scheme: dark` with 4 distinct surface hex layers; `nightswatch` uses `#000`/`#050506`/`#0c0c0e`/`#141417`, `#2a2a2f`/`#383840` highlights, and muted nick colours (`28` / `58`); `radioactive` preserves CRT aesthetic with scoped `.kiwi-wrap .kiwi-workspace::after` scanlines disabled under `prefers-reduced-motion: reduce`.
  - Synced `_schema.scss` Default fallback tokens (`accent`/`text-link`/`border-focus: #23785b`, `accent-hover`/`text-link-hover: #1b6149`, `text-muted: #5c6470`, `border-strong: #858d99`, `success`/`unread-marker: #1a7f37`) for exact parity with `default.scss` and WCAG AA.
  - `src/libs/ThemeManager.js` (`'kiwi public'`): updated `ThemeManager.themeUrl(theme, assetBaseUrl)` & `ThemeManager.resolveUrl(rawUrl, assetBaseUrl)` (prepends `layout.assetBaseUrl` for relative URLs while leaving `http(s)://`, `//`, `/`, `data:`, `blob:` untouched — ready for Plan 11 embedded mode!), null-safe zero-FOUC `<link>` swap with case-insensitive non-looping custom `/theme.css` retry, strictly monotonic `cb=` in `reload()`, `isConnected`-aware null-safe `themeVar()`, and `ThemeManager.resetInstance()`. Registered all 12 themes in `static/config.json` and `src/res/configTemplates.js`.
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `601.50 KiB` raw / `137.52 KiB` gz-9 / `119.94 KiB` br (`+1.85 KiB` raw / `+0.58 KiB` gz-9 vs Plan 09 for 12 theme entries + modernized `ThemeManager`).
  - `app.*.css`: `97.67 KiB` raw / `17.02 KiB` gz-9 / `15.83 KiB` br (unchanged vs Plan 09).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.90 KiB` br (unchanged).
  - `chunk-icons.*.js`: `32.80 KiB` raw / `9.31 KiB` gz-9 / `8.88 KiB` br (unchanged).
  - `yarn build:themes`: `Built 12 themes (0 written, 12 unchanged)`; `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 20 files / 302 tests passed (`ThemeManager.spec.js`: 18/18); `yarn build`: exit 0 (`dist/static/themes/*/theme.css` unminified & byte-identical to `static/themes/`); `yarn test:e2e`: 3/3 passed (`1.5 s`).

### Plan 11 → Plan 12+
- **New public interfaces, layout config & embed lifecycle:**
  - `src/res/configTemplates.js`: added `fontSize: 14` and `layout: { mode, mountTarget, autoMount, assetBaseUrl, showStateBrowser, showHeader, showSidebar, allowChannelSwitch, fixedChannel, defaultMessageLayout }`; `src/libs/state.js` clones `configTemplates.default` in `createNewState()` to prevent cross-instance mutation.
  - `src/composables/useLayout.js` (`'kiwi public'`, re-exported from `src/composables/index.js`): exports `BREAKPOINTS` (`xs: 380, sm: 560, md: 900`), `resolveContainerSize(width)` (`<= 0` → `'lg'` for unmeasured/jsdom), `getLayoutConfig`, `isEmbeddedMode`, `getFixedChannel`, `isFixedChannelLocked`, `isStateBrowserVisible`, `isSidebarAllowed`, `getHeaderMode`, `applyLayoutDefaults`, and `useLayout(stateOverride?)`.
  - `src/embed.js` (`'kiwi public'`) & `src/main.js` & `src/libs/GlobalApi.js` & `src/libs/WindowTitle.js`: added `createKiwiApp(config, options)`, `kiwi.mount(elOrSelector)` / `kiwi.unmount()` (isolated Vue 3 app instance per mount, clean teardown/remount, `WindowTitle.destroy()`), `layout.*` URL query overrides, dynamic `layout.assetBaseUrl` resolution for both `i18next` and `ThemeManager`, and wired `api.vueI18n.i18nLoadedAt` to `useI18n()`'s shared ref (resolving `[Plan 05]`). Documented Vue 3 & script-tag host embedding in `docs/embedding.md`.
  - Fixed-channel locking (`fixedChannel` + `allowChannelSwitch: false`): enforced in `state.setActiveBuffer`, `InputHandler.js` (`/join`, `/part`, `/query`, `/close`), `IrcClient.js` (auto-join on `registered` + routing server notices/errors/`standard reply`/`irc error`/`unknown command`/`socket close` inline to `fixedChannel`), `MessageList.vue`, `UserBox.vue`, and `ContainerHeader.vue`.
- **Container-aware `<script setup>` shell redesign:**
  - `SidebarState.js`: replaced `769` with `BREAKPOINTS.md` (`900` → docked `isOpen` at `>= 900`, overlay `isDrawn` at `< 900`), default-closed in embedded mode, and guarded against `layout.showSidebar === false`.
  - `App.vue`, `Container.vue`, `ContainerHeader.vue`, `Sidebar.vue` (all `<script setup>` + `<script> 'kiwi public'; </script>`, preserving `SidebarState as State` export and plugin UI slots): `ResizeObserver` on `.kiwi-wrap` emitting `.kiwi-wrap--size-{xs,sm,md,lg}` + reactive `--kiwi-font-size-base` from `fontSize`; embedded host isolation (skips `FaviconBadge`, `WindowTitle`, `beforeunload`/`unload`, scopes `keydown` to `.kiwi-wrap`); 3-pane Flexbox layout with `.kiwi-wrap-startup`, dedicated `.kiwi-workspace-status` bar (freeing `.kiwi-workspace::after` for `radioactive`), confined `position: absolute` backdrops/drawers (`transform` animations), and `ContainerHeader` `'full'`/`'minimal'`/`false` modes with accessible mobile overflow menu (`ellipsis-vertical`) + non-shifting full-name / `12rem` topic popovers.
- **Handoff notes for upcoming plans:**
  - **Plan 16 (`MessageList` unified layouts):** `applyKiwiConfig()` intentionally leaves `'stream'`/`'bubbles'` on `layout.defaultMessageLayout` without overwriting `buffers.messageLayout` yet because legacy `MessageList.vue` only renders `'modern'`/`'compact'`/`'inline'`. In Plan 16, fall back to `layout.defaultMessageLayout` (e.g. `'stream'` in embedded mode) when `buffers.messageLayout` wasn't explicitly set by the user.
  - **Playwright E2E loopback note:** Chromium blocks WebSocket connections from synthetic `page.route().fulfill()` pages (`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`); serve synthetic host pages from a real loopback `http.createServer` on `127.0.0.1` (see `createEmbedHostServer` in `tests/e2e/embedded-and-shell.spec.js`).
- **Bundle & verification deltas vs Plan 01 baseline:**
  - `app.*.js`: `625.09 KiB` raw / `144.50 KiB` gz-9 / `125.40 KiB` br (`+23.59 KiB` raw / `+6.98 KiB` gz-9 vs Plan 10; well under `850 KiB` asset budget).
  - `app.*.css`: `106.08 KiB` raw / `17.78 KiB` gz-9 / `16.34 KiB` br (`-5.42 KiB` raw / `-3.70 KiB` gz-9 vs baseline; `+8.41 KiB` raw / `+0.76 KiB` gz-9 vs Plan 10 for container-size shell/header/drawer/overflow styles).
  - `chunk-vendors.*.js`: `791.14 KiB` raw / `254.61 KiB` gz-9 / `234.90 KiB` br (unchanged).
  - `chunk-icons.*.js`: `33.35 KiB` raw / `9.44 KiB` gz-9 / `9.01 KiB` br (**47** auto-discovered icons, `+ellipsis-vertical`).
  - `yarn lint`: 0 errors / 0 warnings; `yarn test:unit`: 21 files / 314 tests passed (`55.56 s`); `yarn build`: exit 0; `yarn test:e2e`: 6/6 passed (`3.0 s`).
