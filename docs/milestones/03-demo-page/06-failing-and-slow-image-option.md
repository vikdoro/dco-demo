# Failing image option

Status: done

Milestone 3, feature 6. See [README](README.md#6-failing-and-slow-image-option) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 2](02-demo-state.md) (`Demo.IMAGE_MODES`, `&image=<mode>` in `Demo.bannerUrl`), [feature 3](03-switches-and-replay.md) (`createController`, `setState`), [feature 5](05-broken-row-and-problems.md) (the problem list, `describeProblems`) and milestone 2 [feature 2](../02-sizes-and-markets/02-row-selection.md) (the demo-only `?row=` glue).

## Goal

The scenes are small local SVGs, so the banner's image preload never fails and never times out in the demo. An "Image" group on the page with **Normal image** and **Failing image (simulated)** lets a reviewer see the no-image fallback on any row and size. The banner half is a second demo-only glue step next to `?row=`: `?image=fail` points the shown row's image at a file that never exists. The page labels the option as a simulation in the button, the status line and the problem list.

## Non-goals

- **No "slow" mode.** It was measured and dropped (see "Slow: measured and dropped"). Locally, `IMAGE_DELAY_MS=5000 npm run dev` still shows the 3 s timeout. The README feature text is updated to match.
- No change to `preload.js`, `main.js`, `validate.js`, `build/` or `dev/`. No new banner global apart from the two in `row.js`.
- No service worker, no Worker script, no Wrangler config. That's milestone 4; see the assumption below.
- No change to feature 5's lines for real failures, and no marking of feed-table cells.

## Measured in a real browser (headless Chrome, one tab, 2026-12-06)

These were run on a prototype in a scratch copy of the repo. The repo itself is unchanged apart from the tests.

| Case | Server | `#banner` class over time | Problem list |
|---|---|---|---|
| `/?loc=berlin&image=fail` | dev | `banner` → 2469 ms `banner no-image is-ready` (offerProblems and reveal in the same poll) | the simulated line only |
| `/?loc=berlin` | dev, `IMAGE_DELAY_MS=5000` | 2256 ms offerProblems set, 5273 ms `no-image is-ready` (**the 3 s timeout**) | feature 5's image line |
| `/?loc=berlin&image=fail&broken=1` | dev, `IMAGE_DELAY_MS=5000` | 2250 ms `no-image is-ready` (the dev server delays only **successful** image responses, so a 404 is still immediate) | 5 broken lines + simulated line |
| `/?size=728x90&image=fail` | `python3 -m http.server -d dist` | 2255 ms `no-image is-ready` | simulated line |

- `curl` on `/300x250/images/simulated-failure.svg` returns `404 text/html` on both servers. That HTML 404 body fires `onerror` on the `<img>` straight away.
- The feed table's `Destination_Image` cell shows `images/simulated-failure.svg`, which is the raw row the banner was given. That's acceptable and honest, so no change is needed.
- Click flow: landing → **Failing image (simulated)** gives `/?image=fail` and the status "Showing London, 300x250, Failing image (simulated)". **Budapest** gives `/?loc=budapest&image=fail`. **Normal image** gives `/?loc=budapest` and iframe `300x250/?row=hu`.
- Layout at 1100 px: four groups (Viewer location, Feed, Image, Size). Size wraps to a second line next to Replay, which is fine. Feature 9 handles narrow screens.

### Slow: measured and dropped

The only static candidate without a service worker is an unroutable address (TEST-NET-1, `192.0.2.0/24`). In headless Chrome on this machine, `new Image()` for `http://192.0.2.1/x.svg`, `https://192.0.2.1/x.svg` and `http://10.255.255.1/x.svg` was still pending after 14 s, so the banner's 3 s timeout would fire first. **Dropped anyway:**

1. **It isn't reliable.** It depends on the viewer's network, not on our site. A network, VPN or proxy that rejects the connection (ICMP unreachable, RST, a blocking proxy) fails at once. Chrome's Local Network Access checks and mixed-content handling can also block it at once. Either way the "slow" button would show the instant failure, which mislabels what the viewer sees.
2. **It looks wrong in a portfolio.** A reviewer's devtools, or a corporate security tool, would see the page hold a connection open to a strange IP address for a minute or more.
3. **The visible result adds little.** It's the same no-image banner, about 3 s later. The timeout itself is pinned by `test/preload.test.js` and can be shown locally with `IMAGE_DELAY_MS`.
4. **A service worker that delays one URL** would be reliable on HTTPS or localhost. But it adds a demo-only file to `dist/`, scope and iframe-control edge cases, and a first-load race (the iframe can load before the worker controls it). That's not worth it for a 3 s delay before the deadline. It's parked in the backlog.

Adding slow later is still a one-line change on each side: an entry in `Banner.SIMULATED_IMAGES` and one in `Demo.IMAGE_MODES` (both tested as one-line table changes).

### Hosting assumption (fail mode on Cloudflare)

The failing URL is a relative path that 404s on any static host. Cloudflare's static assets (Workers) answer a missing asset with **404** by default (`not_found_handling` is `none`). **Milestone 4's Wrangler config must not set `not_found_handling = "single-page-application"`.** Even if it did, the result would still be a failure, because the `<img>` would get `index.html` with status 200 and HTML isn't an image, so `onerror` fires. Only the 404 status would be lost. This is noted in `docs/backlog.md` for milestone 4.

## Key decisions

1. **The banner glue is a pure function in `row.js` next to `selectedRowFirst`.** `Banner.withSimulatedImage(search, rows)` reads the query with the same private reader as `?row=`. To do that, `rowValue(search)` is generalised to `paramValue(search, name)`, which keeps the same rules for `row`. The function returns a new array and never changes `rows` or any row object. Putting it in `row.js` means no new script tag in any size's `index.html`.
2. **It runs as a second statement right after the `?row=` statement in `feed.js`, so it rewrites index 0.** Index 0 is the row the banner reads, whichever row `?row=` put there, including when `?row=` falls back. Studio's `Enabler.setDevDynamicContent(devDynamicContent);` stays the last line. The existing `selectedRowFirst` statement is unchanged, so **no existing feed test changes**.
3. **Row 0 becomes a shallow copy with a new `Destination_Image` object** (other own keys of the old image object are kept, and `Url` is replaced). Every other field keeps the same value or object, other rows are the same objects, and key order is kept. A copy rather than a mutation keeps the function pure like its neighbour.
4. **Failing URL: `images/simulated-failure.svg`**, relative to the banner folder, in `Banner.SIMULATED_IMAGES = { fail: … }`. It's same-origin, works under any base path and 404s on the dev server, on `python3 -m http.server` and on Cloudflare. It passes `validateOffer` (a plain relative path), so the **preload** handles the failure, which is the point. An unroutable absolute host was rejected because its timing depends on the network (see above). Tests pin that no file with that name ever exists in `src/`.
5. **Broken row plus failing image:** the image is rewritten whatever the row, with no special case. The broken row's `images/paris.svg` becomes the simulated URL, and the list shows the five feed lines plus the simulated image line.
6. **The page control is one switch button per `Demo.IMAGE_MODES` entry** in a new `#image-switch` group with the legend "Image", between Feed and Size. It matches the size switch, scales with the table, and makes the default visible as pressed. The labels stay as feature 2 wrote them (`Normal image`, `Failing image (simulated)`), so the button and the status line (via `describeState`) both say "simulated".
7. **The problem list learns about the simulation from the state, not from the banner.** The controller now calls `onFrame(frame, state)` with a copy of the state that iframe was loaded for. `Demo.start` passes it to `problems.watch(frame, state)`, which keeps `simulated = (state.image is a non-default IMAGE_MODES key, by ===)` for that watch. `describeProblems` gains a 4th argument, `imageSimulated`. Only `=== true` counts, and only together with `imageFailed === true`, so it never adds a line by itself. Reading it from the banner window (its `location.search`) was rejected: it would duplicate the banner's parsing on the page.

## Behavior

### `src/shared/row.js`

- Header comment: add that `?image=fail` is also demo only. It points the shown row's image at a file that doesn't exist so the demo page can show the no-image fallback, and it's simulated: a real feed never does this. The file must still not name `window`, `location`, `document`, `Enabler`, `URLSearchParams`, `devDynamicContent` or `dynamicContent` in code (existing test).
- `Banner.SIMULATED_IMAGES = { fail: 'images/simulated-failure.svg' }; // ?image= value -> image URL; the file never exists`. It has no `none` entry: the page's default changes nothing.
- `rowValue(search)` → `paramValue(search, name)`. The rules are unchanged: first parameter with that exact (decoded, case-sensitive) name wins, `+` is a space, then `%XX` is decoded, a malformed value gives `null` and never throws, the value is lowercased and not trimmed, and a piece whose name fails to decode is skipped.
- `Banner.withSimulatedImage(search, rows)`:
  - `rows` not an array (`Array.isArray`, so another realm counts) → `TypeError`.
  - Result: a new array holding `rows[0..n-1]` (a hole reads as `undefined`).
  - `mode = paramValue(search, 'image')`. No change unless `Banner.SIMULATED_IMAGES` (read at call time) is a non-null object with `mode` as an **own** key whose value is a non-empty string. This covers non-string `search`, missing, blank, malformed, unknown, `none`, `constructor`, `__proto__` and inherited keys.
  - No change if `result[0]` is not a plain object (null, undefined, string, number, array).
  - Otherwise `result[0]` = a new object with every own key of row 0 (in order), whose `Destination_Image` is a new object holding the old image's own keys (if it was a non-array object) and `Url = url`. A missing or non-object `Destination_Image` becomes `{ Url: url }`.

### `src/shared/feed.js`

Directly after the `selectedRowFirst` statement:

```js
devDynamicContent.Vela_Air_Offers = Banner.selectedRowFirst(window.location.search, devDynamicContent.Vela_Air_Offers);
// Also demo only, with the ?row= step: ?image=fail swaps the shown row's image URL for one
// that does not exist, so the demo page can show the no-image fallback. Simulated, never a real feed.
devDynamicContent.Vela_Air_Offers = Banner.withSimulatedImage(window.location.search, devDynamicContent.Vela_Air_Offers);

Enabler.setDevDynamicContent(devDynamicContent);
```

Pinned: the statement exactly, only comment lines between the two glue statements, only blank lines after it before Studio's last line, `withSimulatedImage` named once in `feed.js`. The comment must match `/demo[- ]only/i`, `?image=fail`, `?row=` and `/simulat/i`.

### `demo/index.html`

Insert this between the Feed fieldset and the Size fieldset. Every other line stays byte-identical:

```html
      <fieldset class="switch">
        <legend>Image</legend>
        <div id="image-switch" class="switch-buttons"></div>
      </fieldset>
```

Exactly four fieldsets in `#demo-controls`. The words "Normal image", "Failing image" and "simulated" do not appear in the HTML (labels come from the script), and there is still a single `<button` (Replay).

### `demo/demo.js`

- `Demo.IMAGE_MODES` stays exactly `[{ key: 'none', label: 'Normal image' }, { key: 'fail', label: 'Failing image (simulated)' }]`. Every non-default label ends in `(simulated)`, and every non-default key is an own key of `Banner.SIMULATED_IMAGES` (cross-file test).
- New `Demo.SIMULATED_IMAGE_TEXT = 'The image did not load because the demo made it fail on purpose (simulated), so the banner is shown without it.'`
- `ELEMENT_IDS` gains `'image-switch'` between `'row-switch'` and `'size-switch'`. If it's missing, throw a `TypeError` naming it.
- After the Broken row toggle and before the size buttons, `createController` renders one `addSwitchButton(els['image-switch'], mode.label, { image: mode.key }, function () { return state.image === mode.key; })` per `Demo.IMAGE_MODES` entry, read at creation time. A click on the pressed mode gives the same banner URL, so it replays (existing `setState` rule). City, broken and size clicks keep `image`, and image clicks keep the others (`setState` merges already).
- Both `onFrame` calls become `onFrame(frame, copyState())`. That covers the landing iframe and every `load()`, but not a replay in place.
- `Demo.describeProblems(offerProblems, fitProblems, imageFailed, imageSimulated)`: the image line's text is `Demo.SIMULATED_IMAGE_TEXT` when `imageSimulated === true`, and otherwise the feature 5 text. Everything else is unchanged: the line appears only for `imageFailed === true` with no feed `imageUrl` problem, and keeps `kind: 'image', field: 'imageUrl'`.
- `Demo.createProblemList`: `watch(frame, state)` sets a private `simulated` flag for this watch before polling. It's `true` only when `state` is a non-null object whose `image` (read inside a `try`, where a throw counts as `false`) is a string `===` to the key of a non-default `Demo.IMAGE_MODES` entry. `showReport` passes it as the 4th argument. `watch(frame)` without a state is not simulated. A newer watch replaces the flag, and stale polls are already dropped by the token. `watch` still works when detached.
- `Demo.start`: `onFrame: function (frame, state) { table.watch(frame); problems.watch(frame, state); }`. The globals read are unchanged, and the context keys after start are unchanged.
- Update the header comment: the Image group (`#image-switch`, one button per mode), `onFrame(frame, state)`, the 4th `describeProblems` argument, `SIMULATED_IMAGE_TEXT` and `watch(frame, state)`. Don't use the banned words (`gsap`, `Enabler.js`, `2mdn.net`, `TweenMax`, `setDevDynamicContent`, `devDynamicContent`) anywhere in `demo/`, comments included. Use `createElement`, `setAttribute`, `textContent` only: no `innerHTML`, `classList` or `style`.

### `demo/demo.css`

No change needed. The group reuses `.switch`, `.switch-buttons`, `.switch-button` and the `[aria-pressed="true"]` style.

### Docs

- README feature 6 (done in this spec): the heading is unchanged (the anchor is used by links). The text says the failing option is built and slow was dropped, with the reasons in this spec.
- `docs/backlog.md` (done in this spec): a slow-image idea (service worker) and the milestone 4 `not_found_handling` note.

### Size cost

`row.js` and `feed.js` ship in every size's folder and zip. The prototype added about 1.9 KB raw (row.js 3024 → 4879 B, feed.js 4490 → 4807 B), which is about 0.65 KB gzip -9 per zip. That's well inside the 150 KB budget. It sits with the other demo-only glue (`?row=`), which milestone 4's README discloses as demo-only code in the shipped banner.

## Test plan

- `test/row.test.js` (appended, "simulated failing image"): the table and the function exist; the fail file exists nowhere in `src/`; only row 0's `Destination_Image.Url` changes (copy, same other values and objects, inputs unchanged); other image keys and key order are kept; the parsing rules (case, decoding, first wins, no `?`, other params, an undecodable name skipped); no-change values (none, blank, valueless, unknown, `+fail`, malformed, `IMAGE=`, prototype names, non-string search); a new array even with no change; `?row=` ignored (index 0 rewritten after `selectedRowFirst`); `selectRow`/`selectedRowFirst` ignore `?image=`; a missing or odd image object; empty rows, odd row 0, a hole; non-array → `TypeError`; another realm; the table read at call time (add, delete, odd values, inherited, odd table); own keys only.
- `test/feed.test.js` (appended): the exact glue statement and its placement and comment; Enabler's rows for `?image=fail`, `?row=de&image=fail`, `?image=FAIL&row=BROKEN` (only row 0's image differs from the plain `?row=` result); no-change queries equal the plain result; one call with the same object; the real `readOffer` + `validateOffer` report no problem and keep the simulated URL; the file does not exist next to the scenes.
- `test/demo.test.js` (appended, "failing image option"): the markup pins; `IMAGE_MODES` and `SIMULATED_IMAGE_TEXT`; page and banner agree on the mode keys; the Image group buttons and pressed state; the click flow with addresses and status; other switches keep the option and vice versa; a pressed click replays; two-click reachability (failing image with each city, broken, each size); one-line mode addition adds a button; a missing `#image-switch`; `onFrame(frame, state)` copies; `describeProblems` with the 4th argument (only `true`, never a line by itself, a feed image line still wins); the problem list with the simulated line, broken plus fail, switching back, a real failure keeps feature 5's line, odd states, stale watches; and `Demo.start` end to end. The fake banner window (`failedWindow`) has the measured shape: real `dynamicContent` from `row.js` and `feed.js` with the query, and `#banner` class `banner no-image is-ready`.

**Existing tests that change: none.** Every feature 1–5 and milestone 1–2 test passes unchanged against the prototype (701/701 with the new tests), because feature 3's `onFrame` tests only record the first argument, feature 5 calls `describeProblems` with 3 arguments, and the `selectedRowFirst` line is untouched.

Run against the unchanged repo: `npm test` gives 662 pass, 39 fail. All 39 are the new tests, failing because `withSimulatedImage`, `SIMULATED_IMAGES`, `SIMULATED_IMAGE_TEXT` and `#image-switch` are missing.

## Acceptance criteria

- [ ] `npm test` passes (`node --test`), with no test file edited.
- [ ] Only `src/shared/row.js`, `src/shared/feed.js`, `demo/index.html` and `demo/demo.js` change (plus this spec's status line). No change to `build/`, `dev/`, `demo/demo.css`, `preload.js`, `main.js` or `validate.js`.
- [ ] By eye, `npm run dev`, headless or real Chrome, one tab, about 4 s per banner:
  - http://localhost:8080/ : the Image group shows **Normal image** (pressed) and **Failing image (simulated)**.
  - Click **Failing image (simulated)**: the address is `/?image=fail`, the status reads "Showing London, 300x250, Failing image (simulated)", the banner appears with no scene (plain background behind the pill and logo) as fast as a normal banner, the list shows only "The image did not load because the demo made it fail on purpose (simulated), so the banner is shown without it.", and the table's Destination_Image cell reads `images/simulated-failure.svg`.
  - Click **Berlin**, **Budapest**, **728x90** and **300x600**: the image option stays pressed, each banner has no scene, and the copy matches the row.
  - Click **Broken row**: the five broken lines plus the simulated line. Click **Normal image**: the five lines plus "The image did not load, so the banner is shown without it." (the real missing `paris.svg`).
  - Click **Normal image** on a normal city: a clean line and the scene is back.
  - Paste http://localhost:8080/?loc=budapest&size=728x90&image=fail into a new tab: the same state, with Budapest, 728x90 and the failing image pressed.
  - `IMAGE_DELAY_MS=5000 npm run dev`, http://localhost:8080/?loc=berlin : the banner shows about 3 s after it bound its row, with no scene (the timeout path; not a page option).
  - http://localhost:8080/dev/check.html still reports 12 combinations with no problems (keep it the only tab and wait for "Done: 12 combinations, 0 with problems."; it takes about 2.5 minutes in headless Chrome).
- [ ] `npm run build`, then `python3 -m http.server 8090 -d dist`: http://localhost:8090/?size=728x90&image=fail shows the no-image 728x90 at once and the simulated line.
