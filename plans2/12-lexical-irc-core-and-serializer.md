# Plan 12: Headless Flat-AST Lexical IRC Engine & Optimal IRC Serializer

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This plan builds pure algorithmic & AST modules, so run targeted Vitest tests (`yarn test:unit tests/unit/IrcLexical*.spec.js`) while refining the serializer to prove optimality, plus the full gate at the end.

**Goal:** Build a headless, flat-AST `lexical` IRC rich-text core (`src/libs/irc-input/`) supporting foreground & background mIRC colours (0–99), bold, italic, underline, strikethrough, monospace, and inline emoji nodes—with a provably optimal-length IRC serializer, IRC/HTML importer, and exhaustive Vitest test suite.

**Architecture:** Depend ONLY on `lexical` (~22 KiB gz) and `@lexical/history` (no `@lexical/rich-text`, no `lexical-vue`). Enforce a strict 2-level flat structure (`RootNode` → `IrcLineNode[]` → flat `IrcTextNode` | `IrcEmojiNode` children) via Lexical node transforms so nested formatting trees can never occur. Serialize directly from the flat AST (eliminating `htmlparser2` DOM-scraping) using a shortest-output transition optimizer that minimizes bytes across style toggles, `\x0F` resets, 1-digit vs 2-digit zero-padded colour codes, and line breaks.

**Tech Stack:** `lexical`, `@lexical/history`, `src/helpers/IrcColours.js`, Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.2)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Do NOT install `@lexical/rich-text` or `lexical-vue`.
- Keep `'kiwi public'` markers on exported engine modules so plugins can inspect/extend them.
- Ensure bundle impact stays lean (ESM `lexical` tree-shakes cleanly via Plan 03 Babel `overrides`).

## Review Focus
- **Digit/comma collision after `\x03`:** Text starting with `0–9` after `\x034` MUST emit `\x0304` (2-digit padded) so IRC parsers don't swallow the text digit as part of the colour code; similarly text starting with `,0`–`,9` after fg-only `\x034` MUST emit `\x0304,99` or `\x034\x02\x02` (or pad + explicit `,99` only if needed — pick the shortest valid IRC sequence and test!).
- **Reset `\x0F` vs individual toggles optimality:** When turning off >=2 active styles (or clearing fg/bg + styles) with fewer remaining styles to reopen, emitting `\x0F` + reopened styles MUST be chosen automatically whenever strictly shorter in bytes than closing each active attribute individually.
- **Background colour without foreground:** Setting `bg` when `fg === null` MUST emit valid IRC (`\x0399,<bg>`) and clearing `bg` while keeping `fg` MUST emit `\x03<fg>,99` (or `\x0F` + reopen if shorter!).
- **HTML / rich paste normalization:** Pasting nested `<b><i><span style="color:red;background:blue">...</span></i></b>` or `<div>`/`<p>`/`<br>` HTML from web pages MUST flatten cleanly into `IrcLineNode` → `IrcTextNode` runs with nearest/exact IRC colour mapping, never leaving nested blocks or raw HTML behind.
- **Emoji boundary spacing & drag-drop:** Adjacent `IrcEmojiNode`s and text runs MUST preserve readable ASCII emoticon spacing (`:) :D` not `:):D`) during serialization without mutating user-typed spaces unexpectedly.

---

### Task 1: Install `lexical` + `@lexical/history` & Implement Custom Flat IRC Nodes

**Files:**
- Modify: `package.json` (add latest `lexical`, `@lexical/history`)
- Create: `src/libs/irc-input/nodes/IrcLineNode.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/nodes/IrcTextNode.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/nodes/IrcEmojiNode.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/createIrcEditor.js` (`'kiwi public'`)

**Interfaces:**
- Produces:
  - `IRC_FORMAT` bitmask constants: `BOLD = 1`, `ITALIC = 2`, `UNDERLINE = 4`, `STRIKETHROUGH = 8`, `MONOSPACE = 16`.
  - `IrcLineNode` (extends `ElementNode`): flat line container directly under `RootNode`; blocks nested block insertion via node transform.
  - `IrcTextNode` (extends `TextNode`): stores `__ircFormat` (bitmask), `__fg` (`null | 0..99`), `__bg` (`null | 0..99`); renders a single flat `<span>` with classes (`irc-fg-colour-*` / `irc-bg-colour-*` / inline CSS var for 16–98, `kiwi-irc-bold`, `kiwi-irc-italic`, `kiwi-irc-underline`, `kiwi-irc-strikethrough`, `kiwi-irc-monospace`); `isSimpleText()` + `canMergeWith()` merges adjacent `IrcTextNode`s with identical `(__ircFormat, __fg, __bg)` automatically!
  - `IrcEmojiNode` (extends `DecoratorNode` or inline `TextNode` token mode — **prefer `DecoratorNode` returning DOM `<img>` via `createDOM()` directly in vanilla JS so zero Vue portal overhead per emoji!**): stores `{ ascii, code, url, imgProps }`, `isInline() => true`, `isIsolated() => true`, `getTextContent() => ascii`.
  - `createIrcEditor({ namespace, onError })`: creates configured headless Lexical editor with `[IrcLineNode, IrcTextNode, IrcEmojiNode]`, registers `@lexical/history`, registers flat-tree invariant transform (coalescing adjacent identical `IrcTextNode`s, unwrapping any non-`IrcLineNode` children under `RootNode`), and attaches formatting commands (`TOGGLE_IRC_FORMAT_COMMAND`, `SET_IRC_FG_COMMAND`, `SET_IRC_BG_COMMAND`, `RESET_IRC_STYLES_COMMAND`, `INSERT_IRC_EMOJI_COMMAND`).

- [ ] **Step 1: Add `lexical` and `@lexical/history` to `package.json` and run `yarn install`**
- [ ] **Step 2: Implement `IrcLineNode`, `IrcTextNode`, `IrcEmojiNode`, and `createIrcEditor`**

---

### Task 2: Implement Shortest-Output IRC Serializer & IRC/HTML Importers

**Files:**
- Create: `src/libs/irc-input/ircSerializer.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/ircDeserializer.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/htmlToIrcAst.js` (`'kiwi public'`)
- Create: `src/libs/irc-input/index.js` (`'kiwi public'`)

**Interfaces:**
- Produces:
  - `serializeRunsToIrc(lines)`: pure function taking `Array<Array<Run>>` (where `Run` is `{ type: 'text', text, format, fg, bg } | { type: 'emoji', ascii }`) → optimal-length IRC string:
    - Coalesces adjacent text runs with identical `(format, fg, bg)`.
    - Drops zero-length style-only runs and empty trailing lines.
    - Inserts smart space padding around emoji `ascii` tokens when abutting non-space characters.
    - Between current active state `S` and target run state `T`, computes **both** candidate transitions:
      1. *Incremental diff*: toggle changed format bits (`\x02`, `\x1D`, `\x1F`, `\x1E`, `\x11`) + emit minimal `\x03` colour change (bare `\x03` when clearing both fg & bg, `\x03fg` when bg unchanged and next char safe, `\x030fg` when next char is `[0-9]` or `,` followed by digit, `\x03fg,bg` / `\x03fg,0bg` when bg changes, `\x0399,bg` when setting bg with no fg).
      2. *Reset & reopen*: emit `\x0F` + open only active bits/colours of `T`.
      Picks whichever candidate has **strictly shorter UTF-8 byte length** (preferring incremental on ties, and NEVER emitting unnecessary trailing reset codes at end-of-line!).
    - Resets state at each `\n` line boundary so styles are cleanly self-contained per IRC line.
  - `serializeEditorStateToIrc(editorState)`: extracts flat `IrcLineNode` runs from Lexical `EditorState` and calls `serializeRunsToIrc()`.
  - `parseIrcToLines(ircText, { emojiLookup })`: parses IRC-formatted text (reusing `MessageFormatter.js`) into flat `lines` runs so history recall (`ArrowUp`/`ArrowDown`) and IRC paste restore exact formatting into Lexical!
  - `parseHtmlToLines(html, { colourLookup, emojiLookup })`: flattens arbitrary HTML (`<b>`/`<strong>`, `<i>`/`<em>`, `<u>`, `<s>`/`<del>`, `<code>`, `<span style="color;background-color;font-weight;font-style;text-decoration">`, `<img class="kiwi-messagelist-emoji" alt>`, `<br>`, `<div>`, `<p>`) into flat `lines` runs and loads them into Lexical cleanly (also usable directly for `html -> irc` testing!).

- [ ] **Step 1: Implement `ircSerializer.js` with minimal-byte transition optimizer**
- [ ] **Step 2: Implement `ircDeserializer.js` and `htmlToIrcAst.js`**
- [ ] **Step 3: Export clean public barrel in `src/libs/irc-input/index.js`**

---

### Task 3: Exhaustive Round-Trip & Optimal-Length Vitest Suite

**Files:**
- Create: `tests/unit/IrcLexicalSerializer.spec.js`
- Create: `tests/unit/IrcLexicalEditor.spec.js`

- [ ] **Step 1: Write `tests/unit/IrcLexicalSerializer.spec.js`**
  - Test plain text (zero control codes emitted).
  - Test every single format (`bold`, `italic`, `underline`, `strikethrough`, `monospace`) + nested/overlapping combinations.
  - Test foreground-only (`0–99`), background-only (`\x0399,bg`), fg+bg, changing fg while keeping bg, clearing bg while keeping fg, clearing both via bare `\x03` vs `\x0F`.
  - Test **digit & comma collision cases**: red text `"42"` → `"\x030442"`, red text `",5"` → safe disambiguated output that round-trips cleanly through `MessageFormatter.js`!
  - Test **optimal length assertions**: assert exact byte lengths for multi-style transitions (e.g., turning off bold+italic+underline+colour simultaneously chooses `\x0F` = 1 byte instead of 4+ bytes; ending a line does NOT append redundant trailing `\x0F`/`\x02`).
  - Test **HTML → AST → IRC** across messy nested browser HTML (`<b><span style="color:#ff5959"><i>hi</i></span></b>`, adjacent spans with identical styles coalesced, empty styled spans stripped, `<br>`/`<div>` multiline style reopening, emoji `<img>` spacing).
  - Test **round-trip property**: `MessageFormatter(serializeRunsToIrc(lines))` produces identical styled text runs for 50+ randomized/table-driven test vectors!
- [ ] **Step 2: Write `tests/unit/IrcLexicalEditor.spec.js`**
  - Verify `createIrcEditor` mounts in jsdom, enforces flat 2-level AST invariant, toggles styles, sets fg/bg colours, inserts emojis, supports undo/redo (`@lexical/history`), and serializes identically to `ircSerializer`.
- [ ] **Step 3: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build`
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 4: Commit**
  - Commit Plan 12 changes on `vue3-20261119` (`feat(input): build headless flat-AST Lexical IRC editor core and optimal-length IRC serializer`).
