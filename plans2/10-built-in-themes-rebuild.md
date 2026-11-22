# Plan 10: SCSS Theme Builder, 12 Built-In Themes (Unminified Committed CSS) & `ThemeManager`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Build the SCSS theme builder (`src/styles/themes/_builder.scss`) and deterministic build-time compiler (`build/plugins/webpack/theme-compiler-plugin.js` + `yarn build:themes`) that outputs **unminified, human-readable** `static/themes/<name>/theme.css` files committed directly to the repo for all **12 built-in themes** (`Default`, `Dark`, `Coffee`, `GrayFox`, `Nightswatch`, `Osprey`, `Radioactive`, `Sky`, `Elite`, `Midnight`, `Nordic`, `High Contrast`), delete legacy `static/themes/common/base.css`, and modernize `ThemeManager.js`.

**Architecture:** Author every built-in theme as a concise SCSS map in `src/styles/themes/<name>.scss` validated by Plan 09's `src/styles/tokens/_schema.scss`. Compile each theme using Dart Sass with `style: 'expanded'` (**explicitly unminified**, with clean section header comments) + `autoprefixer` into `static/themes/<name>/theme.css`. The compiler ONLY overwrites a file on disk when the compiled output bytes actually differ, so `yarn build` / `yarn dev` keep themes in sync without creating noisy git diffs—while committed, readable CSS files let users/admins easily download and customize any theme! Keep output stylesheets unlayered `.kiwi-wrap { --kiwi-... }` blocks (Safari 14.1–15.3 safe, zero host `:root` pollution).

**Tech Stack:** Dart Sass (`sass`, `style: 'expanded'`), PostCSS (`autoprefixer`), Webpack 5 (`ThemeCompilerPlugin`), Vitest.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§5.4)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Author theme sources in SCSS (`src/styles/themes/*.scss`); compiled `static/themes/<name>/theme.css` files MUST be **unminified** (`style: 'expanded'`), cleanly formatted, and committed to git.
- Zero `!important` declarations in any theme SCSS/CSS file.
- All 12 themes MUST meet WCAG AA contrast (`>= 4.5:1` body text on canvas/surface, `>= 3:1` UI controls/borders; `>= 4.5:1` on `accent`/`text-on-accent`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- **`Nightswatch` exact visual direction:** Very black/dark base (`#000` canvas, `#050506` / `#0c0c0e` / `#141417` subtle dark layers), **dark grey highlights** for buttons, active states, hovers, and borders (`#2a2a2f` / `#383840` / `#4a4a54`), `--kiwi-color-scheme: dark`, and **muted colours for nicks & avatars** (`--kiwi-nickcolour-saturation: 28`, `--kiwi-nickcolour-lightness: 58`) so nicks feel understated against pure black while remaining comfortably readable!
- **All 4 dark themes + `Midnight` surface separation & WCAG AA contrast:** `dark`, `nightswatch`, `elite`, `radioactive`, and `midnight` MUST define 4 distinct surface hex steps (`canvas`/`surface`/`surface-alt`/`elevated`) and `--kiwi-color-scheme: dark`. Fix legacy contrast failures (`elite` dark text `#1a2024` on `#ff9600` amber accent; `sky`/`default`/`coffee` accessible `--kiwi-accent` & `--kiwi-text-on-accent`; `grayfox` slate border instead of leftover coffee brown `#bda28e`; accessible `--kiwi-text-muted`).
- **`Radioactive` CRT flavor:** Preserve iconic neon-green-on-black CRT aesthetic (`--kiwi-radius-*: 0`, `--kiwi-color-scheme: dark`, `--kiwi-nickcolour-saturation: 80`, `--kiwi-nickcolour-lightness: 80`) + minimal non-blocking `.kiwi-workspace::after` scanline overlay (`pointer-events: none; z-index: var(--kiwi-z-crt)`, disabled under `@media (prefers-reduced-motion: reduce)`), zero 1,200-line overrides.
- **Unminified & deterministic theme output:** Assert in unit tests that every `static/themes/<name>/theme.css` is multi-line expanded CSS (NOT minified), contains zero `!important`, zero `@layer` wrapper (Safari 14.1–15.3 safety), and zero host `:root` overrides (scoped to `.kiwi-wrap`).
- **`ThemeManager.themeUrl()`:** Prepend `layout.assetBaseUrl` cleanly for relative theme URLs while preserving absolute `http(s)://` custom theme URLs, cache-busting `reload()`, and zero-FOUC `<link>` swapping.

---

### Task 1: Build SCSS Theme Compiler (`scripts/build-themes.js` + Webpack Plugin) & Modernize `ThemeManager.js`

**Files:**
- Create: `src/styles/themes/_builder.scss`
- Create: `scripts/build-themes.js` (compiles `src/styles/themes/*.scss` → unminified `static/themes/<name>/theme.css`, writing only when content changes; skips `_*.scss` partials)
- Create: `build/plugins/webpack/theme-compiler-plugin.js` (hooks `beforeRun` / `watchRun` and watches `src/styles/themes/` + `src/styles/tokens/` to invoke `buildThemes()`)
- Modify: `build/configs/base.js` (register `ThemeCompilerPlugin`; ensure `CopyPlugin` copies the freshly updated `static/themes/` without minifying them — `info: { minimized: true }` already prevents Webpack's CSS minimizer from touching copied `static/` files!)
- Modify: `package.json` (add `"build:themes": "node scripts/build-themes.js"`; include `static/themes/**/*.css` in `lint:stylelint`)
- Modify: `src/libs/ThemeManager.js` (support `layout.assetBaseUrl`, clean `<link>` swap, safe `themeVar()`)
- Modify: `static/config.json` & `src/res/configTemplates.js` (register all 12 themes: `Default`, `Dark`, `Coffee`, `GrayFox`, `Nightswatch`, `Osprey`, `Radioactive`, `Sky`, `Elite`, `Midnight`, `Nordic`, `High Contrast`)

**Interfaces:**
- Produces:
  - `buildThemes({ themesDir, outDir })` compiling every theme with Dart Sass `style: 'expanded'` + `autoprefixer` and prepending a crisp 3-line header comment explaining how admins can edit the file as a custom theme.
  - `ThemeManager.themeUrl(theme, assetBaseUrl = '')`, `setTheme`, `setCustomThemeUrl`, `reload`, `themeVar`.

- [ ] **Step 1: Implement `_builder.scss`, `scripts/build-themes.js`, and `build/plugins/webpack/theme-compiler-plugin.js`**
- [ ] **Step 2: Modernize `ThemeManager.js` and register all 12 themes in `static/config.json` & `configTemplates.js`**

---

### Task 2: Author All 12 SCSS Themes, Compile Committed `static/themes/*.css`, & Delete `base.css`

**Files:**
- Create: `src/styles/themes/{default,dark,coffee,grayfox,nightswatch,osprey,radioactive,sky,elite,midnight,nordic,high-contrast}.scss`
- Generate & Commit (unminified): `static/themes/{default,dark,coffee,grayfox,nightswatch,osprey,radioactive,sky,elite,midnight,nordic,high-contrast}/theme.css`
- Delete: `static/themes/common/base.css`
- Create: `tests/unit/ThemeManager.spec.js`

**Interfaces:**
- Consumes: `src/styles/tokens/_schema.scss` (Plan 09) and `src/styles/themes/_builder.scss` (Task 1).
- Produces: 12 validated SCSS theme maps + 12 clean, unminified, human-readable `static/themes/<name>/theme.css` files committed in git.

- [ ] **Step 1: Author all 12 `.scss` theme definitions**
  - Pay special attention to **`nightswatch.scss`** (true-black canvas `#000`/`#050506`/`#0c0c0e`/`#141417`, dark-grey button/active/border highlights, muted readable nick/avatar colours `saturation: 28, lightness: 58`), **`midnight.scss`** (deep-navy dark showcase), **`nordic.scss`** (cool-slate modern showcase), **`high-contrast.scss`** (WCAG AAA high contrast), and **`radioactive.scss`** (CRT green + `prefers-reduced-motion`).
- [ ] **Step 2: Run `yarn build:themes` to generate unminified `static/themes/*/theme.css` and delete `static/themes/common/base.css`**
- [ ] **Step 3: Write `tests/unit/ThemeManager.spec.js`**
  - Verify `ThemeManager` URL resolution (`assetBaseUrl`, custom URLs), `setTheme`, `reload`, `theme.change`.
  - Parse all 12 committed `static/themes/*/theme.css` files and assert: unminified formatting (multi-line), zero `!important`, zero `@layer`, every required `--kiwi-*` token present, distinct dark surface layers, and WCAG AA (`>= 4.5:1`) contrast on key foreground/background and accent pairs.

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Run full verification gate**
  - Run: `yarn build:themes && yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Verify `dist/static/themes/*/theme.css` are unminified and identical to committed `static/themes/*/theme.css`, and `git status` shows zero unintended churn after running `yarn build` twice.
  - Fix any issues discovered and re-run once clean.

- [ ] **Step 2: Commit**
  - Commit Plan 10 changes on `vue3-20261119` (`feat(themes): add SCSS theme builder and 12 unminified built-in themes including Midnight, Nordic, High Contrast, and true-black Nightswatch`).
