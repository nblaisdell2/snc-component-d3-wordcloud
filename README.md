# D3 Word Cloud - UI Builder custom component

A configurable **word cloud** for ServiceNow UI Builder, rendered with
[D3.js](https://d3js.org/) and the [`d3-cloud`](https://github.com/jasondavies/d3-cloud)
spiral layout. Words are sized by weight, spiral-packed, optionally rotated, and
colored per-word or by a scheme. The entire look-and-feel is driven by component
properties, so page builders can restyle it from the property panel without
touching code. It emits events you can hook (click the cloud, click/hover a word
to drill in).

- **Component tag:** `x-1295779-wordcloud-chart-uic`
- **Scope:** `x_1295779_word_0`
- **Renderer:** Seismic (`@servicenow/ui-renderer-snabbdom`) + D3 v7 + `d3-cloud`

> **Sibling of the D3 Line / Column charts.** This component shares their vendor
> prefix (`x_1295779`) and architecture, but its **data shape is different** -
> see [Data shape](#data-shape--how-it-differs-from-the-linecolumn-chart).

---

## Project layout

```
src/x-1295779-wordcloud-chart-uic/
├── index.js        # createCustomElement: properties, view (stable container), lifecycle handlers
├── chart.js        # drawChart(container, props, dispatch) - the D3 + d3-cloud rendering
├── sampleData.js   # SAMPLE_WORDS fallback so it renders on drop
├── styles.scss     # host + container sizing, tooltip, hover/focus affordances
└── __tests__/
now-ui.json         # UI Builder manifest: properties + actions exposed to authors
now-cli.json        # CLI build config
package.json        # deps incl. d3 + d3-cloud
scripts/            # verify_chart.mjs headless verification harness
server/             # platform-side Script Include + Data Transform sources (see below)
```

D3 owns the SVG imperatively. The Seismic view renders only a single `.wc-root`
div; the cloud is (re)drawn from the `COMPONENT_RENDERED` / `COMPONENT_DOM_READY`
lifecycle actions, and a `ResizeObserver` redraws it when the slot resizes. This
keeps snabbdom's virtual DOM and D3's direct DOM mutation on separate elements.

### The `d3-cloud` dependency + the async/canvas note

`d3-cloud` is a separate npm package (`"d3-cloud": "^1.2.7"`), imported as a
**default import** (`import cloud from 'd3-cloud'`). It is tree-shake-safe; core
d3 is still imported as named submodule functions.

**It lays out asynchronously and needs a `<canvas>`.** d3-cloud measures every
word with a `<canvas>` 2D context and places words on a timer, firing an `'end'`
event when done. The renderer therefore:

1. Creates the `<svg>` + background rect + title **synchronously**, before
   starting the layout, so an `<svg>` always exists the instant `drawChart`
   returns. The words are drawn inside the layout's `.on('end', ...)` callback.
2. Wraps `layout.start()` in `try/catch`. In a headless environment (jsdom)
   `getContext('2d')` returns `null` and d3-cloud throws; we swallow that and
   leave the already-rendered SVG, never rethrowing. In a real browser canvas
   works and the words render normally.

Net effect: **`drawChart` never throws and always leaves an `<svg>`** - which is
also exactly what the headless verifier asserts.

---

## Develop & deploy

> Requires the `snc` CLI with the `ui-component` extension and a configured
> connection profile.

```powershell
# One-time: install the CLI and point it at your instance
npm install -g @servicenow/cli
snc configure profile set            # enter instance URL + credentials

# Install JS deps for this project (pulls d3 + d3-cloud)
npm install

# Local dev harness (hot-reloading), opens example/element.js
snc ui-component develop --open

# Build the deployable update set XML without contacting the instance
snc ui-component generate-update-set --offline

# Build and push the component to the connected instance
snc ui-component deploy
```

After deploying, open **UI Builder -> add component -> "D3 Word Cloud"** (category
_Primitives_). Bind `words` to a data resource (or leave it empty to show sample
words), tune the look-and-feel, and wire the events under the component's
**Events** section.

### Verify without an instance

`chart.js` imports only d3 submodules + `d3-cloud`, so it can be bundled and run
headless:

```bash
node scripts/verify_chart.mjs --chart src/x-1295779-wordcloud-chart-uic/chart.js
```

The script self-installs `d3@7 d3-cloud jsdom esbuild` into a temp dir, then runs
`drawChart` across a 49-scenario property matrix, asserting an `<svg>` is produced
and no scenario throws (see the canvas note above - words don't lay out headless,
but the SVG contract holds).

---

## Data shape - how it differs from the line/column chart

This is the key difference from the other charts in the family.

**Line / Column charts** take a `series` array of objects, each with a `name`, a
`color`, and a `data` array of `{ label, value }` points. They have a
**categorical x-axis** (the labels) and a **value y-axis**:

```jsonc
[
  {
    "name": "Submitted",
    "color": "#2E93fA",
    "data": [
      { "label": "Jan", "value": 44 },
      { "label": "Feb", "value": 55 },
    ],
  },
  {
    "name": "Resolved",
    "color": "#66DA26",
    "data": [
      { "label": "Jan", "value": 35 },
      { "label": "Feb", "value": 41 },
    ],
  },
]
```

**The Word Cloud** takes a single **flat `words` array** of `{ text, value, color? }`

- there are **no series and no axes**. Each entry is one word; `value` is its
  weight, which maps to **font size**, and the words are **spiral-packed** by
  d3-cloud:

```jsonc
[
  { "text": "incident", "value": 120 },
  { "text": "request", "value": 88, "color": "#2E93fA" },
  { "text": "change", "value": 76 },
]
```

|                 | Line / Column                            | Word Cloud                              |
| --------------- | ---------------------------------------- | --------------------------------------- |
| Top-level shape | `series: [{ name, color, data: [...] }]` | flat `words: [{ text, value, color? }]` |
| Unit of data    | a point `{ label, value }` on an axis    | a word `{ text, value }`                |
| `value` drives  | bar height / line y-position             | **font size**                           |
| Layout          | categorical x + value y axes             | **spiral packing**, no axes             |
| Per-item color  | per-series `color`                       | optional per-**word** `color`           |

Leave `words` empty/unbound to render the built-in sample (ITSM terms).

---

## Feeding data from the platform (Data Transform)

You rarely hand-write `words`. The reusable **`D3WordData`** Script Include turns
real platform data into the `words` JSON on the server. It can either **aggregate
a field** OR **tokenize free text** into word frequencies (`fromText`) - the
latter is the headline feature: turn ticket descriptions into a cloud.

```
Table ──GlideAggregate / tokenize──▶ D3WordData (Script Include) ──words JSON──▶ Transform data resource
                                                                                    │ @data.<name>.output
                                                                                    ▼
                                                                              Data · Words
```

Server source files live in **`server/`** (see `server/README.md` for the full
setup incl. the execute ACL):

| File                                            | What it is                                                     |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `server/D3WordData.js`                          | Script Include - `fromAggregate()`, `fromText()`, `fromRows()` |
| `server/d3-wordcloud-data.transform.js`         | Aggregate-a-field data resource script                         |
| `server/d3-wordcloud-data.properties.json`      | Aggregate data resource inputs                                 |
| `server/d3-wordcloud-data-text.transform.js`    | **Free-text frequency** data resource script                   |
| `server/d3-wordcloud-data-text.properties.json` | Free-text data resource inputs                                 |
| `server/sanity-test.background.js`              | Verify the transforms (logs `words` JSON)                      |

- **Aggregate example - incidents by category:** `table`=`incident`,
  `field`=`category`, `metric`=`count`, `maxWords`=`40`.
- **Free-text example - what tickets are about:** `table`=`incident`,
  `textField`=`short_description`, `minLength`=`3`, `minCount`=`2`,
  `maxWords`=`80`, plus extra `stopWords`. A default English stop-word list is
  built in.

---

## Configure properties

Panel labels are **prefixed by section** (`Words · ...`, `Colors · ...`, etc.) to
mimic the native Data Visualization layout.

### Data

| Property | `name`  | Default         | Description                                                                                                       |
| -------- | ------- | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| Words    | `words` | built-in sample | Flat array `[{ text, value, color? }]`. Bind to a data resource or edit inline. Leave empty to render the sample. |

### Header & border

| Property         | `name`             | Default       |
| ---------------- | ------------------ | ------------- |
| Title            | `chartTitle`       | `Top Terms`   |
| Title font size  | `titleFontSize`    | `18`          |
| Title color      | `titleColor`       | `#374151`     |
| Width            | `componentWidth`   | `50%`         |
| Padding          | `componentPadding` | `12px`        |
| Background color | `backgroundColor`  | `transparent` |
| Border color     | `borderColor`      | blank         |
| Border width     | `borderWidth`      | `0`           |
| Border radius    | `borderRadius`     | `0`           |

### Display

| Property                | `name`                             | Default                  | Description                                                                            |
| ----------------------- | ---------------------------------- | ------------------------ | -------------------------------------------------------------------------------------- |
| Chart height (px)       | `height`                           | `360`                    | Height of the cloud in pixels.                                                         |
| Base font family        | `chartFontFamily`                  | blank                    | Inherit from the page when blank.                                                      |
| Drop shadow             | `dropShadow`                       | `false`                  | Soft drop shadow on the words.                                                         |
| Shadow color / blur     | `dropShadowColor` / `blurAmountPx` | `rgba(0,0,0,0.25)` / `4` | When drop shadow on.                                                                   |
| Hover highlight         | `hoverHighlight`                   | `true`                   | Raise the hovered word's opacity and dim the rest.                                     |
| Animate                 | `animate`                          | `true`                   | Fade words in on first render and data change.                                         |
| Animation duration (ms) | `animationDuration`                | `800`                    |                                                                                        |
| Animation easing        | `animationEasing`                  | `Cubic out`              | Linear, Cubic out, Cubic in-out, Quad out, Exp out, Back out, Bounce out, Elastic out. |
| Animation stagger (ms)  | `animationStagger`                 | `15`                     | Delay between words for a cascade fade-in.                                             |

### Words

| Property               | `name`           | Default       | Description                                                                               |
| ---------------------- | ---------------- | ------------- | ----------------------------------------------------------------------------------------- |
| Minimum font size (px) | `minFontSize`    | `14`          | Font size for the lowest-weight word.                                                     |
| Maximum font size (px) | `maxFontSize`    | `72`          | Font size for the highest-weight word.                                                    |
| Font size scale        | `fontSizeScale`  | `Square root` | How weights map to size: **Square root** (recommended), **Linear**, **Logarithmic**.      |
| Font weight            | `fontWeight`     | `normal`      | `normal`, `bold`, or a numeric weight (e.g. `600`).                                       |
| Font style             | `fontStyle`      | `Normal`      | Normal or Italic.                                                                         |
| Spiral type            | `spiral`         | `Archimedean` | **Archimedean** (round) or **Rectangular** (tighter) packing.                             |
| Rotation preset        | `rotations`      | `None`        | Angle set words may rotate to: None, 0/90, -90/90, 0/60/90, Multiples of 30.              |
| Rotation angles (JSON) | `rotationAngles` | blank         | JSON array of degrees, e.g. `[0,90]`, overriding the preset. Blank = use the preset.      |
| Padding (px)           | `padding`        | `2`           | Spacing between adjacent words.                                                           |
| Max words              | `maxWords`       | `80`          | Cap to the top-N by weight. `0` = all.                                                    |
| Case transform         | `caseTransform`  | `None`        | None / UPPERCASE / lowercase / Capitalize.                                                |
| Random seed            | `randomSeed`     | blank         | A number makes the layout deterministic (same every render). Blank = fresh random layout. |

### Colors

| Property                     | `name`               | Default     | Description                                                                                                                    |
| ---------------------------- | -------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Use per-word colors          | `useSeriesColors`    | `true`      | Use each word's own `color` when present (and Color mode is By word).                                                          |
| Color mode                   | `colorMode`          | `By word`   | **By word** (ordinal scheme, per-word colors win), **By value** (sequential scheme by weight), **Custom** (cycle the palette). |
| Color scheme (By word)       | `colorScheme`        | `Tableau10` | A built-in D3 categorical scheme.                                                                                              |
| Sequential scheme (By value) | `valueColorScheme`   | `Blues`     | A sequential scheme: Blues, Greens, Oranges, Purples, Reds, Viridis, Magma, Inferno, Plasma, Cividis, Cool, Warm.              |
| Color palette (Custom)       | `customColorPalette` | 6-color set | JSON array of colors cycled across words when Color mode is Custom.                                                            |

### Tooltip

| Property                | `name`                                   | Default                                             | Description                                                                                                                                                          |
| ----------------------- | ---------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show tooltip            | `tooltipShow`                            | `true`                                              |                                                                                                                                                                      |
| Template                | `tooltipTemplate`                        | `{swatch}<strong>{text}</strong>: {formattedValue}` | Tokens: `{text}`, `{value}`, `{formattedValue}`, `{rank}`, `{percent}` (of total weight), `{swatch}` (colored dot), `{color}`. Interpolated values are HTML-escaped. |
| Follow cursor           | `tooltipFollowCursor`                    | `true`                                              |                                                                                                                                                                      |
| Background / Text color | `tooltipBackground` / `tooltipTextColor` | `rgba(17,24,39,0.92)` / `#ffffff`                   |                                                                                                                                                                      |
| Font size               | `tooltipFontSize`                        | `12`                                                |                                                                                                                                                                      |

---

## Events (actions)

| Action          | When                                    | Payload                  |
| --------------- | --------------------------------------- | ------------------------ |
| `CHART_CLICKED` | Click the cloud background (not a word) | `wordCount`              |
| `WORD_CLICKED`  | Click a word (drill-in)                 | `text`, `value`, `color` |
| `WORD_HOVERED`  | Hover a word                            | `text`, `value`          |

In UI Builder, add an event handler on (for example) `WORD_CLICKED` to navigate,
open a record, or set a page parameter using the clicked word's payload.
`WORD_CLICKED` calls `stopPropagation()` so it doesn't also fire `CHART_CLICKED`.

## Metrics Portal — configuring the chart with one JSON object (`displayConfig`)

Alongside the ~59 individual properties above, this chart accepts its **entire** configuration as a
single JSON object on the **`displayConfig`** property (_Data · Display config_). This is what the
[Metrics Portal](https://github.com/nblaisdell2/SNCMetricsPortal) binds: a visualization's settings
live as a row in a ServiceNow table (`x_1295779_metpo_viz_*`) and the REST API returns that row as one
`display_config` object. Because every chart type accepts the same property, one code path configures
any chart — the caller never has to know which properties this particular chart exposes.

**Keys** are the ServiceNow column names in `snake_case`, which are exactly the `snake_case` of this
chart's own property names (`show_legend` → `showLegend`, `y_axis_label` → `yAxisLabel`). camelCase keys
are accepted too, so hand-authored JSON in UI Builder stays ergonomic. Keys this chart doesn't declare
are ignored (and logged to the console, so a typo isn't silent); `null` values are treated as "not set".

**Precedence is strict** — this is the part worth internalizing:

| `displayConfig`         | What the chart uses                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| absent, `null`, or `{}` | The individual properties, exactly as always. **Nothing changes if you don't use this.**                                                                                                 |
| non-empty               | **The object wins outright.** Every individual property is ignored, and any key the object omits falls back to that property's **default** — _not_ to whatever the property panel holds. |

That second row is deliberate: it makes the object authoritative, so the same `display_config` renders
the same chart on every instance regardless of panel state.

**Data is never configuration.** This chart's data lives on **`words`** and is always taken from that bound property — never from
