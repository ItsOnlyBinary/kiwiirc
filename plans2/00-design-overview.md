# KiwiIRC Full Modernization — Design Overview & Architecture Spec

**Status:** Ready for Review & Execution (22-Plan Modernization Roadmap)  
**Branch:** `vue3-20261119` (work directly on this branch — no git worktrees)  
**Target Directory:** `plans2/`  
**Companion Doc:** [irc-framework-improvements.md](./irc-framework-improvements.md)

---

## 1. Intent & Why

KiwiIRC recently completed its Vue 3 migration, leaving behind Vue 2 compatibility idioms (Options API across 60 of 61 SFCs, global mixins, `$state.$emit` event-bus coupling) layered on top of years of accumulated CSS/theme debt, unscoped global stylesheets, deprecated `document.execCommand` input handling, unvirtualized message lists, and heavy legacy dependencies (`font-awesome` 4.7 webfonts, full `lodash`, `xhr`, `tinycon`, Core-JS 3 polyfills).

This modernization redesigns and cleans up the entire application—HTML, CSS, Vue components, state performance, input handling, message rendering, and IRCv3 support—into a concise, high-performance, maintainable codebase ready for the next decade of web IRC.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Familiar, modern KiwiIRC identity:** Preserve the recognizable 3-pane KiwiIRC layout (left network/channel browser, center chat + input, right collapsible nicklist/sidebar) while refreshing typography, spacing, controls, accessibility, and theming.
- **High performance at IRC scale:** Smooth rendering and low memory/CPU footprint across many channels and thousands of messages (O(1) buffer/message lookups, incremental sorted inserts, virtualized `MessageList` and `Nicklist` via `virtua`).
- **Reliable Embedly / inline media preservation:** Scrolling up through message history must not destroy or reload active inline Embedly cards/iframes.
- **Flat Lexical IRC Rich-Text Input:** Replace the `contenteditable` + `execCommand` `IrcInput` with a headless flat-AST `lexical` editor supporting foreground/background mIRC colours (0–99), bold, italic, underline, strikethrough, monospace, and inline emojis—backed by provably optimal-length IRC code serialization and comprehensive tests.
- **Clean SCSS architecture & semantic theming:** Replace Less and legacy global CSS with **Dart Sass (SCSS)** + PostCSS (`autoprefixer`), semantic custom properties, unscoped `.kiwi-*` class prefixes scoped under `:where(.kiwi-wrap)`, `ResizeObserver` container-size classes (Safari 14.1+ safe!), and **12 cleanly rebuilt built-in themes** (9 classic + `High Contrast` + 2 showcase themes `Midnight` & `Nordic`) compiled from SCSS theme maps into **unminified, human-readable** `static/themes/<name>/theme.css` files committed in the repo.
- **Desktop, laptop, mobile & embedded ready:** First-class embedded / fixed-channel mode (e.g., chat sidebar beside a video player) without CSS contamination to or from the host page.
- **Four unified message layouts:** `modern`, `compact` (merged classic/dense IRC), `stream` (narrow live-chat feed), and `bubbles` (conversational), all powered by shared message primitives.
- **Modern SVG icon pipeline:** Replace FontAwesome 4.7 webfonts (~496 KiB) with latest FontAwesome SVG icons discovered automatically at build time (zero DOM scanning, zero unused icons even under CommonJS).
- **IRCv3 spec compliance & extensibility:** Clean IRCv3 middleware architecture + 11 high-value specs ready on `irc-framework` 4.14.0 today, plus a companion doc specifying upstream `irc-framework` fixes and enhancements.
- **Modern test stack:** Replace Jest with Vitest and add Playwright E2E tests against a lightweight local mock IRC WebSocket server.
- **Lean production bundles:** Offset CommonJS tree-shaking constraints by eliminating bloated libraries and using modular/deep imports.

### Non-Goals
- Converting the codebase to TypeScript (keep clean modern JavaScript).
- Replacing direct Webpack 5 with Vite for the production app build (Vite/Vitest is for tests only; the app build uses direct Webpack 5 via `webpack.config.js`, `build/commands/{build,dev}.js`, and `build/configs/{base,css,dev,prod}.js`).
- Backwards compatibility for legacy third-party `theme.css` files or raw FontAwesome 4 `<i class="fa fa-*">` classes.
- Brittle monkey-patching around `irc-framework` internal bugs (e.g. nested `BATCH` handling); those are documented cleanly in `irc-framework-improvements.md`.

### Anti-Goals
- Turning KiwiIRC into a Discord/Slack clone.
- Breaking the plugin system (`window.kiwi`, `window._kiwi_exports`, `kiwi.require`, `kiwi.replaceModule`, `addUi`, `addTab`, `addView`, `showInSidebar`, `addStartup`, `runtimeCompiler: true`).
- Polluting or being broken by host-page CSS when embedded inside another site.
- Running full test suites after every tiny sub-step (verify and fix holistically at the end of each plan, except targeted unit tests for algorithmic modules like the Lexical IRC serializer).

---

## 3. Global Constraints

Every implementation plan in `plans2/` MUST obey these constraints verbatim:

1. **Git workflow:** Work directly on the current branch (`vue3-20261119`). Do **not** use git worktrees. Each plan is small enough to be cleanly reverted as a unit if needed.
2. **Language:** Modern JavaScript (ES2022+). No TypeScript.
3. **Vue style:** Composition API (`<script setup>`) for all redesigned SFCs. Any SFC/module marked `'kiwi public'` MUST retain a companion `<script>` block with `'kiwi public';` (as proven in `src/components/UserAvatar.vue`) so `build/plugins/webpack/exports-loader.js` keeps `window._kiwi_exports` and `kiwi.replaceModule()` working.
4. **Build & plugin boundary:** Keep direct **Webpack 5** (`webpack.config.js`, `build/commands/{build,dev}.js`, `build/configs/{base,css,dev,prod}.js`), `build/plugins/webpack/exports-loader.js`, `build/plugins/webpack/convert-locales.js` (virtual `locale:*` modules), `vue/dist/vue.esm-bundler.js` runtime template compilation, and `src/libs/GlobalApi.js` / `src/libs/VueCompat.js` (keeping `VueCompat.js` strictly for external plugin compatibility). Build system changes are tweaks/improvements only. Module replacement (`kiwi.require` / `kiwi.replaceModule`) is preserved on the redesigned `'kiwi public'` module paths (`MessageRow`, `IrcInput`, etc.); legacy retired module paths (`MessageListMessageModern`/`Compact`/`Inline`) do **not** need backwards-compat aliases.
5. **Browser support floor & zero IE 11 workarounds:** Target all common browsers from the last ~6 years via `.browserslistrc` (`chrome >= 88`, `edge >= 88`, `firefox >= 85`, `safari >= 14.1`, `ios_saf >= 14.5`, `not dead`, `not ie 11`). Delete **all** IE 11, Legacy Edge, and iOS 9–13 workarounds (`-ms-*`, `window.clipboardData`, `document.execCommand`, `::-ms-clear`, `::-ms-placeholder`, IE11 flex comments). Account explicitly for **Apple Safari 14.1–16** gaps:
   - Compile all source **SCSS** (`sass` + `sass-loader` + `autoprefixer`) into flat standard CSS at build time so Safari 14.1+ receives 100% standard CSS with zero runtime nesting or `@layer` issues.
   - Keep generated `static/themes/<name>/theme.css` files as **unminified, human-readable** plain `.kiwi-wrap { --kiwi-... }` token blocks committed in the repo (NOT wrapped in `@layer`, which Safari 14–15.3 would silently ignore, and NOT polluting host `:root`) so users/admins can easily download and customize them.
   - Drive container-width responsive layouts via `ResizeObserver` (Safari 13.1+) classes on `.kiwi-wrap` (`.kiwi-wrap--size-xs/sm/md/lg`) rather than relying solely on `@container` (Safari 16.0+), so narrow embeds work identically on Safari 14–15 as well as modern browsers.
   - Avoid CSS features missing in Safari 14.1–15.3: never rely on `:has()`, never comma-group `:focus-visible` with `:hover`/`:focus` (Safari 14.1–15.3 drops the entire rule — keep `:focus-visible` in its own separate rule with a `:focus` fallback), and avoid unpolyfilled JS runtime methods (`Array.prototype.at`, `Object.hasOwn`, `structuredClone`, `Array.prototype.findLast`).
   - Under `@media (prefers-reduced-motion: reduce)`, use `transition-duration: 0.01ms` (never `transition: none`) anywhere JS listens for `transitionend` (e.g. `CommonLayout.vue`).
6. **CSS isolation, unscoped `.kiwi-*` & performance discipline:** Retain `.kiwi-*` (and `.u-*`, `.irc-fg-*`, `.irc-bg-*`) class prefixes (cleaned up as needed, no legacy compat required) for plugin authors and embed safety. Keep component `<style>` blocks **unscoped** (zero `<style scoped>` `[data-v-*]` specificity barriers for plugins/themes), wrap element resets inside `:where(.kiwi-wrap)` (Safari 14.0+, `0,0,1` specificity), confine ALL drawers/modals/overlays/scrims/embed-parking strictly inside `.kiwi-wrap` via `position: absolute` (zero `position: fixed` escaping onto host pages!), and ban `float:`/`clear:`, `transition: all`, `!important`, and `backdrop-filter: blur()` on scrolling lists. Use a centralized `--kiwi-z-*` z-index token scale (`base: 1`, `header: 10`, `popover: 20`, `backdrop: 30`, `drawer: 40`, `modal: 50`, `crt: 60`) and compositor-only (`transform`, `opacity`) animations.
7. **Bundle discipline under CommonJS:** Because `'kiwi public'` modules compile to CommonJS, never import monolithic barrels (no `import _ from 'lodash'`, no `import { fas } from '@fortawesome/...'`). Enforce explicit Webpack performance budgets against the Plan 01 baseline. Keep `buffer` and `stream-browserify` polyfills while `irc-framework@4.14.0` requires them.
8. **IRC & IRCv3 compliance (on unmodified `irc-framework@4.14.0`):** Every protocol feature MUST conform to the RFC 1459 and IRCv3 specifications in `docs-temp/`. Plans 07–08 target unmodified `irc-framework@4.14.0`: use `ircClient.raw(new Irc.Message(...))` via public APIs when sending tagged `/me` (`ACTION`) messages and enforce UTF-8 byte-safe outgoing line splitting in KiwiIRC (rather than monkey-patching `irc-framework` internals).
9. **Verification cadence:** Execute tasks cleanly without repetitive test runs after trivial edits; run the full end-of-plan verification gate (`yarn lint`, `yarn test:unit`, `yarn build`, and relevant Playwright E2E tests) at the end of each plan and fix all issues before finishing the plan. (Pure algorithmic modules like the Lexical IRC serializer run targeted Vitest specs during implementation.)
10. **Model & token efficiency:** During execution, delegate bounded codebase searches, mechanical refactors, and repetitive file updates to fast/low-cost models (Gemini 4 Hydrogen / Flash-tier); reserve high-capability models (Gemini 4 Neon / Claude 5.5+) for complex architecture, protocol state, Lexical/Virtua internals, and final reviews. Fall back to equivalent models across the 3 usage buckets if quota limits are hit.
11. **Coding style & linter enforcement:** Match the existing KiwiIRC coding style across all new and rewritten code (`.editorconfig`, `.prettierrc.js`, `eslint.config.mjs` on ESLint 10, `.stylelintrc.js` on Stylelint 18): **4-space indentation** (JS, Vue templates, CSS/SCSS), **single quotes**, **semicolons**, **LF + trailing newline**, **no trailing spaces**, **multiline trailing commas on arrays/objects** (not imports/exports), **no space before function `(`** (except `catch (err)`), **`consistent-as-needed` quote-props**, **zero `!important` in CSS/SCSS**, ESLint plugins `@kiwiirc/eslint-plugin` (`kiwiirc/class-name-prefix` in `build/plugins/eslint-rules/class-name-prefix.js` for `.kiwi-*` / `.kc-*` / `.u-*` / `.irc-fg-*` / `.irc-bg-*` / `.g-*`), `eslint-plugin-import`, and `eslint-plugin-vuejs-accessibility`, and Stylelint SCSS (`stylelint-config-standard-scss`, `stylelint-config-recommended-vue/scss`, `stylelint-config-recess-order`, `@stylistic/stylelint-plugin`). Preserve and keep enforcing all of these rules across upgrades (migrating any renamed rule keys rather than dropping/weakening them).

---

## 4. Technical Approaches & Decisions

### 4.1 MessageList Virtualization & Embedly State Preservation
- **Alternatives considered:**
  - *Pure `virtua` (`VList`)*: Fast (~3 KiB, automatic `ResizeObserver` height measurement, `:shift="true"` prepend anchoring), but unmounts scrolled-out rows, destroying Embedly iframes and losing video playback/scroll position.
  - *CSS `content-visibility: auto` (no JS virtualizer)*: Keeps iframes alive, but retains thousands of DOM nodes and Vue component instances in memory and degrades chathistory prepend anchoring on huge channels.
  - **`virtua` + Persistent Embed Pool (Selected):**
    - Use `virtua` (`VList`) for both `MessageList` and `Nicklist` (removing `vue-virtual-scroller` so we ship one lightweight virtualizer).
    - Decouple active inline `MediaViewer`/`UrlEmbed` instances into a bounded per-buffer **Embed Pool** (`EmbedPoolManager`, LRU cap configurable, default 12 active embeds per buffer; pinned/playing embeds prioritized against eviction) mounted in a sibling container outside `VList`.
    - When a message row with an active embed is visible inside `VList`, the pool projects that embed's live component/DOM into the row's `.kiwi-messagelist-embed-slot` via Vue `<Teleport>` (or persistent slot attachment).
    - When the row scrolls out of the virtual window, the `<Teleport>` disables (or moves back to the parking container) and the embed remains mounted in an off-screen parked container confined inside `.kiwi-wrap` (`position: absolute; left: -99999px; top: 0; visibility: hidden; pointer-events: none; contain: layout style;` — **never** `display: none`, which pauses or resets iframes in Firefox/Safari, and zero `position: fixed` escaping `.kiwi-wrap`).
    - Message row heights stay accurate because the pool caches each embed's last measured height (`ResizeObserver`) so returning rows reserve exact space without scroll jump.

### 4.2 Flat Lexical `IrcInput`
- **Alternatives considered:**
  - *`lexical-vue` + `@lexical/rich-text`*: Adds community wrapper overhead, CommonJS interop risk, and deeply nested block elements (headings/lists/quotes) that clash with IRC's flat formatting model.
  - **Headless `lexical` core + direct Vue 3 composable (Selected):**
    - Depend only on `lexical` (~22 KiB gz) + `@lexical/history` (undo/redo). No `@lexical/rich-text`, no `lexical-vue`.
    - Enforce a strict **2-level flat AST**: `RootNode` → flat `IrcLineNode`s (one per line) → flat children of `IrcTextNode` and `IrcEmojiNode`. No nested formatting elements ever exist in the tree.
    - `IrcTextNode` extends Lexical `TextNode` and carries explicit IRC metadata:
      - Bitmask/flags: `bold` (`\x02`), `italic` (`\x1D`), `underline` (`\x1F`), `strikethrough` (`\x1E`), `monospace` (`\x11`).
      - Explicit IRC colour indices: `fg` (`null | 0..99`) and `bg` (`null | 0..99`) per modern IRC formatting spec (0–15 standard mIRC + 16–98 extended palette, 99 = default).
    - `IrcEmojiNode` is an inline atomic node holding `{ ascii, code, url, alt }` that renders an inline `<img>` (or Unicode emoji) and serializes cleanly with automatic boundary spacing.
    - **Direct AST → IRC serializer (`src/libs/irc-input/ircSerializer.js`)**: Eliminates `htmlparser2` HTML-scraping completely. Computes **provably minimal-length IRC control sequences**:
      - Emits toggle diffs only for attributes that actually changed between adjacent runs.
      - Uses `\x0F` (reset all) whenever resetting + re-opening remaining styles produces strictly fewer bytes than closing each individual toggle/colour.
      - Emits minimal 1-digit colour codes (`\x034`) when the next character is not `[0-9]` (and not `,` if setting fg-only when bg is unset), and 2-digit zero-padded codes (`\x0304`) **only** when disambiguation is required (next char is `0–9`, or `,` followed by digit).
      - Handles clearing bg without clearing fg (or fg without bg) correctly per IRC formatting spec.
      - Closes/reopens active styles cleanly across line breaks (`\n`) and strips empty formatting-only runs.
    - **Paste / HTML import normalizer (`src/libs/irc-input/htmlToIrcAst.js`)**: Converts plain text, pasted IRC control codes, dragged emojis, and basic HTML (`<b>`, `<i>`, `<u>`, `<s>`, `<code>`, `<span style>`) into the flat `IrcLineNode`/`IrcTextNode` AST.
    - **Imperative `IrcInput` API (`defineExpose`)**: Expose a clean, documented method surface for `ControlInput`, input tools, and `addUi('input')` plugins: `insertText`, `insertEmoji`, `setColour`, `setBackgroundColour`, `toggleBold`, `toggleItalic`, `toggleUnderline`, `toggleStrikethrough`, `toggleMonospace`, `resetStyles`, `buildIrcText`, `getRawText`, `getCurrentWord`, `setCurrentWord`, `getCaretIdx`, `selectionToEnd`, `setValue`, `getValue`, `reset`, `focus`.
    - **Exhaustive Vitest suite**: Tests round-trips (`IRC -> AST -> IRC`, `HTML -> AST -> IRC`), byte-length optimality across combinations of fg/bg/bold/italic/underline/strikethrough/monospace/digits/commas/newlines/emojis, and edge cases (adjacent digits after colour, empty lines, colour resets).

### 4.3 Latest FontAwesome SVG + Build-Time Auto-Discovery (Option B)
- **Alternatives considered:**
  - *Manual icon registry + `@fortawesome/vue-fontawesome`*: Prone to unused-icon drift and pulls in `@fortawesome/fontawesome-svg-core` runtime.
  - **Custom Webpack Build-Time Scanner + Flat Icon Map + Multi-Plugin Registry (Selected):**
    - Install `@fortawesome/free-solid-svg-icons` and `@fortawesome/free-regular-svg-icons` (latest v6/v7) with **zero** `@fortawesome/fontawesome-svg-core`, `@fortawesome/vue-fontawesome`, or DOM scanning (`dom.watch()`).
    - Adapt `build/plugins/webpack/import-icons.js` (`ImportIconsPlugin`, registered in `build/configs/base.js` and paired with a shared `build/icons/generate-icons.js` helper for Vitest):
      - Scans `src/**/*.{vue,js}` at `beforeRun`/`watchRun` for `<KiwiIcon name="...">`, `<kiwi-icon name="...">`, dynamic ternary string literals (`:name="cond ? 'a' : 'b'"`), `kiwiIcon('...')`, `renderIconSvg('...')`, and `// svg-icons:` comment hints (plus a static allowlist for common plugin icons).
      - Uses `writeIfChanged` to avoid watch-mode rebuild loops, registers scanned files on `compilation.fileDependencies` in `afterCompile`, and emits clear warnings/errors for missing icons.
      - Emits `src/res/generated/icons.js` containing **explicit per-icon deep imports** (e.g. `import { faLock } from '@fortawesome/free-solid-svg-icons/faLock';`) exporting a flat icon path map `{ [iconName]: { width, height, path } }` split cleanly into `chunk-icons` via `build/configs/prod.js` — guaranteeing 0 unused icons even under CommonJS.
    - Create lightweight `<KiwiIcon name="..." :spin="..." :fixed-width="..." />` (exposed on `kiwi.components` / globally registered) rendering an inline `<svg class="kiwi-icon" viewBox="...">` directly from path data (`1em` / `currentColor`), plus `renderIconSvg()` for HTML string builders (`Html.js`).
    - **Plugin custom icon registry (`src/helpers/Icons.js` / `kiwi.icons`):** Layer a `shallowReactive` runtime registry over the build-time generated map so plugins can register custom SVG icons (`kiwi.icons.registerIcon(...)` / `registerIcons(...)`) and use both built-in and plugin-added icons in `<KiwiIcon>` / `renderIconSvg()`, with late-registered icons updating mounted components reactively. Handle duplicate registrations across multiple plugins gracefully without throwing: identical normalized definitions are an idempotent no-op, while conflicting definitions warn (`Logger.warn`) and keep the first registration by default (with optional `{ overwrite: true }` opt-in and encouraged namespaced names like `'myplugin:icon-name'`).
    - Replace all 41 FA4 icons and 4 CSS `::before` pseudo-elements (`base.css`, `ChannelList.vue`); remove `font-awesome` 4.7 (~496 KiB fonts removed).

### 4.4 Bundle Optimization under CommonJS & Testing Stack
- **CommonJS & Tree-Shaking:**
  - Keep `modules: 'commonjs'` for files containing `'kiwi public'` (via Babel `overrides` or explicit config) while allowing non-public modules and ESM `node_modules` (`virtua`, `lexical`, `i18next`, `vue`) to retain ESM for full Webpack 5 tree-shaking. Verify `window._kiwi_exports` and `kiwi.replaceModule()` with unit + E2E tests.
  - Drop `lodash` (~70 KiB+) → native JS + tiny focused helpers (`src/helpers/utils.js`).
  - Drop `xhr` → native `fetch()`.
  - Drop `tinycon` → ~30-line canvas favicon badge helper (`src/libs/FaviconBadge.js`).
  - Drop `vue-virtual-scroller` → replaced by `virtua`.
  - Drop `less` / `less-loader` → **Dart Sass (`sass` + `sass-loader`)** + PostCSS (`autoprefixer`), custom properties, and `ResizeObserver` container-size classes (100% Safari 14.1+ safe).
  - Remove `@babel/runtime-corejs3` / heavy Core-JS 3 polyfills (modern `.browserslistrc` already drops IE 11).
  - Keep `buffer` and `stream-browserify` only while `irc-framework` requires them (tracked in `irc-framework-improvements.md`).
- **Testing:**
  - **Vitest** (`vitest`, `@vitejs/plugin-vue`, `jsdom`, `@vitest/coverage-v8`) replaces Jest, `babel-jest`, `@vue/vue3-jest`, and `babel-plugin-istanbul`.
  - **Playwright** (`@playwright/test`) runs real Chromium (and optionally Firefox/WebKit) E2E suites against a lightweight Node mock IRC WebSocket server (`tests/e2e/mock-irc-server.js`) so tests are fast, deterministic, and offline-capable.

---

## 5. Visual Identity, Message Layouts & Embedded Mode

### 5.1 Spatial Architecture & Container Queries
- Familiar 3-pane KiwiIRC silhouette:
  - **Left (`StateBrowser`)**: Networks, channels, queries, unread/highlight badges, quick filter, settings/account footer.
  - **Center (`Container`)**: Compact header (channel name, topic preview, mode/info/search/sidebar toggles, plugin slots) + virtualized `MessageList` + `ControlInput`.
  - **Right (`Sidebar`)**: Collapsible panel for `Nicklist`, `UserBox`, `ChannelInfo`/settings, and plugin tabs.
- **Container-query responsiveness** (`container-type: inline-size; container-name: kiwi-app` on `.kiwi-wrap`):
  - **Wide (`>= 900px`)**: All 3 panes visible when sidebar pinned; spacious desktop ergonomics.
  - **Medium (`560px – 899px`)**: Persistent or collapsible `StateBrowser`, overlay `Sidebar`.
  - **Narrow / Mobile (`< 560px`)**: Full-width chat with slide-over drawers for `StateBrowser` and `Sidebar`.
  - **Ultra-narrow / Side-panel Embed (`< 380px`)**: Tight paddings, auto-collapsed input toolbar, stream-optimized spacing—works cleanly even inside a 300px column next to a 1920px desktop video player!

### 5.2 Four Unified Message Layouts
All four layouts share one core `MessageRow.vue` + shared subcomponents (`MessageBody.vue`, `MessageReplyHeader.vue`, `MessageReactions.vue`, `MessageActions.vue`, `MessageEmbedSlot.vue`), varying layout via CSS classes/slots instead of duplicating 1,000+ lines of template/JS logic:

1. **`modern`** — Grouped messages with avatars, author header (nick + mode badge + optional bot badge + timestamp), comfortable vertical spacing, subtle hover action bar (reply, react, info/more).
2. **`compact`** — Merged classic/dense IRC layout: single-line rhythm `[HH:MM:SS] <@nick> message`, aligned nick column on wide containers collapsing gracefully to inline `<@nick>` on narrow containers, no avatars, optional monospace.
3. **`stream`** — Purpose-built for narrow embeds (beside video players) and high-velocity live chat: inline `[mini-avatar/mode-badge] nick: message` wrapping across 100% width with zero left gutter, optional hover-only timestamps, crisp high-density readability at 280–380px widths.
4. **`bubbles`** — Conversational bubble layout: incoming messages left-aligned in soft surface bubbles, own messages right-aligned in accent-tinted bubbles, grouped tails for consecutive messages from the same author, great for queries and mobile touch screens.

### 5.3 First-Class Embedded / Fixed-Channel Mode
Configurable via `config.json` / `window.kiwiConfig` / URL params under `layout`:
```js
layout: {
    mode: 'full',            // 'full' | 'embedded'
    mountTarget: '#app',     // custom CSS selector or DOM element when embedded into host page
    autoMount: true,         // if false, host calls window.kiwi.mount(elOrSelector) / unmount()
    assetBaseUrl: '',        // optional base URL for static/locales & static/themes when embedded on another path
    showStateBrowser: true,  // defaults false in 'embedded' mode
    showHeader: true,        // 'full' | 'minimal' | false (defaults 'minimal' in 'embedded')
    showSidebar: true,       // defaults false/closed in 'embedded' (still toggleable if allowed)
    allowChannelSwitch: true,// defaults false when fixedChannel is set
    fixedChannel: '',        // lock UI to a single channel (e.g. '#stream-chat')
    defaultMessageLayout: '',// optional override (e.g. 'stream' in 'embedded' mode)
}
```
- **Host-page isolation in `embedded` mode** *(architectural call)*:
  - All CSS resets, tokens, and component styles are scoped under `.kiwi-wrap` inside CSS `@layer`s (`#app` height rule lives only on standalone page shell, while `.kiwi-wrap` fills `100%` of whatever mount container the host provides).
  - Automatically disable host-mutating side effects in `embedded` mode: `WindowTitle` (`document.title`), `FaviconBadge`, `warnOnExit` (`window.onbeforeunload`), and global `document` keyboard shortcuts (`Ctrl+O`, `Ctrl+[`, `Ctrl+]`, `Ctrl+S`)—scoping shortcuts to focus inside `.kiwi-wrap` instead.
  - Keep single-instance `state` architecture; support deferred mounting via `layout.autoMount: false` + `kiwi.mount(target)` / `kiwi.unmount()`.
- **`fixedChannel` + `allowChannelSwitch: false` runtime behavior** *(architectural call)*:
  - Keep the active buffer locked to `fixedChannel`; auto-join/rejoin `fixedChannel` on connect.
  - Route server notices and connection errors inline to `fixedChannel` (rather than switching to `*`).
  - Block `/join`, `/part`, and `/query` buffer switching and ignore clicks on `#otherchannel` links; nick clicks still open `UserBox` only when `showSidebar` permits it.

### 5.4 Semantic Design Token Architecture & 12 Built-In Themes (SCSS → Unminified Committed CSS)
- **Authoring & Packaging:** Author all themes as structured SCSS maps in `src/styles/themes/<name>.scss` validated by `src/styles/tokens/_schema.scss` and `src/styles/themes/_builder.scss`. Compile them via `scripts/build-themes.js` (`yarn build:themes`) and a Webpack build hook (`build/plugins/webpack/theme-compiler-plugin.js`, writing only when content changes so normal builds don't churn git!) into **unminified, human-readable, well-commented** `static/themes/<name>/theme.css` files committed directly into the repo so users/admins can easily download and customize them.
- Bundle the **Default** theme's fallback tokens inside `src/styles/main.scss` (zero FOUC, works offline/embedded immediately), and keep all **12 built-in themes** as unminified `.kiwi-wrap { --kiwi-... }` files under `static/themes/<name>/theme.css` loaded by `ThemeManager` (respecting `assetBaseUrl` and preserving runtime `Custom` theme URL loading):
  - **9 classic themes:** `Default`, `Dark`, `Coffee`, `GrayFox`, `Nightswatch` (**very black/dark canvas** `#000`/`#050506`/`#0c0c0e`/`#141417` with **dark grey highlights** for buttons/active states and **muted low-saturation, readable-contrast nick/avatar colours**), `Osprey`, `Radioactive` (CRT green aesthetic + `prefers-reduced-motion`), `Sky`, `Elite`
  - **3 new themes:** `Midnight` (modern deep-navy dark showcase), `Nordic` (modern cool-slate light/muted showcase), `High Contrast` (WCAG AAA-oriented accessibility theme)
- Every built-in theme defines only semantic tokens (replacing the 1,094-line `base.css` and 1,227-line standalone `radioactive` fork):
- **Surfaces:** `--kiwi-bg-canvas`, `--kiwi-bg-surface`, `--kiwi-bg-elevated`, `--kiwi-bg-subtle`, `--kiwi-bg-browser`, `--kiwi-bg-sidebar`, `--kiwi-bg-header`, `--kiwi-bg-input`, `--kiwi-bg-bubble-in`, `--kiwi-bg-bubble-out`
- **Text:** `--kiwi-text-primary`, `--kiwi-text-secondary`, `--kiwi-text-muted`, `--kiwi-text-inverse`, `--kiwi-text-browser`
- **Borders & Elevation:** `--kiwi-border-subtle`, `--kiwi-border-default`, `--kiwi-border-strong`, `--kiwi-shadow-sm`, `--kiwi-shadow-md`
- **Brand & Semantic:** `--kiwi-accent`, `--kiwi-accent-hover`, `--kiwi-accent-subtle`, `--kiwi-success`, `--kiwi-warning`, `--kiwi-danger`, `--kiwi-info`, `--kiwi-highlight-bg`, `--kiwi-highlight-border`, `--kiwi-unread-marker`
- **Typography & Scale:** `--kiwi-font-sans`, `--kiwi-font-mono`, `--kiwi-font-size-base`, `--kiwi-radius-sm/md/lg`, `--kiwi-space-1..6`
- **IRC Palette:** `--kiwi-irc-0` through `--kiwi-irc-15` (theme-tuned for contrast) + full 16–98 extended palette in base layer.

### 5.5 Decoupled Local Storage & Persistence Architecture
Today `StatePersistence` serializes global `user_settings` and the full `networks` array (including connection credentials, buffers, buffer settings, and `latest_messages`) into a single JSON blob (`kiwi-state`), making it impossible to persist per-channel settings without also saving full network definitions.

The modernized persistence layer (`src/libs/StatePersistence.js` + `src/libs/storage/Local.js`) decouples storage into **independently toggleable scopes** configured under `storage`:
```js
storage: {
    keyPrefix: 'kiwi-state',     // base prefix (still respects legacy startupOptions.state_key)
    saveGlobalSettings: true,    // persist user_settings (theme, language, layout, global buffer defaults)
    saveNetworks: true,          // persist saved network definitions, connection info & buffer lists
    saveNetworkSettings: true,   // persist per-network settings keyed by normalized 005 NETWORK name
    saveBufferSettings: true,    // persist per-buffer settings keyed by (005 NETWORK name, buffer.name.toLowerCase())
    saveLatestMessages: false,   // optional last-N message previews per buffer
}
```
- **IRC `005` (`RPL_ISUPPORT`) `NETWORK` key resolution:**
  - Buffer settings and network settings are indexed by a normalized network key: `network.ircClient.network.options.NETWORK` (from IRC `005` `RPL_ISUPPORT`, lowercased/trimmed), falling back to `network.connection.server.toLowerCase()` or `network.name.toLowerCase()` until `005` arrives.
  - Buffer names are always normalized with `.toLowerCase()` (RFC/IRCv3 case-insensitive lookup) so `#KiwiIRC` and `#kiwiirc` resolve to the same stored buffer settings record.
  - When `005` `RPL_ISUPPORT` arrives (`server options` event in `IrcClient.js`), `StatePersistence` automatically hydrates stored network & buffer settings for the resolved `NETWORK` name onto existing and newly joined buffers—even when `saveNetworks: false` (e.g. embedded/fixed-channel or single-server stateless deployments).
- **Separate storage records & event-driven writes (no `deep: true` polling):**
  - Store `<prefix>:global`, `<prefix>:networks`, `<prefix>:netsettings:<netKey>`, and `<prefix>:bufsettings:<netKey>` independently (with a one-way legacy read fallback from `<prefix>` if present).
  - Replace `deep: true` watchers and `JSON.stringify` polling in `StatePersistence.js` with targeted debounced saves triggered by explicit state mutation events (`setting.changed`, `buffer.setting.changed`, `network.setting.changed`, `network.new/removed`, `buffer.new/close`).

### 5.6 Key UX Fixes & User-Requested Features
All 13 recurring user pain points are explicitly addressed across Plans 05–22:
1. **Persistent smart ignore system (Plans 06, 20):** Mask-based `IgnoreManager` (`nick!user@host` wildcards + `$a:account` matching) persisted per `005 NETWORK` / globally so ignores survive quit/part/rejoin & nick changes, with a dedicated management UI in Settings.
2. **Ignored users cannot open PM buffers (Plan 06):** Check `IgnoreManager` *before* creating a query buffer; drop/suppress PM opening and optionally log a single rate-limited note in the server (`*`) buffer.
3. **Parting busy channels never reopens buffers (Plan 05):** Track `partingBuffers` on `NetworkState` when `removeBuffer()` sends `PART`, dropping in-flight channel messages until the server confirms our own `PART` (or timeout).
4. **Network Disconnect button (Plans 17, 19):** Explicit Disconnect action in `StateBrowserNetwork` and `ServerView`/`ContainerHeader` that sends `QUIT`, pauses auto-reconnect, and keeps the network + buffers intact for later reconnection.
5. **About KiwiIRC page (Plan 20):** Dedicated `AboutKiwi.vue` view showing version (`__VERSION__`), git commit hash (`__COMMITHASH__` + copy button), license, credits/thanks, and active IRCv3 capabilities.
6. **Consistent startup screens (Plan 21):** Unified layout, form controls, error banners, and narrow/embedded responsiveness across all 5 startups (`Welcome`, `CustomServer`, `KiwiBnc`, `ZncLogin`, `Personal`).
7. **Export buffer to `.txt` & reliable copy (Plan 16):** Cross-browser multi-message copy (via `copy` event `clipboardData` + Clipboard API, zero `execCommand`) plus full human-readable `.txt` buffer export download (`/export` + UI button).
8. **CAPTCHA on reconnect (Plan 19):** App-level / network-aware `Captcha.vue` handling `CAPTCHA NEEDED` during both initial connect and reconnect, clearing stale tokens immediately on send/disconnect and properly resetting/removing CAPTCHA widgets.
9. **Scroll-to-bottom button (Plan 16):** Floating "Scroll to bottom" pill with unread count indicator whenever scrolled up in `MessageList`.
10. **Post-connect SASL login (Plans 07, 13, 20):** IRCv3 SASL 3.2 post-registration `AUTHENTICATE` flow exposed via `/sasl`, `SelfUser`, and `NetworkSettings` when `sasl` cap is negotiated.
11. **User-adjustable font size (Plans 09, 20):** Persisted `fontSize` setting driving `--kiwi-font-size-base` on `.kiwi-wrap` (works smoothly across all 4 layouts and `virtua` dynamic row measurement).
12. **Embedding inside another Vue 3 project (Plans 11, 22):** Isolated Vue 3 app instance lifecycle (`createKiwiApp` / `kiwi.mount(el)` / `kiwi.unmount()`) with scoped `.kiwi-*` CSS and zero global Vue/host-page state collisions.
13. **Zero hidden/overflowing buttons on mobile (Plans 11, 13, 17, 18, 21, 22):** Responsive flex-wrap, scrollable tabs, and explicit overflow `...` menus in `ContainerHeader` & `ControlInput` verified by automated Playwright mobile overflow checks.

---

## 6. IRCv3 Roadmap Summary

### Included in `plans2/` (Plans 07 & 08)
All conform to `docs-temp/ircv3-specifications/`:
- **Already present (refactored cleanly):** `cap-notify`, `batch`, `multi-prefix`, `message-tags`, `server-time`, `sasl`, `away-notify`, `invite-notify`, `account-notify`, `account-tag`, `extended-join`, `userhost-in-names`, `chghost`, `setname`, `draft/chathistory`, `+typing`, `whox`, `monitor`, `websocket`.
- **Added in Plan 07 (Protocol Foundation):**
  - Modular IRCv3 middleware registry (`src/libs/ircv3/`)
  - `echo-message` (optimistic send + `msgid`/`label` reconciliation, zero duplicate flicker)
  - `standard-replies` (`FAIL` / `WARN` / `NOTE` structured events & inline UI notices)
  - `labeled-response` (`label` tag correlation + `ACK` + `labeled-response` batch matching)
  - `utf8-only`, `bot-mode` (WHOX + WHOIS + message/nicklist bot badge), `network-icon` (`draft/ICON`)
- **Added in Plan 08 (Interactive Features):**
  - `draft/read-marker` (`MARKREAD` bidirectional sync with `buffer.last_read` & unread badges)
  - `+reply` & `+draft/channel-context` (reply quote headers, jump-to-message, reply composer bar)
  - `+draft/react` & `+draft/unreact` (message reaction aggregation, reaction chips, quick picker)
  - `draft/message-redaction` (`REDACT` command + redacted placeholder state + delete action)
  - `netsplit` / `netjoin` batch collapsing into concise expandable summary lines
  - Full modern IRC formatting support (`\x1E` strikethrough, `\x11` monospace, 0–99 colour palette)

### Deferred for Upstream `irc-framework` Improvements
Cataloged in [irc-framework-improvements.md](./irc-framework-improvements.md): nested `BATCH` support (unblocking `draft/multiline` inside `chathistory`), `client.action()` tag support, CAP 3.2 modifiers, `SCRAM-SHA-256` SASL, and native handlers for `standard-replies`, `labeled-response`, `chathistory`, `read-marker`, `message-redaction`, `multiline`, `channel-rename`, `metadata-2`, `account-registration`, and removing Node `Buffer`/`stream` browser polyfills.

---

## 7. Phased Plan Breakdown (22 Small, Quota-Friendly, Revert-Safe Plans)

Each plan is intentionally small (~3–6 focused tasks) so it fits cleanly within a single usage window, can be cleanly reverted if needed, and runs a single **end-of-plan verification gate** (lint + unit + build + relevant E2E):

| Plan | File | Focus & Deliverable |
|---|---|---|
| **01** | `01-vitest-migration.md` | Replace Jest with Vitest (`@vitejs/plugin-vue`, `jsdom`, v8 coverage), convert 12 existing specs, update ESLint globals/ignores, record baseline bundle & perf metrics |
| **02** | `02-dependency-updates-and-playwright.md` | Update dependencies to latest safe versions, add Playwright E2E harness + local mock IRC WebSocket server + baseline smoke tests |
| **03** | `03-deps-and-bundle-cleanup.md` | Remove `lodash`, `xhr`, `tinycon`, Core-JS 3 polyfill bloat; tune Babel `overrides` so ESM libs tree-shake while `'kiwi public'` stays CommonJS |
| **04** | `04-fontawesome-svg-system.md` | Build-time Webpack icon-scanner plugin + deep per-icon FA SVG imports + `<KiwiIcon>` component; migrate all 41 FA4 icons & 4 CSS `::before` glyphs; remove `font-awesome` 4.7 |
| **05** | `05-core-state-and-composables.md` | Core state performance overhaul (O(1) lookups, incremental sorted message insert, reduced Proxy churn) + Vue 3 composables (`useState`, `useListener`, `useTimer`, `useTheme`, `useI18n`) |
| **06** | `06-decoupled-storage-persistence.md` | Decoupled local storage scopes (`globalSettings`, `networks`, `networkSettings`, `bufferSettings`) keyed by IRC `005` `NETWORK` name + case-insensitive buffer names, event-driven saves |
| **07** | `07-ircv3-protocol-foundation.md` | Modular `src/libs/ircv3/` middleware registry, extended `Message` metadata model, `echo-message`, `standard-replies`, `labeled-response`, `utf8-only`, `bot-mode`, `network-icon` |
| **08** | `08-ircv3-interactive-features.md` | `draft/read-marker`, `+reply`, `+draft/channel-context`, `+draft/react`/`+draft/unreact`, `draft/message-redaction`, `netsplit`/`netjoin` collapsing, extended IRC formatting (`\x1E`, `\x11`, 0–99 colours) |
| **09** | `09-css-layer-architecture-and-primitives.md` | Drop Less → **SCSS (`sass` + `sass-loader`)** + PostCSS (`autoprefixer`) under `src/styles/`, unscoped `.kiwi-*` + `:where(.kiwi-wrap)` resets, semantic token schema (Default fallback bundled), `.u-*` primitives |
| **10** | `10-built-in-themes-rebuild.md` | SCSS theme builder + `build:themes` generator emitting **unminified, committed** `static/themes/<name>/theme.css` for all **12 themes** (9 classic incl. true-black muted `Nightswatch`, + `Midnight`, `Nordic`, `High Contrast`); remove `base.css` & standalone `radioactive` fork; update `ThemeManager` |
| **11** | `11-responsive-shell-and-embedded-mode.md` | Redesign `App`, `Container`, `ContainerHeader`, `Sidebar`, `SidebarState` in `<script setup>` with `ResizeObserver` container-size classes + Embedded / Fixed-Channel mode + host isolation + `kiwi.mount()` |
| **12** | `12-lexical-irc-core-and-serializer.md` | Headless flat-AST `lexical` IRC engine (`IrcLineNode`, `IrcTextNode` bitmask + fg/bg 0–99 colours, `IrcEmojiNode`, `@lexical/history`, paste/HTML normalizer, optimal-length IRC serializer) + exhaustive Vitest suite |
| **13** | `13-irc-input-and-control-bar.md` | Redesign `IrcInput`, `ControlInput`, `ReplyBanner`, `SelfUser`, `TypingUsersList` in `<script setup>`, wiring Lexical core + `defineExpose` API + plugin input slots |
| **14** | `14-input-tools-and-autocomplete.md` | Redesign `AutoComplete`, `TextStyle` (fg + bg 0–99 colour picker & style toggles), `Emoji`, and `EmojiProvider` in `<script setup>` |
| **15** | `15-virtua-nicklist-and-embed-pool.md` | Migrate `Nicklist`/`NicklistUser` to `virtua` (drop `vue-virtual-scroller`), build Persistent Embed Pool (`EmbedPoolManager`, `<EmbedPoolHost>`, `<MessageEmbedSlot>`, modernized `MediaViewer` & `UrlEmbed`) |
| **15b** | `15b-mediaviewer-resize-and-popout.md` | User-resizable MediaViewer/chat split (accessible splitter, persisted height) + pop-out into a movable/resizable floating window inside `.kiwi-wrap` (single live instance via Teleport, no iframe reload) |
| **16** | `16-messagelist-and-unified-layouts.md` | Redesign `MessageList` onto `virtua` + unified `MessageRow`/`MessageBody` supporting all 4 layouts (`modern`, `compact`, `stream`, `bubbles`) + IRCv3 UI (replies, reactions, redaction, bot badge) + copy handler |
| **16b** | `16b-nick-column-resize.md` | User-resizable nick column (max-width, drag handle, persisted) for `compact` layout via shared `--kiwi-nick-col-width`; extension of Plan 16 |
| **17** | `17-state-browser-redesign.md` | Redesign `StateBrowser`, `StateBrowserNetwork`, `StateBrowserBuffer`, `StateBrowserUsermenu` in `<script setup>` |
| **18** | `18-channel-and-user-sidebar-views.md` | Redesign `UserBox`, `ChannelInfo`, `ChannelBanlist`, `ChannelInvitelist`, `SidebarAboutBuffer`, `SidebarSectionSettings`, `MessageInfo`, `AwayStatusIndicator`, `TypingStatusIndicator` in `<script setup>` |
| **19** | `19-server-channel-list-and-status-views.md` | Redesign `ServerView`, `ChannelList` (`virtua` for 10k+ channels), `BufferKey`, `NotConnected`, `LoadingAnimation`, `Captcha`, `StartupError` in `<script setup>` |
| **20** | `20-settings-views-redesign.md` | Redesign `AppSettings` (4 layouts, decoupled storage toggles, themes), `BufferSettings`, `NetworkSettings`, `SettingsAdvanced`, `SettingsAliases`, `ServerSelector` in `<script setup>` |
| **21** | `21-startups-and-utility-components.md` | Redesign all 5 `startups/*` screens (`CommonLayout`, `Welcome`, `CustomServer`, `KiwiBnc`, `Personal`, `ZncLogin`) and `components/utils/*` (`TabbedView`, `TabbedTab`, `Input*`, `TransitionExpand`, `PluginWrapper`) in `<script setup>` |
| **22** | `22-final-a11y-perf-bundle-and-e2e-qa.md` | Final cleanup, WCAG AA & keyboard a11y audit across all 12 themes & 4 layouts, bundle size & perf benchmark verification vs Plan 01 baseline, full Playwright E2E regression suite |

---

## 8. Left to Builders

- Micro-copy polish, exact animation curves, and minor spacing adjustments within the semantic token scale.
- Internal decomposition of small helper files within each plan's declared module boundary.
- Exact visual theme palette tweaks (provided WCAG AA contrast targets are met on text/surfaces).
