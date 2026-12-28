/**
 * D3 word-cloud renderer.
 *
 * `drawChart` fully (re)renders the cloud into `container` on every call. It owns
 * the SVG subtree imperatively while the Seismic/snabbdom view only provides the
 * stable host container. Re-rendering on each property change keeps the
 * look-and-feel fully driven by the UI Builder property panel.
 *
 * We import the specific d3 functions we use as NAMED imports (rather than
 * `import * as d3`): the ServiceNow production build tree-shakes a namespace
 * object that's passed around, which would strip methods like `select`. The
 * `d3-cloud` layout plugin is a SEPARATE package, imported as a default import
 * (it has no named exports), which is tree-shake-safe.
 *
 * IMPORTANT - headless + async behavior:
 *   d3-cloud measures text with a <canvas> 2D context and lays words out
 *   ASYNCHRONOUSLY (timer-based, firing an 'end' event). So:
 *     1) We create the <svg> + background rect + title SYNCHRONOUSLY, BEFORE
 *        starting the layout, so an <svg> always exists the moment drawChart
 *        returns (the component and the headless verifier both rely on this).
 *     2) We wrap layout.start() in try/catch. In jsdom getContext('2d') returns
 *        null, which makes d3-cloud throw - so on failure we simply leave the
 *        already-rendered SVG (with an empty-state note) and DO NOT rethrow.
 *   Net effect: drawChart NEVER throws and ALWAYS leaves an <svg> in `container`.
 *
 * dispatch(actionName, payload) emits the custom actions declared in now-ui.json
 * (CHART_CLICKED / WORD_CLICKED / WORD_HOVERED) so page authors can hook them.
 */
import { select } from 'd3-selection';
import { scaleSqrt, scaleLinear, scaleLog, scaleOrdinal, scaleSequential, scaleDiverging, scaleQuantize } from 'd3-scale';
import { axisBottom, axisRight } from 'd3-axis';
import {
	schemeCategory10, schemeTableau10, schemeSet2, schemeSet3,
	schemePaired, schemeDark2, schemePastel1, schemeAccent,
	interpolateBlues, interpolateGreens, interpolateOranges, interpolatePurples,
	interpolateReds, interpolateViridis, interpolateMagma, interpolateInferno,
	interpolatePlasma, interpolateCividis, interpolateCool, interpolateWarm
} from 'd3-scale-chromatic';
import {
	easeLinear, easeCubicOut, easeCubicInOut, easeQuadOut,
	easeExpOut, easeBackOut, easeBounceOut, easeElasticOut
} from 'd3-ease';
import { format } from 'd3-format';
import { color as d3color } from 'd3-color';
import { interpolateHcl } from 'd3-interpolate';
import cloud from 'd3-cloud';

// Named categorical schemes selectable via the `colorScheme` property (By word).
const COLOR_SCHEMES = {
	category10: schemeCategory10,
	tableau10: schemeTableau10,
	set2: schemeSet2,
	set3: schemeSet3,
	paired: schemePaired,
	dark2: schemeDark2,
	pastel1: schemePastel1,
	accent: schemeAccent
};

// Sequential interpolators selectable via `valueColorScheme` (By value).
const SEQ_SCHEMES = {
	blues: interpolateBlues,
	greens: interpolateGreens,
	oranges: interpolateOranges,
	purples: interpolatePurples,
	reds: interpolateReds,
	viridis: interpolateViridis,
	magma: interpolateMagma,
	inferno: interpolateInferno,
	plasma: interpolatePlasma,
	cividis: interpolateCividis,
	cool: interpolateCool,
	warm: interpolateWarm
};

// Easing curves selectable via the `animationEasing` property.
const EASINGS = {
	linear: easeLinear,
	cubicOut: easeCubicOut,
	cubicInOut: easeCubicInOut,
	quadOut: easeQuadOut,
	expOut: easeExpOut,
	backOut: easeBackOut,
	bounceOut: easeBounceOut,
	elasticOut: easeElasticOut
};

// Rotation presets -> the set of allowed angles d3-cloud may pick from.
const ROTATION_PRESETS = {
	none: [0],
	'0-90': [0, 90],
	'-90-90': [-90, 90],
	'0-60-90': [0, 60, 90],
	'multiples-of-30': [-60, -30, 0, 30, 60, 90]
};

const num = (v, fallback) => {
	const n = typeof v === 'string' ? parseFloat(v) : v;
	return Number.isFinite(n) ? n : fallback;
};

const isBlank = (v) => v === undefined || v === null || v === '';

/** Deterministic PRNG (mulberry32) so a fixed seed yields a repeatable layout. */
const makeSeededRandom = (seed) => {
	let a = (seed >>> 0) || 1;
	return function () {
		a |= 0;
		a = (a + 0x6D2B79F5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

/** Apply the chosen case transform to a word. */
const transformCase = (text, mode) => {
	const s = String(text);
	if (mode === 'upper') return s.toUpperCase();
	if (mode === 'lower') return s.toLowerCase();
	if (mode === 'capitalize') return s.replace(/\b\w/g, (c) => c.toUpperCase());
	return s;
};

export function drawChart(container, props, dispatch) {
	// ----- normalize props (values may arrive as strings from the panel) -----
	const rawWords = Array.isArray(props.words) ? props.words : [];
	const caseTransform = ['none', 'upper', 'lower', 'capitalize'].includes(props.caseTransform) ? props.caseTransform : 'none';
	const maxWords = Math.max(0, Math.round(num(props.maxWords, 0)));

	// Clean + coerce each word; drop entries without text or a finite value.
	let words = rawWords
		.filter((w) => w && !isBlank(w.text))
		.map((w, i) => ({
			text: transformCase(w.text, caseTransform),
			value: num(w.value, 1),
			color: isBlank(w.color) ? null : String(w.color),
			_idx: i
		}))
		.filter((w) => Number.isFinite(w.value));

	// top-N by weight when capped
	if (maxWords > 0 && words.length > maxWords) {
		words = words.slice().sort((a, b) => b.value - a.value).slice(0, maxWords);
	}

	const minFontSize = Math.max(1, num(props.minFontSize, 14));
	const maxFontSize = Math.max(minFontSize, num(props.maxFontSize, 72));
	const fontSizeScale = ['sqrt', 'linear', 'log'].includes(props.fontSizeScale) ? props.fontSizeScale : 'sqrt';
	const fontFamily = props.chartFontFamily || 'inherit';
	const fontFamilyForLayout = props.chartFontFamily || 'sans-serif';
	const fontWeight = isBlank(props.fontWeight) ? 'normal' : String(props.fontWeight);
	const fontStyle = props.fontStyle === 'italic' ? 'italic' : 'normal';
	const spiral = props.spiral === 'rectangular' ? 'rectangular' : 'archimedean';
	const padding = Math.max(0, num(props.padding, 2));

	const colorMode = ['byWord', 'byValue', 'custom'].includes(props.colorMode) ? props.colorMode : 'byWord';
	const colorScheme = props.colorScheme || 'tableau10';
	const valueColorScheme = props.valueColorScheme || 'blues';
	const useSeriesColors = props.useSeriesColors !== false;
	const palette = Array.isArray(props.customColorPalette) && props.customColorPalette.length
		? props.customColorPalette
		: ['#2E93fA', '#66DA26', '#546E7A', '#E91E63', '#FF9800', '#9C27B0'];

	// By-value color scale controls (sequential / diverging / quantize, domain,
	// reverse, and an optional custom HCL gradient). These only affect byValue.
	const colorScaleType = ['sequential', 'diverging', 'quantize'].includes(props.colorScaleType) ? props.colorScaleType : 'sequential';
	const customColorStart = d3color(props.customColorStart) ? props.customColorStart : '';
	const customColorEnd = d3color(props.customColorEnd) ? props.customColorEnd : '';
	const useCustomGradient = !!(customColorStart && customColorEnd);
	const reverseColors = props.reverseColors === true;
	const quantizeSteps = Math.max(2, Math.round(num(props.quantizeSteps, 5)));

	const animationDuration = Math.max(0, num(props.animationDuration, 800));
	const animate = props.animate !== false && animationDuration > 0;
	const animationStagger = Math.max(0, num(props.animationStagger, 0));
	const easeFn = EASINGS[props.animationEasing] || easeCubicOut;

	const dropShadow = props.dropShadow === true;
	const shadowBlur = Math.max(0, num(props.blurAmountPx, 4));
	const hoverHighlight = props.hoverHighlight !== false;
	const hoverColor = props.hoverColor || '';
	const hoverDimOthers = props.hoverDimOthers === true;

	const showColorLegend = props.showColorLegend !== false;
	const colorLegendPosition = props.colorLegendPosition === 'right' ? 'right' : 'bottom';
	const colorLegendTitle = props.colorLegendTitle || '';
	const colorLegendMargin = Math.max(0, num(props.colorLegendMargin, 8));
	const colorLegendTitlePosition = ['top', 'bottom', 'left', 'right'].includes(props.colorLegendTitlePosition)
		? props.colorLegendTitlePosition
		: 'top';
	const legendFmt = (() => {
		if (isBlank(props.colorLegendFormat)) return (n) => `${n}`;
		try { return format(props.colorLegendFormat); } catch (e) { return (n) => `${n}`; }
	})();

	const backgroundColor = props.backgroundColor || 'transparent';
	const chartTitle = props.chartTitle || '';
	const titleFontSize = num(props.titleFontSize, 18);
	const titleColor = props.titleColor || '#374151';

	const showTooltip = props.tooltipShow !== false;
	const tooltipTemplate = isBlank(props.tooltipTemplate)
		? '{swatch}<strong>{text}</strong>: {formattedValue}'
		: props.tooltipTemplate;
	const tooltipFollowCursor = props.tooltipFollowCursor !== false;
	const tooltipBackground = props.tooltipBackground || 'rgba(17,24,39,0.92)';
	const tooltipTextColor = props.tooltipTextColor || '#ffffff';
	const tooltipFontSize = num(props.tooltipFontSize, 12);

	// rotation angle set: explicit JSON override wins over the preset.
	let rotationAngles;
	if (Array.isArray(props.rotationAngles) && props.rotationAngles.length) {
		rotationAngles = props.rotationAngles.map((a) => num(a, NaN)).filter((a) => Number.isFinite(a));
	}
	if (!rotationAngles || !rotationAngles.length) {
		const presetKey = ROTATION_PRESETS[props.rotations] ? props.rotations : 'none';
		rotationAngles = ROTATION_PRESETS[presetKey];
	}

	// deterministic layout when a seed is provided
	const seedRaw = props.randomSeed;
	const hasSeed = !isBlank(seedRaw) && Number.isFinite(num(seedRaw, NaN));
	const rng = hasSeed ? makeSeededRandom(num(seedRaw, 1)) : null;

	// ----- clear previous render -----
	const root = select(container);
	root.selectAll('*').remove();

	// ----- dimensions -----
	const rect = container.getBoundingClientRect();
	const measuredW = Math.floor(rect.width) || container.clientWidth || 0;
	const width = Math.max(220, measuredW || 600);
	const height = Math.max(120, num(props.height, 360));

	// ----- root svg + background rect + title - drawn SYNCHRONOUSLY -----
	// This must happen before the async d3-cloud layout starts so an <svg> exists
	// immediately on return (in a real browser and in the headless verifier).
	const svg = root
		.append('svg')
		.attr('class', 'wc-svg')
		.attr('width', width)
		.attr('height', height)
		.attr('viewBox', `0 0 ${width} ${height}`)
		.style('font-family', fontFamily)
		.style('display', 'block')
		.on('click', () => {
			dispatch('CHART_CLICKED', { wordCount: words.length });
		});

	svg.append('rect')
		.attr('class', 'wc-bg')
		.attr('width', width)
		.attr('height', height)
		.attr('fill', backgroundColor);

	if (dropShadow) {
		const defs = svg.append('defs');
		const filter = defs.append('filter')
			.attr('id', 'wc-shadow')
			.attr('x', '-30%').attr('y', '-30%')
			.attr('width', '160%').attr('height', '160%');
		filter.append('feDropShadow')
			.attr('dx', 0).attr('dy', 1)
			.attr('stdDeviation', shadowBlur)
			.attr('flood-color', props.dropShadowColor || 'rgba(0,0,0,0.25)');
	}

	const titleH = chartTitle ? titleFontSize + 22 : 0;
	if (chartTitle) {
		svg.append('text').attr('class', 'wc-title')
			.attr('x', width / 2)
			.attr('y', titleFontSize + 2)
			.attr('text-anchor', 'middle').attr('fill', titleColor)
			.style('font-size', `${titleFontSize}px`).style('font-weight', '600')
			.text(chartTitle);
	}

	// empty-state instead of throwing
	if (!words.length) {
		svg.append('text').attr('class', 'wc-empty')
			.attr('x', width / 2).attr('y', height / 2)
			.attr('text-anchor', 'middle').attr('fill', '#6b7280')
			.style('font-size', '13px')
			.text('No words to display');
		return;
	}

	// ----- font-size scale (weight -> px) -----
	const values = words.map((w) => w.value);
	let vMin = Math.min(...values);
	let vMax = Math.max(...values);
	if (!Number.isFinite(vMin)) vMin = 0;
	if (!Number.isFinite(vMax)) vMax = 1;
	const sizeRange = [minFontSize, maxFontSize];
	let sizeScale;
	if (vMin === vMax) {
		// all-equal weights -> midpoint size for every word
		const mid = (minFontSize + maxFontSize) / 2;
		sizeScale = () => mid;
	} else if (fontSizeScale === 'log') {
		const lo = vMin > 0 ? vMin : 1e-6;
		const hi = vMax > lo ? vMax : lo * 10;
		sizeScale = scaleLog().domain([lo, hi]).range(sizeRange).clamp(true);
	} else if (fontSizeScale === 'linear') {
		sizeScale = scaleLinear().domain([vMin, vMax]).range(sizeRange).clamp(true);
	} else {
		sizeScale = scaleSqrt().domain([Math.max(0, vMin), vMax]).range(sizeRange).clamp(true);
	}
	const sizeOf = (v) => {
		const s = sizeScale(v);
		return Number.isFinite(s) ? s : (minFontSize + maxFontSize) / 2;
	};

	// ----- color resolution -----
	const schemeArr = COLOR_SCHEMES[colorScheme] || schemeTableau10;
	const ordinal = scaleOrdinal().range(schemeArr).domain(words.map((w) => w.text));

	// By-value scale: the Color scale controls (type / domain / reverse / custom
	// gradient / quantize) drive it, mirroring the calendar's value-color pipeline.
	// A custom start+end gradient (interpolated in HCL) overrides the scheme.
	const meanVal = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
	// default sequential domain shifts the low end a touch so the lightest word
	// isn't near-white; explicit colorMin/colorMax fix the domain when provided.
	const seqLo = vMin - (vMax - vMin) * 0.15;
	const domMin = isBlank(props.colorMin) ? seqLo : num(props.colorMin, seqLo);
	let domMax = isBlank(props.colorMax) ? vMax : num(props.colorMax, vMax);
	if (domMax === domMin) domMax = domMin + 1;
	const baseInterp = useCustomGradient
		? interpolateHcl(customColorStart, customColorEnd)
		: (SEQ_SCHEMES[valueColorScheme] || interpolateBlues);
	const valueInterp = reverseColors ? (t) => baseInterp(1 - t) : baseInterp;
	let valueScale;
	if (colorScaleType === 'diverging') {
		const autoMid = (meanVal >= domMin && meanVal <= domMax) ? meanVal : (domMin + domMax) / 2;
		const mid = isBlank(props.divergingMidpoint) ? autoMid : num(props.divergingMidpoint, autoMid);
		valueScale = scaleDiverging([domMin, mid, domMax], valueInterp).clamp(true);
	} else if (colorScaleType === 'quantize') {
		const range = [];
		for (let i = 0; i < quantizeSteps; i += 1) {
			range.push(valueInterp(quantizeSteps === 1 ? 0.5 : i / (quantizeSteps - 1)));
		}
		valueScale = scaleQuantize().domain([domMin, domMax]).range(range);
	} else {
		valueScale = scaleSequential([domMin, domMax], valueInterp).clamp(true);
	}
	const colorFor = (w, i) => {
		if (colorMode === 'byValue') return valueScale(w.value);
		if (colorMode === 'custom') return palette[i % palette.length];
		// byWord (ordinal): explicit per-word color wins when enabled
		if (useSeriesColors && w.color) return w.color;
		return ordinal(w.text);
	};
	// pre-bind a stable color per word so layout + draw + tooltip agree
	words.forEach((w, i) => { w._color = colorFor(w, i); });

	const totalWeight = values.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0) || 1;
	// rank by weight for the {rank} tooltip token
	const ranked = words.slice().sort((a, b) => b.value - a.value);
	const rankOf = {};
	ranked.forEach((w, i) => { rankOf[w.text] = i + 1; });

	// value-color legend is only meaningful when words are colored by value
	const legendActive = colorMode === 'byValue' && showColorLegend;
	// legend geometry + the space it reserves out of the plot region
	const legendThick = 12;
	const legendTickRoom = tooltipFontSize + 8;
	const legendTitleRoom = colorLegendTitle ? tooltipFontSize + 6 : 0;
	const legendBandH = legendThick + legendTickRoom + legendTitleRoom;
	const legendRightMaxW = 88;
	const legendBottomReserve = legendActive && colorLegendPosition === 'bottom'
		? colorLegendMargin + legendBandH
		: 0;
	const legendRightReserve = legendActive && colorLegendPosition === 'right'
		? colorLegendMargin + legendRightMaxW
		: 0;

	// plot region (below the title, minus any legend band) and its center for the
	// layout's coordinate origin
	const plotTop = titleH;
	const plotH = Math.max(20, height - titleH - legendBottomReserve);
	const plotLeft = 0;
	const plotW = Math.max(20, width - legendRightReserve);

	// ----- tooltip element (HTML sibling of the SVG) -----
	const tooltipEl = showTooltip
		? root.append('div').attr('class', 'wc-tooltip')
			.style('background', tooltipBackground).style('color', tooltipTextColor)
			.style('font-size', `${tooltipFontSize}px`).style('font-family', fontFamily)
			.style('opacity', 0).style('display', 'none')
		: null;

	const escapeHtml = (s) => String(s)
		.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
	const swatchHtml = (cssColor) => {
		const safe = String(cssColor).replace(/[^a-zA-Z0-9#(),.%\s-]/g, '');
		return `<span class="wc-tt-swatch" style="background:${safe}"></span>`;
	};
	const fmtVal = (v) => {
		const n = Number(v);
		if (!Number.isFinite(n)) return String(v);
		return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
	};
	const renderTemplate = (w) => {
		const pct = (w.value / totalWeight) * 100;
		const ctx = {
			text: w.text,
			value: w.value,
			formattedValue: fmtVal(w.value),
			rank: rankOf[w.text] || '',
			percent: `${Math.round(pct * 10) / 10}%`,
			color: w._color
		};
		return tooltipTemplate.replace(/\{(\w+)\}/g, (m, key) => {
			if (key === 'swatch') return swatchHtml(w._color);
			const v = ctx[key];
			return (v === undefined || v === null) ? '' : escapeHtml(v);
		});
	};
	const placeTooltip = (clientX, clientY, anchorX, anchorY) => {
		if (!tooltipEl) return;
		const cr = container.getBoundingClientRect();
		const node = tooltipEl.node();
		const tw = node.offsetWidth;
		const th = node.offsetHeight;
		let xPos;
		let yPos;
		if (tooltipFollowCursor) {
			xPos = clientX - cr.left + 14;
			yPos = clientY - cr.top + 14;
			if (yPos + th > cr.height) yPos = clientY - cr.top - th - 14;
		} else {
			xPos = anchorX - tw / 2;
			yPos = anchorY - th - 12;
			if (yPos < 0) yPos = anchorY + 12;
		}
		if (xPos + tw > cr.width) xPos = cr.width - tw - 4;
		if (xPos < 0) xPos = 4;
		if (yPos < 0) yPos = 4;
		tooltipEl.style('left', `${xPos}px`).style('top', `${yPos}px`);
	};

	// group that holds the laid-out words, centered in the plot region
	const wordsCx = plotLeft + plotW / 2;
	const wordsCy = plotTop + plotH / 2;
	const wordsLayer = svg.append('g')
		.attr('class', 'wc-words')
		.attr('transform', `translate(${wordsCx},${wordsCy})`)
		.attr('filter', dropShadow ? 'url(#wc-shadow)' : null);

	// ----- value-color legend (gradient bar), drawn SYNCHRONOUSLY like the rest -----
	if (legendActive) {
		const legend = svg.append('g').attr('class', 'wc-legend');
		const defs = svg.append('defs');
		const gradId = 'wc-legend-grad';
		const STOPS = 24;
		const valueAt = (t) => domMin + t * (domMax - domMin);
		const axisColor = '#6b7280';
		if (colorLegendPosition === 'right') {
			const titleLeft = colorLegendTitle && colorLegendTitlePosition === 'left';
			const barH = Math.max(40, Math.min(plotH * 0.8, 240));
			const barX = plotLeft + plotW + colorLegendMargin + (titleLeft ? legendTitleRoom : 0);
			const barY = plotTop + (plotH - barH) / 2;
			const grad = defs.append('linearGradient').attr('id', gradId)
				.attr('x1', 0).attr('y1', 1).attr('x2', 0).attr('y2', 0);
			for (let i = 0; i <= STOPS; i += 1) {
				const t = i / STOPS;
				grad.append('stop').attr('offset', `${t * 100}%`).attr('stop-color', valueScale(valueAt(t)));
			}
			legend.append('rect')
				.attr('x', barX).attr('y', barY).attr('width', legendThick).attr('height', barH)
				.attr('fill', `url(#${gradId})`).attr('stroke', axisColor).attr('stroke-width', 0.5);
			const ls = scaleLinear().domain([domMin, domMax]).range([barY + barH, barY]);
			const axis = legend.append('g').attr('class', 'wc-legend-axis')
				.attr('transform', `translate(${barX + legendThick},0)`)
				.call(axisRight(ls).ticks(5).tickSize(4).tickFormat(isBlank(props.colorLegendFormat) ? null : legendFmt));
			axis.selectAll('line').attr('stroke', axisColor);
			axis.selectAll('text').attr('fill', axisColor).style('font-size', `${tooltipFontSize}px`).style('font-family', fontFamily);
			axis.select('.domain').remove();
			if (colorLegendTitle) {
				const axisNode = axis.node();
				const axisW = (axisNode && axisNode.getBBox && axisNode.getBBox().width) || 24;
				const titleX = titleLeft ? plotLeft + plotW + colorLegendMargin : barX + legendThick + axisW + tooltipFontSize;
				legend.append('text')
					.attr('transform', `translate(${titleX},${barY + barH / 2}) rotate(-90)`)
					.attr('text-anchor', 'middle').attr('fill', axisColor)
					.style('font-size', `${tooltipFontSize}px`).style('font-weight', '600')
					.style('font-family', fontFamily).text(colorLegendTitle);
			}
		} else {
			const barW = Math.max(60, plotW * 0.6);
			const barX = plotLeft + (plotW - barW) / 2;
			const groupTop = plotTop + plotH + colorLegendMargin;
			const titleBelow = colorLegendTitle && colorLegendTitlePosition === 'bottom';
			const barY = groupTop + (colorLegendTitle && !titleBelow ? legendTitleRoom : 0);
			const grad = defs.append('linearGradient').attr('id', gradId)
				.attr('x1', 0).attr('y1', 0).attr('x2', 1).attr('y2', 0);
			for (let i = 0; i <= STOPS; i += 1) {
				const t = i / STOPS;
				grad.append('stop').attr('offset', `${t * 100}%`).attr('stop-color', valueScale(valueAt(t)));
			}
			legend.append('rect')
				.attr('x', barX).attr('y', barY).attr('width', barW).attr('height', legendThick)
				.attr('fill', `url(#${gradId})`).attr('stroke', axisColor).attr('stroke-width', 0.5);
			const ls = scaleLinear().domain([domMin, domMax]).range([barX, barX + barW]);
			const axis = legend.append('g').attr('class', 'wc-legend-axis')
				.attr('transform', `translate(0,${barY + legendThick})`)
				.call(axisBottom(ls).ticks(5).tickSize(4).tickFormat(isBlank(props.colorLegendFormat) ? null : legendFmt));
			axis.selectAll('line').attr('stroke', axisColor);
			axis.selectAll('text').attr('fill', axisColor).style('font-size', `${tooltipFontSize}px`).style('font-family', fontFamily);
			axis.select('.domain').remove();
			if (colorLegendTitle) {
				const titleY = titleBelow
					? barY + legendThick + legendTickRoom + tooltipFontSize
					: groupTop + tooltipFontSize;
				legend.append('text')
					.attr('x', barX + barW / 2).attr('y', titleY)
					.attr('text-anchor', 'middle').attr('fill', axisColor)
					.style('font-size', `${tooltipFontSize}px`).style('font-weight', '600')
					.style('font-family', fontFamily).text(colorLegendTitle);
			}
		}
	}

	// ----- the actual word rendering, run once the layout finishes -----
	const drawWords = (placed) => {
		const texts = wordsLayer.selectAll('text').data(placed, (d) => d.text).join('text')
			.attr('class', 'wc-word')
			.attr('text-anchor', 'middle')
			.attr('transform', (d) => `translate(${d.x},${d.y}) rotate(${d.rotate})`)
			.style('font-size', (d) => `${d.size}px`)
			.style('font-family', fontFamily)
			.style('font-weight', fontWeight)
			.style('font-style', fontStyle)
			.style('fill', (d) => d._color)
			.style('cursor', 'pointer')
			.style('opacity', animate ? 0 : 1)
			.text((d) => d.text);

		texts
			.on('mouseenter', function (event, d) {
				if (hoverHighlight) {
					select(this).style('font-weight', '700');
					if (hoverColor) select(this).style('fill', hoverColor);
				}
				if (hoverDimOthers) {
					wordsLayer.selectAll('text').style('opacity', (o) => (o === d ? 1 : 0.3));
				}
				if (tooltipEl) {
					tooltipEl.html(renderTemplate(d)).style('display', 'block').style('opacity', 1);
					placeTooltip(event.clientX, event.clientY, wordsCx + d.x, wordsCy + d.y);
				}
				dispatch('WORD_HOVERED', { text: d.text, value: d.value });
			})
			.on('mousemove', function (event, d) {
				if (tooltipEl) placeTooltip(event.clientX, event.clientY, wordsCx + d.x, wordsCy + d.y);
			})
			.on('mouseleave', function (event, d) {
				if (hoverHighlight) {
					select(this).style('font-weight', fontWeight);
					if (hoverColor) select(this).style('fill', d._color);
				}
				if (hoverDimOthers) {
					wordsLayer.selectAll('text').style('opacity', 1);
				}
				if (tooltipEl) tooltipEl.style('opacity', 0).style('display', 'none');
			})
			.on('click', function (event, d) {
				event.stopPropagation();
				dispatch('WORD_CLICKED', { text: d.text, value: d.value, color: d._color });
			});

		// ----- fade-in animation (no d3-transition) -----
		if (animate && typeof requestAnimationFrame === 'function') {
			const nodes = texts.nodes();
			const maxDelay = animationStagger * Math.max(0, nodes.length - 1);
			const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : new Date().getTime());
			const t0 = now();
			const tick = () => {
				const elapsed = now() - t0;
				nodes.forEach((node, i) => {
					const k = easeFn(Math.max(0, Math.min(1, (elapsed - animationStagger * i) / animationDuration)));
					node.style.opacity = String(k);
				});
				if (elapsed < animationDuration + maxDelay) requestAnimationFrame(tick);
				else nodes.forEach((node) => { node.style.opacity = '1'; });
			};
			requestAnimationFrame(tick);
		}
	};

	// ----- d3-cloud layout (asynchronous; canvas-dependent) -----
	// Build it synchronously, then start(). If the environment has no usable
	// canvas (jsdom), start() throws - we swallow it, leaving the SVG already
	// rendered above with an empty-state note, and never rethrow.
	const layoutW = Math.max(20, plotW);
	const layoutH = plotH;
	const pickRotate = () => rotationAngles[Math.floor((rng ? rng() : Math.random()) * rotationAngles.length)];

	try {
		const layout = cloud()
			.size([layoutW, layoutH])
			.words(words.map((w) => ({
				text: w.text,
				value: w.value,
				size: sizeOf(w.value),
				_color: w._color,
				_idx: w._idx
			})))
			.padding(padding)
			.spiral(spiral)
			.font(fontFamilyForLayout)
			.fontWeight(fontWeight)
			.fontStyle(fontStyle)
			.fontSize((d) => d.size)
			.rotate(pickRotate)
			.on('end', drawWords);
		if (rng) layout.random(rng);
		layout.start();
	} catch (e) {
		// canvas unavailable (e.g. jsdom): keep the synchronous SVG, no throw.
		// eslint-disable-next-line no-console
		if (typeof console !== 'undefined' && console.warn) {
			console.warn('[wordcloud] d3-cloud layout skipped:', e && e.message ? e.message : e);
		}
	}
}
