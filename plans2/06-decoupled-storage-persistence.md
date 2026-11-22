# Plan 06: Decoupled Local Storage & Persistence Architecture

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Decouple `StatePersistence` so global user settings, network definitions, per-network settings, and per-buffer/channel settings can be independently toggled on/off for local storage, with buffer and network settings keyed by IRC `005` (`RPL_ISUPPORT`) `NETWORK` name and case-insensitive buffer names.

**Architecture:** Replace the monolithic `kiwi-state` blob and expensive `deep: true` / `JSON.stringify` polling watchers with modular storage namespaces (`<prefix>:global`, `<prefix>:networks`, `<prefix>:netsettings:<netKey>`, `<prefix>:bufsettings:<netKey>`) driven by explicit state mutation events. Resolve `<netKey>` from IRC `005` `NETWORK` (falling back to server host / network name before `005` arrives), and automatically hydrate matching stored settings onto buffers as soon as `005` `server options` or `buffer.new` fires—even when `saveNetworks: false`.

**Tech Stack:** Vue 3 Reactivity, `localStorage` (`src/libs/storage/Local.js`), `irc-framework` `RPL_ISUPPORT` (`server options`), Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.5)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Keep `'kiwi public'` markers and `window.kiwi.state.persistence` compatibility.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `005` `NETWORK` arrives asynchronously *after* `network.new` and sometimes *after* initial `buffer.new`: hydrating on `server options` MUST merge stored buffer/network settings without clobbering any settings the user explicitly modified in the current session.
- Case-insensitive buffer keys (`#KiwiIRC` vs `#kiwiirc`) AND case-insensitive `005 NETWORK` keys (`Libera.Chat` vs `libera.chat`) MUST normalize identically on both read and write.
- When `saveNetworks: false` and `saveBufferSettings: true` (e.g., single-server or embedded mode), changing a channel setting (like `mute_sound` or `show_joinparts`) MUST persist and restore on page reload without saving network credentials or network definitions.
- Corrupted/unparseable JSON in `localStorage` or `QuotaExceededError` MUST degrade gracefully (log warning, never crash app startup).
- One-way read migration from legacy monolithic `kiwi-state` key (if v2 keys do not yet exist) preserves existing users' settings cleanly.

---

### Task 1: Add `storage` Config Schema & Explicit State Mutation Events

**Files:**
- Modify: `src/res/configTemplates.js`
- Modify: `src/libs/state.js`
- Modify: `src/libs/state/NetworkState.js`
- Modify: `src/libs/state/BufferState.js`

**Interfaces:**
- Produces:
  - Default `storage` config block in `configTemplates.js`:
    ```js
    storage: {
        keyPrefix: 'kiwi-state',
        saveGlobalSettings: true,
        saveNetworks: true,
        saveNetworkSettings: true,
        saveBufferSettings: true,
        saveLatestMessages: false,
    }
    ```
  - Explicit events emitted on mutation:
    - `state.setting(name, val)` → emits `state.$emit('setting.changed', { name, value: val })`
    - `network.setting(name, val)` → emits `state.$emit('network.setting.changed', { network, name, value: val })`
    - `buffer.setting(name, val)` → emits `state.$emit('buffer.setting.changed', { buffer, network: buffer.getNetwork(), name, value: val })`
  - Helper `network.getStorageKey()`: returns normalized lowercase `ircClient.network.options.NETWORK` if non-empty, else `(network.connection.server || network.name || '').trim().toLowerCase()`.
  - `network.isupportNetwork`: reactive string populated when `005` (`server options`) arrives in `IrcClient.js`.

- [ ] **Step 1: Add `storage` defaults to `src/res/configTemplates.js`**
  - Maintain compatibility with legacy `startupOptions.state_key` (if `state_key === ''` or `null`, disable all storage scopes unless `storage.*` explicitly overrides; if non-empty, use it as `storage.keyPrefix`).
- [ ] **Step 2: Emit mutation events in `state.js`, `NetworkState.js`, and `BufferState.js`**
  - Add `network.getStorageKey()` and `network.isupportNetwork` property.
  - Ensure `BufferState.setting(name, val)` deletes key when `val === null` (reset to default) and emits `buffer.setting.changed`.

---

### Task 2: Redesign `StatePersistence.js` & `storage/Local.js`

**Files:**
- Modify: `src/libs/storage/Local.js`
- Modify: `src/libs/StatePersistence.js`
- Modify: `src/libs/IrcClient.js` (populate `network.isupportNetwork` on `server options` and emit `network.isupport.network`)
- Modify: `src/main.js` (pass `storage` config options to `StatePersistence`)
- Test: `tests/unit/StatePersistence.spec.js`

**Interfaces:**
- Consumes: Mutation events + `network.getStorageKey()` from Task 1.
- Produces (`StatePersistence`):
  - Independent debounced writers per scope:
    - `saveGlobalSettings()` → writes `<prefix>:global` (`user_settings`)
    - `saveNetworks()` → writes `<prefix>:networks` (network definitions + buffer list; excludes per-buffer settings if stored separately, or stores cleanly per scope)
    - `saveNetworkSettings(network)` → writes `<prefix>:netsettings:<netKey>`
    - `saveBufferSettings(network, buffer)` → updates `<prefix>:bufsettings:<netKey>` map `{ [buffer.name.toLowerCase()]: buffer.settings }`
  - Independent loaders:
    - `loadStateIfExists()`: loads `<prefix>:global` (if `saveGlobalSettings`), `<prefix>:networks` (if `saveNetworks`), and migrates legacy `<prefix>` blob once if v2 keys are absent.
    - `hydrateNetworkSettings(network)` & `hydrateBufferSettings(buffer)`: called on `buffer.new` AND when `005` `NETWORK` arrives (`network.isupport.network`), merging stored settings into `network.settings` / `buffer.settings` without overwriting keys already modified during the active session.
  - `forgetState(scopes?)`: clears all or specific storage scopes cleanly.
  - `storage/Local.js`: add `listKeys(prefix)` and `remove(key)` alongside `get(key)` / `set(key, val)` with `try/catch` safety.

- [ ] **Step 1: Enhance `src/libs/storage/Local.js` with `remove`, `listKeys`, and safe JSON/quota guards**
- [ ] **Step 2: Rewrite `src/libs/StatePersistence.js` with decoupled scopes & event-driven debounced writes**
  - Remove `deep: true` `networks` watcher and `JSON.stringify` buffer-polling watcher completely.
- [ ] **Step 3: Wire `005` `NETWORK` hydration in `src/libs/IrcClient.js` and `src/main.js`**
- [ ] **Step 4: Write `tests/unit/StatePersistence.spec.js`**
  - Test all 4 toggle combinations (especially `saveNetworks: false` + `saveBufferSettings: true`).
  - Test `005` `NETWORK` key resolution & case-insensitive `#KiwiIRC` / `#kiwiirc` hydration.
  - Test legacy `kiwi-state` migration and `QuotaExceededError` / corrupt JSON resilience.

---

### Task 3: Build Persistent Smart `IgnoreManager` (Survives Quit/Part & Blocks PM Opening)

**Files:**
- Create: `src/libs/IgnoreManager.js` (`'kiwi public'`)
- Modify: `src/libs/IrcClient.js` (check `IgnoreManager.isIgnored()` *before* creating a new PM buffer; if ignored and no PM buffer exists, suppress buffer opening and log a single rate-limited status note in `*`)
- Modify: `src/libs/state.js` (wire `IgnoreManager` into `state.ignores` and `addMessage` check)
- Modify: `src/libs/InputHandler.js` (upgrade `/ignore` and `/unignore` to support smart masks, `nick!user@host` wildcards, `$a:account`, and `/ignore` listing)
- Test: `tests/unit/IgnoreManager.spec.js`

**Interfaces:**
- Produces (`IgnoreManager`):
  - Stores ignore rules in decoupled storage (`<prefix>:ignores:<netKey>` and `<prefix>:ignores:global`), keyed by normalized IRC `005` `NETWORK` name so rules survive quit/part/rejoin, nick changes, and page reloads even when `saveNetworks: false`.
  - Rule format: `{ id, mask, scope: 'network' | 'global', netKey, createdAt, note }` where `mask` supports wildcard `nick!ident@host` (e.g. `*!badident@*.example.com`), `$a:accountname`, or `nick!*@*`.
  - `addSmartIgnore(network, userOrMask)`: automatically derives the strongest durable mask (`$a:<account>` if user has an authenticated account, else `*!<ident>@<host>` if non-generic host/ident, else `<nick>!*@*`), or accepts an explicit wildcard mask.
  - `isIgnored(network, { nick, ident, hostname, account })`: case-insensitive glob/account match checked on every incoming message AND **before** opening any new PM buffer in `IrcClient.js` (logging a rate-limited informational note in the server `*` buffer when an ignored user attempts to open a PM).
  - `removeIgnore(id)`, `listIgnores(network)`.

- [ ] **Step 1: Implement `src/libs/IgnoreManager.js` backed by decoupled storage**
- [ ] **Step 2: Wire `IgnoreManager` into `IrcClient.js` (preventing PM buffer creation + rate-limited `*` note), `state.js`, and `InputHandler.js`**
- [ ] **Step 3: Write `tests/unit/IgnoreManager.spec.js`** verifying quit/part/rejoin survival, wildcard `nick!user@host` & `$a:account` matching, and PM buffer suppression + status note.

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 06 changes on `vue3-20261119` (`feat(storage): decouple global, network, and 005 NETWORK-keyed buffer settings persistence`).
