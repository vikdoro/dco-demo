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
