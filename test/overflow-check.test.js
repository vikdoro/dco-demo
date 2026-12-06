'use strict';

// Milestone 2, feature 8: the dev-only overflow check (dev/overflow-check.js).
// The pure core, DevCheck.findOverflow, runs over fake elements shaped like real ones.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const CHECK_FILE = path.join(ROOT, 'dev', 'overflow-check.js');
const PAGE_FILE = path.join(ROOT, 'dev', 'check.html');

function load(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(CHECK_FILE, 'utf8'), context, { filename: CHECK_FILE });
  return context;
}

function code() {
  return fs.readFileSync(CHECK_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

// Plain copy out of the vm realm, so deepEqual compares values, not prototypes.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

// A fake element in the shape a real one has.
//   rect: [left, top, width, height] in viewport px (getBoundingClientRect; may be fractional)
//   offsetWidth/offsetHeight: the rounded rect size
//   client: [w, h] the inner box (0x0 for an inline element such as a <span>)
//   scroll: [w, h] the content size; never smaller than client (as in a browser)
//   display: 'none' (or hidden: true) gives an element whose sizes and rect are all 0
function el({ cls = '', tag = 'P', text = null, rect = [0, 0, 10, 10], client, scroll, hidden = false, display, children = [] } = {}) {
  const gone = hidden || display === 'none';
  const [l, t, w, h] = gone ? [0, 0, 0, 0] : rect;
  const [cw, ch] = gone ? [0, 0] : client || [Math.round(w), Math.round(h)];
  const [sw, sh] = gone ? [0, 0] : scroll || [cw, ch];
  return {
    tagName: tag,
    className: cls,
    hidden,
    offsetWidth: Math.round(w),
    offsetHeight: Math.round(h),
    clientWidth: cw,
    clientHeight: ch,
    scrollWidth: Math.max(sw, cw),
    scrollHeight: Math.max(sh, ch),
    children,
    getAttribute(name) {
      return name === 'data-text' ? text : null;
    },
    getBoundingClientRect() {
      return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t };
    },
  };
}

// An inline <span> inside a text element: has a rect and offset size, but no client/scroll box.
function span(text, rect) {
  return el({ tag: 'SPAN', text, rect, client: [0, 0], scroll: [0, 0] });
}

// The banner root at (x, y) with its direct children.
function banner(w, h, children, { x = 0, y = 0, classes = 'banner is-ready' } = {}) {
  const root = el({ cls: classes, tag: 'DIV', rect: [x, y, w, h], children });
  root.id = 'banner';
  return root;
}

// The 300x250 EN end frame as measured in Chrome (rounded), at banner origin (x, y).
function clean300x250({ x = 0, y = 0 } = {}) {
  const at = (l, t, w, h) => [x + l, y + t, w, h];
  return banner(300, 250, [
    el({ cls: 'scene', tag: 'IMG', rect: at(0, 0, 300, 140) }),
    el({ cls: 'route', rect: at(10, 10, 116, 22), client: [116, 22], children: [
      span('originCity', at(20, 14, 42, 14)),
      el({ cls: 'arrow', tag: 'SPAN', rect: at(65, 14, 11, 14), client: [0, 0], scroll: [0, 0] }),
      span('destinationCity', at(79, 14, 37, 14)),
    ] }),
    el({ cls: 'logo', tag: 'SPAN', rect: at(244, 10, 46, 14), client: [0, 0], scroll: [0, 0] }),
    el({ cls: 'badge', tag: 'SPAN', rect: at(209, 114, 81, 18) }),
    el({ cls: 'headline', tag: 'H1', rect: at(12, 150, 276, 37) }),
    el({ cls: 'price', rect: at(12, 213, 156, 25) }),
    el({ cls: 'period', rect: at(12, 191, 276, 13) }),
    el({ cls: 'cta', tag: 'SPAN', rect: at(197, 206, 91, 32) }),
  ], { x, y });
}

function find(root, cls) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.className.split(' ').includes(cls)) return node;
    stack.push(...node.children);
  }
  throw new Error('no ' + cls);
}

// --- the script itself -------------------------------------------------------------------

test('dev/overflow-check.js is a classic ES5-style script with no module syntax', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
});

test('dev/overflow-check.js loads with no browser globals and defines only DevCheck', () => {
  const context = load();
  assert.deepEqual(Object.keys(context), ['DevCheck']);
  for (const name of ['findOverflow', 'checkBanner', 'describe', 'manifestSizes', 'combinations', 'runAll']) {
    assert.equal(typeof context.DevCheck[name], 'function', `DevCheck.${name} is a function`);
  }
  assert.deepEqual(plain(context.DevCheck.DEFAULTS), { background: ['scene'], tolerance: 0.5 });
});

test('dev/overflow-check.js does not define or touch Banner', () => {
  const banner = { fitProblems: [] };
  const context = load({ Banner: banner });
  assert.equal(context.Banner, banner);
  assert.deepEqual(Object.keys(banner), ['fitProblems']);
  assert.doesNotMatch(code(), /\bBanner\s*=(?!=)|\bBanner\.\w+\s*=(?!=)/, 'never assigns to Banner');
});

// --- describe ----------------------------------------------------------------------------

test('describe: first class as a selector, else tag with data-text, else tag', () => {
  const { DevCheck } = load();
  assert.equal(DevCheck.describe(el({ cls: 'banner is-ready', tag: 'DIV' })), '.banner');
  assert.equal(DevCheck.describe(el({ cls: '  headline  ', tag: 'H1' })), '.headline');
  assert.equal(DevCheck.describe(span('originCity')), 'span[data-text=originCity]');
  assert.equal(DevCheck.describe(el({ tag: 'P' })), 'p');
});

// --- findOverflow ------------------------------------------------------------------------

test('findOverflow: the clean 300x250 end frame gives no problems', () => {
  const { DevCheck } = load();
  assert.deepEqual(plain(DevCheck.findOverflow(clean300x250())), []);
});

test('findOverflow: a banner not at the viewport origin is measured from its own box', () => {
  const { DevCheck } = load();
  assert.deepEqual(plain(DevCheck.findOverflow(clean300x250({ x: 100, y: 50.5 }))), []);
});

test('findOverflow: text taller than its box is a text-overflow problem', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  const headline = find(root, 'headline');
  headline.scrollHeight = 55;
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [
    { element: '.headline', reason: 'text-overflow', detail: { scrollWidth: 276, clientWidth: 276, scrollHeight: 55, clientHeight: 37 } },
  ]);
});

test('findOverflow: text wider than its box (nowrap) is a text-overflow problem', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  find(root, 'price').scrollWidth = 171;
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [
    { element: '.price', reason: 'text-overflow', detail: { scrollWidth: 171, clientWidth: 156, scrollHeight: 25, clientHeight: 25 } },
  ]);
});

test('findOverflow: inline elements (no client box) are never text-overflow', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, [
    el({ cls: 'logo', tag: 'SPAN', rect: [244, 10, 46, 14], client: [0, 0], scroll: [0, 0] }),
  ]);
  assert.deepEqual(plain(DevCheck.findOverflow(root)), []);
});

test('findOverflow: an element whose box leaves the banner is outside-banner, relative to the banner', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, [el({ cls: 'badge', tag: 'SPAN', rect: [358.75, 164, 81.25, 18] })], { x: 100, y: 50 });
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [
    { element: '.badge', reason: 'outside-banner', detail: { left: 258.75, top: 114, right: 340, bottom: 132 } },
  ]);
});

test('findOverflow: every edge counts for outside-banner', () => {
  const { DevCheck } = load();
  for (const rect of [[-4, 10, 50, 20], [10, -4, 50, 20], [260, 10, 50, 20], [10, 240, 50, 20]]) {
    const root = banner(300, 250, [el({ cls: 'box', rect })]);
    const problems = plain(DevCheck.findOverflow(root));
    assert.equal(problems.length, 1, `rect ${rect}`);
    assert.equal(problems[0].reason, 'outside-banner');
  }
});

test('findOverflow: tolerance (default 0.5 px) absorbs sub-pixel edges, options.tolerance overrides it', () => {
  const { DevCheck } = load();
  const inside = banner(300, 250, [el({ cls: 'cta', rect: [200, 210, 100.4, 40.4] })]);
  assert.deepEqual(plain(DevCheck.findOverflow(inside)), []);
  const outside = banner(300, 250, [el({ cls: 'cta', rect: [200, 210, 100.6, 40] })]);
  assert.equal(DevCheck.findOverflow(outside).length, 1);
  assert.equal(DevCheck.findOverflow(inside, { tolerance: 0 }).length, 1);
});

test('findOverflow: nested elements are checked too and named by data-text', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  const route = find(root, 'route');
  route.children[2] = span('destinationCity', [290, 14, 37, 14]);
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [
    { element: 'span[data-text=destinationCity]', reason: 'outside-banner', detail: { left: 290, top: 14, right: 327, bottom: 28 } },
  ]);
});

test('findOverflow: hidden and display:none elements and their children are skipped', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, [
    el({ cls: 'scene', tag: 'IMG', display: 'none' }),
    el({ cls: 'badge', tag: 'SPAN', hidden: true }),
    el({ cls: 'price', display: 'none', children: [el({ cls: 'inner', rect: [400, 400, 50, 50] })] }),
    el({ cls: 'wrap', hidden: true, children: [el({ cls: 'inner', rect: [-50, 0, 50, 50] })] }),
    el({ cls: 'headline', tag: 'H1', rect: [12, 150, 276, 37] }),
  ]);
  assert.deepEqual(plain(DevCheck.findOverflow(root)), []);
});

test('findOverflow: two layout items whose boxes intersect are an overlap', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  const logo = find(root, 'logo');
  const moved = el({ cls: 'logo', tag: 'SPAN', rect: [80, 10, 46, 14], client: [0, 0], scroll: [0, 0] });
  root.children[root.children.indexOf(logo)] = moved;
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [
    { element: '.route', reason: 'overlap', detail: { with: '.logo', width: 46, height: 14 } },
  ]);
});

test('findOverflow: boxes that only touch, or intersect within the tolerance, do not overlap', () => {
  const { DevCheck } = load();
  const touch = banner(300, 250, [el({ cls: 'a', rect: [0, 0, 100, 20] }), el({ cls: 'b', rect: [100, 0, 100, 20] })]);
  assert.deepEqual(plain(DevCheck.findOverflow(touch)), []);
  const hair = banner(300, 250, [el({ cls: 'a', rect: [0, 0, 100.4, 20] }), el({ cls: 'b', rect: [100, 0, 100, 20] })]);
  assert.deepEqual(plain(DevCheck.findOverflow(hair)), []);
  const real = banner(300, 250, [el({ cls: 'a', rect: [0, 0, 101, 20] }), el({ cls: 'b', rect: [100, 0, 100, 20] })]);
  assert.equal(DevCheck.findOverflow(real).length, 1);
});

test('findOverflow: background items (default class "scene") may sit under others; options.background overrides', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  assert.deepEqual(plain(DevCheck.findOverflow(root)), [], 'route, logo and badge over the scene are allowed');
  const problems = plain(DevCheck.findOverflow(root, { background: [] }));
  assert.deepEqual(problems.map((p) => [p.element, p.reason, p.detail.with]), [
    ['.scene', 'overlap', '.route'],
    ['.scene', 'overlap', '.logo'],
    ['.scene', 'overlap', '.badge'],
  ]);
  const custom = banner(300, 250, [el({ cls: 'photo layer', rect: [0, 0, 300, 140] }), el({ cls: 'route', rect: [10, 10, 100, 20] })]);
  assert.deepEqual(plain(DevCheck.findOverflow(custom, { background: ['layer'] })), []);
});

test('findOverflow: only direct children of the banner are compared for overlap', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, [
    el({ cls: 'route', rect: [10, 10, 116, 22], children: [span('originCity', [20, 14, 50, 14]), span('destinationCity', [40, 14, 50, 14])] }),
  ]);
  assert.deepEqual(plain(DevCheck.findOverflow(root)), []);
});

test('findOverflow: hidden items take part in no overlap', () => {
  const { DevCheck } = load();
  const root = clean300x250();
  root.children.push(el({ cls: 'extra', hidden: true }), el({ cls: 'gone', display: 'none' }));
  assert.deepEqual(plain(DevCheck.findOverflow(root)), []);
});

test('findOverflow: order is document order (text-overflow before outside-banner per element), then overlaps', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, [
    el({ cls: 'a', rect: [250, 0, 100, 20], client: [100, 20], scroll: [140, 20] }),
    el({ cls: 'b', rect: [260, 5, 30, 10] }),
    el({ cls: 'c', rect: [0, 240, 20, 20] }),
  ]);
  assert.deepEqual(plain(DevCheck.findOverflow(root)).map((p) => p.element + ' ' + p.reason + (p.detail.with ? ' ' + p.detail.with : '')), [
    '.a text-overflow',
    '.a outside-banner',
    '.c outside-banner',
    '.a overlap .b',
  ]);
});

test('findOverflow: the banner itself is not reported, even when its content overflows it', () => {
  const { DevCheck } = load();
  const root = banner(300, 250, []);
  root.scrollWidth = 340;
  assert.deepEqual(plain(DevCheck.findOverflow(root)), []);
});

test('findOverflow: a bad root throws a TypeError naming root', () => {
  const { DevCheck } = load();
  for (const bad of [null, undefined, 'banner', {}, { children: [] }, { getBoundingClientRect() {} }]) {
    assert.throws(() => DevCheck.findOverflow(bad), (err) => err.name === 'TypeError' && /root/.test(err.message), `root ${String(bad)}`);
  }
});

// --- checkBanner -------------------------------------------------------------------------

function fakeWindow(root, bannerGlobal) {
  if (root) {
    root.classList = { contains: (name) => root.className.split(' ').includes(name) };
  }
  return {
    document: { getElementById: (id) => (id === 'banner' ? root : null) },
    Banner: bannerGlobal,
  };
}

test('checkBanner: a revealed banner with no overflow and no fit problems is clean', () => {
  const { DevCheck } = load();
  const result = plain(DevCheck.checkBanner(fakeWindow(clean300x250(), { fitProblems: [], offerProblems: [] })));
  assert.deepEqual(result, { ready: true, overflow: [], fitProblems: [], offerProblems: [], clean: true });
});

test('checkBanner: offer problems (the broken row) are reported but do not make it unclean', () => {
  const { DevCheck } = load();
  const offerProblems = [{ field: 'headline', reason: 'empty', value: '', used: 'Low fares across Europe' }];
  const result = plain(DevCheck.checkBanner(fakeWindow(clean300x250(), { fitProblems: [], offerProblems })));
  assert.deepEqual(result.offerProblems, offerProblems);
  assert.equal(result.clean, true);
});

test('checkBanner: overflow, fit problems, no reveal or no Banner make it unclean', () => {
  const { DevCheck } = load();
  const overflowing = clean300x250();
  find(overflowing, 'headline').scrollHeight = 55;
  let r = plain(DevCheck.checkBanner(fakeWindow(overflowing, { fitProblems: [], offerProblems: [] })));
  assert.equal(r.clean, false);
  assert.equal(r.overflow.length, 1);

  r = plain(DevCheck.checkBanner(fakeWindow(clean300x250(), { fitProblems: [{ field: 'headline', reason: 'overflow', size: 12 }], offerProblems: [] })));
  assert.equal(r.clean, false);
  assert.deepEqual(r.fitProblems, [{ field: 'headline', reason: 'overflow', size: 12 }]);

  r = plain(DevCheck.checkBanner(fakeWindow(clean300x250({}), { fitProblems: [], offerProblems: [] })));
  assert.equal(r.clean, true);
  const notReady = banner(300, 250, clean300x250().children, { classes: 'banner' });
  r = plain(DevCheck.checkBanner(fakeWindow(notReady, { fitProblems: [], offerProblems: [] })));
  assert.equal(r.ready, false);
  assert.equal(r.clean, false);

  r = plain(DevCheck.checkBanner(fakeWindow(clean300x250(), undefined)));
  assert.deepEqual(r, { ready: true, overflow: [], fitProblems: null, offerProblems: null, clean: false });
});

test('checkBanner: a page with no #banner gives a not-ready, unclean result', () => {
  const { DevCheck } = load();
  assert.deepEqual(plain(DevCheck.checkBanner(fakeWindow(null, {}))), {
    ready: false, overflow: null, fitProblems: null, offerProblems: null, clean: false,
  });
});

test('checkBanner: passes options through to findOverflow', () => {
  const { DevCheck } = load();
  const r = plain(DevCheck.checkBanner(fakeWindow(clean300x250(), { fitProblems: [], offerProblems: [] }), { background: [] }));
  assert.equal(r.overflow.length, 3);
  assert.equal(r.clean, false);
});

// --- combinations ------------------------------------------------------------------------

// Milestone 3 feature 1: / is the demo page now, so the check reads the size list from /manifest.js.
test('manifestSizes: the size names of a DemoManifest, in order, once each, malformed entries skipped', () => {
  const { DevCheck } = load();
  const manifest = { sizes: [{ size: '300x250' }, { size: '300x600', bytes: 1 }, { size: '728x90' }, { size: '300x250' }] };
  assert.deepEqual(plain(DevCheck.manifestSizes(manifest)), ['300x250', '300x600', '728x90']);
  assert.deepEqual(plain(DevCheck.manifestSizes({ sizes: [{ size: 'a' }, null, '300x250', { size: 300 }, { size: '../x' }, { size: '728x90' }] })), ['728x90']);
  for (const bad of [undefined, null, 'x', 1, {}, { sizes: 'x' }, { sizes: null }]) {
    assert.deepEqual(plain(DevCheck.manifestSizes(bad)), [], `${JSON.stringify(bad)} -> []`);
  }
});

test('runAll reads the size list from /manifest.js, not from the / page', () => {
  const source = code();
  assert.match(source, /['"]\/manifest\.js['"]/, 'loads /manifest.js');
  assert.match(source, /DevCheck\.manifestSizes\(\s*window\.DemoManifest\s*\)/, 'reads window.DemoManifest at call time');
  assert.doesNotMatch(source, /request\(\s*['"]\/['"]/, 'no longer requests the / listing');
  assert.doesNotMatch(source, /parseSizes/, 'parseSizes is gone');
});

test('combinations: every size with every row, size-major, with the banner URL', () => {
  const { DevCheck } = load();
  assert.deepEqual(plain(DevCheck.combinations(['300x250', '728x90'], ['en', 'a b'])), [
    { size: '300x250', row: 'en', url: '/300x250/?row=en' },
    { size: '300x250', row: 'a b', url: '/300x250/?row=a%20b' },
    { size: '728x90', row: 'en', url: '/728x90/?row=en' },
    { size: '728x90', row: 'a b', url: '/728x90/?row=a%20b' },
  ]);
});

test('combinations: the real sizes and Banner.ROW_KEYS give the twelve combinations', () => {
  const { DevCheck } = load();
  const rowContext = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'shared', 'row.js'), 'utf8'), rowContext);
  const manifestContext = vm.createContext({});
  vm.runInContext(require(path.join(ROOT, 'build', 'build.js')).manifestSource(['300x250', '300x600', '728x90']), manifestContext);
  const combos = plain(DevCheck.combinations(DevCheck.manifestSizes(manifestContext.DemoManifest), Object.keys(rowContext.Banner.ROW_KEYS)));
  assert.equal(combos.length, 12);
  assert.deepEqual(combos.map((c) => c.url).filter((u) => u.startsWith('/728x90/')), [
    '/728x90/?row=en', '/728x90/?row=de', '/728x90/?row=hu', '/728x90/?row=broken',
  ]);
});

// --- the check page ----------------------------------------------------------------------

test('dev/check.html loads overflow-check.js and starts DevCheck.runAll with the frame, status and table', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.match(html, /<script src="overflow-check\.js"><\/script>/);
  assert.match(html, /<iframe[^>]*\bid="frame"/);
  assert.match(html, /\bid="status"/);
  assert.match(html, /<table[^>]*\bid="results"/);
  assert.match(html, /DevCheck\.runAll\(\s*\{/);
  assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//, 'no external scripts');
  assert.doesNotMatch(html, /<link[^>]+href="(https?:)?\/\//, 'no external stylesheets');
});
