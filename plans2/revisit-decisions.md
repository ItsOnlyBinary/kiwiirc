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
- **Decision / Issue:** Removing `@vue/cli-service` and `stylelint-webpack-plugin` unlocked Stylelint 18 (`stylelint@18.1.0`, `stylelint-config-standard@41.1.0`, `stylelint-config-standard-scss@18.0.0`, `stylelint-config-recommended-scss@18.0.0`, `stylelint-config-recommended-vue@2.0.0`, `stylelint-config-recess-order@7.10.1`, `@stylistic/stylelint-plugin@6.0.1`). Plan 03 removed `@babel/runtime-corejs3` and `@babel/plugin-transform-runtime`, leaving only `@babel/core@7` + `@babel/preset-env@7` + `babel-loader@10`.
- **Revisit Action:** Evaluate upgrading Babel 7 → Babel 8 post-roadmap hygiene once remaining plans are complete.
- **Status:** Open (Stylelint 18 resolved in Plan 02 follow-up; Core-JS 3 removed in Plan 03; Babel 8 deferred)

### [Plan 02] `i18next-http-backend` Pinned to `4.1.0` (Yarn Quarantine on `4.1.1`)
- **Area / Files:** `package.json`, `yarn.lock`
- **Decision / Issue:** `i18next-http-backend@4.1.1` was published on 2026-11-22 and tripped Yarn 4's minimum release-age quarantine, so `^4.1.0` (`4.1.0`) was installed.
- **Revisit Action:** Refresh `i18next-http-backend` on the next dependency sweep once `4.1.1` ages past quarantine.
- **Status:** Open

### [Plan 03] Transitive `lodash@4.17.21` & `core-js@3.45.0` from `irc-framework@4.14.0`
- **Area / Files:** `package.json`, `dist/static/js/chunk-vendors.*.js`, `plans2/irc-framework-improvements.md`
- **Decision / Issue:** Removing KiwiIRC's direct `lodash`, `xhr`, `tinycon`, `@babel/runtime-corejs3`, and `@babel/plugin-transform-runtime` dependencies eliminated our duplicate `lodash@4.18.1` and Core-JS runtime helpers, cutting `chunk-vendors` to `791.14 KiB` raw / `254.61 KiB` gz9 (`-107.04 KiB` raw / `-53.99 KiB` gz9 vs Plan 01 baseline). However, `irc-framework@4.14.0` still depends on `lodash@^4.17.21` and `core-js@^3.38.1` (plus `buffer` / `stream-browserify`), which remain in `chunk-vendors`.
- **Revisit Action:** Track dropping `lodash` and `core-js` alongside Node `Buffer`/`stream` polyfills in upstream `irc-framework` (see `plans2/irc-framework-improvements.md`) to unlock another ~100+ KiB vendor reduction.
- **Status:** Open

### [Plan 04] `Logger.warn` Missing on `src/libs/Logger.js`
- **Area / Files:** `src/libs/Logger.js`, `src/helpers/Icons.js`
- **Decision / Issue:** `src/libs/Logger.js` currently exposes only `debug`, `info`, `error`, `assert`, `setLevel`, and `namespace` (no `warn` method). `src/helpers/Icons.js` invokes `Logger.warn(...)` if present and falls back to `Logger.error(...)` on conflicting plugin icon registrations so warnings still surface without violating `no-console`.
- **Revisit Action:** Consider adding a first-class `Logger.warn()` level/method to `src/libs/Logger.js` when modernizing core libs so non-fatal warnings (e.g. plugin icon collisions) log via `console.warn` instead of `console.error`.
- **Status:** Open

### [Plan 05] Duplicate `i18nLoadedAt` Reactive Ref in `src/main.js` and `src/composables/useI18n.js`
- **Area / Files:** `src/main.js`, `src/embed.js`, `src/composables/useI18n.js`
- **Decision / Issue:** `src/main.js` previously maintained its own `i18nLoadedAt` ref for `api.vueI18n` alongside `src/composables/useI18n.js`.
- **Revisit Action:** Wired `api.vueI18n.i18nLoadedAt` in `src/embed.js` / `src/main.js` to read from `useI18n()`'s shared ref so only one set of `i18next` listeners is registered.
- **Status:** Resolved (Plan 11)

### [Plan 06] `UserBox.vue` Ignore Checkbox Still Toggles Session-Only `user.ignore`
- **Area / Files:** `src/components/UserBox.vue`, `src/libs/IgnoreManager.js`
- **Decision / Issue:** `UserBox.vue` still binds `<input v-model="user.ignore" type="checkbox">` directly rather than routing through `state.ignores.addSmartIgnore()` / `removeMatchingIgnores()`, keeping Plan 06 strictly scoped to core libs/state. Persistent smart ignores work via `/ignore` / `/unignore` and `state.ignores`, and `addUser` / `addUserToBuffer` sync `user.ignore` from `IgnoreManager` on join/rejoin.
- **Revisit Action:** Wire `UserBox.vue`'s ignore toggle to `state.ignores` in Plan 18 (`18-channel-and-user-sidebar-views.md`) alongside the Settings ignore-management UI in Plan 20 (`20-settings-views-redesign.md`).
- **Status:** Open

### [Plan 06] Direct Mutations to `network.connection.*` / `network.auto_commands` Without `deep: true` Watcher
- **Area / Files:** `src/libs/StatePersistence.js`, `src/components/NetworkSettings.vue`
- **Decision / Issue:** Removing the expensive `deep: true` `networks` watcher in `StatePersistence.js` makes persistence purely event-driven (`network.new`, `network.removed`, `buffer.new`, `buffer.close`, `buffer.rename`, `*.setting.changed`). Legacy `NetworkSettings.vue` mutates fields like `network.connection.server`, `network.name`, and `network.auto_commands` directly via `v-model` without emitting an explicit network-updated event, so edits made in `NetworkSettings` without another network/buffer lifecycle event won't immediately trigger `saveNetworks()`.
- **Revisit Action:** Add an explicit `network.updated` event (or call `state.persistence.saveNetworks()`) in `StatePersistence.js` and `NetworkSettings.vue` when redesigning `NetworkSettings.vue` in Plan 20 (`20-settings-views-redesign.md`).
- **Status:** Open

### [Plan 07] `irc-framework` Uppercasing of `RPL_ISUPPORT` Token Keys (`draft/ICON` → `DRAFT/ICON`)
- **Area / Files:** `src/libs/IrcClient.js`, `node_modules/irc-framework/src/commands/handlers/registration.js`, `plans2/irc-framework-improvements.md`
- **Decision / Issue:** `irc-framework@4.14.0` uppercases all `005 RPL_ISUPPORT` parameter names (`option[0] = option[0].toUpperCase()`), storing `draft/ICON` as `client.network.options['DRAFT/ICON']`. `IrcClient.js` checks both `options['draft/ICON']` and `options['DRAFT/ICON']` (while ignoring unprefixed `ICON` per the work-in-progress `network-icon` spec).
- **Revisit Action:** When `network-icon` graduates from `draft/ICON` to `ICON` (or when `irc-framework` normalizes case-insensitive `network.supports()` lookups), update the ISUPPORT key lookup accordingly.
- **Status:** Open

### [Plan 08] Routing of Private Messages carrying `+draft/channel-context`
- **Area / Files:** `src/libs/IrcClient.js`, `src/libs/Message.js`
- **Decision / Issue:** Incoming private `PRIVMSG`/`NOTICE` messages with a valid `+draft/channel-context=#channel` tag populate `message.channelContext = '#channel'` while still routing to their standard PM/notice target buffer (so `MessageRow` in Plan 16 can display a clear channel-context badge/pill without silently injecting unverified PMs into channel buffers when the sender might not be in that channel).
- **Revisit Action:** In Plan 16 (`MessageRow.vue`), render the `message.channelContext` pill/link on private messages and decide whether an optional user setting should also allow displaying channel-context private notices inline in the referenced channel buffer when the sender is a member of that channel.
- **Status:** Open

### [Plan 09] Temporary `--brand-*` / `--comp-*` Bridge Aliases in `src/styles/main.scss`
- **Area / Files:** `src/styles/main.scss`
- **Decision / Issue:** Included a temporary `.kiwi-wrap` bridge mapping legacy `--brand-*` and `--comp-*` custom properties to `--kiwi-*` tokens so unmigrated SFCs remain styled cleanly when Plan 10 drops `static/themes/common/base.css` and emits `.kiwi-wrap { --kiwi-* }` themes. Note that between Plan 09 and Plan 10 (while legacy `static/themes/*/theme.css` still define `--brand-*` on `:root`), `.kiwi-wrap` overrides inherited `:root` legacy variables until Plan 10 switches themes to `--kiwi-*`.
- **Revisit Action:** Remove the temporary `--brand-*` / `--comp-*` bridge block from `src/styles/main.scss` in Plan 22 once all SFCs have been migrated to `--kiwi-*` tokens.
- **Status:** Open

### [Plan 09] Legacy `float:` / `clear:` Declarations Remaining in Unmigrated SFCs
- **Area / Files:** `src/components/{AppSettings,AutoComplete,BufferKey,MessageListMessageCompact,NetworkSettings,NotConnected,SelfUser,SidebarSectionSettings,StateBrowserNetwork,UserBox}.vue`, `src/components/inputtools/{Emoji,TextStyle}.vue`, `src/thirdparty/kiwiirccom.vue`
- **Decision / Issue:** `src/styles/` and Plan 11 shell SFCs (`ContainerHeader.vue`, etc.) have zero `float:` / `clear:` declarations; remaining legacy `float:` / `clear:` rules live in unmigrated SFCs scheduled for full layout rewrites in Plans 13–21.
- **Revisit Action:** Eliminate all remaining `float:` / `clear:` declarations as each component is redesigned across Plans 13–21 and verify zero occurrences across `src/` in Plan 22.
- **Status:** Open

### [Plan 09] Webpack `app` Entrypoint Size Warning (`1.49–1.52 MiB > 1.45 MiB`)
- **Area / Files:** `build/configs/base.js`, `dist/static/css/app.*.css`, `dist/static/js/app.*.js`
- **Decision / Issue:** Bundling Default fallback `--kiwi-*` tokens, the temporary `--brand-*`/`--comp-*` bridge, extended 16–98 IRC colour classes, and Plan 11's embedded shell/overflow support places the combined `app` entrypoint at `1.52 MiB` raw (just over the `1.45 MiB` budget set in Plan 03, while individual assets remain well under `850 KiB`).
- **Revisit Action:** Expect entrypoint size to drop back below `1.45 MiB` as legacy SFCs (`MessageListMessage{Compact,Inline,Modern}`, `vue-virtual-scroller`, legacy `--brand-*` bridge) are consolidated/removed in Plans 15–22; re-verify and tighten budgets in Plan 22.
- **Status:** Open

### [Plan 11] `window` `unload` Listener vs `pagehide` in Full Mode
- **Area / Files:** `src/components/App.vue`
- **Decision / Issue:** In full (non-embedded) mode, `App.vue` registers a `window` `unload` listener via `useListener` to send direct-WebSocket `QUIT` on tab close (preserving legacy behavior), which triggers Chromium's `Permissions policy violation: unload is not allowed` console notice. (Skipped completely in `embedded` mode.)
- **Revisit Action:** Migrate `unload` to `pagehide` in a future pass / Plan 22 so direct-WS `QUIT` works cleanly without triggering Chromium's `unload` deprecation/permissions-policy warning.
- **Status:** Open

### [Plan 11] Temporary `.kiwi-wrap > .kiwi-statebrowser` Shell Overrides & `Sidebar.vue` Legacy `tabsRef`
- **Area / Files:** `src/components/App.vue`, `src/components/Sidebar.vue`
- **Decision / Issue:** `App.vue` includes container-size `.kiwi-wrap > .kiwi-statebrowser` drawer/dock overrides so unmigrated `StateBrowser.vue` (still using `@media (max-width: 769px)`) stays container-responsive until Plan 17. `Sidebar.vue` also retains a guarded `tabsRef` / `sidebar.tab.show` listener (no-op because `SidebarSectionSettings` owns `<TabbedView>`).
- **Revisit Action:** Simplify the temporary `.kiwi-statebrowser` overrides in `App.vue` when `StateBrowser.vue` is redesigned in Plan 17, and remove or wire `sidebar.tab.show` in Plan 18.
- **Status:** Open
