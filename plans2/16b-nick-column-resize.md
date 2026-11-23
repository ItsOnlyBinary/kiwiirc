# Plan 16b: Resizable Nick Column for the `compact` Message Layout

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every step.

**Goal:** In the `compact` (traditional IRC) layout, show nicks in an aligned column at the start of each message with a maximum width (long nicks truncate with ellipsis), and let the user drag to resize that column. The width is persisted.

**Why a separate plan, tightly coupled to Plan 16:** The *structure* (single shared `--kiwi-nick-col-width` variable consumed by every row's nick cell) is a Review Focus requirement inside Plan 16, because it affects `MessageRow.vue` markup in a virtualized list. Everything else — the drag handle, persistence, auto-fit, settings — is isolated here so Plan 16 stays within its usage window. Runs after Plan 16 (and reuses `usePointerDrag` from Plan 15b if already built; otherwise create it here and have 15b consume it).

**Architecture:** One CSS variable on the `MessageList` root drives all rows (no per-row measurement, no re-render of rows while dragging — only a style update on one element). A `NickColumnResizer.vue` handle sits in a slim sticky header strip at the top of the list (or on the boundary line of the column, visible on hover/focus). `useNickColumn()` composable (`src/composables/useNickColumn.js`) owns `{ width, min, max, setWidth, reset, autoFit }`, persisted as a global setting `messageList.nickColumnWidth` (optionally per-buffer override later; out of scope).

**Tech Stack:** Vue 3 `<script setup>`, Pointer Events (`setPointerCapture`), CSS custom properties, Vitest, Playwright.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.2)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Only the `compact` layout shows the column (and any future layout that opts in via a `hasNickColumn` flag on its layout descriptor). `modern`, `stream`, `bubbles` are untouched.
- Preserve plugin hooks (`message.template`, `message.prestyle`, etc.) and nick colouring / mode prefix (`@`, `+`) rendering; the prefix is part of the column.
- Do NOT write per-row inline widths; width comes only from `--kiwi-nick-col-width`.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Dragging updates a single CSS variable (rAF-throttled); no row re-renders, no `virtua` re-measure storms. Row heights stay stable (nick cell never wraps: `white-space: nowrap`).
- Width clamped: min ~8ch, max `min(40ch, 50% of list width)`; default ~14ch. Config default and bounds under `layout.nickColumn: { width, min, max, resizable }` (`resizable: false` hides the handle).
- Truncated nicks show ellipsis and full nick in `title`; copy-to-clipboard (Plan 16 `useMessageCopy`) still copies the **full** nick, not the truncated text.
- Non-message rows (joins/parts/topic/actions/notices): actions (`* nick does X`) place `*` and nick in the column; status/traffic lines span the body area with a consistent left indent, aligned to the message text, not the column.
- Handle is keyboard accessible: `role="separator"` `aria-orientation="vertical"` `aria-valuenow/min/max`, focusable, ArrowLeft/Right ±1ch (Shift ±4ch), Home/End = min/max, double-click = reset/auto-fit to the longest visible nick (bounded by max).
- RTL-safe via logical properties (`inline-size`, `margin-inline`).
- Collapses to inline `<nick>` at `containerSize` `xs` (≤ 560px) with handle hidden; width restored when widened again.
- Drag shield not needed (no iframes in the strip) but pointer capture must end on `pointercancel`/`lostpointercapture`; listeners cleaned on unmount (embedded `kiwi.unmount()`).
- Persisted width restored on reload and re-clamped to current bounds; changing font size scales `ch`-based defaults correctly (store in `ch`, not px, unless user dragged precisely — store `ch` with 0.5 precision).
- Scroll anchoring: resizing never shifts the user's scroll position (row heights don't change as width changes).

---

### Task 1: `useNickColumn` Composable & Config

**Files:**
- Create: `src/composables/useNickColumn.js`
- Create: `tests/unit/NickColumn.spec.js`
- Modify: `src/res/configTemplates.js` (add `layout.nickColumn` defaults)

**Interfaces:**
- Produces: `useNickColumn(listEl)` → `{ width (ch), min, max, setWidth(ch), reset(), autoFit(nicks), style }` where `style` is `{ '--kiwi-nick-col-width': '14ch' }` bound on the `MessageList` root; pure `clampNickWidth(ch, min, max, listPx, chPx)` exported for tests.

- [ ] **Step 1: Write failing tests** (clamp bounds, reset, autoFit longest-nick bounded by max, persistence round trip via mocked Plan 06 global settings).
- [ ] **Step 2: Implement composable + config defaults.**

---

### Task 2: Resizer UI & `compact` Row Integration

**Files:**
- Create: `src/components/messages/NickColumnResizer.vue`
- Modify: `src/components/messages/MessageList.vue` (bind style var on root; render resizer only when layout is `compact` and not `xs`)
- Modify: `src/components/messages/MessageRow.vue` (nick cell `inline-size: var(--kiwi-nick-col-width)`, ellipsis, `title`)
- Modify: `src/styles/` compact layout SCSS (column, handle hover/focus/active styles via tokens; `cursor: col-resize`, `touch-action: none` on handle only, ≥ 24px hit area)

- [ ] **Step 1: Build `NickColumnResizer.vue`** (pointer + keyboard + double-click auto-fit).
- [ ] **Step 2: Wire into `MessageList` / `MessageRow`** per the Plan 16 `--kiwi-nick-col-width` contract.
- [ ] **Step 3: Component tests** (drag emits clamped width, keyboard, double-click, cleanup, hidden on `xs`/non-compact).

---

### Task 3: Settings, Verification Gate

**Files:**
- Modify: `src/components/settings/AppSettings.vue` (Plan 20: "Reset nick column width" button + optional numeric width when `compact` selected)
- Create: `tests/e2e/nick-column.spec.js`
- Modify: `plans2/plan-memory.md` (append Plan 16b notes)

- [ ] **Step 1: Playwright E2E:** in `compact`, send messages from short and very long nicks → column aligned and long nick truncated; drag handle → all visible rows realign; reload → width persists; scroll 500 messages and back → alignment retained; switch to `modern` → no column; 320px embed → inline nick.
- [ ] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 3: Commit**
  - Commit Plan 16b changes on `vue3-20261119` (`feat(messagelist): resizable nick column for compact layout`).
