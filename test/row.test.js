'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const ROW_FILE = path.join(ROOT, 'src', 'shared', 'row.js');

// Runs row.js as a classic script in a bare context: no window, location or document,
// so any read of a page global throws a ReferenceError.
function loadRow() {
  const source = fs.readFileSync(ROW_FILE, 'utf8');
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: ROW_FILE });
  return { source, context, Banner: context.Banner };
}

// Distinct row objects standing in for the EN, DE and HU feed rows.
function rows() {
  return [{ _id: 0 }, { _id: 1 }, { _id: 2 }];
}

// _id of the row selectRow picks for this query string.
function picked(search, list = rows()) {
  const row = loadRow().Banner.selectRow(search, list);
  return row === undefined ? undefined : row._id;
}

// Host-realm copy of the _id order selectedRowFirst returns.
function order(search, list = rows()) {
  return Array.from(loadRow().Banner.selectedRowFirst(search, list), (r) => r._id);
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// --- the script itself ---

test('row.js is a classic ES5 script with no module syntax', () => {
  const source = fs.readFileSync(ROW_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /\b(?:let|const|class)\s/, 'no let, const or class');
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /`/, 'no template literals');
});

test('row.js code reads no page globals: no window, location, document, Enabler or URLSearchParams', () => {
  const code = stripComments(fs.readFileSync(ROW_FILE, 'utf8'));
  for (const name of ['window', 'location', 'document', 'Enabler', 'URLSearchParams', 'devDynamicContent', 'dynamicContent']) {
    assert.doesNotMatch(code, new RegExp('\\b' + name + '\\b'), `row.js code does not use ${name}`);
  }
});

test('row.js loads in a bare context and adds only the Banner global', () => {
  const { context } = loadRow();
  assert.deepEqual(Object.keys(context), ['Banner']);
});

test('row.js keeps an existing Banner namespace', () => {
  const source = fs.readFileSync(ROW_FILE, 'utf8');
  const existing = { other: 1 };
  const context = vm.createContext({ Banner: existing });
  vm.runInContext(source, context, { filename: ROW_FILE });
  assert.equal(context.Banner, existing);
  assert.equal(context.Banner.other, 1);
  assert.equal(typeof context.Banner.selectRow, 'function');
});

test('the key table maps en, de, hu and broken to sheet rows 0, 1, 2 and 3, with en as the default', () => {
  const { Banner } = loadRow();
  assert.equal(typeof Banner.selectRow, 'function');
  assert.equal(typeof Banner.selectedRowFirst, 'function');
  assert.deepEqual(Object.keys(Banner.ROW_KEYS), ['en', 'de', 'hu', 'broken']);
  assert.equal(Banner.ROW_KEYS.en, 0);
  assert.equal(Banner.ROW_KEYS.de, 1);
  assert.equal(Banner.ROW_KEYS.hu, 2);
  assert.equal(Banner.ROW_KEYS.broken, 3, 'the deliberately broken test row (feature 4)');
  assert.equal(Banner.DEFAULT_ROW_KEY, 'en');
});

// --- selectRow: the known keys ---

test('selectRow: ?row=en, de and hu pick rows 0, 1 and 2', () => {
  assert.equal(picked('?row=en'), 0);
  assert.equal(picked('?row=de'), 1);
  assert.equal(picked('?row=hu'), 2);
});

test('selectRow returns the row object itself, not a copy', () => {
  const list = rows();
  assert.equal(loadRow().Banner.selectRow('?row=hu', list), list[2]);
});

test('selectRow: values are case-insensitive', () => {
  assert.equal(picked('?row=DE'), 1);
  assert.equal(picked('?row=De'), 1);
  assert.equal(picked('?row=HU'), 2);
  assert.equal(picked('?row=EN'), 0);
});

test('selectRow: a search string without the leading ? parses the same', () => {
  assert.equal(picked('row=de'), 1);
  assert.equal(picked('row=hu'), 2);
});

test('selectRow: other parameters around row are ignored', () => {
  assert.equal(picked('?foo=1&row=de'), 1);
  assert.equal(picked('?row=hu&foo=1'), 2);
  assert.equal(picked('?a=row&b=de&row=hu'), 2);
  assert.equal(picked('?&&row=de&&'), 1, 'empty pieces skipped');
  assert.equal(picked('?xrow=de&rowx=hu'), 0, 'only the exact name row counts');
});

test('selectRow: the first row parameter wins, as URLSearchParams.get does', () => {
  assert.equal(picked('?row=hu&row=de'), 2);
  assert.equal(picked('?row=de&row=hu'), 1);
  assert.equal(picked('?row=xx&row=de'), 0, 'an unknown first value is not skipped');
});

test('selectRow: the parameter name is case-sensitive', () => {
  assert.equal(picked('?ROW=de'), 0);
  assert.equal(picked('?Row=hu'), 0);
});

test('selectRow: percent-encoded names and values are decoded', () => {
  assert.equal(picked('?row=%64%65'), 1, 'de encoded');
  assert.equal(picked('?row=%48%55'), 2, 'HU encoded');
  assert.equal(picked('?r%6Fw=hu'), 2, 'name encoded');
  assert.equal(picked('?row=de%26x'), 0, 'an encoded & stays in the value: "de&x" is unknown');
});

test('selectRow: the value splits at the first = only', () => {
  assert.equal(picked('?row=de=1'), 0, '"de=1" is unknown');
});

test('selectRow: ?row=broken picks row 3, case-insensitively', () => {
  const list = [{ _id: 0 }, { _id: 1 }, { _id: 2 }, { _id: 3 }];
  assert.equal(picked('?row=broken', list), 3);
  assert.equal(picked('?row=BROKEN', list), 3);
  assert.equal(picked('?row=Broken&row=de', list), 3);
});

test('selectRow: ?row=broken with no fourth row falls back to EN', () => {
  assert.equal(picked('?row=broken'), 0);
});

test('selectedRowFirst: ?row=broken gives [3, 0, 1, 2]', () => {
  assert.deepEqual(order('?row=broken', [{ _id: 0 }, { _id: 1 }, { _id: 2 }, { _id: 3 }]), [3, 0, 1, 2]);
});

// --- selectRow: fallbacks to EN ---

test('selectRow: no query, a bare ?, or no row parameter gives EN', () => {
  assert.equal(picked(''), 0);
  assert.equal(picked('?'), 0);
  assert.equal(picked('?foo=bar'), 0);
});

test('selectRow: an empty or valueless row parameter gives EN', () => {
  assert.equal(picked('?row='), 0);
  assert.equal(picked('?row'), 0);
  assert.equal(picked('?row&row=de'), 0, 'the first row (empty) wins');
});

test('selectRow: unknown values give EN', () => {
  for (const value of ['fr', 'xx', 'english', 'd', '0', '1', '2', 'en-GB', 'broken-ish']) {
    assert.equal(picked('?row=' + value), 0, `?row=${value}`);
  }
});

test('selectRow: values are not trimmed; + and %20 are spaces', () => {
  assert.equal(picked('?row=+de'), 0);
  assert.equal(picked('?row=de+'), 0);
  assert.equal(picked('?row=%20hu'), 0);
  assert.equal(picked('?row=hu%20'), 0);
});

test('selectRow: Object.prototype names are unknown keys, not table entries', () => {
  for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__']) {
    assert.equal(picked('?row=' + value), 0, `?row=${value}`);
  }
});

test('selectRow: malformed percent-encoding never throws and gives EN', () => {
  for (const search of ['?row=%', '?row=%E0', '?row=%ZZ', '?row=%E0%A4%A', '?row=%E0&row=de', '?%=de', '?row%=de', '%']) {
    assert.doesNotThrow(() => picked(search), search);
    assert.equal(picked(search), 0, search);
  }
});

test('selectRow: a piece whose name fails to decode is skipped, so a later row still counts', () => {
  assert.equal(picked('?r%ZZow=de&row=hu'), 2);
});

test('selectRow: a search that is not a string gives EN', () => {
  for (const search of [undefined, null, 0, 1, {}, ['?row=de']]) {
    assert.equal(picked(search), 0, String(search));
  }
});

test('selectRow: a chosen row that is not in rows falls back to the default row', () => {
  assert.equal(picked('?row=hu', [{ _id: 0 }]), 0);
  assert.equal(picked('?row=de', [{ _id: 0 }, { _id: 1 }]), 1, 'in range is still picked');
});

test('selectRow: an empty rows array gives undefined', () => {
  assert.equal(loadRow().Banner.selectRow('?row=de', []), undefined);
  assert.equal(loadRow().Banner.selectRow('', []), undefined);
});

test('selectRow: rows that are not an array throw a TypeError', () => {
  const { Banner } = loadRow();
  for (const bad of [undefined, null, {}, '012', { 0: {}, length: 1 }]) {
    assert.throws(
      () => Banner.selectRow('?row=de', bad),
      (err) => err.name === 'TypeError', // thrown in the vm realm, so not the host's TypeError
      String(bad),
    );
  }
});

test('selectRow: an array from another realm is accepted', () => {
  const { Banner, context } = loadRow();
  const list = vm.runInContext('[{ _id: 0 }, { _id: 1 }, { _id: 2 }]', context);
  assert.equal(Banner.selectRow('?row=hu', list)._id, 2);
});

// --- the table is read at call time ---

test('selectRow reads ROW_KEYS at call time: adding a key is a one-line table change', () => {
  const { Banner } = loadRow();
  const list = [{ _id: 0 }, { _id: 1 }, { _id: 2 }, { _id: 3 }];
  assert.equal(Banner.selectRow('?row=fr', list)._id, 0, 'unknown before the key exists');
  Banner.ROW_KEYS.fr = 3;
  assert.equal(Banner.selectRow('?row=fr', list)._id, 3);
  assert.equal(Banner.selectRow('?row=FR', list)._id, 3);
});

test('selectRow reads DEFAULT_ROW_KEY at call time', () => {
  const { Banner } = loadRow();
  Banner.DEFAULT_ROW_KEY = 'hu';
  assert.equal(Banner.selectRow('?row=xx', rows())._id, 2);
  assert.equal(Banner.selectRow('', rows())._id, 2);
});

// --- selectedRowFirst ---

test('selectedRowFirst: the chosen row first, the others after in sheet order', () => {
  assert.deepEqual(order('?row=en'), [0, 1, 2]);
  assert.deepEqual(order('?row=de'), [1, 0, 2]);
  assert.deepEqual(order('?row=hu'), [2, 0, 1]);
});

test('selectedRowFirst: no query or an unknown value keeps the sheet order', () => {
  assert.deepEqual(order(''), [0, 1, 2]);
  assert.deepEqual(order('?row=xx'), [0, 1, 2]);
  assert.deepEqual(order(undefined), [0, 1, 2]);
});

test('selectedRowFirst returns a new array of the same row objects and leaves rows untouched', () => {
  const { Banner } = loadRow();
  const list = rows();
  const before = list.slice();
  const result = Banner.selectedRowFirst('?row=hu', list);
  assert.ok(Array.isArray(result));
  assert.notEqual(result, list, 'a new array');
  assert.equal(result.length, 3);
  assert.equal(result[0], list[2]);
  assert.equal(result[1], list[0]);
  assert.equal(result[2], list[1]);
  assert.deepEqual(list, before, 'input order unchanged');
  for (let i = 0; i < 3; i++) assert.equal(list[i], before[i]);
  assert.equal(list[2]._id, 2, '_id not rewritten');
});

test('selectedRowFirst: a new array even when the order does not change', () => {
  const list = rows();
  const result = loadRow().Banner.selectedRowFirst('', list);
  assert.notEqual(result, list);
  assert.deepEqual(Array.from(result), list);
});

test('selectedRowFirst: a chosen row outside rows keeps the order', () => {
  assert.deepEqual(order('?row=hu', [{ _id: 0 }, { _id: 1 }]), [0, 1]);
});

test('selectedRowFirst: an empty array gives a new empty array', () => {
  const list = [];
  const result = loadRow().Banner.selectedRowFirst('?row=de', list);
  assert.ok(Array.isArray(result));
  assert.equal(result.length, 0);
  assert.notEqual(result, list);
});

test('selectedRowFirst: rows that are not an array throw a TypeError', () => {
  const { Banner } = loadRow();
  for (const bad of [undefined, null, {}, 'abc']) {
    assert.throws(
      () => Banner.selectedRowFirst('?row=de', bad),
      (err) => err.name === 'TypeError', // thrown in the vm realm, so not the host's TypeError
      String(bad),
    );
  }
});

test('selectedRowFirst reads ROW_KEYS at call time', () => {
  const { Banner } = loadRow();
  const list = [{ _id: 0 }, { _id: 1 }, { _id: 2 }, { _id: 3 }];
  assert.deepEqual(Array.from(Banner.selectedRowFirst('?row=fr', list), (r) => r._id), [0, 1, 2, 3], 'unknown before the key exists');
  Banner.ROW_KEYS.fr = 3;
  assert.deepEqual(Array.from(Banner.selectedRowFirst('?row=fr', list), (r) => r._id), [3, 0, 1, 2]);
});

// --- simulated failing image (?image=, demo only, milestone 3 feature 6) ---
// Banner.withSimulatedImage(search, rows) is the banner half of the demo page's "Failing image
// (simulated)" option: for ?image=fail it returns a new array whose row 0 (the row the banner
// reads, after selectedRowFirst) is a copy with Destination_Image.Url set to a file that never
// exists. The query is read with the ?row= rules. Rows here have the real feed row shape.

const FAIL_URL = 'images/simulated-failure.svg';

// A feed row in Studio's shape (the URL fields are { Url } objects), like feed.js builds it.
function feedRow(id, scene) {
  return {
    _id: id,
    Origin_City: 'City ' + id,
    Destination_City: 'Dest ' + id,
    Headline: 'Headline ' + id,
    Price_Text: 'from £' + (30 + id),
    Travel_Period: 'Travel Jan to Mar 2027',
    CTA: 'Book now',
    Destination_Image: { Url: 'images/' + scene + '.svg' },
    Background_Color: '#0B3D5C',
    Exit_URL: { Url: 'https://www.example.com/vela-air/offers/' + id },
    Badge: id === 0 ? 'Last seats' : '',
  };
}

function feedRows3() {
  return [feedRow(0, 'rome'), feedRow(1, 'barcelona'), feedRow(2, 'lisbon')];
}

// row 0's image URL after withSimulatedImage, for this query string.
function imageAfter(search) {
  const list = feedRows3();
  return loadRow().Banner.withSimulatedImage(search, list)[0].Destination_Image.Url;
}

test('the simulated image table maps fail to a relative path under images/, and withSimulatedImage exists', () => {
  const { Banner } = loadRow();
  assert.equal(typeof Banner.withSimulatedImage, 'function');
  assert.deepEqual({ ...Banner.SIMULATED_IMAGES }, { fail: FAIL_URL });
  assert.equal(Object.prototype.hasOwnProperty.call(Banner.SIMULATED_IMAGES, 'none'), false, 'none is the page default: no entry, no change');
});

test('the simulated image file does not exist anywhere in src/, so it 404s in every build', () => {
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [e.name]));
  const names = walk(path.join(ROOT, 'src'));
  assert.equal(names.includes(path.basename(FAIL_URL)), false, `${path.basename(FAIL_URL)} must never be added`);
  assert.equal(fs.existsSync(path.join(ROOT, 'src', 'shared', FAIL_URL)), false);
});

test('withSimulatedImage: ?image=fail rewrites only row 0\'s Destination_Image.Url', () => {
  const { Banner } = loadRow();
  const list = feedRows3();
  const snapshot = JSON.parse(JSON.stringify(list));
  const result = Banner.withSimulatedImage('?image=fail', list);
  assert.ok(Array.isArray(result));
  assert.notEqual(result, list, 'a new array');
  assert.equal(result.length, 3);
  const first = result[0];
  assert.notEqual(first, list[0], 'row 0 is a copy, not the feed row itself');
  assert.deepEqual(Object.keys(first), Object.keys(list[0]), 'same fields, same order');
  for (const key of Object.keys(list[0])) {
    if (key === 'Destination_Image') continue;
    assert.equal(first[key], list[0][key], `${key} is the same value`);
  }
  assert.equal(first.Exit_URL, list[0].Exit_URL, 'the other URL object is the same object');
  assert.notEqual(first.Destination_Image, list[0].Destination_Image, 'a new image object');
  assert.deepEqual({ ...first.Destination_Image }, { Url: FAIL_URL });
  assert.equal(result[1], list[1], 'other rows are the same objects');
  assert.equal(result[2], list[2]);
  assert.deepEqual(JSON.parse(JSON.stringify(list)), snapshot, 'rows and every row object are unchanged');
  assert.equal(list[0].Destination_Image.Url, 'images/rome.svg');
});

test('withSimulatedImage: other own fields of the image object are kept', () => {
  const list = feedRows3();
  list[0].Destination_Image = { Url: 'images/rome.svg', Alt: 'Rome' };
  const first = loadRow().Banner.withSimulatedImage('?image=fail', list)[0];
  assert.deepEqual({ ...first.Destination_Image }, { Url: FAIL_URL, Alt: 'Rome' });
  assert.deepEqual(Object.keys(first.Destination_Image), ['Url', 'Alt'], 'key order kept');
  assert.equal(list[0].Destination_Image.Url, 'images/rome.svg');
});

test('withSimulatedImage: the value is case-insensitive and read like ?row= (decoding, first wins, no ?)', () => {
  for (const search of [
    '?image=fail',
    '?image=FAIL',
    '?image=Fail',
    'image=fail',
    '?image=f%61il',
    '?%69mage=fail',
    '?row=de&image=fail&utm_source=x',
    '?image=fail&image=none',
    '?%=1&image=fail',
    '?x=%&image=fail',
  ]) {
    assert.equal(imageAfter(search), FAIL_URL, search);
  }
});

test('withSimulatedImage: no parameter, none, unknown, blank or malformed values change nothing', () => {
  for (const search of [
    '',
    '?',
    '?row=de',
    '?image=none',
    '?image=',
    '?image',
    '?image=slow',
    '?image=failx',
    '?image=+fail',
    '?image=fail+',
    '?image=%20fail',
    '?image=%',
    '?image=%E0%A4%A',
    '?image=none&image=fail',
    '?IMAGE=fail',
    '?Image=fail',
    '?images=fail',
    '?image=fail=1',
  ]) {
    assert.equal(imageAfter(search), 'images/rome.svg', JSON.stringify(search));
  }
});

test('withSimulatedImage: Object.prototype names are not table entries', () => {
  for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(imageAfter(`?image=${value}`), 'images/rome.svg', value);
  }
});

test('withSimulatedImage: a search that is not a string changes nothing', () => {
  for (const search of [undefined, null, 42, {}, ['?image=fail']]) {
    assert.equal(imageAfter(search), 'images/rome.svg', String(search));
  }
});

test('withSimulatedImage: with no change it still returns a new array of the same row objects', () => {
  const { Banner } = loadRow();
  const list = feedRows3();
  for (const search of ['', '?image=none', '?image=slow']) {
    const result = Banner.withSimulatedImage(search, list);
    assert.ok(Array.isArray(result));
    assert.notEqual(result, list, search);
    assert.equal(result.length, 3);
    for (let i = 0; i < 3; i++) assert.equal(result[i], list[i], `${search} row ${i}`);
  }
});

test('withSimulatedImage ignores ?row=: it rewrites index 0, the row selectedRowFirst put there', () => {
  const { Banner } = loadRow();
  const list = feedRows3();
  const shown = Banner.selectedRowFirst('?row=hu&image=fail', list);
  const result = Banner.withSimulatedImage('?row=hu&image=fail', shown);
  assert.deepEqual(Array.from(result, (r) => r._id), [2, 0, 1]);
  assert.equal(result[0].Destination_Image.Url, FAIL_URL);
  assert.equal(result[0].Origin_City, 'City 2');
  assert.equal(result[1], list[0], 'EN keeps its own object and scene');
  assert.equal(result[1].Destination_Image.Url, 'images/rome.svg');
  assert.equal(result[2], list[1]);
  assert.equal(list[2].Destination_Image.Url, 'images/lisbon.svg', 'the HU feed row itself is unchanged');
});

test('selectRow and selectedRowFirst ignore ?image=', () => {
  const { Banner } = loadRow();
  const list = feedRows3();
  assert.equal(Banner.selectRow('?image=fail', list), list[0]);
  const result = Banner.selectedRowFirst('?image=fail&row=de', list);
  assert.deepEqual(Array.from(result, (r) => r._id), [1, 0, 2]);
  for (const r of result) assert.notEqual(r.Destination_Image.Url, FAIL_URL);
});

test('withSimulatedImage: a row 0 without an image object gets a new { Url } object', () => {
  const { Banner } = loadRow();
  for (const image of [undefined, null, 'images/rome.svg', ['images/rome.svg'], 7]) {
    const list = feedRows3();
    if (image === undefined) delete list[0].Destination_Image;
    else list[0].Destination_Image = image;
    const first = Banner.withSimulatedImage('?image=fail', list)[0];
    assert.deepEqual({ ...first.Destination_Image }, { Url: FAIL_URL }, String(image));
    assert.notEqual(first, list[0]);
  }
});

test('withSimulatedImage: an empty rows or a row 0 that is not a plain object changes nothing', () => {
  const { Banner } = loadRow();
  const empty = [];
  const out = Banner.withSimulatedImage('?image=fail', empty);
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 0);
  assert.notEqual(out, empty);
  for (const odd of [null, undefined, 'row', 3, ['a']]) {
    const list = [odd, feedRow(1, 'barcelona')];
    const result = Banner.withSimulatedImage('?image=fail', list);
    assert.equal(result.length, 2);
    assert.equal(result[0], odd, String(odd));
    assert.equal(result[1], list[1]);
    assert.equal(result[1].Destination_Image.Url, 'images/barcelona.svg', 'never moves on to another row');
  }
});

test('withSimulatedImage: a hole at row 0 changes nothing', () => {
  const { Banner } = loadRow();
  const list = [, feedRow(1, 'barcelona')];
  const result = Banner.withSimulatedImage('?image=fail', list);
  assert.equal(result.length, 2);
  assert.equal(result[0], undefined);
  assert.equal(result[1], list[1]);
});

test('withSimulatedImage: rows that are not an array throw a TypeError', () => {
  const { Banner } = loadRow();
  for (const bad of [undefined, null, {}, 'abc', { length: 1, 0: feedRow(0, 'rome') }]) {
    assert.throws(
      () => Banner.withSimulatedImage('?image=fail', bad),
      (err) => err.name === 'TypeError',
      String(bad),
    );
  }
});

test('withSimulatedImage: an array and rows from another realm are accepted', () => {
  const { Banner, context } = loadRow();
  const list = vm.runInContext(
    '[{ _id: 0, Headline: "H", Destination_Image: { Url: "images/rome.svg" } }, { _id: 1, Destination_Image: { Url: "images/lisbon.svg" } }]',
    context,
  );
  const result = Banner.withSimulatedImage('?image=fail', list);
  assert.equal(result[0].Destination_Image.Url, FAIL_URL);
  assert.equal(result[0].Headline, 'H');
  assert.equal(result[1], list[1]);
});

test('withSimulatedImage reads SIMULATED_IMAGES at call time: a mode is a one-line table change', () => {
  const { Banner } = loadRow();
  assert.equal(Banner.withSimulatedImage('?image=other', feedRows3())[0].Destination_Image.Url, 'images/rome.svg');
  Banner.SIMULATED_IMAGES.other = 'images/other-missing.svg';
  assert.equal(Banner.withSimulatedImage('?image=OTHER', feedRows3())[0].Destination_Image.Url, 'images/other-missing.svg');
  delete Banner.SIMULATED_IMAGES.fail;
  assert.equal(Banner.withSimulatedImage('?image=fail', feedRows3())[0].Destination_Image.Url, 'images/rome.svg');
});

test('withSimulatedImage: a table value that is not a non-empty string, or an inherited one, changes nothing', () => {
  const { Banner } = loadRow();
  for (const value of ['', null, undefined, 5, { Url: 'x' }]) {
    Banner.SIMULATED_IMAGES = { fail: value };
    assert.equal(Banner.withSimulatedImage('?image=fail', feedRows3())[0].Destination_Image.Url, 'images/rome.svg', String(value));
  }
  Banner.SIMULATED_IMAGES = Object.create({ fail: FAIL_URL });
  assert.equal(Banner.withSimulatedImage('?image=fail', feedRows3())[0].Destination_Image.Url, 'images/rome.svg', 'inherited');
  for (const table of [null, undefined, 'fail']) {
    Banner.SIMULATED_IMAGES = table;
    assert.equal(Banner.withSimulatedImage('?image=fail', feedRows3())[0].Destination_Image.Url, 'images/rome.svg', String(table));
  }
});

test('withSimulatedImage: own fields only are copied from row 0', () => {
  const { Banner } = loadRow();
  const proto = { Inherited: 'x' };
  const row0 = Object.assign(Object.create(proto), feedRow(0, 'rome'));
  const first = Banner.withSimulatedImage('?image=fail', [row0])[0];
  assert.equal(Object.prototype.hasOwnProperty.call(first, 'Inherited'), false);
  assert.equal(Object.getPrototypeOf(Object.getPrototypeOf(first)), null, 'a plain object');
});
