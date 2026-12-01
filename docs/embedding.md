# Embedding Kiwi IRC

Kiwi IRC can run as a standalone full-viewport client (`layout.mode: 'full'`) or embedded inside any host web page or Vue 3 application (`layout.mode: 'embedded'`).

In embedded mode, Kiwi IRC:
- Sizes itself to its mount container via `ResizeObserver` instead of `window.innerWidth` / `100vh`.
- Never modifies `document.title` (`WindowTitle` is skipped in embedded mode).
- Mounts an isolated Vue 3 application instance so plugins, directives, routers, and stores never conflict with a host Vue 3 app.
- Supports clean mounting, unmounting, and remounting without leaking observers, timers, or event listeners.

## `layout` Configuration Options

Configure embedding under the `layout` object in `config.json`, `window.kiwiConfig()`, `createKiwiApp(config)`, or `layout.*` URL query parameters.

| Option | Type | Default (`full`) | Default (`embedded`) | Description |
| --- | --- | --- | --- | --- |
| `mode` | `'full' \| 'embedded'` | `'full'` | `'embedded'` | Controls full-screen vs. container-scoped embedded behavior. |
| `mountTarget` | `string \| Element` | `'#app'` | `'#app'` | CSS selector or DOM element where Kiwi IRC mounts when `autoMount` is enabled. |
| `autoMount` | `boolean` | `true` | `true` | Automatically mount on startup. Set to `false` to mount manually via `window.kiwi.mount(el)`. |
| `assetBaseUrl` | `string` | `''` | `''` | Base URL prefix for relative themes (`static/themes/...`) and locale JSON files (`static/locales/...`). |
| `showStateBrowser` | `boolean` | `true` | `false` | Show or hide the left channel/network StateBrowser sidebar. |
| `showHeader` | `true \| 'full' \| 'minimal' \| false \| 'none'` | `true` (`'full'`) | `'minimal'` | Header bar density: `'full'`, compact `'minimal'`, or hidden (`false` / `'none'`). |
| `showSidebar` | `boolean` | `true` | `false` | Allow opening the right-hand sidebar (nicklist, channel settings, user info). In embedded mode, the sidebar always starts closed even when `true`. |
| `fixedChannel` | `string` | `''` | `''` | Auto-join and lock focus to a single channel (e.g. `'#stream'`). Also defaults `startupOptions.channel` when unset. |
| `allowChannelSwitch` | `boolean` | `true` | `true` (`false` when `fixedChannel` is set) | When `false` alongside `fixedChannel`, blocks switching buffers, joining/parting/closing other channels, and opening PMs. |
| `defaultMessageLayout` | `string` | `''` | `'stream'` | Default message list layout hint (`'modern'`, `'compact'`, `'inline'`, or `'stream'`). |

### URL Query Overrides

Only query keys prefixed with `layout.` are read from `window.location.search`, leaving all other host page query parameters untouched:

```text
?layout.mode=embedded&layout.fixedChannel=%23stream&layout.showHeader=minimal&layout.allowChannelSwitch=false
```

Boolean string values `'true'` and `'false'` are parsed to booleans automatically.

## Script-Tag / `window.kiwiConfig` Embed

Define `window.kiwiConfig` before loading the Kiwi bundle. Set `layout.autoMount: false` if your host page creates the container dynamically and wants to control mount/unmount timing.

```html
<div id="chat-embed" style="width: 360px; height: 520px;"></div>

<script>
window.kiwiConfig = function() {
    return {
        startupScreen: 'customServer',
        startupOptions: {
            server: 'irc.example.com',
            port: 6697,
            tls: true,
            nick: 'viewer_?',
            direct: true,
        },
        layout: {
            mode: 'embedded',
            mountTarget: '#chat-embed',
            autoMount: false,
            assetBaseUrl: 'https://cdn.example.com/kiwi/',
            fixedChannel: '#stream',
            showHeader: 'minimal',
            showSidebar: true,
        },
    };
};
</script>
<script src="https://cdn.example.com/kiwi/js/app.js"></script>
<script>
// Mount when ready (or inside your own widget lifecycle)
window.kiwi.on('init', function() {
    window.kiwi.mount('#chat-embed');
});

// Later, cleanly tear down DOM, ResizeObservers, and listeners
// window.kiwi.unmount();
</script>
```

## Embedding Inside a Vue 3 Host Application

Import `createKiwiApp` from `@/embed` (or call `window.kiwi.createKiwiApp`) and bind it to a dedicated container `ref` inside `onMounted` / `onBeforeUnmount`.

Because `createKiwiApp` creates its own isolated Vue 3 app instance on `mount()`, it does not inherit or collide with the host app's plugins, global components, router, or Pinia/Vuex stores.

```vue
<template>
    <section class="host-chat-panel">
        <div ref="chatContainer" class="host-chat-mount" />
    </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { createKiwiApp } from 'kiwiirc/src/embed';

const chatContainer = ref(null);
let kiwiInstance = null;

onMounted(() => {
    kiwiInstance = createKiwiApp({
        startupScreen: 'customServer',
        startupOptions: {
            server: 'irc.example.com',
            port: 6697,
            tls: true,
            direct: true,
            nick: 'guest_?',
        },
        layout: {
            // mode defaults to 'embedded' automatically in createKiwiApp
            fixedChannel: '#community',
            showHeader: 'minimal',
            showSidebar: true,
            assetBaseUrl: '/kiwi-assets/',
        },
    });

    kiwiInstance.mount(chatContainer.value);
});

onBeforeUnmount(() => {
    if (kiwiInstance) {
        kiwiInstance.unmount();
        kiwiInstance = null;
    }
});
</script>

<style scoped>
.host-chat-mount {
    width: 100%;
    height: 540px;
}
</style>
```

`createKiwiApp(config, options)` returns:
- `mount(elOrSelector)` — mounts (or cleanly remounts) the isolated Kiwi Vue 3 instance into the target element.
- `unmount()` — unmounts the Vue app, destroys `WindowTitle` if active, and releases `api.setApp(null)`.
- `state` — the Kiwi reactive state instance.
- `api` — the `GlobalApi` instance.
- `getApp()` — returns the current Vue 3 app instance (or `null` when unmounted).
- `isMounted()` — returns `true` when currently mounted.

## `fixedChannel` and `allowChannelSwitch: false`

When `layout.fixedChannel` is configured (e.g. `'#stream'`), `layout.allowChannelSwitch` defaults to `false` unless explicitly set to `true`:
- `startupOptions.channel` defaults to `fixedChannel` if not already specified, and the client ensures and joins `fixedChannel` upon IRC registration.
- `state.setActiveBuffer()` locks the active buffer on a network to `fixedChannel`.
- `/join <other>`, `/part <fixedChannel>`, `/close <fixedChannel>`, and `/query <nick>` are blocked with an inline notice instead of switching buffers or leaving the channel. Rejoining the fixed channel with `/join` or `/join <fixedChannel>` remains allowed.
- Clicking `#otherchannel` links in messages or WHOIS output, or clicking "Send a message" in the user box, is ignored.
- Server notices, connection errors, standard replies, `WALLOPS`, SASL/login notices, and IRC errors are routed inline into `fixedChannel` so important feedback remains visible even when the StateBrowser and server buffer (`*`) are hidden.

## Serving Assets from Another Path or CDN (`assetBaseUrl`)

When Kiwi IRC is embedded on a host page whose URL path differs from where Kiwi's `static/` assets live, set `layout.assetBaseUrl` (for example `'https://cdn.example.com/kiwi'` or `'/vendor/kiwi'`):
- `ThemeManager` prefixes relative theme URLs (`static/themes/.../theme.css`) with `assetBaseUrl`.
- `i18next-http-backend` prefixes relative locale URLs (`static/locales/{{lng}}.json` and relative plugin translation URLs) with `assetBaseUrl`.
- Absolute URLs (`https://...`, `//...`, `/...`) are left unchanged.
