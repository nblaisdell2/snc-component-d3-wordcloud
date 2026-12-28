# CLAUDE.md - D3 Word Cloud UI component

Context for Claude Code (or any agent) continuing work on this project.

## What this is

A ServiceNow **Next Experience / UI Builder** custom component that renders a
configurable **word cloud** with D3 v7 + the `d3-cloud` spiral layout. It is a
sibling of the **D3 Line Chart** and **D3 Column Chart** components and mirrors
their architecture and conventions - but its **data shape differs** (see below).

- Component tag: `x-1295779-wordcloud-chart-uic` · Scope: `x_1295779_word_0` (scopeName must be ≤ 18 chars)
- Vendor prefix `x_1295779` is shared with the line/column charts.

## Architecture (important conventions)

- **Seismic + D3 split.** The snabbdom `view` renders only a single stable
  `<div class="wc-root">`. D3 owns the SVG imperatively.
  `drawChart(container, props, dispatch)` in
  `src/x-1295779-wordcloud-chart-uic/chart.js` fully re-renders on every property
  change. Never mix snabbdom virtual DOM with D3 mutation on the same nodes.
- **Lifecycle** (`index.js`): redraw on `COMPONENT_RENDERED` and
  `COMPONENT_PROPERTY_CHANGED`; a `ResizeObserver` (wired in
  `COMPONENT_DOM_READY`) redraws on width changes only, and skips re-animating so
  the fade-in isn't snapped to its end state.
- **D3 imports must be NAMED submodule imports** (`import { select } from
'd3-selection'`), not `import * as d3`. The ServiceNow prod build tree-shakes a
  passed-around namespace object and would strip methods. `d3-cloud` is a separate
  package imported as a **default import** (`import cloud from 'd3-cloud'`) - that
  is fine and tree-shake-safe.
- **No `d3-transition`.** The fade-in animates each word's `opacity` via
  `requestAnimationFrame` (with optional per-word stagger). Don't introduce
  `d3-transition` - it gets tree-shaken out of the prod bundle.
- **d3-cloud is ASYNC + canvas-dependent.** It measures words with a `<canvas>`
  2D context and places them on a timer, firing `'end'`. So `chart.js`:
  1. creates the `<svg>` + background rect + title **synchronously** (before
     starting the layout), and draws words in the `.on('end', ...)` callback;
  2. wraps `layout.start()` in try/catch and **never rethrows** - in jsdom
     `getContext('2d')` is null and d3-cloud throws, so headlessly the words
     don't lay out but the SVG still exists.
     Net: `drawChart` never throws and always leaves an `<svg>`.
- **Deterministic layout:** when `randomSeed` is set, a mulberry32 PRNG is passed
  to `cloud().random(rng)` (and drives rotation picks) so the arrangement repeats.
- **Indentation is TABS** in JS (`.editorconfig`); ESLint uses
  `@tectonic/tectonic/servicenow`.
- **Server files are ES5** (`server/*.js`) - scoped/global ServiceNow compat
  (no `let`/arrow funcs/template literals there).

## Files

- `src/x-1295779-wordcloud-chart-uic/index.js` - `createCustomElement`: property
  defaults + lifecycle.
- `src/x-1295779-wordcloud-chart-uic/chart.js` - the D3 + d3-cloud renderer.
- `src/x-1295779-wordcloud-chart-uic/sampleData.js` - `SAMPLE_WORDS` fallback.
- `src/x-1295779-wordcloud-chart-uic/styles.scss` - host/container/tooltip styles.
- `now-ui.json` - UI Builder manifest: every property (section-prefixed labels) +
  the `CHART_CLICKED` / `WORD_CLICKED` / `WORD_HOVERED` actions. **Keep in sync
  with the `properties` block in `index.js` and the prop reads in `chart.js`.**
- `scripts/verify_chart.mjs` - headless verification harness (49 scenarios).
- `server/` - platform-side sources (Script Include + Data Transform scripts +
  properties JSON + sanity-test). NOT shipped by `snc ui-component deploy`.

## Data contract

`words` = a **flat** array `[ { text, value, color? } ]`. `text` = the word,
`value` = the weight (maps to font size), `color` = optional per-word color.

**This is the key difference from the line/column charts**, which use a `series`
array of `{ name, color, data: [{ label, value }] }` with categorical x + value y
axes. The word cloud has **no series and no axes** - just words sized by weight
and spiral-packed. So the line/column `D3ChartData` Script Include does NOT feed
this; it has its own `server/D3WordData.js` (`fromAggregate` / `fromText` /
`fromRows`), where `fromText` tokenizes a free-text field into word frequencies.

## Build / dev / deploy

```bash
npm install                              # pulls d3 + d3-cloud
snc ui-component develop --open          # local hot-reload harness (example/element.js)
snc ui-component generate-update-set --offline
snc ui-component deploy                   # push to the connected instance
```

Requires the `snc` CLI (`npm i -g @servicenow/cli`) + a configured profile.

## How to verify changes without an instance

```bash
node scripts/verify_chart.mjs --chart src/x-1295779-wordcloud-chart-uic/chart.js
```

Bundles `chart.js` with real d3 + d3-cloud and runs `drawChart` in jsdom across a
property matrix, asserting an `<svg>` exists and nothing throws. Because jsdom has
no canvas, d3-cloud can't lay out headlessly - the verifier checks the
synchronous-SVG-and-never-throw contract, not the placed words. Server logic:
load `server/D3WordData.js` with `Class = { create: () => function(){} }` stubbed
and exercise `fromRows` / `_tokenize` (pure JS; `fromAggregate`/`fromText` need
Glide and run on the instance via the background sanity script).

The whole 49-scenario matrix passed during the initial build.

## If adding a property

Update **all three places**: `now-ui.json` (manifest), `index.js` (default), and
the read in `chart.js`. JSON-typed defaults (e.g. `words`, `customColorPalette`,
`rotationAngles`) live in `index.js`, NOT in the manifest.

## Metrics Portal: the `displayConfig` property

The chart accepts its whole configuration as one JSON object (`displayConfig`), so the Metrics Portal
can configure any chart type through a single property. See `src/<tag>/displayConfig.js` — it is the
same file in all 14 chart components.

- **`PROPERTIES` is hoisted out of `createCustomElement`** and `DEFAULTS = defaultsFrom(PROPERTIES)`.
  One object both registers the component's properties and supplies the fallback values a
  `displayConfig` resolves against, so the two can't drift.
- **`render()` resolves first:** `resolveDisplayConfig(boundProperties, DEFAULTS, DATA_PROPS)` returns
  the effective property set; everything downstream reads it unchanged.
- **Strict precedence.** Empty (`{}`) / absent config → the bound properties pass straight through. A
  non-empty config → `{ ...DEFAULTS, ...config }`, i.e. the individual properties are ignored _entirely_
  and omitted keys fall back to defaults rather than to panel values. Don't "helpfully" turn this into a
  merge over `properties` — the whole point is that one config object renders identically everywhere.
- **Keys are snake_case** (the ServiceNow column names), normalized to camelCase; camelCase passes
  through. Unknown keys are dropped with a `console.warn`.
- **`DATA_PROPS` is never configurable** — data is bound separately and is restored after the merge, so
  it can't be clobbered by the config or reset to the sample data in `DEFAULTS`.
- **Four-places sync now:** a new property goes in `now-ui.json`, `PROPERTIES` in `index.js`, a read in
  `chart.js` — and it becomes settable via `displayConfig` for free (it's keyed off `DEFAULTS`).
