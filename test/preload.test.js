'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PRELOAD_FILE = path.join(ROOT, 'src', 'shared', 'preload.js');
const URL = 'images/rome.svg';

// A fake browser Image: `new Image()` gives an object whose onload/onerror are
// plain properties, called with an event-like argument and the image as `this`,
// and whose `src` is an accessor (setting it starts the request). It logs the
// order of assignments so "handlers before src" can be checked.
function fakeImages() {
  const instances = [];
  function Image() {
    const log = [];
    let src = '';
    let onload = null;
    let onerror = null;
    this.log = log;
    this.syncOnSrc = Image.nextSyncOnSrc || null;
    Image.nextSyncOnSrc = null;
    Object.defineProperty(this, 'onload', {
      configurable: true,
      get: () => onload,
      set: (v) => {
        log.push('onload=' + (typeof v === 'function' ? 'fn' : String(v)));
        onload = v;
      },
    });
    Object.defineProperty(this, 'onerror', {
      configurable: true,
      get: () => onerror,
      set: (v) => {
        log.push('onerror=' + (typeof v === 'function' ? 'fn' : String(v)));
        onerror = v;
      },
    });
    Object.defineProperty(this, 'src', {
      configurable: true,
      get: () => src,
      set: (v) => {
        log.push('src');
        src = String(v);
        // A cached image in a fake that fires during the assignment.
        if (this.syncOnSrc) this.fire(this.syncOnSrc);
      },
    });
    instances.push(this);
  }
  Image.prototype.fire = function (type) {
    const handler = type === 'load' ? this.onload : this.onerror;
    if (typeof handler === 'function') handler.call(this, { type, target: this });
  };
  Image.nextSyncOnSrc = null;
  return { Image, instances };
}

// Fake timers shaped like the browser's: setTimeout returns a numeric id,
// clearTimeout takes it (undefined is harmless), tick(ms) advances the clock.
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map();
  const calls = { set: [], clear: [] };
  function setTimeout(fn, ms) {
    const id = nextId++;
    calls.set.push({ id, ms });
    pending.set(id, { fn, at: now + (Number(ms) || 0) });
    return id;
  }
  function clearTimeout(id) {
    calls.clear.push(id);
    pending.delete(id);
  }
  function tick(ms) {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of pending) {
        if (t.at <= end && (next === null || t.at < next[1].at || (t.at === next[1].at && id < next[0]))) {
          next = [id, t];
        }
      }
      if (next === null) break;
      pending.delete(next[0]);
      now = next[1].at;
      next[1].fn();
    }
    now = end;
  }
  return { setTimeout, clearTimeout, tick, pending, calls };
}

// Runs preload.js as a classic browser script in a context holding only `globals`.
function loadPreload(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(PRELOAD_FILE, 'utf8'), context, { filename: PRELOAD_FILE });
  return context;
}

// A context with fake Image and timers installed (after load, to prove call-time reads).
function setup() {
  const context = loadPreload();
  const images = fakeImages();
  const timers = fakeTimers();
  context.Image = images.Image;
  context.setTimeout = timers.setTimeout;
  context.clearTimeout = timers.clearTimeout;
  const calls = [];
  const done = function () {
    calls.push(Array.prototype.slice.call(arguments));
  };
  return { context, Banner: context.Banner, images, timers, calls, done };
}

function code() {
  return fs.readFileSync(PRELOAD_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

function assertTypeError(fn, word) {
  assert.throws(fn, (err) => {
    assert.equal(err && err.name, 'TypeError', `throws a TypeError, got ${err && err.name}`);
    assert.match(String(err.message), new RegExp(word), `message names ${word}`);
    return true;
  });
}

test('preload.js is a classic ES5-style script with no module syntax and no Promise', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
  assert.doesNotMatch(source, /\bPromise\b|\basync\b|\bawait\b/, 'callbacks, not promises');
  assert.doesNotMatch(source, /\b(document|window|dynamicContent|Enabler)\b/);
});

test('preload.js loads with no browser globals and defines only Banner', () => {
  const context = loadPreload();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(context.Banner.IMAGE_TIMEOUT_MS, 3000);
  assert.equal(typeof context.Banner.preloadImage, 'function');
});

test('preload.js keeps properties already on an existing Banner', () => {
  const existing = { readOffer() {}, exit() {} };
  const context = loadPreload({ Banner: existing });
  assert.equal(context.Banner, existing);
  assert.equal(typeof existing.readOffer, 'function');
  assert.equal(typeof existing.exit, 'function');
  assert.equal(typeof existing.preloadImage, 'function');
});

test('load: one Image, handlers set before src, one timer, done(true, "load") exactly once', () => {
  const s = setup();
  const result = s.Banner.preloadImage(URL, 3000, s.done);
  assert.equal(result, undefined);
  assert.equal(s.images.instances.length, 1, 'one Image');
  const img = s.images.instances[0];
  assert.equal(img.src, URL);
  const srcAt = img.log.indexOf('src');
  assert.ok(srcAt > img.log.indexOf('onload=fn') && img.log.indexOf('onload=fn') >= 0, 'onload set before src');
  assert.ok(srcAt > img.log.indexOf('onerror=fn') && img.log.indexOf('onerror=fn') >= 0, 'onerror set before src');
  assert.deepEqual(s.timers.calls.set.map((c) => c.ms), [3000], 'one timer at timeoutMs');
  assert.ok(img.log.indexOf('src') === img.log.length - 1, 'src is the last assignment before the request');
  assert.deepEqual(s.calls, [], 'done is not called synchronously');

  img.fire('load');
  assert.deepEqual(s.calls, [[true, 'load']]);
  assert.deepEqual(s.timers.calls.clear, [s.timers.calls.set[0].id], 'the timer is cleared');
  assert.equal(s.timers.pending.size, 0);
  assert.equal(img.onload, null, 'onload detached');
  assert.equal(img.onerror, null, 'onerror detached');

  img.fire('error');
  img.fire('load');
  s.timers.tick(10000);
  assert.deepEqual(s.calls, [[true, 'load']], 'still exactly once');
});

test('the timer is started before src is set', () => {
  const s = setup();
  let timersAtSrc = null;
  const realSet = s.timers.setTimeout;
  s.context.Image = function () {
    const img = new s.images.Image();
    Object.defineProperty(img, 'src', {
      set: () => {
        timersAtSrc = s.timers.calls.set.length;
      },
      get: () => '',
    });
    return img;
  };
  s.context.setTimeout = realSet;
  s.Banner.preloadImage(URL, 3000, s.done);
  assert.equal(timersAtSrc, 1, 'setTimeout was called before the src assignment');
});

test('error: done(false, "error") exactly once and the timer is cleared', () => {
  const s = setup();
  s.Banner.preloadImage(URL, 3000, s.done);
  const img = s.images.instances[0];
  img.fire('error');
  assert.deepEqual(s.calls, [[false, 'error']]);
  assert.deepEqual(s.timers.calls.clear, [s.timers.calls.set[0].id]);
  assert.equal(s.timers.pending.size, 0);
  assert.equal(img.onload, null);
  assert.equal(img.onerror, null);
  img.fire('load');
  s.timers.tick(10000);
  assert.deepEqual(s.calls, [[false, 'error']]);
});

test('timeout: nothing before timeoutMs, then done(false, "timeout") exactly once; a late load is ignored', () => {
  const s = setup();
  s.Banner.preloadImage(URL, 3000, s.done);
  const img = s.images.instances[0];
  s.timers.tick(2999);
  assert.deepEqual(s.calls, []);
  s.timers.tick(1);
  assert.deepEqual(s.calls, [[false, 'timeout']]);
  assert.equal(img.onload, null, 'onload detached on timeout');
  assert.equal(img.onerror, null, 'onerror detached on timeout');
  img.fire('load');
  img.fire('error');
  s.timers.tick(10000);
  assert.deepEqual(s.calls, [[false, 'timeout']]);
});

test('timeoutMs is used as given', () => {
  const s = setup();
  s.Banner.preloadImage(URL, 250, s.done);
  assert.deepEqual(s.timers.calls.set.map((c) => c.ms), [250]);
  s.timers.tick(249);
  assert.deepEqual(s.calls, []);
  s.timers.tick(1);
  assert.deepEqual(s.calls, [[false, 'timeout']]);
});

test('a load fired during the src assignment (cached image) calls done once and leaves no timer', () => {
  const s = setup();
  s.images.Image.nextSyncOnSrc = 'load';
  s.Banner.preloadImage(URL, 3000, s.done);
  assert.deepEqual(s.calls, [[true, 'load']]);
  assert.equal(s.timers.pending.size, 0, 'no pending timer');
  s.timers.tick(10000);
  assert.deepEqual(s.calls, [[true, 'load']]);
});

test('an error fired during the src assignment calls done once and leaves no timer', () => {
  const s = setup();
  s.images.Image.nextSyncOnSrc = 'error';
  s.Banner.preloadImage(URL, 3000, s.done);
  assert.deepEqual(s.calls, [[false, 'error']]);
  assert.equal(s.timers.pending.size, 0);
  s.timers.tick(10000);
  assert.deepEqual(s.calls, [[false, 'error']]);
});

test('the URL is set exactly as given, not trimmed', () => {
  const s = setup();
  s.Banner.preloadImage(' images/rome.svg ', 3000, s.done);
  assert.equal(s.images.instances[0].src, ' images/rome.svg ');
});

test('a blank URL creates no Image and calls done(false, "error") once, asynchronously', () => {
  for (const url of ['', '   ']) {
    const s = setup();
    s.Banner.preloadImage(url, 3000, s.done);
    assert.equal(s.images.instances.length, 0, `no Image for ${JSON.stringify(url)}`);
    assert.deepEqual(s.calls, [], 'not synchronous');
    s.timers.tick(0);
    assert.deepEqual(s.calls, [[false, 'error']]);
    s.timers.tick(10000);
    assert.deepEqual(s.calls, [[false, 'error']]);
  }
});

test('bad arguments throw TypeErrors before any Image or timer is created', () => {
  const s = setup();
  for (const url of [undefined, null, 42, {}, ['x']]) {
    assertTypeError(() => s.Banner.preloadImage(url, 3000, s.done), 'url');
  }
  for (const ms of [undefined, null, 0, -1, NaN, Infinity, -Infinity, '3000', {}]) {
    assertTypeError(() => s.Banner.preloadImage(URL, ms, s.done), 'timeoutMs');
  }
  for (const done of [undefined, null, 'fn', {}]) {
    assertTypeError(() => s.Banner.preloadImage(URL, 3000, done), 'done');
  }
  assertTypeError(() => s.Banner.preloadImage(42, 0, null), 'url');
  assertTypeError(() => s.Banner.preloadImage(URL, 0, null), 'timeoutMs');
  assert.equal(s.images.instances.length, 0);
  assert.equal(s.timers.calls.set.length, 0);
  assert.deepEqual(s.calls, []);
});

test('Image, setTimeout and clearTimeout are read at call time', () => {
  const s = setup();
  s.Banner.preloadImage(URL, 3000, s.done);
  const second = fakeImages();
  const timers2 = fakeTimers();
  s.context.Image = second.Image;
  s.context.setTimeout = timers2.setTimeout;
  s.context.clearTimeout = timers2.clearTimeout;
  const calls2 = [];
  s.Banner.preloadImage('images/other.svg', 1000, (ok, reason) => calls2.push([ok, reason]));
  assert.equal(second.instances.length, 1, 'the replaced Image is used');
  assert.equal(timers2.calls.set.length, 1, 'the replaced setTimeout is used');
  second.instances[0].fire('load');
  assert.deepEqual(timers2.calls.clear, [timers2.calls.set[0].id], 'the replaced clearTimeout is used');
  assert.deepEqual(calls2, [[true, 'load']]);
});

test('if done throws, the error propagates and done is never called again', () => {
  const s = setup();
  let count = 0;
  s.Banner.preloadImage(URL, 3000, () => {
    count += 1;
    throw new Error('boom');
  });
  const img = s.images.instances[0];
  assert.throws(() => img.fire('load'), /boom/);
  assert.equal(count, 1);
  s.timers.tick(10000);
  img.fire('error');
  assert.equal(count, 1);
});

test('two preloads in flight are independent', () => {
  const s = setup();
  const a = [];
  const b = [];
  s.Banner.preloadImage('images/a.svg', 3000, (ok, r) => a.push([ok, r]));
  s.Banner.preloadImage('images/b.svg', 5000, (ok, r) => b.push([ok, r]));
  assert.equal(s.images.instances.length, 2);
  s.images.instances[1].fire('load');
  assert.deepEqual(b, [[true, 'load']]);
  assert.deepEqual(a, []);
  s.timers.tick(3000);
  assert.deepEqual(a, [[false, 'timeout']]);
  s.timers.tick(10000);
  assert.deepEqual(b, [[true, 'load']]);
  assert.deepEqual(a, [[false, 'timeout']]);
});

test('setTimeout and clearTimeout are called directly, not as methods (a browser throws "Illegal invocation" otherwise)', () => {
  const s = setup();
  const guard = (fn) =>
    function () {
      // A bare call has `this` undefined (strict) or the global object; a method
      // call on another object, as in `timers.set(...)`, has that object.
      if (this !== undefined && this !== globalThis) {
        throw new TypeError('Illegal invocation');
      }
      return fn.apply(undefined, arguments);
    };
  s.context.setTimeout = guard(s.timers.setTimeout);
  s.context.clearTimeout = guard(s.timers.clearTimeout);

  s.Banner.preloadImage(URL, 3000, s.done);
  s.images.instances[0].fire('load');
  assert.deepEqual(s.calls, [[true, 'load']]);

  s.Banner.preloadImage('images/b.svg', 3000, s.done);
  s.timers.tick(3000);
  assert.deepEqual(s.calls, [[true, 'load'], [false, 'timeout']]);

  s.Banner.preloadImage('   ', 3000, s.done);
  s.timers.tick(0);
  assert.deepEqual(s.calls[2], [false, 'error']);
});
