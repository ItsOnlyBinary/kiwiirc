# KiwiIRC Modernization — Plan 01 Baseline Metrics

Captured immediately after Plan 01 (`01-vitest-migration.md`) on branch `vue3-20261119` (base commit `014a1498`, pre-modernization Webpack 5 / Vue 3 app bundle).
Use this document as the regression reference for Plans 03, 04, 05, 12, 15, 16, and 22.

- **Date:** 2026-11-22
- **Node / Yarn:** Node `v22.23.5`, Yarn `4.18.1`
- **Build tool:** `@vue/cli-service` `5.0.9` + `webpack` `5.113.0` (`yarn build`)
- **Test runner:** `vitest` `5.1.1` + `vite` `8.3.8` + `@vitejs/plugin-vue` `6.0.11` + `jsdom` `31.0.1` (`yarn test:unit`)

---

## 1. Production Bundle Sizes (`dist/`)

Build time: **15.19 s** (`vue-cli-service build --no-module`).
Gzip column shows `zlib.gzipSync(..., { level: 9 })` (and Vue CLI default gzip reported in parentheses for primary JS/CSS chunks).

### Primary JS & App CSS

| Asset | Raw Size | Raw Bytes | Gzip (lvl 9) | Vue CLI Gzip |
|---|---:|---:|---:|---:|
| `dist/static/js/chunk-vendors.*.js` | 898.18 KiB | 919,738 | 308.60 KiB | 313.66 KiB |
| `dist/static/js/app.*.js` | 518.07 KiB | 530,501 | 122.61 KiB | 123.96 KiB |
| `dist/static/js/vendor.*.js` | 10.44 KiB | 10,692 | 3.52 KiB | 3.55 KiB |
| **Total JS (excl. `.map`)** | **1,426.69 KiB** | **1,460,931** | **434.74 KiB** | **441.17 KiB** |
| `dist/static/css/app.*.css` | 111.50 KiB | 114,177 | 21.31 KiB | 21.48 KiB |

### Fonts & FontAwesome 4.7 Assets

| Asset | Raw Size | Raw Bytes | Gzip (lvl 9) |
|---|---:|---:|---:|
| `dist/static/fonts/fontawesome-webfont.*.eot` | 161.86 KiB | 165,742 | 96.33 KiB |
| `dist/static/fonts/fontawesome-webfont.*.ttf` | 161.67 KiB | 165,548 | 96.25 KiB |
| `dist/static/fonts/fontawesome-webfont.*.woff` | 95.73 KiB | 98,024 | 95.64 KiB |
| `dist/static/fonts/fontawesome-webfont.*.woff2` | 75.35 KiB | 77,160 | 75.37 KiB |
| `dist/static/img/fontawesome-webfont.*.svg` | 433.96 KiB | 444,379 | 132.05 KiB |
| **FontAwesome 4.7 Total (fonts + svg)** | **928.57 KiB** | **950,853** | **495.64 KiB** |
| `dist/static/fonts/Roboto-Black.*.ttf` | 164.12 KiB | 168,060 | 87.37 KiB |
| `dist/static/fonts/Roboto-Black.*.woff` | 91.83 KiB | 94,032 | 90.88 KiB |
| `dist/static/fonts/Roboto-Black.*.woff2` | 64.69 KiB | 66,244 | 64.66 KiB |
| **All `static/fonts/` Subtotal** | **815.24 KiB** | **834,810** | **606.49 KiB** |

### Built-In Themes (`dist/static/themes/`)

| Asset | Raw Size | Raw Bytes | Gzip (lvl 9) |
|---|---:|---:|---:|
| `dist/static/themes/radioactive/theme.css` | 27.23 KiB | 27,881 | 5.74 KiB |
| `dist/static/themes/common/base.css` | 25.71 KiB | 26,329 | 4.01 KiB |
| `dist/static/themes/nightswatch/theme.css` | 9.86 KiB | 10,101 | 2.07 KiB |
| `dist/static/themes/elite/theme.css` | 6.36 KiB | 6,512 | 1.51 KiB |
| `dist/static/themes/dark/theme.css` | 5.77 KiB | 5,907 | 1.37 KiB |
| `dist/static/themes/coffee/theme.css` | 4.66 KiB | 4,773 | 1.21 KiB |
| `dist/static/themes/grayfox/theme.css` | 4.21 KiB | 4,312 | 1.09 KiB |
| `dist/static/themes/osprey/theme.css` | 3.69 KiB | 3,779 | 0.97 KiB |
| `dist/static/themes/sky/theme.css` | 3.44 KiB | 3,527 | 0.95 KiB |
| `dist/static/themes/default/theme.css` | 3.21 KiB | 3,285 | 0.88 KiB |
| **Themes Subtotal** | **94.15 KiB** | **96,406** | **19.80 KiB** |

### Distribution Totals

| Category | Raw Size | Raw Bytes | Gzip (lvl 9) |
|---|---:|---:|---:|
| JS bundles (excl. `.map`) | 1,426.69 KiB | 1,460,931 | 434.74 KiB |
| App CSS (excl. `.map`) | 111.50 KiB | 114,177 | 21.31 KiB |
| Fonts (`static/fonts/`) | 815.24 KiB | 834,810 | 606.49 KiB |
| Themes (`static/themes/`) | 94.15 KiB | 96,406 | 19.80 KiB |
| Locales (`static/locales/`) | 669.38 KiB | 685,446 | 205.70 KiB |
| Other static assets (images, audio, `index.html`, `config.json`) | 570.36 KiB | 584,045 | 266.85 KiB |
| **Total `dist/` (excl. `.map`)** | **3,687.32 KiB** | **3,775,815** | **1,554.89 KiB** |
| Source maps (`*.map`) | 5,914.50 KiB | 6,056,444 | 1,478.89 KiB |
| **Total `dist/` (incl. `.map`)** | **9,601.82 KiB** | **9,832,259** | **3,033.78 KiB** |

---

## 2. Unit Test & Performance Benchmark Timings (Vitest)

Full suite: **12 test files / 136 tests passed** in **53.49 s** (11 non-benchmark files finish in ~8.9 s; `BatchAdd.spec.js` takes ~5.6 s due to real-timer batch delays).

### `tests/unit/PerformanceBenchmarks.spec.js`

| Benchmark | Duration |
|---|---:|
| 1. Large MessageList (1,000 messages) + 200 trim-and-append cycles | 29,726 ms |
| 2. Large Channel Nicklist (2,000 users) | 168 ms |
| 3. Massive `/LIST` (10,000 channels) + `StatePersistence` watcher | 18 ms |
| 4. Many Open Channels (50 × 500 = 25,000 messages) | 20,683 ms |
| **Suite Total** | **50,595 ms** |

> **Note:** Benchmarks 1 and 4 currently mount 1,000 / 500 unvirtualized `MessageListMessageModern` DOM rows in `jsdom`, accounting for >95% of total test duration. Virtualization in Plans 15–16 (`virtua`) is expected to reduce these dramatically.
