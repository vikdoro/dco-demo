'use strict';

// The demo page's own files (milestone 3, feature 1): demo/index.html, demo/demo.js, demo/demo.css.
// The page holds no banner code; it shows the built banner in an iframe.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const DEMO_DIR = path.join(ROOT, 'demo');
const HTML_FILE = path.join(DEMO_DIR, 'index.html');
const SCRIPT_FILE = path.join(DEMO_DIR, 'demo.js');
const STYLE_FILE = path.join(DEMO_DIR, 'demo.css');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function code() {
  return read(SCRIPT_FILE).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

// Runs demo.js as a classic script in a bare context: no window, document or location,
// so any read of a page global at load time throws a ReferenceError.
function load(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  return context;
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function attrs(text) {
  const out = {};
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  }
  return out;
}

// --- the page --------------------------------------------------------------------------------

test('demo/index.html is a semantic HTML5 page: lang, charset, viewport, title, header, main', () => {
  const html = read(HTML_FILE);
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.match(html, /<html\b[^>]*\blang="en"/);
  assert.match(html, /<meta charset="utf-8">/i);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<title>[^<]*\S[^<]*<\/title>/);
  assert.match(html, /<header\b[\s\S]*<h1\b[^>]*>[^<]*\S[\s\S]*<\/header>/, 'a header with a heading');
  assert.match(html, /<main\b[\s\S]*<iframe\b[\s\S]*<\/main>/, 'the iframe is inside main');
});

test('demo/index.html loads the stylesheet in head and the two scripts at the end of body, manifest first', () => {
  const html = read(HTML_FILE);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /<link rel="stylesheet" href="demo\.css">/);
  assert.match(html, /<script src="manifest\.js"><\/script>\s*<script src="demo\.js"><\/script>\s*<\/body>/);
});

test('demo/index.html: the banner iframe has an id, a title, the default URL and its size', () => {
  const html = read(HTML_FILE);
  const m = /<iframe\b([^>]*)>\s*<\/iframe>/.exec(html);
  assert.ok(m, 'an iframe element');
  const a = attrs(m[1]);
  assert.equal(a.id, 'banner-frame');
  assert.equal(a.src, '300x250/?row=en');
  assert.equal(a.width, '300');
  assert.equal(a.height, '250');
  assert.ok(a.title && /banner/i.test(a.title), 'title names the banner');
});

test('demo/index.html never mentions the dev check', () => {
  for (const file of [HTML_FILE, SCRIPT_FILE, STYLE_FILE]) {
    assert.doesNotMatch(read(file), /DevCheck|overflow-check|check\.html|\/dev\//, `${path.basename(file)} does not reference dev/`);
  }
});

test('demo/demo.css: no external or root-absolute url()s and no @import', () => {
  const css = read(STYLE_FILE);
  assert.doesNotMatch(css, /@import/);
  for (const m of css.matchAll(/url\(\s*['"]?([^'")]*)/gi)) {
    assert.doesNotMatch(m[1], /^[a-z][a-z0-9+.-]*:|^\/\//i, `${m[1]} is not external`);
    assert.doesNotMatch(m[1], /^\//, `${m[1]} is relative`);
  }
  assert.match(css, /\.banner-frame|#banner-frame|iframe/, 'styles the banner frame');
});

// --- the script --------------------------------------------------------------------------

test('demo/demo.js is a classic ES5-style script with no module syntax', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
});

test('demo/demo.js loads with no browser globals and defines only Demo', () => {
  const context = load();
  assert.deepEqual(Object.keys(context), ['Demo']);
  assert.equal(typeof context.Demo.sizeNames, 'function');
});

test('demo/demo.js keeps an existing Demo object', () => {
  const existing = { other: 1 };
  const context = load({ Demo: existing });
  assert.equal(context.Demo, existing);
  assert.equal(existing.other, 1);
  assert.equal(typeof existing.sizeNames, 'function');
});

test('Demo.sizeNames: the size names of a manifest, in order, once each', () => {
  const { Demo } = load();
  const manifest = { sizes: [{ size: '300x250' }, { size: '728x90', bytes: 21400 }, { size: '300x600' }, { size: '300x250' }] };
  assert.deepEqual(plain(Demo.sizeNames(manifest)), ['300x250', '728x90', '300x600']);
});

test('Demo.sizeNames: malformed entries are skipped, a malformed or missing manifest gives []', () => {
  const { Demo } = load();
  const manifest = { sizes: [null, '300x250', { size: 300 }, { size: '' }, { size: 'a' }, { size: '../x' }, { size: '300x250 ' }, { size: '728x90' }] };
  assert.deepEqual(plain(Demo.sizeNames(manifest)), ['728x90']);
  for (const bad of [undefined, null, 'x', 1, [], {}, { sizes: 'x' }, { sizes: null }, { sizes: {} }]) {
    assert.deepEqual(plain(Demo.sizeNames(bad)), [], `${JSON.stringify(bad)} -> []`);
  }
});

test('Demo.sizeNames reads only its argument and does not change it', () => {
  const { Demo } = load({ DemoManifest: { sizes: [{ size: '1x1' }] } });
  const manifest = Object.freeze({ sizes: Object.freeze([Object.freeze({ size: '300x250' })]) });
  assert.deepEqual(plain(Demo.sizeNames(manifest)), ['300x250']);
  assert.deepEqual(plain(Demo.sizeNames(undefined)), [], 'ignores the global DemoManifest');
});

test('Demo.sizeNames works on the real build manifest', () => {
  const { manifestSource, listSizes } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({});
  vm.runInContext(manifestSource(listSizes(ROOT)), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.deepEqual(plain(context.Demo.sizeNames(context.DemoManifest)), ['300x250', '300x600', '728x90']);
});
