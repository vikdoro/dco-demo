# Demo state

Status: done

Milestone 3, feature 2. See [README](README.md#2-demo-state) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 1](01-demo-page-shell-and-build.md) (`demo/demo.js`, `Demo.sizeNames`, `DemoManifest`).

## Goal

A small set of pure functions in `demo/demo.js` (on the existing `Demo` object) that turn the page's selection (viewer location, size, broken row, image option) into:

1. the banner iframe URL, relative to the page (`728x90/?row=de`), and
2. the page's own query string (`?loc=berlin&size=728x90`), and back,

so any state is a shareable link and features 3, 4, 5, 6 and 10 share one definition of "the state".

## Non-goals

- No UI and no wiring: the page does not call these functions yet (feature 3 does). `demo/index.html` and `demo/demo.css` do not change.
- No banner-side handling of the image option (feature 6 adds it next to the `?row=` glue). Only its name and format on the banner URL are fixed here.
- No `slow` image mode (feature 6 decides). The table is shaped so adding it is one line.
- No change to `src/`, `build/`, `dev/`, or any existing test.

## Design

### State object

```js
{ location: 'london' | 'berlin' | 'budapest', size: '<w>x<h>', broken: boolean, image: 'none' | 'fail' }
```

Always exactly these four keys, in this order. `broken` is a separate flag, not a location: the location is kept while broken is on, so turning broken off goes back to the same city. The row key is derived, never stored.

### Tables (on `Demo`, read at call time, like `Banner.ROW_KEYS` in `src/shared/row.js`)

```js
Demo.LOCATIONS = [                         // order = button order for feature 3
  { key: 'london', label: 'London', row: 'en' },
  { key: 'berlin', label: 'Berlin', row: 'de' },
  { key: 'budapest', label: 'Budapest', row: 'hu' }
];
Demo.DEFAULT_LOCATION = 'london';
Demo.DEFAULT_SIZE = '300x250';
Demo.BROKEN_ROW = 'broken';
Demo.IMAGE_MODES = [                       // the first entry is the default ("no change"); add a mode with one line here
  { key: 'none', label: 'Normal image' },
  { key: 'fail', label: 'Failing image (simulated)' }
];
```

- Labels name the city, never a language (milestone note). Feature 3 reuses `label`. Image labels are placeholders; feature 6 may reword them (tests only require non-empty strings).
- Tables are arrays searched by a loop with `===` on `key`, never object lookups, so `constructor`, `__proto__`, `toString` etc. can never match.
- Every `row` and `BROKEN_ROW` must be an own key of `Banner.ROW_KEYS` (`src/shared/row.js`); a test checks this by loading `row.js` in its own vm context. `demo.js` itself never loads or reads `Banner`.

### Size list

Every function that needs sizes takes `sizes` as an argument: an array of size names, in practice `Demo.sizeNames(window.DemoManifest)`, read by the caller (feature 3) at call time.

- The usable list is the entries of `sizes` that are strings matching `/^\d+x\d+$/` (anything else, or a non-array `sizes`, is ignored → `[]`). The list is never changed.
- A size is accepted only if it is in the usable list (after lowercasing the candidate).
- **Default size**: `'300x250'` if it is in the usable list, else the list's first entry; if the list is empty, `'300x250'` (the page's hard-coded iframe already shows it; with no manifest there is nothing better to choose).

### Functions

All are pure: they read only their arguments and the `Demo` tables above. They never read `window`, `document`, `location`, `self`, `top`, `parent`, `DemoManifest` or `Banner`, never throw on any input, and never mutate their arguments. ES5 only, inside the file's existing IIFE style (a second IIFE or the same one, executor's choice). Don't name a local variable `location` (it reads like the browser global); use `loc`/`city`.

**`Demo.normalise(state, sizes)`** → a new valid state.
- `state` that is not a non-null, non-array object (including functions, strings) → treated as `{}`.
- Only own properties of `state` are read (use `Object.prototype.hasOwnProperty.call`); extra keys are dropped.
- `location`: a string, lowercased, matching a `Demo.LOCATIONS` key → that key; else `Demo.DEFAULT_LOCATION`.
- `size`: a string, lowercased, in the usable list → it; else the default size.
- `broken`: `true` only when `state.broken === true`; anything else (`1`, `'true'`, `'1'`) → `false`.
- `image`: a string, lowercased, matching a `Demo.IMAGE_MODES` key → that key; else `Demo.IMAGE_MODES[0].key`.
- Idempotent.

**`Demo.defaultState(sizes)`** → `Demo.normalise({}, sizes)`. With the real manifest: `{ location: 'london', size: '300x250', broken: false, image: 'none' }`.

**`Demo.parseState(search, sizes)`** → a normalised state from the page's query string.
- `search` is the real `location.search` shape: `''`, or `'?…'`. A leading `?` is optional. Non-string → the default state (no `toString` call).
- Page parameter names: `loc`, `size`, `broken`, `image`. Names are matched exactly (case-sensitive, like `row.js`) after decoding; all other names (`utm_source`, `row`, `LOC`) are ignored.
- Parsing mirrors `src/shared/row.js`: split on `&`, skip empty pieces; split each piece at its first `=` (no `=` → value `''`); decode name and value with `+` → space then `decodeURIComponent`, inside `try`; a piece whose **name** fails to decode is skipped; values are lowercased; no trimming.
- **The first occurrence of a name wins**, even when its value is malformed or unknown: a later duplicate is ignored (`?loc=paris&loc=berlin` → London).
- A malformed or unknown value falls back to that field's default; the other fields are unaffected.
- `broken` is `true` only for the (lowercased, decoded) values `'1'` and `'true'`; `0`, `false`, `''`, bare `broken`, `yes`, `1+` (`'1 '`) → `false`.
- The collected values go through `Demo.normalise(…, sizes)`.

**`Demo.stateToSearch(state, sizes)`** → the page's own query string for a state (for `history.replaceState` in feature 3).
- Normalises first (so invalid input gives the canonical link of its normalised state; a string is not a state → `''`).
- Values equal to the default are left out; the default state → `''` (empty string, no `?`).
- Otherwise `'?'` + parts joined by `&`, in this fixed order: `loc=<location>`, `size=<size>`, `broken=1`, `image=<mode>`. Every value goes through `encodeURIComponent` (a no-op for today's values; it guarantees no malformed encoding).
- "Default size" is the default for the given `sizes` (so with `['728x90','300x600']`, `728x90` is left out).
- Example: `{ location: 'budapest', size: '728x90', broken: true, image: 'fail' }` → `'?loc=budapest&size=728x90&broken=1&image=fail'`; `{ location: 'berlin', broken: true, … }` → `'?loc=berlin&broken=1'` (location kept).

**`Demo.bannerUrl(state, sizes)`** → the iframe `src`, relative to the page.
- Normalises first.
- `encodeURIComponent(size) + '/?row=' + encodeURIComponent(rowKey)`, where `rowKey` is `Demo.BROKEN_ROW` when `broken`, else the location's `row`. `row` is always present (even for London), so the default state gives exactly the page's current hard-coded `src="300x250/?row=en"`.
- When `image` is not the default mode, append `'&image=' + encodeURIComponent(image)`: `728x90/?row=broken&image=fail`.
- Never starts with `/`, `.`, or a scheme.

### Banner-side image parameter (contract for feature 6, not built here)

The demo-only image option reaches the banner as **`image=<mode>`** on the banner page's query string, after `row`, omitted for `none`. Its values are the `Demo.IMAGE_MODES` keys other than the first (`fail`, and `slow` if feature 6 adds it). Feature 6 adds banner-side glue that reads it with the same rules as `?row=` (first value wins, `+`/percent-decoding, case-insensitive, unknown → no change) next to the `?row=` code in `src/shared/row.js` / `src/shared/feed.js`. Today the banner ignores unknown parameters, so `?row=en&image=fail` already loads a normal banner.

### Page parameter names (decision)

`?loc=…&size=…&broken=1&image=…`. Short, readable in a shared link, and deliberately different from the banner's `row`, so a page link and a banner link can never be confused. Rejected: putting `row=de` in the page link (the page talks in cities; the row is an implementation detail and `broken` would collide with locations).

### Prototype keys and odd input

`?loc=constructor`, `?size=__proto__`, `?image=toString`, `?broken=valueOf`, `?__proto__=x` and the same values in `normalise` all give the defaults. No function creates objects keyed by input text in a way that touches `Object.prototype` (if a "seen" map is used, use only fixed names from the parameter list, as in the prototype, or a plain array).

## Behavior summary (what the tests pin)

| Input | Result |
| --- | --- |
| `parseState('', sizes)` / `'?'` | default state |
| each `?loc=<city>` | that city; `bannerUrl` row `en`/`de`/`hu` |
| any city + `broken` | `bannerUrl` row `broken`, link keeps `loc` |
| unknown/missing loc, size, image | London, default size, `none` |
| size not in `sizes` or not `\d+x\d+` | default size |
| `?loc=BerLIN&size=728X90&broken=TRUE&image=FAIL` | lowercased, accepted |
| malformed `%` anywhere | no throw, that field defaults |
| every state × size list | `parseState(stateToSearch(s)) ≡ s`; `bannerUrl` well encoded, `<size>/?row=<key>[&image=<mode>]` |
| `stateToSearch(parseState(q))` | canonical link, stable on a second pass |
| `IMAGE_MODES.push({ key: 'slow', … })` | `?image=slow` parses, links and reaches the banner URL |
| globals `window`/`document`/`location`/`DemoManifest`/`Banner` that throw on read | all functions still work |

## Test plan

All in `test/demo.test.js` (plain CommonJS `node:test`, loading `demo/demo.js` with `vm` like the existing demo tests), appended under `// --- demo state (milestone 3, feature 2)`. 29 new tests:

- functions/tables exist; loading still defines only `Demo`;
- `Demo.LOCATIONS` exact table, defaults, `BROKEN_ROW`; `IMAGE_MODES` keys `['none','fail']` with labels;
- every row key the page can produce is an own key of `Banner.ROW_KEYS` (loads `src/shared/row.js` read-only in a separate context), and `Banner.DEFAULT_ROW_KEY` is `en`;
- `defaultState` value and key order; default-size rule (300x250 / first built / 300x250 when none);
- `bannerUrl`: each location, broken override, image parameter, equals the hard-coded iframe `src` for the default state, fallbacks and rejected sizes, and for every state: relative, well-encoded, exact shape;
- `stateToSearch`: empty default, each field, fixed order, default size depends on the list, normalised input;
- `parseState`: real `location.search` shapes, any order, optional `?`, each location, case-insensitive values, `broken` values, first-wins (also for unknown/malformed first values), `+` and percent-decoding of names and values, empty pieces, case-sensitive names, malformed encoding never throws, unknown values and unbuilt sizes, non-string `search` / non-array `sizes`;
- prototype keys in every field and as names, through `parseState` and `normalise`;
- `normalise`: new object, input untouched (frozen), key order, non-object input, strict `broken === true`, non-string fields, idempotent;
- round trip for every state with two size lists; canonical link from messy queries, stable;
- one-line image-mode extension (`push` of `slow` in the loaded context);
- trapped globals: a context whose `window`, `document`, `location`, `self`, `top`, `parent`, `DemoManifest`, `Banner` getters throw, and the frozen size list is not changed;
- real manifest: `Demo.sizeNames(DemoManifest)` from `manifestSource(listSizes(ROOT))` feeds the functions and every size gives `<size>/?row=hu` for Budapest.

**Existing tests changed: none.** (The existing `loads with no browser globals and defines only Demo` and `keeps an existing Demo object` tests stay valid as they are.)

Current state: the 29 new tests fail with `Demo.<fn> is not a function` / `Demo.LOCATIONS` undefined; all 548 existing tests pass. A scratch prototype of exactly this spec passed the full suite (577 tests).

## Acceptance criteria

- [ ] `npm test` passes with no test file edited (577 tests).
- [ ] Compared with the spec commit (this spec, the README status line and `test/demo.test.js`), the only file changed is `demo/demo.js`. `src/`, `build/`, `dev/`, `demo/index.html`, `demo/demo.css` and `test/` are untouched.
- [ ] `demo/demo.js` stays ES5, still defines only `Demo`, and its header comment lists the new functions and tables in one or two lines each.
- [ ] By eye: none needed beyond a sanity check, because the feature has no UI yet. Run `npm run dev`, open http://localhost:8080/ and in the page's DevTools console run:
  - `Demo.bannerUrl(Demo.parseState('?loc=berlin&size=728x90', Demo.sizeNames(DemoManifest)), Demo.sizeNames(DemoManifest))` → `"728x90/?row=de"`;
  - `Demo.stateToSearch(Demo.parseState(location.search, Demo.sizeNames(DemoManifest)), Demo.sizeNames(DemoManifest))` → `""` on `/`, and `"?loc=budapest&broken=1"` on http://localhost:8080/?broken=true&loc=Budapest ;
  - the banner still plays as before (the page does not use the functions yet). (A headless `node -e` run of the same calls through `vm` is an acceptable substitute.)
