# Plan 05: Core State Performance Overhaul & Vue 3 Composables

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Eliminate O(N log N) message insert re-sorting, O(N) buffer/message lookups, and deep reactive Proxy bottlenecks in core state, and introduce clean Vue 3 composables (`useState`, `useListener`, `useTimer`, `useTheme`, `useI18n`) so redesigned `<script setup>` components no longer depend on global mixins.

**Architecture:** Refactor `BufferState`, `NetworkState`, `UserState`, `bufferTools.js`, and `state.js` for O(1) indexed lookups (`bufferMap`, direct `messagesObj`) and incremental sorted message insertion (O(1) fast-path append when newest, binary-search insert only for out-of-order chathistory), while keeping `state.$on/$emit/$watch`, `GlobalApi`, and global `listenerMixin`/`timerMixin` working for external plugins until internal SFCs migrate off them.

**Tech Stack:** Vue 3 Reactivity (`reactive`, `shallowReactive`, `shallowRef`, `markRaw`, `onBeforeUnmount`), JavaScript ES2022+, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§3, §4.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Keep `'kiwi public'` markers and `GlobalApi` / `VueCompat.js` plugin API compatibility intact.
- Keep `listenerMixin` / `timerMixin` registered on the Vue app for external Options API plugins while internal code switches to composables.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Out-of-order chathistory prepend batches MUST maintain exact chronological + `instance_num` tie-breaking order identical to the previous `orderedMessages()` sort.
- `BufferState.rename()` MUST update the network's O(1) lowercase `bufferMap` cleanly so `getBufferByName()` never returns stale entries.
- `state.removeBuffer()` currently has a latent typo (`state.removeUser(network.d, ...)` at `state.js:642`) — fix to `network.id`!
- **Parting high-traffic channels MUST NOT reopen the buffer:** Track `network.partingBuffers` (`markRaw(new Map())` mapping `lowerName -> { timer }`) when `state.removeBuffer()` sends `PART`; in `IrcClient.js`, ignore in-flight channel `message`/`join`/`part`/`mode`/`topic` events for any channel in `partingBuffers` until our own `PART` confirmation arrives (which clears the entry) or a 10s safety timeout expires (and clear immediately if the user explicitly calls `addBuffer`/`join` again).
- `BufferState.getMessages()` MUST return `this.messagesObj.messages` directly in O(1) without scanning `messageDict`.
- `useListener` and `useTimer` MUST automatically clean up on `onScopeDispose` / `onBeforeUnmount` and support DOM `EventTarget`, `EventEmitter` (`on`/`off`), and `state` (`$on`/`$off`).

---

### Task 1: Optimize `BufferState` Message Insertion & Lookups

**Files:**
- Modify: `src/libs/state/BufferState.js`
- Modify: `src/libs/bufferTools.js`
- Test: `tests/unit/StateReactivity.spec.js` & `tests/unit/PerformanceBenchmarks.spec.js`

**Interfaces:**
- Produces:
  - `insertSortedMessage(list, msg)`: O(1) push when `list.length === 0` or `compareMessages(list[list.length - 1], msg) <= 0`; binary-search `splice` when out-of-order (e.g. chathistory prepend).
  - `mergeSortedMessages(list, incoming)`: sorts only `incoming` (small batch) and does a single linear merge (or O(k) tail append when all incoming are newer than `list[last]`), eliminating full-array `concat` + full-buffer `sort()` on every insert.
  - `BufferState.getMessages()` returns `this.messagesObj.messages` in O(1).
  - `bufferTools.orderedMessages(buffer, opts)`: skips re-sorting when `buffer.messagesObj.messages` is already maintained in sorted invariant (retaining the filter + topic/join reorder pass only).

- [ ] **Step 1: Replace O(N log N) re-sorting in `BufferState.createMessageBatch` and `bufferTools.orderedMessages`**
  - Implement `compareMessages(a, b)` (compare `time`, tie-break `instance_num`), `insertSortedMessage`, and `mergeSortedMessages`.
  - Keep `message_count` reactive trigger intact so `MessageList` (both current and future Plan 16 `virtua`) reacts cleanly.
  - Fix `BufferState.getMessages()` and `rename()` to operate directly on `this.messagesObj` instead of scanning `this.messageDict`.

---

### Task 2: Optimize `NetworkState` & `state.js` Lookups + Fix Latent Bugs

**Files:**
- Modify: `src/libs/state.js`
- Modify: `src/libs/state/NetworkState.js`
- Modify: `src/libs/state/UserState.js`

**Interfaces:**
- Produces:
  - Per-network `Map` index `bufferByLowerName` (`markRaw(new Map())`) kept in sync on `addBuffer`, `removeBuffer`, `rename`, and `importState`, making `state.getBufferByName(networkid, name)` and `network.bufferByName(name)` **O(1)** instead of linear scans.
  - Per-state `networkById` `Map` (`markRaw(new Map())`) making `state.getNetwork(id)` **O(1)**.
  - Clean `state.removeBuffer()` bugfix (`network.d` → `network.id`).
  - `UserState`: avoid deep reactive wrapping of `typingState` timers (store timer IDs in a `markRaw(new Map())` outside Vue proxies) and expose lightweight `user.isBot` getter (reading `whoFlags.bot` / `whois.bot` / tag flag ready for Plan 07).

- [ ] **Step 1: Add O(1) `networkById` and `bufferByLowerName` maps in `state.js` & `NetworkState.js`**
- [ ] **Step 2: Clean up `UserState.js` timer storage and fix `state.js:642` (`network.id`)**
- [ ] **Step 3: Optimize `Nicklist` comparator readiness**
  - Add a tiny cached `user.nickUpper` / `user.nickLower` property on `UserState` (updated on nick change) to avoid repeated `.toUpperCase()` / `.toLowerCase()` allocations in hot loops.

---

### Task 3: Create Vue 3 Composables (`src/composables/`)

**Files:**
- Create: `src/composables/useState.js` (`'kiwi public'`)
- Create: `src/composables/useListener.js` (`'kiwi public'`)
- Create: `src/composables/useTimer.js` (`'kiwi public'`)
- Create: `src/composables/useTheme.js` (`'kiwi public'`)
- Create: `src/composables/useI18n.js` (`'kiwi public'`)
- Create: `src/composables/index.js` (`'kiwi public'`)
- Test: `tests/unit/Composables.spec.js`

**Interfaces:**
- Produces:
  - `useState()` → returns singleton reactive `state`
  - `useListener()` → returns `{ listen(source, event, fn), listenOnce(source, event, fn) }` with automatic `onScopeDispose` cleanup (mirrors `listenerMixin` semantics cleanly for `<script setup>`)
  - `useTimer()` → returns `{ setTimeout, setInterval, clearTimeout, clearInterval }` with automatic `onScopeDispose` cleanup
  - `useTheme()` → returns `{ themeManager, currentThemeName, setTheme, reloadTheme, themeVar }`
  - `useI18n()` → returns `{ t, i18next, i18nLoadedAt }` bound to `i18next` + reactive `i18nLoadedAt`

- [ ] **Step 1: Implement all 5 composables and barrel export `src/composables/index.js`**
- [ ] **Step 2: Write `tests/unit/Composables.spec.js`** verifying listener/timer cleanup on unmount, `listenOnce` firing once, and reactive `useTheme`/`useI18n`.

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Confirm `PerformanceBenchmarks.spec.js` timings improve (especially 1k/10k message insert & multi-buffer lookups) vs `plans2/baseline-metrics.md`.
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 05 changes on `vue3-20261119` (`perf(state): O(1) state lookups, sorted message insertion, and Vue 3 composables`).
