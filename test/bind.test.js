'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const BIND_FILE = path.join(ROOT, 'src', 'shared', 'bind.js');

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
};

// A minimal fake element: attributes, textContent, style, and a querySelectorAll
// that understands comma-separated "[attr]" selectors and returns an array-like
// with no forEach (like an old NodeList).
function el(attrs = {}, children = []) {
  const node = {
    attrs: { ...attrs },
    textContent: '',
    style: {},
    writes: [],
    children,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name);
    },
    setAttribute(name, value) {
      this.writes.push('setAttribute:' + name);
      this.attrs[name] = String(value);
    },
    removeAttribute(name) {
      this.writes.push('removeAttribute:' + name);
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
      const found = [];
      (function walk(list) {
        for (const child of list) {
          if (names.some((n) => child.hasAttribute(n))) found.push(child);
          walk(child.children);
        }
      })(this.children);
      const arrayLike = { length: found.length };
      found.forEach((item, i) => {
        arrayLike[i] = item;
      });
      return arrayLike;
    },
  };
  // Record textContent writes.
  let text = '';
  Object.defineProperty(node, 'textContent', {
    get() {
      return text;
    },
    set(value) {
      node.writes.push('textContent');
      text = value;
    },
  });
  // Like the DOM: the hidden property reflects the boolean hidden attribute.
  Object.defineProperty(node, 'hidden', {
    get() {
      return node.hasAttribute('hidden');
    },
    set(value) {
      node.writes.push('hidden');
      if (value) node.attrs.hidden = '';
      else delete node.attrs.hidden;
    },
  });
  let html = '';
  Object.defineProperty(node, 'innerHTML', {
    get() {
      return html;
    },
    set(value) {
      throw new Error('innerHTML must not be used, got ' + value);
    },
  });
  return node;
}

// The 300x250 structure in fake form.
function bannerTree() {
  const parts = {
    scene: el({ 'data-src': 'imageUrl', alt: '' }),
    origin: el({ 'data-text': 'originCity' }),
    arrow: el({ class: 'arrow' }),
    destination: el({ 'data-text': 'destinationCity' }),
    headline: el({ 'data-text': 'headline' }),
    price: el({ 'data-text': 'priceText' }),
    period: el({ 'data-text': 'travelPeriod' }),
    cta: el({ 'data-text': 'cta' }),
    logo: el({ class: 'logo' }),
  };
  parts.arrow.textContent = '→';
  parts.logo.textContent = 'Vela Air';
  parts.arrow.writes.length = 0;
  parts.logo.writes.length = 0;
  const route = el({ class: 'route' }, [parts.origin, parts.arrow, parts.destination]);
  const root = el({ id: 'banner', 'data-bg': 'backgroundColor' }, [
    parts.scene,
    route,
    parts.headline,
    parts.price,
    parts.period,
    parts.cta,
    parts.logo,
  ]);
  return { root, route, ...parts };
}

function loadBind(globals = {}) {
  const source = fs.readFileSync(BIND_FILE, 'utf8');
  const context = vm.createContext({ ...globals });
  vm.runInContext(source, context, { filename: BIND_FILE });
  return context;
}

function bindOffer(root, offer) {
  return loadBind().Banner.bindOffer(root, offer);
}

function assertTypeError(fn, word) {
  assert.throws(fn, (err) => {
    assert.equal(err && err.name, 'TypeError', `throws a TypeError, got ${err && err.name}`);
    assert.match(String(err.message), new RegExp(word), `message names ${word}`);
    return true;
  });
}

test('bind.js is a classic script with no module syntax', () => {
  const source = fs.readFileSync(BIND_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
});

test('bind.js never parses HTML', () => {
  const source = fs.readFileSync(BIND_FILE, 'utf8');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test('bind.js loads with no browser globals and defines only Banner', () => {
  const context = loadBind();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(typeof context.Banner.bindOffer, 'function');
});

test('bind.js keeps properties already on an existing Banner', () => {
  const existing = { other: 42 };
  const context = loadBind({ Banner: existing });
  assert.equal(context.Banner, existing);
  assert.equal(context.Banner.other, 42);
  assert.equal(typeof context.Banner.bindOffer, 'function');
});

test('the EN offer is bound into text, image src and root background', () => {
  const t = bannerTree();
  const result = bindOffer(t.root, EN_OFFER);
  assert.equal(result, undefined);
  assert.equal(t.origin.textContent, 'London');
  assert.equal(t.destination.textContent, 'Rome');
  assert.equal(t.headline.textContent, 'Rome is closer than you think');
  assert.equal(t.price.textContent, 'from £39');
  assert.equal(t.period.textContent, 'Travel Jan to Mar 2027');
  assert.equal(t.cta.textContent, 'Book now');
  assert.equal(t.scene.getAttribute('src'), 'images/rome.svg');
  assert.equal(t.root.style.backgroundColor, '#0B3D5C');
});

test('elements without bindings are left alone', () => {
  const t = bannerTree();
  bindOffer(t.root, EN_OFFER);
  assert.equal(t.arrow.textContent, '→');
  assert.equal(t.logo.textContent, 'Vela Air');
  assert.deepEqual(t.arrow.writes, []);
  assert.deepEqual(t.logo.writes, []);
  assert.deepEqual(t.route.writes, []);
  assert.equal(t.headline.style.backgroundColor, undefined, 'no background on text elements');
});

test('text is set literally, never parsed as HTML', () => {
  const t = bannerTree();
  bindOffer(t.root, { ...EN_OFFER, headline: '<b>Rome</b> & more' });
  assert.equal(t.headline.textContent, '<b>Rome</b> & more');
});

test('missing or non-string values clear text and leave src and background untouched', () => {
  const t = bannerTree();
  t.headline.textContent = 'stale';
  t.cta.textContent = 'stale';
  t.scene.attrs.src = 'previous.svg';
  t.root.style.backgroundColor = 'red';
  t.scene.writes.length = 0;
  bindOffer(t.root, { originCity: 'London', cta: 42, imageUrl: '', backgroundColor: null });
  assert.equal(t.origin.textContent, 'London');
  assert.equal(t.headline.textContent, '', 'missing key clears the text');
  assert.equal(t.cta.textContent, '', 'non-string value clears the text');
  assert.equal(t.destination.textContent, '');
  assert.equal(t.scene.getAttribute('src'), 'previous.svg', 'empty imageUrl leaves src alone');
  assert.deepEqual(t.scene.writes, [], 'no src write for an empty url');
  assert.equal(t.root.style.backgroundColor, 'red', 'empty colour leaves background alone');
});

test('an image with no src in the markup gets none when imageUrl is empty', () => {
  const t = bannerTree();
  bindOffer(t.root, { ...EN_OFFER, imageUrl: '' });
  assert.equal(t.scene.getAttribute('src'), null);
});

test('an absent badge key binds an empty string', () => {
  const badge = el({ 'data-text': 'badge' });
  badge.textContent = 'placeholder';
  const root = el({}, [badge]);
  bindOffer(root, EN_OFFER);
  assert.equal(badge.textContent, '');
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(badge.textContent, 'Last seats');
});

test('one element can carry several bindings, and a key can bind several elements', () => {
  const both = el({ 'data-text': 'cta', 'data-bg': 'backgroundColor', 'data-src': 'imageUrl' });
  const first = el({ 'data-text': 'destinationCity' });
  const second = el({ 'data-text': 'destinationCity' });
  const nested = el({}, [second]);
  const root = el({ 'data-text': 'headline' }, [both, first, nested]);
  bindOffer(root, EN_OFFER);
  assert.equal(both.textContent, 'Book now');
  assert.equal(both.style.backgroundColor, '#0B3D5C');
  assert.equal(both.getAttribute('src'), 'images/rome.svg');
  assert.equal(first.textContent, 'Rome');
  assert.equal(second.textContent, 'Rome', 'nested elements are found');
  assert.equal(root.textContent, 'Rome is closer than you think', 'root bindings apply too');
});

test('bindOffer uses only its arguments, not a global document', () => {
  const t = bannerTree();
  const trap = new Proxy(
    {},
    {
      get() {
        throw new Error('global document must not be used');
      },
    },
  );
  const context = loadBind({ document: trap, window: trap, dynamicContent: trap, Enabler: trap });
  context.Banner.bindOffer(t.root, EN_OFFER);
  assert.equal(t.headline.textContent, 'Rome is closer than you think');
});

test('bindOffer throws a TypeError for a bad root, before any write', () => {
  for (const value of [undefined, null, 'banner', {}, { querySelectorAll() {} }]) {
    assertTypeError(() => bindOffer(value, EN_OFFER), 'root');
  }
});

test('bindOffer throws a TypeError for a bad offer, before any write', () => {
  for (const value of [undefined, null, 'offer', 7]) {
    const t = bannerTree();
    assertTypeError(() => bindOffer(t.root, value), 'offer');
    assert.equal(t.root.style.backgroundColor, undefined);
    assert.deepEqual(t.headline.writes, []);
  }
});

// --- data-optional: an optional text element is hidden while its text is empty ---

function optionalBadge(extra = {}) {
  // As in the 300x250 markup: <span class="badge" data-text="badge" data-optional hidden>.
  return el({ class: 'badge', 'data-text': 'badge', 'data-optional': '', hidden: '', ...extra });
}

test('data-optional: a filled value shows the element (hidden attribute removed)', () => {
  const badge = optionalBadge();
  const root = el({}, [badge]);
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(badge.textContent, 'Last seats');
  assert.equal(badge.getAttribute('hidden'), null, 'no hidden attribute');
  assert.equal(badge.hidden, false);
});

test('data-optional: an absent, empty or non-string value hides the element and clears its text', () => {
  for (const offer of [EN_OFFER, { ...EN_OFFER, badge: '' }, { ...EN_OFFER, badge: 7 }, { ...EN_OFFER, badge: null }]) {
    const badge = optionalBadge();
    const root = el({}, [badge]);
    bindOffer(root, offer);
    assert.equal(badge.textContent, '');
    assert.equal(badge.hidden, true, `hidden for badge=${JSON.stringify(offer.badge)}`);
    assert.equal(badge.getAttribute('hidden'), '', 'hidden attribute present');
  }
});

test('data-optional: an element that starts visible is hidden when its value is empty', () => {
  const badge = el({ 'data-text': 'badge', 'data-optional': '' });
  const root = el({}, [badge]);
  bindOffer(root, EN_OFFER);
  assert.equal(badge.hidden, true);
});

test('data-optional: binding again toggles the element both ways', () => {
  const badge = optionalBadge();
  const root = el({}, [badge]);
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(badge.hidden, false);
  bindOffer(root, EN_OFFER);
  assert.equal(badge.hidden, true);
  assert.equal(badge.textContent, '');
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, 'Last seats');
});

test('without data-optional, hidden is never touched, even for an empty value', () => {
  const plainHidden = el({ 'data-text': 'badge', hidden: '' });
  const plainShown = el({ 'data-text': 'headline' });
  const root = el({}, [plainHidden, plainShown]);
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats', headline: '' });
  assert.equal(plainHidden.getAttribute('hidden'), '', 'stays hidden although filled');
  assert.equal(plainShown.getAttribute('hidden'), null, 'stays shown although empty');
  for (const node of [plainHidden, plainShown]) {
    assert.ok(!node.writes.some((w) => /hidden/.test(w)), 'no hidden write');
  }
});

test('data-optional without data-text is left alone', () => {
  const img = el({ 'data-src': 'imageUrl', 'data-optional': '', hidden: '' });
  const root = el({}, [img]);
  bindOffer(root, EN_OFFER);
  assert.equal(img.getAttribute('src'), 'images/rome.svg');
  assert.equal(img.getAttribute('hidden'), '', 'still hidden');
  assert.ok(!img.writes.some((w) => /hidden/.test(w)), 'no hidden write');
});

test('bind.js names no offer key and no class: the optional step is driven by data-optional only', () => {
  const source = fs.readFileSync(BIND_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.match(source, /data-optional/);
  assert.doesNotMatch(source, /badge/i, 'no badge-specific code');
  assert.doesNotMatch(source, /classList|className/, 'no class toggling');
});

// --- data-requires (feature 4): hide an element unless every listed key is filled ---

function routeTree() {
  // As in the 300x250 markup: <p class="route" data-requires="originCity destinationCity">.
  const origin = el({ 'data-text': 'originCity' });
  const arrow = el({ class: 'arrow' });
  const destination = el({ 'data-text': 'destinationCity' });
  const route = el({ class: 'route', 'data-requires': 'originCity destinationCity' }, [origin, arrow, destination]);
  const root = el({}, [route]);
  return { root, route, origin, destination };
}

test('data-requires: every listed key filled shows the element', () => {
  const { root, route, origin, destination } = routeTree();
  route.attrs.hidden = '';
  bindOffer(root, EN_OFFER);
  assert.equal(route.hidden, false);
  assert.equal(route.getAttribute('hidden'), null);
  assert.equal(origin.textContent, 'London');
  assert.equal(destination.textContent, 'Rome');
});

test('data-requires: any listed key missing, empty or non-string hides the element', () => {
  for (const offer of [
    { ...EN_OFFER, originCity: '' },
    { ...EN_OFFER, destinationCity: '' },
    { ...EN_OFFER, originCity: '', destinationCity: '' },
    { ...EN_OFFER, destinationCity: null },
    { ...EN_OFFER, originCity: 7 },
    (() => {
      const o = { ...EN_OFFER };
      delete o.destinationCity;
      return o;
    })(),
  ]) {
    const { root, route } = routeTree();
    bindOffer(root, offer);
    assert.equal(route.hidden, true, JSON.stringify([offer.originCity, offer.destinationCity]));
    assert.equal(route.getAttribute('hidden'), '');
  }
});

test('data-requires: no trimming in bind, so a single space counts as filled', () => {
  const { root, route } = routeTree();
  bindOffer(root, { ...EN_OFFER, originCity: ' ' });
  assert.equal(route.hidden, false);
});

test('data-requires: binding again toggles the element both ways', () => {
  const { root, route } = routeTree();
  bindOffer(root, { ...EN_OFFER, originCity: '' });
  assert.equal(route.hidden, true);
  bindOffer(root, EN_OFFER);
  assert.equal(route.hidden, false);
  bindOffer(root, { ...EN_OFFER, destinationCity: '' });
  assert.equal(route.hidden, true);
});

test('data-requires: extra spaces between keys are ignored; one key works too', () => {
  const a = el({ 'data-requires': '  originCity   destinationCity ' });
  const b = el({ 'data-requires': 'priceText' });
  const root = el({}, [a, b]);
  bindOffer(root, { ...EN_OFFER, priceText: '' });
  assert.equal(a.hidden, false);
  assert.equal(b.hidden, true);
});

test('data-requires: works on the root element itself', () => {
  const root = el({ 'data-requires': 'headline' });
  bindOffer(root, { ...EN_OFFER, headline: '' });
  assert.equal(root.hidden, true);
  bindOffer(root, EN_OFFER);
  assert.equal(root.hidden, false);
});

test('data-requires with data-optional: hidden when either says so, one hidden write per bind', () => {
  const node = el({ 'data-text': 'badge', 'data-optional': '', 'data-requires': 'priceText' });
  const root = el({}, [node]);
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(node.hidden, false, 'both filled');
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats', priceText: '' });
  assert.equal(node.hidden, true, 'required key empty');
  bindOffer(root, EN_OFFER);
  assert.equal(node.hidden, true, 'optional text empty');
  node.writes.length = 0;
  bindOffer(root, { ...EN_OFFER, badge: 'Last seats' });
  assert.equal(node.writes.filter((w) => w === 'hidden').length, 1, 'one hidden write');
  assert.equal(node.hidden, false);
});

test('bind.js still names no offer key and no class with data-requires', () => {
  const source = fs.readFileSync(BIND_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.match(source, /data-requires/);
  assert.doesNotMatch(source, /originCity|destinationCity|route/, 'no route-specific code');
  assert.doesNotMatch(source, /classList|className/);
  assert.doesNotMatch(source, /=>|\b(?:let|const)\s/, 'ES5');
});
