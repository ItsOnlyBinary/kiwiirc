# Phase 6 Implementation Plan: Production Build, CommonJS Plugin Contract, Performance Stress Tests, Lint Cleanup & Final Review

> **Master Plan:** [vue3-migration.md](./vue3-migration.md) | **Previous:** [Phase 5](./05-components-and-messagelist-perf.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Prove the full Webpack 5 + CommonJS production bundle works end-to-end (including `window._kiwi_exports`, `UserAvatar.vue`, `kiwi.replaceModule`, `runtimeCompiler`, and `Nicklist` virtual scrolling), prove DOM/reactivity performance under extreme IRC loads with automated stress tests, pass ESLint 9 + Stylelint 16 + full Jest 29 suite with zero errors/warnings, and complete whole-branch review.

**Exit Gate:** `yarn build`, `yarn lint`, and `yarn test:unit` ALL exit 0 with zero errors and zero `[Vue warn]` messages; manual/browser smoke checklist passes; whole-branch review by **Gemini 4 Hydrogen** passes.

---

## Task 6.1: Verify `Nicklist.vue` (`vue-virtual-scroller`), `UserAvatar.vue` (`<script setup>`), & Full Webpack 5 Production Build

**Files:**
- Modify: `tests/unit/ComponentRegressions.spec.js` *(add `Nicklist` + `RecycleScroller` and `UserAvatar` tests)*
- Modify (only if build verification uncovers compatibility issues): `src/components/Nicklist.vue`, `src/components/UserAvatar.vue`, `src/main.js`, `vue.config.js`

- [ ] **Step 1: Add `Nicklist.vue` (`RecycleScroller`) and `UserAvatar.vue` tests to `tests/unit/ComponentRegressions.spec.js`**

1. Mount `Nicklist.vue` with `VueVirtualScroller` plugin and 500 `UserState` objects (ops, voices, away users, filter input); assert sorting order, filtering, and zero Vue 3 warnings.
2. Mount `UserAvatar.vue` with `user`, `network`, `message` props; assert initials rendering, image load/error fallback (`user.avatar.failed`), and away indicator work cleanly under `@vue/vue3-jest`.

Run: `yarn test:unit tests/unit/ComponentRegressions.spec.js`
Expected: PASS.

- [ ] **Step 2: Run full production build (`yarn build`)**

Run: `yarn build`
Expected:
- Exits 0 cleanly, writes `dist/` with `static/locales/*.json` converted by `ConvertLocalesPlugin`.
- Zero Webpack 5 errors, zero Stylelint 16 webpack plugin errors.
- Bundle sizes remain within `vue.config.js` performance budgets (`maxEntrypointSize: 1.7MiB`, `maxAssetSize: 1MiB`).
- **Fallback rule:** If `vue-virtual-scroller@3.0.5` causes any Webpack 5 / CSS / `RecycleScroller` breakage, fall back cleanly to `vue-virtual-scroller@^2.0.0-beta.8`, update CSS import in `src/main.js:8`, and re-run `yarn build` + `yarn test:unit`.

- [ ] **Step 3: Verify `window._kiwi_exports` CommonJS Plugin Contract Against Built `dist/`**

Run a Node/JSDOM or headless browser smoke verification loading the built `dist/` bundle and asserting:
1. `window._kiwi_exports` contains public modules:
   - `components.App`
   - `components.MessageList`
   - `components.MessageListMessageModern`
   - `components.UserAvatar`
   - `components.SidebarState`
   - `components.utils.TabbedView`
   - `libs.state`
   - `libs.GlobalApi`
   - `helpers.TextFormatting`
2. `window._kiwi_exports.components.App` AND `window._kiwi_exports.components.UserAvatar` expose renderable Vue 3 component definitions (`typeof comp.render === 'function' || typeof comp.setup === 'function'`).
   - **Fallback rule:** If `UserAvatar.vue`'s `<script setup>` + `babel-loader` (`modules: 'commonjs'`) + `exports-loader` fails to expose the complete renderable component or breaks `kiwi.replaceModule('components/UserAvatar', ...)`, convert `UserAvatar.vue` from `<script setup>` to standard Options API `setup()` / `computed` so it matches every other `'kiwi public'` SFC!
3. `kiwi.replaceModule('helpers/TextFormatting', ...)` and `kiwi.replaceModule('components/MessageListMessageModern', ...)` mutate exported objects in-place without throwing `TypeError: Cannot delete property` (proving CommonJS mutability is intact).
4. A runtime plugin calling `kiwi.addUi('input', { template: '<div class="kiwi-plugin-smoke">{{ msg }}</div>', data: () => ({ msg: 'ok' }) })` compiles and renders at runtime (proving `runtimeCompiler: true` works!).

- [ ] **Step 4: Commit any build/Nicklist/UserAvatar adjustments**

```bash
git add -A
git commit -m "Verify Vue 3 production build, CommonJS plugin exports, UserAvatar, and Nicklist"
```

---

## Task 6.2: Performance Stress & Benchmark Suite

**Files:**
- Create: `tests/unit/PerformanceBenchmarks.spec.js`

**Interfaces:**
- Consumes: Full migrated `state`, `MessageList`, `Nicklist`, `StatePersistence`, `IrcClient`.
- Produces: Automated stress tests pinning DOM/reactivity/memory invariants under heavy IRC workloads.

- [ ] **Step 1: Write `tests/unit/PerformanceBenchmarks.spec.js`**

Implement 4 stress tests:
1. **Large `MessageList` (1,000 messages) + 200 sequential trim-and-append cycles:**
   - Assert retained `.kiwi-messagelist-item` DOM elements are reused (`elAfter === elBefore`, 0 re-mounts of retained rows).
   - Spy on child `MessageListMessageModern` `updated` hook while toggling `ml.hover_nick = 'alice'`: assert ONLY Alice's messages re-render (NOT all 1,000 rows — proves `v-memo` works!).
   - Assert `isReactive(msg) === false` and `isReactive(buffer.messagesObj) === false` for all 1,000 messages.
2. **Large Channel `Nicklist` (2,000 users):**
   - `state.addMultipleUsersToBuffer(buffer, users2000)` completes cleanly; `buffer.users` stays `shallowReactive`; `user.whois` and `user.whoFlags` stay raw (`isReactive === false`).
   - `Nicklist` `sortedUsers` produces exact sorted length `2000` with ops ranked first.
3. **Massive `/LIST` (10,000 channels):**
   - Assigning `network.channel_list = markRaw(channels10k)` triggers `StatePersistence`'s `networks` watcher at most once (not per chunk) and leaves individual channel items non-proxied (`isReactive(network.channel_list[0]) === false`).
4. **Many Open Channels (50 channels × 500 messages = 25,000 messages in state):**
   - Populate 50 buffers × 500 messages, switch active buffer across all 50, then close all 50 buffers:
     - Assert mounted `MessageList` DOM node count stays bounded to ONLY the single active buffer (~500 items, never 25,000!).
     - Assert `state` event listener count returns to baseline after closing all 50 buffers (zero listener leaks!).

- [ ] **Step 2: Run performance stress tests**

Run: `yarn test:unit tests/unit/PerformanceBenchmarks.spec.js`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add tests/unit/PerformanceBenchmarks.spec.js
git commit -m "Add Vue 3 reactivity and DOM performance stress tests"
```

---

## Task 6.3: Full ESLint 9 + Stylelint 16 Cleanup, Full Test Suite, Smoke Verification & Whole-Branch Review

**Files:**
- Modify: Any source/test files flagged by `yarn lint:eslint` or `yarn lint:stylelint`
- Modify (only if needed): `eslint.config.js`, `.stylelintrc.js` (document any intentional rule relaxations matching Kiwi style)

- [ ] **Step 1: Run full `yarn lint` (`lint:eslint` + `lint:stylelint`) and fix all errors**

Run: `yarn lint`
- Fix every Vue 3 lint violation (`vue/valid-v-memo`, deprecated APIs, explicit emits, `<template v-for :key>`, etc.) and every ESLint 9 / Stylelint 16 stylistic issue while keeping Kiwi's coding style consistent.
- Verify `scripts/pre-commit` works against staged `.js`/`.vue` files.
- Re-run `yarn lint` until exit code is **0**.

- [ ] **Step 2: Run full unit test suite with coverage**

Run: `yarn test:unit`
Expected: ALL unit test suites PASS with 0 failures and 0 `[Vue warn]` messages.

- [ ] **Step 3: Run full production build & dev server smoke test**

Run: `yarn build` (exits 0 cleanly) and `yarn dev` to smoke-test in a browser:
- All 5 startup screens (`welcome`, `personal`, `customServer`, `znc`, `kiwiBnc`).
- Connecting to an IRC server, joining channels, sending messages (emojis, colors, bold/italic/underline, Shift+Enter, paste, tab-complete, Up/Down history in `IrcInput`).
- Switching `modern` / `compact` / `inline` layouts; hovering nicks; opening `MessageInfo`; inline `UrlEmbed` / `MediaViewer`; multi-message selection & copy; sticky date & unread separators.
- Opening/closing `AppSettings` (cog icon & Ctrl+O), `TabbedView` tabs across Settings / Channel Settings / Server View / CustomServer, `TransitionExpand` drawers in `StateBrowser` / `ServerSelector`, `Nicklist` virtual scrolling & filtering, `UserBox`, theme switching, and language switching.
- Loading an external plugin (`static/plugins/customise.html.example` + plugin testing `kiwi.addUi`, `kiwi.addTab`, `kiwi.require`, `kiwi.replaceModule`, `kiwi.Vue.extend`, and a runtime `template: '...'` component).

- [ ] **Step 4: Final Commit & Whole-Branch Review (`Gemini 4 Hydrogen`)**

```bash
git status
git commit -m "Fix ESLint 9 and Stylelint 16 lint violations and finalize Vue 3 migration"
```
Dispatch a whole-branch review to **`Gemini 4 Hydrogen`** (`gemini-4-hydrogen-high`) verifying the entire diff against [vue3-migration.md](./vue3-migration.md) and Global Constraints (consulting **`Claude Opus 5.5`** sparingly only if a hard unresolved blocker arises, falling back to `Gemini 4 Neon` if Opus quota is reached).
