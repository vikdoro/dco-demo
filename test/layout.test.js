'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const SIZES_DIR = path.join(ROOT, 'src', 'sizes');
const SHARED_CSS = path.join(SHARED, 'banner.css');

// Every size under test. A new size folder is one line here plus its row in SIZE_SPECS.
const SIZES = ['300x250', '728x90', '300x600'];
// Per size: the banner's dimensions and the fit limits its index.html declares.
const SIZE_SPECS = {
  '300x250': {
    width: 300,
    height: 250,
    fit: { headline: ['12', '16'], priceText: ['16', '22'], travelPeriod: ['9', '11'] },
  },
  '728x90': {
    width: 728,
    height: 90,
    fit: { headline: ['13', '18'], priceText: ['18', '26'], travelPeriod: ['10', '12'] },
  },
  '300x600': {
    width: 300,
    height: 600,
    fit: { headline: ['18', '28'], priceText: ['26', '40'], travelPeriod: ['11', '14'] },
  },
};
const sizeDir = (size) => path.join(SIZES_DIR, size);
const indexFile = (size) => path.join(sizeDir(size), 'index.html');
const sizeCss = (size) => path.join(sizeDir(size), 'size.css');

// The 300x250-only tests below read these.
const SIZE_DIR = sizeDir('300x250');
const INDEX_FILE = indexFile('300x250');
const SIZE_CSS = sizeCss('300x250');
const ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js';
// Google-hosted GSAP, confirmed 200 with `gsap.version === '3.14.2'` on 2026-12-06.
const GSAP_URL = 'https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js';
const EXTERNAL = [ENABLER_URL, GSAP_URL];

const SCRIPTS = [ENABLER_URL, GSAP_URL, 'row.js', 'feed.js', 'offer.js', 'validate.js', 'startup.js', 'bind.js', 'fit.js', 'exit.js', 'preload.js', 'animate.js', 'main.js'];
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
// The 2026-12-07 placeholder: the selector that hides the feed-driven children until is-ready,
// and the fixed brand colour the box paints before then.
const PLACEHOLDER_HIDE = '.banner:not(.is-ready) > :not(.logo)';
const BRAND_COLOUR = '#1c2b36';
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
function resolveLocal(size, ref) {
  for (const dir of [sizeDir(size), SHARED]) {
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


// Every string the feed provides, for "nothing hard-coded" checks.
function feedValues() {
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
  return values.filter((v) => v.trim() !== '');
}

// The declarations of the first rule whose selector is exactly `selector`, as a name -> value map.
function ruleDecls(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const m = bare.match(new RegExp('(?:^|})\\s*' + escaped + '\\s*\\{([^}]*)\\}'));
  if (!m) return null;
  const decls = {};
  for (const part of m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const i = part.indexOf(':');
    if (i > 0) decls[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return decls;
}

// The fitted elements of a size: class, offer key and its data-fit-min/max.
function fittedOf(size) {
  const fit = SIZE_SPECS[size].fit;
  return [
    { cls: 'headline', key: 'headline', min: fit.headline[0], max: fit.headline[1] },
    { cls: 'price', key: 'priceText', min: fit.priceText[0], max: fit.priceText[1] },
    { cls: 'period', key: 'travelPeriod', min: fit.travelPeriod[0], max: fit.travelPeriod[1] },
  ];
}

// --- the sizes under test ---

test('sizes under test: SIZES lists exactly the size folders in src/sizes/', () => {
  const folders = fs
    .readdirSync(SIZES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  assert.deepEqual(folders, [...SIZES].sort());
  for (const size of SIZES) assert.ok(SIZE_SPECS[size], `${size} has a SIZE_SPECS row`);
});

test('every size has only an index.html and a size.css of its own', () => {
  for (const size of SIZES) {
    assert.deepEqual(fs.readdirSync(sizeDir(size)).filter((n) => !n.startsWith('.')).sort(), ['index.html', 'size.css'], size);
  }
});

// The markup with the per-size parts blanked: the <title> text, the ad.size meta's content and the fit values.
function sharedMarkup(html) {
  return html
    .replace(/<title>[^<]*<\/title>/i, '<title></title>')
    .replace(/(<meta name="ad\.size" content=)"[^"]*"/i, '$1""')
    .replace(/(data-fit-(?:min|max))="[^"]*"/g, '$1=""');
}

test('every size\'s markup equals 300x250\'s apart from its title, ad.size content and fit values', () => {
  const base = sharedMarkup(read(indexFile('300x250')));
  for (const size of SIZES) {
    assert.equal(sharedMarkup(read(indexFile(size))), base, `${size}: same elements, classes, bindings, stylesheets and scripts as 300x250`);
  }
});

// --- markup and stylesheets, for every size ---

for (const size of SIZES) {
  const INDEX = indexFile(size);
  const CSS = sizeCss(size);
  const spec = SIZE_SPECS[size];

  test(`${size}: index.html is an HTML5 document with a utf-8 charset, titled with its size`, () => {
    const html = read(INDEX);
    assert.match(html, /^\s*<!doctype html>/i);
    assert.match(html, /<meta\s+charset="utf-8"\s*\/?>/i);
    const title = html.match(/<title>([^<]+)<\/title>/i);
    assert.ok(title, 'has a <title>');
    assert.equal(title[1], 'Vela Air ' + size);
  });

  test(`${size}: scripts load in order: Google-hosted Enabler and GSAP, then the shared banner scripts`, () => {
    const html = read(INDEX);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.deepEqual(
      scripts.map((m) => parseAttrs(m[1]).src),
      SCRIPTS,
    );
    for (const m of scripts) {
      assert.equal(m[2].trim(), '', 'no inline script');
    }
  });

  test(`${size}: stylesheets: shared banner.css, then this size's size.css`, () => {
    const html = read(INDEX);
    const links = tags(html, 'link').filter((t) => (t.attrs.rel || '').toLowerCase() === 'stylesheet');
    assert.deepEqual(
      links.map((t) => t.attrs.href),
      STYLESHEETS,
    );
    assert.doesNotMatch(html, /<style\b/i, 'no inline <style> block');
  });

  test(`${size}: the only external URLs are the Google-hosted Enabler and GSAP, and no path leaves the banner folder`, () => {
    const html = read(INDEX);
    const external = [...html.matchAll(/(?:https?:)?\/\/[^\s"'<>)]+/gi)].map((m) => m[0]);
    assert.deepEqual([...new Set(external)], EXTERNAL);
    assert.doesNotMatch(html, /\.\.\//, 'no ../ paths');
  });

  test(`${size}: every local src and href resolves in the size folder or src/shared/`, () => {
    const html = read(INDEX);
    const refs = tags(html)
      .flatMap((t) => [t.attrs.src, t.attrs.href])
      .filter((ref) => ref !== undefined && !EXTERNAL.includes(ref));
    assert.ok(refs.length >= SCRIPTS.length - EXTERNAL.length + STYLESHEETS.length);
    for (const ref of refs) {
      assert.ok(resolveLocal(size, ref), `${ref} resolves to a file`);
    }
  });

  test(`${size}: one #banner root carrying the background binding`, () => {
    const html = read(INDEX);
    const roots = tags(html).filter((t) => t.attrs.id === 'banner');
    assert.equal(roots.length, 1);
    assert.equal(roots[0].attrs['data-bg'], 'backgroundColor');
    assert.match(roots[0].attrs.class || '', /(^|\s)banner(\s|$)/, '#banner has class "banner"');
  });

  test(`${size}: every text field and the destination image are bound by data attributes`, () => {
    const html = read(INDEX);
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

  test(`${size}: binding attributes only name real offer keys`, () => {
    const html = read(INDEX);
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

  test(`${size}: bound elements are empty in the markup`, () => {
    const html = read(INDEX);
    for (const m of html.matchAll(/<([a-zA-Z0-9]+)\b[^>]*\bdata-text="[^"]*"[^>]*>([\s\S]*?)<\/\1>/g)) {
      assert.equal(m[2].trim(), '', `<${m[1]}> with data-text is empty`);
    }
  });

  test(`${size}: nothing the feed provides is hard-coded in the markup or size.css`, () => {
    const html = read(INDEX).toLowerCase();
    // Comments may explain a number with the copy that set it (300x250's price rule does).
    const css = read(CSS).replace(/\/\*[\s\S]*?\*\//g, '').toLowerCase();
    for (const value of feedValues()) {
      assert.ok(!html.includes(value.toLowerCase()), `index.html does not contain "${value}"`);
      assert.ok(!css.includes(value.toLowerCase()), `size.css does not contain "${value}"`);
    }
    assert.doesNotMatch(html, /\sstyle\s*=/, 'no inline style attributes');
    assert.doesNotMatch(css, /\bcontent\s*:/, 'size.css adds no text');
  });

  test(`${size}: size.css sets the ${spec.width}x${spec.height} dimensions on .banner`, () => {
    const decls = ruleDecls(read(CSS), '.banner');
    assert.ok(decls, 'size.css has a .banner rule');
    assert.equal(decls.width, spec.width + 'px');
    assert.equal(decls.height, spec.height + 'px');
  });

  test(`${size}: stylesheets load no fonts, imports or external resources`, () => {
    for (const file of [SHARED_CSS, CSS]) {
      const css = read(file);
      assert.doesNotMatch(css, /@font-face/i, `${path.basename(file)}: no web fonts`);
      assert.doesNotMatch(css, /@import/i, `${path.basename(file)}: no @import`);
      assert.doesNotMatch(css, /url\(/i, `${path.basename(file)}: no url()`);
    }
  });

  test(`${size}: stylesheets never hide an element by opacity: GSAP from tweens start from the CSS end frame`, () => {
    for (const file of [SHARED_CSS, CSS]) {
      const css = read(file);
      assert.doesNotMatch(css, /opacity\s*:\s*0(?![.\d])/, `${path.basename(file)}: no opacity: 0`);
      assert.doesNotMatch(css, /\.(route|logo|headline|price|period|cta)\b[^{]*\{[^}]*display\s*:\s*none/, `${path.basename(file)}: text elements are not display: none`);
    }
    const css = read(SHARED_CSS);
    const hidden = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^}]*visibility\s*:\s*hidden/g)].map((m) => m[1].trim());
    assert.deepEqual(hidden, [PLACEHOLDER_HIDE], 'only the placeholder rule hides anything, and only until is-ready');
  });

  // --- the optional badge ---

  test(`${size}: one badge element: an empty span.badge bound to badge, optional and hidden in the markup`, () => {
    const html = read(INDEX);
    const badges = tags(html).filter((t) => t.attrs['data-text'] === 'badge');
    assert.equal(badges.length, 1, 'one element has data-text="badge"');
    const b = badges[0];
    assert.equal(b.tag, 'span');
    assert.match(b.attrs.class || '', /(^|\s)badge(\s|$)/, 'class "badge"');
    assert.equal(b.attrs['data-optional'], '', 'data-optional, a boolean attribute');
    assert.equal(b.attrs.hidden, '', 'hidden until the binding fills it');
    assert.match(html, /<span\b[^>]*data-text="badge"[^>]*><\/span>/, 'empty in the markup');
  });

  test(`${size}: the badge sits inside #banner, after the scene, so it draws over it`, () => {
    const html = read(INDEX);
    const order = tags(html).map((t) => (t.attrs.class || '').split(/\s+/)[0]);
    const at = (c) => order.indexOf(c);
    assert.ok(at('banner') >= 0 && at('badge') > at('banner'), 'inside the banner');
    assert.ok(at('badge') > at('scene'), 'after the scene');
  });

  test(`${size}: data-optional appears on the badge, price and period only`, () => {
    const html = read(INDEX);
    const optional = tags(html).filter((t) => 'data-optional' in t.attrs);
    assert.deepEqual(optional.map((t) => t.attrs['data-text']).sort(), ['badge', 'priceText', 'travelPeriod']);
  });

  test(`${size}: size.css never hides the badge by its own rule`, () => {
    assert.doesNotMatch(read(CSS), /\.badge\b[^{]*\{[^}]*display\s*:\s*none/, '.badge is never display: none by its own rule');
  });

  // --- feed validation (feature 4): hide rather than invent ---

  test(`${size}: price and period are optional but not hidden in the markup`, () => {
    const html = read(INDEX);
    for (const [cls, key] of [['price', 'priceText'], ['period', 'travelPeriod']]) {
      const found = tags(html).filter((t) => t.attrs['data-text'] === key);
      assert.equal(found.length, 1, `one element bound to ${key}`);
      assert.equal(found[0].tag, 'p');
      assert.match(found[0].attrs.class || '', new RegExp('(^|\\s)' + cls + '(\\s|$)'));
      assert.equal(found[0].attrs['data-optional'], '', `${key}: data-optional, a boolean attribute`);
      assert.equal('hidden' in found[0].attrs, false, `${key}: not hidden in the markup`);
    }
  });

  test(`${size}: the route pill requires both cities, and is the only element with data-requires`, () => {
    const html = read(INDEX);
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

  // --- text fitting (feature 5) ---

  test(`${size}: headline, price and period (and only they) declare their fit limits as data attributes`, () => {
    const html = read(INDEX);
    const FITTED = fittedOf(size);
    const fitted = tags(html).filter((t) => 'data-fit-max' in t.attrs || 'data-fit-min' in t.attrs || 'data-fit-step' in t.attrs);
    assert.deepEqual(fitted.map((t) => t.attrs['data-text']).sort(), FITTED.map((f) => f.key).sort());
    for (const f of FITTED) {
      const t = fitted.find((x) => x.attrs['data-text'] === f.key);
      assert.match(t.attrs.class || '', new RegExp('(^|\\s)' + f.cls + '(\\s|$)'), `${f.key} on .${f.cls}`);
      assert.equal(t.attrs['data-fit-min'], f.min, `${f.cls}: data-fit-min`);
      assert.equal(t.attrs['data-fit-max'], f.max, `${f.cls}: data-fit-max`);
      assert.ok(Number(f.min) > 0 && Number(f.min) < Number(f.max));
      assert.equal('data-fit-step' in t.attrs, false, `${f.cls}: default step`);
    }
  });

  test(`${size}: each fitted element's data-fit-max equals its font-size in size.css (the no-JS look is the maximum)`, () => {
    const css = read(CSS);
    for (const f of fittedOf(size)) {
      const decls = ruleDecls(css, '.' + f.cls);
      assert.ok(decls, `size.css has a .${f.cls} rule`);
      assert.equal(decls['font-size'], f.max + 'px', `.${f.cls} font-size`);
    }
  });

  test(`${size}: fitted boxes have no clamp of their own`, () => {
    const css = read(CSS);
    for (const f of fittedOf(size)) {
      const decls = ruleDecls(css, '.' + f.cls);
      assert.equal(decls['max-height'], undefined, `.${f.cls}: no max-height clamp`);
      assert.equal(decls.overflow, undefined, `.${f.cls}: overflow comes from the shared [data-fit-max] rule`);
    }
  });
}

// --- the shared stylesheet ---

test('banner.css is size-neutral', () => {
  const css = read(SHARED_CSS);
  assert.doesNotMatch(css, /\b(300|250|728|90|600)px\b/, 'no size dimensions in the shared stylesheet');
  assert.doesNotMatch(css, /\b\d+x\d+\b/, 'no size names in the shared stylesheet');
  assert.match(css, /font-family\s*:[^;]*sans-serif/, 'system font stack');
});

// --- the branded placeholder (2026-12-07 change, spec 01/07) ---
// Before is-ready the banner box paints at once: the fixed brand colour, the "Vela Air"
// logo and the 1px border overlay. Every other child stays hidden until is-ready.

test('placeholder: the banner box itself is never hidden, so it paints before Enabler starts', () => {
  const css = read(SHARED_CSS);
  const decls = ruleDecls(css, '.banner');
  assert.equal(decls.visibility, undefined, '.banner sets no visibility');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /visibility\s*:\s*visible/, 'no is-ready visibility rule is left over');
  for (const size of SIZES) {
    const sc = read(sizeCss(size)).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(sc, /visibility|is-ready|:not\(/, `${size}: size.css has no placeholder rules of its own`);
  }
});

test('placeholder: every banner child except the logo is hidden until is-ready, by one rule', () => {
  const decls = ruleDecls(read(SHARED_CSS), PLACEHOLDER_HIDE);
  assert.ok(decls, `banner.css has a "${PLACEHOLDER_HIDE}" rule`);
  assert.deepEqual(decls, { visibility: 'hidden' }, 'visibility only: layout (and fitting) is unchanged, and nothing to undo at is-ready');
});

test('placeholder: before is-ready the background is the fixed brand colour, over the feed colour bind.js sets inline', () => {
  const css = read(SHARED_CSS);
  const decls = ruleDecls(css, '.banner:not(.is-ready)');
  assert.ok(decls, 'banner.css has a ".banner:not(.is-ready)" rule');
  assert.deepEqual(decls, { 'background-color': BRAND_COLOUR + ' !important' }, 'brand colour, important so the inline feed colour waits for is-ready');
  assert.equal(ruleDecls(css, '.banner').background.toLowerCase(), BRAND_COLOUR, 'the same colour as the default .banner background');
  const validate = read(path.join(SHARED, 'validate.js'));
  assert.match(validate, /backgroundColor\s*:\s*'#1C2B36'/i, 'and the validator\'s fallback background');
});

test('placeholder: the logo is never hidden, faded or moved by a placeholder or is-ready rule', () => {
  const css = read(SHARED_CSS).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = m[1].trim();
    if (!/is-ready/.test(selector)) continue;
    assert.ok([PLACEHOLDER_HIDE, '.banner:not(.is-ready)'].includes(selector), `unexpected is-ready rule "${selector}"`);
  }
  assert.deepEqual(ruleDecls(css, '.logo'), { color: '#fff', 'font-weight': '700' }, 'the shared .logo rule is unchanged');
});

for (const size of SIZES) {
  test(`${size}: placeholder: the logo is a direct child of #banner with static "Vela Air" text, the only static text`, () => {
    const html = read(indexFile(size));
    const body = html.match(/<div id="banner"[^>]*>([\s\S]*?)\n  <\/div>/);
    assert.ok(body, '#banner markup found');
    assert.match(body[1], /\n    <span class="logo">Vela Air<\/span>\n/, 'a direct child, so the placeholder rule skips it');
    const text = body[1].replace(/<span class="logo">Vela Air<\/span>/, '').replace(/<[^>]*>/g, '').replace(/→/g, '').trim();
    assert.equal(text, '', 'no other static text that would show in the placeholder');
  });
}

test('banner.css shows the whole banner as clickable', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\s*\{[^}]*cursor\s*:\s*pointer/);
});

test('banner.css hides the scene in the no-image fallback', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\.no-image\s+\.scene\s*\{[^}]*display\s*:\s*none/);
});

test('banner.css hides any [hidden] element in the banner, and styles the badge size-neutrally', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\s+\[hidden\]\s*\{[^}]*display\s*:\s*none/, '.banner [hidden] { display: none }');
  assert.match(css, /\.badge\s*\{[^}]*background\s*:/, '.badge has a background');
  assert.match(css, /\.badge\s*\{[^}]*white-space\s*:\s*nowrap/, '.badge stays on one line');
  assert.doesNotMatch(css, /\.badge\b[^{]*\{[^}]*display\s*:\s*none/, 'banner.css: .badge is never display: none by its own rule');
});

test('banner.css: fitted boxes clip only what fitting reports; price and period stay on one line', () => {
  const css = read(SHARED_CSS);
  assert.match(css, /\.banner\s+\[data-fit-max\]\s*\{[^}]*overflow\s*:\s*hidden/, '.banner [data-fit-max] { overflow: hidden }');
  const price = ruleDecls(css, '.price');
  const period = ruleDecls(css, '.period');
  assert.equal(price['white-space'], 'nowrap');
  assert.equal(period['white-space'], 'nowrap');
  assert.equal(price['line-height'], '1.15', 'room for descenders');
  assert.equal(period['line-height'], '1.2', 'room for descenders');
});

test('fit.js names no size and no banner element: limits and boxes come from the markup and CSS', () => {
  const source = read(path.join(SHARED, 'fit.js')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(source, /\b(300|250|728|90|600)\b|300x250/, 'no size');
  assert.doesNotMatch(source, /['"]\.?(headline|price|period|cta|route|badge)\b/, 'no element class');
  assert.match(source, /\[data-fit-max\]/);
});

test('no shared script names a size', () => {
  for (const name of fs.readdirSync(SHARED).filter((n) => n.endsWith('.js'))) {
    const source = read(path.join(SHARED, name));
    assert.doesNotMatch(source, /\b\d{2,3}x\d{2,3}\b/, `${name} names no size`);
  }
});

// --- 300x250 positions ---

test('300x250: size.css places the badge absolutely in the scene\'s bottom-right corner, clear of logo and headline', () => {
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

test('300x250: size.css: the headline is a fixed two-line box with no clamp', () => {
  const decls = ruleDecls(read(SIZE_CSS), '.headline');
  assert.equal(decls.position, 'absolute');
  assert.equal(decls.top, '150px');
  assert.equal(decls.left, '12px');
  assert.equal(decls.right, '12px');
  assert.equal(decls.height, '37px');
  assert.equal(decls['max-height'], undefined, 'no max-height clamp');
  assert.equal(decls.overflow, undefined, 'overflow comes from the shared [data-fit-max] rule');
});

test('300x250: size.css: the period is a full-width line under the headline, the price a box left of the CTA', () => {
  const css = read(SIZE_CSS);
  const period = ruleDecls(css, '.period');
  assert.equal(period.position, 'absolute');
  assert.equal(period.top, '188px');
  assert.equal(period.left, '12px');
  assert.equal(period.right, '12px');
  assert.equal(period.bottom, undefined);
  const price = ruleDecls(css, '.price');
  assert.equal(price.position, 'absolute');
  assert.equal(price.left, '12px');
  assert.equal(price.right, '132px', 'reserves the widest CTA (112 px) + 12 margin + 8 gap');
  assert.equal(price.bottom, '12px');
  assert.equal(price.top, undefined);
});

// --- 728x90 positions (feature 6) ---

const LEADERBOARD_CSS = sizeCss('728x90');
// The widest CTA in the feed ("Jetzt buchen") at 13 px with the shared padding, as measured in Chrome.
const WIDEST_CTA_PX = 112;

// The exact declarations of every 728x90 rule (spec: 06-728x90-layout.md, Layout).
const LEADERBOARD = {
  '.banner': { width: '728px', height: '90px' },
  '.scene': { position: 'absolute', top: '0', left: '0', width: '180px', height: '90px' },
  '.route': { position: 'absolute', top: '8px', left: '8px', 'font-size': '11px', 'line-height': '13px' },
  '.logo': { position: 'absolute', top: '12px', right: '16px', 'font-size': '12px', 'line-height': '14px' },
  '.badge': { position: 'absolute', bottom: '8px', left: '8px', 'max-width': '164px', 'font-size': '10px', 'line-height': '12px' },
  '.headline': { position: 'absolute', top: '12px', left: '196px', width: '226px', height: '42px', 'font-size': '18px' },
  '.period': { position: 'absolute', top: '62px', left: '196px', width: '226px', 'font-size': '12px' },
  '.price': { position: 'absolute', top: '30px', left: '438px', width: '146px', 'font-size': '26px' },
  '.cta': { position: 'absolute', right: '16px', bottom: '14px', 'font-size': '13px', 'line-height': '16px' },
};

function px(value) {
  if (value === '0') return 0;
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(value || '');
  assert.ok(m, `"${value}" is a px length`);
  return Number(m[1]);
}

test('728x90: size.css has exactly the specced rules and declarations', () => {
  const css = read(LEADERBOARD_CSS);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...bare.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
  assert.deepEqual(selectors.sort(), Object.keys(LEADERBOARD).sort(), 'one rule per element, no others');
  for (const [selector, expected] of Object.entries(LEADERBOARD)) {
    assert.deepEqual(ruleDecls(css, selector), expected, selector);
  }
});

test('728x90: the scene is a left block whose cover crop keeps the whole subject band (y 200 to 420 of 600)', () => {
  const scene = ruleDecls(read(LEADERBOARD_CSS), '.scene');
  const w = px(scene.width);
  const h = px(scene.height);
  assert.equal(px(scene.left), 0);
  assert.equal(px(scene.top), 0);
  assert.equal(h, 90, 'full banner height');
  assert.ok(w < 728 / 2, 'a block, not a full-width background');
  // A square 600-unit scene covering w x h (w > h) is scaled to w wide; the centred crop shows 600 * h / w units.
  const shown = (600 * h) / w;
  const top = 300 - shown / 2;
  assert.ok(top <= 200 && top + shown >= 420, `crop y ${top}..${top + shown} holds 200..420`);
  assert.equal(scene['object-position'], undefined, 'centred, the shared default');
});

test('728x90: the route pill and badge sit on the scene block; the logo hangs off the right edge', () => {
  const css = read(LEADERBOARD_CSS);
  const sceneW = px(ruleDecls(css, '.scene').width);
  const badge = ruleDecls(css, '.badge');
  assert.ok(px(badge.left) + px(badge['max-width']) <= sceneW, 'the widest badge stays on the scene');
  const route = ruleDecls(css, '.route');
  assert.ok(px(route.left) < sceneW && px(route.top) < 90 / 2, 'route top-left on the scene');
  assert.equal(ruleDecls(css, '.logo').left, undefined, 'logo positioned from the right');
});

test('728x90: the columns do not overlap: scene, headline and period, price, then the widest CTA', () => {
  const css = read(LEADERBOARD_CSS);
  const scene = ruleDecls(css, '.scene');
  const headline = ruleDecls(css, '.headline');
  const period = ruleDecls(css, '.period');
  const price = ruleDecls(css, '.price');
  const cta = ruleDecls(css, '.cta');
  const sceneRight = px(scene.left) + px(scene.width);
  assert.ok(px(headline.left) - sceneRight >= 8, 'gap after the scene');
  assert.equal(period.left, headline.left, 'period aligned under the headline');
  assert.equal(period.width, headline.width);
  assert.ok(px(period.top) >= px(headline.top) + px(headline.height), 'period below the headline box');
  // The period's line box is font-size * 1.2 (banner.css); it must end inside the banner.
  assert.ok(px(period.top) + Math.ceil(px(period['font-size']) * 1.2) <= 90 - 8, 'period ends at least 8 px above the bottom');
  const textRight = px(headline.left) + px(headline.width);
  assert.ok(px(price.left) - textRight >= 8, 'gap between the headline column and the price');
  const priceRight = px(price.left) + px(price.width);
  const ctaLeft = 728 - px(cta.right) - WIDEST_CTA_PX;
  assert.ok(ctaLeft - priceRight >= 8, `price ends at ${priceRight}, the widest CTA starts at ${ctaLeft}`);
  // The price's line box (font-size * 1.15) stays inside the banner.
  assert.ok(px(price.top) + Math.ceil(px(price['font-size']) * 1.15) <= 90, 'price inside the banner');
});

test('728x90: the headline box holds two lines at its maximum size', () => {
  const headline = ruleDecls(read(LEADERBOARD_CSS), '.headline');
  // banner.css sets the headline's line-height to 1.15.
  assert.ok(px(headline.height) >= Math.floor(2 * px(headline['font-size']) * 1.15), 'two lines fit');
  assert.ok(px(headline.top) + px(headline.height) <= 90, 'inside the banner');
});

// --- 300x600 positions (feature 7) ---

const HALF_PAGE_CSS = sizeCss('300x600');
// Measured in Chrome at these sizes (spec: 07-300x600-layout.md): the widest route pill in the feed
// ("Budapest → Lisszabon", 13 px with the shared padding) and the logo ("Vela Air", 14 px).
const WIDEST_ROUTE_PX = 165;
const LOGO_PX = 53;

// The exact declarations of every 300x600 rule (spec: 07-300x600-layout.md, Layout).
const HALF_PAGE = {
  '.banner': { width: '300px', height: '600px' },
  '.scene': { position: 'absolute', top: '0', left: '0', width: '300px', height: '300px' },
  '.route': { position: 'absolute', top: '16px', left: '16px', 'font-size': '13px', 'line-height': '16px' },
  '.logo': { position: 'absolute', top: '20px', right: '16px', 'font-size': '14px', 'line-height': '16px' },
  '.badge': { position: 'absolute', top: '270px', right: '16px', 'max-width': '268px', 'font-size': '11px', 'line-height': '14px' },
  '.headline': { position: 'absolute', top: '320px', left: '20px', width: '260px', height: '98px', 'font-size': '28px' },
  '.period': { position: 'absolute', top: '452px', left: '20px', width: '260px', 'font-size': '14px' },
  '.price': { position: 'absolute', top: '474px', left: '20px', width: '260px', 'font-size': '40px' },
  '.cta': { position: 'absolute', left: '20px', bottom: '20px', width: '260px', padding: '12px 14px', 'text-align': 'center', 'font-size': '16px', 'line-height': '20px' },
};

test('300x600: size.css has exactly the specced rules and declarations', () => {
  const css = read(HALF_PAGE_CSS);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...bare.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
  assert.deepEqual(selectors.sort(), Object.keys(HALF_PAGE).sort(), 'one rule per element, no others');
  for (const [selector, expected] of Object.entries(HALF_PAGE)) {
    assert.deepEqual(ruleDecls(css, selector), expected, selector);
  }
});

test('300x600: the scene is a full-width square at the top, so the whole 600x600 scene shows uncropped', () => {
  const scene = ruleDecls(read(HALF_PAGE_CSS), '.scene');
  assert.equal(px(scene.top), 0);
  assert.equal(px(scene.left), 0);
  assert.equal(px(scene.width), 300, 'full banner width');
  assert.equal(px(scene.height), px(scene.width), 'square: object-fit cover crops nothing, the y 200 to 420 band included');
  assert.equal(scene['object-position'], undefined, 'centred, the shared default');
});

test('300x600: route pill and logo share the top of the scene without touching; the badge sits on the scene\'s bottom edge', () => {
  const css = read(HALF_PAGE_CSS);
  const sceneH = px(ruleDecls(css, '.scene').height);
  const route = ruleDecls(css, '.route');
  const logo = ruleDecls(css, '.logo');
  assert.equal(logo.left, undefined, 'logo positioned from the right');
  const logoLeft = 300 - px(logo.right) - LOGO_PX;
  assert.ok(logoLeft - (px(route.left) + WIDEST_ROUTE_PX) >= 16, `widest route ends at ${px(route.left) + WIDEST_ROUTE_PX}, logo starts at ${logoLeft}`);
  // Route pill: line-height + 4 px padding top and bottom (banner.css). Logo centred on it.
  const routeMid = px(route.top) + (px(route['line-height']) + 8) / 2;
  const logoMid = px(logo.top) + px(logo['line-height']) / 2;
  assert.equal(routeMid, logoMid, 'logo vertically centred on the route pill');
  const badge = ruleDecls(css, '.badge');
  // Badge: line-height + 3 px padding top and bottom (banner.css).
  const badgeBottom = px(badge.top) + px(badge['line-height']) + 6;
  assert.ok(badgeBottom <= sceneH - 8, `badge ends at ${badgeBottom}, on the scene`);
  assert.ok(px(badge.top) >= sceneH / 2, 'on the lower half of the scene, clear of the route pill');
  assert.ok(px(badge.right) + px(badge['max-width']) <= 300 - 16, 'the widest badge stays inside the banner margins');
});

test('300x600: the text column is one 260 px column under the scene, and the CTA is a full-width button', () => {
  const css = read(HALF_PAGE_CSS);
  for (const sel of ['.headline', '.period', '.price', '.cta']) {
    const d = ruleDecls(css, sel);
    assert.equal(d.left, '20px', `${sel} left`);
    assert.equal(d.width, '260px', `${sel} width`);
    assert.equal(px(d.left) + px(d.width), 300 - 20, `${sel} keeps a 20 px right margin`);
  }
  assert.equal(ruleDecls(css, '.cta')['text-align'], 'center');
});

test('300x600: the vertical stack does not overlap: scene, headline box, period, price, CTA', () => {
  const css = read(HALF_PAGE_CSS);
  const scene = ruleDecls(css, '.scene');
  const headline = ruleDecls(css, '.headline');
  const period = ruleDecls(css, '.period');
  const price = ruleDecls(css, '.price');
  const cta = ruleDecls(css, '.cta');
  const sceneBottom = px(scene.top) + px(scene.height);
  assert.ok(px(headline.top) - sceneBottom >= 16, 'gap after the scene (the scene overhangs ~12 px while it scales in)');
  const headlineBottom = px(headline.top) + px(headline.height);
  assert.ok(px(period.top) - headlineBottom >= 16, `headline box ends at ${headlineBottom}, period starts at ${px(period.top)}`);
  // banner.css line heights: period 1.2, price 1.15.
  const periodBottom = px(period.top) + Math.ceil(px(period['font-size']) * 1.2);
  assert.ok(px(price.top) >= periodBottom, `period ends at ${periodBottom}, price starts at ${px(price.top)}`);
  const priceBottom = px(price.top) + Math.ceil(px(price['font-size']) * 1.15);
  const [padY] = cta.padding.split(/\s+/).map(px);
  const ctaHeight = px(cta['line-height']) + 2 * padY;
  assert.equal(ctaHeight, 44, 'a 44 px button');
  const ctaTop = 600 - px(cta.bottom) - ctaHeight;
  assert.ok(ctaTop - priceBottom >= 12, `price ends at ${priceBottom}, the CTA starts at ${ctaTop}`);
  assert.ok(px(cta.bottom) >= 16, 'CTA clear of the bottom edge');
});

test('300x600: the headline box holds three lines at its maximum and four at its minimum', () => {
  const html = read(indexFile('300x600'));
  const headline = ruleDecls(read(HALF_PAGE_CSS), '.headline');
  const h = px(headline.height);
  const max = Number(SIZE_SPECS['300x600'].fit.headline[1]);
  const min = Number(SIZE_SPECS['300x600'].fit.headline[0]);
  assert.match(html, new RegExp('class="headline"[^>]*data-fit-max="' + max + '"'));
  // banner.css sets the headline's line-height to 1.15.
  assert.ok(h >= Math.ceil(3 * max * 1.15), `three lines at ${max} px fit in ${h}`);
  assert.ok(h < Math.floor(4 * max * 1.15), 'not a four-line box at the maximum: short copy leaves no tall gap');
  assert.ok(h >= Math.ceil(4 * min * 1.15), `four lines at the ${min} px minimum fit`);
});
