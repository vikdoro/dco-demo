# Feed row table

Status: done

Milestone 3, feature 4. See [README](README.md#4-feed-row-table) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 3](03-switches-and-replay.md) (`Demo.createController`, the fresh iframe per load, `Demo.start`).

## Goal

Under the banner, the page shows the feed row the banner is showing, laid out the way it sits in the feed sheet: a header row of field names (`Origin_City` … `Badge`) and one row of values. The page reads the row from the banner iframe's own `dynamicContent` once the banner has bound it, so the table always matches what the banner got. It clears and refills on every location or size switch. Empty values show up as visible cells (Berlin's empty `Badge` reads "(empty)"), so a reviewer sees the sheet, blanks included.

## Non-goals

- **No judging of values.** `#N/A` and `#0B3D5` in the broken row are shown exactly as the sheet holds them, unflagged. Saying what the validator and fitter changed is feature 5 (it can mark those cells then, from `Banner.offerProblems`). This feature flags only cells that are blank, spaces-only or unreadable, which needs no validation rules.
- **No broken-row button** (feature 5) and no image option (feature 6). `?broken=1` already works and the table shows the broken row.
- **No colour swatch** for `Background_Color`. It would need an inline `style` set from script, and the page has no inline styles. The hex text is the information.
- **No landing copy or phone layout** (feature 9). The only copy added is one note line and the caption. On a narrow screen, the table scrolls sideways inside its own box and the page doesn't.
- **No change** to `src/`, `build/` or `dev/`, or to feature 1–3 behaviour, apart from the optional `onFrame` callback.

## Key decisions

1. **The source is the iframe's `dynamicContent`, read when `Banner.offerProblems` is an array.** These timings were measured in headless Chrome on 2026-12-06 (dev server, one tab, a 50 ms probe):
   - The iframe document is `complete` (its `load` event has fired) at about 0.1–0.8 s, but `dynamicContent` is still `undefined` then.
   - Enabler sets `window.dynamicContent` (an own property of the iframe window) at about 1.0–1.8 s.
   - `main.js` sets `Banner.offerProblems` and binds the text at about 2.5–3.3 s, when `whenReady` also has page load and visibility.
   - The object identity and the values stayed the same for 14 s afterwards in en, de, hu and broken.
   - Row 0 is the selected row in every case, the broken row too (`_id` 3).

   So an iframe `load` event is the wrong signal, and `dynamicContent` alone appears about 1.5 s before the banner shows any text. Waiting for `offerProblems` makes the table fill at the same moment as the banner text. It's also the moment feature 5 needs, and it means the banner has already read the same row object. `readFeedRow` treats "`offerProblems` is an array" as ready, then takes `dynamicContent.Vela_Air_Offers[0]` as it is. A ready banner with no row (Enabler never set content) gives "The banner has no feed row."
2. **Polling with injected timers, not events.** The banner posts no message, and adding one would mean changing banner code for the demo. The table polls every `Demo.FEED_POLL_MS = 250` ms and gives up after `Demo.FEED_TIMEOUT_MS = 15000` ms. That's 5× the slowest measured start, and Enabler can be slow on a cold cache. The first check runs synchronously in `watch()`, so a frame that is already ready shows at once. Timers come in through `env.setTimeout`/`env.clearTimeout`, so tests use a fake clock. **`frame.contentWindow` is re-read on every poll** and never cached, because a new iframe's window starts as `about:blank` and every read can throw (cross-origin, a SecurityError). Each read is in a `try`.
3. **Stale reads are dropped with a token.** Each `watch(frame)` increments a counter and clears the pending timer. A poll whose token is no longer current returns without rendering. A slow banner from before a switch can never overwrite the table.
4. **The extension point is a new optional `env.onFrame(frame)` on `Demo.createController`.** The controller calls it exactly once for every banner iframe that comes into use:
   - at creation: once with the landing iframe it left in place, or once from the load it made for a pasted address;
   - after every `load()`: a switch, or a replay that falls back to a reload.

   A successful `Banner.replay()` keeps the iframe, so there's no call (the row hasn't changed). A missing or non-function `onFrame` is ignored, and every feature 3 behaviour stays the same. It's called after `frame = fresh`, unguarded: a throwing callback is a bug to see, not hide. `Demo.start` passes `table.watch`.
5. **The table is a separate module, `Demo.createFeedTable(env)`, with its own markup ids.** The controller knows nothing about feeds, and feature 5 can add its problem list the same way (another `onFrame` consumer, or a generalised "banner ready" watcher refactored out of this one).
6. **Layout: a sheet row, fields as columns, in a horizontally scrolling box.** The table goes below the stage, full width of `.page-main` ("beside the banner" in reading order; side by side doesn't fit next to a 728x90). Ten columns are about 1200 px wide at 13 px, so even at 960 px the box scrolls sideways. That's the sheet look, and it was chosen over flipping to a two-column vertical list, which would stop looking like a sheet. The wrapper is `overflow-x: auto`, and as a scrollable region it's keyboard-focusable (`tabindex="0"`, `role="region"`, labelled by the caption). Measured in the prototype: at 375 px the document stays 375 px wide and the wrapper scrolls (341 px visible, 1206 px content).
7. **The formatter keeps values whole.** No trimming and no shortening: a long URL is the full string, and CSS wraps it (`overflow-wrap: anywhere`, capped width). Blank values get a visible marker in place of nothing:
   - `''`, missing, `null` or `undefined` → `(empty)`;
   - whitespace only → `(spaces only)`, with the raw value kept in `value`;
   - an object or array in a text field, a non-object in a URL field, or an object as `Url` → `(unreadable value)`.

   Numbers and booleans are shown as `String(value)`, as a sheet export could produce them.
8. **`_id` is not shown.** It is Studio's internal row index, not a column the sheet owner writes. After the demo's row selection it's also the source index, which would confuse ("row 0 shows `_id` 1"). Extra keys are ignored too: the columns are fixed by `Demo.FEED_FIELDS`.
9. **No `aria-live` on the table.** The controller's status line already announces each switch, and ten cells read out on every change would be noise. The waiting, timeout and no-row messages are ordinary text in a body cell spanning all columns.

## Behavior

### `demo/index.html`

Add one section right after the stage section, inside `<main>`. Every other line stays byte-identical:

```html
    <section id="feed-row" class="feed" aria-label="Feed row" hidden>
      <p class="feed-note">In Studio the ad server picks this feed row for each viewer; here the viewer-location switch stands in for it.</p>
      <div class="feed-table-wrap" role="region" aria-labelledby="feed-row-caption" tabindex="0">
        <table class="feed-table">
          <caption id="feed-row-caption">Feed row the banner shows</caption>
          <thead><tr id="feed-row-head"></tr></thead>
          <tbody><tr id="feed-row-cells"></tr></tbody>
        </table>
      </div>
    </section>
```

Pinned by tests:
- `<main>` has three sections, and this is the third, after the iframe;
- `id`, `class`, `hidden` and a non-empty `aria-label`;
- the note is one `<p class="feed-note">` containing "ad server";
- the wrapper/table/caption/thead/tbody structure is exactly as above (caption text free);
- no field name appears in the HTML (the header comes from `Demo.FEED_FIELDS`);
- no `aria-live`.

The feature 3 tests still apply: one `<button>`, no `on…=`/`style=`, and no London/Berlin/Budapest/728x90/300x600 text. Note that the note line says "viewer-location switch", not a city.

### `demo/demo.css`

Append. Keep the existing rules. Pinned:
- `.feed-table-wrap { … overflow-x: auto … }`;
- a `.feed-table-wrap:focus-visible` rule;
- a `.feed-table th` rule;
- an `.is-flagged` rule;
- an `.is-url` rule.

The prototype that passed the tests and the browser checks:

```css
.feed { margin-top: 16px; }
.feed-note { margin: 0 0 8px; color: var(--muted); font-size: 0.875rem; }
.feed-table-wrap { overflow-x: auto; background: var(--stage); border: 1px solid var(--line); border-radius: 8px; }
.feed-table-wrap:focus-visible { outline: 3px solid #2f6fde; outline-offset: 2px; }
.feed-table { border-collapse: collapse; font-size: 0.8125rem; }
.feed-table caption { padding: 8px 10px; text-align: left; font-weight: 600; }
.feed-table th, .feed-table td { padding: 6px 10px; border-top: 1px solid var(--line); border-left: 1px solid var(--line); text-align: left; vertical-align: top; }
.feed-table th:first-child, .feed-table td:first-child { border-left: 0; }
.feed-table th { background: var(--paper); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; white-space: nowrap; }
.feed-cell { min-width: 7em; max-width: 16em; overflow-wrap: anywhere; }
.feed-cell.is-url { min-width: 12em; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.feed-cell.is-flagged { background: #fdf3e1; color: var(--muted); font-style: italic; }
.feed-wait { color: var(--muted); }
```

Write it one declaration per line, in the file's existing style. Flagged cells don't rely on colour alone: the marker text "(empty)" carries the meaning, and `--muted` on `#fdf3e1` is above 4.5:1. Don't write `gsap`, `Enabler.js` or `devDynamicContent` anywhere in `demo/` (build test), comments included.

### `demo/demo.js`: tables

```js
Demo.FEED_NAME = 'Vela_Air_Offers';
Demo.FEED_FIELDS = [ // plan order; kind 'url' = Studio's { Url } object
  { field: 'Origin_City', kind: 'text' }, { field: 'Destination_City', kind: 'text' },
  { field: 'Headline', kind: 'text' }, { field: 'Price_Text', kind: 'text' },
  { field: 'Travel_Period', kind: 'text' }, { field: 'CTA', kind: 'text' },
  { field: 'Destination_Image', kind: 'url' }, { field: 'Background_Color', kind: 'text' },
  { field: 'Exit_URL', kind: 'url' }, { field: 'Badge', kind: 'text' }
];
Demo.FEED_POLL_MS = 250;
Demo.FEED_TIMEOUT_MS = 15000;
```

A test checks that each field is read in `src/shared/offer.js` (`row.<Field>`), and that the real mock row has exactly these keys in this order, apart from `_id`.

### `Demo.rowTable(row)` (pure)

It returns a new `{ columns, cells }` on each call:
- `columns`: the ten field names in order.
- `cells`: ten entries, one per field in order, each `{ field, kind, value, display, flag }`.

It reads only `row` and `Demo.FEED_FIELDS`, never changes `row`, and never throws. For each field:
- **raw**: `row[field]` if `row` is a non-null, non-array object that has it as an own property (`hasOwnProperty`), else `undefined`.
- **text kind**: the cell is built from raw (see *cell rule* below).
- **url kind**:
  - raw `undefined` or `null` → empty;
  - a non-array object → the cell rule applied to its own `Url` (`undefined` if not own);
  - anything else (a bare string, a number, an array) → unreadable.
- **cell rule** for a value `v`:
  - `undefined` or `null` → `value ''`, `flag 'empty'`;
  - a number or boolean → `String(v)`, then as a string;
  - another non-string → `value ''`, `flag 'unreadable'`;
  - `''` → `flag 'empty'`;
  - matches `/^\s+$/` → `value v` (raw), `flag 'spaces'`;
  - otherwise → `value v` (untrimmed, unshortened), `flag null`.
- **display**: `value` when `flag` is `null`, else `'(empty)'`, `'(spaces only)'` or `'(unreadable value)'`.

A non-object `row` (`null`, `undefined`, an array, a string, a number, a function) gives ten `(empty)` cells.

### `Demo.readFeedRow(win)`

Pure apart from reading `win`. Everything is inside one `try`, and any throw gives `null`. It returns:
- `null` when `win` is falsy, `win.Banner` is falsy, or `Array.isArray(win.Banner.offerProblems)` is false. `Array.isArray` works across realms.
- otherwise `{ row }`, where `row` is `win.dynamicContent[Demo.FEED_NAME][0]` (the same object) when `dynamicContent` is an object and that value is an array, else `undefined`.

It never assigns to `Banner` (the build test regex: read `win.Banner` only, and don't write `Banner.x =` or `var Banner`).

### `Demo.createFeedTable(env)`

`env = { document, setTimeout, clearTimeout }`, and everything goes through `env`. It never reads the globals `window`, `document`, `setTimeout`, `clearTimeout`, `dynamicContent` or `Banner` (a test traps them). On creation:
1. Look up `#feed-row`, `#feed-row-head` and `#feed-row-cells`. If any is missing, throw a `TypeError` whose message contains that id, before changing anything.
2. Empty `#feed-row-head`, then append one `<th scope="col">` per `Demo.FEED_FIELDS` entry, with `textContent` = the field name.
3. Show the **waiting** message (below).
4. Set `#feed-row` `hidden = false`.
5. Start no timer.

It returns `{ watch }` (only that key). `watch` uses no `this`, so it can be passed bare as `onFrame`.

**`watch(frame)`**:
1. Increment the token.
2. If a timer is pending, `env.clearTimeout` it.
3. Show the waiting message.
4. Poll once synchronously.

A **poll**:
1. If its token is stale, it does nothing.
2. Otherwise it reads `frame.contentWindow` in a `try` (a throw counts as `null`) and calls `Demo.readFeedRow(win)`. The result decides what happens:
   - not `null`: show the row (below) and stop;
   - `null`, and the time waited is at least `FEED_TIMEOUT_MS`: show the **timeout** message and stop;
   - otherwise: add `FEED_POLL_MS` to the time waited and `env.setTimeout(poll, Demo.FEED_POLL_MS)`. Count time by poll steps, not by `Date`. Polls run at 0, 250, … 15000 ms; the one at 15000 gives the timeout.

**Show a row**:
- If the row is not a non-null, non-array object, show the **no-row** message.
- Otherwise empty `#feed-row-cells`, then append one `<td>` per `Demo.rowTable(row).cells` entry:
  - `textContent` = `display`;
  - `class` = `'feed-cell'`, plus `' is-url'` for kind `url`, plus `' is-flagged'` when `flag !== null`, in that order.

**Messages**: empty `#feed-row-cells`, then append one `<td class="feed-wait" colspan="10">` (`String(Demo.FEED_FIELDS.length)`) with the text:
- waiting: `Waiting for the banner to read the feed…` (U+2026);
- timeout: `The banner did not report its feed row.`;
- no row: `The banner has no feed row.`

The DOM API is the feature 3 list only: `createElement`, `getElementById`, `setAttribute`/`getAttribute`, `appendChild`/`removeChild`, `firstChild`, `children`, `textContent`, `hidden`. Use no `innerHTML`, `classList`, `style` or `insertRow`.

### `Demo.createController(env)`: `env.onFrame`

This adds one optional field. `onFrame = typeof env.onFrame === 'function' ? env.onFrame : null`.
- `load()` ends with `onFrame(frame)` after `frame = fresh`.
- At creation, after the controls are shown: if the creation step didn't call `load()`, call `onFrame(frame)` with the landing iframe.

Each iframe gets exactly one call. Nothing else changes.

### `Demo.start()` and auto-start

`Demo.start()` now also reads the globals `setTimeout` and `clearTimeout` at call time. It creates the table first, then the controller:

```js
var table = Demo.createFeedTable({ document: document,
  setTimeout: function (fn, ms) { return timeoutFn(fn, ms); },   // timeoutFn = setTimeout, read in start
  clearTimeout: function (id) { clearFn(id); } });
return Demo.createController({ document, history, location, sizes, onFrame: table.watch });
```

The wrappers keep the native timer functions from being called with a wrong `this`. Auto-start is unchanged (`Demo.controller = Demo.start()`), and loading still defines only `Demo`. Keep ES5 and the IIFE style, and update the header comment with one line each for `FEED_NAME`/`FEED_FIELDS`/`FEED_POLL_MS`/`FEED_TIMEOUT_MS`, `rowTable`, `readFeedRow`, `createFeedTable`, `env.onFrame` and the `start` wiring.

## Test plan

Everything is in `test/demo.test.js`, under `// --- feed row table (milestone 3, feature 4)`. There are 26 new tests. Feed rows come from the real `src/shared/row.js` and `feed.js`, run in a vm with a fake `Enabler.setDevDynamicContent` and `?row=<key>` (`realContent(key)`). They are plain objects, URL fields are `{ Url }`, and the selected row is at index 0. Banner windows model the measured stages:
- `null`;
- `{}` (about:blank);
- `{ Banner: {} }`;
- `{ Banner: {}, dynamicContent }`;
- ready `{ Banner: { offerProblems: [] }, dynamicContent }`;
- the cross-origin Proxy that throws on every read.

A fake clock (`fakeTimers()`) provides `setTimeout`/`clearTimeout`/`advance`. A test also covers arrays from another vm realm.

Covered:
- `FEED_FIELDS`/`FEED_NAME`, and their match with `offer.js` and the mock feed;
- `rowTable` for en, de (€, an empty `Badge` cell), hu (ő/ű, Ft) and broken (`(empty)` headline, `(spaces only)` CTA, an empty `Exit_URL`, raw `#N/A`/`#0B3D5`);
- non-objects, missing fields, `null`, numbers, booleans, nested objects, a bare-string URL field, a `Url`-less object, `Url: null`/number/object, whitespace;
- long URLs kept whole, no trimming, inherited properties ignored, markup kept as text;
- purity: trapped globals, a frozen row, fresh results;
- `readFeedRow`: every not-ready stage, ready, the same row object, the broken row, ready with no row, other realms;
- the markup, the CSS;
- `createFeedTable`: header, `scope`, waiting cell, `colspan`, no timers before `watch`, missing ids → `TypeError`;
- polling: start-up stages, the 250 ms cadence, `contentWindow` re-read, polling stops once shown;
- cell classes;
- location and size switches clear and refill;
- a stale read after a switch, a stale watch with two connected frames, an already-ready frame shown synchronously, `watch` called detached;
- the timeout at exactly 15000 ms; the no-row message;
- `onFrame` once per iframe (landing, pasted address, switch, replay in place, replay by reload), and optional;
- trapped globals for the table;
- `Demo.start` wiring with the context's timers.

**Existing tests changed: two, both in `test/demo.test.js`.** `Demo.start: the page starts itself when demo.js loads in it…` and `Demo.start: a missing manifest still starts the page…` now pass `setTimeout() { return 1; }, clearTimeout() {}` in their vm context, because `Demo.start` reads those globals. Their assertions are unchanged. Every other existing test stays valid as written:
- feature 3's markup tests (first section is the controls, one button, no hard-coded labels);
- `build.test.js`'s demo scans (no inline script or style, no `gsap`/`devDynamicContent`, never defines `Banner`);
- `serve.test.js` byte-for-byte `/`;
- `repo.test.js`'s three `demo/` files.

Current state: `npm test` gives 628 tests, 604 passing and 24 failing. The 24 are the new ones that need the implementation. Two new tests already pass: the `FEED_FIELDS`/`offer.js` match and "`onFrame` is optional". The two edited start tests pass. A scratch prototype of exactly this spec passed 627 of 628. The one miss is `repo.test.js`'s git-ignore check, which needs `.git`.

## Acceptance criteria

- [ ] `npm test` passes with no test file edited (628 tests).
- [ ] Compared with the spec commit, only `demo/index.html`, `demo/demo.js` and `demo/demo.css` change. `src/`, `build/`, `dev/` and `test/` are untouched.
- [ ] `demo/demo.js` stays ES5, defines only `Demo`, never assigns to `Banner`, and its header comment lists the new pieces.
- [ ] By eye, with `npm run dev`, in headless or normal Chrome, one tab, about 13 s per banner, at a window at least 1000 px wide. The items marked (checked) were confirmed on the prototype on 2026-12-06; the rest are for the executor and the reviewer:
  - (checked) http://localhost:8080/ shows "Waiting for the banner to read the feed…" under the banner. At about 2.5–3 s, when the banner text appears, the table fills: `London | Rome | Rome is closer than you think | from £39 | Travel Jan to Mar 2027 | Book now | images/rome.svg | #0B3D5C | https://www.example.com/vela-air/offers/london-rome | Last seats`. The header row is in monospace, and the box scrolls sideways to show the last columns.
  - (checked) Click Berlin. The table goes back to waiting at once, then shows `Barcelona: Sonne, Strand und Tapas warten auf Sie`, `ab 49 €`, `Reisezeitraum Januar bis März 2027`, `Jetzt buchen`, and an italic tinted `(empty)` in `Badge`. These match the banner's headline, price, period and CTA, and the banner shows no badge.
  - (checked) Click Budapest. The table shows `Gyönyörű Lisszabon egy rövid repülőútra`, `19 990 Ft-tól`, `Utazás január–március 2027`, `Foglalj most`, `Lisszabon`, with ő/ű/á/ú rendered correctly and matching the banner.
  - (checked) Click Budapest and then Berlin within half a second. The table ends on the Berlin row and never shows Budapest's.
  - (checked) Click 728x90. The table clears and then refills with the same row.
  - (checked) http://localhost:8080/?broken=1 shows Headline `(empty)`, Price_Text `#N/A`, CTA `(spaces only)`, Background_Color `#0B3D5`, Exit_URL `(empty)`, Badge `(empty)`, and Destination_Image `images/paris.svg`. The banner beside it shows its fallback ("Low fares across Europe", no price, "Book now"). That mismatch is the point; feature 5 explains it.
  - Replay after the end frame: the table doesn't flicker or clear.
  - Tab reaches the table box after the banner, with a focus ring, and arrow keys scroll it sideways.
  - (checked) At 375 px wide (device emulation), the page doesn't scroll sideways (`document.documentElement.scrollWidth` is 375). Only the table box scrolls.
  - With JS disabled, the feed section stays hidden.

### Notes for checking (clarifications, added at review)

- **JS disabled:** load the page in an iframe with `sandbox="allow-same-origin"` and no `allow-scripts`, or use CDP `Emulation.setScriptExecutionDisabled`. `#feed-row` then has no layout box.
- **Long banner checks:** a single preview `evaluate` call times out at about 15 s, so split a ~13 s banner wait (or the 15 s timeout check) into several calls.
- **Tab order:** with 3 locations and 3 sizes, the table box takes 9 Tab presses from the top of the page: the 6 switch buttons, Replay, the banner iframe, then the table box.
