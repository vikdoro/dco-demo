'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const ANIMATE_FILE = path.join(ROOT, 'src', 'shared', 'animate.js');
// Every size under test (as in layout.test.js).
const SIZES = ['300x250', '728x90', '300x600'];
const indexFile = (size) => path.join(ROOT, 'src', 'sizes', size, 'index.html');
const INDEX_FILE = indexFile('300x250');
const FRAME_NAMES = ['destination', 'offer', 'cta'];
const FROM_PROPS = ['opacity', 'x', 'y', 'scale'];
const EPS = 1e-9;

// A fake of the real GSAP 3.14.2 global, shaped as checked in Chrome:
// - `gsap` is a plain object; `gsap.timeline(vars)` is an own function returning a
//   Timeline instance.
// - Timeline methods (from, addLabel, restart, progress, kill, duration) live on the
//   prototype and use `this`. A detached real call either throws (restart) or
//   silently adds the tween to GSAP's global timeline (from). The fake throws for
//   any of them called without a Timeline as `this`, so a detached call fails here.
// - from(target, vars, position) and addLabel(name, position) return the timeline.
function fakeGsap() {
  const log = [];
  const timelines = [];
  function Timeline(vars) {
    this.vars = vars;
    this.calls = [];
    this.labels = {};
  }
  function own(self, name) {
    if (!(self instanceof Timeline)) throw new TypeError('Illegal invocation: Timeline.' + name);
  }
  Timeline.prototype.from = function (target, vars, position) {
    own(this, 'from');
    assert.equal(arguments.length, 3, 'from(target, vars, position)');
    this.calls.push({ method: 'from', target, vars, position });
    log.push('from');
    return this;
  };
  Timeline.prototype.addLabel = function (name, position) {
    own(this, 'addLabel');
    this.labels[name] = position;
    this.calls.push({ method: 'addLabel', name, position });
    log.push('addLabel:' + name);
    return this;
  };
  Timeline.prototype.restart = function () {
    own(this, 'restart');
    this.calls.push({ method: 'restart' });
    log.push('restart');
    return this;
  };
  Timeline.prototype.progress = function (value) {
    own(this, 'progress');
    this.calls.push({ method: 'progress', value });
    log.push('progress:' + value);
    return this;
  };
  Timeline.prototype.kill = function () {
    own(this, 'kill');
    this.calls.push({ method: 'kill' });
    log.push('kill');
    return this;
  };
  // Like GSAP: the end of the last child (position + duration; from tweens here
  // never repeat, which the FRAMES tests pin).
  Timeline.prototype.duration = function () {
    own(this, 'duration');
    let end = 0;
    for (const c of this.calls) {
      if (c.method === 'from') end = Math.max(end, c.position + c.vars.duration);
    }
    return end;
  };
  const gsap = {
    version: '3.14.2',
    timeline(vars) {
      log.push('timeline');
      const tl = new Timeline(vars);
      timelines.push(tl);
      return tl;
    },
  };
  return { gsap, log, timelines, Timeline };
}

// The class names of every element in a size's real markup (300x250 unless named).
function indexClasses(size = '300x250') {
  const html = fs.readFileSync(indexFile(size), 'utf8');
  const classes = new Set();
  for (const m of html.matchAll(/\bclass="([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
  }
  return classes;
}

// A fake root: querySelector('.name') returns one fake element per class (null for
// unknown classes) and records each lookup.
function fakeRoot(classes = [...indexClasses()].filter((c) => c !== 'banner')) {
  const elements = {};
  for (const c of classes) elements['.' + c] = { className: c };
  const lookups = [];
  return {
    elements,
    lookups,
    querySelector(selector) {
      lookups.push(selector);
      return Object.prototype.hasOwnProperty.call(elements, selector) ? elements[selector] : null;
    },
  };
}

function loadAnimate(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(ANIMATE_FILE, 'utf8'), context, { filename: ANIMATE_FILE });
  return context;
}

function code() {
  return fs.readFileSync(ANIMATE_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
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

function frames(context) {
  return plain(context.Banner.FRAMES);
}

// --- Code style and load ------------------------------------------------------------------

test('animate.js is a classic ES5-style script that never names gsap at load', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
  assert.doesNotMatch(source, /\bPromise\b|\basync\b|\bawait\b/);
  assert.doesNotMatch(source, /\b(document|window|dynamicContent|Enabler|TweenMax|TweenLite|TimelineMax)\b/);
  assert.doesNotMatch(source, /\.to\s*\(|\.fromTo\s*\(|\.set\s*\(/, 'from tweens only: the CSS layout is the end frame');
});

test('animate.js loads with no globals and defines only Banner', () => {
  const context = loadAnimate();
  assert.deepEqual(Object.keys(context), ['Banner']);
  const B = context.Banner;
  assert.deepEqual(Object.keys(B).sort(), ['FRAMES', 'animate', 'buildTimeline', 'replay', 'timelineDuration']);
  for (const fn of ['animate', 'buildTimeline', 'replay', 'timelineDuration']) {
    assert.equal(typeof B[fn], 'function', fn);
  }
});

test('animate.js keeps properties already on an existing Banner', () => {
  const existing = { readOffer() {}, preloadImage() {} };
  const context = loadAnimate({ Banner: existing });
  assert.equal(context.Banner, existing);
  assert.equal(typeof existing.readOffer, 'function');
  assert.equal(typeof existing.preloadImage, 'function');
  assert.ok(Array.isArray(existing.FRAMES));
});

// --- Banner.FRAMES: the frame timings as data ----------------------------------------------

test('FRAMES: three frames in order, destination, offer, cta, starting at 0 with rising starts', () => {
  const f = frames(loadAnimate());
  assert.deepEqual(f.map((fr) => fr.name), FRAME_NAMES);
  assert.equal(f[0].start, 0);
  for (let i = 1; i < f.length; i++) assert.ok(f[i].start > f[i - 1].start, `${f[i].name} starts after ${f[i - 1].name}`);
  for (const fr of f) {
    assert.deepEqual(Object.keys(fr).sort(), ['name', 'start', 'tweens']);
    assert.ok(Array.isArray(fr.tweens) && fr.tweens.length >= 1, `${fr.name} has tweens`);
  }
});

test('FRAMES: the snappier timeline, the offer frame at about 2.5 s and the CTA frame at about 5 s', () => {
  const f = frames(loadAnimate());
  const start = (name) => f.find((fr) => fr.name === name).start;
  assert.ok(Math.abs(start('offer') - 2.5) < 0.15, `offer starts at ${start('offer')} s, about 2.5 s`);
  assert.ok(Math.abs(start('cta') - 5) < 0.15, `cta starts at ${start('cta')} s, about 5 s`);
});

test('FRAMES: every tween is a from tween on one class selector with a duration and an ease', () => {
  for (const fr of frames(loadAnimate())) {
    for (const t of fr.tweens) {
      const where = `${fr.name} ${t.target}`;
      assert.deepEqual(Object.keys(t).sort(), ['at', 'duration', 'ease', 'from', 'target'], where);
      assert.match(t.target, /^\.[a-z][a-z0-9-]*$/, `${where}: a single class selector`);
      assert.ok(typeof t.at === 'number' && t.at >= 0, `${where}: at >= 0`);
      assert.ok(typeof t.duration === 'number' && t.duration > 0 && t.duration <= 4, `${where}: 0 < duration <= 4`);
      assert.ok(typeof t.ease === 'string' && t.ease !== '', `${where}: ease`);
      assert.ok(t.from && typeof t.from === 'object', `${where}: from vars`);
      const props = Object.keys(t.from);
      assert.ok(props.length >= 1, `${where}: animates something`);
      for (const p of props) {
        assert.ok(FROM_PROPS.includes(p), `${where}: "${p}" is one of ${FROM_PROPS.join(', ')} (no repeat, yoyo, delay or callbacks)`);
        assert.equal(typeof t.from[p], 'number', `${where}: ${p} is a number`);
      }
    }
  }
});

test('FRAMES: frame 1 shows the scene and route, frame 2 the price, period and badge, frame 3 the CTA', () => {
  const f = frames(loadAnimate());
  const targets = (fr) => fr.tweens.map((t) => t.target);
  for (const sel of ['.scene', '.route']) assert.ok(targets(f[0]).includes(sel), `destination animates ${sel}`);
  for (const sel of ['.price', '.period', '.badge']) assert.ok(targets(f[1]).includes(sel), `offer animates ${sel}`);
  assert.ok(targets(f[2]).includes('.cta'), 'cta animates .cta');
  const seen = new Map();
  f.forEach((fr, i) => {
    for (const sel of targets(fr)) {
      assert.ok(!seen.has(sel) || seen.get(sel) === i, `${sel} is animated in one frame only`);
      seen.set(sel, i);
    }
  });
  assert.ok(!targets(f[0]).includes('.cta') && !targets(f[1]).includes('.cta'), 'the CTA arrives in frame 3');
});

test('FRAMES: a frame\'s tweens end by the next frame\'s start, and the CTA tween ends last', () => {
  const f = frames(loadAnimate());
  for (let i = 0; i < f.length - 1; i++) {
    for (const t of f[i].tweens) {
      assert.ok(f[i].start + t.at + t.duration <= f[i + 1].start + EPS, `${f[i].name} ${t.target} ends by ${f[i + 1].name}`);
    }
  }
  const all = f.flatMap((fr) => fr.tweens.map((t) => ({ target: t.target, end: fr.start + t.at + t.duration })));
  const last = Math.max(...all.map((t) => t.end));
  const enders = all.filter((t) => Math.abs(t.end - last) < EPS).map((t) => t.target);
  assert.deepEqual(enders, ['.cta'], 'the timeline ends on the CTA');
});

test('FRAMES: the badge fades and slides in from the right after the price, ending well before the CTA frame', () => {
  const f = frames(loadAnimate());
  const offer = f.find((fr) => fr.name === 'offer');
  const badge = offer.tweens.filter((t) => t.target === '.badge');
  assert.equal(badge.length, 1, 'one .badge tween');
  const t = badge[0];
  const price = offer.tweens.find((p) => p.target === '.price');
  assert.ok(t.at > price.at, 'starts after the price');
  assert.deepEqual(t.from, { opacity: 0, x: 16 }, 'from opacity 0, 16 px to the right');
  const cta = f.find((fr) => fr.name === 'cta');
  assert.ok(offer.start + t.at + t.duration <= cta.start - 1, 'ends at least 1 s before the CTA frame');
});

test('FRAMES: no tween targets the logo: it is already on screen in the placeholder, so a from tween would blink it out at reveal', () => {
  for (const fr of frames(loadAnimate())) {
    for (const t of fr.tweens) assert.notEqual(t.target, '.logo', `${fr.name} animates .logo`);
  }
});

test('FRAMES: every target exists in every size\'s markup', () => {
  for (const size of SIZES) {
    const classes = indexClasses(size);
    for (const fr of frames(loadAnimate())) {
      for (const t of fr.tweens) assert.ok(classes.has(t.target.slice(1)), `${size}: ${t.target} is in index.html`);
    }
  }
});

// --- Banner.timelineDuration: the total -----------------------------------------------------

test('timelineDuration: the real FRAMES total is under 15 s (about 5.6 s, the snappier timeline)', () => {
  const B = loadAnimate().Banner;
  const total = B.timelineDuration(B.FRAMES);
  assert.equal(typeof total, 'number');
  assert.ok(total < 15, `total ${total} s is under 15 s`);
  assert.ok(Math.abs(total - 5.6) < 0.15, `total ${total} s is about 5.6 s`);
});

test('timelineDuration: the latest frame.start + at + duration; 0 for no frames', () => {
  const B = loadAnimate().Banner;
  assert.equal(B.timelineDuration([]), 0);
  const total = B.timelineDuration([
    { name: 'a', start: 0, tweens: [{ target: '.x', at: 0.5, duration: 4, from: { opacity: 0 }, ease: 'none' }] },
    { name: 'b', start: 2, tweens: [{ target: '.y', at: 1, duration: 0.5, from: { opacity: 0 }, ease: 'none' }] },
    { name: 'c', start: 3, tweens: [] },
  ]);
  assert.ok(Math.abs(total - 4.5) < EPS, `got ${total}`);
});

test('timelineDuration: frames must be an array', () => {
  const B = loadAnimate().Banner;
  for (const bad of [undefined, null, {}, 'x']) assertTypeError(() => B.timelineDuration(bad), 'frames');
});

// --- Banner.buildTimeline(gsap, root, frames) ----------------------------------------------

test('buildTimeline: one timeline, a label per frame, then each frame\'s from tweens, in data order', () => {
  const context = loadAnimate();
  const B = context.Banner;
  const g = fakeGsap();
  const root = fakeRoot();
  const tl = B.buildTimeline(g.gsap, root, B.FRAMES);
  assert.equal(g.timelines.length, 1);
  assert.equal(tl, g.timelines[0], 'returns the timeline');
  const expected = [];
  for (const fr of frames(context)) {
    expected.push('addLabel:' + fr.name);
    for (let i = 0; i < fr.tweens.length; i++) expected.push('from');
  }
  assert.deepEqual(g.log, ['timeline', ...expected]);
});

test('buildTimeline: labels at frame starts; from(element, {...from, duration, ease}, start + at)', () => {
  const context = loadAnimate();
  const B = context.Banner;
  const g = fakeGsap();
  const root = fakeRoot();
  const tl = B.buildTimeline(g.gsap, root, B.FRAMES);
  const f = frames(context);
  const labels = tl.calls.filter((c) => c.method === 'addLabel').map((c) => [c.name, c.position]);
  assert.deepEqual(labels, f.map((fr) => [fr.name, fr.start]));
  const froms = tl.calls.filter((c) => c.method === 'from');
  const tweens = f.flatMap((fr) => fr.tweens.map((t) => ({ fr, t })));
  assert.equal(froms.length, tweens.length);
  froms.forEach((c, i) => {
    const { fr, t } = tweens[i];
    assert.equal(c.target, root.elements[t.target], `${t.target}: the element from root.querySelector`);
    assert.deepEqual(plain(c.vars), { ...t.from, duration: t.duration, ease: t.ease });
    assert.ok(Math.abs(c.position - (fr.start + t.at)) < EPS, `${t.target} at ${fr.start + t.at}`);
  });
});

test('buildTimeline: the timeline it builds is under 15 s and as long as timelineDuration says', () => {
  const B = loadAnimate().Banner;
  const g = fakeGsap();
  const tl = B.buildTimeline(g.gsap, fakeRoot(), B.FRAMES);
  const built = tl.duration();
  assert.ok(built < 15, `built timeline ${built} s is under 15 s`);
  assert.ok(Math.abs(built - B.timelineDuration(B.FRAMES)) < EPS);
});

test('buildTimeline: copies the vars, never mutates FRAMES, and makes no other calls', () => {
  const context = loadAnimate();
  const B = context.Banner;
  const before = frames(context);
  const g = fakeGsap();
  const tl = B.buildTimeline(g.gsap, fakeRoot(), B.FRAMES);
  assert.deepEqual(frames(context), before, 'FRAMES unchanged');
  const froms = tl.calls.filter((c) => c.method === 'from');
  const sources = B.FRAMES.flatMap((fr) => fr.tweens.map((t) => t.from));
  froms.forEach((c, i) => assert.notEqual(c.vars, sources[i], 'a fresh vars object (GSAP writes into vars)'));
  assert.deepEqual(tl.calls.filter((c) => !['from', 'addLabel'].includes(c.method)), [], 'no play/restart/progress/kill');
});

test('buildTimeline: a target missing from the root is skipped, not passed to GSAP', () => {
  const B = loadAnimate().Banner;
  const g = fakeGsap();
  const root = fakeRoot(['scene', 'price', 'cta']);
  const tl = B.buildTimeline(g.gsap, root, [
    { name: 'a', start: 0, tweens: [
      { target: '.scene', at: 0, duration: 1, from: { opacity: 0 }, ease: 'none' },
      { target: '.route', at: 0, duration: 1, from: { opacity: 0 }, ease: 'none' },
    ] },
    { name: 'b', start: 2, tweens: [{ target: '.price', at: 0.5, duration: 1, from: { x: -16 }, ease: 'none' }] },
  ]);
  assert.deepEqual(root.lookups, ['.scene', '.route', '.price']);
  const froms = tl.calls.filter((c) => c.method === 'from');
  assert.deepEqual(froms.map((c) => c.target), [root.elements['.scene'], root.elements['.price']]);
  assert.equal(froms[1].position, 2.5);
  for (const c of froms) assert.notEqual(c.target, null);
});

test('buildTimeline: TypeErrors for a bad gsap, root or frames, with no calls made', () => {
  const B = loadAnimate().Banner;
  const g = fakeGsap();
  const root = fakeRoot();
  for (const bad of [undefined, null, {}, { timeline: 1 }]) assertTypeError(() => B.buildTimeline(bad, root, B.FRAMES), 'gsap');
  for (const bad of [undefined, null, {}, { querySelector: 1 }]) assertTypeError(() => B.buildTimeline(g.gsap, bad, B.FRAMES), 'root');
  for (const bad of [undefined, null, {}]) assertTypeError(() => B.buildTimeline(g.gsap, root, bad), 'frames');
  assert.deepEqual(g.log, []);
  assert.deepEqual(root.lookups, []);
});

// --- Banner.animate(root) and Banner.replay() -----------------------------------------------

test('animate: with gsap missing, returns false, touches nothing and does not throw (static end frame)', () => {
  const context = loadAnimate();
  const root = fakeRoot();
  assert.equal(context.Banner.animate(root), false);
  assert.deepEqual(root.lookups, []);
  context.gsap = null;
  assert.equal(context.Banner.animate(root), false);
  context.gsap = { version: 'x' };
  assert.equal(context.Banner.animate(root), false, 'a gsap without timeline is ignored');
  assert.deepEqual(root.lookups, []);
  assert.equal(context.Banner.replay(), false, 'nothing to replay');
});

test('animate: reads gsap and Banner.FRAMES at call time and builds one timeline from them', () => {
  const context = loadAnimate();
  const g = fakeGsap();
  context.gsap = g.gsap;
  const custom = [{ name: 'only', start: 0, tweens: [{ target: '.cta', at: 0, duration: 1, from: { opacity: 0 }, ease: 'none' }] }];
  context.Banner.FRAMES = custom;
  const root = fakeRoot();
  assert.equal(context.Banner.animate(root), true);
  assert.equal(g.timelines.length, 1);
  assert.deepEqual(g.log, ['timeline', 'addLabel:only', 'from']);
  assert.deepEqual(root.lookups, ['.cta']);
});

test('animate: the real FRAMES build a timeline under 15 s', () => {
  const context = loadAnimate();
  const g = fakeGsap();
  context.gsap = g.gsap;
  assert.equal(context.Banner.animate(fakeRoot()), true);
  assert.equal(g.timelines.length, 1);
  assert.ok(g.timelines[0].duration() < 15);
});

test('animate: a bad root is a TypeError naming root', () => {
  const context = loadAnimate();
  const g = fakeGsap();
  context.gsap = g.gsap;
  assertTypeError(() => context.Banner.animate(null), 'root');
});

test('replay: restarts the current timeline as a method call', () => {
  const context = loadAnimate();
  const g = fakeGsap();
  context.gsap = g.gsap;
  assert.equal(context.Banner.replay(), false, 'nothing before animate');
  context.Banner.animate(fakeRoot());
  const tl = g.timelines[0];
  assert.equal(context.Banner.replay(), true);
  assert.equal(context.Banner.replay(), true);
  assert.deepEqual(tl.calls.filter((c) => c.method === 'restart').length, 2);
});

test('animate twice: the first timeline is sent to its end and killed before the second is built', () => {
  const context = loadAnimate();
  const g = fakeGsap();
  context.gsap = g.gsap;
  context.Banner.animate(fakeRoot());
  const first = g.timelines[0];
  g.log.length = 0;
  assert.equal(context.Banner.animate(fakeRoot()), true);
  assert.equal(g.timelines.length, 2);
  assert.deepEqual(g.log.slice(0, 3), ['progress:1', 'kill', 'timeline']);
  assert.deepEqual(first.calls.slice(-2).map((c) => c.method), ['progress', 'kill']);
  context.Banner.replay();
  assert.equal(g.timelines[1].calls.filter((c) => c.method === 'restart').length, 1, 'replay restarts the new one');
  assert.equal(first.calls.filter((c) => c.method === 'restart').length, 0);
});
