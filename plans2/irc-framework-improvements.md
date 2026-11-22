# Suggested Upstream Improvements for `irc-framework`

**Analyzed Version:** `irc-framework@4.14.0`  
**Spec Baseline:** `docs-temp/ircv3-specifications/` and `docs-temp/irc-specifications/`  
**Purpose:** Document concrete bugs, missing IRCv3 protocol handlers, and browser-bundle improvements in `irc-framework`. Even where KiwiIRC can implement a feature via middleware today, moving core protocol support upstream makes both `irc-framework` and KiwiIRC dramatically cleaner, lighter, and more spec-compliant.

---

## 1. Critical Bugs & Protocol Blockers (Must Fix Upstream)

### 1.1 Nested `BATCH` Handling Drops Inner Messages
- **Location:**
  - `src/commands/handler.js:36-54` (`dispatch`)
  - `src/commands/handlers/misc.js:303-352` (`BATCH`)
- **Current Bug:**
  - When a line carries `@batch=<id>`, `dispatch()` buffers it into `cache('batch.' + id).commands` without executing it; if `batch.<id>` does not exist in cache, the message is **silently dropped** (`handler.js:46-50`).
  - When a nested `BATCH +inner` arrives with `@batch=outer`, it is buffered into `outer.commands` instead of creating `batch.inner`. Consequently, **every subsequent line tagged `@batch=inner` is silently dropped**.
  - On `BATCH -id`, `misc.js:343-347` attaches only a flat `c.batch = { id, type, params }` with no parent chain.
- **Impact:** Breaks `draft/multiline` and `netsplit`/`netjoin` batches nested inside `chathistory` or `labeled-response` batches (explicitly allowed by the IRCv3 `batch` and `draft/multiline` specs).
- **Proposed Fix:**
  - Register nested `BATCH +inner` caches immediately (even when carrying `@batch=outer`), storing `parentId` on the inner cache entry and linking nested batches as child nodes in `outer.commands` (or a tree of batches).
  - Expose `event.batches` (array from outermost to innermost) alongside `event.batch` (innermost) for backwards compatibility.

### 1.2 `client.action()` and `client.ctcpRequest()` Drop Message Tags
- **Location:**
  - `src/client.js:657-676` (`action`)
  - `src/client.js:631-642` (`ctcpRequest`)
- **Current Bug:**
  - `client.say(target, msg, tags)` and `client.notice(target, msg, tags)` construct an `IrcMessage` with `.tags` (`client.js:446-481`), but `client.action(target, msg)` accepts no `tags` parameter and delegates to `ctcpRequest()`, which calls `this.raw('PRIVMSG', target, ...)` without tags.
  - KiwiIRC's `BufferState.say()` already passes `opts.tags` to `ircClient.action(name, msg, opts.tags)`, where it is silently ignored.
- **Impact:** Prevents sending `+reply`, `+draft/channel-context`, or `label` tags on `/me` (`ACTION`) messages without bypassing `client.action()`.
- **Proposed Fix:**
  - Add optional `tags` parameter to `action(target, message, tags)` and `ctcpRequest(target, type, ...params)` (or a `ctcpRequestWithTags` / options overload), constructing `new IrcMessage('PRIVMSG', target, ...)` with `msg.tags = tags`.

### 1.3 CAP 3.2 Modifiers (`~`, `=`, `-`) & Empty `CAP NEW` Request Bug
- **Location:**
  - `src/commands/handlers/registration.js:110-135` (`CAP`)
  - `src/commands/handlers/registration.js:269` (`CAP NEW`)
- **Current Bug:**
  - Line 110 has `// TODO: capability modifiers` and uses `.replace(/(?:^| )[-~=]/, '')` (non-global regex — strips only the *first* modifier in a CAP list and discards the semantic meaning of `-` disable, `~` ack-required, `=` sticky).
  - On `CAP NEW`, line 269 sends `'CAP REQ :' + request_caps.join(' ')` even when `request_caps` is empty.
- **Proposed Fix:**
  - Parse each cap token's leading modifier cleanly (globally), handle `-`/`~`/`=` semantics per CAP 3.2, and guard `if (request_caps.length > 0)` before sending `CAP REQ` on `CAP NEW`.

### 1.4 `UTF8ONLY` Safe Line Splitting
- **Location:**
  - `src/client.js:446-473` (`sendMessage` / `lineBreak`)
- **Current Limitation:**
  - `UTF8ONLY` ISUPPORT is stored on `network.options.UTF8ONLY`, but outgoing message chunking splits by JS string length (`message_max_length`) rather than UTF-8 byte length and can split surrogate pairs / multi-byte codepoints.
- **Proposed Fix:**
  - Make `lineBreak` UTF-8 byte-length aware (using `TextEncoder`) and never split mid-codepoint (especially when `network.options.UTF8ONLY` is active).

---

## 2. Features Implementable in KiwiIRC Today That Belong Natively in `irc-framework`

KiwiIRC implements (or will implement in Plans 07–08) these via `raw_middleware` / `parsed_middleware`, but native `irc-framework` support would remove duplicate boilerplate across all `irc-framework` consumers:

### 2.1 `standard-replies` (`FAIL`, `WARN`, `NOTE`)
- **Spec:** `docs-temp/ircv3-specifications/extensions/standard-replies.md`
- **Gap:** Currently falls through to `'unknown command'`.
- **Proposed API:**
  - Request `standard-replies` cap by default.
  - Parse `FAIL`, `WARN`, `NOTE` into structured events: `'standard reply'` (and `'fail'`/`'warn'`/`'note'`) with `{ type, command, code, context: [...], description, tags, time, batch }`.

### 2.2 `labeled-response` (`label`, `ACK`, `labeled-response` batch)
- **Spec:** `docs-temp/ircv3-specifications/extensions/labeled-response.md`
- **Gap:** No `ACK` handler, no label generator, no request/response promise correlation.
- **Proposed API:**
  - Request `labeled-response` cap when `batch` + `message-tags` are enabled.
  - Handle `ACK` command (`'ack'` event with `{ label, tags, time }`).
  - Provide `client.sendLabeled(commandOrIrcMessage, opts)` returning a `Promise` that resolves with the single matching reply, `ACK`, or `labeled-response` batch (and rejects/resolves cleanly on `FAIL` or timeout).
  - Handle `echo-message` + `labeled-response` self-PM disambiguation natively.

### 2.3 `draft/chathistory` (`CHATHISTORY`)
- **Spec:** `docs-temp/ircv3-specifications/extensions/chathistory.md` & `batches/chathistory.md`
- **Gap:** Currently implemented in KiwiIRC's `ChathistoryMiddleware.js`.
- **Proposed API:**
  - Native `client.chathistory` helper (`before`, `after`, `latest`, `around`, `between`, `targets`) honoring `ISUPPORT CHATHISTORY` limits and correlating via `labeled-response` when available (instead of brittle target-name FIFO queue matching!).

### 2.4 `draft/read-marker` (`MARKREAD`)
- **Spec:** `docs-temp/ircv3-specifications/extensions/read-marker.md`
- **Gap:** Currently falls through to `'unknown command'`.
- **Proposed API:**
  - Opt-in cap `draft/read-marker`, `client.markRead(target, timestamp?)`, `'markread'` event `{ target, timestamp }` (converting `timestamp=...` to Date/ms and `*` to `null`).

### 2.5 `draft/message-redaction` (`REDACT`)
- **Spec:** `docs-temp/ircv3-specifications/extensions/message-redaction.md`
- **Gap:** Falls through to `'unknown command'`.
- **Proposed API:**
  - Opt-in cap `draft/message-redaction`, `client.redact(target, msgid, reason?)` (omitting reason param when absent per spec), `'redact'` event `{ nick, ident, hostname, target, msgid, reason, time, tags, batch }`.

### 2.6 `CLIENTTAGDENY` Guard on Outgoing Client Tags
- **Location:** `src/networkinfo.js:83-98`, `src/client.js:446-487`
- **Gap:** `network.supportsTag(tagName)` exists, but `say()` / `notice()` / `tagmsg()` do not check or warn when sending denied `+client` tags.
- **Proposed Enhancement:** Optional auto-strip or warning mode in `sendMessage` / `tagmsg` for `+` client tags rejected by `CLIENTTAGDENY`.

---

## 3. Additional IRCv3 Specs Needed for Full Future Coverage

These specs in `docs-temp/ircv3-specifications/` have no native support in `irc-framework` 4.14.0 yet and would benefit greatly from first-class upstream implementation:

| Spec | Cap / Commands / Numerics | Proposed `irc-framework` Support |
|---|---|---|
| **`client-batch`** | Outgoing `BATCH +ref` ... `BATCH -ref` | Outgoing batch queue/serializer ensuring non-batch messages are not interleaved while a client batch is open (per spec) and prohibiting nested outgoing batches. |
| **`draft/multiline`** | Cap `draft/multiline=max-bytes=...,max-lines=...`, tag `draft/multiline-concat`, batch `draft/multiline` | Parse `max-bytes`/`max-lines` from cap value; automatically send multi-line `say()`/`notice()` as `draft/multiline` client-batches when enabled; reassemble incoming `draft/multiline` batches (including when nested inside `chathistory` once §1.1 is fixed) into a single `privmsg`/`notice` event with combined text and outer batch tags. |
| **`draft/channel-rename`** | Cap `draft/channel-rename`, command `RENAME <old> <new> :<reason>` | Emit `'channel rename'` (`{ old_name, new_name, reason, nick, ident, hostname, time, tags }`) and handle `470` / `FAIL RENAME` cleanly. |
| **`draft/metadata-2`** | Cap `draft/metadata-2`, command `METADATA`, batches `metadata`/`metadata-subs`, numerics `760`, `761`, `766`, `770`, `771`, `772`, `774` | Add numeric definitions, `client.metadata.{get,list,set,clear,sub,unsub,subs,sync}()`, and structured `'metadata'` / `'metadata subs'` events. |
| **`draft/account-registration`** | Cap `draft/account-registration`, commands `REGISTER`, `VERIFY` | Expose cap tokens (`before-connect`, `email-required`, `custom-account-name`), `client.registerAccount(account, email, password)` / `client.verifyAccount(account, code)`, and `'account registered'` / `'account verification required'` events. |
| **`sasl-3.2` (Extra Mechanisms & Post-Connect Auth)** | `SCRAM-SHA-256`, `OAUTHBEARER`, post-registration `AUTHENTICATE`, pluggable SASL handlers (`registration.js:206-323`) | Replace hardcoded registration-only `PLAIN`/`EXTERNAL` switch with a pluggable SASL mechanism registry, built-in `SCRAM-SHA-256`, and a public `client.authenticate(account, password, mechanism)` method supporting SASL 3.2 authentication *after* registration. |
| **`draft/no-implicit-names`** | Cap `draft/no-implicit-names` | Opt-in option `enable_no_implicit_names` for large-channel lazy nicklist fetching. |
| **`draft/pre-away`** | Cap `draft/pre-away`, `AWAY` before `CAP END`, `AWAY *` | Option to send initial `AWAY` during registration before `CAP END`; represent `AWAY *` distinctly from empty/back. |
| **`extended-monitor`** | Cap `extended-monitor` | Request alongside `monitor` so `away-notify`, `account-notify`, `chghost`, `setname` work for monitored non-shared-channel users. |
| **`draft/extended-isupport`** | Cap `draft/extended-isupport`, `ISUPPORT` command, batch `draft/isupport` | Support pre-registration `ISUPPORT` queries and `draft/isupport` batch parsing into `network.options`. |
| **`bot-mode` (`bot` tag)** | Server tag `bot` on `PRIVMSG`/`NOTICE`/`TAGMSG` | Expose `event.from_bot = command.hasTag('bot')` on messaging events (ISUPPORT `BOT` and `335 RPL_WHOISBOT` are already parsed). |

---

## 4. Browser Bundle & Modernization Improvements for `irc-framework`

`node_modules/irc-framework/package.json` currently forces browser bundlers (including KiwiIRC's Webpack 5 build in `build/configs/base.js`) to carry significant legacy dependency and Node.js polyfill overhead — even after KiwiIRC itself removed `lodash` and Core-JS 3 in Plan 03:

- **Remove `lodash` (`^4.17.21`) from `irc-framework`:**
  - 12 files under `src/` (`channel.js`, `client.js`, `connection.js`, `helpers.js`, `networkinfo.js`, `commands/command.js`, `commands/handler.js`, and 5 `commands/handlers/*.js` files) pull in 14 `lodash/*` subpaths (`each`, `find`, `filter`, `map`, `reduce`, `extend`, `clone`, `pull`, `uniq`, `intersection`, `difference`, `partial`, `bind`, `defer`).
  - Every single one is replaceable with native modern JS (`Array.prototype.{forEach,find,filter,map,reduce}`, `Object.assign`, `Set`, `Function.prototype.bind`, `setTimeout(..., 0)`, and tiny 3–5 line helpers for `pull`/`intersection`/`difference`), removing `lodash` entirely from downstream browser bundles.
- **Stop baking `core-js` (`^3.38.1`) ES5 polyfills into `dist/browser/src/`:**
  - `package.json` sets `"browser": "dist/browser/src/"`, which is pre-compiled by `build-browser-es5` (`babel src/ -d dist/browser/src/`) with `core-js` usage injection. Every file in `dist/browser/src/` begins with dozens of `require("core-js/modules/es.*")` calls (e.g. `es.symbol`, `es.array.filter`, `es.array.find`, `es.array.for-each`, `es.function.bind`, `es.object.define-property`, `es.date.now`), forcing `core-js@3.45.0` into every browser consumer's `chunk-vendors` even when the app targets modern browsers (Safari 14.1+ / Chrome 88+ / Firefox 85+) and has removed Core-JS 3.
  - Also remove `regenerator-runtime`, `isomorphic-textencoder`, and `util`: modern Node (>= 20) and all modern browsers natively support `TextEncoder`, `TextDecoder`, `async`/`await`, `Promise`, `Map`, `Set`, `Symbol`, and ES2020+ syntax without `core-js` or ES5 transpilation.
- **Remove `buffer` & `stream-browserify` requirements in browser builds:**
  - `src/commands/handlers/registration.js:309` uses `Buffer.from(...).toString('base64')` for SASL `PLAIN` — trivially replaceable with Web `TextEncoder` + `btoa` (or a tiny universal base64 helper).
  - `src/channel.js:12` extends `require('stream').Duplex` (`stream-browserify`) solely for `channel.stream()` — making `stream()` an optional Node-only entry or Web `TransformStream` removes `stream-browserify` + `readable-stream` (~45+ KiB) from every browser app!
- **Ship dual ESM + CJS exports (`"exports"` field with `"browser"` condition):**
  - Enables tree-shaking in Webpack 5 / Vite, lets bundlers consume modern un-polyfilled source directly instead of ES5 `dist/browser/src/`, and avoids pulling Node-only transports (`net.js`, `socks`, `iconv-lite`) into browser bundles.
- **Typed/documented middleware hooks:**
  - Document and stabilize `raw_middleware`, `parsed_middleware`, and `IrcMessage` mutation APIs so clients like KiwiIRC can safely layer experimental IRCv3 draft specs before upstream adoption.
