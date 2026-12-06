# Three-market feed and scenes

Status: done

Milestone 2, feature 1. See [README](README.md#1-three-market-feed-and-scenes), [plan.md](../../plan.md#2-sizes-and-markets) and milestone 1's [mock feed spec](../01-core-template/01-mock-feed-and-test-setup.md), whose rules this extends.

## Goal

The mock feed `src/shared/feed.js` grows from one row (EN) to three: EN London to Rome, DE Berlin to Barcelona (the long-copy case) and HU Budapest to Lisbon (accented characters, Ft price). DE and HU each get a self-made SVG scene. Later features select a row (2), show the badge (3), validate (4) and fit text (5); this feature only provides the data and the pictures.

## Non-goals

- No row selection, no `?row=` parameter (feature 2). Row 0 stays EN, so the built banner looks exactly as it does now.
- No broken fourth row (feature 4).
- No badge element, CSS or binding (feature 3); no text fitting (feature 5).
- No change to `offer.js`, `main.js`, `bind.js`, the 300x250 markup, the build or the dev server.

## Behavior

### Where the rows live

All three rows live in `devDynamicContent.Vela_Air_Offers`, in this order: index 0 EN, 1 DE, 2 HU. `_id` equals the index (Studio's row id in the sheet). `Enabler.setDevDynamicContent(devDynamicContent)` is still called exactly once, with the whole object, and nothing else is called on `Enabler`.

Why this keeps milestone 1 valid: the banner reads only `dynamicContent.Vela_Air_Offers[0]` (`Banner.readOffer`), and row 0 is still the EN row, so `main.test.js`, `bind.test.js` and the build reference check behave as before. The one exception is `offer.test.js` "the EN feed row maps to the expected offer": `offer.js` (unchanged) already passes a non-empty `Badge` through as `offer.badge`, so once EN carries `Last seats` that test's expected offer includes `badge: 'Last seats'` (corrected in review; the empty-badge case stays covered by `offer.test.js`'s own fixtures). A Studio profile can legitimately serve more than one row, so a three-row array is a real shape, not a friendlier fake. Feature 2 will change which row ends up at index 0 before the single `setDevDynamicContent` call (its `_id` keeps the sheet id); this feature must not anticipate that.

### Source shape

Same classic-script pattern as milestone 1, field by field, one top-level assignment per field per row, ES5 only (no `let`/`const`/`class`, arrows, template literals):

```js
devDynamicContent.Vela_Air_Offers = [{}, {}, {}];
devDynamicContent.Vela_Air_Offers[0]._id = 0;
// ... EN row unchanged except Badge ...
devDynamicContent.Vela_Air_Offers[1]._id = 1;
devDynamicContent.Vela_Air_Offers[1].Origin_City = "Berlin";
// ...
devDynamicContent.Vela_Air_Offers[1].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[1].Destination_Image.Url = "images/barcelona.svg";
// ...
Enabler.setDevDynamicContent(devDynamicContent);
```

The test requires a line starting `devDynamicContent.Vela_Air_Offers[<i>].<Field> = ` for every field of rows 0 to 2 (`.Destination_Image.Url` / `.Exit_URL.Url` for URL fields). Keep the existing header comments; add one line saying row 0 is what the banner shows and that feature 2 (row selection) decides which row goes there. Save the file as UTF-8 with precomposed (NFC) characters.

### Row values

Copy may be tuned for tone, but every pinned rule below must hold. Suggested values (they satisfy the tests):

| Field | EN (0) | DE (1) | HU (2) |
|---|---|---|---|
| `Origin_City` | `London` (pinned) | `Berlin` (pinned) | `Budapest` (pinned) |
| `Destination_City` | `Rome` (pinned) | `Barcelona` (pinned) | `Lisszabon` (pinned) |
| `Headline` | `Rome is closer than you think` (unchanged) | `Barcelona: Sonne, Strand und Tapas warten auf Sie` | `Gyönyörű Lisszabon egy rövid repülőútra` |
| `Price_Text` | `from £39` (unchanged) | `ab 49 €` | `19 990 Ft-tól` |
| `Travel_Period` | `Travel Jan to Mar 2027` (unchanged) | `Reisezeitraum Januar bis März 2027` | `Utazás január–március 2027` |
| `CTA` | `Book now` (unchanged) | `Jetzt buchen` | `Foglalj most` |
| `Destination_Image.Url` | `images/rome.svg` (pinned) | `images/barcelona.svg` (pinned) | `images/lisbon.svg` (pinned) |
| `Background_Color` | `#0B3D5C` (unchanged) | `#6B1E3A` | `#1E4D3A` |
| `Exit_URL.Url` | `https://www.example.com/vela-air/offers/london-rome` (pinned) | `https://www.example.com/vela-air/offers/berlin-barcelona` | `https://www.example.com/vela-air/offers/budapest-lisbon` |
| `Badge` | `Last seats` (pinned) | `""` (pinned) | `""` (pinned) |

Rules (all tested):

- Every row: exactly the 11 keys of milestone 1 (`_id` + the 10 plan fields); `_id` = index.
- Every text field except `Badge`: non-empty, trimmed, NFC-normalised string, no double spaces, tabs or newlines.
- `Destination_City` is in the market's language: HU says `Lisszabon`. Image file names stay English (`lisbon.svg`).
- URL fields are plain objects whose only key is `Url`, a non-empty trimmed string. `Exit_URL.Url` is `https://` on `example.com`, distinct per row; EN's is unchanged.
- `Background_Color` is `#RRGGBB`, distinct per row, and has WCAG contrast of at least 4.5:1 with white (relative luminance ≤ 0.183).
- Prices arrive pre-formatted: EN contains `£`; DE matches `^ab \d+ €$`; HU matches `^\d{1,3}( \d{3})+ Ft-tól$` (plain spaces, as the plan writes it).
- DE is the long-copy case: its `Headline` is 40 to 60 characters and strictly longer than EN's and HU's; its copy (`Headline`, `Price_Text`, `Travel_Period`, `CTA` joined) is strictly longest; its `CTA` is at least as long as the others.
- HU copy contains `ő` (U+0151) and `ű` (U+0171) and none of the look-alikes `õ ô û ũ`.
- DE copy contains at least one of `ä ö ü ß`; EN copy is printable ASCII plus `£`.
- Exactly one row has a non-empty `Badge`: EN, `"Last seats"`. DE and HU send `""` (Studio's empty cell).

Why the badge is on EN: the plan names the text "Last seats", which is English copy, and EN is the row the banner shows by default, so once feature 3 lands a reviewer sees the badge without switching. DE and HU show the no-badge state.

### Scenes

`src/shared/images/barcelona.svg` and `src/shared/images/lisbon.svg`, self-made flat illustrations under the Rome scene's rules:

- Root `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">`.
- Self-contained: no `<script>`, `on*=` attributes, `<image>`, `<foreignObject>`, `<text>`, `@import`, `@font-face`, `data:` URIs; every `href` / `xlink:href` / `url(...)` is a `#fragment`.
- Under 20 KB (`20 * 1024` bytes) each.
- Subject horizontally centred and inside the y 200 to 420 band, so `object-fit: cover` crops to 728x90 (a thin centred strip) and 300x600 (a centred column) still read as the city.
  - Clarification (from review, not a new rule): a 600x600 scene covering 728x90 is scaled to 728 wide, so the strip shows only about y 263 to 337 of the viewBox (90 / (728/600) ≈ 74 units, centred). Whatever identifies the city should cross that strip; the 300x600 crop shows x ≈ 150 to 450 at full height.
- Subjects: **Barcelona**: the Sagrada Família's spires (a cluster of tall tapering towers) against a warm sky, maybe a palm or two at the sides. **Lisbon**: a yellow Lisbon tram on a sloping street, with the red 25 de Abril bridge or terracotta rooftops behind it. Pick colours that sit well on the row's `Background_Color`, as Rome's does on navy.
- Distinct from `rome.svg` (not a copy with tweaked colours).

`src/shared/images/` holds exactly `rome.svg`, `barcelona.svg` and `lisbon.svg` (no unused scenes; the build copies the whole folder into every size and it counts toward the 150 KB budget).

## Design

- **Files to touch:** `src/shared/feed.js` (add rows 1 and 2, set EN `Badge`), add `src/shared/images/barcelona.svg` and `src/shared/images/lisbon.svg`. Nothing else in `src/`, `build/` or `test/`.
- **All rows in `devDynamicContent`, EN at index 0.** Decided by the user. Keeps the single `setDevDynamicContent` call and `Vela_Air_Offers[0]` reads in milestone 1 valid, and gives feature 2 one place to reorder.
- **`_id` is the sheet row id**, equal to the index here. Feature 2 may move a row to index 0; its `_id` then stays its sheet id.
- **Localised destination name for HU** (`Lisszabon`): the sheet owner writes copy in the market's language; it also shows a reviewer the localisation. File names and exit slugs stay English.
- **Plain spaces in prices**, matching the plan's examples. If the price ever wraps mid-number in a size, that is feature 5's problem (fitting) to solve, not the feed's.
- **Tests stay plain CommonJS `node:test`** loading `feed.js` in a `vm` context with a recording fake `Enabler`, as in milestone 1.

## Test plan

- `test/feed.test.js` (rewritten from milestone 1's): classic ES5 script, Studio-style assignments for every field of rows 0 to 2, three rows and nothing else in `devDynamicContent`, one `setDevDynamicContent` call; per-row field set, `_id`, text-field hygiene (trimmed, NFC, spacing), colours (hex, distinct, contrast), URL objects, exit URLs; market rows and order; each row's scene path and its existence; price formats; DE longest copy; HU `ő`/`ű` and no look-alikes; DE German characters, EN ASCII; exactly one badge on EN; `images/` holds exactly the three scenes; each scene passes the SVG rules; new scenes differ from Rome.
- `test/layout.test.js` (changed): "nothing the feed provides is hard-coded in the markup" now checks every row's values (and a non-empty `Badge`), plus `€`, `Ft-tól`, `barcelona`, `lisbon`, `lisszabon`. Passes today; guards features 3 and 5 from hard-coding copy.
- Unchanged and still expected to pass: `main.test.js`, `bind.test.js`, `build.test.js` (they read row 0 = EN, or their own fixtures).
- `test/offer.test.js` (corrected in review): "the EN feed row maps to the expected offer" now expects `badge: 'Last seats'`, since EN carries the badge.
- Review fix in `test/feed.test.js`: "src/shared/images holds exactly the three scenes the feed uses" copies the vm-realm array into a host array (`Array.from`) before strict `deepEqual`, which otherwise rejects it for its foreign prototype. Lesson for vm-based tests: copy arrays and objects into the host realm before `deepEqual`.
- Not testable in node: the composition of the scenes (subject band, crops) and whether they read as the city. By-eye checks below.

## Acceptance criteria

- [ ] `npm test` exits 0 (Node 20+). Before this feature: 13 failing tests, all in `test/feed.test.js`, all for missing rows or scenes.
- [ ] `test/feed.test.js` and `test/layout.test.js` are unchanged from the planner's version (apart from the review's cross-realm fix above), and `test/offer.test.js` differs from milestone 1 only by the EN badge correction.
- [ ] `git status` shows only `src/shared/feed.js`, `src/shared/images/barcelona.svg`, `src/shared/images/lisbon.svg` changed or added (plus this spec and the README status).
- [ ] `npm run build` succeeds and `dist/300x250/images/` holds all three scenes.
- [ ] By eye, `npm run dev` then open `http://localhost:8080/300x250/`: the banner is unchanged (EN, Rome scene, no badge visible).
- [ ] By eye, open `src/shared/images/barcelona.svg` and `src/shared/images/lisbon.svg` directly in a browser: each is clearly Barcelona (Sagrada Família) and Lisbon (tram / bridge), flat, in the same style as `rome.svg`.
- [ ] By eye, crop check: in the browser console on each SVG, or in a scratch HTML page, show each scene as `<img style="width:728px;height:90px;object-fit:cover">` and `<img style="width:300px;height:600px;object-fit:cover">`: the subject is still recognisable in both crops (centred, within y 200 to 420).
