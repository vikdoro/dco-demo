# 10. Reachability check

Status: done

## Goal

Confirm, with a test and with a short by-hand run, that the milestone's promise holds: every combination is reachable from the landing page in at most two clicks, and every state the page can produce loads a real banner, on desktop and on a phone. This feature adds no page code. It adds a characterisation test, and its by-hand results are written into this spec.

## Non-goals

- Any change to `demo/`, `src/`, `build/` or `dev/`. If the walk finds a defect, report it (see "If something fails"); don't fix it here.
- A committed browser driver. The backlog's "Demo page automation" stays parked: a Chrome script would add a dependency and minutes to every run, and `npm test` stays Chrome-free.
- Fixing the known non-blocking items listed under "Known items to look at again". They are recorded, not fixed.

## Interpretation: what "two clicks" means

The milestone says "every combination is reachable in two clicks". A **combination** is a viewer location × a size (3 × 3 = 9), the same meaning as feature 3's done-when. The broken row and the failing image are extra options on top. With independent switches, each click changes one field: a city click sets the location and clears `broken`, the toggle flips `broken`, an image button sets `image`, a size button sets `size`. So the shortest path to a state is one click per field that differs from the landing state, and the full state space can't all be within two clicks:

| Clicks from landing | States | Which |
|---|---|---|
| 0 | 1 | London, 300x250 (landing) |
| 1 | 6 | Berlin; Budapest; 300x600; 728x90; Broken row; Failing image |
| 2 | 13 | every location × size not above (4); broken × a non-default size (2); failing image × a non-default size (2); broken + failing image (1); Berlin or Budapest + broken (2); Berlin or Budapest + failing image (2) |
| 3 | 12 | three non-default fields, e.g. Broken + Failing image + 728x90 |
| 4 | 4 | Berlin or Budapest, then Broken row, Failing image, 300x600 or 728x90 |

(The distribution is (1+2x)²(1+x)² = 1 + 6x + 13x² + 12x³ + 4x⁴.) Note that `location` is still part of the state while broken is on: `?loc=berlin&broken=1` and `?broken=1` show the same banner but are different page addresses, so they count as two states. That gives 3 × 2 × 2 × 3 = 36.

What is asserted at "at most two clicks":
- all 9 location × size combinations (normal row, normal image);
- the broken row in every size, and the failing image in every size (London), each option on its own.

The rest are pinned exactly by the distribution above. The feature's done-when says "counts at most two clicks"; this spec reads that as the milestone's combinations, and reports the exact counts for the rest. See open question 1.

## Behavior

The test (already written, in `test/demo.test.js`, section "reachability (milestone 3, feature 10)"):

1. **Click oracle from the real controller.** It builds the real repo into a temp folder with `build()` and takes the sizes from that build's `manifest.js` (`Demo.sizeNames`). It then starts a real `Demo.createController` on the fake page parsed from the real `demo/index.html` (the existing `start()`/`fakePage()` helpers) at the landing address `/`. A breadth-first search clicks every rendered button: every button in `#location-switch`, `#row-switch`, `#image-switch` and `#size-switch`, plus `#replay-button`. Each node is reached by replaying its click path on a fresh page, and `controller.getState()` is the node. Asserted:
   - exactly the 36 states of `allStates(Demo, sizes)` are reached: none missing, none extra;
   - the built sizes are `300x250`, `300x600`, `728x90`;
   - each state's shortest click count equals its number of non-default fields;
   - the histogram is `{ 0: 1, 1: 6, 2: 13, 3: 12, 4: 4 }`;
   - the 9 location × size states are at ≤ 2 clicks, and so is each of the 6 "one extra option × size" states.
2. **Each reached state is the real page state.** After its shortest clicks: one iframe, `src` = `Demo.bannerUrl(state)`, width/height of the size, still inside `#banner-fit` in `.stage`, no session-history entry; one banner load per click; `location.search` = `Demo.stateToSearch(state)`, it parses back to the same state, and a new page opened at that address starts in the same state with the same iframe `src`; exactly the right buttons are `aria-pressed="true"` (no city while broken); the status reads `Showing <describeState>`.
3. **Each state's banner URL resolves to something real.** For all 36: well-formed percent-encoding (the URL and the page address), relative (no scheme, no leading `/` or `.`, no `#`), stays under any base path, its folder is `<size>/`, `<outDir>/<size>/index.html` exists in the temp build and `src/sizes/<size>/` exists; the query is exactly `row` (+ `image` when not the default); `row` is an own key of `Banner.ROW_KEYS` (from `src/shared/row.js`, loaded in vm: only the test knows `Banner`), and it's the city's row or `broken`; `Banner.selectRow` picks that row itself, not its fallback; `image` is absent for `none`, else an own key of `Banner.SIMULATED_IMAGES`, and `Banner.withSimulatedImage` swaps in that URL.
4. **Each state loads over HTTP.** Two hosts, both on port 0 on 127.0.0.1: the real dev server (`createServer({ root: ROOT })`), and a small static host in the test serving the temp build under `/site/` (folder URL → `index.html`, missing file → 404, like Cloudflare's static assets). For all 36 states on both hosts: the page address (`<base>` + `stateToSearch`) returns 200 and is the demo page; the banner URL, resolved against the page address, returns 200 `text/html` with `<title>Vela Air <size></title>`. Once per size: every relative `src`/`href` in that HTML returns 200, and every `Banner.SIMULATED_IMAGES` path returns 404 (the failing image depends on that).

All four tests **pass on the current code**: this is a characterisation test of features 3–9. With a mutation (a city click also resetting the image to `none`) two of them fail, so the oracle is not vacuous.

Correction (2026-12-07, milestone 4 feature 2): that mutation fails two *other* tests in `test/demo.test.js` (the controller tests on the image option); all four reachability tests pass on it.

## Design

- **Where:** appended to `test/demo.test.js`, not a new file, because it reuses that file's fake page (`fakePage`, `start`, `buttons`, `button`, `pressedMap`, `status`, `assertFrame`, `allStates`, `wellEncoded`, `plain`). Pulling those into a shared module would mean editing the existing tests for no gain. New helpers: `withRealBuild`, `clickTargets`, `clickTarget`, `pageAfter`, `stateKey`, `reachableStates`, `nonDefaults`, `httpGet`, `listening`, `staticDistServer`, `relativeAssets`.
- **Plain CommonJS `node:test`**, no dependencies, scripts loaded via `vm`. Arrays coming out of a vm context are compared through `plain()` (cross-realm prototypes).
- **The temp build, not `dist/`:** `dist/` isn't committed and can be stale, so the test builds the current source into `os.tmpdir()` and removes it.
- **No hand-written click model:** the only hand-written expectation is the histogram and the per-state count formula, and both are checked against what the real buttons do.

Existing tests changed: **none**. Tests added: 4 (192 in `test/demo.test.js`, 792 in the suite, all passing on 2026-12-07).

## By-hand walk

Ad hoc, not committed. Use headless (or normal) Chrome with one tab, driven over CDP from a scratch script (Node's global `WebSocket` is enough). Don't add the script to the repo.

Setup:
- `PORT=<free port> node build/serve.js` (leave 8000, 8080 and 8081 alone). The dev server serves the same page and banners as `dist/`; feature 8 already checked the built site at a sub-path. Its manifest has no weights, though, so on the dev server the weights, the download links and the size note stay hidden. For the known items that depend on them (the banner's position on a phone, the download links' height), measure a built site instead: `npm run build` (or `node build/build.js <scratch dir>`) served by a static server such as `python3 -m http.server <free port>`. (Clarified by the check, 2026-12-07.)
- Two widths: **1280 × 800** desktop, and **375 × 800** phone (`Emulation.setDeviceMetricsOverride` with `mobile: true`, deviceScaleFactor 2, plus `Emulation.setTouchEmulationEnabled`).

For each row of the tables below, at each width:
1. Open the landing page `/` fresh (`Page.navigate` to `about:blank` first, then to `/`: a second navigate to the same URL can return before the old page is gone), and wait for `#demo-controls` to be shown.
2. Do the listed clicks as real input. (Positions in the document, such as the banner's top, are `getBoundingClientRect().top + scrollY`; after a `scrollIntoView` the bare rect is viewport-relative.) For each button: `scrollIntoView({ block: 'center' })`, read its `getBoundingClientRect()`, check `document.elementFromPoint(centre)` is that button, then `Input.dispatchMouseEvent` (pressed + released) at its centre. At 375, a tap (`Input.dispatchTouchEvent`) is fine too. If a button is not hit-testable, that's a finding.
3. Wait until the problem list leaves its waiting line, or 15 s at most. Banners normally take about 2.5 s; allow about 4 s per banner.
4. Record:
   - the address (`location.search`); it should equal the "Address" column;
   - the iframe's `#banner` class (expected: `banner is-ready`, or `banner no-image is-ready` for the broken row and the failing image);
   - the problem list: the number of lines and the first words of each;
   - whether the feed table matches the banner: the `Origin_City` and `Headline` cells against the banner's `.route` and `.headline` text (for the broken row, the headline cell is `(empty)` and the banner shows the fallback);
   - `document.documentElement.scrollWidth` (expected 1280 or 375: nothing scrolls sideways);
   - whether the banner loaded (ready within 15 s, and the scene is visible unless no-image is expected);
   - any problem found.

Expected problem lists (from features 5 and 6):
- a normal row: one line, `No problems: the row is complete, the image loaded and every text fits.`
- the broken row: six lines, for the headline, price, button text, background colour and click-through URL, plus `The image did not load, so the banner is shown without it.`
- the failing image on a normal row: one line, the simulated line (`The image did not load because the demo made it fail on purpose (simulated), …`)
- broken + failing image: the five broken lines plus the simulated line.

Then, separately, keeping it the only tab: `/dev/check.html` must end with "Done: 12 combinations, 0 with problems." (about 2.5 minutes).

### Results at 1280 px (desktop)

Walked on 2026-12-07 in headless Chrome 158.0.8127.108 (`--headless=new`, one tab, fresh profile), driven over CDP by a scratch script (Node 26.14, global `WebSocket`; not in the repo). Dev server on port 8911 (`PORT=8911 node build/serve.js`). Viewport 1280 × 800, no emulation. Every state started from a fresh `/` (via `about:blank`), and every click was real mouse input (moved, pressed, released) at the button's centre after `scrollIntoView({ block: 'center' })`; in all 16 rows `document.elementFromPoint` at that point returned the button (36 px tall). In every row the problem list had left its waiting line and the banner had its final class within about 3 s of the last click; the status line read `Showing <state>` each time. Addresses matched the "Address" column exactly. Note: the dev server's manifest carries no weights, so the weights, the download links and the size note stay hidden here (see the known items below).

| # | State | Clicks from `/` | Address | Banner loaded / `#banner` class | Problem list | Table matches | `scrollWidth` | Problem found |
|---|---|---|---|---|---|---|---|---|
| 1 | London, 300x250 | none (landing) | (empty) | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 2 | London, 300x600 | 300x600 | `?size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 3 | London, 728x90 | 728x90 | `?size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 4 | Berlin, 300x250 | Berlin | `?loc=berlin` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 1280 | none |
| 5 | Berlin, 300x600 | Berlin, 300x600 | `?loc=berlin&size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 1280 | none |
| 6 | Berlin, 728x90 | Berlin, 728x90 | `?loc=berlin&size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 1280 | none |
| 7 | Budapest, 300x250 | Budapest | `?loc=budapest` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 1280 | none |
| 8 | Budapest, 300x600 | Budapest, 300x600 | `?loc=budapest&size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 1280 | none |
| 9 | Budapest, 728x90 | Budapest, 728x90 | `?loc=budapest&size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 1280 | none |
| 10 | broken row, 300x250 | Broken row | `?broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 1280 | none |
| 11 | broken row, 300x600 | Broken row, 300x600 | `?size=300x600&broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 1280 | none |
| 12 | broken row, 728x90 | Broken row, 728x90 | `?size=728x90&broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 1280 | none |
| 13 | London, 300x250, failing image | Failing image (simulated) | `?image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 14 | London, 300x600, failing image | Failing image (simulated), 300x600 | `?size=300x600&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 15 | London, 728x90, failing image | Failing image (simulated), 728x90 | `?size=728x90&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 1280 | none |
| 16 | broken row, 728x90, failing image (3 clicks) | Broken row, Failing image (simulated), 728x90 | `?size=728x90&broken=1&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load because the demo made it fail on purpose (simulated), …" | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 1280 | none |

### Results at 375 px (phone emulation)

Walked on 2026-12-07 in the same Chrome (158.0.8127.108, headless, one tab) with `Emulation.setDeviceMetricsOverride` 375 × 800 (`mobile: true`, deviceScaleFactor 2) and `Emulation.setTouchEmulationEnabled`. Same dev server (port 8911), same procedure, but each click was a touch tap (`Input.dispatchTouchEvent` start + end) at the button's centre after the `elementFromPoint` check. In all 16 rows the check hit the button, and every button was 44 px tall. Addresses matched the "Address" column exactly. The 728x90 box was 324.7 × 40.1 px (scale 0.446) in rows 3, 6, 9, 12, 15 and 16.

| # | State | Clicks from `/` | Address | Banner loaded / `#banner` class | Problem list | Table matches | `scrollWidth` | Problem found |
|---|---|---|---|---|---|---|---|---|
| 1 | London, 300x250 | none (landing) | (empty) | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 375 | none |
| 2 | London, 300x600 | 300x600 | `?size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 375 | none |
| 3 | London, 728x90 | 728x90 | `?size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`London`, "Rome is closer than you think") | 375 | none |
| 4 | Berlin, 300x250 | Berlin | `?loc=berlin` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 375 | none |
| 5 | Berlin, 300x600 | Berlin, 300x600 | `?loc=berlin&size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 375 | none |
| 6 | Berlin, 728x90 | Berlin, 728x90 | `?loc=berlin&size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Berlin`, "Barcelona: Sonne, Strand und Tapas warten auf Sie") | 375 | none |
| 7 | Budapest, 300x250 | Budapest | `?loc=budapest` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 375 | none |
| 8 | Budapest, 300x600 | Budapest, 300x600 | `?loc=budapest&size=300x600` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 375 | none |
| 9 | Budapest, 728x90 | Budapest, 728x90 | `?loc=budapest&size=728x90` | yes, `banner is-ready` (scene shown) | 1 line: "No problems: the row is complete, the image loaded and every text fits." | yes (`Budapest`, "Gyönyörű Lisszabon egy rövid repülőútra") | 375 | none |
| 10 | broken row, 300x250 | Broken row | `?broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 375 | none |
| 11 | broken row, 300x600 | Broken row, 300x600 | `?size=300x600&broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 375 | none |
| 12 | broken row, 728x90 | Broken row, 728x90 | `?size=728x90&broken=1` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load, so the banner is shown without it." | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 375 | none |
| 13 | London, 300x250, failing image | Failing image (simulated) | `?image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 375 | none |
| 14 | London, 300x600, failing image | Failing image (simulated), 300x600 | `?size=300x600&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 375 | none |
| 15 | London, 728x90, failing image | Failing image (simulated), 728x90 | `?size=728x90&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 1 line: "The image did not load because the demo made it fail on purpose (simulated), …" | yes (`London`, "Rome is closer than you think") | 375 | none |
| 16 | broken row, 728x90, failing image (3 clicks) | Broken row, Failing image (simulated), 728x90 | `?size=728x90&broken=1&image=fail` | yes, `banner no-image is-ready` (scene hidden) | 6 lines: headline, price, button text, background colour, click-through URL, then "The image did not load because the demo made it fail on purpose (simulated), …" | yes (headline cell `(empty)`, banner shows the fallback "Low fares across Europe"; Origin_City `London`, route `London → Paris`) | 375 | none |

The other 20 states (Berlin or Budapest with an extra option, and three or four non-default fields) are covered by the node tests (URL, HTTP 200, address round-trip) but not loaded by hand.

### Combination check

2026-12-07, headless Chrome 158.0.8127.108, `/dev/check.html` on the dev server (port 8911) alone in its only tab, run until `data-done` (150 s):

`Done: 12 combinations, 0 with problems.`

All 12 rows read `clean`; the four `broken` rows list the five expected `offerProblems` (headline, priceText, cta, backgroundColor, exitUrl) and empty `fitProblems`.

### Known items to look at again

Record what you see for each at the widths above. Don't fix them. (Observed 2026-12-07, headless Chrome 158.0.8127.108.)

| Item | Where seen before | Observed now |
|---|---|---|
| On a 375 px phone the banner starts about 884 px down: the controls come first | feature 9, open question 1 | Still so on the built site (`node build/build.js <scratch>/site/base`, served by `python3 -m http.server`): `#banner-fit` top at 884 px in the document at 375 × 800, i.e. below the 800 px first screen, one scroll to reach it. On the dev server it is 704 px, because the weights, download links and size note are hidden there (no weights in the dev manifest). At 1280 it is at 342 px (dev) / 373 px (built; corrected by the check, 2026-12-07); at 800 px wide, 366 px (dev) / 540 px (built). |
| Buttons are 36 px tall between 600 and 900 px (the 44 px rule is only below 600 px) | feature 9, open question 2 | Still so. At 800 × 800 all 10 switch and replay buttons are 36 px tall, and so are the 3 download links on the built site; at 1280 also 36 px; at 375 all are 44 px (the 16 phone rows each hit their button by touch). |
| 728x90 text is tiny at scale 0.446 on a 375 px phone | feature 9 measurements | Still so: box 324.7 × 40.1 px at scale 0.446, the 18 px headline renders at about 8 px (16 px at 1280, scale 1). It loads and reads as a banner but is not legible without zooming; 6 phone rows (3, 6, 9, 12, 15, 16) show it. |
| The feed note repeats the header's sentence about the ad server picking the row | feature 9 copy | Still so, at every width. Header: "…which the ad server picks for each viewer; here the viewer-location switch does that." Feed note: "In Studio the ad server picks this feed row for each viewer; here the viewer-location switch stands in for it." |

### Defects found

None. All 32 rows (16 states × 2 widths) loaded a real banner with the expected address, problem list, matching feed table and no sideways scroll, every click hit its button, and `/dev/check.html` ended at 12 combinations, 0 with problems. Observation, not a defect: on the dev server the weights, download links and size note are hidden (its manifest has no weights), so the download links were not exercised in this walk; feature 8's tests and the built-site measurement above cover them.

### If something fails

The new tests are expected to pass on the current code. If a test fails, or a by-hand row shows a banner that doesn't load, a wrong address, a wrong problem list, a sideways scroll, a button that can't be clicked, or `/dev/check.html` reports anything other than 12 combinations with 0 problems: **don't fix it here**. Write it in the "Problem found" cell and under a new "Defects found" heading below, with the exact state, width and what you saw, and report it. Only a typo in this spec's expected values may be corrected in place, with a note.

## Test plan

| Behavior | Test (in `test/demo.test.js`) |
|---|---|
| 36 states reachable, exact click counts, ≤ 2 for the combinations | `reachability: real clicks from the landing page reach all 36 states, counted by the real controller` |
| Iframe, address, round-trip, shared link, pressed buttons, status after the shortest clicks | `reachability: after the shortest clicks to each state, the iframe, address and buttons all match it` |
| URL → built size folder, known row, known image mode, well-encoded, relative | `reachability: every state's banner URL is a built size folder, a row the banner knows and a known image mode` |
| Page address and banner (+ its files) answer 200 on the dev server and on the built site at a sub-path; the simulated image is 404 | `reachability: every state's page address and banner, with its files, load over HTTP from the dev server and the built site` |

## Acceptance criteria

- [ ] `npm test` passes (792 tests on 2026-12-07; the 4 reachability tests are among them), with no test edited.
- [ ] `git diff --stat` shows changes only in `test/demo.test.js` (from the spec step), this spec, and the milestone README's status line. No change to `demo/`, `src/`, `build/`, `dev/`.
- [ ] Both results tables above are filled in: 16 rows × 2 widths, each with "banner loaded" yes/no and any problem found, plus the date and Chrome version.
- [ ] Every row's `scrollWidth` equals the viewport width, and every click in the "Clicks" column hit its button (`elementFromPoint`).
- [ ] The combination check line reads "Done: 12 combinations, 0 with problems."
- [ ] The "Known items" table is filled in.
- [ ] Any failure is written under "Defects found" and reported, not fixed.

## Open questions

1. **"At most two clicks" for every state.** With four independent switches, 16 of the 36 states need 3 or 4 clicks (e.g. Berlin + Broken + Failing image + 728x90). The spec reads the milestone as the 9 location × size combinations (plus each extra option on its own per size), which all take ≤ 2. If every state must be within two clicks, the UI would need to change (for example, keeping a city click from clearing broken would not help; only combined presets or deep links would). Recommend: accept this reading.
2. **Whether to keep the walk script.** This spec keeps it out of the repo (no Chrome dependency, see the backlog's "Demo page automation"). If milestone 4 wants a repeatable smoke check before publishing, that's where to add it.
