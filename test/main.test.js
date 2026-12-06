'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const INDEX_FILE = path.join(ROOT, 'src', 'sizes', '300x250', 'index.html');
const MAIN_FILE = path.join(SHARED, 'main.js');
const SCRIPTS = ['feed.js', 'offer.js', 'startup.js', 'bind.js', 'exit.js', 'main.js'];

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
  node.classList = {
    add(name) {
      node.log.push('classList.add:' + name);
      node.classAdds += 1;
      if (!node.classes.includes(name)) node.classes.push(name);
    },
    contains(name) {
      return node.classes.includes(name);
    },
  };
  return node;
}

function parseAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

// Builds a fake DOM from the real 300x250 markup: the #banner root, and as its
// (flattened) descendants every later tag with a data-text/src/bg binding.
function fakeDocumentFromIndex() {
  const html = fs.readFileSync(INDEX_FILE, 'utf8');
  let root = null;
  const bound = [];
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)) {
    const attrs = parseAttrs(m[2]);
    if (attrs.id === 'banner') {
      assert.equal(root, null, 'only one #banner');
      root = el(m[1], attrs);
    } else if (root && ('data-text' in attrs || 'data-src' in attrs || 'data-bg' in attrs)) {
      bound.push(el(m[1], attrs));
    }
  }
  assert.ok(root, 'index.html has an element with id="banner"');
  root.children = bound;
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
  return { document, root, bound, lookups, byKey };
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

function feedRow() {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} } });
  const file = path.join(SHARED, 'feed.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  return context.devDynamicContent.Vela_Air_Offers[0];
}

// Loads every shared banner script, in page order, into one context.
function loadBanner(initial) {
  const dom = fakeDocumentFromIndex();
  const context = vm.createContext({
    document: dom.document,
    studio: { events: { StudioEvent: { ...EVENTS } } },
  });
  const fake = fakeEnabler(context, initial);
  context.Enabler = fake.Enabler;
  for (const name of SCRIPTS) {
    const file = path.join(SHARED, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return { ...dom, ...fake, context };
}

function assertBoundEn(b) {
  const row = feedRow();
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

test('after init, page load and visible, the EN row is bound and the banner revealed', () => {
  const b = loadBanner();
  b.fire(EVENTS.INIT);
  b.fire(EVENTS.PAGE_LOADED);
  b.fire(EVENTS.VISIBLE);
  assertBoundEn(b);
  assert.equal(b.root.classList.contains('is-ready'), true);
  assert.equal(b.root.classAdds, 1, 'revealed once');
  b.fire(EVENTS.VISIBLE);
  assert.equal(b.root.classAdds, 1, 'a second VISIBLE does not re-run');
});

test('when everything is already ready, the banner is bound and revealed at load', () => {
  const b = loadBanner({ initialized: true, pageLoaded: true, visible: true });
  assertBoundEn(b);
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
    .filter((k) => !['document', 'studio', 'Enabler'].includes(k))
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
  assert.deepEqual(b.root.log, ['addEventListener:click', 'classList.add:is-ready']);
});
