'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const EXIT_FILE = path.join(ROOT, 'src', 'shared', 'exit.js');
const EN_URL = 'https://www.example.com/vela-air/offers/london-rome';

// A fake Enabler shaped like the real one: Enabler.js makes the global an
// instance of a class whose methods live on the prototype (checked 2026-12-06:
// hasOwnProperty('exitOverride') is false) and use `this`, so a detached call
// such as `var f = Enabler.exitOverride; f(...)` throws a TypeError. The real
// exitOverride(id, url, opt_flags) logs `Exit "<id>" invoked.` and opens url.
function fakeEnabler() {
  const calls = [];
  function FakeEnabler() {
    this.instanceCheck = true;
  }
  FakeEnabler.prototype.exitOverride = function (id, url) {
    if (!this || this.instanceCheck !== true) {
      throw new TypeError("Cannot read properties of undefined (reading 'getParameter')");
    }
    calls.push({ method: 'exitOverride', args: Array.prototype.slice.call(arguments) });
  };
  FakeEnabler.prototype.exit = function (id, url) {
    calls.push({ method: 'exit', args: Array.prototype.slice.call(arguments) });
  };
  FakeEnabler.prototype.dynamicExit = function () {
    calls.push({ method: 'dynamicExit', args: Array.prototype.slice.call(arguments) });
  };
  return { Enabler: new FakeEnabler(), calls };
}

// A fake root element that records listeners; dispatch() runs them like a click.
function fakeRoot() {
  const listeners = [];
  return {
    listeners,
    addEventListener(type, handler, options) {
      listeners.push({ type, handler, options });
    },
    removeEventListener() {
      throw new Error('removeEventListener is not expected');
    },
    dispatch(type, event) {
      const evt = event || {
        type,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.propagationStopped = true;
        },
      };
      for (const l of listeners.slice()) {
        if (l.type === type) l.handler.call(this, evt);
      }
      return evt;
    },
  };
}

// Runs exit.js as a classic browser script in a context holding only `globals`.
function loadExit(globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(EXIT_FILE, 'utf8'), context, { filename: EXIT_FILE });
  return context;
}

// exit.js without comments, so wording in a comment can't trip a syntax check.
function code() {
  return fs.readFileSync(EXIT_FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

function assertTypeError(fn, word) {
  assert.throws(fn, (err) => {
    assert.equal(err && err.name, 'TypeError', `throws a TypeError, got ${err && err.name}`);
    assert.match(String(err.message), new RegExp(word), `message names ${word}`);
    return true;
  });
}

test('exit.js is a classic ES5-style script with no module syntax', () => {
  const source = code();
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
  assert.doesNotMatch(source, /=>/, 'no arrow functions');
  assert.doesNotMatch(source, /\b(let|const|class)\s/, 'no let/const/class');
  assert.doesNotMatch(source, /\.\.\.|\?\.|`/, 'no spread, optional chaining or template literals');
});

test('exit.js uses Enabler.exitOverride only, never window.open, location or the feed', () => {
  const source = code();
  assert.match(source, /Enabler\.exitOverride\s*\(/);
  assert.doesNotMatch(source, /Enabler\.exit\s*\(|dynamicExit/);
  assert.doesNotMatch(source, /window\.open|\blocation\b/);
  assert.doesNotMatch(source, /\b(dynamicContent|devDynamicContent|document)\b/);
});

test('exit.js loads with no browser globals (not even Enabler) and defines only Banner', () => {
  const context = loadExit();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(context.Banner.EXIT_NAME, 'Exit');
  assert.equal(typeof context.Banner.exit, 'function');
  assert.equal(typeof context.Banner.attachExit, 'function');
});

test('exit.js keeps properties already on an existing Banner', () => {
  const existing = { readOffer() {}, bindOffer() {} };
  const context = loadExit({ Banner: existing });
  assert.equal(context.Banner, existing);
  assert.equal(typeof existing.readOffer, 'function');
  assert.equal(typeof existing.bindOffer, 'function');
  assert.equal(typeof existing.attachExit, 'function');
});

test('Banner.exit calls Enabler.exitOverride once, as a method, with the exit name and url only', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  const result = context.Banner.exit(EN_URL);
  assert.equal(result, true);
  assert.deepEqual(fake.calls, [{ method: 'exitOverride', args: ['Exit', EN_URL] }]);
});

test('Banner.exit reads the global Enabler at call time, not at load', () => {
  const context = loadExit();
  const first = fakeEnabler();
  context.Enabler = first.Enabler;
  context.Banner.exit(EN_URL);
  const second = fakeEnabler();
  context.Enabler = second.Enabler;
  context.Banner.exit(EN_URL);
  assert.equal(first.calls.length, 1);
  assert.equal(second.calls.length, 1);
});

test('Banner.exit uses Banner.EXIT_NAME', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  context.Banner.EXIT_NAME = 'Other';
  context.Banner.exit(EN_URL);
  assert.deepEqual(fake.calls[0].args, ['Other', EN_URL]);
});

test('Banner.exit with an empty or blank url calls nothing and returns false', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  assert.equal(context.Banner.exit(''), false);
  assert.equal(context.Banner.exit('   '), false);
  assert.deepEqual(fake.calls, []);
});

test('Banner.exit throws a TypeError for a non-string url', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  for (const bad of [undefined, null, 42, {}, { Url: EN_URL }]) {
    assertTypeError(() => context.Banner.exit(bad), 'url');
  }
  assert.deepEqual(fake.calls, []);
});

test('Banner.exit throws a TypeError naming Enabler when it is missing or has no exitOverride', () => {
  assertTypeError(() => loadExit().Banner.exit(EN_URL), 'Enabler');
  assertTypeError(() => loadExit({ Enabler: null }).Banner.exit(EN_URL), 'Enabler');
  assertTypeError(() => loadExit({ Enabler: { exit() {} } }).Banner.exit(EN_URL), 'Enabler');
});

test('attachExit adds one click listener on root and calls exitOverride only on click', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  const root = fakeRoot();
  const result = context.Banner.attachExit(root, EN_URL);
  assert.equal(result, undefined);
  assert.equal(root.listeners.length, 1, 'one listener');
  assert.equal(root.listeners[0].type, 'click');
  assert.equal(typeof root.listeners[0].handler, 'function');
  assert.ok(root.listeners[0].options === undefined || root.listeners[0].options === false, 'bubbling phase');
  assert.deepEqual(fake.calls, [], 'nothing called before a click');

  root.dispatch('click');
  assert.deepEqual(fake.calls, [{ method: 'exitOverride', args: ['Exit', EN_URL] }]);
  root.dispatch('click');
  assert.equal(fake.calls.length, 2, 'each click is one exit');
});

test('the click handler leaves the event alone', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  const root = fakeRoot();
  context.Banner.attachExit(root, EN_URL);
  const evt = root.dispatch('click');
  assert.equal(evt.defaultPrevented, false);
  assert.equal(evt.propagationStopped, false);
  assert.equal(fake.calls.length, 1);
});

test('the click handler reads Enabler at click time', () => {
  const context = loadExit();
  const root = fakeRoot();
  context.Banner.attachExit(root, EN_URL);
  const fake = fakeEnabler();
  context.Enabler = fake.Enabler;
  root.dispatch('click');
  assert.deepEqual(fake.calls, [{ method: 'exitOverride', args: ['Exit', EN_URL] }]);
});

test('a click with an empty exit url calls nothing', () => {
  const fake = fakeEnabler();
  const context = loadExit({ Enabler: fake.Enabler });
  const root = fakeRoot();
  context.Banner.attachExit(root, '');
  assert.equal(root.listeners.length, 1, 'still attached, so the banner behaves the same');
  root.dispatch('click');
  assert.deepEqual(fake.calls, []);
});

test('attachExit throws a TypeError for a bad root or url, before adding a listener', () => {
  const context = loadExit({ Enabler: fakeEnabler().Enabler });
  for (const bad of [undefined, null, 'banner', {}, { addEventListener: 'no' }]) {
    assertTypeError(() => context.Banner.attachExit(bad, EN_URL), 'root');
  }
  for (const bad of [undefined, null, 42, { Url: EN_URL }]) {
    const root = fakeRoot();
    assertTypeError(() => context.Banner.attachExit(root, bad), 'url');
    assert.equal(root.listeners.length, 0);
  }
});
