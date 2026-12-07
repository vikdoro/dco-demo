# Feed validation

Status: done

Milestone 2, feature 4. See [README](README.md#4-feed-validation), [plan.md](../../plan.md#2-sizes-and-markets) ("Feed validation: a row with a missing field or a failing image URL falls back to safe defaults") and features [1](01-three-market-feed-and-scenes.md), [2](02-row-selection.md) and [3](03-badge.md). Builds on milestone 1's [offer reader](../01-core-template/02-offer-reader.md), [binding](../01-core-template/04-300x250-layout-and-binding.md), [exit](../01-core-template/06-dynamic-exit.md) and [preload](../01-core-template/07-image-preload-with-fallback.md).

## Goal

Whatever the feed holds, the banner shows a presentable offer and never stays blank. A new pure function, `Banner.validateOffer(offer)`, sits between `Banner.readOffer` and `Banner.bindOffer` in `main.js`. It replaces missing or unusable values with safe defaults (or with `''` where the element should simply disappear), never throws, and returns a list of what it changed so milestone 3's demo page can show it. `readOffer` stops throwing: a missing feed or row reads as an all-empty offer, which the validator then fills.

A fourth, deliberately broken row in the mock feed, reachable by `?row=broken`, shows it in the browser: it looks like a real sheet mistake (blank cells, a failed lookup, a colour typo, a destination whose scene was never uploaded).

## Non-goals

- No text fitting or overflow fixes (feature 5). Known, not fixed here: in DE the price and period lines overflow slightly and run under the CTA.
- No new size, no demo page (milestone 3), no change to `startup.js`, `exit.js`, `preload.js`, `animate.js`, `build/`.
- No change to how a failing (404) image is handled: `preloadImage`'s existing `error` path already gives the `no-image` fallback (checked in a real browser while writing this spec: `images/paris.svg` returns 404 from `npm run dev` and `preloadImage` calls back `(false, 'error')` within a few ms).
- No new scene for Paris. Its absence is the point.
- No translated defaults. The defaults are generic English brand copy (see Design).
- No restyle of the no-image look (backlog item stays).

## Behavior

### 1. `Banner.readOffer(dynamicContent)` no longer throws (`src/shared/offer.js`)

Decision: **readOffer never throws.** A thrown error inside the `whenReady` callback stops `main.js` before bind and reveal, and the feed content stays hidden: a blank slot at the time this was written, the worst outcome for an ad (since the 2026-12-07 change in milestone 1, feature 7, the slot shows the branded placeholder instead, but still no offer). A missing feed is a data problem, not a programming error, so it is handled like other data problems: reported by the validator and covered by defaults.

- If `dynamicContent` is not an object, or `dynamicContent.Vela_Air_Offers` is not an array, or row 0 is not an object (missing, `null`, a string, …), readOffer returns the **empty offer**: a new plain object with all nine keys (`originCity`, `destinationCity`, `headline`, `priceText`, `travelPeriod`, `cta`, `imageUrl`, `backgroundColor`, `exitUrl`) set to `''` and no `badge` key.
- Everything else is unchanged: trimming, non-strings to `''`, URL fields read from `.Url`, `badge` only when non-empty, input not mutated, a new object each call, reads only its argument.
- readOffer still does no validation: `'#N/A'`, `'#0B3D5'` and `'javascript:…'` pass through as read. That is validateOffer's job; the two stay separate so readOffer remains the only file that knows feed field names, and validateOffer only knows offer keys.
- Update the file's header comment: say it never throws and what a missing row gives.

### 2. `Banner.validateOffer(offer)` (new `src/shared/validate.js`)

Returns `{ offer: <new offer>, problems: <array> }`. Never throws, for any input (non-object input is treated as `{}`). Never mutates its input. Reads `Banner.OFFER_DEFAULTS` at call time. Reads no other globals (no `window`, `document`, `URL`, `Enabler`, `console`).

**Output offer:** a new plain object with exactly the nine keys above, each a trimmed string, plus `badge` only when it is a usable non-empty string. A fully valid offer comes back with the same values and `problems` empty.

**"Blank"**: a value that is not a string, or is `''` after trimming. **"Placeholder"**: a string whose trimmed, lowercased value is one of `undefined`, `null`, `nan`, `#n/a`, `#ref!`, `#value!`, `#error!`, `#name?`, `#div/0!`, `#num!` (what a sheet formula or a bad export leaves in a cell). Placeholders count as invalid, never shown.

Per field, in this order (the order of `problems`):

| Key | Valid when | Blank → | Invalid → |
|---|---|---|---|
| `originCity`, `destinationCity` | non-blank, not a placeholder, and the **other** city is valid too | `''` (reason `empty`) | `''` (reason `invalid`) |
| `headline` | non-blank, not a placeholder | `OFFER_DEFAULTS.headline` (`empty`) | `OFFER_DEFAULTS.headline` (`invalid`) |
| `priceText`, `travelPeriod` | non-blank, not a placeholder | `''` (`empty`) | `''` (`invalid`) |
| `cta` | non-blank, not a placeholder | `OFFER_DEFAULTS.cta` (`empty`) | `OFFER_DEFAULTS.cta` (`invalid`) |
| `imageUrl` | an http(s) URL or a relative path (rules below) | `''` (`empty`) | `''` (`invalid`) |
| `backgroundColor` | `#rgb` or `#rrggbb` hex, dark enough for white text | `OFFER_DEFAULTS.backgroundColor` (`empty`) | `OFFER_DEFAULTS.backgroundColor` (`invalid`) |
| `exitUrl` | an http(s) URL (rules below) | `OFFER_DEFAULTS.exitUrl` (`empty`) | `OFFER_DEFAULTS.exitUrl` (`invalid`) |
| `badge` | non-blank string, not a placeholder | key left out, **no problem** (optional) | key left out (`invalid`) |

Clarification (badge): for `badge` only, "blank" means absent, `undefined`, `null`, `''` or whitespace only; those are dropped silently. Any other non-string (such as `7`) or a placeholder is dropped and reported `invalid` with `used: ''` (as `validate.test.js` pins).

Cities are a pair: if exactly one of them is blank or invalid, both become `''`; the bad one is reported with `empty`/`invalid`, the good one with reason `unpaired` (problems stay in field order: `originCity` before `destinationCity`) (its value was fine but is dropped so the route pill never shows "London → "). Both bad: both reported, `empty`/`invalid`.

**Problem shape:** `{ field: <offer key>, reason: 'empty' | 'invalid' | 'unpaired', value: <what the input offer held, as is, untrimmed; undefined when the key is missing, the key still present>, used: <what the output offer holds; '' when hidden or dropped> }`. Exactly one problem per changed field, none for a field that was valid. Trimming a valid value is not a problem.

**Colour rule:** after trimming, matches `/^#([0-9a-f]{3}|[0-9a-f]{6})$/i`, and its WCAG relative luminance is ≤ 0.183 (white text at least 4.5:1, the rule feature 1's feed test already applies; `#rgb` expands to `#rrggbb` first). Rejects colour names (`navy`), `rgb(…)`, 8-digit hex (alpha could make it transparent), a missing `#`, a 5-digit typo, anything with `;`, `(`, `url`, spaces (CSS injection), and light colours like `#FFF` or `#FFC845` (white copy would be unreadable). The kept value is the trimmed input as written (case kept, `#rgb` not expanded).

**URL rule (`exitUrl`, and absolute `imageUrl`):** after trimming, matches `/^https?:\/\/[a-z0-9.-]+(:\d+)?([\/?#][^\s"'<>\\]*)?$/i`. So: scheme `http` or `https` only (case-insensitive); a host of letters, digits, dots and hyphens (no `user@host`); optional port; then a path, query or fragment with no whitespace, quotes, angle brackets or backslashes. Rejects `javascript:`, `data:`, `vbscript:`, `mailto:`, `ftp:`, protocol-relative `//host/…`, a bare `www.example.com/…` (no guessing the scheme), and relative paths (an exit must leave the banner).

**Image path rule:** `imageUrl` is valid if it is not a placeholder (`#N/A` would otherwise look like a relative path) and passes the URL rule **or** is a relative path: after trimming, does not start with a scheme (`/^[a-z][a-z0-9+.-]*:/i`), does not start with `//`, and contains no whitespace, quotes, `<`, `>`, `(`, `)` or `\`. The feed's own `images/rome.svg` is relative and valid. Whether the file exists is not checked (a pure function cannot know): a 404 goes through preload's `error` path. An `imageUrl` of `''` makes `preloadImage` call back `(false, 'error')` on the next tick, so blank and invalid image URLs both give the existing `no-image` fallback with no request made.

**Defaults** (`Banner.OFFER_DEFAULTS`, defined in validate.js, read at call time):

```js
Banner.OFFER_DEFAULTS = {
  headline: 'Low fares across Europe',
  cta: 'Book now',
  backgroundColor: '#1C2B36',
  exitUrl: 'https://www.example.com/vela-air/'
};
```

Why these four get defaults and the rest are left empty and hidden:
- `exitUrl`: a click must always exit. A generic Vela Air landing page (same `example.com` host as the feed's offer pages) is what a trafficker would set as the default exit.
- `backgroundColor`: `#1C2B36` is `banner.css`'s own `.banner` background, already the brand fallback; dark enough for white text (luminance ≈ 0.022).
- `cta`: an empty yellow button is the most visibly broken thing the banner can show. "Book now" matches the EN row.
- `headline`: it is the largest copy and the frame-1 message; an empty space there reads as broken. The default names no destination and no price, so it is true for any row.
- `priceText`, `travelPeriod`: never invented. A made-up price or date range would be a misleading ad. They are hidden instead (markup gets `data-optional`), which leaves a clean gap.
- `originCity`, `destinationCity`: a default city would advertise a route nobody chose; the whole route pill is hidden instead (markup gets `data-requires`, below).
- `imageUrl`: the `no-image` fallback already exists.
- `badge`: optional by design.

### 3. Binding: `data-requires` and optional price/period (`src/shared/bind.js`, `src/sizes/300x250/index.html`)

The route pill (`<p class="route">`) holds two bound spans and an arrow; hiding the spans would still leave an empty pill with "→". New generic attribute, alongside `data-optional`:

- `data-requires="key key …"` (space-separated offer keys) on any element: after binding, `el.hidden = true` if **any** listed key's offer value is not a non-empty string, else `el.hidden = false`. No trimming in bind. It does not need `data-text`/`data-src`/`data-bg` on the same element.
- bindOffer's selector becomes `'[data-text], [data-src], [data-bg], [data-requires]'`; the root itself is checked too (as today via `bind(root)`).
- If an element has both `data-optional` (with `data-text`) and `data-requires`, it is hidden when either says so; one `hidden` write.
- An element with neither attribute never gets a `hidden` write (unchanged).
- Still no offer key names and no class names in bind.js. ES5. Update the header comment.

Markup changes in `src/sizes/300x250/index.html` (nothing else in the file changes):

```html
<p class="route" data-requires="originCity destinationCity"><span data-text="originCity"></span> <span class="arrow" aria-hidden="true">→</span> <span data-text="destinationCity"></span></p>
…
<p class="price" data-text="priceText" data-optional></p>
<p class="period" data-text="travelPeriod" data-optional></p>
…
<script src="offer.js"></script>
<script src="validate.js"></script>
<script src="startup.js"></script>
```

`price` and `period` are **not** `hidden` in the markup (unlike the badge): almost every row has them, and `.banner` is invisible until `is-ready` anyway. `validate.js` loads after `offer.js` and before `main.js`; placing it right after `offer.js` keeps the data scripts together.

### 4. `main.js`

```js
var content = typeof dynamicContent === 'undefined' ? null : dynamicContent;
var result = Banner.validateOffer(Banner.readOffer(content));
var offer = result.offer;
Banner.offerProblems = result.problems;
if (result.problems.length > 0 && typeof console !== 'undefined' && console && typeof console.warn === 'function') {
  console.warn('Vela Air banner: feed problems', result.problems);
}
// then bindOffer(root, offer), attachExit(root, offer.exitUrl), preloadImage(offer.imageUrl, …) as today
```

- `dynamicContent` is read with `typeof` so a page where Enabler never set it still gets a default banner instead of a ReferenceError.
- `Banner.offerProblems` is the validator's array for the current banner (`[]` for a clean row). Milestone 3's demo page reads it from the same-origin iframe (`iframe.contentWindow.Banner.offerProblems`). It is set before binding.
- Order is unchanged otherwise: bind, attach exit, preload, then `no-image` (if needed), `is-ready`, animate.
- main.js still never names `Enabler`, `devDynamicContent` or `gsap`.

### 5. Row selection (`src/shared/row.js`)

`Banner.ROW_KEYS = { en: 0, de: 1, hu: 2, broken: 3 };` Nothing else changes. `?row=broken` (case-insensitive) moves row 3 to index 0; everything else still falls back to EN.

### 6. The broken row (`src/shared/feed.js`)

The feed becomes `[{}, {}, {}, {}]`. Row 3 is written in Studio's generated style, one assignment per field, every column present (Studio sends every column; an empty cell is `""`), exactly these values:

| Field | Value | The sheet mistake it stands for |
|---|---|---|
| `_id` | `3` | |
| `Origin_City` | `"London"` | |
| `Destination_City` | `"Paris"` | a new destination added before its scene was uploaded |
| `Headline` | `""` | blank cell |
| `Price_Text` | `"#N/A"` | failed price lookup (VLOOKUP) |
| `Travel_Period` | `"Travel Feb to Apr 2027"` | |
| `CTA` | `" "` | a cell holding only a space |
| `Destination_Image.Url` | `"images/paris.svg"` | file does not exist: 404 |
| `Background_Color` | `"#0B3D5"` | colour typo, one digit short |
| `Exit_URL.Url` | `""` | blank cell |
| `Badge` | `""` | |

The demo-only comment above the `selectedRowFirst` line names `broken` among the values: `(en, de, hu, broken; anything else gives EN)`, and adds one line that row 3 is a deliberately broken test row. The last line stays `Enabler.setDevDynamicContent(devDynamicContent);`.

Read plus validate gives, for `?row=broken`:

```js
offer = {
  originCity: 'London', destinationCity: 'Paris',
  headline: 'Low fares across Europe', priceText: '', travelPeriod: 'Travel Feb to Apr 2027',
  cta: 'Book now', imageUrl: 'images/paris.svg',
  backgroundColor: '#1C2B36', exitUrl: 'https://www.example.com/vela-air/'
}
problems = [
  { field: 'headline', reason: 'empty', value: '', used: 'Low fares across Europe' },
  { field: 'priceText', reason: 'invalid', value: '#N/A', used: '' },
  { field: 'cta', reason: 'empty', value: '', used: 'Book now' },
  { field: 'backgroundColor', reason: 'invalid', value: '#0B3D5', used: '#1C2B36' },
  { field: 'exitUrl', reason: 'empty', value: '', used: 'https://www.example.com/vela-air/' }
]
```

(`cta`'s `value` is `''` because readOffer already trimmed `" "`.) In the browser the image 404s, so the banner shows the `no-image` fallback: navy background, "London → Paris", the default headline, no price, the travel period, "Book now"; a click logs the default exit.

## Design

| File | Change |
|---|---|
| `src/shared/validate.js` | **new**: `Banner.OFFER_DEFAULTS`, `Banner.validateOffer`. ES5 classic script, `var Banner = Banner || {};` + IIFE like the others; defines only `Banner`. |
| `src/shared/offer.js` | readOffer returns the empty offer instead of throwing; header comment. |
| `src/shared/bind.js` | `data-requires`; selector; header comment. |
| `src/shared/main.js` | read `dynamicContent` via `typeof`, validate, `Banner.offerProblems`, guarded `console.warn`. |
| `src/shared/row.js` | `broken: 3` in `ROW_KEYS`. |
| `src/shared/feed.js` | fourth row; comment. |
| `src/sizes/300x250/index.html` | `data-requires` on `.route`, `data-optional` on `.price` and `.period`, `<script src="validate.js">` after `offer.js`. |

Key decisions:
- **Validation is its own pure function on the flat offer**, not inside readOffer: readOffer maps feed names to offer keys; validateOffer knows only offer keys, so it is testable with plain objects and reusable if the feed's column names change.
- **Return value carries the problems** rather than logging inside the validator: the function stays pure and milestone 3 can render the list.
- **Strict colour and URL rules**, no repair (no adding a missing `#`, no adding `https://`): a guessed value can be wrong in a way nobody notices; a default is visibly generic and reported.
- **Hide rather than invent** for price, travel period and route (see Defaults).
- **Build**: `build/build.js` copies every file in `src/shared/`, so `validate.js` ships in `dist/300x250/` with no build change; the build tests read the source tree, so none of them change. `serve.js` needs no change either.

## Test plan

Run `npm test` (`node --test`). New and changed tests, all plain CommonJS `node:test`, loading the `src/` files into `vm` contexts as the existing tests do:

**New `test/validate.test.js`** (pure function):
- validate.js is a classic ES5 script (no `let`/`const`/arrows/template literals/modules), loads in a bare context, defines only `Banner`, keeps an existing `Banner`, reads no page globals.
- `OFFER_DEFAULTS` holds exactly the four values above; the default colour and exit pass the validator's own rules; defaults are read at call time.
- The EN, DE and HU feed offers (via row.js + feed.js + offer.js) come back unchanged with no problems.
- Each field's blank and invalid cases give the table's result and one problem with the right `field`, `reason`, `value`, `used`; placeholders in every text field; badge rules; the city pair rule (`unpaired`).
- Colour: accepted `#0B3D5C`, `#0b3d5c`, `#123`, padded with spaces; rejected names, `rgb()`, 8-digit, no `#`, 5-digit, injection strings, `#FFF`, `#FFC845`.
- URLs: accepted http/https forms; rejected `javascript:` (any case, leading spaces), `data:`, `vbscript:`, `mailto:`, `ftp:`, `//host`, bare host, relative path for exit, embedded spaces/quotes/`<`.
- Image: relative `images/x.svg` and https accepted; `javascript:`, `data:`, `//host`, paths with spaces, quotes or parentheses rejected to `''`.
- Missing row (readOffer of `{}`, `undefined`, `[]` feed) plus validate gives a complete default offer with no `undefined` anywhere and a non-empty CTA, exit and colour.
- Non-object input never throws; input not mutated; new object each call; problem order follows the field order.
- The broken feed row (`?row=broken`) through readOffer + validateOffer gives exactly the offer and problems in Behavior §6.

**Changed `test/offer.test.js`:**
- `readOffer throws a TypeError when dynamicContent is not an object` → replaced by `readOffer returns the empty offer when dynamicContent is not an object`.
- `readOffer throws a TypeError when the feed or row 0 is missing` → replaced by `readOffer returns the empty offer when the feed or row 0 is missing` (same seven cases).
- New: `readOffer passes the broken row through as read (no validation)`.
- `assertTypeError` helper removed (no longer used).

**Changed `test/row.test.js`:**
- `the key table maps en, de and hu to sheet rows 0, 1 and 2, with en as the default` → renamed `… en, de, hu and broken to sheet rows 0, 1, 2 and 3 …`, also asserts `ROW_KEYS.broken === 3` and exactly those four keys.
- `selectRow reads ROW_KEYS at call time: adding a key is a one-line table change` → uses a key that does not exist (`fr`) instead of `broken`, which now exists (it would no longer fall back to EN).
- `selectedRowFirst reads ROW_KEYS at call time` → same switch to `fr`.
- New: `selectRow: ?row=broken picks row 3, case-insensitively` and `selectedRowFirst: ?row=broken gives [3, 0, 1, 2]`.

**Changed `test/feed.test.js`** (the three market rows keep every existing check; the broken row gets its own):
- `feed.js sets every field in Studio's generated style…` → loops over four rows.
- `feed.js defines a global devDynamicContent … with three rows` → `… with four rows` (EN, DE, HU, broken).
- `text fields are non-empty trimmed NFC strings in every row`, `Background_Color is a distinct six-digit hex colour…`, `Exit_URL is a distinct https example.com URL…`, `every row's scene exists…`, `src/shared/images holds exactly the three scenes the feed uses` → run over the three market rows (`marketRows()`), names say "every market row".
- `URL fields are objects holding only a non-empty Url string in every row` → split: shape (object with only a string `Url`) for all four rows; non-empty and trimmed for the market rows.
- `with no query, ?row=en or an unknown value, Enabler gets the rows in sheet order` → `[0, 1, 2, 3]`.
- `?row=de puts the DE row first, ?row=hu the HU row…` → `[1, 0, 2, 3]`, `[2, 0, 1, 3]`.
- `with ?row=de, Enabler still gets the one devDynamicContent object…` → length 4.
- New: the broken row's exact values; its scene does not exist; `?row=broken` puts it first; the feed comment names `broken`.

**Changed `test/layout.test.js`:**
- `SCRIPTS` gains `'validate.js'` after `'offer.js'` (affects `scripts load in order…` and `every local src and href resolves…`).
- `nothing the feed provides is hard-coded in the markup` → skips empty values (the broken row has `""` cells, and every string includes `''`).
- `data-optional appears only on the badge` → `data-optional appears on the badge, price and period only`.
- `binding attributes only name real offer keys` → also checks each `data-requires` token.
- New: `the route pill requires both cities`, `price and period are optional but not hidden in the markup`.

**Changed `test/bind.test.js`:** new `data-requires` tests (shows when all keys filled, hides when any is missing/empty/non-string, toggles both ways, works on an element with no other binding, combines with `data-optional`, the root itself, no hidden write without either attribute).

**Changed `test/main.test.js`:**
- `SCRIPTS` gains `'validate.js'` after `'offer.js'`.
- `fakeDocumentFromIndex` also collects elements with `data-requires` as bound children.
- New: `?row=broken` binds the defaults (headline, CTA, background), hides the price and keeps period and route, preloads `images/paris.svg`, an image error reveals `no-image` + `is-ready`, a click exits to the default URL, `Banner.offerProblems` lists five problems; a clean EN row sets `Banner.offerProblems` to `[]`; an empty feed and an undefined `dynamicContent` still bind a default banner, reveal it with `no-image`, and exit to the default URL.
- `main.js` source: reads `dynamicContent` through `typeof`, calls `Banner.validateOffer`.

Build tests (`test/build.test.js`) and `test/serve.test.js` need no change: they copy and serve whatever is in `src/shared/`.

## Verified while writing this spec

- In the browser (`npm run dev`, current code): `images/paris.svg` returns 404 and `Banner.preloadImage('images/paris.svg', 3000, …)` calls back `(false, 'error')` in about 4 ms.
- A throwaway implementation of this spec, in a scratch copy of the repo (not committed, not in the repo), passed all 334 tests (`node --test`) including the unchanged build and serve tests, and in a real browser at `/300x250/?row=broken` showed: classes `banner no-image is-ready`, background `rgb(28, 43, 54)`, route "London → Paris" shown, price `display: none`, period, default headline and "Book now" shown, `Banner.offerProblems.length === 5`, and a click called `exitOverride('Exit', 'https://www.example.com/vela-air/')`. The result looks presentable: a plain navy top half, as the existing no-image fallback does.

## Acceptance criteria

- [ ] `npm test` passes, with no test edited except as listed above.
- [ ] `src/shared/validate.js` exists, ES5, and `index.html` loads it after `offer.js`.
- [ ] `readOffer` never throws; `validateOffer` never throws.
- [ ] `npm run build` succeeds and `dist/300x250/validate.js` exists.
- [ ] By eye, `npm run dev`, then in a real browser (wait about 2.5 s for Enabler's local mode before checking anything; avoid malformed percent-encoding such as `%E0` in the URL, which breaks Enabler itself):
  - [ ] `http://localhost:8080/300x250/?row=broken`: navy `#1C2B36` background, no scene (the network panel shows `images/paris.svg` 404), "London → Paris" pill, "Low fares across Europe", no price line and no empty gap artefacts, "Travel Feb to Apr 2027", a "Book now" button; no literal `undefined`, `#N/A` or empty button anywhere.
  - [ ] Console shows one `Vela Air banner: feed problems` warning listing five problems; `Banner.offerProblems.length === 5` in the console.
  - [ ] Clicking the banner logs `[studio.sdk] Exit "Exit" invoked.` and local-mode Enabler opens `https://www.example.com/vela-air/` in a new tab; or wrap `Enabler.exitOverride` in the console before clicking to see the URL without the new tab.
  - [ ] The animation still plays all three frames.
  - [ ] `?row=en`, `?row=de`, `?row=hu` look exactly as before (EN badge, Rome/Barcelona/Lisbon scenes, prices shown), with `Banner.offerProblems` empty and no warning.
- [ ] Not committed.
