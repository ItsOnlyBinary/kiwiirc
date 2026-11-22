# Plan 17: Redesign `StateBrowser` & Network/Buffer Navigation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign the left navigation rail (`StateBrowser.vue`, `StateBrowserNetwork.vue`, `StateBrowserBuffer.vue`, and `StateBrowserUsermenu.vue`) in `<script setup>`, decomposing the 923-line `StateBrowserNetwork.vue` into clean maintainable pieces with crisp hierarchy, `network.iconUrl` (`draft/ICON`) display, unread/highlight pills, and full keyboard accessibility.

**Architecture:** Keep the familiar KiwiIRC left sidebar feel (network sections, collapsible channel/query groups, quick join-channel & filter inputs, user menu, settings button, and `stateBrowserPlugins` slots) while stripping legacy CSS hacks, moving all styles to `--kiwi-*` tokens in unscoped `<style lang="scss">`, and replacing `$el.querySelectorAll` click-outside hacks with clean Vue refs & reactive state.

**Tech Stack:** Vue 3 `<script setup>`, Plan 04 `<KiwiIcon>`, Plan 05 composables, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.1, §5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on all 4 `StateBrowser*.vue` files.
- Preserve `stateBrowserPlugins` (`addUi('browser')`) and `restricted` / `hideSettings` config behavior.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `network.iconUrl` (from Plan 07 `draft/ICON`): render a crisp 18×18 rounded icon with graceful `<KiwiIcon name="server" />` fallback on image `error`.
- Closing a channel MUST respect `buffers.prompt_leave` (`all`/`channels`/`queries`/`none`) cleanly via inline confirmation without clipping in narrow drawers.
- Joining a channel via the quick-join input MUST support channel autocomplete (`AutoComplete.vue`) and auto-prefix `#` when needed.
- On narrow/mobile containers, selecting a buffer MUST automatically emit `statebrowser.hide` to close the slide-over drawer.
- Keyboard accessibility: all network toggles, buffer rows, close/settings buttons, and usermenu actions MUST be native `<button>` elements (or proper `role="button"` + `Enter`/`Space`) with visible `:focus-visible` outlines.

---

### Task 1: Redesign `StateBrowser.vue` & `StateBrowserUsermenu.vue`

**Files:**
- Modify: `src/components/StateBrowser.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/StateBrowserUsermenu.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `useState`, `useListener`, `useI18n`, `<KiwiIcon>`, `UserAvatar`, `GlobalApi.singleton().stateBrowserPlugins`.
- Produces: Clean flex-column navigation rail with top header (usermenu + settings), plugin tools slot, scrollable network list, and bottom "Add Network" footer (when `!restricted`).

- [ ] **Step 1: Rewrite `StateBrowser.vue` and `StateBrowserUsermenu.vue` in `<script setup>` using `--kiwi-*` tokens**

---

### Task 2: Decompose & Redesign `StateBrowserNetwork.vue` & `StateBrowserBuffer.vue`

**Files:**
- Create: `src/components/StateBrowserNetworkActions.vue` (`<script setup>` — extracted join-channel + filter + channel-list toolbar previously bloated inside `StateBrowserNetwork.vue`)
- Modify: `src/components/StateBrowserNetwork.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/StateBrowserBuffer.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `StateBrowserBuffer`, `StateBrowserNetworkActions`, `AutoComplete`, `<KiwiIcon>`, `orderBuffers`, `useState`, `useI18n`.
- Produces:
  - Network header with connection status dot, optional `network.iconUrl` (fallback `<KiwiIcon name="server" />`), editable/display network name, explicit **Disconnect** button/action (sends `QUIT`, disables auto-reconnect until manually reconnected, and keeps the network & its buffers intact in StateBrowser) + **Connect** action when disconnected, options menu, and collapse toggle.
  - Ensure all action icons/buttons inside narrow mobile drawers never overflow or clip horizontally (clean flex layout with `min-width: 0` + truncation on names, never on action buttons).
  - Buffer rows (`StateBrowserBuffer`) with semantic type icon (`#` channel, query away indicator, `*` server/special), crisp unread count badge (`--kiwi-accent` / `--kiwi-danger` on highlight), inline hover leave/settings actions, and `prompt_leave` inline confirm.

- [ ] **Step 1: Extract `StateBrowserNetworkActions.vue` and rewrite `StateBrowserNetwork.vue` and `StateBrowserBuffer.vue` in `<script setup>`**

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 17 changes on `vue3-20261119` (`feat(ui): redesign StateBrowser navigation rail in Composition API`).
