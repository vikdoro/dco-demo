# Enabler startup

Status: done

Milestone 1, feature 3. See [README](README.md#3-enabler-startup) and [plan.md](../../plan.md).

## Goal

A small shared script that runs the banner's start code only once Google Studio's Enabler is ready and the banner may load politely: first Enabler init, then host page load, then the banner being visible. This is the standard Studio lifecycle; doing it in one tested place means the layout, preload and animation code (features 4, 7, 8) just pass a callback and never touch Enabler events themselves.

## Non-goals

- No DOM work, no reading of `dynamicContent`, no offer reading (feature 2 is called by the callback, not by this script).
- No exit handling (feature 6), image preload (feature 7) or animation (feature 8).
- No loading of the Enabler script itself (that is a `<script>` tag in the size's HTML, feature 4).
- No timeouts or fallbacks if a condition never arrives: a banner that is never initialised, loaded or visible correctly never starts.
- No `removeEventListener` requirement (a once-guard is enough; see Design).
- No changes to `feed.js`, `offer.js` or existing tests.

## Behavior

### `Banner.whenReady(callback)`

Calls `callback` once, after all three conditions hold, checked **in this order**, each one only after the previous one holds:

1. **Init.** If `Enabler.isInitialized()` returns true, go on at once; otherwise `Enabler.addEventListener(studio.events.StudioEvent.INIT, handler)` and go on when it fires.
2. **Page load (polite loading).** If `Enabler.isPageLoaded()` returns true, go on at once; otherwise listen for `studio.events.StudioEvent.PAGE_LOADED`.
3. **Visibility.** If `Enabler.isVisible()` returns true, go on at once; otherwise listen for `studio.events.StudioEvent.VISIBLE`.
4. Call `callback()` with no arguments.

Rules:

- **Order matters.** `isPageLoaded()` is not called, and no `PAGE_LOADED` listener is added, until init holds. `isVisible()` is not called, and no `VISIBLE` listener is added, until page load holds. (Enabler's state getters are not reliable before init, and this is the order Studio's own polite-load boilerplate uses.)
- **Already true means no listener.** For a condition whose getter already returns true, no listener is added for that event.
- **Synchronous when ready.** If all three getters return true, `callback` has run by the time `whenReady` returns.
- **Event types come from `studio.events.StudioEvent`.** The code reads `studio.events.StudioEvent.INIT`, `.PAGE_LOADED` and `.VISIBLE`; it never hard-codes their string values.
- **Once only.** `callback` runs at most once per `whenReady` call, even if an event fires again or more than once (e.g. `VISIBLE` dispatched twice).
- **Missing condition.** If any one condition never arrives, `callback` never runs.
- **Listeners ignore their arguments.** The handler may be called with an event object or nothing.
- **Return value** is `undefined`.
- **Independent calls.** Two `whenReady` calls each run their own callback once.
- **Globals are read at call time**, not at script load. Loading `startup.js` touches neither `Enabler` nor `studio`, so it can load in any order with other shared scripts as long as Enabler is present when `whenReady` is called.

### Errors

Thrown synchronously from `whenReady`, before any Enabler call:

- `callback` is not a function → `TypeError` (message contains `callback`).
- The global `Enabler` is not defined (or not an object) → `TypeError` (message contains `Enabler`).
- `studio.events.StudioEvent` is not reachable (`studio` undefined, or missing `events` / `StudioEvent`) → `TypeError` (message contains `StudioEvent`).

Note: in the real Enabler.js, `studio.events.StudioEvent` is a *function* (an event class with static `INIT`, `PAGE_LOADED` and `VISIBLE` constants), not a plain object, so the check accepts an object or a function; `undefined`, `null` and other primitives still throw the `TypeError`.

Use `typeof Enabler === 'undefined'` / `typeof studio === 'undefined'` checks, so an undeclared global gives the `TypeError` rather than a `ReferenceError`.

Errors thrown by `callback` itself are not caught.

## Design

- **New file `src/shared/startup.js`**, a classic browser script like `offer.js`: starts with `var Banner = Banner || {};`, assigns `Banner.whenReady`, keeps any properties already on `Banner`, and defines no other globals (helpers in an IIFE). No `import`/`export`/`require`/`module.exports`.
- **Globals, not injection.** The real Enabler exposes `Enabler` and `studio.events.StudioEvent` as globals, and the size HTML (feature 4) will simply call `Banner.whenReady(start)`. Tests load the file with `node:vm` into a context holding a fake `Enabler` and a fake `studio`, so no injection parameter is needed.
- **Chained steps, one per condition**, each a small function: `if (Enabler.isX()) next(); else Enabler.addEventListener(EVENT, next);`. Three nearly identical steps can share one helper `waitFor(isReady, eventType, next)` where `isReady` is a function calling the getter (keep `this` as `Enabler`: call `Enabler.isInitialized()`, not a detached reference).
- **Once-guard** with a local `started` flag inside each `whenReady` call, rather than `removeEventListener`: simpler, and safe whether or not Enabler re-dispatches an event. Guarding the final step is enough to satisfy "once"; guarding every step is also fine.
- **No arguments to `callback`.** The start code reads `dynamicContent` itself through `Banner.readOffer`; startup stays ignorant of the feed.
- **ES5-style syntax** (`var`, `function`, no arrows/spread/optional chaining), as in `offer.js`.

Expected size: about 40 lines.

Real-browser use (feature 4), for reference only:

```html
<script src="https://s0.2mdn.net/ads/studio/Enabler.js"></script>
<script src="feed.js"></script>
<script src="offer.js"></script>
<script src="startup.js"></script>
<script>Banner.whenReady(function () { /* bind offer, preload, animate */ });</script>
```

## Test plan

`test/startup.test.js` (written by the planner, do not edit), CommonJS with `node:test` and `node:assert/strict`. It loads `src/shared/startup.js` with `node:vm` into a context with a fake `Enabler` and fake `studio.events.StudioEvent` whose event-type values are deliberately odd strings (so hard-coded `'init'` etc. would fail). The fake records every call, keeps listeners per type, lets the test `fire(type)` (which flips the matching state to true, then calls listeners), and **throws** if `isPageLoaded` is called before init or `isVisible` before page load.

Covered:

- Classic script, no module syntax; loads in an empty context (no `Enabler`/`studio`) without error; defines only `Banner`; keeps existing `Banner` properties; makes no Enabler calls at load.
- All three already true: callback runs synchronously, once, and no listeners are added.
- Each condition arriving later as an event (init only, page load only, visible only), and all three arriving later in order: callback runs once, only after the last one.
- Order: no `PAGE_LOADED` listener / `isPageLoaded` call before init; no `VISIBLE` listener / `isVisible` call before page load.
- A state that became true before its turn (e.g. visible already true while waiting for init) is picked up by its getter without waiting for an event.
- Each of the three conditions never arriving: callback never runs.
- Events firing twice (and a stray re-fire after start): callback still runs once.
- Two `whenReady` calls each run their own callback once.
- Returns `undefined`.
- `TypeError`s for a non-function callback, missing `Enabler`, and missing `studio` / `studio.events` / `StudioEvent`, with no Enabler calls made.

## Acceptance criteria

- [ ] `npm test` exits 0, with every test in `test/startup.test.js`, `test/offer.test.js`, `test/feed.test.js` and `test/repo.test.js` passing (Node 20+; checked on v26.14.0).
- [ ] Test files are unchanged from the planner's version.
- [ ] Only `src/shared/startup.js` is added (plus this spec's and the README's `Status:` lines when the feature is checked); `feed.js` and `offer.js` are untouched.
- [ ] `src/shared/startup.js` uses ES5-style syntax (eyeball check: no `=>`, `let`/`const`, `...`, `?.`).
- [ ] Manual check against the real Enabler happens in feature 4, when a page exists to load it in.
