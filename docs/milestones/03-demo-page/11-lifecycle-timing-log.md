# 11. Lifecycle timing log

Status: done

Milestone 3, follow-up feature 11. See [README](README.md#11-lifecycle-timing-log). Builds on [feature 3](03-switches-and-replay.md) (`Demo.createController`, replay in place), [feature 5](05-broken-row-and-problems.md) (`#problems`, the polling list) and the banner lifecycle of milestone 1 ([03 startup](../01-core-template/03-enabler-startup.md), [07 preload and placeholder](../01-core-template/07-image-preload-with-fallback.md), [08 timeline](../01-core-template/08-three-frame-animation.md)).

## Goal

Show, next to the banner, how long each lifecycle step took in this browser just now: "Enabler ready 1.42 s", "Image loaded 1.61 s", "Animation finished 7.25 s". The banner records `performance.now()` at each step into one array on the `Banner` global (a few hundred bytes); the demo page, which already reads `Banner.offerProblems` from the same-origin iframe, reads that array and lists it. It answers "is it the Enabler, the image or the animation that is slow?" without opening devtools.

## Non-goals

- Production numbers. The page says the times are measured in this browser now; nothing claims ad-server or live timings.
- Console logging, beacons, or sending timings anywhere.
- Any change to banner behaviour or timing: reveal, placeholder, fallback, exit, animation and replay work exactly as now.
- Timing the demo page itself, the iframe's network fetches (resource timing), or GSAP per-frame events.
- A new top-level section on the page (the phone-order tests pin `<main>`'s four sections; the log lives inside `#problems`).

## Behavior

### Banner side

`Banner.timings` is an array of `{ step, ms }`, in the order recorded. `ms` is `performance.now()` at the moment of recording: milliseconds since the banner iframe document's navigation start (each iframe is its own document, so its own time origin). If `performance` is missing, not an object, has no `now` function, or `now()` throws, `ms` is `null`. Recording never throws, never logs and never changes what the banner does.

Steps (string keys), in their normal order:

| step | recorded when | where |
| --- | --- | --- |
| `start` | `startup.js` is evaluated (Enabler.js, GSAP, row, feed, offer and validate have already loaded and run, as the `<script>` order in every `src/sizes/*/index.html` puts them first) | `startup.js` |
| `init` | `whenReady` sees `Enabler.isInitialized()` true, or the INIT event fires | `startup.js` |
| `pageLoaded` | the same for `isPageLoaded()` / PAGE_LOADED | `startup.js` |
| `visible` | the same for `isVisible()` / VISIBLE | `startup.js` |
| `image-load` / `image-error` / `image-timeout` | the preload callback runs; exactly one, `'image-' + reason` | `main.js` |
| `revealed` | right after `is-ready` is added to `#banner` | `main.js` |
| `complete` | the GSAP timeline's `onComplete` fires | `animate.js` |
| `replay` | `Banner.replay()` is about to restart a timeline | `animate.js` |

- **Already-true conditions:** when `Enabler` is already initialised / the page already loaded / the banner already visible, the step is recorded when `whenReady` observes it (synchronously, while `main.js` runs), not when it really became true. So `init`, `pageLoaded`, `visible` can share one time; the list shows when the banner saw each step.
- `init`/`pageLoaded`/`visible` are recorded once per `whenReady` call (inside the existing once-only `proceed`), so stray repeat events add nothing.
- **GSAP missing:** `Banner.animate` returns `false` and nothing more is recorded: no `complete`. `Banner.replay()` returns `false` and records nothing.
- **onComplete:** `Banner.animate` attaches it with `current.eventCallback('onComplete', fn)` (real GSAP 3 Timeline API, called as a method), only when `current.eventCallback` is a function, so stand-ins without it keep working. `buildTimeline`'s signature and calls are unchanged.
- **Replay:** `Banner.replay()`, when there is a timeline, first cuts `Banner.timings` back to end at its last `revealed` entry (all of it is kept if there is none), then records `replay`, then calls `current.restart()` as now. GSAP fires `onComplete` again at the end, which records `complete`. So after any number of replays the list is the startup steps plus one `replay` and, once finished, one `complete`: bounded.
- `Banner.mark` and `Banner.timings` are read at call time in `main.js` and `animate.js`; `animate.js` checks `typeof Banner.mark === 'function'` (and `Array.isArray(Banner.timings)` before cutting) because its tests load it alone.
- `Banner.timings = []` and `Banner.mark` are defined by `startup.js` (it loads before `bind`, `fit`, `exit`, `preload`, `animate`, `main` in all three sizes). No new global: still only `Banner` and `devDynamicContent`.

### Demo side

All ES5, no banner code, reads only `env` / its arguments.

- `Demo.TIMING_LABELS`: step → label:
  `start` 'Banner scripts running', `init` 'Enabler ready', `pageLoaded` 'Page loaded', `visible` 'Banner visible', `image-load` 'Image loaded', `image-error` 'Image failed, fallback shown', `image-timeout` 'Image timed out, fallback shown', `revealed` 'Banner revealed', `complete` 'Animation finished', `replay` 'Replay started'.
- `Demo.NOT_MEASURED_TEXT` = `'not measured'`.
- `Demo.formatSeconds(ms)` (pure): a finite number ≥ 0 → seconds with 2 decimals and `' s'` (`1420` → `'1.42 s'`, `0` → `'0.00 s'`, `12346` → `'12.35 s'`); anything else (NaN, ±Infinity, negative, null, undefined, strings, objects) → `''`.
- `Demo.timingRows(timings)` (pure, never throws): new `[{ step, label, time }]` in input order; `time` is `formatSeconds(ms)` or `NOT_MEASURED_TEXT` when that is `''`. Entries that are not objects, whose `step` is not an own key of `TIMING_LABELS`, or whose reading throws are skipped. A non-array → `[]`.
- `Demo.readTimings(win)`: a new plain array of `{ step, ms }` copied from `win.Banner.timings` when it is an array, else `null` (no window, no Banner, cross-origin window that throws). Reads only `win`; never assigns.
- `Demo.createTimingLog(env)`, `env = { document, setTimeout, clearTimeout }`. Needs `#timings` and `#timings-list` (TypeError naming a missing id). On creation it unhides `#timings` and shows the waiting line. Returns `{ watch(frame) }`:
  - `watch` drops any earlier watch (token + `clearTimeout`), shows the waiting line (`li.timing-wait`, text `'Waiting for the banner…'`), then polls at once and every `Demo.FEED_POLL_MS` (250 ms) through `env.setTimeout`, reading `frame.contentWindow` again each time.
  - Each poll: `rows = Demo.timingRows(Demo.readTimings(win))`. If `rows` is non-empty and differs from what is shown (compare step and time of each row), the list is re-rendered: one `li.timing` per row holding `span.timing-label` (label) and `span.timing-time` (time), nothing else.
  - Stops when the last row's step is `complete`. Otherwise stops after `Demo.FEED_TIMEOUT_MS` (15 s) of polling, as the other pollers count it; if nothing was shown by then the list shows `li.timing-wait` `'The banner did not report its timeline.'`, otherwise the shown rows stay.
- `Demo.createController(env)`: new optional `env.onReplay(frame, state)`, called once after a replay in place (`Banner.replay()` returned `true`), with the same frame and a copy of the state. Not called when replay falls back to a reload (that goes through `load()` and `onFrame`). This covers both the Replay button and a click on the already-selected switch.
- `Demo.start`: creates the timing log after the problem list with the same timer env; `onFrame` also calls `timing.watch(frame)`; `onReplay` calls `timing.watch(frame)`. So the list resets on every switch (fresh iframe) and on every replay, and fills as the banner records.
- `demo/index.html`: inside `section#problems`, after `ul#problems-list`:

  ```html
  <div id="timings" class="timings" hidden>
    <h3 id="timings-heading">Banner timeline</h3>
    <p class="timings-note">Measured in this browser just now, in seconds since the banner's frame started loading. Off the ad server the Enabler runs in its local test mode, which waits on purpose: 1 s before Enabler ready, 1 s more before Page loaded and 0.5 s more before Banner visible. Live times depend on the device, the network and the ad server.</p>
    <ol id="timings-list" class="timings-list" aria-labelledby="timings-heading"></ol>
  </div>
  ```
  No `aria-live` (it updates several times a second during startup).
- `demo/demo.css`: `.timings` (16 px top margin), `.timings h3` and `.timings-note` matching the `.problems` heading and note sizes, `.timings-list` (no bullets, no padding, `font-variant-numeric: tabular-nums`), `.timing` (flex, label left, time right, `gap: 12px`), `.timing-time { white-space: nowrap; }`. No new `@media` block and no `order` (the phone-order test allows only `.stage` to have one). At 375 px the rows wrap inside the section; nothing scrolls sideways.
- Reachability walk (`test/reachability-walk.js`): unchanged. The log has no controls, so `controlsOf` does not see it, and the walk's pages (`start()`) create only the controller. A test pins that `#timings` holds no buttons or links.

## Design

| file | change |
| --- | --- |
| `src/shared/startup.js` | `Banner.timings = []`; `Banner.mark(step)`; `Banner.mark('start')` at the end of the IIFE; `Banner.mark('init' / 'pageLoaded' / 'visible')` inside each `waitFor`'s `proceed` (pass the step name into `waitFor`) |
| `src/shared/main.js` | in the preload callback: `Banner.mark('image-' + reason)` first (the callback gains its `reason` argument), `Banner.mark('revealed')` right after `is-ready`, before `Banner.animate(root)` |
| `src/shared/animate.js` | `Banner.animate`: after `buildTimeline`, attach onComplete via `eventCallback` when it exists; `Banner.replay`: cut + `mark('replay')` before `restart()` |
| `demo/demo.js` | `TIMING_LABELS`, `NOT_MEASURED_TEXT`, `formatSeconds`, `timingRows`, `readTimings`, `createTimingLog`; controller `onReplay`; `Demo.start` wiring; header comment lines for each |
| `demo/index.html` | the `#timings` block above |
| `demo/demo.css` | the rules above |

`Banner.mark`:

```js
Banner.mark = function (step) {
  var ms = null;
  try {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      ms = performance.now(); // a method call: a detached now() throws "Illegal invocation"
    }
  } catch (e) {
    ms = null;
  }
  Banner.timings.push({ step: step, ms: ms });
};
```

Decisions:
- `startup.js` owns the clock because it owns the lifecycle and loads before every other user of it; no new file, so script order and every `SCRIPTS` list stay as they are.
- Raw `performance.now()`, not rounded and not relative to `start`: the demo shows time since navigation start, which includes Enabler.js and GSAP downloads, the honest number for "how long until the viewer sees it".
- `eventCallback` instead of `gsap.timeline({ onComplete })`: keeps `buildTimeline` unchanged and its tests untouched; the guard keeps any stand-in without it working.
- `onReplay` in the controller instead of endless polling: the poller stays bounded (stops at `complete` or 15 s) and still refreshes after a replay in place.
- The log sits inside `#problems` so `<main>`'s sections, tab order and the phone-order tests are untouched; on phones it follows the problem list, under the banner and controls.

Weight: about 0.6 KB of source across the three banner files, roughly 250–350 bytes more per zip (the zips are ~19.3 KB against the 150 KB budget). `npm run build` prints the new numbers.

## Test plan

- `test/startup.test.js` (new tests at the end): `Banner.timings` is an array with `start` after load; the clock is read with `performance.now()` as a method (a fake `now` that throws without its `performance` as `this`); missing `performance`, no `now`, a throwing `now` → `ms: null` and no throw; events in order record `init`, `pageLoaded`, `visible` at their event times; already-true conditions record all three at load; a repeat VISIBLE adds nothing.
- `test/main.test.js` (new tests at the end; helpers extended, see below): full flow with a fake clock gives `start, init, pageLoaded, visible, image-load, revealed` with the right times, then `complete` when the timeline's onComplete fires; error and timeout give `image-error` / `image-timeout`; `revealed` is recorded after `is-ready` and before the timeline is built; replay cuts back to `revealed`, adds one `replay`, and onComplete adds `complete`; two replays still give one `replay`; GSAP missing → no `complete`, replay records nothing; no console calls for a clean row; no `performance` → every `ms` null and the banner still reveals.
- `test/demo.test.js` (new section at the end): `formatSeconds`, `TIMING_LABELS`, `timingRows`, `readTimings` (incl. cross-origin), `createTimingLog` (missing ids, waiting line, rows as spans, stop at `complete`, newer watch wins, timeout text, rows kept at timeout), controller `onReplay` (button, same-switch click, not on reload), `Demo.start` end to end (switch and Replay reset the list), and the markup (`#timings` inside `#problems` after the list, heading, note, no controls inside).
- Unchanged and must stay green: `test/demo-phone-order.test.js`, `test/reachability-walk.js` users, `test/animate.test.js`, placeholder/reveal tests in `test/main.test.js`, `test/backup.test.js`, `test/budget.test.js`.

Test helper changes (additive, no existing assertion changes) in `test/main.test.js`: `BROWSER_GLOBALS` gains `'performance'`; `loadBanner` takes `options.performance` (set as the `performance` global); `fakeGsap`'s Timeline gains `eventCallback(type, fn)` (method, needs `this`, records the call and keeps `fn` in `this.callbacks[type]`), like GSAP 3.14.2's.

## Acceptance criteria

- [ ] `npm test` passes, with the new tests and no edits to tests.
- [ ] `npm run build` passes; each zip grows by under 1 KB (print before/after).
- [ ] `npm run dev`, `/dev/check.html` in headless Chrome: "Done: 12 combinations, 0 with problems."
- [ ] On `dist/` served with `python3 -m http.server 0 --bind 127.0.0.1 -d dist`, headless Chrome at desktop width and at 375x800: "Banner timeline" is visible under the problem list, rows are in order `Banner scripts running`, `Enabler ready`, `Page loaded`, `Banner visible`, `Image loaded`, `Banner revealed`, `Animation finished`, times increase and are plausible (Animation finished ≈ revealed + 5.6 s); after a switch the list resets and refills; after Replay it ends `Banner revealed`, `Replay started`, `Animation finished` (~5.6 s later); with "Failing image (simulated)" the image row reads "Image failed, fallback shown"; no sideways scroll at 375 px and the banner is still first.
- [ ] `npm run live-check` against that local dist: 0 problems.
- [ ] Status set to `built` here and in the README.

## Changes

- 2026-12-07: Added from a finding: the user wanted a time log on the demo page showing when the Enabler, page, image, reveal and animation steps happened, measured in the banner with `performance.now()` and listed beside it.
- 2026-12-07 (check): Three older tests contradicted this spec and were repaired, keeping their intent: `test/demo.test.js` (the `#problems` markup test now allows the `#timings` block after the list; the heading-order test expects `['1', '2', '3']`) and `test/startup.test.js` (the event-name test now forbids a string literal as `addEventListener`'s type or `waitFor`'s event argument instead of banning the words, which are now step keys). The timings note now says that the Enabler's local test mode waits 1 s, 1 s and 0.5 s on purpose (Enabler.js schedules its simulated INIT, PAGE_LOADED and VISIBLE events at 1000, 2000 and 2500 ms), so the gaps are not read as real slowness.
