# Weights and downloads on the page

Status: done

Milestone 3, feature 8. See [README](README.md#8-weights-and-downloads-on-the-page) and [plan.md](../../plan.md#3-demo-page). Builds on [feature 3](03-switches-and-replay.md) (`Demo.createController`, the size buttons, `Demo.start`) and [feature 7](07-zips-and-weight-manifest.md) (`dist/manifest.js` entries `{ size, bytes, zip: "zips/<size>.zip" }`; the dev server's entries are `{ size }` only and `/zips/` is a 404 in dev).

## Goal

Next to each size button, the page shows that size's zipped weight (`19.0 KB`). One short line says what the number means. A Download group links each size's zip. The numbers and links come from the build's manifest. When the manifest has no weight or zip for a size (the dev server, an old or broken manifest), the page shows nothing for it. It never shows a broken label or link.

The feature has two separable parts. **Part 1, weights**, always ships. **Part 2, download links**, is the milestone's first cut. If it is cut, the executor drops every item marked *part 2* below and the part 2 test block. Part 1 does not depend on part 2.

## Non-goals

- No budget check and no failure over 150 KB. That is milestone 4, and it must use `Demo.KB`'s definition (below).
- No change to `build/`, `src/`, `dev/`, or the manifest format. No zips in dev.
- No phone layout work beyond keeping the new items readable at 375 px (feature 9).
- No MB, no thousands separators, no locale formatting.

## Measured (prototype of exactly this spec, 2026-12-06, headless Chrome 158, Node 26.14)

- Build: `300x250` 18927 B, `300x600` 18971 B, `728x90` 18981 B. With this spec's rounding, all three show `19.0 KB`.
- Built site served at a sub-path (`python3 -m http.server 8790 --directory <scratch>/site`, page at `/some/base/`):
  - 1280 px wide: the Size row reads `[300x250] 19.0 KB  [300x600] 19.0 KB  [728x90] 19.0 KB`, followed by a "Download" group with `300x250.zip 300x600.zip 728x90.zip`, then Replay. The note line sits under the status line. Nothing scrolls sideways.
  - 375 px: each weight stays on the same line as its button (two pairs on the first line, `728x90 19.0 KB` on the second). The links fit on one line. `scrollWidth` is 375.
- Clicking `300x250.zip` (CDP `Browser.setDownloadBehavior`) saved `300x250.zip`, 18927 bytes. `unzip -l` lists 17 files with `index.html` at the root.
- `curl -I http://localhost:8790/some/base/zips/300x250.zip` returns `200` with `Content-type: application/zip` and `Content-Length: 18927`.
- Dev server (`PORT=8791 node build/serve.js`): buttons only, no weights, note hidden, Download group hidden. `/zips/300x250.zip` returns 404.
- `node --test` on the prototype passes all 764 tests. The only failure is the git check-ignore test, which cannot pass in a scratch copy because it has no `.git`.

## Key decisions

1. **One KB = 1000 bytes: `Demo.KB = 1000`.** Google's display specs give zip limits as "150 KB" without defining the KB. The plan's budget is "150 KB per size, zipped". 1000 is the stricter reading: 150 KB = 150000 bytes, 3600 bytes less than 150 KiB. A zip that passes 1000-byte KB passes either reading. **Milestone 4's budget check must use the same constant** (150 × 1000 bytes; a 150001-byte zip fails). Put it in the README too.
2. **Labels round up to one decimal: `Math.ceil(bytes / 100) / 10` KB, always one decimal.** 18927 → `19.0 KB`, 18900 → `18.9 KB`, 150000 → `150.0 KB`, 150001 → `150.1 KB`, 812 → `0.9 KB`, 0 → `0.0 KB`. So the label never understates the weight. A label of at most `150.0 KB` means exactly that the zip is within the budget, so the page and milestone 4's check can never disagree. The cost is that all three sizes read `19.0 KB` today, which is honest. Bytes below 1000 still show as KB (`0.9 KB`), so every label has one form. Compute in integers (`tenths = Math.ceil(bytes * 10 / Demo.KB)`, then `floor(tenths / 10) + '.' + tenths % 10`), not with `toFixed`, so float rounding cannot change the label.
3. **The weight sits outside the button, as a sibling `<span>` right after it in `#size-switch`.** Existing tests pin the size buttons' `textContent` to exactly the size name (`button()`, `pressedMap()`, the landing test). Those tests find buttons as the `BUTTON` children of `#size-switch`, so wrapping each button in a container would break them too. A sibling span changes no existing test. The button keeps its accessible name (`300x250`) and gets `aria-describedby="size-weight-300x250 size-note"`, so a screen reader hears "300x250, toggle button, 19.0 KB, Weights are zipped sizes, …". There is no `aria-label`: the visible text stays the name. The span has `white-space: nowrap` and a right margin, so pairs read as units. They stayed together at 375 px.
4. **One note line, `#size-note`, after the status line**: "Weights are zipped sizes, without the libraries Google hosts." It is shown only when at least one weight is shown. It is not in the Size fieldset, because the existing test pins that fieldset's exact markup. The wording avoids the names banned in `demo/`.
5. ***Part 2*: links go in their own Download group, not in the size cells**, so cutting them is deleting one block. The group is a `<div role="group" aria-labelledby>`, not a fieldset: links are not form controls, and an existing test pins the controls at exactly 4 fieldsets. It sits after the Size fieldset and before Replay. Each link is `<a class="download-link" href="zips/<size>.zip" download>` with visible text `<size>.zip`, the file you get. When the weight is known, `aria-label` is `<size>.zip, <label> zipped`; it starts with the visible text, so voice control still works. The href is relative and taken from the manifest, so it works from any base path (checked at `/some/base/`). The `download` attribute is empty, so the file keeps the server's name, `<size>.zip`.
6. ***Part 2*: an href is accepted only if it is exactly `'zips/' + size + '.zip'` for the entry's own valid size.** That is stricter than "relative, no scheme, no `..`": every other string is rejected, including absolute and protocol-relative URLs, `javascript:`, `..`, `./`, a query or hash, a backslash, percent-encoding, case changes, and another size's zip. That is the exact contract feature 7 writes. `createDownloads` checks it again on its input, so a bad `sizeInfo` can never produce a bad link.
7. **`Demo.sizeInfo(manifest)` is the single reader of the weights.** It is built on `Demo.sizeNames`: same sizes, same order, first entry per size. `sizeNames`, `parseState` and the other feature 2 and 3 functions are unchanged. `Demo.start` passes the result to the controller (part 1) and to `createDownloads` (part 2).

## Behavior

### `demo/demo.js`: tables and pure functions

- **`Demo.KB = 1000`**, next to the other tables, with a comment saying milestone 4's budget uses it.
- **`Demo.formatWeight(bytes)`** returns `'<int>.<digit> KB'` as in decision 2 when `typeof bytes === 'number'` and bytes is a whole number from 0 to 2^53 − 1. Otherwise it returns `''`: `undefined`, `null`, `NaN`, ±`Infinity`, negatives, fractions, `2 ** 53`, numeric strings, booleans, objects, arrays and `Number` objects. It never throws and reads only its argument. `Number.MAX_SAFE_INTEGER` gives `'9007199254741.0 KB'`. Use `bytes % 1 !== 0` and `bytes > 9007199254740991` checks. Not `Number.isInteger` or `isSafeInteger`: keep the file ES5.
- **`Demo.sizeInfo(manifest)`** returns a new array with one new object per name in `Demo.sizeNames(manifest)`, in that order. Each object is built from the first `manifest.sizes` entry with that `size`:
  - `size`: the name;
  - `bytes`: the entry's `bytes` when `formatWeight` gives a label, else `null`;
  - `label`: `formatWeight(entry.bytes)` (`''` when there is no valid weight);
  - `href` (*part 2*): `Demo.zipHref(entry)`.

  A missing or malformed manifest gives `[]`. It never changes its input and never reads globals.
- ***Part 2*: `Demo.zipHref(entry)`** returns `entry.zip` when `entry` is a non-null object, `entry.size` is a string matching `/^\d+x\d+$/`, and `entry.zip === 'zips/' + entry.size + '.zip'`. Anything else gives `''`. It is pure.

### `demo/index.html`

Inside `#demo-controls`. Every existing line stays as it is.

```html
      <fieldset class="switch">
        <legend>Size</legend>
        <div id="size-switch" class="switch-buttons"></div>
      </fieldset>
      <div id="downloads" class="switch downloads" role="group" aria-labelledby="downloads-label" hidden>
        <span id="downloads-label" class="switch-label">Download</span>
        <div id="download-links" class="switch-buttons download-links"></div>
      </div>
      <button type="button" id="replay-button" class="replay-button">Replay</button>
      <p id="demo-status" class="status" role="status" aria-live="polite"></p>
      <p id="size-note" class="size-note" hidden>Weights are zipped sizes, without the libraries Google hosts.</p>
```

The `#downloads` div is *part 2*. The `#size-note` line is part 1. The note text may be reworded, but tests require "zipped" (any case) and "Google hosts", at most 100 characters. The page holds no `<a>`, no `.zip` and no `NN KB` text.

### `demo/demo.css`

Append rules. The prototype's values:
- `.size-weight`: `align-self: center; margin-right: 8px; font-size: 0.8125rem; color: var(--muted); white-space: nowrap`. `white-space: nowrap` is pinned by a test.
- `.size-note`: `flex-basis: 100%; margin: 0; color: var(--muted); font-size: 0.8125rem`.
- *Part 2*:
  - `.switch-label`: `display: block; margin-bottom: 4px; font-size: 0.8125rem; color: var(--muted)` (looks like the legends);
  - `.download-links { column-gap: 14px }`;
  - `.download-link`: `display: inline-flex; align-items: center; min-height: 36px; color: var(--ink); white-space: nowrap`;
  - `.download-link:focus-visible`: the same outline as the buttons.

No inline styles, and no style writes from JS.

### `demo/demo.js`: `Demo.createController(env)` (additive)

- `env.sizeInfo` is optional: an array like `Demo.sizeInfo(...)`'s result. Anything else, or a missing one, means no weights.
- `'size-note'` joins `ELEMENT_IDS`. A page without it throws a `TypeError` naming `size-note` before anything changes, like the other ids.
- For each offered size button (same filter and order as today), look up the **first** `env.sizeInfo` entry that is a non-null object with `entry.size === size`. If its `label` is a non-empty string:
  - append, right after that button in `#size-switch`, a `span` with `id="size-weight-<size>"`, `class="size-weight"` and `textContent` = label;
  - set the button's `aria-describedby` to `'size-weight-<size> size-note'`.

  Otherwise add nothing and set no `aria-describedby`. The controller does not reformat labels or check bytes: the label is taken as given.
- `#size-note`'s `hidden` is `false` when at least one span was added, else `true`.
- `addSwitchButton` may return the button it creates, so the size loop can set `aria-describedby`. Nothing else changes: pressed-state rules, clicks, loads, history and status. Spans are never in `pressedRules`, and nothing re-renders them on a switch.
- The DOM API stays the feature 3 list (createElement, setAttribute, textContent, appendChild, hidden). No `innerHTML`, `classList` or `style`.

### *Part 2*: `Demo.createDownloads(env)`

`env = { document, sizeInfo }`. It returns the number of links made.
1. Get `#downloads` and `#download-links`. If either is missing, throw a `TypeError` naming it.
2. For each `sizeInfo` entry in order (a non-array counts as `[]`), skip non-objects, sizes already linked, and entries where `Demo.zipHref({ size: entry.size, zip: entry.href })` is `''`. For each remaining entry, append to `#download-links` an `a` with:
   - `class="download-link"`;
   - `href` = that checked href;
   - `download=""`;
   - `textContent` = `<size>.zip`;
   - when `entry.label` is a non-empty string, `aria-label` = `<size>.zip, <label> zipped`.

   No `target`.
3. Set `#downloads.hidden` to `count === 0`. Return `count`.

It reads only `env`.

### `Demo.start()`

It still reads `DemoManifest` the same way (`typeof` check). Then:

```js
var info = Demo.sizeInfo(manifest);
// … feed table and problem list as today …
Demo.createDownloads({ document: document, sizeInfo: info });   // part 2
return Demo.createController({ …as today…, sizes: Demo.sizeNames(manifest), sizeInfo: info, onFrame: … });
```

- Missing manifest: no size buttons, no weights, note hidden, no links. That is the feature 3 behaviour kept, plus a hidden note and group.
- Dev manifest: buttons, no weights, note hidden, no links.
- No new globals.

Update the header comment: one line each for `KB`, `formatWeight`, `sizeInfo`, the `env.sizeInfo` controller option and `#size-note`, and *part 2*'s `zipHref` and `createDownloads`. Keep the file ES5 and the `demo/` banned words out, comments included: `gsap`, `Enabler.js`, `2mdn.net`, `TweenMax`, `TweenLite`, `setDevDynamicContent`, `devDynamicContent`.

### Cutting part 2

To cut the links, remove:
- the `#downloads` markup;
- the `.switch-label` and `.download-*` CSS;
- `Demo.zipHref` and `Demo.createDownloads`;
- `href` from `sizeInfo`;
- the `createDownloads` call in `start`;
- the test block `// --- part 2: download links` (10 tests).

Part 1's 17 tests still pass. Then update the README's milestone status to say the links were cut.

## Test plan

All new tests are in `test/demo.test.js`, under `// --- weights and downloads (milestone 3, feature 8)`. They are 27 tests in two blocks. Helpers: `BUILT_ENTRIES` (the measured manifest), `manifestOf(items)` (DemoManifest via the real `manifestSource`), `pick`, `startWithInfo`, `sizeRow`, and `startPage(manifestText)` (runs manifest.js and then demo.js in a vm, as the browser does).

**Part 1, weights (17 tests):**
- `Demo.KB` is 1000.
- `formatWeight` example table.
- Never understates, at most 0.1 KB over, and within the budget exactly when the bytes are. This sweeps 0–3000, 149000–151000 and random values.
- Bad inputs give `''`.
- `sizeInfo` on the built manifest.
- `sizeInfo` on the dev manifest, a missing manifest or a malformed one.
- `sizeInfo`: bad bytes give no label, and the first entry wins.
- `sizeInfo` is pure (trapped globals) and `sizeNames` is unchanged.
- Markup: the note, the Size fieldset unchanged, no hard-coded KB.
- CSS: `.size-weight` nowrap and `.size-note`.
- Controller, built manifest: the button/span order, button text exactly the size, ids, class, `aria-describedby`, note shown, pressing and switching unchanged.
- Controller, dev manifest: no spans, no describedby, note hidden.
- Controller with mixed or odd `sizeInfo`.
- Controller without `#size-note` throws a `TypeError`.
- The controller with weights reads only `env`.
- `Demo.start` with the built, dev and missing manifest.
- Real build: each label equals `formatWeight(statSync(zip).size)`, and each zip is under 150000 bytes.

**Part 2, links (10 tests):**
- `zipHref` accepts the real entries and rejects 27 bad ones.
- `sizeInfo.href`.
- Markup: the Download group, its position, 4 fieldsets, no `<a>` and no `.zip` in the page.
- CSS: `.download-link`, its focus style and `.switch-label`.
- `createDownloads`: links, attributes, text, `aria-label`, resolving from a sub-path.
- `createDownloads` with the dev manifest, odd or unsafe input, duplicates, or no label.
- Missing elements throw a `TypeError`.
- `createDownloads` reads only `env`.
- `Demo.start` with the built, dev and missing manifest, and no new globals.
- Real build: every link points at an existing `dist/zips/<size>.zip`.

**Existing tests changed: none.** The feature 3, 5 and 6 markup tests stay valid as written: the exact Size fieldset, 4 fieldsets, one `<button>`, 4 sections in `<main>`, no hard-coded sizes. So do the button-text helpers, `Demo.start`'s globals list, and the build test's banned-words scan of `dist/` root files. With this design, the existing 737 tests pass unchanged on the prototype.

Current state: the 27 new tests fail (`Demo.KB`, `formatWeight`, `sizeInfo`, `zipHref` and `createDownloads` are missing, and the markup and CSS aren't there). The other 737 tests pass.

## Acceptance criteria

- [ ] `npm test` passes with no test file edited: 764 tests, or 754 if part 2 is cut and its block deleted.
- [ ] Only `demo/index.html`, `demo/demo.js` and `demo/demo.css` change. `git diff --stat -- src/ build/ dev/ test/ package.json` is empty.
- [ ] `demo/demo.js` stays ES5, defines only `Demo`, and its header comment lists the new pieces.
- [ ] By eye (headless or normal Chrome, one tab), on the built site at a sub-path. Use a free port and leave 8000, 8080 and 8081 alone. Set up with `npm run build`, then `node build/build.js <scratch>/site/some/base`, then `python3 -m http.server 8790 --directory <scratch>/site`, then open http://localhost:8790/some/base/. Check that:
  - at 1280 px, each size button has `19.0 KB` right after it in small muted text, and the line "Weights are zipped sizes, without the libraries Google hosts." is under the status line;
  - the Download group shows `300x250.zip 300x600.zip 728x90.zip` before Replay;
  - Tab reaches each link with a visible focus ring;
  - clicking `728x90.zip` saves `728x90.zip`, 18981 bytes, and `unzip -l` on it lists `index.html` at the root (17 files);
  - `curl -sI http://localhost:8790/some/base/zips/300x250.zip` gives `200` with `Content-type: application/zip`;
  - at 375 px (device emulation), every weight is on the same line as its button, nothing scrolls sideways at the default 300x250 (`document.documentElement.scrollWidth === 375`), and the links can be tapped;
  - switching sizes and cities leaves the weights and links as they are.
- [ ] By eye, `npm run dev` at http://localhost:8080/ shows the size buttons with no weight, no note and no Download group, and the console has no errors. `curl -s -o /dev/null -w '%{http_code}' localhost:8080/zips/300x250.zip` gives `404`.
