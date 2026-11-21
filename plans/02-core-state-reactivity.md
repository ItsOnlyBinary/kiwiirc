# Phase 2 Implementation Plan: Core State, Reactivity, Event Bus & Proxy-Identity Invariants

> **Master Plan:** [vue3-migration.md](./vue3-migration.md) | **Previous:** [Phase 1](./01-toolchain-yarn4-deps-linters.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Eliminate every `new Vue(...)`, `Vue.observable(this)`, `Vue.set`, `Vue.delete`, `$set`, `$delete`, `$destroy`, and `_watchers` usage in Kiwi's core state layer while guaranteeing canonical Proxy identity across all state objects and preventing accidental Vue 3 deep-proxying of high-volume IRC data (`Message`, `messagesObj`, `Irc.Client`, `channel_list`, `whois`, `whoFlags`).

**Exit Gate:** `yarn test:unit tests/unit/StateReactivity.spec.js tests/unit/NetworkState.spec.js tests/unit/BatchAdd.spec.js tests/unit/StartupError.spec.js` passes with zero `[Vue warn]` warnings and 100% Proxy-identity and `markRaw` invariants verified.

---

## Architectural Invariants Locked In for Phase 2

1. **Canonical Reactive Classes (`NetworkState`, `BufferState`, `UserState`, `ThemeManager`):**
   - Constructors create `const self = reactive(this);`, bind **every** closure, batcher, and event handler to `self` (NEVER raw `this`), and `return self;`.
   - Result: every caller everywhere holds the exact same reactive Proxy, so `===`, `!==`, `indexOf`, `.includes`, and `_.pull` on plain arrays (`addUserBatch.queue()`) ALWAYS match.
2. **Non-Proxied Heavy/High-Volume Objects (`markRaw`):**
   - Vue 3 `Proxy` intercepts non-enumerable `Object.defineProperty` properties (`def(...)`), unlike Vue 2!
   - Wrap with `markRaw(...)`: `Message` instances, `messages` / `messageDict` / `messagesObj`, `NetworkState.frameworkClient` (`irc-framework` client), `NetworkState.pendingPms`, `NetworkState.channel_list`, `UserState.whois`, `UserState.whoFlags`, `BufferState.addMessageBatch` / `addUserBatch`, `StatePersistence`.
3. **Shallow Reactive Dictionaries (`shallowReactive`):**
   - `userDict.networks`, `bufferDict.networks`, `network.users`, `network.buffers`, `buffer.users`, and `user.buffers` use `shallowReactive(...)` so keys/additions/deletions trigger reactivity without redundant nested proxy traversal on thousands of users.
4. **Zero Render-Time Dependency Pollution:**
   - `Message.toBlocks()` passes `toRaw(buffer.users)` into `parseMessage(...)` so `matchUser` doesn't track every non-user word on reactive `buffer.users`.

---

## Task 2.1: Rewrite `src/libs/state.js` and `src/libs/StatePersistence.js`

**Files:**
- Modify: `src/libs/state.js:1-986`
- Modify: `src/libs/StatePersistence.js:1-90`
- Create: `tests/unit/StateReactivity.spec.js`

**Interfaces:**
- Consumes: `reactive`, `shallowReactive`, `watch`, `effectScope`, `markRaw` from `'vue'`; `EventEmitter` from `'eventemitter3'`.
- Produces:
  - `getState()` / `state.create()` / `state.recreate()` returning a reactive `state` object exposing:
    - Reactive fields: `persistence`, `settings`, `user_settings`, `connection`, `ui`, `networks`
    - Non-enumerable `$data` getter returning `state`
    - Non-enumerable event bus methods matching Vue 2 API: `$on(event, fn)`, `$once(event, fn)`, `$off(event, fn)`, `$emit(event, ...args)` (supporting string or `string[]`, 0-arg `$off()`, 1-arg `$off(event)`, returning `state`)
    - Non-enumerable `$watch(expOrFn, cb, opts)` running inside a detached `effectScope(true)`:
      - When `typeof expOrFn === 'string'`: resolves dot-delimited path safely even if intermediate objects do not exist yet (`const parts = expOrFn.split('.'); return () => parts.reduce((acc, k) => (acc != null ? acc[k] : undefined), state);`)
      - When `typeof expOrFn === 'function'`: passes directly to `watch(expOrFn, cb, opts)`
      - Passes `opts` (`{ deep, immediate, flush }`) through and returns the `WatchStopHandle`
    - Non-enumerable compat shims for external plugins: `$set(target, key, val)` and `$delete(target, key)`
    - Non-enumerable `_dispose()` stopping `scope.stop()` and clearing `emitter.removeAllListeners()` (called by `singleton.recreate()`)
    - All existing state methods (`exportState`, `importState`, `resetState`, `setting`, `getSetting`, `setSetting`, `getActiveNetwork`, `getNetwork`, `getNetworkFromAddress`, `getNetworkFromBncNetId`, `addNetwork`, `removeNetwork`, `getActiveBuffer`, `setActiveBuffer`, `openLastActiveBuffer`, `updateBufferLastRead`, `getOrAddBufferByName`, `getBufferByName`, `addBuffer`, `removeBuffer`, `addMessage`, `addMessageNoRepeat`, `getUser`, `usersTransaction`, `addUser`, `removeUser`, `addMultipleUsersToBuffer`, `addUserToBuffer`, `removeUserFromBuffer`, `getBuffersWithUser`, `clearNickColours`, `changeUserNick`, `getStartups`) attached non-enumerably so `JSON.stringify` / `for..in` / `{ deep: true }` never traverse them.

- [ ] **Step 1: Write failing tests in `tests/unit/StateReactivity.spec.js`**

Write tests covering:
1. `state.$watch('user_settings.language', cb)` fires when `state.setting('language', 'fr-fr')` is called (starting from empty `user_settings: {}`), stops after calling the returned unwatch function, and stops on `state.recreate()`.
2. `state.$watch('networks', cb, { deep: true })` triggers on deep mutation of an entry inside `state.networks`.
3. `state.$watch(() => state.ui.favicon_counter, cb)` fires when `state.ui.favicon_counter++`.
4. `state.$on` / `$once` / `$off` / `$emit` support single events, arrays of events (`state.$on(['a', 'b'], fn)`), single-arg `state.$off('a')`, and zero-arg `state.$off()`.
5. `state.setSetting('user_settings.foo.bar', 42)` creates nested reactive objects and `state.setSetting('user_settings.foo.bar', null)` deletes the property reactively.
6. `new StatePersistence('k', state, mockStorage, null)` assigns `state.persistence` as `markRaw` (`isReactive(state.persistence) === false`) and `stopWatchingState()` stops ALL 3 watchers (`networks`, `user_settings`, and buffer summary watcher).

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn test:unit tests/unit/StateReactivity.spec.js`
Expected: FAIL (`import Vue from 'vue'` / `new Vue` errors under Vue 3).

- [ ] **Step 3: Implement `src/libs/state.js` and `src/libs/StatePersistence.js`**

Key implementation details:
- In `src/libs/state.js`:
  - Replace `userDict` and `bufferDict` `new Vue(...)` (lines 47–73) with `{ networks: shallowReactive(Object.create(null)) }`.
  - Wrap `const messages = markRaw([]);` (line 76).
  - Build `const state = reactive(stateObj);` and attach `$data`, `$on`, `$once`, `$off`, `$emit`, `$watch`, `$set`, `$delete`, `_dispose`, and all state methods onto `state` via `Object.defineProperty(..., { enumerable: false, writable: true, configurable: true })` (writable/configurable so `GlobalApi.setState` can still wrap `this.state.$emit` at `GlobalApi.js:128`!).
  - Replace internal `this.$set(this.$data, ...)` / `state.$set(...)` / `this.$delete(...)` calls with plain assignments / `delete`.
  - **CRITICAL (`setSetting` line 253):** Do NOT write `nextVal = val[propName] = {}` (which evaluates to the raw `{}` and loses reactivity on deeper path segments); write `val[propName] = {}; nextVal = val[propName];` so `nextVal` is the reactive Proxy!
  - **CRITICAL (`addMultipleUsersToBuffer` line 844):** Assign `buffer.users = shallowReactive(bufUsers)` (NOT raw `bufUsers`, which `reactive(BufferState)` would deeply proxy!), keeping `isShallow(buffer.users) === true`.
  - **CRITICAL (`clearNickColours` line 908):** Clear `msg.html = '';` alongside `msg.hasRendered = false;` so `MessageList`'s `v-memo` (which tracks reactive `msg.html`) ALWAYS invalidates on theme/nick-colour changes even if `colour_nicknames_in_messages` is false or `msg.user` is null!
  - In `usersTransaction` (line 765): keep `Object.assign(Object.create(null), ...)` — `NetworkState.set users` wraps with `shallowReactive(...)`.
  - In `singleton.recreate()` (lines 974–984): replace `instance.$destroy()` and `instance._watchers.splice(...)` with `instance._dispose()`.
- In `src/libs/StatePersistence.js`:
  - Line 15: `this.state.persistence = markRaw(this);`
  - Lines 55–81: store all 3 unwatch handles in `this.watchers = [unwatchNetworks, unwatchUserSettings, unwatchBuffers]` (keep `this.watcher` referencing the 3rd or deprecate gracefully) and call every unwatch handle in `stopWatchingState()`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn test:unit tests/unit/StateReactivity.spec.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/libs/state.js src/libs/StatePersistence.js tests/unit/StateReactivity.spec.js
git commit -m "Migrate core state store and StatePersistence to Vue 3 reactivity and eventemitter3"
```

---

## Task 2.2: Migrate `NetworkState`, `BufferState`, `UserState`, `Message`, `ThemeManager` & `IrcClient`

**Files:**
- Modify: `src/libs/state/NetworkState.js:1-167`
- Modify: `src/libs/state/BufferState.js:1-757`
- Modify: `src/libs/state/UserState.js:1-177`
- Modify: `src/libs/Message.js:1-172`
- Modify: `src/libs/ThemeManager.js:1-191`
- Modify: `src/libs/IrcClient.js:870-896`
- Modify: `tests/unit/StateReactivity.spec.js`
- Verify: `tests/unit/NetworkState.spec.js`

**Interfaces:**
- Consumes: `state` from Task 2.1; `reactive`, `shallowReactive`, `shallowRef`, `markRaw`, `toRaw`, `isReactive` from `'vue'`.
- Produces:
  - `NetworkState`, `BufferState`, `UserState`, `ThemeManager` constructors returning canonical reactive Proxies (`self`) with all closures bound to `self`.
  - `Message` constructor returning `markRaw(this)` with reactive `embed` (`reactive(...)`) and `shallowRef`-backed `html`, `blocks`, `template`, `bodyTemplate`.
  - Per-network `channelListCache` closure in `IrcClient.js` assigning `network.channel_list = markRaw(...)`.

- [ ] **Step 1: Add failing tests to `tests/unit/StateReactivity.spec.js`**

Assert:
1. `network === state.getNetwork(network.id)`, `network instanceof NetworkState`, `network.appState === state`.
2. `buffer === state.getBufferByName(network.id, '#chan')` and `buffer === state.getActiveBuffer()` after `setActiveBuffer`.
3. Closing a buffer (`state.removeBuffer(buffer)`) cleanly unsubscribes `BufferState`'s `network.connecting`, `buffer.close`, and `irc.motd` listeners (`event.buffer === this` matches Proxy === Proxy — verify listener count drops back to baseline!).
4. Adding a message via `buffer.addMessage(msg)` increments reactive `buffer.message_count` and triggers `watch(() => buffer.message_count, cb)` (proving `createMessageBatch(self)` captured Proxy `self`).
5. `isReactive(buffer.messagesObj) === false`, `isReactive(buffer.messagesObj.messages) === false`, `isReactive(msg) === false`, `isReactive(user.whois) === false`, `isReactive(user.whoFlags) === false`.
6. `msg.embed.payload`, `msg.html`, `msg.blocks`, `msg.template`, and `msg.bodyTemplate` are reactive (`watch` fires on assignment), while `isReactive(msg.blocks[0]) === false` and assigning a component object to `msg.template` keeps `isReactive(msg.template) === false`.
7. Storing `msg` inside `reactive({ open: null })` keeps `box.open === msg` (`markRaw` identity).
8. `buffer.addUser(user)` queued in `addUserBatch` followed by `buffer.removeUser(user.nick)` removes `user` from `addUserBatch.queue()` (`_.pull` matches Proxy === Proxy), and `state.changeUserNick` finds `buffer.addUserBatch.queue().includes(user) === true`.
9. After `state.addMultipleUsersToBuffer(buffer, users)`, `isShallow(buffer.users) === true` (not deeply proxied); after `state.clearNickColours()`, messages with `hasUserLink` have BOTH `msg.hasRendered === false` AND `msg.html === ''`.
10. `network.channel_list = markRaw([{ channel: '#a', num_users: 10 }])` triggers a shallow watch on `network.channel_list` while `isReactive(network.channel_list) === false` and `isReactive(network.channel_list[0]) === false`.
11. `ThemeManager` returns a reactive Proxy and reactively updates `activeTheme`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn test:unit tests/unit/NetworkState.spec.js tests/unit/StateReactivity.spec.js`
Expected: FAIL.

- [ ] **Step 3: Refactor all 6 files**

1. **`src/libs/state/NetworkState.js`**:
   - Import `{ reactive, shallowReactive, markRaw, isReactive } from 'vue'`.
   - Remove `Vue.observable(this)`.
   - Define non-enumerable `appState`, `userDict`, `bufferDict`, `frameworkClient` (`null`), `pendingPms` (`markRaw([])`) via `def(...)`.
   - Initialize `userDict.networks[this.id] = shallowReactive(Object.create(null))` and `bufferDict.networks[this.id] = shallowReactive([])`.
   - Remove `def(this, 'users', ...)` (lines 61–63) and add prototype getter/setter:
     ```js
     get users() {
         return this.userDict.networks[this.id];
     }
     set users(newVal) {
         this.userDict.networks[this.id] = isReactive(newVal) ? newVal : shallowReactive(newVal);
     }
     ```
   - In `get ircClient()` (line 73): `this.frameworkClient = markRaw(IrcClient.create(this.appState, this));`.
   - Line 97 (`setting`): `this.settings[name] = val;`.
   - Line 127 (`showServerBuffer`): replace `setImmediate(...)` with `setTimeout(..., 0)`.
   - At end of constructor: `const self = reactive(this); return self;`.

2. **`src/libs/state/BufferState.js`**:
   - Import `{ reactive, shallowReactive, markRaw, isReactive } from 'vue'`.
   - Remove `Vue.observable(this)`.
   - Line 25: `this.users = shallowReactive(Object.create(null));`.
   - Lines 57–68: `def(this, 'state', state, false)`, `def(this, 'messageDict', markRaw(messageDict), false)`, `markRaw(messagesObj)` before `messageDict.push(messagesObj)` and `def(this, 'messagesObj', messagesObj, false)`.
   - Create `const self = reactive(this);` **BEFORE** creating batchers, WHO loop, or binding event listeners!
   - Attach `def(this, 'addMessageBatch', markRaw(createMessageBatch(self)), false)` and `def(this, 'addUserBatch', markRaw(createUserBatch(self)), false)`.
   - Pass `self` to `maybeStartWhoLoop(self)` and `.bind(self)` for `onNetworkConnecting`, `onBufferClose`, `onNetworkMotd`.
   - In `createUserBatch(bufferState)`: `bufferState.users[u.nick.toUpperCase()] = u` and `bufferState.users = shallowReactive(o)`.
   - Replace `$set`/`$delete` in `setting()`, `flag()`, `removeUser()`, `clearUsers()` (`this.users = shallowReactive(Object.create(null))`).
   - Also in `clearMessages()` (line 183): increment `this.message_count++` so clearing messages reactively updates `MessageList` (matching `clearMessageRange` at line 201).
   - Return `self` from constructor.

3. **`src/libs/state/UserState.js`**:
   - Import `{ reactive, shallowReactive, markRaw } from 'vue'`.
   - Remove `Vue.observable(this)`.
   - Line 25: `this.buffers = shallowReactive(Object.create(null));`.
   - Lines 39, 59: wrap `whois` and `whoFlags` objects in `markRaw(...)`.
   - Lines 150, 160 (`typingStatus`): replace `Vue.set` / `Vue.delete` with `this.typingState[target] = { started: 0, status: '' }` / `delete this.typingState[target]`.
   - Return `reactive(this)` from constructor.

4. **`src/libs/Message.js`**:
   - Import `{ reactive, shallowRef, markRaw, toRaw } from 'vue'`.
   - Remove `Vue.observable(this)`.
   - Keep `def(this, ...)` non-enumerable properties; set `this.embed = reactive({ type: 'url', payload: null })`.
   - Replace plain `html`, `blocks`, `template`, `bodyTemplate` with `shallowRef`-backed getter/setter properties:
     - `html` (`shallowRef('')`, enumerable: `true`)
     - `blocks` (`shallowRef([])`, enumerable: `true`)
     - `template` (`shallowRef(message.template ? markRaw(message.template) : null)`, enumerable: `false`, setter wraps non-null objects in `markRaw`)
     - `bodyTemplate` (`shallowRef(message.bodyTemplate ? markRaw(message.bodyTemplate) : null)`, enumerable: `false`, setter wraps non-null objects in `markRaw`)
   - Call `markRaw(this)` at end of constructor.
   - Line 106 (`toBlocks`): `let userList = toRaw(buffer.users);`.

5. **`src/libs/ThemeManager.js`**:
   - Import `{ reactive } from 'vue'`.
   - Remove `Vue.observable(this)`.
   - Create `const self = reactive(this);`, compute `initialTheme` using `self`, call `self.setTheme(initialTheme)`, and `return self;`.

6. **`src/libs/IrcClient.js`** (lines 875–896):
   - Import `{ markRaw } from 'vue'`.
   - Inside the **per-network** `clientMiddleware` factory function (NOT module-level!), declare `let channelListCache = null;`.
   - On `'channel list start'`: `channelListCache = [];`.
   - On `'channel list'`: `channelListCache = (channelListCache || []).concat(filteredEvent);`.
   - On `'channel list end'`: `network.channel_list = markRaw(channelListCache || []); channelListCache = null;`.

- [ ] **Step 4: Run all tests**

Run: `yarn test:unit tests/unit/StateReactivity.spec.js tests/unit/NetworkState.spec.js tests/unit/BatchAdd.spec.js tests/unit/StartupError.spec.js`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit & Review (`Gemini 4 Hydrogen`)**

```bash
git add src/libs/state/NetworkState.js src/libs/state/BufferState.js src/libs/state/UserState.js src/libs/Message.js src/libs/ThemeManager.js src/libs/IrcClient.js tests/unit/StateReactivity.spec.js
git commit -m "Migrate state classes, Message, ThemeManager, and IrcClient to Vue 3 reactivity"
```
Request Phase 2 review from **`Gemini 4 Hydrogen`** before proceeding to [Phase 3](./03-plugin-api-sidebar-utils.md).
