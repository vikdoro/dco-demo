'use strict';

// Milestone 4, feature 1: on phones (600 px and narrower) the banner stage shows above the
// controls; the DOM (and so tab) order and the desktop layout stay as they are.
// Spec: docs/milestones/04-package-and-publish/01-phone-layout-banner-first.md
//
// demo/demo.css is read through a small model of what a browser does with it, for the handful of
// properties that decide the order and spacing of <main>'s sections:
// - the cascade: top-level rules and rules inside a matching @media (max-width / min-width) block,
//   later rules winning (every selector involved is one class, so specificity is equal);
// - `order` only reorders the children of a flex or grid container, stably, and
//   `flex-direction: column-reverse` reverses them; a row flex puts them side by side;
// - vertical margins between siblings collapse (the larger wins) in block flow, but add up in a
//   flex or grid container.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML_FILE = path.join(ROOT, 'demo', 'index.html');
const STYLE_FILE = path.join(ROOT, 'demo', 'demo.css');

const PHONE = [320, 375, 414, 600];
const DESKTOP = [601, 768, 1280];

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseDeclarations(body) {
  const out = [];
  for (const part of body.split(';')) {
    const i = part.indexOf(':');
    if (i === -1) {
      continue;
    }
    const name = part.slice(0, i).trim().toLowerCase();
    const value = part.slice(i + 1).trim().replace(/\s*!important$/i, '');
    if (name !== '') {
      out.push([name, value]);
    }
  }
  return out;
}

// Returns [{ media: string | null, selectors: [string], declarations: [[name, value]] }] in source order.
function parseRules(css, media = null) {
  const rules = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) {
      break;
    }
    const prelude = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') {
        depth += 1;
      } else if (css[j] === '}') {
        depth -= 1;
      }
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (prelude.startsWith('@media')) {
      rules.push(...parseRules(body, prelude.slice('@media'.length).trim()));
    } else if (!prelude.startsWith('@')) {
      rules.push({ media, selectors: prelude.split(',').map((s) => s.trim()), declarations: parseDeclarations(body) });
    }
    i = j;
  }
  return rules;
}

// Only the media features demo.css can sensibly use for this; anything else is a test failure.
function mediaMatches(media, width) {
  if (media === null) {
    return true;
  }
  const m = /^(?:screen and |only screen and )?\((max|min)-width:\s*(\d+)px\)$/.exec(media);
  assert.ok(m, `the model only understands (max-width: Npx) / (min-width: Npx) media queries, got "${media}"`);
  const limit = Number(m[2]);
  return m[1] === 'max' ? width <= limit : width >= limit;
}

function sides(value) {
  const parts = value.split(/\s+/);
  const top = parts[0];
  const bottom = parts.length >= 3 ? parts[2] : parts[0];
  return { top, bottom };
}

// Computed values (as written) of the properties the model needs, for one class at one viewport width.
function computed(rules, className, width) {
  const out = { display: 'block', 'flex-direction': 'row', order: '0', 'margin-top': '0', 'margin-bottom': '0' };
  for (const rule of rules) {
    if (!rule.selectors.includes(className) || !mediaMatches(rule.media, width)) {
      continue;
    }
    for (const [name, value] of rule.declarations) {
      if (name === 'margin') {
        const s = sides(value);
        out['margin-top'] = s.top;
        out['margin-bottom'] = s.bottom;
      } else if (name === 'margin-block') {
        const parts = value.split(/\s+/);
        out['margin-top'] = parts[0];
        out['margin-bottom'] = parts[1] || parts[0];
      } else if (name in out) {
        out[name] = value;
      }
    }
  }
  return out;
}

function px(value) {
  if (value === '0' || value === 'auto') {
    return 0;
  }
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
  assert.ok(m, `margins in px, got "${value}"`);
  return Number(m[1]);
}

// <main>'s top-level sections, in DOM order: [{ id, className }].
function mainSections(html) {
  const main = /<main class="page-main">([\s\S]*)<\/main>/.exec(html);
  assert.ok(main, 'a <main class="page-main">');
  const out = [];
  let depth = 0;
  for (const m of main[1].matchAll(/<(\/?)section\b([^>]*)>/g)) {
    if (m[1] === '/') {
      depth -= 1;
      continue;
    }
    if (depth === 0) {
      const id = /\bid="([^"]*)"/.exec(m[2]);
      const cls = /\bclass="([^"]*)"/.exec(m[2]);
      out.push({ id: id ? id[1] : null, className: cls ? '.' + cls[1].split(/\s+/)[0] : null });
    }
    depth += 1;
  }
  return out;
}

// What a browser lays out for <main> at this viewport width, with every section shown (the
// script unhides the controls, the problem list and the feed row once the page has started).
function layout(width) {
  const rules = parseRules(stripComments(read(STYLE_FILE)));
  const main = computed(rules, '.page-main', width);
  const sections = mainSections(read(HTML_FILE)).map((s, index) => ({ ...s, index, style: computed(rules, s.className, width) }));
  const isContainer = /^(inline-)?(flex|grid)$/.test(main.display);
  const stacked = !/^(inline-)?flex$/.test(main.display) || /^column(-reverse)?$/.test(main['flex-direction']);
  let visual = sections.slice();
  if (isContainer) {
    visual.sort((a, b) => Number(a.style.order) - Number(b.style.order) || a.index - b.index);
    if (/^(inline-)?flex$/.test(main.display) && main['flex-direction'] === 'column-reverse') {
      visual.reverse();
    }
  }
  const gaps = [];
  for (let k = 1; k < visual.length; k++) {
    const above = px(visual[k - 1].style['margin-bottom']);
    const below = px(visual[k].style['margin-top']);
    gaps.push(isContainer ? above + below : Math.max(above, below));
  }
  return { main, stacked, order: visual.map((s) => s.className), gaps, sections };
}

test('demo/index.html: <main> keeps its sections in DOM order controls, stage, problems, feed row (tab order unchanged)', () => {
  assert.deepEqual(mainSections(read(HTML_FILE)), [
    { id: 'demo-controls', className: '.controls' },
    { id: null, className: '.stage' },
    { id: 'problems', className: '.problems' },
    { id: 'feed-row', className: '.feed' },
  ]);
});

test('phone order: up to 600 px wide the stage shows first, then the controls, the problem list and the feed row', () => {
  for (const width of PHONE) {
    const l = layout(width);
    assert.ok(l.stacked, `${width} px: the sections stay stacked in one column`);
    assert.deepEqual(l.order, ['.stage', '.controls', '.problems', '.feed'], `${width} px`);
  }
});

test('phone order: from 601 px up the order is the DOM order, controls first', () => {
  for (const width of DESKTOP) {
    const l = layout(width);
    assert.ok(l.stacked, `${width} px: stacked`);
    assert.deepEqual(l.order, ['.controls', '.stage', '.problems', '.feed'], `${width} px`);
  }
});

test('phone order: 16 px between every pair of sections, on phones and on desktop', () => {
  for (const width of [...PHONE, ...DESKTOP]) {
    assert.deepEqual(layout(width).gaps, [16, 16, 16], `${width} px: ${layout(width).order.join(' > ')}`);
  }
});

test('phone order: the desktop rules are untouched (block <main>, no order, controls 16 px above the stage)', () => {
  const rules = parseRules(stripComments(read(STYLE_FILE)));
  const topLevel = rules.filter((r) => r.media === null);
  for (const rule of topLevel) {
    for (const [name] of rule.declarations) {
      assert.notEqual(name, 'order', `${rule.selectors.join(', ')}: no order outside the phone query`);
    }
    if (rule.selectors.includes('.page-main')) {
      assert.ok(!rule.declarations.some(([name]) => name === 'display' || name === 'flex-direction'), '.page-main stays a block outside the phone query');
    }
  }
  for (const width of DESKTOP) {
    const l = layout(width);
    assert.equal(l.main.display, 'block', `${width} px`);
    const byClass = Object.fromEntries(l.sections.map((s) => [s.className, s.style]));
    assert.equal(px(byClass['.controls']['margin-bottom']), 16, `${width} px: controls keep their 16 px bottom margin`);
    assert.equal(px(byClass['.stage']['margin-top']) + px(byClass['.stage']['margin-bottom']), 0, `${width} px: the stage has no vertical margin`);
  }
});

test('phone order: demo.css still has exactly one @media block, the (max-width: 600px) one, and only the stage gets an order', () => {
  const css = stripComments(read(STYLE_FILE));
  assert.deepEqual(css.match(/@media[^{]*/g).map((s) => s.trim()), ['@media (max-width: 600px)']);
  const phoneRules = parseRules(css).filter((r) => r.media !== null);
  const ordered = phoneRules.filter((r) => r.declarations.some(([name]) => name === 'order'));
  assert.deepEqual(ordered.map((r) => r.selectors), [['.stage']], 'one order declaration, on .stage alone');
});

// --- the model itself, against what Chrome does with small hand-made inputs ---

test('model: the cascade follows the media boundary at 600 px and reads the margin shorthand', () => {
  const rules = parseRules(`
    .m { display: block; }
    .a { margin-bottom: 16px; }
    .b { order: -1; margin: 0 0 16px; }
    .c { margin-top: 16px; }
    @media (max-width: 600px) { .m { display: flex; flex-direction: column; } }
  `);
  assert.equal(computed(rules, '.m', 600).display, 'flex');
  assert.equal(computed(rules, '.m', 601).display, 'block');
  assert.equal(computed(rules, '.b', 601)['margin-bottom'], '16px', 'margin shorthand, three values');
  assert.equal(computed(rules, '.b', 601)['margin-top'], '0');
  assert.throws(() => mediaMatches('(orientation: portrait)', 375), /only understands/);
  assert.equal(mediaMatches('(max-width: 600px)', 600), true);
  assert.equal(mediaMatches('(max-width: 600px)', 601), false);
});
