#!/usr/bin/env node
/**
 * Headless verification for the D3 Word Cloud renderer.
 *
 * Bundles chart.js (which imports only d3 submodules + the d3-cloud plugin) with
 * real d3 via esbuild, then runs drawChart(container, props, dispatch) in jsdom
 * across a property matrix, asserting an <svg> is produced with no exceptions.
 *
 * NOTE on canvas: d3-cloud measures text with a <canvas> 2D context, which jsdom
 * does not implement (getContext('2d') returns null), so the layout cannot run
 * headlessly. The renderer is written to create the <svg> + background + title
 * SYNCHRONOUSLY and to swallow the layout failure (never rethrow). This verifier
 * therefore asserts exactly that contract: an <svg> exists right after drawChart
 * returns, and drawChart never throws -- across every scenario.
 *
 * Usage:
 *   node verify_chart.mjs --chart <path-to-chart.js> [--export <fnName>]
 *
 * Deps (d3@7, d3-cloud, jsdom, esbuild) auto-install into a temp dir on first run.
 */
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const get = (flag) => { const i = args.indexOf(flag); return i > -1 ? args[i + 1] : undefined; };
const chartPath = get('--chart');
const exportName = get('--export') || 'drawChart';
if (!chartPath) { console.error('Usage: node verify_chart.mjs --chart <path-to-chart.js>'); process.exit(2); }

const DEPS = join(tmpdir(), 'snc-d3-verify-wordcloud');
// d3-cloud is NOT part of the d3 meta-package, so install it explicitly alongside.
if (!existsSync(join(DEPS, 'node_modules', 'esbuild')) || !existsSync(join(DEPS, 'node_modules', 'd3-cloud'))) {
  console.log('Installing verify deps (d3@7, d3-cloud, jsdom, esbuild) into ' + DEPS + ' ...');
  mkdirSync(DEPS, { recursive: true });
  execSync('npm init -y', { cwd: DEPS, stdio: 'ignore' });
  execSync('npm install d3@7 d3-cloud jsdom esbuild', { cwd: DEPS, stdio: 'inherit' });
}
const req = createRequire(pathToFileURL(join(DEPS, 'package.json')));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');

const outfile = join(DEPS, 'chart.cjs');
esbuild.buildSync({
  entryPoints: [chartPath], bundle: true, format: 'cjs', platform: 'node',
  outfile, nodePaths: [join(DEPS, 'node_modules')], logLevel: 'warning'
});

const dom = new JSDOM('<!DOCTYPE html><body><div id="c"></div></body>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
try { if (!global.navigator) global.navigator = dom.window.navigator; } catch (_) { /* read-only: fine */ }
global.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
global.cancelAnimationFrame = (id) => clearTimeout(id);
global.performance = global.performance || { now: () => Date.now() };
global.ResizeObserver = class { observe() {} disconnect() {} };
const container = document.getElementById('c');
container.getBoundingClientRect = () => ({ width: 640, height: 360, left: 0, top: 0, right: 640, bottom: 360 });
Object.defineProperty(container, 'clientWidth', { value: 640, configurable: true });

const bundle = req(outfile);
const drawChart = bundle[exportName];
if (typeof drawChart !== 'function') { console.error('Export "' + exportName + '" not found in bundle.'); process.exit(2); }

// ---- sample word arrays (flat: [{ text, value, color? }]) ----
const SAMPLE = [
  { text: 'incident', value: 120 }, { text: 'request', value: 88 }, { text: 'change', value: 76 },
  { text: 'problem', value: 64 }, { text: 'outage', value: 58 }, { text: 'priority', value: 52 },
  { text: 'resolution', value: 49 }, { text: 'escalation', value: 44 }, { text: 'knowledge', value: 41 },
  { text: 'catalog', value: 39 }, { text: 'workflow', value: 37 }, { text: 'SLA', value: 33 },
  { text: 'approval', value: 29 }, { text: 'network', value: 28 }, { text: 'hardware', value: 26 },
  { text: 'software', value: 25 }, { text: 'database', value: 24 }, { text: 'server', value: 23 },
  { text: 'access', value: 22 }, { text: 'password', value: 21 }
];
const WITH_COLORS = SAMPLE.slice(0, 6).map((w, i) => ({ text: w.text, value: w.value, color: ['#e11', '#1a1', '#11e', '#aa1', '#a1a', '#1aa'][i] }));
const ALL_EQUAL = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'].map((t) => ({ text: t, value: 10 }));
const BIG = Array.from({ length: 150 }, (_, i) => ({ text: 'w' + i, value: 200 - i }));
const MESSY = [
  { text: 'good', value: 50 }, { text: '', value: 30 }, { text: 'nan', value: 'x' },
  { text: 'fine', value: '40' }, { text: 'ok', value: 10 }, null, { value: 5 }
];

// ---- scenario matrix ----
const base = { words: SAMPLE, chartHeight: 360, chartTitle: 'Test' };
const SCENARIOS = [
  ['defaults', {}],
  ['no title', { chartTitle: '' }],
  ['animate off', { animate: false }],
  ['empty words', { words: [] }],
  ['single word', { words: [{ text: 'solo', value: 42 }] }],
  ['all-equal values', { words: ALL_EQUAL }],
  ['two words', { words: SAMPLE.slice(0, 2) }],
  ['messy/coerce data', { words: MESSY }],
  ['colorMode byWord', { colorMode: 'byWord' }],
  ['colorMode byValue', { colorMode: 'byValue' }],
  ['colorMode custom', { colorMode: 'custom' }],
  ['byWord + per-word colors', { colorMode: 'byWord', words: WITH_COLORS, useSeriesColors: true }],
  ['byWord ignore per-word colors', { colorMode: 'byWord', words: WITH_COLORS, useSeriesColors: false }],
  ['colorScheme category10', { colorMode: 'byWord', colorScheme: 'category10' }],
  ['colorScheme dark2', { colorMode: 'byWord', colorScheme: 'dark2' }],
  ['valueColorScheme viridis', { colorMode: 'byValue', valueColorScheme: 'viridis' }],
  ['valueColorScheme warm', { colorMode: 'byValue', valueColorScheme: 'warm' }],
  ['custom palette', { colorMode: 'custom', colorPalette: ['#123456', '#abcdef', '#ff0066'] }],
  ['spiral archimedean', { spiral: 'archimedean' }],
  ['spiral rectangular', { spiral: 'rectangular' }],
  ['rotations none', { rotations: 'none' }],
  ['rotations 0-90', { rotations: '0-90' }],
  ['rotations -90-90', { rotations: '-90-90' }],
  ['rotations 0-60-90', { rotations: '0-60-90' }],
  ['rotations multiples-of-30', { rotations: 'multiples-of-30' }],
  ['rotationAngles override', { rotationAngles: [0, 45, -45] }],
  ['rotationAngles blank uses preset', { rotationAngles: [], rotations: '0-90' }],
  ['fontSizeScale sqrt', { fontSizeScale: 'sqrt' }],
  ['fontSizeScale linear', { fontSizeScale: 'linear' }],
  ['fontSizeScale log', { fontSizeScale: 'log' }],
  ['min/max font sizes', { minFontSize: 20, maxFontSize: 50 }],
  ['min==max font sizes', { minFontSize: 30, maxFontSize: 30 }],
  ['font bold italic', { fontWeight: 'bold', fontStyle: 'italic' }],
  ['font numeric weight', { fontWeight: '600' }],
  ['custom font family', { fontFamily: 'Georgia, serif' }],
  ['case upper', { caseTransform: 'upper' }],
  ['case lower', { caseTransform: 'lower' }],
  ['case capitalize', { caseTransform: 'capitalize' }],
  ['maxWords cap', { words: BIG, maxWords: 30 }],
  ['maxWords 0 = all', { words: BIG, maxWords: 0 }],
  ['deterministic seed', { randomSeed: 12345 }],
  ['deterministic seed + rotations', { randomSeed: 7, rotations: '0-90' }],
  ['padding large', { padding: 12 }],
  ['drop shadow', { dropShadow: true }],
  ['hover highlight off', { hoverHighlight: false }],
  ['tooltip off', { showTooltip: false }],
  ['tooltip template tokens', { tooltipTemplate: '{text} {value} {rank} {percent} {swatch}' }],
  ['background color', { backgroundColor: '#fafafa' }],
  ['stagger 0', { animationStagger: 0 }]
];

let pass = 0;
let fail = 0;
for (const [name, override] of SCENARIOS) {
  container.innerHTML = '';
  try {
    drawChart(container, Object.assign({}, base, override), () => {});
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('no <svg> produced');
    pass += 1;
    console.log('  ok    ' + name);
  } catch (e) {
    fail += 1;
    console.log('  FAIL  ' + name + ': ' + (e && e.message ? e.message : e));
  }
}
console.log('');
console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
