# Plan 11: Responsive App Shell (Container-Aware) & Embedded / Fixed-Channel Mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign the core application shell (`App.vue`, `Container.vue`, `ContainerHeader.vue`, `Sidebar.vue`, `SidebarState.js`, and `main.js` mount lifecycle) in Vue 3 `<script setup>` using container-width responsive layout classes (compatible back to Safari 14.1+, replacing hardcoded `769px` viewport media queries and IE 11 flex hacks) and add first-class **Embedded / Fixed-Channel Mode** with full host-page isolation.

**Architecture:** Observe `.kiwi-wrap` inline size via `ResizeObserver` (supported since Safari 13.1!) and apply deterministic container-size modifier classes on `.kiwi-wrap` (`.kiwi-wrap--size-xs` `< 380px`, `--size-sm` `380–559px`, `--size-md` `560–899px`, `--size-lg` `>= 900px`) instead of viewport `@media` queries or Safari 16-only `@container` rules—giving 100% container-aware embed responsiveness across Safari 14.1+ and all modern browsers! Add `layout` configuration (`mode: 'full' | 'embedded'`, `mountTarget`, `autoMount`, `assetBaseUrl`, `showStateBrowser`, `showHeader`, `showSidebar`, `allowChannelSwitch`, `fixedChannel`, `defaultMessageLayout`), expose `kiwi.mount(target)` / `kiwi.unmount()`, disable host-mutating side effects in `embedded` mode, and lock buffer navigation when `fixedChannel` + `allowChannelSwitch: false` are active.

**Tech Stack:** Vue 3 `<script setup>`, CSS Flexbox / Grid + `ResizeObserver` container-size classes (Safari 14.1+ safe), Playwright E2E.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.1, §5.3)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on `App.vue`, `Container.vue`, `ContainerHeader.vue`, `Sidebar.vue`, and `SidebarState.js`.
- Preserve plugin UI slots: `channelHeaderPlugins`, `queryHeaderPlugins`, `sideBarPlugins`, `active.component`, `sidebar.component`, `mediaviewer.*`.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Embedding KiwiIRC inside a 320px-wide `<div>` on a 1920px desktop viewport MUST trigger ultra-narrow/embed container styles (NOT desktop 3-pane layout!).
- In `layout.mode === 'embedded'`, `document.title`, favicon, `window.onbeforeunload`, and global `document` shortcuts MUST NOT be mutated/hijacked; keyboard shortcuts MUST only fire when focus is inside `.kiwi-wrap`.
- When `fixedChannel` is set with `allowChannelSwitch: false`, `/join`, `/part`, `/query`, and `#otherchannel` clicks MUST NOT navigate away from `fixedChannel`, and server errors/notices MUST display inline in `fixedChannel`.
- `SidebarState` MUST react to `.kiwi-wrap` container width (`$state.ui.app_width <= 560` / `>= 900` via `ResizeObserver` on `.kiwi-wrap`) instead of `window.innerWidth` / `769px`.
- `kiwi.mount(elOrSelector)` / `kiwi.unmount()` MUST clean up ResizeObservers, listeners, and Vue app cleanly without leaking memory.

---

### Task 1: Add `layout` Config, `kiwi.mount()`/`unmount()`, & Embedded Isolation in `main.js`

**Files:**
- Modify: `src/res/configTemplates.js` (add `layout` defaults from Design Overview §5.3)
- Modify: `src/main.js` (support `layout.mountTarget`, `layout.autoMount`, `layout.assetBaseUrl` for `i18next` & `ThemeManager`, skip `WindowTitle` when `layout.mode === 'embedded'`, expose `api.mount()` / `api.unmount()`)
- Modify: `src/libs/InputHandler.js` & `src/libs/IrcClient.js` (enforce `fixedChannel` + `allowChannelSwitch: false` guard: inline server notices/errors, block `/join`/`/part`/`/query` buffer switching)

**Interfaces:**
- Produces:
  - `state.setting('layout')` defaults (`mode`, `mountTarget`, `autoMount`, `assetBaseUrl`, `showStateBrowser`, `showHeader`, `showSidebar`, `allowChannelSwitch`, `fixedChannel`, `defaultMessageLayout`).
  - **Vue-host embedding lifecycle (`src/embed.js` + `main.js`)**: Clean `createKiwiApp(config)` / `kiwi.mount(elOrSelector)` / `kiwi.unmount()` API creating an **isolated Vue 3 app instance** inside the host container so KiwiIRC can be mounted inside another Vue 3 project (`onMounted` / `onBeforeUnmount`) without colliding with the host Vue app's plugins, directives, router, store, or CSS! Document a concise Vue-host usage example in `docs/embedding.md` (or `plans2/`).
  - **Zero hidden/overflowing buttons on mobile:** `ContainerHeader.vue` keeps primary actions visible and automatically collapses excess channel/plugin header buttons into an accessible overflow (`...`) menu on narrow/mobile containers so buttons NEVER clip off-screen.
  - Apply user-adjustable `--kiwi-font-size-base` reactively on `.kiwi-wrap` from `state.setting('fontSize')` (default `14px`).
  - Helper `useLayout()` composable (`src/composables/useLayout.js`) deriving effective flags (`isEmbedded`, `showStateBrowser`, `headerMode`, `showSidebar`, `isFixedChannel`, `containerSize: 'xs'|'sm'|'md'|'lg'`).

- [x] **Step 1: Add `layout` config defaults and `src/composables/useLayout.js`**
- [x] **Step 2: Update `src/main.js` mount lifecycle (`mountTarget`, `autoMount`, `assetBaseUrl`, `kiwi.mount`/`unmount`, embedded `WindowTitle` guard)**
- [x] **Step 3: Wire `fixedChannel` / `allowChannelSwitch: false` behavior in `IrcClient.js` and `InputHandler.js`**

---

### Task 2: Redesign `App.vue`, `Container.vue`, `ContainerHeader.vue`, `Sidebar.vue`, & `SidebarState.js`

**Files:**
- Modify: `src/components/App.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/Container.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/ContainerHeader.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/Sidebar.vue` (`<script setup>` + `<script> 'kiwi public'; </script>` preserving named export `State`)
- Modify: `src/components/SidebarState.js` (container-width responsive thresholds + embedded mode default-closed sidebar)

**Interfaces:**
- Consumes: `useState`, `useListener`, `useTheme`, `useI18n`, `useLayout`, `<KiwiIcon>`, unscoped `<style lang="scss">` + `src/styles/tokens/{_breakpoints,_mixins}.scss`.
- Produces:
  - Clean 3-pane flex layout inside `.kiwi-wrap` (`position: relative; display: flex; flex-direction: row; height: 100%; width: 100%; overflow: hidden;`) with zero `margin-left: 220px`, zero `top: 4px`, zero `height: calc(100% - 4px)`, zero `height: 5%` flex hacks, and `.kiwi-wrap-startup { flex: 1 1 auto; width: 100%; height: 100%; min-width: 0; min-height: 0; }` so startup screens never collapse horizontally inside flex-row `.kiwi-wrap`!
  - Dedicated `<div class="kiwi-workspace-status" />` 3px–4px flex-shrink-0 bar at top of `.kiwi-workspace` (eliminating `::before`/`::after` `margin-top: -4px` hacks and freeing `.kiwi-workspace::after` for `radioactive`'s CRT overlay).
  - `ContainerHeader`: pure Flexbox (`align-items: center; gap; min-height: 48px`, zero floats/magic `line-height`s, mobile toggle buttons integrated in flex flow without `margin-left/right: 50px` hacks), non-shifting `position: absolute` topic/name popovers anchored to `.kiwi-header-name-container` (never clipped by inner `overflow: hidden` truncation, capped in `rem`/`%` rather than `40vh` so short embeds work cleanly!), supporting `'full'`, `'minimal'`, and `false`.
  - `App.vue`: tracks `.kiwi-wrap` dimensions via `ResizeObserver` (with `window.resize` fallback + `disconnect()` on unmount), applies compound-safe `.kiwi-wrap--size-xs/sm/md/lg` classes, disables `FaviconBadge` / `warnOnExit` / global document shortcuts in `embedded` mode (scoping shortcuts to `.kiwi-wrap` keydown), and uses `position: absolute; inset: 0;` confined scrims (`--kiwi-z-backdrop`) and `transform: translateX(...)` drawers (`--kiwi-z-drawer`, zero `position: fixed`, zero `left: 75%` workspace push, `@keyframes kiwi-wiggle` via `transform`!).

- [x] **Step 1: Refactor `SidebarState.js` for container-width thresholds & embedded defaults**
- [x] **Step 2: Redesign `App.vue`, `Container.vue`, `ContainerHeader.vue`, and `Sidebar.vue` in `<script setup>` with `ResizeObserver` container-size classes (removing IE11 flex comments)**

---

### Task 3: Add Embedded & Responsive E2E Tests + End-of-Plan Verification

**Files:**
- Create: `tests/e2e/embedded-and-shell.spec.js`
- Modify: `tests/unit/SidebarState.spec.js` (update thresholds if needed)

- [x] **Step 1: Write `tests/e2e/embedded-and-shell.spec.js`**
  - Mount KiwiIRC inside a 320px-wide host `<div>` on a 1280px desktop page (`layout.mode: 'embedded'`, `fixedChannel: '#stream'`, `allowChannelSwitch: false`) and assert:
    - Host page `document.title` and host `<h1>` styling are untouched.
    - StateBrowser is hidden, header is minimal, container triggers narrow/embed styles.
    - Attempting `/join #other` stays locked to `#stream`.
- [x] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [x] **Step 3: Commit**
  - Commit Plan 11 changes on `vue3-20261119` (`feat(shell): redesign container-responsive app shell and embedded mode`).
