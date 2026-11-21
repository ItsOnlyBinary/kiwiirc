# Phase 4 Implementation Plan: App Entrypoint (`src/main.js`), Directives, Global Mixins & `i18next-vue`

> **Master Plan:** [vue3-migration.md](./vue3-migration.md) | **Previous:** [Phase 3](./03-plugin-api-sidebar-utils.md)
> **Model Routing:** Dev = `Gemini 4 Neon` | Reviewer = `Gemini 4 Hydrogen` | 3rd Opinion (when stuck) = `Claude Opus 5.5` (fallback `Gemini 4 Neon`)
> **Branch:** Current branch (`vue3-20261119`) — **do NOT create git worktrees**.

**Goal:** Migrate `src/main.js` from Vue 2 global `Vue.*` / `new Vue(...)` / `@panter/vue-i18next` to Vue 3 `createApp`, clean modular `Directives.js` & `GlobalMixins.js`, `i18next-vue@^5` (with native `en-us` empty/null fallback + `api.vueI18n` compat shim), `vue-virtual-scroller` v3 (or v2 fallback), and `$state` global property registration.

**Exit Gate:** `yarn test:unit tests/unit/UtilsComponents.spec.js` (including all directive, mixin, and i18n fallback tests) passes with zero `[Vue warn]` warnings, and `src/main.js` has zero remaining Vue 2 global API calls.

---

## Task 4.1: Extract & Migrate Custom Directives (`src/libs/Directives.js`) and Global Mixins (`src/libs/GlobalMixins.js`)

**Files:**
- Create: `src/libs/Directives.js`
- Create: `src/libs/GlobalMixins.js`
- Modify: `tests/unit/UtilsComponents.spec.js`

**Interfaces:**
- Produces:
  - `src/libs/Directives.js`: exports `rawElementDirective`, `focusDirective`, `resizeObserverDirective` using Vue 3 directive lifecycle hooks (`beforeMount`, `mounted`, `updated`, `unmounted`).
  - `src/libs/GlobalMixins.js`: exports `listenerMixin` (`beforeUnmount`, `methods: { listen, listenOnce }`) and `timerMixin` (`beforeUnmount`, `methods: { setInterval, setTimeout, clearInterval, clearTimeout }`).

- [ ] **Step 1: Write failing unit tests in `tests/unit/UtilsComponents.spec.js` for all 3 directives and both global mixins**

Assert:
1. **`v-rawElement`**:
   - Mounts bare `Element` (`v-rawElement="domEl"`) as child of target element.
   - Mounts `{ el, data: { foo: 'bar' }, props: { kiwi: { a: 1 } } }`, applying `dataset.foo` and `el.kiwi`.
   - When parent re-renders with the **same** `binding.value` (`binding.value === binding.oldValue`), `updated` does NOT call `appendChild` again.
2. **`v-focus`**:
   - Focuses `<input v-focus>` on mount.
   - Focuses inner `<input>` on `<div v-focus><input /></div>` and `<input-text v-focus />`.
   - Does NOT focus when `v-focus="false"`.
3. **`v-resizeobserver`**:
   - Calls `ResizeObserver.prototype.observe(el)` on mount and `unobserve(el)` on unmount.
4. **`listenerMixin`**:
   - `this.listen(domTarget, 'click', fn)` and `this.listen(state, 'ev', fn)` automatically unsubscribe on `wrapper.unmount()` (`beforeUnmount`).
   - `this.listenOnce(domTarget, 'click', fn)` fires `fn` **exactly once** on two clicks without infinite recursion (fixing the pre-existing `main.js:104-106` bug where `onceFn` called `fn` recursively instead of `_fn`!).
5. **`timerMixin`**:
   - `this.setTimeout(fn, 1000)` and `this.setInterval(fn, 1000)` are automatically cleared on `wrapper.unmount()` (`beforeUnmount`); `this.clearTimeout(id)` / `this.clearInterval(id)` cancel immediately and return `true`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn test:unit tests/unit/UtilsComponents.spec.js`
Expected: FAIL (`Directives.js` / `GlobalMixins.js` do not exist).

- [ ] **Step 3: Implement `src/libs/Directives.js` and `src/libs/GlobalMixins.js`**

1. **`src/libs/Directives.js`**:
   - `rawElementDirective`:
     - Helper `applyRawElement(el, value)` handling bare `value.nodeName` or `{ el, data, props }`.
     - `mounted(el, binding) { if (binding.value) applyRawElement(el, binding.value); }`
     - `updated(el, binding) { if (!binding.value || binding.value === binding.oldValue) return; if (binding.value.el && binding.oldValue?.el && binding.value.el === binding.oldValue.el) return; el.innerHTML = ''; applyRawElement(el, binding.value); }`
   - `focusDirective`:
     - `beforeMount(el, binding) { el.dataset.focus = String(binding.value === undefined || !!binding.value); }`
     - `mounted(el)` focusing `el` if `el.tagName === 'INPUT'` else `el.getElementsByTagName('input')[0]?.focus()` when `el.dataset.focus === 'true'`.
   - `resizeObserverDirective`:
     - Module-scoped `const ROSymbol = Symbol('resizeobserver');`
     - `mounted(el, binding)` creates `new ResizeObserver(binding.value || (() => {}))` and observes `el`.
     - `unmounted(el)` calls `el[ROSymbol]?.unobserve(el); el[ROSymbol]?.disconnect(); delete el[ROSymbol];`.
2. **`src/libs/GlobalMixins.js`**:
   - `listenerMixin`: rename `beforeDestroy` -> `beforeUnmount`; fix `listenOnce` line 106 to call `_fn(...args)` instead of `fn(...args)`.
   - `timerMixin`: rename `beforeDestroy` -> `beforeUnmount`; call `clearInterval`/`clearTimeout` cleanly on unmount.

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn test:unit tests/unit/UtilsComponents.spec.js`
Expected: PASS.

---

## Task 4.2: Migrate `src/main.js` (`createApp`, `i18next-vue`, `vue-virtual-scroller`, Global Registrations)

**Files:**
- Modify: `src/main.js:1-589`
- Modify: `tests/unit/UtilsComponents.spec.js` *(add `i18next-vue` empty/null fallback + pluralization test)*

**Interfaces:**
- Consumes: `createApp`, `markRaw`, `ref` from `'vue'`; `I18NextVue` from `'i18next-vue'`; `VueVirtualScroller` from `'vue-virtual-scroller'`; `Directives.js`, `GlobalMixins.js`, Phase 3 utility components, `GlobalApi`.
- Produces:
  - Exported/internal `configureApp(app)` registering `VueVirtualScroller`, `I18NextVue`, `$state`, `$i18n`, `listenerMixin`, `timerMixin`, directives (`rawElement`, `focus`, `resizeobserver`), global components (`tabbed-view`, `tabbed-tab`, `input-text`, `irc-input`, `input-prompt`, `input-confirm`, `transition-expand`), and calling `api.setApp(app)`.
  - `api.vueI18n` reactive compat shim `{ i18next, get i18nLoadedAt() { return i18nLoadedAt.value; } }`.
  - Clean `startApp()` & `showError(err)` using Vue 3 `createApp(...).mount('#app')`.

- [ ] **Step 1: Add `i18next-vue` fallback & pluralization test in `tests/unit/UtilsComponents.spec.js`**

Test mounting a small component with `I18NextVue` configured with `i18next.createInstance()` (`fallbackLng: 'en-us'`, `returnEmptyString: false`, `returnNull: false`):
1. Missing or empty-string `""` translation in active locale (`fr-fr`) falls back to `'en-us'` value automatically without a custom `$t` computed mixin!
2. Pluralization (`$t('person', { count: 1 })` vs `{ count: 5 }`) works cleanly under `i18next@25` (confirming exact `compatibilityJSON` setting required for `i18next-conv@15` `.po` -> `.json` output).
3. Calling `i18next.changeLanguage(...)` reactively updates rendered template text AND updates `api.vueI18n.i18nLoadedAt`.

- [ ] **Step 2: Migrate `src/main.js`**

Exact changes:
1. Replace `import Vue from 'vue'` (line 2) with `import { createApp, markRaw, ref } from 'vue'`.
2. Replace `import VueI18Next from '@panter/vue-i18next'` (line 6) with `import I18NextVue from 'i18next-vue'`.
3. Update `vue-virtual-scroller` CSS import (line 8) to match the verified export path from Phase 1 Task 1.2 Step 3 (`vue-virtual-scroller/dist/vue-virtual-scroller.css` or `vue-virtual-scroller/index.css`).
4. Remove IE11 polyfill imports `import 'whatwg-fetch'` (line 11) and `import 'intersection-observer'` (line 13).
5. Change global utility side-effect imports (lines 40–45) to named default imports:
   ```js
   import TabbedView from '@/components/utils/TabbedView';
   import TabbedTab from '@/components/utils/TabbedTab';
   import InputText from '@/components/utils/InputText';
   import IrcInput from '@/components/utils/IrcInput';
   import InputPrompt from '@/components/utils/InputPrompt';
   import InputConfirm from '@/components/utils/InputConfirm';
   import TransitionExpand from '@/components/utils/TransitionExpand';
   import { rawElementDirective, focusDirective, resizeObserverDirective } from '@/libs/Directives';
   import { listenerMixin, timerMixin } from '@/libs/GlobalMixins';
   ```
6. Remove `Vue.use(VueVirtualScroller)` (line 47), all 3 `Vue.mixin(...)` blocks (lines 80–161), and all 3 `Vue.directive(...)` blocks (lines 166–226).
7. In `applyConfigObj` (lines 304–327): replace `Vue.set(target, key, newVal)` and `Vue.set(target, key, val)` with `target[key] = newVal` and `target[key] = val` (and guard `val !== null && typeof val === 'object'` so `null` config values don't recurse!).
8. In `initLocales()` (lines 395–497):
   - Remove `Vue.use(VueI18Next)`.
   - Add `returnEmptyString: false`, `returnNull: false` to `i18next.init(...)`.
   - Verify `compatibilityJSON` (`'v3'` vs `'v4'`) with `i18next@25` + `build/webpack/convert-locales.js` output (update if `i18next@25` drops `'v3'` or warns).
   - Remove `new VueI18Next(i18next)` and the per-component `$t` `Vue.mixin(...)` (lines 434–452); instead create:
     ```js
     const i18nLoadedAt = ref(Date.now());
     const markI18nUpdated = () => {
         i18nLoadedAt.value = Date.now();
     };
     i18next.on('loaded', markI18nUpdated);
     i18next.on('added', markI18nUpdated);
     i18next.on('languageChanged', markI18nUpdated);

     api.i18n = i18next;
     api.vueI18n = {
         i18next,
         get i18nLoadedAt() {
             return i18nLoadedAt.value;
         },
     };
     ```
9. Create `configureApp(app)`:
   ```js
   function configureApp(app) {
       app.use(VueVirtualScroller);
       app.use(I18NextVue, { i18next });
       app.config.globalProperties.$state = getState();
       app.config.globalProperties.$i18n = api.vueI18n;
       app.mixin(listenerMixin);
       app.mixin(timerMixin);
       app.directive('rawElement', rawElementDirective);
       app.directive('focus', focusDirective);
       app.directive('resizeobserver', resizeObserverDirective);
       app.component('tabbed-view', TabbedView);
       app.component('tabbed-tab', TabbedTab);
       app.component('input-text', InputText);
       app.component('irc-input', IrcInput);
       app.component('input-prompt', InputPrompt);
       app.component('input-confirm', InputConfirm);
       app.component('transition-expand', TransitionExpand);
       api.setApp(app);
   }
   ```
10. In `startApp()` (lines 562–571):
    ```js
    const app = createApp(App, { startupComponent: markRaw(startup) });
    configureApp(app);
    app.mount('#app');
    api.emit('ready');
    ```
11. In `showError(err)` (lines 582–588) — note `showError` can fire if `configLoader` or `initState` fails *before* `initLocales()` initializes `i18next`:
    ```js
    const app = createApp(StartupError, { error: err });
    if (i18next.isInitialized) {
        app.use(I18NextVue, { i18next });
    } else {
        app.config.globalProperties.$t = (key) => key;
    }
    app.mount('#app');
    ```

- [ ] **Step 3: Run tests & ESLint check on Phase 4 files**

Run:
```bash
yarn test:unit tests/unit/UtilsComponents.spec.js
yarn eslint src/libs/Directives.js src/libs/GlobalMixins.js src/main.js
```
Expected: PASS.

- [ ] **Step 4: Commit & Review (`Gemini 4 Hydrogen`)**

```bash
git add src/libs/Directives.js src/libs/GlobalMixins.js src/main.js tests/unit/UtilsComponents.spec.js
git commit -m "Migrate main.js, directives, global mixins, and i18next-vue to Vue 3"
```
Request Phase 4 review from **`Gemini 4 Hydrogen`** before proceeding to [Phase 5](./05-components-and-messagelist-perf.md).
