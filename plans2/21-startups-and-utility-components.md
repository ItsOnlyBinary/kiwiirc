# Plan 21: Redesign Startup Screens & Shared Utility Components

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Verify & fix issues at the end of the plan rather than running full suites after every minor step.

**Goal:** Complete the `<script setup>` Composition API migration across all remaining SFCs in `src/`: all 6 startup screen files (`CommonLayout`, `Welcome`, `CustomServer`, `KiwiBnc`, `Personal`, `ZncLogin`), all remaining utility components (`TabbedView`, `TabbedTab`, `InputText`, `InputPrompt`, `InputConfirm`, `TransitionExpand`, `PluginWrapper`), and `src/thirdparty/kiwiirccom.vue`.

**Architecture:** Modernize the 5 startup flows (`welcome`, `customServer`, `kiwiBnc`, `zncLogin`, `personal`) onto a cohesive, responsive `CommonLayout.vue` (supporting clean centered cards on desktop, full-bleed mobile forms, and ultra-compact login prompts inside narrow 320px embeds!). Refactor the globally registered utility primitives (`TabbedView`/`TabbedTab`, `InputText`, `InputPrompt`, `InputConfirm`, `TransitionExpand`, `PluginWrapper`) into crisp accessible `<script setup>` components with clean ARIA roles (`tablist`/`tab`/`tabpanel`) while keeping their exact props, events, `v-model`, and `defineExpose` contracts intact for plugins.

**Tech Stack:** Vue 3 `<script setup>`, Plan 04 `<KiwiIcon>`, Plan 05 composables, Plan 09 `--kiwi-*` tokens.

**Spec:** [plans2/00-design-overview.md](./00-design-overview.md) (§3, §5.1, §5.3)

## Global Constraints
- Work directly on branch `vue3-20261119`; do NOT use git worktrees.
- Keep JavaScript (ES2022+); no TypeScript.
- Retain `<script> 'kiwi public'; </script>` companion blocks on all public startup & utility SFCs (and named export `TabbedTab` on `TabbedView.vue`).
- Preserve `kiwi.addStartup(name, component)` contract and `@start` emission (`{ fallbackComponent, fallbackComponentProps }`).
- Verify and fix all issues in one pass at the end of this plan.

## Review Focus
- `TabbedView.vue` MUST preserve `defineExpose({ setActive, setActiveByName, getActive })`, `modelValue` / `update:modelValue` / `changed` emits, DOM-order tab sorting (`syncTabOrder`), and `provide('kiwi-tabbed-view', ...)` so both internal views and external plugins work identically, AND make `.u-tabbed-view-tabs` horizontally scrollable (with smooth overflow affordance) on mobile/narrow containers so tab buttons never clip off-screen.
- `InputText.vue`, `InputPrompt.vue`, `InputConfirm.vue` MUST keep their exact `modelValue` / `submit` / `ok` / `cancel` event contracts (verified by `tests/unit/UtilsComponents.spec.js`).
- **Unified, consistent startup screens (`CommonLayout`, `Welcome`, `CustomServer`, `KiwiBnc`, `Personal`, `ZncLogin`):** Standardize typography, card/form layout, TLS indicators, error alerts, primary CTAs, and responsive/embedded sizing across all 5 startups so switching startup screens feels like one cohesive app (`Welcome.vue` auto-hides decorative side imagery via `.kiwi-wrap--size-xs/sm` in 320px embeds). Sync `CommonLayout.vue` JS background/stacking logic with `useLayout()` (`is_narrow`, removing the mismatched `app_width <= 850` check), and under `@media (prefers-reduced-motion: reduce)` keep `transition-duration: 0.01ms` (NEVER `transition: none`) so `CommonLayout.close()`'s `transitionend` listener always fires and startup never hangs!
- Remove `TransitionExpand.vue`'s `> * { will-change: height }` layer-promotion scatter, fix `InputText.vue` password-toggle eye centering with Flexbox (no `line-height: 40px` hack), and migrate `UserAvatarCommon.vue` to `<script setup>` (already using `position: absolute` from Plan 09).
- `PluginWrapper.vue` MUST keep `v-rawElement` mounting raw DOM `Element` plugins cleanly.
- After this plan, **100% of SFCs** in `src/` use Vue 3 Composition API (`<script setup>`), with zero internal components relying on global `listenerMixin` / `timerMixin`!

---

### Task 1: Redesign Utility Components (`src/components/utils/*`)

**Files:**
- Modify: `src/components/utils/TabbedView.vue` (`<script setup>` + `<script> 'kiwi public'; </script>` preserving `export { TabbedTab }`)
- Modify: `src/components/utils/TabbedTab.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/utils/InputText.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/utils/InputPrompt.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/utils/InputConfirm.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/utils/TransitionExpand.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/utils/PluginWrapper.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)

**Interfaces:**
- Produces: Accessible (`role="tablist"`, `role="tab"`, `aria-selected`, keyboard `ArrowLeft`/`ArrowRight` on `TabbedView`), token-styled utility primitives preserving all existing props/emits/exposed methods.

- [ ] **Step 1: Rewrite all 7 remaining utility SFCs in `src/components/utils/` to `<script setup>` using `--kiwi-*` tokens**

---

### Task 2: Redesign All Startup Screens (`src/components/startups/*`) & `src/thirdparty/kiwiirccom.vue`

**Files:**
- Modify: `src/components/startups/CommonLayout.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/startups/Welcome.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/startups/CustomServer.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/startups/KiwiBnc.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/startups/Personal.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/components/startups/ZncLogin.vue` (`<script setup>` + `<script> 'kiwi public'; </script>`)
- Modify: `src/thirdparty/kiwiirccom.vue` (`<script setup>`)

**Interfaces:**
- Consumes: `InputText`, `ServerSelector`, `Captcha`, `<KiwiIcon>`, `useState`, `useI18n`, `useLayout`.
- Produces: Modern, welcoming, container-responsive startup screens that collapse decorative panels gracefully in narrow/embedded mode while keeping familiar KiwiIRC connection workflows intact.

- [ ] **Step 1: Rewrite `CommonLayout.vue` and all 5 startup screens + `kiwiirccom.vue` in `<script setup>`**

---

### Task 3: End-of-Plan Verification & Commit

- [ ] **Step 1: Verify 100% Composition API adoption across `src/`**
  - Inspect all `.vue` files under `src/` to confirm every SFC uses `<script setup>` and zero internal components depend on `this.listen` / `this.$state`.
- [ ] **Step 2: Run full verification gate**
  - Run: `yarn lint && yarn test:unit && yarn build && yarn test:e2e`
  - Fix any issues discovered and re-run once clean.
- [ ] **Step 3: Commit**
  - Commit Plan 21 changes on `vue3-20261119` (`feat(ui): redesign startup screens and utility components in Composition API`).
