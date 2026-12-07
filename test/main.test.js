'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
// Every size under test (as in layout.test.js). The tests default to 300x250; the
// "every size" section at the end runs the whole flow against each size's markup.
const SIZES = ['300x250', '728x90', '300x600'];
const indexFile = (size) => path.join(ROOT, 'src', 'sizes', size, 'index.html');
const INDEX_FILE = indexFile('300x250');
const MAIN_FILE = path.join(SHARED, 'main.js');
const SCRIPTS = ['row.js', 'feed.js', 'offer.js', 'validate.js', 'startup.js', 'bind.js', 'fit.js', 'exit.js', 'preload.js', 'animate.js', 'main.js'];
const BROWSER_GLOBALS = ['window', 'location', 'document', 'studio', 'Enabler', 'Image', 'setTimeout', 'clearTimeout', 'gsap', 'performance'];

const EVENTS = {
  INIT: 'test:studio-init',
  PAGE_LOADED: 'test:studio-page-loaded',
  VISIBLE: 'test:studio-visible',
};

// Fake element with just what bind.js and main.js may use.
function el(tag, attrs) {
  const node = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    textContent: '',
    style: {},
    children: [],
    descendants: [],
    classes: [],
    classAdds: 0,
    listeners: [],
    log: [],
    addEventListener(type, handler, options) {
      this.log.push('addEventListener:' + type);
      this.listeners.push({ type, handler, options });
    },
    dispatch(type) {
      for (const l of this.listeners.slice()) {
        if (l.type === type) l.handler.call(this, { type, preventDefault() {}, stopPropagation() {} });
      }
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name);
    },
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    querySelector(selector) {
      const m = String(selector).match(/^\.([a-z][a-z0-9-]*)$/);
      if (!m) throw new Error('fake querySelector does not support "' + selector + '"');
      return this.descendants.find((d) => (d.attrs.class || '').split(/\s+/).includes(m[1])) || null;
    },
    querySelectorAll(selector) {
      const names = String(selector)
        .split(',')
        .map((part) => {
          const m = part.trim().match(/^\[([a-z-]+)\]$/);
          if (!m) throw new Error('fake querySelectorAll does not support "' + part + '"');
          return m[1];
        });
      const found = this.children.filter((c) => names.some((n) => c.hasAttribute(n)));
      const arrayLike = { length: found.length };
      found.forEach((item, i) => {
        arrayLike[i] = item;
      });
      return arrayLike;
    },
  };
  // Like a real CSSStyleDeclaration, style.fontSize is a string ('' until set). Each
  // write is recorded with the element's text at that moment and whether #banner
  // (node.owner) was already revealed.
  let fontSize = '';
  node.fontWrites = [];
  Object.defineProperty(node.style, 'fontSize', {
    enumerable: true,
    get() {
      return fontSize;
    },
    set(value) {
      fontSize = String(value);
      node.fontWrites.push({
        value: fontSize,
        text: node.textContent,
        ready: node.owner ? node.owner.classes.includes('is-ready') : null,
      });
    },
  });
  // Layout in the browser's shape: integer box sizes, scroll sizes never smaller
  // than the client size, and everything 0 while hidden (display: none). By default
  // the text fits its box; a test replaces node.measure(sizePx) -> { w, h } to make
  // it overflow.
  node.box = { w: 200, h: 40 };
  node.measure = () => ({ w: 100, h: 20 });
  const shown = () => !node.hidden;
  const currentSize = () => (fontSize === '' ? 16 : parseFloat(fontSize));
  const layout = {
    offsetWidth: () => (shown() ? node.box.w : 0),
    offsetHeight: () => (shown() ? node.box.h : 0),
    clientWidth: () => (shown() ? node.box.w : 0),
    clientHeight: () => (shown() ? node.box.h : 0),
    scrollWidth: () => (shown() ? Math.max(node.box.w, Math.ceil(node.measure(currentSize()).w)) : 0),
    scrollHeight: () => (shown() ? Math.max(node.box.h, Math.ceil(node.measure(currentSize()).h)) : 0),
  };
  for (const [name, get] of Object.entries(layout)) Object.defineProperty(node, name, { get });
  node.getBoundingClientRect = () => {
    throw new Error('fitting must not use getBoundingClientRect (it includes transforms)');
  };
  // Like the DOM: the hidden property reflects the boolean hidden attribute.
  Object.defineProperty(node, 'hidden', {
    get() {
      return node.hasAttribute('hidden');
    },
    set(value) {
      if (value) node.attrs.hidden = '';
      else delete node.attrs.hidden;
    },
  });
  node.classList = {
    add(name) {
      node.log.push('classList.add:' + name);
      node.classAdds += 1;
      if (!node.classes.includes(name)) node.classes.push(name);
    },
    remove(name) {
      node.log.push('classList.remove:' + name);
      node.classes = node.classes.filter((c) => c !== name);
    },
    contains(name) {
      return node.classes.includes(name);
    },
  };
  return node;
}

// Like the browser: a boolean attribute with no value (hidden, data-optional) is "".
function parseAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)")?/g)) {
    attrs[m[1]] = m[2] === undefined ? '' : m[2];
  }
  return attrs;
}

// Builds a fake DOM from a size's real markup (300x250 unless named): the #banner root,
// as its (flattened) children every later tag with a data-text/src/bg/requires binding,
// and as its descendants every later tag (for querySelector('.class')).
function fakeDocumentFromIndex(size = '300x250') {
  const html = fs.readFileSync(indexFile(size), 'utf8');
  let root = null;
  const bound = [];
  const descendants = [];
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)) {
    const attrs = parseAttrs(m[2]);
    if (attrs.id === 'banner') {
      assert.equal(root, null, 'only one #banner');
      root = el(m[1], attrs);
    } else if (root) {
      const node = el(m[1], attrs);
      descendants.push(node);
      if ('data-text' in attrs || 'data-src' in attrs || 'data-bg' in attrs || 'data-requires' in attrs) bound.push(node);
    }
  }
  assert.ok(root, 'index.html has an element with id="banner"');
  root.children = bound;
  root.descendants = descendants;
  for (const d of descendants) d.owner = root;
  const lookups = [];
  const document = {
    getElementById(id) {
      lookups.push(id);
      return id === 'banner' ? root : null;
    },
  };
  function byKey(attr, key) {
    return bound.filter((b) => b.attrs[attr] === key);
  }
  function byClass(name) {
    return descendants.filter((d) => (d.attrs.class || '').split(/\s+/).includes(name));
  }
  return { document, root, bound, lookups, byKey, byClass };
}

// A fake Enabler that, like the real one in local mode, exposes the
// setDevDynamicContent data as the global dynamicContent only on init.
function fakeEnabler(context, initial = {}) {
  const state = { initialized: false, pageLoaded: false, visible: false, ...initial };
  const listeners = {};
  let devContent = null;
  const stateKey = {
    [EVENTS.INIT]: 'initialized',
    [EVENTS.PAGE_LOADED]: 'pageLoaded',
    [EVENTS.VISIBLE]: 'visible',
  };
  const exits = [];
  // Like the real Enabler: an instance whose exitOverride lives on the prototype
  // and needs `this` (a detached call throws).
  function FakeEnabler() {}
  FakeEnabler.prototype.exitOverride = function (id, url) {
    if (!(this instanceof FakeEnabler)) throw new TypeError('exitOverride called without its Enabler');
    exits.push(Array.prototype.slice.call(arguments));
  };
  const Enabler = Object.assign(new FakeEnabler(), {
    setDevDynamicContent(data) {
      devContent = data;
      if (state.initialized) context.dynamicContent = devContent;
    },
    isInitialized: () => state.initialized,
    isPageLoaded: () => state.pageLoaded,
    isVisible: () => state.visible,
    addEventListener(type, handler) {
      (listeners[type] = listeners[type] || []).push(handler);
    },
  });
  function fire(type) {
    state[stateKey[type]] = true;
    if (type === EVENTS.INIT) context.dynamicContent = devContent;
    for (const handler of (listeners[type] || []).slice()) handler({ type });
  }
  return { Enabler, fire, exits };
}

// A fake browser Image: onload/onerror are plain properties called with an
// event-like argument and the image as `this`; `src` is set to start the request.
function fakeImages() {
  const instances = [];
  function Image() {
    this.onload = null;
    this.onerror = null;
    this.src = '';
    instances.push(this);
  }
  Image.prototype.fire = function (type) {
    const handler = type === 'load' ? this.onload : this.onerror;
    if (typeof handler === 'function') handler.call(this, { type, target: this });
  };
  return { Image, instances };
}

// Fake timers shaped like the browser's: numeric ids, tick(ms) advances the clock.
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map();
  const set = [];
  function setTimeout(fn, ms) {
    const id = nextId++;
    set.push({ id, ms });
    pending.set(id, { fn, at: now + (Number(ms) || 0) });
    return id;
  }
  function clearTimeout(id) {
    pending.delete(id);
  }
  function tick(ms) {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of pending) {
        if (t.at <= end && (next === null || t.at < next[1].at)) next = [id, t];
      }
      if (next === null) break;
      pending.delete(next[0]);
      now = next[1].at;
      next[1].fn();
    }
    now = end;
  }
  return { setTimeout, clearTimeout, tick, pending, set };
}

// A fake of the real GSAP global (checked against 3.14.2): gsap.timeline() returns a
// Timeline whose methods live on the prototype and need it as `this`. Each
// timeline() call records whether #banner was already revealed at that moment.
function fakeGsap(root) {
  const timelines = [];
  function Timeline() {
    this.calls = [];
  }
  for (const name of ['from', 'addLabel', 'restart', 'progress', 'kill']) {
    Timeline.prototype[name] = function () {
      if (!(this instanceof Timeline)) throw new TypeError('Illegal invocation: Timeline.' + name);
      this.calls.push([name, ...arguments]);
      return this;
    };
  }
  // eventCallback(type, fn): GSAP 3's way to set onComplete on an existing timeline (feature 3.11).
  Timeline.prototype.eventCallback = function (type, fn) {
    if (!(this instanceof Timeline)) throw new TypeError('Illegal invocation: Timeline.eventCallback');
    this.calls.push(['eventCallback', type, fn]);
    this.callbacks = this.callbacks || {};
    this.callbacks[type] = fn;
    return this;
  };
  const gsap = {
    timeline() {
      const tl = new Timeline();
      tl.classesAtCreate = root.classes.slice();
      timelines.push(tl);
      return tl;
    },
  };
  return { gsap, timelines };
}

// Row 0 as the feed serves it for this query string (row.js then feed.js, as the page loads them).
function feedRow(search = '') {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search } });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return context.devDynamicContent.Vela_Air_Offers[0];
}

// Loads every shared banner script, in page order, into one context.
// options.gsap: false leaves the gsap global undefined (GSAP failed to load).
// options.console: a console stand-in (none by default, like an old browser without one).
// options.search: the page's location.search ('' or '?'-prefixed, still encoded); window is the global.
// options.size: whose index.html the fake DOM is built from (default 300x250).
// options.performance: a performance stand-in (none by default).
function loadBanner(initial, options = {}) {
  const dom = fakeDocumentFromIndex(options.size);
  const images = fakeImages();
  const timers = fakeTimers();
  const g = fakeGsap(dom.root);
  const context = vm.createContext({
    document: dom.document,
    studio: { events: { StudioEvent: { ...EVENTS } } },
    Image: images.Image,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    location: { search: options.search === undefined ? '' : options.search },
  });
  context.window = context;
  if (options.gsap !== false) context.gsap = g.gsap;
  if (options.console) context.console = options.console;
  if (options.performance) context.performance = options.performance;
  const fake = fakeEnabler(context, initial);
  context.Enabler = fake.Enabler;
  for (const name of SCRIPTS) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return { ...dom, ...fake, context, images: images.instances, timers, timelines: g.timelines };
}

// Fires an event on the single preload Image.
function fireImage(b, type) {
  assert.equal(b.images.length, 1, 'one preload Image');
  b.images[0].fire(type);
}

function startAll(b) {
  b.fire(EVENTS.INIT);
  b.fire(EVENTS.PAGE_LOADED);
  b.fire(EVENTS.VISIBLE);
}

function assertBoundEn(b) {
  assertBoundRow(b, feedRow());
}

// The banner shows this feed row: every text field, the scene and the background.
function assertBoundRow(b, row) {
  const text = (key) => b.byKey('data-text', key).map((e) => e.textContent);
  for (const [key, field] of [
    ['originCity', 'Origin_City'],
    ['destinationCity', 'Destination_City'],
    ['headline', 'Headline'],
    ['priceText', 'Price_Text'],
    ['travelPeriod', 'Travel_Period'],
    ['cta', 'CTA'],
  ]) {
    const values = text(key);
    assert.ok(values.length >= 1, `an element is bound to ${key}`);
    for (const v of values) assert.equal(v, row[field], `${key} shows ${field}`);
  }
  const images = b.byKey('data-src', 'imageUrl');
  assert.ok(images.length >= 1, 'an element is bound to imageUrl');
  for (const img of images) assert.equal(img.getAttribute('src'), row.Destination_Image.Url);
  assert.equal(b.root.style.backgroundColor, row.Background_Color);
}

test('main.js is a classic script that leaves the lifecycle to startup.js', () => {
  const source = fs.readFileSync(MAIN_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /devDynamicContent/, 'reads dynamicContent, not the mock');
  assert.doesNotMatch(source, /\bEnabler\b/, 'no direct Enabler calls');
  assert.match(source, /Banner\.whenReady\s*\(/);
  assert.match(source, /\bdynamicContent\b/);
});

test('main.js preloads through Banner.preloadImage with Banner.IMAGE_TIMEOUT_MS', () => {
  const source = fs.readFileSync(MAIN_FILE, 'utf8');
  assert.match(source, /Banner\.preloadImage\s*\(/);
  assert.match(source, /Banner\.IMAGE_TIMEOUT_MS/);
  assert.doesNotMatch(source, /new\s+Image\b|\bsetTimeout\b|\bPromise\b/, 'preload details stay in preload.js');
});

test('nothing is touched or revealed before Enabler is ready', () => {
  const b = loadBanner();
  assert.deepEqual(b.lookups, [], 'document not touched at load');
  assert.equal(b.root.classList.contains('is-ready'), false);
  for (const e of b.bound) assert.equal(e.textContent, '');
  assert.equal(b.root.style.backgroundColor, undefined);

  b.fire(EVENTS.INIT);
  b.fire(EVENTS.PAGE_LOADED);
  assert.deepEqual(b.lookups, [], 'still waiting for visibility');
  assert.equal(b.root.classList.contains('is-ready'), false);
});

test('after init, page load and visible, the EN row is bound and the banner revealed once the image loads', () => {
  const b = loadBanner();
  b.fire(EVENTS.INIT);
  b.fire(EVENTS.PAGE_LOADED);
  b.fire(EVENTS.VISIBLE);
  assertBoundEn(b);
  assert.equal(b.root.classList.contains('is-ready'), false, 'waiting for the image');
  fireImage(b, 'load');
  assert.equal(b.root.classList.contains('is-ready'), true);
  assert.equal(b.root.classList.contains('no-image'), false);
  assert.equal(b.root.classAdds, 1, 'revealed once');
  b.fire(EVENTS.VISIBLE);
  assert.equal(b.root.classAdds, 1, 'a second VISIBLE does not re-run');
});

test('when everything is already ready, the banner is bound at load and revealed when the image loads', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true });
  assertBoundEn(b);
  assert.equal(b.root.classList.contains('is-ready'), false);
  fireImage(b, 'load');
  assert.equal(b.root.classList.contains('is-ready'), true);
});

test('a banner that never becomes visible is never revealed', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: false });
  assert.equal(b.root.classList.contains('is-ready'), false);
  assert.deepEqual(b.lookups, []);
});

test('loading all banner scripts adds only Banner and devDynamicContent as globals', () => {
  const b = loadBanner();
  const added = Object.keys(b.context)
    .filter((k) => !BROWSER_GLOBALS.includes(k))
    .sort();
  assert.deepEqual(added, ['Banner', 'devDynamicContent']);
});

test('before Enabler is ready, no click listener is attached', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: false });
  assert.equal(b.root.listeners.length, 0);
  assert.deepEqual(b.exits, []);
});

test('once ready, a click on the banner calls exitOverride once with "Exit" and the feed Exit_URL', () => {
  const b = loadBanner();
  b.fire(EVENTS.INIT);
  b.fire(EVENTS.PAGE_LOADED);
  b.fire(EVENTS.VISIBLE);
  const clicks = b.root.listeners.filter((l) => l.type === 'click');
  assert.equal(clicks.length, 1, 'one click listener on #banner');
  assert.deepEqual(b.exits, [], 'no exit before a click');
  b.root.dispatch('click');
  assert.deepEqual(b.exits, [['Exit', feedRow().Exit_URL.Url]]);
});

test('the exit is attached before the banner is revealed', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true });
  assert.deepEqual(b.root.log, ['addEventListener:click']);
  fireImage(b, 'load');
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:is-ready']);
});

// 2026-12-07 placeholder (spec 01/07): the branded placeholder is on screen and clickable
// before the reveal. Before startup completes there is no offer and no exit URL, so a click
// does nothing; once the offer is bound the exit is attached, so a click while the image is
// still loading exits to the bound offer.
test('placeholder: a click before Enabler is ready does nothing and throws nothing', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: false });
  b.root.dispatch('click');
  assert.deepEqual(b.exits, []);
  assert.equal(b.root.classList.contains('is-ready'), false);
});

test('placeholder: a click while the image is still loading exits once to the bound offer, and does not reveal', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true });
  assert.equal(b.root.classList.contains('is-ready'), false, 'still the placeholder');
  b.root.dispatch('click');
  assert.deepEqual(b.exits, [['Exit', feedRow().Exit_URL.Url]]);
  assert.equal(b.root.classList.contains('is-ready'), false, 'a click does not reveal');
});

test('no image is preloaded before Enabler is ready', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: false });
  assert.equal(b.images.length, 0);
  assert.equal(b.timers.set.length, 0);
});

test('once ready, the feed image is preloaded with a 3000 ms timeout and nothing is revealed yet', () => {
  const b = loadBanner();
  startAll(b);
  assert.equal(b.images.length, 1, 'one preload Image');
  assert.equal(b.images[0].src, feedRow().Destination_Image.Url);
  assert.deepEqual(b.timers.set.map((t) => t.ms), [3000]);
  b.timers.tick(2999);
  assert.equal(b.root.classList.contains('is-ready'), false);
  assert.equal(b.root.classList.contains('no-image'), false);
});

test('an image error reveals the fallback: no-image, then is-ready', () => {
  const b = loadBanner();
  startAll(b);
  fireImage(b, 'error');
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:no-image', 'classList.add:is-ready']);
  assertBoundEn(b);
  b.timers.tick(10000);
  assert.equal(b.root.classAdds, 2, 'nothing more after the timeout would have passed');
});

test('an image timeout reveals the fallback after 3000 ms; a late load changes nothing', () => {
  const b = loadBanner();
  startAll(b);
  b.timers.tick(2999);
  assert.deepEqual(b.root.log, ['addEventListener:click']);
  b.timers.tick(1);
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:no-image', 'classList.add:is-ready']);
  fireImage(b, 'load');
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:no-image', 'classList.add:is-ready']);
});

test('main.js starts the animation through Banner.animate and never names gsap', () => {
  const source = fs.readFileSync(MAIN_FILE, 'utf8');
  assert.match(source, /Banner\.animate\s*\(\s*root\s*\)/);
  assert.doesNotMatch(source, /\bgsap\b|\bTweenMax\b|\bTimelineMax\b/, 'GSAP details stay in animate.js');
});

test('no timeline is built before startup completes or before the image settles', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: false });
  assert.equal(b.timelines.length, 0, 'not before visibility');
  const c = loadBanner();
  startAll(c);
  c.timers.tick(2999);
  assert.equal(c.timelines.length, 0, 'not while the image is loading');
});

test('an image load reveals the banner, then builds one timeline from the real frames', () => {
  const b = loadBanner();
  startAll(b);
  fireImage(b, 'load');
  assert.equal(b.timelines.length, 1, 'one timeline');
  const tl = b.timelines[0];
  assert.deepEqual(tl.classesAtCreate, ['is-ready'], 'built after is-ready, without no-image');
  const froms = tl.calls.filter((c) => c[0] === 'from');
  assert.ok(froms.length >= 4, 'from tweens were added');
  for (const c of froms) assert.ok(b.root.descendants.includes(c[1]), 'each target is an element under #banner');
  const labels = tl.calls.filter((c) => c[0] === 'addLabel').map((c) => c[1]);
  assert.deepEqual(labels, ['destination', 'offer', 'cta']);
  b.timers.tick(10000);
  fireImage(b, 'error');
  assert.equal(b.timelines.length, 1, 'still one timeline');
});

test('the no-image fallback still animates, after no-image and is-ready', () => {
  for (const settle of [(b) => fireImage(b, 'error'), (b) => b.timers.tick(3000)]) {
    const b = loadBanner();
    startAll(b);
    settle(b);
    assert.equal(b.timelines.length, 1);
    assert.deepEqual(b.timelines[0].classesAtCreate, ['no-image', 'is-ready']);
  }
});

test('if GSAP failed to load, the banner is still revealed in its static end frame, without errors', () => {
  const b = loadBanner(undefined, { gsap: false });
  startAll(b);
  assert.doesNotThrow(() => fireImage(b, 'load'));
  assert.equal(b.root.classList.contains('is-ready'), true);
  assert.equal(b.timelines.length, 0);
  assert.equal(b.context.Banner.replay(), false);
  assert.equal(Object.prototype.hasOwnProperty.call(b.context, 'gsap'), false, 'no gsap stand-in is defined');
});

// --- row selection: ?row= on the banner's own URL (demo only) ---

test('with ?row=de the DE row is bound, its scene preloaded, and a click exits to the DE URL', () => {
  const b = loadBanner({}, { search: '?row=de' });
  startAll(b);
  const de = feedRow('?row=de');
  assert.equal(de.Origin_City, 'Berlin', 'row 0 is the DE row');
  assertBoundRow(b, de);
  assert.equal(b.images.length, 1);
  assert.equal(b.images[0].src, 'images/barcelona.svg');
  fireImage(b, 'load');
  assert.equal(b.root.classList.contains('is-ready'), true);
  b.root.dispatch('click');
  assert.deepEqual(b.exits, [['Exit', de.Exit_URL.Url]]);
  assert.match(de.Exit_URL.Url, /berlin-barcelona/);
});

test('with ?row=hu the HU row is bound and the Lisbon scene preloaded', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=hu' });
  const hu = feedRow('?row=hu');
  assert.equal(hu.Origin_City, 'Budapest', 'row 0 is the HU row');
  assertBoundRow(b, hu);
  assert.equal(b.images[0].src, 'images/lisbon.svg');
});

test('with an unknown ?row= value the EN row is bound', () => {
  for (const search of ['?row=nope', '?row=', '?row=%E0']) {
    const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search });
    assertBoundEn(b);
    assert.equal(b.images[0].src, 'images/rome.svg', search);
  }
});

// --- the optional badge: shown only for a row that has one ---

function badgeOf(b) {
  const badges = b.byKey('data-text', 'badge');
  assert.equal(badges.length, 1, 'one element is bound to badge');
  return badges[0];
}

test('the badge is hidden in the markup before startup', () => {
  const b = loadBanner();
  const badge = badgeOf(b);
  assert.equal(badge.hidden, true);
  assert.equal(badge.textContent, '');
});

test('EN (the badged row): the badge shows the feed Badge and is not hidden', () => {
  const b = loadBanner();
  startAll(b);
  const badge = badgeOf(b);
  assert.equal(feedRow().Badge, 'Last seats');
  assert.equal(badge.textContent, 'Last seats');
  assert.equal(badge.hidden, false);
  assert.equal(badge.getAttribute('hidden'), null);
});

test('DE and HU (no Badge): the badge stays hidden and empty', () => {
  for (const search of ['?row=de', '?row=hu']) {
    const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search });
    assert.equal(feedRow(search).Badge, '', `${search} row has no Badge`);
    const badge = badgeOf(b);
    assert.equal(badge.textContent, '', search);
    assert.equal(badge.hidden, true, search);
    fireImage(b, 'load');
    assert.equal(badge.hidden, true, `${search}: still hidden after the reveal`);
  }
});

test('the no-image fallback keeps the badge for the badged row', () => {
  const b = loadBanner();
  startAll(b);
  fireImage(b, 'error');
  assert.ok(b.root.classList.contains('no-image'));
  const badge = badgeOf(b);
  assert.equal(badge.textContent, 'Last seats');
  assert.equal(badge.hidden, false);
});

test('the timeline animates the badge element in the offer frame', () => {
  const b = loadBanner();
  startAll(b);
  fireImage(b, 'load');
  const tl = b.timelines[0];
  const badge = badgeOf(b);
  const froms = tl.calls.filter((c) => c[0] === 'from' && c[1] === badge);
  assert.equal(froms.length, 1, 'one from tween on the badge');
  const offerAt = tl.calls.find((c) => c[0] === 'addLabel' && c[1] === 'offer')[2];
  const ctaAt = tl.calls.find((c) => c[0] === 'addLabel' && c[1] === 'cta')[2];
  assert.ok(froms[0][3] > offerAt && froms[0][3] < ctaAt, 'positioned inside the offer frame');
});

// --- feed validation (feature 4) ---

const DEFAULT_EXIT = 'https://www.example.com/vela-air/';

test('main.js reads dynamicContent through typeof and validates the offer before binding', () => {
  const source = fs.readFileSync(MAIN_FILE, 'utf8');
  assert.match(source, /typeof\s+dynamicContent\s*===?\s*['"]undefined['"]/);
  assert.match(source, /Banner\.validateOffer\s*\(\s*Banner\.readOffer\s*\(/);
  assert.match(source, /Banner\.offerProblems\s*=/);
  assert.ok(
    source.indexOf('validateOffer') < source.indexOf('bindOffer'),
    'validation comes before binding',
  );
});

test('a clean row sets Banner.offerProblems to an empty array', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true });
  assert.ok(Array.isArray(b.context.Banner.offerProblems));
  assert.equal(b.context.Banner.offerProblems.length, 0);
});

test('price, period and route stay visible for the market rows', () => {
  for (const search of ['', '?row=de', '?row=hu']) {
    const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search });
    for (const key of ['priceText', 'travelPeriod']) {
      assert.equal(b.byKey('data-text', key)[0].hidden, false, `${search}: ${key} shown`);
    }
    assert.equal(b.byClass('route')[0].hidden, false, `${search}: route shown`);
  }
});

test('?row=broken: defaults are bound, the price is hidden, period and route stay', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=broken' });
  const text = (key) => b.byKey('data-text', key)[0];
  assert.equal(text('originCity').textContent, 'London');
  assert.equal(text('destinationCity').textContent, 'Paris');
  assert.equal(text('headline').textContent, 'Low fares across Europe');
  assert.equal(text('priceText').textContent, '');
  assert.equal(text('priceText').hidden, true, 'no price shown, none invented');
  assert.equal(text('travelPeriod').textContent, 'Travel Feb to Apr 2027');
  assert.equal(text('travelPeriod').hidden, false);
  assert.equal(text('cta').textContent, 'Book now');
  assert.equal(b.byClass('route')[0].hidden, false);
  assert.equal(b.root.style.backgroundColor, '#1C2B36');
  for (const e of b.bound) {
    assert.doesNotMatch(String(e.textContent), /undefined|null|#N\/A/, 'no placeholder text shown');
  }
});

test('?row=broken: the missing scene errors into the no-image fallback, then reveal and animate', () => {
  const b = loadBanner({}, { search: '?row=broken' });
  startAll(b);
  assert.equal(b.images.length, 1);
  assert.equal(b.images[0].src, 'images/paris.svg', 'the well-formed but missing URL is still tried');
  fireImage(b, 'error');
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:no-image', 'classList.add:is-ready']);
  assert.equal(b.timelines.length, 1);
});

test('?row=broken: a click exits to the default exit URL', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=broken' });
  b.root.dispatch('click');
  assert.deepEqual(b.exits, [['Exit', DEFAULT_EXIT]]);
});

test('?row=broken: Banner.offerProblems lists the five fixes, set before binding', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=broken' });
  const problems = Array.from(b.context.Banner.offerProblems, (p) => [p.field, p.reason]);
  assert.deepEqual(problems, [
    ['headline', 'empty'],
    ['priceText', 'invalid'],
    ['cta', 'empty'],
    ['backgroundColor', 'invalid'],
    ['exitUrl', 'empty'],
  ]);
});

function assertDefaultBanner(b, label) {
  const text = (key) => b.byKey('data-text', key)[0];
  assert.equal(text('headline').textContent, 'Low fares across Europe', label);
  assert.equal(text('cta').textContent, 'Book now', label);
  assert.equal(text('priceText').hidden, true, `${label}: price hidden`);
  assert.equal(text('travelPeriod').hidden, true, `${label}: period hidden`);
  assert.equal(b.byClass('route')[0].hidden, true, `${label}: route pill hidden`);
  assert.equal(b.root.style.backgroundColor, '#1C2B36', label);
  assert.equal(b.byKey('data-src', 'imageUrl')[0].getAttribute('src'), null, `${label}: no image src`);
  // The blank image URL settles as an error on the next tick.
  b.timers.tick(0);
  assert.ok(b.root.classList.contains('no-image'), `${label}: no-image`);
  assert.ok(b.root.classList.contains('is-ready'), `${label}: revealed`);
  b.root.dispatch('click');
  assert.deepEqual(b.exits, [['Exit', DEFAULT_EXIT]], `${label}: exits to the default`);
}

test('an empty feed still binds, reveals and exits a default banner', () => {
  const b = loadBanner();
  b.context.devDynamicContent.Vela_Air_Offers.length = 0;
  assert.doesNotThrow(() => startAll(b));
  assertDefaultBanner(b, 'empty feed');
  assert.equal(b.context.Banner.offerProblems.length, 9);
});

test('an undefined dynamicContent still binds, reveals and exits a default banner', () => {
  const b = loadBanner();
  b.fire(EVENTS.INIT);
  delete b.context.dynamicContent;
  b.fire(EVENTS.PAGE_LOADED);
  assert.doesNotThrow(() => b.fire(EVENTS.VISIBLE));
  assertDefaultBanner(b, 'no dynamicContent');
});

// --- text fitting (feature 5) ---

const FIT_MAX = { headline: '16px', priceText: '22px', travelPeriod: '11px' };

function fakeConsole() {
  const warnings = [];
  return { warnings, console: { warn: (...args) => warnings.push(args), log() {}, error() {} } };
}

test('main.js fits the text between binding and the exit, through Banner.fitAll, into Banner.fitProblems', () => {
  const source = fs.readFileSync(MAIN_FILE, 'utf8');
  const bind = source.indexOf('Banner.bindOffer(');
  const fit = source.indexOf('Banner.fitAll(root)');
  const exit = source.indexOf('Banner.attachExit(');
  assert.ok(bind >= 0 && fit >= 0 && exit >= 0, 'bindOffer, fitAll(root) and attachExit are called');
  assert.ok(bind < fit && fit < exit, 'bindOffer, then fitAll, then attachExit');
  assert.match(source, /Banner\.fitProblems\s*=\s*Banner\.fitAll\(root\)/);
});

test('EN, DE and HU: headline, price and period are fitted after binding and before the reveal', () => {
  for (const search of ['', '?row=en', '?row=de', '?row=hu']) {
    const b = loadBanner({}, { search });
    startAll(b);
    for (const [key, max] of Object.entries(FIT_MAX)) {
      const e = b.byKey('data-text', key)[0];
      assert.equal(e.style.fontSize, max, `${search}: ${key} at its maximum`);
      assert.ok(e.fontWrites.length >= 1, `${search}: ${key} fitted`);
      for (const w of e.fontWrites) {
        assert.notEqual(w.text, '', `${search}: ${key} fitted after binding`);
        assert.equal(w.ready, false, `${search}: ${key} fitted before is-ready`);
      }
    }
    for (const e of b.root.descendants.filter((d) => !('data-fit-max' in d.attrs))) {
      assert.deepEqual(e.fontWrites, [], `${search}: .${e.attrs.class} not fitted`);
    }
    assert.ok(Array.isArray(b.context.Banner.fitProblems));
    assert.equal(b.context.Banner.fitProblems.length, 0, `${search}: nothing reported`);
    fireImage(b, 'load');
    assert.ok(b.root.classList.contains('is-ready'));
  }
});

test('fitting does not wait for the image: done before the preload settles', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=de' });
  assert.equal(b.byKey('data-text', 'headline')[0].style.fontSize, '16px');
  assert.equal(b.root.classList.contains('is-ready'), false);
  assert.equal(b.timelines.length, 0, 'fitted before the animation is built');
});

test('?row=broken: the hidden price is skipped, headline and period are fitted, nothing reported', () => {
  const c = fakeConsole();
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search: '?row=broken', console: c.console });
  const price = b.byKey('data-text', 'priceText')[0];
  assert.equal(price.hidden, true);
  assert.deepEqual(price.fontWrites, [], 'the hidden price is never measured or sized');
  assert.equal(b.byKey('data-text', 'headline')[0].style.fontSize, '16px');
  assert.equal(b.byKey('data-text', 'travelPeriod')[0].style.fontSize, '11px');
  assert.equal(b.context.Banner.fitProblems.length, 0);
  assert.equal(c.warnings.filter((w) => /does not fit/.test(String(w[0]))).length, 0);
});

test('a headline that cannot fit is set to its minimum, reported and warned, and the banner still works', () => {
  const c = fakeConsole();
  const b = loadBanner({}, { console: c.console });
  b.byKey('data-text', 'headline')[0].measure = (size) => ({ w: 100, h: size * 10 });
  startAll(b);
  assert.equal(b.byKey('data-text', 'headline')[0].style.fontSize, '12px');
  const problems = JSON.parse(JSON.stringify(b.context.Banner.fitProblems));
  assert.deepEqual(problems, [{ field: 'headline', reason: 'overflow', size: 12 }]);
  const warns = c.warnings.filter((w) => w[0] === 'Vela Air banner: text does not fit');
  assert.equal(warns.length, 1, 'one warning');
  assert.equal(warns[0][1], b.context.Banner.fitProblems, 'with the problems array');
  fireImage(b, 'load');
  assert.ok(b.root.classList.contains('is-ready'), 'still revealed');
  assert.equal(b.timelines.length, 1, 'still animates');
  b.root.dispatch('click');
  assert.equal(b.exits.length, 1, 'still exits');
});

test('overflowing text with no console still reveals without throwing', () => {
  const b = loadBanner();
  b.byKey('data-text', 'travelPeriod')[0].measure = (size) => ({ w: size * 100, h: 10 });
  assert.doesNotThrow(() => startAll(b));
  assert.equal(b.context.Banner.fitProblems.length, 1);
  fireImage(b, 'load');
  assert.ok(b.root.classList.contains('is-ready'));
});

test('clean rows give no fitting warning', () => {
  for (const search of ['', '?row=de', '?row=hu']) {
    const c = fakeConsole();
    loadBanner({ initialized: true, pageLoaded: true, visible: true }, { search, console: c.console });
    assert.deepEqual(c.warnings, [], `${search}: no warnings at all`);
  }
});

// --- every size (feature 6): the same scripts drive each size's own markup ---------------------

// The fit limits a size's markup declares, read from the real file: offer key -> 'NNpx' maximum.
function fitMaxOf(size) {
  const html = fs.readFileSync(indexFile(size), 'utf8');
  const max = {};
  for (const m of html.matchAll(/<[a-z0-9]+\b([^>]*)>/gi)) {
    const attrs = parseAttrs(m[1]);
    if ('data-fit-max' in attrs) max[attrs['data-text']] = attrs['data-fit-max'] + 'px';
  }
  return max;
}

test('every size: the fitted elements are headline, price and period', () => {
  for (const size of SIZES) {
    assert.deepEqual(Object.keys(fitMaxOf(size)).sort(), ['headline', 'priceText', 'travelPeriod'], size);
  }
});

const ROW_CASES = [
  { row: 'en', index: 0, image: 'load', badge: true },
  { row: 'de', index: 1, image: 'load', badge: false },
  { row: 'hu', index: 2, image: 'load', badge: false },
  { row: 'broken', index: 3, image: 'error', badge: false },
];

// Every feed row, in sheet order, with no query string.
function allRows() {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search: '' } });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return context.devDynamicContent.Vela_Air_Offers;
}

for (const size of SIZES) {
  for (const c of ROW_CASES) {
    test(`${size} ?row=${c.row}: bound, fitted, revealed, animated and exiting with the shared scripts`, () => {
      const row = allRows()[c.index];
      const warn = fakeConsole();
      const b = loadBanner({}, { size, search: '?row=' + c.row, console: warn.console });
      startAll(b);

      // Bound: market rows show every field; the broken row shows its defaults with the price hidden.
      if (c.row !== 'broken') {
        assertBoundRow(b, row);
        assert.deepEqual(JSON.parse(JSON.stringify(b.context.Banner.offerProblems)), [], 'a clean row');
      } else {
        assert.equal(b.byKey('data-text', 'priceText')[0].hidden, true, 'broken: the price is hidden');
        assert.ok(b.byKey('data-text', 'headline')[0].textContent.trim() !== '', 'broken: a default headline');
        assert.ok(b.byKey('data-text', 'cta')[0].textContent.trim() !== '', 'broken: a default CTA');
        assert.ok(b.context.Banner.offerProblems.length > 0, 'broken: the fixes are listed');
      }

      // Fitted before the reveal, at this size's maxima (the fake measurer always fits).
      for (const [key, max] of Object.entries(fitMaxOf(size))) {
        const e = b.byKey('data-text', key)[0];
        if (e.hidden) {
          assert.deepEqual(e.fontWrites, [], `${key}: hidden, so never sized`);
          continue;
        }
        assert.equal(e.style.fontSize, max, `${key} at its ${size} maximum`);
        for (const w of e.fontWrites) assert.equal(w.ready, false, `${key} fitted before is-ready`);
      }
      assert.deepEqual(JSON.parse(JSON.stringify(b.context.Banner.fitProblems)), [], 'nothing reported');
      assert.equal(warn.warnings.filter((w) => /does not fit/.test(String(w[0]))).length, 0, 'no fitting warning');

      // The badge only for the badged row.
      const badge = badgeOf(b);
      assert.equal(badge.hidden, !c.badge, 'badge shown only for the badged row');
      assert.equal(badge.textContent, c.badge ? row.Badge : '');

      // Preload settles, then reveal and one timeline over every FRAMES target.
      assert.equal(b.root.classList.contains('is-ready'), false, 'not revealed before the image settles');
      assert.equal(b.images[0].src, row.Destination_Image.Url, 'the row\'s scene is preloaded (broken: tried, then errors)');
      fireImage(b, c.image);
      assert.deepEqual(b.root.classes, c.image === 'load' ? ['is-ready'] : ['no-image', 'is-ready']);
      assert.equal(b.timelines.length, 1, 'one timeline');
      const froms = b.timelines[0].calls.filter((call) => call[0] === 'from');
      const targets = [];
      for (const fr of b.context.Banner.FRAMES) for (const t of fr.tweens) targets.push(t.target);
      assert.equal(froms.length, targets.length, 'every FRAMES target was found in this markup');
      for (let i = 0; i < froms.length; i++) {
        assert.ok(b.byClass(targets[i].slice(1)).includes(froms[i][1]), `${targets[i]} tweens this size's element`);
      }

      // A click exits once to the row's URL (the default for the broken row).
      b.root.dispatch('click');
      assert.deepEqual(b.exits, [['Exit', c.row === 'broken' ? DEFAULT_EXIT : row.Exit_URL.Url]]);
    });
  }
}

// --- lifecycle timing log (milestone 3, feature 11) ---------------------------------------------
// Banner.timings: [{ step, ms }] with ms from performance.now(). main.js adds 'image-<reason>' and
// 'revealed'; animate.js adds 'complete' (GSAP onComplete, set with eventCallback) and, on replay,
// cuts the list back to 'revealed' and adds 'replay'.

function fakeClock(start = 0) {
  const clock = { now: start };
  function Performance() {}
  Performance.prototype.now = function () {
    if (!(this instanceof Performance)) throw new TypeError('Illegal invocation');
    return clock.now;
  };
  return { performance: new Performance(), clock };
}

function timingsOf(b) {
  return JSON.parse(JSON.stringify(b.context.Banner.timings));
}

function completeTimeline(b, index = 0) {
  const tl = b.timelines[index];
  assert.ok(tl.callbacks && typeof tl.callbacks.onComplete === 'function', 'onComplete is set with eventCallback');
  tl.callbacks.onComplete();
}

test('timings: a normal start records every step in order with performance.now()', () => {
  const t = fakeClock(300);
  const b = loadBanner(undefined, { performance: t.performance });
  t.clock.now = 1420; b.fire(EVENTS.INIT);
  t.clock.now = 1450; b.fire(EVENTS.PAGE_LOADED);
  t.clock.now = 1460; b.fire(EVENTS.VISIBLE);
  t.clock.now = 1610; fireImage(b, 'load');
  assert.deepEqual(timingsOf(b), [
    { step: 'start', ms: 300 },
    { step: 'init', ms: 1420 },
    { step: 'pageLoaded', ms: 1450 },
    { step: 'visible', ms: 1460 },
    { step: 'image-load', ms: 1610 },
    { step: 'revealed', ms: 1610 },
  ]);
  t.clock.now = 7210;
  completeTimeline(b);
  assert.deepEqual(timingsOf(b).at(-1), { step: 'complete', ms: 7210 });
  assert.equal(b.root.classAdds, 1, 'still revealed once');
});

test('timings: revealed is recorded after is-ready and before the timeline is built', () => {
  const b = loadBanner();
  startAll(b);
  let seen = null;
  const timeline = b.context.gsap.timeline;
  b.context.gsap.timeline = function () {
    seen = timingsOf(b).map((x) => x.step);
    return timeline.apply(this, arguments);
  };
  fireImage(b, 'load');
  assert.deepEqual(seen.slice(-2), ['image-load', 'revealed']);
  assert.equal(b.root.classList.contains('is-ready'), true);
});

test('timings: an image error or timeout records image-error or image-timeout, then revealed', () => {
  const e = loadBanner();
  startAll(e);
  fireImage(e, 'error');
  assert.deepEqual(timingsOf(e).slice(-2).map((x) => x.step), ['image-error', 'revealed']);
  const t = loadBanner();
  startAll(t);
  t.timers.tick(3000);
  assert.deepEqual(timingsOf(t).slice(-2).map((x) => x.step), ['image-timeout', 'revealed']);
  fireImage(t, 'load');
  assert.equal(timingsOf(t).filter((x) => x.step.startsWith('image-')).length, 1, 'one image step');
});

test('timings: replay cuts back to revealed, records replay, and complete again at the end', () => {
  const t = fakeClock(0);
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true }, { performance: t.performance });
  t.clock.now = 200; fireImage(b, 'load');
  t.clock.now = 5800; completeTimeline(b);
  t.clock.now = 9000;
  assert.equal(b.context.Banner.replay(), true);
  const tl = b.timelines[0];
  assert.equal(tl.calls.at(-1)[0], 'restart', 'the timeline still restarts');
  assert.deepEqual(timingsOf(b).slice(-2), [{ step: 'revealed', ms: 200 }, { step: 'replay', ms: 9000 }]);
  t.clock.now = 9500;
  assert.equal(b.context.Banner.replay(), true, 'replay before the end');
  t.clock.now = 15100; completeTimeline(b);
  assert.deepEqual(timingsOf(b).map((x) => x.step), ['start', 'init', 'pageLoaded', 'visible', 'image-load', 'revealed', 'replay', 'complete']);
  assert.deepEqual(timingsOf(b).slice(-2), [{ step: 'replay', ms: 9500 }, { step: 'complete', ms: 15100 }]);
});

test('timings: without GSAP there is no complete step and replay records nothing', () => {
  const b = loadBanner(undefined, { gsap: false });
  startAll(b);
  fireImage(b, 'load');
  const before = timingsOf(b);
  assert.equal(before.at(-1).step, 'revealed');
  assert.equal(b.context.Banner.replay(), false);
  assert.deepEqual(timingsOf(b), before);
});

test('timings: without performance every ms is null and the banner works as before', () => {
  const b = loadBanner();
  startAll(b);
  fireImage(b, 'load');
  assert.equal(b.root.classList.contains('is-ready'), true);
  const all = timingsOf(b);
  assert.deepEqual(all.map((x) => x.step), ['start', 'init', 'pageLoaded', 'visible', 'image-load', 'revealed']);
  for (const x of all) assert.equal(x.ms, null);
});

test('timings: nothing is logged to the console for a clean row', () => {
  const calls = [];
  const consoleStub = {};
  for (const name of ['log', 'info', 'warn', 'error', 'debug', 'time', 'timeEnd']) consoleStub[name] = (...a) => calls.push([name, ...a]);
  const b = loadBanner(undefined, { console: consoleStub, performance: fakeClock(1).performance });
  startAll(b);
  fireImage(b, 'load');
  completeTimeline(b);
  b.context.Banner.replay();
  assert.deepEqual(calls, []);
});
