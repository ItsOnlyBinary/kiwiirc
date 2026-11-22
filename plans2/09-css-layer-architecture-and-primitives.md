# Plan 09: SCSS Architecture, Design Token Schema & UI Primitives

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Replace Less (`less` / `less-loader`) and legacy global CSS with **Dart Sass (SCSS)** + PostCSS (`autoprefixer`), establish `src/styles/` (semantic token schema, container-aware breakpoint mixins, `:where(.kiwi-wrap)` isolated resets, modernized `.u-*` primitives, shared IRC colours), and convert all existing SFC `<style>` blocks to unscoped `<style lang="scss">`.

**Architecture:** Standardize all styles on **SCSS (`sass` + `sass-loader`)** with `autoprefixer` (targeting `.browserslistrc` Safari 14.1+ floor) and Stylelint SCSS (`stylelint-config-standard-scss`, `stylelint-scss`, `stylelint-config-recommended-vue/scss`). Keep component `<style lang="scss">` blocks **unscoped** (zero `[data-v-*]` specificity barriers for plugins/themes) and wrap all element resets (`h1..h6`, `p`, `ul`, `input`, `select`, `textarea`, `button`, `::selection`) inside `:where(.kiwi-wrap)` (Safari 14.0+, `0,0,1` specificity) with `color-scheme: var(--kiwi-color-scheme)` + explicit `<select>`/`<option>` dark-mode contrast tokens so embedded deployments never leak styles into or inherit breakage from host pages. Fix legacy bugs (`UserAvatar.vue` missing `@font-face` comma, `UserAvatarCommon.vue` inline `position: fixed`, `.u-checkbox-wrapper` DOM order inconsistency via Flexbox `order: -1`, zero `float:`/`clear:`/`transition: all`), and remove `less`, `less-loader`, and all IE 11 / vendor-prefix hacks.

**Tech Stack:** Dart Sass (`sass`, `sass-loader`), PostCSS (`autoprefixer`), CSS Custom Properties, Stylelint 18 SCSS, Webpack 5.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§3, §5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Author ALL stylesheets in **SCSS** (`src/styles/**/*.scss` and unscoped `<style lang="scss">` in Vue SFCs); zero `<style scoped>`.
- Keep `.kiwi-*`, `.u-*`, `.irc-fg-*`, and `.irc-bg-*` class prefixes for plugin authors and embed isolation.
- Zero `!important` declarations (enforced by `.stylelintrc.js` `declaration-no-important: true`), zero `transition: all`, zero `float:`/`clear:`, zero `:has()`, and never comma-group `:focus-visible` with `:hover`/`:focus` (Safari 14.1–15.3 drops the entire rule!). Preserve 4-space indentation, single quotes, and all existing `@stylistic/stylelint-plugin` rules.
- Scope all resets & base rules under `:where(.kiwi-wrap)` (keep standalone `html, body, #app` full-height rules strictly inside `index.html` for standalone mode, NOT in the bundled component CSS!).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Removing `html, body, #app` global resets from `App.vue` and moving standalone viewport height rules into `index.html` guarantees embedding KiwiIRC into a host page does NOT override host `body` / `html` / `h1`–`h6` / `p` / `ul` styles!
- `.stylelintrc.js` ALREADY extends `stylelint-config-standard-scss`, `stylelint-config-recommended-vue/scss`, and `stylelint-config-recess-order` — verify it lints `src/**/*.{vue,htm,html,css,scss}` cleanly with 4-space indent, single quotes, and `declaration-no-important: true`.
- `src/styles/tokens/_schema.scss` defines and validates the complete token contract (4-layer surface elevation `--kiwi-bg-canvas/surface/surface-alt/elevated`, `--kiwi-text-*` & `--kiwi-text-on-accent`, `--kiwi-color-scheme`, centralized z-index scale `--kiwi-z-base: 1`..`crt: 60`, spacing `--kiwi-space-1..8`, radii `sm/md/lg/pill`, shadows `sm/md/lg`, motion `--kiwi-ease-out`/`--kiwi-duration-*`, user-scalable `--kiwi-font-size-base`, and `--kiwi-irc-0..15`).
- `src/styles/tokens/_breakpoints.scss` provides Safari 14.1+-safe container-width mixins (`wrap-below('xs'|'sm'|'md')` / `wrap-above('lg')` matching `.kiwi-wrap--size-*` with `@at-root` compound-selector safety!).
- `.u-checkbox-wrapper` MUST normalize both `<span><input>` and `<input><span>` DOM orders cleanly via Flexbox (`order: -1` on checkbox/radio) with unclipped focus rings (no `overflow: hidden` on `.u-form`).
- Fix `UserAvatar.vue`'s broken `Roboto-Black` `@font-face` (missing comma after `format('woff')`) and `UserAvatarCommon.vue`'s inline `position: fixed` (`position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none;`).
- Bundled Default fallback tokens in `src/styles/main.scss` MUST ensure the app renders legibly even if no external `theme.css` is loaded (zero FOUC).

---

### Task 1: Remove Less Toolchain & Finalize SCSS / Stylelint Config

**Note:** `sass`, `sass-loader` (`modern-compiler`), `autoprefixer`, `postcss-loader`, and Stylelint 18 SCSS configs (`stylelint-config-standard-scss`, `stylelint-config-recommended-vue/scss`, `stylelint-config-recess-order`) are ALREADY installed and configured in `build/configs/css.js` and `.stylelintrc.js` (no separate `postcss.config.js` is needed because `build/configs/css.js` configures `postcss-loader` + `autoprefixer` directly).

**Files:**
- Modify: `package.json` (remove `less` & `less-loader` from `devDependencies`; remove `less` from the `lint:stylelint` glob)
- Modify: `build/configs/css.js` (remove the `.less` rule)
- Modify: `.stylelintrc.js` (remove the legacy FA4 `@fa-font-path` ignore from `scss/at-rule-no-unknown`)

**Interfaces:**
- Produces: Clean Dart Sass + PostCSS (`autoprefixer`) + Stylelint 18 SCSS toolchain in `build/configs/css.js` and `.stylelintrc.js` with zero Less remnants.

- [ ] **Step 1: Remove `less` and `less-loader` from `package.json` (and `less` from `lint:stylelint` glob) and run `yarn install`**
- [ ] **Step 2: Remove the `.less` rule from `build/configs/css.js` and the legacy FA4 `@fa-font-path` ignore from `.stylelintrc.js`**

---

### Task 2: Create `src/styles/` SCSS Foundation & Convert SFCs to `<style lang="scss">`

**Files:**
- Create: `src/styles/main.scss` (global entry imported by `App.vue`, replacing `src/res/globalStyle.css`)
- Create: `src/styles/tokens/_schema.scss` (canonical token defaults, required keys, `resolve-theme()` validation, `emit-theme-vars()` emitting `.kiwi-wrap { --kiwi-... }`)
- Create: `src/styles/tokens/_breakpoints.scss` (`wrap-below` / `wrap-above` mixins targeting `.kiwi-wrap--size-*`)
- Create: `src/styles/tokens/_mixins.scss` (`custom-scrollbar`, `focus-ring`, `text-truncate`, `surface-card`, `flex-center`, `flex-between`, `reduced-motion` using `0.01ms` where `transitionend` is needed)
- Create: `src/styles/base/_reset.scss` (`:where(.kiwi-wrap)` scoped box-sizing, typography, `color-scheme`, `<select>`/`<option>` contrast)
- Create: `src/styles/base/_utilities.scss` (float-free `.u-link`, `.u-button*`, `.u-form*`, `.u-input*`, `.u-checkbox-wrapper`, `.u-table*`, `.kiwi-close-icon`, `.kiwi-typing`, `.kiwi-formatting-extras-*`)
- Create: `src/styles/base/_irc-colours.scss` (`.irc-fg-colour-*` / `.irc-bg-colour-*` for 0–15 using `--kiwi-irc-*` vars, plus `.kiwi-irc-monospace`, `.kiwi-irc-reverse`, `.kiwi-irc-strikethrough`)
- Delete: `src/res/globalStyle.css`
- Modify: `src/components/App.vue` (import `@/styles/main.scss`, move `html, body, #app { height: 100%; margin: 0; padding: 0; }` to `index.html`)
- Modify: `index.html` (add standalone `html, body, #app` full-height rules)
- Modify: All SFCs in `src/components/**/*.vue` currently using `<style>` or `<style lang="less">` / `scoped` → standardize to unscoped `<style lang="scss">` (converting Less variables/syntax cleanly)
- Modify: `src/components/UserAvatar.vue` (fix missing comma in `@font-face`) & `src/components/UserAvatarCommon.vue` (replace inline `position: fixed` with `position: absolute`)

**Interfaces:**
- Produces: Complete `src/styles/` SCSS token/mixin/utility foundation and zero remaining `.less` / `<style scoped>` blocks in `src/`.

- [ ] **Step 1: Author `src/styles/` partials (`tokens/*`, `base/*`, `main.scss`)**
  - Include a tiny temporary `--brand-*`/`--comp-*` alias block inside `main.scss` ONLY until Plan 22 removes it once all SFCs are migrated to `--kiwi-*`.
- [ ] **Step 2: Swap `globalStyle.css` for `src/styles/main.scss`, move `#app` height to `index.html`, convert all SFC `<style>` blocks to unscoped `<style lang="scss">`, and fix `UserAvatar.vue` / `UserAvatarCommon.vue`**
  - Update `tests/unit/ComponentRegressions.spec.js` `#app` height assertion to check `index.html` + `.kiwi-wrap { height: 100%; }`.

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Verify `stylelint` passes with zero errors across all SCSS/Vue files and `dist/` builds cleanly without `less-loader`.
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 09 changes on `vue3-20261119` (`refactor(styles): migrate Less to Dart Sass SCSS architecture, token schema, and isolated primitives`).
