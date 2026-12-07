# 5. Spec metadata: ad.size and 1px border

Status: done

Milestone 4, feature 5. See [README](README.md#5-spec-metadata-adsize-and-1px-border) and [plan.md](../../plan.md#4-package-and-publish) ("`ad.size` meta tag and a 1px border on every size").

## Goal

Google Studio / Display & Video 360 expect two things from an HTML5 creative that the banner does not have yet:

1. `<meta name="ad.size" content="width=W,height=H">` in the `<head>` of each size's page.
2. A visible 1px border on the banner, drawn inside the ad's box (the creative stays exactly W×H).

Both are added without changing any element's position, the fitting, the click-anywhere exit or the preload reveal.

## Non-goals

- No change to any JavaScript in `src/shared/`, to `build/`, `demo/`, `dev/` or to any `size.css`.
- No change to `dev/overflow-check.js` (see "Overflow check" below for why).
- The border colour is not read from the feed and is not configurable per row or size.
- No backup images (feature 6) and no validator run (feature 8).
- No border on the demo page's frame around the banner; `demo/` is untouched.

## Behavior

### ad.size meta

- Each `src/sizes/<W>x<H>/index.html` has exactly one line, hand-written, directly after `<meta charset="utf-8">` and before `<title>`, with the same two-space indent as its neighbours:

  ```html
  <meta name="ad.size" content="width=300,height=250">
  ```

  - 300x250: `width=300,height=250`
  - 728x90: `width=728,height=90`
  - 300x600: `width=300,height=600`
- Exact form: double quotes, no spaces inside `content`, no self-closing slash (matches the charset meta's style).
- The build copies `index.html` byte for byte (unchanged), so every built `dist/<size>/index.html` carries the same line.
- The size folders still differ only by size-specific values: `test/layout.test.js`'s "markup equals 300x250's" test now also blanks the ad.size `content` (already changed by the planner).

### 1px border

Added to `src/shared/banner.css`, as its own rule after the `.banner` rule:

```css
/* Studio asks for a visible 1px border. An overlay draws it inside the banner's box,
   above every element, so nothing moves and clicks fall through to the banner. */
.banner::after {
  content: "";
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  border: 1px solid #b2b2b2;
  pointer-events: none;
}
```

- The overlay is exactly the banner's box: `.banner` is already `position: relative; overflow: hidden`, and `*::after { box-sizing: border-box }` keeps the 1px border inside the overlay's box. The banner stays 300×250 / 728×90 / 300×600.
- `.banner` itself gets no `border`, `outline`, `padding`, `margin` or `box-shadow`, in `banner.css` or any `size.css`.
- The overlay sets no `visibility`, `display` or `opacity`: it inherits `visibility: hidden` from `.banner` until `.is-ready`, so the preload reveal shows banner and border together.
- `pointer-events: none`: a click on the edge reaches whatever is underneath, and bubbles to `#banner`, so `Banner.attachExit`'s listener still fires.
- `z-index: 1` puts it above every element. No other rule in `banner.css` or any `size.css` has a `z-index` (and the test fails if one ever reaches 1 or more).
- It paints over the outermost 1px of the scene image (intended: the border frames the creative). No text element is placed within 1px of an edge (closest today: 8px), so it never covers copy.
- Still the only pseudo-element rule and the only `content` in the stylesheets apart from the existing `*, *::before, *::after` box-sizing rule.

### Border colour: `#b2b2b2`, opaque

- The banner's background always comes from the feed's `Background_Color`, and `validate.js` accepts only colours with relative luminance at most 0.183 (white text at 4.5:1); anything else falls back to `#1C2B36`. So the inside of the banner is always dark, and the page around it is usually white.
- A dark or semi-transparent border would vanish into the dark backgrounds the feed uses (`#0B3D5C`, `#6B1E3A`, `#1E4D3A`, default `#1C2B36`). A fixed, opaque light-mid grey is visible against both sides.
- `#b2b2b2` (luminance ≈ 0.445) gives about 2.1:1 against white, 2.1:1 against the lightest background `validate.js` can let through, and 4.5:1 or more against every colour the feed uses today.
- Why a feed colour change cannot hide it: the colour is a literal opaque hex in `banner.css` (no alpha, no `var()`, no `currentColor`), so the feed's colour never mixes into it; and `validate.js` keeps every usable background in a luminance range the grey stays clear of. A test re-checks the cap is still 0.183 and the contrast against that cap, white and the feed's colours.

### Overflow check

- `dev/overflow-check.js` is unchanged. `DevCheck.findOverflow` walks `root.children`; a pseudo-element is not a child, so the overlay is never measured or reported as an overlap. It measures elements against the banner's full box (`getBoundingClientRect` of `#banner`), which is right because the border takes no layout space: no element's box, clientWidth or scrollWidth changes.
- `/dev/check.html` still reports `Done: 12 combinations, 0 with problems.`

## Design

| File | Change |
| --- | --- |
| `src/sizes/300x250/index.html`, `src/sizes/728x90/index.html`, `src/sizes/300x600/index.html` | One `ad.size` meta line each, after the charset meta. |
| `src/shared/banner.css` | The `.banner::after` rule above, with its comment, placed right after the `.banner` rule. |
| `test/spec-metadata.test.js` | New (planner wrote it). |
| `test/layout.test.js` | `sharedMarkup` also blanks the ad.size `content` (planner changed it). |

Decisions:

- **`::after` overlay, not `border` on `.banner`.** A border on `.banner` (even with `border-box`) moves the containing block of every absolutely positioned child in by 1px and shrinks it by 2px: right/bottom-anchored elements shift and the full-width scene pokes 2px past the box, which the overflow check would flag as `outside-banner`. The overlay changes no layout.
- **Not `outline` + `outline-offset: -1px` on `.banner`.** Outlines can be painted under children that form their own stacking context (GSAP transforms do), so the edge could disappear under the scene mid-animation. The overlay's paint order is explicit (`z-index`).
- **`top/right/bottom/left: 0`, not `inset: 0`.** Same effect, works in older embedded browsers. The test accepts either.
- **Hand-written meta per size, not generated by the build.** The build copies files byte for byte and the sizes' pages are the source of truth; a generated line would be the build's first rewrite of a file.

## Test plan

`test/spec-metadata.test.js` (21 tests; 15 fail before the change):

- Per size: exactly one `ad.size` meta in `<head>` with the folder's dimensions; it comes right after the charset meta, before `<title>` and the stylesheets; a real `buildSize` copy carries it.
- `banner.css` has a `.banner::after` rule: `content: ""`, `position: absolute`, all four offsets 0 (or `inset: 0`), no width/height/margin/padding/transform; one `border` shorthand of `1px solid <hex>`; `*::after` still sets `border-box`; `pointer-events: none`; a positive `z-index` above every other rule's; no visibility/display/opacity of its own.
- The colour is a 3- or 6-digit hex and `banner.css` has no `var()` or `currentColor`; contrast ≥ 2:1 against white, black and luminance 0.183, ≥ 3:1 against every usable `Background_Color` in `feed.js` and `validate.js`'s default; `validate.js` still has `MAX_LUMINANCE = 0.183`.
- No `border`/`outline`/`padding`/`margin`/`box-shadow` on `.banner` in any stylesheet; `.banner` keeps `position: relative` and `overflow: hidden`.
- No other pseudo-element rule or `content`.
- Per size: every `top/right/bottom/left` in `size.css` other than `.banner` and `.scene` is a px value of at least 2.

`test/layout.test.js`: "every size's markup equals 300x250's apart from its title, ad.size content and fit values" (still passes before and after).

A throwaway prototype of exactly this spec (2026-12-07, scratch copy) passed every test.

## Acceptance criteria

- [ ] `npm test` passes: 875 tests, 0 failing (854 before + 21 new).
- [ ] No test file edited by the executor.
- [ ] `git diff --stat` touches only the three `index.html` files and `src/shared/banner.css` (plus this spec's status and the README status line when checked).
- [ ] `npm run build` passes and prints three weights, each still under 150 000 bytes (the change adds a few hundred bytes).
- [ ] Combination check: `npm run dev` (port 8080), open http://localhost:8080/dev/check.html in a front tab (headless Chrome is fine, one tab, wait until `body[data-done]`, about 12 × 13 s): status reads `Done: 12 combinations, 0 with problems.`
- [ ] By eye in headless Chrome, on the built site: `npm run build`, serve `dist/` with `python3 -m http.server <port> --bind 127.0.0.1` on a free port (never 8000 or 8081). One tab at a time, viewport larger than the banner on a white page. For each of the 9 combinations, `http://127.0.0.1:<port>/<size>/?row=<en|de|hu>` for size in 300x250, 728x90, 300x600, wait about 13 s, then:
  - a screenshot shows a 1px grey line on all four edges, over the scene at the top (and left for 728x90) and over the dark background elsewhere;
  - `getComputedStyle(document.getElementById('banner'), '::after').borderTopWidth === '1px'` (and the same for the other three sides), and `getComputedStyle(…, '::after').pointerEvents === 'none'`;
  - `document.getElementById('banner').getBoundingClientRect()` is exactly W×H (300×250, 728×90 or 300×600);
  - `document.getElementById('banner').classList.contains('is-ready')`;
  - `document.querySelector('meta[name="ad.size"]').content === 'width=W,height=H'`.
- [ ] Click-through: on one size (300x250, `?row=en`), `document.elementFromPoint(0, 0)` and `elementFromPoint(W-1, H-1)` return `#banner` or an element inside it (a pseudo-element is never returned; with `pointer-events: none` the hit goes to what is underneath), and a click there calls the exit (in local mode, Enabler logs the exit or opens the row's Exit URL).
