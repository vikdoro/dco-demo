# Image preload with fallback

Status: done

Milestone 1, feature 7. See [README](README.md#7-image-preload-with-fallback) and [plan.md](../../plan.md).

## Goal

The banner is revealed only once its destination image has loaded, or once loading has failed or taken longer than a timeout. On failure or timeout the banner shows a fallback: the background colour alone, with no scene image. The loading logic lives in a new shared classic script, `src/shared/preload.js`, which exposes a callback-based `Banner.preloadImage(url, timeoutMs, done)`. It is tested with a fake `Image` and fake timers that behave like the browser's own. `main.js` reveals the banner from the preload's callback. Feature 8 will start the animation from that same callback.

Since the 2026-12-07 change the banner does not wait blank: a branded placeholder (the fixed brand colour, the "Vela Air" logo and the 1px border) paints at first paint, and only the feed-driven content waits for the reveal (see "Branded placeholder before the reveal").

A small, opt-in `IMAGE_DELAY_MS` switch is added to the dev server, so that the slow-image and timeout cases can be checked reliably by eye.

## Non-goals

- No animation (feature 8). No GSAP.
- No retry and no second image URL. No default image for a broken feed row (milestone 2 handles feed validation).
- No `img.decode()`, no `srcset`, no lazy loading, and no preloading of anything other than the one destination image.
- No change to `feed.js`, `offer.js`, `startup.js`, `bind.js`, `exit.js` or `build/build.js`.
- No change to the 300x250 layout for the fallback beyond hiding the scene (see "Fallback look").

## Behavior

### `src/shared/preload.js`

This is a classic ES5-style script like `exit.js`: `var Banner = Banner || {};`, an IIFE, no arrows, no `let`/`const`/`class`, no spread, no `?.`, no template literals, no module syntax and **no `Promise`**. It adds two properties to `Banner` and no other globals. It reads nothing at load time (no `Image`, `setTimeout`, `clearTimeout`, `document` or `window`), so the script can load before anything else is ready.

```js
Banner.IMAGE_TIMEOUT_MS = 3000;

Banner.preloadImage(url, timeoutMs, done) // -> undefined; later calls done(ok, reason) exactly once
//   ok:     true if the image loaded, false otherwise
//   reason: 'load' | 'error' | 'timeout'
```

**Argument checks.** Each failure throws a `TypeError`. All three checks run, in this order, before any `Image` is created or any timer is set:

- `url` is not a string → the message contains `url`.
- `timeoutMs` is not a finite number greater than 0 (for example `0`, `-1`, `NaN`, `Infinity` or `'3000'`) → the message contains `timeoutMs`.
- `done` is not a function → the message contains `done`.

**Blank URL** (`url.trim() === ''`). No `Image` is created. `done(false, 'error')` is called asynchronously through `setTimeout(fn, 0)`, never synchronously. This makes the callback always asynchronous, apart from the cached-image case below, which is the browser's own timing.

**Otherwise**, in this order:

1. Read the globals `Image`, `setTimeout` and `clearTimeout` **at call time**, never at load time.
2. `var img = new Image();` and set `img.onload` and `img.onerror` to handlers. Use the property handlers, not `addEventListener`: the fakes model only these properties, and the handlers are easy to detach.
3. Start the timer: `timer = setTimeout(onTimeout, timeoutMs)`.
4. Only then set `img.src = url`. This is the URL exactly as given, not trimmed. The handlers and the timer exist before the request starts, so even a load that fires during the `src` assignment (see below) is caught and clears a timer that already exists.

**Finish (exactly once).** The first of load, error or timeout:

- marks the preload finished; any later load, error or timeout does nothing;
- on load or error, calls `clearTimeout(timer)`;
- detaches both handlers (`img.onload = null; img.onerror = null;`), so the browser can drop them and a late load after a timeout has nowhere to go;
- then calls `done` as the last step: `done(true, 'load')`, `done(false, 'error')` or `done(false, 'timeout')`.

If `done` throws, the error propagates to whatever triggered it (the image event or the timer). The preload still counts as finished, so `done` is never called a second time.

- The image is not aborted on timeout. Setting `src = ''` would fire `error` in some browsers. Detaching the handlers is enough.
- A load or error that fires **synchronously** while `src` is being set (a fake for a cached image; real browsers queue the event) gives a single `done` call, and `clearTimeout` is called on the pending timer.
- Each call is independent. Two preloads in flight do not affect each other.
- Returns `undefined`.

### `src/shared/main.js`

The start callback becomes:

```js
var root = document.getElementById('banner');
var offer = Banner.readOffer(dynamicContent);
Banner.bindOffer(root, offer);
Banner.attachExit(root, offer.exitUrl);
Banner.preloadImage(offer.imageUrl, Banner.IMAGE_TIMEOUT_MS, function (ok) {
  if (!ok) {
    root.classList.add('no-image');
  }
  root.classList.add('is-ready');
});
```

- The reveal (`is-ready`) happens only from the preload callback, after `bindOffer` and `attachExit`. Before it, only the branded placeholder shows (next section).
- On failure, `no-image` is added **before** `is-ready`, so the scene is already hidden when the banner first appears. It never flashes into view.
- Feature 8 adds the animation start inside this callback. This feature does not add a hook for it.
- `main.js` still never names `Enabler`, `Image` or `setTimeout`. It still adds no globals.
- `bindOffer` still sets the scene `<img>`'s `src` (feature 4), so the scene starts its own request first and the preload's `new Image()` requests the same URL. With normal caching, the browser serves the second request from the in-document image cache or the HTTP cache. With the dev server's `no-store`, there are two requests, and the scene's request finishes first. Both cases are fine for a small SVG. Preloading through the scene element itself was not chosen, because that would tie the module to the DOM and to `bind.js`.

### Branded placeholder before the reveal (2026-12-07 change)

Before this change `.banner { visibility: hidden }` kept the whole banner blank until Enabler init, page load, visibility and the image preload had all finished (about 2.5 s or more after load). Now the banner box paints straight away and only the feed-driven content waits for `is-ready`.

**Before `is-ready`** (from first paint, also when Enabler, GSAP or every script fails to load), each size shows:

- the banner box at its size, background **`#1c2b36`**: the existing default `.banner` background and `validate.js`'s fallback `backgroundColor` (`#1C2B36`). It is a fixed hex in `banner.css`, never from the feed. The feed colour that `bind.js` writes inline (`style.backgroundColor`) during the image wait does not show: the placeholder colour wins with `!important` until `is-ready`.
- the `<span class="logo">Vela Air</span>` at exactly its revealed position (300x250: top 10, right 10; 728x90: top 12, right 16; 300x600: top 20, right 16), white, bold. It is the existing static markup: the brand, not a feed field (spec 04 allows it; the "nothing the feed provides is hard-coded" test checks feed values only).
- the 1px `#b2b2b2` border overlay (`.banner::after`, z-index 1), unchanged.
- nothing else: the scene, route pill, badge, headline, price, period and CTA are `visibility: hidden`. Their boxes still lay out, so `fit.js` measures as before.

**At `is-ready`**, in the same JS task as today (`no-image` first on failure, then `is-ready`, then `Banner.animate(root)`): the feed background colour and every feed-driven element appear at once, and the GSAP timeline's frame 1 starts. No paint happens between the class change and the timeline's first render, so there is no flash of the un-animated end frame. The logo does not move, fade or blink: it is not animated any more (the `.logo` tween is removed from `Banner.FRAMES` frame 1; a from tween renders its start value at once, so the logo would vanish at the reveal and fade back in). The timeline's total stays 5.6 s (it ends on the CTA).

**Unchanged**: the GSAP-blocked case shows the static end frame at `is-ready`; the end frame itself (and so the backup images) is identical; markup, `size.css`, `main.js`, `bind.js` and `startup.js` do not change.

**Clicks before the reveal.** The placeholder is visible and so clickable (before, a hidden banner got no clicks).
- Before startup completes (Enabler not initialised, page not loaded, or not visible) there is no offer and no exit URL: no click listener exists, a click does nothing and throws nothing.
- Once startup completes, `main.js` binds the offer and attaches the exit before the preload starts (as today). A click while the image is still loading calls `Enabler.exitOverride('Exit', <bound Exit_URL>)` once, like any later click, and does not reveal the banner.

### `src/shared/banner.css` placeholder rules (exact)

Remove `visibility: hidden;` from the `.banner` rule and remove the `.banner.is-ready { visibility: visible; }` rule. Add, where the `.is-ready` rule was:

```css
/* Before is-ready: a branded placeholder. The box shows the brand colour (over the feed colour
   bind.js sets inline), the logo and the border; feed-driven children wait for the reveal. */
.banner:not(.is-ready) {
  background-color: #1c2b36 !important;
}

.banner:not(.is-ready) > :not(.logo) {
  visibility: hidden;
}
```

The selectors are written exactly as above (one space around `>`). No other rule changes. Net size change is about +150 bytes of source CSS including the comment, well under budget.

### `src/sizes/300x250/index.html`

Add `<script src="preload.js"></script>` between `exit.js` and `main.js`. The final order is: Enabler URL, `feed.js`, `offer.js`, `startup.js`, `bind.js`, `exit.js`, `preload.js`, `main.js`. Nothing else in the HTML changes.

### `src/shared/banner.css`: fallback look

Add one rule:

```css
.banner.no-image .scene {
  display: none;
}
```

In the fallback, the 300x250 shows the feed's background colour (`#0B3D5C` for EN). The route pill and the "Vela Air" logo stay in their places at the top. The headline, price, travel period and CTA stay in their places below. The top 140 px are a plain colour block. This is presentable: all text is white on a dark brand colour, and nothing is broken or missing an icon. A late image never appears, because the rule keeps the scene hidden after a timeout even if the request completes later. No other layout change is made (see open question 1).

### `build/serve.js`: `IMAGE_DELAY_MS` switch (dev only)

The built banner is served by a plain static server (`python3 -m http.server`). DevTools throttling slows every request, not only the image. A deterministic check of "slow image" and "timeout" needs a delay on the image alone, so this switch adds one:

- `createServer({ root, imageDelayMs })`. `imageDelayMs` is optional and defaults to `0`. If it is anything other than `undefined` or an integer ≥ 0, `createServer` throws a `TypeError` whose message contains `imageDelayMs`.
- When `imageDelayMs > 0`, every **successful** (200) response for a file whose extension is `.svg`, `.png`, `.jpg`, `.jpeg` or `.gif` (case-insensitive) is sent after `imageDelayMs` ms. GET and HEAD are both delayed. Other files, 404s, 301s, 405s and the listing are never delayed. Headers and body stay the same as before.
- CLI: `IMAGE_DELAY_MS=<ms> npm run dev`. The env var is parsed with `Number()`. If it is unset or empty, the delay is `0`. If it is not an integer ≥ 0, the server prints `IMAGE_DELAY_MS must be a whole number of milliseconds` to stderr and exits `1`. If the delay is greater than 0, the server prints one extra line after the URL: `delaying images by <ms> ms`.
- Everything else about `serve.js` stays the same.

The dev server serves the same bytes as the build (pinned by `test/build.test.js`). So checking the delayed cases on the dev server checks the built banner's code. The built folder itself is checked with DevTools request blocking and a throttling profile (see Acceptance criteria).

### Build

`build/build.js` does not change. `npm run build` now prints `dist/300x250: 11 files`, and `ls dist/300x250` includes `preload.js`.

## Design

- **Files (2026-12-07 change)**: edit only `src/shared/banner.css` and `src/shared/animate.js`.
- **Files**: add `src/shared/preload.js`. Edit `src/shared/main.js`, `src/shared/banner.css`, `src/sizes/300x250/index.html` and `build/serve.js`.
- **Callback, not a Promise.** Every banner script is ES5 classic style (`whenReady` takes a callback). Promise is available in every browser Studio serves today, but it is an ES2015 feature. A callback keeps the shared code consistent and keeps the old-browser floor the same. It also makes "exactly once" explicit and testable: with fake timers, a Promise would need microtask flushing in every test. Feature 8 needs only "call me when done", which `done` gives it.
- **`done(ok, reason)`**: `ok` is all `main.js` needs. `reason` makes the tests precise and gives feature 8 or a console log a reason without another API.
- **Globals read at call time** (`Image`, `setTimeout`, `clearTimeout`), like `exit.js` reads `Enabler`. This means no injection parameters: the real browser globals are what run, and the tests put fakes on the vm context, as the browser has them. A test installs the fakes only after the script has loaded, to prove nothing is captured at load.
- **Fakes like the browser.** `new Image()` returns an object whose `onload`/`onerror` are plain properties called with an event-like argument and `this` as the image, and whose `src` is an accessor (the request starts on assignment). `setTimeout` returns a numeric id, `clearTimeout` takes it, and `clearTimeout(undefined)` is harmless. The fakes record the order of assignments, so "handlers set before `src`" can be tested.
- **Timeout 3000 ms**, as `Banner.IMAGE_TIMEOUT_MS`. It is long enough for a real scene on a slow mobile connection after polite load, and short enough to keep the 15 s animation budget and a viewer's attention. The constant is read in `main.js` at call time, so milestone 2 or a test can change it.
- **Fallback = hide the scene with a `no-image` class on `#banner`**, not by removing the `<img>` or clearing its `src`. A class is one line of CSS, it is easy to see in DevTools, it is size-neutral (each size can restyle `.no-image` later), and it keeps a late-arriving image hidden. The class goes on `#banner` because the reveal class is there too.
- **Placeholder (2026-12-07): `visibility` on the children, not on the box.** `visibility: hidden` keeps every box in the layout, so fitting, the overflow check and the logo position are unaffected, and there is nothing to undo at `is-ready` but the class. `:not(.is-ready)` scopes both placeholder rules to the wait, so the revealed banner has exactly today's cascade. `.logo` is excluded by `:not(.logo)` on direct children only; the route's inner spans inherit their parent's hidden state. `!important` is the smallest way to hold the brand colour over `bind.js`'s inline feed colour without touching `bind.js`; it is scoped to the wait and disappears at the reveal. Alternatives not chosen: a separate placeholder element (markup change in three sizes and a second logo that must line up), or deferring the background binding to the reveal (changes `bind.js`/`main.js` and their tests).
- **Placeholder colour `#1c2b36`**: the brand's dark navy already used as the `.banner` default and the validator's fallback, so the placeholder matches the broken-row look and the brand palette.
- **The logo is no longer animated.** It is on screen before the reveal, so a fade-in at 0.4 s would be a blink. Removing its tween is the only `animate.js` change.
- **The dev-server delay switch** is the smallest reliable way to delay the image only. Its config is checked in `createServer`, so the tests cover the option and the CLI only parses the env var.

## Test plan

These tests are written by the planner. Do not edit them. They use CommonJS, `node:test` and `node:assert/strict`.

- **New `test/preload.test.js`**: loads `preload.js` in `node:vm` with a fake `Image` and fake timers. It covers:
  - Code style: classic ES5 syntax with comments stripped, no module syntax and no `Promise`.
  - Load-time behaviour: the script loads with no globals and defines only `Banner`, with `IMAGE_TIMEOUT_MS === 3000` and `preloadImage`, and it keeps an existing `Banner`.
  - Load: one `Image`, handlers set before `src`, `src` exactly as given, one timer at `timeoutMs`, no synchronous `done`, then `done(true, 'load')` once, the timer cleared, handlers nulled, and a later error or timeout ignored.
  - Error: `done(false, 'error')` once, the timer cleared, and a later load or timeout ignored.
  - Timeout: nothing at `timeoutMs - 1`, `done(false, 'timeout')` at `timeoutMs`, handlers nulled, and a late load or error ignored.
  - A synchronous (cached) load gives one `done` call and no pending timer.
  - A blank URL creates no `Image` and calls `done(false, 'error')` once, only after the timers run.
  - Argument `TypeError`s with no side effects.
  - Globals read at call time.
  - A throwing `done` is not called again.
  - Two preloads are independent.
- **Changed `test/main.test.js`** (the spec requires these updates):
  - The vm context gains a fake `Image` and fake timers.
  - `SCRIPTS` loads `preload.js` between `exit.js` and `main.js`.
  - The globals test also excludes `Image`, `setTimeout` and `clearTimeout` from "added".
  - The fake `classList` gains `remove` (not expected to be used).
  - The two reveal tests ("after init, page load and visible…" and "when everything is already ready…") now fire the image's `load` before expecting `is-ready`.
  - "the exit is attached before the banner is revealed" now expects the log `['addEventListener:click']` before the load and `[..., 'classList.add:is-ready']` after it.
  - New tests:
    - main.js calls `Banner.preloadImage` with `Banner.IMAGE_TIMEOUT_MS`.
    - No `Image` is created before startup completes.
    - Once ready, the feed's image URL is preloaded with a 3000 ms timer and nothing is revealed until the image loads.
    - Load reveals the banner without `no-image`.
    - Error adds `no-image` and then `is-ready`.
    - A 3000 ms timeout adds `no-image` and then `is-ready`, and a late load changes nothing.
- **Changed `test/layout.test.js`** (the spec requires these updates):
  - `SCRIPTS` gains `preload.js` between `exit.js` and `main.js`.
  - New test: `banner.css` has a `.banner.no-image .scene` rule with `display: none`.
- **Changed `test/serve.test.js`** (new tests only; existing tests unchanged):
  - Invalid `imageDelayMs` throws a `TypeError`.
  - Images are not delayed by default.
  - With `imageDelayMs: 300`, an SVG GET and HEAD take ≥ 280 ms and are byte-identical to before, while HTML, JS and a 404 are fast (< 150 ms).
  - The CLI exits 1 with the message for `IMAGE_DELAY_MS=abc`.
- `test/build.test.js` is unchanged. It derives the expected file list from `src/`, so `preload.js` is covered automatically.

**2026-12-07 placeholder change** (planner's tests; do not edit):

- `test/layout.test.js`:
  - Changed: "stylesheets never hide an element by opacity…" (per size) now expects the only `visibility: hidden` selector in `banner.css` to be `.banner:not(.is-ready) > :not(.logo)` (was `.banner`).
  - Changed: "banner.css is size-neutral and hides the banner until it is ready" is now "banner.css is size-neutral" (the `visibility: hidden` / `.is-ready { visibility: visible }` assertions are moved into the placeholder tests below, inverted).
  - New "placeholder:" tests: `.banner` sets no visibility and no `visibility: visible` rule is left; size.css files have no placeholder rules; `.banner:not(.is-ready) > :not(.logo)` is exactly `{ visibility: hidden }`; `.banner:not(.is-ready)` is exactly `{ background-color: #1c2b36 !important }` and equals the `.banner` default and the validator fallback; the only `is-ready` rules are those two and the shared `.logo` rule is unchanged; per size, the logo is a direct child of `#banner` with static "Vela Air", the only static text (passes already; pins the markup the CSS relies on).
- `test/spec-metadata.test.js`: "the border overlay waits for is-ready with the banner…" is renamed "the border overlay shows in the placeholder too…" and also asserts `.banner` sets no visibility.
- `test/animate.test.js`: new "FRAMES: no tween targets the logo…".
- `test/main.test.js`: new "placeholder: a click before Enabler is ready does nothing…" and "placeholder: a click while the image is still loading exits once to the bound offer, and does not reveal" (both pass already: they pin JS behaviour that does not change, now that the placeholder is clickable).

Planner's run for this change: `npm test` → 1047 tests, 1038 pass, 9 fail: 3 per-size "never hide by opacity" (the hidden selector is still `.banner`), 4 "placeholder:" CSS tests, the border-overlay test (`.banner` still sets `visibility: hidden`) and the `.logo` FRAMES test. A throwaway reference implementation (the CSS above plus removing the `.logo` tween) passed all 1047 and was reverted.

Planner's run before implementation (original feature): `npm test` → 166 tests, 131 pass, 35 fail. The failures are 16 in `preload.test.js` (ENOENT for `src/shared/preload.js`), 13 in `main.test.js` (the bundle cannot load the missing `preload.js`, plus the `preloadImage` source check), 3 in `layout.test.js` (script order, the reference count, the `no-image` rule) and 3 in `serve.test.js` (the `imageDelayMs` validation, the delay itself, and the CLI check, which hangs until its 5 s spawn timeout because the current server just starts). The planner also ran the tests against a throwaway reference implementation, which passed all 166, and then removed it.

## Acceptance criteria

Note: the by-eye items in this first list were written for the original feature, when the banner was blank while waiting. Since the 2026-12-07 change, wherever they say "blank" the branded placeholder (brand colour `#1c2b36`, "Vela Air" and the border) shows instead, and "appears" means the feed content and feed colour are revealed. The 2026-12-07 list below has the current checks.

- [ ] `npm test` exits 0 with every test passing, old and new (Node 20+; checked on v26.14.0).
- [ ] The test files are unchanged from the planner's version (`test/preload.test.js`, `test/main.test.js`, `test/layout.test.js`, `test/serve.test.js`).
- [ ] Only `src/shared/preload.js` is added. Only `main.js`, `banner.css`, `index.html` and `build/serve.js` are changed (plus the `Status:` lines when checked). `build/build.js` is untouched.
- [ ] `preload.js` and `main.js` are ES5 style (eyeball: no `=>`, `let`/`const`, `...`, `?.` or `Promise`).
- [ ] `npm run build` prints `dist/300x250: 11 files`, and `ls dist/300x250` includes `preload.js`.
- [ ] **By eye, dev server, image delayed** (Chrome, DevTools open on Network and Elements):
  1. `IMAGE_DELAY_MS=1500 npm run dev`. The terminal shows `http://localhost:8080/300x250/` and `delaying images by 1500 ms`. Open `http://localhost:8080/300x250/`. For about 1.5 s the page is blank white (the banner is hidden; since 2026-12-07 the branded placeholder shows instead). Then the whole EN banner appears at once **with** the Rome scene. Network shows `rome.svg` requests taking about 1.5 s. `#banner` has the classes `banner is-ready` and no `no-image`.
  2. Stop the server, then run `IMAGE_DELAY_MS=5000 npm run dev` and reload. The page is blank for about 3 s (since 2026-12-07: the branded placeholder), then the banner appears in its **fallback**: `#0B3D5C` background, "London → Rome" pill and "Vela Air" at the top over plain colour, and the headline, "from £39", "Travel Jan to Mar 2027" and "Book now" in place. Nothing is clipped and there is no broken-image icon. `#banner` has the classes `banner no-image is-ready`. Keep watching: at about 5 s the `rome.svg` requests complete in Network, but the scene does **not** appear. Clicking still logs `Exit "Exit" invoked.`.
  3. Stop the server and run `npm run dev` with no env var. The banner appears with the scene immediately, as in feature 6. `IMAGE_DELAY_MS=abc npm run dev` prints `IMAGE_DELAY_MS must be a whole number of milliseconds` and exits.
- [ ] **By eye, built banner, real Enabler.** Run `npm run build`, then `cd dist && python3 -m http.server 8081`. Open `http://localhost:8081/300x250/` in Chrome with DevTools open, with **Disable cache** ticked in the Network tab:
  1. No throttling: the banner appears with the scene, there are no console errors, and Network shows `preload.js` 200.
  2. **Error fallback:** in Network, right-click the `rome.svg` request → **Block request URL**, then reload. The banner appears straight away in the fallback look (as in step 2 above, with `no-image` on `#banner`). The console shows only Chrome's `net::ERR_BLOCKED_BY_CLIENT` line(s) for `rome.svg` and no uncaught errors. Then remove the block: open the **Network request blocking** drawer (⋮ → More tools → Network request blocking), untick or delete the pattern, and reload.
  3. **Slow network, image in time:** set the Network throttling dropdown to **Slow 4G**, then reload. The page stays blank (since 2026-12-07: the branded placeholder) until everything has loaded, then the banner appears **with** the scene in one step. It never appears without the scene. Set throttling back to **No throttling**.
  4. **Slow network, timeout:** DevTools Settings (gear) → **Throttling** → **Add profile**: name `Latency 4s`, download `1000` kbit/s, upload `1000` kbit/s, latency `4000` ms. Select it in the Network throttling dropdown and reload. Every request takes at least 4 s, so the scene request (started at reveal time) cannot finish within the 3 s timeout. After the scripts arrive, the banner stays blank (since 2026-12-07: the branded placeholder) for about 3 s, then appears in the fallback with `no-image`. The scene stays hidden when `rome.svg` completes later. Set throttling back to **No throttling**.

### 2026-12-07 placeholder change

- [ ] `npm test` exits 0 (1047 tests). The test files are unchanged from the planner's version.
- [ ] `git diff --stat` shows only `src/shared/banner.css`, `src/shared/animate.js` and the two `Status:` lines (this spec, the README) changed.
- [ ] `npm run build` succeeds; every zip's weight is within a few hundred bytes of before and far under the 150 KB budget.
- [ ] `npm run dev`, `http://localhost:8080/dev/check.html` in headless Chrome over CDP, alone in its tab and in front: ends with "Done: 12 combinations, 0 with problems."
- [ ] **By eye, placeholder** (headless Chrome over CDP, `npm run dev`): for each of `/300x250/`, `/728x90/`, `/300x600/`, capture a screenshot about 200 ms after navigation (before Enabler init; confirm `#banner` has no `is-ready` at capture) and look at it: a `#1c2b36` box at the size, "Vela Air" in white at its corner position, the grey 1px border, nothing else (no route, scene, headline, price, period, CTA, badge). Then wait for `is-ready` plus the timeline (about 6 s) and capture again: the full EN end frame as before. `document.querySelector('.logo').getBoundingClientRect()` is identical in both captures.
- [ ] **By eye, image wait**: `IMAGE_DELAY_MS=2000 npm run dev`, `/300x250/`: during the wait after startup (`Banner.offerProblems` defined, no `is-ready`), the screenshot still shows the `#1c2b36` placeholder, not the feed colour `#0B3D5C`. Then the banner reveals with the scene and animates; the logo does not blink.
- [ ] **Click before reveal**: with `IMAGE_DELAY_MS=2000`, a CDP click on the banner before Enabler init logs nothing and throws no console error; a click after startup but before `is-ready` logs Enabler's exit for the EN `Exit_URL` once.
- [ ] GSAP blocked (`/300x250/` with the GSAP URL blocked via `Network.setBlockedURLs`): placeholder first, then the static end frame at `is-ready`.
- [ ] `npm run backup` PNGs look the same as before (end frame unchanged); re-render only if they differ.
- [ ] `npm run build`, then `python3 -m http.server 0 --bind 127.0.0.1 -d dist` (an OS-chosen port; never 8000 or 8081), then `npm run live-check -- http://127.0.0.1:<port>/` reports 0 problems.

## Open questions

1. In the fallback, the top 140 px of the 300x250 is plain colour behind the pill and logo. This is presentable, but it is empty. Should milestone 2 (or feature 8's frame 1) move the headline up or show a styled destination name under `.no-image`? The default is to leave it as specced here.
2. Should the 3000 ms timeout be per size, or set from the feed? The default is one shared constant.
3. (2026-12-07) A click on the placeholder after startup but before the image settles exits to the bound offer. If that should wait for the reveal instead, `main.js` would attach the exit in the preload callback; the default keeps today's order.
4. (2026-12-07) Enabler blocked or never initialised now leaves the placeholder on screen indefinitely (before: blank). The default accepts that as the better failure look.

## Changes

- 2026-12-07: The banner paints a branded placeholder (fixed brand colour `#1c2b36`, the static "Vela Air" logo and the 1px border) at first paint instead of staying blank until Enabler init, page load, visibility and the image preload finish; feed-driven content still appears only at `is-ready`, and the logo's frame-1 fade is removed so it stays put across the reveal.
