# 1. Phone layout: banner first

Status: done

## Goal

On phones (600 px and narrower) the banner stage shows above the controls, so a tap on a city or size changes something already on screen. Today, at 375x800 on the built site, the banner starts 884 px down, below the first screen, under the header and every group of controls. This is a CSS-only change inside the existing `@media (max-width: 600px)` block of `demo/demo.css`. Carried over from milestone 3's check (feature 9, open question 1).

## Non-goals

- Changing the DOM order of `demo/index.html`. The controls stay before the stage in the markup, so the tab order (controls, then banner) and the existing test at `test/demo.test.js` (`controls come before the banner in focus order`) are unchanged. Only the visual order changes on phones.
- Any change above 600 px. The desktop and tablet layouts stay exactly as they are.
- Making the stage sticky, collapsing the controls, or moving the status line next to the banner.
- The 36 px buttons between 600 and 900 px, and the small 728x90 text on phones (both in `docs/backlog.md`).
- Any JS change. `Demo` measures the stage's content width for the scale, and that width is the same in the new layout (measured below).

## Measured (built site, 2026-12-07, headless Chrome 158)

`node build/build.js <scratch>/base`, served by `python3 -m http.server` on a free port, one tab, `Emulation.setDeviceMetricsOverride` (2x, `mobile: true` up to 600 px). The fixes were injected as a `<style>` appended to `<head>`, which has the same effect as adding them at the end of the media block. "Banner top" is the top of `#banner-frame`.

| 375x800 | Banner top | Stage | Controls | Problems | Feed row |
|---|---|---|---|---|---|
| Now | 884 | 859–1159 | 218–843 | 1175–1362 | 1378–1610 |
| The proposed two rules | 243 | 218–518 | 534–1159 | **1191**–1378 | 1394–1626 |
| The two rules + `.controls { margin-bottom: 0 }` | 243 | 218–518 | 534–1159 | 1175–1362 | 1378–1610 |

(Problems and feed-row figures re-measured at the check, same day: the first measurement gave a shorter problem list, 1175–1339, and the feed row at 1355. The 16 px gaps and the "same y positions as now" result are unchanged.)

- The proposed two rules alone leave a 32 px gap between the controls and the problem list: in a flex container the controls' 16 px bottom margin and the problem list's 16 px top margin add up instead of collapsing. Zeroing the controls' bottom margin inside the phone query puts everything below the stage back at exactly the old y positions.
- 320x640: banner stage 933 → 242. 600x900: 527 → 141. 601x900 and 1280x900: identical to now, to the pixel, for all four sections.
- `scrollWidth` equals the viewport width at every size (375, 320, 600, 601, 1280): nothing scrolls sideways.
- At 375 with `?broken=1&size=728x90`, after 13 s the banner reached `banner no-image is-ready` with the wrapper at 325 px wide (scale 0.446, as before), and the stage at 218–308.
- The first three focusable controls are London, Berlin, Budapest before and after: tab order is unchanged.

## Behavior

At viewport widths up to and including 600 px:
- `<main>`'s sections show in this visual order, stacked in one column: stage, controls, problem list, feed row.
- There are 16 px between each pair of shown sections (stage/controls, controls/problems, problems/feed).

From 601 px up: the order is the DOM order (controls, stage, problems, feed row), with the same 16 px gaps, and every computed style is as today.

At all widths: the DOM order of `<main>`'s sections is unchanged, so keyboard focus still goes through the controls before reaching the banner.

## Design

One file: `demo/demo.css`, inside the existing `@media (max-width: 600px)` block. No new media query.

```css
@media (max-width: 600px) {
  .page-main {
    display: flex;
    flex-direction: column;
  }

  /* existing .page-header rule */

  .stage {
    order: -1;
    margin-bottom: 16px;
    padding: 24px 8px;
  }

  .controls {
    gap: 12px 16px;
    margin-bottom: 0;
  }

  /* existing tap-size rule */
}
```

- **Flex column on `.page-main`** so `order` applies. Its children stretch to the full width, same as block flow, so the stage's content width (which `Demo.contentWidth` measures for the scale) does not change.
- **`order: -1` on `.stage` only.** The other sections keep `order: 0` and so their DOM order. Only the stage gets an `order`, so a later section added to `<main>` lands after the feed row, as in the DOM.
- **`margin-bottom: 16px` on the stage** gives the 16 px the controls' bottom margin gave before, now between stage and controls.
- **`margin-bottom: 0` on `.controls`** because flex items' margins do not collapse; without it the controls/problems gap is 32 px.
- `order` changes only the visual order, which is the accepted trade here: on a phone the banner is the thing to look at, the controls are the thing to tap, and a keyboard user still reaches the controls first.

## Test plan

`test/demo-phone-order.test.js` (new) reads `demo/demo.css` through a small model of a browser: the cascade (top-level rules plus `@media (max-width|min-width: Npx)` blocks, later rules winning), `order` applying only to the children of a flex or grid container (stable, reversed by `column-reverse`, a row flex is not "stacked"), and vertical margins collapsing in block flow but adding up in flex or grid. It reads `<main>`'s sections from `demo/index.html`.

- `<main>`'s sections in DOM order are controls, stage, problems, feed row (tab order).
- At 320, 375, 414 and 600 px the visual order is stage, controls, problems, feed row, stacked.
- At 601, 768 and 1280 px it is controls, stage, problems, feed row.
- Every gap is 16 px at every width above.
- Outside the media query: no `order`, `.page-main` has no `display` or `flex-direction`, the controls keep a 16 px bottom margin and the stage has no vertical margin.
- `demo.css` has exactly one `@media` block, `(max-width: 600px)`, and only `.stage` has an `order` in it.
- The model's own parsing: the 600/601 boundary and the `margin` shorthand.

Two fail now (phone order, only-the-stage-gets-an-order); the gap test passes now and fails if only the two proposed rules are added (32 px). Checked against a scratch copy of `demo.css` with the design applied: all 7 pass.

## Acceptance criteria

- [ ] `npm test` passes: 799 tests (792 before plus 7 new), 0 failing, with no test file edited.
- [ ] The diff touches only `demo/demo.css`, and only inside the `@media (max-width: 600px)` block.
- [ ] By eye on the built site: `npm run build`, then serve `dist/` with `python3 -m http.server <port> --bind 127.0.0.1` on a free port (not 8000 or 8081). In headless Chrome, one tab, at 375x800 (2x, mobile), open `http://127.0.0.1:<port>/`: the top of `#banner-frame` is 243 px (within the first 800 px), the problem list starts at 1175 and the feed row at 1378 (both the same as before the change), and `document.documentElement.scrollWidth` is 375. Then `/?broken=1&size=728x90`, wait 13 s: the banner's root has class `is-ready` and the stage is above the controls.
- [ ] Same page at 1280x900: stage at 340–656, controls at 129–324, problems at 672 (unchanged from now).
- [ ] Tab from the top of the page at 375 px: the first focused control is the London button, not the banner.
