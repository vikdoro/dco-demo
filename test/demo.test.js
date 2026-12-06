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
