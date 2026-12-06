'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const SIZE_DIR = path.join(ROOT, 'src', 'sizes', '300x250');
const INDEX_FILE = path.join(SIZE_DIR, 'index.html');
const SHARED_CSS = path.join(SHARED, 'banner.css');
const SIZE_CSS = path.join(SIZE_DIR, 'size.css');
const ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js';
// Google-hosted GSAP, confirmed 200 with `gsap.version === '3.14.2'` on 2026-12-06.
const GSAP_URL = 'https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js';
const EXTERNAL = [ENABLER_URL, GSAP_URL];

const SCRIPTS = [ENABLER_URL, GSAP_URL, 'row.js', 'feed.js', 'offer.js', 'validate.js', 'startup.js', 'bind.js', 'exit.js', 'preload.js', 'animate.js', 'main.js'];
const STYLESHEETS = ['banner.css', 'size.css'];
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
  'badge',
];
const TEXT_KEYS = ['originCity', 'destinationCity', 'headline', 'priceText', 'travelPeriod', 'cta'];

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

// Like the browser: a boolean attribute with no value (hidden, data-optional) is "".
function parseAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)")?/g)) {
    attrs[m[1].toLowerCase()] = m[2] === undefined ? '' : m[2];
  }
  return attrs;
}

function tags(html, name) {
  const re = name
    ? new RegExp('<(' + name + ')\\b([^>]*)>', 'gi')
    : /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  return [...html.matchAll(re)].map((m) => ({ tag: m[1].toLowerCase(), attrs: parseAttrs(m[2]), raw: m[0] }));
}

// Source files resolve as the dev server and build do: size folder first, then shared.
function resolveLocal(ref) {
  for (const dir of [SIZE_DIR, SHARED]) {
    const file = path.join(dir, ref);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

// Runs row.js then feed.js as the page does, with no query string: every row, in sheet order.
function feedRows() {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search: '' } });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(SHARED, name);
    vm.runInContext(read(file), context, { filename: file });
  }
  return context.devDynamicContent.Vela_Air_Offers;
}

test('index.html is an HTML5 document with a utf-8 charset', () => {
  const html = read(INDEX_FILE);
  assert.match(html, /^\s*<!doctype html>/i);
  assert.match(html, /<meta\s+charset="utf-8"\s*\/?>/i);
  assert.match(html, /<title>[^<]+<\/title>/i);
});

test('scripts load in order: Google-hosted Enabler and GSAP, then the shared banner scripts', () => {
  const html = read(INDEX_FILE);
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.deepEqual(
    scripts.map((m) => parseAttrs(m[1]).src),
    SCRIPTS,
  );
  for (const m of scripts) {
    assert.equal(m[2].trim(), '', 'no inline script');
  }
});

test('stylesheets: shared banner.css, then this size\'s size.css', () => {
  const html = read(INDEX_FILE);
  const links = tags(html, 'link').filter((t) => (t.attrs.rel || '').toLowerCase() === 'stylesheet');
  assert.deepEqual(
    links.map((t) => t.attrs.href),
    STYLESHEETS,
  );
  assert.doesNotMatch(html, /<style\b/i, 'no inline <style> block');
});

test('the only external URLs are the Google-hosted Enabler and GSAP, and no path leaves the banner folder', () => {
  const html = read(INDEX_FILE);
  const external = [...html.matchAll(/(?:https?:)?\/\/[^\s"'<>)]+/gi)].map((m) => m[0]);
  assert.deepEqual([...new Set(external)], EXTERNAL);
  assert.doesNotMatch(html, /\.\.\//, 'no ../ paths');
});

test('every local src and href resolves in the size folder or src/shared/', () => {
  const html = read(INDEX_FILE);
  const refs = tags(html)
    .flatMap((t) => [t.attrs.src, t.attrs.href])
    .filter((ref) => ref !== undefined && !EXTERNAL.includes(ref));
  assert.ok(refs.length >= SCRIPTS.length - EXTERNAL.length + STYLESHEETS.length);
  for (const ref of refs) {
    assert.ok(resolveLocal(ref), `${ref} resolves to a file`);
  }
});

test('one #banner root carrying the background binding', () => {
  const html = read(INDEX_FILE);
  const roots = tags(html).filter((t) => t.attrs.id === 'banner');
  assert.equal(roots.length, 1);
  assert.equal(roots[0].attrs['data-bg'], 'backgroundColor');
  assert.match(roots[0].attrs.class || '', /(^|\s)banner(\s|$)/, '#banner has class "banner"');
});

test('every text field and the destination image are bound by data attributes', () => {
  const html = read(INDEX_FILE);
  const all = tags(html);
  const textKeys = all.map((t) => t.attrs['data-text']).filter(Boolean);
  for (const key of TEXT_KEYS) {
    assert.ok(textKeys.includes(key), `an element has data-text="${key}"`);
  }
  const images = all.filter((t) => t.attrs['data-src'] === 'imageUrl');
  assert.ok(images.length >= 1, 'an element has data-src="imageUrl"');
  for (const img of images) {
    assert.equal(img.tag, 'img');
    assert.equal(img.attrs.alt, '', 'decorative image: alt=""');
    assert.equal(img.attrs.src, undefined, 'no src in the markup');
  }
});

test('binding attributes only name real offer keys', () => {
  const html = read(INDEX_FILE);
  for (const t of tags(html)) {
    for (const attr of ['data-text', 'data-src', 'data-bg']) {
      if (attr in t.attrs) {
        assert.ok(OFFER_KEYS.includes(t.attrs[attr]), `${attr}="${t.attrs[attr]}" is an offer key`);
      }
    }
    if ('data-requires' in t.attrs) {
      const keys = t.attrs['data-requires'].trim().split(/\s+/);
      assert.ok(keys.length >= 1 && keys[0] !== '', 'data-requires names at least one key');
      for (const key of keys) assert.ok(OFFER_KEYS.includes(key), `data-requires names "${key}", an offer key`);
    }
  }
});

test('bound elements are empty in the markup', () => {
  const html = read(INDEX_FILE);
  for (const m of html.matchAll(/<([a-zA-Z0-9]+)\b[^>]*\bdata-text="[^"]*"[^>]*>([\s\S]*?)<\/\1>/g)) {
    assert.equal(m[2].trim(), '', `<${m[1]}> with data-text is empty`);
  }
});

test('nothing the feed provides is hard-coded in the markup', () => {
  const html = read(INDEX_FILE).toLowerCase();
  const values = ['£', '€', 'Ft-tól', 'rome', 'barcelona', 'lisbon', 'lisszabon'];
  for (const row of feedRows()) {
    values.push(
      row.Origin_City,
      row.Destination_City,
      row.Headline,
      row.Price_Text,
      row.Travel_Period,
      row.CTA,
      row.Background_Color,
      row.Destination_Image.Url,
      row.Exit_URL.Url,
    );
    if (row.Badge !== '') values.push(row.Badge);
  }
  // The broken row (feature 4) has empty cells; every string contains "", so skip them.
  for (const value of values.filter((v) => v.trim() !== '')) {
    assert.ok(!html.includes(value.toLowerCase()), `index.html does not contain "${value}"`);
  }
  assert.doesNotMatch(html, /\sstyle\s*=/, 'no inline style attributes');
});

test('size.css sets the 300x250 dimensions on .banner', () => {
  const css = read(SIZE_CSS);
  assert.match(css, /\.banner\b[^{]*\{[^}]*\bwidth\s*:\s*300px/);
  assert.match(css, /\.banner\b[^{]*\{[^}]*\bheight\s*:\s*250px/);
});

test('banner.css is size-neutral and hides the banner until it is ready', () => {
  const css = read(SHARED_CSS);
  assert.doesNotMatch(css, /\b(300|250)px\b/, 'no 300x250 dimensions in the shared stylesheet');
  assert.match(css, /visibility\s*:\s*hidden/);
  assert.match(css, /\.is-ready[^{]*\{[^}]*visibility\s*:\s*visible/);
  assert.match(css, /font-family\s*:[^;]*sans-serif/, 'system font stack');
});

test('banner.css shows the whole banner as clickable', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\s*\{[^}]*cursor\s*:\s*pointer/);
});

test('banner.css hides the scene in the no-image fallback', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\.no-image\s+\.scene\s*\{[^}]*display\s*:\s*none/);
});

test('stylesheets load no fonts, imports or external resources', () => {
  for (const file of [SHARED_CSS, SIZE_CSS]) {
    const css = read(file);
    assert.doesNotMatch(css, /@font-face/i, `${path.basename(file)}: no web fonts`);
    assert.doesNotMatch(css, /@import/i, `${path.basename(file)}: no @import`);
    assert.doesNotMatch(css, /url\(/i, `${path.basename(file)}: no url()`);
  }
});

test('stylesheets never hide an element by opacity: GSAP from tweens start from the CSS end frame', () => {
  for (const file of [SHARED_CSS, SIZE_CSS]) {
    const css = read(file);
    assert.doesNotMatch(css, /opacity\s*:\s*0(?![.\d])/, `${path.basename(file)}: no opacity: 0`);
    assert.doesNotMatch(css, /\.(route|logo|headline|price|period|cta)\b[^{]*\{[^}]*display\s*:\s*none/, `${path.basename(file)}: text elements are not display: none`);
  }
  const css = read(SHARED_CSS);
  const hidden = [...css.matchAll(/([^{}]+)\{[^}]*visibility\s*:\s*hidden/g)].map((m) => m[1].trim());
  assert.deepEqual(hidden, ['.banner'], 'only the banner itself waits for is-ready');
});

// --- the optional badge ---

test('one badge element: an empty span.badge bound to badge, optional and hidden in the markup', () => {
  const html = read(INDEX_FILE);
  const badges = tags(html).filter((t) => t.attrs['data-text'] === 'badge');
  assert.equal(badges.length, 1, 'one element has data-text="badge"');
  const b = badges[0];
  assert.equal(b.tag, 'span');
  assert.match(b.attrs.class || '', /(^|\s)badge(\s|$)/, 'class "badge"');
  assert.equal(b.attrs['data-optional'], '', 'data-optional, a boolean attribute');
  assert.equal(b.attrs.hidden, '', 'hidden until the binding fills it');
  assert.match(html, /<span\b[^>]*data-text="badge"[^>]*><\/span>/, 'empty in the markup');
});

test('the badge sits inside #banner, after the scene, so it draws over it', () => {
  const html = read(INDEX_FILE);
  const order = tags(html).map((t) => (t.attrs.class || '').split(/\s+/)[0]);
  const at = (c) => order.indexOf(c);
  assert.ok(at('banner') >= 0 && at('badge') > at('banner'), 'inside the banner');
  assert.ok(at('badge') > at('scene'), 'after the scene');
});

test('data-optional appears on the badge, price and period only', () => {
  const html = read(INDEX_FILE);
  const optional = tags(html).filter((t) => 'data-optional' in t.attrs);
  assert.deepEqual(optional.map((t) => t.attrs['data-text']).sort(), ['badge', 'priceText', 'travelPeriod']);
});

// --- feed validation (feature 4): hide rather than invent ---

test('price and period are optional but not hidden in the markup', () => {
  const html = read(INDEX_FILE);
  for (const [cls, key] of [['price', 'priceText'], ['period', 'travelPeriod']]) {
    const found = tags(html).filter((t) => t.attrs['data-text'] === key);
    assert.equal(found.length, 1, `one element bound to ${key}`);
    assert.equal(found[0].tag, 'p');
    assert.match(found[0].attrs.class || '', new RegExp('(^|\\s)' + cls + '(\\s|$)'));
    assert.equal(found[0].attrs['data-optional'], '', `${key}: data-optional, a boolean attribute`);
    assert.equal('hidden' in found[0].attrs, false, `${key}: not hidden in the markup`);
  }
});

test('the route pill requires both cities, and is the only element with data-requires', () => {
  const html = read(INDEX_FILE);
  const requiring = tags(html).filter((t) => 'data-requires' in t.attrs);
  assert.equal(requiring.length, 1);
  assert.equal(requiring[0].tag, 'p');
  assert.match(requiring[0].attrs.class || '', /(^|\s)route(\s|$)/);
  assert.deepEqual(requiring[0].attrs['data-requires'].trim().split(/\s+/), ['originCity', 'destinationCity']);
  assert.equal('hidden' in requiring[0].attrs, false, 'not hidden in the markup');
  assert.match(
    html,
    /<p class="route" data-requires="originCity destinationCity"><span data-text="originCity"><\/span> <span class="arrow" aria-hidden="true">→<\/span> <span data-text="destinationCity"><\/span><\/p>/,
    'the route markup is otherwise unchanged',
  );
});

test('banner.css hides any [hidden] element in the banner, and styles the badge size-neutrally', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\s+\[hidden\]\s*\{[^}]*display\s*:\s*none/, '.banner [hidden] { display: none }');
  assert.match(css, /\.badge\s*\{[^}]*background\s*:/, '.badge has a background');
  assert.match(css, /\.badge\s*\{[^}]*white-space\s*:\s*nowrap/, '.badge stays on one line');
  for (const file of [SHARED_CSS, SIZE_CSS]) {
    assert.doesNotMatch(read(file), /\.badge\b[^{]*\{[^}]*display\s*:\s*none/, `${path.basename(file)}: .badge is never display: none by its own rule`);
  }
});

test('size.css places the badge absolutely in the scene\'s bottom-right corner, clear of logo and headline', () => {
  const css = read(SIZE_CSS);
  const rule = css.match(/\.badge\s*\{([^}]*)\}/);
  assert.ok(rule, 'size.css has a .badge rule');
  const decl = (name) => {
    const m = rule[1].match(new RegExp('(?:^|;|\\s)' + name + '\\s*:\\s*([^;]+)'));
    return m ? m[1].trim() : null;
  };
  assert.equal(decl('position'), 'absolute');
  assert.equal(decl('top'), '114px');
  assert.equal(decl('right'), '10px');
  assert.equal(decl('font-size'), '10px');
  assert.equal(decl('line-height'), '12px');
  assert.equal(decl('max-width'), '140px');
});
