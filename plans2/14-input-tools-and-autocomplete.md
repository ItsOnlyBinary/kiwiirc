# Plan 14: Redesign Input Tools (`TextStyle`, `Emoji`, `EmojiProvider`) & `AutoComplete`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign the input toolbar drawers and autocomplete (`TextStyle.vue`, `Emoji.vue`, `EmojiProvider.js`, and `AutoComplete.vue`) in `<script setup>` to expose full IRC rich-text controls (bold, italic, underline, strikethrough, monospace, foreground + background mIRC 0–99 colours), clean keyboard/touch-friendly emoji insertion, and fast accessible autocomplete.

**Architecture:** Upgrade `TextStyle.vue` from a basic 16-swatch foreground-only strip into a compact, accessible formatting bar with active-state toggle buttons (bold/italic/underline/strikethrough/monospace/reset) plus Foreground/Background tabs supporting standard 0–15 mIRC colours and an expandable 16–98 extended palette. Modernize `Emoji.vue` + `EmojiProvider.js` with search/filter and direct `ircinput.insertEmoji(...)` integration (removing `window.getComputedStyle` URL scraping hacks). Redesign `AutoComplete.vue` with crisp keyboard navigation, ARIA `listbox`/`option` semantics, and `<KiwiIcon>`.

**Tech Stack:** Vue 3 `<script setup>`, `src/helpers/IrcColours.js`, Plan 13 `IrcInput` API, Plan 04 `<KiwiIcon>`, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.2, §5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on `AutoComplete.vue`, `TextStyle.vue`, `Emoji.vue`, and `EmojiProvider.js`.
- Keep `.kiwi-*` class prefixes and author styles in unscoped `<style lang="scss">`.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Clicking formatting or colour swatches in `TextStyle.vue` MUST use `@mousedown.prevent` so focus & text selection inside Lexical `IrcInput` are NEVER lost when applying styles to selected text!
- `TextStyle.vue` MUST highlight currently active styles/colours at the caret (binding to `ircinput.activeStyles`).
- `Emoji.vue` MUST pass structured `{ ascii, code, url }` directly to `ircinput.insertEmoji(...)` (removing `getComputedStyle(target).backgroundImage` scraping).
- `AutoComplete.vue` MUST fit comfortably inside narrow 320px embedded containers without horizontal overflow and support mouse hover + keyboard `ArrowUp`/`ArrowDown`/`Tab`/`Enter`/`Escape`.
- `EmojiProvider.js` MUST stay fast in `MessageParser.js` hot loops (O(1) hash lookup).

---

### Task 1: Redesign `TextStyle.vue` (Format Toggles + FG/BG 0–99 Colour Picker)

**Files:**
- Modify: `src/components/inputtools/TextStyle.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `props.ircinput`, `src/helpers/IrcColours.js`, `<KiwiIcon>`, `useI18n`.
- Produces:
  - Format toolbar: Bold (`B`), Italic (`I`), Underline (`U`), Strikethrough (`S`), Monospace (`</>`), Clear Formatting (`ban` icon) with `aria-pressed` reflecting `ircinput.activeStyles`.
  - Mode switch: **Text (FG)** vs **Background (BG)** swatch selector + Reset colour (`99`).
  - Standard 16 mIRC swatches (0–15) visible immediately + toggleable compact grid for extended colours (16–98).
  - Compact popover layout using CSS Grid that adapts smoothly down to 300px embedded widths.

- [ ] **Step 1: Rewrite `src/components/inputtools/TextStyle.vue` in `<script setup>`**
  - Ensure every button/swatch uses `@mousedown.prevent` so Lexical keeps selection intact.

---

### Task 2: Redesign `Emoji.vue`, `EmojiProvider.js`, & `AutoComplete.vue`

**Files:**
- Modify: `src/libs/EmojiProvider.js`
- Modify: `src/components/inputtools/Emoji.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/AutoComplete.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Test: `tests/unit/InputTools.spec.js`

**Interfaces:**
- Consumes: `props.ircinput`, `useState`, `useI18n`, `<KiwiIcon>`.
- Produces:
  - `EmojiProvider.js`: clean cached lookup map + `getAllEmojis()`, `getEmojis(word)`, `matchEmoji(word)`, `blockToHtml(block, isSingle, showEmoticons)`.
  - `Emoji.vue`: clean CSS Grid emoji picker with quick filter input, accessible `<button type="button">` tiles (no `getComputedStyle` URL extraction!), inserting directly via `ircinput.insertEmoji(emoji)`.
  - `AutoComplete.vue`: `<script setup>` with `defineExpose({ handleOnKeyDown, selectCurrentItem })`, ARIA `role="listbox"` / `role="option"` / `aria-selected`, clean item badges for users/channels/commands/settings, and container-safe max-height scrolling.

- [ ] **Step 1: Clean up `EmojiProvider.js` and rewrite `Emoji.vue` in `<script setup>`**
- [ ] **Step 2: Rewrite `AutoComplete.vue` in `<script setup>`**
- [ ] **Step 3: Write `tests/unit/InputTools.spec.js`** covering FG/BG colour application, format toggle calls, emoji insertion, and `AutoComplete` keyboard cycling/selection.

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 14 changes on `vue3-20261119` (`feat(input): redesign TextStyle with fg/bg IRC colours, Emoji picker, and AutoComplete`).
