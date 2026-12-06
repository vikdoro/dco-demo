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

// Row index -> market. Row 0 stays EN until row selection (feature 2) changes what Enabler gets.
const MARKETS = {
  en: { index: 0, origin: 'London', destination: 'Rome', image: 'images/rome.svg' },
  de: { index: 1, origin: 'Berlin', destination: 'Barcelona', image: 'images/barcelona.svg' },
  hu: { index: 2, origin: 'Budapest', destination: 'Lisszabon', image: 'images/lisbon.svg' },
};

// Runs feed.js as a classic browser script with a fake Enabler that records calls.
function loadFeed() {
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
  const context = vm.createContext({ Enabler });
  vm.runInContext(source, context, { filename: FEED_FILE });
  return { source, calls, context };
}

function feedRows() {
  return loadFeed().context.devDynamicContent[FEED_NAME];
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
  for (let i = 0; i < 3; i++) {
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

test('feed.js defines a global devDynamicContent holding only the Vela_Air_Offers feed, with three rows', () => {
  const ddc = loadFeed().context.devDynamicContent;
  assert.ok(ddc && typeof ddc === 'object', 'devDynamicContent is a global object');
  assert.deepEqual(Object.keys(ddc), [FEED_NAME]);
  assert.ok(Array.isArray(ddc[FEED_NAME]), `${FEED_NAME} is an array`);
  assert.equal(ddc[FEED_NAME].length, 3, 'EN, DE and HU rows');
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

test('text fields are non-empty trimmed NFC strings in every row', () => {
  feedRows().forEach((r, i) => {
    for (const field of TEXT_FIELDS) {
      assert.equal(typeof r[field], 'string', `row ${i} ${field} is a string`);
      assert.notEqual(r[field], '', `row ${i} ${field} is not empty`);
      assert.equal(r[field], r[field].trim(), `row ${i} ${field} is trimmed`);
      assert.equal(r[field], r[field].normalize('NFC'), `row ${i} ${field} is NFC (precomposed accents)`);
      assert.doesNotMatch(r[field], /\s{2}|[\t\n\r]/, `row ${i} ${field} has single plain spacing`);
    }
  });
});

test('Background_Color is a distinct six-digit hex colour dark enough for white text in every row', () => {
  const colours = feedRows().map((r) => r.Background_Color);
  for (const colour of colours) {
    assert.match(colour, /^#[0-9A-Fa-f]{6}$/);
    // 4.5:1 against white means luminance <= 0.183.
    assert.ok(luminance(colour) <= 0.183, `${colour} has at least 4.5:1 contrast with white`);
  }
  assert.equal(new Set(colours.map((c) => c.toLowerCase())).size, colours.length, 'each row has its own colour');
});

test('URL fields are objects holding only a non-empty Url string in every row', () => {
  feedRows().forEach((r, i) => {
    for (const field of URL_FIELDS) {
      assert.ok(isPlainObject(r[field]), `row ${i} ${field} is a plain object`);
      assert.deepEqual(Object.keys(r[field]), ['Url'], `row ${i} ${field} has only Url`);
      assert.equal(typeof r[field].Url, 'string');
      assert.notEqual(r[field].Url.trim(), '', `row ${i} ${field}.Url is not empty`);
      assert.equal(r[field].Url, r[field].Url.trim(), `row ${i} ${field}.Url is trimmed`);
    }
  });
});

test('Exit_URL is a distinct https example.com URL in every row', () => {
  const urls = feedRows().map((r) => r.Exit_URL.Url);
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

test('every row\'s scene exists where its feed URL points, under src/shared/', () => {
  feedRows().forEach((r, i) => {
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

test('src/shared/images holds exactly the three scenes the feed uses', () => {
  // Copy into a host array: feedRows() comes from the vm context, and strict deepEqual
  // rejects an array built from another realm's Array.prototype.
  const used = Array.from(feedRows(), (r) => path.basename(r.Destination_Image.Url)).sort();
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
