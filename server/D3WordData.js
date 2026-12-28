/**
 * D3WordData - Script Include (global, accessible from all application scopes,
 * Client callable = false)
 * ---------------------------------------------------------------------------
 * Reusable transform that turns platform data into the JSON shape expected by
 * the x-1295779-wordcloud-chart-uic component's "Data * Words" property:
 *
 *   [ { text: "<word>", value: <weight>, color?: "#hex" }, ... ]
 *
 * This is a FLAT array - unlike the line/column chart's `series` contract there
 * is NO categorical x-axis. Each entry is one word; `value` is its weight (which
 * the component maps to font size and spiral-packs).
 *
 * Three entry points:
 *   - fromAggregate(cfg) : GlideAggregate grouped by a field -> word per group.
 *   - fromText(cfg)      : tokenize a free-text field across records and count
 *                          word frequencies (the headline feature - turn ticket
 *                          descriptions into a cloud).
 *   - fromRows(rows,cfg) : reshape an array of already-fetched plain objects.
 *
 * Written in ES5 for broad scoped/global compatibility (no let/const, arrow
 * functions, or template literals).
 */
var D3WordData = Class.create();
D3WordData.prototype = {
  initialize: function () {},

  /**
   * Aggregate a table into words.
   * cfg: {
   *   table, filter, field, metric (count|sum|avg|min|max),
   *   valueField (required if metric!=count), useDisplayValue (default true),
   *   maxWords (top-N by value), colors
   * }
   * text = the group label, value = the aggregate.
   */
  fromAggregate: function (cfg) {
    cfg = cfg || {};
    var table = this._str(cfg.table);
    var field = this._str(cfg.field);
    if (!table || !field) {
      return [];
    }
    var metric = (this._str(cfg.metric) || "count").toLowerCase();
    var valueField = this._str(cfg.valueField);
    var useDisplay =
      cfg.useDisplayValue !== false && cfg.useDisplayValue !== "false";
    if (metric !== "count" && !valueField) {
      return []; // sum/avg/min/max need a numeric field
    }

    var ga = new GlideAggregate(table);
    if (this._str(cfg.filter)) {
      ga.addEncodedQuery(cfg.filter);
    }
    ga.groupBy(field);
    if (metric === "count") {
      ga.addAggregate("COUNT");
    } else {
      ga.addAggregate(metric.toUpperCase(), valueField);
    }
    ga.query();

    var rows = [];
    while (ga.next()) {
      var label = useDisplay ? ga.getDisplayValue(field) : ga.getValue(field);
      var value;
      if (metric === "count") {
        value = parseInt(ga.getAggregate("COUNT"), 10);
      } else {
        value = parseFloat(ga.getAggregate(metric.toUpperCase(), valueField));
      }
      rows.push({
        text: this._blank(label),
        value: isNaN(value) ? 0 : value,
      });
    }
    return this._finalize(rows, cfg);
  },

  /**
   * Tokenize a free-text field across records and count word frequencies.
   * cfg: {
   *   table, filter, textField, stopWords (array or comma string),
   *   minLength (default 3), minCount (default 1), maxWords (top-N),
   *   caseInsensitive (default true), colors, recordLimit (safety cap)
   * }
   * text = the word, value = its frequency.
   */
  fromText: function (cfg) {
    cfg = cfg || {};
    var table = this._str(cfg.table);
    var textField = this._str(cfg.textField);
    if (!table || !textField) {
      return [];
    }
    var minLength = parseInt(cfg.minLength, 10);
    if (isNaN(minLength) || minLength < 1) {
      minLength = 3;
    }
    var minCount = parseInt(cfg.minCount, 10);
    if (isNaN(minCount) || minCount < 1) {
      minCount = 1;
    }
    var caseInsensitive =
      cfg.caseInsensitive !== false && cfg.caseInsensitive !== "false";
    var recordLimit = parseInt(cfg.recordLimit, 10);
    if (isNaN(recordLimit) || recordLimit <= 0) {
      recordLimit = 5000;
    }

    var stop = this._buildStopWords(cfg.stopWords, caseInsensitive);

    var gr = new GlideRecord(table);
    if (this._str(cfg.filter)) {
      gr.addEncodedQuery(cfg.filter);
    }
    gr.setLimit(recordLimit);
    gr.query();

    var counts = {}; // key -> count
    var display = {}; // key -> first-seen display form
    while (gr.next()) {
      var raw = gr.getValue(textField);
      if (raw === null || raw === undefined) {
        continue;
      }
      var tokens = this._tokenize("" + raw);
      for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (tok.length < minLength) {
          continue;
        }
        var key = caseInsensitive ? tok.toLowerCase() : tok;
        if (stop[key]) {
          continue;
        }
        if (counts[key] === undefined) {
          counts[key] = 0;
          display[key] = caseInsensitive ? key : tok;
        }
        counts[key]++;
      }
    }

    var rows = [];
    for (var k in counts) {
      if (counts.hasOwnProperty(k) && counts[k] >= minCount) {
        rows.push({ text: display[k], value: counts[k] });
      }
    }
    return this._finalize(rows, cfg);
  },

  /**
   * Reshape an array of plain objects into words.
   * cfg: { textField, valueField, metric? (sum|count|min|max|avg), maxWords, colors }
   * Duplicate texts are combined per `metric` (default sum).
   */
  fromRows: function (rows, cfg) {
    cfg = cfg || {};
    rows = rows || [];
    var textField = this._str(cfg.textField) || "text";
    var valueField = this._str(cfg.valueField) || "value";
    var metric = (this._str(cfg.metric) || "sum").toLowerCase();

    var bucket = {};
    var counts = {};
    var order = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var text = this._blank(this._readField(r, textField));
      if (text === "(empty)") {
        continue;
      }
      var v = parseFloat(this._readField(r, valueField));
      if (isNaN(v)) {
        v = metric === "count" ? 1 : 0;
      }
      if (bucket[text] === undefined) {
        bucket[text] = metric === "count" ? 1 : v;
        counts[text] = 1;
        order.push(text);
      } else {
        if (metric === "count") {
          bucket[text] += 1;
        } else if (metric === "min") {
          bucket[text] = Math.min(bucket[text], v);
        } else if (metric === "max") {
          bucket[text] = Math.max(bucket[text], v);
        } else {
          bucket[text] += v;
        }
        counts[text]++;
      }
    }
    if (metric === "avg") {
      for (var t in bucket) {
        if (bucket.hasOwnProperty(t)) {
          bucket[t] = bucket[t] / counts[t];
        }
      }
    }
    var out = [];
    for (var j = 0; j < order.length; j++) {
      out.push({ text: order[j], value: bucket[order[j]] });
    }
    return this._finalize(out, cfg);
  },

  // ----- internals -------------------------------------------------------

  /** Apply top-N cap, attach colors, and return the final word array. */
  _finalize: function (rows, cfg) {
    var max = parseInt(cfg.maxWords, 10);
    if (!isNaN(max) && max > 0 && rows.length > max) {
      rows = rows
        .slice()
        .sort(function (a, b) {
          return b.value - a.value;
        })
        .slice(0, max);
    }
    var parsedColors = this._parseColors(cfg.colors);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var entry = { text: String(rows[i].text), value: rows[i].value };
      var color = this._colorFor(parsedColors, rows[i].text, i);
      if (color) {
        entry.color = color;
      }
      out.push(entry);
    }
    return out;
  },

  /** Split a free-text string into word tokens (ES5-safe). */
  _tokenize: function (s) {
    // strip HTML tags, then split on anything that is not a letter/number/'/-
    var cleaned = ("" + s).replace(/<[^>]*>/g, " ");
    var parts = cleaned.split(/[^A-Za-z0-9'\-]+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^[-']+|[-']+$/g, "");
      if (p) {
        out.push(p);
      }
    }
    return out;
  },

  /** Build a lookup of stop words from cfg + a sensible English default list. */
  _buildStopWords: function (extra, caseInsensitive) {
    var base = this._defaultStopWords();
    var map = {};
    var i;
    for (i = 0; i < base.length; i++) {
      map[base[i]] = true;
    }
    var list = [];
    if (extra) {
      if (Object.prototype.toString.call(extra) === "[object Array]") {
        list = extra;
      } else {
        list = ("" + extra).split(",");
      }
    }
    for (i = 0; i < list.length; i++) {
      var w = this._str(list[i]);
      if (w) {
        map[caseInsensitive ? w.toLowerCase() : w] = true;
      }
    }
    return map;
  },

  _defaultStopWords: function () {
    return [
      "the",
      "a",
      "an",
      "and",
      "or",
      "but",
      "if",
      "then",
      "else",
      "when",
      "at",
      "by",
      "for",
      "with",
      "about",
      "against",
      "between",
      "into",
      "through",
      "during",
      "before",
      "after",
      "above",
      "below",
      "to",
      "from",
      "up",
      "down",
      "in",
      "out",
      "on",
      "off",
      "over",
      "under",
      "again",
      "further",
      "once",
      "here",
      "there",
      "all",
      "any",
      "both",
      "each",
      "few",
      "more",
      "most",
      "other",
      "some",
      "such",
      "no",
      "nor",
      "not",
      "only",
      "own",
      "same",
      "so",
      "than",
      "too",
      "very",
      "can",
      "will",
      "just",
      "should",
      "now",
      "is",
      "are",
      "was",
      "were",
      "be",
      "been",
      "being",
      "have",
      "has",
      "had",
      "having",
      "do",
      "does",
      "did",
      "doing",
      "this",
      "that",
      "these",
      "those",
      "i",
      "you",
      "he",
      "she",
      "it",
      "we",
      "they",
      "me",
      "him",
      "her",
      "us",
      "them",
      "my",
      "your",
      "his",
      "its",
      "our",
      "their",
      "what",
      "which",
      "who",
      "whom",
      "as",
      "of",
      "because",
      "while",
      "would",
      "could",
      "also",
      "please",
      "thanks",
      "thank",
      "hi",
      "hello",
      "regards",
      "dear",
    ];
  },

  _parseColors: function (colors) {
    if (!colors) {
      return null;
    }
    if (typeof colors === "string") {
      var s = colors.replace(/^\s+|\s+$/g, "");
      if (!s) {
        return null;
      }
      try {
        colors = JSON.parse(s);
      } catch (e) {
        colors = s.split(",");
        for (var i = 0; i < colors.length; i++) {
          colors[i] = colors[i].replace(/^\s+|\s+$/g, "");
        }
      }
    }
    if (Object.prototype.toString.call(colors) === "[object Array]") {
      return { type: "array", value: colors };
    }
    if (typeof colors === "object") {
      return { type: "map", value: colors };
    }
    return null;
  },

  _colorFor: function (parsed, label, index) {
    if (!parsed) {
      return null;
    }
    if (parsed.type === "array") {
      if (!parsed.value.length) {
        return null;
      }
      return parsed.value[index % parsed.value.length];
    }
    if (parsed.type === "map") {
      return parsed.value[label] || null;
    }
    return null;
  },

  _readField: function (obj, field) {
    if (!field) {
      return "";
    }
    var v = obj[field];
    if (v && typeof v === "object") {
      if (typeof v.getDisplayValue === "function") {
        return v.getDisplayValue();
      }
      if (v.displayValue !== undefined) {
        return v.displayValue;
      }
      if (v.value !== undefined) {
        return v.value;
      }
    }
    return v === undefined || v === null ? "" : v;
  },

  _str: function (v) {
    return v === undefined || v === null
      ? ""
      : ("" + v).replace(/^\s+|\s+$/g, "");
  },

  _blank: function (v) {
    var s = v === undefined || v === null ? "" : "" + v;
    return s === "" ? "(empty)" : s;
  },

  type: "D3WordData",
};
