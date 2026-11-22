# Plan 02: Dependency Updates & Playwright E2E Harness

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Update project dependencies to their latest compatible versions and establish a fast, deterministic Playwright E2E test suite backed by a lightweight local mock IRC WebSocket server.

**Architecture:** Upgrade safe runtime/dev dependencies in `package.json`, build an in-repo Node mock IRCv3 WebSocket server (`tests/e2e/mock-irc-server.js`) that speaks real RFC 1459 + IRCv3 CAP/tags/batches over WebSocket (`text.ircv3.net` / plain WS), and add Playwright (`playwright.config.js`) serving `dist/` with baseline smoke tests covering connection, channel messaging, and runtime plugin `kiwi.replaceModule()`.

**Tech Stack:** Playwright (`@playwright/test`), `ws`, Yarn 4, Webpack 5 (`dist/` static server).

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Keep Webpack 5 / `@vue/cli-service` build system and CommonJS `'kiwi public'` plugin exports intact.
- Do NOT break existing runtime functionality while upgrading dependencies.
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- Playwright tests must be 100% offline/deterministic (no external IRC servers or CDN calls required; intercept or stub external Embedly CDN in E2E helpers).
- Mock IRC WebSocket server must accept `irc-framework`'s WebSocket transport (`direct: true`, `ws://127.0.0.1:<port>`, optional `text.ircv3.net` subprotocol) and support dynamic scripted server replies per test.
- Dependency upgrades must respect Webpack 5 / `@vue/cli-service@5` peer compatibility (avoid breaking `vue-loader@17` / `stylelint-webpack-plugin`).
- When upgrading `eslint`, `eslint-plugin-vue`, `@stylistic/eslint-plugin`, `stylelint`, `stylelint-config-*`, or `@stylistic/stylelint-plugin`, preserve **every** existing KiwiIRC style rule in `eslint.config.js` and `.stylelintrc.js` (4-space indent, single quotes, semicolons, `catch (err)` spacing, multiline array/object trailing commas, `declaration-no-important: true`, `rulesdir/class-name-prefix`) — migrate any renamed rule options rather than weakening enforcement.
- `eslint.config.js` must lint `tests/e2e/**/*.js` cleanly with Node/browser globals as appropriate.
- CI workflow (`.github/workflows/push.yml`) updated or prepared for `yarn test:unit` (and optional Playwright job).

---

### Task 1: Update Existing Dependencies to Latest Safe Versions

**Files:**
- Modify: `package.json`
- Modify: `yarn.lock`
- Modify: `.github/workflows/push.yml` (if needed for Vitest / Node version)

**Interfaces:**
- Produces: Updated `package.json` and `yarn.lock` with latest compatible versions of Vue, `i18next*`, `irc-framework`, `htmlparser2`, `eventemitter3`, `json5`, `compare-versions`, `ip-regex`, ESLint, Stylelint, Webpack, PostCSS, `@vue/test-utils`, etc. (Skip packages scheduled for removal in Plans 03–04 & 15: `lodash`, `xhr`, `tinycon`, `font-awesome`, `less`, `less-loader`, `vue-virtual-scroller`.)

- [x] **Step 1: Audit outdated dependencies**
  - Run `yarn outdated` or inspect registry versions for every kept dependency in `package.json`.
  - Upgrade kept runtime and dev dependencies to their latest compatible versions (verifying `irc-framework` release notes if >4.14.0 is available and updating `plans2/irc-framework-improvements.md` if any tracked bugs were fixed).

- [x] **Step 2: Resolve lockfile and verify clean install**
  - Run `yarn install` and confirm no broken peer dependency conflicts with `@vue/cli-service@5`.

---

### Task 2: Build Lightweight Local Mock IRCv3 WebSocket Server

**Files:**
- Create: `tests/e2e/mock-irc-server.js`
- Create: `tests/e2e/static-server.js`

**Interfaces:**
- Produces:
  - `createMockIrcServer({ port, caps, isupport, networkName })` returning `{ port, url, clients, send(line), broadcast(line), onCommand(cmd, handler), close() }`.
  - Handles `CAP LS 302`, `CAP REQ`, `CAP END`, `NICK`, `USER`, `001`–`005` (`RPL_ISUPPORT` with `NETWORK=...`, `CHANTYPES=#`, `PREFIX=(ov)@+`), `PING`/`PONG`, `JOIN` (with `NAMES` `353`/`366` + `332` topic), `PART`, `PRIVMSG`, `TAGMSG`, `WHO`, `MODE`, `QUIT`.
  - `static-server.js` serving `dist/` on an ephemeral or configured local port with injectable `static/config.json` override per test via route interception.

- [x] **Step 1: Install `@playwright/test` and `ws` as devDependencies**
  - Add `@playwright/test` and `ws` to `devDependencies` in `package.json`.
  - Add script `"test:e2e": "playwright test"`.

- [x] **Step 2: Implement `tests/e2e/mock-irc-server.js` and `tests/e2e/static-server.js`**
  - Support IRCv3 CAP negotiation, message tags (`@msgid=...;time=...`), `RPL_ISUPPORT` (`005 NETWORK=MockNet`), and programmable hooks so later plans (IRCv3, Lexical, Virtua, Embeds, Storage) can test real wire traffic deterministically.

---

### Task 3: Configure Playwright & Write Baseline Smoke E2E Tests

**Files:**
- Create: `playwright.config.js`
- Create: `tests/e2e/smoke.spec.js`
- Modify: `eslint.config.js` (include `playwright.config.js` and `tests/e2e/**/*.js` in Node/Playwright config)
- Modify: `.gitignore` (ignore `test-results/`, `playwright-report/`)

**Interfaces:**
- Consumes: `tests/e2e/mock-irc-server.js`, `tests/e2e/static-server.js`, built `dist/`.
- Produces: Passing E2E smoke suite verifying:
  1. App boots against `dist/` with mocked `config.json` pointing to `ws://127.0.0.1:<mockPort>` (`direct: true`).
  2. User connects, joins `#test`, receives an incoming `PRIVMSG`, sends a message, and sees it rendered.
  3. External plugin script using `window.kiwi.plugin(...)`, `kiwi.require(...)`, and `kiwi.replaceModule(...)` executes cleanly against `window._kiwi_exports`.

- [x] **Step 1: Create `playwright.config.js`**
  - Configure `testDir: './tests/e2e'`, Chromium project, `webServer` running `node tests/e2e/static-server.js`, reasonable timeouts, trace on first retry.

- [x] **Step 2: Write `tests/e2e/smoke.spec.js`**
  - Implement the 3 baseline smoke tests above using `page.route('**/static/config.json', ...)` to inject test-specific config pointing at the per-test mock IRC server.

---

### Task 4: End-of-Plan Verification & Commit

- [x] **Step 1: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Expected: All linters, unit tests, production build, and Playwright smoke tests pass.
  - Fix any issues discovered and re-run once clean.

- [x] **Step 2: Commit**
  - Commit Plan 02 changes on `vue3-20261119` (`chore: update dependencies and add Playwright E2E harness with mock IRC server`).
