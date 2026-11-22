# Plan 04: Build-Time Discovered FontAwesome SVG Icon System

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Replace legacy `font-awesome` 4.7 webfonts (~496 KiB) with latest FontAwesome SVG icons discovered automatically at build time using per-icon deep imports (zero DOM scanning, zero unused icons even under CommonJS) and a clean `<KiwiIcon>` component.

**Architecture:** Build `build/webpack/fontawesome-icons.js` (a Webpack plugin modeled on `convert-locales.js`) that scans `src/**/*.{vue,js}` for `<KiwiIcon name="...">` / `kiwiIcon('...')` usages plus a small configurable allowlist, and emits `src/res/generated/icons.js` using explicit per-icon deep imports (`@fortawesome/free-solid-svg-icons/faLock`, `@fortawesome/free-regular-svg-icons/faFaceSmile`). Render clean inline `<svg>` elements via `<KiwiIcon>` (globally registered + exposed on `kiwi.components` for plugins). Migrate all 41 FA4 icons + 4 CSS `::before` glyphs and remove `font-awesome` 4.7.

**Tech Stack:** `@fortawesome/free-solid-svg-icons`, `@fortawesome/free-regular-svg-icons`, Webpack 5 plugin, Vue 3 `<script setup>`.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§4.3)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Zero FontAwesome DOM scanning (`dom.watch()` forbidden); zero full-pack barrel imports (`import { fas } from ...` forbidden).
- Keep `.kiwi-*` class prefixes (`kiwi-icon`, `kiwi-icon--spin`, `kiwi-icon--fw`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Dynamic icon bindings (e.g. `connection.tls ? 'lock' : 'lock-open'`, `collapsed ? 'square-plus' : 'square-minus'`, `showPrevTopics ? 'caret-up' : 'caret-down'`) MUST be picked up by the scanner (via string-literal extraction or explicit `kiwiIcon('...')` / allowlist) and fail loudly in dev/build if an icon name is missing.
- `Html.js` link preview handle (`fa fa-share-square`) injects raw HTML inside `v-html` — render an inline `<svg>` string via a helper `renderIconSvg('arrow-up-right-from-square')` backed by the same generated icon registry so `Html.js` needs zero FA CSS.
- The 4 CSS pseudo-elements (`\f233` server, `\f006` star, `\f059` circle-question in `base.css`/`radioactive/theme.css`, and `\f007` user in `ChannelList.vue`) MUST be moved into proper `<KiwiIcon>` template elements so no `font-family: FontAwesome` rules remain anywhere.
- Generated `src/res/generated/icons.js` MUST be gitignored and auto-generated before Webpack AND Vitest runs (or via a shared generator function `build/icons/generate-icons.js` called by both Webpack plugin and Vitest setup!).
- `build/eslint/rules/class-name-prefix.js` should remove the legacy `fa` / `fa-` exemption once migration completes (or keep minimal warning hygiene).

---

### Task 1: Build Icon Scanner & Generator (`build/icons/generate-icons.js` + Webpack Plugin)

**Files:**
- Create: `build/icons/generate-icons.js`
- Create: `build/webpack/fontawesome-icons.js`
- Modify: `vue.config.js` (register `FontAwesomeIconsPlugin`)
- Modify: `vitest.config.js` / `tests/setup.js` (ensure generated icon registry exists for unit tests)
- Modify: `.gitignore` (add `src/res/generated/icons.js`)
- Modify: `package.json` (add latest `@fortawesome/free-solid-svg-icons`, `@fortawesome/free-regular-svg-icons`)

**Interfaces:**
- Produces:
  - `build/icons/generate-icons.js`: exports `generateIconsRegistry({ rootDir, outFile, extraIcons })`.
    - Scans `src/**/*.{vue,js}` for:
      - `<KiwiIcon ... name="foo"` / `<kiwi-icon ... name="foo"`
      - Ternary/literal icon names inside `:name="cond ? 'a' : 'b'"`
      - `kiwiIcon('foo')` and `renderIconSvg('foo')` calls
    - Supports `regular:` prefix (e.g. `'regular:face-smile'`) for `@fortawesome/free-regular-svg-icons/fa...` and defaults to `@fortawesome/free-solid-svg-icons/fa...`.
    - Converts kebab-case icon names (`caret-down`) to camelCase deep import paths (`@fortawesome/free-solid-svg-icons/faCaretDown`).
    - Throws a clear build error if any referenced icon file does not exist in `node_modules/@fortawesome/...`.
    - Writes `src/res/generated/icons.js` ONLY if content changed (avoids infinite Webpack watch rebuild loops!).
  - `src/res/generated/icons.js`: exports `ICONS` map `{ [name]: { width, height, path } }` (extracted from each FA icon's `.icon` tuple `[w, h, ligatures, unicode, svgPathData]`).

- [ ] **Step 1: Install latest `@fortawesome/free-solid-svg-icons` and `@fortawesome/free-regular-svg-icons`**
- [ ] **Step 2: Implement `build/icons/generate-icons.js` and `build/webpack/fontawesome-icons.js`**
  - Wire `FontAwesomeIconsPlugin` into `vue.config.js` `plugins` array (hooking `beforeRun` and `watchRun`, just like `ConvertLocalesPlugin`).
  - Include a small `extraIcons` allowlist for common plugin icons (`plug`, `puzzle-piece`, `bell`, `comment`, `check`, `xmark`, `circle-info`, `triangle-exclamation`, `gear`).

---

### Task 2: Create `<KiwiIcon>` Component & `renderIconSvg` Helper

**Files:**
- Create: `src/components/utils/KiwiIcon.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Create: `src/helpers/Icons.js` (`'kiwi public'`)
- Modify: `src/main.js` (globally register `KiwiIcon` / `kiwi-icon`)
- Modify: `src/libs/GlobalApi.js` (expose `this.components = { KiwiIcon }` and `this.icons = Icons` for plugins)
- Test: `tests/unit/KiwiIcon.spec.js`

**Interfaces:**
- Produces:
  - `<KiwiIcon name="lock" :spin="false" :fixed-width="true" :label="''" />`
    - Renders `<svg class="kiwi-icon" :class="{ 'kiwi-icon--spin': spin, 'kiwi-icon--fw': fixedWidth }" :viewBox="viewBox" :aria-hidden="!label" :aria-label="label || undefined" role="img" focusable="false"><path fill="currentColor" :d="pathData" /></svg>` (handling both string and array `svgPathData` for multi-path icons).
    - CSS: `display: inline-block; height: 1em; width: auto; vertical-align: -0.125em; overflow: visible;` (with `.kiwi-icon--fw { width: 1.25em; }` and `@keyframes kiwi-icon-spin`).
  - `src/helpers/Icons.js`: exports `kiwiIcon(name)` (identity marker for scanner + lookup), `renderIconSvg(name, extraClass = '')` (for HTML string builders like `renderers/Html.js`), and `registerIcon(name, def)` (so external plugins can register custom SVG icons at runtime!).

- [ ] **Step 1: Implement `src/helpers/Icons.js` and `src/components/utils/KiwiIcon.vue`**
- [ ] **Step 2: Register globally in `src/main.js` and expose on `GlobalApi`**
- [ ] **Step 3: Write `tests/unit/KiwiIcon.spec.js`** covering single-path/multi-path SVG rendering, `spin`/`fixedWidth` classes, `renderIconSvg`, and runtime `registerIcon`.

---

### Task 3: Migrate All 41 FA4 Icons + 4 CSS Pseudo-Elements & Remove `font-awesome` 4.7

**Files:**
- Modify: All `.vue` files containing `<i class="fa fa-*">` (~25 components)
- Modify: `src/libs/renderers/Html.js` (replace `fa fa-share-square` with `renderIconSvg('arrow-up-right-from-square', 'kiwi-messagelist-message-linkhandle-icon')`)
- Modify: `src/components/StateBrowserNetwork.vue` & `src/components/StateBrowserBuffer.vue` & `src/components/ChannelList.vue` (replace the 4 CSS `::before` FA glyphs `\f233`, `\f006`, `\f059`, `\f007` with `<KiwiIcon>`)
- Modify: `src/components/App.vue` (remove `@import "~font-awesome/less/..."` lines)
- Modify: `static/themes/common/base.css` & `static/themes/radioactive/theme.css` (remove `font-family: fontAwesome` pseudo-element rules)
- Modify: `build/eslint/rules/class-name-prefix.js` (remove `fa` / `fa-` exemption)
- Modify: `package.json` (remove `font-awesome`)

**Interfaces:**
- Exact FA4 → FA6/7 mapping (all 41 icons):
  - `fa-times` → `xmark`, `fa-window-close` → `rectangle-xmark`, `fa-spinner` → `spinner` (`:spin="true"`), `fa-refresh` → `arrows-rotate`, `fa-search` → `magnifying-glass`, `fa-exclamation-triangle` → `triangle-exclamation`, `fa-arrow-circle-o-right` → `regular:circle-right`, `fa-angle-right` → `angle-right`, `fa-plus` → `plus`, `fa-lock` → `lock`, `fa-unlock` → `lock-open`, `fa-trash` → `trash`, `fa-step-forward` → `forward-step`, `fa-step-backward` → `backward-step`, `fa-question-circle` → `circle-question`, `fa-globe` → `globe`, `fa-cog` → `gear`, `fa-cogs` → `gears`, `fa-caret-up/down/right` → `caret-up`/`caret-down`/`caret-right`, `fa-ban` → `ban`, `fa-user` → `user`, `fa-users` → `users`, `fa-undo` → `rotate-left`, `fa-smile-o` → `regular:face-smile`, `fa-frown-o` → `regular:face-frown`, `fa-sign-out` → `right-from-bracket`, `fa-share-square` → `arrow-up-right-from-square`, `fa-plus-square-o` → `regular:square-plus`, `fa-minus-square-o` → `regular:square-minus`, `fa-pencil` → `pencil`, `fa-paper-plane` → `paper-plane`, `fa-map-pin` → `thumbtack`, `fa-info` → `circle-info`, `fa-eye` → `eye`, `fa-comment-o` → `regular:comment`, `fa-bars` → `bars`, `fa-adjust` → `circle-half-stroke`, `fa-server` → `server`, `fa-star-o` → `regular:star`.

- [ ] **Step 1: Replace all `<i class="fa ...">` usages across `src/components/` and `src/libs/renderers/Html.js`**
  - Update any component CSS targeting `.fa` / `.fa-*` to target `.kiwi-icon`.
- [ ] **Step 2: Remove FontAwesome 4.7 imports, CSS pseudo-elements, and `font-awesome` package**
  - Verify `grep -rn "font-awesome\|fontAwesome" src/ static/` returns 0 matches.

---

### Task 4: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Inspect `dist/static/fonts/`: confirm **zero** `fontawesome-webfont.*` files remain (~496 KiB eliminated) and only the ~41 discovered icons are bundled.
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 04 changes on `vue3-20261119` (`feat(icons): replace FontAwesome 4 webfonts with build-time discovered SVG icons`).
