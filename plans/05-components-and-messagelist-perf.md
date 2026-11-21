# Phase 5 Implementation Plan: Feature SFCs, Functional Component Conversions & High-Performance `MessageList`

> **Master Plan:** [vue3-migration.md](./vue3-migration.md) | **Previous:** [Phase 4](./04-entrypoint-directives-mixins-i18n.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Migrate all remaining 57 non-MessageList SFCs and overhaul `MessageList.vue` + the 3 `<template functional>` `MessageListMessage*` layouts (removing `RemoveBeforeUpdate.js` & `Element.closest.js`, implementing flat `day.items` + valid `v-memo` directly on `v-for`, preserving `position: sticky`, and eliminating O(N²) `indexOf` loops).

**Exit Gate:** `yarn test:unit tests/unit/ComponentRegressions.spec.js tests/unit/MessageList.spec.js` passes with zero `[Vue warn]` warnings, verified `v-memo` invalidation on every reactive input, and verified DOM node reuse when trimming a message list.

---

## Task 5.1: Migrate Functional Indicator Components & All 57 Non-MessageList SFCs

**Files (grouped by change type for zero misses):**
- **Functional `<template functional>` -> Normal SFCs (2 files):**
  - `src/components/AwayStatusIndicator.vue` (remove `functional`, `props.*`, `$options.m.*`, `data.staticClass`; fix L24 `if (this.isUserSelf())` — intentional bugfix enabling click-to-toggle-away)
  - `src/components/TypingStatusIndicator.vue` (remove `functional`, `props.*`, `$options.m.*`, `[data.staticClass]: true`)
- **Lifecycle `beforeDestroy` / `hook:destroyed` & Browser-Object Proxy Crashes (4 files):**
  - `src/components/AppSettings.vue:389-410` (replace `this.$off('hook:destroy', teardownFn)` & `this.$once('hook:destroyed', teardownFn)` with `this._teardownThemeWatchers = teardownFn` called in `beforeUnmount()`)
  - `src/components/Captcha.vue:19, 29-30, 71` (remove `captchaUrl: ''` from `data()` — storing `new URL(...)` in reactive `data()` wraps `URL` in a Proxy, causing `captchaUrl.toString()` / `.searchParams` to throw `TypeError: Method URL.prototype.toString called on incompatible receiver`! Keep `captchaUrl` as a non-reactive instance property or `markRaw(new URL(...))`)
  - `src/components/LoadingAnimation.vue:20-22, 33-35, 52` (`beforeDestroy` -> `beforeUnmount`; remove `logo`, `c`, `x` from `data()` and set as plain instance properties in `created()`/`mounted()` so `CanvasRenderingContext2D` is NEVER proxied!)
  - `src/components/UrlEmbed.vue:28, 54, 77-126` (`beforeDestroy` -> `beforeUnmount`; remove `embedlyObject` from `data()` -> plain instance property; declare `emits: ['close', 'setHeight', 'setMaxHeight']`)
- **`markRaw` Component Refs, `self: this` in `data()`, & `v-bind` Order (8 files):**
  - `src/components/App.vue:99-111, 149-220` (`markRaw` when storing `activeComponent`, `fallbackComponent`, `mediaviewerComponent` — fixes `active.component.toggle` `component === this.activeComponent` Proxy mismatch!; add `beforeUnmount() { this.sidebarState.destroy(); }`)
  - `src/components/ContainerHeader.vue:59-67, 134-142, 187` (`self: this` in `data()` -> `computed: { self() { return this; } }`; move `v-bind="plugin.props"` BEFORE `:plugin-props` in both `<component>` tags)
  - `src/components/ControlInput.vue:125-137, 178, 190-191, 400-405, 937, 944, 1028, 1034` (`self: this` -> computed `self`; `markRaw(tool)` on `active_tool` & `markRaw(this.$refs.input)` in `active_tool_props.ircinput` — fixes `toggleInputTool` Proxy mismatch!; move `v-bind="plugin.props"` BEFORE `:plugin-props`; rename `.kiwi-selfuser-trans-{enter,leave}` & `.kiwi-plugin-ui-trans-{enter,leave}` to `-enter-from`/`-leave-from`)
  - `src/components/MediaViewer.vue:26-31` (move `v-bind="componentProps"` BEFORE `:component-props`; declare `emits: ['pin', 'close']`)
  - `src/components/MessageInfo.vue:29-37` (move `v-bind="plugin.props"` BEFORE `:plugin-props`)
  - `src/components/Nicklist.vue:59` (`self: this` -> `computed: { self() { return this; } }`)
  - `src/components/SidebarAboutBuffer.vue:101-107, 131, 171` (`this.$set(this.closedSections, ...)` -> `this.closedSections[section] = !this.closedSections[section]`; `self: this` -> computed `self`; move `v-bind="plugin.props"` BEFORE `:plugin-props`)
  - `src/components/StateBrowser.vue:19-26, 72` (`self: this` -> computed `self`; move `v-bind="plugin.props"` BEFORE `:plugin-props`)
  - `src/components/UserBox.vue:25-33, 56-64, 89-97, 231` (`self: this` -> computed `self`; move `v-bind="plugin.props"` BEFORE `:plugin-props` in all 3 places)
- **Removed `$set`, Template Keys, KeyCode Modifiers, `a++` Hack, & `emits` (8 files):**
  - `src/components/AutoComplete.vue:105-115, 230` (declare `emits: ['click', 'temp', 'selected', 'cancel']` — prevents native `MouseEvent` crash in `StateBrowserNetwork.vue:85`!; stop mutating `item.idx = itemIdx` on prop items inside `filteredAndLimitedItems` computed — return `{ item, idx: itemIdx }` entries or map index separately while still emitting original `item`!)
  - `src/components/ChannelBanlist.vue:34-67` (move `:key="ban.banned"` onto `<template v-for>`, remove 4 child `:key` attributes)
  - `src/components/ChannelInvitelist.vue:63-100` (move `:key="invite.invited"` onto `<template v-for>`, remove 4 child `:key` attributes)
  - `src/components/SelfUser.vue` (declare `emits: ['close']`)
  - `src/components/ServerSelector.vue:113, 129, 278` (`this.$set(this, 'presetNetworks', servers)` -> `this.presetNetworks = servers`; fix `default: () => ({})`; declare `emits: ['selected']`)
  - `src/components/ServerView.vue:79` (remove `this.$refs.tabs.a++` hack)
  - `src/components/SettingsAdvanced.vue:18-63` (move `:key="setting.key"` onto `<template v-for>`, remove 3 child `:key` attributes; `@keydown.13` -> `@keydown.enter` on lines 50 & 59)
  - `src/components/StateBrowserBuffer.vue` (declare `emits: ['selected']`)
- **Startup Screens & `kiwiirccom.vue` (6 files):**
  - `src/components/startups/Personal.vue:70, 205, 269` (name `const Personal = { ... }; export default Personal;`; replace `fallbackComponent: this.constructor` with `fallbackComponent: markRaw(Personal)`; declare `emits: ['start']`)
  - `src/thirdparty/kiwiirccom.vue:56, 82` (replace `fallbackComponent: this.constructor` with `fallbackComponent: markRaw(ctor)`; declare `emits: ['start']`)
  - `src/components/startups/CustomServer.vue`, `Welcome.vue`, `KiwiBnc.vue`, `ZncLogin.vue`: declare `emits: ['start']` on **ALL 4** so `App.vue:15` `@start="startUp"` does NOT fall through onto `CommonLayout`'s root DOM `<div>`! (Keep `CommonLayout.vue:70` `this.$parent.$emit('start')` intact so external startup plugins continue working.)
  - `src/components/startups/KiwiBnc.vue:186-303`: convert `function rememberNetworks()` (line 188) to arrow function capturing `const state = this.$state;` (fixes strict-mode `this` crash AND ensures post-unmount BNC syncing doesn't touch an unmounted component instance!). **IMPORTANT:** Do **NOT** clean up `KiwiBnc.vue`'s `monitorNetworkChanges` `$watch` / `$on` listeners on unmount — `KiwiBnc` unmounts immediately after login while those listeners are intentionally session-scoped!
  - `src/components/startups/ZncLogin.vue:118`: remove leftover debug `window.test = this;`.
- **Create Test:** `tests/unit/ComponentRegressions.spec.js`

- [ ] **Step 1: Write failing tests in `tests/unit/ComponentRegressions.spec.js`**

Assert:
1. `AwayStatusIndicator` & `TypingStatusIndicator`: mount cleanly as normal Vue 3 components, render away/typing classes, forward static class onto root element; `AwayStatusIndicator` toggles self away on click when `isUserSelf`.
2. `App.vue`: emitting `state.$emit('active.component.toggle', AppSettings)` opens `AppSettings` on 1st call and **closes it** (`activeComponent === null`) on 2nd call.
3. `ControlInput.vue`: calling `toggleInputTool(ToolEmoji)` twice opens then closes `active_tool`.
4. `AutoComplete.vue`: clicking an item emits `'click'` **exactly once** with `(value, originalItem)` (NOT `MouseEvent`) and does NOT mutate `items` prop elements (`Object.isFrozen(item)` safe!).
5. `LoadingAnimation.vue`: mounts and runs frame draw against mocked `CanvasRenderingContext2D` without `Illegal invocation`, and cancels `requestAnimationFrame` on `unmount()`.
6. `AppSettings.vue`: registers theme listeners and cleanly removes them on `unmount()` without throwing on removed `$off('hook:destroy')` / `$once('hook:destroyed')`.
7. `SettingsAdvanced.vue`: pressing Enter (`@keydown.enter`) calls `.blur()` on input.
8. `Personal.vue` & `kiwiirccom.vue`: emitted `start` event's `fallbackComponent` is a valid Vue component definition (NOT `Object`).
9. `Welcome.vue` + `CommonLayout.vue`: `layout.close()` emits `'start'` upward to `App.vue` without `onStart` falling through to `CommonLayout`'s root DOM element.
10. `Captcha.vue`: `created()` constructs `new URL(...)` and calls `captchaUrl.toString()` / `searchParams` without throwing `Proxy(URL)` `TypeError`.
11. `ServerSelector.vue`, `SidebarAboutBuffer.vue`, `ChannelList.vue` (`watch: { list() }` triggered by `network.channel_list = markRaw(...)`), and `UrlEmbed.vue` (`unmount()` cleanup).

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn test:unit tests/unit/ComponentRegressions.spec.js`
Expected: FAIL.

- [ ] **Step 3: Apply all SFC migrations listed above**

Double-check:
- Every one of the 6 `self: this` files uses `computed: { self() { return this; } }`.
- Every one of the 10 `<component>` tags places `v-bind="..."` BEFORE `:plugin-props` / `:component-props`.
- Zero remaining `beforeDestroy`, `hook:destroy`, `this.$set`, `@keydown.13`, `this.constructor`, or `<template functional>` outside `MessageListMessage*`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn test:unit tests/unit/ComponentRegressions.spec.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ src/thirdparty/kiwiirccom.vue tests/unit/ComponentRegressions.spec.js
git commit -m "Migrate functional indicators and all non-MessageList SFCs to Vue 3"
```

---

## Task 5.2: Migrate High-Performance `MessageList.vue` & `MessageListMessage{Modern,Compact,Inline}.vue`

**Files:**
- Delete: `src/components/utils/RemoveBeforeUpdate.js`
- Delete: `src/libs/polyfill/Element.closest.js`
- Modify: `src/components/MessageList.vue:1-1045`
- Modify: `src/components/MessageListMessageModern.vue:1-437`
- Modify: `src/components/MessageListMessageCompact.vue:1-361`
- Modify: `src/components/MessageListMessageInline.vue:1-257`
- Create: `tests/unit/MessageList.spec.js`

**Interfaces:**
- Consumes: `Message` (`markRaw`, reactive `embed`, `shallowRef` `html`/`blocks`/`template`/`bodyTemplate`), `BufferState`, `UserState` from Phase 2; `v-rawElement`, `v-resizeobserver` from Phase 4.
- Produces:
  - `MessageList.vue` computing `filteredMessagesGroupedDay` where each day object has `{ dayNum, firstTime, items }`, and `items` is a **flat array** of:
    - `{ kind: 'unread', key: 'msgunreadmarker' + message.id }` (inserted once right before the first unread message when `previous.time < lastRead && current.time > lastRead`)
    - `{ kind: 'message', key: 'msg' + message.id, message, idx, isRepeat }`
  - **`v-memo` placed DIRECTLY on `<div v-for="item in day.items" :key="item.key" v-memo="itemMemo(item)">`** — 100% valid Vue 3 `v-memo` (`vue/valid-v-memo` passes!), ZERO extra wrapper DOM nodes, preserves `position: sticky` on `.kiwi-messagelist-seperator` as a direct child of the day `<div>`, preserves `.kiwi-messagelist-seperator + .kiwi-messagelist-message` / `.kiwi-messagelist-item:last-of-type`, and causes **ZERO DOM moves** when trimming oldest messages OR when `markAsRead` removes the unread separator!
  - `MessageListMessageModern`, `MessageListMessageCompact`, `MessageListMessageInline` as lean Vue 3 Options API SFCs accepting `{ ml, message, idx, isRepeat }` (computing fallback `isRepeat` if a plugin renders them without passing `isRepeat`).

- [ ] **Step 1: Write failing tests in `tests/unit/MessageList.spec.js`**

Assert:
1. All 3 layouts (`modern`, `compact`, `inline`) render timestamps, nick colors, mode prefixes, repeat-author grouping (`--authorrepeat` vs `--authorfirst`), date separators, unread separator (direct child of day `<div>`), `v-html` body, and `MessageInfo` open/close (`message_info_open === message`).
2. `v-memo` invalidates on **every** reactive dependency:
   - `message.embed.payload` (inline `MediaViewer` opens/closes)
   - `hover_nick` (toggles `--hover` ONLY on hovered user's messages — assert non-hovered users' child components do NOT re-render!)
   - `selectedMessages[msg.id]`
   - `user.colour` (`clearNickColours()`)
   - `user.away`
   - `user.avatarCache.small` & `user.avatarCache.large`
   - `user` channel mode change (`user.buffers[buffer.id].modes`)
   - `buffer.last_read` (unread class & unread separator removal)
   - `listType` (`modern` <-> `compact` <-> `inline`)
   - `message.html`, async `message.template` / `message.bodyTemplate` mutation
   - `timestamp_format`, `show_timestamps`, `show_realnames`, `showAwayStatusIndicators`, `network.state`, and locale change (`$i18n.i18nLoadedAt`).
3. Custom plugin `message.template` & `message.bodyTemplate` work for both Vue 3 component objects AND legacy raw `$el` objects via `v-rawElement`.
4. **DOM Stability on Trimming & `markAsRead` (replaces `RemoveBeforeUpdate.js`):**
   - With `scrollback_size = 50`, render 50 messages, record DOM node references for messages #2..#50, append message #51 (trimming #1), and assert all 49 retained `.kiwi-messagelist-item` DOM nodes are **identical references (`elAfter === elBefore`)**!
   - When `buffer.last_read` advances past unread messages (removing the unread separator), assert retained message DOM nodes remain **identical references** (no iframe/embed reload!).

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn test:unit tests/unit/MessageList.spec.js`
Expected: FAIL.

- [ ] **Step 3: Convert `MessageListMessageModern.vue`, `MessageListMessageCompact.vue`, and `MessageListMessageInline.vue`**

For all 3 files:
1. Remove `functional` from `<template>`; replace `props.*` with direct prop/method access; remove `data.staticClass` (automatic class fallthrough).
2. Replace `inject: { components: { default: { ... } } }` and `<component :is="injections.components.X">` with standard `components: { ... }`.
3. Replace the `props.m` default-function closure hack (`methods.props = this`) with normal `methods` (`showRealName`, `getNetwork`, `isMessage`, `displayAvatar`, `userMode`, `userModePrefix`, `displayNick`) and a computed `isRepeatMessage` (NOT a method named `isRepeat`, avoiding prop/method key collision!) backed by prop `isRepeat: { type: Boolean, default: undefined }` (falling back to checking `ml.filteredMessages[idx - 1]` only if an external plugin omits `isRepeat`).
4. Fix `<style lang="less" scoped>`:
   - `.kiwi-messagelist-body a` -> `.kiwi-messagelist-body :deep(a)` so scoped rules apply to `v-html` links!
   - Move `.kiwi-messagelist-item:last-of-type { margin-bottom: 5px; }` from `Compact.vue:330` & `Inline.vue:241` into unscoped `MessageList.vue` CSS.

- [ ] **Step 4: Migrate `MessageList.vue` and delete `RemoveBeforeUpdate.js` & `Element.closest.js`**

1. Delete `src/components/utils/RemoveBeforeUpdate.js` and `src/libs/polyfill/Element.closest.js` (remove `require('@/libs/polyfill/Element.closest')` at `MessageList.vue:129`).
2. Remove `<remove-before-update>` wrappers; render outer day loop:
   ```html
   <div>
       <template v-for="day in filteredMessagesGroupedDay" :key="day.dayNum">
           <div
               v-if="filteredMessagesGroupedDay.length > 1 && day.firstTime"
               class="kiwi-messagelist-seperator"
           >
               <span>{{ (new Date(day.firstTime)).toDateString() }}</span>
           </div>
           <div>
               <div
                   v-for="item in day.items"
                   :key="item.key"
                   v-memo="itemMemo(item)"
                   :class="item.kind === 'unread'
                       ? 'kiwi-messagelist-seperator'
                       : [
                           'kiwi-messagelist-item',
                           selectedMessages[item.message.id]
                               ? 'kiwi-messagelist-item--selected'
                               : '',
                       ]"
               >
                   <span v-if="item.kind === 'unread'">{{ $t('unread_messages') }}</span>
                   <template v-else>
                       <!-- custom message.template / modern / inline / compact -->
                   </template>
               </div>
           </div>
       </template>
   </div>
   ```
   *(Verify `.kiwi-messagelist-seperator + .kiwi-messagelist-item .kiwi-messagelist-message` CSS if needed alongside `.kiwi-messagelist-seperator + .kiwi-messagelist-message` at line 873.)*
3. In `filteredMessagesGroupedDay`:
   - Single O(N) pass over `this.filteredMessages`, computing `idx`, `isRepeat` (matching Modern/Compact author-repeat logic, noting Compact doesn't check `day_num` while Modern does — pass `isRepeat` matching `listType` or compute per-type boolean cleanly!), and inserting `{ kind: 'unread', key: 'msgunreadmarker' + msg.id }` immediately before the first message where `prev && prev.time < lastRead && msg.time > lastRead`.
   - Eliminates ALL O(N²) `filteredMessages.indexOf(message)` calls!
4. Implement `itemMemo(item)`:
   - For `kind === 'unread'`: `[item.key, this.$i18n && this.$i18n.i18nLoadedAt]`
   - For `kind === 'message'`:
     - Ensure `item.message.render()` runs so plugins hooking `'message.render'` can attach `template`/`bodyTemplate` before memo comparison.
     - If `!item.message.template && !item.message.bodyTemplate && !item.message.hasRendered`, call `item.message.toHtml(this)` **before** returning the memo array! That populates `item.message.html` upfront so child `MessageListMessage*` doesn't mutate `shallowRef` `html` during render and trigger a redundant second `MessageList` render pass for every new message batch!
     - Return array with ALL reactive dependencies:
       `[item.message.id, item.message.html, item.message.embed.payload, item.message.template, item.message.bodyTemplate, item.message.isHighlight, item.isRepeat, this.listType, Boolean(this.selectedMessages[item.message.id]), this.message_info_open === item.message, Boolean(this.message_info_open), this.isHoveringOverMessage(item.message), Boolean(this.buffer.last_read && item.message.time > this.buffer.last_read), this.userColour(item.message.user), item.message.user && item.message.user.away, item.message.user && item.message.user.avatarCache && item.message.user.avatarCache.small, item.message.user && item.message.user.avatarCache && item.message.user.avatarCache.large, item.message.user ? this.buffer.userMode(item.message.user) : '', this.bufferSetting('show_timestamps'), this.bufferSetting('timestamp_format'), this.bufferSetting('timestamp_full_format'), this.bufferSetting('show_realnames'), this.bufferSetting('colour_nicknames_in_messages'), this.bufferSetting('show_emoticons'), this.useExtraFormatting, this.shouldAutoEmbed, this.ourNick, this.$state.setting('avatars.initials_length'), this.$state.setting('avatars.show_image_background'), this.$state.setting('showAwayStatusIndicators'), this.buffer.getNetwork().state, this.$i18n && this.$i18n.i18nLoadedAt]`
     - *(Calling `this.userColour(item.message.user)` in `itemMemo` also eagerly computes `user.colour` before child render, preventing a double-render on new users!)*
5. Replace `import Vue from 'vue'` and `isTemplateVue(template)` (lines 118, 283–291): check `Boolean(template && template.$el instanceof Node)`.
6. Rename `.kiwi-messagelist-joinloadertrans-enter` & `-leave` -> `-enter-from` & `-leave-from` (lines 1022, 1029).
7. Fix line 273: `this.$nextTick(() => this.maybeScrollToBottom());`.

- [ ] **Step 5: Run `MessageList` tests**

Run: `yarn test:unit tests/unit/MessageList.spec.js`
Expected: PASS.

- [ ] **Step 6: Commit & Review (`Gemini 4 Hydrogen`)**

```bash
git rm src/components/utils/RemoveBeforeUpdate.js src/libs/polyfill/Element.closest.js
git add src/components/MessageList.vue src/components/MessageListMessageModern.vue src/components/MessageListMessageCompact.vue src/components/MessageListMessageInline.vue tests/unit/MessageList.spec.js
git commit -m "Migrate MessageList and message layout components to Vue 3 with v-memo"
```
Request Phase 5 review from **`Gemini 4 Hydrogen`** before proceeding to [Phase 6](./06-build-verification-benchmarks-lint.md).
