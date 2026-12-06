'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const FIT_FILE = path.join(ROOT, 'src', 'shared', 'fit.js');

function loadFit(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(FIT_FILE, 'utf8'), context, { filename: FIT_FILE });
  return context;
}

function code() {
  return fs.readFileSync(FIT_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

function assertTypeError(fn, word) {
  assert.throws(fn, (err) => {
    assert.equal(err && err.name, 'TypeError', `throws a TypeError, got ${err && err.name}`);
    assert.match(String(err.message), new RegExp(word), `message names ${word}`);
    return true;
  });
}

// Plain copy out of the vm realm, so deepEqual compares values, not prototypes.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

// A predicate that fits at or below `limit` and records every size it is asked about.
function fitsBelow(limit) {
  const calls = [];
  const fn = (size) => {
    calls.push(size);
    return size <= limit;
  };
  fn.calls = calls;
  return fn;
}

// A fake text element in the shape a real one has: style.fontSize is a string
// ('' until set, then 'NNpx'); offsetWidth, clientWidth, clientHeight are the
// box's integer size; scrollWidth/scrollHeight are the content's size at the
// current font size, never smaller than the client size; everything is 0 while
// the element is hidden (display: none). getBoundingClientRect throws: it
// includes transforms, so fitting must not use it.
//   box: { w, h } layout box (0x0 for an element inside a display:none parent)
//   content(size): { w, h } the text's size at that font size in px
//   cssSize: the font size before any inline style (the CSS font-size)
function fakeText({ attrs = {}, box = { w: 276, h: 37 }, content = () => ({ w: 100, h: 18 }), cssSize = 16 } = {}) {
  const writes = [];
  let fontSize = '';
  const style = {};
  Object.defineProperty(style, 'fontSize', {
    enumerable: true,
    get() {
      return fontSize;
    },
    set(value) {
      fontSize = String(value);
      writes.push(fontSize);
    },
  });
  const node = {
    attrs: { ...attrs },
    style,
    writes,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name);
    },
    getBoundingClientRect() {
      throw new Error('fitting must not use getBoundingClientRect (it includes transforms)');
    },
  };
  Object.defineProperty(node, 'hidden', {
    get() {
      return node.hasAttribute('hidden');
    },
    set(value) {
      if (value) node.attrs.hidden = '';
      else delete node.attrs.hidden;
    },
  });
  const shown = () => !node.hidden;
  const size = () => (fontSize === '' ? cssSize : parseFloat(fontSize));
  const measured = () => content(size());
  const props = {
    offsetWidth: () => (shown() ? box.w : 0),
    offsetHeight: () => (shown() ? box.h : 0),
    clientWidth: () => (shown() ? box.w : 0),
    clientHeight: () => (shown() ? box.h : 0),
    scrollWidth: () => (shown() ? Math.max(box.w, Math.ceil(measured().w)) : 0),
    scrollHeight: () => (shown() ? Math.max(box.h, Math.ceil(measured().h)) : 0),
  };
  for (const [name, get] of Object.entries(props)) Object.defineProperty(node, name, { get });
  return node;
}

// One line of text, `perPx` px wide per px of font size, line-height `lh`.
function oneLine(perPx, lh = 1.15) {
  return (size) => ({ w: perPx * size, h: size * lh });
}

// Wrapping text in a box `boxW` wide: as many lines as the width needs.
function wrapping(perPx, boxW, lh = 1.15) {
  return (size) => {
    const lines = Math.max(1, Math.ceil((perPx * size) / boxW));
    return { w: Math.min(boxW, perPx * size), h: lines * size * lh };
  };
}

// A root whose querySelectorAll only understands '[data-fit-max]' and returns an
// array-like with no forEach (like an old NodeList), in document order.
function fakeRoot(children) {
  const selectors = [];
  return {
    selectors,
    querySelectorAll(selector) {
      selectors.push(selector);
      if (selector !== '[data-fit-max]') throw new Error('fake querySelectorAll does not support "' + selector + '"');
      const found = children.filter((c) => c.hasAttribute('data-fit-max'));
      const arrayLike = { length: found.length };
      found.forEach((item, i) => {
        arrayLike[i] = item;
      });
      return arrayLike;
    },
  };
}

function headline(content, extra = {}) {
  return fakeText({
    attrs: { class: 'headline', 'data-text': 'headline', 'data-fit-min': '12', 'data-fit-max': '16', ...extra },
    box: { w: 276, h: 37 },
    content,
    cssSize: 16,
  });
}

// --- Code style and load ------------------------------------------------------------------

test('fit.js is a classic ES5-style script that names no browser globals', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
  assert.doesNotMatch(source, /\b(document|window|getComputedStyle|getBoundingClientRect|dynamicContent|Enabler|gsap)\b/);
});

test('fit.js loads with no globals and defines only Banner.fitSize and Banner.fitAll', () => {
  const context = loadFit();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.deepEqual(Object.keys(context.Banner).sort(), ['fitAll', 'fitSize']);
  assert.equal(typeof context.Banner.fitSize, 'function');
  assert.equal(typeof context.Banner.fitAll, 'function');
});

test('fit.js keeps properties already on an existing Banner', () => {
  const existing = { bindOffer() {} };
  const context = loadFit({ Banner: existing });
  assert.equal(context.Banner, existing);
  assert.equal(typeof existing.bindOffer, 'function');
  assert.equal(typeof existing.fitSize, 'function');
});

// --- Banner.fitSize(limits, fitsAt) ---------------------------------------------------------

test('fitSize: text that fits at the maximum keeps it, after one call', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(100);
  assert.deepEqual(plain(fitSize({ min: 12, max: 16, step: 1 }, fitsAt)), { size: 16, fits: true, tries: 1 });
  assert.deepEqual(fitsAt.calls, [16]);
});

test('fitSize: long text shrinks one step at a time to the first size that fits', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(13);
  assert.deepEqual(plain(fitSize({ min: 12, max: 16, step: 1 }, fitsAt)), { size: 13, fits: true, tries: 4 });
  assert.deepEqual(fitsAt.calls, [16, 15, 14, 13]);
});

test('fitSize: text that fits only at the minimum gets the minimum', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(12);
  assert.deepEqual(plain(fitSize({ min: 12, max: 16, step: 1 }, fitsAt)), { size: 12, fits: true, tries: 5 });
});

test('fitSize: text that cannot fit at the minimum is reported, never below the minimum', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(5);
  assert.deepEqual(plain(fitSize({ min: 12, max: 16, step: 1 }, fitsAt)), { size: 12, fits: false, tries: 5 });
  assert.deepEqual(fitsAt.calls, [16, 15, 14, 13, 12]);
});

test('fitSize: the last call is always with the returned size', () => {
  const { fitSize } = loadFit().Banner;
  for (const limit of [100, 14, 12, 1]) {
    const fitsAt = fitsBelow(limit);
    const result = fitSize({ min: 12, max: 16 }, fitsAt);
    assert.equal(fitsAt.calls[fitsAt.calls.length - 1], result.size, `limit ${limit}`);
    assert.equal(fitsAt.calls.length, result.tries, `limit ${limit}: tries counts the calls`);
  }
});

test('fitSize: step defaults to 1', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(0);
  fitSize({ min: 9, max: 11 }, fitsAt);
  assert.deepEqual(fitsAt.calls, [11, 10, 9]);
});

test('fitSize: a step that does not divide the range still ends exactly at the minimum', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(0);
  const result = fitSize({ min: 9, max: 11, step: 0.75 }, fitsAt);
  assert.deepEqual(fitsAt.calls, [11, 10.25, 9.5, 9]);
  assert.deepEqual(plain(result), { size: 9, fits: false, tries: 4 });
});

test('fitSize: decimal steps are rounded to two decimals', () => {
  const { fitSize } = loadFit().Banner;
  const fitsAt = fitsBelow(0);
  fitSize({ min: 0.7, max: 1, step: 0.1 }, fitsAt);
  assert.deepEqual(fitsAt.calls, [1, 0.9, 0.8, 0.7]);
});

test('fitSize: min equal to max tries that one size only', () => {
  const { fitSize } = loadFit().Banner;
  const no = fitsBelow(0);
  assert.deepEqual(plain(fitSize({ min: 14, max: 14 }, no)), { size: 14, fits: false, tries: 1 });
  assert.deepEqual(no.calls, [14]);
  const yes = fitsBelow(20);
  assert.deepEqual(plain(fitSize({ min: 14, max: 14 }, yes)), { size: 14, fits: true, tries: 1 });
});

test('fitSize: a truthy answer counts as fitting', () => {
  const { fitSize } = loadFit().Banner;
  assert.equal(fitSize({ min: 12, max: 16 }, () => 1).size, 16);
  assert.equal(fitSize({ min: 12, max: 16 }, () => 0).fits, false);
});

test('fitSize: does not mutate limits and returns a new object each call', () => {
  const { fitSize } = loadFit().Banner;
  const limits = Object.freeze({ min: 12, max: 16, step: 1 });
  const a = fitSize(limits, () => true);
  const b = fitSize(limits, () => true);
  assert.notEqual(a, b);
  assert.deepEqual(plain(limits), { min: 12, max: 16, step: 1 });
});

test('fitSize: bad limits or predicate are TypeErrors naming the argument', () => {
  const { fitSize } = loadFit().Banner;
  const ok = () => true;
  assertTypeError(() => fitSize(null, ok), 'fitSize');
  assertTypeError(() => fitSize(null, ok), 'limits');
  assertTypeError(() => fitSize('12-16', ok), 'limits');
  assertTypeError(() => fitSize({ max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: '12', max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: NaN, max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: 0, max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: -1, max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: 12 }, ok), 'max');
  assertTypeError(() => fitSize({ min: 12, max: Infinity }, ok), 'max');
  assertTypeError(() => fitSize({ min: 17, max: 16 }, ok), 'min');
  assertTypeError(() => fitSize({ min: 12, max: 16, step: 0 }, ok), 'step');
  assertTypeError(() => fitSize({ min: 12, max: 16, step: -1 }, ok), 'step');
  assertTypeError(() => fitSize({ min: 12, max: 16, step: '1' }, ok), 'step');
  assertTypeError(() => fitSize({ min: 12, max: 16 }), 'fitsAt');
  assertTypeError(() => fitSize({ min: 12, max: 16 }, 'yes'), 'fitsAt');
});

test('fitSize: an error thrown by fitsAt propagates', () => {
  const { fitSize } = loadFit().Banner;
  assert.throws(
    () =>
      fitSize({ min: 12, max: 16 }, () => {
        throw new Error('measure failed');
      }),
    /measure failed/,
  );
});

// --- Banner.fitAll(root) ---------------------------------------------------------------------

test('fitAll: text that fits keeps its maximum size, set inline in px, and nothing is reported', () => {
  const { fitAll } = loadFit().Banner;
  const h = headline(wrapping(8, 276)); // 128 px at 16: one line
  const problems = fitAll(fakeRoot([h]));
  assert.deepEqual(plain(problems), []);
  assert.equal(h.style.fontSize, '16px');
  assert.ok(Array.isArray(problems), 'an array');
});

test('fitAll: long text shrinks until it fits its box', () => {
  const { fitAll } = loadFit().Banner;
  // 40 px wide per px of font size in a 276 px box:
  // 640 at 16 (3 lines, too high), 600 at 15 (3 lines), 560 at 14 (3), 520 at 13 (2 lines, 29.9): fits.
  const h = headline(wrapping(40, 276));
  const problems = fitAll(fakeRoot([h]));
  assert.deepEqual(plain(problems), []);
  assert.equal(h.style.fontSize, '13px');
  assert.ok(h.scrollHeight <= h.clientHeight && h.scrollWidth <= h.clientWidth, 'fits its box at the result');
  assert.deepEqual(h.writes.slice(0, 4), ['16px', '15px', '14px', '13px'], 'measured at each step, largest first');
  assert.equal(h.writes[h.writes.length - 1], '13px', 'ends at the result');
});

test('fitAll: single-line text too wide for its box shrinks by width', () => {
  const { fitAll } = loadFit().Banner;
  const period = fakeText({
    attrs: { class: 'period', 'data-text': 'travelPeriod', 'data-fit-min': '9', 'data-fit-max': '11' },
    box: { w: 156, h: 13 },
    content: oneLine(17.3, 1.2), // 190 px at 11, 173 at 10, 156 at 9
    cssSize: 11,
  });
  assert.deepEqual(plain(fitAll(fakeRoot([period]))), []);
  assert.equal(period.style.fontSize, '9px');
});

test('fitAll: text that cannot fit at its minimum is set to the minimum and reported', () => {
  const { fitAll } = loadFit().Banner;
  const h = headline(wrapping(100, 276));
  const problems = fitAll(fakeRoot([h]));
  assert.deepEqual(plain(problems), [{ field: 'headline', reason: 'overflow', size: 12 }]);
  assert.equal(h.style.fontSize, '12px');
});

test('fitAll: a hidden element is skipped, untouched and not reported', () => {
  const { fitAll } = loadFit().Banner;
  const price = fakeText({
    attrs: { class: 'price', 'data-text': 'priceText', 'data-optional': '', 'data-fit-min': '16', 'data-fit-max': '22', hidden: '' },
    box: { w: 156, h: 25 },
    content: oneLine(100),
    cssSize: 22,
  });
  assert.deepEqual(plain(fitAll(fakeRoot([price]))), []);
  assert.deepEqual(price.writes, [], 'style.fontSize never written');
  assert.equal(price.style.fontSize, '');
});

test('fitAll: an element with no box (inside a display:none parent) is skipped', () => {
  const { fitAll } = loadFit().Banner;
  const ghost = fakeText({
    attrs: { class: 'headline', 'data-text': 'headline', 'data-fit-min': '12', 'data-fit-max': '16' },
    box: { w: 0, h: 0 },
    content: oneLine(100),
  });
  assert.deepEqual(plain(fitAll(fakeRoot([ghost]))), []);
  assert.deepEqual(ghost.writes, []);
});

test('fitAll: missing or bad limits are reported as "limits" and the element is left alone', () => {
  const { fitAll } = loadFit().Banner;
  const cases = [
    { 'data-fit-max': '16' },
    { 'data-fit-max': 'big', 'data-fit-min': '12' },
    { 'data-fit-max': '16', 'data-fit-min': '' },
    { 'data-fit-max': '12', 'data-fit-min': '16' },
    { 'data-fit-max': '16', 'data-fit-min': '0' },
    { 'data-fit-max': '16', 'data-fit-min': '12', 'data-fit-step': '0' },
    { 'data-fit-max': '16', 'data-fit-min': '12', 'data-fit-step': 'x' },
  ];
  for (const attrs of cases) {
    const e = fakeText({ attrs: { 'data-text': 'headline', ...attrs }, content: oneLine(100) });
    let problems;
    assert.doesNotThrow(() => {
      problems = fitAll(fakeRoot([e]));
    }, JSON.stringify(attrs));
    assert.deepEqual(plain(problems), [{ field: 'headline', reason: 'limits', size: null }], JSON.stringify(attrs));
    assert.deepEqual(e.writes, [], `${JSON.stringify(attrs)}: untouched`);
  }
});

test('fitAll: data-fit-step is honoured', () => {
  const { fitAll } = loadFit().Banner;
  const h = headline(wrapping(40, 276), { 'data-fit-step': '2' });
  fitAll(fakeRoot([h]));
  // 16 (3 lines), 14 (3 lines: 560/276), 12 (2 lines: 480/276, 27.6 high): fits.
  assert.deepEqual(h.writes, ['16px', '14px', '12px', '12px']);
  assert.equal(h.style.fontSize, '12px');
});

test('fitAll: field is data-text, else the class attribute, else ""', () => {
  const { fitAll } = loadFit().Banner;
  const limits = { 'data-fit-min': '10', 'data-fit-max': '12' };
  const a = fakeText({ attrs: { 'data-text': 'priceText', class: 'price', ...limits }, content: oneLine(1000) });
  const b = fakeText({ attrs: { class: 'note', ...limits }, content: oneLine(1000) });
  const c = fakeText({ attrs: { ...limits }, content: oneLine(1000) });
  assert.deepEqual(
    plain(fitAll(fakeRoot([a, b, c]))).map((p) => p.field),
    ['priceText', 'note', ''],
  );
});

test('fitAll: every fitted element is handled, problems in document order', () => {
  const { fitAll } = loadFit().Banner;
  const h = headline(wrapping(100, 276));
  const price = fakeText({
    attrs: { class: 'price', 'data-text': 'priceText', 'data-fit-min': '16', 'data-fit-max': '22' },
    box: { w: 156, h: 25 },
    content: oneLine(5, 1.1),
    cssSize: 22,
  });
  const period = fakeText({
    attrs: { class: 'period', 'data-text': 'travelPeriod', 'data-fit-min': '9', 'data-fit-max': '11' },
    box: { w: 276, h: 13 },
    content: oneLine(100, 1.2),
    cssSize: 11,
  });
  const route = fakeText({ attrs: { class: 'route' }, content: oneLine(1000) });
  const problems = fitAll(fakeRoot([h, price, route, period]));
  assert.deepEqual(plain(problems), [
    { field: 'headline', reason: 'overflow', size: 12 },
    { field: 'travelPeriod', reason: 'overflow', size: 9 },
  ]);
  assert.equal(price.style.fontSize, '22px');
  assert.deepEqual(route.writes, [], 'an element without data-fit-max is not fitted');
});

test('fitAll: queries only [data-fit-max] and returns a new array each call', () => {
  const { fitAll } = loadFit().Banner;
  const root = fakeRoot([headline(wrapping(8, 276))]);
  const a = fitAll(root);
  const b = fitAll(root);
  assert.notEqual(a, b);
  assert.deepEqual(root.selectors, ['[data-fit-max]', '[data-fit-max]']);
});

test('fitAll: refitting starts from the maximum again', () => {
  const { fitAll } = loadFit().Banner;
  let perPx = 40;
  const h = headline((size) => wrapping(perPx, 276)(size));
  fitAll(fakeRoot([h]));
  assert.equal(h.style.fontSize, '13px');
  perPx = 8;
  fitAll(fakeRoot([h]));
  assert.equal(h.style.fontSize, '16px');
});

test('fitAll: no fitted elements gives an empty array', () => {
  const { fitAll } = loadFit().Banner;
  assert.deepEqual(plain(fitAll(fakeRoot([]))), []);
});

test('fitAll: reads Banner.fitSize at call time', () => {
  const context = loadFit();
  const seen = [];
  context.Banner.fitSize = function (limits, fitsAt) {
    seen.push(plain(limits));
    fitsAt(limits.max);
    return { size: limits.min, fits: false, tries: 1 };
  };
  const h = headline(wrapping(8, 276));
  const problems = context.Banner.fitAll(fakeRoot([h]));
  assert.deepEqual(seen, [{ min: 12, max: 16, step: 1 }]);
  assert.equal(h.style.fontSize, '12px', 'the returned size is applied');
  assert.deepEqual(plain(problems), [{ field: 'headline', reason: 'overflow', size: 12 }]);
});

test('fitAll: a bad root is a TypeError naming root', () => {
  const { fitAll } = loadFit().Banner;
  assertTypeError(() => fitAll(null), 'fitAll');
  assertTypeError(() => fitAll(null), 'root');
  assertTypeError(() => fitAll({}), 'root');
});
