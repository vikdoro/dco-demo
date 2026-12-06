# Text fitting

Status: done

Milestone 2, feature 5. See [README](README.md#5-text-fitting) and [plan.md](../../plan.md#2-sizes-and-markets) ("Text fitting so long copy shrinks within limits and never overflows or clips"). Builds on [badge](03-badge.md), [feed validation](04-feed-validation.md) and milestone 1's [layout and binding](../01-core-template/04-300x250-layout-and-binding.md) and [animation](../01-core-template/08-three-frame-animation.md).

## Goal

Long copy shrinks to fit its box instead of being clipped or running into other elements. A pure function, `Banner.fitSize(limits, fitsAt)`, steps a font size down from a maximum to a minimum until a predicate says the text fits, and reports when it cannot. A thin DOM function, `Banner.fitAll(root)`, applies it to every element that declares limits in its markup, and `main.js` runs it after binding and before the reveal. It replaces the 300x250 headline's `max-height: 37px; overflow: hidden` clamp, and fixes what was measured in the browser before this spec (Chrome, `npm run dev`, 300x250):

| Row | Element | Problem today |
|---|---|---|
| DE | price "ab 49 €" | `scrollHeight` 24 > `clientHeight` 22 (line-height 1 cuts the descent) |
| DE | period "Reisezeitraum Januar bis März 2027" | 190 px wide, ends at x 202; the CTA "Jetzt buchen" starts at x 176: the period runs under the CTA. Also `scrollHeight` 12 > 11 |
| DE | headline | exactly fills two lines (`scrollHeight` 37 = `clientHeight` 37): one more word and it clips silently |
| HU | price "19 990 Ft-tól" | 24 > 22, as DE |
| HU | period "Utazás január–március 2027" | 12 > 11 |

The period cannot fit left of the CTA: the room there is 156 px (x 12 to 168, keeping an 8 px gap to a 112 px CTA), and the DE period is 160 px wide even at 9 px. So the 300x250 layout changes: the **period moves up to its own full-width line between the headline and the price**, and the **price sits bottom-left beside the CTA**. With that layout and the limits below, all four rows fit at their maximum sizes (checked in the browser by applying the CSS and the algorithm by script).

## Non-goals

- No fitting of the route pill, logo, badge or CTA. The CTA keeps its size; the price's box reserves room for the widest CTA in the feed (see Design). The badge keeps its ellipsis.
- No other sizes (features 6 and 7 reuse `fit.js` with their own attributes and CSS).
- No overflow-check tool (feature 8).
- No change to `animate.js`'s frames, `bind.js`, `validate.js`, `offer.js`, `startup.js`, `exit.js`, `preload.js`, `build/`.
- No waiting for web fonts: the banner uses the system font stack, which is available synchronously.
- No re-fit on resize or replay: the banner has a fixed size, and the copy does not change after binding.

## Behavior

### 1. `Banner.fitSize(limits, fitsAt)` (new `src/shared/fit.js`)

Pure: reads only its arguments, no globals, does not mutate `limits`.

- `limits` is `{ min, max, step }`. `min` and `max` are finite numbers > 0 with `min <= max`. `step` is optional, default `1`; if given it is a finite number > 0.
- `fitsAt` is a function called with a candidate font size in px (a number) and returning whether the text fits at that size (truthy = fits).
- Candidates, in order: `max`, `max - step`, `max - 2·step`, … while the candidate is greater than `min`, then `min` itself (the last candidate is always exactly `min`, even when `max - min` is not a multiple of `step`). Each candidate is rounded to two decimals (`Math.round(x * 100) / 100`) so `0.1` steps give `0.9`, not `0.9000000000000001`. With `min === max` the only candidate is `max`.
- It stops at the first candidate that fits and returns `{ size: <that candidate>, fits: true, tries: <number of fitsAt calls> }`.
- If no candidate fits, it returns `{ size: min, fits: false, tries: <number of candidates> }`. It never goes below `min`.
- The last `fitsAt` call is always with the returned `size` (so a DOM measurer that applies the size as it measures leaves the element at the result).
- Bad input throws a `TypeError` whose message starts `fitSize:` and names the bad argument (`limits`, `min`, `max`, `step` or `fitsAt`). `min > max` is a `TypeError` naming `min`.
- Errors thrown by `fitsAt` propagate.

### 2. `Banner.fitAll(root)` (same file)

DOM glue. Returns an array of problems (new array each call; empty when everything fits).

- `root` must be an object with a `querySelectorAll` function, else `TypeError` starting `fitAll:` naming `root`.
- It calls `root.querySelectorAll('[data-fit-max]')` exactly with that selector and walks the result by index (an array-like with no `forEach`, like an old NodeList).
- For each element, in document order:
  1. **Skip** if `el.hidden === true` or `el.offsetWidth === 0` (an element hidden by `[hidden]` → `display: none`, or inside a `display: none` ancestor, has no box to measure). A skipped element's `style.fontSize` is not touched and no problem is recorded. This is what keeps the broken row's hidden price from breaking fitting.
  2. Read the limits from the element's attributes: `data-fit-max` and `data-fit-min` (px, as plain numbers such as `"16"`), and `data-fit-step` (optional, default 1). Each is parsed with `parseFloat`; a missing attribute is missing, not `NaN`-coerced to a default (except step).
  3. If the limits are invalid (anything `fitSize` would reject: missing or non-numeric min/max, `min > max`, non-positive values, bad step), record `{ field, reason: 'limits', size: null }` and leave the element untouched. Never throw for a bad attribute.
  4. Otherwise call `Banner.fitSize(limits, fitsAt)` (read from `Banner` at call time), where `fitsAt(size)` sets `el.style.fontSize = size + 'px'` and returns `el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight`.
  5. Set `el.style.fontSize = result.size + 'px'` (the result is applied even when it fits at the maximum, so every fitted element ends with an inline size; the value is a string ending in `px`, as a real `CSSStyleDeclaration` holds it).
  6. If `result.fits` is false, record `{ field, reason: 'overflow', size: result.size }`.
- `field` is the element's `data-text` value; if it has none, its `class` attribute; if neither, `''`.
- Measurement uses only `offsetWidth`, `clientWidth`, `scrollWidth`, `clientHeight` and `scrollHeight`. **Not** `getBoundingClientRect` (it includes CSS transforms, and GSAP from-tweens put transforms on these elements) and **not** `getComputedStyle` (not needed: the limits come from attributes and the box from layout). Checked in the browser: with `.banner` at `visibility: hidden` (before `is-ready`) and with `transform: translateX(-16px) scale(0.5)` on the period, its `offsetWidth`, `clientWidth`, `scrollWidth` and `scrollHeight` are unchanged.
- It reads no globals other than `Banner`.
- Clarification (from the build): `fit.test.js` strips comments and then rejects the words `window`, `document`, `gsap`, `getComputedStyle`, `getBoundingClientRect`, `Enabler` and `dynamicContent` anywhere else in `fit.js`, **including string literals** such as error messages.
- Clarification (from the build): `fitAll` decides "invalid limits" with the same rules as `fitSize` (a shared internal check is fine), not by catching `fitSize`'s `TypeError`, which would also swallow errors thrown while measuring.

### 3. When it runs (`src/shared/main.js`)

Inside the `whenReady` callback, immediately after `Banner.bindOffer(root, offer)` and before `Banner.attachExit`, the preload and the reveal:

```js
Banner.fitProblems = Banner.fitAll(root);
if (Banner.fitProblems.length > 0 && typeof console !== 'undefined' && console && typeof console.warn === 'function') {
  console.warn('Vela Air banner: text does not fit', Banner.fitProblems);
}
```

Reasons:
- Fitting needs the bound text, so after `bindOffer`; it needs the hidden flags that `bindOffer` sets, so the broken row's empty price is skipped.
- The banner is `visibility: hidden` until `is-ready`, which still lays out (unlike `display: none`), so the text can be measured before it is shown: no visible jump in size.
- It does not wait for the image: the scene is absolutely positioned and has a fixed size, so it never changes a text box. The `no-image` class only hides the scene. One fit, before the preload starts, is enough.
- It runs before `Banner.animate`, so no GSAP transform or opacity is on the elements while measuring, and GSAP never touches `font-size`, so the fitted sizes are the end frame of every tween.
- Text that cannot fit at its minimum is clipped by its box (`overflow: hidden`, below) **and reported** in `Banner.fitProblems` and the console warning, like `Banner.offerProblems`. Never silently.
- Update `main.js`'s header comment to mention fitting and `Banner.fitProblems`.

### 4. The 300x250 limits and boxes

Limits live in the size's own `index.html` as data attributes; boxes in its `size.css`. `fit.js` knows nothing about 300x250.

**`src/sizes/300x250/index.html`**: add `fit.js` after `bind.js`:

```
… startup.js, bind.js, fit.js, exit.js, preload.js, animate.js, main.js
```

and the attributes (everything else on these elements unchanged; the period's `<p>` may stay where it is in the markup):

| Element | `data-fit-min` | `data-fit-max` |
|---|---|---|
| `h1.headline` | `12` | `16` |
| `p.price` | `16` | `22` |
| `p.period` | `9` | `11` |

No `data-fit-step` (default 1 px). `data-fit-max` must equal the element's `font-size` in `size.css` (the no-JS look is the maximum size).

**`src/sizes/300x250/size.css`** (only these three rules change; values in px):

| Rule | Declarations |
|---|---|
| `.headline` | `position: absolute; top: 150px; left: 12px; right: 12px; height: 37px; font-size: 16px;` — the `max-height: 37px` and `overflow: hidden` lines are removed. 37 px is two lines at 16 px × 1.15 line-height; at 12 px three lines need 41.4 px, so the box allows at most two lines across the whole range. |
| `.period` | `position: absolute; top: 188px; left: 12px; right: 12px; font-size: 11px;` — full width (276 px), between the headline (ends y 187) and the CTA (starts y 210). No `bottom`. |
| `.price` | `position: absolute; left: 12px; right: 132px; bottom: 12px; font-size: 22px;` — 156 px wide; `right: 132px` = CTA right margin 12 + widest CTA in the feed 112 ("Jetzt buchen", measured) + 8 gap. Comment this in the CSS. |

Spacing adjusted at the user's request on 2026-12-06 for visual breathing room (period 3 px higher: `top: 188px`, was 191 px; `.cta` in `size.css` gains `padding: 6px 14px`, shared 8px 14px, so the CTA is 28 px tall and starts at y 210, was 206): the period line (ends y 201.2) now sits 8.8 px above the CTA, was 1.8 px. The CTA width (112 px max), `.price` and `.headline` are unchanged.

**`src/shared/banner.css`** (size-neutral):
- `.price`: `line-height: 1.15` (was 1) and `white-space: nowrap`.
- `.period`: `line-height: 1.2` (was 1) and `white-space: nowrap`.
- A new rule `.banner [data-fit-max] { overflow: hidden; }`: a fitted box clips only what `fitAll` reported.

Measured result with these rules (Chrome, all at their maximum sizes, `tries` 1):

| Row | headline (276×37) | period (276×13) | price (156×25) |
|---|---|---|---|
| EN | fits 16 | fits 11 | fits 22 |
| DE | fits 16 (sh 37) | fits 11 (sw 190 of 276) | fits 22 |
| HU | fits 16 | fits 11 | fits 22 (sw 134 of 156) |
| broken | fits 16 ("Low fares across Europe") | fits 11 | hidden → skipped (`offsetWidth` 0) |

Stress check with the same rules: a longer DE headline ("Barcelona: Sonne, Strand, Meer und Tapas warten schon heute auf Sie und Ihre Familie") fits at 12 px; a much longer one does not fit at 12 (`scrollHeight` 42 > 37) and would be reported; a period with " und Oktober bis Dezember" added does not fit at 9 px (280 > 276) and would be reported.

## Design

### Files

| File | Change |
|---|---|
| `src/shared/fit.js` | **new**: `Banner.fitSize`, `Banner.fitAll` |
| `src/shared/main.js` | call `fitAll` after bind; `Banner.fitProblems`; guarded warn |
| `src/shared/banner.css` | price/period line-height and nowrap; `[data-fit-max]` overflow |
| `src/sizes/300x250/index.html` | `fit.js` script; `data-fit-*` on headline, price, period |
| `src/sizes/300x250/size.css` | headline, price, period rules as above |
| `test/fit.test.js` | **new** (written with this spec) |
| `test/layout.test.js` | changed (written with this spec) |
| `test/main.test.js` | changed (written with this spec) |

`fit.js` follows the other shared scripts: a classic ES5 script (`var`, `function`, no `let`/`const`/arrow/template literals/modules), starts with `var Banner = Banner || {};` and an IIFE, adds only `fitSize` and `fitAll` to `Banner`, defines no other globals, and has a header comment saying what it does and that limits come from `data-fit-*` attributes.

### Decisions

- **Predicate, not measurer object.** `fitSize(limits, fitsAt)` only knows numbers and a yes/no answer, so every case (fits, shrinks, cannot fit, step rounding) is tested without any DOM. `fitAll` is the only code that touches elements.
- **Limits in data attributes, not CSS custom properties.** Attributes are read with `getAttribute`, which the fake DOMs already have, with no `getComputedStyle`; and each size already owns its `index.html`, so per-size limits stay out of shared code. The max duplicates the CSS `font-size` on purpose (no-JS look = max); a layout test keeps them equal.
- **The box is the element's own layout box.** `clientWidth`/`clientHeight` come from the CSS (`left` + `right` give the width, `height` or the line-height gives the height), so "space left of the CTA" is just the price's `right` offset in `size.css`. No line counting in JS: the headline's two-line rule is its `height`.
- **Step 1 px, linear.** At most 7 tries per element (22 → 16); a binary search would save nothing visible and is harder to test for the "last call is the result" rule.
- **Clip and report** at the minimum, instead of letting text spill over neighbours: a reported clip is visible in the console and in `Banner.fitProblems` for the demo page; an overlap is not reported by anything.
- **Layout change for the period** (see Goal): nothing in 9–11 px fits left of the CTA for DE, and going below 9 px is not legible.

### Problem shape

`{ field: string, reason: 'overflow' | 'limits', size: number | null }`, e.g. `{ field: 'headline', reason: 'overflow', size: 12 }`.

## Test plan

Run with `npm test` (`node --test`).

**`test/fit.test.js` (new)** — loads `fit.js` into an empty `vm` context.
- Loads as a classic script; adds only `fitSize` and `fitAll`; keeps existing `Banner` properties; no ES2015 syntax.
- `fitSize`: fits at max (one call, `size` max); shrinks (calls 16, 15, 14, 13 → 13, tries 4); cannot fit (calls down to and including min, `fits: false`, `size` min); `min === max`; step not dividing the range ends exactly at min; decimal steps are rounded; default step 1; never calls below min; last call equals the result; frozen `limits` not mutated; `TypeError`s naming each bad argument; `fitsAt` errors propagate.
- `fitAll`: with fake elements in the real shape (`style.fontSize` a `'NNpx'` string, numeric `offsetWidth`/`clientWidth`/`scrollWidth`/`clientHeight`/`scrollHeight`, where `scrollWidth`/`scrollHeight` follow the current `style.fontSize` and are never smaller than the client size, and 0 for every size while hidden; `getBoundingClientRect` throws): fits keeps max; long text shrinks; cannot fit is set to min and reported; hidden and zero-width elements are skipped untouched; bad or missing limits are reported as `limits` and untouched; `data-fit-step` honoured; `field` from `data-text`, then `class`; problems in document order; only `[data-fit-max]` queried; returns a new array each time; a bad root is a `TypeError`; reads `Banner.fitSize` at call time.

**`test/layout.test.js` (changed)**
- `SCRIPTS` gains `'fit.js'` after `'bind.js'` (the existing script-order test; the existing "every local src and href resolves" test also counts `SCRIPTS`, so it needs `fit.js` to exist).
- New: headline, price and period (and only they) carry `data-fit-min`/`data-fit-max` with the values above, numbers with 0 < min < max; no `data-fit-step`.
- New: each fitted element's `data-fit-max` equals its `font-size` in `size.css`.
- New: `size.css` `.headline` has `height: 37px` and no `max-height` or `overflow`; `.period` and `.price` boxes as specified (`left` and `right` both set).
- New: `banner.css` has `.banner [data-fit-max] { overflow: hidden }`; `.price` and `.period` are `white-space: nowrap` with line-heights 1.15 and 1.2.
- New: `fit.js` names no size (`300`, `250`, `300x250`) and no class of a banner element.

**`test/main.test.js` (changed)**
- `SCRIPTS` gains `'fit.js'` after `'bind.js'`.
- The fake element gains layout properties in the browser's shape: `offsetWidth`, `clientWidth`, `scrollWidth`, `clientHeight`, `scrollHeight` (numbers, all 0 while `hidden`), a `measure` hook a test can replace to make text overflow, and a `style` whose `fontSize` setter records each write (value, the element's text at that moment and whether `#banner` was already `is-ready`). By default text fits.
- New: EN, DE and HU: headline, price and period end at their `data-fit-max` size, set after binding (text already present) and before `is-ready`; `Banner.fitProblems` is `[]`.
- New: `?row=broken`: the hidden price's `style.fontSize` is never written, headline and period are fitted, `fitProblems` is `[]`.
- New: a headline that never fits ends at 12 px, `Banner.fitProblems` is `[{ field: 'headline', reason: 'overflow', size: 12 }]`, `console.warn` is called once with `'Vela Air banner: text does not fit'` and that array, and the banner is still revealed, exits and animates.
- New: no `console.warn` for fitting when everything fits; no throw when `console` is undefined and text overflows.
- New: `main.js` calls `Banner.fitAll(root)` between `bindOffer` and `attachExit` (source order check).

State when this spec was written: `npm test` gives 301 pass, 77 fail; every failure is the missing `src/shared/fit.js` or the missing markup/CSS changes above. The tests were checked against a throwaway prototype of this design in a scratch copy of the repo (not committed): all pass, and the prototype served in Chrome showed the measured results in Behavior §4 with `Banner.fitProblems` `[]`.

**Unchanged and must still pass:** `build.test.js` (the build copies every shared file dynamically; `fit.js` is picked up with no test change), `serve.test.js`, `animate.test.js`, `bind.test.js`, and every other existing test. The existing layout test "stylesheets never hide an element by opacity" and "nothing the feed provides is hard-coded" must keep passing.

## Acceptance criteria

- [ ] `npm test` passes, including the new and changed tests above, with no edits to the test files.
- [ ] `npm run build` succeeds and `dist/300x250/fit.js` exists.
- [ ] By eye in Chrome, `npm run dev`, wait ~2.5 s (Enabler local mode) on each of:
  - `http://localhost:8080/300x250/?row=de` — headline on two lines at full size; "Reisezeitraum Januar bis März 2027" on its own line under the headline, nothing under or behind "Jetzt buchen"; "ab 49 €" bottom-left beside the CTA, its "€" and descenders not cut.
  - `http://localhost:8080/300x250/?row=hu` — "Gyönyörű Lisszabon egy rövid repülőútra" with its accents not cut at the top; "Utazás január–március 2027"; "19 990 Ft-tól" fully visible left of "Foglalj most".
  - `http://localhost:8080/300x250/?row=en` — unchanged look apart from the period's new position; the "Last seats" badge still in the scene's corner.
  - `http://localhost:8080/300x250/?row=broken` — no price, nothing empty where it was that looks broken, period and headline at full size.
  - On each, in the console: `Banner.fitProblems` is `[]`, no "text does not fit" warning, and for `.headline`, `.price`, `.period` (visible ones) `scrollWidth <= clientWidth && scrollHeight <= clientHeight`.
- [ ] By eye, stress: on `?row=de`, run `Banner.fitAll(document.getElementById('banner'))` after setting the headline's text to a three-line sentence: the headline shrinks; with a much longer one, the call returns a `headline` `overflow` problem at 12.
- [ ] The animation still plays the three frames with the fitted sizes (no size jump when the price and period slide in).
