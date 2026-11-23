# Plan 16: `virtua` MessageList, 4 Unified Message Layouts & IRCv3 Message UI

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign `MessageList.vue` onto `virtua` (`VList` with reverse/shift scroll anchoring and Plan 15's Persistent Embed Pool), replace the 3 duplicated message layout components with a single unified `MessageRow` architecture supporting all 4 layouts (`modern`, `compact`, `stream`, `bubbles`), and wire full IRCv3 message UI (replies, reactions, redaction, bot badges, pending/failed indicators, netsplit summaries).

**Architecture:** Decompose the 1,174-line `MessageList.vue` into focused composables (`useMessageCopy.js`, `useMessageScroll.js`, `useFlatMessageItems.js`) + `MessageList.vue` hosting `VList` (`:shift="isPrepending"`) and `<EmbedPoolHost>`. Build `src/components/messages/` containing shared primitives (`MessageRow.vue`, `MessageBody.vue`, `MessageReplyHeader.vue`, `MessageReactions.vue`, `MessageActions.vue`, `MessageNetsplit.vue`) driven by a clean `layout` prop (`'modern' | 'compact' | 'stream' | 'bubbles'`), eliminating `:ml="thisMl"` parent-instance coupling completely. Retire `MessageListMessageModern.vue`, `MessageListMessageCompact.vue`, and `MessageListMessageInline.vue`.

**Tech Stack:** `virtua` (`VList`), Vue 3 `<script setup>`, Plan 15 Embed Pool, Plan 07–08 IRCv3 state, Plan 04 `<KiwiIcon>`, Playwright E2E.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.1, §5.2, §6)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on `MessageList.vue` and `MessageRow.vue`.
- Preserve plugin message hooks: `message.template`, `message.bodyTemplate`, `message.render()`, `message.prestyle`, `message.poststyle`, `message.blocks`, `messagelist.scrollto`, and `MessageInfo` (`message_info` plugins).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- **Nick-column hook for Plan 16b:** In `compact` (and any layout that renders a nick column) the nick cell MUST take its width ONLY from the CSS custom property `--kiwi-nick-col-width` set on the `MessageList` root (default `clamp(6ch, 14ch, 24ch)`-style value, with `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` and a full-nick `title`), never from per-row content measurement or per-row inline widths — virtualized rows mount/unmount, so a single shared variable is the only way every row aligns. Collapses to inline `<nick>` at `containerSize` `xs`. Plan 16b adds the drag-to-resize UI on top.
- **Scroll-to-bottom & chathistory prepend anchoring:** Auto-scroll sticks to bottom when within 60px of end (even as embeds/images resize); scrolling up pauses auto-scroll and pauses message trimming; prepending older chathistory sets `:shift="true"` on `VList` so the user's visible message does NOT jump!
- **Embedly state preservation in real browser:** Scrolling 100+ messages up past an inline `UrlEmbed` and scrolling back down MUST preserve the live Embedly/iframe DOM node intact (verified in Playwright E2E!).
- **All 4 layouts (`modern`, `compact`, `stream`, `bubbles`):** Switching layouts live updates cleanly; legacy config value `'inline'` maps gracefully to `'compact'`; `stream` excels at 280–360px embedded widths; `bubbles` right-aligns own messages and left-aligns others cleanly.
- **IRCv3 message states:**
  - `replyTo`: renders clickable quote snippet header (resolving target message via `buffer.getMessageById(msgid)` with jump-to-message scroll + highlight flash).
  - `reactions`: renders interactive reaction chips (click to toggle `+draft/react` / `+draft/unreact`, tooltip with nicks).
  - `redacted`: hides original body & embed, displays muted localized redacted notice (with reason/actor tooltip per spec).
  - `pending` / `failed`: subtle opacity for pending `echo-message`, clear error indicator on `failed`.
  - `fromBot`: crisp `BOT` badge beside nickname.
- **Reliable cross-browser multi-message copy & Buffer `.txt` Export:**
  - Fix `useMessageCopy.js` to use the native `copy` event (`event.clipboardData.setData('text/plain', copyData)` + `event.preventDefault()`) with `navigator.clipboard.writeText` fallback (zero `document.execCommand('copy')` textarea hacks — works cleanly in Safari, Firefox, and Chrome!).
  - Add `src/libs/exportBuffer.js` (`'kiwi public'`) + `/export` command in `InputHandler.js` + header/sidebar export button: formats the entire buffer's messages (stripped of IRC control codes, with readable local/ISO timestamps, `<nick>`, `* nick action`, topic/traffic lines) and downloads `<network>-<buffer>-YYYY-MM-DD.txt` via `Blob` + `URL.createObjectURL`.
- **Prominent Scroll-to-Bottom button:** Whenever scrolled up past `BOTTOM_SCROLL_MARGIN`, render an accessible floating `.kiwi-messagelist-scrollbottom` button anchored above the input bar (showing new unread message count since scrolling up) that smoothly jumps to the latest message and re-enables auto-scroll.
- **Jump-to-id:** `buffer.scrollToMessage(id)` uses `vListRef.scrollToIndex(idx, { align: 'center' })` so it works even for off-screen virtualized messages!

---

### Task 1: Build Shared Message Primitives (`src/components/messages/`)

**Files:**
- Create: `src/components/messages/MessageBody.vue` (`<script setup>`)
- Create: `src/components/messages/MessageReplyHeader.vue` (`<script setup>`)
- Create: `src/components/messages/MessageReactions.vue` (`<script setup>`)
- Create: `src/components/messages/MessageActions.vue` (`<script setup>`)
- Create: `src/components/messages/MessageNetsplit.vue` (`<script setup>`)
- Create: `src/components/messages/MessageRow.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `Message`, `BufferState`, `UserAvatar`, `MessageInfo`, `MessageEmbedSlot` (Plan 15), `<KiwiIcon>`, `useState`, `useI18n`.
- Produces (`MessageRow.vue`):
  - Props: `buffer`, `message`, `idx`, `layout` (`'modern' | 'compact' | 'stream' | 'bubbles'`), `isRepeat`, `isHovered`, `isUnread`, `isInfoOpen`, `isBlurred`, `isSelected`, `shouldAutoEmbed`, `embedPool`.
  - Emits: `hover-nick`, `open-userbox`, `open-info`, `reply`, `react`, `redact`, `jump-to-message`, `click-message`, `dblclick-message`, `pin-embed`.
  - Renders all 4 layouts (`kiwi-messagelist-message--modern`, `--compact`, `--stream`, `--bubbles`) via clean **unscoped** semantic HTML + `<style lang="scss">` (`contain: layout style;` on rows, `min-width: 0` on flex/grid body columns, permanent `border-left: 3px solid transparent` so unread/selected never shift text horizontally, zero `translateX(20px)` selection shift, zero `overflow: hidden` clipping focus rings, zero `.kiwi-messagelist-nick:hover` width jump, CSS Grid `120px minmax(0, 1fr) auto` for `compact` with explicit column anchoring for `.kiwi-messagelist-body` and `grid-column: 2 / -1` for `.kiwi-messagelist-embed` — Safari 14.1+ safe with zero `:has()`, and `:focus-within` + touch visibility on `MessageActions` / hover timestamps).
  - Preserves plugin `message.template` / `message.bodyTemplate` support cleanly.

- [ ] **Step 1: Implement `MessageBody`, `MessageReplyHeader`, `MessageReactions`, `MessageActions`, `MessageNetsplit`, and `MessageRow`**

---

### Task 2: Rewrite `MessageList.vue` on `virtua` + Retire Legacy 3 Layout Components

**Files:**
- Create: `src/composables/useFlatMessageItems.js`
- Create: `src/composables/useMessageCopy.js`
- Modify: `src/components/MessageList.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Delete: `src/components/MessageListMessageModern.vue`
- Delete: `src/components/MessageListMessageCompact.vue`
- Delete: `src/components/MessageListMessageInline.vue`
- Modify: `src/res/configTemplates.js` (update `irc` template `messageLayout: 'compact'`)

**Interfaces:**
- Consumes: `virtua/vue` (`VList`), `createEmbedPool` + `<EmbedPoolHost>` (Plan 15), `MessageRow` (Task 1), `LoadingAnimation`, `BufferKey`.
- Produces (`MessageList.vue`):
  - Virtualized message stream handling 10,000+ messages smoothly.
  - Prepends chathistory with `:shift="true"` (and auto-requests scrollback or shows clean load-more button at top).
  - Provides "Jump to latest" floating pill when user is scrolled up and new messages arrive.
  - Connects `MessageActions` → `state.$emit('input.reply', ...)` (Plan 13 `ReplyBanner`), `buffer.reactToMessage(...)`, `buffer.redactMessage(...)`, and `MessageInfo`.
  - Maps legacy `messageLayout: 'inline'` transparently to `'compact'`.

- [ ] **Step 1: Implement `useFlatMessageItems.js` and `useMessageCopy.js`**
- [ ] **Step 2: Rewrite `MessageList.vue` using `VList` + `EmbedPoolHost` + `MessageRow`**
- [ ] **Step 3: Delete `MessageListMessageModern.vue`, `MessageListMessageCompact.vue`, `MessageListMessageInline.vue`**

---

### Task 3: Add Virtual Scroll, Embedly Preservation & IRCv3 Message E2E Tests + Verification

**Files:**
- Create: `tests/e2e/messagelist-virtua-embeds.spec.js`
- Modify: `tests/unit/MessageList.spec.js` & `tests/unit/PerformanceBenchmarks.spec.js` (update for `MessageRow` + `virtua`)

- [ ] **Step 1: Write `tests/e2e/messagelist-virtua-embeds.spec.js`**
  - Flood 500 messages via mock IRC server, verify only a small bounded window of `.kiwi-messagelist-item` DOM nodes is mounted (`< 80`).
  - Open an inline iframe/stubbed Embedly embed on message #10, scroll all the way to message #500 (unmounting row #10), scroll back to #10, and assert the embed's JS/DOM identity counter did NOT reload/reset!
  - Switch between all 4 layouts (`modern`, `compact`, `stream`, `bubbles`) and verify rendering + IRCv3 reply, reaction chip toggle, and redaction.
- [ ] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 3: Commit**
  - Commit Plan 16 changes on `vue3-20261119` (`feat(messagelist): virtualize MessageList with virtua, Persistent Embed Pool, 4 unified layouts, and IRCv3 UI`).
