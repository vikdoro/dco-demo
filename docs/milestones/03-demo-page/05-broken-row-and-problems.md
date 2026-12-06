# Broken row and problems

Status: done

Milestone 3, feature 5. See [README](README.md#5-broken-row-and-problems) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 3](03-switches-and-replay.md) (`Demo.createController`, `setState`, the broken hook) and [feature 4](04-feed-row-table.md) (`onFrame`, the polling feed table).

## Goal

A "Broken row" toggle next to the location switch loads the deliberately broken feed row. A short list under the banner, "What the banner fixed", says in plain English what the validator and the text fitter changed and that the image did not load. For a normal row it shows one clean line. This is the "bad rows are handled, not rendered broken" point of the plan, made visible without opening the console.

## Non-goals

- **No change to `src/`, `build/` or `dev/`.** The banner already exposes everything the page needs (see decision 1).
- **No marking of feed-table cells** from the problems (feature 4 left it possible). The list is the explanation; the table keeps showing raw values.
- **No image option** (feature 6) and no landing copy or phone layout (feature 9). The list wraps inside `.page-main` like the table does.
- **No change to feature 3's broken behaviour:** no city is pressed while broken, a city click clears broken, a size click keeps it.

## Measured in a real browser (headless Chrome, dev server, one tab, 2026-12-06)

Every combination, read from the demo page's iframe ~1.5 s after `#banner` got `is-ready`:

| Row | Size | `Banner.offerProblems` | `Banner.fitProblems` | `#banner` class |
|---|---|---|---|---|
| en | 300x250, 728x90, 300x600 | `[]` | `[]` | `banner is-ready` |
| de | 300x250, 728x90, 300x600 | `[]` | `[]` | `banner is-ready` |
| hu | 300x250, 728x90, 300x600 | `[]` | `[]` | `banner is-ready` |
| broken | 300x250, 728x90, 300x600 | the five below | `[]` | `banner no-image is-ready` |

The broken row's five problems, identical in all three sizes:

```js
{ field: 'headline',        reason: 'empty',   value: '',       used: 'Low fares across Europe' }
{ field: 'priceText',       reason: 'invalid', value: '#N/A',   used: '' }
{ field: 'cta',             reason: 'empty',   value: '',       used: 'Book now' }        // the sheet has ' '; readOffer trims it
{ field: 'backgroundColor', reason: 'invalid', value: '#0B3D5', used: '#1C2B36' }
{ field: 'exitUrl',         reason: 'empty',   value: '',       used: 'https://www.example.com/vela-air/' }
```

- **The missing image is not a validator problem.** `images/paris.svg` is a well-formed path, so `validateOffer` keeps it; the file is not in the build, the preload fails (`error`, fast: `naturalWidth` 0) and `main.js` adds `no-image` to `#banner`, then `is-ready`.
- Timing: `offerProblems` appears at about 2.5–2.7 s; `is-ready` follows 0–50 ms later here. With a slow image it can follow up to `Banner.IMAGE_TIMEOUT_MS` (3 s) later.
- The broken banner is presentable in all three sizes (fallback headline, default colour, route pill, logo, no image; milestone 2 verified the rest of the animation). With broken on, the feed table shows the raw values: Headline `(empty)`, Price_Text `#N/A`, CTA `(spaces only)`, Destination_Image `images/paris.svg`, Background_Color `#0B3D5`, Exit_URL `(empty)`, Badge `(empty)`.
- No row in the feed has a fit problem in any size, so fit lines are covered by node tests only.

The prototype of this spec (scratch copy, not the repo) passed every test below and showed, in Chrome: landing → clean line; Broken row → the six lines below, toggle pressed, no city pressed, `?broken=1`; size 728x90 → same six lines, `?size=728x90&broken=1`; Budapest → clean line, toggle off; toggle on then off → back to Budapest with the clean line.

## Key decisions

1. **The page reads the image outcome from the DOM class that already exists.** `readProblems` reads `win.Banner.offerProblems`, `win.Banner.fitProblems` and the `class` attribute of `win.document.getElementById('banner')`. Ready means `offerProblems` is an array **and** the class has the token `is-ready` (set in the same preload callback as `no-image`, so the image outcome is final). `imageFailed` = the class has the token `no-image`. No `Banner.imageStatus` is added: the class is already the banner's own record, and touching banner code for the demo would change the shipped zip.
2. **Plain-English lines from a pure formatter**, `Demo.describeProblems(offerProblems, fitProblems, imageFailed)`, built from field label + reason + `used`. It says what was wrong and what the banner did instead. The sentence shape is fixed (below), so lines read the same for every field and a test can pin every one.
3. **The missing-image line is added only when no feed problem is about `imageUrl`** (that line already says "shown without an image"), so a blank image URL never gives two lines.
4. **Values are shortened for display only, in the formatter.** Whitespace runs collapse to one space, the text is trimmed and cut to `Demo.PROBLEM_VALUE_MAX = 40` characters (39 + `…`), never splitting a surrogate pair. Finite numbers and booleans show as `String(v)`. Any other value (object, array, `NaN`, blank) is not quoted at all, and `toString` is never called. Nothing is escaped: the page writes with `textContent`. The input arrays are never changed.
5. **A shared private poller, no behaviour change.** The feed table's polling (token, `clearTimeout`, first poll synchronous, `contentWindow` re-read in a `try` on every poll, `FEED_POLL_MS`/`FEED_TIMEOUT_MS`) moves into one private helper `framePoller(env, read, onValue, onTimeout)` inside the IIFE. `createFeedTable` and the new `createProblemList` each make their own poller, so each has its own token and stale reads stay dropped for both. Every feature 4 test passes unchanged; the prototype did this refactor. The problem list uses the same `FEED_POLL_MS` (250) and `FEED_TIMEOUT_MS` (15000): the slowest reveal is about 3 s + 3 s.
6. **The toggle belongs to the controller** because its pressed state depends on the same state as the city buttons. It's rendered by script into a new `#row-switch` group (legend "Feed") between location and size, so the page's one-`<button>` markup test still holds. Click: `setState({ broken: !state.broken })`. Turning it off goes back to the city in `state.location`. Pressed rule: `state.broken`. Reachability: broken in any size is at most two clicks (toggle, size).
7. **The list sits between the banner and the feed table.** It is the point of this feature; the table is the detail. It's a `<section aria-labelledby>` with an `<h2>`, one note line and a `<ul aria-live="polite">`, so a screen reader hears the new lines after a switch (unlike the table, which feature 4 kept quiet: six short lines are useful, ten cells are noise). Hidden without JS, like the table.

## Behavior

### `demo/index.html`

Two additions; every other line stays byte-identical.

In `#demo-controls`, between the location fieldset and the size fieldset:

```html
      <fieldset class="switch">
        <legend>Feed</legend>
        <div id="row-switch" class="switch-buttons"></div>
      </fieldset>
```

In `<main>`, between the stage section and the feed-row section:

```html
    <section id="problems" class="problems" aria-labelledby="problems-heading" hidden>
      <h2 id="problems-heading">What the banner fixed</h2>
      <p class="problems-note">The banner checks the feed row before showing it and replaces or leaves out anything it cannot use. Live, these notes go only to the browser console.</p>
      <ul id="problems-list" class="problems-list" aria-live="polite"></ul>
    </section>
```

Pinned: four sections in `<main>` (controls, stage, problems, feed row); the problems section's attributes and exact inner structure; heading text "What the banner fixed"; note ≤ 160 characters and mentions "console"; the `Feed` fieldset exactly as above and between location and size; "Broken row" does not appear in the HTML. The note's wording is free within those pins.

### `demo/demo.css`

Append; keep existing rules; one declaration per line in the file's style. (Clarification: the prototype below is compressed to one rule per line for reading; in the file each declaration goes on its own line. The tests accept either.) Pinned selectors: `.problems {`, `.problems-note {`, `.problems-list {`, `.problem.is-ok {`, `.problem-wait {`. The prototype (looked right in Chrome at 1000 px):

```css
.problems { margin-top: 16px; padding: 12px 16px; background: var(--stage); border: 1px solid var(--line); border-radius: 8px; }
.problems h2 { margin: 0 0 4px; font-size: 1rem; line-height: 1.3; }
.problems-note { margin: 0 0 8px; color: var(--muted); font-size: 0.875rem; }
.problems-list { margin: 0; padding-left: 1.25em; font-size: 0.875rem; }
.problem { margin: 2px 0; overflow-wrap: anywhere; }
.problem.is-ok, .problem-wait { margin-left: -1.25em; list-style: none; }
.problem.is-ok { color: #1e6b3a; }
.problem-wait { color: var(--muted); }
```

The toggle reuses `.switch-button` and the existing `[aria-pressed="true"]` style. No inline styles, no `style` writes from script. Don't write `gsap`, `Enabler.js`, `2mdn.net`, `TweenMax`, `setDevDynamicContent` or `devDynamicContent` anywhere in `demo/` (build test), comments included.

### `demo/demo.js`: tables

```js
Demo.BROKEN_LABEL = 'Broken row';
Demo.PROBLEM_FIELDS = [ // offer key -> label; dropped = what the banner does when it leaves the value out
  { key: 'originCity', label: 'Origin city', dropped: 'the route is not shown' },
  { key: 'destinationCity', label: 'Destination city', dropped: 'the route is not shown' },
  { key: 'headline', label: 'Headline', dropped: 'it is left out' },
  { key: 'priceText', label: 'Price', dropped: 'no price is shown' },
  { key: 'travelPeriod', label: 'Travel period', dropped: 'no travel dates are shown' },
  { key: 'cta', label: 'Button text', dropped: 'it is left out' },
  { key: 'imageUrl', label: 'Image URL', dropped: 'the banner is shown without an image' },
  { key: 'backgroundColor', label: 'Background colour', dropped: 'it is left out' },
  { key: 'exitUrl', label: 'Click-through URL', dropped: 'it is left out' },
  { key: 'badge', label: 'Badge', dropped: 'no badge is shown' }
];
Demo.PROBLEM_VALUE_MAX = 40;
Demo.NO_PROBLEMS_TEXT = 'No problems: the row is complete, the image loaded and every text fits.';
```

### `Demo.describeProblems(offerProblems, fitProblems, imageFailed)` (pure, never throws)

Returns a new array of new `{ kind, field, text }` objects (keys in that order), never empty:

1. one `kind: 'feed'` line per readable entry of `offerProblems`, in input order;
2. then `{ kind: 'image', field: 'imageUrl', text: 'The image did not load, so the banner is shown without it.' }` when `imageFailed === true` (only `true`) and no feed entry has `field === 'imageUrl'`;
3. then one `kind: 'fit'` line per readable entry of `fitProblems`;
4. nothing at all → `[{ kind: 'ok', field: null, text: Demo.NO_PROBLEMS_TEXT }]`.

**Reading the lists.** A list that is not an array (`Array.isArray`, so the iframe's realm counts) is `[]`. Holes, `null`, non-object entries and array entries (`Array.isArray(entry)`) are skipped. Each entry's `field`, `reason`, `value`, `used`, `size` are read once inside a `try`; an entry that throws is skipped. A list whose `Array.isArray`/`length` throws (revoked proxy) is `[]`. `field` on the result is the entry's `field` if it's a string, else `null`.

**Label.** `field` equal (`===`, by a loop over `PROBLEM_FIELDS`, never an object lookup) to a table key → its `label` and `dropped`. Another non-blank string → label `Field “<shown(field)>”`, dropped `it is left out`. Anything else (non-string, `''`) → `A field`, `it is left out`.

**`shown(v)`** (decision 4): display text or `null`. `quoted(v)` = `' “' + shown(v) + '”'`, or `''` when `shown(v)` is `null`.

**Feed line** = `<wrong>, so <after>.`
- `reason === 'empty'` → `<Label> was blank`
- `reason === 'unpaired'` → `<Label><quoted(value)> has <partner> to go with it`, partner `no destination city` for `originCity`, `no origin city` for `destinationCity`, else `nothing`
- any other reason (`'invalid'`, missing, unknown) → `<Label><quoted(value)> could not be used`
- `<after>` = `“<shown(used)>” is used instead` when `shown(used)` is not `null`, else the field's `dropped`.

**Fit line**
- `reason === 'overflow'` → `<Label> is too long for its space, so it is shown at its smallest size (<n> px) and may be cut off.`, with ` (<n> px)` only when `size` is a finite number > 0; `<n>` = `String(Math.round(size * 100) / 100)`
- `reason === 'limits'` → `<Label> has broken size settings in the template, so it was not resized.`
- otherwise → `<Label> could not be fitted to its space.`

Lines for the broken row (pinned):

```
Headline was blank, so “Low fares across Europe” is used instead.
Price “#N/A” could not be used, so no price is shown.
Button text was blank, so “Book now” is used instead.
Background colour “#0B3D5” could not be used, so “#1C2B36” is used instead.
Click-through URL was blank, so “https://www.example.com/vela-air/” is used instead.
The image did not load, so the banner is shown without it.
```

The tests pin every field's empty and invalid line (from the real `validateOffer`), both unpaired cities, the fit shapes, truncation, odd values and hostile input. Read them for the exact strings.

### `Demo.readProblems(win)`

`{ offerProblems, fitProblems, imageFailed }` (keys in that order) or `null`, inside one `try` (any throw → `null`):
- `null` unless `win`, `win.Banner` and `Array.isArray(win.Banner.offerProblems)`;
- `root = win.document ? win.document.getElementById('banner') : null`; `null` if no root;
- `tokens` = `' ' + class + ' '` with whitespace runs collapsed (`getAttribute('class')`, a non-string is `''`); `null` unless it contains ` is-ready `;
- `offerProblems`: the banner's own array (not copied); `fitProblems`: `win.Banner.fitProblems` if an array, else `[]`; `imageFailed`: `tokens` contains ` no-image `.

Reads `win` only. No `classList` (the fakes and the rule "no classList" both say `getAttribute`).

### Shared poller (private)

```js
function framePoller(env, read, onValue, onTimeout) // returns watch(frame)
```

Exactly feature 4's loop moved out: each `watch(frame)` bumps the token, clears the pending timer, polls synchronously; a poll returns at once if its token is stale, re-reads `frame.contentWindow` in a `try`, calls `read(win)`, and then either calls `onValue(value)` (non-null), `onTimeout()` (waited ≥ `FEED_TIMEOUT_MS`), or schedules itself with `env.setTimeout(poll, FEED_POLL_MS)`. `createFeedTable`'s `watch(frame)` becomes: show the waiting message, then `poller(frame)` with `read = Demo.readFeedRow`, `onValue = showRow(result.row)`, `onTimeout = showMessage(timeout text)`. Its texts and behaviour don't change.

### `Demo.createProblemList(env)`

`env = { document, setTimeout, clearTimeout }`; everything through env. Ids `problems`, `problems-list`; a missing one throws a `TypeError` whose message names the id. On creation: list emptied, one `<li class="problem-wait">Waiting for the banner…</li>`, `#problems` un-hidden, no timer. Returns `{ watch }` only (`watch` works when called detached).
- `watch(frame)`: show the waiting item, then poll with `read = Demo.readProblems`.
- value → empty the list, one `<li class="problem is-<kind>">` per `describeProblems(report.offerProblems, report.fitProblems, report.imageFailed)` line, text via `textContent`.
- timeout → one `<li class="problem-wait">The banner did not report what it fixed.</li>`.

Use `createElement`, `setAttribute('class', …)`, `textContent`, `appendChild`, `removeChild` only. No `innerHTML`, `classList` or `style`.

### `Demo.createController`: the toggle

- `ELEMENT_IDS` gains `'row-switch'` (between `location-switch` and `size-switch`); missing → `TypeError` naming it.
- After the location buttons, render one `<button type="button" class="switch-button">` with `textContent = Demo.BROKEN_LABEL` into `#row-switch`. Its click calls `setState({ broken: !state.broken })`, reading `state` at click time. It joins `pressedRules` with `isPressed = state.broken`, so `aria-pressed` is `'true'`/`'false'` and updates on every `setState` (also `?broken=1` on load and a city click).
- Everything else as in feature 3. Addresses: `/?broken=1`, `/?size=728x90&broken=1`, toggle off → `/?size=728x90`.

### `Demo.start`

Creates the feed table, then the problem list (both with the same wrapped `setTimeout`/`clearTimeout`), then the controller with `onFrame: function (frame) { table.watch(frame); problems.watch(frame); }`. Still the only reader of page globals; context keys after start stay `Demo, DemoManifest, clearTimeout, document, history, location, setTimeout`.

Update the header comment of `demo.js` to list the new tables, `describeProblems`, `readProblems`, `createProblemList`, the toggle and the new `Demo.start` wiring (no banned words).

## Test plan

All in `test/demo.test.js`, appended under `// --- broken row and problems (milestone 3, feature 5)`. Problem arrays come from the real `src/shared/offer.js` + `validate.js` run on the real mock feed (`realProblems(key)`), the banner window fake (`doneWindow`) has the measured shapes (`document.getElementById('banner').getAttribute('class')`), and fit entries follow `fit.js`.

- real broken row = the five measured problems; en/de/hu = none (guards the fixture);
- `describeProblems`: broken lines + image line, kinds, fields, key order; clean line for empty/no args, `imageFailed` only `true`; every field's blank and invalid line from the real validator (no double image line); unpaired cities; fit shapes and the feed → image → fit order; truncation (40 kept, 100 cut, surrogates, whitespace), odd values (number, boolean, object, array, spaces, NaN, throwing `toString`), nothing escaped; hostile input (non-arrays, holes, throwing getters, throwing proxy, revoked proxy, `__proto__`/`constructor` field names, missing reason) never throws and always gives lines; pure (trapped globals, input unchanged, new objects, other-realm arrays);
- `PROBLEM_FIELDS`: keys, labels, `dropped`, each key known to `validate.js`;
- `readProblems`: every not-ready stage (incl. bound-but-not-revealed, throwing `document`, cross-origin) → `null`; ready report with the banner's own arrays; `no-image` token in any order; non-array `fitProblems` → `[]`; other realm;
- markup and CSS pins (above);
- controller: toggle rendering and pressed state, on/off, size keeps broken, history URLs, one load per click; `?broken=1` start, city click clears; two-click reachability for broken × every size; missing `#row-switch`;
- problem list: creation, missing ids, waits through the real stages until `is-ready`, broken lines with classes, table shows raw values, switch clears at once and refills, clean line after a city, stale frame dropped, detached `watch`, already-done frame shown at once, timeout, replay in place keeps the list, reads only env;
- `Demo.start` end to end with the page's timers.

**Existing tests that change:** only `demo/index.html: the feed table is hidden markup after the banner, …`: sections `3 → 4` and the feed section is `sections[3]`. All feature 1–4 tests otherwise pass unchanged (checked with the prototype, including the poller refactor).

## Acceptance criteria

- [ ] `npm test` (`node --test`) passes, with no test file edited except as stated above.
- [ ] Only `demo/index.html`, `demo/demo.js`, `demo/demo.css` change (plus this spec's status). No `src/`, `build/`, `dev/` change.
- [ ] By eye, `npm run dev`, headless or real Chrome, one tab, ~4 s per banner:
  - http://localhost:8080/ : list shows "No problems: …" (green, no bullet); "Broken row" not pressed.
  - Click **Broken row**: address `/?broken=1`, toggle pressed, no city pressed, status "Showing broken row, 300x250", banner shows "Low fares across Europe" on dark slate with the London → Paris pill and no image; the list shows the six lines above (it first shows "Waiting for the banner…"); the table shows `(empty)`, `#N/A`, `(spaces only)`, `images/paris.svg`, `#0B3D5`, `(empty)`.
  - Click **728x90** and **300x600**: same six lines, presentable banner, toggle stays pressed.
  - Click **Budapest**: toggle off, Budapest pressed, list back to the clean line, table shows the Budapest row.
  - Click **Broken row** twice: back to Budapest with the clean line.
  - http://localhost:8080/?broken=1&size=728x90 pasted in a new tab: same broken state.
  - **Replay** on the broken banner: the list stays as it is.
  - Screen reader or the accessibility tree: the list is a live region under the heading "What the banner fixed".
- [ ] `npm run build`, then `python3 -m http.server 8000 -d dist`: http://localhost:8000/?broken=1 shows the same six lines. (Clarification: use any free port, e.g. `python3 -m http.server 8090 -d dist`; the page also works under a sub-path, e.g. a folder that links `dist` as `demo/`, opened at `/demo/?broken=1`.)
