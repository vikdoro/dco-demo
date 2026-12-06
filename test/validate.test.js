'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const VALIDATE_FILE = path.join(SHARED, 'validate.js');

const KEYS = [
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

const DEFAULTS = {
  headline: 'Low fares across Europe',
  cta: 'Book now',
  backgroundColor: '#1C2B36',
  exitUrl: 'https://www.example.com/vela-air/',
};

const PLACEHOLDERS = ['undefined', 'null', 'NaN', '#N/A', '#REF!', '#VALUE!', '#ERROR!', '#NAME?', '#DIV/0!', '#NUM!', ' #n/a '];

const EN_OFFER = {
  originCity: 'London',
  destinationCity: 'Rome',
  headline: 'Rome is closer than you think',
  priceText: 'from £39',
  travelPeriod: 'Travel Jan to Mar 2027',
  cta: 'Book now',
  imageUrl: 'images/rome.svg',
  backgroundColor: '#0B3D5C',
  exitUrl: 'https://www.example.com/vela-air/offers/london-rome',
  badge: 'Last seats',
};

// Runs validate.js as a classic script in a context holding only `globals`:
// no window, document, URL or console, so reading one throws.
function loadValidate(globals = {}) {
  const source = fs.readFileSync(VALIDATE_FILE, 'utf8');
  const context = vm.createContext({ ...globals });
  vm.runInContext(source, context, { filename: VALIDATE_FILE });
  return { source, context, Banner: context.Banner };
}

// Host-realm copy (vm objects have another realm's prototypes, which strict deepEqual rejects).
function host(value) {
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

function validate(offer) {
  const result = loadValidate().Banner.validateOffer(offer);
  return { offer: host(result.offer), problems: host(result.problems), raw: result };
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// row.js, feed.js and offer.js as the page loads them, for this query string.
function feedOffer(search = '') {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search } });
  context.window = context;
  for (const name of ['row.js', 'feed.js', 'offer.js', 'validate.js']) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  const read = context.Banner.readOffer(context.devDynamicContent);
  return { read, Banner: context.Banner };
}

function only(problems, field) {
  return problems.filter((p) => p.field === field);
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

test('validate.js is a classic ES5 script with no module syntax', () => {
  const source = fs.readFileSync(VALIDATE_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  const code = stripComments(source);
  assert.doesNotMatch(code, /\b(?:let|const|class)\s/, 'no let, const or class');
  assert.doesNotMatch(code, /=>/, 'no arrow functions');
  assert.doesNotMatch(code, /`/, 'no template literals');
});

test('validate.js reads no page globals and never names feed fields', () => {
  const code = stripComments(fs.readFileSync(VALIDATE_FILE, 'utf8'));
  assert.doesNotMatch(code, /\b(?:window|document|location|Enabler|dynamicContent|devDynamicContent|URL|console)\b/);
  assert.doesNotMatch(code, /Vela_Air_Offers|Exit_URL|Background_Color|Destination_Image|Price_Text/, 'offer keys only');
});

test('validate.js loads in a bare context and adds only the Banner global', () => {
  const { context } = loadValidate();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(typeof context.Banner.validateOffer, 'function');
});

test('validate.js keeps properties already on an existing Banner', () => {
  const existing = { keep: 1 };
  const { Banner } = loadValidate({ Banner: existing });
  assert.equal(Banner, existing);
  assert.equal(Banner.keep, 1);
  assert.equal(typeof Banner.validateOffer, 'function');
});

// --- defaults ---

test('OFFER_DEFAULTS holds the headline, CTA, colour and exit defaults', () => {
  assert.deepEqual(host(loadValidate().Banner.OFFER_DEFAULTS), DEFAULTS);
});

test('the default colour and exit pass the validator\'s own rules', () => {
  const { offer, problems } = validate({ ...EN_OFFER, backgroundColor: DEFAULTS.backgroundColor, exitUrl: DEFAULTS.exitUrl });
  assert.deepEqual(problems, []);
  assert.equal(offer.backgroundColor, DEFAULTS.backgroundColor);
  assert.equal(offer.exitUrl, DEFAULTS.exitUrl);
  assert.ok(luminance(DEFAULTS.backgroundColor) <= 0.183);
});

test('OFFER_DEFAULTS is read at call time', () => {
  const { Banner } = loadValidate();
  Banner.OFFER_DEFAULTS = { headline: 'H', cta: 'C', backgroundColor: '#000', exitUrl: 'https://x.example.com/' };
  const result = host(Banner.validateOffer({}).offer);
  assert.equal(result.headline, 'H');
  assert.equal(result.cta, 'C');
  assert.equal(result.backgroundColor, '#000');
  assert.equal(result.exitUrl, 'https://x.example.com/');
});

// --- valid offers pass through ---

test('the EN, DE and HU feed offers come back unchanged with no problems', () => {
  for (const search of ['?row=en', '?row=de', '?row=hu']) {
    const { read, Banner } = feedOffer(search);
    const result = Banner.validateOffer(read);
    assert.deepEqual(host(result.problems), [], `${search}: no problems`);
    assert.deepEqual(host(result.offer), host(read), `${search}: same values`);
  }
});

test('a valid offer keeps every value, trimmed, and its badge', () => {
  const padded = {};
  for (const [k, v] of Object.entries(EN_OFFER)) padded[k] = `  ${v} `;
  const { offer, problems } = validate(padded);
  assert.deepEqual(offer, EN_OFFER);
  assert.deepEqual(problems, [], 'trimming is not a problem');
});

test('the result is a new offer with exactly the nine keys (plus badge when kept); the input is untouched', () => {
  const input = { ...EN_OFFER, headline: '', extra: 'x' };
  const snapshot = JSON.parse(JSON.stringify(input));
  const { Banner } = loadValidate();
  const first = Banner.validateOffer(input);
  const second = Banner.validateOffer(input);
  assert.deepEqual(input, snapshot, 'input not mutated');
  assert.notEqual(first.offer, input);
  assert.notEqual(first.offer, second.offer);
  assert.deepEqual(Object.keys(first.offer).sort(), [...KEYS, 'badge'].sort());
  assert.ok(Array.isArray(first.problems));
});

// --- never throws ---

test('validateOffer never throws: non-object input is treated as an empty offer', () => {
  const { Banner } = loadValidate();
  for (const value of [undefined, null, 0, 'offer', [], true]) {
    let result;
    assert.doesNotThrow(() => {
      result = Banner.validateOffer(value);
    }, String(value));
    const offer = host(result.offer);
    assert.deepEqual(Object.keys(offer).sort(), [...KEYS].sort());
    assert.equal(offer.headline, DEFAULTS.headline);
    assert.equal(offer.cta, DEFAULTS.cta);
    assert.equal(offer.backgroundColor, DEFAULTS.backgroundColor);
    assert.equal(offer.exitUrl, DEFAULTS.exitUrl);
  }
});

test('every value in the result is a string, even for non-string input', () => {
  const weird = {};
  for (const k of KEYS) weird[k] = { toString() { throw new Error('no coercion'); } };
  weird.badge = 7;
  const { offer } = validate(weird);
  for (const k of KEYS) assert.equal(typeof offer[k], 'string', k);
  assert.equal('badge' in offer, false);
});

// --- the empty offer: a missing row ---

test('a missing row (the empty offer) gives a complete, presentable default offer', () => {
  const empty = {};
  for (const k of KEYS) empty[k] = '';
  const { offer, problems } = validate(empty);
  assert.deepEqual(offer, {
    originCity: '',
    destinationCity: '',
    headline: DEFAULTS.headline,
    priceText: '',
    travelPeriod: '',
    cta: DEFAULTS.cta,
    imageUrl: '',
    backgroundColor: DEFAULTS.backgroundColor,
    exitUrl: DEFAULTS.exitUrl,
  });
  assert.deepEqual(problems.map((p) => p.field), KEYS, 'one problem per field, in field order');
  for (const p of problems) assert.equal(p.reason, 'empty', p.field);
  assert.doesNotMatch(JSON.stringify(offer), /undefined|null/);
});

// --- copy fields ---

test('a blank headline or CTA takes its default and is reported as empty', () => {
  for (const blank of ['', '   ', undefined, null, 42]) {
    const { offer, raw } = validate({ ...EN_OFFER, headline: blank, cta: blank });
    assert.equal(offer.headline, DEFAULTS.headline);
    assert.equal(offer.cta, DEFAULTS.cta);
    const problems = Array.from(raw.problems);
    assert.deepEqual(problems.map((p) => p.field), ['headline', 'cta'], `${String(blank)}: two problems`);
    for (const [p, used] of [[problems[0], DEFAULTS.headline], [problems[1], DEFAULTS.cta]]) {
      assert.equal(p.reason, 'empty');
      assert.equal(p.value, blank, 'value as given');
      assert.equal(p.used, used);
    }
  }
});

test('a missing key counts as blank', () => {
  const offer = { ...EN_OFFER };
  delete offer.cta;
  const result = validate(offer);
  assert.equal(result.offer.cta, DEFAULTS.cta);
  assert.equal(only(result.problems, 'cta')[0].reason, 'empty');
  assert.equal('value' in result.raw.problems[0], true, 'value key is present even when the input had none');
});

test('a blank price or travel period is left empty (hidden), never invented', () => {
  const { offer, problems } = validate({ ...EN_OFFER, priceText: ' ', travelPeriod: '' });
  assert.equal(offer.priceText, '');
  assert.equal(offer.travelPeriod, '');
  assert.deepEqual(only(problems, 'priceText'), [{ field: 'priceText', reason: 'empty', value: ' ', used: '' }]);
  assert.deepEqual(only(problems, 'travelPeriod'), [{ field: 'travelPeriod', reason: 'empty', value: '', used: '' }]);
});

test('sheet placeholders in any text field are invalid and never shown', () => {
  for (const ph of PLACEHOLDERS) {
    const { offer, problems } = validate({
      ...EN_OFFER,
      originCity: ph,
      destinationCity: ph,
      headline: ph,
      priceText: ph,
      travelPeriod: ph,
      cta: ph,
      badge: ph,
    });
    assert.equal(offer.headline, DEFAULTS.headline, ph);
    assert.equal(offer.cta, DEFAULTS.cta, ph);
    assert.equal(offer.priceText, '', ph);
    assert.equal(offer.travelPeriod, '', ph);
    assert.equal(offer.originCity, '', ph);
    assert.equal(offer.destinationCity, '', ph);
    assert.equal('badge' in offer, false, ph);
    for (const field of ['originCity', 'destinationCity', 'headline', 'priceText', 'travelPeriod', 'cta', 'badge']) {
      const found = only(problems, field);
      assert.equal(found.length, 1, `${ph}: one ${field} problem`);
      assert.equal(found[0].reason, 'invalid', `${ph}: ${field} is invalid`);
      assert.equal(found[0].value, ph, `${ph}: ${field} value as given`);
    }
  }
});

test('text that merely contains a placeholder word is kept', () => {
  const { offer, problems } = validate({ ...EN_OFFER, headline: 'Null fees to Rome', priceText: 'from £39 (N/A on Sundays)' });
  assert.equal(offer.headline, 'Null fees to Rome');
  assert.equal(offer.priceText, 'from £39 (N/A on Sundays)');
  assert.deepEqual(problems, []);
});

// --- the city pair ---

test('one blank city clears both: the blank one is empty, the other unpaired', () => {
  const { offer, problems } = validate({ ...EN_OFFER, destinationCity: '' });
  assert.equal(offer.originCity, '');
  assert.equal(offer.destinationCity, '');
  assert.deepEqual(problems, [
    { field: 'originCity', reason: 'unpaired', value: 'London', used: '' },
    { field: 'destinationCity', reason: 'empty', value: '', used: '' },
  ]);
});

test('an invalid origin clears the destination too', () => {
  const { offer, problems } = validate({ ...EN_OFFER, originCity: '#N/A' });
  assert.equal(offer.originCity, '');
  assert.equal(offer.destinationCity, '');
  assert.deepEqual(problems, [
    { field: 'originCity', reason: 'invalid', value: '#N/A', used: '' },
    { field: 'destinationCity', reason: 'unpaired', value: 'Rome', used: '' },
  ]);
});

test('both cities blank: both reported as empty, none unpaired', () => {
  const { problems } = validate({ ...EN_OFFER, originCity: '', destinationCity: null });
  assert.deepEqual(problems.map((p) => [p.field, p.reason]), [
    ['originCity', 'empty'],
    ['destinationCity', 'empty'],
  ]);
});

// --- badge ---

test('an absent, empty or blank badge is dropped without a problem', () => {
  const noBadge = { ...EN_OFFER };
  delete noBadge.badge;
  for (const offer of [noBadge, { ...EN_OFFER, badge: '' }, { ...EN_OFFER, badge: '   ' }]) {
    const result = validate(offer);
    assert.equal('badge' in result.offer, false);
    assert.deepEqual(result.problems, []);
  }
});

test('a non-string badge is dropped as invalid', () => {
  const { offer, problems } = validate({ ...EN_OFFER, badge: 7 });
  assert.equal('badge' in offer, false);
  assert.deepEqual(problems, [{ field: 'badge', reason: 'invalid', value: 7, used: '' }]);
});

// --- background colour ---

test('hex colours #rgb and #rrggbb, any case, padded, are kept as written (trimmed)', () => {
  for (const [given, kept] of [
    ['#0B3D5C', '#0B3D5C'],
    ['#0b3d5c', '#0b3d5c'],
    ['#123', '#123'],
    [' #1E4D3A ', '#1E4D3A'],
  ]) {
    const { offer, problems } = validate({ ...EN_OFFER, backgroundColor: given });
    assert.equal(offer.backgroundColor, kept, given);
    assert.deepEqual(problems, [], given);
  }
});

test('an unusable colour takes the default colour and is reported as invalid', () => {
  const bad = [
    'navy',
    'red',
    '0B3D5C',
    '#0B3D5',
    '#0B3D5C80',
    '#0B3D',
    '#GGGGGG',
    'rgb(11, 61, 92)',
    'transparent',
    '#0B3D5C;background:url(https://evil.example/x.png)',
    'url(javascript:alert(1))',
    '#0B3D5C !important',
    '#0B 3D 5C',
    '#FFF',
    '#ffffff',
    '#FFC845',
  ];
  for (const value of bad) {
    const { offer, problems } = validate({ ...EN_OFFER, backgroundColor: value });
    assert.equal(offer.backgroundColor, DEFAULTS.backgroundColor, value);
    assert.deepEqual(problems, [{ field: 'backgroundColor', reason: 'invalid', value, used: DEFAULTS.backgroundColor }], value);
  }
});

test('a colour just dark enough for white text is kept; one just too light is not', () => {
  // #767676 is the classic 4.54:1 grey on white; #777777 is 4.48:1.
  assert.equal(validate({ ...EN_OFFER, backgroundColor: '#767676' }).offer.backgroundColor, '#767676');
  assert.equal(validate({ ...EN_OFFER, backgroundColor: '#777777' }).offer.backgroundColor, DEFAULTS.backgroundColor);
  assert.equal(validate({ ...EN_OFFER, backgroundColor: '#777' }).offer.backgroundColor, DEFAULTS.backgroundColor, '#rgb is expanded for the check');
});

test('a blank colour takes the default and is reported as empty', () => {
  const { offer, problems } = validate({ ...EN_OFFER, backgroundColor: ' ' });
  assert.equal(offer.backgroundColor, DEFAULTS.backgroundColor);
  assert.deepEqual(problems, [{ field: 'backgroundColor', reason: 'empty', value: ' ', used: DEFAULTS.backgroundColor }]);
});

// --- exit URL ---

test('http and https exit URLs are kept', () => {
  for (const url of [
    'https://www.example.com/vela-air/offers/london-rome',
    'http://example.com',
    'HTTPS://WWW.EXAMPLE.COM/A',
    'https://www.example.com:8443/a?b=c&d=%20e#f',
    'https://sub-domain.example.co.uk/?utm_source=dco',
    'https://example.com#top',
  ]) {
    const { offer, problems } = validate({ ...EN_OFFER, exitUrl: url });
    assert.equal(offer.exitUrl, url, url);
    assert.deepEqual(problems, [], url);
  }
});

test('a blank exit URL takes the default so a click still exits', () => {
  for (const blank of ['', '  ', undefined]) {
    const { offer, problems } = validate({ ...EN_OFFER, exitUrl: blank });
    assert.equal(offer.exitUrl, DEFAULTS.exitUrl);
    assert.equal(only(problems, 'exitUrl')[0].reason, 'empty');
    assert.equal(only(problems, 'exitUrl')[0].used, DEFAULTS.exitUrl);
  }
});

test('a non-http(s) or malformed exit URL takes the default and is reported as invalid', () => {
  for (const value of [
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'mailto:sales@example.com',
    'ftp://example.com/x',
    '//www.example.com/vela-air/',
    'www.example.com/vela-air/',
    'example.com',
    'offers/london-rome',
    '/vela-air/',
    'https://',
    'https:///path',
    'https://user:pass@evil.example/',
    'https://www.example.com/a b',
    'https://www.example.com/"onmouseover="x',
    'https://www.example.com/<x>',
    'https://www.example.com\\@evil.example',
    'https ://www.example.com/',
    '#N/A',
  ]) {
    const { offer, problems } = validate({ ...EN_OFFER, exitUrl: value });
    assert.equal(offer.exitUrl, DEFAULTS.exitUrl, value);
    assert.deepEqual(problems, [{ field: 'exitUrl', reason: 'invalid', value, used: DEFAULTS.exitUrl }], value);
  }
});

// --- image URL ---

test('relative image paths and http(s) image URLs are kept', () => {
  for (const url of ['images/rome.svg', 'images/sub/x-1_2.png', './images/rome.svg', 'scene.jpg?v=2', 'https://cdn.example.com/vela/rome.jpg', 'http://cdn.example.com/a.png']) {
    const { offer, problems } = validate({ ...EN_OFFER, imageUrl: url });
    assert.equal(offer.imageUrl, url, url);
    assert.deepEqual(problems, [], url);
  }
});

test('a blank image URL stays empty (the no-image fallback) and is reported as empty', () => {
  const { offer, problems } = validate({ ...EN_OFFER, imageUrl: '  ' });
  assert.equal(offer.imageUrl, '');
  assert.deepEqual(problems, [{ field: 'imageUrl', reason: 'empty', value: '  ', used: '' }]);
});

test('a malformed image URL becomes empty (no request, the no-image fallback) and is reported as invalid', () => {
  for (const value of [
    'javascript:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'DATA:image/png;base64,AAAA',
    'ftp://example.com/a.png',
    '//cdn.example.com/a.png',
    'images/rome .svg',
    'images/"rome".svg',
    'images/rome.svg)',
    "images/rome'.svg",
    'images\\rome.svg',
    'https://cdn.example.com/a b.png',
    '#N/A',
  ]) {
    const { offer, problems } = validate({ ...EN_OFFER, imageUrl: value });
    assert.equal(offer.imageUrl, '', value);
    assert.deepEqual(problems, [{ field: 'imageUrl', reason: 'invalid', value, used: '' }], value);
  }
});

test('a well-formed image URL whose file is missing is kept: the 404 is preload\'s job', () => {
  const { offer, problems } = validate({ ...EN_OFFER, imageUrl: 'images/paris.svg' });
  assert.equal(offer.imageUrl, 'images/paris.svg');
  assert.deepEqual(problems, []);
});

// --- problems ---

test('problems follow the field order and have exactly field, reason, value and used', () => {
  const { problems } = validate({ ...EN_OFFER, exitUrl: '', headline: '', backgroundColor: 'red', badge: 3 });
  assert.deepEqual(problems.map((p) => p.field), ['headline', 'backgroundColor', 'exitUrl', 'badge']);
  for (const p of problems) assert.deepEqual(Object.keys(p), ['field', 'reason', 'value', 'used']);
});

// --- the broken feed row ---

test('the broken feed row (?row=broken) reads and validates to a complete, presentable offer', () => {
  const { read, Banner } = feedOffer('?row=broken');
  assert.equal(read.destinationCity, 'Paris', 'row 0 is the broken row');
  const result = Banner.validateOffer(read);
  assert.deepEqual(host(result.offer), {
    originCity: 'London',
    destinationCity: 'Paris',
    headline: 'Low fares across Europe',
    priceText: '',
    travelPeriod: 'Travel Feb to Apr 2027',
    cta: 'Book now',
    imageUrl: 'images/paris.svg',
    backgroundColor: '#1C2B36',
    exitUrl: 'https://www.example.com/vela-air/',
  });
  assert.deepEqual(host(result.problems), [
    { field: 'headline', reason: 'empty', value: '', used: 'Low fares across Europe' },
    { field: 'priceText', reason: 'invalid', value: '#N/A', used: '' },
    { field: 'cta', reason: 'empty', value: '', used: 'Book now' },
    { field: 'backgroundColor', reason: 'invalid', value: '#0B3D5', used: '#1C2B36' },
    { field: 'exitUrl', reason: 'empty', value: '', used: 'https://www.example.com/vela-air/' },
  ]);
});

test('a missing row, through readOffer and validateOffer, never throws and gives the default offer', () => {
  const context = vm.createContext({});
  for (const name of ['offer.js', 'validate.js']) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  for (const content of [undefined, null, {}, { Vela_Air_Offers: [] }, { Vela_Air_Offers: [null] }]) {
    let result;
    assert.doesNotThrow(() => {
      result = context.Banner.validateOffer(context.Banner.readOffer(content));
    }, JSON.stringify(content));
    const offer = host(result.offer);
    assert.equal(offer.headline, DEFAULTS.headline);
    assert.equal(offer.cta, DEFAULTS.cta);
    assert.equal(offer.exitUrl, DEFAULTS.exitUrl);
    assert.equal(offer.backgroundColor, DEFAULTS.backgroundColor);
    assert.equal(offer.imageUrl, '');
    assert.equal(result.problems.length, KEYS.length);
  }
});
