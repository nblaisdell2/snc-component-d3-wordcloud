import { createCustomElement, actionTypes } from "@servicenow/ui-core";
import snabbdom from "@servicenow/ui-renderer-snabbdom";
import styles from "./styles.scss";
import { drawChart } from "./chart";
import { SAMPLE_WORDS } from "./sampleData";
import { defaultsFrom, resolveDisplayConfig } from "./displayConfig";

const {
  COMPONENT_RENDERED,
  COMPONENT_DOM_READY,
  COMPONENT_PROPERTY_CHANGED,
  COMPONENT_DISCONNECTED,
} = actionTypes;

/**
 * Declared properties and their defaults. Hoisted out of createCustomElement so the
 * SAME object can seed the component AND provide the fallback values a Metrics Portal
 * `displayConfig` falls back to — the two can never drift apart.
 */
const PROPERTIES = {
  // Keep in sync with now-ui.json. JSON-typed defaults (words, palette,
  // rotationAngles) live HERE, not in the manifest.
  words: { default: SAMPLE_WORDS },
  chartTitle: { default: "Top Terms" },
  titleFontSize: { default: 18 },
  titleColor: { default: "#374151" },
  componentWidth: { default: "50%" },
  componentPadding: { default: "12px" },
  backgroundColor: { default: "transparent" },
  borderColor: { default: "" },
  borderWidth: { default: 0 },
  borderRadius: { default: 0 },
  height: { default: 360 },
  chartFontFamily: { default: "" },
  dropShadow: { default: false },
  dropShadowColor: { default: "rgba(0,0,0,0.25)" },
  blurAmountPx: { default: 4 },
  hoverHighlight: { default: true },
  hoverColor: { default: "" },
  hoverDimOthers: { default: false },
  animate: { default: true },
  animationDuration: { default: 800 },
  animationEasing: { default: "cubicOut" },
  animationStagger: { default: 15 },
  minFontSize: { default: 14 },
  maxFontSize: { default: 72 },
  fontSizeScale: { default: "sqrt" },
  fontWeight: { default: "normal" },
  fontStyle: { default: "normal" },
  spiral: { default: "archimedean" },
  rotations: { default: "none" },
  rotationAngles: { default: null },
  padding: { default: 2 },
  maxWords: { default: 80 },
  caseTransform: { default: "none" },
  randomSeed: { default: null },
  useSeriesColors: { default: true },
  colorMode: { default: "byWord" },
  colorScheme: { default: "tableau10" },
  valueColorScheme: { default: "blues" },
  customColorPalette: {
    default: ["#2E93fA", "#66DA26", "#546E7A", "#E91E63", "#FF9800", "#9C27B0"],
  },
  colorScaleType: { default: "sequential" },
  customColorStart: { default: "" },
  customColorEnd: { default: "" },
  reverseColors: { default: false },
  colorMin: { default: null },
  colorMax: { default: null },
  divergingMidpoint: { default: null },
  quantizeSteps: { default: 5 },
  showColorLegend: { default: true },
  colorLegendPosition: { default: "bottom" },
  colorLegendTitlePosition: { default: "top" },
  colorLegendMargin: { default: 8 },
  colorLegendTitle: { default: "" },
  colorLegendFormat: { default: "" },
  tooltipShow: { default: true },
  tooltipTemplate: {
    default: "{swatch}<strong>{text}</strong>: {formattedValue}",
  },
  tooltipFollowCursor: { default: true },
  tooltipBackground: { default: "rgba(17,24,39,0.92)" },
  tooltipTextColor: { default: "#ffffff" },
  tooltipFontSize: { default: 12 },
  // Metrics Portal: the entire configuration as one JSON object. Non-empty => it
  // wins outright and every property above is ignored (see ./displayConfig).
  displayConfig: { default: {} },
};

/** Fallback values used when a `displayConfig` omits a key. */
const DEFAULTS = defaultsFrom(PROPERTIES);

/** Chart data — always bound separately, never taken from `displayConfig`. */
const DATA_PROPS = ["words"];

/**
 * The view only renders a single stable container. D3 owns everything inside it
 * and is driven imperatively from the lifecycle action handlers below - mixing
 * snabbdom's virtual DOM with D3's direct DOM mutation on the same nodes is what
 * you want to avoid, so we keep them on separate elements.
 */
const view = () => <div className="wc-root" />;

/** Resolve the D3 mount node inside the (open) shadow root. */
const getContainer = (host) =>
  host && host.shadowRoot
    ? host.shadowRoot.querySelector(".wc-root") ||
      host.shadowRoot.querySelector("div")
    : null;

/** Coerce a UI Builder value into a CSS length ("50%", "12px"; bare numbers -> px). */
const cssLen = (v, fallback) => {
  if (v === undefined || v === null || v === "") return fallback;
  return /^\d+(\.\d+)?$/.test(String(v)) ? `${v}px` : String(v);
};

/** Render with the sample-data fallback applied when `words` is empty. */
const render = ({ host, properties: boundProperties, dispatch }) => {
  // Metrics Portal: a non-empty `displayConfig` object replaces the individual
  // properties wholesale (unset keys fall back to DEFAULTS, data is preserved).
  // Empty ({}) or absent => `boundProperties` is passed straight through.
  const properties = resolveDisplayConfig(
    boundProperties,
    DEFAULTS,
    DATA_PROPS,
  );
  const container = getContainer(host);
  if (!container) return;
  // Configurable outer footprint so the widget need not span the full page width.
  host.style.display = "block";
  host.style.boxSizing = "border-box";
  host.style.width = cssLen(properties.componentWidth, "100%");
  host.style.maxWidth = "100%";
  host.style.padding = cssLen(properties.componentPadding, "0");
  // optional widget border (Header & border section)
  const borderW = parseFloat(properties.borderWidth) || 0;
  host.style.border =
    properties.borderColor && borderW > 0
      ? `${borderW}px solid ${properties.borderColor}`
      : "none";
  host.style.borderRadius = cssLen(properties.borderRadius, "0");
  const words =
    Array.isArray(properties.words) && properties.words.length
      ? properties.words
      : SAMPLE_WORDS;
  const effectiveProps = { ...properties, words };
  // stash latest inputs so the ResizeObserver can redraw on container resize
  host._wcLast = { container, props: effectiveProps, dispatch };
  try {
    drawChart(container, effectiveProps, dispatch);
    // Record the width we just drew at so the ResizeObserver can distinguish a real
    // resize from its own initial/no-op callback - that callback would otherwise
    // repaint with animation off and snap the fade-in straight to its end state.
    host._wcWidth =
      container.getBoundingClientRect().width || container.clientWidth || 0;
  } catch (e) {
    // Safety net: surface a render failure instead of failing silently.
    container.textContent = `Chart error: ${e && e.message ? e.message : String(e)}`;
    // eslint-disable-next-line no-console
    if (typeof console !== "undefined")
      console.error("[wordcloud] render failed", e);
  }
};

createCustomElement("x-1295779-wordcloud-chart-uic", {
  renderer: { type: snabbdom },
  view,
  styles,
  properties: PROPERTIES,
  actionHandlers: {
    // Fires after each (re)render - covers initial paint.
    [COMPONENT_RENDERED]: render,
    // The view is static (doesn't read props), so a property change won't always
    // re-render it. Redraw explicitly when any UI Builder property changes.
    [COMPONENT_PROPERTY_CHANGED]: render,
    // First reliable DOM: wire a ResizeObserver so the cloud is responsive to
    // its UI Builder slot without re-animating on every property tweak.
    [COMPONENT_DOM_READY]: (coeffects) => {
      const { host } = coeffects;
      render(coeffects);
      if (typeof ResizeObserver !== "undefined" && !host._wcResizeObserver) {
        const ro = new ResizeObserver(() => {
          const last = host._wcLast;
          if (!last || !last.container) return;
          const w =
            last.container.getBoundingClientRect().width ||
            last.container.clientWidth ||
            0;
          const prevW = host._wcWidth || 0;
          // Only redraw on a genuine width change. observe() fires an initial
          // no-op callback; ignoring it (and height-only changes) keeps the
          // initial fade-in from being snapped to its end state.
          if (Math.abs(w - prevW) < 1) return;
          const wasUnsized = prevW < 1; // first real width after a 0-width initial measure
          host._wcWidth = w;
          drawChart(
            last.container,
            { ...last.props, animate: wasUnsized ? last.props.animate : false },
            last.dispatch,
          );
        });
        const target = getContainer(host);
        if (target) {
          ro.observe(target);
          host._wcResizeObserver = ro;
        }
      }
    },
    [COMPONENT_DISCONNECTED]: ({ host }) => {
      if (host._wcResizeObserver) {
        host._wcResizeObserver.disconnect();
        host._wcResizeObserver = null;
      }
    },
  },
});
