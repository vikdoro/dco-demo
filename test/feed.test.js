'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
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
const URL_FIELDS = ['Destination_Image', 'Exit_URL'];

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

function feedRow() {
  const { context } = loadFeed();
  return context.devDynamicContent[FEED_NAME][0];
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

test('feed.js is a classic script with no module syntax', () => {
  const source = fs.readFileSync(FEED_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
});

test('feed.js defines a global devDynamicContent holding only the Vela_Air_Offers feed', () => {
  const { context } = loadFeed();
  const ddc = context.devDynamicContent;
  assert.ok(ddc && typeof ddc === 'object', 'devDynamicContent is a global object');
  assert.deepEqual(Object.keys(ddc), [FEED_NAME]);
  assert.ok(Array.isArray(ddc[FEED_NAME]), `${FEED_NAME} is an array`);
  assert.equal(ddc[FEED_NAME].length, 1, 'milestone 1 has exactly one row');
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

test('row 0 has exactly the plan fields plus _id', () => {
  const row = feedRow();
  assert.deepEqual(Object.keys(row).sort(), [...FIELDS].sort());
  assert.equal(row._id, 0);
});

test('row 0 is the EN London to Rome offer', () => {
  const row = feedRow();
  assert.equal(row.Origin_City, 'London');
  assert.equal(row.Destination_City, 'Rome');
  assert.match(row.Price_Text, /£/, 'price arrives pre-formatted in pounds');
});

test('text fields are non-empty trimmed strings', () => {
  const row = feedRow();
  for (const field of TEXT_FIELDS) {
    assert.equal(typeof row[field], 'string', `${field} is a string`);
    assert.notEqual(row[field], '', `${field} is not empty`);
    assert.equal(row[field], row[field].trim(), `${field} is trimmed`);
  }
});

test('Badge is an empty string for the EN row', () => {
  assert.equal(feedRow().Badge, '');
});

test('Background_Color is a six-digit hex colour', () => {
  assert.match(feedRow().Background_Color, /^#[0-9A-Fa-f]{6}$/);
});

test('URL fields are objects holding only a non-empty Url string', () => {
  const row = feedRow();
  for (const field of URL_FIELDS) {
    assert.ok(isPlainObject(row[field]), `${field} is a plain object`);
    assert.deepEqual(Object.keys(row[field]), ['Url'], `${field} has only Url`);
    assert.equal(typeof row[field].Url, 'string');
    assert.notEqual(row[field].Url.trim(), '', `${field}.Url is not empty`);
  }
});

test('Exit_URL is an https example.com URL', () => {
  const url = new URL(feedRow().Exit_URL.Url);
  assert.equal(url.protocol, 'https:');
  assert.match(url.hostname, /(^|\.)example\.com$/);
});

test('Destination_Image.Url is images/rome.svg relative to the banner root', () => {
  assert.equal(feedRow().Destination_Image.Url, 'images/rome.svg');
});

test('the Rome scene exists where the feed URL points, under src/shared/', () => {
  const file = path.join(SHARED, feedRow().Destination_Image.Url);
  assert.ok(fs.existsSync(file), `${path.relative(ROOT, file)} exists`);
  assert.ok(fs.statSync(file).isFile());
});

test('the Rome scene is a small, self-contained square SVG', () => {
  const file = path.join(SHARED, 'images', 'rome.svg');
  const size = fs.statSync(file).size;
  assert.ok(size < 20 * 1024, `rome.svg is ${size} bytes, must be under 20 KB`);

  const svg = fs.readFileSync(file, 'utf8');
  const root = svg.match(/<svg\b[^>]*>/);
  assert.ok(root, 'has a root <svg> element');
  assert.match(root[0], /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(root[0], /viewBox="0 0 600 600"/);

  assert.doesNotMatch(svg, /<script\b/i, 'no <script>');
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
