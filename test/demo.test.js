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
// source: demo.js's text by default; the reachability mutants pass a changed copy.
function load(globals = {}, source = read(SCRIPT_FILE)) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(source, context, { filename: SCRIPT_FILE });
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

// --- demo state (milestone 3, feature 2) ------------------------------------------------------
// Pure functions: the page's selection <-> the page's own query string, and the banner iframe URL.

const SIZES = ['300x250', '300x600', '728x90'];
const LOCATION_ROWS = { london: 'en', berlin: 'de', budapest: 'hu' };
const DEFAULT_STATE = { location: 'london', size: '300x250', broken: false, image: 'none' };

function state(overrides = {}) {
  return { ...DEFAULT_STATE, ...overrides };
}

// Every state the page can hold, for a size list and the loaded image modes.
function allStates(Demo, sizes = SIZES) {
  const out = [];
  for (const location of Object.keys(LOCATION_ROWS)) {
    for (const size of sizes) {
      for (const broken of [false, true]) {
        for (const mode of Demo.IMAGE_MODES) {
          out.push({ location, size, broken, image: mode.key });
        }
      }
    }
  }
  return out;
}

// true when every % in the text starts a valid %XX escape and the text decodes.
function wellEncoded(text) {
  if (/%(?![0-9A-Fa-f]{2})/.test(text)) {
    return false;
  }
  try {
    decodeURIComponent(text);
    return true;
  } catch (e) {
    return false;
  }
}

// Loads demo.js with window, document, location, self, top and DemoManifest as globals that
// throw when read, so a call that reaches for a page global fails the test.
function loadTrapped() {
  const context = load();
  for (const name of ['window', 'document', 'location', 'self', 'top', 'parent', 'DemoManifest', 'Banner']) {
    Object.defineProperty(context, name, {
      get() {
        throw new Error(`read the page global ${name}`);
      },
    });
  }
  return context;
}

test('Demo state: the functions and tables exist, and loading still defines only Demo', () => {
  const context = load();
  assert.deepEqual(Object.keys(context), ['Demo']);
  const { Demo } = context;
  for (const name of ['normalise', 'defaultState', 'parseState', 'stateToSearch', 'bannerUrl']) {
    assert.equal(typeof Demo[name], 'function', `Demo.${name}`);
  }
  assert.ok(Array.isArray(Demo.LOCATIONS), 'Demo.LOCATIONS is an array');
  assert.ok(Array.isArray(Demo.IMAGE_MODES), 'Demo.IMAGE_MODES is an array');
});

test('Demo.LOCATIONS: London, Berlin, Budapest with their row keys, labelled by city, London first', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.LOCATIONS), [
    { key: 'london', label: 'London', row: 'en' },
    { key: 'berlin', label: 'Berlin', row: 'de' },
    { key: 'budapest', label: 'Budapest', row: 'hu' },
  ]);
  assert.equal(Demo.DEFAULT_LOCATION, 'london');
  assert.equal(Demo.DEFAULT_SIZE, '300x250');
  assert.equal(Demo.BROKEN_ROW, 'broken');
});

test('Demo.IMAGE_MODES: none (the default, first) and fail, each with a label', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.IMAGE_MODES.map((mode) => mode.key)), ['none', 'fail']);
  for (const mode of Demo.IMAGE_MODES) {
    assert.equal(typeof mode.label, 'string');
    assert.ok(mode.label.trim() !== '', `${mode.key} has a label`);
  }
});

test('Demo state: every row key the page can ask for is a row the banner knows (src/shared/row.js)', () => {
  const context = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'src', 'shared', 'row.js')), context);
  const { Demo } = load();
  const keys = Demo.LOCATIONS.map((location) => location.row).concat(Demo.BROKEN_ROW);
  for (const key of keys) {
    assert.ok(Object.prototype.hasOwnProperty.call(context.Banner.ROW_KEYS, key), `${key} is in Banner.ROW_KEYS`);
  }
  assert.equal(context.Banner.DEFAULT_ROW_KEY, 'en', 'the banner default matches London');
});

test('Demo.defaultState: London, 300x250, not broken, normal image', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.defaultState(SIZES)), DEFAULT_STATE);
  assert.deepEqual(Object.keys(Demo.defaultState(SIZES)), ['location', 'size', 'broken', 'image'], 'key order');
});

test('Demo.defaultState: 300x250 when it is built, else the first built size, else 300x250', () => {
  const { Demo } = load();
  assert.equal(Demo.defaultState(['728x90', '300x250']).size, '300x250');
  assert.equal(Demo.defaultState(['728x90', '300x600']).size, '728x90');
  assert.equal(Demo.defaultState(['bad', '../x', '300x600']).size, '300x600', 'invalid names are skipped');
  for (const sizes of [[], undefined, null, 'x', 1, {}, [1, null, 'a']]) {
    assert.equal(Demo.defaultState(sizes).size, '300x250', `${JSON.stringify(sizes)} -> 300x250`);
  }
});

test('Demo.bannerUrl: each location maps to its row key, relative, size first', () => {
  const { Demo } = load();
  assert.equal(Demo.bannerUrl(state({ location: 'london' }), SIZES), '300x250/?row=en');
  assert.equal(Demo.bannerUrl(state({ location: 'berlin' }), SIZES), '300x250/?row=de');
  assert.equal(Demo.bannerUrl(state({ location: 'budapest' }), SIZES), '300x250/?row=hu');
  assert.equal(Demo.bannerUrl(state({ location: 'berlin', size: '728x90' }), SIZES), '728x90/?row=de');
  assert.equal(Demo.bannerUrl(state({ location: 'budapest', size: '300x600' }), SIZES), '300x600/?row=hu');
});

test('Demo.bannerUrl: broken overrides the location', () => {
  const { Demo } = load();
  for (const location of Object.keys(LOCATION_ROWS)) {
    assert.equal(Demo.bannerUrl(state({ location, broken: true }), SIZES), '300x250/?row=broken');
  }
  assert.equal(Demo.bannerUrl(state({ location: 'berlin', size: '728x90', broken: true }), SIZES), '728x90/?row=broken');
});

test('Demo.bannerUrl: the image option is passed as image=<mode> after row, and left out for none', () => {
  const { Demo } = load();
  assert.equal(Demo.bannerUrl(state({ image: 'none' }), SIZES), '300x250/?row=en');
  assert.equal(Demo.bannerUrl(state({ image: 'fail' }), SIZES), '300x250/?row=en&image=fail');
  assert.equal(Demo.bannerUrl(state({ location: 'budapest', size: '728x90', broken: true, image: 'fail' }), SIZES), '728x90/?row=broken&image=fail');
});

test('Demo.bannerUrl: the default state is the page\'s hard-coded iframe src', () => {
  const { Demo } = load();
  const m = /<iframe\b([^>]*)>/.exec(read(HTML_FILE));
  assert.equal(Demo.bannerUrl(Demo.defaultState(SIZES), SIZES), attrs(m[1]).src);
});

test('Demo.bannerUrl: unknown or missing values fall back, sizes outside the list are rejected', () => {
  const { Demo } = load();
  assert.equal(Demo.bannerUrl({}, SIZES), '300x250/?row=en');
  assert.equal(Demo.bannerUrl(undefined, SIZES), '300x250/?row=en');
  assert.equal(Demo.bannerUrl({ location: 'paris', size: '160x600', broken: 'yes', image: 'slow' }, SIZES), '300x250/?row=en');
  assert.equal(Demo.bannerUrl(state({ size: '300x600' }), ['300x250', '728x90']), '300x250/?row=en', 'not built');
  assert.equal(Demo.bannerUrl(state({ size: '../dev' }), ['../dev', '300x250']), '300x250/?row=en', 'not a size name');
});

test('Demo.bannerUrl: every state gives a relative, well-encoded URL of a listed size and a known row', () => {
  const { Demo } = load();
  const rows = Object.values(LOCATION_ROWS).concat('broken');
  for (const s of allStates(Demo)) {
    const url = Demo.bannerUrl(s, SIZES);
    assert.ok(wellEncoded(url), `${url} is well encoded`);
    assert.doesNotMatch(url, /^[a-z][a-z0-9+.-]*:|^\/|^\./i, `${url} is relative to the page`);
    const m = /^(\d+x\d+)\/\?row=([a-z]+)(?:&image=([a-z]+))?$/.exec(url);
    assert.ok(m, `${url} has the shape <size>/?row=<key>[&image=<mode>]`);
    assert.equal(m[1], s.size);
    assert.ok(rows.includes(m[2]), `${m[2]} is a row key`);
    assert.equal(m[2], s.broken ? 'broken' : LOCATION_ROWS[s.location]);
    assert.equal(m[3], s.image === 'none' ? undefined : s.image);
  }
});

test('Demo.stateToSearch: the default state is empty, other values in the order loc, size, broken, image', () => {
  const { Demo } = load();
  assert.equal(Demo.stateToSearch(DEFAULT_STATE, SIZES), '');
  assert.equal(Demo.stateToSearch(state({ location: 'berlin' }), SIZES), '?loc=berlin');
  assert.equal(Demo.stateToSearch(state({ size: '728x90' }), SIZES), '?size=728x90');
  assert.equal(Demo.stateToSearch(state({ broken: true }), SIZES), '?broken=1');
  assert.equal(Demo.stateToSearch(state({ image: 'fail' }), SIZES), '?image=fail');
  assert.equal(
    Demo.stateToSearch({ image: 'fail', broken: true, size: '728x90', location: 'budapest' }, SIZES),
    '?loc=budapest&size=728x90&broken=1&image=fail',
  );
  assert.equal(Demo.stateToSearch(state({ location: 'berlin', broken: true }), SIZES), '?loc=berlin&broken=1', 'broken keeps the location');
});

test('Demo.stateToSearch: the default size is left out, even when it is not 300x250', () => {
  const { Demo } = load();
  assert.equal(Demo.stateToSearch(state({ size: '728x90' }), ['728x90', '300x600']), '');
  assert.equal(Demo.stateToSearch(state({ size: '300x600' }), ['728x90', '300x600']), '?size=300x600');
});

test('Demo.stateToSearch: invalid values are normalised first', () => {
  const { Demo } = load();
  assert.equal(Demo.stateToSearch({ location: 'paris', size: '1x1', broken: 1, image: 'x' }, SIZES), '');
  assert.equal(Demo.stateToSearch(null, SIZES), '');
  assert.equal(Demo.stateToSearch('?loc=berlin', SIZES), '', 'a string is not a state');
});

test('Demo.parseState: reads loc, size, broken and image from a real location.search', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.parseState('', SIZES)), DEFAULT_STATE);
  assert.deepEqual(plain(Demo.parseState('?', SIZES)), DEFAULT_STATE);
  assert.deepEqual(plain(Demo.parseState('?loc=berlin', SIZES)), state({ location: 'berlin' }));
  assert.deepEqual(
    plain(Demo.parseState('?loc=budapest&size=728x90&broken=1&image=fail', SIZES)),
    { location: 'budapest', size: '728x90', broken: true, image: 'fail' },
  );
  assert.deepEqual(
    plain(Demo.parseState('?image=fail&broken=1&size=300x600&loc=berlin', SIZES)),
    { location: 'berlin', size: '300x600', broken: true, image: 'fail' },
    'any order',
  );
  assert.deepEqual(plain(Demo.parseState('loc=berlin', SIZES)), state({ location: 'berlin' }), 'the leading ? is optional');
});

test('Demo.parseState: each location, case-insensitive values, broken=1 or true', () => {
  const { Demo } = load();
  for (const location of Object.keys(LOCATION_ROWS)) {
    assert.equal(Demo.parseState(`?loc=${location}`, SIZES).location, location);
  }
  assert.deepEqual(
    plain(Demo.parseState('?loc=BerLIN&size=728X90&broken=TRUE&image=FAIL', SIZES)),
    { location: 'berlin', size: '728x90', broken: true, image: 'fail' },
  );
  for (const value of ['1', 'true', 'True']) {
    assert.equal(Demo.parseState(`?broken=${value}`, SIZES).broken, true, `broken=${value}`);
  }
  for (const search of ['?broken=0', '?broken=false', '?broken=', '?broken', '?broken=yes', '?broken=1+', '?broken=%ZZ']) {
    assert.equal(Demo.parseState(search, SIZES).broken, false, search);
  }
});

test('Demo.parseState: the first value of a name wins, even when it is unknown or malformed', () => {
  const { Demo } = load();
  assert.equal(Demo.parseState('?loc=berlin&loc=budapest', SIZES).location, 'berlin');
  assert.equal(Demo.parseState('?loc=paris&loc=budapest', SIZES).location, 'london');
  assert.equal(Demo.parseState('?loc=%E0%A4%A&loc=budapest', SIZES).location, 'london');
  assert.equal(Demo.parseState('?size=728x90&size=300x600', SIZES).size, '728x90');
  assert.equal(Demo.parseState('?image=fail&image=none', SIZES).image, 'fail');
  assert.equal(Demo.parseState('?broken=0&broken=1', SIZES).broken, false);
});

test('Demo.parseState: + is a space and values are percent-decoded, like row.js', () => {
  const { Demo } = load();
  assert.equal(Demo.parseState('?loc=%62erlin', SIZES).location, 'berlin');
  assert.equal(Demo.parseState('?%6Coc=berlin', SIZES).location, 'berlin', 'names are decoded too');
  assert.equal(Demo.parseState('?size=728%78%39%30', SIZES).size, '728x90');
  assert.equal(Demo.parseState('?loc=berlin+', SIZES).location, 'london', '+ is a space, not trimmed');
  assert.equal(Demo.parseState('?loc=berlin%20', SIZES).location, 'london');
  assert.equal(Demo.parseState('?&&loc=berlin&', SIZES).location, 'berlin', 'empty pieces are skipped');
  assert.equal(Demo.parseState('?LOC=berlin', SIZES).location, 'london', 'names are case-sensitive, like row.js');
});

test('Demo.parseState: malformed encoding never throws and falls back', () => {
  const { Demo } = load();
  for (const search of ['?loc=%', '?loc=%E0%A4%A', '?%=berlin', '?size=%ZZ', '?image=%', '?loc=%2', '?%E0=1&loc=berlin']) {
    assert.doesNotThrow(() => Demo.parseState(search, SIZES), search);
  }
  assert.deepEqual(plain(Demo.parseState('?loc=%&size=%ZZ&broken=%&image=%', SIZES)), DEFAULT_STATE);
  assert.equal(Demo.parseState('?%E0=1&loc=berlin', SIZES).location, 'berlin', 'a bad piece does not stop the others');
});

test('Demo.parseState: unknown values and sizes outside the built list fall back to the defaults', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.parseState('?loc=paris&size=160x600&image=slow&foo=bar', SIZES)), DEFAULT_STATE);
  assert.equal(Demo.parseState('?loc=en', SIZES).location, 'london', 'row keys are not locations');
  assert.equal(Demo.parseState('?loc=broken', SIZES).location, 'london', 'broken is not a location');
  assert.equal(Demo.parseState('?size=300x600', ['300x250', '728x90']).size, '300x250', 'not built');
  assert.equal(Demo.parseState('?size=../dev', ['../dev', '300x250']).size, '300x250', 'not a size name');
  assert.equal(Demo.parseState('?size=300x600', ['728x90', '300x600']).size, '300x600');
  assert.equal(Demo.parseState('?size=1x1', ['728x90', '300x600']).size, '728x90', 'first built size when 300x250 is not built');
});

test('Demo state: prototype keys are never taken as values', () => {
  const { Demo } = load();
  const keys = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', 'length', '0'];
  for (const key of keys) {
    const search = `?loc=${key}&size=${key}&broken=${key}&image=${key}&${key}=1`;
    assert.deepEqual(plain(Demo.parseState(search, SIZES)), DEFAULT_STATE, search);
    assert.deepEqual(plain(Demo.normalise({ location: key, size: key, broken: key, image: key }, SIZES)), DEFAULT_STATE, key);
  }
  assert.deepEqual(plain(Demo.parseState('?__proto__=x&constructor=y', SIZES)), DEFAULT_STATE);
  assert.equal({}.x, undefined, 'Object.prototype is not changed');
});

test('Demo.parseState: non-string search and non-array sizes give the default state', () => {
  const { Demo } = load();
  for (const search of [undefined, null, 1, {}, [], ['?loc=berlin'], { toString: () => '?loc=berlin' }]) {
    assert.deepEqual(plain(Demo.parseState(search, SIZES)), DEFAULT_STATE, String(search));
  }
  for (const sizes of [undefined, null, 'x', {}, ['728X90']]) {
    assert.equal(Demo.parseState('?size=728x90', sizes).size, '300x250', JSON.stringify(sizes));
  }
});

test('Demo.normalise: a new valid state from anything, the input untouched', () => {
  const { Demo } = load();
  const input = Object.freeze({ location: 'Berlin', size: '728X90', broken: true, image: 'Fail', extra: 1 });
  const out = Demo.normalise(input, SIZES);
  assert.notEqual(out, input);
  assert.deepEqual(plain(out), { location: 'berlin', size: '728x90', broken: true, image: 'fail' });
  assert.deepEqual(Object.keys(out), ['location', 'size', 'broken', 'image']);
  for (const bad of [undefined, null, 'berlin', 1, true, [], () => {}]) {
    assert.deepEqual(plain(Demo.normalise(bad, SIZES)), DEFAULT_STATE, String(bad));
  }
  for (const broken of [1, 'true', '1', 'yes', {}, null]) {
    assert.equal(Demo.normalise({ broken }, SIZES).broken, false, `broken: ${JSON.stringify(broken)} is not true`);
  }
  assert.deepEqual(plain(Demo.normalise({ location: 42, size: 300, image: ['fail'] }, SIZES)), DEFAULT_STATE);
  assert.deepEqual(plain(Demo.normalise(Demo.normalise(input, SIZES), SIZES)), plain(out), 'idempotent');
});

test('Demo state: parsing the page link of every state gives the same state back', () => {
  const { Demo } = load();
  for (const sizes of [SIZES, ['728x90', '300x600']]) {
    for (const s of allStates(Demo, sizes)) {
      const search = Demo.stateToSearch(s, sizes);
      assert.ok(search === '' || search.charAt(0) === '?', `${search} is '' or starts with ?`);
      assert.ok(wellEncoded(search), `${search} is well encoded`);
      assert.deepEqual(plain(Demo.parseState(search, sizes)), s, search);
    }
  }
});

test('Demo state: building the link from a parsed query gives the canonical link', () => {
  const { Demo } = load();
  const cases = [
    ['', ''],
    ['?', ''],
    ['?loc=london&size=300x250&broken=0&image=none', ''],
    ['?image=fail&loc=BERLIN', '?loc=berlin&image=fail'],
    ['?broken=true&size=728X90&loc=paris', '?size=728x90&broken=1'],
    ['?loc=budapest&loc=berlin&utm_source=x', '?loc=budapest'],
    ['?loc=%62erlin&size=%', '?loc=berlin'],
  ];
  for (const [search, canonical] of cases) {
    const once = Demo.stateToSearch(Demo.parseState(search, SIZES), SIZES);
    assert.equal(once, canonical, search);
    assert.equal(Demo.stateToSearch(Demo.parseState(once, SIZES), SIZES), canonical, `${search} is stable`);
  }
});

test('Demo state: adding an image mode is a one-line table change', () => {
  const { Demo } = load();
  Demo.IMAGE_MODES.push({ key: 'slow', label: 'Slow image' });
  const s = Demo.parseState('?image=slow', SIZES);
  assert.equal(s.image, 'slow');
  assert.equal(Demo.stateToSearch(s, SIZES), '?image=slow');
  assert.equal(Demo.bannerUrl(s, SIZES), '300x250/?row=en&image=slow');
});

test('Demo state: the functions read only their arguments, never window, document, location or the manifest', () => {
  const { Demo } = loadTrapped();
  const s = Demo.parseState('?loc=berlin&size=728x90&broken=1&image=fail', SIZES);
  assert.deepEqual(plain(s), { location: 'berlin', size: '728x90', broken: true, image: 'fail' });
  assert.equal(Demo.stateToSearch(s, SIZES), '?loc=berlin&size=728x90&broken=1&image=fail');
  assert.equal(Demo.bannerUrl(s, SIZES), '728x90/?row=broken&image=fail');
  assert.deepEqual(plain(Demo.normalise({}, SIZES)), DEFAULT_STATE);
  assert.deepEqual(plain(Demo.defaultState(undefined)), DEFAULT_STATE);
  const frozen = Object.freeze(['300x250', '728x90']);
  Demo.parseState('?size=728x90', frozen);
  assert.deepEqual([...frozen], ['300x250', '728x90'], 'the size list is not changed');
});

test('Demo state works on the real build manifest via Demo.sizeNames', () => {
  const { manifestSource, listSizes } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({});
  vm.runInContext(manifestSource(listSizes(ROOT)), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  const { Demo, DemoManifest } = context;
  const sizes = Demo.sizeNames(DemoManifest);
  assert.equal(Demo.bannerUrl(Demo.parseState('', sizes), sizes), '300x250/?row=en');
  for (const size of sizes) {
    const s = Demo.parseState(`?loc=budapest&size=${size}`, sizes);
    assert.equal(Demo.bannerUrl(s, sizes), `${size}/?row=hu`);
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'sizes', size)), `${size} is a real size folder`);
  }
});

// --- switches and replay (milestone 3, feature 3) ---------------------------------------------
// Demo.createController(env) wires the page: it renders the location and size buttons, keeps the
// state, loads the banner for it in a fresh iframe, writes the address with history.replaceState
// and replays the banner. The page below is the real demo/index.html parsed into a small fake DOM
// whose nodes have the real shapes the controller may use (the spec's "DOM API used" list).
// Like Chrome, changing the src of an iframe that has already loaded adds a joint session history
// entry (history.length grows, Back steps through banners); the first load of a newly inserted
// iframe does not. The fake records every banner load in doc.loads.

const PAGE_URL = 'http://localhost:8080/';
const VOID_TAGS = new Set(['meta', 'link', 'br', 'img', 'input', 'hr']);

function htmlAttrs(text) {
  const out = [];
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    out.push([m[1].toLowerCase(), m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '']);
  }
  return out;
}

class FakeText {
  constructor(text) {
    this.nodeType = 3;
    this.parentNode = null;
    this.textContent = String(text);
  }
}

// element.style, as a CSSStyleDeclaration: setProperty(name, value) with string values (feature 9
// writes custom properties only). Every call is recorded in calls.
class FakeStyle {
  constructor() {
    this.props = new Map();
    this.calls = [];
  }
  setProperty(name, value) {
    if (arguments.length < 2) {
      throw new TypeError('setProperty: 2 arguments required');
    }
    this.calls.push([String(name), String(value)]);
    this.props.set(String(name), String(value));
  }
  getPropertyValue(name) {
    const value = this.props.get(String(name));
    return value === undefined ? '' : value;
  }
}

class FakeElement {
  constructor(doc, tagName) {
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.tagName = String(tagName).toUpperCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = [];
    this.style = new FakeStyle();
    this.clientWidth = 0; // a number, as in a browser (0 when the element is not rendered)
  }
  setAttribute(name, value) {
    this.attrs.set(String(name).toLowerCase(), String(value));
  }
  getAttribute(name) {
    const value = this.attrs.get(String(name).toLowerCase());
    return value === undefined ? null : value;
  }
  hasAttribute(name) {
    return this.attrs.has(String(name).toLowerCase());
  }
  removeAttribute(name) {
    this.attrs.delete(String(name).toLowerCase());
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get title() { return this.getAttribute('title') || ''; }
  set title(value) { this.setAttribute('title', value); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) {
    if (value) {
      this.setAttribute('hidden', '');
    } else {
      this.removeAttribute('hidden');
    }
  }
  get type() {
    const type = this.getAttribute('type');
    return this.tagName === 'BUTTON' ? (type === 'button' || type === 'reset' ? type : 'submit') : type || '';
  }
  set type(value) { this.setAttribute('type', value); }
  get isConnected() {
    let node = this;
    while (node.parentNode) {
      node = node.parentNode;
    }
    return node === this.ownerDocument.body;
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(value) {
    for (const n of this.childNodes) {
      n.parentNode = null;
    }
    this.childNodes = [];
    const text = String(value);
    if (text !== '') {
      this.appendChild(new FakeText(text));
    }
  }
  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    this.childNodes.push(child);
    child.parentNode = this;
    inserted(child);
    return child;
  }
  replaceChild(newChild, oldChild) {
    const i = this.childNodes.indexOf(oldChild);
    if (i === -1) {
      throw new Error('NotFoundError: not a child');
    }
    if (newChild.parentNode) {
      newChild.parentNode.removeChild(newChild);
    }
    this.childNodes.splice(this.childNodes.indexOf(oldChild), 1, newChild);
    oldChild.parentNode = null;
    newChild.parentNode = this;
    inserted(newChild);
    return oldChild;
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i === -1) {
      throw new Error('NotFoundError: not a child');
    }
    this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  addEventListener(type, fn) {
    this.listeners.push({ type, fn });
  }
  removeEventListener(type, fn) {
    this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn);
  }
  // A real click: the event bubbles from the element up to the body.
  click() {
    const event = { type: 'click', target: this, currentTarget: null, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    for (let node = this; node; node = node.parentNode) {
      event.currentTarget = node;
      for (const l of (node.listeners || []).slice()) {
        if (l.type === 'click') {
          l.fn.call(node, event);
        }
      }
    }
  }
  focus() {}
}

// Starts the first load of every iframe (with a src) in a subtree that was just inserted.
function inserted(node) {
  if (node.nodeType !== 1 || !node.isConnected) {
    return;
  }
  if (node instanceof FakeFrame) {
    node.connect();
  }
  for (const child of node.childNodes) {
    inserted(child);
  }
}

// An iframe: src reads back as an absolute URL, a src write on a connected frame starts a load
// (even with the same value), and so does inserting a frame that has a src.
class FakeFrame extends FakeElement {
  constructor(doc) {
    super(doc, 'iframe');
    this.loaded = false;
    this.win = null;
  }
  setAttribute(name, value) {
    super.setAttribute(name, value);
    if (String(name).toLowerCase() === 'src' && this.isConnected) {
      this.load();
    }
  }
  connect() {
    if (!this.loaded && this.getAttribute('src') !== null) {
      this.load();
    }
  }
  load() {
    const doc = this.ownerDocument;
    if (this.loaded) {
      doc.history.length += 1; // a navigation of a frame that already shows a page: a new joint history entry
    }
    this.loaded = true;
    if (doc.readyBanners) {
      this.win = bannerWindow(true); // each load is a new document: a fresh same-origin banner, ready to replay
    }
    doc.loads.push(this.getAttribute('src'));
  }
  get src() {
    const src = this.getAttribute('src');
    return src === null ? '' : new URL(src, this.ownerDocument.location.href).href;
  }
  set src(value) { this.setAttribute('src', value); }
  get width() { return this.getAttribute('width') || ''; }
  set width(value) { this.setAttribute('width', value); }
  get height() { return this.getAttribute('height') || ''; }
  set height(value) { this.setAttribute('height', value); }
  get contentWindow() { return this.isConnected ? this.win : null; }
}

function fakeLocation(url) {
  const u = new URL(url);
  return { href: u.href, origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash };
}

// history: replaceState/pushState(state, title, url) as in a browser, url resolved against the
// current address, and location updated to match.
function fakeHistory(location) {
  const history = { calls: [], length: 1 };
  function write(method, args) {
    if (args.length < 2) {
      throw new TypeError(`${method}: 2 arguments required`);
    }
    history.calls.push({ method, state: args[0], title: args[1], url: args[2] });
    if (args[2] !== undefined && args[2] !== null) {
      const u = new URL(String(args[2]), location.href);
      if (u.origin !== location.origin) {
        throw new Error('SecurityError: cross-origin history URL');
      }
      Object.assign(location, { href: u.href, pathname: u.pathname, search: u.search, hash: u.hash });
    }
  }
  history.replaceState = function () { write('replaceState', arguments); };
  history.pushState = function () {
    history.length += 1;
    write('pushState', arguments);
  };
  return history;
}

// The real demo/index.html <body>, parsed into fake nodes. options.ready: every banner the page loads
// is a same-origin window whose Banner.replay() returns true (bannerWindow), as once a real banner has run.
function fakePage(url = PAGE_URL, options = {}) {
  const location = fakeLocation(url);
  const history = fakeHistory(location);
  const doc = {
    location,
    history,
    loads: [],
    createElement(tag) {
      return String(tag).toLowerCase() === 'iframe' ? new FakeFrame(doc) : new FakeElement(doc, tag);
    },
    createTextNode(text) {
      return new FakeText(text);
    },
    getElementById(id) {
      const walkTree = (node) => {
        if (node.nodeType !== 1) {
          return null;
        }
        if (node.getAttribute('id') === id) {
          return node;
        }
        for (const child of node.childNodes) {
          const found = walkTree(child);
          if (found) {
            return found;
          }
        }
        return null;
      };
      return walkTree(doc.body);
    },
  };
  doc.readyBanners = options.ready === true;
  doc.body = new FakeElement(doc, 'body');
  const html = read(HTML_FILE);
  const body = html.slice(html.indexOf('>', html.indexOf('<body')) + 1, html.indexOf('</body>'));
  const stack = [doc.body];
  for (const m of body.matchAll(/<!--[\s\S]*?-->|<(\/)?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[4] !== undefined) {
      if (m[4].trim() !== '') {
        top.appendChild(new FakeText(m[4].replace(/\s+/g, ' ')));
      }
    } else if (m[2] !== undefined && m[1]) {
      const tag = m[2].toUpperCase();
      while (stack.length > 1 && stack.pop().tagName !== tag) {
        // close any element left open
      }
    } else if (m[2] !== undefined) {
      const el = doc.createElement(m[2]);
      for (const [name, value] of htmlAttrs(m[3])) {
        el.setAttribute(name, value);
      }
      top.appendChild(el);
      if (!VOID_TAGS.has(m[2].toLowerCase()) && !/\/\s*$/.test(m[3])) {
        stack.push(el);
      }
    }
  }
  assert.ok(doc.getElementById('banner-frame') instanceof FakeFrame, 'the page has the banner iframe');
  doc.loads.length = 0; // the page's own first load is not a load by the controller
  return { doc, location, history, loads: doc.loads };
}

// The banner iframe now in the page.
function frameOf(page) {
  return page.doc.getElementById('banner-frame');
}

// Every iframe in the page.
function framesIn(page) {
  const out = [];
  const walkTree = (node) => {
    if (node instanceof FakeFrame) {
      out.push(node);
    }
    for (const child of node.childNodes || []) {
      walkTree(child);
    }
  };
  walkTree(page.doc.body);
  return out;
}

// A same-origin banner window: Banner.replay returns what replayResult says.
function bannerWindow(replayResult = true) {
  const win = {
    replays: 0,
    reloads: 0,
    Banner: { replay() { win.replays += 1; return replayResult; } },
    location: { reload() { win.reloads += 1; } },
  };
  return win;
}

// A cross-origin window: reading anything but location throws a SecurityError, and so does
// anything on that location, as in a browser.
function crossOriginWindow() {
  const blocked = () => {
    const err = new Error('Blocked a frame with origin "http://localhost:8080" from accessing a cross-origin frame.');
    err.name = 'SecurityError';
    throw err;
  };
  const loc = new Proxy({}, { get: blocked, has: blocked });
  return new Proxy({}, { get: (target, name) => (name === 'location' ? loc : blocked()), has: blocked });
}

function loadTrappedWithHistory() {
  const context = load();
  for (const name of ['window', 'document', 'location', 'history', 'self', 'top', 'parent', 'DemoManifest', 'Banner']) {
    Object.defineProperty(context, name, {
      get() {
        throw new Error(`read the page global ${name}`);
      },
    });
  }
  return context;
}

function start(search = '', options = {}) {
  const context = options.trapped ? loadTrappedWithHistory() : load({}, options.source);
  const page = fakePage(options.url || PAGE_URL + search, { ready: options.ready });
  const sizes = options.sizes || SIZES;
  const controller = context.Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes });
  return { Demo: context.Demo, controller, sizes, ...page };
}

function buttons(page, id) {
  return page.doc.getElementById(id).children.filter((el) => el.tagName === 'BUTTON');
}

function button(page, id, label) {
  const found = buttons(page, id).filter((el) => el.textContent.trim() === label);
  assert.equal(found.length, 1, `one ${label} button in #${id}`);
  return found[0];
}

function pressedMap(page, id) {
  const out = {};
  for (const el of buttons(page, id)) {
    out[el.textContent.trim()] = el.getAttribute('aria-pressed');
  }
  return out;
}

function status(page) {
  return page.doc.getElementById('demo-status').textContent;
}

// The one banner iframe shows url at its size, with the page's id, class and title, and the
// session history has no entry beyond the page itself.
function assertFrame(page, url, width, height) {
  const frames = framesIn(page);
  assert.equal(frames.length, 1, 'exactly one iframe');
  const frame = frames[0];
  assert.equal(frame, frameOf(page));
  assert.equal(frame.getAttribute('src'), url);
  assert.equal(frame.src, new URL(url, page.location.href).href);
  assert.equal(frame.getAttribute('width'), String(width));
  assert.equal(frame.getAttribute('height'), String(height));
  assert.equal(frame.getAttribute('class'), 'banner-frame');
  assert.equal(frame.getAttribute('title'), 'Vela Air banner preview');
  assert.equal(frame.parentNode.getAttribute('class'), 'banner-fit', 'still in the scaling wrapper (feature 9)');
  assert.equal(frame.parentNode.parentNode.getAttribute('class'), 'stage', 'still in the stage');
  assert.equal(page.history.length, 1, 'no session history entry: Back leaves the page');
}

const ALL_FALSE_LOCATIONS = { London: 'false', Berlin: 'false', Budapest: 'false' };

test('demo/index.html: the controls are hidden markup before the banner, filled by the script', () => {
  const html = read(HTML_FILE);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const controls = /<section\b([^>]*)>([\s\S]*?)<\/section>/.exec(main);
  assert.ok(controls, 'a controls section in main');
  const a = Object.fromEntries(htmlAttrs(controls[1]));
  assert.equal(a.id, 'demo-controls');
  assert.ok('hidden' in a, 'hidden until the script shows it (the page without JS shows only the default banner)');
  assert.ok(a['aria-label'] && a['aria-label'].trim() !== '', 'the section is labelled');
  assert.ok(main.indexOf('id="demo-controls"') < main.indexOf('<iframe'), 'controls come before the banner in focus order');
  const inner = controls[2];
  assert.match(inner, /<fieldset class="switch">\s*<legend>Viewer location<\/legend>\s*<div id="location-switch" class="switch-buttons"><\/div>\s*<\/fieldset>/);
  assert.match(inner, /<fieldset class="switch">\s*<legend>Size<\/legend>\s*<div id="size-switch" class="switch-buttons"><\/div>\s*<\/fieldset>/);
  assert.match(inner, /<button type="button" id="replay-button" class="replay-button">Replay<\/button>/);
  assert.match(inner, /<p id="demo-status" class="status" role="status" aria-live="polite"><\/p>/);
  assert.equal((html.match(/<button\b/g) || []).length, 1, 'location and size buttons are rendered by the script, not written in the page');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no inline event handlers');
  assert.doesNotMatch(html, /\sstyle\s*=/i, 'no inline styles');
  assert.doesNotMatch(html, /London|Berlin|Budapest|728x90|300x600/, 'labels and sizes come from Demo.LOCATIONS and the manifest');
});

test('demo/demo.css: pressed buttons and keyboard focus are styled, hidden stays hidden', () => {
  const css = read(STYLE_FILE);
  assert.match(css, /\[aria-pressed="true"\]/, 'a pressed style');
  assert.match(css, /:focus-visible/, 'a visible focus style');
  assert.match(css, /\[hidden\]\s*\{[^}]*display:\s*none/, 'an author display rule never shows a hidden element');
});

test('Demo.sizeDimensions: width and height from a size name, null for anything else', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.sizeDimensions('728x90')), { width: 728, height: 90 });
  assert.deepEqual(plain(Demo.sizeDimensions('300x600')), { width: 300, height: 600 });
  for (const bad of ['', '728X90', 'x90', '728x', '0x90', '728x0', '0728x90', ' 728x90', '../x', null, undefined, 728, {}, '1e3x90']) {
    assert.equal(Demo.sizeDimensions(bad), null, JSON.stringify(bad));
  }
});

test('Demo.describeState: the city (or the broken row), the size, and the image option when not normal', () => {
  const { Demo } = load();
  assert.equal(Demo.describeState(state(), SIZES), 'London, 300x250');
  assert.equal(Demo.describeState(state({ location: 'berlin', size: '728x90' }), SIZES), 'Berlin, 728x90');
  assert.equal(Demo.describeState(state({ location: 'budapest', broken: true }), SIZES), 'broken row, 300x250');
  assert.equal(Demo.describeState(state({ image: 'fail' }), SIZES), `London, 300x250, ${Demo.IMAGE_MODES[1].label}`);
  assert.equal(Demo.describeState({ location: 'paris' }, SIZES), 'London, 300x250', 'normalised first');
});

test('controller: the landing page shows the buttons, London and 300x250 pressed, and leaves the iframe and address alone', () => {
  const page = start('');
  const original = frameOf(page);
  assert.equal(page.doc.getElementById('demo-controls').hidden, false, 'controls shown');
  const locs = buttons(page, 'location-switch');
  assert.deepEqual(locs.map((b) => b.textContent.trim()), ['London', 'Berlin', 'Budapest'], 'labelled by city, table order');
  assert.deepEqual(buttons(page, 'size-switch').map((b) => b.textContent.trim()), SIZES, 'manifest order');
  for (const b of locs.concat(buttons(page, 'size-switch'))) {
    assert.equal(b.getAttribute('type'), 'button', 'type="button"');
    assert.equal(b.getAttribute('class'), 'switch-button');
  }
  assert.deepEqual(pressedMap(page, 'location-switch'), { London: 'true', Berlin: 'false', Budapest: 'false' });
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'true', '300x600': 'false', '728x90': 'false' });
  assert.deepEqual(page.loads, [], 'the iframe already shows the landing state: not reloaded');
  assert.equal(frameOf(page), original, 'the same iframe element');
  assertFrame(page, '300x250/?row=en', 300, 250);
  assert.deepEqual(page.history.calls, [], 'no history call on load');
  assert.equal(status(page), 'Showing London, 300x250');
  assert.deepEqual(plain(page.controller.getState()), DEFAULT_STATE);
  assert.equal(page.controller.getFrame(), original);
});

test('controller: a page opened with ?loc=berlin&size=728x90 starts in that state, with no history entry', () => {
  const page = start('?loc=berlin&size=728x90');
  assert.deepEqual(pressedMap(page, 'location-switch'), { London: 'false', Berlin: 'true', Budapest: 'false' });
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'false', '300x600': 'false', '728x90': 'true' });
  assert.deepEqual(page.loads, ['728x90/?row=de'], 'one load of the state URL');
  assertFrame(page, '728x90/?row=de', 728, 90);
  assert.deepEqual(page.history.calls, [], 'the pasted address is kept as it is');
  assert.equal(status(page), 'Showing Berlin, 728x90');
  assert.equal(page.controller.getFrame(), frameOf(page));
});

test('controller: a messy or unknown address starts in the parsed state and is not rewritten on load', () => {
  const page = start('?loc=PARIS&size=160x600&utm_source=x');
  assert.deepEqual(plain(page.controller.getState()), DEFAULT_STATE);
  assert.deepEqual(page.loads, []);
  assert.deepEqual(page.history.calls, []);
  assert.equal(page.location.search, '?loc=PARIS&size=160x600&utm_source=x');
});

test('controller: a location click loads the state URL in a fresh iframe, updates aria-pressed and replaces the address', () => {
  const page = start('');
  const old = frameOf(page);
  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(page.loads, ['300x250/?row=de']);
  assertFrame(page, '300x250/?row=de', 300, 250);
  assert.notEqual(frameOf(page), old, 'a new iframe element, so the switch adds no history entry');
  assert.equal(old.parentNode, null, 'the old iframe is gone');
  assert.equal(page.controller.getFrame(), frameOf(page));
  assert.deepEqual(pressedMap(page, 'location-switch'), { London: 'false', Berlin: 'true', Budapest: 'false' });
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'true', '300x600': 'false', '728x90': 'false' }, 'size unchanged');
  assert.deepEqual(page.history.calls, [{ method: 'replaceState', state: null, title: '', url: '/?loc=berlin' }]);
  assert.equal(page.location.search, '?loc=berlin');
  assert.equal(status(page), 'Showing Berlin, 300x250');
});

test('controller: a size click loads that size at its dimensions and keeps the location', () => {
  const page = start('?loc=budapest');
  button(page, 'size-switch', '728x90').click();
  assert.deepEqual(page.loads, ['300x250/?row=hu', '728x90/?row=hu']);
  assertFrame(page, '728x90/?row=hu', 728, 90);
  assert.deepEqual(pressedMap(page, 'location-switch'), { London: 'false', Berlin: 'false', Budapest: 'true' });
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'false', '300x600': 'false', '728x90': 'true' });
  assert.equal(page.history.calls.at(-1).url, '/?loc=budapest&size=728x90');
  button(page, 'size-switch', '300x600').click();
  assertFrame(page, '300x600/?row=hu', 300, 600);
  assert.equal(status(page), 'Showing Budapest, 300x600');
});

test('controller: the address is always the page path plus Demo.stateToSearch, the default state has no query', () => {
  const page = start('');
  const clicks = [['location-switch', 'Budapest'], ['size-switch', '300x600'], ['location-switch', 'London'], ['size-switch', '300x250']];
  const expected = ['/?loc=budapest', '/?loc=budapest&size=300x600', '/?size=300x600', '/'];
  clicks.forEach(([id, label], i) => {
    button(page, id, label).click();
    const call = page.history.calls.at(-1);
    assert.equal(call.method, 'replaceState');
    assert.equal(call.url, expected[i]);
    assert.equal(call.url, page.location.pathname + page.Demo.stateToSearch(page.controller.getState(), SIZES));
    assert.deepEqual(plain(page.Demo.parseState(page.location.search, SIZES)), plain(page.controller.getState()), 'the address parses back to the state');
  });
  assert.equal(page.history.calls.length, 4);
  assert.ok(page.history.calls.every((c) => c.method === 'replaceState'), 'never pushState');
  assert.equal(page.history.length, 1);
});

test('controller: the address keeps the page path at any base path, read at the time of the click', () => {
  for (const url of ['http://localhost:8094/some/base/', 'http://localhost:8094/some/base/index.html']) {
    const page = start('', { url });
    button(page, 'location-switch', 'Berlin').click();
    assert.equal(page.history.calls.at(-1).url, `${new URL(url).pathname}?loc=berlin`);
    assert.equal(frameOf(page).src, `http://localhost:8094/some/base/300x250/?row=de`);
    button(page, 'location-switch', 'London').click();
    assert.equal(page.history.calls.at(-1).url, new URL(url).pathname);
  }
  const page = start('');
  page.location.pathname = '/moved/'; // e.g. a later replaceState by someone else
  button(page, 'size-switch', '728x90').click();
  assert.equal(page.history.calls.at(-1).url, '/moved/?size=728x90');
});

test('controller: clicking the pressed button replays the banner instead of reloading it', () => {
  const page = start('?loc=berlin');
  page.loads.length = 0;
  const win = bannerWindow(true);
  frameOf(page).win = win;
  button(page, 'location-switch', 'Berlin').click();
  button(page, 'size-switch', '300x250').click();
  assert.equal(win.replays, 2);
  assert.deepEqual(page.loads, [], 'no reload');
  assert.deepEqual(page.history.calls, [], 'nothing to write');
  assert.equal(pressedMap(page, 'location-switch').Berlin, 'true');
  assert.equal(status(page), 'Replaying Berlin, 300x250');
});

test('controller: replay calls Banner.replay in the same-origin iframe', () => {
  const page = start('?size=728x90');
  page.loads.length = 0;
  const frame = frameOf(page);
  const win = bannerWindow(true);
  frame.win = win;
  assert.equal(page.controller.replay(), 'replayed');
  page.doc.getElementById('replay-button').click();
  assert.equal(win.replays, 2);
  assert.equal(win.reloads, 0);
  assert.deepEqual(page.loads, []);
  assert.equal(frameOf(page), frame, 'the same iframe');
  assert.deepEqual(page.history.calls, []);
  assert.equal(status(page), 'Replaying London, 728x90');
});

test('controller: replay reloads the banner in a fresh iframe when Banner.replay is missing, false, throws, or the frame is cross-origin', () => {
  const throwing = bannerWindow(true);
  throwing.Banner.replay = () => { throw new Error('boom'); };
  const cases = [
    ['no window', null],
    ['no Banner yet', { location: { reload() {} } }],
    ['Banner without replay', { Banner: {}, location: { reload() {} } }],
    ['replay is not a function', { Banner: { replay: true }, location: { reload() {} } }],
    ['no timeline yet (replay returns false)', bannerWindow(false)],
    ['replay throws', throwing],
    ['cross-origin', crossOriginWindow()],
  ];
  for (const [name, win] of cases) {
    const page = start('?loc=budapest&size=300x600');
    page.loads.length = 0;
    const old = frameOf(page);
    old.win = win;
    let result;
    assert.doesNotThrow(() => { result = page.controller.replay(); }, name);
    assert.equal(result, 'reloaded', name);
    assert.deepEqual(page.loads, ['300x600/?row=hu'], `${name}: the state URL is loaded again`);
    assert.notEqual(frameOf(page), old, `${name}: in a fresh iframe`);
    assertFrame(page, '300x600/?row=hu', 300, 600);
    assert.doesNotThrow(() => page.doc.getElementById('replay-button').click(), `${name}: the button never throws`);
    assert.equal(page.loads.length, 2, name);
    assert.deepEqual(page.history.calls, [], name);
    assert.equal(page.history.length, 1, name);
  }
});

test('controller: setState merges, normalises, loads and writes the address (the hook for the broken and image options)', () => {
  const page = start('?loc=berlin');
  page.loads.length = 0;
  const next = page.controller.setState({ broken: true });
  assert.deepEqual(plain(next), { location: 'berlin', size: '300x250', broken: true, image: 'none' });
  assert.deepEqual(page.loads, ['300x250/?row=broken']);
  assert.deepEqual(pressedMap(page, 'location-switch'), ALL_FALSE_LOCATIONS, 'no city is pressed while the broken row shows');
  assert.equal(page.history.calls.at(-1).url, '/?loc=berlin&broken=1');
  assert.equal(status(page), 'Showing broken row, 300x250');
  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(plain(page.controller.getState()), { location: 'berlin', size: '300x250', broken: false, image: 'none' }, 'a city click clears broken');
  assert.equal(frameOf(page).getAttribute('src'), '300x250/?row=de');
  page.controller.setState({ image: 'fail' });
  assert.equal(frameOf(page).getAttribute('src'), '300x250/?row=de&image=fail');
  button(page, 'size-switch', '728x90').click();
  assertFrame(page, '728x90/?row=de&image=fail', 728, 90);
  assert.equal(page.history.calls.at(-1).url, '/?loc=berlin&size=728x90&image=fail');
  page.controller.setState({ location: 'paris', size: '1x1', extra: 1 });
  assert.deepEqual(plain(page.controller.getState()), { location: 'london', size: '300x250', broken: false, image: 'fail' }, 'unknown values fall back');
  for (const bad of [null, undefined, 'berlin', 1]) {
    assert.doesNotThrow(() => page.controller.setState(bad), String(bad));
  }
});

test('controller: getState returns a copy, and a setState that keeps the URL replays', () => {
  const page = start('');
  const s = page.controller.getState();
  s.location = 'berlin';
  assert.equal(page.controller.getState().location, 'london');
  const win = bannerWindow(true);
  frameOf(page).win = win;
  page.controller.setState({ location: 'london' });
  assert.equal(win.replays, 1);
  assert.deepEqual(page.loads, []);
});

test('controller: a page opened with ?broken=1 presses no city; any city click shows that city', () => {
  const page = start('?broken=1&size=300x600');
  assert.deepEqual(page.loads, ['300x600/?row=broken']);
  assert.deepEqual(pressedMap(page, 'location-switch'), ALL_FALSE_LOCATIONS);
  button(page, 'location-switch', 'London').click();
  assert.equal(frameOf(page).getAttribute('src'), '300x600/?row=en', 'London is not "already pressed" while broken');
  assert.equal(pressedMap(page, 'location-switch').London, 'true');
  assert.equal(page.history.calls.at(-1).url, '/?size=300x600');
});

test('controller: aria-pressed is always the string true or false, exactly one per group', () => {
  const page = start('');
  const sequence = [['size-switch', '728x90'], ['location-switch', 'Budapest'], ['size-switch', '300x600'], ['location-switch', 'Budapest'], ['location-switch', 'London']];
  for (const [id, label] of sequence) {
    button(page, id, label).click();
    for (const group of ['location-switch', 'size-switch']) {
      const values = Object.values(pressedMap(page, group));
      assert.ok(values.every((v) => v === 'true' || v === 'false'), `${group}: ${values}`);
      assert.equal(values.filter((v) => v === 'true').length, 1, `${group}: one pressed`);
    }
    assert.equal(pressedMap(page, id)[label], 'true');
  }
});

test('controller: every location and size is reachable in at most two clicks from the landing page', () => {
  const { manifestSource, listSizes } = require(path.join(ROOT, 'build', 'build.js'));
  const manifest = vm.createContext({});
  vm.runInContext(manifestSource(listSizes(ROOT)), manifest);
  const { Demo } = load();
  const sizes = Demo.sizeNames(manifest.DemoManifest);
  assert.ok(sizes.length >= 3);
  let combinations = 0;
  for (const loc of Demo.LOCATIONS) {
    for (const size of sizes) {
      for (const order of [['location', 'size'], ['size', 'location']]) {
        const page = start('', { sizes });
        let clicks = 0;
        for (const which of order) {
          const target = which === 'location' ? button(page, 'location-switch', loc.label) : button(page, 'size-switch', size);
          if (target.getAttribute('aria-pressed') !== 'true') {
            target.click();
            clicks += 1;
          }
        }
        assert.ok(clicks <= 2, `${loc.label} ${size}: ${clicks} clicks`);
        const expected = { location: loc.key, size, broken: false, image: 'none' };
        assert.deepEqual(plain(page.controller.getState()), expected, `${loc.label} ${size} (${order.join(' then ')})`);
        const dims = Demo.sizeDimensions(size);
        assertFrame(page, Demo.bannerUrl(expected, sizes), dims.width, dims.height);
        assert.equal(page.loads.length, clicks, 'one load per click');
      }
      combinations += 1;
    }
  }
  assert.equal(combinations, Demo.LOCATIONS.length * sizes.length);
});

test('controller: with no sizes from the manifest it shows no size buttons and still switches location', () => {
  const page = start('', { sizes: [] });
  assert.deepEqual(buttons(page, 'size-switch'), []);
  button(page, 'location-switch', 'Budapest').click();
  assertFrame(page, '300x250/?row=hu', 300, 250);
});

test('controller: it reads only its env, never window, document, location, history or Banner globals', () => {
  const page = start('?loc=berlin', { trapped: true });
  button(page, 'size-switch', '728x90').click();
  frameOf(page).win = bannerWindow(true);
  assert.equal(page.controller.replay(), 'replayed');
  page.controller.replay();
  frameOf(page).win = null;
  assert.equal(page.controller.replay(), 'reloaded');
  assertFrame(page, '728x90/?row=de', 728, 90);
});

test('controller: a page without one of its elements throws a TypeError naming the id', () => {
  for (const id of ['banner-frame', 'demo-controls', 'location-switch', 'size-switch', 'replay-button', 'demo-status']) {
    const { Demo } = load();
    const page = fakePage();
    const el = page.doc.getElementById(id);
    el.parentNode.removeChild(el);
    assert.throws(
      () => Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES }),
      (err) => err.name === 'TypeError' && err.message.includes(id), // a TypeError of the vm context
      id,
    );
  }
});

test('Demo.start: the page starts itself when demo.js loads in it, reading the globals then', () => {
  const page = fakePage(`${PAGE_URL}?loc=budapest`);
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout() { return 1; }, clearTimeout() {} }); // timers: feature 4's feed table
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.equal(page.doc.getElementById('demo-controls').hidden, false);
  assert.deepEqual(buttons(page, 'size-switch').map((b) => b.textContent.trim()), SIZES, 'sizes from the global DemoManifest');
  assert.equal(context.Demo.controller.getState().location, 'budapest');
  assert.deepEqual(page.loads, ['300x250/?row=hu']);
  button(page, 'location-switch', 'Berlin').click();
  assert.equal(page.history.calls.at(-1).url, '/?loc=berlin');
  assert.equal(page.history.length, 1);
});

test('Demo.start: no auto-start without a document or without the controls, and nothing throws', () => {
  assert.deepEqual(Object.keys(load()), ['Demo']);
  assert.equal(load().Demo.controller, undefined);
  const page = fakePage();
  const controls = page.doc.getElementById('demo-controls');
  controls.parentNode.removeChild(controls);
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location });
  assert.doesNotThrow(() => vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE }));
  assert.equal(context.Demo.controller, undefined);
  assert.deepEqual(page.loads, []);
  for (const document of [null, {}, { getElementById: 1 }]) {
    const odd = vm.createContext({ document });
    assert.doesNotThrow(() => vm.runInContext(read(SCRIPT_FILE), odd, { filename: SCRIPT_FILE }), JSON.stringify(document));
    assert.equal(odd.Demo.controller, undefined);
  }
});

test('Demo.start: a missing manifest still starts the page with London 300x250 and no size buttons', () => {
  const page = fakePage();
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout() { return 1; }, clearTimeout() {} }); // timers: feature 4's feed table
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.deepEqual(buttons(page, 'size-switch'), []);
  assert.deepEqual(plain(context.Demo.controller.getState()), DEFAULT_STATE);
});

// --- feed row table (milestone 3, feature 4) --------------------------------------------------
// Demo.rowTable(row) turns a feed row into the columns and cells of a one-row sheet table.
// Demo.readFeedRow(win) reads row 0 of the banner's dynamicContent once the banner has bound it
// (Banner.offerProblems is an array). Demo.createFeedTable(env) renders the table and, for each
// banner iframe it is told to watch, polls with env.setTimeout until that banner is ready.
// The controller tells it about every new iframe through env.onFrame. Rows come from the real
// src/shared/feed.js (run with row.js and a fake Enabler), so the fakes have the real shapes:
// plain objects, URL fields as { Url }, the selected row moved to index 0.

const FEED_FIELDS = [
  ['Origin_City', 'text'],
  ['Destination_City', 'text'],
  ['Headline', 'text'],
  ['Price_Text', 'text'],
  ['Travel_Period', 'text'],
  ['CTA', 'text'],
  ['Destination_Image', 'url'],
  ['Background_Color', 'text'],
  ['Exit_URL', 'url'],
  ['Badge', 'text'],
];
const FIELD_NAMES = FEED_FIELDS.map(([field]) => field);
const WAIT_TEXT = 'Waiting for the banner to read the feed…';
const TIMEOUT_TEXT = 'The banner did not report its feed row.';
const NO_ROW_TEXT = 'The banner has no feed row.';

// The dynamicContent real Enabler serves for a banner opened with ?row=<key>: row.js and feed.js
// run as the built banner runs them; the object passed to Enabler.setDevDynamicContent.
function realContent(key) {
  let content;
  const context = vm.createContext({
    Enabler: { setDevDynamicContent(dc) { content = dc; } },
    location: { search: key === undefined ? '' : `?row=${key}` },
  });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(ROOT, 'src', 'shared', name);
    vm.runInContext(read(file), context, { filename: file });
  }
  return content;
}

function realRow(key) {
  return realContent(key).Vela_Air_Offers[0];
}

// The banner window once main.js has run: Banner.offerProblems set, dynamicContent from Enabler.
function readyWindow(content, problems = []) {
  return {
    Banner: { offerProblems: problems, replay() { return true; } },
    dynamicContent: content,
  };
}

// setTimeout/clearTimeout on a fake clock; advance(ms) runs every timer due by then, in order.
function fakeTimers() {
  const t = { now: 0, queue: [], nextId: 1, calls: [] };
  t.setTimeout = function (fn, ms) {
    t.calls.push(ms);
    const id = t.nextId++;
    t.queue.push({ id, fn, at: t.now + (Number(ms) || 0) });
    return id;
  };
  t.clearTimeout = function (id) {
    t.queue = t.queue.filter((x) => x.id !== id);
  };
  t.advance = function (ms) {
    const end = t.now + ms;
    for (;;) {
      t.queue.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = t.queue[0];
      if (!next || next.at > end) {
        break;
      }
      t.queue.shift();
      t.now = next.at;
      next.fn();
    }
    t.now = end;
  };
  t.pending = () => t.queue.length;
  return t;
}

// The page with the feed table wired to the controller, as Demo.start wires it.
function startWithTable(search = '', options = {}) {
  const context = options.trapped ? loadTrappedWithHistory() : load();
  const page = fakePage(PAGE_URL + search);
  const timers = fakeTimers();
  const table = context.Demo.createFeedTable({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  const frames = [];
  const controller = context.Demo.createController({
    document: page.doc,
    history: page.history,
    location: page.location,
    sizes: SIZES,
    onFrame(frame) {
      frames.push(frame);
      table.watch(frame);
    },
  });
  return { Demo: context.Demo, controller, table, timers, frames, ...page };
}

// What the table shows: header texts, body cell texts and classes, the body cells' colspans.
function tableView(page) {
  const head = page.doc.getElementById('feed-row-head').children;
  const cells = page.doc.getElementById('feed-row-cells').children;
  return {
    head: head.map((c) => c.textContent),
    headTags: head.map((c) => c.tagName),
    scopes: head.map((c) => c.getAttribute('scope')),
    cells: cells.map((c) => c.textContent),
    cellTags: cells.map((c) => c.tagName),
    classes: cells.map((c) => c.getAttribute('class')),
    colspans: cells.map((c) => c.getAttribute('colspan')),
  };
}

function cellsOf(Demo, row) {
  return plain(Demo.rowTable(row)).cells;
}

function cellFor(Demo, row, field) {
  return cellsOf(Demo, row).find((c) => c.field === field);
}

test('Demo.FEED_FIELDS: the plan\'s ten fields in sheet order with their kinds, and the feed name', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.FEED_FIELDS), FEED_FIELDS.map(([field, kind]) => ({ field, kind })));
  assert.equal(Demo.FEED_NAME, 'Vela_Air_Offers');
  assert.ok(!FIELD_NAMES.includes('_id'), 'Studio\'s _id is not a sheet column');
});

test('Demo.FEED_FIELDS: every field is one the banner reads from the feed (src/shared/offer.js)', () => {
  const offer = read(path.join(ROOT, 'src', 'shared', 'offer.js'));
  for (const field of FIELD_NAMES) {
    assert.match(offer, new RegExp(`row\\.${field}\\b`), field);
  }
  assert.deepEqual(Object.keys(realRow('en')).filter((k) => k !== '_id'), FIELD_NAMES, 'the mock feed has the same fields in the same order');
});

test('Demo.rowTable: the London row as columns and cells in field order, URL fields as their Url, no _id', () => {
  const { Demo } = load();
  const table = plain(Demo.rowTable(realRow('en')));
  assert.deepEqual(Object.keys(table).sort(), ['cells', 'columns']);
  assert.deepEqual(table.columns, FIELD_NAMES);
  assert.deepEqual(table.cells.map((c) => c.field), FIELD_NAMES);
  assert.deepEqual(table.cells.map((c) => c.kind), FEED_FIELDS.map(([, kind]) => kind));
  assert.deepEqual(table.cells.map((c) => c.display), [
    'London',
    'Rome',
    'Rome is closer than you think',
    'from £39',
    'Travel Jan to Mar 2027',
    'Book now',
    'images/rome.svg',
    '#0B3D5C',
    'https://www.example.com/vela-air/offers/london-rome',
    'Last seats',
  ]);
  for (const cell of table.cells) {
    assert.deepEqual(Object.keys(cell).sort(), ['display', 'field', 'flag', 'kind', 'value'], cell.field);
    assert.equal(cell.flag, null, cell.field);
    assert.equal(cell.value, cell.display, cell.field);
  }
});

test('Demo.rowTable: Berlin keeps the German copy and the € price, and its empty Badge is a visible cell', () => {
  const { Demo } = load();
  const row = realRow('de');
  const cells = cellsOf(Demo, row);
  assert.equal(cells.length, 10, 'no column dropped');
  assert.equal(cellFor(Demo, row, 'Headline').display, 'Barcelona: Sonne, Strand und Tapas warten auf Sie');
  assert.equal(cellFor(Demo, row, 'Price_Text').display, 'ab 49 €');
  assert.equal(cellFor(Demo, row, 'Travel_Period').display, 'Reisezeitraum Januar bis März 2027');
  assert.deepEqual(cellFor(Demo, row, 'Badge'), { field: 'Badge', kind: 'text', value: '', display: '(empty)', flag: 'empty' });
});

test('Demo.rowTable: Budapest keeps ő, ű and the Ft price exactly', () => {
  const { Demo } = load();
  const row = realRow('hu');
  assert.equal(cellFor(Demo, row, 'Headline').display, 'Gyönyörű Lisszabon egy rövid repülőútra');
  assert.equal(cellFor(Demo, row, 'Price_Text').display, '19 990 Ft-tól');
  assert.equal(cellFor(Demo, row, 'Travel_Period').display, 'Utazás január–március 2027');
  assert.equal(cellFor(Demo, row, 'Destination_City').display, 'Lisszabon');
});

test('Demo.rowTable: the broken row shows its raw values, with blank and space-only cells flagged', () => {
  const { Demo } = load();
  const byField = Object.fromEntries(cellsOf(Demo, realRow('broken')).map((c) => [c.field, c]));
  assert.deepEqual(byField.Headline, { field: 'Headline', kind: 'text', value: '', display: '(empty)', flag: 'empty' });
  assert.deepEqual(byField.CTA, { field: 'CTA', kind: 'text', value: ' ', display: '(spaces only)', flag: 'spaces' });
  assert.deepEqual(byField.Exit_URL, { field: 'Exit_URL', kind: 'url', value: '', display: '(empty)', flag: 'empty' });
  assert.deepEqual(byField.Badge.flag, 'empty');
  // Values the validator rejects are shown as the sheet holds them; judging them is feature 5's job.
  assert.deepEqual(byField.Price_Text, { field: 'Price_Text', kind: 'text', value: '#N/A', display: '#N/A', flag: null });
  assert.deepEqual(byField.Background_Color, { field: 'Background_Color', kind: 'text', value: '#0B3D5', display: '#0B3D5', flag: null });
  assert.equal(byField.Destination_Image.display, 'images/paris.svg');
  assert.equal(byField.Origin_City.display, 'London');
});

test('Demo.rowTable: anything that is not a row gives ten empty cells and never throws', () => {
  const { Demo } = load();
  for (const bad of [null, undefined, [], ['x'], 'row', 42, true, () => {}]) {
    const table = plain(Demo.rowTable(bad));
    assert.deepEqual(table.columns, FIELD_NAMES, String(bad));
    assert.deepEqual(table.cells.map((c) => [c.field, c.value, c.display, c.flag]), FIELD_NAMES.map((f) => [f, '', '(empty)', 'empty']), String(bad));
  }
  assert.deepEqual(plain(Demo.rowTable()).columns, FIELD_NAMES);
});

test('Demo.rowTable: missing, null, numeric, nested and odd values each give a cell, never a missing column', () => {
  const { Demo } = load();
  const row = {
    Origin_City: 'London',
    Headline: null,
    Price_Text: 49,
    Travel_Period: { text: 'Jan' },
    CTA: ['Book'],
    Destination_Image: 'images/rome.svg', // a bare string where Studio has { Url }
    Background_Color: false,
    Exit_URL: { Url: { href: 'x' } },
    Badge: '\t \n',
    Extra_Field: 'ignored',
  };
  const byField = Object.fromEntries(cellsOf(Demo, row).map((c) => [c.field, c]));
  assert.deepEqual(Object.keys(byField), FIELD_NAMES, 'fixed columns, extra keys ignored');
  assert.deepEqual([byField.Destination_City.value, byField.Destination_City.flag], ['', 'empty'], 'missing field');
  assert.deepEqual([byField.Headline.value, byField.Headline.flag], ['', 'empty'], 'null');
  assert.deepEqual([byField.Price_Text.value, byField.Price_Text.display, byField.Price_Text.flag], ['49', '49', null], 'number as text');
  assert.deepEqual([byField.Background_Color.display, byField.Background_Color.flag], ['false', null], 'boolean as text');
  for (const field of ['Travel_Period', 'CTA', 'Destination_Image', 'Exit_URL']) {
    assert.deepEqual([byField[field].value, byField[field].display, byField[field].flag], ['', '(unreadable value)', 'unreadable'], field);
  }
  assert.deepEqual([byField.Badge.value, byField.Badge.display, byField.Badge.flag], ['\t \n', '(spaces only)', 'spaces']);
  const urls = Object.fromEntries(cellsOf(Demo, { Destination_Image: {}, Exit_URL: { Url: null } }).map((c) => [c.field, c]));
  assert.deepEqual([urls.Destination_Image.value, urls.Destination_Image.flag], ['', 'empty'], 'a URL object without Url');
  assert.deepEqual([urls.Exit_URL.value, urls.Exit_URL.flag], ['', 'empty'], 'Url null');
  assert.equal(cellFor(Demo, { Exit_URL: { Url: 7 } }, 'Exit_URL').display, '7');
  assert.equal(cellFor(Demo, { Exit_URL: null }, 'Exit_URL').flag, 'empty');
});

test('Demo.rowTable: values are shown whole and untrimmed; only own properties count', () => {
  const { Demo } = load();
  const long = `https://www.example.com/${'a'.repeat(500)}?q=1`;
  assert.equal(cellFor(Demo, { Exit_URL: { Url: long } }, 'Exit_URL').display, long, 'never shortened');
  assert.equal(cellFor(Demo, { Headline: '  Rome  ' }, 'Headline').display, '  Rome  ', 'not trimmed');
  const inherited = Object.create({ Headline: 'from the prototype', Exit_URL: { Url: 'https://x.example/' } });
  assert.equal(cellFor(Demo, inherited, 'Headline').flag, 'empty');
  assert.equal(cellFor(Demo, inherited, 'Exit_URL').flag, 'empty');
  const urlInherited = { Exit_URL: Object.create({ Url: 'https://x.example/' }) };
  assert.equal(cellFor(Demo, urlInherited, 'Exit_URL').flag, 'empty');
  assert.equal(cellFor(Demo, { Headline: '<b>x</b> & y' }, 'Headline').display, '<b>x</b> & y', 'markup is text');
});

test('Demo.rowTable reads only its argument, does not change it, and returns new objects each call', () => {
  const { Demo } = loadTrapped();
  const row = realRow('de');
  const before = JSON.stringify(row);
  Object.freeze(row);
  Object.freeze(row.Exit_URL);
  const a = Demo.rowTable(row);
  a.columns.push('x');
  a.cells[0].display = 'changed';
  const b = plain(Demo.rowTable(row));
  assert.deepEqual(b.columns, FIELD_NAMES);
  assert.equal(b.cells[0].display, 'Berlin');
  assert.equal(JSON.stringify(row), before);
  assert.deepEqual(plain(Demo.FEED_FIELDS).map((f) => f.field), FIELD_NAMES, 'the table is not changed through a result');
});

test('Demo.readFeedRow: null until the banner has bound its row, then row 0 of dynamicContent', () => {
  const { Demo } = loadTrapped();
  const content = realContent('hu');
  const notReady = [
    null,
    undefined,
    {}, // about:blank before the banner document
    { Banner: {} }, // banner scripts ran, Enabler not started
    { Banner: {}, dynamicContent: content }, // Enabler set dynamicContent, main.js not run yet
    { Banner: { offerProblems: undefined }, dynamicContent: content },
    { Banner: { offerProblems: 'x' }, dynamicContent: content },
    { Banner: null, dynamicContent: content },
    crossOriginWindow(),
    { get Banner() { throw new Error('boom'); } },
  ];
  for (const win of notReady) {
    assert.equal(Demo.readFeedRow(win), null);
  }
  const result = Demo.readFeedRow(readyWindow(content));
  assert.deepEqual(Object.keys(result), ['row']);
  assert.equal(result.row, content.Vela_Air_Offers[0], 'the same row object, row 0');
  assert.equal(result.row.Origin_City, 'Budapest');
  assert.equal(Demo.readFeedRow(readyWindow(realContent('broken'))).row.Price_Text, '#N/A', 'the broken row is row 0 when selected');
  for (const content2 of [undefined, null, {}, { Vela_Air_Offers: [] }, { Vela_Air_Offers: 'x' }, { Other_Feed: [{}] }]) {
    const r = Demo.readFeedRow(readyWindow(content2));
    assert.ok(r !== null, 'ready');
    assert.equal(r.row, undefined, JSON.stringify(content2));
  }
  const otherRealm = vm.runInNewContext('({ Banner: { offerProblems: [] }, dynamicContent: { Vela_Air_Offers: [{ Origin_City: "Berlin" }] } })');
  assert.equal(Demo.readFeedRow(otherRealm).row.Origin_City, 'Berlin', 'arrays from the iframe\'s realm count');
});

test('demo/index.html: the feed table is hidden markup after the banner, with a caption, header row and body row', () => {
  const html = read(HTML_FILE);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const m = /<section\b([^>]*)>([\s\S]*?)<\/section>/g;
  const sections = [...main.matchAll(m)];
  assert.equal(sections.length, 4, 'controls, stage, problems (feature 5), feed row');
  const feed = sections[3];
  const a = Object.fromEntries(htmlAttrs(feed[1]));
  assert.equal(a.id, 'feed-row');
  assert.equal(a.class, 'feed');
  assert.ok('hidden' in a, 'hidden until the script shows it');
  assert.ok(a['aria-label'] && a['aria-label'].trim() !== '');
  assert.ok(main.indexOf('<iframe') < main.indexOf('id="feed-row"'), 'after the banner');
  const inner = feed[2];
  assert.match(inner, /<p class="feed-note">[^<]*ad server[^<]*<\/p>/, 'one line on what the row stands for');
  assert.match(inner, /<div class="feed-table-wrap" role="region" aria-labelledby="feed-row-caption" tabindex="0">\s*<table class="feed-table">\s*<caption id="feed-row-caption">[^<]+<\/caption>\s*<thead><tr id="feed-row-head"><\/tr><\/thead>\s*<tbody><tr id="feed-row-cells"><\/tr><\/tbody>\s*<\/table>\s*<\/div>/);
  for (const field of FIELD_NAMES) {
    assert.ok(!html.includes(field), `${field} comes from Demo.FEED_FIELDS, not the markup`);
  }
  assert.doesNotMatch(inner, /aria-live/, 'the table is not a live region');
});

test('demo/demo.css: the feed table scrolls sideways inside its wrapper and flags blank cells', () => {
  const css = read(STYLE_FILE);
  assert.match(css, /\.feed-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /\.feed-table-wrap:focus-visible/);
  assert.match(css, /\.feed-table\s+th\b/);
  assert.match(css, /\.is-flagged\b/);
  assert.match(css, /\.is-url\b/);
});

test('Demo.createFeedTable: renders the header from FEED_FIELDS, shows the section and a waiting row', () => {
  const { Demo } = load();
  const page = fakePage();
  const timers = fakeTimers();
  const table = Demo.createFeedTable({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  assert.deepEqual(Object.keys(table).sort(), ['watch']);
  assert.equal(page.doc.getElementById('feed-row').hidden, false);
  const view = tableView(page);
  assert.deepEqual(view.head, FIELD_NAMES);
  assert.deepEqual(view.headTags, FIELD_NAMES.map(() => 'TH'));
  assert.deepEqual(view.scopes, FIELD_NAMES.map(() => 'col'));
  assert.deepEqual(view.cells, [WAIT_TEXT]);
  assert.deepEqual(view.cellTags, ['TD']);
  assert.deepEqual(view.colspans, ['10']);
  assert.deepEqual(view.classes, ['feed-wait']);
  assert.equal(timers.pending(), 0, 'no polling before watch');
});

test('Demo.createFeedTable: a page without one of its elements throws a TypeError naming the id', () => {
  for (const id of ['feed-row', 'feed-row-head', 'feed-row-cells']) {
    const { Demo } = load();
    const page = fakePage();
    const el = page.doc.getElementById(id);
    el.parentNode.removeChild(el);
    const timers = fakeTimers();
    assert.throws(
      () => Demo.createFeedTable({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }),
      (err) => err.name === 'TypeError' && err.message.includes(id),
      id,
    );
  }
});

test('feed table: waits through the real start-up stages and shows the row once Banner.offerProblems is set', () => {
  const page = startWithTable('?loc=berlin');
  const frame = frameOf(page);
  assert.deepEqual(page.frames, [frame], 'told about the new iframe once');
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT]);
  const content = realContent('de');
  const stages = [null, {}, { Banner: {} }, { Banner: {}, dynamicContent: content }];
  for (const win of stages) {
    frame.win = win;
    page.timers.advance(page.Demo.FEED_POLL_MS);
    assert.deepEqual(tableView(page).cells, [WAIT_TEXT], JSON.stringify(win && Object.keys(win)));
  }
  frame.win = readyWindow(content);
  page.timers.advance(page.Demo.FEED_POLL_MS);
  const view = tableView(page);
  assert.deepEqual(view.head, FIELD_NAMES, 'header unchanged');
  assert.deepEqual(view.cellTags, FIELD_NAMES.map(() => 'TD'));
  assert.deepEqual(view.cells, cellsOf(page.Demo, content.Vela_Air_Offers[0]).map((c) => c.display));
  assert.equal(view.cells[3], 'ab 49 €');
  assert.equal(view.cells[9], '(empty)', 'Berlin has no badge: an empty cell, not a missing one');
  assert.deepEqual(view.colspans, FIELD_NAMES.map(() => null));
  assert.equal(page.timers.pending(), 0, 'polling stops once the row is shown');
});

test('feed table: polls every FEED_POLL_MS, reading contentWindow afresh each time', () => {
  const page = startWithTable('');
  const frame = frameOf(page);
  assert.equal(page.Demo.FEED_POLL_MS, 250);
  assert.equal(page.Demo.FEED_TIMEOUT_MS, 15000);
  page.timers.advance(1000);
  assert.ok(page.timers.calls.length >= 4 && page.timers.calls.every((ms) => ms === 250), 'setTimeout(fn, 250) each time');
  frame.win = {}; // the window object changes as the frame navigates
  page.timers.advance(250);
  frame.win = readyWindow(realContent('en'));
  page.timers.advance(249);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT], 'not before the next poll');
  page.timers.advance(1);
  assert.equal(tableView(page).cells[0], 'London');
});

test('feed table: classes mark URL cells and flagged cells; the broken row shows its blanks', () => {
  const page = startWithTable('?broken=1');
  frameOf(page).win = readyWindow(realContent('broken'), [{ field: 'headline' }]);
  page.timers.advance(250);
  const view = tableView(page);
  const byField = Object.fromEntries(FIELD_NAMES.map((f, i) => [f, { text: view.cells[i], cls: view.classes[i] }]));
  assert.deepEqual(byField.Headline, { text: '(empty)', cls: 'feed-cell is-flagged' });
  assert.deepEqual(byField.CTA, { text: '(spaces only)', cls: 'feed-cell is-flagged' });
  assert.deepEqual(byField.Exit_URL, { text: '(empty)', cls: 'feed-cell is-url is-flagged' });
  assert.deepEqual(byField.Destination_Image, { text: 'images/paris.svg', cls: 'feed-cell is-url' });
  assert.deepEqual(byField.Price_Text, { text: '#N/A', cls: 'feed-cell' });
  assert.deepEqual(byField.Background_Color, { text: '#0B3D5', cls: 'feed-cell' });
});

test('feed table: a location or size switch clears the table and shows the new banner\'s row', () => {
  const page = startWithTable('');
  const london = frameOf(page);
  london.win = readyWindow(realContent('en'));
  page.timers.advance(250);
  assert.equal(tableView(page).cells[0], 'London');
  button(page, 'location-switch', 'Budapest').click();
  const budapest = frameOf(page);
  assert.notEqual(budapest, london);
  assert.deepEqual(page.frames, [london, budapest]);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT], 'the old row is gone at once');
  budapest.win = readyWindow(realContent('hu'));
  page.timers.advance(250);
  assert.equal(tableView(page).cells[2], 'Gyönyörű Lisszabon egy rövid repülőútra');
  assert.equal(tableView(page).cells[3], '19 990 Ft-tól');
  button(page, 'size-switch', '728x90').click();
  assert.equal(page.frames.length, 3);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT], 'a size switch reloads the banner too');
  frameOf(page).win = readyWindow(realContent('hu'));
  page.timers.advance(250);
  assert.equal(tableView(page).cells[0], 'Budapest');
  assert.equal(page.timers.pending(), 0);
});

test('feed table: a read for an older iframe never overwrites the table after a newer switch', () => {
  const page = startWithTable('');
  const london = frameOf(page);
  button(page, 'location-switch', 'Berlin').click();
  const berlin = frameOf(page);
  london.win = readyWindow(realContent('en')); // the old banner gets ready late (it is detached anyway)
  page.timers.advance(250);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT]);
  assert.equal(page.timers.pending(), 1, 'one poll running: the old one was cancelled');
  berlin.win = readyWindow(realContent('de'));
  page.timers.advance(250);
  assert.equal(tableView(page).cells[0], 'Berlin');
});

test('feed table: watch drops the previous watch even when both iframes are still in the page', () => {
  const { Demo } = load();
  const page = fakePage();
  const timers = fakeTimers();
  const table = Demo.createFeedTable({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  const a = page.doc.createElement('iframe');
  const b = page.doc.createElement('iframe');
  page.doc.body.appendChild(a);
  page.doc.body.appendChild(b);
  const watch = table.watch; // called detached, as an onFrame callback is
  watch(a);
  watch(b);
  a.win = readyWindow(realContent('en'));
  timers.advance(5000);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT], 'a is stale');
  b.win = readyWindow(realContent('hu'));
  timers.advance(250);
  assert.equal(tableView(page).cells[0], 'Budapest');
  watch(a);
  assert.equal(tableView(page).cells[0], 'London', 'a frame that is already ready is shown at once, with no timer');
  assert.equal(timers.pending(), 0);
});

test('feed table: gives up after FEED_TIMEOUT_MS with a message, and handles a ready banner with no row', () => {
  const page = startWithTable('');
  frameOf(page).win = crossOriginWindow();
  page.timers.advance(14999);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT]);
  page.timers.advance(1);
  assert.deepEqual(tableView(page).cells, [TIMEOUT_TEXT]);
  assert.deepEqual(tableView(page).colspans, ['10']);
  assert.deepEqual(tableView(page).classes, ['feed-wait']);
  assert.equal(page.timers.pending(), 0, 'stopped');
  page.timers.advance(60000);
  assert.deepEqual(tableView(page).cells, [TIMEOUT_TEXT]);
  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT], 'a switch starts again');
  frameOf(page).win = readyWindow(undefined);
  page.timers.advance(250);
  assert.deepEqual(tableView(page).cells, [NO_ROW_TEXT]);
  assert.equal(page.timers.pending(), 0);
});

test('controller: onFrame is called once for every banner iframe, never for a replay in place', () => {
  const page = startWithTable('');
  assert.deepEqual(page.frames, [frameOf(page)], 'the landing iframe, not reloaded, once');
  page.controller.setState({ location: 'berlin' });
  assert.equal(page.frames.length, 2);
  assert.equal(page.frames[1], frameOf(page));
  frameOf(page).win = bannerWindow(true);
  page.controller.replay();
  button(page, 'location-switch', 'Berlin').click(); // pressed: replays
  assert.equal(page.frames.length, 2, 'Banner.replay keeps the iframe: no new watch');
  frameOf(page).win = bannerWindow(false);
  assert.equal(page.controller.replay(), 'reloaded');
  assert.equal(page.frames.length, 3, 'a replay that reloads gives a new iframe');
  assert.equal(page.frames[2], frameOf(page));
  const opened = startWithTable('?loc=budapest&size=300x600');
  assert.deepEqual(opened.frames, [frameOf(opened)], 'a pasted address: one load, one call');
  assert.equal(frameOf(opened).getAttribute('src'), '300x600/?row=hu');
});

test('controller: onFrame is optional and anything but a function is ignored', () => {
  for (const onFrame of [undefined, null, 'x', {}]) {
    const { Demo } = load();
    const page = fakePage();
    const controller = Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES, onFrame });
    assert.doesNotThrow(() => button(page, 'location-switch', 'Berlin').click(), String(onFrame));
    assert.equal(controller.getState().location, 'berlin');
  }
});

test('feed table: reads only its env, never window, document, timers or Banner globals', () => {
  const context = loadTrappedWithHistory();
  for (const name of ['setTimeout', 'clearTimeout', 'dynamicContent']) {
    Object.defineProperty(context, name, {
      get() {
        throw new Error(`read the page global ${name}`);
      },
    });
  }
  const page = fakePage(`${PAGE_URL}?loc=budapest`);
  const timers = fakeTimers();
  const table = context.Demo.createFeedTable({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  context.Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES, onFrame: table.watch });
  frameOf(page).win = readyWindow(realContent('hu'));
  timers.advance(250);
  assert.equal(tableView(page).cells[0], 'Budapest');
});

test('Demo.start: wires the feed table to the controller with the page\'s timers', () => {
  const page = fakePage(`${PAGE_URL}?loc=budapest`);
  const timers = fakeTimers();
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.equal(page.doc.getElementById('feed-row').hidden, false);
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT]);
  frameOf(page).win = readyWindow(realContent('hu'));
  timers.advance(250);
  assert.equal(tableView(page).cells[3], '19 990 Ft-tól');
  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(tableView(page).cells, [WAIT_TEXT]);
  frameOf(page).win = readyWindow(realContent('de'));
  timers.advance(250);
  assert.equal(tableView(page).cells[3], 'ab 49 €');
  assert.deepEqual(Object.keys(context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout']);
});

// --- broken row and problems (milestone 3, feature 5) ------------------------------------------
// Demo.describeProblems(offerProblems, fitProblems, imageFailed) turns what the banner reports into
// short plain-English lines. Demo.readProblems(win) reads the report from a banner window once the
// banner is revealed (#banner has the class is-ready). Demo.createProblemList(env) shows the lines
// beside the banner and, like the feed table, polls each new banner iframe. The controller gains a
// "Broken row" toggle in #row-switch. The problem arrays come from the real src/shared/offer.js and
// validate.js run on the real mock feed, so the fakes have the real shapes (plain objects, the
// value as readOffer trimmed it, the default that was used).

const NO_PROBLEMS = 'No problems: the row is complete, the image loaded and every text fits.';
const IMAGE_LINE = 'The image did not load, so the banner is shown without it.';
const PROBLEMS_WAIT = 'Waiting for the banner…';
const PROBLEMS_TIMEOUT = 'The banner did not report what it fixed.';
const BROKEN_LINES = [
  'Headline was blank, so “Low fares across Europe” is used instead.',
  'Price “#N/A” could not be used, so no price is shown.',
  'Button text was blank, so “Book now” is used instead.',
  'Background colour “#0B3D5” could not be used, so “#1C2B36” is used instead.',
  'Click-through URL was blank, so “https://www.example.com/vela-air/” is used instead.',
];

// The real validator, loaded as the banner loads it.
function realBanner() {
  const context = vm.createContext({});
  for (const name of ['offer.js', 'validate.js']) {
    const file = path.join(ROOT, 'src', 'shared', name);
    vm.runInContext(read(file), context, { filename: file });
  }
  return context.Banner;
}

// Banner.offerProblems as main.js sets it for a banner opened with ?row=<key>.
function realProblems(key) {
  const Banner = realBanner();
  return Banner.validateOffer(Banner.readOffer(realContent(key))).problems;
}

// The #banner root of a banner document: only getAttribute('class') is used.
function bannerRoot(classes) {
  return { id: 'banner', getAttribute(name) { return name === 'class' ? classes : null; } };
}

// A banner window after main.js has run and the preload has finished: Banner.offerProblems and
// fitProblems set, #banner carries "banner is-ready" (plus "no-image" when the image failed).
// Measured in Chrome: the broken row in every size reports the five problems, [] fit problems and
// "banner no-image is-ready"; en, de, hu report [] and [] and "banner is-ready".
function doneWindow(key, options = {}) {
  const content = realContent(key);
  const classes = options.classes !== undefined ? options.classes : key === 'broken' ? 'banner no-image is-ready' : 'banner is-ready';
  return {
    Banner: {
      offerProblems: options.offerProblems !== undefined ? options.offerProblems : realProblems(key),
      fitProblems: options.fitProblems !== undefined ? options.fitProblems : [],
      replay() { return true; },
    },
    dynamicContent: content,
    document: { getElementById(id) { return id === 'banner' ? bannerRoot(classes) : null; } },
  };
}

function texts(lines) {
  return plain(lines).map((l) => l.text);
}

// The page with the feed table and the problem list wired to the controller, as Demo.start wires them.
function startWithProblems(search = '', options = {}) {
  const context = options.trapped ? loadTrappedWithHistory() : load();
  const page = fakePage(PAGE_URL + search);
  const timers = fakeTimers();
  const env = { document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout };
  const table = context.Demo.createFeedTable(env);
  const problems = context.Demo.createProblemList(env);
  const frames = [];
  const controller = context.Demo.createController({
    document: page.doc,
    history: page.history,
    location: page.location,
    sizes: SIZES,
    onFrame(frame) {
      frames.push(frame);
      table.watch(frame);
      problems.watch(frame);
    },
  });
  return { Demo: context.Demo, controller, table, problems, timers, frames, ...page };
}

// What the list shows: each item's text and class.
function problemView(page) {
  const items = page.doc.getElementById('problems-list').children;
  return {
    texts: items.map((li) => li.textContent),
    tags: items.map((li) => li.tagName),
    classes: items.map((li) => li.getAttribute('class')),
  };
}

test('the real broken row reports the five measured feed problems, and en, de, hu report none', () => {
  assert.deepEqual(plain(realProblems('broken')), [
    { field: 'headline', reason: 'empty', value: '', used: 'Low fares across Europe' },
    { field: 'priceText', reason: 'invalid', value: '#N/A', used: '' },
    { field: 'cta', reason: 'empty', value: '', used: 'Book now' },
    { field: 'backgroundColor', reason: 'invalid', value: '#0B3D5', used: '#1C2B36' },
    { field: 'exitUrl', reason: 'empty', value: '', used: 'https://www.example.com/vela-air/' },
  ], 'the image path images/paris.svg is well formed: its failure shows only as the no-image class');
  for (const key of ['en', 'de', 'hu']) {
    assert.deepEqual(plain(realProblems(key)), [], key);
  }
});

test('Demo.describeProblems: the broken row gives one line per feed problem, then the missing image', () => {
  const { Demo } = load();
  const lines = plain(Demo.describeProblems(realProblems('broken'), [], true));
  assert.deepEqual(lines.map((l) => l.text), BROKEN_LINES.concat([IMAGE_LINE]));
  assert.deepEqual(lines.map((l) => l.kind), ['feed', 'feed', 'feed', 'feed', 'feed', 'image']);
  assert.deepEqual(lines.map((l) => l.field), ['headline', 'priceText', 'cta', 'backgroundColor', 'exitUrl', 'imageUrl']);
  for (const line of lines) {
    assert.deepEqual(Object.keys(line), ['kind', 'field', 'text']);
  }
});

test('Demo.describeProblems: nothing to report gives the one clean line', () => {
  const { Demo } = load();
  const ok = [{ kind: 'ok', field: null, text: NO_PROBLEMS }];
  assert.deepEqual(plain(Demo.describeProblems([], [], false)), ok);
  assert.deepEqual(plain(Demo.describeProblems(realProblems('en'), [], false)), ok);
  for (const flag of [undefined, null, 1, 'true', {}]) {
    assert.deepEqual(plain(Demo.describeProblems([], [], flag)), ok, `imageFailed ${String(flag)}: only true counts`);
  }
  assert.deepEqual(plain(Demo.describeProblems()), ok, 'no arguments');
});

test('Demo.describeProblems: a label and a plain line for every field the validator reports', () => {
  const { Demo } = load();
  const Banner = realBanner();
  const all = Banner.validateOffer({ badge: 5 }).problems;
  assert.deepEqual(texts(Demo.describeProblems(all, [], true)), [
    'Origin city was blank, so the route is not shown.',
    'Destination city was blank, so the route is not shown.',
    'Headline was blank, so “Low fares across Europe” is used instead.',
    'Price was blank, so no price is shown.',
    'Travel period was blank, so no travel dates are shown.',
    'Button text was blank, so “Book now” is used instead.',
    'Image URL was blank, so the banner is shown without an image.',
    'Background colour was blank, so “#1C2B36” is used instead.',
    'Click-through URL was blank, so “https://www.example.com/vela-air/” is used instead.',
    'Badge “5” could not be used, so no badge is shown.',
  ], 'an imageUrl problem already says the image is missing: no second image line');
  const bad = Banner.validateOffer({
    originCity: 'London', destinationCity: 'Paris', headline: '#REF!', priceText: '€9', travelPeriod: 'null',
    cta: 'Go', imageUrl: 'javascript:alert(1)', backgroundColor: '#FFFFFF', exitUrl: 'ftp://x', badge: '#N/A',
  }).problems;
  assert.deepEqual(texts(Demo.describeProblems(bad, [], false)), [
    'Headline “#REF!” could not be used, so “Low fares across Europe” is used instead.',
    'Travel period “null” could not be used, so no travel dates are shown.',
    'Image URL “javascript:alert(1)” could not be used, so the banner is shown without an image.',
    'Background colour “#FFFFFF” could not be used, so “#1C2B36” is used instead.',
    'Click-through URL “ftp://x” could not be used, so “https://www.example.com/vela-air/” is used instead.',
    'Badge “#N/A” could not be used, so no badge is shown.',
  ]);
});

test('Demo.describeProblems: an unpaired city names the missing partner', () => {
  const { Demo } = load();
  const Banner = realBanner();
  const offer = { originCity: 'London', destinationCity: ' ', headline: 'H', priceText: 'P', travelPeriod: 'T', cta: 'C', imageUrl: 'a.svg', backgroundColor: '#000000', exitUrl: 'https://a.b/' };
  assert.deepEqual(texts(Demo.describeProblems(Banner.validateOffer(offer).problems, [], false)), [
    'Origin city “London” has no destination city to go with it, so the route is not shown.',
    'Destination city was blank, so the route is not shown.',
  ]);
  offer.originCity = '';
  offer.destinationCity = 'Paris';
  assert.deepEqual(texts(Demo.describeProblems(Banner.validateOffer(offer).problems, [], false)), [
    'Origin city was blank, so the route is not shown.',
    'Destination city “Paris” has no origin city to go with it, so the route is not shown.',
  ]);
  assert.deepEqual(texts(Demo.describeProblems([{ field: 'headline', reason: 'unpaired', value: 'x', used: '' }], [], false)), [
    'Headline “x” has nothing to go with it, so it is left out.',
  ], 'unpaired on another field: a generic partner phrase');
});

test('Demo.describeProblems: text that does not fit, in the fit.js shapes', () => {
  const { Demo } = load();
  const lines = plain(Demo.describeProblems([], [
    { field: 'headline', reason: 'overflow', size: 14 },
    { field: 'priceText', reason: 'overflow', size: 12.5 },
    { field: 'cta', reason: 'overflow', size: null },
    { field: 'travelPeriod', reason: 'limits', size: null },
    { field: 'route', reason: 'overflow', size: 10 },
    { field: 'headline', reason: 'squeezed', size: 9 },
  ], false));
  assert.deepEqual(lines.map((l) => l.text), [
    'Headline is too long for its space, so it is shown at its smallest size (14 px) and may be cut off.',
    'Price is too long for its space, so it is shown at its smallest size (12.5 px) and may be cut off.',
    'Button text is too long for its space, so it is shown at its smallest size and may be cut off.',
    'Travel period has broken size settings in the template, so it was not resized.',
    'Field “route” is too long for its space, so it is shown at its smallest size (10 px) and may be cut off.',
    'Headline could not be fitted to its space.',
  ]);
  assert.ok(lines.every((l) => l.kind === 'fit'));
  assert.deepEqual(lines.map((l) => l.field), ['headline', 'priceText', 'cta', 'travelPeriod', 'route', 'headline']);
  const mixed = texts(Demo.describeProblems(realProblems('broken').slice(0, 1), [{ field: 'headline', reason: 'overflow', size: 14 }], true));
  assert.deepEqual(mixed, [BROKEN_LINES[0], IMAGE_LINE, 'Headline is too long for its space, so it is shown at its smallest size (14 px) and may be cut off.'], 'order: feed, image, fit');
});

test('Demo.describeProblems: values are shortened and tidied for display only', () => {
  const { Demo } = load();
  assert.equal(Demo.PROBLEM_VALUE_MAX, 40);
  const long = 'x'.repeat(100);
  const problems = [{ field: 'headline', reason: 'invalid', value: long, used: 'A\n\n  b\tc' }];
  assert.equal(Demo.describeProblems(problems, [], false)[0].text, `Headline “${'x'.repeat(39)}…” could not be used, so “A b c” is used instead.`);
  assert.equal(problems[0].value, long, 'the input is not changed');
  const exactly = 'y'.repeat(40);
  assert.equal(Demo.describeProblems([{ field: 'cta', reason: 'invalid', value: exactly, used: '' }], [], false)[0].text, `Button text “${exactly}” could not be used, so it is left out.`, '40 characters are kept whole');
  const emoji = 'a'.repeat(38) + '😀😀';
  const cut = Demo.describeProblems([{ field: 'cta', reason: 'invalid', value: emoji, used: '' }], [], false)[0].text;
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut) && !/(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(cut), 'a surrogate pair is never split');
  const odd = [
    { field: 'badge', reason: 'invalid', value: 5, used: '' },
    { field: 'badge', reason: 'invalid', value: true, used: '' },
    { field: 'badge', reason: 'invalid', value: { a: 1 }, used: '' },
    { field: 'badge', reason: 'invalid', value: [1, 2], used: '' },
    { field: 'badge', reason: 'invalid', value: '   ', used: '' },
    { field: 'badge', reason: 'invalid', value: NaN, used: '' },
    { field: 'headline', reason: 'invalid', value: 'x', used: 7 },
    { field: 'headline', reason: 'invalid', value: 'x', used: { toString() { throw new Error('boom'); } } },
  ];
  assert.deepEqual(texts(Demo.describeProblems(odd, [], false)), [
    'Badge “5” could not be used, so no badge is shown.',
    'Badge “true” could not be used, so no badge is shown.',
    'Badge could not be used, so no badge is shown.',
    'Badge could not be used, so no badge is shown.',
    'Badge could not be used, so no badge is shown.',
    'Badge could not be used, so no badge is shown.',
    'Headline “x” could not be used, so “7” is used instead.',
    'Headline “x” could not be used, so it is left out.',
  ]);
  const markup = texts(Demo.describeProblems([{ field: 'headline', reason: 'invalid', value: '<b>&amp;</b>', used: '' }], [], false));
  assert.deepEqual(markup, ['Headline “<b>&amp;</b>” could not be used, so it is left out.'], 'nothing is escaped: the page renders with textContent');
});

test('Demo.describeProblems: malformed and hostile input never throws and always gives lines of text', () => {
  const { Demo } = load();
  const revocable = Proxy.revocable([], {});
  revocable.revoke();
  const throwingList = new Proxy([{ field: 'headline', reason: 'empty' }], { get(t, k) { if (k === '0') { throw new Error('boom'); } return t[k]; } });
  const inputs = [
    undefined, null, 0, 'headline', {}, { length: 2, 0: {} }, [null, undefined, 1, 'x', [], () => 1],
    [{ get field() { throw new Error('boom'); }, reason: 'empty' }],
    [{ field: '__proto__', reason: 'constructor' }, { field: 'constructor', reason: 'toString' }, { field: 'hasOwnProperty', reason: 'empty' }],
    [{ field: 7, reason: 'empty' }, { field: '', reason: 'empty' }, { field: 'headline' }, { reason: 'invalid', value: 'v' }],
    throwingList, revocable.proxy, new Array(3),
  ];
  for (const offer of inputs) {
    for (const fit of inputs) {
      let lines;
      assert.doesNotThrow(() => { lines = Demo.describeProblems(offer, fit, true); });
      assert.ok(Array.isArray(lines) && lines.length >= 1);
      for (const line of lines) {
        assert.ok(['feed', 'fit', 'image', 'ok'].includes(line.kind));
        assert.equal(typeof line.text, 'string');
        assert.ok(line.text.length > 0 && line.text.length < 400);
        assert.ok(line.field === null || typeof line.field === 'string');
      }
    }
  }
  assert.deepEqual(texts(Demo.describeProblems([{ field: '__proto__', reason: 'empty', used: '' }, { field: 7, reason: 'empty', used: '' }, { field: '', reason: 'empty' }, { reason: 'mystery', value: 'v' }], [], false)), [
    'Field “__proto__” was blank, so it is left out.',
    'A field was blank, so it is left out.',
    'A field was blank, so it is left out.',
    'A field “v” could not be used, so it is left out.',
  ], 'unknown fields are named as given, never looked up on an object; unknown reasons read as "could not be used"');
  assert.deepEqual(texts(Demo.describeProblems([null, 'x', 3], [undefined], false)), [NO_PROBLEMS], 'entries that are not objects are skipped');
});

test('Demo.describeProblems is pure: reads only its arguments, does not change them, works across realms', () => {
  const { Demo } = loadTrapped();
  const problems = realProblems('broken');
  const before = JSON.stringify(problems);
  const fit = [{ field: 'headline', reason: 'overflow', size: 14 }];
  const a = Demo.describeProblems(problems, fit, true);
  assert.equal(JSON.stringify(problems), before);
  assert.deepEqual(fit, [{ field: 'headline', reason: 'overflow', size: 14 }]);
  const b = Demo.describeProblems(problems, fit, true);
  assert.notEqual(a, b, 'a new array each call');
  assert.notEqual(a[0], b[0], 'new line objects each call');
  const otherRealm = vm.runInNewContext('[{ field: "headline", reason: "empty", value: "", used: "Low fares across Europe" }]');
  assert.deepEqual(texts(Demo.describeProblems(otherRealm, vm.runInNewContext('[]'), false)), [BROKEN_LINES[0]], 'arrays from the iframe\'s realm count');
});

test('Demo.PROBLEM_FIELDS: a label for every offer key the validator can report, in offer order', () => {
  const { Demo } = load();
  const keys = plain(Demo.PROBLEM_FIELDS).map((f) => f.key);
  assert.deepEqual(keys, ['originCity', 'destinationCity', 'headline', 'priceText', 'travelPeriod', 'cta', 'imageUrl', 'backgroundColor', 'exitUrl', 'badge']);
  for (const entry of Demo.PROBLEM_FIELDS) {
    assert.equal(typeof entry.label, 'string');
    assert.ok(entry.label.length > 0);
    assert.equal(typeof entry.dropped, 'string', `${entry.key}: what the banner does when it leaves the value out`);
  }
  const validator = read(path.join(ROOT, 'src', 'shared', 'validate.js'));
  for (const key of keys) {
    assert.ok(validator.includes(`'${key}'`) || validator.includes(`.${key}`), `${key} is a key validate.js knows`);
  }
});

test('Demo.readProblems: null until the banner is revealed, then its report', () => {
  const { Demo } = loadTrapped();
  const problems = realProblems('broken');
  const notReady = [
    null,
    undefined,
    {},
    { Banner: {} },
    { Banner: { offerProblems: undefined }, document: { getElementById: () => bannerRoot('banner is-ready') } },
    { Banner: { offerProblems: problems } }, // no document
    { Banner: { offerProblems: problems }, document: { getElementById: () => null } }, // about:blank
    { Banner: { offerProblems: problems }, document: { getElementById: () => bannerRoot('banner') } }, // bound, image still loading
    { Banner: { offerProblems: problems }, document: { getElementById: () => bannerRoot('banner no-image') } },
    { Banner: { offerProblems: problems }, document: { getElementById: () => bannerRoot(null) } },
    { Banner: { offerProblems: problems }, document: { getElementById: () => bannerRoot('banner not-is-ready') } },
    { Banner: { offerProblems: problems }, get document() { throw new Error('SecurityError'); } },
    { Banner: { offerProblems: problems }, document: { getElementById() { throw new Error('boom'); } } },
    crossOriginWindow(),
  ];
  for (const win of notReady) {
    assert.equal(Demo.readProblems(win), null);
  }
  const broken = doneWindow('broken');
  const r = Demo.readProblems(broken);
  assert.deepEqual(Object.keys(r), ['offerProblems', 'fitProblems', 'imageFailed']);
  assert.equal(r.offerProblems, broken.Banner.offerProblems, 'the banner\'s own arrays');
  assert.equal(r.fitProblems, broken.Banner.fitProblems);
  assert.equal(r.imageFailed, true);
  assert.equal(Demo.readProblems(doneWindow('en')).imageFailed, false);
  assert.equal(Demo.readProblems(doneWindow('en', { classes: '  is-ready\tbanner ' })).imageFailed, false, 'class tokens in any order and spacing');
  assert.equal(Demo.readProblems(doneWindow('en', { classes: 'no-image banner is-ready' })).imageFailed, true);
  for (const fit of [undefined, null, 'x', {}]) {
    const win = doneWindow('en');
    win.Banner.fitProblems = fit;
    assert.deepEqual(plain(Demo.readProblems(win).fitProblems), [], `fitProblems ${String(fit)} reads as []`);
  }
  const otherRealm = vm.runInNewContext('({ Banner: { offerProblems: [], fitProblems: [] }, document: { getElementById: function () { return { getAttribute: function () { return "banner is-ready"; } }; } } })');
  assert.deepEqual(plain(Demo.readProblems(otherRealm)), { offerProblems: [], fitProblems: [], imageFailed: false });
});

test('demo/index.html: the problem list is a hidden, labelled section between the banner and the feed table', () => {
  const html = read(HTML_FILE);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const sections = [...main.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)];
  assert.equal(sections.length, 4, 'controls, stage, problems, feed row');
  const section = sections[2];
  const a = Object.fromEntries(htmlAttrs(section[1]));
  assert.equal(a.id, 'problems');
  assert.equal(a.class, 'problems');
  assert.equal(a['aria-labelledby'], 'problems-heading');
  assert.ok('hidden' in a, 'hidden until the script shows it');
  assert.ok(main.indexOf('<iframe') < main.indexOf('id="problems"') && main.indexOf('id="problems"') < main.indexOf('id="feed-row"'));
  const inner = section[2];
  assert.match(inner, /^\s*<h2 id="problems-heading">What the banner fixed<\/h2>\s*<p class="problems-note">[^<]+<\/p>\s*<ul id="problems-list" class="problems-list" aria-live="polite"><\/ul>\s*(?:<div id="timings"[^>]*>[\s\S]*?<\/div>\s*)?$/, 'heading, note, list, then only the feature 11 #timings block');
  const note = /<p class="problems-note">([^<]+)<\/p>/.exec(inner)[1];
  assert.ok(note.length <= 160, 'one short sentence or two');
  assert.match(note, /console/, 'says where these notes go in a live campaign');
  assert.doesNotMatch(html, /Broken row/, 'the toggle label comes from the script');
});

test('demo/index.html: the broken-row toggle has its own labelled group after the location switch', () => {
  const html = read(HTML_FILE);
  const controls = /<section id="demo-controls"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1];
  assert.match(controls, /<fieldset class="switch">\s*<legend>Feed<\/legend>\s*<div id="row-switch" class="switch-buttons"><\/div>\s*<\/fieldset>/);
  assert.ok(controls.indexOf('id="location-switch"') < controls.indexOf('id="row-switch"'));
  assert.ok(controls.indexOf('id="row-switch"') < controls.indexOf('id="size-switch"'));
});

test('demo/demo.css: the problem list has its own rules', () => {
  const css = read(STYLE_FILE);
  for (const selector of [/\.problems\s*\{/, /\.problems-note\s*\{/, /\.problems-list\s*\{/, /\.problem\.is-ok\s*\{/, /\.problem-wait\s*\{/]) {
    assert.match(css, selector);
  }
});

test('controller: a Broken row toggle in #row-switch turns the broken row on and off', () => {
  const page = start('');
  const toggles = buttons(page, 'row-switch');
  assert.equal(toggles.length, 1);
  const toggle = toggles[0];
  assert.equal(page.Demo.BROKEN_LABEL, 'Broken row');
  assert.equal(toggle.textContent, 'Broken row');
  assert.equal(toggle.getAttribute('type'), 'button');
  assert.equal(toggle.getAttribute('class'), 'switch-button');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  toggle.click();
  assert.deepEqual(plain(page.controller.getState()), state({ broken: true }));
  assertFrame(page, '300x250/?row=broken', 300, 250);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(pressedMap(page, 'location-switch'), ALL_FALSE_LOCATIONS, 'no city is pressed while the broken row shows');
  assert.equal(pressedMap(page, 'size-switch')['300x250'], 'true');
  assert.equal(page.history.calls.at(-1).url, '/?broken=1');
  assert.equal(status(page), 'Showing broken row, 300x250');
  button(page, 'size-switch', '728x90').click();
  assertFrame(page, '728x90/?row=broken', 728, 90);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true', 'a size click keeps the broken row');
  assert.equal(page.history.calls.at(-1).url, '/?size=728x90&broken=1');
  toggle.click();
  assert.deepEqual(plain(page.controller.getState()), state({ size: '728x90' }), 'off again: back to the city it was on');
  assertFrame(page, '728x90/?row=en', 728, 90);
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(pressedMap(page, 'location-switch').London, 'true');
  assert.equal(page.history.calls.at(-1).url, '/?size=728x90');
  assert.deepEqual(page.loads, ['300x250/?row=broken', '728x90/?row=broken', '728x90/?row=en'], 'one load per click');
});

test('controller: a city click clears the broken row; a page opened with ?broken=1 shows the toggle pressed', () => {
  const page = start('?loc=budapest&broken=1');
  const toggle = buttons(page, 'row-switch')[0];
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(pressedMap(page, 'location-switch'), ALL_FALSE_LOCATIONS);
  assert.deepEqual(page.loads, ['300x250/?row=broken']);
  button(page, 'location-switch', 'Budapest').click();
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(pressedMap(page, 'location-switch').Budapest, 'true');
  assertFrame(page, '300x250/?row=hu', 300, 250);
  assert.equal(page.history.calls.at(-1).url, '/?loc=budapest');
  page.controller.setState({ broken: true });
  assert.equal(toggle.getAttribute('aria-pressed'), 'true', 'setState updates the toggle too');
});

test('controller: the broken row in every size is reachable in at most two clicks', () => {
  for (const size of SIZES) {
    const page = start('');
    let clicks = 0;
    for (const target of [buttons(page, 'row-switch')[0], button(page, 'size-switch', size)]) {
      if (target.getAttribute('aria-pressed') !== 'true') {
        target.click();
        clicks += 1;
      }
    }
    assert.ok(clicks <= 2);
    assert.deepEqual(plain(page.controller.getState()), state({ size, broken: true }));
    const dims = page.Demo.sizeDimensions(size);
    assertFrame(page, `${size}/?row=broken`, dims.width, dims.height);
  }
});

test('controller: a page without #row-switch throws a TypeError naming it', () => {
  const { Demo } = load();
  const page = fakePage();
  const el = page.doc.getElementById('row-switch');
  el.parentNode.removeChild(el);
  assert.throws(
    () => Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES }),
    (err) => err.name === 'TypeError' && err.message.includes('row-switch'),
  );
});

test('Demo.createProblemList: shows the section with a waiting line, returns { watch }', () => {
  const { Demo } = load();
  const page = fakePage();
  const timers = fakeTimers();
  const list = Demo.createProblemList({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  assert.deepEqual(Object.keys(list), ['watch']);
  assert.equal(page.doc.getElementById('problems').hidden, false);
  assert.deepEqual(problemView(page), { texts: [PROBLEMS_WAIT], tags: ['LI'], classes: ['problem-wait'] });
  assert.equal(timers.pending(), 0, 'no polling before watch');
  for (const id of ['problems', 'problems-list']) {
    const { Demo: D } = load();
    const p = fakePage();
    const el = p.doc.getElementById(id);
    el.parentNode.removeChild(el);
    assert.throws(
      () => D.createProblemList({ document: p.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }),
      (err) => err.name === 'TypeError' && err.message.includes(id),
      id,
    );
  }
});

test('problem list: waits until the banner is revealed, then lists what the broken row needed', () => {
  const page = startWithProblems('?broken=1');
  const frame = frameOf(page);
  const done = doneWindow('broken');
  const content = done.dynamicContent;
  const stages = [
    null,
    {},
    { Banner: {} },
    { Banner: {}, dynamicContent: content },
    { Banner: { offerProblems: done.Banner.offerProblems, fitProblems: [] }, dynamicContent: content, document: { getElementById: () => bannerRoot('banner') } },
  ];
  for (const win of stages) {
    frame.win = win;
    page.timers.advance(page.Demo.FEED_POLL_MS);
    assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT]);
  }
  assert.equal(tableView(page).cells[3], '#N/A', 'the feed table already shows the raw row while the image is still loading');
  frame.win = done;
  page.timers.advance(page.Demo.FEED_POLL_MS);
  assert.deepEqual(problemView(page), {
    texts: BROKEN_LINES.concat([IMAGE_LINE]),
    tags: ['LI', 'LI', 'LI', 'LI', 'LI', 'LI'],
    classes: ['problem is-feed', 'problem is-feed', 'problem is-feed', 'problem is-feed', 'problem is-feed', 'problem is-image'],
  });
  const cells = tableView(page).cells;
  assert.deepEqual([cells[2], cells[3], cells[5], cells[7], cells[8]], ['(empty)', '#N/A', '(spaces only)', '#0B3D5', '(empty)'], 'the table keeps the raw broken values');
  assert.equal(page.timers.pending(), 0, 'both watchers stop once done');
});

test('problem list: switching back to a city clears the list and shows the clean line', () => {
  const page = startWithProblems('');
  frameOf(page).win = doneWindow('en');
  page.timers.advance(250);
  assert.deepEqual(problemView(page), { texts: [NO_PROBLEMS], tags: ['LI'], classes: ['problem is-ok'] });
  const toggle = buttons(page, 'row-switch')[0];
  toggle.click();
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT], 'the old list is gone at once');
  frameOf(page).win = doneWindow('broken');
  page.timers.advance(250);
  assert.equal(problemView(page).texts.length, 6);
  button(page, 'location-switch', 'Berlin').click();
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT]);
  frameOf(page).win = doneWindow('de');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  assert.equal(tableView(page).cells[0], 'Berlin');
  assert.equal(page.frames.length, 3);
});

test('problem list: a report for an older iframe never overwrites a newer one, and watch works detached', () => {
  const page = startWithProblems('');
  const london = frameOf(page);
  buttons(page, 'row-switch')[0].click();
  const broken = frameOf(page);
  london.win = doneWindow('en');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT], 'the old frame is not read any more');
  broken.win = doneWindow('broken');
  page.timers.advance(250);
  assert.equal(problemView(page).texts[0], BROKEN_LINES[0]);

  const { Demo } = load();
  const other = fakePage();
  const timers = fakeTimers();
  const watch = Demo.createProblemList({ document: other.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }).watch;
  const a = other.doc.createElement('iframe');
  const b = other.doc.createElement('iframe');
  other.doc.body.appendChild(a);
  other.doc.body.appendChild(b);
  watch(a);
  watch(b);
  a.win = doneWindow('broken');
  timers.advance(5000);
  assert.deepEqual(problemView(other).texts, [PROBLEMS_WAIT], 'a is stale');
  b.win = doneWindow('hu');
  timers.advance(250);
  assert.deepEqual(problemView(other).texts, [NO_PROBLEMS]);
  watch(a);
  assert.equal(problemView(other).texts.length, 6, 'a frame that is already done is shown at once');
  assert.equal(timers.pending(), 0);
});

test('problem list: gives up after FEED_TIMEOUT_MS; a replay in place keeps the list', () => {
  const page = startWithProblems('');
  frameOf(page).win = crossOriginWindow();
  page.timers.advance(14999);
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT]);
  page.timers.advance(1);
  assert.deepEqual(problemView(page), { texts: [PROBLEMS_TIMEOUT], tags: ['LI'], classes: ['problem-wait'] });
  assert.equal(page.timers.pending(), 0);
  button(page, 'location-switch', 'Budapest').click();
  frameOf(page).win = doneWindow('hu');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  page.controller.replay();
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS], 'Banner.replay keeps the iframe: the list stays');
  assert.equal(page.frames.length, 2);
});

test('problem list: reads only its env, never window, document, timers or Banner globals', () => {
  const context = loadTrappedWithHistory();
  for (const name of ['setTimeout', 'clearTimeout', 'dynamicContent']) {
    Object.defineProperty(context, name, {
      get() {
        throw new Error(`read the page global ${name}`);
      },
    });
  }
  const page = fakePage(`${PAGE_URL}?broken=1`);
  const timers = fakeTimers();
  const list = context.Demo.createProblemList({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  context.Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES, onFrame: list.watch });
  frameOf(page).win = doneWindow('broken');
  timers.advance(250);
  assert.equal(problemView(page).texts.length, 6);
});

test('Demo.start: wires the problem list and the feed table to the controller, and the toggle works end to end', () => {
  const page = fakePage(PAGE_URL);
  const timers = fakeTimers();
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.equal(page.doc.getElementById('problems').hidden, false);
  frameOf(page).win = doneWindow('en');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  assert.equal(tableView(page).cells[0], 'London');
  buttons(page, 'row-switch')[0].click();
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT]);
  frameOf(page).win = doneWindow('broken');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, BROKEN_LINES.concat([IMAGE_LINE]));
  assert.equal(tableView(page).cells[3], '#N/A');
  button(page, 'location-switch', 'London').click();
  frameOf(page).win = doneWindow('en');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  assert.equal(page.history.calls.at(-1).url, '/');
  assert.deepEqual(Object.keys(context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout']);
});

// --- failing image option (milestone 3, feature 6) ---------------------------------------------
// An "Image" group (#image-switch) gets one button per Demo.IMAGE_MODES entry: "Normal image" and
// "Failing image (simulated)". The failing mode adds &image=fail to the banner URL (feature 2), and
// the banner's demo-only glue (src/shared/row.js, Banner.withSimulatedImage) points the shown row's
// image at a file that never exists. The controller now calls onFrame(frame, state) with a copy of
// the state, so the problem list can say the failure was simulated. "Slow" is not built: see the spec.

const SIMULATED_LINE = 'The image did not load because the demo made it fail on purpose (simulated), so the banner is shown without it.';
const IMAGE_LABELS = ['Normal image', 'Failing image (simulated)'];

// The dynamicContent real Enabler serves for a banner opened with this query string.
function realContentFor(search) {
  let content;
  const context = vm.createContext({
    Enabler: { setDevDynamicContent(dc) { content = dc; } },
    location: { search },
  });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(ROOT, 'src', 'shared', name);
    vm.runInContext(read(file), context, { filename: file });
  }
  return content;
}

// A revealed banner window for a banner opened with this query string. ?image=fail: measured in
// Chrome (dev server and python http.server on dist/), every row and size reports the row's usual
// offerProblems ([] for en/de/hu, the five for broken), [] fit problems and "banner no-image is-ready",
// as fast as a normal reveal (the 404 is immediate).
function failedWindow(search, offerProblems = []) {
  return {
    Banner: { offerProblems, fitProblems: [], replay() { return true; } },
    dynamicContent: realContentFor(search),
    document: { getElementById(id) { return id === 'banner' ? bannerRoot('banner no-image is-ready') : null; } },
  };
}

// The page as Demo.start wires it in this feature: onFrame passes the state on to the problem list.
function startWithImage(search = '') {
  const context = load();
  const page = fakePage(PAGE_URL + search);
  const timers = fakeTimers();
  const env = { document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout };
  const table = context.Demo.createFeedTable(env);
  const problems = context.Demo.createProblemList(env);
  const frames = [];
  const states = [];
  const controller = context.Demo.createController({
    document: page.doc,
    history: page.history,
    location: page.location,
    sizes: SIZES,
    onFrame(frame, s) {
      frames.push(frame);
      states.push(s);
      table.watch(frame);
      problems.watch(frame, s);
    },
  });
  return { Demo: context.Demo, controller, table, problems, timers, frames, states, ...page };
}

test('demo/index.html: an Image group after the Feed group and before Size, filled by the script', () => {
  const html = read(HTML_FILE);
  const controls = /<section id="demo-controls"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1];
  assert.match(controls, /<fieldset class="switch">\s*<legend>Image<\/legend>\s*<div id="image-switch" class="switch-buttons"><\/div>\s*<\/fieldset>/);
  assert.ok(controls.indexOf('id="row-switch"') < controls.indexOf('id="image-switch"'));
  assert.ok(controls.indexOf('id="image-switch"') < controls.indexOf('id="size-switch"'));
  assert.equal((controls.match(/<fieldset\b/g) || []).length, 4, 'location, feed, image, size');
  assert.doesNotMatch(html, /Normal image|Failing image|simulated/i, 'the labels come from Demo.IMAGE_MODES');
  assert.equal((html.match(/<button\b/g) || []).length, 1, 'still only the replay button in the markup');
});

test('Demo.IMAGE_MODES: normal and failing, and every mode but the default is labelled as simulated', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.IMAGE_MODES), [
    { key: 'none', label: 'Normal image' },
    { key: 'fail', label: 'Failing image (simulated)' },
  ]);
  for (const mode of Demo.IMAGE_MODES.slice(1)) {
    assert.match(mode.label, /\(simulated\)$/, mode.key);
  }
  assert.equal(Demo.SIMULATED_IMAGE_TEXT, SIMULATED_LINE);
});

test('Demo state: every image mode the page can ask for is one the banner simulates (src/shared/row.js)', () => {
  const context = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'src', 'shared', 'row.js')), context);
  const { Demo } = load();
  const table = context.Banner.SIMULATED_IMAGES;
  assert.ok(table && typeof table === 'object', 'Banner.SIMULATED_IMAGES exists');
  assert.equal(Object.prototype.hasOwnProperty.call(table, Demo.IMAGE_MODES[0].key), false, 'the default changes nothing');
  for (const mode of Demo.IMAGE_MODES.slice(1)) {
    assert.ok(Object.prototype.hasOwnProperty.call(table, mode.key), `${mode.key} is in Banner.SIMULATED_IMAGES`);
  }
});

test('controller: the Image group has one switch button per mode, Normal image pressed on landing', () => {
  const page = start('');
  const list = buttons(page, 'image-switch');
  assert.deepEqual(list.map((b) => b.textContent), IMAGE_LABELS);
  for (const b of list) {
    assert.equal(b.getAttribute('type'), 'button');
    assert.equal(b.getAttribute('class'), 'switch-button');
  }
  assert.deepEqual(pressedMap(page, 'image-switch'), { 'Normal image': 'true', 'Failing image (simulated)': 'false' });
  assert.deepEqual(page.loads, [], 'no reload on landing');
  assert.equal(status(page), 'Showing London, 300x250');
});

test('controller: Failing image loads the banner with &image=fail, writes the address and says it is simulated', () => {
  const page = start('');
  button(page, 'image-switch', 'Failing image (simulated)').click();
  assert.deepEqual(plain(page.controller.getState()), state({ image: 'fail' }));
  assertFrame(page, '300x250/?row=en&image=fail', 300, 250);
  assert.equal(page.history.calls.at(-1).url, '/?image=fail');
  assert.equal(status(page), 'Showing London, 300x250, Failing image (simulated)');
  assert.deepEqual(pressedMap(page, 'image-switch'), { 'Normal image': 'false', 'Failing image (simulated)': 'true' });
  assert.equal(pressedMap(page, 'location-switch').London, 'true', 'the city stays pressed');
  button(page, 'image-switch', 'Normal image').click();
  assertFrame(page, '300x250/?row=en', 300, 250);
  assert.equal(page.history.calls.at(-1).url, '/');
  assert.equal(status(page), 'Showing London, 300x250');
  assert.deepEqual(page.loads, ['300x250/?row=en&image=fail', '300x250/?row=en'], 'one load per click');
});

test('controller: city, broken and size clicks keep the image option; the image option keeps them', () => {
  const page = start('?image=fail');
  assert.deepEqual(pressedMap(page, 'image-switch'), { 'Normal image': 'false', 'Failing image (simulated)': 'true' });
  assert.deepEqual(page.loads, ['300x250/?row=en&image=fail'], 'a pasted address: one load');
  button(page, 'location-switch', 'Berlin').click();
  assertFrame(page, '300x250/?row=de&image=fail', 300, 250);
  buttons(page, 'row-switch')[0].click();
  assertFrame(page, '300x250/?row=broken&image=fail', 300, 250);
  button(page, 'size-switch', '728x90').click();
  assertFrame(page, '728x90/?row=broken&image=fail', 728, 90);
  assert.equal(page.history.calls.at(-1).url, '/?loc=berlin&size=728x90&broken=1&image=fail');
  assert.equal(status(page), 'Showing broken row, 728x90, Failing image (simulated)');
  button(page, 'image-switch', 'Normal image').click();
  assertFrame(page, '728x90/?row=broken', 728, 90);
  assert.equal(buttons(page, 'row-switch')[0].getAttribute('aria-pressed'), 'true', 'still broken');
  assert.equal(page.history.calls.at(-1).url, '/?loc=berlin&size=728x90&broken=1');
});

test('controller: clicking the pressed image mode replays instead of reloading', () => {
  const page = start('?image=fail');
  frameOf(page).win = bannerWindow(true);
  const before = frameOf(page);
  button(page, 'image-switch', 'Failing image (simulated)').click();
  assert.equal(frameOf(page), before, 'same iframe');
  assert.equal(frameOf(page).win.replays, 1);
  assert.deepEqual(page.loads, ['300x250/?row=en&image=fail']);
});

test('controller: the failing image with any city, the broken row or any size is at most two clicks from landing', () => {
  const targets = [];
  for (const loc of ['London', 'Berlin', 'Budapest']) targets.push(['location-switch', loc]);
  targets.push(['row-switch', null]);
  for (const size of SIZES) targets.push(['size-switch', size]);
  for (const [id, label] of targets) {
    const page = start('');
    let clicks = 0;
    const other = label === null ? buttons(page, id)[0] : button(page, id, label);
    for (const target of [button(page, 'image-switch', 'Failing image (simulated)'), other]) {
      if (target.getAttribute('aria-pressed') !== 'true') {
        target.click();
        clicks += 1;
      }
    }
    assert.ok(clicks <= 2, `${id} ${label}`);
    assert.equal(page.controller.getState().image, 'fail');
    assert.match(frameOf(page).getAttribute('src'), /&image=fail$/);
  }
});

test('controller: adding an image mode to the table adds its button (one-line change)', () => {
  const { Demo } = load();
  Demo.IMAGE_MODES.push({ key: 'slow', label: 'Slow image (simulated)' });
  const page = fakePage();
  Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES });
  assert.deepEqual(buttons(page, 'image-switch').map((b) => b.textContent), IMAGE_LABELS.concat(['Slow image (simulated)']));
  button(page, 'image-switch', 'Slow image (simulated)').click();
  assert.equal(frameOf(page).getAttribute('src'), '300x250/?row=en&image=slow');
});

test('controller: a page without #image-switch throws a TypeError naming it', () => {
  const { Demo } = load();
  const page = fakePage();
  const el = page.doc.getElementById('image-switch');
  el.parentNode.removeChild(el);
  assert.throws(
    () => Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES }),
    (err) => err.name === 'TypeError' && err.message.includes('image-switch'),
  );
});

test('controller: onFrame(frame, state) gets a copy of the state the iframe was loaded for', () => {
  const page = startWithImage('?loc=berlin');
  assert.equal(page.states.length, 1);
  assert.deepEqual(plain(page.states[0]), state({ location: 'berlin' }));
  button(page, 'image-switch', 'Failing image (simulated)').click();
  assert.equal(page.states.length, 2);
  assert.deepEqual(plain(page.states[1]), state({ location: 'berlin', image: 'fail' }));
  page.states[1].image = 'none';
  page.states[1].location = 'budapest';
  assert.deepEqual(plain(page.controller.getState()), state({ location: 'berlin', image: 'fail' }), 'a copy: changing it changes nothing');
  assert.notEqual(page.states[0], page.states[1]);
  const landing = startWithImage('');
  assert.deepEqual(plain(landing.states), [DEFAULT_STATE], 'the landing iframe too');
});

test('Demo.describeProblems: a simulated failure says so on the image line', () => {
  const { Demo } = load();
  const lines = Demo.describeProblems([], [], true, true);
  assert.deepEqual(plain(lines), [{ kind: 'image', field: 'imageUrl', text: SIMULATED_LINE }]);
  assert.deepEqual(texts(Demo.describeProblems(realProblems('broken'), [], true, true)), BROKEN_LINES.concat([SIMULATED_LINE]));
  assert.deepEqual(texts(Demo.describeProblems([], [], true, false)), [IMAGE_LINE]);
  assert.deepEqual(texts(Demo.describeProblems([], [], true)), [IMAGE_LINE], 'three arguments: as in feature 5');
});

test('Demo.describeProblems: only imageSimulated === true counts, and it never adds a line by itself', () => {
  const { Demo } = load();
  for (const odd of [1, 'true', 'fail', {}, [true], null, undefined]) {
    assert.deepEqual(texts(Demo.describeProblems([], [], true, odd)), [IMAGE_LINE], String(odd));
  }
  assert.deepEqual(texts(Demo.describeProblems([], [], false, true)), [NO_PROBLEMS], 'the image loaded after all: clean line');
  const blankImage = [{ field: 'imageUrl', reason: 'empty', value: '', used: '' }];
  assert.deepEqual(
    texts(Demo.describeProblems(blankImage, [], true, true)),
    ['Image URL was blank, so the banner is shown without an image.'],
    'a feed line about the image still wins: no second image line',
  );
});

test('problem list: watch(frame, state) with the failing image lists the simulated line', () => {
  const page = startWithImage('?image=fail');
  frameOf(page).win = failedWindow('?row=en&image=fail');
  page.timers.advance(250);
  assert.deepEqual(problemView(page), { texts: [SIMULATED_LINE], tags: ['LI'], classes: ['problem is-image'] });
  assert.equal(tableView(page).cells[6], 'images/simulated-failure.svg', 'the table shows the URL the banner really got');
});

test('problem list: broken row plus failing image lists the five feed lines and the simulated line', () => {
  const page = startWithImage('?broken=1&image=fail');
  frameOf(page).win = failedWindow('?row=broken&image=fail', realProblems('broken'));
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, BROKEN_LINES.concat([SIMULATED_LINE]));
  assert.equal(tableView(page).cells[3], '#N/A');
  assert.equal(tableView(page).cells[6], 'images/simulated-failure.svg');
});

test('problem list: switching the image option back clears the simulated line', () => {
  const page = startWithImage('?image=fail');
  frameOf(page).win = failedWindow('?row=en&image=fail');
  page.timers.advance(250);
  button(page, 'image-switch', 'Normal image').click();
  assert.deepEqual(problemView(page).texts, [PROBLEMS_WAIT], 'waiting again at once');
  frameOf(page).win = doneWindow('en');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  button(page, 'image-switch', 'Failing image (simulated)').click();
  frameOf(page).win = failedWindow('?row=en&image=fail');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, [SIMULATED_LINE]);
});

test('problem list: a real image failure with the normal image option keeps the feature 5 line', () => {
  const page = startWithImage('?broken=1');
  frameOf(page).win = doneWindow('broken');
  page.timers.advance(250);
  assert.deepEqual(problemView(page).texts, BROKEN_LINES.concat([IMAGE_LINE]));
});

test('problem list: watch without a state, or with anything but a known non-default mode, is not simulated and never throws', () => {
  const { Demo } = load();
  const hostile = new Proxy({}, { get() { throw new Error('no'); } });
  for (const s of [undefined, null, 'fail', 5, { image: 5 }, { image: 'none' }, { image: 'NONE' }, { image: 'FAIL' }, { image: 'slow' }, { image: 'constructor' }, hostile]) {
    const page = fakePage();
    const timers = fakeTimers();
    const list = Demo.createProblemList({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
    const frame = { contentWindow: failedWindow('?row=en&image=fail') };
    const name = s === hostile ? 'throwing proxy' : JSON.stringify(s);
    assert.doesNotThrow(() => list.watch(frame, s), name);
    assert.deepEqual(problemView(page).texts, [IMAGE_LINE], `${name}: simulated only for state.image === a non-default IMAGE_MODES key`);
  }
});

test('problem list: a newer watch decides; a stale simulated watch does not leak into it', () => {
  const { Demo } = load();
  const page = fakePage();
  const timers = fakeTimers();
  const list = Demo.createProblemList({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  const first = { contentWindow: null };
  list.watch(first, { image: 'fail' });
  const second = { contentWindow: null };
  list.watch(second, { image: 'none' });
  first.contentWindow = failedWindow('?row=en&image=fail');
  second.contentWindow = failedWindow('?row=en&image=fail');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, [IMAGE_LINE]);
  const detached = list.watch;
  detached({ contentWindow: failedWindow('?row=en&image=fail') }, { image: 'fail' });
  assert.deepEqual(problemView(page).texts, [SIMULATED_LINE], 'works detached, and an already-done frame shows at once');
});

test('Demo.start: passes the state to the problem list; the failing image works end to end', () => {
  const page = fakePage(`${PAGE_URL}?loc=budapest`);
  const timers = fakeTimers();
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  frameOf(page).win = doneWindow('hu');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, [NO_PROBLEMS]);
  button(page, 'image-switch', 'Failing image (simulated)').click();
  assert.equal(frameOf(page).getAttribute('src'), '300x250/?row=hu&image=fail');
  assert.equal(page.history.calls.at(-1).url, '/?loc=budapest&image=fail');
  frameOf(page).win = failedWindow('?row=hu&image=fail');
  timers.advance(250);
  assert.deepEqual(problemView(page).texts, [SIMULATED_LINE]);
  assert.equal(tableView(page).cells[0], 'Budapest');
  assert.equal(tableView(page).cells[6], 'images/simulated-failure.svg');
  assert.equal(page.doc.getElementById('demo-status').textContent, 'Showing Budapest, 300x250, Failing image (simulated)');
  assert.deepEqual(Object.keys(context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout']);
});

// --- weights and downloads (milestone 3, feature 8) --------------------------------------------
// See docs/milestones/03-demo-page/08-weights-and-downloads-on-the-page.md. Two parts:
//   part 1, weights: Demo.KB, Demo.formatWeight, Demo.sizeInfo (size, bytes, label), the weight beside
//     each size button and the #size-note line;
//   part 2, download links (the cut line): Demo.zipHref, sizeInfo's href, Demo.createDownloads, #downloads.
// To cut the links, delete the "part 2" block below with the code it tests; part 1 stands alone.

// The build's manifest entries as measured on 2026-12-06 (feature 7), and the dev server's.
const BUILT_ENTRIES = [
  { size: '300x250', bytes: 18927, zip: 'zips/300x250.zip' },
  { size: '300x600', bytes: 18971, zip: 'zips/300x600.zip' },
  { size: '728x90', bytes: 18981, zip: 'zips/728x90.zip' },
];

// DemoManifest as the real manifest.js text defines it (build/build.js manifestSource).
function manifestOf(items) {
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({});
  vm.runInContext(manifestSource(items), context);
  return context.DemoManifest;
}

function pick(list, keys) {
  return list.map((item) => Object.fromEntries(keys.map((k) => [k, item[k]])));
}

function startWithInfo(manifest, search = '', options = {}) {
  const context = options.trapped ? loadTrappedWithHistory() : load();
  const Demo = context.Demo;
  const page = fakePage(PAGE_URL + search);
  const sizeInfo = 'sizeInfo' in options ? options.sizeInfo : Demo.sizeInfo(manifest);
  const controller = Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: Demo.sizeNames(manifest), sizeInfo });
  return { Demo, controller, sizeInfo, ...page };
}

// The #size-switch children as 'BUTTON:300x250' / 'SPAN:19.0 KB', in order.
function sizeRow(page) {
  return page.doc.getElementById('size-switch').children.map((el) => `${el.tagName}:${el.textContent}`);
}

// Runs the page like the browser does: manifest.js (if any), then demo.js, with the page's globals.
function startPage(manifestText, url = PAGE_URL) {
  const page = fakePage(url);
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout() { return 1; }, clearTimeout() {} });
  if (manifestText !== null) {
    vm.runInContext(manifestText, context);
  }
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  return { context, ...page };
}

// --- part 1: weights ---

test('Demo.KB is 1000 bytes, the one KB the labels and milestone 4\'s 150 KB budget use', () => {
  const { Demo } = load();
  assert.equal(Demo.KB, 1000);
  assert.equal(typeof Demo.formatWeight, 'function');
  assert.equal(typeof Demo.sizeInfo, 'function');
});

test('Demo.formatWeight: bytes / 1000 rounded up to one decimal, always one decimal, then " KB"', () => {
  const { Demo } = load();
  const cases = [
    [18927, '19.0 KB'], [18971, '19.0 KB'], [18900, '18.9 KB'], [18901, '19.0 KB'], [21400, '21.4 KB'], [21351, '21.4 KB'],
    [150000, '150.0 KB'], [150001, '150.1 KB'], [149901, '150.0 KB'], [99999, '100.0 KB'], [1234567, '1234.6 KB'],
    [0, '0.0 KB'], [1, '0.1 KB'], [100, '0.1 KB'], [101, '0.2 KB'], [812, '0.9 KB'], [999, '1.0 KB'], [1000, '1.0 KB'],
  ];
  for (const [bytes, label] of cases) {
    assert.equal(Demo.formatWeight(bytes), label, String(bytes));
  }
});

test('Demo.formatWeight: a label never understates the weight and is at most 0.1 KB over; within the budget exactly when the bytes are', () => {
  const { Demo } = load();
  const samples = [];
  for (let b = 0; b <= 3000; b++) samples.push(b);
  for (let b = 149000; b <= 151000; b++) samples.push(b);
  for (let i = 0; i < 2000; i++) samples.push(Math.floor(Math.random() * 10_000_000));
  for (const bytes of samples) {
    const label = Demo.formatWeight(bytes);
    assert.match(label, /^\d+\.\d KB$/, String(bytes));
    const tenths = Number(label.replace('.', '').replace(' KB', ''));
    assert.ok(tenths * 100 >= bytes && tenths * 100 < bytes + 100, `${bytes} -> ${label}`);
    assert.equal(tenths <= 1500, bytes <= 150000, `${bytes} -> ${label} against 150 KB`);
  }
});

test('Demo.formatWeight: anything but a whole number of bytes from 0 to 2^53 - 1 gives no label, never throws', () => {
  const { Demo } = load();
  const bad = [undefined, null, NaN, Infinity, -Infinity, -1, -0.5, 1.5, 18927.2, 2 ** 53, '18927', '', true, {}, [], [18927], new Number(18927), { valueOf: () => 18927 }];
  for (const value of bad) {
    assert.equal(Demo.formatWeight(value), '', String(value));
  }
  assert.equal(Demo.formatWeight(Number.MAX_SAFE_INTEGER), '9007199254741.0 KB');
  assert.equal(Demo.formatWeight(), '');
});

test('Demo.sizeInfo: the built manifest gives one { size, bytes, label } per size, in manifest order', () => {
  const { Demo } = load();
  const info = Demo.sizeInfo(manifestOf(BUILT_ENTRIES));
  assert.deepEqual(pick(plain(info), ['size', 'bytes', 'label']), [
    { size: '300x250', bytes: 18927, label: '19.0 KB' },
    { size: '300x600', bytes: 18971, label: '19.0 KB' },
    { size: '728x90', bytes: 18981, label: '19.0 KB' },
  ]);
  assert.deepEqual(info.map((i) => i.size), Demo.sizeNames(manifestOf(BUILT_ENTRIES)));
});

test('Demo.sizeInfo: the dev manifest (sizes only) gives no weights; a missing or malformed manifest gives []', () => {
  const { Demo } = load();
  assert.deepEqual(pick(plain(Demo.sizeInfo(manifestOf(SIZES))), ['size', 'bytes', 'label']), SIZES.map((size) => ({ size, bytes: null, label: '' })));
  for (const manifest of [undefined, null, 0, 'x', [], {}, { sizes: null }, { sizes: {} }, { sizes: [] }, { sizes: [null, 1, 'x', { size: 'big' }] }]) {
    assert.deepEqual(plain(Demo.sizeInfo(manifest)), [], JSON.stringify(manifest));
  }
});

test('Demo.sizeInfo: an entry with bad bytes has no label (not a broken one); the first entry of a size wins', () => {
  const { Demo } = load();
  const manifest = { sizes: [
    { size: '300x250', bytes: '18927' },
    { size: '300x600', bytes: -5 },
    { size: '728x90', bytes: NaN },
    { size: '160x600', bytes: 1.5 },
    { size: '320x50', bytes: Infinity },
    { size: '970x250', bytes: null },
    { size: '300x50', bytes: 4321 },
    { size: '300x250', bytes: 18927 },
    { size: 'nope', bytes: 1 },
    null,
  ] };
  const info = plain(Demo.sizeInfo(manifest));
  assert.deepEqual(pick(info, ['size', 'bytes', 'label']), [
    { size: '300x250', bytes: null, label: '' },
    { size: '300x600', bytes: null, label: '' },
    { size: '728x90', bytes: null, label: '' },
    { size: '160x600', bytes: null, label: '' },
    { size: '320x50', bytes: null, label: '' },
    { size: '970x250', bytes: null, label: '' },
    { size: '300x50', bytes: 4321, label: '4.4 KB' },
  ]);
});

test('Demo.sizeInfo reads only its argument, does not change it, and returns new objects each call', () => {
  const context = loadTrappedWithHistory();
  const manifest = manifestOf(BUILT_ENTRIES);
  const before = JSON.stringify(manifest);
  const a = context.Demo.sizeInfo(manifest);
  const b = context.Demo.sizeInfo(manifest);
  assert.equal(JSON.stringify(manifest), before);
  assert.notEqual(a, b);
  assert.notEqual(a[0], b[0]);
  assert.deepEqual(plain(a), plain(b));
  assert.equal(JSON.stringify(context.Demo.sizeNames(manifest)), JSON.stringify(SIZES), 'sizeNames unchanged');
});

test('demo/index.html: a hidden one-line note says the weights are zipped and leave out the libraries Google hosts', () => {
  const html = read(HTML_FILE);
  const controls = /<section id="demo-controls"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1];
  const m = /<p id="size-note" class="size-note" hidden>([^<]+)<\/p>/.exec(controls);
  assert.ok(m, 'a #size-note paragraph, hidden until a weight is shown');
  assert.ok(controls.indexOf('id="demo-status"') < controls.indexOf('id="size-note"'), 'after the status line');
  assert.match(m[1], /zipped/i);
  assert.match(m[1], /Google hosts/);
  assert.ok(m[1].length <= 100, 'one short line');
  assert.match(controls, /<fieldset class="switch">\s*<legend>Size<\/legend>\s*<div id="size-switch" class="switch-buttons"><\/div>\s*<\/fieldset>/, 'the Size group is unchanged');
  assert.doesNotMatch(html, /\d+(\.\d)? ?KB/, 'no weight is written in the page: it comes from the manifest');
});

test('demo/demo.css: the weight label and the note have their own rules, and the label never breaks inside', () => {
  const css = read(STYLE_FILE);
  const weight = /\.size-weight\s*\{([^}]*)\}/.exec(css);
  assert.ok(weight, '.size-weight rule');
  assert.match(weight[1], /white-space:\s*nowrap/);
  assert.match(css, /\.size-note\s*\{/);
});

test('controller: with the built manifest each size button is followed by its weight, and the buttons stay exactly the size names', () => {
  const page = startWithInfo(manifestOf(BUILT_ENTRIES));
  assert.deepEqual(sizeRow(page), ['BUTTON:300x250', 'SPAN:19.0 KB', 'BUTTON:300x600', 'SPAN:19.0 KB', 'BUTTON:728x90', 'SPAN:19.0 KB']);
  for (const size of SIZES) {
    const b = button(page, 'size-switch', size);
    assert.equal(b.textContent, size, 'the button text is the size name only');
    const weight = page.doc.getElementById(`size-weight-${size}`);
    assert.ok(weight, `#size-weight-${size}`);
    assert.equal(weight.tagName, 'SPAN');
    assert.equal(weight.getAttribute('class'), 'size-weight');
    assert.equal(weight.parentNode, page.doc.getElementById('size-switch'));
    assert.equal(b.getAttribute('aria-describedby'), `size-weight-${size} size-note`);
  }
  assert.equal(page.doc.getElementById('size-note').hidden, false, 'the note is shown with the weights');
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'true', '300x600': 'false', '728x90': 'false' });
  button(page, 'size-switch', '728x90').click();
  assert.equal(frameOf(page).getAttribute('src'), '728x90/?row=en');
  assert.deepEqual(pressedMap(page, 'size-switch'), { '300x250': 'false', '300x600': 'false', '728x90': 'true' });
  assert.equal(page.doc.getElementById('size-weight-728x90').hasAttribute('aria-pressed'), false, 'a weight is not a switch');
  assert.deepEqual(sizeRow(page).length, 6, 'a switch does not add or remove weights');
});

test('controller: the dev manifest (no bytes) shows the size buttons with no weight, no description and no note', () => {
  const page = startWithInfo(manifestOf(SIZES));
  assert.deepEqual(sizeRow(page), SIZES.map((s) => `BUTTON:${s}`));
  for (const b of buttons(page, 'size-switch')) {
    assert.equal(b.hasAttribute('aria-describedby'), false);
  }
  assert.equal(page.doc.getElementById('size-note').hidden, true);
});

test('controller: only sizes with a label get one; odd or missing sizeInfo never shows a broken label or throws', () => {
  const manifest = { sizes: [{ size: '300x250', bytes: 18927 }, { size: '300x600' }, { size: '728x90', bytes: 'heavy' }] };
  const page = startWithInfo(manifest);
  assert.deepEqual(sizeRow(page), ['BUTTON:300x250', 'SPAN:19.0 KB', 'BUTTON:300x600', 'BUTTON:728x90']);
  assert.equal(page.doc.getElementById('size-note').hidden, false);
  for (const sizeInfo of [undefined, null, 'x', {}, [null, 1, 'x', { size: '300x250' }, { size: '300x250', label: 42 }, { size: '300x250', label: '' }]]) {
    const odd = startWithInfo(manifestOf(BUILT_ENTRIES), '', { sizeInfo });
    assert.deepEqual(sizeRow(odd), SIZES.map((s) => `BUTTON:${s}`), String(JSON.stringify(sizeInfo)));
    assert.equal(odd.doc.getElementById('size-note').hidden, true);
  }
  const other = startWithInfo(manifestOf(['300x250']), '', { sizeInfo: [{ size: '728x90', label: '19.0 KB' }, { size: '300x250', label: '7.5 KB' }, { size: '300x250', label: '9.9 KB' }] });
  assert.deepEqual(sizeRow(other), ['BUTTON:300x250', 'SPAN:7.5 KB'], 'a label only for an offered size, the first entry wins');
});

test('controller: a page without #size-note throws a TypeError naming it', () => {
  const { Demo } = load();
  const page = fakePage();
  const note = page.doc.getElementById('size-note');
  assert.ok(note, 'the page has #size-note');
  note.parentNode.removeChild(note);
  assert.throws(() => Demo.createController({ document: page.doc, history: page.history, location: page.location, sizes: SIZES }),
    (err) => err.name === 'TypeError' && err.message.includes('size-note')); // a TypeError of the vm context
  assert.deepEqual(page.loads, []);
});

test('controller: the weights read only the env, never the page globals', () => {
  const page = startWithInfo(manifestOf(BUILT_ENTRIES), '?size=728x90', { trapped: true });
  assert.equal(page.doc.getElementById('size-weight-728x90').textContent, '19.0 KB');
  button(page, 'size-switch', '300x600').click();
  assert.equal(page.controller.getState().size, '300x600');
});

test('Demo.start: the build manifest shows a weight beside each size; the dev manifest and a missing one show none', () => {
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const built = startPage(manifestSource(BUILT_ENTRIES));
  assert.deepEqual(sizeRow(built), ['BUTTON:300x250', 'SPAN:19.0 KB', 'BUTTON:300x600', 'SPAN:19.0 KB', 'BUTTON:728x90', 'SPAN:19.0 KB']);
  assert.equal(built.doc.getElementById('size-note').hidden, false);
  const dev = startPage(manifestSource(SIZES));
  assert.deepEqual(sizeRow(dev), SIZES.map((s) => `BUTTON:${s}`));
  assert.equal(dev.doc.getElementById('size-note').hidden, true);
  const missing = startPage(null);
  assert.deepEqual(sizeRow(missing), []);
  assert.equal(missing.doc.getElementById('size-note').hidden, true);
  assert.deepEqual(plain(missing.context.Demo.controller.getState()), DEFAULT_STATE);
});

test('real build: the page shows each size\'s weight from dist/manifest.js, and it is the zip\'s real size', () => {
  const os = require('node:os');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-demo-weights-'));
  try {
    require(path.join(ROOT, 'build', 'build.js')).build({ root: ROOT, outDir });
    const page = startPage(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
    const { Demo } = page.context;
    for (const size of Demo.sizeNames(page.context.DemoManifest)) {
      const bytes = fs.statSync(path.join(outDir, 'zips', `${size}.zip`)).size;
      assert.equal(page.doc.getElementById(`size-weight-${size}`).textContent, Demo.formatWeight(bytes), size);
      assert.ok(bytes < 150000, `${size} is within the 150 KB budget`);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

// --- part 2: download links (the cut line: delete this block with the links) ---

test('Demo.zipHref: exactly zips/<size>.zip of the entry\'s own size, else no link', () => {
  const { Demo } = load();
  assert.equal(typeof Demo.zipHref, 'function');
  for (const entry of BUILT_ENTRIES) {
    assert.equal(Demo.zipHref(entry), entry.zip);
  }
  assert.equal(Demo.zipHref({ size: '300x250', zip: 'zips/300x250.zip' }), 'zips/300x250.zip', 'bytes are not needed');
  const bad = [
    undefined, null, 'zips/300x250.zip', [], {}, { size: '300x250' }, { size: '300x250', zip: null }, { size: '300x250', zip: 1 },
    { zip: 'zips/300x250.zip' }, { size: 'big', zip: 'zips/big.zip' }, { size: '300x250', zip: 'zips/728x90.zip' },
    { size: '300x250', zip: '/zips/300x250.zip' }, { size: '300x250', zip: '//evil.example/zips/300x250.zip' },
    { size: '300x250', zip: 'https://evil.example/zips/300x250.zip' }, { size: '300x250', zip: 'javascript:alert(1)' },
    { size: '300x250', zip: 'zips/../300x250.zip' }, { size: '300x250', zip: '../zips/300x250.zip' }, { size: '300x250', zip: './zips/300x250.zip' },
    { size: '300x250', zip: 'zips/300x250.zip?x=1' }, { size: '300x250', zip: 'zips/300x250.zip#x' }, { size: '300x250', zip: ' zips/300x250.zip' },
    { size: '300x250', zip: 'zips\\300x250.zip' }, { size: '300x250', zip: 'zips/300x250.ZIP' }, { size: '300x250', zip: 'zips/300x250%2ezip' },
    { size: '300x250', zip: 'zips/300x250' }, { size: '300x250', zip: 'zips/300x250.zip/' }, { size: '300x250', zip: '' },
  ];
  for (const entry of bad) {
    assert.equal(Demo.zipHref(entry), '', String(JSON.stringify(entry)));
  }
});

test('Demo.sizeInfo: href is the checked zip link of each entry; the dev manifest and bad zips give none, the weight stays', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.sizeInfo(manifestOf(BUILT_ENTRIES)).map((i) => i.href)), ['zips/300x250.zip', 'zips/300x600.zip', 'zips/728x90.zip']);
  assert.deepEqual(plain(Demo.sizeInfo(manifestOf(SIZES)).map((i) => i.href)), ['', '', '']);
  const info = plain(Demo.sizeInfo({ sizes: [{ size: '300x250', bytes: 18927, zip: 'https://evil.example/x.zip' }, { size: '728x90', zip: 'zips/728x90.zip' }] }));
  assert.deepEqual(info, [
    { size: '300x250', bytes: 18927, label: '19.0 KB', href: '', backup: '' }, // backup: M4 feature 6
    { size: '728x90', bytes: null, label: '', href: 'zips/728x90.zip', backup: '' },
  ]);
});

test('demo/index.html: a hidden Download group after the Size group and before Replay, filled by the script', () => {
  const html = read(HTML_FILE);
  const controls = /<section id="demo-controls"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1];
  assert.match(controls, /<div id="downloads" class="switch downloads" role="group" aria-labelledby="downloads-label" hidden>\s*<span id="downloads-label" class="switch-label">Download<\/span>\s*<div id="download-links" class="switch-buttons download-links"><\/div>\s*<\/div>/);
  assert.ok(controls.indexOf('id="size-switch"') < controls.indexOf('id="downloads"'));
  assert.ok(controls.indexOf('id="downloads"') < controls.indexOf('id="replay-button"'));
  assert.equal((controls.match(/<fieldset\b/g) || []).length, 4, 'links are not form controls: no fifth fieldset');
  assert.doesNotMatch(html, /<a\b/, 'the links come from the manifest');
  assert.doesNotMatch(html, /\.zip\b/);
});

test('demo/demo.css: the download links have their own rules and a visible focus', () => {
  const css = read(STYLE_FILE);
  assert.match(css, /\.download-link\s*\{/);
  assert.match(css, /\.download-link:focus-visible/);
  assert.match(css, /\.switch-label\s*\{/);
});

test('Demo.createDownloads: one relative download link per size with a zip, the size and weight in its name', () => {
  const { Demo } = load();
  const page = fakePage('http://localhost:8790/some/base/');
  const sizeInfo = Demo.sizeInfo(manifestOf(BUILT_ENTRIES));
  assert.equal(Demo.createDownloads({ document: page.doc, sizeInfo }), 3);
  assert.equal(page.doc.getElementById('downloads').hidden, false);
  const links = page.doc.getElementById('download-links').children;
  assert.deepEqual(links.map((a) => a.tagName), ['A', 'A', 'A']);
  for (const [i, entry] of BUILT_ENTRIES.entries()) {
    const a = links[i];
    assert.equal(a.getAttribute('class'), 'download-link');
    assert.equal(a.getAttribute('href'), entry.zip);
    assert.equal(new URL(a.getAttribute('href'), page.location.href).pathname, `/some/base/zips/${entry.size}.zip`, 'works from a sub-path');
    assert.equal(a.getAttribute('download'), '', 'saves the file instead of opening it');
    assert.equal(a.textContent, `${entry.size}.zip`);
    assert.equal(a.getAttribute('aria-label'), `${entry.size}.zip, 19.0 KB zipped`);
    assert.equal(a.hasAttribute('target'), false);
  }
});

test('Demo.createDownloads: no zips (dev), odd input or unsafe links give no link and keep the group hidden', () => {
  const { Demo } = load();
  for (const sizeInfo of [undefined, null, 'x', {}, [], Demo.sizeInfo(manifestOf(SIZES)), [null, 1, { size: '300x250' }, { size: '300x250', href: 'https://evil.example/zips/300x250.zip' }, { size: '300x250', href: '../zips/300x250.zip' }, { size: '300x250', href: 'zips/728x90.zip' }, { size: 'big', href: 'zips/big.zip' }]]) {
    const page = fakePage();
    assert.equal(Demo.createDownloads({ document: page.doc, sizeInfo }), 0, String(JSON.stringify(sizeInfo)));
    assert.equal(page.doc.getElementById('downloads').hidden, true);
    assert.deepEqual(page.doc.getElementById('download-links').children, []);
  }
  const page = fakePage();
  const mixed = [{ size: '300x250', href: 'zips/300x250.zip', label: '' }, { size: '300x250', href: 'zips/300x250.zip', label: '1.0 KB' }, { size: '728x90', href: 'javascript:alert(1)' }];
  assert.equal(Demo.createDownloads({ document: page.doc, sizeInfo: mixed }), 1, 'one link per size, the unsafe one dropped');
  const a = page.doc.getElementById('download-links').children[0];
  assert.equal(a.getAttribute('href'), 'zips/300x250.zip');
  assert.equal(a.hasAttribute('aria-label'), false, 'with no weight the link text is its name');
});

test('Demo.createDownloads: a page without #downloads or #download-links throws a TypeError naming it', () => {
  const { Demo } = load();
  for (const id of ['downloads', 'download-links']) {
    const page = fakePage();
    const el = page.doc.getElementById(id);
    el.parentNode.removeChild(el);
    assert.throws(() => Demo.createDownloads({ document: page.doc, sizeInfo: [] }), (err) => err.name === 'TypeError' && err.message.includes(id), id);
  }
});

test('Demo.createDownloads reads only its env, never the page globals', () => {
  const context = loadTrappedWithHistory();
  const page = fakePage();
  assert.equal(context.Demo.createDownloads({ document: page.doc, sizeInfo: context.Demo.sizeInfo(manifestOf(BUILT_ENTRIES)) }), 3);
});

test('Demo.start: the build manifest gives a download link per size; the dev manifest and a missing one give none', () => {
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const built = startPage(manifestSource(BUILT_ENTRIES));
  assert.deepEqual(built.doc.getElementById('download-links').children.map((a) => a.getAttribute('href')), BUILT_ENTRIES.map((e) => e.zip));
  assert.equal(built.doc.getElementById('downloads').hidden, false);
  for (const text of [manifestSource(SIZES), null]) {
    const page = startPage(text);
    assert.deepEqual(page.doc.getElementById('download-links').children, []);
    assert.equal(page.doc.getElementById('downloads').hidden, true);
  }
  assert.deepEqual(Object.keys(built.context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout'], 'no new globals');
});

test('real build: every download link on the page points at the built zip of its size', () => {
  const os = require('node:os');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-demo-links-'));
  try {
    require(path.join(ROOT, 'build', 'build.js')).build({ root: ROOT, outDir });
    const page = startPage(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
    const links = page.doc.getElementById('download-links').children;
    assert.equal(links.length, SIZES.length * 2, 'a zip and a backup image per size (M4 feature 6)');
    for (const a of links) {
      const file = path.join(outDir, ...a.getAttribute('href').split('/'));
      assert.ok(fs.statSync(file).isFile(), a.getAttribute('href'));
      assert.equal(a.textContent, path.basename(file));
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

// --- landing copy and responsive layout (milestone 3, feature 9) -----------------------------
// Part 1, landing copy: the header's headline and one-line explanation.
// Part 2, phone layout (the cut line's second item, after the download links): the banner keeps its
// true size in its iframe inside #banner-fit, which is scaled with a CSS transform by the custom
// properties --banner-width, --banner-height and --banner-scale. Demo.scaleFor(available, bannerWidth)
// computes the scale (pure), Demo.contentWidth(clientWidth, paddingLeft, paddingRight) the stage's
// content width, and Demo.createFit(env) writes the properties; Demo.start re-fits on every new
// iframe and on resize. Fakes: clientWidth is a number, getComputedStyle gives '16px' strings,
// style.setProperty(name, value) takes strings.

// --- part 1: landing copy ---

function headerOf(html) {
  return /<header class="page-header">([\s\S]*?)<\/header>/.exec(html)[1];
}

function textOf(fragment) {
  return fragment.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

test('landing copy: the header has one h1 headline and one short paragraph, and nothing else', () => {
  const header = headerOf(read(HTML_FILE));
  assert.match(header, /^\s*<h1>[^<]+<\/h1>\s*<p>[^<]+<\/p>\s*$/, 'exactly an h1 then a p, plain text');
  const h1 = textOf(/<h1>([^<]+)<\/h1>/.exec(header)[1]);
  assert.ok(h1.length >= 10 && h1.length <= 60, `a short headline (${h1.length} characters)`);
  assert.notEqual(h1, 'Vela Air dynamic banner', 'the headline says what the demo shows, not just its name');
  assert.doesNotMatch(h1, /[—–!]/, 'no dashes or exclamation');
});

test('landing copy: the paragraph says what the demo is and that the location switch stands in for the ad server', () => {
  const p = textOf(/<p>([^<]+)<\/p>/.exec(headerOf(read(HTML_FILE)))[1]);
  assert.ok(p.length <= 240, `one or two short sentences (${p.length} characters)`);
  assert.ok((p.match(/[.!?](\s|$)/g) || []).length <= 2, 'at most two sentences');
  assert.match(p, /\bbanner\b/, 'what it is');
  assert.match(p, /Google Studio/, 'built to Studio conventions');
  assert.match(p, /feed row/, 'where the banner gets its content');
  assert.match(p, /ad server/, 'who picks the row live');
  assert.match(p, /viewer-location switch/, 'what stands in for that here');
  assert.doesNotMatch(p, /[—–]/, 'no em or en dashes');
  assert.doesNotMatch(p, /local mode|Enabler|tested/i, 'the local-mode disclaimer is milestone 4\'s README');
});

test('landing copy: one h1 on the page, h2 below it; the title and the feed note stay', () => {
  const html = read(HTML_FILE);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, 'one h1');
  assert.deepEqual([...html.matchAll(/<h([1-6])\b/g)].map((m) => m[1]), ['1', '2', '3'], 'h1 in the header, then the problem list h2, then the timing log h3');
  assert.match(html, /<title>Vela Air dynamic banner demo<\/title>/);
  assert.match(html, /<p class="feed-note">[^<]*ad server[^<]*<\/p>/);
});

test('landing copy: the paragraph is body text, at least 16 px (1rem)', () => {
  const css = read(STYLE_FILE);
  const rule = /\.page-header p\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, 'a .page-header p rule');
  const size = /font-size:\s*([^;]+);/.exec(rule[1]);
  assert.ok(size === null || /^(1rem|16px|1em|1\.\d+rem)$/.test(size[1].trim()), `font-size ${size && size[1]} is at least 16 px`);
});

// --- part 2: phone layout ---

const STAGE_MARKUP = /<section class="stage" aria-label="Banner preview">\s*<div id="banner-fit" class="banner-fit">\s*<iframe\b[^>]*><\/iframe>\s*<\/div>\s*<\/section>/;

function cssRule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return m ? m[1] : null;
}

function mediaBlock(css, query) {
  const start = css.indexOf(`@media ${query} {`);
  if (start === -1) {
    return null;
  }
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') {
      depth += 1;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(start, i + 1);
      }
    }
  }
  return null;
}

test('phone layout: the iframe sits, unchanged, in a #banner-fit wrapper that is the stage\'s only child', () => {
  const html = read(HTML_FILE);
  assert.match(html, STAGE_MARKUP);
  assert.equal((html.match(/id="banner-fit"/g) || []).length, 1);
  assert.doesNotMatch(html, /\sstyle\s*=/i, 'still no inline styles in the markup');
});

test('phone layout: demo.css scales the iframe from the three custom properties, and the wrapper takes the scaled size', () => {
  const css = read(STYLE_FILE);
  const fit = cssRule(css, '.banner-fit');
  assert.ok(fit, 'a .banner-fit rule');
  assert.match(fit, /flex:\s*none;/, 'never shrunk by the stage');
  assert.match(fit, /margin:\s*0 auto;/, 'centred, and its left edge stays reachable when it overflows');
  assert.match(fit, /width:\s*calc\(var\(--banner-width\) \* var\(--banner-scale\) \* 1px\);/);
  assert.match(fit, /height:\s*calc\(var\(--banner-height\) \* var\(--banner-scale\) \* 1px\);/);
  assert.match(fit, /overflow:\s*hidden;/);
  const frame = cssRule(css, '.banner-frame');
  assert.ok(frame, 'a .banner-frame rule');
  assert.match(frame, /transform:\s*scale\(var\(--banner-scale, 1\)\);/);
  assert.match(frame, /transform-origin:\s*0 0;/);
  const stage = cssRule(css, '.stage');
  assert.match(stage, /overflow-x:\s*auto;/, 'below the floor scale the stage scrolls, not the page');
  assert.doesNotMatch(stage, /justify-content:\s*center/, 'centring is the wrapper\'s auto margin (safe when it overflows)');
});

test('phone layout: up to 600 px wide, taps are at least 44 px high and the stage gutter is narrower', () => {
  const css = read(STYLE_FILE);
  const block = mediaBlock(css, '(max-width: 600px)');
  assert.ok(block, 'one @media (max-width: 600px) block');
  const taps = /\.switch-button,\s*\.replay-button,\s*\.download-link\s*\{([^}]*)\}/.exec(block);
  assert.ok(taps, 'one rule for the buttons and the download links');
  assert.match(taps[1], /min-height:\s*44px;/);
  assert.match(block, /\.stage\s*\{[^}]*padding:\s*24px 8px;/);
});

test('phone layout: the feed table caption stays in view while the table scrolls sideways', () => {
  const rule = cssRule(read(STYLE_FILE), '.feed-table caption');
  assert.ok(rule);
  assert.match(rule, /position:\s*sticky;/);
  assert.match(rule, /left:\s*0;/);
  assert.match(rule, /width:\s*fit-content;/, 'narrower than the table, so it can stick');
  assert.doesNotMatch(rule, /display:/, 'stays a real table caption (the table keeps its accessible name)');
});

test('Demo.MIN_SCALE is 0.25', () => {
  assert.equal(load().Demo.MIN_SCALE, 0.25);
});

test('Demo.scaleFor: 1 when the banner fits, else available / width floored to 3 decimals (measured values)', () => {
  const { Demo } = load();
  assert.equal(Demo.scaleFor(926, 728), 1, '1280 px: the 728x90 at full size');
  assert.equal(Demo.scaleFor(728, 728), 1, 'exactly fits');
  assert.equal(Demo.scaleFor(325, 300), 1, '375 px: the 300x250 at full size');
  assert.equal(Demo.scaleFor(702, 728), 0.964, '768 px');
  assert.equal(Demo.scaleFor(364, 728), 0.5, '414 px');
  assert.equal(Demo.scaleFor(325, 728), 0.446, '375 px');
  assert.equal(Demo.scaleFor(270, 728), 0.37, '320 px');
  assert.equal(Demo.scaleFor(270, 300), 0.9, '320 px: the 300x250 scales too');
  assert.equal(Demo.scaleFor(290, 1000), 0.29, 'no float error in the floor');
  assert.equal(Demo.scaleFor(324.7, 728), 0.446, 'fractional widths');
});

test('Demo.scaleFor: never above 1 or below MIN_SCALE, a multiple of 0.001, and the scaled banner never exceeds the space', () => {
  const { Demo } = load();
  for (const width of [160, 300, 728, 970]) {
    for (let available = 1; available <= 1100; available++) {
      const s = Demo.scaleFor(available, width);
      assert.ok(s >= Demo.MIN_SCALE && s <= 1, `${available}/${width}: ${s}`);
      assert.equal(Number(s.toFixed(3)), s, `${available}/${width}: ${s} has at most 3 decimals`);
      if (available >= width) {
        assert.equal(s, 1);
      } else if (s > Demo.MIN_SCALE) {
        assert.ok(s * width <= available + 1e-9, `${available}/${width}: ${s * width} fits`);
        assert.ok(s > available / width - 0.001 - 1e-12, `${available}/${width}: ${s} is the floor, not lower`);
      } else {
        assert.ok(available / width < Demo.MIN_SCALE + 0.001, `${available}/${width}: the floor only when the space is that small`);
      }
    }
  }
  assert.equal(Demo.scaleFor(182, 728), 0.25);
  assert.equal(Demo.scaleFor(100, 728), 0.25, 'below the floor: stays legible, the stage scrolls');
  assert.equal(Demo.scaleFor(1, 728), 0.25);
});

test('Demo.scaleFor: anything but a positive available width and a positive finite banner width gives 1', () => {
  const { Demo } = load();
  for (const available of [NaN, 0, -0, -1, -Infinity, '300', null, undefined, {}, [300], true]) {
    assert.equal(Demo.scaleFor(available, 728), 1, `available ${String(available)}`);
  }
  assert.equal(Demo.scaleFor(Infinity, 728), 1);
  assert.equal(Demo.scaleFor(1e308, 728), 1);
  for (const width of [0, -728, NaN, Infinity, -Infinity, '728', null, undefined, {}, [728]]) {
    assert.equal(Demo.scaleFor(300, width), 1, `width ${String(width)}`);
  }
  assert.equal(Demo.scaleFor(300, 1e308), 0.25, 'a huge finite banner gets the floor');
  assert.equal(Demo.scaleFor(), 1);
});

test('Demo.contentWidth: clientWidth minus the computed left and right padding', () => {
  const { Demo } = load();
  assert.equal(Demo.contentWidth(341, '8px', '8px'), 325);
  assert.equal(Demo.contentWidth(734, '16px', '16px'), 702);
  assert.equal(Demo.contentWidth(341, '7.5px', '0px'), 333.5);
  assert.equal(Demo.contentWidth(0, '16px', '16px'), -32, 'not rendered: scaleFor reads it as unknown');
  for (const args of [['341', '8px', '8px'], [NaN, '8px', '8px'], [Infinity, '8px', '8px'], [341, '', '8px'], [341, '8em', '8px'], [341, 8, '8px'], [341, '8px', undefined], [341, '-8px', '8px'], [341, 'px', '8px'], [undefined, undefined, undefined]]) {
    assert.ok(Number.isNaN(Demo.contentWidth(...args)), JSON.stringify(args));
  }
});

// The real page with a fit: measure(el) records the element and returns widths[0] (then the next).
function startWithFit(search = '', options = {}) {
  const context = options.trapped ? loadTrappedWithHistory() : load();
  const Demo = context.Demo;
  const page = fakePage(PAGE_URL + search);
  const measured = [];
  const env = {
    document: page.doc,
    measure: options.measure || function (el) {
      measured.push(el);
      return env.width;
    },
  };
  env.width = 'width' in options ? options.width : 926;
  const fit = Demo.createFit(env);
  const controller = Demo.createController({
    document: page.doc,
    history: page.history,
    location: page.location,
    sizes: SIZES,
    onFrame(frame, s) {
      fit.apply(s.size);
    },
  });
  const wrap = page.doc.getElementById('banner-fit');
  return { Demo, fit, env, measured, controller, wrap, ...page };
}

function fitVars(wrap) {
  return ['--banner-width', '--banner-height', '--banner-scale'].map((n) => wrap.style.getPropertyValue(n));
}

test('Demo.createFit: apply(size) writes width, height and scale on #banner-fit, measuring the stage', () => {
  const page = startWithFit('?size=728x90', { width: 325 });
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.446']);
  assert.deepEqual(page.wrap.style.calls, [['--banner-width', '728'], ['--banner-height', '90'], ['--banner-scale', '0.446']], 'three writes, in this order');
  assert.equal(page.measured.length, 1);
  assert.equal(page.measured[0].getAttribute('class'), 'stage', 'the wrapper\'s parent is measured');
  assertFrame(page, '728x90/?row=en', 728, 90);
  assert.equal(page.fit.apply('728x90'), 0.446, 'apply returns the scale');
});

test('Demo.createFit: the controller\'s new iframe for each switch is fitted; the iframe keeps its true size', () => {
  const page = startWithFit('', { width: 325 });
  assert.deepEqual(fitVars(page.wrap), ['300', '250', '1'], 'landing: the 300x250 fits at 375 px');
  button(page, 'size-switch', '728x90').click();
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.446']);
  assertFrame(page, '728x90/?row=en', 728, 90);
  assert.equal(frameOf(page).style.calls.length, 0, 'nothing is written on the iframe');
  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.446']);
  assert.equal(page.doc.getElementById('banner-fit'), page.wrap, 'the wrapper is kept; only the iframe is replaced');
  button(page, 'size-switch', '300x600').click();
  assert.deepEqual(fitVars(page.wrap), ['300', '600', '1']);
});

test('Demo.createFit: refresh() re-measures for the last size; before any apply it does nothing', () => {
  const page = startWithFit('?size=728x90', { width: 926 });
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '1']);
  page.env.width = 270;
  assert.equal(page.fit.refresh(), 0.37);
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.37']);
  const { Demo } = load();
  const bare = fakePage();
  let calls = 0;
  const fit = Demo.createFit({ document: bare.doc, measure() { calls += 1; return 300; } });
  assert.equal(fit.refresh(), null);
  assert.equal(calls, 0, 'not measured');
  assert.deepEqual(bare.doc.getElementById('banner-fit').style.calls, []);
});

test('Demo.createFit: an invalid size keeps the last one; with none there is nothing to fit', () => {
  const page = startWithFit('?size=728x90', { width: 364 });
  for (const bad of ['x', '728X90', '0x90', null, undefined, 728, {}]) {
    assert.equal(page.fit.apply(bad), 0.5, String(bad));
    assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.5']);
  }
  const { Demo } = load();
  const bare = fakePage();
  const fit = Demo.createFit({ document: bare.doc, measure() { return 300; } });
  assert.equal(fit.apply('nope'), null);
  assert.deepEqual(bare.doc.getElementById('banner-fit').style.calls, []);
});

test('Demo.createFit: a measure that throws or gives no number fits at scale 1, never NaN', () => {
  for (const measure of [() => { throw new Error('no layout'); }, () => undefined, () => NaN, () => '325', () => -32, () => 0]) {
    const page = startWithFit('?size=728x90', { measure });
    assert.deepEqual(fitVars(page.wrap), ['728', '90', '1'], String(measure));
  }
});

test('Demo.createFit: a page without #banner-fit throws a TypeError naming it', () => {
  const { Demo } = load();
  const page = fakePage();
  const wrap = page.doc.getElementById('banner-fit');
  wrap.parentNode.removeChild(wrap);
  assert.throws(() => Demo.createFit({ document: page.doc, measure() { return 300; } }), (err) => err.name === 'TypeError' && err.message.includes('banner-fit'));
});

test('Demo.createFit reads only its env, never the page globals', () => {
  const page = startWithFit('?size=728x90', { trapped: true, width: 325 });
  page.fit.refresh();
  button(page, 'size-switch', '300x250').click();
  assert.deepEqual(fitVars(page.wrap), ['300', '250', '1']);
});

test('demo/demo.js: the only style writes are style.setProperty of the three --banner- properties', () => {
  const source = code();
  const uses = [...source.matchAll(/\.style\b/g)];
  assert.ok(uses.length >= 1, 'createFit writes the properties');
  for (const m of uses) {
    assert.match(source.slice(m.index, m.index + 40), /^\.style\.setProperty\(\s*'--banner-(width|height|scale)'/, 'only setProperty with a literal --banner- name');
  }
  assert.doesNotMatch(source, /cssText|setAttribute\(\s*['"]style['"]|\.dataset|classList|innerHTML/);
});

// Runs the page like the browser, with the layout globals: getComputedStyle(el) gives the stage's
// padding as '8px'-style strings, addEventListener records the window listeners.
function startWithLayout(search, stageWidth, padding) {
  const page = fakePage(PAGE_URL + search);
  const stage = page.doc.getElementById('banner-fit').parentNode;
  stage.clientWidth = stageWidth;
  const listeners = [];
  const styled = [];
  const layout = { padding };
  const context = vm.createContext({
    document: page.doc,
    history: page.history,
    location: page.location,
    setTimeout() { return 1; },
    clearTimeout() {},
    getComputedStyle(el) {
      styled.push(el);
      return { paddingLeft: layout.padding, paddingRight: layout.padding, getPropertyValue() { return ''; } };
    },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
  });
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  return { context, stage, listeners, styled, layout, wrap: page.doc.getElementById('banner-fit'), ...page };
}

test('Demo.start: fits the landing banner to the stage\'s content width', () => {
  const page = startWithLayout('?size=728x90', 341, '8px');
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.446'], '375 px: 341 - 8 - 8 = 325');
  assert.ok(page.styled.length >= 1 && page.styled.every((el) => el === page.stage), 'the stage\'s computed padding is read');
  assertFrame(page, '728x90/?row=en', 728, 90);
});

test('Demo.start: re-fits on resize and orientationchange, and after every switch', () => {
  const page = startWithLayout('?size=728x90', 341, '8px');
  const types = page.listeners.map((l) => l.type).sort();
  assert.deepEqual(types, ['orientationchange', 'resize']);
  page.stage.clientWidth = 734;
  page.layout.padding = '16px';
  for (const l of page.listeners.filter((x) => x.type === 'resize')) {
    l.fn({ type: 'resize' });
  }
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.964'], '768 px');
  page.stage.clientWidth = 286;
  page.layout.padding = '8px';
  for (const l of page.listeners.filter((x) => x.type === 'orientationchange')) {
    l.fn({ type: 'orientationchange' });
  }
  assert.deepEqual(fitVars(page.wrap), ['728', '90', '0.37'], '320 px');
  button(page, 'size-switch', '300x250').click();
  assert.deepEqual(fitVars(page.wrap), ['300', '250', '0.9']);
  assert.deepEqual(Object.keys(page.context).sort(), ['Demo', 'DemoManifest', 'addEventListener', 'clearTimeout', 'document', 'getComputedStyle', 'history', 'location', 'setTimeout'], 'no new globals');
});

test('Demo.start: without getComputedStyle or addEventListener the page still starts, at scale 1', () => {
  const page = fakePage(`${PAGE_URL}?size=728x90`);
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout() { return 1; }, clearTimeout() {} });
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.ok(context.Demo.controller, 'started');
  const wrap = page.doc.getElementById('banner-fit');
  assert.equal(wrap.style.getPropertyValue('--banner-scale'), '1');
});

// --- reachability (milestone 3, feature 10) ----------------------------------------------------
// A characterisation check over every state the page can produce: { location } x { broken } x
// { image mode } x { built size } = 3 x 2 x 2 x 3 = 36. The click counts come from the real
// controller (a breadth-first search over its rendered buttons), not from a hand-written model.

const CLICK_GROUPS = ['location-switch', 'row-switch', 'image-switch', 'size-switch'];

// Builds the real repo into a temp folder, runs fn(outDir, sizes) with the sizes of its manifest.js.
async function withRealBuild(fn) {
  const os = require('node:os');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-demo-reach-'));
  try {
    require(path.join(ROOT, 'build', 'build.js')).build({ root: ROOT, outDir });
    const manifest = vm.createContext({});
    vm.runInContext(read(path.join(outDir, 'manifest.js')), manifest);
    const sizes = load().Demo.sizeNames(manifest.DemoManifest);
    return await fn(outDir, sizes);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

// Every clickable control the controller renders, as [id, label]; the replay button too.
function clickTargets(page) {
  const out = [];
  for (const id of CLICK_GROUPS) {
    for (const el of buttons(page, id)) {
      out.push([id, el.textContent.trim()]);
    }
  }
  out.push(['replay-button', null]);
  return out;
}

function clickTarget(page, [id, label]) {
  if (label === null) {
    page.doc.getElementById(id).click();
  } else {
    button(page, id, label).click();
  }
}

// The landing page with the clicks of path applied, in order.
function pageAfter(path, sizes) {
  const page = start('', { sizes });
  for (const step of path) {
    clickTarget(page, step);
  }
  return page;
}

function stateKey(s) {
  return JSON.stringify([s.location, s.size, s.broken, s.image]);
}

// The every-click walk (milestone 4, feature 2), in test/reachability-walk.js. Required when first used,
// so that until it exists only the reachability tests fail, not the whole file.
function walker() {
  return require('./reachability-walk.js');
}

// Breadth-first search from the landing state over real clicks on a real controller, checking the page
// after every click of every control from every state. Returns Map(stateKey -> { state, path }) with path
// a shortest list of [id, label] clicks.
function reachableStates(sizes) {
  return walker().walkEveryClick({ open: (search) => start(search, { sizes }), sizes }).states;
}

function nonDefaults(s, Demo) {
  return (s.location !== Demo.DEFAULT_LOCATION) + (s.size !== Demo.DEFAULT_SIZE) + (s.broken === true) +
    (s.image !== Demo.IMAGE_MODES[0].key);
}

test('reachability: real clicks from the landing page reach all 36 states, counted by the real controller', async () => {
  await withRealBuild(async (outDir, sizes) => {
    const { Demo } = load();
    assert.deepEqual(plain(sizes), ['300x250', '300x600', '728x90'], 'the built sizes');
    const found = reachableStates(sizes);
    const expected = allStates(Demo, sizes);
    assert.equal(expected.length, 36);
    assert.equal(found.size, 36, 'no state outside the 36, and none missing');
    for (const s of expected) {
      assert.ok(found.has(stateKey(s)), `${JSON.stringify(s)} is reachable`);
    }

    // Each click sets one field (a city click also clears broken), so the shortest path is one click per
    // field that differs from the landing state, with the city clicked before the broken toggle.
    const histogram = {};
    for (const { state: s, path } of found.values()) {
      assert.equal(path.length, nonDefaults(s, Demo), `${JSON.stringify(s)}: ${JSON.stringify(path)}`);
      histogram[path.length] = (histogram[path.length] || 0) + 1;
    }
    assert.deepEqual(histogram, { 0: 1, 1: 6, 2: 13, 3: 12, 4: 4 }, 'states per shortest click count');

    // The milestone's "every combination in two clicks": every location x size (normal row, normal image).
    let combinations = 0;
    for (const { state: s, path } of found.values()) {
      if (!s.broken && s.image === 'none') {
        assert.ok(path.length <= 2, `${Demo.describeState(s, sizes)}: ${path.length} clicks`);
        combinations += 1;
      }
      // The two extra options, each on its own, in every size: also at most two clicks.
      if (s.location === 'london' && (s.broken !== (s.image !== 'none'))) {
        assert.ok(path.length <= 2, `${Demo.describeState(s, sizes)}: ${path.length} clicks`);
      }
    }
    assert.equal(combinations, 9);
  });
});

test('reachability: after the shortest clicks to each state, the iframe, address and buttons all match it', async () => {
  await withRealBuild(async (outDir, sizes) => {
    for (const { state: s, path } of reachableStates(sizes).values()) {
      const page = pageAfter(path, sizes);
      const { Demo } = page;
      const label = Demo.describeState(s, sizes);
      const dims = Demo.sizeDimensions(s.size);
      assertFrame(page, Demo.bannerUrl(s, sizes), dims.width, dims.height);
      assert.equal(page.loads.length, path.length, `${label}: one banner load per click`);
      assert.equal(page.location.search, Demo.stateToSearch(s, sizes), `${label}: the address`);
      assert.deepEqual(plain(Demo.parseState(page.location.search, sizes)), s, `${label}: the address parses back`);
      const shared = start(page.location.search, { sizes });
      assert.deepEqual(plain(shared.controller.getState()), s, `${label}: the shared link opens the same state`);
      assert.equal(frameOf(shared).getAttribute('src'), Demo.bannerUrl(s, sizes));
      const pressed = (id) => Object.keys(pressedMap(page, id)).filter((k) => pressedMap(page, id)[k] === 'true');
      const city = Demo.LOCATIONS.find((l) => l.key === s.location).label;
      assert.deepEqual(pressed('location-switch'), s.broken ? [] : [city], `${label}: city pressed`);
      assert.deepEqual(pressed('row-switch'), s.broken ? [Demo.BROKEN_LABEL] : [], `${label}: broken pressed`);
      assert.deepEqual(pressed('image-switch'), [Demo.IMAGE_MODES.find((m) => m.key === s.image).label]);
      assert.deepEqual(pressed('size-switch'), [s.size]);
      assert.match(status(page), new RegExp(`^Showing ${label.replace(/[()]/g, '\\$&')}$`));
    }
  });
});

test('reachability: every state\'s banner URL is a built size folder, a row the banner knows and a known image mode', async () => {
  const banner = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'src', 'shared', 'row.js')), banner);
  const { Banner } = banner;
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  await withRealBuild(async (outDir, sizes) => {
    const { Demo } = load();
    const base = 'https://example.test/any/base/';
    const rows = Object.keys(Banner.ROW_KEYS).map((key) => ({ key })); // stand-in rows, one per sheet index
    for (const key of Object.keys(Banner.ROW_KEYS)) {
      rows[Banner.ROW_KEYS[key]] = { key };
    }
    for (const s of allStates(Demo, sizes)) {
      const url = Demo.bannerUrl(s, sizes);
      const label = `${Demo.describeState(s, sizes)}: ${url}`;
      assert.ok(wellEncoded(url), `${label} is well encoded`);
      assert.ok(wellEncoded(Demo.stateToSearch(s, sizes)), `${label}: the page address is well encoded`);
      assert.doesNotMatch(url, /^[a-z][a-z0-9+.-]*:|^\/|^\.|#/i, `${label} is relative`);
      const u = new URL(url, base);
      assert.ok(u.href.startsWith(base), `${label} stays under the page's base path`);
      const folder = decodeURIComponent(u.pathname.slice(new URL(base).pathname.length));
      assert.equal(folder, `${s.size}/`);
      assert.ok(fs.statSync(path.join(outDir, s.size, 'index.html')).isFile(), `${label}: built ${s.size}/index.html`);
      assert.ok(fs.statSync(path.join(ROOT, 'src', 'sizes', s.size)).isDirectory(), `${label}: src/sizes/${s.size}`);
      assert.deepEqual([...u.searchParams.keys()], s.image === 'none' ? ['row'] : ['row', 'image']);
      const row = u.searchParams.get('row');
      assert.ok(hasOwn(Banner.ROW_KEYS, row), `${label}: ${row} is in Banner.ROW_KEYS`);
      assert.equal(row, s.broken ? Demo.BROKEN_ROW : Demo.LOCATIONS.find((l) => l.key === s.location).row);
      assert.equal(Banner.selectRow(u.search, rows).key, row, `${label}: the banner picks that row, not its fallback`);
      const image = u.searchParams.get('image');
      if (s.image === 'none') {
        assert.equal(image, null);
        assert.equal(Banner.withSimulatedImage(u.search, [{}])[0].Destination_Image, undefined);
      } else {
        assert.ok(hasOwn(Banner.SIMULATED_IMAGES, image), `${label}: ${image} is in Banner.SIMULATED_IMAGES`);
        assert.equal(Banner.withSimulatedImage(u.search, [{}])[0].Destination_Image.Url, Banner.SIMULATED_IMAGES[image]);
      }
    }
  });
});

// GET over plain HTTP: { status, type, body } (body as text).
function httpGet(port, rawPath) {
  const http = require('node:http');
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

async function listening(server, fn) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// A bare static host for a built dist/ under a base path, like the Cloudflare static assets: a folder
// URL serves its index.html, a missing file is a 404. Query strings are ignored.
function staticDistServer(outDir, prefix) {
  const http = require('node:http');
  return http.createServer((req, res) => {
    const pathname = req.url.split(/[?#]/)[0];
    let file = null;
    if (pathname.startsWith(prefix)) {
      let rel = null;
      try {
        rel = decodeURIComponent(pathname.slice(prefix.length));
      } catch (e) {
        rel = null;
      }
      if (rel !== null && !rel.includes('\0')) {
        const candidate = path.resolve(outDir, rel === '' || rel.endsWith('/') ? rel + 'index.html' : rel);
        if (candidate.startsWith(outDir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          file = candidate;
        }
      }
    }
    if (file === null) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(fs.readFileSync(file));
  });
}

// The page's relative src/href values (no scheme, no //, no #).
function relativeAssets(html) {
  const out = [];
  for (const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) {
    if (!/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(m[1])) {
      out.push(m[1]);
    }
  }
  return out;
}

test('reachability: every state\'s page address and banner, with its files, load over HTTP from the dev server and the built site', async () => {
  const { createServer } = require(path.join(ROOT, 'build', 'serve.js'));
  const banner = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'src', 'shared', 'row.js')), banner);
  await withRealBuild(async (outDir, sizes) => {
    const { Demo } = load();
    const hosts = [
      { name: 'dev server', server: createServer({ root: ROOT }), base: '/' },
      { name: 'built site under /site/', server: staticDistServer(path.resolve(outDir), '/site/'), base: '/site/' },
    ];
    for (const host of hosts) {
      await listening(host.server, async (port) => {
        const origin = `http://127.0.0.1:${port}`;
        const checkedSizes = new Set();
        for (const s of allStates(Demo, sizes)) {
          const label = `${host.name}, ${Demo.describeState(s, sizes)}`;
          const pageUrl = new URL(host.base + Demo.stateToSearch(s, sizes), origin);
          const page = await httpGet(port, pageUrl.pathname + pageUrl.search);
          assert.equal(page.status, 200, `${label}: the page ${pageUrl.pathname}${pageUrl.search}`);
          assert.match(page.body, /<script src="demo\.js"><\/script>/, `${label}: it is the demo page`);
          const bannerUrl = new URL(Demo.bannerUrl(s, sizes), pageUrl);
          const res = await httpGet(port, bannerUrl.pathname + bannerUrl.search);
          assert.equal(res.status, 200, `${label}: ${bannerUrl.pathname}${bannerUrl.search}`);
          assert.match(res.type, /^text\/html/);
          assert.match(res.body, new RegExp(`<title>Vela Air ${s.size}</title>`), `${label}: the ${s.size} banner`);
          if (!checkedSizes.has(s.size)) {
            checkedSizes.add(s.size);
            for (const asset of relativeAssets(res.body)) {
              const a = new URL(asset, bannerUrl);
              assert.equal((await httpGet(port, a.pathname)).status, 200, `${label}: ${a.pathname}`);
            }
            for (const simulated of Object.values(banner.Banner.SIMULATED_IMAGES)) {
              const a = new URL(simulated, bannerUrl);
              assert.equal((await httpGet(port, a.pathname)).status, 404, `${label}: the simulated ${a.pathname} must not exist`);
            }
          }
        }
        assert.equal(checkedSizes.size, sizes.length);
      });
    }
  });
});

// --- reachability at every click (milestone 4, feature 2) --------------------------------------
// The walk clicks every control from every state and checks the page after each click, not only the
// state at the end of a shortest path. The mutants below are bugs the shortest-path check let through:
// each one is demo.js with one exact change, and the walk must fail on it.

const CONTROLS_PER_STATE = 3 + 1 + 2 + 3 + 1; // cities, Broken row, image modes, sizes, Replay

// demo.js with find replaced by replace; find must occur exactly once, so a mutant can't go stale silently.
function mutantSource(find, replace) {
  const source = read(SCRIPT_FILE);
  assert.equal(source.split(find).length, 2, `the mutant's text occurs exactly once in demo.js: ${find}`);
  return source.replace(find, () => replace);
}

const REPLAY_HANDLER = "    els['replay-button'].addEventListener('click', function () {\n      replay();\n    });";

const MUTANTS = [
  {
    name: 'a city click no longer clears the broken row',
    find: '{ location: entry.key, broken: false }',
    replace: '{ location: entry.key }',
    caughtBy: [false, true],
    message: /^from \["london","300x250",true,"none"\], click "(London|Berlin|Budapest)": /,
  },
  {
    name: 'Replay resets the image option (through setState: address, buttons and status agree)',
    find: REPLAY_HANDLER,
    replace: "    els['replay-button'].addEventListener('click', function () {\n      setState({ image: Demo.IMAGE_MODES[0].key });\n    });",
    caughtBy: [false, true],
    message: /^from \[[^\]]*,"fail"\], click "Replay": /,
  },
  {
    name: 'Replay silently turns the broken row off (address, buttons and status left behind)',
    find: REPLAY_HANDLER,
    replace: "    els['replay-button'].addEventListener('click', function () {\n      replay();\n      state = Demo.normalise({ location: state.location, size: state.size, broken: false, image: state.image }, sizes);\n    });",
    caughtBy: [false, true],
    message: /^from \[[^\]]*,true,[^\]]*\], click "Replay": /,
  },
  {
    name: 'a replay in place (ready banner) resets the image option',
    find: "          result = 'replayed';",
    replace: "          result = 'replayed';\n          state.image = Demo.IMAGE_MODES[0].key;",
    caughtBy: [true], // with no banner window every replay reloads, so this branch never runs
    message: /^from \[[^\]]*,"fail"\], click "[^"]+": /,
  },
  {
    name: 'a city click also resets the image option (feature 10\'s own mutant)',
    find: '{ location: entry.key, broken: false }',
    replace: "{ location: entry.key, broken: false, image: 'none' }",
    caughtBy: [false, true],
    message: /^from \[[^\]]*,"fail"\], click "(London|Berlin|Budapest)": /,
  },
];

function walkWith(sizes, ready, source) {
  return walker().walkEveryClick({ open: (search) => start(search, { sizes, ready, source }), sizes, ready });
}

test('reachability: every control is clicked from every state and the page is checked after each click', async () => {
  await withRealBuild(async (outDir, sizes) => {
    const { Demo } = load();
    const byMode = {};
    for (const ready of [false, true]) {
      const result = walkWith(sizes, ready);
      assert.ok(result.states instanceof Map, 'states is a Map');
      assert.equal(result.states.size, 36, `ready: ${ready}: all 36 states`);
      for (const s of allStates(Demo, sizes)) {
        assert.ok(result.states.has(stateKey(s)), `ready: ${ready}: ${JSON.stringify(s)} is reached`);
      }
      assert.equal(result.clicks, 36 * CONTROLS_PER_STATE, `ready: ${ready}: every control once from every state`);
      for (const [key, { state: s, path }] of result.states) {
        assert.equal(key, stateKey(s));
        assert.equal(path.length, nonDefaults(s, Demo), `ready: ${ready}: ${key} at its shortest path`);
        for (const step of path) {
          assert.ok(Array.isArray(step) && step.length === 2, 'a step is [id, label]');
        }
      }
      byMode[ready] = [...result.states].map(([key, { path }]) => [key, plain(path)]);
    }
    assert.deepEqual(byMode[true], byMode[false], 'the same states and paths whether Replay reloads or replays in place');
  });
});

test('reachability: the walk fails on each mutant the shortest-path check let through, naming the state and the click', async () => {
  await withRealBuild(async (outDir, sizes) => {
    for (const mutant of MUTANTS) {
      const source = mutantSource(mutant.find, mutant.replace);
      for (const ready of [false, true]) {
        const label = `${mutant.name} (ready: ${ready})`;
        if (mutant.caughtBy.includes(ready)) {
          assert.throws(() => walkWith(sizes, ready, source), (err) => {
            assert.equal(err.code, 'ERR_ASSERTION', `${label}: an AssertionError, not a crash: ${err.stack}`);
            assert.match(err.message, mutant.message, label);
            return true;
          }, label);
        } else {
          assert.doesNotThrow(() => walkWith(sizes, ready, source), label);
        }
      }
    }
  });
});

test('reachability: the walk reports which check failed after the click', async () => {
  await withRealBuild(async (outDir, sizes) => {
    // A city click that keeps the broken row: the state after the click is not the one the button means.
    const keepsBroken = mutantSource(MUTANTS[0].find, MUTANTS[0].replace);
    assert.throws(() => walkWith(sizes, false, keepsBroken), /: the state after the click /);
    // Replay that drops the broken row behind the page's back: the state changed although Replay never may.
    const silent = mutantSource(MUTANTS[2].find, MUTANTS[2].replace);
    assert.throws(() => walkWith(sizes, true, silent), /: the state after the click /);
  });
});

// --- the weight budget on the page (milestone 4, feature 3) ---------------------------------
// See docs/milestones/04-package-and-publish/03-weight-budget-check.md. The limit lives once, in
// build/build.js (BUDGET_BYTES); the build writes it into manifest.js as DemoManifest.budget and the
// page shows it from there, formatted with Demo.formatWeight. The dev manifest has no budget.

test('Demo.manifestBudget: the manifest\'s budget when it is a whole number above 0, else null (pure)', () => {
  const { Demo } = load();
  assert.equal(typeof Demo.manifestBudget, 'function');
  assert.equal(Demo.manifestBudget({ sizes: [], budget: 150000 }), 150000);
  assert.equal(Demo.manifestBudget({ budget: 1 }), 1);
  assert.equal(Demo.manifestBudget(manifestOf(SIZES)), null, 'the dev manifest has none');
  assert.equal(Demo.manifestBudget(vm.runInNewContext('({ sizes: [], budget: 2000 })')), 2000, 'another realm\'s manifest');
  for (const manifest of [undefined, null, 'x', 150000, [], {}, { budget: 0 }, { budget: -1 }, { budget: 1.5 }, { budget: '150000' },
    { budget: NaN }, { budget: Infinity }, { budget: 2 ** 53 }, { budget: null }]) {
    assert.equal(Demo.manifestBudget(manifest), null, String(JSON.stringify(manifest)));
  }
});

test('demo/index.html: an empty, hidden #size-budget line right after #size-note; the page states no number itself', () => {
  const html = read(HTML_FILE);
  assert.match(html, /<p id="size-note" class="size-note" hidden>[^<]+<\/p>\s*<p id="size-budget" class="size-note" hidden><\/p>/);
  assert.equal((html.match(/id="size-budget"/g) || []).length, 1);
});

function budgetLine(page) {
  const el = page.doc.getElementById('size-budget');
  assert.ok(el, 'the page has #size-budget');
  return { hidden: el.hidden, text: el.textContent };
}

test('Demo.showBudget: "Budget: <formatWeight(budget)> per zip." shown when there is a budget and at least one weight', () => {
  const { Demo } = load(); // a bare context: showBudget reads only its env
  assert.equal(typeof Demo.showBudget, 'function');
  const info = Demo.sizeInfo(manifestOf(BUILT_ENTRIES));
  const page = fakePage();
  assert.equal(Demo.showBudget({ document: page.doc, budget: 150000, sizeInfo: info }), true);
  assert.deepEqual(budgetLine(page), { hidden: false, text: 'Budget: 150.0 KB per zip.' });
  const other = fakePage();
  assert.equal(Demo.showBudget({ document: other.doc, budget: 2000, sizeInfo: info }), true);
  assert.deepEqual(budgetLine(other), { hidden: false, text: 'Budget: 2.0 KB per zip.' }, 'the number comes from the budget, not the page');
  const odd = fakePage();
  Demo.showBudget({ document: odd.doc, budget: 149951, sizeInfo: info });
  assert.equal(budgetLine(odd).text, 'Budget: ' + Demo.formatWeight(149951) + ' per zip.');
});

test('Demo.showBudget: hidden and empty without a budget or without any weight label; never throws', () => {
  const { Demo } = load();
  const info = Demo.sizeInfo(manifestOf(BUILT_ENTRIES));
  const devInfo = Demo.sizeInfo(manifestOf(SIZES));
  const cases = [
    { budget: null, sizeInfo: info },
    { budget: undefined, sizeInfo: info },
    { budget: 0, sizeInfo: info },
    { budget: '150000', sizeInfo: info },
    { budget: 1.5, sizeInfo: info },
    { budget: 150000, sizeInfo: devInfo },
    { budget: 150000, sizeInfo: [] },
    { budget: 150000, sizeInfo: undefined },
    { budget: 150000, sizeInfo: null },
    { budget: 150000, sizeInfo: [null, 1, 'x', { size: '300x250', label: 42 }, { size: '300x250', label: '' }] },
  ];
  for (const env of cases) {
    const page = fakePage();
    const el = page.doc.getElementById('size-budget');
    el.hidden = false;
    el.textContent = 'stale';
    assert.equal(Demo.showBudget({ document: page.doc, ...env }), false, JSON.stringify(env));
    assert.deepEqual(budgetLine(page), { hidden: true, text: '' }, JSON.stringify(env));
  }
});

test('Demo.showBudget: a page without #size-budget is left alone (returns false, no throw)', () => {
  const { Demo } = load();
  const page = fakePage();
  const el = page.doc.getElementById('size-budget');
  el.parentNode.removeChild(el);
  assert.equal(Demo.showBudget({ document: page.doc, budget: 150000, sizeInfo: Demo.sizeInfo(manifestOf(BUILT_ENTRIES)) }), false);
});

test('Demo.start: the build manifest\'s budget is shown; another budget shows its own number; dev and missing manifests show none', () => {
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  assert.deepEqual(budgetLine(startPage(manifestSource(BUILT_ENTRIES, 150000))), { hidden: false, text: 'Budget: 150.0 KB per zip.' });
  assert.deepEqual(budgetLine(startPage(manifestSource(BUILT_ENTRIES, 2000))), { hidden: false, text: 'Budget: 2.0 KB per zip.' });
  assert.deepEqual(budgetLine(startPage(manifestSource(BUILT_ENTRIES))), { hidden: true, text: '' }, 'no budget in the manifest');
  assert.deepEqual(budgetLine(startPage(manifestSource(SIZES, 150000))), { hidden: true, text: '' }, 'no weights');
  assert.deepEqual(budgetLine(startPage(manifestSource(SIZES))), { hidden: true, text: '' }, 'the dev manifest');
  assert.deepEqual(budgetLine(startPage(null)), { hidden: true, text: '' }, 'no manifest');
});

test('real build: the page shows the build\'s own BUDGET_BYTES from dist/manifest.js', () => {
  const os = require('node:os');
  const { build, BUDGET_BYTES } = require(path.join(ROOT, 'build', 'build.js'));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-demo-budget-'));
  try {
    build({ root: ROOT, outDir });
    const page = startPage(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
    assert.equal(page.context.DemoManifest.budget, BUDGET_BYTES);
    assert.deepEqual(budgetLine(page), { hidden: false, text: 'Budget: ' + page.context.Demo.formatWeight(BUDGET_BYTES) + ' per zip.' });
    assert.equal(budgetLine(page).text, 'Budget: 150.0 KB per zip.');
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

// --- backup image links (milestone 4, feature 6) --------------------------------------------
// See docs/milestones/04-package-and-publish/06-static-backup-images.md. The build lists each size's static
// backup image in manifest.js as backup: 'backup/<size>.png'; the Download group links it right after the
// size's zip. The dev server's manifest has no backup key, so the dev page shows no image links.

const BACKUP_ENTRIES = BUILT_ENTRIES.map((e) => ({ ...e, backup: 'backup/' + e.size + '.png' }));

test('Demo.backupHref: exactly backup/<size>.png of the entry\'s own size, else no link', () => {
  const { Demo } = load();
  assert.equal(typeof Demo.backupHref, 'function');
  for (const size of SIZES) {
    assert.equal(Demo.backupHref({ size, backup: 'backup/' + size + '.png' }), 'backup/' + size + '.png');
  }
  const bad = [
    undefined, null, 'backup/300x250.png', 1, [], {}, { size: '300x250' }, { backup: 'backup/300x250.png' },
    { size: 'big', backup: 'backup/big.png' }, { size: '300x250', backup: 'backup/728x90.png' },
    { size: '300x250', backup: '/backup/300x250.png' }, { size: '300x250', backup: './backup/300x250.png' },
    { size: '300x250', backup: '../backup/300x250.png' }, { size: '300x250', backup: 'https://evil.example/backup/300x250.png' },
    { size: '300x250', backup: 'javascript:alert(1)' }, { size: '300x250', backup: 'backup/300x250.png?x=1' },
    { size: '300x250', backup: 'backup/300x250.PNG' }, { size: '300x250', backup: 'backup/300x250.jpg' },
    { size: '300x250', backup: 'backup\\300x250.png' }, { size: '300x250', backup: 'backup/300x250' },
    { size: '300x250', backup: 'zips/300x250.zip' }, { size: '300x250', backup: '' }, { size: '300x250', backup: null },
  ];
  for (const entry of bad) {
    assert.equal(Demo.backupHref(entry), '', String(JSON.stringify(entry)));
  }
});

test('Demo.sizeInfo: backup is the checked image link of each entry; the dev manifest, old manifests and bad paths give none', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.sizeInfo(manifestOf(BACKUP_ENTRIES)).map((i) => i.backup)), ['backup/300x250.png', 'backup/300x600.png', 'backup/728x90.png']);
  assert.deepEqual(plain(Demo.sizeInfo(manifestOf(BUILT_ENTRIES)).map((i) => i.backup)), ['', '', ''], 'a manifest without images');
  assert.deepEqual(plain(Demo.sizeInfo(manifestOf(SIZES)).map((i) => i.backup)), ['', '', ''], 'the dev manifest');
  const info = plain(Demo.sizeInfo({ sizes: [{ size: '300x250', bytes: 18927, zip: 'zips/300x250.zip', backup: 'backup/728x90.png' }, { size: '728x90', backup: 'backup/728x90.png' }] }));
  assert.deepEqual(info, [
    { size: '300x250', bytes: 18927, label: '19.0 KB', href: 'zips/300x250.zip', backup: '' },
    { size: '728x90', bytes: null, label: '', href: '', backup: 'backup/728x90.png' },
  ]);
});

test('Demo.createDownloads: each size\'s zip link is followed by its backup image link', () => {
  const { Demo } = load();
  const page = fakePage('http://localhost:8790/some/base/');
  const sizeInfo = Demo.sizeInfo(manifestOf(BACKUP_ENTRIES));
  assert.equal(Demo.createDownloads({ document: page.doc, sizeInfo }), 6, 'the number of links made');
  assert.equal(page.doc.getElementById('downloads').hidden, false);
  const links = page.doc.getElementById('download-links').children;
  assert.deepEqual(links.map((a) => a.getAttribute('href')), [
    'zips/300x250.zip', 'backup/300x250.png', 'zips/300x600.zip', 'backup/300x600.png', 'zips/728x90.zip', 'backup/728x90.png',
  ]);
  for (const [i, entry] of BACKUP_ENTRIES.entries()) {
    const zip = links[2 * i];
    assert.equal(zip.textContent, `${entry.size}.zip`);
    assert.equal(zip.getAttribute('aria-label'), `${entry.size}.zip, 19.0 KB zipped`, 'the zip link is unchanged');
    const a = links[2 * i + 1];
    assert.equal(a.tagName, 'A');
    assert.equal(a.getAttribute('class'), 'download-link');
    assert.equal(new URL(a.getAttribute('href'), page.location.href).pathname, `/some/base/backup/${entry.size}.png`, 'works from a sub-path');
    assert.equal(a.getAttribute('download'), '', 'saves the file instead of opening it');
    assert.equal(a.textContent, `${entry.size}.png`);
    assert.equal(a.getAttribute('aria-label'), `${entry.size}.png, static backup image`);
    assert.equal(a.hasAttribute('target'), false);
  }
});

test('Demo.createDownloads: no image link without its zip link, for a bad path, or twice for a size', () => {
  const { Demo } = load();
  const cases = [
    [[{ size: '300x250', href: '', backup: 'backup/300x250.png' }], []],
    [[{ size: '300x250', href: 'zips/300x250.zip', backup: 'https://evil.example/backup/300x250.png' }], ['zips/300x250.zip']],
    [[{ size: '300x250', href: 'zips/300x250.zip', backup: 'backup/728x90.png' }], ['zips/300x250.zip']],
    [[{ size: '300x250', href: 'zips/300x250.zip' }], ['zips/300x250.zip']],
    [[{ size: '300x250', href: 'zips/300x250.zip', backup: 'backup/300x250.png' }, { size: '300x250', href: 'zips/300x250.zip', backup: 'backup/300x250.png' }], ['zips/300x250.zip', 'backup/300x250.png']],
  ];
  for (const [sizeInfo, hrefs] of cases) {
    const page = fakePage();
    assert.equal(Demo.createDownloads({ document: page.doc, sizeInfo }), hrefs.length, JSON.stringify(sizeInfo));
    assert.deepEqual(page.doc.getElementById('download-links').children.map((a) => a.getAttribute('href')), hrefs);
    assert.equal(page.doc.getElementById('downloads').hidden, hrefs.length === 0);
  }
});

test('Demo.start: a manifest with images links them; the dev manifest still gives no links and no new globals', () => {
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const built = startPage(manifestSource(BACKUP_ENTRIES, 150000));
  assert.deepEqual(built.doc.getElementById('download-links').children.map((a) => a.getAttribute('href')), BACKUP_ENTRIES.flatMap((e) => [e.zip, e.backup]));
  const dev = startPage(manifestSource(SIZES));
  assert.deepEqual(dev.doc.getElementById('download-links').children, []);
  assert.equal(dev.doc.getElementById('downloads').hidden, true);
  assert.deepEqual(Object.keys(built.context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout']);
});

test('real build: the page links each size\'s backup image, and the link opens the published PNG', () => {
  const os = require('node:os');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-demo-backup-'));
  try {
    require(path.join(ROOT, 'build', 'build.js')).build({ root: ROOT, outDir });
    const page = startPage(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
    const hrefs = page.doc.getElementById('download-links').children.map((a) => a.getAttribute('href'));
    assert.deepEqual(hrefs.filter((h) => h.startsWith('backup/')), SIZES.map((s) => `backup/${s}.png`));
    for (const href of hrefs.filter((h) => h.startsWith('backup/'))) {
      const data = fs.readFileSync(path.join(outDir, ...href.split('/')));
      assert.deepEqual(data.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), `${href} is a PNG`);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('demo/index.html names no image: the image links come from the manifest', () => {
  assert.doesNotMatch(read(HTML_FILE), /\.png\b|backup\//);
});

// --- lifecycle timing log (milestone 3, feature 11) --------------------------------------------
// The banner records Banner.timings ([{ step, ms }], ms from performance.now()); the page lists them
// in #timings (inside #problems) as "Enabler ready 1.42 s". Pure: Demo.formatSeconds, TIMING_LABELS,
// timingRows, readTimings. Demo.createTimingLog(env) polls the frame until 'complete' or 15 s; the
// controller's env.onReplay(frame, state) lets Demo.start re-watch after a replay in place.

const TIMING_LABELS = {
  start: 'Banner scripts running',
  init: 'Enabler ready',
  pageLoaded: 'Page loaded',
  visible: 'Banner visible',
  'image-load': 'Image loaded',
  'image-error': 'Image failed, fallback shown',
  'image-timeout': 'Image timed out, fallback shown',
  revealed: 'Banner revealed',
  complete: 'Animation finished',
  replay: 'Replay started',
};
const TIMINGS_WAIT = 'Waiting for the banner…';
const TIMINGS_TIMEOUT = 'The banner did not report its timeline.';
const FULL_TIMINGS = [
  { step: 'start', ms: 312.4 },
  { step: 'init', ms: 1420 },
  { step: 'pageLoaded', ms: 1426 },
  { step: 'visible', ms: 1431 },
  { step: 'image-load', ms: 1610 },
  { step: 'revealed', ms: 1611 },
  { step: 'complete', ms: 7212 },
];

// A same-origin banner window with these timings (copied, so later pushes are the test's own).
function timedWindow(timings) {
  // Revealed (#banner is-ready), so the problem list and the feed table stop polling in Demo.start tests.
  const win = {
    replays: 0,
    Banner: { offerProblems: [], fitProblems: [], timings: timings.slice() },
    document: { getElementById(id) { return id === 'banner' ? bannerRoot('banner is-ready') : null; } },
  };
  win.Banner.replay = function () {
    win.replays += 1;
    return true;
  };
  return win;
}

function timingView(page) {
  const items = page.doc.getElementById('timings-list').children;
  return items.map((li) => {
    const spans = li.children;
    if (li.getAttribute('class') === 'timing') {
      assert.equal(spans.length, 2, 'a row holds a label and a time');
      assert.equal(spans[0].tagName, 'SPAN');
      assert.equal(spans[0].getAttribute('class'), 'timing-label');
      assert.equal(spans[1].getAttribute('class'), 'timing-time');
      return [spans[0].textContent, spans[1].textContent];
    }
    assert.equal(li.getAttribute('class'), 'timing-wait');
    return li.textContent;
  });
}

function startWithTimings(search = '') {
  const context = load();
  const page = fakePage(PAGE_URL + search);
  const timers = fakeTimers();
  const log = context.Demo.createTimingLog({ document: page.doc, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  return { Demo: context.Demo, log, timers, ...page };
}

test('timings: formatSeconds gives seconds with two decimals, and nothing for anything else', () => {
  const { Demo } = load();
  assert.equal(Demo.formatSeconds(1420), '1.42 s');
  assert.equal(Demo.formatSeconds(0), '0.00 s');
  assert.equal(Demo.formatSeconds(12346), '12.35 s');
  assert.equal(Demo.formatSeconds(7212), '7.21 s');
  for (const bad of [NaN, Infinity, -Infinity, -1, null, undefined, '1420', {}, [], true]) {
    assert.equal(Demo.formatSeconds(bad), '', String(bad));
  }
});

test('timings: the labels table and the not-measured text', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.TIMING_LABELS), TIMING_LABELS);
  assert.equal(Demo.NOT_MEASURED_TEXT, 'not measured');
});

test('timings: timingRows maps known steps to labels and times, in order, skipping the rest', () => {
  const { Demo } = load();
  assert.deepEqual(plain(Demo.timingRows(FULL_TIMINGS)), [
    { step: 'start', label: 'Banner scripts running', time: '0.31 s' },
    { step: 'init', label: 'Enabler ready', time: '1.42 s' },
    { step: 'pageLoaded', label: 'Page loaded', time: '1.43 s' },
    { step: 'visible', label: 'Banner visible', time: '1.43 s' },
    { step: 'image-load', label: 'Image loaded', time: '1.61 s' },
    { step: 'revealed', label: 'Banner revealed', time: '1.61 s' },
    { step: 'complete', label: 'Animation finished', time: '7.21 s' },
  ]);
  const throwing = {};
  Object.defineProperty(throwing, 'step', { get() { throw new Error('boom'); } });
  assert.deepEqual(plain(Demo.timingRows([
    null, 3, 'init', { step: 'nope', ms: 1 }, { step: 'toString', ms: 1 }, { ms: 5 }, throwing,
    { step: 'image-error', ms: null }, { step: 'image-timeout', ms: NaN }, { step: 'replay', ms: 9000 },
  ])), [
    { step: 'image-error', label: 'Image failed, fallback shown', time: 'not measured' },
    { step: 'image-timeout', label: 'Image timed out, fallback shown', time: 'not measured' },
    { step: 'replay', label: 'Replay started', time: '9.00 s' },
  ]);
  for (const bad of [undefined, null, {}, 'start', 7]) assert.deepEqual(plain(Demo.timingRows(bad)), []);
});

test('timings: readTimings copies Banner.timings from a readable window, else null', () => {
  const { Demo } = load();
  const win = timedWindow(FULL_TIMINGS);
  const copy = Demo.readTimings(win);
  assert.deepEqual(plain(copy), FULL_TIMINGS);
  assert.notEqual(copy, win.Banner.timings, 'a new array');
  win.Banner.timings.push({ step: 'replay', ms: 1 });
  assert.equal(copy.length, FULL_TIMINGS.length);
  for (const bad of [null, undefined, {}, { Banner: {} }, { Banner: { timings: 'x' } }, crossOriginWindow()]) {
    assert.equal(Demo.readTimings(bad), null);
  }
  assert.deepEqual(plain(Demo.readTimings(timedWindow([]))), []);
});

test('timings: the markup has #timings inside #problems, after the problem list, with no controls', () => {
  const page = fakePage();
  const problems = page.doc.getElementById('problems');
  const box = page.doc.getElementById('timings');
  assert.ok(box, '#timings exists');
  assert.equal(box.parentNode, problems, 'inside #problems');
  const kids = problems.children;
  assert.ok(kids.indexOf(box) > kids.indexOf(page.doc.getElementById('problems-list')), 'after the problem list');
  assert.equal(box.hidden, true, 'hidden until the script runs');
  const heading = box.children.find((el) => el.tagName === 'H3');
  assert.equal(heading.textContent.trim(), 'Banner timeline');
  const note = box.children.find((el) => el.getAttribute('class') === 'timings-note');
  assert.match(note.textContent, /Measured in this browser/);
  const list = page.doc.getElementById('timings-list');
  assert.equal(list.tagName, 'OL');
  assert.equal(list.parentNode, box);
  const walkTree = (node, out) => {
    if (node.nodeType === 1) {
      out.push(node.tagName);
      for (const c of node.childNodes) walkTree(c, out);
    }
    return out;
  };
  const tags = walkTree(box, []);
  for (const tag of ['BUTTON', 'A', 'INPUT', 'SELECT']) assert.equal(tags.includes(tag), false, `no ${tag} in #timings`);
});

test('timings: createTimingLog needs #timings and #timings-list, shows the box and the waiting line', () => {
  const page = startWithTimings();
  assert.equal(page.doc.getElementById('timings').hidden, false);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT]);
  assert.equal(page.timers.pending(), 0, 'no polling before watch');
  for (const id of ['timings', 'timings-list']) {
    const { Demo } = load();
    const p = fakePage();
    const el = p.doc.getElementById(id);
    el.parentNode.removeChild(el);
    assert.throws(() => Demo.createTimingLog({ document: p.doc, setTimeout() {}, clearTimeout() {} }),
      (err) => err.name === 'TypeError' && err.message.includes('#' + id));
  }
});

test('timings: watch fills the list as the banner records, and stops at Animation finished', () => {
  const page = startWithTimings();
  const frame = page.doc.createElement('iframe');
  page.doc.body.appendChild(frame);
  const watch = page.log.watch; // detached, as an onFrame callback calls it
  watch(frame);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT]);
  page.timers.advance(250);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT], 'no window yet');
  frame.win = timedWindow(FULL_TIMINGS.slice(0, 2));
  page.timers.advance(250);
  assert.deepEqual(timingView(page), [['Banner scripts running', '0.31 s'], ['Enabler ready', '1.42 s']]);
  frame.win.Banner.timings.push(...FULL_TIMINGS.slice(2, 6));
  page.timers.advance(250);
  assert.equal(timingView(page).length, 6);
  assert.equal(page.timers.pending(), 1, 'still polling before complete');
  frame.win.Banner.timings.push(FULL_TIMINGS[6]);
  page.timers.advance(250);
  assert.deepEqual(timingView(page).at(-1), ['Animation finished', '7.21 s']);
  assert.equal(page.timers.pending(), 0, 'stopped at complete');
});

test('timings: a newer watch drops the older one; a finished frame shows at once', () => {
  const page = startWithTimings();
  const a = page.doc.createElement('iframe');
  const b = page.doc.createElement('iframe');
  page.doc.body.appendChild(a);
  page.doc.body.appendChild(b);
  page.log.watch(a);
  page.log.watch(b);
  a.win = timedWindow(FULL_TIMINGS);
  page.timers.advance(1000);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT], 'a is stale');
  assert.equal(page.timers.pending(), 1, 'one poll running');
  page.log.watch(a);
  assert.equal(timingView(page).length, 7, 'a frame that is done is shown with no timer');
  assert.equal(page.timers.pending(), 0);
});

test('timings: after 15 s with no timings the list says so; rows already shown stay', () => {
  const page = startWithTimings();
  const frame = page.doc.createElement('iframe');
  page.doc.body.appendChild(frame);
  page.log.watch(frame);
  page.timers.advance(14999);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT]);
  page.timers.advance(1);
  assert.deepEqual(timingView(page), [TIMINGS_TIMEOUT]);
  assert.equal(page.timers.pending(), 0);

  const page2 = startWithTimings();
  const f2 = page2.doc.createElement('iframe');
  page2.doc.body.appendChild(f2);
  f2.win = timedWindow(FULL_TIMINGS.slice(0, 6)); // no GSAP: no complete step
  page2.log.watch(f2);
  page2.timers.advance(20000);
  assert.equal(timingView(page2).length, 6, 'rows kept');
  assert.deepEqual(timingView(page2).at(-1), ['Banner revealed', '1.61 s']);
  assert.equal(page2.timers.pending(), 0, 'stopped');
});

test('timings: the controller calls onReplay after a replay in place, not on a reload', () => {
  const context = load();
  const page = fakePage(PAGE_URL, { ready: true });
  const replays = [];
  const frames = [];
  const controller = context.Demo.createController({
    document: page.doc, history: page.history, location: page.location, sizes: SIZES,
    onFrame(frame) { frames.push(frame); },
    onReplay(frame, state) { replays.push({ frame, state: plain(state) }); },
  });
  frameOf(page).win = bannerWindow(true);
  page.doc.getElementById('replay-button').click();
  assert.equal(replays.length, 1);
  assert.equal(replays[0].frame, frameOf(page));
  assert.deepEqual(replays[0].state, plain(controller.getState()));
  button(page, 'location-switch', 'London').click(); // the selected one: a replay in place
  assert.equal(replays.length, 2);
  const framesBefore = frames.length;
  frameOf(page).win = bannerWindow(false); // cannot replay: reloads
  page.doc.getElementById('replay-button').click();
  assert.equal(replays.length, 2, 'no onReplay for a reload');
  assert.equal(frames.length, framesBefore + 1, 'the reload goes through onFrame');
});

test('Demo.start: the timing log resets and refills on a switch and on Replay', () => {
  const page = fakePage(PAGE_URL);
  const timers = fakeTimers();
  const { manifestSource } = require(path.join(ROOT, 'build', 'build.js'));
  const context = vm.createContext({ document: page.doc, history: page.history, location: page.location, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  vm.runInContext(manifestSource(SIZES), context);
  vm.runInContext(read(SCRIPT_FILE), context, { filename: SCRIPT_FILE });
  assert.equal(page.doc.getElementById('timings').hidden, false);
  assert.deepEqual(timingView(page), [TIMINGS_WAIT]);
  frameOf(page).win = timedWindow(FULL_TIMINGS);
  timers.advance(250);
  assert.equal(timingView(page).length, 7);

  button(page, 'location-switch', 'Berlin').click();
  assert.deepEqual(timingView(page), [TIMINGS_WAIT], 'a new frame resets the list');
  const win = timedWindow(FULL_TIMINGS);
  frameOf(page).win = win;
  timers.advance(250);
  assert.equal(timingView(page).length, 7);

  // The real banner cuts back to revealed and records replay when Banner.replay() runs.
  win.Banner.replay = function () {
    win.Banner.timings.splice(6);
    win.Banner.timings.push({ step: 'replay', ms: 20000 });
    return true;
  };
  page.doc.getElementById('replay-button').click();
  assert.deepEqual(timingView(page).slice(-2), [['Banner revealed', '1.61 s'], ['Replay started', '20.00 s']], 'shown at once on replay');
  assert.equal(timers.pending(), 1, 'polling again until complete');
  win.Banner.timings.push({ step: 'complete', ms: 25600 });
  timers.advance(250);
  assert.deepEqual(timingView(page).at(-1), ['Animation finished', '25.60 s']);
  assert.deepEqual(Object.keys(context).sort(), ['Demo', 'DemoManifest', 'clearTimeout', 'document', 'history', 'location', 'setTimeout']);
});

test('timings: demo.css styles the log without a new media block or order', () => {
  const css = read(STYLE_FILE);
  for (const sel of ['.timings', '.timings-list', '.timing', '.timing-time']) {
    assert.match(css, new RegExp('(^|\\n|,)\\s*' + sel.replace('.', '\\.') + '\\s*[,{]'), `${sel} has a rule`);
  }
  assert.equal((css.match(/@media/g) || []).length, 1);
});
