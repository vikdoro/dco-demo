# Row selection

Status: done

Milestone 2, feature 2. See [README](README.md#2-row-selection), [plan.md](../../plan.md#2-sizes-and-markets) (decision: "A query parameter picks the feed row in the demo only") and [feature 1's spec](01-three-market-feed-and-scenes.md).

## Goal

In Studio the ad server picks which feed row a viewer gets. Locally, the demo stands in for that with a `?row=` query parameter on the banner's own URL (`/300x250/?row=de`). A pure function turns the query string into a row choice; the mock feed moves the chosen row to index 0 before its one `Enabler.setDevDynamicContent` call, so everything downstream (`Banner.readOffer`, `main.js`, bind, exit, preload, animate) keeps reading `dynamicContent.Vela_Air_Offers[0]` unchanged. Milestone 3's demo page will load `300x250/?row=…` in its iframe.

## Non-goals

- No broken row and no `broken` key (feature 4 adds both, as one line in the key table and one feed row).
- No badge display (feature 3), validation (4) or text fitting (5).
- No change to `offer.js`, `main.js`, `bind.js`, `exit.js`, `preload.js`, `animate.js`, `startup.js`, the CSS, `build/build.js` or `build/serve.js`.
- No demo page, no market switch UI (milestone 3).
- No `Enabler.setProfileId` or other Enabler calls.

## Behavior

### Keys and values

| `?row=` | Row (sheet index) | Market |
|---|---|---|
| `en` | 0 | London → Rome |
| `de` | 1 | Berlin → Barcelona |
| `hu` | 2 | Budapest → Lisszabon |
| missing, empty, anything else | 0 | EN (default) |

### Parsing the query string (`search`)

`search` is what `window.location.search` really holds: `''` when the URL has no query (also for a bare `?`), otherwise a string starting with `?`, still percent-encoded, e.g. `'?row=de'`, `'?foo=1&row=hu'`, `'?row=%64%65'`.

1. A non-string `search` (undefined, null, a number) is treated as `''`. Never throws.
2. One leading `?` is stripped if present (a string without it parses the same).
3. Split on `&`; empty pieces are skipped. Each piece splits at its **first** `=` into name and value; no `=` means value `''`.
4. Name and value are decoded like a form: `+` becomes a space, then `decodeURIComponent`. A piece whose **name** fails to decode is ignored. If the first `row` piece's **value** fails to decode, the result is the default (EN). Malformed input never throws.
5. The parameter name is exactly `row`, case-sensitive (`ROW=de` is not it), matching `URLSearchParams`.
6. **The first `row` wins** (`?row=hu&row=de` → HU), matching `URLSearchParams.get`.
7. The value is lowercased (`DE`, `De` → `de`) and not trimmed (`' de'`, `'de '` → EN).
8. The lowercased value is looked up in `Banner.ROW_KEYS` **as an own property only**: `constructor`, `__proto__`, `toString`, `hasOwnProperty` and so on are unknown → EN.
9. Unknown → `Banner.ROW_KEYS[Banner.DEFAULT_ROW_KEY]` (EN, index 0).
10. If the chosen index is not a row of `rows` (e.g. `hu` with a one-row array), the default key's index is used instead. If that is not a row either (empty array), `selectRow` returns `undefined` (feature 4 decides what a missing row means; `readOffer` currently throws).

`Banner.ROW_KEYS` and `Banner.DEFAULT_ROW_KEY` are read **at call time**, not captured when `row.js` loads, so adding a key (`broken: 3` in feature 4) is a one-line change in the table, and a test can add a key at runtime.

### The mock feed

`feed.js` keeps its Studio-generated assignments unchanged. Just before its unchanged last line `Enabler.setDevDynamicContent(devDynamicContent);` it gains one demo-only statement, preceded by a comment:

```js
// Demo only: in Studio the ad server picks the row for each viewer. Here the
// banner page's ?row= parameter (en, de, hu; anything else gives EN) stands in
// for that choice, and the chosen row is moved to index 0, the row the banner reads.
devDynamicContent.Vela_Air_Offers = Banner.selectedRowFirst(window.location.search, devDynamicContent.Vela_Air_Offers);

Enabler.setDevDynamicContent(devDynamicContent);
```

Result passed to `setDevDynamicContent` (still one call, still the same `devDynamicContent` object, still holding only `Vela_Air_Offers`):

| URL | `Vela_Air_Offers` order by `_id` |
|---|---|
| no query, `?row=en`, `?row=xx` | `[0, 1, 2]` (unchanged) |
| `?row=de` | `[1, 0, 2]` |
| `?row=hu` | `[2, 0, 1]` |

The chosen row comes first, the others follow in sheet order, and every row object is the original object: `_id` keeps the sheet id (so with `?row=de`, row 0 has `_id` 1). The header comment's line about "row selection (feature 2)" is replaced by one saying row 0 is the row the banner shows and the `?row=` step at the bottom picks it.

## Design

### New file `src/shared/row.js` (classic ES5 script, `var Banner = Banner || {};` like `offer.js`)

```js
Banner.ROW_KEYS = { en: 0, de: 1, hu: 2 };   // ?row= value -> sheet index. Add a market or test row here.
Banner.DEFAULT_ROW_KEY = 'en';

// The row the demo shows for this query string. Reads only its arguments.
Banner.selectRow = function (search, rows) { ... };          // -> rows[i] or undefined

// A new array: the selected row first, the others after in their original order.
// Same row objects, rows itself is not changed.
Banner.selectedRowFirst = function (search, rows) { ... };    // -> Array
```

- Both throw `TypeError` if `rows` is not an array (`Array.isArray`, so arrays from another realm count). That is a wiring bug, not feed data.
- `selectedRowFirst` on an empty array returns a new empty array.
- Keep the parsing in one private helper inside the IIFE (e.g. `selectedIndex(search, rows)`) that both public functions use. No `URLSearchParams` (reads a global, and the tests run the file in a bare `vm` context); plain string work is enough.
- `row.js` must not mention `window`, `location`, `document` or `Enabler` in code (comments may). It reads only its arguments and `Banner.ROW_KEYS` / `Banner.DEFAULT_ROW_KEY`.

### Why these choices

- **Separate `row.js` loaded before `feed.js`.** The pure function is testable alone and stays out of the generated-looking feed; `feed.js` only gains one labelled line. It must load before `feed.js` because the selection has to happen before the single `setDevDynamicContent` call (calling it twice, or wrapping `Enabler`, would be less like Studio). It loads after Enabler.js, so the Enabler order is unchanged.
- **Reorder, not "only the selected row".** `devDynamicContent` keeps the whole sheet (three rows, four after feature 4), so the feed's own tests about every row still hold, and a Studio profile serving several rows is a real shape. Downstream reads only `[0]` either way.
- **The glue reads `window.location.search`, in `feed.js`.** That is the one place the demo touches the page URL. The banner reads its own iframe's URL, which is what milestone 3's demo page sets.
- **Lowercase values, case-sensitive name, first wins, own-property lookup:** forgiving to hand-typed demo URLs, identical to `URLSearchParams` semantics otherwise, and safe against `?row=constructor`.
- **Production effect.** `row.js` and the extra line ship in every built folder (a few hundred bytes). In a served Studio ad `setDevDynamicContent` is ignored and the ad server's `dynamicContent` wins, so the selection is inert; in Studio preview, an unrelated query string falls back to EN. Mention in the milestone 4 README.

### Files

- Add `src/shared/row.js`.
- Change `src/shared/feed.js`: header comment line, plus the comment and statement above the `setDevDynamicContent` line. No other change.
- Change `src/sizes/300x250/index.html`: `<script src="row.js"></script>` directly before `feed.js`. Nothing else.
- The build copies all of `src/shared/`, so `dist/300x250/row.js` appears with no build change; the dev server already strips the query string before resolving (`/300x250/?row=de` serves `index.html`).

## Test plan

Tests are plain CommonJS `node:test`, loading browser scripts in `vm` contexts. The fakes now model the real page: `window` is the global object itself (`context.window = context`) and `location.search` is `''` or a `?`-prefixed encoded string. Lesson from feature 1: copy arrays out of the `vm` realm (`Array.from`, `.map`) before strict `deepEqual`; likewise errors thrown inside a `vm` context are the context's `TypeError`, so tests match on `err.name`. Every test that runs `feed.js` (feed, layout, main, build, offer) now loads `row.js` first, as the page does.

**Added: `test/row.test.js`**
- `row.js` is a classic ES5 script, no module syntax, no `let`/`const`/`class`/arrows/template literals; code (comments stripped) does not mention `window`, `location`, `document`, `Enabler`, `URLSearchParams`.
- Loads in a bare `vm` context (no `window`/`location`/`document`); defines only the `Banner` global; `ROW_KEYS.en/de/hu` are 0/1/2, `DEFAULT_ROW_KEY` is `'en'`.
- `selectRow`: `en`/`de`/`hu` pick rows 0/1/2; `''`, `'?'`, no `row`, `?row=`, `?row`, unknown (`fr`, `xx`, `1`, `0`), `undefined`/`null`/number → row 0; uppercase and mixed case; no leading `?`; other params around it; first `row` wins; `ROW=de` ignored; percent-encoded value and name; `+`/space-padded values → EN; malformed encodings never throw and give EN (or the later valid row when only the name is malformed); prototype keys → EN; index outside `rows` → row 0; empty `rows` → `undefined`; non-array `rows` → `TypeError`.
- Table-driven at call time: adding `Banner.ROW_KEYS.xx = 2` after load makes `?row=xx` pick row 2; changing `DEFAULT_ROW_KEY` changes the fallback.
- `selectedRowFirst`: orders `[0,1,2]`, `[1,0,2]`, `[2,0,1]`; returns a new array, input untouched, same row objects; unknown keeps order; empty array → `[]`; non-array → `TypeError`.

**Changed: `test/feed.test.js`**
- `loadFeed(search = '')` runs `row.js` then `feed.js` in one context with `window` = the context and `location = { search }`. All existing tests run with no query, so the order is the sheet order and they are otherwise unchanged; the "Row 0 stays EN" comment is updated.
- Added: the Studio line `Enabler.setDevDynamicContent(devDynamicContent);` is still the last statement; a comment above it says demo-only, ad server, `?row=`.
- Added: `?row=de` / `?row=hu` / no query / `?row=xx` / `?row=DE` give orders `[1,0,2]`, `[2,0,1]`, `[0,1,2]`, `[0,1,2]`, `[1,0,2]`, still in one `setDevDynamicContent` call with the same object, rows keep their `_id`.

**Changed: `test/layout.test.js`**
- `SCRIPTS` gains `'row.js'` between GSAP and `feed.js` (the script order test).
- `feedRows()` loads `row.js` then `feed.js` with `window`/`location` (no query).

**Changed: `test/main.test.js`**
- `SCRIPTS` gains `'row.js'` before `'feed.js'`; `loadBanner` takes `options.search` (default `''`) and sets `context.location = { search }` and `context.window = context`; `BROWSER_GLOBALS` adds `'window'` and `'location'` (the "only Banner and devDynamicContent as globals" test is otherwise unchanged).
- `feedRow(search)` loads `row.js` + `feed.js` the same way.
- Added: with `?row=de` the DE row is bound, the Barcelona scene is preloaded and a click exits to the DE URL; with `?row=hu` the HU row is bound; with `?row=nope` EN is bound.

**Changed: `test/build.test.js`**
- `feedImageUrl(dir)` loads the built `row.js` (if present) then `feed.js`, with `window`/`location` (no query).
- "every shared and size file is copied" also requires `row.js` in the build.

**Changed: `test/offer.test.js`**
- `loadFeedContent()` loads `row.js` then `feed.js` with `window`/`location` (no query). No assertion changes.

**Changed: `test/serve.test.js`**
- Added: `GET /300x250/?row=de` on the real repo returns 200 and the bytes of `src/sizes/300x250/index.html`; `GET /300x250/row.js` returns `src/shared/row.js`. (Passes for the query part today.)

**Unchanged:** `bind.test.js`, `exit.test.js`, `preload.test.js`, `animate.test.js`, `startup.test.js`, `repo.test.js`.

**Not testable in node:** that the real Enabler's local mode serves the reordered row as `dynamicContent.Vela_Air_Offers[0]`, and what the banner looks like. By-eye checks below.

## Acceptance criteria

- [ ] `npm test` exits 0 (Node 20+). Before this feature: 82 of 250 tests fail (row 36, feed 21, main 19, layout 3, build 1, offer 1, serve 1), all because `src/shared/row.js` does not exist, `feed.js` has no `?row=` step or `index.html` does not load `row.js`. The planner checked the tests against a throwaway reference implementation in a scratch copy: 250/250 pass.
- [ ] Test files are unchanged from the planner's version.
- [ ] `git status` shows only `src/shared/row.js` (added), `src/shared/feed.js` and `src/sizes/300x250/index.html` changed (plus this spec, the README status and the tests).
- [ ] `npm run build` succeeds and `dist/300x250/row.js` exists.
- [ ] By eye, `npm run dev`, then in a browser (DevTools console open, no errors):
  - `http://localhost:8080/300x250/` → EN: London → Rome, "Rome is closer than you think", "from £39", Rome scene, navy `#0B3D5C`.
  - `http://localhost:8080/300x250/?row=de` → DE: Berlin → Barcelona, "ab 49 €", Barcelona scene, `#6B1E3A`. The long headline may clip at two lines in 300x250 (text fitting is feature 5); note it, don't fix it.
  - `http://localhost:8080/300x250/?row=hu` → HU: Budapest → Lisszabon, "19 990 Ft-tól", `ő`/`ű` render, Lisbon scene, `#1E4D3A`.
  - `http://localhost:8080/300x250/?row=DE` → DE; `?row=fr` → EN, no console error.
  - `?row=%E0` is not a browser check: the real Enabler.js stops initialising on any malformed percent-encoding in the page URL (`?foo=%E0` too, already before this feature), so the banner stays blank. The `row.js` guarantee (malformed value → EN, never throws) is pinned by `test/row.test.js` and `test/main.test.js`; in the browser, `devDynamicContent.Vela_Air_Offers` is still ordered `[0, 1, 2]` (`_id`).
  - In each, a click logs the exit with that row's `Exit_URL` (e.g. `…/berlin-barcelona` for DE), and in the console `dynamicContent.Vela_Air_Offers[0]._id` is 0, 1 or 2 to match.
- [ ] By eye, the built folder: `npm run build`, `cd dist && python3 -m http.server 8123` (any free port; 8000 is often taken), then `http://localhost:8123/300x250/?row=hu` shows HU, `http://localhost:8123/300x250/?row=de` shows DE, and `http://localhost:8123/300x250/` shows EN.
