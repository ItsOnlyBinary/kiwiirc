# Kiwi IRC Vue 2 to Vue 3 Migration — Master Plan & Roadmap

> **Model Routing Protocol (User Requirement):**
> - **Dev (plan writing & coding):** `Gemini 4 Neon` (`gemini-4-neon-high`)
> - **Reviewer (plan review & per-phase / whole-branch code review):** `Gemini 4 Hydrogen` (`gemini-4-hydrogen-high`)
> - **3rd Opinion when Dev is stuck on a difficult problem (use sparingly):** `Claude Opus 5.5` (`claude-opus-5-5-high`; fallback to `Gemini 4 Neon` if Opus quota is reached)
> - **Branching:** Work directly on the current branch (`vue3-20261119`). **Do NOT create git worktrees.**

**Goal:** Migrate the Kiwi IRC web application from Vue 2.7 (`vue@^2.7.16`) to Vue 3 (`vue@^3.5`), upgrade to Yarn 4 via Corepack (`nodeLinker: node-modules`), upgrade all other dependencies and linters (Jest 29, ESLint 9+ Flat Config, Stylelint 16+) while preserving the Webpack 5 build system, CommonJS module output for the plugin system (`window._kiwi_exports` / `kiwi.require` / `kiwi.replaceModule`), Kiwi's coding style, and high runtime DOM/reactivity performance under heavy message/user/channel loads.

**Architecture:** Direct, staged migration to Vue 3.5 (without `@vue/compat`, which adds runtime overhead and does not cover Kiwi's custom Vue 2 internals). Each phase below has its own self-contained, file-and-line-level implementation plan, test gate, commit checkpoints, and **Gemini 4 Hydrogen** review gate.

**Reference Docs:** [Vue 3 Migration Guide](https://github.com/vuejs/v3-migration-guide)

---

## Phase Implementation Plans (Execute in Order)

| Phase | Plan File | Scope & Deliverables | Exit Gate |
|---|---|---|---|
| **Phase 1** | [01-toolchain-yarn4-deps-linters.md](./01-toolchain-yarn4-deps-linters.md) | Yarn 4 + Corepack (`nodeLinker: node-modules`), Vue 3.5, Webpack 5 + CommonJS `exports-loader`, Jest 29 + `@vue/vue3-jest`, ESLint 9+ Flat Config (`@stylistic/eslint-plugin` + `class-name-prefix`), Stylelint 16+ (`stylelint-webpack-plugin@^5`), CI workflows, `StartupError.spec.js` | `yarn install` (Yarn 4 `node_modules`), Jest 29 passes `StartupError.spec.js` & `BatchAdd.spec.js`, ESLint 9 & Stylelint 16 run |
| **Phase 2** | [02-core-state-reactivity.md](./02-core-state-reactivity.md) | `state.js` (`reactive`/`shallowReactive`/`effectScope`/`eventemitter3`/dot-path `$watch`), `StatePersistence.js`, `NetworkState.js`, `BufferState.js`, `UserState.js`, `Message.js` (`markRaw` + reactive `embed` + `shallowRef` `html`/`blocks`/`template`/`bodyTemplate` + `toRaw(buffer.users)`), `ThemeManager.js`, `IrcClient.js` (per-network `channelListCache` + `markRaw`) | `StateReactivity.spec.js` & `NetworkState.spec.js` pass with Proxy-identity & `markRaw` invariants |
| **Phase 3** | [03-plugin-api-sidebar-utils.md](./03-plugin-api-sidebar-utils.md) | `VueCompat.js` (`kiwi.Vue` facade), `GlobalApi.js` (12 `shallowReactive` plugin arrays + `setApp`), `Misc.js`, `PluginWrapper.vue`, `SidebarState.vue` -> `SidebarState.js`, `SlotUtils.js` (`hasRenderedSlot`), `TabbedView.vue`/`TabbedTab.vue` (`provide`/`inject` replacing `$children`), `TransitionExpand.vue`, `InputText.vue`, `IrcInput.vue`, `InputPrompt.vue`, `InputConfirm.vue` | `GlobalApiPlugins.spec.js`, `SidebarState.spec.js`, `UtilsComponents.spec.js`, `Misc.spec.js`, `MessageParser.spec.js` pass |
| **Phase 4** | [04-entrypoint-directives-mixins-i18n.md](./04-entrypoint-directives-mixins-i18n.md) | `Directives.js` (`v-rawElement`, `v-focus`, `v-resizeobserver`), `GlobalMixins.js` (`listenerMixin` + `listenOnce` fix + `timerMixin`), `src/main.js` (`createApp`, `i18next-vue` with `returnEmptyString: false`/`returnNull: false`/`api.vueI18n`, `vue-virtual-scroller`, global util registration, `$state` global property) | Directive, mixin, and `i18next-vue` fallback/pluralization tests pass |
| **Phase 5** | [05-components-and-messagelist-perf.md](./05-components-and-messagelist-perf.md) | All 57 non-MessageList SFCs (`AwayStatusIndicator`, `TypingStatusIndicator`, `App`, `AppSettings`, `AutoComplete`, `Captcha`, `ChannelBanlist`, `ChannelInvitelist`, `ChannelList`, `ContainerHeader`, `ControlInput`, `LoadingAnimation`, `MediaViewer`, `MessageInfo`, `Nicklist`, `SelfUser`, `ServerSelector`, `ServerView`, `SettingsAdvanced`, `SidebarAboutBuffer`, `StateBrowser`, `StateBrowserBuffer`, `UrlEmbed`, `UserBox`, all 6 startups incl. `kiwiirccom.vue`) + High-Performance `MessageList.vue` & `MessageListMessage{Modern,Compact,Inline}.vue` (delete `RemoveBeforeUpdate.js` & `Element.closest.js`, flat `day.items` + valid `v-memo` on `v-for`, preserve `position: sticky`) | `ComponentRegressions.spec.js` & `MessageList.spec.js` pass (incl. `v-memo` invalidation & DOM reuse on trim/`markAsRead`) |
| **Phase 6** | [06-build-verification-benchmarks-lint.md](./06-build-verification-benchmarks-lint.md) | `Nicklist` (`RecycleScroller`) & `UserAvatar` (`<script setup>`) verification, full `yarn build`, `window._kiwi_exports` / `kiwi.replaceModule` / `runtimeCompiler` bundle verification, `PerformanceBenchmarks.spec.js` (1,000 msgs, 2,000 users, 10,000 `/LIST` channels, 50 channels × 500 msgs), full ESLint 9 + Stylelint 16 cleanup (`yarn lint`), full `yarn test:unit`, browser smoke test, whole-branch review | `yarn build`, `yarn lint`, `yarn test:unit` all exit 0 with 0 `[Vue warn]`; whole-branch **Gemini 4 Hydrogen** review approved |

---

## Global Constraints (Apply to All Phases)

- **Yarn 4 + Corepack (`nodeLinker: node-modules`):** No PnP; do not create `package-lock.json`.
- **Keep Webpack 5 build system (`vue-cli-service build --no-module`, `vue.config.js`) and CommonJS output (`babel.config.js` `modules: 'commonjs'`)** — required by `build/webpack/exports-loader.js` (`window._kiwi_exports`), `kiwi.require()`, and `kiwi.replaceModule()` (mutates CommonJS `exports` in-place via `Misc.replaceObjectProps`).
- **Keep `runtimeCompiler: true`** (`vue/dist/vue.esm-bundler.js`) so runtime plugins can pass string `template: '...'` options.
- **Keep `'kiwi public'` SFCs on Options API** (`vue-loader@17`'s `exportHelper` mutates Options API `exports.default` in-place, preserving `window._kiwi_exports` + `kiwi.replaceModule()`; verify `UserAvatar.vue` in Phase 6).
- **Do NOT create git worktrees**; work and commit directly on the current branch (`vue3-20261119`).
- **Latest compatible dependencies & linters** (Jest 29, ESLint 9+ Flat Config + `@stylistic/eslint-plugin`, Stylelint 16+ + `@stylistic/stylelint-plugin` + `stylelint-webpack-plugin@^5`) preserving Kiwi's coding style (4-space indent, single quotes, semicolons, `space-before-function-paren: never`, multiline trailing commas, `kiwi-`/`u-` class prefix rule, `declaration-no-important`).
- **Performance is critical:** Zero accidental deep-proxying of `Message`, `messagesObj`, `Irc.Client`, `channel_list`, DOM nodes, or Vue component definitions; zero DOM node moves on message trim or `markAsRead`; `v-memo` prevents O(N) message re-renders on hover/selection/append.

---

## Review Focus (Top 5 Failure Modes Pinned Across Phases)

1. **Raw vs. Proxy identity mismatch (`===`, `_.pull`, `.includes`):** `BufferState` `onBufferClose`, `App.vue` `active.component.toggle`, `ControlInput.vue` `toggleInputTool`, `MessageList.vue` `message_info_open === message`, `batchedAdd` queue for `UserState`. *(Phases 2, 3, 5)*
2. **Native DOM event double-firing & payload corruption from undeclared `emits`:** `IrcInput`, `InputPrompt`, `AutoComplete` (`@click` `MouseEvent`), `InputText` (`@paste`), and `@start` fallthrough on `Welcome`/`KiwiBnc`/`ZncLogin`. *(Phases 3, 5)*
3. **Vue 3 Proxy crashes on native browser/third-party objects in `data()`:** `IrcInput.current_el` (`Range.setStart`), `LoadingAnimation.{logo,c,x}` (`CanvasRenderingContext2D`), `Captcha.captchaUrl` (`URL`), `UrlEmbed.embedlyObject`, and `self: this` in 6 components. *(Phases 3, 5)*
4. **Silent reactivity failures on `GlobalApi` plugin arrays, `$slots.default` functions, and dynamic `message.template`:** `shallowReactive` plugin arrays, shared `hasRenderedSlot(slotFn)` across 4 utility components, and `shallowRef`-backed `template`/`bodyTemplate` on `markRaw(Message)`. *(Phases 2, 3, 5)*
5. **Reactivity & DOM performance cliffs under IRC floods:** `markRaw` on non-enumerable `def()` fields & per-network `channelListCache`, `toRaw(buffer.users)` in `Message.toBlocks()`, valid `v-memo` on flat `day.items` `v-for` preserving `position: sticky`, and stress benchmarks. *(Phases 2, 5, 6)*
