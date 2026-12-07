# Milestone 3: Demo page

The page a reviewer opens. It has to make the point in ten seconds. See [plan.md](../../plan.md#3-demo-page).

**Milestone done when:** every combination is reachable in two clicks from the landing page, on desktop and on a phone.

**Cut line (from the plan):** drop the download links (part of feature 8) first, then the phone layout (part of feature 9).

Notes for every feature:
- The demo page holds no banner code. It loads each size's built folder in an iframe, as `dist/<size>/` is served, and talks to it only through the query string and the same-origin `window` (`Banner.replay`, `Banner.offerProblems`, `Banner.fitProblems`, `dynamicContent`).
- The demo page lives in a new top-level `demo/` folder. The build copies it to the root of `dist/`, so `dist/index.html` is the landing page and `dist/<size>/` are the banners. The dev server serves the same page at `/`, replacing today's plain size listing (the dev-only check stays at `/dev/`).
- Viewer location is the switch, not language: London, Berlin, Budapest map to the `?row=` keys `en`, `de`, `hu`. The broken row is a separate option, not a location.
- Page links use relative paths so the site works at any base path. Never put malformed percent-encoding in a URL: Enabler.js itself breaks on it.
- Logic that can be tested without a browser (URL building, row table, problem text, weight formatting, scale factor) is a pure function with node tests. The page's own scripts follow the repo's conventions: ES5 classic scripts, no dependencies, read globals at call time, fakes modelled on the real shapes (real `iframe.contentWindow`, real `location.search`).
- Weights come from the build, not from guesses: the zip is made in this milestone because the page needs it; milestone 4 adds the 150 KB budget failure on top.
- Milestone 2's headless-Chrome recipe applies to every by-eye check: one tab at a time, about 13 s per banner (Enabler starts about 3 s after load).

## 1. Demo page shell and build
Status: done

A `demo/` folder holds the landing page (`index.html`, one script, one stylesheet); the build copies it to the root of `dist/` next to the size folders, the dev server serves it at `/`, and it shows the default banner (London, 300x250) in an iframe.

Done when:
- A build test shows `dist/index.html`, the demo script and stylesheet exist next to `dist/<size>/`, and that nothing from `src/` or `dev/` is mixed into the demo files.
- A test shows the demo page contains no banner code: none of the shared banner scripts, no GSAP, no Enabler.
- In a browser, `npm run dev` at `http://localhost:8080/` shows the page with the default banner playing in the iframe, and `/dev/check.html` and every size URL still work.

Depends on: none (builds on milestone 2's sizes).

## 2. Demo state
Status: done

A pure function set turns the page's selection (viewer location, size, broken row, image option) into the banner iframe URL and back from the page's own query string, so any state is a shareable link.

Done when:
- Tests show each location maps to its row key, `broken` overrides the location, a missing or unknown value falls back to London and 300x250, and sizes outside the built list are rejected.
- Tests show the iframe URL is relative (`300x250/?row=de`), contains no malformed encoding for any state, and that parsing the page's query string and building it again returns the same state.
- The functions read only what they are passed (never `window` or `location`), and the size list comes in as an argument.

Depends on: 1.

## 3. Switches and replay
Status: done

A viewer-location switch (London, Berlin, Budapest), a size switch and a replay button on the page reload or replay the banner in its iframe, and the page's address updates to the shareable state.

Done when:
- Tests with a fake DOM and fake iframe show a click on a location or size button sets the iframe `src` to the state's URL and updates the buttons' pressed state, and that replay calls `Banner.replay` in the iframe, or reloads it when `Banner` is not there.
- In a browser, every location and size works, the banner restarts after a switch, and the address can be pasted into a new tab to get the same state.
- Every combination of location and size is reachable in at most two clicks from the landing page.

Depends on: 2.

## 4. Feed row table
Status: done

The current feed row is shown beside the banner as a table, as it would look in a sheet: one row of values under the field names.

Done when:
- Tests show a pure formatter turns a feed row into column names and cell values in the plan's field order (`Origin_City` … `Badge`), shows URL fields as their `Url`, and shows empty values visibly (an empty `Badge` cell, not a missing column).
- The table reads the row from the iframe's `dynamicContent` after the banner is ready, and updates when the location or size changes.
- In a browser, Berlin shows the German copy and `€` price, Budapest shows `ő`/`ű` and the Ft price, and the table matches the banner text.

Depends on: 3.

## 5. Broken row and problems
Status: done

A "broken row" option loads the deliberately broken feed row, and a short plain-language list beside the banner says what the validator and the text fitter changed.

Done when:
- Tests show a pure function turns `Banner.offerProblems` and `Banner.fitProblems` into short readable lines (what was wrong, what was used instead), and gives an empty list a clean "no problems" line.
- In a browser, the broken option shows a presentable fallback banner and a list naming the blank headline, the bad price, the bad colour, the blank exit URL and the missing image.
- Switching back to a normal location clears the list and the broken state.

Depends on: 4.

## 6. Failing and slow image option
Status: done

A demo-only option makes the banner's image fail, so a reviewer can see the preload fallback that the fast SVGs never trigger. A "slow" option was measured and dropped: on a static site the only way to make an image hang depends on the viewer's network (see the [spec](06-failing-and-slow-image-option.md#slow-measured-and-dropped)). Locally, `IMAGE_DELAY_MS` on the dev server still shows the 3 s timeout.

Done when:
- Tests show the demo-only parameter rewrites only the selected row's image URL, only for this option, and leaves every other field and row alone; the glue sits with the existing demo-only `?row=` code and says so in a comment.
- In a browser, the failing-image option shows the no-image banner at once, and the page labels the option as a simulation.
- The spec states why "slow" was dropped on a static site.

Depends on: 3.

## 7. Zips and weight manifest
Status: done

The build also writes a zip for each size and a small manifest listing each size's zipped weight in bytes, using only Node's built-ins.

Done when:
- Tests show the zip is valid (it can be listed and extracted by a standard unzip), holds exactly the built folder's files, and that the manifest weight equals the zip's actual size.
- A test shows the zip and manifest sit in `dist/` outside the size folders, and that the weight does not count the Google-hosted libraries.
- `npm run build` prints each size's weight, and the numbers are the same as `ls -l` shows.

Depends on: 1.

## 8. Weights and downloads on the page
Status: done

The page shows each size's zipped weight beside its switch and a download link for its zip.

Done when:
- Tests show a pure formatter turns bytes into a short label (for example `21.4 KB`), and that the page reads the manifest and falls back to no label (not a broken one) if the manifest is missing.
- In a browser, each size shows its weight, and the download link saves a zip that opens and contains `index.html`.
- This is the part to cut first if time runs out: the weights stay, the links go.

Depends on: 3, 7.

## 9. Landing copy and responsive layout
Status: done

A short headline and one-line explanation make the point in ten seconds, and the layout works on a phone: the banner scales down to fit narrow screens and the controls stack.

Done when:
- Tests show a pure function computes the iframe's scale factor from the available width and the banner width (never above 1, never zero), and the page applies it.
- In a browser at desktop width and at 375 px wide (device emulation), nothing scrolls sideways, all controls are reachable and tappable, and the 728x90 is scaled to fit.
- The landing text says what the demo is and that the location switch stands in for the ad server picking a row; the README-style disclaimer that this was tested only in Enabler's local mode is left to milestone 4.

Depends on: 8 (or 7 if the links are cut).

## 10. Reachability check
Status: done

A test and a short by-hand check confirm every combination is reachable in two clicks and every state loads a real banner.

Done when:
- A test walks every state the page can produce (3 locations, broken, the image option, every size) and shows each one builds a URL that resolves to an existing built size folder and a known row key, and counts at most two clicks from the landing state.
- Results of a by-hand run in a browser at desktop width and at 375 px are written into the spec: each combination, whether the banner loaded, any problem found.
- The combination check at `/dev/check.html` still reports 12 combinations with no problems.

Depends on: 9.

## 11. Lifecycle timing log
Status: done

The banner records `performance.now()` at each lifecycle step (scripts running, Enabler ready, page loaded, visible, image loaded or fallback, revealed, animation finished, replay) on `Banner.timings`, and the demo page lists them beside the banner as "Enabler ready 1.42 s", refreshed on every switch and replay.

Done when:
- Tests show the banner records the steps in order with `performance.now()` (null and no throw without it), replay cuts back to the reveal and records again, and the demo's pure formatter, label table and row builder handle missing, unknown and non-finite values.
- Tests show the demo list polls the iframe, stops at "Animation finished", resets on a switch and on Replay, and the reachability walk and phone order still pass.
- In headless Chrome at desktop and 375 px the list is visible with sensible, increasing times; the combination check reports 12 combinations with no problems and the live check against local `dist/` reports 0 problems.

Depends on: 5, 3.
