# Three-frame animation

Status: done

Milestone 1, feature 8. See [README](README.md#8-three-frame-animation) and [plan.md](../../plan.md).

## Goal

Once the preload has finished and the banner is revealed, a short GSAP timeline plays in three frames: (1) the destination scene and the route, (2) the price and travel period, (3) the CTA end frame. It runs 5.6 s, well under Studio's 15 s limit, and ends on the CTA frame, which is exactly the static CSS layout. GSAP loads from Google's ad CDN.

The frame timings are data (`Banner.FRAMES`), kept apart from the GSAP calls (`Banner.buildTimeline(gsap, root, frames)`). This lets node tests check the timings, and the calls made from them, without a browser. The code is a new shared classic script, `src/shared/animate.js`. `main.js` calls `Banner.animate(root)` inside the preload callback, right after `is-ready`. If GSAP failed to load, `Banner.animate` does nothing, and the banner shows its static end frame instead of a blank box.

## Non-goals

- No `prefers-reduced-motion` handling. No looping, no repeats, no CTA pulse or hover effects.
- No per-size frame data. Milestone 2 may give `Banner.FRAMES` per-size overrides. A missing target is already skipped (see `buildTimeline`).
- No text fitting and no badge (milestone 2).
- No GSAP plugins, no `gsap.registerPlugin`, no `gsap.to` / `fromTo` / `set`.
- No change to `feed.js`, `offer.js`, `startup.js`, `bind.js`, `exit.js`, `preload.js`, `banner.css`, `size.css`, `build/build.js` or `build/serve.js`.
- The demo page's replay button is milestone 3. This feature only adds the cheap `Banner.replay()` that the button will call.

## Behavior

### The Google-hosted GSAP, as checked (2026-12-06)

- **URL used: `https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js`**. It returns HTTP 200 with `content-type: text/javascript` and 72 779 bytes. The header reads `GSAP 3.14.2`, and the sha256 is `c174bfce53a729418d57a8ad8625e7247c793a22fef8e2851e3cfa3de9cd8280`. Loaded as a `<script>` in Chrome, it defines `window.gsap` with `gsap.version === '3.14.2'`.
- The Studio-documented `gsap_3.12.5_min.js` is a **404** on that path today: Google returns a 43-byte `image/gif`. These were probed on the same `cached_libs/gsap_<v>_min.js` pattern. The ones that answer 200 are 3.5.1, 3.8.0, 3.9.1, 3.11.1, 3.11.5, 3.14.1 and 3.14.2. All 3.12.x and 3.13.x versions tried were 404 (3.12.0–3.12.8, 3.13.0, 3.13.1), and so were 3.14.3 and 3.15.0. 3.14.2 is the newest one hosted, so it is the one used.
- The real shape, as checked in Chrome:
  - `gsap` is a plain object. `gsap.timeline(vars)` is an own property and returns a `Timeline`.
  - `from`, `addLabel`, `restart`, `progress`, `kill` and `duration` live on `Timeline.prototype` and use `this`. A detached `restart` throws `Cannot read properties of undefined (reading 'play')`. A detached `from` does **not** throw. It silently adds the tween to GSAP's global timeline instead of yours, which is worse. **Always call them as methods: `tl.from(...)`.**
  - `tl.from(...)` and `tl.addLabel(...)` return `tl`.
  - A `from` tween's start values are applied by the first animation frame, before paint. Measured: inside the first `requestAnimationFrame` after building, `.price` already has `opacity: 0` and `translate(-16px, 0px)`. So building the timeline in the same task as `is-ready` gives no flash of the end frame.
  - `tl.restart()` puts the `from` values back at once, then plays again.
  - A finished timeline is removed from `gsap.globalTimeline` (autoRemoveChildren). Read the total from `Banner.timelineDuration(Banner.FRAMES)`, not from GSAP's global timeline.
- **Tests:** `test/build.test.js` already allows any `https://s0.2mdn.net/....js`, so its checker needs no change. The planner did change two lines, described under Test plan.

### `src/shared/animate.js`

This is a classic ES5-style script like `preload.js`: `var Banner = Banner || {};`, an IIFE, no arrows, no `let`/`const`/`class`, no spread, no `?.`, no template literals, no module syntax and no `Promise`. It never names `document`, `window`, `dynamicContent`, `Enabler`, `TweenMax`, `TweenLite` or `TimelineMax`. It has no `.to(`, `.fromTo(` or `.set(` calls. It reads nothing at load (in particular not `gsap`). It adds exactly five properties to `Banner`: `FRAMES`, `timelineDuration`, `buildTimeline`, `animate` and `replay`. It adds no other globals.

#### `Banner.FRAMES`: the frame timings (data, exactly this)

```js
Banner.FRAMES = [
  {
    name: 'destination',
    start: 0,
    tweens: [
      { target: '.scene', at: 0, duration: 0.8, from: { opacity: 0 }, ease: 'power1.out' },
      { target: '.scene', at: 0, duration: 2.5, from: { scale: 1.08 }, ease: 'power1.out' },
      { target: '.route', at: 0.4, duration: 0.5, from: { opacity: 0, y: -8 }, ease: 'power2.out' },
      { target: '.headline', at: 0.8, duration: 0.6, from: { opacity: 0, y: 12 }, ease: 'power2.out' }
    ]
  },
  {
    name: 'offer',
    start: 2.5,
    tweens: [
      { target: '.price', at: 0, duration: 0.5, from: { opacity: 0, x: -16 }, ease: 'power2.out' },
      { target: '.period', at: 0.2, duration: 0.5, from: { opacity: 0, x: -16 }, ease: 'power2.out' },
      { target: '.badge', at: 0.4, duration: 0.5, from: { opacity: 0, x: 16 }, ease: 'power2.out' }
    ]
  },
  {
    name: 'cta',
    start: 5,
    tweens: [
      { target: '.cta', at: 0, duration: 0.6, from: { opacity: 0, scale: 0.6 }, ease: 'back.out(2)' }
    ]
  }
];
```

- `start` is in seconds from the start of the timeline. `at` is in seconds from the frame's `start`. `from` holds the values the element animates **from**. It always animates to its CSS layout.
- On screen:
  - **Frame 1 (0–2.5 s):** the scene fades in over 0.8 s with a 2.5 s settle from 108 % scale. The route pill drops in at 0.4 s. The headline rises in at 0.8 s. The logo is not animated: it is already on screen in the placeholder before the reveal. Then the frame holds.
  - **Frame 2 (2.5–5 s):** the price slides in from the left, with the travel period 0.2 s behind it and the badge (milestone 2, feature 3) sliding in from the right 0.4 s after the price, ending at 3.4 s. Then the frame holds.
  - **Frame 3 (from 5 s):** the CTA pops in, ending at **5.6 s**. That is the end frame, and it stays.
- The structure is cumulative: each frame adds to the previous one, and nothing leaves. Every element sits in a fixed place in the 300x250 layout, so the frames never overlap.
- At scale 1.08 the 140 px scene grows 5.6 px on each side. Its lower edge stays above the headline at 150 px, and `.banner` clips the top.
- The rules that the tests pin (milestone 2 may change the numbers within them):
  - There are three frames, named `destination`, `offer` and `cta`, in that order. `start` begins at 0 and rises strictly.
  - Each tween has exactly the keys `target`, `at`, `duration`, `from` and `ease`. `target` is a single `.class` selector present in `index.html`. `at` is ≥ 0. `0 < duration ≤ 4`. `ease` is a non-empty string. `from` holds only numeric `opacity`, `x`, `y` or `scale`, so there is no repeat, yoyo, delay or callback.
  - Frame 1 animates `.scene` and `.route`. Frame 2 animates `.price` and `.period`. Frame 3 animates `.cta`. Each selector belongs to one frame only.
  - Each tween ends (`frame.start + at + duration`) no later than the next frame's `start`. The single last-ending tween is `.cta`.
  - The offer frame starts at about 2.5 s and the CTA frame at about 5 s (each within 0.15 s).
  - The total is under 15 s, and about 5.6 s (within 0.15 s).

#### `Banner.timelineDuration(frames)` → number (pure)

- If `frames` is not an array, it throws a `TypeError` whose message contains `frames`.
- It returns the maximum of `frame.start + tween.at + tween.duration` over all tweens, or `0` when there are none. A frame with no tweens adds nothing. For `Banner.FRAMES` it returns `5.6`.

#### `Banner.buildTimeline(gsap, root, frames)` → the timeline

- Argument checks, in this order. Each failure throws a `TypeError` with no calls made:
  1. `gsap` is not a non-null object with a `timeline` function → the message contains `gsap`.
  2. `root` is not a non-null object with a `querySelector` function → the message contains `root`.
  3. `frames` is not an array → the message contains `frames`.
- Then:
  1. `var tl = gsap.timeline();`, called with no arguments, as a method call on `gsap`.
  2. For each frame, in order:
     - `tl.addLabel(frame.name, frame.start)`;
     - then, for each tween in order, `var el = root.querySelector(tween.target)`. If `el` is `null`, skip the tween: no GSAP call, because GSAP only warns about missing targets. Otherwise call `tl.from(el, vars, frame.start + tween.at)` with exactly three arguments.
  3. `vars` is a **new** object for each tween: a copy of the `from` properties plus `duration` and `ease`. GSAP writes into its vars object, so never pass `tween.from` itself. `Banner.FRAMES` is never mutated.
- Returns `tl`. It does not call `play`, `restart`, `progress` or `kill`. A new GSAP timeline plays on its own from the next tick.
- Every Timeline call is a method call on `tl`. Never store a method and call it detached (see above).

#### `Banner.animate(root)` → boolean

- It reads the global `gsap` **at call time**. If `typeof gsap === 'undefined'`, `gsap` is `null` or not an object, or `typeof gsap.timeline !== 'function'`, it returns `false` and does nothing else. It does not even look at `root`. This is the "GSAP failed to load" path. The banner then stays in its static CSS layout, which is the full end frame.
- If a previous timeline exists (from an earlier `animate` call), it calls `previous.progress(1)` and then `previous.kill()`, each as a method call, before building again. The `progress(1)` matters: `from` tweens capture the element's current values as their end values, so a new build on top of a half-run timeline would animate to the wrong values.
- It then builds `Banner.buildTimeline(gsap, root, Banner.FRAMES)`, reading `Banner.FRAMES` at call time, and keeps the result as the current timeline (a variable inside the IIFE, not on `Banner`). It returns `true`.
- If `root` is bad, the `TypeError` (naming `root`) from `buildTimeline` propagates. Errors are not caught, as in the earlier features.

#### `Banner.replay()` → boolean

- If there is no current timeline (no `animate` yet, or GSAP missing), it returns `false`.
- Otherwise it calls `timeline.restart()` as a method call and returns `true`. Milestone 3's demo page calls this through the iframe: `frame.contentWindow.Banner.replay()`. The demo page and the banner are served from the same origin.

### `src/shared/main.js`

The preload callback becomes:

```js
Banner.preloadImage(offer.imageUrl, Banner.IMAGE_TIMEOUT_MS, function (ok) {
  if (!ok) {
    root.classList.add('no-image');
  }
  root.classList.add('is-ready');
  Banner.animate(root);
});
```

- The animation starts only after `is-ready`, in the same callback. If `animate` ever throws, the banner has already been revealed. The `from` values are applied before the first paint (see above), so the end frame never flashes.
- In the no-image fallback (error or timeout), the animation still runs. The `.scene` tweens move a `display: none` element, which is harmless. On screen, frame 1 is the route pill and the headline arriving over the background colour, next to the logo, which is already in place (it is not animated since the 2026-12-07 change), and frames 2 and 3 are as normal.
- `main.js` never names `gsap` (a test checks this). It still never names `Enabler`, `Image` or `setTimeout`, and it adds no globals. The source contains `Banner.animate(root)`.

### `src/sizes/300x250/index.html`

- Add `<script src="https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js"></script>` right after the Enabler script.
- Add `<script src="animate.js"></script>` between `preload.js` and `main.js`.
- The final order is: Enabler URL, GSAP URL, `feed.js`, `offer.js`, `startup.js`, `bind.js`, `exit.js`, `preload.js`, `animate.js`, `main.js`. Nothing else changes.
- Both external scripts are plain, synchronous `<script src>` tags, like the Enabler. If the GSAP request fails, the browser carries on with the next script.

### CSS

No change. The tests confirm that neither stylesheet sets `opacity: 0` or `display: none` on a text element, and that the only `visibility: hidden` rule is `.banner`'s own. The CSS layout stays the end frame. That is what makes "GSAP missing" safe.

### Build and dev server

No change. Both pick up `src/shared/animate.js` automatically. `npm run build` now prints `dist/300x250: 12 files`.

## Design

- **Files**: add `src/shared/animate.js`. Edit `src/shared/main.js` (one line) and `src/sizes/300x250/index.html` (two lines).
- **Data apart from GSAP calls.** `FRAMES` and `timelineDuration` are pure, so "under 15 s" is a node test. `buildTimeline` takes `gsap` and `root` as parameters so a recording fake can stand in for them. `animate` is the only function that reads the real global, at call time, like `exit.js` reads `Enabler`.
- **`from` tweens only.** Each element animates from a hidden or offset state to its CSS position, so the CSS layout is always the end frame. This gives three things at once:
  - the timeline ends on the CTA frame;
  - a missing GSAP leaves a complete, static end frame (this is the backlog item "Static end frame if GSAP fails to load");
  - nothing in the CSS hides content waiting for JavaScript.
- **Cumulative frames, not replacing ones.** The 300x250 layout puts every element in its own fixed place. A build-up reads well at this size, needs no layout change, and leaves the full message on the end frame, which is what most viewers see.
- **5.6 s total** (was 8.1 s; see Changes): a 2.5 s first frame (the headline has landed by 1.4 s, leaving about 1 s to read it), 2.5 s for the offer, then the CTA. Only the frame starts and the scene's scale settle (4 s → 2.5 s, so it ends by the offer frame) change; every other `at`, `duration`, `from` and `ease` is as before, so the look is the same, only quicker. Still well under 15 s.
- **Labels per frame** (`destination`, `offer`, `cta`) cost nothing and make the frames visible in GSAP DevTools, and seekable later (`tl.seek('cta')`).
- **GSAP 3.14.2**: the newest version Google hosts at `cached_libs/` (see the probe above). The Studio-documented 3.12.5 path is a 404 today.
- **Fakes shaped like the real GSAP.** The test fake's `Timeline` methods live on the prototype and throw `TypeError('Illegal invocation ...')` without a Timeline as `this`. The real `from` misbehaves silently instead, which a test could not see, so the fake is stricter. `gsap.timeline` is an own function, as in the real library.

## Test plan

These tests are written by the planner. Do not edit them. They use CommonJS, `node:test` and `node:assert/strict`.

- **New `test/animate.test.js`** (23 tests): loads `animate.js` in `node:vm` with the fake GSAP described above and a fake root whose `querySelector('.class')` returns one fake element per class in `index.html`. It covers:
  - ES5 style, no `gsap` use at load, from tweens only;
  - loading defines only `Banner` with the five keys, and keeps an existing `Banner`;
  - the `FRAMES` rules listed above;
  - `timelineDuration`: the real total is under 15 s and between 6 and 10 s, the arithmetic, and the `TypeError`;
  - `buildTimeline`: call order, labels, vars and positions, a built duration under 15 s that equals `timelineDuration`, fresh vars, no mutation, missing targets skipped, and the `TypeError`s with no calls made;
  - `animate`: gsap missing, null or without `timeline` gives `false` with nothing touched; `gsap` and `FRAMES` are read at call time; a bad root throws; calling twice runs `progress(1)` and `kill` on the old timeline before building a new one;
  - `replay`: `false` before `animate`, and `restart` as a method call after it.
- **Changed `test/main.test.js`** (the spec requires these updates):
  - `SCRIPTS` gains `animate.js` between `preload.js` and `main.js`. `BROWSER_GLOBALS` gains `gsap`.
  - The fake element gains `querySelector('.class')` over a new `descendants` list, which holds every tag under `#banner`. `children` and `bound` stay the data-bound tags, as before.
  - A fake GSAP is added. Its prototype methods need `this`, and its `timeline()` records `#banner`'s classes at call time. `loadBanner(initial, { gsap: false })` leaves `gsap` undefined.
  - New tests:
    - main.js calls `Banner.animate(root)` and never names `gsap`;
    - no timeline is built before startup or while the image is loading;
    - a load builds exactly one timeline, after `is-ready` and without `no-image`, with from tweens on elements under `#banner` and the labels `destination`, `offer` and `cta`;
    - error and timeout each build one timeline after `no-image` and `is-ready`;
    - with GSAP missing, the banner is still revealed with no error, `replay()` is `false`, and no `gsap` stand-in is defined.
  - The existing tests are unchanged in substance.
- **Changed `test/layout.test.js`** (the spec requires these updates):
  - `GSAP_URL` and `EXTERNAL` constants are added.
  - `SCRIPTS` becomes Enabler, GSAP, …, `preload.js`, `animate.js`, `main.js`.
  - The external-URL test now expects exactly `[ENABLER_URL, GSAP_URL]`.
  - The local-refs test excludes both external URLs.
  - New test: neither stylesheet uses `opacity: 0` or sets `display: none` on a text element, and only `.banner` is `visibility: hidden`.
- **Changed `test/build.test.js`** (two small changes, made by the planner):
  - In the reference-checker test, the "good" example was the 404 URL `gsap_3.12.5_min.js`. It is now the confirmed `GSAP_URL` (a new constant).
  - The real-build test also asserts that the built `index.html` references `GSAP_URL`.
  - `isAllowedExternal` is **unchanged**: its `^https://s0\.2mdn\.net/[^\s?#]+\.js$` already accepts the confirmed URL.

Planner's run before implementation: `npm test` → 196 tests, 152 pass, 44 fail:

- `animate.test.js`: all 23 fail (ENOENT `src/shared/animate.js`);
- `main.test.js`: 17 of 19 fail (the bundle cannot load the missing `animate.js`, plus the `Banner.animate` source check);
- `layout.test.js`: 3 fail (script order, the external URLs, the local-refs count);
- `build.test.js`: 1 fails (the built `index.html` does not reference `GSAP_URL`).

The planner also ran the tests against a throwaway reference implementation, which passed all 196, and then removed it. Mutations of that implementation were caught: a detached `tl.from` failed 16 tests, a detached `restart` 2, and `animate` before `is-ready` 2.

### Snappier timeline (2026-12-07 change)

- **Changed `test/animate.test.js`** (by the planner, do not edit):
  - New test `FRAMES: the snappier timeline, the offer frame at about 2.5 s and the CTA frame at about 5 s`: `offer.start` and `cta.start` within 0.15 s of 2.5 and 5.
  - `timelineDuration: the real FRAMES total is under 15 s (about 5.6 s, the snappier timeline)` replaces the "between 6 and 10 s" check with "within 0.15 s of 5.6" (and still under 15 s).
  - The existing rules still hold and catch a half-done change: a frame's tweens end by the next frame's start (so the scene's scale settle must shrink to ≤ 2.5 s), the CTA ends last, the badge ends at least 1 s before the CTA frame (3.4 ≤ 4).
- Planner's run before the change: `npm test` → 1037 tests, 1035 pass, 2 fail (exactly the two above: `offer` starts at 4, `cta` at 7.5; total 8.1).
- **Dev scripts: no change.** `dev/render-backup.js`, `dev/live-check.js` and `dev/overflow-check.js` (and `DevCheck.runAll` in `dev/check.html`) read the wait from the page, `Banner.timelineDuration(Banner.FRAMES) * 1000 + 500`, so they shorten on their own (8.6 s → 6.1 s after `is-ready`). Their fixed timeouts (ready, page load) stay as generous as they are. Only the header comment of `dev/render-backup.js` ("about 11 s per size") states the old timing and becomes "about 9 s per size".
- **Backup images**: `backup/*.png` are rendered at the CTA end frame, which is the CSS layout and unchanged, so they should look the same. The executor re-renders them (`npm run backup`) and looks at all three. A re-render is not byte-stable (anti-aliasing); a changed file that looks the same is fine.
- **Docs that state the old timing as a current fact** (the executor updates the numbers only, nothing else):
  - `docs/milestones/02-sizes-and-markets/03-badge.md` line ~97: badge ends at 3.4 s, 1.6 s before the CTA frame; total 5.6 s.
  - `docs/milestones/02-sizes-and-markets/06-728x90-layout.md` lines ~142–143: CTA lands at 5.6 s (wait about 10 s); price, period and badge at 2.5 s; CTA at 5 s.
  - `docs/milestones/02-sizes-and-markets/07-300x600-layout.md` line ~129: ~2.5 s and ~5 s.
  - `docs/milestones/02-sizes-and-markets/08-combination-check.md` line ~66: 5.6 s + 0.5 s today.
  - `docs/milestones/03-demo-page/03-switches-and-replay.md` line ~262: the CTA fades in again at about 5 s.
  - `docs/milestones/04-package-and-publish/06-static-backup-images.md` line ~108: 5.6 s today.
  - `docs/milestones/04-package-and-publish/10-live-link-check.md` line ~35: about 10 s per banner, 11 x 10 s ≈ 110 s, total about 2–2.5 minutes (worst case unchanged).
  - The root `README.md` states no timings: no change.

## Acceptance criteria

- [ ] `npm test` exits 0 with every test passing, old and new (Node 20+; checked on v26.14.0). That was 196 tests when the feature was built; 1037 since the 2026-12-07 change.
- [ ] **2026-12-07 change:** `npm test` exits 0, 1037 tests, all pass. `test/` is unchanged from the planner's version. Only `src/shared/animate.js` (the `FRAMES` numbers: offer `start: 2.5`, cta `start: 5`, the `.scene` scale tween `duration: 2.5`; the header comment may stay) and the docs listed under "Snappier timeline" (plus the one comment in `dev/render-backup.js`) change. `Banner.timelineDuration(Banner.FRAMES)` is `5.6` (floating point: within 1e-9).
- [ ] **2026-12-07 change:** `npm run build` succeeds and prints its weights as before (animate.js grows by at most a few bytes). `npm run dev`, `/dev/check.html` in headless Chrome over CDP, alone in its tab and in front, ends with "Done: 12 combinations, 0 with problems." `npm run backup` writes three PNGs that look like the CTA end frame (scene, route, logo, headline, price, period, badge for EN, "Book now"). `npm run live-check -- http://127.0.0.1:<port>/` against `python3 -m http.server` serving `dist/` on an OS-chosen free port bound to 127.0.0.1 reports 0 problems.
- [ ] The test files are unchanged from the planner's version (`test/animate.test.js`, `test/main.test.js`, `test/layout.test.js`, `test/build.test.js`).
- [ ] Only `src/shared/animate.js` is added. Only `src/shared/main.js` and `src/sizes/300x250/index.html` are changed in `src/` (plus the `Status:` lines when checked). `build/` and the CSS are untouched.
- [ ] `animate.js` and `main.js` are ES5 style (eyeball: no `=>`, `let`/`const`, `...`, `?.` or `Promise`). Every GSAP call is a method call (`gsap.timeline(`, `tl.from(`, `tl.addLabel(`, `.restart(`, `.progress(`, `.kill(`).
- [ ] `npm run build` prints `dist/300x250: 12 files`, and `ls dist/300x250` includes `animate.js`.
- [ ] **By eye, built banner, real Enabler and GSAP.** Run `npm run build`, then `cd dist && python3 -m http.server 8081`. Open `http://localhost:8081/300x250/` in Chrome with DevTools open (Console and Network):
  1. Network shows `gsap_3.14.2_min.js` 200 from `s0.2mdn.net` and `animate.js` 200 from `localhost:8081/300x250/`. In the console, `gsap.version` prints `'3.14.2'`, and there are no errors.
  2. Before `is-ready` the branded placeholder shows (`#1c2b36`, "Vela Air" and the border; since the 2026-12-07 change in feature 7). At `is-ready` it turns into a plain `#0B3D5C` box with "Vela Air" still in place. The Rome scene fades in over it and settles. "London → Rome" arrives at about 0.4 s, and "Rome is closer than you think" rises in at about 0.8 s. Price, period and CTA are **not** visible yet, and the end frame never flashes before the animation.
  3. At about 2.5 s, "from £39" slides in from the left, with "Travel Jan to Mar 2027" just behind it.
  4. At about 5 s, the yellow "Book now" pops in (a slight overshoot). From about 5.6 s nothing moves: the banner is the full layout, as in feature 7, which is the CTA end frame.
  5. In the console, `Banner.timelineDuration(Banner.FRAMES)` prints `5.6`. `Banner.replay()` returns `true` and the three frames play again from a plain box with the logo (the banner stays revealed; it does not go back to the placeholder). Clicking during the animation still logs `Exit "Exit" invoked.`.
- [ ] **By eye, slow image (dev server):** run `IMAGE_DELAY_MS=1500 npm run dev` and open `http://localhost:8080/300x250/`. The image is requested only after Enabler's startup events (about 2.5 s after load, as measured), so for about 4 s (Enabler startup plus the 1.5 s delay) the page shows only the branded placeholder (blank before the 2026-12-07 change in feature 7), and the animation starts only when the banner appears, with the scene fading in. Then run `IMAGE_DELAY_MS=5000 npm run dev` and reload. About 3 s after the image request (about 5.5 s after load), the fallback (`no-image`) appears and animates: the route at about 0.4 s (the logo is already in place), the headline at about 0.8 s, the price and period at about 2.5 s, and the CTA at about 5 s, all over plain colour. The scene never appears, even after `rome.svg` completes 5 s after its request (about 7.5 s after load).
- [ ] **By eye, GSAP fails to load (built banner):**
  1. On the built banner from above, in Network, right-click `gsap_3.14.2_min.js` → **Block request URL**, then reload with **Disable cache** ticked.
  2. The console shows only Chrome's `net::ERR_BLOCKED_BY_CLIENT` for the GSAP URL, with no uncaught errors. `typeof gsap` is `'undefined'`.
  3. The banner appears at once in its full static end frame: the scene, route, logo, headline, price, period and "Book now" all visible, with nothing moving. `Banner.replay()` returns `false`. A click still logs the exit.
  4. Remove the block in the **Network request blocking** drawer and reload.

## Open questions

1. GSAP version: 3.14.2 is used because the Studio-documented 3.12.5 URL is a 404. If the README or the application should cite "Studio's documented GSAP", say so and pin 3.11.5 instead (also 200). The default is 3.14.2, the newest hosted.
2. The frames are cumulative (nothing leaves). A "true" three-frame build, where the headline makes way for the price and so on, would need layout changes per frame. The default is cumulative, revisited in milestone 2 when 728x90 (which has little room) arrives.
3. In the no-image fallback, frame 1 is plain colour for about 0.4 s before the route arrives. Milestone 2 could shorten that, for example by skipping the scene tweens under `.no-image`. The default is to leave it.

## Changes

- 2026-12-07: The banner felt slow, so the timeline is tightened: the price frame starts at 2.5 s instead of 4 s, the CTA frame at 5 s instead of 7.5 s, and the scene's scale settle lasts 2.5 s instead of 4 s, for a total of 5.6 s instead of 8.1 s; three frames, from tweens only, the Enabler-init wait, polite load, visibility wait and image preload are unchanged.
- 2026-12-07: The `.logo` tween is removed from frame 1, because the logo is already on screen in the branded placeholder before the reveal; see [07-image-preload-with-fallback.md](07-image-preload-with-fallback.md#branded-placeholder-before-the-reveal-2026-12-07-change).
