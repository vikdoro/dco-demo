'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const STARTUP_FILE = path.join(ROOT, 'src', 'shared', 'startup.js');

// Deliberately odd values, so code that hard-codes 'init' etc. fails.
const EVENTS = {
  INIT: 'test:studio-init',
  PAGE_LOADED: 'test:studio-page-loaded',
  VISIBLE: 'test:studio-visible',
};

// A fake Enabler that records calls, keeps listeners per event type, and
// throws if a state getter is used before the previous condition holds.
function fakeEnabler(initial = {}) {
  const state = { initialized: false, pageLoaded: false, visible: false, ...initial };
  const calls = [];
  const listeners = {};

  const Enabler = {
    isInitialized() {
      calls.push('isInitialized');
      return state.initialized;
    },
    isPageLoaded() {
      calls.push('isPageLoaded');
      if (!state.initialized) throw new Error('isPageLoaded called before init');
      return state.pageLoaded;
    },
    isVisible() {
      calls.push('isVisible');
      if (!state.pageLoaded) throw new Error('isVisible called before page load');
      return state.visible;
    },
    addEventListener(type, handler) {
      calls.push('addEventListener:' + type);
      assert.equal(typeof handler, 'function', 'listener is a function');
      (listeners[type] = listeners[type] || []).push(handler);
    },
  };

  const stateKey = {
    [EVENTS.INIT]: 'initialized',
    [EVENTS.PAGE_LOADED]: 'pageLoaded',
    [EVENTS.VISIBLE]: 'visible',
  };

  function fire(type) {
    state[stateKey[type]] = true;
    for (const handler of (listeners[type] || []).slice()) handler({ type });
  }

  function listenerCount(type) {
    return (listeners[type] || []).length;
  }

  return { Enabler, state, calls, fire, listenerCount };
}

function fakeStudio() {
  return { events: { StudioEvent: { ...EVENTS } } };
}

// Runs startup.js as a classic browser script in a context holding only `globals`.
function loadStartup(globals = {}) {
  const source = fs.readFileSync(STARTUP_FILE, 'utf8');
  const context = vm.createContext({ ...globals });
  vm.runInContext(source, context, { filename: STARTUP_FILE });
  return context;
}

// Loads startup.js with a fake Enabler in the given state; returns helpers.
function setup(initial) {
  const fake = fakeEnabler(initial);
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeStudio() });
  let runs = 0;
  const callbackArgs = [];
  function callback(...args) {
    runs += 1;
    callbackArgs.push(args);
  }
  return {
    ...fake,
    context,
    whenReady: context.Banner.whenReady,
    callback,
    runs: () => runs,
    callbackArgs,
  };
}

function addedListeners(calls) {
  return calls.filter((c) => c.startsWith('addEventListener:'));
}

function assertTypeError(fn, word) {
  assert.throws(fn, (err) => {
    assert.equal(err && err.name, 'TypeError', `throws a TypeError, got ${err && err.name}`);
    assert.match(String(err.message), new RegExp(word), `message names ${word}`);
    return true;
  });
}

test('startup.js is a classic script with no module syntax', () => {
  const source = fs.readFileSync(STARTUP_FILE, 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /module\.exports|exports\./);
});

test('startup.js uses StudioEvent constants, not hard-coded event names', () => {
  const source = fs.readFileSync(STARTUP_FILE, 'utf8');
  assert.match(source, /StudioEvent/);
  // No string literal as an event type: not to addEventListener, not as waitFor's event argument.
  // ('init', 'pageLoaded', 'visible' are allowed elsewhere: feature 11 uses them as timing step keys.)
  assert.doesNotMatch(source, /addEventListener\s*\(\s*['"]/, 'addEventListener gets a StudioEvent constant');
  const calls = [...source.matchAll(/\bwaitFor\(\s*function\s*\(\)\s*\{[^}]*\}\s*,\s*([^,]+),/g)];
  assert.equal(calls.length, 3, 'three waitFor calls, each with an event argument');
  for (const [, eventArg] of calls) {
    assert.match(eventArg.trim(), /^events\.[A-Z_]+$/, 'waitFor\'s event argument is a StudioEvent constant');
  }
});

test('startup.js loads with no Enabler or studio and defines only Banner', () => {
  const context = loadStartup();
  assert.deepEqual(Object.keys(context), ['Banner']);
  assert.equal(typeof context.Banner.whenReady, 'function');
});

test('startup.js keeps properties already on an existing Banner', () => {
  const existing = { other: 42 };
  const context = loadStartup({ Banner: existing });
  assert.equal(context.Banner, existing, 'reuses the same Banner object');
  assert.equal(context.Banner.other, 42);
  assert.equal(typeof context.Banner.whenReady, 'function');
});

test('loading startup.js makes no Enabler calls', () => {
  const fake = fakeEnabler();
  loadStartup({ Enabler: fake.Enabler, studio: fakeStudio() });
  assert.deepEqual(fake.calls, []);
});

test('all three conditions already true: callback runs synchronously, once, with no listeners', () => {
  const s = setup({ initialized: true, pageLoaded: true, visible: true });
  const result = s.whenReady(s.callback);
  assert.equal(s.runs(), 1, 'callback ran before whenReady returned');
  assert.equal(result, undefined);
  assert.deepEqual(addedListeners(s.calls), []);
  assert.deepEqual(s.calls, ['isInitialized', 'isPageLoaded', 'isVisible']);
  assert.deepEqual(s.callbackArgs, [[]], 'callback gets no arguments');
});

test('waits for INIT when Enabler is not initialised yet', () => {
  const s = setup({ initialized: false, pageLoaded: true, visible: true });
  s.whenReady(s.callback);
  assert.equal(s.runs(), 0);
  assert.equal(s.listenerCount(EVENTS.INIT), 1);
  assert.ok(!s.calls.includes('isPageLoaded'), 'isPageLoaded not called before init');
  assert.equal(s.listenerCount(EVENTS.PAGE_LOADED), 0, 'no PAGE_LOADED listener before init');
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 0, 'no VISIBLE listener before init');
  s.fire(EVENTS.INIT);
  assert.equal(s.runs(), 1);
  assert.equal(s.listenerCount(EVENTS.PAGE_LOADED), 0, 'page already loaded: no listener');
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 0, 'already visible: no listener');
});

test('waits for PAGE_LOADED after init (polite loading)', () => {
  const s = setup({ initialized: true, pageLoaded: false, visible: false });
  s.whenReady(s.callback);
  assert.equal(s.runs(), 0);
  assert.equal(s.listenerCount(EVENTS.INIT), 0, 'already initialised: no INIT listener');
  assert.equal(s.listenerCount(EVENTS.PAGE_LOADED), 1);
  assert.ok(!s.calls.includes('isVisible'), 'isVisible not called before page load');
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 0, 'no VISIBLE listener before page load');
  s.state.visible = true;
  s.fire(EVENTS.PAGE_LOADED);
  assert.equal(s.runs(), 1, 'visible already true when page loaded: runs at once');
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 0);
});

test('waits for VISIBLE after init and page load', () => {
  const s = setup({ initialized: true, pageLoaded: true, visible: false });
  s.whenReady(s.callback);
  assert.equal(s.runs(), 0);
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 1);
  s.fire(EVENTS.VISIBLE);
  assert.equal(s.runs(), 1);
});

test('all three arriving later as events, in order: callback runs once, after the last', () => {
  const s = setup();
  s.whenReady(s.callback);
  assert.equal(s.runs(), 0);
  assert.deepEqual(addedListeners(s.calls), ['addEventListener:' + EVENTS.INIT]);

  s.fire(EVENTS.INIT);
  assert.equal(s.runs(), 0);
  assert.deepEqual(addedListeners(s.calls), [
    'addEventListener:' + EVENTS.INIT,
    'addEventListener:' + EVENTS.PAGE_LOADED,
  ]);

  s.fire(EVENTS.PAGE_LOADED);
  assert.equal(s.runs(), 0);
  assert.deepEqual(addedListeners(s.calls), [
    'addEventListener:' + EVENTS.INIT,
    'addEventListener:' + EVENTS.PAGE_LOADED,
    'addEventListener:' + EVENTS.VISIBLE,
  ]);

  s.fire(EVENTS.VISIBLE);
  assert.equal(s.runs(), 1);
  assert.deepEqual(s.callbackArgs, [[]], 'callback gets no arguments');
});

test('a later condition that became true early is picked up by its getter', () => {
  const s = setup();
  s.whenReady(s.callback);
  // The page loads and becomes visible while Enabler is still initialising;
  // nobody is listening for those events yet.
  s.state.pageLoaded = true;
  s.state.visible = true;
  assert.equal(s.runs(), 0);
  s.fire(EVENTS.INIT);
  assert.equal(s.runs(), 1);
  assert.equal(s.listenerCount(EVENTS.PAGE_LOADED), 0);
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 0);
});

test('callback never runs if init never arrives', () => {
  const s = setup({ initialized: false });
  s.whenReady(s.callback);
  assert.equal(s.runs(), 0);
  assert.ok(!s.calls.includes('isPageLoaded'));
  assert.ok(!s.calls.includes('isVisible'));
});

test('callback never runs if the page never loads', () => {
  const s = setup({ initialized: true, pageLoaded: false, visible: false });
  s.whenReady(s.callback);
  // VISIBLE alone (without PAGE_LOADED) must not start the banner.
  s.fire(EVENTS.VISIBLE);
  assert.equal(s.runs(), 0);
  assert.ok(!s.calls.includes('isVisible'));
});

test('callback never runs if the banner never becomes visible', () => {
  const s = setup({ initialized: true, pageLoaded: false });
  s.whenReady(s.callback);
  s.fire(EVENTS.PAGE_LOADED);
  s.fire(EVENTS.INIT);
  assert.equal(s.runs(), 0);
  assert.equal(s.listenerCount(EVENTS.VISIBLE), 1);
});

test('events firing more than once still run the callback once', () => {
  const s = setup();
  s.whenReady(s.callback);
  s.fire(EVENTS.INIT);
  s.fire(EVENTS.INIT);
  s.fire(EVENTS.PAGE_LOADED);
  s.fire(EVENTS.PAGE_LOADED);
  s.fire(EVENTS.VISIBLE);
  s.fire(EVENTS.VISIBLE);
  s.fire(EVENTS.INIT);
  s.fire(EVENTS.PAGE_LOADED);
  assert.equal(s.runs(), 1);
});

test('a stray VISIBLE after an immediate start does not run the callback again', () => {
  const s = setup({ initialized: true, pageLoaded: true, visible: true });
  s.whenReady(s.callback);
  s.fire(EVENTS.INIT);
  s.fire(EVENTS.PAGE_LOADED);
  s.fire(EVENTS.VISIBLE);
  assert.equal(s.runs(), 1);
});

test('two whenReady calls each run their own callback once', () => {
  const s = setup();
  let a = 0;
  let b = 0;
  s.whenReady(() => {
    a += 1;
  });
  s.whenReady(() => {
    b += 1;
  });
  s.fire(EVENTS.INIT);
  s.fire(EVENTS.PAGE_LOADED);
  s.fire(EVENTS.VISIBLE);
  s.fire(EVENTS.VISIBLE);
  assert.equal(a, 1);
  assert.equal(b, 1);
});

test('whenReady throws a TypeError for a non-function callback, before touching Enabler', () => {
  for (const value of [undefined, null, 'start', {}]) {
    const s = setup({ initialized: true, pageLoaded: true, visible: true });
    assertTypeError(() => s.whenReady(value), 'callback');
    assert.deepEqual(s.calls, []);
  }
});

test('whenReady throws a TypeError when Enabler is missing', () => {
  const context = loadStartup({ studio: fakeStudio() });
  let ran = false;
  assertTypeError(() => context.Banner.whenReady(() => (ran = true)), 'Enabler');
  assert.equal(ran, false);
});

test('whenReady throws a TypeError when studio.events.StudioEvent is missing', () => {
  for (const studio of [undefined, {}, { events: {} }, { events: { StudioEvent: null } }]) {
    const fake = fakeEnabler({ initialized: true, pageLoaded: true, visible: true });
    const globals = { Enabler: fake.Enabler };
    if (studio !== undefined) globals.studio = studio;
    const context = loadStartup(globals);
    let ran = false;
    assertTypeError(() => context.Banner.whenReady(() => (ran = true)), 'StudioEvent');
    assert.equal(ran, false);
    assert.deepEqual(fake.calls, [], 'no Enabler calls before the check');
  }
});

// In the real Enabler.js, StudioEvent is a function (an event class) with
// static constants, not a plain object.
function fakeFunctionStudio() {
  function StudioEvent() {}
  StudioEvent.INIT = EVENTS.INIT;
  StudioEvent.PAGE_LOADED = EVENTS.PAGE_LOADED;
  StudioEvent.VISIBLE = EVENTS.VISIBLE;
  return { events: { StudioEvent } };
}

test('function-typed StudioEvent with static constants: all three already true runs the callback', () => {
  const fake = fakeEnabler({ initialized: true, pageLoaded: true, visible: true });
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeFunctionStudio() });
  let runs = 0;
  context.Banner.whenReady(() => {
    runs += 1;
  });
  assert.equal(runs, 1);
  assert.deepEqual(addedListeners(fake.calls), []);
});

test('function-typed StudioEvent: callback runs once, after INIT, PAGE_LOADED and VISIBLE in order', () => {
  const fake = fakeEnabler();
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeFunctionStudio() });
  let runs = 0;
  context.Banner.whenReady(() => {
    runs += 1;
  });
  assert.equal(runs, 0);
  assert.equal(fake.listenerCount(EVENTS.INIT), 1);

  fake.fire(EVENTS.INIT);
  assert.equal(runs, 0);
  assert.equal(fake.listenerCount(EVENTS.PAGE_LOADED), 1);

  fake.fire(EVENTS.PAGE_LOADED);
  assert.equal(runs, 0);
  assert.equal(fake.listenerCount(EVENTS.VISIBLE), 1);

  fake.fire(EVENTS.VISIBLE);
  fake.fire(EVENTS.VISIBLE);
  assert.equal(runs, 1);
});

test('whenReady still throws a TypeError for a primitive StudioEvent', () => {
  for (const StudioEvent of ['StudioEvent', 42, true]) {
    const fake = fakeEnabler({ initialized: true, pageLoaded: true, visible: true });
    const context = loadStartup({ Enabler: fake.Enabler, studio: { events: { StudioEvent } } });
    assertTypeError(() => context.Banner.whenReady(() => {}), 'StudioEvent');
    assert.deepEqual(fake.calls, []);
  }
});

// --- lifecycle timing log (milestone 3, feature 11) ---------------------------------------------
// startup.js defines Banner.timings ([{ step, ms }]) and Banner.mark(step), which reads
// performance.now() (as a method, at call time) or records ms: null without it. It records 'start'
// when it loads and 'init', 'pageLoaded', 'visible' when whenReady sees each condition.

// A fake browser performance: now() lives on the prototype and needs it as `this`, like the real one.
function fakePerformance(start = 0) {
  const clock = { now: start };
  function Performance() {}
  Performance.prototype.now = function () {
    if (!(this instanceof Performance)) throw new TypeError('Illegal invocation');
    return clock.now;
  };
  return { performance: new Performance(), clock };
}

function steps(context) {
  return JSON.parse(JSON.stringify(context.Banner.timings));
}

test('timings: startup.js records start with performance.now() when it loads', () => {
  const perf = fakePerformance(412.5);
  const context = loadStartup({ performance: perf.performance });
  assert.ok(Array.isArray(context.Banner.timings));
  assert.equal(typeof context.Banner.mark, 'function');
  assert.deepEqual(steps(context), [{ step: 'start', ms: 412.5 }]);
  assert.deepEqual(Object.keys(context).sort(), ['Banner', 'performance'], 'no new global');
});

test('timings: without a usable performance every ms is null and nothing throws', () => {
  const throwing = { now() { throw new Error('blocked'); } };
  for (const globals of [{}, { performance: null }, { performance: {} }, { performance: { now: 5 } }, { performance: throwing }]) {
    let context;
    assert.doesNotThrow(() => { context = loadStartup(globals); });
    assert.deepEqual(steps(context), [{ step: 'start', ms: null }]);
    assert.doesNotThrow(() => context.Banner.mark('init'));
    assert.deepEqual(steps(context)[1], { step: 'init', ms: null });
  }
});

test('timings: init, page load and visible are recorded when their events fire, once each', () => {
  const perf = fakePerformance(100);
  const fake = fakeEnabler();
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeStudio(), performance: perf.performance });
  context.Banner.whenReady(() => {});
  perf.clock.now = 1420;
  fake.fire(EVENTS.INIT);
  perf.clock.now = 1500;
  fake.fire(EVENTS.PAGE_LOADED);
  perf.clock.now = 1610;
  fake.fire(EVENTS.VISIBLE);
  perf.clock.now = 9999;
  fake.fire(EVENTS.VISIBLE);
  fake.fire(EVENTS.INIT);
  assert.deepEqual(steps(context), [
    { step: 'start', ms: 100 },
    { step: 'init', ms: 1420 },
    { step: 'pageLoaded', ms: 1500 },
    { step: 'visible', ms: 1610 },
  ]);
});

test('timings: conditions already true are recorded when whenReady sees them', () => {
  const perf = fakePerformance(50);
  const fake = fakeEnabler({ initialized: true, pageLoaded: true, visible: true });
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeStudio(), performance: perf.performance });
  perf.clock.now = 80;
  context.Banner.whenReady(() => {});
  assert.deepEqual(steps(context), [
    { step: 'start', ms: 50 },
    { step: 'init', ms: 80 },
    { step: 'pageLoaded', ms: 80 },
    { step: 'visible', ms: 80 },
  ]);
});

test('timings: a banner that never becomes visible records init and page load only', () => {
  const fake = fakeEnabler({ initialized: true, pageLoaded: true, visible: false });
  const context = loadStartup({ Enabler: fake.Enabler, studio: fakeStudio() });
  context.Banner.whenReady(() => {});
  assert.deepEqual(steps(context).map((t) => t.step), ['start', 'init', 'pageLoaded']);
});
