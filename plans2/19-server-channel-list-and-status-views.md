# Plan 19: Redesign Server, Virtualized Channel List & Connection Status Views

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign and migrate to `<script setup>` all server-level, channel-discovery, and connection/loading/error views (`ServerView`, `ChannelList` virtualized with `virtua` for 10,000+ channels, `BufferKey`, `NotConnected`, `LoadingAnimation`, `Captcha`, `StartupError`).

**Architecture:** Replace `ChannelList.vue`'s unvirtualized pagination/table rendering with a fast `virtua` (`VList`) searchable/sortable directory capable of filtering 10,000+ IRC channels smoothly without lag. Modernize `ServerView.vue` (preserving `serverViewPlugins` tabs), `BufferKey.vue`, `NotConnected.vue`, `Captcha.vue`, `StartupError.vue`, and replace `LoadingAnimation.vue`'s heavy canvas loop with a crisp, GPU-friendly CSS/SVG animation (respecting `prefers-reduced-motion`).

**Tech Stack:** Vue 3 `<script setup>`, `virtua` (`VList`), Plan 04 `<KiwiIcon>`, Plan 05 composables, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.1, §5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on public SFCs (`ServerView`, `ChannelList`, `BufferKey`, `NotConnected`, `LoadingAnimation`, `Captcha`, `StartupError`).
- Preserve `serverViewPlugins` (`addTab('server', ...)`) and `server.tab.show` event handling.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `ChannelList.vue` with 10,000+ channels (`network.channel_list` is `markRaw`): debounced search + sorting by users/name MUST stay sub-frame under `VList` without triggering Vue proxy wrapping on channel objects.
- `LoadingAnimation.vue`: MUST respect `@media (prefers-reduced-motion: reduce)` and require zero `<canvas>` context (also removes jsdom canvas mock dependency!).
- `NotConnected.vue` & `BufferKey.vue`: MUST remain clear and usable inside narrow 320px embedded containers.
- `Captcha.vue` (**Fix reconnect CAPTCHA bugs**):
  - Mount a network-aware `Captcha.vue` at the app shell level (`App.vue`, alongside startup screens) so `irc.raw.CAPTCHA NEEDED` is handled during **both** initial connect AND mid-session reconnects (previously unmounted after startup!).
  - Clear `captchaResponse` immediately after sending `CAPTCHA <response>` AND on `socket close` / `disconnected` so expired tokens are never resent on reconnect!
  - Track the rendered widget ID (`widgetId`) and cleanly call `.remove(widgetId)` / `.reset(widgetId)` and clear the container DOM before re-rendering on subsequent reconnect challenges (supporting reCAPTCHA, Turnstile, and hCaptcha).
- `ServerView.vue` / `ContainerHeader.vue`: provide an explicit **Disconnect** button when `network.state === 'connected'` or `'connecting'` (sending `QUIT` cleanly while keeping the network and its buffers intact) alongside Connect when disconnected.
- `StartupError.vue`: MUST render cleanly even if `ThemeManager` or `i18next` failed before app startup (relying on bundled Default fallback tokens in `src/styles/main.scss`).

---

### Task 1: Redesign `ServerView.vue` & Virtualize `ChannelList.vue` with `virtua`

**Files:**
- Modify: `src/components/ServerView.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/ChannelList.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`, using `VList` from `virtua/vue`)

**Interfaces:**
- Consumes: `virtua/vue` (`VList`), `TabbedView`, `TabbedTab`, `MessageList`, `NetworkSettings`, `GlobalApi.singleton().serverViewPlugins`, `src/helpers/utils.js` (`debounce`), `<KiwiIcon>`, `useState`, `useListener`, `useI18n`.
- Produces: Clean tabbed server view + high-performance virtualized channel directory with instant search, sort toggle (users / name), optional mode pills (`showChanlistModes`), formatted IRC topics, and one-click join.

- [ ] **Step 1: Rewrite `ServerView.vue` and virtualized `ChannelList.vue` in `<script setup>`**

---

### Task 2: Redesign `BufferKey`, `NotConnected`, `LoadingAnimation`, `Captcha`, & `StartupError`

**Files:**
- Modify: `src/components/BufferKey.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/NotConnected.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/LoadingAnimation.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/Captcha.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/StartupError.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Produces: Clean, token-styled status/overlay components using `<KiwiIcon>`, accessible alerts (`role="alert"` / `role="status"`), and reduced-motion-safe `LoadingAnimation`.

- [ ] **Step 1: Rewrite `BufferKey.vue`, `NotConnected.vue`, `LoadingAnimation.vue`, `Captcha.vue`, and `StartupError.vue` in `<script setup>`**

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 19 changes on `vue3-20261119` (`feat(ui): redesign ServerView, virtualized ChannelList, and status views in Composition API`).
