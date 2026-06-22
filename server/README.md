# server/

Platform-side sources for binding real data to the **D3 Word Cloud** component.
These are created as **records on the instance** - they are NOT shipped by
`snc ui-component deploy`. The files here are the version-controlled source.

The component's data property is **`words`**: a flat array
`[ { text, value, color? } ]` (no `series`, no x-axis). `D3WordData` produces
exactly that shape, either by **aggregating a field** or by **tokenizing free
text** into word frequencies.

## Files

| File | What it is |
|---|---|
| `D3WordData.js` | Global Script Include - `fromAggregate()`, `fromText()`, `fromRows()` |
| `d3-wordcloud-data.transform.js` | Aggregate data resource script (delegates to `fromAggregate`) |
| `d3-wordcloud-data.properties.json` | Aggregate data resource inputs (bare array) |
| `d3-wordcloud-data-text.transform.js` | **Free-text frequency** data resource script (`fromText`) |
| `d3-wordcloud-data-text.properties.json` | Free-text data resource inputs (bare array) |
| `sanity-test.background.js` | Verify the transforms (logs the `words` JSON) |

## Setup (one time)

1. **Create the Script Include.** *System Definition -> Script Includes -> New*.
   Name it `D3WordData`, set **Accessible from = All application scopes**,
   **Client callable = false**, and paste `D3WordData.js`. Save.
2. **Create the Transform data resource.** In UI Builder:
   **Add data resource -> Transform** (creates a `sys_ux_data_broker_transform`).
   - Name it e.g. `D3 Word Cloud Data`, leave **Mutates server data** unchecked.
   - Paste the matching `*.transform.js` into the **Script** field
     (`d3-wordcloud-data.transform.js` to aggregate a field, or
     `d3-wordcloud-data-text.transform.js` for free-text frequencies).
   - Paste the matching **bare JSON array** (`*.properties.json`) into the
     **Properties** field. It must be just the `[ ... ]` array - if it is wrapped
     in an object or has a `"readOnly"` entry, the config panel stays blank and
     **Add** is disabled.
3. **Create the execute ACL** (required - the resource won't run without it):
   - Get the data broker's **sys_id** (`sys_ux_data_broker_transform.list` ->
     open the record -> copy sys_id).
   - **Elevate roles:** profile menu -> **Elevate role** -> **security_admin**.
   - **System Security -> Access Control (ACL) -> New**: **Type** =
     `ux_data_broker`, **Operation** = `execute`, **Name** = paste the data
     broker **sys_id** (click the padlock to switch Name to free text),
     **Active** = true, and add one permissive criterion (e.g. Security
     Attribute **`UserIsAuthenticated`**). **Submit**, then reload UI Builder.

Bind the output in UI Builder: the **`words`** property -> `@data.<resource_name>.output`.

## Use it: aggregate a field

- **Inputs** (`fromAggregate`): `table`, `filter`, `field`, `metric`
  (`count`/`sum`/`avg`/`min`/`max`), `valueField`, `useDisplayValue`,
  `maxWords` (top-N), `colors`.
- **Example - incidents by category:** `table` = `incident`, `field` = `category`,
  `metric` = `count`, `maxWords` = `40`. Each category becomes a word sized by
  its incident count.

## Use it: tokenize free text (headline feature)

Turn ticket descriptions into a cloud of the most frequent terms.

- **Inputs** (`fromText`): `table`, `filter`, `textField`, `stopWords`,
  `minLength`, `minCount`, `maxWords`, `caseInsensitive`.
- **Example - what are tickets about:** `table` = `incident`,
  `textField` = `short_description`, `minLength` = `3`, `minCount` = `2`,
  `maxWords` = `80`, `caseInsensitive` = `true`. Add domain-noise words to
  `stopWords` (comma-separated) to clean up the result. A sensible English
  stop-word list is built in.

## Use it: reshape rows you already have

```js
function transform(input) {
  return new global.D3WordData().fromRows(input.rows, {
    textField: 'term', valueField: 'hits', metric: 'sum', maxWords: 80
  });
}
```

## Verify

Run `sanity-test.background.js` in *Scripts - Background* (Global scope) to log
the `words` JSON from each entry point before wiring it into a page.

> These are **platform records** (Script Include / data resource / ACL), not
> part of the component bundle that `snc ui-component deploy` ships.
