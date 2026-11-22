# Plan 08: IRCv3 Interactive Features & Full IRC Formatting Spec

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Implement the remaining ready IRCv3 interactive specs (`draft/read-marker`, `+reply`, `+draft/channel-context`, `+draft/react`/`+draft/unreact`, `draft/message-redaction`, `netsplit`/`netjoin` batch collapsing) and upgrade `MessageFormatter` + `Html.js` to full modern IRC formatting (`\x1E` strikethrough, `\x11` monospace, 0–99 extended mIRC colours, `\x16` reverse).

**Architecture:** Add dedicated focused middlewares under `src/libs/ircv3/` (`readMarkerMiddleware.js`, `redactionMiddleware.js`, `reactionsMiddleware.js`, `netsplitMiddleware.js`) plus `BufferState` / `Message` state APIs so Plan 13 (`ReplyBanner`) and Plan 16 (`MessageRow`) can bind directly to clean reactive properties without protocol logic in Vue templates. Upgrade `MessageFormatter.js` and `Misc.stripStyles()` to handle all IRC formatting control bytes and the 99-colour extended palette.

**Tech Stack:** `irc-framework@4.14.0`, Vue 3 Reactivity, JavaScript ES2022+, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.2, §6) & `docs-temp/ircv3-specifications/`

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Conform strictly to `docs-temp/ircv3-specifications/`: `read-marker.md`, `reply.md`, `channel-context.md`, `react.md`, `message-redaction.md`, `netsplit.md`.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `MARKREAD`: Client MUST NEVER send `*` as timestamp; timestamp MUST come from a message's server `time` (`timestamp=YYYY-MM-DDThh:mm:ss.sssZ`); receiving `*` means unset; server replies broadcast to other clients MUST update `buffer.last_read` monotonically and clear unread counters.
- `REDACT`: Client MUST ignore `REDACT` if `msgid` is known NOT to belong to `<target>`'s history; MUST NOT send a default reason if user omitted one; MUST update the target `Message` in-place (`message.redacted = { by, reason, time }`, clearing `message.html` / `embed` payload so redacted content is hidden while keeping audit metadata).
- `+draft/react` / `+draft/unreact`: MUST be paired with `+reply=<msgid>` and MUST NOT appear together on the same message; ignore malformed pairs; aggregate per-message reactions reactively and deduplicate per-nick per-reaction.
- `+draft/channel-context`: MUST only be accepted on private `PRIVMSG`/`NOTICE` to users; MUST be ignored on channel messages or invalid channel names.
- `MessageFormatter.js` & `Misc.stripStyles()`: MUST parse and strip `\x03[0-9]{1,2}(,[0-9]{1,2})?`, `\x02`, `\x1D`, `\x1F`, `\x1E`, `\x11`, `\x16`, `\x0F`, and `\x04[0-9a-fA-F]{6}(,[0-9a-fA-F]{6})?` (hex colour) cleanly without corrupting adjacent digits.

---

### Task 1: Implement `draft/read-marker` & `draft/message-redaction` Middlewares

**Files:**
- Create: `src/libs/ircv3/readMarkerMiddleware.js` (`'kiwi public'`)
- Create: `src/libs/ircv3/redactionMiddleware.js` (`'kiwi public'`)
- Modify: `src/libs/ircv3/index.js`
- Modify: `src/libs/state/BufferState.js` (wire `markAsRead` → `ircClient.readMarker.set(...)`, add `buffer.redactMessage(msgid, reason?)`, add `buffer.getMessageById(msgid)`)
- Modify: `src/libs/IrcClient.js` (handle `markread` and `redact` events)

**Interfaces:**
- Produces:
  - `ircClient.readMarker`: `{ isSupported(), get(target), set(target, dateOrIso) }` + `'markread'` event `{ target, timestamp }`.
  - `ircClient.redaction`: `{ isSupported(), redact(target, msgid, reason?) }` + `'redact'` event `{ nick, ident, hostname, target, msgid, reason, time, tags }`.
  - `buffer.getMessageById(msgid)`: O(1) lookup via `this.messagesObj.messageIds[msgid]`.
  - `buffer.redactMessage(msgid, reason)`: calls `ircClient.redaction.redact(buffer.name, msgid, reason)`.

- [ ] **Step 1: Implement `readMarkerMiddleware.js` and `redactionMiddleware.js`**
- [ ] **Step 2: Wire `markread` and `redact` handlers into `IrcClient.js` and `BufferState.js`**

---

### Task 2: Implement `+reply`, `+draft/channel-context`, `+draft/react`, and `netsplit`/`netjoin`

**Files:**
- Create: `src/libs/ircv3/reactionsMiddleware.js` (`'kiwi public'`)
- Create: `src/libs/ircv3/netsplitMiddleware.js` (`'kiwi public'`)
- Modify: `src/libs/ircv3/index.js`
- Modify: `src/libs/IrcClient.js` (populate `replyTo` & validated `channelContext`; route `netsplit`/`netjoin` batches into single collapsed summary messages; apply incoming `react`/`unreact` to target `Message.reactions`)
- Modify: `src/libs/state/BufferState.js` (add `buffer.reactToMessage(msgid, reaction)`, `buffer.unreactToMessage(msgid, reaction)`, `buffer.replyToMessage(msgid, text, opts)`)

**Interfaces:**
- Produces:
  - `ircClient.reactions`: `{ isSupported(), react(target, msgid, reaction), unreact(target, msgid, reaction) }` + `'reaction'` event `{ type: 'react'|'unreact', target, msgid, reaction, nick, time, tags }`.
  - `Message.applyReaction(nick, reaction, isSelf)` / `Message.removeReaction(nick, reaction, isSelf)` mutating reactive `message.reactions`.
  - `netsplitMiddleware`: collects `QUIT` events inside `batch` of type `netsplit` (and `JOIN` events inside `netjoin`), updates user presence normally, and emits a single collapsed `type: 'traffic', type_extra: 'netsplit' | 'netjoin'` message per affected channel containing `{ servers: [srv1, srv2], nicks: [...] }` instead of flooding 200 individual quit/join rows.

- [ ] **Step 1: Implement `reactionsMiddleware.js` and `netsplitMiddleware.js`**
- [ ] **Step 2: Wire `+reply`, `+draft/channel-context`, reactions, and netsplit collapsing into `IrcClient.js` & `BufferState.js`**

---

### Task 3: Upgrade `MessageFormatter.js`, `Html.js`, and `Misc.stripStyles()` for Full Modern IRC Formatting

**Files:**
- Create: `src/helpers/IrcColours.js` (`'kiwi public'` — canonical 0–99 mIRC colour table + helper functions shared by `MessageFormatter`, `Html.js`, and Plan 12 Lexical!)
- Modify: `src/libs/MessageFormatter.js`
- Modify: `src/libs/renderers/Html.js`
- Modify: `src/helpers/Misc.js` (`stripStyles`)
- Test: `tests/unit/IrcV3Interactive.spec.js` & `tests/unit/MessageParser.spec.js`

**Interfaces:**
- Produces:
  - `src/helpers/IrcColours.js`: exports `IRC_COLOURS` (0–15 named/themed tokens + 16–98 exact modern IRC spec hex values, 99 = default/inherit), `getIrcColourClass(code, isBg)`, `getIrcColourHex(code)`.
  - `MessageFormatter.js`: supports `\x02` (bold), `\x1D` (italic), `\x1F` (underline), `\x1E` (strikethrough), `\x11` (monospace), `\x16` (reverse video swap), `\x0F` (reset), `\x03` (0–99 fg/bg, including 99 default reset and bare `\x03` reset).
  - `renderers/Html.js`: renders semantic classes/styles for strikethrough (`line-through`), monospace (`kiwi-irc-monospace`), reverse (`kiwi-irc-reverse`), `irc-fg-colour-*` / `irc-bg-colour-*` (0–15 themed classes, 16–98 inline CSS vars/hex).

- [ ] **Step 1: Create `src/helpers/IrcColours.js` and upgrade `MessageFormatter.js`, `Html.js`, and `Misc.stripStyles()`**
- [ ] **Step 2: Write `tests/unit/IrcV3Interactive.spec.js` and extend `tests/unit/MessageParser.spec.js`**
  - Test `MARKREAD` (never sends `*`, handles `*` unset, updates `last_read`).
  - Test `REDACT` (ignores cross-channel `msgid`, hides content, omits default reason).
  - Test `+draft/react` / `+draft/unreact` (rejects missing `+reply` or dual tags, aggregates counts).
  - Test `+draft/channel-context` (accepted on PM, ignored on channel).
  - Test `netsplit`/`netjoin` batch collapsing and all new IRC formatting codes (`\x1E`, `\x11`, `\x16`, colours 0–99).

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 08 changes on `vue3-20261119` (`feat(ircv3): implement read-marker, reply, react, redaction, netsplit collapsing, and full IRC formatting`).
