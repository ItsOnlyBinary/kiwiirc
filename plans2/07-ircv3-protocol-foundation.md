# Plan 07: IRCv3 Protocol Foundation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Build a clean, modular IRCv3 middleware architecture (`src/libs/ircv3/`) on top of unmodified `irc-framework@4.14.0`, extend the `Message` model for IRCv3 metadata, and implement `echo-message`, `standard-replies`, `labeled-response`, `utf8-only`, `bot-mode`, and `network-icon`.

**Architecture:** Organize all IRCv3 protocol extensions under `src/libs/ircv3/` registered cleanly from `IrcClient.create()`. Extend `Message` with lightweight reactive metadata fields (`pending`, `label`, `replyTo`, `reactions`, `redacted`, `fromBot`, `channelContext`). Implement `labeled-response` request/promise correlation, `standard-replies` (`FAIL`/`WARN`/`NOTE`) structured routing, `echo-message` optimistic reconciliation (with self-PM disambiguation via `label`), UTF-8 byte-safe outgoing chunking when `UTF8ONLY` is advertised, `bot-mode` detection (`BOT` ISUPPORT + `bot` tag + WHOX/WHOIS), and `draft/ICON` (`network-icon`) storage on `NetworkState`.

**Tech Stack:** `irc-framework@4.14.0` (public APIs + middlewares), Vue 3 `shallowRef`/`reactive`, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§6) & `docs-temp/ircv3-specifications/`

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Conform strictly to `docs-temp/ircv3-specifications/` (`echo-message.md`, `standard-replies.md`, `labeled-response.md`, `utf8-only.md`, `bot-mode.md`, `network-icon.md`).
- Target unmodified `irc-framework@4.14.0` (no internal monkey-patching; use public `raw_middleware`, `parsed_middleware`, `client.requestCap()`, and `client.raw(new Irc.Message(...))`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `echo-message` + `labeled-response` self-PMs: when messaging yourself, the server sends two copies (one echoed with `label`, one delivered without `label`); MUST NOT duplicate or drop messages.
- `echo-message` fallback: when the server does NOT support `echo-message`, local messages appear immediately as before; when enabled, pending optimistic messages reconcile in-place (updating `id` to server `msgid`, `time`/`server_time`, `pending = false`) and mark failed/timeout if `FAIL` returns for their `label`.
- `bot-mode` spec: server sends bare `bot` tag with no value; clients MUST ignore any tag value and check tag presence (`Object.prototype.hasOwnProperty.call(tags, 'bot')`).
- `utf8-only` spec: outgoing UTF-8 line splitting MUST never cut inside a multi-byte UTF-8 sequence or UTF-16 surrogate pair (`Array.from(str)` / `TextEncoder` byte counting).
- `network-icon` (`draft/ICON`): validate URL scheme (`https:` only, rejecting `javascript:` / `data:`) before storing on `NetworkState.iconUrl`.

---

### Task 1: Extend `Message`, `NetworkState`, and Create `src/libs/ircv3/` Registry

**Files:**
- Create: `src/libs/ircv3/index.js` (`'kiwi public'`)
- Create: `src/libs/ircv3/sendTaggedAction.js` (`'kiwi public'`)
- Create: `src/libs/ircv3/utf8Split.js` (`'kiwi public'`)
- Modify: `src/libs/Message.js`
- Modify: `src/libs/state/NetworkState.js`
- Modify: `src/libs/IrcClient.js`

**Interfaces:**
- Produces:
  - `registerIrcV3Middlewares(ircClient, state, network)` in `src/libs/ircv3/index.js`.
  - `Message` fields (kept `markRaw` with targeted reactive fields):
    - `msgid` (string | null, from `tags.msgid || tags['draft/msgid']`)
    - `label` (string | null)
    - `pending` (`shallowRef(false)` getter/setter — true while awaiting `echo-message` ACK)
    - `failed` (`shallowRef(false)` getter/setter — true if `FAIL` returned)
    - `fromBot` (boolean — true if `bot` tag present or `user.isBot`)
    - `replyTo` (string | null — from `tags['+reply']`)
    - `channelContext` (string | null — validated `+draft/channel-context`)
    - `reactions` (`reactive(Object.create(null))` — `{ [reaction]: { count, nicks: Set/Array, selfReacted } }`, populated in Plan 08)
    - `redacted` (`shallowRef(null)` getter/setter — `null` or `{ by, reason, time }`, populated in Plan 08)
  - `NetworkState.iconUrl` (validated `https:` URL from `ISUPPORT draft/ICON`), `NetworkState.utf8Only` (boolean from `ISUPPORT UTF8ONLY`).
  - `sendTaggedAction(ircClient, target, message, tags)`: sends CTCP `ACTION` via `new Irc.Message('PRIVMSG', target, '\x01ACTION ' + message + '\x01')` with `.tags = tags` (working around `irc-framework@4.14.0` `client.action()` tag drop).
  - `splitUtf8Lines(text, maxBytes)`: splits text cleanly without breaking multi-byte UTF-8 codepoints or surrogate pairs.

- [ ] **Step 1: Extend `Message.js` and `NetworkState.js` with IRCv3 metadata fields**
- [ ] **Step 2: Create `src/libs/ircv3/utf8Split.js`, `sendTaggedAction.js`, and `index.js`**

---

### Task 2: Implement `standard-replies` & `labeled-response` Middlewares

**Files:**
- Create: `src/libs/ircv3/standardRepliesMiddleware.js` (`'kiwi public'`)
- Create: `src/libs/ircv3/labeledResponseMiddleware.js` (`'kiwi public'`)
- Modify: `src/libs/IrcClient.js` (handle `standard reply` events cleanly into active/target/server buffer instead of `'unknown command'`)
- Test: `tests/unit/IrcV3Foundation.spec.js`

**Interfaces:**
- Produces:
  - `standardRepliesMiddleware()`:
    - Requests `standard-replies` cap.
    - Intercepts `FAIL`, `WARN`, `NOTE` in `rawEvents`, parsing `{ type, command, code, context: params.slice(2, -1), description: params[params.length - 1], tags, time, batch }` (avoid `Array.prototype.at()` for Safari 14.1–15.3 compatibility).
    - Emits `client.emit('standard reply', payload)` and prevents fallthrough to `'unknown command'`.
  - `labeledResponseMiddleware()`:
    - Requests `labeled-response` cap (when `batch` + `message-tags` enabled).
    - Attaches `client.labeled` API: `isSupported()`, `nextLabel()` (unique <=64-byte opaque ID), `send(ircMessage, { timeoutMs = 15000 })` → `Promise<{ ack, batch, reply, standardReply }>`.
    - Handles `ACK` command and `batch end labeled-response` / single tagged replies matching pending labels.

- [ ] **Step 1: Implement `standardRepliesMiddleware.js` and `labeledResponseMiddleware.js`**
- [ ] **Step 2: Wire `standard reply` handling in `IrcClient.js`** (surface structured `error`/`notice` messages cleanly; let `ChathistoryMiddleware` consume `FAIL CHATHISTORY` via `standard reply` as well).

---

### Task 3: Implement `echo-message`, `bot-mode`, `utf8-only`, and `network-icon`

**Files:**
- Create: `src/libs/ircv3/echoMessageMiddleware.js` (`'kiwi public'`)
- Modify: `src/libs/IrcClient.js` (enable `enable_echomessage: true`, wire `bot` tag, `UTF8ONLY`, `draft/ICON`)
- Modify: `src/libs/state/BufferState.js` & `src/libs/InputHandler.js` (use `sendTaggedAction`, `splitUtf8Lines`, and optimistic `pending` message creation when `echo-message` is active)
- Modify: `tests/unit/IrcV3Foundation.spec.js`

**Interfaces:**
- Consumes: `labeledResponseMiddleware` (`client.labeled.nextLabel()`), `standardRepliesMiddleware`, `sendTaggedAction`, `splitUtf8Lines`.
- Produces:
  - When `echo-message` is enabled:
    - Outgoing `PRIVMSG`/`NOTICE`/`ACTION` attaches a `label` tag (when `labeled-response` is also enabled), inserts a `pending: true` optimistic `Message` locally, and sends over IRC.
    - When the echoed message arrives (matching `label`, or matching self-nick + target + body fallback when `labeled-response` is absent), reconciles the pending `Message` in-place (sets server `msgid`, `id`, `time`, `server_time`, `tags`, `pending = false`, re-renders if server modified text) and updates `buffer.messagesObj.messageIds`!
    - If `FAIL` arrives for the pending `label`, sets `pending = false`, `failed = true`.
  - `bot-mode`: sets `message.fromBot = true` if `'bot' in (event.tags || {})` or `user?.isBot`.
  - `utf8-only`: on `server options`, sets `network.utf8Only = Boolean(client.network.options.UTF8ONLY)` and forces outgoing encoding `'utf8'`.
  - `network-icon`: on `server options`, reads `client.network.options['draft/ICON']`, validates `https:` URL, sets `network.iconUrl`.

- **Post-connect SASL 3.2 authentication:** Add `src/libs/ircv3/postConnectSaslMiddleware.js` + `/sasl <account> <password>` command in `InputHandler.js` allowing users to authenticate with SASL *after* registration whenever `sasl` cap is enabled (sending `AUTHENTICATE PLAIN`, chunking base64 in 400-byte frames per `docs-temp/ircv3-specifications/extensions/sasl-3.2.md`, handling numerics `900`–`907` cleanly, and updating `network.account`).

- [ ] **Step 1: Implement `echoMessageMiddleware.js`, `postConnectSaslMiddleware.js`, and wire `BufferState.say()` / `InputHandler.js`**
- [ ] **Step 2: Wire `bot-mode`, `utf8-only`, and `network-icon` in `IrcClient.js`**
- [ ] **Step 3: Write `tests/unit/IrcV3Foundation.spec.js`** covering `standard-replies`, `labeled-response` (`ACK` + single reply + batch + timeout), `echo-message` reconciliation & self-PM handling, post-connect SASL `AUTHENTICATE` + 903/904 handling, `bot` tag, `utf8Split` multi-byte/emoji boundaries, and `draft/ICON` HTTPS validation.

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 07 changes on `vue3-20261119` (`feat(ircv3): add modular IRCv3 middleware foundation, echo-message, standard-replies, labeled-response, bot-mode, utf8-only, and network-icon`).
