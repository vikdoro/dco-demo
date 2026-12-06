# Combination check

Status: done

Milestone 2, feature 8. See [README](README.md#8-combination-check) and [plan.md](../../plan.md#2-sizes-and-markets). The milestone's closing check: a dev-only tool that looks at a rendered banner and reports text that overflows its box, elements that leave the banner, and layout items that overlap, run over every size × row.

## Goal

1. A dev-only script, `dev/overflow-check.js`, whose pure core `DevCheck.findOverflow(root, options)` walks a banner's element tree and returns a list of problems. It can be pasted into the console of any banner page served by `npm run dev`.
2. A dev-only page, `dev/check.html`, served at http://localhost:8080/dev/check.html, that loads every size × row (3 × 4 = 12) one at a time in an iframe, waits for the reveal and the end of the animation, runs the check inside the iframe, and shows a results table with the check's problems beside the banner's own `Banner.fitProblems` and `Banner.offerProblems`.
3. Neither file ever reaches `dist/` (milestone 4 weight budget, and the zips must hold banner code only).
4. The milestone's final verification: the 12 results recorded below.

## Non-goals

- No change to `src/` (no data attributes, no hooks; the check reads the DOM as it is). No fix of anything the check finds: findings go to the orchestrator.
- No change to `build/build.js` (it already reads only `src/`).
- No headless/CI runner, no npm script for the check. It is run by hand in a browser.
- No mid-animation checks: the check runs on the end frame (the scene's `scale: 1.08` intro overhangs the banner on purpose, clipped by `overflow: hidden`).
- No check of colour, contrast or pixel-level clipping inside an element (only box geometry). "Presentable" for the broken row is a by-eye check.

## Behavior

### `dev/overflow-check.js` (new)

A classic ES5 script (no `let`/`const`/arrow/class/template literals/spread/`?.`, no module syntax, no `require`), like the banner scripts. Loading it defines exactly one global, `DevCheck` (`var DevCheck = DevCheck || {};`), touches no browser global at load time, and never defines or assigns to `Banner`.

`DevCheck.DEFAULTS = { background: ['scene'], tolerance: 0.5 }`.

**`DevCheck.describe(el)`** → string naming an element in problems:
- `'.' + first class` when `el.className` is a string with a class (`'banner is-ready'` → `.banner`; surrounding spaces ignored);
- else lowercased tag plus `[data-text=<value>]` when `getAttribute('data-text')` is set (`span[data-text=originCity]`);
- else the lowercased tag (`p`).

**`DevCheck.findOverflow(root, options)`** → array of problems. Pure over an element-like interface: `children` (array-like), `className`, `tagName`, `hidden`, `offsetWidth/offsetHeight`, `clientWidth/clientHeight`, `scrollWidth/scrollHeight`, `getBoundingClientRect()` (`left/top/right/bottom/width/height`), `getAttribute`. Reads nothing else (no `window`, no `document`, no `getComputedStyle`).

- `root` must be a non-null object with a `getBoundingClientRect` function and a truthy `children`; otherwise `TypeError` whose message contains `root`.
- `options.background` (array of class names, default `['scene']`) and `options.tolerance` (px, default `0.5`), each falling back to `DEFAULTS` when `undefined`.
- **Shown**: an element is skipped, with its whole subtree, when `hidden === true` or `offsetWidth === 0 && offsetHeight === 0` (`display: none`, e.g. the `.no-image` scene, the hidden badge, the broken row's empty price).
- The root itself is never reported. Its descendants are visited depth-first in document order; for each shown element:
  1. **`text-overflow`** when it has a client box (`clientWidth > 0 || clientHeight > 0`; inline spans have none) and `scrollWidth > clientWidth || scrollHeight > clientHeight` (strict, integers, same test as `Banner.fitAll`). Detail: `{ scrollWidth, clientWidth, scrollHeight, clientHeight }`. An ellipsised badge counts (a silent clip).
  2. **`outside-banner`** when its rect, relative to the root's rect, leaves `[0, width] × [0, height]` by more than `tolerance` on any edge. Detail: `{ left, top, right, bottom }` relative to the root (unrounded). The banner's `overflow: hidden` hides this from the eye; the check doesn't.
- **`overlap`**: the *layout items* are the root's direct children that are shown and whose class list has none of `options.background`. For every pair in document order (a before b), when the rects' intersection is wider **and** taller than `tolerance`, one problem `{ element: describe(a), reason: 'overlap', detail: { with: describe(b), width, height } }` (intersection size). Touching edges are not an overlap. Nested elements are never compared with each other.
  - What this allows: the route pill, logo and badge sitting on the scene (scene is background). What it forbids: any two of route, logo, badge, headline, period, price, CTA intersecting.
- Order of the result: all walk problems (per element: `text-overflow` before `outside-banner`), then the overlaps.

Problem shape: `{ element: string, reason: 'text-overflow' | 'outside-banner' | 'overlap', detail: object }`.

**`DevCheck.checkBanner(win, options)`** → `{ ready, overflow, fitProblems, offerProblems, clean }` for a banner window (the page itself, or an iframe's `contentWindow`, same origin):
- `root = win.document.getElementById('banner')`; none → `{ ready: false, overflow: null, fitProblems: null, offerProblems: null, clean: false }`.
- `ready`: `root.classList.contains('is-ready')`.
- `overflow`: `findOverflow(root, options)`.
- `fitProblems` / `offerProblems`: `win.Banner.fitProblems` / `win.Banner.offerProblems` when they are arrays, else `null` (also when `win.Banner` is missing).
- `clean`: `ready && overflow.length === 0 && fitProblems !== null && fitProblems.length === 0`. Offer problems never make a result unclean: the broken row has five by design.

**`DevCheck.parseSizes(html)`** → the sizes linked from the dev server's `/` listing: each `href="/<digits>x<digits>/"` in order, each once. Other links (e.g. `/dev/check.html`) are ignored.
(Milestone 3 feature 1 replaced parseSizes with DevCheck.manifestSizes, reading /manifest.js, when / became the demo page.)

**`DevCheck.combinations(sizes, rows)`** → size-major list of `{ size, row, url: '/' + size + '/?row=' + encodeURIComponent(row) }`.

**`DevCheck.runAll(options)`** (browser only, not unit-tested; `options = { frame, status, table }` elements):
1. `results = []`, exposed as `window.DevCheckResults`.
2. GET `/` (XMLHttpRequest), `sizes = parseSizes(responseText)`.
   (Milestone 3 feature 1: now loads `/manifest.js` as a script and reads `DevCheck.manifestSizes(window.DemoManifest)`; `/` is the demo page.)
3. Load `/<sizes[0]>/row.js` as a `<script>` into the check page; `rows = Object.keys(Banner.ROW_KEYS)` (`en, de, hu, broken`). Nothing about sizes or rows is hard-coded.
4. For each combination in turn: set the iframe's `width`/`height` from the size name, set `frame.onload`, then `frame.src = url`. On load, poll every 100 ms until `#banner` has `is-ready` or 15 s have passed since the src was set; then wait `Banner.timelineDuration(Banner.FRAMES) * 1000 + 500` ms (8.1 s + 0.5 s today; 0 when not ready or the functions are missing), then `checkBanner(frame.contentWindow)`. Push `{ size, row, result }`, append a table row, go on.
5. Status text while running: `Checking <size> <row> (<n> of <total>)…`; at the end `Done: <total> combinations, <k> with problems.` and `data-done="true"` on `<body>`.

Table row: Size | Row | Result (`clean` / `PROBLEMS` / `NOT READY`, green/red) | Overflow | fitProblems | offerProblems (each `[]`, `n/a` for `null`, or the JSON in a `<pre>`).

One iframe, one combination at a time, in a foreground tab (a background tab freezes the animation and the run). A full run takes ~2.3 min (12 × ~11.5 s). (Clarification from the build: the executor's run took ~2.5 min at 11–12 s per combination; the review run took 2 min 16 s. On the three broken rows the browser console shows one expected 404 for `images/paris.svg`, the broken row's deliberately missing image, which is what triggers the `no-image` fallback.)

### `dev/check.html` (new)

`<!DOCTYPE html>`, `<title>Combination check</title>`, small inline `<style>`, then: `<h1>`, `<p id="status">`, `<iframe id="frame" title="banner">`, `<table id="results">` with a `<thead>` (the six columns) and an empty `<tbody>`, `<script src="overflow-check.js"></script>`, and an inline `<script>` calling `DevCheck.runAll({ frame: …, status: …, table: … })` with those three elements. No external scripts or stylesheets.

### Console use on one banner page

On any page served by `npm run dev` (e.g. http://localhost:8080/728x90/?row=de), after the animation ends (~12 s after load):

```js
var s = document.createElement('script'); s.src = '/dev/overflow-check.js'; document.head.appendChild(s);
// then, once loaded:
DevCheck.checkBanner(window)
```

### Dev server (`build/serve.js`)

- New export `resolveDevFile(root, pathname)` → absolute path of `<root>/dev/<name>` for a pathname `/dev/<name>`, else `null`. `<name>` is the percent-decoded rest (malformed encoding → `null`), must match `/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/` (flat: no `/`, `\`, `%00`, no leading dot, so no `..`, no dotfiles, no subfolders) and must be a regular file.
- In the request handler, a pathname starting with `/dev/` is resolved with `resolveDevFile` **only** (never as a size, even if `src/sizes/dev/` exists); everything else goes through `resolveFile` as today. `/dev` (no slash) is never redirected: 404. `/dev/` is 404. Same content types, `no-store`, HEAD and 405 handling as every other file; `IMAGE_DELAY_MS` is irrelevant (no images there).
- `resolveFile` is unchanged, so banner routes (`/300x250/check.html`, `/300x250/../dev/check.html`) never reach `dev/`.
- The `/` listing gains, after the `<ul>`, `<p><a href="/dev/check.html">Combination check</a> (dev only)</p>`. (Clarification: the test matches the listing's real source line in `build/serve.js`, which builds the HTML by string concatenation; the regex has to match that line verbatim, so quote the source line when changing it.)
- Export list: `{ createServer, resolveFile, resolveDevFile }`.

### Build

`build/build.js` is unchanged: it copies only `src/shared/` and `src/sizes/<size>/`, so `dev/` never reaches `dist/`. Tests pin this.

## Design

| File | Change |
|---|---|
| `dev/overflow-check.js` | new: `DevCheck` (core + `runAll`) |
| `dev/check.html` | new: the runner page |
| `build/serve.js` | `resolveDevFile`, the `/dev/` branch, no redirect for `/dev`, listing link, export |
| `test/overflow-check.test.js` | new |
| `test/serve.test.js`, `test/build.test.js`, `test/repo.test.js` | additions (below) |
| `src/`, `build/build.js` | unchanged |

Decisions:
- **Top-level `dev/` folder, served by the dev server only.** `build.js` only reads `src/`, so nothing ships; `src/` must not reference it (tested). Weight budget untouched.
- **A runner page rather than a console snippet per combination.** The README says "run by hand in the browser console"; the page is still run by hand, but repeats 12 combinations identically with the right waits. The console snippet stays documented for a single page.
- **`getBoundingClientRect`, not the `offsetLeft/Top` chain.** Absolutely positioned items in one positioned banner; rects are simple and include the (finished) transforms. Run on the end frame only, so transforms are identity.
- **Overlap = direct children only, background by class list (`['scene']`) in an option**, not hard-coded sizes or `src/` attributes. A future decorative layer is allowed by passing its class.
- **Tolerance 0.5 px for rects; strict integers for scroll vs client** (as `fitAll`), so sub-pixel layout (e.g. badge at x 258.72) doesn't false-alarm.
- **Wait from the banner's own data** (`Banner.timelineDuration(Banner.FRAMES)`), not a fixed 14 s.
- **Rows from `Banner.ROW_KEYS`, sizes from the `/` listing**: adding a size or row needs no change here.
- **`clean` ignores `offerProblems`**: the validator fixing a broken row is the expected outcome; it is shown in the table, not judged.

## Test plan

Tests written with this spec. Run against a prototype in a scratch copy: 511 of 512 pass (the one failure is the existing git-ignore test, which needs a git repo). In the repo before implementation: `npm test` → 512 tests, 471 pass, 41 fail, every failure a feature 8 test (missing `dev/` files, `resolveDevFile`, the listing link, `dev` in the layout folders).

| File | Change |
|---|---|
| `test/overflow-check.test.js` (new, 31 tests) | ES5 classic script; loads with no globals and defines only `DevCheck` (functions + `DEFAULTS`); never touches/assigns `Banner`. `describe`. `findOverflow` over fake elements shaped like the real ones (rects, rounded offset sizes, inline spans with 0×0 client/scroll, hidden/`display:none` all zeros, scroll never below client): clean 300x250 end frame (from Chrome measurements) → `[]`; banner off the viewport origin; text taller / wider than its box; inline elements never text-overflow; outside-banner detail relative to an offset banner; every edge; tolerance default and override; nested descendants named by `data-text`; hidden/`display:none` subtrees skipped; overlap with exact detail; touching / within-tolerance not an overlap; background allowlist default, `background: []`, custom class; only direct children compared; hidden items never overlap; result order; root never reported; bad roots → `TypeError`. `checkBanner`: clean; offer problems don't dirty it; overflow, fit problems, not ready, no `Banner` do; no `#banner`; options passed through. `parseSizes`, `combinations`, real sizes × `ROW_KEYS` = 12. `dev/check.html` structure. |
| `test/serve.test.js` (9 new tests, none changed) | `resolveDevFile` exported; resolves flat files; null for `/dev`, `/dev/`, nested, hidden, missing, directory, `..`, encoded `..`/`/`/`\`, `%00`, malformed `%E0%A4%A`, trailing slash, no `dev/` folder; `resolveFile` never reaches `dev/`; server serves `/dev/check.html` (also with a query) and `/dev/overflow-check.js` with the right types, `no-store`, HEAD, 405; 404 for `/dev`, `/dev/`, missing, traversal, dev files under a size; `/dev/` wins over a size folder named `dev` (and `/dev` is not redirected); `/` links to the check page. |
| `test/build.test.js` (2 new tests, none changed) | A fixture root with a `dev/` folder builds without copying it; a real build of the repo holds no file named like a `dev/` file, no `dev` folder, and no text mentioning `DevCheck`, `overflow-check` or `/dev/`. |
| `test/repo.test.js` (1 changed, 2 new) | Changed: "repo layout folders exist" also requires `dev/`. New: `dev/` holds exactly `check.html` and `overflow-check.js`; no file under `src/` mentions `DevCheck`, `overflow-check`, `check.html` or `/dev/`. |

## Results (prototype, the expected outcome)

Measured 2026-12-06 with a scratch copy holding the files above and `src/` as at `cbcb83d`: headless Chrome (new headless, real time, one tab, timers not throttled), `/dev/check.html` run to `data-done` (2 min 17 s), plus each combination loaded on its own page and screenshotted ~12.5 s after load. **Done: 12 combinations, 0 with problems.**

| Size | Row | Clean? | Overflow | fitProblems | offerProblems | Noteworthy (fitted sizes, measured boxes) |
|---|---|---|---|---|---|---|
| 300x250 | en | yes | [] | [] | [] | headline 16, price 22, period 11 px (all at max); badge x 209–290, y 114–132; route ends x 126, logo from x 244 |
| 300x250 | de | yes | [] | [] | [] | all at max; route x 10–143 (longest route vs logo at 244); CTA "Jetzt buchen" x 176–288 |
| 300x250 | hu | yes | [] | [] | [] | all at max; route x 10–166 |
| 300x250 | broken | yes | [] | [] | 5 (headline, priceText, cta, backgroundColor, exitUrl) | `no-image`, no price, "Low fares across Europe", "Book now" |
| 728x90 | en | yes | [] | [] | [] | headline 18, price 26, period 12 px; badge x 8–89, y 64–82 on the scene |
| 728x90 | de | yes | [] | [] | [] | all at max; CTA x 600–712 (price ends 584) |
| 728x90 | hu | yes | [] | [] | [] | **price shrinks 26 → 23 px** ("19 990 Ft-tól" in the 146 px column), the only fitted size below max in any combination |
| 728x90 | broken | yes | [] | [] | 5 (same) | `no-image`, no price |
| 300x600 | en | yes | [] | [] | [] | headline 28, price 40, period 14 px; badge x 197–284, y 270–290 |
| 300x600 | de | yes | [] | [] | [] | all at max (3-line headline fills its 98 px box) |
| 300x600 | hu | yes | [] | [] | [] | all at max; route x 16–181 vs logo from 231 |
| 300x600 | broken | yes | [] | [] | 5 (same) | `no-image`, no price |

Broken row, all three sizes, by screenshot: presentable. Brand-colour background, route pill "London → Paris" and logo on top, "Low fares across Europe", "Travel Feb to Apr 2027", yellow "Book now". Nothing clipped or overlapping. Bare where the scene would be (largest in 300x600: an empty 300 px top half; in 728x90 an empty 180 px left block), which is the backlog item "No-image fallback look".

Sensitivity check in Chrome (300x250 `?row=de`, after the end frame, DOM edited by hand): a 90-character headline gave `text-overflow` (`scrollHeight 55 > clientHeight 37`); the badge shown at `right: -40px` gave `outside-banner` (`right 340`); the logo moved to `left: 20px` gave `overlap` `.route` with `.logo` (46 × 14). So the clean results are real, not a check that can't fire.

## Review (2026-12-06)

Re-run by the reviewer, independently of the executor: headless Chrome (new headless, real time, one tab, 2x scale), each of the 12 combinations loaded alone and screenshotted ~13 s after load, with `DevCheck.checkBanner(window)` run on the same page; then `/dev/check.html` run to `data-done` (2 min 16 s).

- Check page: `Done: 12 combinations, 0 with problems.`, `DevCheckResults.length` 12, rows in 300x250, 300x600, 728x90 order (the listing's order; the Results table above is grouped differently), all `clean`, Overflow `[]` and fitProblems `[]` everywhere, offerProblems `[]` except the three broken rows (headline, priceText, cta, backgroundColor, exitUrl). Matches the Results.
- Per page: all 12 clean; price font size 22 (300x250), 26 (728x90) except **23 px in 728x90 HU**, 40 (300x600). Matches.
- By eye, all 12: nothing clipped, overlapping or unreadable. The broken row is presentable in all three sizes (dark background, "London → Paris" pill, logo, "Low fares across Europe", "Travel Feb to Apr 2027", yellow "Book now", no price, no badge). Cosmetic only, outside this check's scope (colour/contrast are non-goals): in 300x600 DE the "Vela Air" logo's lower half sits on a white cloud of the Barcelona scene (lower contrast, still readable); in 300x600 EN a scene star shows through the translucent route pill between "o" and "m" of "Rome" and one touches the logo's "V"; the large empty scene area on the broken row (backlog "No-image fallback look").
- The check fires (300x250 DE, DOM edited by hand at the end frame): a 90-character headline gave `text-overflow` (`scrollHeight 55 > clientHeight 37`); the badge shown and moved past the right edge gave `outside-banner`; the CTA moved onto the price gave `overlap` `.price` with `.cta`. With `background: []` the same clean page reports `.scene` with `.route` and `.scene` with `.logo`, so the scene allowlist is what keeps the legitimate overlaps quiet (badge, route and logo on the scene), not a check that can't fire.

## Findings

None that need a fix. All twelve combinations are clean; nothing in `src/` was changed. Notes for the orchestrator:
- 728x90 HU is the one combination where text fitting is active (price at 23 of 26 px). Expected, and it fits.
- The broken row in 300x600 and 728x90 has a large empty scene area (backlog "No-image fallback look"); presentable, not broken.

## Acceptance criteria

- [ ] `npm test` passes (512 tests), with no change to the test files.
- [ ] `git status --short` shows only `dev/check.html`, `dev/overflow-check.js`, `build/serve.js` (plus this feature's docs and tests); `git diff --stat HEAD -- src build/build.js` is empty.
- [ ] `npm run build` exits 0, prints the same three lines as before (`dist/300x250: 17 files`, `dist/300x600: 17 files`, `dist/728x90: 17 files`), and `grep -rl "DevCheck\|overflow-check" dist` prints nothing.
- [ ] By eye: `npm run dev`, Chrome, open http://localhost:8080/ and click "Combination check" (http://localhost:8080/dev/check.html). Keep the tab in front for ~2.5 min. The iframe shows each combination in its own size in turn; the status ends `Done: 12 combinations, 0 with problems.`; the table has 12 rows (300x250, 300x600, 728x90 × en, de, hu, broken), all `clean`, Overflow `[]` and fitProblems `[]` everywhere, offerProblems `[]` except the three broken rows, which list five problems each (headline, priceText, cta, backgroundColor, exitUrl). `window.DevCheckResults.length` is 12 in the console.
- [ ] By eye, console use: http://localhost:8080/728x90/?row=hu, wait ~12 s, paste the snippet from "Console use", then `DevCheck.checkBanner(window)` → `clean: true`, `overflow: []`; `document.querySelector('.price').style.fontSize` is `"23px"`.
- [ ] By eye, the check fires: on the same page run `document.querySelector('.logo').style.left = '20px'; document.querySelector('.logo').style.right = 'auto'; DevCheck.checkBanner(window).overflow` → one `overlap` problem, `.route` with `.logo`.
- [ ] By eye, the broken row is presentable in each size: http://localhost:8080/300x250/?row=broken, `/728x90/?row=broken`, `/300x600/?row=broken`, one tab at a time, ~12 s: dark background, route pill and logo, "Low fares across Europe", travel period, yellow "Book now", no price, no badge, nothing clipped.
- [ ] `curl -s -o /dev/null -w "%{http_code}" --path-as-is http://localhost:8080/dev/../package.json` prints `404`.

## Open questions

- The README's "Done when" says the check is "run by hand in the browser console"; this spec adds a runner page (still by hand) and keeps the console snippet for one page. If the console-only reading is meant strictly, `dev/check.html` and `runAll` can be dropped without touching the core.
- The badge's CSS ellipsis would be reported as `text-overflow`. Today "Last seats" fits everywhere; a longer badge text would turn a run red even though the ellipsis is designed. Kept strict (a clip is a clip); say if it should be exempt.
