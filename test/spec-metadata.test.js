'use strict';

// Milestone 4, feature 5: spec metadata. Every size's page declares its size in an ad.size meta tag,
// and the shared stylesheet draws a 1px border inside the banner's box (a .banner::after overlay)
// without growing the box or moving any element. See docs/milestones/04-package-and-publish/05-spec-metadata.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'shared');
const SHARED_CSS = path.join(SHARED, 'banner.css');
const SIZES = ['300x250', '728x90', '300x600'];
const indexFile = (size) => path.join(ROOT, 'src', 'sizes', size, 'index.html');
const sizeCss = (size) => path.join(ROOT, 'src', 'sizes', size, 'size.css');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Every rule of a stylesheet as { selector, decls } (decls: name -> value), comments removed.
// The banner stylesheets have no @media or other nested blocks.
function rules(css) {
  const out = [];
  for (const m of stripComments(css).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls = {};
    for (const part of m[2].split(';')) {
      const i = part.indexOf(':');
      if (i > 0) decls[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
    }
    out.push({ selector: m[1].trim().replace(/\s+/g, ' '), decls });
  }
  return out;
}

// The declarations of every rule whose selector list contains exactly `selector`, merged in order.
function declsFor(css, selector) {
  const merged = {};
  let found = false;
  for (const rule of rules(css)) {
    if (rule.selector.split(',').map((s) => s.trim()).includes(selector)) {
      found = true;
      Object.assign(merged, rule.decls);
    }
  }
  return found ? merged : null;
}

function headOf(html) {
  const m = html.match(/<head>([\s\S]*?)<\/head>/i);
  assert.ok(m, 'index.html has a <head>');
  return m[1];
}

function adSizeMetas(html) {
  return [...html.matchAll(/<meta\b[^>]*\bname\s*=\s*"ad\.size"[^>]*>/gi)].map((m) => m[0]);
}

// --- ad.size meta -----------------------------------------------------------------------------

for (const size of SIZES) {
  const [width, height] = size.split('x');
  const expected = `<meta name="ad.size" content="width=${width},height=${height}">`;

  test(`${size}: index.html has exactly one ad.size meta, in <head>, matching the folder name`, () => {
    const html = read(indexFile(size));
    const metas = adSizeMetas(html);
    assert.equal(metas.length, 1, `one <meta name="ad.size"> in ${size}/index.html`);
    assert.equal(metas[0], expected);
    assert.ok(headOf(html).includes(expected), 'the ad.size meta is inside <head>');
  });

  test(`${size}: the ad.size meta comes right after the charset meta, before the title and stylesheets`, () => {
    const head = headOf(read(indexFile(size)));
    const charset = head.search(/<meta\s+charset="utf-8"\s*\/?>/i);
    const meta = head.indexOf(expected);
    const title = head.search(/<title>/i);
    const firstLink = head.search(/<link\b/i);
    assert.ok(charset !== -1 && meta !== -1, 'both metas present');
    assert.ok(charset < meta && meta < title && title < firstLink, 'order: charset, ad.size, title, stylesheets');
    const between = head.slice(charset, meta).replace(/<meta\s+charset="utf-8"\s*\/?>/i, '');
    assert.equal(between.trim(), '', 'nothing between the charset meta and the ad.size meta');
  });

  test(`real build ${size}: the built index.html carries the same ad.size meta`, () => {
    const { buildSize } = require(path.join(ROOT, 'build', 'build.js'));
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-meta-'));
    try {
      buildSize({ root: ROOT, size, outDir });
      const built = read(path.join(outDir, size, 'index.html'));
      assert.deepEqual(adSizeMetas(built), [expected]);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
}

// --- the 1px border ---------------------------------------------------------------------------

const BORDER_SELECTOR = '.banner::after';
// validate.js caps a usable Background_Color at this luminance (white text at least 4.5:1).
const MAX_BG_LUMINANCE = 0.183;
// The border must stand out by at least this much against white (the host page) and against the
// lightest background the feed may set, and by more against the colours the feed sets today.
const MIN_CONTRAST_ANY = 2;
const MIN_CONTRAST_FEED = 3;

function hexToRgb(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

// Relative luminance, the same formula as validate.js.
function luminance(hex) {
  const weights = [0.2126, 0.7152, 0.0722];
  return hexToRgb(hex).reduce((sum, c, i) => sum + weights[i] * (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)), 0);
}

function contrast(la, lb) {
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

// The Background_Color values feed.js sets that validate.js accepts, plus validate.js's default.
function feedBackgrounds() {
  const feed = read(path.join(SHARED, 'feed.js'));
  const values = [...feed.matchAll(/Background_Color\s*=\s*"([^"]*)"/g)].map((m) => m[1]);
  const validate = read(path.join(SHARED, 'validate.js'));
  const def = validate.match(/backgroundColor\s*:\s*'([^']+)'/);
  assert.ok(def, 'validate.js has a default backgroundColor');
  values.push(def[1]);
  const usable = values.filter((v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) && luminance(v) <= MAX_BG_LUMINANCE);
  assert.ok(usable.length >= 4, 'at least the three good rows and the default');
  return usable;
}

function borderDecls() {
  const decls = declsFor(read(SHARED_CSS), BORDER_SELECTOR);
  assert.ok(decls, `banner.css has a ${BORDER_SELECTOR} rule`);
  return decls;
}

// "1px solid #b2b2b2" in any order -> { width, style, color }.
function parseBorder(value) {
  const parts = value.trim().split(/\s+/);
  assert.equal(parts.length, 3, `border shorthand has width, style and colour: "${value}"`);
  const width = parts.find((p) => /^\d+(\.\d+)?px$/.test(p));
  const style = parts.find((p) => /^[a-z]+$/i.test(p));
  const color = parts.find((p) => p.startsWith('#'));
  return { width, style, color };
}

test('validate.js still caps background luminance at the value the border colour is chosen against', () => {
  assert.match(read(path.join(SHARED, 'validate.js')), /MAX_LUMINANCE\s*=\s*0\.183\b/);
});

test('banner.css: .banner::after is an empty overlay covering the whole banner box', () => {
  const d = borderDecls();
  assert.match(d.content || '', /^(""|'')$/, 'content: ""');
  assert.equal(d.position, 'absolute');
  if (d.inset !== undefined) {
    assert.equal(d.inset, '0');
  } else {
    for (const side of ['top', 'right', 'bottom', 'left']) assert.equal(d[side], '0', `${side}: 0`);
  }
  for (const prop of ['width', 'height', 'margin', 'padding', 'transform']) {
    assert.equal(d[prop], undefined, `no ${prop} on the overlay: the offsets size it to the banner`);
  }
});

test('banner.css: the overlay draws a 1px solid border inside its own box', () => {
  const d = borderDecls();
  assert.ok(d.border, 'one border shorthand');
  for (const prop of Object.keys(d)) {
    if (prop !== 'border') assert.ok(!prop.startsWith('border'), `only the border shorthand, not ${prop}`);
  }
  const b = parseBorder(d.border);
  assert.equal(b.width, '1px');
  assert.equal(b.style, 'solid');
  // *::after sets box-sizing: border-box, so the border sits inside the overlay's box.
  const universal = declsFor(read(SHARED_CSS), '*::after');
  assert.ok(universal && universal['box-sizing'] === 'border-box', '*::after { box-sizing: border-box } stays');
  assert.ok(d['box-sizing'] === undefined || d['box-sizing'] === 'border-box');
});

test('banner.css: the overlay never takes a click and draws above every element', () => {
  const d = borderDecls();
  assert.equal(d['pointer-events'], 'none', 'clicks fall through to the banner, so the exit still fires');
  assert.match(d['z-index'] || '', /^[1-9]\d*$/, 'a positive z-index');
  for (const file of [SHARED_CSS, ...SIZES.map(sizeCss)]) {
    for (const rule of rules(read(file))) {
      if (rule.selector === BORDER_SELECTOR || rule.decls['z-index'] === undefined) continue;
      assert.ok(Number(rule.decls['z-index']) < Number(d['z-index']), `${path.basename(file)} ${rule.selector}: z-index below the border`);
    }
  }
});

test('banner.css: the border colour is an opaque hex, the same for every row', () => {
  const { color } = parseBorder(borderDecls().border);
  assert.match(color || '', /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'a 3- or 6-digit hex: no alpha, rgba, transparent, currentColor or var()');
  const css = stripComments(read(SHARED_CSS));
  assert.doesNotMatch(css, /\bvar\(|currentcolor/i, 'nothing in banner.css can let the feed or the text colour reach the border');
});

test('banner.css: the border colour stands out against a white page and any background the feed may set', () => {
  const L = luminance(parseBorder(borderDecls().border).color);
  assert.ok(contrast(L, 1) >= MIN_CONTRAST_ANY, `against white: ${contrast(L, 1).toFixed(2)}:1`);
  assert.ok(contrast(L, MAX_BG_LUMINANCE) >= MIN_CONTRAST_ANY, `against the lightest usable background: ${contrast(L, MAX_BG_LUMINANCE).toFixed(2)}:1`);
  assert.ok(contrast(L, 0) >= MIN_CONTRAST_ANY, `against black: ${contrast(L, 0).toFixed(2)}:1`);
  for (const bg of feedBackgrounds()) {
    const c = contrast(L, luminance(bg));
    assert.ok(c >= MIN_CONTRAST_FEED, `against the feed's ${bg}: ${c.toFixed(2)}:1`);
  }
});

test('the banner box itself is not grown or inset: no border, outline, padding or margin on .banner', () => {
  for (const file of [SHARED_CSS, ...SIZES.map(sizeCss)]) {
    const d = declsFor(read(file), '.banner') || {};
    for (const prop of Object.keys(d)) {
      assert.ok(!/^(border|outline|padding|margin|box-shadow)/.test(prop), `${path.basename(file)} .banner has no ${prop}`);
    }
  }
  const base = declsFor(read(SHARED_CSS), '.banner');
  assert.equal(base.position, 'relative', 'the overlay is placed against the banner');
  assert.equal(base.overflow, 'hidden');
});

test('the border is the only pseudo-element rule, and the only rule with content', () => {
  for (const file of [SHARED_CSS, ...SIZES.map(sizeCss)]) {
    for (const rule of rules(read(file))) {
      if (rule.selector === '*, *::before, *::after' || rule.selector === BORDER_SELECTOR) continue;
      assert.doesNotMatch(rule.selector, /::?(before|after)\b/, `${path.basename(file)}: ${rule.selector}`);
      assert.equal(rule.decls.content, undefined, `${path.basename(file)} ${rule.selector}: no content`);
    }
  }
});

test('the border overlay shows in the placeholder too: it sets no visibility or display of its own', () => {
  const d = borderDecls();
  assert.equal(d.visibility, undefined, 'inherits the banner\'s visibility');
  assert.equal((declsFor(read(SHARED_CSS), '.banner') || {}).visibility, undefined, 'and the banner is not hidden before .is-ready');
  assert.equal(d.display, undefined);
  assert.equal(d.opacity, undefined);
});

for (const size of SIZES) {
  test(`${size}: nothing but the scene is placed within 1px of an edge, so the border covers no text`, () => {
    for (const rule of rules(read(sizeCss(size)))) {
      if (rule.selector === '.banner' || rule.selector === '.scene') continue;
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const v = rule.decls[side];
        if (v === undefined) continue;
        const px = v.match(/^(-?\d+(?:\.\d+)?)px$/);
        assert.ok(px, `${rule.selector} ${side}: a px value (${v})`);
        assert.ok(Number(px[1]) >= 2, `${rule.selector} ${side}: ${v} keeps clear of the 1px border`);
      }
    }
  });
}
