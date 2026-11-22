# Plan 15: `virtua` Nicklist & Persistent Embed Pool (Embedly Preservation)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Install `virtua`, migrate `Nicklist` / `NicklistUser` onto `virtua` (removing `vue-virtual-scroller`), and build the **Persistent Embed Pool** (`EmbedPoolManager`, `<EmbedPoolHost>`, `<MessageEmbedSlot>`, and modernized `MediaViewer` / `UrlEmbed`) so inline Embedly cards & iframes keep their live DOM and playback state even when scrolled out of a virtualized message list.

**Architecture:** Replace `vue-virtual-scroller` (~25 KiB + CSS) with `virtua` (~3 KiB). Build `src/libs/EmbedPoolManager.js` managing a bounded LRU pool (configurable, default 12 active embeds per buffer; pinned/active embeds prioritized against eviction) of mounted `MediaViewer` instances rendered inside `<EmbedPoolHost>` (a sibling outside the virtual scroller). When a message row renders `<MessageEmbedSlot :embed-id="id" />`, `<EmbedPoolHost>` teleports that embed's live instance into the slot; when the row unmounts on scroll-up, `<Teleport :disabled="true">` returns the live DOM cleanly into an off-screen parked container confined inside `.kiwi-wrap` (`position: absolute; left: -99999px; top: 0; visibility: hidden; pointer-events: none; contain: layout style;` — NEVER `display: none` and zero `position: fixed` escaping `.kiwi-wrap`!) while caching its measured height via `ResizeObserver` so scrolling back causes zero iframe reload and zero layout jump (and works cleanly on Safari 14.1+ / WebKit!). Also keep `.kiwi-mediaviewer-embedly` constrained to `max-width: 100%` and reveal `MediaViewer` controls on `:hover`, `:focus-within`, and touch/narrow wraps.

**Tech Stack:** `virtua` (`virtua/vue`), Vue 3 `<script setup>` & `<Teleport>`, `ResizeObserver`, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.1)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on `Nicklist.vue`, `NicklistUser.vue`, `MediaViewer.vue`, `UrlEmbed.vue`.
- NEVER use `display: none` for parked embeds (preserves iframe/video playback across Chromium/Firefox/Safari).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- **Iframe preservation proof:** When a message row containing an inline `UrlEmbed`/`MediaViewer` unmounts (simulating `virtua` scroll-out) and remounts (scroll-back), the exact same underlying `<iframe>` / `UrlEmbed` component instance MUST remain mounted (zero `beforeUnmount` / `mounted` re-runs, zero Embedly re-init!).
- **LRU eviction & buffer cleanup:** Opening >N inline embeds evicts the oldest non-pinned embed cleanly (`cleanEmbed()` called); closing a buffer via `buffer.close` destroys all pooled embeds for that buffer to prevent memory leaks.
- **Cached height prevents scroll jitter:** `<MessageEmbedSlot>` applies `min-height: <cachedHeight>px` immediately on remount so `virtua`'s `ResizeObserver` sees the exact height on frame 1.
- **`Nicklist` hot-path sorting:** Use Plan 05's cached `user.nickUpper` and precomputed prefix rank lookup to keep 2,000-user channel nicklists instant under `virtua`.
- Remove `vue-virtual-scroller` completely from `package.json` and `src/main.js`.

---

### Task 1: Replace `vue-virtual-scroller` with `virtua` in `Nicklist.vue` & `NicklistUser.vue`

**Files:**
- Modify: `package.json` (add latest `virtua`, remove `vue-virtual-scroller`)
- Modify: `src/main.js` (remove `VueVirtualScroller` plugin & CSS import)
- Modify: `src/components/Nicklist.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`, using `VList` from `virtua/vue`)
- Modify: `src/components/NicklistUser.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`, adding optional IRCv3 bot badge `<KiwiIcon>` when `user.isBot`)

**Interfaces:**
- Consumes: `virtua/vue` (`VList`), `useState`, `useI18n`, `<KiwiIcon>`, `UserAvatar`, `AwayStatusIndicator`, `TypingStatusIndicator`.
- Produces: Modernized virtualized `Nicklist` + `NicklistUser` using `--kiwi-*` tokens in unscoped `<style lang="scss">` and zero `vue-virtual-scroller` dependency.

- [ ] **Step 1: Swap `vue-virtual-scroller` for `virtua` in `package.json` and `src/main.js`**
- [ ] **Step 2: Rewrite `Nicklist.vue` and `NicklistUser.vue` in `<script setup>` using `VList`**
  - Keep filter search bar, user count, mode prefix sorting, away grouping, bot badge, avatar toggle, and click → UserBox / message icon → query.

---

### Task 2: Build Persistent Embed Pool & Modernize `MediaViewer.vue` / `UrlEmbed.vue`

**Files:**
- Create: `src/libs/EmbedPoolManager.js` (`'kiwi public'`)
- Create: `src/components/embeds/EmbedPoolHost.vue` (`<script setup>`)
- Create: `src/components/embeds/MessageEmbedSlot.vue` (`<script setup>`)
- Modify: `src/components/MediaViewer.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/UrlEmbed.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Test: `tests/unit/EmbedPool.spec.js`

**Interfaces:**
- Produces:
  - `EmbedPoolManager` (`createEmbedPool({ maxPerBuffer = 12 })`):
    - `registerEmbed({ id, bufferId, url, component, componentProps, isIframe, onClose, onPin })` → creates or touches LRU entry `{ id, bufferId, url, ..., targetEl: shallowRef(null), measuredHeight: shallowRef(0), pinned: false }`.
    - `attachSlot(id, el)` / `detachSlot(id, el)`: sets/clears `entry.targetEl` as `<MessageEmbedSlot>` mounts/unmounts inside `VList`.
    - `updateHeight(id, height)`: caches measured height.
    - `removeEmbed(id)` / `clearBuffer(bufferId)`: cleans up entries and tears down iframes cleanly.
  - `<EmbedPoolHost :pool="pool" :buffer-id="buffer.id" />`: renders all active entries for the buffer; each entry wraps `<MediaViewer>` inside `<Teleport :to="entry.targetEl" :disabled="!entry.targetEl">` so when `targetEl` is null, the live `<MediaViewer>`/`<UrlEmbed>` stays mounted inside `.kiwi-embedpool-parking` (`position: absolute; left: -99999px; top: 0; visibility: hidden; pointer-events: none;`).
  - `<MessageEmbedSlot :pool="pool" :embed-id="embedId" :embed-config="config" />`: registers embed on mount, passes its DOM ref to `pool.attachSlot()`, reserves `minHeight` from `entry.measuredHeight`, calls `pool.detachSlot()` on unmount (WITHOUT destroying the pooled embed!).
  - Modernized `MediaViewer.vue` & `UrlEmbed.vue`: `<script setup>`, `<KiwiIcon>` for pin/close controls, clean `ResizeObserver` height reporting, clean Embedly loader promise (replacing 300-tick `setTimeout` polling with a shared script-load Promise + cleanup).

- [ ] **Step 1: Implement `EmbedPoolManager.js`, `EmbedPoolHost.vue`, and `MessageEmbedSlot.vue`**
- [ ] **Step 2: Rewrite `MediaViewer.vue` and `UrlEmbed.vue` in `<script setup>`**
- [ ] **Step 3: Write `tests/unit/EmbedPool.spec.js`**
  - Verify slot mount → unmount → remount keeps the exact same `MediaViewer`/`UrlEmbed` child component instance alive (mount hook called **once**, never unmounted!).
  - Verify LRU eviction when `maxPerBuffer` is exceeded and full cleanup on `clearBuffer()`.

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Update any `vue-virtual-scroller` references in unit tests (`PerformanceBenchmarks.spec.js`, `ComponentRegressions.spec.js`)**
- [ ] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 3: Commit**
  - Commit Plan 15 changes on `vue3-20261119` (`feat(perf): migrate Nicklist to virtua and build Persistent Embed Pool for Embedly state preservation`).
