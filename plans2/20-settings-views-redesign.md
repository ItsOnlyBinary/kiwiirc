# Plan 20: Redesign Settings Views (`AppSettings`, `BufferSettings`, `NetworkSettings`, `ServerSelector`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign all settings interfaces (`AppSettings`, `BufferSettings`, `NetworkSettings`, `SettingsAdvanced`, `SettingsAliases`, `ServerSelector`) in `<script setup>` with clean card-based sections, exposing the new 4 message layouts (`modern`, `compact`, `stream`, `bubbles`), all 12 rebuilt themes, and the Plan 06 decoupled local storage toggles (`saveGlobalSettings`, `saveNetworks`, `saveNetworkSettings`, `saveBufferSettings`).

**Architecture:** Replace the dated boxed-header tables and inconsistent form layouts across the 6 settings components with clean, responsive CSS Grid/Flex settings cards styled with `--kiwi-*` tokens and `.kiwi-wrap--size-*` container classes (removing legacy `::-ms-clear` IE11 rules). Preserve `appSettingsPlugins` (`addTab('settings', ...)`) and all configuration bindings (`state.setting(...)`, `buffer.setting(...)`, `network.setting(...)`).

**Tech Stack:** Vue 3 `<script setup>`, Plan 04 `<KiwiIcon>`, Plan 05 composables, Plan 06 decoupled storage settings, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.2, §5.4, §5.5)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on all 6 settings components.
- Preserve `appSettingsPlugins` (`addTab('settings', ...)`) and `show_advanced_tab` / `restricted` settings behavior.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `AppSettings.vue` message layout selector MUST offer all 4 layouts (`modern`, `compact`, `stream`, `bubbles`) with clear localized labels/previews, plus a **Font Size** slider/selector (`12px`–`24px` + reset to default) updating `--kiwi-font-size-base` live and persisted in `globalSettings`.
- `AppSettings.vue` storage section MUST expose independent toggles for saving Global Settings, Saved Networks, Network Settings, and Channel/Buffer Settings (plus a clear "Forget stored data" action calling `state.persistence.forgetState()`).
- **Ignored Users Management (`src/components/SettingsIgnores.vue`):** Dedicated tab/section in `AppSettings` (and quick link from `NetworkSettings`/`UserBox`) listing active ignore masks (`nick!user@host`, `$a:account`) per `005 NETWORK` and globally, with add-mask input, scope toggle, and remove button.
- **About KiwiIRC (`src/components/AboutKiwi.vue`):** Dedicated tab in `AppSettings` (and accessible from StateBrowser footer) displaying KiwiIRC version (`__VERSION__`), git commit hash (`__COMMITHASH__` + one-click Copy Info button for bug reports), active IRCv3 capabilities summary, license, and credits/thanks.
- **Post-connect SASL Login in `NetworkSettings.vue`:** When connected to a server with `sasl` cap enabled, allow logging in immediately via Plan 07's `ircClient.saslAuth(account, password)` without reconnecting.
- `BufferSettings.vue` MUST make it obvious that per-channel overrides are saved independently per IRC `005` `NETWORK` (when `saveBufferSettings` is enabled) and allow resetting individual buffer overrides back to global defaults (`buffer.setting(key, null)`).
- `SettingsAdvanced.vue` MUST handle large setting trees cleanly with search filtering and individual reset buttons without mutating read-only internal objects.
- All settings forms MUST adapt cleanly down to mobile/narrow widths (single-column stacked labels/controls, zero `overflow: hidden` on `.u-form` clipping focus rings) with proper `<label>` associations and keyboard navigation. Confine `AppSettings.vue` overlay strictly inside `.kiwi-wrap` via `position: absolute; inset: 0; z-index: var(--kiwi-z-modal);` (never `position: fixed; z-index: 999` escaping an embed container!).

---

### Task 1: Redesign `AppSettings.vue`, `SettingsAliases.vue`, `SettingsAdvanced.vue`, & Add `SettingsIgnores.vue` + `AboutKiwi.vue`

**Files:**
- Modify: `src/components/AppSettings.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/SettingsAliases.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/SettingsAdvanced.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Create: `src/components/SettingsIgnores.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Create: `src/components/AboutKiwi.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/res/locales/app.en-US.po` (add new English strings for `stream`/`bubbles` layouts, font size, decoupled storage, ignores management, and About KiwiIRC so `ConvertLocalesPlugin` compiles them into `static/locales/en-us.json`)

**Interfaces:**
- Consumes: `TabbedView`, `TabbedTab`, `IgnoreManager` (Plan 06), `GlobalApi.singleton().appSettingsPlugins`, `useState`, `useTheme`, `useI18n`, `<KiwiIcon>`.
- Produces: Clean tabbed `AppSettings` (General + Font Size, Messages & Layouts, Storage & Privacy, Ignored Users, Aliases, Advanced, About KiwiIRC, plus plugin tabs) styled with `--kiwi-*` tokens.

- [ ] **Step 1: Add new i18n keys to `src/res/locales/app.en-US.po`**
- [ ] **Step 2: Rewrite `AppSettings.vue`, `SettingsAliases.vue`, `SettingsAdvanced.vue`, and create `SettingsIgnores.vue` & `AboutKiwi.vue` in `<script setup>`**

---

### Task 2: Redesign `BufferSettings.vue`, `NetworkSettings.vue`, & `ServerSelector.vue`

**Files:**
- Modify: `src/components/BufferSettings.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/NetworkSettings.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/ServerSelector.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `InputConfirm`, `<KiwiIcon>`, `useState`, `useI18n`.
- Produces: Clean per-buffer settings (including per-buffer `messageLayout` override + reset-to-default), network connection/SASL/auto-commands editor, and preset/custom `ServerSelector` with crisp TLS lock/unlock `<KiwiIcon>` indicator.

- [ ] **Step 1: Rewrite `BufferSettings.vue`, `NetworkSettings.vue`, and `ServerSelector.vue` in `<script setup>`**

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 20 changes on `vue3-20261119` (`feat(ui): redesign settings views with 4 message layouts and decoupled storage controls`).
