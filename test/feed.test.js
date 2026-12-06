'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const IMAGES = path.join(SHARED, 'images');
const FEED_FILE = path.join(SHARED, 'feed.js');
const ROW_FILE = path.join(SHARED, 'row.js');
const FEED_NAME = 'Vela_Air_Offers';

const FIELDS = [
  '_id',
  'Origin_City',
  'Destination_City',
  'Headline',
  'Price_Text',
  'Travel_Period',
  'CTA',
  'Destination_Image',
  'Background_Color',
  'Exit_URL',
  'Badge',
];
const TEXT_FIELDS = [
  'Origin_City',
  'Destination_City',
  'Headline',
  'Price_Text',
  'Travel_Period',
  'CTA',
  'Background_Color',
];
// The copy a viewer reads, in the order the banner shows it.
const COPY_FIELDS = ['Headline', 'Price_Text', 'Travel_Period', 'CTA'];
const URL_FIELDS = ['Destination_Image', 'Exit_URL'];

// Sheet row index -> market. With no ?row= query the feed keeps this order; row selection
// (feature 2) moves the chosen row to index 0, see the ?row= tests at the end.
const MARKETS = {
  en: { index: 0, origin: 'London', destination: 'Rome', image: 'images/rome.svg' },
  de: { index: 1, origin: 'Berlin', destination: 'Barcelona', image: 'images/barcelona.svg' },
  hu: { index: 2, origin: 'Budapest', destination: 'Lisszabon', image: 'images/lisbon.svg' },
};

// Runs row.js then feed.js as classic browser scripts, in page order, with a fake Enabler
// that records calls. Like a browser, window is the global object itself and
// location.search is '' or a '?'-prefixed, still-encoded query string.
function loadFeed(search = '') {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  const calls = [];
  const Enabler = new Proxy(
    {},
    {
      get(_target, name) {
        return (...args) => {
          calls.push({ name: String(name), args });
        };
      },
    },
  );
  const context = vm.createContext({ Enabler, location: { search } });
  context.window = context;
  vm.runInContext(fs.readFileSync(ROW_FILE, 'utf8'), context, { filename: ROW_FILE });
  vm.runInContext(source, context, { filename: FEED_FILE });
  return { source, calls, context };
}

function feedRows() {
  return loadFeed().context.devDynamicContent[FEED_NAME];
}

// The three market rows (EN, DE, HU), without the deliberately broken row 3 (feature 4).
function marketRows() {
  return feedRows().slice(0, 3);
}

const BROKEN_INDEX = 3;

function brokenRow() {
  return feedRows()[BROKEN_INDEX];
}

function row(market) {
  return feedRows()[MARKETS[market].index];
}

function copyText(r) {
  return COPY_FIELDS.map((f) => r[f]).join(' ');
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== null &&
    Object.getPrototypeOf(Object.getPrototypeOf(value)) === null
  );
}

// WCAG relative luminance of a #RRGGBB colour.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// --- the script itself ---

test('feed.js is a classic ES5 script with no module syntax', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /\b(?:let|const|class)\s/, 'no let, const or class');
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /`/, 'no template literals');
});

test('feed.js sets every field in Studio\'s generated style, one assignment per field per row', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  for (let i = 0; i < 4; i++) {
    for (const field of FIELDS) {
      const target = URL_FIELDS.includes(field) ? `${field}.Url` : field;
      const pattern = new RegExp(
        `^devDynamicContent\\.${FEED_NAME}\\[${i}\\]\\.${target.replace('.', '\\.')} = `,
        'm',
      );
      assert.match(source, pattern, `row ${i} assigns ${target} Studio-style`);
    }
  }
});

test('feed.js defines a global devDynamicContent holding only the Vela_Air_Offers feed, with four rows', () => {
  const ddc = loadFeed().context.devDynamicContent;
  assert.ok(ddc && typeof ddc === 'object', 'devDynamicContent is a global object');
  assert.deepEqual(Object.keys(ddc), [FEED_NAME]);
  assert.ok(Array.isArray(ddc[FEED_NAME]), `${FEED_NAME} is an array`);
  assert.equal(ddc[FEED_NAME].length, 4, 'EN, DE, HU and the broken row');
});

test('feed.js passes devDynamicContent to Enabler.setDevDynamicContent once and calls nothing else', () => {
  const { calls, context } = loadFeed();
  assert.deepEqual(
    calls.map((c) => c.name),
    ['setDevDynamicContent'],
  );
  assert.equal(calls[0].args.length, 1);
  assert.equal(calls[0].args[0], context.devDynamicContent, 'passes the same object');
});

// --- every row ---

test('every row has exactly the plan fields plus _id, and _id is its index', () => {
  feedRows().forEach((r, i) => {
    assert.ok(isPlainObject(r), `row ${i} is a plain object`);
    assert.deepEqual(Object.keys(r).sort(), [...FIELDS].sort(), `row ${i} fields`);
    assert.equal(r._id, i, `row ${i} _id`);
  });
});

test('rows are EN London to Rome, DE Berlin to Barcelona, HU Budapest to Lisszabon, in that order', () => {
  for (const [market, m] of Object.entries(MARKETS)) {
    const r = feedRows()[m.index];
    assert.equal(r.Origin_City, m.origin, `${market} origin`);
    assert.equal(r.Destination_City, m.destination, `${market} destination`);
  }
});

test('text fields are non-empty trimmed NFC strings in every market row', () => {
  marketRows().forEach((r, i) => {
    for (const field of TEXT_FIELDS) {
      assert.equal(typeof r[field], 'string', `row ${i} ${field} is a string`);
      assert.notEqual(r[field], '', `row ${i} ${field} is not empty`);
      assert.equal(r[field], r[field].trim(), `row ${i} ${field} is trimmed`);
      assert.equal(r[field], r[field].normalize('NFC'), `row ${i} ${field} is NFC (precomposed accents)`);
      assert.doesNotMatch(r[field], /\s{2}|[\t\n\r]/, `row ${i} ${field} has single plain spacing`);
    }
  });
});

test('Background_Color is a distinct six-digit hex colour dark enough for white text in every market row', () => {
  const colours = marketRows().map((r) => r.Background_Color);
  for (const colour of colours) {
    assert.match(colour, /^#[0-9A-Fa-f]{6}$/);
    // 4.5:1 against white means luminance <= 0.183.
    assert.ok(luminance(colour) <= 0.183, `${colour} has at least 4.5:1 contrast with white`);
  }
  assert.equal(new Set(colours.map((c) => c.toLowerCase())).size, colours.length, 'each row has its own colour');
});

test('URL fields are objects holding only a Url string in every row, the broken one too', () => {
  feedRows().forEach((r, i) => {
    for (const field of URL_FIELDS) {
      assert.ok(isPlainObject(r[field]), `row ${i} ${field} is a plain object`);
      assert.deepEqual(Object.keys(r[field]), ['Url'], `row ${i} ${field} has only Url`);
      assert.equal(typeof r[field].Url, 'string');
    }
  });
});

test('URL fields hold a non-empty, trimmed Url in every market row', () => {
  marketRows().forEach((r, i) => {
    for (const field of URL_FIELDS) {
      assert.notEqual(r[field].Url.trim(), '', `row ${i} ${field}.Url is not empty`);
      assert.equal(r[field].Url, r[field].Url.trim(), `row ${i} ${field}.Url is trimmed`);
    }
  });
});

test('Exit_URL is a distinct https example.com URL in every market row', () => {
  const urls = marketRows().map((r) => r.Exit_URL.Url);
  for (const href of urls) {
    const url = new URL(href);
    assert.equal(url.protocol, 'https:');
    assert.match(url.hostname, /(^|\.)example\.com$/);
  }
  assert.equal(new Set(urls).size, urls.length, 'each row has its own landing page');
  assert.equal(row('en').Exit_URL.Url, 'https://www.example.com/vela-air/offers/london-rome', 'EN exit unchanged');
});

test('each row points Destination_Image.Url at its own scene, relative to the banner root', () => {
  for (const [market, m] of Object.entries(MARKETS)) {
    assert.equal(feedRows()[m.index].Destination_Image.Url, m.image, `${market} scene`);
  }
});

test('every market row\'s scene exists where its feed URL points, under src/shared/', () => {
  marketRows().forEach((r, i) => {
    const file = path.join(SHARED, r.Destination_Image.Url);
    assert.ok(fs.existsSync(file), `row ${i}: ${path.relative(ROOT, file)} exists`);
    assert.ok(fs.statSync(file).isFile());
  });
});

// --- market-specific copy ---

test('EN prices in pounds; DE uses "ab <n> €"; HU uses "<n n> Ft-tól"', () => {
  assert.match(row('en').Price_Text, /£/, 'EN price arrives pre-formatted in pounds');
  assert.match(row('de').Price_Text, /^ab \d+ €$/, 'DE price like "ab 49 €"');
  assert.match(row('hu').Price_Text, /^\d{1,3}(?: \d{3})+ Ft-tól$/, 'HU price like "19 990 Ft-tól"');
});

test('DE has the longest copy: longest headline and the most copy overall', () => {
  const de = row('de');
  assert.ok(de.Headline.length >= 40, `DE headline is ${de.Headline.length} chars, the long-copy case needs at least 40`);
  assert.ok(de.Headline.length <= 60, `DE headline is ${de.Headline.length} chars, keep it at most 60`);
  for (const other of ['en', 'hu']) {
    const r = row(other);
    assert.ok(de.Headline.length > r.Headline.length, `DE headline is longer than ${other.toUpperCase()}`);
    assert.ok(copyText(de).length > copyText(r).length, `DE copy is longer than ${other.toUpperCase()}`);
    assert.ok(de.CTA.length >= r.CTA.length, `DE CTA is at least as long as ${other.toUpperCase()}`);
  }
});

test('HU copy uses ő and ű, and none of their usual look-alikes', () => {
  const hu = copyText(row('hu'));
  assert.match(hu, /ő/, 'has ő (U+0151)');
  assert.match(hu, /ű/, 'has ű (U+0171)');
  assert.doesNotMatch(hu, /[õôûũ]/i, 'no õ, ô, û or ũ standing in for ő or ű');
});

test('copy is written in each market\'s language', () => {
  assert.match(copyText(row('de')), /[äöüß]/i, 'DE copy has German characters');
  assert.doesNotMatch(copyText(row('en')), /[^\x20-\x7E£]/, 'EN copy is plain ASCII plus £');
});

test('exactly one row carries a Badge: EN, "Last seats"; the others send an empty string', () => {
  const badged = feedRows().filter((r) => r.Badge !== '');
  assert.equal(badged.length, 1, 'one badged row');
  assert.equal(row('en').Badge, 'Last seats');
  assert.equal(row('de').Badge, '', 'DE Badge is the empty string Studio sends for an empty cell');
  assert.equal(row('hu').Badge, '', 'HU Badge is the empty string Studio sends for an empty cell');
});

// --- scenes ---

function sceneFiles() {
  return fs
    .readdirSync(IMAGES)
    .filter((name) => name.endsWith('.svg'))
    .sort();
}

test('src/shared/images holds exactly the three scenes the market rows use', () => {
  // Copy into a host array: feedRows() comes from the vm context, and strict deepEqual
  // rejects an array built from another realm's Array.prototype.
  const used = Array.from(marketRows(), (r) => path.basename(r.Destination_Image.Url)).sort();
  assert.deepEqual(sceneFiles(), used);
  assert.deepEqual(used, ['barcelona.svg', 'lisbon.svg', 'rome.svg']);
});

for (const name of ['rome.svg', 'barcelona.svg', 'lisbon.svg']) {
  test(`the ${name} scene is a small, self-contained square SVG`, () => {
    const file = path.join(IMAGES, name);
    assert.ok(fs.existsSync(file), `${name} exists`);
    const size = fs.statSync(file).size;
    assert.ok(size < 20 * 1024, `${name} is ${size} bytes, must be under 20 KB`);

    const svg = fs.readFileSync(file, 'utf8');
    const root = svg.match(/<svg\b[^>]*>/);
    assert.ok(root, 'has a root <svg> element');
    assert.match(root[0], /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(root[0], /viewBox="0 0 600 600"/);

    assert.doesNotMatch(svg, /<script\b/i, 'no <script>');
    assert.doesNotMatch(svg, /\son[a-z]+\s*=/i, 'no event handler attributes');
    assert.doesNotMatch(svg, /<image\b/i, 'no <image>');
    assert.doesNotMatch(svg, /<foreignObject\b/i, 'no <foreignObject>');
    assert.doesNotMatch(svg, /<text\b/i, 'no <text>; copy lives in HTML');
    assert.doesNotMatch(svg, /@import/i, 'no @import');
    assert.doesNotMatch(svg, /@font-face/i, 'no web fonts');
    assert.doesNotMatch(svg, /data:/i, 'no data: URIs');

    const hrefs = [...svg.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/g)].map((m) => m[1]);
    for (const href of hrefs) {
      assert.match(href, /^#/, `href "${href}" is a local fragment`);
    }
    const urls = [...svg.matchAll(/url\(\s*['"]?([^'")]*)/g)].map((m) => m[1]);
    for (const url of urls) {
      assert.match(url, /^#/, `url(${url}) is a local fragment`);
    }
  });
}

test('the new scenes are not copies of the Rome scene', () => {
  const rome = fs.readFileSync(path.join(IMAGES, 'rome.svg'), 'utf8');
  for (const name of ['barcelona.svg', 'lisbon.svg']) {
    const file = path.join(IMAGES, name);
    if (!fs.existsSync(file)) assert.fail(`${name} is missing`);
    assert.notEqual(fs.readFileSync(file, 'utf8'), rome, `${name} differs from rome.svg`);
  }
});

// --- row selection (?row=, demo only) ---

// Host-realm list of the _id order Enabler receives for this query string.
function servedIds(search) {
  const { calls } = loadFeed(search);
  assert.equal(calls.length, 1, 'one Enabler call');
  assert.equal(calls[0].name, 'setDevDynamicContent');
  return Array.from(calls[0].args[0][FEED_NAME], (r) => r._id);
}

test('feed.js still ends with Studio\'s setDevDynamicContent line, below a demo-only ?row= comment', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  const lines = source.trimEnd().split('\n');
  assert.equal(lines[lines.length - 1], 'Enabler.setDevDynamicContent(devDynamicContent);', 'last line unchanged');
  const comments = lines.filter((l) => /^\s*\/\//.test(l)).join('\n');
  assert.match(comments, /demo[- ]only/i, 'a comment says the selection is demo-only');
  assert.match(comments, /ad server/i, 'a comment says the ad server picks the row in Studio');
  assert.match(comments, /\?row=/, 'a comment names the ?row= parameter');
  assert.doesNotMatch(source, /feature 2/i, 'no stale "feature 2" note');
});

test('feed.js picks the row through Banner.selectedRowFirst with the page\'s location.search', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  assert.match(
    source,
    /^devDynamicContent\.Vela_Air_Offers = Banner\.selectedRowFirst\(window\.location\.search, devDynamicContent\.Vela_Air_Offers\);$/m,
  );
});

test('with no query, ?row=en or an unknown value, Enabler gets the rows in sheet order', () => {
  assert.deepEqual(servedIds(''), [0, 1, 2, 3]);
  assert.deepEqual(servedIds('?row=en'), [0, 1, 2, 3]);
  assert.deepEqual(servedIds('?row=xx'), [0, 1, 2, 3]);
});

test('?row=de puts the DE row first, ?row=hu the HU row, case-insensitively', () => {
  assert.deepEqual(servedIds('?row=de'), [1, 0, 2, 3]);
  assert.deepEqual(servedIds('?row=DE'), [1, 0, 2, 3]);
  assert.deepEqual(servedIds('?row=hu'), [2, 0, 1, 3]);
  assert.deepEqual(servedIds('?utm_source=x&row=hu'), [2, 0, 1, 3]);
});

test('with ?row=de, Enabler still gets the one devDynamicContent object, and row 0 is the untouched DE row', () => {
  const plain = feedRows();
  const { calls, context } = loadFeed('?row=de');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.length, 1);
  assert.equal(calls[0].args[0], context.devDynamicContent, 'passes the same object');
  const ddc = context.devDynamicContent;
  assert.deepEqual(Object.keys(ddc), [FEED_NAME]);
  assert.equal(ddc[FEED_NAME].length, 4, 'every row is still there');
  const first = ddc[FEED_NAME][0];
  assert.equal(first._id, 1, '_id keeps the sheet id');
  assert.equal(first.Origin_City, 'Berlin');
  assert.deepEqual(Object.keys(first).sort(), [...FIELDS].sort());
  for (const field of TEXT_FIELDS) assert.equal(first[field], plain[1][field], field);
  assert.equal(first.Destination_Image.Url, 'images/barcelona.svg');
  assert.equal(first.Exit_URL.Url, plain[1].Exit_URL.Url);
});

// --- the deliberately broken row (feature 4) ---

test('row 3 is the broken row: a London to Paris offer with realistic sheet mistakes', () => {
  const r = brokenRow();
  assert.ok(isPlainObject(r));
  assert.deepEqual(Object.keys(r).sort(), [...FIELDS].sort(), 'every column is present, as Studio sends them');
  assert.equal(r._id, 3);
  assert.equal(r.Origin_City, 'London');
  assert.equal(r.Destination_City, 'Paris');
  assert.equal(r.Headline, '', 'blank cell');
  assert.equal(r.Price_Text, '#N/A', 'failed price lookup');
  assert.equal(r.Travel_Period, 'Travel Feb to Apr 2027');
  assert.equal(r.CTA, ' ', 'a cell holding only a space');
  assert.deepEqual({ ...r.Destination_Image }, { Url: 'images/paris.svg' });
  assert.equal(r.Background_Color, '#0B3D5', 'colour typo, one digit short');
  assert.deepEqual({ ...r.Exit_URL }, { Url: '' }, 'blank exit cell');
  assert.equal(r.Badge, '');
});

test('the broken row\'s scene does not exist, so it 404s in the browser', () => {
  const file = path.join(SHARED, brokenRow().Destination_Image.Url);
  assert.equal(fs.existsSync(file), false, `${path.relative(ROOT, file)} must not exist`);
});

test('?row=broken puts the broken row first, case-insensitively', () => {
  assert.deepEqual(servedIds('?row=broken'), [3, 0, 1, 2]);
  assert.deepEqual(servedIds('?row=BROKEN'), [3, 0, 1, 2]);
});

test('the demo-only ?row= comment names broken and says row 3 is a deliberately broken test row', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  const comments = source
    .split('\n')
    .filter((l) => /^\s*\/\//.test(l))
    .join('\n');
  assert.match(comments, /en, de, hu, broken/, 'the value list names broken');
  assert.match(comments, /broken/i);
  assert.match(comments, /row 3|fourth row/i, 'the broken row is identified');
});

// --- simulated failing image (?image=fail, demo only, milestone 3 feature 6) ---
// A second demo-only glue statement, right after the ?row= one: Banner.withSimulatedImage swaps
// the shown row's image URL for a file that never exists, so the demo page can show the
// no-image fallback. Everything else Enabler gets stays as the ?row= step left it.

const SIMULATED_URL = 'images/simulated-failure.svg';
const SELECT_LINE = 'devDynamicContent.Vela_Air_Offers = Banner.selectedRowFirst(window.location.search, devDynamicContent.Vela_Air_Offers);';
const IMAGE_LINE = 'devDynamicContent.Vela_Air_Offers = Banner.withSimulatedImage(window.location.search, devDynamicContent.Vela_Air_Offers);';

// What Enabler receives for this query string: the rows as host-realm JSON copies.
function servedRows(search) {
  const { calls } = loadFeed(search);
  assert.equal(calls.length, 1, 'one Enabler call');
  assert.equal(calls[0].name, 'setDevDynamicContent');
  return JSON.parse(JSON.stringify(calls[0].args[0][FEED_NAME]));
}

test('feed.js: the ?image= glue is one statement right after the ?row= one, then Studio\'s last line', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  const lines = source.trimEnd().split('\n');
  const select = lines.indexOf(SELECT_LINE);
  const image = lines.indexOf(IMAGE_LINE);
  assert.notEqual(select, -1, 'the ?row= statement is unchanged');
  assert.notEqual(image, -1, 'the ?image= statement, exactly');
  assert.equal(lines.filter((l) => l === IMAGE_LINE).length, 1);
  assert.ok(select < image, 'the image step runs on the reordered rows');
  for (const l of lines.slice(select + 1, image)) {
    assert.match(l, /^\s*(\/\/.*)?$/, `only comments between the two glue statements: ${l}`);
  }
  for (const l of lines.slice(image + 1, -1)) {
    assert.match(l, /^\s*$/, `nothing but blank lines before Studio's line: ${l}`);
  }
  assert.equal(lines[lines.length - 1], 'Enabler.setDevDynamicContent(devDynamicContent);', 'last line unchanged');
  assert.equal((source.match(/withSimulatedImage/g) || []).length, 1, 'called once, nowhere else in feed.js');
});

test('feed.js: a comment by the ?image= statement says it is demo-only, simulated and sits with the ?row= step', () => {
  const lines = fs.readFileSync(FEED_FILE, 'utf8').trimEnd().split('\n');
  const select = lines.indexOf(SELECT_LINE);
  const image = lines.indexOf(IMAGE_LINE);
  const comment = lines.slice(select + 1, image).join('\n');
  assert.match(comment, /demo[- ]only/i, 'says demo only');
  assert.match(comment, /\?image=fail/, 'names ?image=fail');
  assert.match(comment, /\?row=/, 'ties it to the ?row= step');
  assert.match(comment, /simulat/i, 'says the failure is simulated');
});

test('?image=fail: Enabler gets every row, and only row 0\'s image URL changes', () => {
  const plain = servedRows('');
  const failing = servedRows('?image=fail');
  assert.deepEqual(failing.map((r) => r._id), [0, 1, 2, 3]);
  assert.equal(failing[0].Destination_Image.Url, SIMULATED_URL);
  assert.deepEqual(Object.keys(failing[0]), Object.keys(plain[0]), 'same fields in the same order');
  assert.deepEqual({ ...failing[0], Destination_Image: null }, { ...plain[0], Destination_Image: null }, 'every other field of row 0');
  assert.deepEqual(failing.slice(1), plain.slice(1), 'the other rows are untouched');
});

test('?row=de&image=fail: the DE row is shown with the simulated image; EN keeps its scene', () => {
  const plain = servedRows('?row=de');
  const failing = servedRows('?row=de&image=fail');
  assert.deepEqual(failing.map((r) => r._id), [1, 0, 2, 3]);
  assert.equal(failing[0].Origin_City, 'Berlin');
  assert.equal(failing[0].Destination_Image.Url, SIMULATED_URL);
  assert.deepEqual({ ...failing[0], Destination_Image: null }, { ...plain[0], Destination_Image: null });
  assert.equal(failing[1].Destination_Image.Url, 'images/rome.svg');
  assert.deepEqual(failing.slice(1), plain.slice(1));
});

test('?row=broken&image=fail: the broken row is rewritten too, its other mistakes stay', () => {
  const plain = servedRows('?row=broken');
  const failing = servedRows('?image=FAIL&row=BROKEN');
  assert.deepEqual(failing.map((r) => r._id), [3, 0, 1, 2]);
  assert.equal(failing[0].Destination_Image.Url, SIMULATED_URL);
  assert.equal(failing[0].Price_Text, '#N/A');
  assert.deepEqual({ ...failing[0], Destination_Image: null }, { ...plain[0], Destination_Image: null });
  assert.deepEqual(failing.slice(1), plain.slice(1));
});

test('no ?image=, none, unknown or malformed values: Enabler gets exactly what the ?row= step gives', () => {
  for (const [search, base] of [
    ['?image=none', ''],
    ['?image=slow', ''],
    ['?image=', ''],
    ['?image=%', ''],
    ['?IMAGE=fail', ''],
    ['?row=hu&image=none', '?row=hu'],
    ['?row=hu&image=%E0%A4%A', '?row=hu'],
  ]) {
    assert.deepEqual(servedRows(search), servedRows(base), search);
  }
});

test('?image=fail: Enabler still gets the one devDynamicContent object holding only the feed', () => {
  const { calls, context } = loadFeed('?row=hu&image=fail');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.length, 1);
  assert.equal(calls[0].args[0], context.devDynamicContent);
  assert.deepEqual(Object.keys(context.devDynamicContent), [FEED_NAME]);
  assert.equal(context.devDynamicContent[FEED_NAME].length, 4);
});

test('the simulated URL passes the banner\'s validator, so the preload (not the validator) handles it', () => {
  for (const search of ['?image=fail', '?row=de&image=fail']) {
    const { context } = loadFeed(search);
    for (const name of ['offer.js', 'validate.js']) {
      const file = path.join(SHARED, name);
      vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    }
    const result = context.Banner.validateOffer(context.Banner.readOffer(context.devDynamicContent));
    assert.deepEqual(JSON.parse(JSON.stringify(result.problems)), [], `${search}: no feed problem`);
    assert.equal(result.offer.imageUrl, SIMULATED_URL);
  }
});

test('the simulated image does not exist next to the scenes, so it 404s', () => {
  assert.equal(fs.existsSync(path.join(SHARED, SIMULATED_URL)), false);
  assert.equal(sceneFiles().includes(path.basename(SIMULATED_URL)), false);
});
