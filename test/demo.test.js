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

class FakeElement {
  constructor(doc, tagName) {
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.tagName = String(tagName).toUpperCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = [];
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

// The real demo/index.html <body>, parsed into fake nodes.
function fakePage(url = PAGE_URL) {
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
  const context = options.trapped ? loadTrappedWithHistory() : load();
  const page = fakePage(options.url || PAGE_URL + search);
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
  assert.equal(frame.parentNode.getAttribute('class'), 'stage', 'still in the stage');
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
  assert.equal(sections.length, 3, 'controls, stage, feed row');
  const feed = sections[2];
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
