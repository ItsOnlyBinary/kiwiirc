# Plan 15b: Resizable MediaViewer Split & Pop-Out Floating Window

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every step.

**Goal:** Let the user (1) drag the divider between the docked `MediaViewer` and the chat (`Container`) to resize it, and (2) pop the `MediaViewer` out of the dock into a smaller, draggable, resizable floating window inside `.kiwi-wrap`, and dock it back again.

**Runs after:** Plan 11 (responsive shell, `useLayout`, `.kiwi-wrap` container sizing) and Plan 15 (modernized `MediaViewer.vue`, Embed Pool). Inserted as "15b" so existing plan numbers are not renumbered.

**Architecture:** The app-level viewer (opened via `mediaviewer.show` / `mediaviewer.hide`, rendered from `App.vue` into `Container`'s `#before` slot) gains a small **display-mode state machine**: `docked` (default) | `floating`. A new composable `useMediaViewerLayout()` (`src/composables/useMediaViewerLayout.js`) owns `{ mode, dockedHeight, float: { x, y, w, h } }`, persisted through the Plan 06 storage layer as a **global setting** (`mediaviewer.layout`, not per-network/buffer). Two small generic pieces do the pointer work: `useResizeHandle()` (drag a splitter) and `useDraggableWindow()` (move/resize a floating box); both use **Pointer Events + `setPointerCapture`** (works for mouse/touch/pen, Safari 14.1+ safe) and clamp to the `.kiwi-wrap` rect (never `position: fixed`, never escapes `.kiwi-wrap` so embedded mode stays isolated).

**Tech Stack:** Vue 3 `<script setup>`, Pointer Events, CSS (`position: absolute` inside `.kiwi-wrap`), Vitest, Playwright.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.1)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Preserve the `mediaviewer.show` / `mediaviewer.hide` events and their option shapes (`url`, `component`, `componentProps`, `iframe`) plus `kiwi-main-mediaviewer` class, for plugin compatibility. New behaviour is additive; plugins that never touch it must behave as before.
- Retain the `<script> 'kiwi public'; </script>` block on `MediaViewer.vue`.
- **Never remount the iframe/component when switching docked ↔ floating or while resizing/dragging.** Playing video / Embedly state must survive. Move the live element with `<Teleport>` (target swap) or keep a single instance and change only its wrapper's CSS; do NOT use `v-if` branches that render two `<MediaViewer>`s.
- No `position: fixed`; everything is clamped to `.kiwi-wrap`.
- Use `<KiwiIcon>` for new controls; all new classes are `kiwi-`-prefixed.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Dragging the splitter resizes the viewer smoothly (rAF-throttled, no layout thrash); chat `MessageList` stays pinned to bottom/scroll position correctly after resize.
- While dragging over an iframe, the iframe MUST NOT swallow pointer events (overlay shield during drag), or the drag sticks.
- Docked height is clamped: min ~120px, max = 80% of `.kiwi-wrap` height minus a minimum chat area (~160px + input). Replaces the old fixed `max-height: 70%`.
- Splitter is keyboard accessible: `role="separator"` `aria-orientation="horizontal"` `aria-valuenow/min/max`, focusable, ArrowUp/ArrowDown (±16px, Shift ±64px), Home/End, double-click resets to default.
- Pop-out window can be moved by dragging its title bar, resized from corner/edges (min 240×160), never leaves `.kiwi-wrap` (re-clamped on `.kiwi-wrap` resize via the Plan 11 `ResizeObserver`), and has focus/stacking above chat but below modals/menus.
- Popping out then docking back keeps the same media playing without reload.
- On narrow containers (`containerSize` `xs`, ≤ 560px) floating mode is not offered/forced off (docked, full width) because a floating window would cover the chat; the splitter remains available.
- Embedded mode (`layout.mode === 'embedded'`): works inside the host container, no document-level listeners left behind after `kiwi.unmount()`.
- Touch: drag handles have ≥ 24px hit area; `touch-action: none` on handles only.
- `prefers-reduced-motion` respected (no animated dock/undock transition).
- Persisted layout restored on reload and re-clamped if the viewport/container shrank.

---

### Task 1: Layout State Composable & Pointer Primitives

**Files:**
- Create: `src/composables/useMediaViewerLayout.js`
- Create: `src/composables/usePointerDrag.js` (shared low-level pointer-capture + rAF helper, with automatic cleanup in `onBeforeUnmount`)
- Create: `tests/unit/MediaViewerLayout.spec.js`
- Modify: `src/composables/index.js` (export if an index exists after Plan 05)
- Modify: `src/res/configTemplates.js` (add `mediaviewer` defaults: `defaultMode: 'docked'`, `dockedHeight: 320`, `float: { w: 420, h: 280 }`, `allowPopout: true`, `persistLayout: true`)

**Interfaces:**
- Consumes: `useState`, `useLayout` (Plan 05/11), Plan 06 global-settings persistence.
- Produces:
  - `useMediaViewerLayout(wrapEl)` → `{ mode, dockedHeight, floatRect, setDockedHeight(px), resetDockedHeight(), popOut(), dock(), toggleMode(), moveFloat(x,y), resizeFloat(w,h), clampToWrap() }` with pure clamp helpers exported separately (`clampDockedHeight`, `clampFloatRect`) for unit tests.
  - `usePointerDrag({ onStart, onMove, onEnd })` → `{ onPointerdown }` handler using `setPointerCapture`, `pointermove` coalesced via `requestAnimationFrame`, ends on `pointerup` / `pointercancel` / `lostpointercapture` / `Escape`.

- [ ] **Step 1: Write failing unit tests** for `clampDockedHeight`, `clampFloatRect` (min sizes, stays inside wrap, wrap shrink re-clamp), `popOut`/`dock` transitions, forced-docked on `xs`, and persistence round-trip.
- [ ] **Step 2: Implement `usePointerDrag.js` and `useMediaViewerLayout.js`**; add config defaults.
- [ ] **Step 3: Run `yarn test:unit -- MediaViewerLayout`** (defer full-suite fixes to end of plan).

---

### Task 2: Resizable Docked Split

**Files:**
- Modify: `src/components/App.vue` (render a splitter between the viewer and `Container`; drive viewer height from `dockedHeight`; remove fixed `max-height: 70%` rule; keep `.kiwi-main-mediaviewer` class)
- Create: `src/components/MediaViewerSplitter.vue` (`<script setup>`; `role="separator"`, pointer + keyboard + double-click reset)
- Modify: `src/components/MediaViewer.vue` (accept `fill` / `layoutMode` props; in docked mode its content area fills the given height; add pop-out button next to the existing close/pin controls)

**Interfaces:**
- Consumes: `useMediaViewerLayout`, `usePointerDrag`, `<KiwiIcon>`.
- Produces: `<MediaViewerSplitter @resize="setDockedHeight" @reset="resetDockedHeight" />`; CSS custom property `--kiwi-mediaviewer-height` set on the viewer wrapper. Add `drag shield` overlay (`.kiwi-mediaviewer-shield`) shown only while dragging so iframes don't capture the pointer.

- [ ] **Step 1: Add splitter component and wire into `App.vue`** (viewer wrapper gets `style="height: var(--kiwi-mediaviewer-height)"`, `flex: 0 0 auto`).
- [ ] **Step 2: Add drag shield + `cursor: row-resize` / `user-select: none` on `.kiwi-wrap` while dragging** (class toggled, removed on end/unmount).
- [ ] **Step 3: Component test** (`tests/unit/MediaViewerSplitter.spec.js`): pointer drag emits clamped heights, ArrowUp/Down/Home/End/Shift behavior, double-click reset, listeners cleaned on unmount.

---

### Task 3: Pop-Out Floating Window

**Files:**
- Create: `src/components/MediaViewerWindow.vue` (`<script setup>`; floating frame: title bar with drag, dock-back + close buttons, 8-direction resize handles or at minimum bottom-right + left/right/bottom edges)
- Modify: `src/components/App.vue` (host element for the single live viewer; swap between docked slot target and floating frame via `<Teleport :to="targetEl">` keyed on mode so the component instance is preserved)
- Modify: `src/components/MediaViewer.vue` (pop-out ⇄ dock toggle button with `KiwiIcon` names added to the Plan 04 icon scanner hints, e.g. `// svg-icons: up-right-from-square, window-restore, window-minimize`)

**Interfaces:**
- Consumes: `useMediaViewerLayout`, `usePointerDrag`, `useLayout().containerSize`.
- Produces: floating frame `position: absolute` inside `.kiwi-wrap` with `transform: translate3d(x, y, 0)` for moves (no layout reflow), `z-index` above `.kiwi-workspace` but below `.kiwi-statebrowser` drawer / modals / popups. Title bar double-click toggles dock. `Escape` while the window has focus does NOT close it (only the explicit close button does); `Alt+Shift+M` optional toggle is out of scope.

- [ ] **Step 1: Build `MediaViewerWindow.vue`** with title-bar drag, resize handles, focus ring, `role="dialog"` `aria-label` (non-modal, `aria-modal="false"`).
- [ ] **Step 2: Move the single viewer instance between dock and window via Teleport** and verify via unit test that `mounted` runs once across `docked → floating → docked`.
- [ ] **Step 3: Re-clamp on `.kiwi-wrap` resize** and force `docked` when container becomes `xs`; restore the floating rect when it grows again.
- [ ] **Step 4: Chat reclaims the space** when floating (viewer wrapper collapses to 0 height; splitter hidden) and shows a small "docked viewer placeholder" only if needed (not required).

---

### Task 4: Persistence, Plugin Compatibility & Verification Gate

**Files:**
- Modify: `src/composables/useMediaViewerLayout.js` (debounced save of `{ mode, dockedHeight, floatRect }` via Plan 06 global settings; restore + re-clamp on init)
- Create: `tests/e2e/mediaviewer-layout.spec.js`
- Modify: `plans2/plan-memory.md` (append "Plan 15b → later" notes: new composables, config keys, component names)
- Modify: `plans2/00-design-overview.md` (plan table row — already added)

- [ ] **Step 1: Hook up persistence** and test reload-restores-layout (unit with mocked storage).
- [ ] **Step 2: Playwright E2E** (Chromium + WebKit): open a media URL → drag splitter, assert viewer height changed and chat shrank; reload, assert persisted; pop out → assert floating window inside `.kiwi-wrap` bounds, drag it, resize it, dock back; assert the same `<iframe>` element node (tagged via `data-test-id` / `window.__nodeMarker`) survives each transition; narrow viewport (≤ 560px) hides pop-out; 320px embedded host stays contained with zero `position: fixed` descendants.
- [ ] **Step 3: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 4: Commit**
  - Commit Plan 15b changes on `vue3-20261119` (`feat(ui): resizable MediaViewer split and pop-out floating window`).
