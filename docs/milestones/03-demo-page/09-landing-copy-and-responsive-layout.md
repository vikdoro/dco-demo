# 9. Landing copy and responsive layout

Status: done

## Goal

A reviewer gets the point in ten seconds, and the page works on a phone. The header gets a headline and a one-line explanation that says what the demo is and that the viewer-location switch stands in for the ad server picking the feed row. On narrow screens the banner keeps its true size inside its iframe and is scaled down with a CSS transform. Nothing scrolls sideways, the controls wrap, and taps are at least 44 px high.

The feature has two parts, so they can be cut separately (milestone cut line: download links first, then the phone layout):

- **Part 1, landing copy**: `demo/index.html` header text only.
- **Part 2, phone layout**: the `#banner-fit` wrapper, `Demo.MIN_SCALE`/`scaleFor`/`contentWidth`/`createFit`, the `Demo.start` wiring, and the CSS (wrapper, transform, stage, `@media (max-width: 600px)`, the sticky caption).

## Non-goals

- The "tested only in Enabler's local mode" disclaimer. That goes in milestone 4's README.
- Reordering the page on phones. The controls stay before the banner in DOM and visual order (focus order, feature 3). See open question 1.
- `prefers-reduced-motion`, `ResizeObserver`, debouncing, `requestAnimationFrame`.
- Any change to the banners (`src/`), the controller, the feed table, the problem list or the downloads in JS.
- A no-JS scaled layout. Without JS the wrapper gets no properties: it sizes to the unscaled iframe, and the stage scrolls sideways if it has to.

## Measured (prototype of exactly this spec, 2026-12-06, headless Chrome 158, Node 26.14)

A scratch copy of the repo with this spec implemented (it passes all 188 tests in `test/demo.test.js`), built with `node build/build.js <scratch>/site/base` and served by `python3 -m http.server`. One tab, `Emulation.setDeviceMetricsOverride` (2x; `mobile` and touch emulation below 700 px).

| Viewport | Stage content width | 300x250 | 728x90 | 300x600 | `scrollWidth` | Smallest tap |
|---|---|---|---|---|---|---|
| 320 | 286 − 8 − 8 = 270 | 0.9 (270×225) | 0.37 (269.4×33.3) | 0.9 (270×540) | 320 | 44 px |
| 375 | 341 − 16 = 325 | 1 | 0.446 (324.7×40.1) | 1 | 375 | 44 px |
| 414 | 380 − 16 = 364 | 1 | 0.5 (364×45) | 1 | 414 | 44 px |
| 768 | 734 − 32 = 702 | 1 | 0.964 (701.8×86.8) | 1 | 768 | 36 px (desktop rule) |
| 1280 | 926 − 32 = 894 | 1 | 1 (728×90) | 1 | 1280 | 36 px |

- The wrapper's box matched the scaled iframe's box exactly at every width and size (left, width, height), so the problem list and the feed table flow right under it.
- No control is off screen at any width.
- **Banner inside the transform**: at 320/375 and 1280, Budapest in each size reached `banner is-ready` with `Banner.fitProblems` `[]`. Its inner window stays the true size (`innerWidth`/`innerHeight` 728×90, 300×600, 300×250), so the text fitter is unaffected by the scale.
- **Clicks**: a mouse click in the middle of the scaled banner called `Enabler.exitOverride` with the row's URL. A mouse click 5 px right of or 10 px below the scaled box hit the stage, not the iframe (`elementFromPoint` agrees). A touch tap 5 px outside also exited, but that is Chrome's touch adjustment snapping to the nearest clickable target, not the transform.
- **Replay**: a tap on Replay called `Banner.replay` once at each width.
- **Resize without reload**: 1280 → 375 → 768 gave scales 1 → 0.446 → 0.964. Then a 300x250 click gave width 300, height 250, scale 1.
- **Caption**: with `position: sticky; left: 0; width: fit-content` the caption is 193 px wide and stays at x = 17 after `scrollLeft = 400`. Without `width: fit-content` it is as wide as the table (1206 px) and scrolls away, so sticky alone does not work. `display: block` also sticks, but it is ruled out because it stops being a table caption. With `fit-content` the AX tree still names the table "Feed row the banner shows".
- **Phone height**: at 375 × 800 the banner starts 884 px down, just below the first screen, under the header and four groups of controls. Stacking the groups in one column (tried first) put it at 908. See open question 1.

Screenshots of the prototype (375 px, 728x90; 1280 px, Berlin 728x90) are in the scratch folder named in the reply. They aren't part of the repo.

## Behavior

### Part 1: landing copy

The header in `demo/index.html` becomes exactly:

```html
  <header class="page-header">
    <h1>One banner template, every market and size</h1>
    <p>A dynamic HTML5 banner for a made-up airline, built to Google Studio conventions. It reads its copy, image and link from a feed row, which the ad server picks for each viewer; here the viewer-location switch does that.</p>
  </header>
```

The tests pin the shape, not the exact words, so wording tweaks are fine within these rules:
- an `h1` then a `p`, plain text, nothing else in the header;
- headline 10–60 characters, no dashes or `!`, and not the old "Vela Air dynamic banner";
- the paragraph is at most 240 characters and at most two sentences, and contains `banner`, `Google Studio`, `feed row`, `ad server` and `viewer-location switch`;
- no em or en dashes, and nothing about local mode, Enabler or testing.

These stay unchanged: `<title>Vela Air dynamic banner demo</title>`, one `h1` on the page, the h1 → h2 order, and the feed note. The paragraph keeps the `.page-header p` rule, so it is 1rem (16 px).

The headline doesn't name the brand. The made-up airline is named in the banner itself, and the paragraph says it's made up.

### Part 2: phone layout

**Markup.** The stage becomes:

```html
    <section class="stage" aria-label="Banner preview">
      <div id="banner-fit" class="banner-fit">
        <iframe id="banner-frame" class="banner-frame" title="Vela Air banner preview" src="300x250/?row=en" width="300" height="250"></iframe>
      </div>
    </section>
```

The iframe element is byte-for-byte as before. The controller already replaces the iframe through `frame.parentNode.replaceChild`, so each new iframe lands in the wrapper and the wrapper itself is never replaced.

**`Demo.MIN_SCALE = 0.25`.** This is the floor. A 728 px banner only reaches it when less than 182 px is available, which means a viewport of about 230 px. Below the floor the banner stays at 0.25, and the stage, not the page, scrolls sideways. A banner shrunk past a quarter is unreadable anyway, and scrolling inside the stage keeps the page itself from scrolling sideways.

**`Demo.scaleFor(available, bannerWidth)`** is pure:
- returns `1` unless `available` and `bannerWidth` are both of type `number`, `available > 0`, `bannerWidth > 0` and `bannerWidth` is finite. No coercion: `'300'` gives 1. This covers NaN, 0, negatives, ±Infinity and a missing width, so a failed measurement shows the banner at its true size;
- returns `1` when `available >= bannerWidth` (this includes `Infinity`);
- otherwise returns `Math.floor(available * 1000 / bannerWidth) / 1000`, raised to `MIN_SCALE` when it is lower.

The result is always in [0.25, 1] and a multiple of 0.001, so it is never NaN, 0 or above 1. It is floored, not rounded, so `scale * bannerWidth <= available`: the scaled banner never overflows and causes a sideways scroll. Multiplying before dividing keeps the floor exact, for example `scaleFor(290, 1000) === 0.29`. Three decimals give at most 0.73 px error on a 728 px banner, and the custom property stays short (`0.446`).

**`Demo.contentWidth(clientWidth, paddingLeft, paddingRight)`** is pure. It returns `clientWidth − parseFloat(paddingLeft) − parseFloat(paddingRight)` when `clientWidth` is a finite number and both paddings are strings matching `/^\d+(\.\d+)?px$/`, the shape `getComputedStyle` gives. Anything else gives `NaN`. A negative result is returned as is (`scaleFor` reads it as unknown).

**`Demo.createFit(env)`**, with `env = { document, measure }`:
- It gets `#banner-fit` through `env.document.getElementById`. If it's missing, it throws a `TypeError` whose message names `banner-fit`, the same pattern as the other `create*` functions.
- It returns `{ apply(size), refresh() }` and keeps the last valid dimensions privately. It starts with none.
- `apply(size)`: when `Demo.sizeDimensions(size)` is not null, it remembers those dimensions. In every case it then returns `refresh()`, so an invalid size re-fits the last valid one, and gives `null` when there is none.
- `refresh()`: with no remembered dimensions it returns `null` and neither measures nor writes. Otherwise:
  1. `available = env.measure(wrapper.parentNode)`, the stage. If `measure` throws, `available` is NaN.
  2. `s = Demo.scaleFor(available, width)`.
  3. Write exactly three properties, in this order: `wrapper.style.setProperty('--banner-width', String(width))`, then `('--banner-height', String(height))`, then `('--banner-scale', String(s))`.
  4. Return `s`.
- It writes nothing on the iframe and reads no global.

**`Demo.start`** (still the only code that reads globals, at call time):
- Reads `getComputedStyle` and `addEventListener` only when `typeof … === 'function'`. The existing start tests run without them and must still pass.
- Creates `fit = Demo.createFit({ document, measure })`. `measure(el)` returns `NaN` without `getComputedStyle`. Otherwise it returns `Demo.contentWidth(el.clientWidth, cs.paddingLeft, cs.paddingRight)` with `cs = getComputedStyle(el)`.
- When `addEventListener` exists, registers `resize` and `orientationchange` listeners that each call `fit.refresh()`. Each listener is called as the plain global function, like the timer wrappers, and there is no debounce: a refresh is one layout read and three property writes.
- In `onFrame(frame, state)`, calls `fit.apply(state.size)` first, then the existing `table.watch(frame)` and `problems.watch(frame, state)`. This fits the landing iframe and every replacement, including a replay that reloads. A replay in place keeps the frame, so the fit stays as it was.
- Order of creation: feed table, problem list, downloads, fit, then the controller.
- Adds no globals.

**The style-write exception.** Until now there have been no style writes from JS (specs 4–8). This feature allows exactly one kind: `<el>.style.setProperty('--banner-width' | '--banner-height' | '--banner-scale', …)` with the name as a string literal, and only in `createFit`. The alternatives were weighed:
- `data-scale` steps with fixed CSS rules can't size the wrapper. Its width and height need the banner's dimensions, and those come from the manifest, so CSS can't know them in advance.
- `setAttribute('style', …)` writes the whole attribute and is harder to scope.
- Container-query units can't turn a length ratio into a unitless scale portably.

Custom properties keep every real declaration in `demo.css`. A test pins the exception: each `.style` in the code is `.style.setProperty('--banner-…'`, and there is no `cssText`, `setAttribute('style'`, `dataset`, `classList` or `innerHTML`. `index.html` keeps no `style=` attribute.

**CSS** (`demo/demo.css`, one declaration per line, file style):

```css
.stage {
  display: flex;
  align-items: center;
  overflow-x: auto;          /* new; justify-content: center removed */
  padding: 32px 16px;
  background: var(--stage);
  border: 1px solid var(--line);
  border-radius: 8px;
}

.banner-fit {
  flex: none;
  margin: 0 auto;
  width: calc(var(--banner-width) * var(--banner-scale) * 1px);
  height: calc(var(--banner-height) * var(--banner-scale) * 1px);
  overflow: hidden;
}

.banner-frame {
  display: block;
  border: 0;
  max-width: none;
  transform: scale(var(--banner-scale, 1));
  transform-origin: 0 0;
}

.feed-table caption {
  position: sticky;
  left: 0;
  width: fit-content;
  padding: 8px 10px;
  text-align: left;
  font-weight: 600;
}

@media (max-width: 600px) {
  .page-header {
    padding-top: 20px;
  }

  .stage {
    padding: 24px 8px;
  }

  .controls {
    gap: 12px 16px;
  }

  .switch-button,
  .replay-button,
  .download-link {
    min-height: 44px;
  }
}
```

Notes:
- **Centring.** The `.stage` change drops `justify-content: center`, and the wrapper centres itself with `margin: 0 auto`. Auto margins collapse to 0 when the item is wider than the stage, so below the floor (and without JS) the banner's left edge can still be scrolled to. `justify-content: center` would cut it off.
- **No-JS fallback.** Without the properties, the wrapper's `calc()` is invalid at computed-value time, so `width` and `height` fall back to `auto` (the iframe's own size), and the transform falls back to `scale(1)`.
- **Phone rules.**
  - The controls keep `flex-wrap` (no column), because groups that fit side by side use less height.
  - 44 px follows Apple's guidance and WCAG 2.5.5.
  - Below 600 px the stage gutter narrows to 8 px, so a phone gets 16 px more banner width (0.446 instead of 0.424 at 375).
  - The desktop rules keep their 36 px buttons.
- **The caption.** This fixes the cosmetic finding from the feature 4 check (the caption scrolled out of view).
- Don't use the banned words (`gsap`, `Enabler.js`, `2mdn.net`, `TweenMax`, `TweenLite`, `setDevDynamicContent`, `devDynamicContent`) anywhere in `demo/`, comments included.

## Design

Files:
- `demo/index.html`: the header text (part 1) and the wrapper (part 2).
- `demo/demo.css`: the rules above (part 2).
- `demo/demo.js`: `Demo.MIN_SCALE` with the other tables, then `scaleFor`, `contentWidth` and `createFit` inside the IIFE before `Demo.start`, plus the `Demo.start` wiring (part 2).
  - Keep it ES5: no `let`, `const`, arrows, template literals, spread or `?.`.
  - Keep the IIFE style, and keep `Demo` as the only global.
  - Use relative links only.
  - Add header-comment lines for `MIN_SCALE`, `scaleFor`, `contentWidth`, `createFit`, the style-write exception, and the `start` wiring (fit, resize/orientationchange).
- The controller is unchanged. `onFrame` is the extension point.

Key decisions (reasons above):
- Transform-scale a true-size iframe inside a wrapper that takes the scaled box. Shrinking the iframe instead would change the banner's own layout and fit.
- Floor to 0.001, with a floor of 0.25 and stage scrolling below it.
- Measure the stage's content box (clientWidth minus computed padding) in `Demo.start`, and keep the arithmetic in a pure function.
- Use `resize` and `orientationchange`, with no debounce.
- Allow one narrow, tested exception for custom-property writes.
- Make the caption sticky with `fit-content` and keep the markup.

## Test plan

All tests are in `test/demo.test.js`, at the end, under `// --- landing copy and responsive layout (milestone 3, feature 9)`.

**Part 1, landing copy** (cut with part 1 only):
- `landing copy: the header has one h1 headline and one short paragraph, and nothing else`
- `landing copy: the paragraph says what the demo is and that the location switch stands in for the ad server`
- `landing copy: one h1 on the page, h2 below it; the title and the feed note stay` (a guard; passes now)
- `landing copy: the paragraph is body text, at least 16 px (1rem)` (a guard; passes now)

**Part 2, phone layout** (`// --- part 2: phone layout ---` onward):
- `phone layout: the iframe sits, unchanged, in a #banner-fit wrapper…`
- `phone layout: demo.css scales the iframe from the three custom properties…`
- `phone layout: up to 600 px wide, taps are at least 44 px high…`
- `phone layout: the feed table caption stays in view…`
- `Demo.MIN_SCALE is 0.25`
- `Demo.scaleFor`: three tests: the measured values; the bounds and floor property over 1–1100 px × four widths; hostile input
- `Demo.contentWidth: …`
- `Demo.createFit`: apply writes and measures the stage; each switch's new iframe is fitted; refresh; an invalid size; a measure that throws or gives no number; missing `#banner-fit`; reads only env
- `demo/demo.js: the only style writes are style.setProperty of the three --banner- properties`
- `Demo.start`: fits the landing banner; re-fits on resize, orientationchange and switches with no new globals; starts without `getComputedStyle`/`addEventListener`

**Existing test code changed (part 2):**
- The fake DOM's `FakeElement` gains a `style` (a `FakeStyle` with `setProperty(name, value)`, which records calls, and `getPropertyValue`) and `clientWidth = 0`, the real shapes. No existing assertion depends on either.
- `assertFrame(...)` (used by about 14 controller tests) now expects the iframe's parent to have class `banner-fit` and its grandparent class `stage`. Before, it expected the parent to be the stage. Those controller tests fail now only because of the missing wrapper.

Nothing else changes. `build.test.js` (one iframe, `300x250/?row=en`, no `<style`), the feature 1 iframe-attribute test, the four-sections tests and the controls-before-iframe test all still hold.

**If part 2 is cut:**
- Revert the `FakeElement` and `assertFrame` changes and delete the part 2 tests.
- Fall back to `.banner-frame { flex: none; }` and `.stage { overflow-x: auto; }` without `justify-content: center`, so the 728x90 stops being squeezed: it scrolls inside the stage instead.

Run result now: `node --test test/demo.test.js` gives 188 tests, 152 pass, 36 fail. The 36 are the 22 new part 1 and part 2 tests that need the feature, and 14 controller tests via `assertFrame` (no wrapper yet). Two new guard tests pass already. The full suite at `HEAD` without the change: 764 pass.

## Acceptance criteria

- [ ] `npm test` passes, with no test edited. If the spec is wrong, stop and report.
- [ ] `demo/` has no banned word, `index.html` has no `style=`, and `demo.js` style writes are only the three `--banner-` `setProperty` calls.
- [ ] By eye (headless or normal Chrome, one tab, a free port; leave 8000, 8080 and 8081 alone):
  - Set up: `npm run build`, then `node build/build.js <scratch>/site/base`, then `python3 -m http.server 8790 --directory <scratch>/site`, then open `http://localhost:8790/base/`.
  - At 1280 px: the new headline and paragraph read well, and the 728x90 (`?size=728x90`) is at full size (wrapper 728×90, `--banner-scale` 1).
  - At 375 px with device emulation (mobile, touch):
    - for each of `?size=300x250`, `?size=300x600` and `?size=728x90`, `document.documentElement.scrollWidth` is 375;
    - the 728x90 wrapper is about 324.7×40.1 with scale 0.446;
    - every button and download link is at least 44 px high and on screen;
    - tapping a city, Broken row, Failing image, a size, a download link and Replay each works (Replay calls `Banner.replay`);
    - a tap in the middle of the scaled banner calls `Enabler.exitOverride` (wrap it in the frame to see the call);
    - to check that a click just outside the scaled box does not exit, use a mouse click (`Input.dispatchMouseEvent`), not a touch tap: Chrome's touch adjustment snaps a tap a few px outside onto the iframe;
    - after ~13 s the banner has played (`#banner.is-ready`, `Banner.fitProblems` `[]`).
  - At 320 px: `scrollWidth` 320, and the 300x250 scales to 0.9.
  - Resize a loaded `?size=728x90` page from 1280 to 375: the banner re-fits without a reload.
  - Scroll the feed table sideways at 375: the caption stays at the left.
- [ ] `Status:` set to `built` in the milestone README by the executor's check flow (not by this spec).

## Open questions

1. **The banner is below the first screen on a phone.** At 375 × 800 it starts at 884 px, under four control groups. A tight fix is to move the stage above the controls in the DOM, for every width. That changes the feature 3 test "controls come before the banner in focus order" and that spec's reasoning. CSS `order` only on phones would make visual and focus order disagree (WCAG 2.4.3), so it is not recommended. This spec keeps the order, and the cost is one scroll on a phone.
2. **Tap height of 44 px only below 600 px.** A tablet in landscape gets the 36 px desktop rule. `(pointer: coarse)` would follow the input type instead of the width, but it's harder to emulate reliably. Kept width-based.
