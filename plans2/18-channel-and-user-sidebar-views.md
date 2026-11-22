# Plan 18: Redesign Channel & User Sidebar Views

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Redesign and migrate to `<script setup>` all right-sidebar channel/user inspection & moderation components (`UserBox`, `ChannelInfo`, `ChannelBanlist`, `ChannelInvitelist`, `SidebarAboutBuffer`, `SidebarSectionSettings`, `MessageInfo`, `AwayStatusIndicator`, `TypingStatusIndicator`) using `--kiwi-*` semantic tokens and `<KiwiIcon>`.

**Architecture:** Break the 645-line `UserBox.vue` into clean composable/sections (profile header with bot/account/away badges, WHOIS panel, op moderation controls, and plugin slots), replace legacy table/form CSS across `ChannelInfo`/`ChannelBanlist`/`ChannelInvitelist`, and preserve all plugin injection points (`userboxButtonPlugins`, `userboxInfoPlugins`, `userboxWhoisPlugins`, `aboutBufferPlugins`, `sideBarPlugins`, `messageInfoPlugins`).

**Tech Stack:** Vue 3 `<script setup>`, Plan 04 `<KiwiIcon>`, Plan 05 composables, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.1, §5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on every component previously marked `'kiwi public'`.
- Preserve all 6 plugin UI/tab slots touched here (`userbox_button`, `userbox_info`, `userbox_whois`, `about_buffer`, `channel` tab, `message_info`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `UserBox.vue`: display IRCv3 `user.account`, `user.isBot` badge, and WHOIS `bot`/`secure`/`operator` indicators cleanly; op controls (mode dropdown, kick, ban, kickban) MUST only render when `buffer.isUserAnOp(ourNick)` and `!isSelf`, MUST use `color: var(--kiwi-text-on-accent)` (never `--kiwi-bg-surface`, which turns dark-on-colored in dark themes!), and MUST remove legacy orphan `left/right/bottom: 40px` mobile positioning rules.
- `ChannelInfo.vue`: topic editing MUST still send raw `TOPIC <channel> :` when clearing a topic (preserving `IrcClient.js`'s trailing colon rule!).
- `ChannelBanlist.vue` & `ChannelInvitelist.vue`: refreshing ban/invite lists MUST handle empty states, non-op read-only states, and narrow sidebar widths cleanly without horizontal overflow.
- `MessageInfo.vue`: MUST also expose quick actions for IRCv3 `+reply` and `REDACT` (when supported) alongside private reply, URL preview links, op kick/ban, and `messageInfoPlugins`.
- `AwayStatusIndicator.vue` & `TypingStatusIndicator.vue`: keep ultra-lightweight (rendered inside hot nicklist & message list rows).

---

### Task 1: Redesign `UserBox.vue`, `AwayStatusIndicator.vue`, & `TypingStatusIndicator.vue`

**Files:**
- Modify: `src/components/UserBox.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/AwayStatusIndicator.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/TypingStatusIndicator.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `UserAvatar`, `GlobalApi.singleton().userbox{Button,Info,Whois}Plugins`, `<KiwiIcon>`, `useState`, `useI18n`.
- Produces: Clean profile card with avatar, nick + mode + bot/account badges, formatted realname, actions, ignore toggle, op actions, and structured WHOIS grid styled with `--kiwi-*` tokens.

- [ ] **Step 1: Rewrite `UserBox.vue`, `AwayStatusIndicator.vue`, and `TypingStatusIndicator.vue` in `<script setup>`**

---

### Task 2: Redesign `ChannelInfo`, `ChannelBanlist`, `ChannelInvitelist`, `SidebarAboutBuffer`, `SidebarSectionSettings`, & `MessageInfo`

**Files:**
- Modify: `src/components/ChannelInfo.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/ChannelBanlist.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/ChannelInvitelist.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/SidebarAboutBuffer.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/SidebarSectionSettings.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/MessageInfo.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Consumes: `TabbedView`, `TabbedTab`, `InputPrompt`, `GlobalApi.singleton().{aboutBufferPlugins,sideBarPlugins,messageInfoPlugins}`, `<KiwiIcon>`, `useState`, `useI18n`.
- Produces: Cohesive sidebar cards/tabs styled strictly with `--kiwi-*` tokens in unscoped `<style lang="scss">`.

- [ ] **Step 1: Rewrite `ChannelInfo.vue`, `ChannelBanlist.vue`, and `ChannelInvitelist.vue` in `<script setup>`**
- [ ] **Step 2: Rewrite `SidebarAboutBuffer.vue`, `SidebarSectionSettings.vue`, and `MessageInfo.vue` in `<script setup>`**

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 18 changes on `vue3-20261119` (`feat(ui): redesign channel and user sidebar views in Composition API`).
