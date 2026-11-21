# Phase 3 Implementation Plan: Plugin API (`GlobalApi` & `VueCompat`), `SidebarState`, and Global Utility Components

> **Master Plan:** [vue3-migration.md](./vue3-migration.md) | **Previous:** [Phase 2](./02-core-state-reactivity.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Migrate the external plugin API (`GlobalApi`, `Misc.makePluginObject`, `PluginWrapper`), replace the headless `Vue.extend` `SidebarState.vue` with a Vue 3 reactive class, and migrate all 6 global utility components (`TabbedView`/`TabbedTab`, `TransitionExpand`, `InputText`, `IrcInput`, `InputPrompt`, `InputConfirm`) eliminating `$children`, `Vue.component(...)`, `$slots.default` function traps, DOM `Node` Proxy crashes, and native event double-firing.

**Exit Gate:** `yarn test:unit tests/unit/GlobalApiPlugins.spec.js tests/unit/SidebarState.spec.js tests/unit/UtilsComponents.spec.js tests/unit/Misc.spec.js tests/unit/MessageParser.spec.js` passes with zero `[Vue warn]` warnings.

---

## Task 3.1: `VueCompat` Facade, `GlobalApi`, `Misc.makePluginObject`, and `PluginWrapper.vue`

**Files:**
- Create: `src/libs/VueCompat.js`
- Modify: `src/libs/GlobalApi.js:1-350`
- Modify: `src/helpers/Misc.js:1-15, 400-440`
- Modify: `src/components/utils/PluginWrapper.vue:1-26`
- Create: `tests/unit/GlobalApiPlugins.spec.js`
- Verify: `tests/unit/Misc.spec.js`, `tests/unit/MessageParser.spec.js`

**Interfaces:**
- Consumes: `* as Vue` (`defineComponent`, `markRaw`, `shallowReactive`, `reactive`, etc.) from `'vue'`; `state` from Phase 2.
- Produces:
  - `createVueCompatFacade()` in `src/libs/VueCompat.js`: exposes `{ ...Vue }` plus shims `extend(opts) -> markRaw(defineComponent(opts))`, `set(t, k, v)`, `delete(t, k)`, `observable: reactive`, queued/delegated `component`, `directive`, `mixin`, `use`, and `_bindApp(app)` which flushes registrations made by plugins before `startApp()` mounts the Vue 3 app.
  - `GlobalApi.setApp(app)` wiring the app instance into `kiwi.Vue`.
  - All 12 `GlobalApi.*Plugins` arrays (`controlInputPlugins` through `messageInfoPlugins`) initialized via `shallowReactive([])`.
  - `Misc.makePluginObject` using `markRaw(PluginWrapper)` and `markRaw(defineComponent(...))`.
  - `PluginWrapper.vue` converted from `<template functional>` to a standard SFC.

- [ ] **Step 1: Write failing tests in `tests/unit/GlobalApiPlugins.spec.js`**

Assert:
1. Mounting a component reading `api.controlInputPlugins` and calling `api.addUi('input', { template: '<span class="p" />' })` *after* mount reactively renders the new plugin (proves `shallowReactive([])` fixes the Vue 3 raw-array trap!).
2. `Misc.makePluginObject(1, { template: '<div />' })` produces a `markRaw` component (`isReactive(reactive({ c: plugin.component }).c) === false`).
3. `Misc.makePluginObject(2, document.createElement('button'), { props: { foo: 'bar' } })` uses `PluginWrapper`, mounts cleanly with `v-rawElement`, attaches `el.kiwi = { foo: 'bar' }`, and forwards static `class` onto root `<div>`.
4. `api.Vue.extend({ name: 'TestPlugin' })`, `api.Vue.set`, `api.Vue.delete`, `api.Vue.observable`, and `api.Vue.component('ext-comp', comp)` (called both before AND after `api.setApp(app)`) work without errors.
5. `api.setState(state)` bridges `state.$emit('foo', 1)` -> `api.on('foo')` AND `api.on('all')`, and `api.emit('bar', 2)` -> `state.$on('bar')` without recursion.
6. `api.replaceModule` mutates an exported CommonJS object in-place while preserving references.

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn test:unit tests/unit/GlobalApiPlugins.spec.js tests/unit/Misc.spec.js tests/unit/MessageParser.spec.js`
Expected: FAIL (`Vue.extend` / `<template functional>` errors).

- [ ] **Step 3: Implement `VueCompat.js`, update `GlobalApi.js`, `Misc.js`, and `PluginWrapper.vue`**

1. **`src/libs/VueCompat.js`**:
   - Export `createVueCompatFacade()`:
     - Maintain `let boundApp = null;` and `const pending = [];` (for `component`/`directive`/`mixin`/`use` calls made during `loadPlugins()` before `startApp()`).
     - Return `{ ...Vue, extend: (opts) => markRaw(defineComponent(opts)), set: (t, k, v) => { t[k] = v; return v; }, delete: (t, k) => { delete t[k]; }, observable: reactive, component, directive, mixin, use, _bindApp(app) { boundApp = app; pending.splice(0).forEach(([m, args]) => app[m](...args)); } }`.
2. **`src/libs/GlobalApi.js`**:
   - Replace `import Vue from 'vue'` with `import { shallowReactive } from 'vue'` and `import { createVueCompatFacade } from './VueCompat'`.
   - `this.Vue = createVueCompatFacade();` and add `setApp(app) { this.Vue._bindApp(app); }`.
   - Wrap all 12 plugin arrays (`controlInputPlugins`, `stateBrowserPlugins`, `channelHeaderPlugins`, `queryHeaderPlugins`, `sideBarPlugins`, `userboxButtonPlugins`, `userboxInfoPlugins`, `userboxWhoisPlugins`, `appSettingsPlugins`, `serverViewPlugins`, `aboutBufferPlugins`, `messageInfoPlugins`) in `shallowReactive([])`.
3. **`src/helpers/Misc.js`**:
   - Replace `import Vue from 'vue'` with `import { defineComponent, markRaw } from 'vue'`.
   - In `makePluginObject` (lines 413–431):
     - For `Element`: check `componentOrElement.__vueParentComponent` for legacy deprecation warning; set `plugin.component = markRaw(PluginWrapper)`.
     - For `Object` / function: `plugin.component = markRaw(defineComponent(componentOrElement))`.
4. **`src/components/utils/PluginWrapper.vue`**:
   - Remove `functional` from `<template>`; replace `props.pluginElement` -> `pluginElement`, `props.pluginProps` -> `pluginProps`; remove `:class="{ [data.staticClass]: data.staticClass }"` (Vue 3 falls through `class` onto the single root `<div>`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn test:unit tests/unit/GlobalApiPlugins.spec.js tests/unit/Misc.spec.js tests/unit/MessageParser.spec.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/libs/VueCompat.js src/libs/GlobalApi.js src/helpers/Misc.js src/components/utils/PluginWrapper.vue tests/unit/GlobalApiPlugins.spec.js
git commit -m "Migrate GlobalApi, Misc.makePluginObject, and PluginWrapper to Vue 3"
```

---

## Task 3.2: Refactor `SidebarState.vue` -> `SidebarState.js`

**Files:**
- Delete: `src/components/SidebarState.vue`
- Create: `src/components/SidebarState.js`
- Create: `tests/unit/SidebarState.spec.js`

**Interfaces:**
- Consumes: `reactive`, `markRaw`, `nextTick` from `'vue'`; `getState` from `'@/libs/state'`.
- Produces: Default export `SidebarState` class with `'kiwi public';` (preserving `window._kiwi_exports.components.SidebarState` and `Sidebar.vue:82` `import SidebarState from './SidebarState'`), returning `reactive(this)` with identical public API plus `destroy()`.

- [ ] **Step 1: Write failing tests in `tests/unit/SidebarState.spec.js`**

Assert:
1. Initial closed state; `showNicklist()`, `showUser(user)`, `showBufferSettings()`, `showAbout()`, `close()`, and all `toggle*` methods work identically.
2. `isOpen` (`app_width > 769`) and `isDrawn` (`app_width <= 769`) reactively update when `state.ui.app_width` changes.
3. Emitting `state.$emit('sidebar.component', MyComp, { a: 1 })` sets `sidebarSection === 'component'`, `activeComponent === MyComp`, and `isReactive(sidebarState.activeComponent) === false` (`markRaw`).
4. `destroy()` removes the `sidebar.component` listener from `state`.

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn test:unit tests/unit/SidebarState.spec.js`
Expected: FAIL.

- [ ] **Step 3: Create `src/components/SidebarState.js` and delete `src/components/SidebarState.vue`**

Implement `export default class SidebarState`:
- `'kiwi public';` at line 1.
- Constructor sets reactive fields (`sidebarOpen: false`, `sidebarSection: ''`, `sidebarUser: null`, `activeComponent: null`, `activeComponentProps: null`), creates `const self = reactive(this);`, binds `onSidebarComponent = (component, props) => { self.resetSidebarState(); self.sidebarOpen = !!component; self.activeComponent = component ? markRaw(component) : null; self.activeComponentProps = props || {}; self.sidebarSection = component ? 'component' : ''; };`, registers `getState().$on('sidebar.component', onSidebarComponent)`, runs `nextTick` check for `sidebarDefault`, and returns `self`.
- Expose `get isDrawn()` and `get isOpen()`, guard `if (!buffer) return '';` in `section()`, and expose `destroy()` calling `getState().$off('sidebar.component', this._onSidebarComponent)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn test:unit tests/unit/SidebarState.spec.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git rm src/components/SidebarState.vue
git add src/components/SidebarState.js tests/unit/SidebarState.spec.js
git commit -m "Refactor SidebarState from Vue.extend to Vue 3 reactive class"
```

---

## Task 3.3: Migrate Global Utility Components (`SlotUtils`, `TabbedView`/`TabbedTab`, `TransitionExpand`, `InputText`, `IrcInput`, `InputPrompt`, `InputConfirm`)

**Files:**
- Create: `src/helpers/SlotUtils.js`
- Create: `src/components/utils/TabbedTab.vue`
- Modify: `src/components/utils/TabbedView.vue:1-162`
- Modify: `src/components/utils/TransitionExpand.vue:1-97`
- Modify: `src/components/utils/InputText.vue:1-180`
- Modify: `src/components/utils/IrcInput.vue:1-580`
- Modify: `src/components/utils/InputPrompt.vue:1-122`
- Modify: `src/components/utils/InputConfirm.vue:1-68`
- Create: `tests/unit/UtilsComponents.spec.js`

**Interfaces:**
- Consumes: `Comment`, `Fragment`, `Text` from `'vue'`.
- Produces:
  - `hasRenderedSlot(slotFn)` in `src/helpers/SlotUtils.js` recursively inspecting VNodes returned by `slotFn?.()` and returning `true` iff at least one VNode is not `Comment` and not whitespace-only `Text` (unwrapping `Fragment` children recursively).
  - Plain Vue 3 Options API component default exports (ZERO `Vue.component(...)` calls inside files — globally registered in Phase 4 `main.js`):
    - `TabbedView` + `TabbedTab`: `provide`/`inject` key `'kiwi-tabbed-view'` (`registerTab`, `unregisterTab`), `modelValue` / `update:modelValue`, `emits: ['changed', 'update:modelValue']`, public methods `getActive()`, `setActive(tab)`, `setActiveByName(name)`.
    - `TransitionExpand`: `hasRenderedSlot($slots.default)` + `.u-transition-expand-enter-from`.
    - `InputText`: `modelValue` / `update:modelValue`, `emits: ['update:modelValue', 'keypress', 'paste']`, `hasRenderedSlot($slots.default)`.
    - `IrcInput`: `emits: ['keypress', 'keydown', 'keyup', 'textInput', 'click', 'blur', 'focus', 'input']`, `current_el` initialized as non-reactive instance property in `created()` (NOT in `data()`!).
    - `InputPrompt`: `emits: ['submit', 'cancel']`, `hasRenderedSlot($slots.default)`.
    - `InputConfirm`: `emits: ['ok', 'cancel', 'submit']`, `hasRenderedSlot($slots.default)`.

- [ ] **Step 1: Write failing tests in `tests/unit/UtilsComponents.spec.js`**

Assert every Vue 3 edge case:
1. **`TabbedView` + `TabbedTab`**:
   - Renders tab headers from child `<tabbed-tab>` slots without `$children`.
   - Clicking a tab activates it, deactivates siblings, and emits `'changed'` + `'update:modelValue'`.
   - `v-model` syncs initial and reactive changes (`CustomServer` `connection.type` case).
   - `setActiveByName('settings')` activates the named tab; dynamically adding/removing `<tabbed-tab v-for>` updates headers automatically without `a++`.
2. **`TransitionExpand`**:
   - `<div v-if="show">Hi</div>` when `show === false` does NOT render the inner wrapper `<div>`; setting `show = true` renders it.
   - Two sibling `v-if` `<div>`s inside a single `<transition-expand>` (`StateBrowserNetwork.vue:40-90` case) stay collapsed when both are false and expand when either becomes true.
3. **`InputText`**:
   - `v-model` works via `modelValue` + `update:modelValue` (for text, password, number, textarea).
   - Triggering `paste` on the inner `<input>` invokes a parent `@paste` handler **exactly once** (no double-firing!).
   - Passing a conditional `<span v-if="false">` slot does NOT render `.u-input-text-c`.
4. **`IrcInput`**:
   - `current_el` is a raw DOM `Node` (not a Vue Proxy): calling `focus()` and `setCurrentWord('hello')` succeeds without throwing `Range.setStart` `TypeError`.
   - Triggering `keydown`, `keyup`, `click`, and `input` on the inner editor invokes parent handlers **exactly once**, and `@input` emits a `string` (NEVER an `InputEvent`!).
5. **`InputPrompt`**:
   - Submitting the form invokes parent `@submit` **exactly once** with `(valueString, doneWaitingFn)` (NEVER a `SubmitEvent`!).
   - Empty or false-`v-if` slot starts in `'prompt'` state; truthy slot (`MessageInfo.vue:49-57`) starts in `'pre'` state.
6. **`InputConfirm`**:
   - Clicking Yes emits `'ok'` and `'submit'` (`true`) **exactly once**; empty/false-`v-if` slot starts in `'prompt'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn test:unit tests/unit/UtilsComponents.spec.js`
Expected: FAIL.

- [ ] **Step 3: Implement `SlotUtils.js` and migrate all 6 utility components**

1. **`src/helpers/SlotUtils.js`**:
   ```js
   import { Comment, Fragment, Text } from 'vue';

   function hasContentNodes(vnodes) {
       if (!Array.isArray(vnodes)) {
           return false;
       }
       return vnodes.some((vnode) => {
           if (!vnode || vnode.type === Comment) {
               return false;
           }
           if (vnode.type === Text) {
               return typeof vnode.children === 'string' && vnode.children.trim().length > 0;
           }
           if (vnode.type === Fragment) {
               return hasContentNodes(vnode.children);
           }
           return true;
       });
   }

   export function hasRenderedSlot(slotFn) {
       if (typeof slotFn !== 'function') {
           return false;
       }
       return hasContentNodes(slotFn());
   }
   ```
2. **`src/components/utils/TabbedTab.vue` + `src/components/utils/TabbedView.vue`**:
   - `TabbedTab.vue`: `'kiwi public';`, `props: { header: String, focus: Boolean, name: String }`, `inject: { tabbedView: { from: 'kiwi-tabbed-view', default: null } }`, `data() { return { active: false }; }`, registers itself in `created()` (`this.tabbedView?.registerTab(this)`) and unregisters in `beforeUnmount()`, renders `<div v-if="active" class="u-tabbed-content"><slot /></div>`.
   - `TabbedView.vue`: remove `Vue.component(...)`; export `TabbedTab` as named export and `TabbedView` as default; `props: { modelValue: String, showTabs: { type: Boolean, default: true } }`; `emits: ['changed', 'update:modelValue']`; `data() { return { tabs: [] }; }`; `provide()` `{ 'kiwi-tabbed-view': { registerTab, unregisterTab } }`; `registerTab(tab)` pushes `tab` (and if `tab.focus || tab.name === this.modelValue`, sets `tab.active = true` directly *without* prematurely emitting `'changed'`/`'update:modelValue'` during child `created()`); `mounted()` calls `setActiveCheck()`; `watch: { modelValue(newVal) { this.setActiveByName(newVal); } }`; keep `getActive()`, `setActive(c)` (emitting `'changed'` and `'update:modelValue'`), `setActiveByName(name)`, `setActiveCheck()`.
3. **`src/components/utils/TransitionExpand.vue`**:
   - Remove `Vue.component(...)`.
   - Computed `hasSlotContent() { return hasRenderedSlot(this.$slots.default); }` used on `<div v-if="hasSlotContent"><slot /></div>`.
   - Rename `.u-transition-expand-enter` -> `.u-transition-expand-enter-from` (line 79).
4. **`src/components/utils/InputText.vue`**:
   - Remove `Vue.component(...)`.
   - Rename `value` prop -> `modelValue`; emit `'update:modelValue'` in `currentValue` setter and `updateValue()`; declare `emits: ['update:modelValue', 'keypress', 'paste']`.
   - Replace `v-if="$slots.default"` with `v-if="hasDefaultSlot"` computed via `hasRenderedSlot(this.$slots.default)`.
5. **`src/components/utils/IrcInput.vue`**:
   - Remove `Vue.component(...)`.
   - Declare `emits: ['keypress', 'keydown', 'keyup', 'textInput', 'click', 'blur', 'focus', 'input']`.
   - Remove `current_el: null` from `data()`; initialize `this.current_el = null;` in `created()`.
   - Remove undeclared `this.value = newVal;` in `setValue()` (line 215).
6. **`src/components/utils/InputPrompt.vue`** & **`src/components/utils/InputConfirm.vue`**:
   - Remove `Vue.component(...)`.
   - Declare `emits: ['submit', 'cancel']` (`InputPrompt`) and `emits: ['ok', 'cancel', 'submit']` (`InputConfirm`).
   - Use `hasRenderedSlot(this.$slots.default)` for `hasChildren` / initial `'prompt'` check.

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn test:unit tests/unit/UtilsComponents.spec.js`
Expected: PASS.

- [ ] **Step 5: Commit & Review (`Gemini 4 Hydrogen`)**

```bash
git add src/helpers/SlotUtils.js src/components/utils/TabbedTab.vue src/components/utils/TabbedView.vue src/components/utils/TransitionExpand.vue src/components/utils/InputText.vue src/components/utils/IrcInput.vue src/components/utils/InputPrompt.vue src/components/utils/InputConfirm.vue tests/unit/UtilsComponents.spec.js
git commit -m "Migrate global utility components to Vue 3"
```
Request Phase 3 review from **`Gemini 4 Hydrogen`** before proceeding to [Phase 4](./04-entrypoint-directives-mixins-i18n.md).
