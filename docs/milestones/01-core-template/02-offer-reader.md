# Offer reader

Status: done

Milestone 1, feature 2. See [README](README.md#2-offer-reader) and [plan.md](../../plan.md).

## Goal

A pure function that turns Studio's `dynamicContent` into a flat offer object the DOM code (features 4, 6, 7, 8) can use without knowing Studio's shape: URL fields become plain strings, text is trimmed, and an empty `Badge` is left out. It is the one place that knows the feed's field names, so later features never touch `dynamicContent` themselves.

## Non-goals

- No validation fallbacks or safe defaults for missing fields, no image-URL checks (milestone 2, "Feed validation"). This feature only defines what a missing field turns into (see Behavior) so the later validator has a fixed input.
- No row selection (`?row=`, milestone 2). The reader always reads row `0`, as a Studio banner does: the ad server delivers one row.
- No DOM, no Enabler calls, no reading of `devDynamicContent` or any other global feed.
- No currency or text formatting beyond trimming.
- No changes to `src/shared/feed.js` or the feature 1 tests.

## Behavior

### `Banner.readOffer(dynamicContent)`

Input: the object Enabler exposes as `dynamicContent` once it has initialised. In local mode it holds what `feed.js` passed to `Enabler.setDevDynamicContent`, so it has the shape `{ Vela_Air_Offers: [ row ] }`.

Output: a new plain object with these keys:

| Offer key | Source in `dynamicContent.Vela_Air_Offers[0]` | Rule |
|---|---|---|
| `originCity` | `Origin_City` | text |
| `destinationCity` | `Destination_City` | text |
| `headline` | `Headline` | text |
| `priceText` | `Price_Text` | text |
| `travelPeriod` | `Travel_Period` | text |
| `cta` | `CTA` | text |
| `imageUrl` | `Destination_Image.Url` | url |
| `backgroundColor` | `Background_Color` | text |
| `exitUrl` | `Exit_URL.Url` | url |
| `badge` | `Badge` | text, **key absent** when the result is `""` |

- **text**: a string value is returned trimmed. A missing or non-string value (`undefined`, `null`, number, object) becomes `""`.
- **url**: if the field is a non-null object whose `Url` is a string, the trimmed `Url`. Anything else (missing field, field is a string, `Url` missing or not a string) becomes `""`.
- **badge**: same as text, but when the result is `""` (missing, empty or whitespace-only) the `badge` key is not set at all (`'badge' in offer === false`), not set to `undefined` or `""`.
- `_id` and any fields not in the table are ignored; the offer has no other keys.
- The input is not mutated, and each call returns a new object.
- `Background_Color` is passed through as text; it is not checked against a hex pattern here (milestone 2).

The EN row from `feed.js` therefore maps to exactly:

```js
{
  originCity: 'London',
  destinationCity: 'Rome',
  headline: 'Rome is closer than you think',
  priceText: 'from £39',
  travelPeriod: 'Travel Jan to Mar 2027',
  cta: 'Book now',
  imageUrl: 'images/rome.svg',
  backgroundColor: '#0B3D5C',
  exitUrl: 'https://www.example.com/vela-air/offers/london-rome',
}
```

(The test derives the expected values from the loaded feed's row, so tone edits to feed copy don't break it; the key set and mapping are what is pinned.)

### Errors

Structural problems throw a `TypeError` whose message names what is missing, because a banner with no row cannot render anything and the startup code should fail loudly in local testing:

- `dynamicContent` is not a non-null object → `TypeError` (message contains `dynamicContent`).
- `dynamicContent.Vela_Air_Offers` is not an array → `TypeError` (message contains `Vela_Air_Offers`).
- The array is empty or row `0` is not a non-null object → `TypeError` (message contains `Vela_Air_Offers`).

### `Banner.FEED_NAME`

The string `'Vela_Air_Offers'`, the one place the feed name lives in banner code. `readOffer` reads `dynamicContent[Banner.FEED_NAME]`.

## Design

- **New file `src/shared/offer.js`**, a classic browser script like `feed.js`: no `import`/`export`, no `require`, no `module.exports`. Banners ship as plain `<script>` tags, and the build (feature 5) copies `src/shared/` into each size folder.
- **One shared global namespace, `Banner`.** The file starts with `var Banner = Banner || {};` and then assigns `Banner.FEED_NAME` and `Banner.readOffer`. Later shared scripts (startup, exit, preload, timeline) add to the same object, so load order between them does not matter and the page gets one global instead of one per feature. The name is brand-neutral because the template is meant to be reused. The script must not overwrite other properties already on `Banner`, and defines no other globals (helpers live inside an IIFE or as properties of `Banner`).
- **Pure and DOM-free**, so it is tested in Node by loading the file with `node:vm` into a context that holds no `Enabler`, `window`, `document` or `devDynamicContent`. That proves it reads only what it is passed. The source must not mention `devDynamicContent` or `Enabler` at all.
- **camelCase offer keys** separate the template's vocabulary from the sheet's column names; if a column is renamed in Studio, only this file changes.
- **Absent badge, not empty string**, so DOM code can write `if ('badge' in offer)` / `if (offer.badge)` and milestone 2's "shown only when the row has one" is a key check.
- **Missing fields become `""` rather than throwing**: Studio sends empty cells as `""`, and milestone 2 will replace empties with safe defaults; throwing here would make that impossible. Only a missing feed or row throws.
- **Syntax**: keep to ES5-style code (`var`, `function`, no arrow functions, no spread, no optional chaining) to match `feed.js` and stay safe for ad-platform browsers. Not tested; a convention.

Expected size: about 40 lines.

## Test plan

`test/offer.test.js` (written by the planner, do not edit), CommonJS with `node:test` and `node:assert/strict`, loading `src/shared/offer.js` with `node:vm`:

- Classic script: no module syntax; the source does not mention `devDynamicContent` or `Enabler`.
- Loads in an empty context (no `Enabler`, `window`, `document`), defines only the `Banner` global, with `FEED_NAME === 'Vela_Air_Offers'` and `readOffer` a function.
- Keeps properties already on an existing `Banner` object.
- EN row: loads `feed.js` (fake `Enabler`) and maps its `devDynamicContent` to the expected offer; exact key set, no `badge`, no `_id`.
- Reads only its argument: with a global `devDynamicContent` holding different values in the same context, the result matches the argument.
- Trimming of text and URL values; badge present when non-empty (trimmed), absent when `""`, whitespace-only or missing.
- Missing / wrong-typed fields become `""` (text and url rules, including a URL field given as a bare string).
- Extra fields ignored; input not mutated (deep-equal to a snapshot after the call); two calls return different objects.
- Throws `TypeError` for non-object input (`undefined`, `null`, a string), missing feed, non-array feed, empty array, and a non-object row 0, with the message naming `dynamicContent` or `Vela_Air_Offers` as above.

## Acceptance criteria

- [ ] `npm test` exits 0, with every test in `test/offer.test.js`, `test/feed.test.js` and `test/repo.test.js` passing (Node 20+; checked on v26.14.0).
- [ ] Test files are unchanged from the planner's version.
- [ ] Only `src/shared/offer.js` is added (plus this spec's and the README's `Status:` lines when the feature is checked); `feed.js` is untouched.
- [ ] `src/shared/offer.js` uses ES5-style syntax (eyeball check: no `=>`, `let`/`const`, `...`, `?.`).
