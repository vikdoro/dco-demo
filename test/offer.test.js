'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const OFFER_FILE = path.join(ROOT, 'src', 'shared', 'offer.js');
const FEED_FILE = path.join(ROOT, 'src', 'shared', 'feed.js');
const FEED_NAME = 'Vela_Air_Offers';

const OFFER_KEYS = [
  'originCity',
  'destinationCity',
  'headline',
  'priceText',
  'travelPeriod',
  'cta',
  'imageUrl',
  'backgroundColor',
  'exitUrl',
];

// Runs offer.js as a classic browser script in a context holding only `globals`.
function loadOffer(globals = {}) {
  const source = fs.readFileSync(OFFER_FILE, 'utf8');
  const context = vm.createContext({ ...globals });
  vm.runInContext(source, context, { filename: OFFER_FILE });
  return { source, context };
}

function readOffer(dynamicContent) {
  return loadOffer().context.Banner.readOffer(dynamicContent);
}

// Runs row.js then feed.js as the page does (no query string, window is the global)
// with a fake Enabler, and returns the devDynamicContent it built (search: the page's query string).
function loadFeedContent(search = '') {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search } });
  context.window = context;
  for (const file of [path.join(path.dirname(FEED_FILE), 'row.js'), FEED_FILE]) {
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return context.devDynamicContent;
}

// Objects made inside the vm have another realm's prototype; copy before deepEqual.
function plain(value) {
  return { ...value };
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

function fullRow(overrides = {}) {
  return {
    _id: 0,
    Origin_City: 'London',
    Destination_City: 'Rome',
    Headline: 'Rome is closer than you think',
    Price_Text: 'from £39',
    Travel_Period: 'Travel Jan to Mar 2027',
    CTA: 'Book now',
    Destination_Image: { Url: 'images/rome.svg' },
    Background_Color: '#0B3D5C',
    Exit_URL: { Url: 'https://www.example.com/x' },
    Badge: '',
    ...overrides,
  };
}

function content(row) {
  return { [FEED_NAME]: [row] };
}

test('offer.js is a classic script with no module syntax', () => {
  const source = fs.readFileSync(OFFER_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
});

test('offer.js never mentions devDynamicContent or Enabler', () => {
  const source = fs.readFileSync(OFFER_FILE, 'utf8');
  assert.doesNotMatch(source, /devDynamicContent/);
  assert.doesNotMatch(source, /\bEnabler\b/);
});

test('offer.js loads with no browser globals and defines only Banner', () => {
  const { context } = loadOffer();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(context.Banner.FEED_NAME, FEED_NAME);
  assert.equal(typeof context.Banner.readOffer, 'function');
});

test('offer.js keeps properties already on an existing Banner', () => {
  const existing = { other: 42 };
  const { context } = loadOffer({ Banner: existing });
  assert.equal(context.Banner, existing, 'reuses the same Banner object');
  assert.equal(context.Banner.other, 42);
  assert.equal(typeof context.Banner.readOffer, 'function');
});

test('the EN feed row maps to the expected offer', () => {
  const ddc = loadFeedContent();
  const row = ddc[FEED_NAME][0];
  const offer = readOffer(ddc);

  assert.ok(isPlainObject(offer), 'offer is a plain object');
  assert.deepEqual(plain(offer), {
    originCity: row.Origin_City,
    destinationCity: row.Destination_City,
    headline: row.Headline,
    priceText: row.Price_Text,
    travelPeriod: row.Travel_Period,
    cta: row.CTA,
    imageUrl: row.Destination_Image.Url,
    backgroundColor: row.Background_Color,
    exitUrl: row.Exit_URL.Url,
    badge: 'Last seats',
  });
  assert.equal(offer.originCity, 'London');
  assert.equal(offer.destinationCity, 'Rome');
  assert.equal(offer.imageUrl, 'images/rome.svg');
  assert.equal(offer.exitUrl, 'https://www.example.com/vela-air/offers/london-rome');
  assert.equal(row.Badge, 'Last seats', 'the EN row carries the badge (milestone 2, feature 1)');
  assert.equal('_id' in offer, false, '_id is dropped');
});

test('readOffer reads its argument, not a global devDynamicContent', () => {
  const globalContent = content(fullRow({ Destination_City: 'Global City' }));
  const { context } = loadOffer({ devDynamicContent: globalContent, dynamicContent: globalContent });
  const offer = context.Banner.readOffer(content(fullRow({ Destination_City: 'Passed City' })));
  assert.equal(offer.destinationCity, 'Passed City');
});

test('text and URL values are trimmed', () => {
  const offer = readOffer(
    content(
      fullRow({
        Headline: '  Spaced headline \n',
        Price_Text: '\tfrom £39 ',
        Destination_Image: { Url: ' images/rome.svg ' },
        Exit_URL: { Url: '\nhttps://www.example.com/x  ' },
      }),
    ),
  );
  assert.equal(offer.headline, 'Spaced headline');
  assert.equal(offer.priceText, 'from £39');
  assert.equal(offer.imageUrl, 'images/rome.svg');
  assert.equal(offer.exitUrl, 'https://www.example.com/x');
});

test('a non-empty Badge is kept, trimmed', () => {
  const offer = readOffer(content(fullRow({ Badge: '  Last seats ' })));
  assert.equal(offer.badge, 'Last seats');
  assert.deepEqual(Object.keys(offer).sort(), [...OFFER_KEYS, 'badge'].sort());
});

test('an empty, blank or missing Badge leaves no badge key', () => {
  const missing = fullRow();
  delete missing.Badge;
  for (const row of [fullRow({ Badge: '' }), fullRow({ Badge: '   ' }), fullRow({ Badge: null }), missing]) {
    const offer = readOffer(content(row));
    assert.equal('badge' in offer, false, `Badge ${JSON.stringify(row.Badge)} gives no badge key`);
  }
});

test('missing or non-string text fields become empty strings', () => {
  const row = fullRow({ Headline: undefined, Price_Text: null, CTA: 42, Travel_Period: { a: 1 } });
  delete row.Origin_City;
  const offer = readOffer(content(row));
  assert.equal(offer.originCity, '');
  assert.equal(offer.headline, '');
  assert.equal(offer.priceText, '');
  assert.equal(offer.cta, '');
  assert.equal(offer.travelPeriod, '');
  assert.equal(offer.destinationCity, 'Rome');
  assert.deepEqual(Object.keys(offer).sort(), [...OFFER_KEYS].sort());
});

test('malformed URL fields become empty strings', () => {
  const cases = [undefined, null, 'images/rome.svg', {}, { Url: null }, { Url: 7 }];
  for (const value of cases) {
    const offer = readOffer(content(fullRow({ Destination_Image: value, Exit_URL: value })));
    assert.equal(offer.imageUrl, '', `Destination_Image ${JSON.stringify(value)} gives ""`);
    assert.equal(offer.exitUrl, '', `Exit_URL ${JSON.stringify(value)} gives ""`);
  }
});

test('extra row fields are ignored', () => {
  const offer = readOffer(content(fullRow({ Extra_Field: 'x', Badge: 'Hot' })));
  assert.deepEqual(Object.keys(offer).sort(), [...OFFER_KEYS, 'badge'].sort());
});

test('readOffer does not mutate its input and returns a new object each call', () => {
  const input = content(fullRow({ Headline: '  Padded  ', Badge: '' }));
  const snapshot = JSON.parse(JSON.stringify(input));
  const { context } = loadOffer();
  const first = context.Banner.readOffer(input);
  const second = context.Banner.readOffer(input);
  assert.deepEqual(input, snapshot);
  assert.notEqual(first, second);
  assert.deepEqual(plain(first), plain(second));
});

// Decision (milestone 2, feature 4): readOffer never throws. A throw inside main.js's
// whenReady callback would leave the banner blank; a missing feed reads as the empty
// offer, which Banner.validateOffer then fills with defaults.
function assertEmptyOffer(offer, label) {
  assert.ok(isPlainObject(offer), `${label}: a plain object`);
  assert.deepEqual(Object.keys(offer).sort(), [...OFFER_KEYS].sort(), `${label}: the nine keys, no badge`);
  for (const key of OFFER_KEYS) assert.equal(offer[key], '', `${label}: ${key} is ""`);
}

test('readOffer returns the empty offer when dynamicContent is not an object', () => {
  for (const value of [undefined, null, 'Vela_Air_Offers', 3]) {
    let offer;
    assert.doesNotThrow(() => {
      offer = readOffer(value);
    }, String(value));
    assertEmptyOffer(offer, String(value));
  }
});

test('readOffer returns the empty offer when the feed or row 0 is missing', () => {
  const cases = [
    {},
    { [FEED_NAME]: null },
    { [FEED_NAME]: { 0: fullRow() } },
    { [FEED_NAME]: [] },
    { [FEED_NAME]: [null] },
    { [FEED_NAME]: ['row'] },
    { Other_Feed: [fullRow()] },
  ];
  for (const value of cases) {
    let offer;
    assert.doesNotThrow(() => {
      offer = readOffer(value);
    }, JSON.stringify(value));
    assertEmptyOffer(offer, JSON.stringify(value));
  }
});

test('readOffer returns a new empty offer each call', () => {
  const { context } = loadOffer();
  const first = context.Banner.readOffer({});
  const second = context.Banner.readOffer({});
  assert.notEqual(first, second);
  first.headline = 'changed';
  assert.equal(context.Banner.readOffer({}).headline, '');
});

test('readOffer passes the broken row through as read (no validation)', () => {
  const ddc = loadFeedContent('?row=broken');
  const offer = readOffer(ddc);
  assert.deepEqual(plain(offer), {
    originCity: 'London',
    destinationCity: 'Paris',
    headline: '',
    priceText: '#N/A',
    travelPeriod: 'Travel Feb to Apr 2027',
    cta: '',
    imageUrl: 'images/paris.svg',
    backgroundColor: '#0B3D5',
    exitUrl: '',
  });
});
