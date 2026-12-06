# Dynamic exit

Status: done

Milestone 1, feature 6. See [README](README.md#6-dynamic-exit) and [plan.md](../../plan.md).

## Goal

A click anywhere on the banner calls `Enabler.exitOverride('Exit', <offer exitUrl>)`, the Studio call for a dynamic exit whose URL comes from the feed (`Exit_URL.Url`). The exit logic lives in a new shared classic script, `src/shared/exit.js`, tested with a fake Enabler shaped like the real one. `main.js` wires it up in the start callback, after binding and before the reveal.

## Non-goals

- No `Enabler.exit` / `Enabler.dynamicExit`, no exit flags (the third `exitOverride` argument), no extra exits (CTA-only exit, multiple exit names).
- No default or fallback exit URL when the feed has none: that is feed validation (milestone 2). An empty URL just does nothing on click (see Behavior).
- No `<a>` wrapper, no keyboard or focus handling, no hover effects beyond the pointer cursor.
- No changes to `feed.js`, `offer.js`, `startup.js`, `bind.js`, the build or the dev server.

## Behavior

### The real Enabler's exit, as checked (2026-12-06, `https://s0.2mdn.net/ads/studio/Enabler.js`, Chrome, built banner from a plain static server)

- `Enabler` is an instance of an internal class (`Enabler.constructor.name === 'V'`). `exitOverride` lives **on the prototype**, not on the instance (`Enabler.hasOwnProperty('exitOverride') === false`), and uses `this`. A detached call (`var f = Enabler.exitOverride; f('Exit', url)`) throws `TypeError: Cannot read properties of undefined (reading 'getParameter')`. **So the code must call it as a method: `Enabler.exitOverride(...)`.**
- Signature `exitOverride(id, url, opt_flags)`. In local mode, once Enabler has initialised, a call:
  1. opens `url` with `window.open(url, '_blank', '')` (a new tab), only if `url` is non-empty;
  2. dispatches a `studio.events.StudioEvent.EXIT` (`"exit"`) event carrying `id` and `url`;
  3. logs to the console, through `console.log`: `[  6.839s] [studio.sdk] Exit "Exit" invoked.` (the bracketed time is seconds since load and varies).
- With an empty `url` it still logs `Exit "Exit" invoked.` and dispatches the event, but opens nothing. Before init it does nothing.

### `src/shared/exit.js`

Classic ES5-style script like `bind.js`: `var Banner = Banner || {};`, an IIFE, no arrows, no `let`/`const`/`class`, no spread, no `?.`, no template literals, no module syntax. It adds three properties to `Banner` and no other globals. It reads nothing at load (no `Enabler`, `document`, `window` or `dynamicContent`), so it loads before or after Enabler is ready.

```js
Banner.EXIT_NAME = 'Exit';

Banner.exit(url)            // -> true if exitOverride was called, false if url is blank
Banner.attachExit(root, url) // -> undefined; adds one click listener on root
```

`Banner.exit(url)`:

- `url` not a string → `TypeError` whose message contains `url`. Checked first.
- Looks up the global `Enabler` **at call time**: `typeof Enabler === 'undefined'`, `Enabler` not an object, or `typeof Enabler.exitOverride !== 'function'` → `TypeError` whose message contains `Enabler`.
- `url.trim() === ''` → returns `false`, calls nothing. (Studio would log a pointless exit and open nothing; milestone 2 supplies a default URL.)
- Otherwise calls `Enabler.exitOverride(Banner.EXIT_NAME, url)` as a method call on `Enabler`, with exactly those two arguments (the URL as given, not trimmed), and returns `true`. `Banner.EXIT_NAME` is read at call time.
- Never calls `Enabler.exit` or `Enabler.dynamicExit`, never `window.open` or `location`, never reads `dynamicContent`.

`Banner.attachExit(root, url)`:

- `root` not a non-null object with an `addEventListener` function → `TypeError` whose message contains `root`. `url` not a string → `TypeError` whose message contains `url`. Both checked before adding anything.
- Calls `root.addEventListener('click', handler)` once (no third argument, or `false`: bubbling phase), so a click on any child (scene, CTA, text) reaches it.
- The handler calls `Banner.exit(url)` with the `url` passed to `attachExit` and nothing else: no `preventDefault`, no `stopPropagation`, no use of the event. Each click is one exit. With an empty `url` the listener is still added and a click calls nothing.
- Returns `undefined`.

### `src/shared/main.js`

The start callback becomes:

```js
var root = document.getElementById('banner');
var offer = Banner.readOffer(dynamicContent);
Banner.bindOffer(root, offer);
Banner.attachExit(root, offer.exitUrl);
root.classList.add('is-ready');
```

- Exit attached **before** the reveal, so a visible banner is always clickable.
- `main.js` still never names `Enabler` (existing test): the exit goes through `Banner.exit`.
- Everything else from feature 4 stands (nothing touched before ready, errors not caught, no new globals).

### `src/sizes/300x250/index.html`

Add `<script src="exit.js"></script>` between `bind.js` and `main.js`. Final order: Enabler URL, `feed.js`, `offer.js`, `startup.js`, `bind.js`, `exit.js`, `main.js`. Nothing else in the HTML changes; the `#banner` div is the click target and gets no extra attributes.

### `src/shared/banner.css`

Add `cursor: pointer;` to the existing `.banner { ... }` rule (the first `.banner` block, not `.banner.is-ready`).

### Build

No change to `build/build.js`: it copies every file in `src/shared/`, so `dist/300x250/exit.js` appears automatically. `npm run build` now prints `dist/300x250: 10 files`.

## Design

- **Files**: add `src/shared/exit.js`; edit `src/shared/main.js`, `src/sizes/300x250/index.html`, `src/shared/banner.css`. Nothing else in `src/` or `build/`.
- **Separate `exit.js`**, not code in `main.js`: `main.js` is tested only through the whole page with a fake DOM, and its test forbids naming `Enabler`. Keeping the one Enabler call in a small module lets it be tested directly with a fake Enabler, the way `startup.js` is.
- **URL passed in, not read from the feed**: `main.js` already has the offer after binding, so it passes `offer.exitUrl` (a plain string from `readOffer`). `exit.js` never knows feed field names; `offer.js` stays the only file that does.
- **`Enabler` read at call time** through the global, not captured at load: the script loads right after Enabler.js, and the tests swap in fakes after load.
- **Method call, never a stored reference**: the real `exitOverride` is a prototype method that needs `this` (see Behavior). The fakes model this, so `var f = Enabler.exitOverride; f(...)` or `.call(null, ...)` fails the tests. This is the feature-4 lesson again: the real global's shape differs from a naive object literal.
- **One exit name, `'Exit'`**, as a `Banner.EXIT_NAME` constant: the name Studio shows in its exit reporting. One whole-banner exit is the common display-ad pattern and what the plan asks for.
- **Listener on `#banner`**, not on `document` or an overlay element: it covers exactly the 300x250 area, adds no markup, and bubbling brings clicks on any child to it.
- **Blank URL does nothing**: calling Studio with an empty URL logs a misleading exit and opens nothing. Milestone 2's validation will guarantee a URL.

## Test plan

Planner-written; do not edit. CommonJS, `node:test` + `node:assert/strict`.

- **New `test/exit.test.js`**: loads `exit.js` in `node:vm`. The fake Enabler is a class instance with `exitOverride`, `exit` and `dynamicExit` on the prototype; `exitOverride` throws a `TypeError` when called without its instance as `this`, like the real one. The fake root records `addEventListener` calls and dispatches fake click events. Covers: classic ES5 syntax (comments stripped first) and no module syntax; uses `Enabler.exitOverride` only, no `window.open`/`location`/`document`/`dynamicContent`; loads with no globals and defines only `Banner` (`EXIT_NAME === 'Exit'`, `exit`, `attachExit`); keeps an existing `Banner`; `exit` calls `exitOverride` once as a method with exactly `['Exit', url]` and returns `true`; reads `Enabler` and `EXIT_NAME` at call time; a blank URL returns `false` and calls nothing; `TypeError`s for a non-string URL (`url`) and a missing/null/incomplete Enabler (`Enabler`); `attachExit` adds exactly one bubbling `click` listener, nothing is called until a click, each click is one exit, the event is not prevented or stopped, `Enabler` is read at click time, an empty URL attaches but calls nothing, and `TypeError`s for bad `root`/`url` with no listener added.
- **Changed `test/main.test.js`** (the spec requires these updates): `SCRIPTS` now loads `exit.js` between `bind.js` and `main.js`; the fake element gains `addEventListener`/`dispatch` and an order log; the fake Enabler becomes a class instance with a prototype `exitOverride` that needs `this`. New tests: no click listener before ready; once ready, `#banner` has exactly one click listener and a click calls `exitOverride` once with `['Exit', feed Exit_URL.Url]`; the listener is added before `is-ready`. Existing tests unchanged in substance (including "main.js never names Enabler" and "adds only Banner and devDynamicContent").
- **Changed `test/layout.test.js`** (the spec requires these updates): `SCRIPTS` gains `exit.js` between `bind.js` and `main.js`; new test that `banner.css`'s `.banner { ... }` rule has `cursor: pointer`.
- `test/build.test.js` is unchanged: it derives the expected file list from `src/`, so `exit.js` is covered automatically (copied, byte-identical, and the built `index.html`'s `exit.js` reference resolves inside the folder).

Planner's run before implementation: `npm test` → 140 tests, 114 pass, 26 fail. 22 fail on `ENOENT ... src/shared/exit.js`; the rest are the script order, the missing file reference in `index.html`, and the missing `cursor: pointer`.

## Acceptance criteria

- [ ] `npm test` exits 0 with every test passing, old and new (Node 20+; checked on v26.14.0).
- [ ] Test files are unchanged from the planner's version (`test/exit.test.js`, `test/main.test.js`, `test/layout.test.js`).
- [ ] Only `src/shared/exit.js` added; only `main.js`, `index.html` and `banner.css` changed in `src/` (plus the `Status:` lines when checked). `build/` untouched.
- [ ] `exit.js` and `main.js` are ES5 style (eyeball: no `=>`, `let`/`const`, `...`, `?.`).
- [ ] `npm run build` prints `dist/300x250: 10 files` and `ls dist/300x250` includes `exit.js`.
- [ ] **By eye, real Enabler, built banner.** `npm run build`, then `cd dist && python3 -m http.server 8081`, open `http://localhost:8081/300x250/` in Chrome with DevTools open (Console and Network tabs):
  1. The EN banner shows as in feature 5, no console errors; Network shows `exit.js` 200 from `localhost:8081/300x250/`.
  2. Hovering anywhere on the 300x250 area shows the pointer cursor.
  3. Click the headline text. The console shows one line `[  N.NNNs] [studio.sdk] Exit "Exit" invoked.` (time varies), and Chrome opens a new tab at `https://www.example.com/vela-air/offers/london-rome`. Close that tab.
  4. Click the Rome scene, then the "Book now" button: each click logs one more `Exit "Exit" invoked.` line and opens one more tab with the same URL.
  5. Optional, in the console: `Enabler.addEventListener(studio.events.StudioEvent.EXIT, function (e) { console.log(e.id, e.url); })`, then click: it also prints `Exit https://www.example.com/vela-air/offers/london-rome`.
  6. Change `Exit_URL.Url` in `src/shared/feed.js` to `https://www.example.com/test-exit`, rebuild, reload, click: the new tab opens at that URL. Revert `feed.js` and rebuild.
