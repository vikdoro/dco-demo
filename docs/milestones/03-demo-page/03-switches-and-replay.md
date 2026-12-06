# Switches and replay

Status: done

Milestone 3, feature 3. See [README](README.md#3-switches-and-replay) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 1](01-demo-page-shell-and-build.md) (`demo/`, `DemoManifest`, `Demo.sizeNames`) and [feature 2](02-demo-state.md) (`Demo.parseState`, `stateToSearch`, `bannerUrl`, `normalise`, `LOCATIONS`, `IMAGE_MODES`).

## Goal

The demo page gets a viewer-location switch (London, Berlin, Budapest), a size switch (one button per built size) and a Replay button. A switch loads the banner for the new state in the iframe at that size. The address changes to the shareable link (`?loc=berlin&size=728x90`) without adding history entries. Replay restarts the banner's animation, or reloads the banner when it can't. A page opened from a shared link starts in that state. From the landing page, every location × size is at most two clicks away.

## Non-goals

- No broken-row button and no image-option button (features 5 and 6). The controller's `setState` is the hook they call, and `?broken=1` / `?image=fail` in the address already work.
- No feed table (4), problem list (5), weights or download links (8), landing copy, phone layout or scaling (9). On a narrow screen the 728x90 overflows its stage. That's feature 9's to fix.
- No change to `src/`, `build/`, `dev/`, or to the feature 1/2 functions' behaviour.
- No `pushState` and no `popstate` handling (see the address decision below).

## Key decisions

1. **Each state loads in a new `<iframe>` element that replaces the old one.** This was verified in headless Chrome 158. Changing `src` on an iframe that has already loaded adds a joint session-history entry: `history.length` went 2→3→4→5 over three switches, even though the page itself only calls `replaceState`. Back would then step through earlier banners while the address and buttons stayed put. The first load of a newly inserted iframe adds no entry: `history.length` stayed flat over every switch, and Back left the page. Two alternatives were rejected:
   - `contentWindow.location.replace(url)` also avoids the entry, but it leaves the `src` attribute stale, needs same-origin access, and is a second code path.
   - Accepting the entries would make Back and the buttons disagree.

   The new iframe copies `id`, `class` and `title` from the old one (so `#banner-frame` always finds it), gets `width`/`height` for the size, then `src`, and goes in with `parentNode.replaceChild(fresh, old)`. Each load is also a clean page for Enabler.
2. **The address uses `history.replaceState`, never `pushState`.** The address always shows the current state, so it can be copied at any moment, and Back leaves the demo (for example, back to the application that linked it). With no `pushState` there is no `popstate` handling. The URL is `location.pathname + Demo.stateToSearch(state, sizes)`. `location.pathname` is read at the time of each write, so the page works at any base path. The default state gives the bare path (`/`, not `/?`). The hash is dropped (the page uses none). Each call is `replaceState(null, '', url)`.
3. **Load does not rewrite the address.** A pasted address is kept exactly as typed, including unknown or messy parameters, and `history` is not called at all on load. The first click writes the canonical form.
4. **Load does not reload the iframe when the markup already shows the state.** The static `src="300x250/?row=en"` already matches the landing state, so the landing page has one banner load, not two. Otherwise (`?loc=berlin…`), load swaps in a new iframe once. That aborts the default banner's half-started load. This costs nothing visible and needs no change to `index.html`.
5. **When a change leaves `Demo.bannerUrl` the same, the banner replays.** This covers clicking the button that is already pressed, or a `setState` with no effect. The iframe is not reloaded and the address is not written.
6. **Replay asks the banner first, then reloads.** It calls `frame.contentWindow.Banner.replay()` inside a `try` and counts as replayed only when the call returns exactly `true`. Otherwise it reloads by loading the current state in a new iframe (the same path as a switch). That covers:
   - `contentWindow` is `null`;
   - `Banner` or `replay` is missing (the banner hasn't loaded yet);
   - `replay()` returns `false` (no timeline yet: the image is still loading, or GSAP is absent);
   - the call throws;
   - the frame is cross-origin (SecurityError).

   It never uses `location.reload()`. During a pending navigation the iframe's `contentWindow` is still the old document, so reloading it could reload the wrong page or cancel the new one. In Chrome, `Banner.replay()` was confirmed to restart the animation in the iframe: `.cta` opacity was 0 at 300 ms after the call and back to 1 by 9 s. Replay called 200 ms after a switch returned `reloaded`, and the banner then finished normally.
7. **The buttons are rendered by the script into empty containers that are hidden in the markup.** Without JS the page still shows the default banner, and it never shows buttons that do nothing. Labels come from `Demo.LOCATIONS[i].label` (cities, never languages) and from the manifest's size names, in manifest order. Adding a size or city needs no HTML change.
8. **A location click also clears `broken`** (`{ location: key, broken: false }`), as the README's feature 5 requires ("switching back to a normal location clears … the broken state"). While `broken` is on, no city button is pressed. A size click changes only `size`. Both keep `image`.
9. **Status line.** A `role="status"` paragraph shows `Showing <describeState>` after load and after each switch, and `Replaying <describeState>` after a replay. This announces the change to screen readers and shows the state in words. It's deliberately small.

## Behavior

### `demo/index.html`

The only change is a controls section at the top of `<main>`, before the stage. Everything else stays byte-identical, including the iframe line, which must not change (feature 1's tests pin it):

```html
  <main class="page-main">
    <section id="demo-controls" class="controls" aria-label="Banner options" hidden>
      <fieldset class="switch">
        <legend>Viewer location</legend>
        <div id="location-switch" class="switch-buttons"></div>
      </fieldset>
      <fieldset class="switch">
        <legend>Size</legend>
        <div id="size-switch" class="switch-buttons"></div>
      </fieldset>
      <button type="button" id="replay-button" class="replay-button">Replay</button>
      <p id="demo-status" class="status" role="status" aria-live="polite"></p>
    </section>
    <section class="stage" aria-label="Banner preview">
      … unchanged …
```

Tests pin the following:
- the controls section is the first `<section>` in `<main>`, has `id="demo-controls"`, `hidden` and a non-empty `aria-label`, and comes before the iframe;
- the two fieldsets have exactly the shape above;
- the Replay button and the status paragraph are exactly as above;
- the page has exactly one `<button>`;
- there are no `on…=` attributes and no `style=` attributes;
- the page doesn't contain the words London, Berlin or Budapest, or the size names 728x90 or 300x600.

### `demo/demo.css`

Add styles for the controls. Keep the existing rules. Pinned:
- a `[hidden] { display: none … }` rule, so `.controls { display: flex }` can never show the hidden section;
- a `[aria-pressed="true"]` style that clearly differs from unpressed (the prototype used dark fill and light text);
- a `:focus-visible` outline on the buttons.

Suggested, as in the prototype:
- `.controls` is a wrapping flex row with a 12px/24px gap;
- `.switch` fieldsets have no border, padding or margin, and `min-width: 0`;
- the legend is small and muted;
- `.switch-buttons` is a wrapping flex row with a 6px gap;
- `.switch-button` and `.replay-button` are at least 36px tall, with a 1px `var(--line)` border, 6px radius, white background and `font: inherit`;
- pressed buttons use `background: var(--ink)` and `color: var(--stage)`;
- the focus outline is `3px solid #2f6fde` with a 2px offset;
- `.status` is a full-width (`flex-basis: 100%`) muted 0.875rem line.

Don't use the word "gsap" anywhere in `demo/` (a build test scans every root file in `dist/` for it, comments included).

### `demo/demo.js`: new pure helpers (read only their arguments)

- **`Demo.sizeDimensions(size)`** returns `{ width, height }` as numbers for a string matching `/^[1-9]\d*x[1-9]\d*$/`, and `null` for anything else: `728X90`, `0x90`, `0728x90`, leading or trailing spaces, non-strings.
- **`Demo.describeState(state, sizes)`** normalises first, then returns `'<City label>, <size>'`, for example `'Berlin, 728x90'`. When `broken` is on it returns `'broken row, <size>'`. When `image` is not the first mode it appends `', ' + <that mode's label>`. Examples:
  - `'London, 300x250, Failing image (simulated)'`
  - `'broken row, 728x90'`

### `demo/demo.js`: `Demo.createController(env)`

`env = { document, history, location, sizes }`. All page access goes through `env`:
- `document` is document-like;
- `history` provides `replaceState`;
- `location` provides `pathname` (read at each write) and `search` (read once at creation);
- `sizes` is an array of size names, such as `Demo.sizeNames(DemoManifest)`.

The controller never reads the globals `window`, `document`, `location`, `history`, `self`, `top`, `parent`, `DemoManifest` or `Banner` (a test traps them).

On creation, in order:
1. Look up `#banner-frame`, `#demo-controls`, `#location-switch`, `#size-switch`, `#replay-button` and `#demo-status` with `document.getElementById`. If any is missing, throw a `TypeError` whose message contains that id. Check before changing anything.
2. Set `state = Demo.parseState(location.search, sizes)`.
3. Render one button per `Demo.LOCATIONS` entry into `#location-switch`, in order. Each is `createElement('button')` with `type="button"`, `class="switch-button"`, `aria-pressed`, `textContent` = the label, and its own click listener that calls `setState({ location: key, broken: false })`.
4. Render one size button per valid size into `#size-switch`. Sizes are those for which `Demo.sizeDimensions(size) !== null`, taken from `sizes` in order with duplicates dropped; none if `sizes` is not an array. Each button has the same shape, with text = the size name and a listener that calls `setState({ size })`.
5. Add a click listener on `#replay-button` that calls `replay()`.
6. Set `aria-pressed` on every switch button to the string `'true'` or `'false'`:
   - a location button is pressed when `!state.broken && state.location === key`;
   - a size button is pressed when `state.size === size`.
7. If `frame.getAttribute('src') !== Demo.bannerUrl(state, sizes)`, load the state (see *load* below). Otherwise leave the iframe untouched, as the same element.
8. Set the status `textContent` to `'Showing ' + Demo.describeState(state, sizes)`.
9. Show the controls: `controls.hidden = false`.
10. Don't call `history`.

It returns `{ getState, setState, replay, getFrame }`:
- **`getState()`** returns a new normalised copy of the state. Changing the copy doesn't change the controller.
- **`setState(change)`** builds `next = Demo.normalise(current + own properties of change, sizes)`. A non-object `change` adds nothing.
  - If `Demo.bannerUrl(next) === Demo.bannerUrl(current)`, it stores `next` and calls `replay()`. It doesn't load and doesn't write history.
  - Otherwise it stores `next`, then:
    1. loads it;
    2. updates `aria-pressed`;
    3. calls `history.replaceState(null, '', location.pathname + Demo.stateToSearch(state, sizes))`;
    4. sets the status to `'Showing ' + describeState`.

  It returns `getState()`. Features 5 and 6 call `setState({ broken: true })` or `setState({ image: 'fail' })` from their own buttons.
- **`replay()`** does the following:
  1. Inside a `try`: `var win = frame.contentWindow`. If `win`, `win.Banner` and `typeof win.Banner.replay === 'function'` are all there, and `win.Banner.replay() === true`, the result is `'replayed'`.
  2. Anything else, including a throw, gives `'reloaded'`, and the replay loads the current state.
  3. The status becomes `'Replaying ' + describeState`.
  4. It returns `'replayed'` or `'reloaded'`, never throws, and never writes history.
- **`getFrame()`** returns the banner iframe now in the page. It changes after each load. Later features also find the iframe with `getElementById('banner-frame')` at the moment they need it, never from a cached reference.

**load** (internal):
1. `fresh = document.createElement('iframe')`.
2. Copy `id`, `class` and `title` from the current frame with get/setAttribute, skipping any that are `null`.
3. Set `width` and `height` to `String(dims.width)` and `String(dims.height)` from `Demo.sizeDimensions(state.size)`.
4. Set `src` to `Demo.bannerUrl(state, sizes)`. Write attributes only: no inline style. Width and height are attributes, as in the markup.
5. `frame.parentNode.replaceChild(fresh, frame)`.
6. `frame = fresh`.

**DOM API used**: only these members. They are the ones the fake implements, so using anything else fails the tests.
- `document.getElementById` and `document.createElement`;
- on elements: `setAttribute`, `getAttribute`, `hasAttribute`, `removeAttribute`, `appendChild`, `replaceChild`, `removeChild`, `addEventListener`, `textContent`, `hidden`, `id`, `className`, `title`, `parentNode`, `children` and `firstChild`;
- on the iframe: `contentWindow`, plus `src`, `width` and `height` (which read back like the real ones).

Don't use `innerHTML`, `classList`, `dataset`, `querySelector`, `insertBefore` or `cloneNode`. Event objects have `target`, `currentTarget`, `preventDefault` and `stopPropagation`, and clicks bubble. Per-button closures (an IIFE per loop item, ES5) are the simplest option.

### `demo/demo.js`: `Demo.start()` and auto-start

- **`Demo.start()`** is the only code that reads browser globals, and it reads them at call time: `document`, `history`, `location`, and `DemoManifest` (read as `typeof DemoManifest === 'undefined' ? undefined : DemoManifest`). It returns `Demo.createController({ document, history, location, sizes: Demo.sizeNames(manifest) })`. A missing manifest gives `sizes = []`: no size buttons, 300x250.
- **The last statement of `demo.js`** starts the page only when it's loaded in it:

  ```js
  if (typeof document !== 'undefined' && document !== null && typeof document.getElementById === 'function' &&
      document.getElementById('demo-controls') !== null) {
    Demo.controller = Demo.start();
  }
  ```

  The page needs no inline script; `index.html`'s two scripts stay as they are. In node tests with no `document` this does nothing, and loading still defines only the global `Demo`. `Demo.controller` is the running controller, for features 4–6 and the console.
- Keep ES5 (no `let`, `const`, arrows, template literals, spread or `?.`), the existing IIFE style, and no new globals. The code must not match the build test's "defines Banner" regex: read `win.Banner`, never assign to anything named `Banner`. Update the file's header comment with one line each for `sizeDimensions`, `describeState`, `createController`, `start` and the auto-start.

### Two-click rule

The landing state is London, 300x250. Any (location, size) needs at most two clicks:
- one location click if the location differs;
- one size click if the size differs.

The two switches are independent: a location click keeps the size, and a size click keeps the location. A test walks every location × real manifest size, in both click orders, from a fresh landing page. It checks:
- the number of clicks is at most 2;
- the state, the iframe `src` and the dimensions are correct;
- there is exactly one load per click;
- `history.length` stays 1.

Feature 10 extends this to broken and the image option.

## Test plan

All the new tests are in `test/demo.test.js`, appended under `// --- switches and replay (milestone 3, feature 3)`. There are 25 of them.

The fake DOM is built by parsing the real `demo/index.html` `<body>` into nodes with real shapes:
- string attributes;
- `hidden`, `id`, `className` and `title` reflecting attributes;
- `textContent`;
- `appendChild`, `replaceChild` and `removeChild`;
- clicks that bubble.

The fake iframe works like Chrome:
- `src` reads back as an absolute URL;
- writing `src` on a connected frame starts a load;
- inserting a frame that has a `src` starts its first load;
- every load is logged in `doc.loads`;
- loading a frame that has already loaded adds a joint-history entry (`history.length += 1`);
- `contentWindow` is `null` when the frame isn't connected.

The fake `history.replaceState`/`pushState(state, title, url)` record each call and update the fake `location` the way a browser does. Fake windows:
- a same-origin window whose `Banner.replay` returns `true` or `false`, or throws;
- `{}` (no `Banner`);
- `null`;
- a cross-origin Proxy that throws a SecurityError on any read except `location`, and on anything read from that `location`.

Covered:
- markup (controls hidden, order, exact fieldsets, one button, no inline handlers or styles, no hard-coded labels);
- CSS (`[hidden]`, pressed, focus-visible);
- `sizeDimensions`;
- `describeState`;
- the landing page: buttons, labels, order, `type`, `class`, pressed state; no load; the same iframe; no history call; status;
- an opened `?loc=berlin&size=728x90`: one load at 728×90, no history call;
- a messy address is not rewritten;
- a location click: fresh iframe, old one detached, `replaceState(null, '', '/?loc=berlin')`, `aria-pressed`, status;
- size clicks resize the iframe;
- the address after a sequence of clicks is always pathname + `stateToSearch` and parses back; the default state gives `/`; only `replaceState`;
- base paths `/some/base/` and `/some/base/index.html`; `pathname` read at click time;
- clicking the pressed button replays;
- replay with a same-origin `Banner`;
- replay falls back to a fresh-iframe reload for each of the 7 failure cases, and the button never throws;
- `setState` merge, normalise, the broken hook (no city pressed, a city click clears it), the image hook, a size click keeps the image, bad input;
- `getState` copy; a no-op `setState` replays;
- `?broken=1` on load;
- `aria-pressed` values are always the strings `'true'`/`'false'`, with one pressed per group;
- two-click reachability over the real manifest;
- no sizes;
- trapped globals;
- missing elements → `TypeError` naming the id;
- `Demo.start` auto-start via globals in a vm context (`DemoManifest` from `manifestSource`);
- no auto-start without a `document` or `#demo-controls`, or with an odd `document`;
- a missing manifest.

**Existing tests changed: none.** All existing tests stay valid as written:
- `demo.test.js`'s page tests: the iframe line, the two scripts and "defines only Demo";
- `build.test.js`'s demo tests: no inline script or style, no `gsap` text, never defines `Banner`, one iframe with `src="300x250/?row=en"`;
- `serve.test.js`'s byte-for-byte `/`;
- `repo.test.js`'s `demo/` file list (still three files).

Current state: the 25 new tests fail (`Demo.createController`, `sizeDimensions` and `describeState` are missing; the markup and CSS aren't there yet). The other 41 demo tests pass, and the rest of the suite is unchanged (577 before). A scratch prototype of exactly this spec passed all 602 tests. The only exception was `repo.test.js`'s git-ignore check, which can't run without `.git` in the scratch copy.

## Acceptance criteria

- [ ] `npm test` passes with no test file edited (602 tests).
- [ ] Compared with the spec commit, the only files changed are `demo/index.html`, `demo/demo.js` and `demo/demo.css`. `src/`, `build/`, `dev/` and `test/` are untouched.
- [ ] `demo/demo.js` stays ES5, defines only `Demo`, and its header comment lists the new functions.
- [ ] By eye, with `npm run dev`, in headless or normal Chrome, one tab, about 13–14 s per banner. These checks were done on the prototype on 2026-12-06:
  - http://localhost:8080/ shows:
    - "Viewer location": London (pressed), Berlin, Budapest;
    - "Size": 300x250 (pressed), 300x600, 728x90;
    - Replay;
    - "Showing London, 300x250";
    - the London banner.

    Pressed buttons are dark-filled. Tab moves through London, Berlin, Budapest, 300x250, 300x600, 728x90, Replay, then the banner, with a visible focus ring. Enter or Space on a button switches.
  - Click Berlin. The address becomes `/?loc=berlin` and the banner restarts in German ("Barcelona: Sonne, Strand und Tapas warten auf Sie", "ab 49 €").
  - Click 728x90. The address becomes `/?loc=berlin&size=728x90`, and the iframe is exactly 728×90 with no scroll bar (the inner document's scroll size is 728×90). Check this in a window at least 800 px wide: in a narrower one the `.banner-frame` flex item shrinks below 728 px (feature 1's CSS; feature 9 fixes the narrow layout).
  - `history.length` in the console stays at its starting value (a fresh tab may already show 2) through any number of clicks. Back leaves the page.
  - When the animation has ended, click Replay. The animation restarts (the CTA fades in again at about 7.5 s) without reloading, and the status reads "Replaying Berlin, 728x90". Click Berlin again (already pressed): it replays too.
  - Click 300x600 and then Replay at once, before the banner has loaded. The banner reloads and finishes normally.
  - Paste http://localhost:8080/?loc=budapest&size=300x600 into a new tab. Budapest and 300x600 are pressed, and the Hungarian banner shows ("Gyönyörű Lisszabon egy rövid repülőútra", "19 990 Ft-tól").
  - http://localhost:8080/?broken=1&size=728x90 shows the fallback banner with no city pressed. Clicking London shows the London banner, and the address becomes `/?size=728x90`.
  - All 9 location × size combinations show their banner with `Banner.offerProblems` and `Banner.fitProblems` both `[]`, the iframe at its size, and no scroll bar inside. At 13–14 s per banner this walk takes about 2 minutes, so script it as a background job.
  - With JS disabled, or with `demo.js` blocked, the page shows only the default banner and no controls.
- [ ] By eye, the built site at a sub-path: `node build/build.js <scratch>/site/some/base`, `python3 -m http.server <port>` in `<scratch>/site`, then open `/some/base/` and click Berlin. The address becomes `/some/base/?loc=berlin` and the banner loads from `/some/base/300x250/?row=de`.
