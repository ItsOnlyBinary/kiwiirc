# Plan 13: Redesign `IrcInput`, `ControlInput`, `ReplyBanner`, `SelfUser` & `TypingUsersList`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Wire the Plan 12 headless Lexical IRC engine into a redesigned `<script setup>` `IrcInput.vue`, decompose the 1,080-line `ControlInput.vue` into clean composables + subcomponents, add the IRCv3 `+reply` composer banner (`ReplyBanner.vue`), and modernize `SelfUser.vue` and `TypingUsersList.vue`.

**Architecture:** `IrcInput.vue` mounts `createIrcEditor()` onto a clean editable element, handles keyboard/paste/drop/IME/mobile input cleanly without `document.execCommand`, tracks active formatting state (`activeFormat`, `activeFg`, `activeBg`) reactively for toolbars, and exposes the complete imperative `defineExpose` API (`insertText`, `insertEmoji`, `setColour`, `setBackgroundColour`, `toggleBold`/`Italic`/`Underline`/`Strikethrough`/`Monospace`, `resetStyles`, `buildIrcText`, `getRawText`, `getCurrentWord`, `setCurrentWord`, `getCaretIdx`, `selectionToEnd`, `setValue`, `getValue`, `reset`, `focus`). `ControlInput.vue` delegates history/typing/autocomplete triggers to clean composables, integrates `ReplyBanner.vue` (sending `+reply` tags), preserves `controlInputPlugins` (`addUi('input')`), and adapts cleanly via `.kiwi-wrap--size-*` container classes down to narrow embedded widths.

**Tech Stack:** Vue 3 `<script setup>`, Plan 12 `src/libs/irc-input/`, Plan 04 `<KiwiIcon>`, Plan 09 `--kiwi-*` tokens, Playwright E2E.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.2, §5.1, §6)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on `IrcInput.vue`, `ControlInput.vue`, `SelfUser.vue`, `TypingUsersList.vue`.
- Remove `htmlparser2` dependency if no other file in `src/` imports it (verify with grep!).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- History storage (`input_history`) now stores **serialized IRC text** (not raw browser `innerHTML`!) so recalling a formatted message with `ArrowUp` restores exact IRC styles via `parseIrcToLines()` cleanly across browsers.
- `Shift+Enter` / `Alt+Enter` inserts a clean `IrcLineNode` newline; plain `Enter` submits the message; `Ctrl/Cmd+B/I/U/K` toggles bold/italic/underline/colour picker; `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` triggers Lexical undo/redo.
- Pasting files/images does NOT interfere with plugins listening to `buffer.paste` (e.g. file upload plugins).
- Dragging an emoji from `MessageList` (`img.kiwi-messagelist-emoji`) inserts an `IrcEmojiNode` at drop position.
- Mobile IME composition (`compositionstart`/`compositionend`) MUST NOT prematurely trigger ASCII emoji replacement or submit.

---

### Task 1: Rewrite `IrcInput.vue` on Top of Plan 12 Lexical Core

**Files:**
- Modify: `src/components/utils/IrcInput.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `package.json` (remove `htmlparser2` if zero remaining imports in `src/`)

**Interfaces:**
- Consumes: `src/libs/irc-input/` (`createIrcEditor`, `serializeEditorStateToIrc`, `parseIrcToLines`, `parseHtmlToLines`).
- Produces (`IrcInput.vue`):
  - Props: `placeholder`, `disabled`
  - Emits: `input`, `keydown`, `keyup`, `click`, `focus`, `blur`, `format-change` (`{ format, fg, bg }`)
  - `defineExpose`: `insertText`, `insertEmoji`, `addImg` (thin alias to `insertEmoji` for plugin compatibility), `setColour`, `setBackgroundColour`, `toggleBold`, `toggleItalic`, `toggleUnderline`, `toggleStrikethrough`, `toggleMonospace`, `resetStyles`, `buildIrcText`, `getRawText`, `getCurrentWord`, `setCurrentWord`, `getCaretIdx`, `selectionToEnd`, `setValue`, `getValue`, `reset`, `focus`, `activeStyles`.

- [ ] **Step 1: Rewrite `src/components/utils/IrcInput.vue` using `createIrcEditor()`**
  - Handle paste (HTML/IRC/plain text via `parseHtmlToLines`/`parseIrcToLines`; ignore `Files`/`image` clipboard types so upload plugins handle them).
  - Handle drag-and-drop of `.kiwi-messagelist-emoji` images.
  - Handle `defaultColour` / `defaultBgColour` persistence across message sends when user picks a default colour on empty input.
  - Style cleanly with `--kiwi-*` tokens in unscoped `<style lang="scss">`.
- [ ] **Step 2: Check if `htmlparser2` has any remaining references in `src/` and remove from `package.json` if unused**

---

### Task 2: Redesign `ControlInput.vue`, `ReplyBanner.vue`, `SelfUser.vue`, & `TypingUsersList.vue`

**Files:**
- Create: `src/components/ReplyBanner.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Create: `src/composables/useInputHistory.js`
- Create: `src/composables/useTypingNotifier.js`
- Modify: `src/components/ControlInput.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/SelfUser.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/TypingUsersList.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `IrcInput.vue`, `useState`, `useListener`, `useTimer`, `useI18n`, `<KiwiIcon>`, `GlobalApi.singleton().controlInputPlugins`.
- Produces:
  - `ReplyBanner.vue`: listens to `input.reply` (`{ buffer, message }`) / clears on `Escape`, cancel button, buffer switch, or submit; attaches `tags['+reply'] = replyTarget.msgid` when submitting via `BufferState.replyToMessage()` or `input.raw` context!
  - `ControlInput.vue`: clean composer bar with nick/self-user button (hidden in ultra-narrow embedded mode when space is tight), `TypingUsersList`, `ReplyBanner`, `AutoComplete`, command-space warning banner, `IrcInput`, send button, and zero-overflow responsive tools menu (folding formatting/emoji/plugin buttons cleanly into an accessible expandable popover on mobile/narrow widths so no button is ever clipped off-screen).
  - `SelfUser.vue` & `TypingUsersList.vue`: modernized `<script setup>` + `--kiwi-*` tokens + accessible labels; `SelfUser.vue` also includes a compact **SASL Account Login** form when the server supports `sasl` cap and the user is not yet logged in (calling Plan 07's post-connect `ircClient.saslAuth(account, password)`).

- [ ] **Step 1: Extract `useInputHistory.js` and `useTypingNotifier.js` composables**
- [ ] **Step 2: Create `ReplyBanner.vue` and redesign `ControlInput.vue`, `SelfUser.vue`, and `TypingUsersList.vue`**

---

### Task 3: Add Lexical Input E2E Test + End-of-Plan Verification

**Files:**
- Create: `tests/e2e/lexical-input.spec.js`
- Modify: `tests/unit/UtilsComponents.spec.js` & `tests/unit/ComponentRegressions.spec.js` (update `IrcInput`/`ControlInput` assertions for Lexical implementation)

- [ ] **Step 1: Write `tests/e2e/lexical-input.spec.js`**
  - Verify typing formatted text (Ctrl+B bold, foreground + background colour, Shift+Enter newline, emoji insertion, ArrowUp history recall) sends optimal IRC control codes over the mock IRC WebSocket server.
- [ ] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 3: Commit**
  - Commit Plan 13 changes on `vue3-20261119` (`feat(input): redesign IrcInput on Lexical core, ControlInput, ReplyBanner, SelfUser, and TypingUsersList`).
