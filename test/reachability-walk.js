'use strict';

// Test helper, not a test file (node --test loads it too; it defines no tests and does nothing at load).
// The every-click reachability walk of the demo page (milestone 4, feature 2): it clicks every control from
// every reachable state and checks the page after each click, so a click that does the wrong thing on the
// way (a city click that keeps the broken row, a Replay that changes the state) fails, not only a wrong
// state at the end of a shortest path. It uses only the page object that open() returns and its DOM shape.
// The oracle for what a click means is written by hand below, read from the page's own Demo tables.

const assert = require('node:assert/strict');

const GROUPS = ['location-switch', 'row-switch', 'image-switch', 'size-switch'];

function stateKey(s) {
  return JSON.stringify([s.location, s.size, s.broken, s.image]);
}

// A plain copy, so deep equality does not trip over objects made in another realm.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function buttonsIn(page, id) {
  const container = page.doc.getElementById(id);
  assert.ok(container, `#${id} is in the page`);
  return container.children.filter((el) => el.tagName === 'BUTTON');
}

// Every control the page renders, as [id, label]; the replay button too, with the label null.
function controlsOf(page) {
  const out = [];
  for (const id of GROUPS) {
    for (const el of buttonsIn(page, id)) {
      out.push([id, el.textContent.trim()]);
    }
  }
  out.push(['replay-button', null]);
  return out;
}

function elementFor(page, [id, label]) {
  if (label === null) {
    const el = page.doc.getElementById(id);
    assert.ok(el, `#${id} is in the page`);
    return el;
  }
  const found = buttonsIn(page, id).filter((el) => el.textContent.trim() === label);
  assert.equal(found.length, 1, `one "${label}" button in #${id}`);
  return found[0];
}

function framesIn(page) {
  const out = [];
  const visit = (node) => {
    if (node.tagName === 'IFRAME') {
      out.push(node);
    }
    for (const child of node.childNodes || []) {
      visit(child);
    }
  };
  visit(page.doc.body);
  return out;
}

// The state a click on control is meant to lead to from state s, or throws for a control the walk does not know.
function expectedState(page, s, [id, label], sizes) {
  const { Demo } = page;
  if (id === 'location-switch') {
    const entry = Demo.LOCATIONS.find((l) => l.label === label);
    assert.ok(entry, `the label "${label}" in #${id} is one of Demo.LOCATIONS`);
    return { ...s, location: entry.key, broken: false };
  }
  if (id === 'row-switch') {
    assert.equal(label, Demo.BROKEN_LABEL, `the one #${id} button is the Broken row button`);
    return { ...s, broken: !s.broken };
  }
  if (id === 'image-switch') {
    const mode = Demo.IMAGE_MODES.find((m) => m.label === label);
    assert.ok(mode, `the label "${label}" in #${id} is one of Demo.IMAGE_MODES`);
    return { ...s, image: mode.key };
  }
  if (id === 'size-switch') {
    assert.ok(sizes.includes(label), `the label "${label}" in #${id} is one of the sizes`);
    return { ...s, size: label };
  }
  assert.equal(id, 'replay-button', `the control #${id} is one the walk knows`);
  assert.equal(label, null, 'the replay button has no label');
  return { ...s };
}

// Checks the page after the click of one control. before is what was recorded just before the click.
function checkAfterClick(page, before, control, sizes, ready, prefix) {
  const { Demo } = page;
  const expected = expectedState(page, before.state, control, sizes);
  const urlBefore = Demo.bannerUrl(before.state, sizes);
  const url = Demo.bannerUrl(expected, sizes);
  const changed = url !== urlBefore;
  const say = (text) => prefix + text;

  // 1. State
  const actual = plain(page.controller.getState());
  assert.deepEqual(actual, expected,
    say(`the state after the click is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`));

  // 2. The banner iframe
  const frames = framesIn(page);
  assert.equal(frames.length, 1, say(`exactly one iframe in the page, found ${frames.length}`));
  const frame = frames[0];
  const dims = Demo.sizeDimensions(expected.size);
  assert.equal(frame.getAttribute('src'), url, say('the iframe src is the banner URL of the new state'));
  assert.equal(frame.getAttribute('width'), String(dims.width), say('the iframe width is the size width'));
  assert.equal(frame.getAttribute('height'), String(dims.height), say('the iframe height is the size height'));
  assert.equal(frame.getAttribute('class'), 'banner-frame', say('the iframe class is banner-frame'));
  assert.ok(frame.parentNode && frame.parentNode.getAttribute('class') === 'banner-fit',
    say('the iframe is still in the .banner-fit wrapper'));
  assert.ok(frame.parentNode.parentNode && frame.parentNode.parentNode.getAttribute('class') === 'stage',
    say('the wrapper is still in the .stage'));

  // 3. Loads
  const newLoads = page.loads.slice(before.loads);
  if (changed) {
    assert.deepEqual([...newLoads], [url], say(`the URL changed: exactly one new load, of ${url}; got ${JSON.stringify(newLoads)}`));
    assert.notEqual(frame, before.frame, say('the URL changed: the banner is in a new iframe'));
  } else if (!ready) {
    assert.deepEqual([...newLoads], [url], say(`the URL is the same and no banner can replay: exactly one new load of the same URL; got ${JSON.stringify(newLoads)}`));
    assert.notEqual(frame, before.frame, say('the URL is the same and no banner can replay: the banner reloads in a new iframe'));
  } else {
    assert.equal(newLoads.length, 0, say(`the URL is the same and the banner can replay: no new load; got ${JSON.stringify(newLoads)}`));
    assert.equal(frame, before.frame, say('the URL is the same and the banner can replay: the same iframe'));
    const win = frame.contentWindow;
    assert.ok(win, say('the replayed banner has a window'));
    assert.equal(win.replays, before.replays + 1, say(`the banner was replayed exactly once, replays went from ${before.replays} to ${win.replays}`));
  }

  // 4. Address
  const search = Demo.stateToSearch(expected, sizes);
  assert.equal(page.location.search, search, say(`the address is ${search}, got ${page.location.search}`));
  assert.deepEqual(plain(Demo.parseState(page.location.search, sizes)), expected, say('the address parses back to the state'));
  const calls = page.history.calls.slice(before.calls);
  if (changed) {
    assert.deepEqual(plain(calls), [{ method: 'replaceState', state: null, title: '', url: page.location.pathname + search }],
      say(`the URL changed: exactly one replaceState of the new address; got ${JSON.stringify(calls)}`));
  } else {
    assert.equal(calls.length, 0, say(`the URL is the same: no history call; got ${JSON.stringify(calls)}`));
  }
  assert.equal(page.history.length, 1, say('the session history has no entry beyond the page itself'));

  // 5. Pressed buttons
  const city = Demo.LOCATIONS.find((l) => l.key === expected.location);
  const mode = Demo.IMAGE_MODES.find((m) => m.key === expected.image);
  const pressed = {
    'location-switch': expected.broken ? [] : [city.label],
    'row-switch': expected.broken ? [Demo.BROKEN_LABEL] : [],
    'image-switch': [mode.label],
    'size-switch': [expected.size],
  };
  for (const id of GROUPS) {
    for (const el of buttonsIn(page, id)) {
      const label = el.textContent.trim();
      const want = pressed[id].includes(label) ? 'true' : 'false';
      assert.equal(el.getAttribute('aria-pressed'), want, say(`the button "${label}" in #${id} has aria-pressed="${want}"`));
    }
  }

  // 6. Status
  const text = `${changed ? 'Showing' : 'Replaying'} ${Demo.describeState(expected, sizes)}`;
  assert.equal(page.doc.getElementById('demo-status').textContent, text, say(`the status text is "${text}"`));

  // 7. Controls
  assert.deepEqual(controlsOf(page), before.controls, say('the controls are the same after the click as before it'));
}

// Clicks every control from every state reachable from the landing page and checks the page after each click.
// Returns { states: Map(stateKey -> { state, path }), clicks } with path a shortest list of [id, label] steps.
function walkEveryClick({ open, sizes, ready = false }) {
  const landing = open('');
  const first = plain(landing.controller.getState());
  const states = new Map([[stateKey(first), { state: first, path: [] }]]);
  const queue = [stateKey(first)];
  let clicks = 0;

  for (let at = 0; at < queue.length; at++) {
    const key = queue[at];
    const { path } = states.get(key);
    const controls = controlsOf(pageAfter(open, path));
    for (const control of controls) {
      const page = pageAfter(open, path);
      const frame = framesIn(page)[0];
      const before = {
        state: plain(page.controller.getState()),
        controls: controlsOf(page),
        loads: page.loads.length,
        calls: page.history.calls.length,
        frame,
        replays: frame && frame.contentWindow ? frame.contentWindow.replays : undefined,
      };
      const label = control[1] === null ? 'Replay' : control[1];
      const prefix = `from ${key}, click "${label}": `;
      elementFor(page, control).click();
      clicks += 1;
      checkAfterClick(page, before, control, sizes, ready, prefix);
      const next = plain(page.controller.getState());
      const nextKey = stateKey(next);
      if (!states.has(nextKey)) {
        states.set(nextKey, { state: next, path: [...path, control] });
        queue.push(nextKey);
      }
    }
  }
  return { states, clicks };
}

// A fresh landing page with the clicks of path applied in order.
function pageAfter(open, path) {
  const page = open('');
  for (const step of path) {
    elementFor(page, step).click();
  }
  return page;
}

module.exports = { walkEveryClick };
