# Plan 04: Build-Time Discovered FontAwesome SVG Icon System

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Replace legacy `font-awesome` 4.7 webfonts (~496 KiB) with latest FontAwesome SVG icons discovered automatically at build time using per-icon deep imports into a flat path map (zero `@fortawesome/fontawesome-svg-core` / `@fortawesome/vue-fontawesome` runtime overhead, zero DOM scanning, zero unused icons even under CommonJS), a lightweight `<KiwiIcon>` component, and a reactive multi-plugin custom icon registry.

**Architecture:** Adapt `build/plugins/webpack/import-icons.js` (`ImportIconsPlugin`, backed by shared `build/icons/generate-icons.js` for Vitest) to scan `src/**/*.{vue,js}` for `<KiwiIcon name="...">`, `<kiwi-icon name="...">`, dynamic ternaries, `kiwiIcon('...')`, `renderIconSvg('...')`, and `// svg-icons:` comment hints plus a small allowlist, emitting `src/res/generated/icons.js` as a flat `{ [name]: { width, height, path } }` map via per-icon deep imports (`@fortawesome/free-solid-svg-icons/faLock`, `@fortawesome/free-regular-svg-icons/faFaceSmile`) split into `chunk-icons` in `build/configs/prod.js`. Layer a `shallowReactive` runtime registry (`src/helpers/Icons.js`, exposed as `kiwi.icons`) over the generated built-in icons so plugins can register custom SVG icons with graceful multi-plugin duplicate handling. Migrate all 41 FA4 icons + 4 CSS `::before` glyphs and remove `font-awesome` 4.7.

**Tech Stack:** `@fortawesome/free-solid-svg-icons`, `@fortawesome/free-regular-svg-icons`, Webpack 5 (`build/configs/base.js`, `build/configs/prod.js`), Vue 3 `<script setup>`.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.3)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Zero `@fortawesome/fontawesome-svg-core`, `@fortawesome/vue-fontawesome`, or DOM scanning (`dom.watch()`); zero full-pack barrel imports (`import { fas } from ...` forbidden).
- Keep `.kiwi-*` class prefixes (`kiwi-icon`, `kiwi-icon--spin`, `kiwi-icon--fw`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Dynamic icon bindings (e.g. `connection.tls ? 'lock' : 'lock-open'`, `collapsed ? 'square-plus' : 'square-minus'`, `showPrevTopics ? 'caret-up' : 'caret-down'`) MUST be picked up by the scanner (via ternary literal extraction, `kiwiIcon('...')`, `// svg-icons:` comment hints, or allowlist) and emit clear missing-icon build warnings/errors in dev/build if an icon name is invalid or missing.
- `Html.js` link preview handle (`fa fa-share-square`) injects raw HTML inside `v-html` — render an inline `<svg>` string via `renderIconSvg('arrow-up-right-from-square')` backed by the same icon registry (built-in + plugin-registered) so `Html.js` needs zero FA CSS.
- The 4 CSS pseudo-elements (`\f233` server, `\f006` star, `\f059` circle-question in `base.css`/`radioactive/theme.css`, and `\f007` user in `ChannelList.vue`) MUST be moved into proper `<KiwiIcon>` template elements so no `font-family: FontAwesome` rules remain anywhere.
- Generated `src/res/generated/icons.js` MUST be gitignored and auto-generated before Webpack AND Vitest runs (via `build/icons/generate-icons.js` shared by `build/plugins/webpack/import-icons.js` and `tests/setup.js`), using `writeIfChanged` and `afterCompile` `fileDependencies` watching to avoid watch-mode rebuild loops or missed edits.
- Multi-plugin custom icon registry (`kiwi.icons`): plugins can register custom SVG icons (`{ width, height, path }`, FA `{ icon: [w, h, ..., path] }`, `{ viewBox, body }`, or `{ paths, viewBox }`) and render both built-in and plugin icons in `<KiwiIcon>` / `renderIconSvg()`. Mounted `<KiwiIcon>` instances MUST update reactively if a plugin registers an icon late. Duplicate registrations across plugins MUST NOT throw: identical normalized definitions are idempotent no-ops (no warning), while conflicting definitions (or collisions with built-in icons) warn via `Logger.warn` and keep the first definition unless `{ overwrite: true }` is explicitly passed.
- `build/plugins/eslint-rules/class-name-prefix.js` should remove the legacy `fa` / `fa-` exemption once migration completes.

---

### Task 1: Build Icon Scanner & Generator (`build/icons/generate-icons.js` + `build/plugins/webpack/import-icons.js`)

**Files:**
- Create: `build/icons/generate-icons.js`
- Create/Update: `build/plugins/webpack/import-icons.js`
- Modify: `build/configs/base.js` (register `ImportIconsPlugin`)
- Modify: `build/configs/prod.js` (ensure `chunk-icons` splitChunk cacheGroup covers `src/res/generated/icons.js` and `@fortawesome/free-(solid|regular)-svg-icons`)
- Modify: `vitest.config.js` / `tests/setup.js` (ensure generated icon registry exists for unit tests)
- Modify: `.gitignore` (add `src/res/generated/icons.js`)
- Modify: `package.json` (add latest `@fortawesome/free-solid-svg-icons`, `@fortawesome/free-regular-svg-icons`; ensure zero `@fortawesome/fontawesome-svg-core` / `@fortawesome/vue-fontawesome`)

**Interfaces:**
- Produces:
  - `build/icons/generate-icons.js`: exports `generateIconsRegistry({ rootDir, outFile, extraIcons })`.
    - Scans `src/**/*.{vue,js}` for:
      - `<KiwiIcon ... name="foo"` / `<kiwi-icon ... name="foo"`
      - Ternary/literal icon names inside `:name="cond ? 'a' : 'b'"`
      - `kiwiIcon('foo')` and `renderIconSvg('foo')` calls
      - `// svg-icons: foo, regular:bar` (and `<!-- svg-icons: ... -->` / `/* svg-icons: ... */`) comment hints for dynamic icon names
    - Supports `regular:` prefix (e.g. `'regular:face-smile'`) for `@fortawesome/free-regular-svg-icons/fa...` and defaults to `@fortawesome/free-solid-svg-icons/fa...`.
    - Converts kebab-case icon names (`caret-down`) to camelCase deep import paths (`@fortawesome/free-solid-svg-icons/faCaretDown`).
    - Reports clear missing-icon warnings/errors (including the referencing source file path) if any referenced icon file does not exist in `node_modules/@fortawesome/...`.
    - Uses `writeIfChanged` so `src/res/generated/icons.js` is written ONLY when content bytes differ (avoids infinite Webpack watch rebuild loops!).
  - `build/plugins/webpack/import-icons.js`: `ImportIconsPlugin` hooking `beforeRun`, `watchRun`, `thisCompilation` (emitting scanner warnings), and `afterCompile` (registering all scanned source files on `compilation.fileDependencies` so watch mode picks up edits even after warning-only compilations).
  - `src/res/generated/icons.js`: exports `ICONS` map `{ [name]: { width, height, path } }` (extracted from each FA icon's `.icon` tuple `[w, h, ligatures, unicode, svgPathData]`) without importing `@fortawesome/fontawesome-svg-core`.

- [x] **Step 1: Install latest `@fortawesome/free-solid-svg-icons` and `@fortawesome/free-regular-svg-icons`**
- [x] **Step 2: Implement `build/icons/generate-icons.js` and `build/plugins/webpack/import-icons.js`**
  - Wire `ImportIconsPlugin` in `build/configs/base.js` and verify `chunk-icons` splitChunk in `build/configs/prod.js` isolates generated icon data + FA icon modules cleanly.
  - Include a small `extraIcons` allowlist for common plugin icons (`plug`, `puzzle-piece`, `bell`, `comment`, `check`, `xmark`, `circle-info`, `triangle-exclamation`, `gear`).

---

### Task 2: Create `<KiwiIcon>` Component & Multi-Plugin Icon Registry (`src/helpers/Icons.js`)

**Files:**
- Create: `src/components/utils/KiwiIcon.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Create: `src/helpers/Icons.js` (`'kiwi public'`)
- Modify: `src/main.js` (globally register `KiwiIcon` / `kiwi-icon`)
- Modify: `src/libs/GlobalApi.js` (expose `this.components = { KiwiIcon }` and `this.icons = Icons` for plugins)
- Test: `tests/unit/KiwiIcon.spec.js`

**Interfaces:**
- Produces:
  - `<KiwiIcon name="lock" :spin="false" :fixed-width="true" :label="''" />`
    - Resolves `name` reactively from the layered icon registry (runtime plugin icons + build-time built-in `ICONS`), so late-registered plugin icons render automatically when registered after mount.
    - Renders `<svg class="kiwi-icon" :class="{ 'kiwi-icon--spin': spin, 'kiwi-icon--fw': fixedWidth }" :viewBox="viewBox" :aria-hidden="!label" :aria-label="label || undefined" role="img" focusable="false">` supporting single-path `path`, multi-path `path` array / `paths`, or safe SVG geometry `body` (`{ viewBox, body }`).
    - CSS: `display: inline-block; height: 1em; width: auto; vertical-align: -0.125em; overflow: visible;` (with `.kiwi-icon--fw { width: 1.25em; }` and `@keyframes kiwi-icon-spin`).
  - `src/helpers/Icons.js` (exposed on `kiwi.icons`):
    - Maintains a `shallowReactive` runtime icon registry layered cleanly over build-time generated `ICONS`.
    - `registerIcon(name, def, opts = {})`: accepts `{ width, height, path }` (`path` as string or `string[]`), FA icon object (`{ icon: [w, h, ..., path] }`), `{ viewBox, body }` (safe SVG geometry), or `{ paths, viewBox }`. Normalizes definitions and enforces multi-plugin collision rules:
      - Identical normalized definition already registered → idempotent no-op (no warning, returns `{ registered: false, duplicate: 'identical', name }`).
      - Different definition for an already-registered or built-in icon → do NOT throw; keep existing definition by default and log `Logger.warn(...)` unless `{ overwrite: true }` is passed; encourage optional plugin-namespaced names (e.g. `'myplugin:bell'`).
    - `registerIcons(map, opts = {})`: batch-registers `{ [name]: def }` via `registerIcon`.
    - `hasIcon(name)`, `getIcon(name)`, `listIcons()`
    - `kiwiIcon(name)`: identity/lookup helper + scanner marker.
    - `renderIconSvg(name, extraClass = '')`: renders an inline `<svg>` HTML string for both built-in and plugin-registered icons (used by `renderers/Html.js`).

- [x] **Step 1: Implement `src/helpers/Icons.js` and `src/components/utils/KiwiIcon.vue`**
- [x] **Step 2: Register globally in `src/main.js` and expose `kiwi.icons` / `kiwi.components.KiwiIcon` on `GlobalApi`**
- [x] **Step 3: Write `tests/unit/KiwiIcon.spec.js`** covering:
  - Built-in single-path / multi-path SVG rendering, `spin` / `fixedWidth` classes, and `renderIconSvg` (including plugin-registered icons).
  - Custom plugin icon rendering (both `{ width, height, path }`, FA `{ icon: [...] }`, `{ viewBox, body }`, and namespaced `'myplugin:bell'`), plus reactive re-render when an icon is registered after `<KiwiIcon>` mounts.
  - Identical multi-plugin duplicate registration (idempotent no-op, zero warnings, returns `{ registered: false, duplicate: 'identical', name }`).
  - Conflicting multi-plugin (and built-in) duplicate registration (first-wins + `Logger.warn`, does NOT throw).
  - Explicit `{ overwrite: true }` replacing an existing icon definition.

---

### Task 3: Migrate All 41 FA4 Icons + 4 CSS Pseudo-Elements & Remove `font-awesome` 4.7

**Files:**
- Modify: All `.vue` files containing `<i class="fa fa-*">` (~25 components)
- Modify: `src/libs/renderers/Html.js` (replace `fa fa-share-square` with `renderIconSvg('arrow-up-right-from-square', 'kiwi-messagelist-message-linkhandle-icon')`)
- Modify: `src/components/StateBrowserNetwork.vue` & `src/components/StateBrowserBuffer.vue` & `src/components/ChannelList.vue` (replace the 4 CSS `::before` FA glyphs `\f233`, `\f006`, `\f059`, `\f007` with `<KiwiIcon>`)
- Modify: `src/components/App.vue` (remove `@import "~font-awesome/less/..."` lines)
- Modify: `static/themes/common/base.css` & `static/themes/radioactive/theme.css` (remove `font-family: fontAwesome` pseudo-element rules)
- Modify: `build/plugins/eslint-rules/class-name-prefix.js` (remove `fa` / `fa-` exemption)
- Modify: `package.json` (remove `font-awesome`)

**Interfaces:**
- Exact FA4 → FA6/7 mapping (all 41 icons):
  - `fa-times` → `xmark`, `fa-window-close` → `rectangle-xmark`, `fa-spinner` → `spinner` (`:spin="true"`), `fa-refresh` → `arrows-rotate`, `fa-search` → `magnifying-glass`, `fa-exclamation-triangle` → `triangle-exclamation`, `fa-arrow-circle-o-right` → `regular:circle-right`, `fa-angle-right` → `angle-right`, `fa-plus` → `plus`, `fa-lock` → `lock`, `fa-unlock` → `lock-open`, `fa-trash` → `trash`, `fa-step-forward` → `forward-step`, `fa-step-backward` → `backward-step`, `fa-question-circle` → `circle-question`, `fa-globe` → `globe`, `fa-cog` → `gear`, `fa-cogs` → `gears`, `fa-caret-up/down/right` → `caret-up`/`caret-down`/`caret-right`, `fa-ban` → `ban`, `fa-user` → `user`, `fa-users` → `users`, `fa-undo` → `rotate-left`, `fa-smile-o` → `regular:face-smile`, `fa-frown-o` → `regular:face-frown`, `fa-sign-out` → `right-from-bracket`, `fa-share-square` → `arrow-up-right-from-square`, `fa-plus-square-o` → `regular:square-plus`, `fa-minus-square-o` → `regular:square-minus`, `fa-pencil` → `pencil`, `fa-paper-plane` → `paper-plane`, `fa-map-pin` → `thumbtack`, `fa-info` → `circle-info`, `fa-eye` → `eye`, `fa-comment-o` → `regular:comment`, `fa-bars` → `bars`, `fa-adjust` → `circle-half-stroke`, `fa-server` → `server`, `fa-star-o` → `regular:star`.

- [x] **Step 1: Replace all `<i class="fa ...">` usages across `src/components/` and `src/libs/renderers/Html.js`**
  - Update any component CSS targeting `.fa` / `.fa-*` to target `.kiwi-icon`.
- [x] **Step 2: Remove FontAwesome 4.7 imports, CSS pseudo-elements, and `font-awesome` package**
  - Verify `grep -rn "font-awesome\|fontAwesome" src/ static/` returns 0 matches.

---

### Task 4: End-of-Plan Verification & Commit

- [x] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Inspect `dist/static/fonts/`: confirm **zero** `fontawesome-webfont.*` files remain (~496 KiB eliminated) and only the ~41 discovered icons are bundled.
  - Fix any issues discovered and re-run once clean.

- [x] **Step 2: Commit**
  - Commit Plan 04 changes on `vue3-20261119` (`feat(icons): replace FontAwesome 4 webfonts with build-time discovered SVG icons`).
