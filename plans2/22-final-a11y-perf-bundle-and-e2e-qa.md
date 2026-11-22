# Plan 22: Final Cleanup, Accessibility, Bundle/Perf Audit & Full E2E QA

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove any remaining temporary migration bridges and dead code, verify accessibility & visual quality across all 12 themes and 4 message layouts, benchmark final bundle sizes & runtime performance against Plan 01's baseline, and lock in a comprehensive Playwright E2E regression suite.

**Architecture:** Clean out the temporary legacy `--brand-*`/`--comp-*` CSS aliases from `src/styles/main.scss` (confirming zero references remain anywhere in `src/` or `static/themes/`), audit `dist/` bundle composition (confirming `dist/static/themes/*/theme.css` remain unminified and readable), expand Playwright E2E coverage across desktop, mobile, embedded video-sidebar, decoupled local storage, IRCv3 interactive flows, and runtime plugin compatibility, and produce a final before/after report in `plans2/modernization-report.md`.

**Tech Stack:** Vitest, Playwright, Webpack 5, ESLint 10, Stylelint 18.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Preserve `window.kiwi`, `window._kiwi_exports`, `kiwi.require`, `kiwi.replaceModule`, `VueCompat.js`, and `listenerMixin`/`timerMixin` strictly for external plugin compatibility.
- Every test, linter, build budget, and E2E spec MUST pass with zero warnings/errors before declaring completion.

## Review Focus
- **Zero legacy CSS/FA/Less/lodash/IE11 leftovers:** Grep checks prove zero `--brand-*`, `--comp-*`, `font-awesome`, `fa-`, `lodash`, `lang="less"`, `vue-virtual-scroller`, `tinycon`, `xhr`, `ie11`/`IE 11`, `-ms-`, `window.clipboardData`, `document.execCommand`, `::-webkit-input-placeholder`, `<style scoped>`, `float:`, `transition: all`, `position: fixed`, `:has(`, or comma-grouped `, :focus-visible` rules remain in `src/` or `static/themes/`.
- **Cross-browser (Chromium + WebKit/Safari) & 6-year Safari 14.1+ compatibility check:** Verify built CSS contains zero raw `@layer`, `@container`, or uncompiled CSS nesting selectors (compiled by PostCSS), verify zero unpolyfilled Safari 14–15.3 JS methods (`Array.prototype.at`, `Object.hasOwn`, `structuredClone`), and run Playwright E2E on both Chromium and WebKit!
- **Host-page embed CSS isolation verified in real Chromium:** Host page with aggressive reset/typography styles + 320px sidebar beside a mock `<video>` element renders cleanly with zero style leakage in either direction.
- **Decoupled storage E2E verified across real page reload:** With `saveNetworks: false` and `saveBufferSettings: true`, toggling a channel setting on `#KiwiIRC` (on `005 NETWORK=MockNet`), reloading the page, and rejoining `#kiwiirc` (lowercase!) restores that exact buffer setting while NOT saving network credentials.
- **Bundle size budget met:** Final `dist/` JS + CSS + fonts sizes recorded vs Plan 01 `plans2/baseline-metrics.md` with strict Webpack `performance.maxEntrypointSize` / `maxAssetSize` tightened to prevent future regressions.
- **Keyboard & WCAG AA accessibility:** Tab order, `:focus-visible`, ARIA landmarks/roles (`main`, `navigation`, `log`, `textbox`, `listbox`, `tablist`), and contrast verified across all 12 themes.

---

### Task 1: Dead Code & Temporary Bridge Removal Sweep

**Files:**
- Modify: `src/styles/main.scss` (remove temporary `--brand-*`/`--comp-*` alias bridge)
- Modify: `build/configs/base.js` (tighten `performance.maxEntrypointSize` & `maxAssetSize` to match modernized lean bundle)
- Clean up any orphaned files or unused helpers discovered via grep across `src/` and `static/`

- [ ] **Step 1: Remove temporary `--brand-*`/`--comp-*` aliases and verify zero remaining legacy references**
  - Run grep checks for `--brand-`, `--comp-`, `font-awesome`, `lodash`, `vue-virtual-scroller`, `tinycon`, `xhr`, `lang="less"` across `src/` and `static/themes/`.
- [ ] **Step 2: Audit unused exports/files and tighten `build/configs/base.js` bundle size budgets**

---

### Task 2: Comprehensive Playwright E2E Regression Suite

**Files:**
- Create: `tests/e2e/decoupled-storage.spec.js`
- Create: `tests/e2e/themes-and-a11y.spec.js`
- Create: `tests/e2e/ircv3-flows.spec.js`

**Interfaces:**
- Consumes: `tests/e2e/mock-irc-server.js`, built `dist/`.
- Produces: End-to-end verification of:
  1. `decoupled-storage.spec.js`: `saveNetworks: false` + `saveBufferSettings: true`, `005 NETWORK=MockNet`, reload persistence with case-insensitive `#KiwiIRC` ↔ `#kiwiirc`; also verifies persistent `IgnoreManager` rules survive quit/rejoin & reload and block ignored users from opening new PM buffers (logging a note in `*` instead).
  2. `themes-and-a11y.spec.js`: Switch through all 12 built-in themes + all 4 message layouts (`modern`, `compact`, `stream`, `bubbles`) + user-adjustable font size at desktop (1280×800), mobile (375×812), and embedded video-sidebar (320×700 inside a host Vue 3 page!); assert zero console errors, **zero clipped/overflowing header/input/tab buttons on mobile**, valid ARIA landmarks, keyboard focus navigation, Scroll-to-Bottom button, Buffer `.txt` export, Network Disconnect, and About KiwiIRC view.
  3. `ircv3-flows.spec.js`: Real WebSocket mock IRCv3 flows for `echo-message` + `labeled-response`, `standard-replies` (`FAIL`/`WARN`), post-connect `SASL`, `MARKREAD`, `+reply` + jump-to-parent, `+draft/react` toggle, `REDACT`, `netsplit` collapsing, `bot-mode` badge, `draft/ICON`, and parting a high-message-rate channel without reopening its buffer.

- [ ] **Step 1: Write `decoupled-storage.spec.js`, `themes-and-a11y.spec.js`, and `ircv3-flows.spec.js`**

---

### Task 3: Final Benchmark, Report & Sign-Off Verification

**Files:**
- Create: `plans2/modernization-report.md` (before vs after comparison against `plans2/baseline-metrics.md`: bundle sizes raw+gzip, font/asset savings, unit test count & coverage, perf benchmark timings, E2E suite pass summary)

- [ ] **Step 1: Run complete verification suite**
  - Run: `yarn lint && yarn test:coverage && yarn build && yarn test:e2e`
  - Expected: 0 ESLint/Stylelint errors, 100% Vitest unit & benchmark suites pass, production Webpack build passes tightened performance budgets, 100% Playwright E2E specs pass.
  - Fix any issues found and re-run once clean.
- [ ] **Step 2: Write `plans2/modernization-report.md` and commit**
  - Commit Plan 22 changes on `vue3-20261119` (`chore(qa): final cleanup, accessibility audit, bundle report, and E2E verification`).
