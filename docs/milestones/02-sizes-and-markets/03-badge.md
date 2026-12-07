# Badge

Status: done

Milestone 2, feature 3. See [README](README.md#3-badge), [plan.md](../../plan.md#2-sizes-and-markets) ("The optional `Badge` ("Last seats") is shown only when the row has one") and features [1](01-three-market-feed-and-scenes.md) and [2](02-row-selection.md).

## Goal

The feed's optional `Badge` field ("Last seats", only on the EN row) appears in the 300x250 as a small corner flag over the bottom-right of the scene. A row without a badge shows nothing: no empty box, no outline, no gap. The show/hide is a generic, attribute-driven part of `Banner.bindOffer` (`data-optional`), so bind.js stays free of badge-specific code and the later sizes (features 6, 7) get it by markup alone.

## Non-goals

- No change to `offer.js` (it already sets `offer.badge` only when the trimmed `Badge` is non-empty; the key is absent otherwise), `feed.js`, `row.js`, `main.js`, `startup.js`, `exit.js`, `preload.js`, `build/`.
- No feed validation (feature 4) and no text fitting (feature 5). A very long badge is cut by `max-width` + ellipsis, not fitted.
- Not fixing the known DE overflow: the DE price and period lines overflow their boxes by 1–2 px (existing CSS; feature 5 fixes it). The DE headline fits.
- No 728x90 / 300x600 badge (features 6, 7 place it in their own `size.css`).

## Behavior

### Binding (`src/shared/bind.js`)

A new boolean attribute, `data-optional`, on an element that also has `data-text`:

1. After `bindOffer` sets the element's text, it sets `el.hidden = (text === '')`. "Text" is exactly what the existing rule already writes: the offer value when it is a string, otherwise `''`. So an absent key, `''`, `null` or a non-string hides the element and clears its text; any non-empty string shows it (no trimming in bind; `offer.js` already trims).
2. It runs on every bind, so binding again toggles both ways.
3. Elements without `data-optional` never get a `hidden` write, whatever their value (an empty `data-text` element without it stays visible, as today).
4. `data-optional` on an element without `data-text` does nothing.
5. Detect the attribute with `el.getAttribute('data-optional') !== null` (the existing call; a boolean attribute's value is `''`). Write with the `hidden` property (real DOM: it reflects to the `hidden` attribute). No `classList`, no class names, no offer key names in bind.js.
6. Existing behavior is unchanged: the `querySelectorAll('[data-text], [data-src], [data-bg]')` selector already finds optional elements; ES5 only.

Update the file's header comment to mention `data-optional`.

### Markup (`src/sizes/300x250/index.html`)

One new element, directly after `<span class="logo">Vela Air</span>` and before the headline (after the scene, so it draws over it):

```html
<span class="badge" data-text="badge" data-optional hidden></span>
```

`hidden` in the markup means that before binding (and in any state where bind never ran) there is no box. The banner is `visibility: hidden` until `is-ready` anyway; bind runs before the reveal.

### Styles

`src/shared/banner.css` (size-neutral):

```css
.banner [hidden] {
  display: none;
}

.badge {
  background: #c8401f;      /* white text on it: 4.99:1 */
  border-radius: 3px;
  color: #fff;
  font-weight: 700;
  letter-spacing: 0.04em;
  overflow: hidden;
  padding: 3px 7px;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}
```

`.banner [hidden]` (specificity 0,1,1) is needed because any author `display` on an element beats the UA `[hidden] { display: none }`; it also beats `.badge` (0,1,0) and the size rules. It is generic: every `data-optional` element relies on it. No `.badge { display: none }` rule anywhere, no `opacity: 0` (GSAP from-tweens animate to the CSS state).

The colour is a brick red, deliberately not the CTA yellow (`#ffc845`) so the badge does not read as a second button; `#e4572e` was tried and rejected (3.68:1 with white).

`src/sizes/300x250/size.css`:

```css
.badge {
  position: absolute;
  top: 114px;
  right: 10px;
  max-width: 140px;
  font-size: 10px;
  line-height: 12px;
}
```

Resulting box for "Last seats" (measured in Chrome, system font): left 208.7, top 114, right 290, bottom 132 (18 px tall). Clearances: logo ends at y 24 (90 px above); scene ends at y 140 (badge sits 8 px inside the scene's bottom-right corner); headline starts at y 150; route pill ends at x 126; price/period/CTA are at y ≥ 200. Nothing overlaps. With `max-width: 140px` the badge's left edge can never go below x 150, still clear of everything (only the scene is under it).

### No-image fallback

Unchanged mechanism: `.no-image` hides only `.scene`. The badge stays at the same position over the plain `Background_Color`, just above the headline, which reads as a label on the offer. Checked by eye (EN with all images missing).

### Animation (`src/shared/animate.js`, `Banner.FRAMES`)

The badge joins **frame 2 ("offer")**, as one more tween after the price and period:

```js
{ target: '.badge', at: 0.4, duration: 0.5, from: { opacity: 0, x: 16 }, ease: 'power2.out' }
```

Why frame 2: "Last seats" is urgency about the price, so it arrives with the price; frame 1 is already busy (scene, route, logo, headline) and frame 3 must be the CTA alone (the timeline ends on `.cta`, pinned by tests). Sliding from the right matches its right-edge anchor (the price and period slide from the left). It ends at 3.4 s, 1.6 s before the CTA frame; the total stays 5.6 s (well under 15 s). As a from-tween its end state is exactly the static CSS layout (verified in Chrome: same rect at rest with and without GSAP); during the slide its right edge is at most 16 px past 290, inside the banner's `overflow: hidden`.

For rows without a badge the element still exists (hidden), so `buildTimeline` adds the tween on a `display: none` element. That is harmless in GSAP 3.14.2 (verified: DE runs to the end with no errors, the badge stays `display: none`, 0×0). Not skipped on purpose: `buildTimeline` stays a pure function of `root.querySelector`, with no visibility checks.

## Test plan

New tests (fail now, pass after the change):

- `test/bind.test.js` — fake element gains a DOM-like `hidden` property that reflects the `hidden` attribute (writes recorded as `'hidden'`). New tests: filled value shows (`hidden` attribute removed); absent / `''` / non-string / `null` hide and clear text; an element that starts visible is hidden when empty; binding again toggles both ways; without `data-optional` `hidden` is never written; `data-optional` without `data-text` is left alone; bind.js (comments stripped) mentions `data-optional` and never `badge`, `classList` or `className`.
- `test/layout.test.js` — one empty `span.badge` with `data-text="badge"`, `data-optional` and `hidden`; it comes after the scene inside `#banner`; `data-optional` appears only on the badge; banner.css has `.banner [hidden] { display: none }`, a `.badge` background and `white-space: nowrap`, and no `.badge … display: none` in either stylesheet; size.css `.badge` has `position: absolute; top: 114px; right: 10px; font-size: 10px; line-height: 12px; max-width: 140px`.
- `test/animate.test.js` — new test: exactly one `.badge` tween in the offer frame, `at` after the price's, `from` exactly `{ opacity: 0, x: 16 }`, ending at least 1 s before the CTA frame starts.
- `test/main.test.js` — fake element gains the same reflecting `hidden` property. New tests: the badge is hidden and empty before startup; EN binds "Last seats" and is not hidden; `?row=de` and `?row=hu` keep it hidden and empty, also after the reveal; the no-image fallback (image error) keeps the EN badge visible; the built timeline has one from-tween on the badge element, positioned between the `offer` and `cta` labels.

Existing tests changed (all in this commit, listed explicitly):

- `test/animate.test.js` — `FRAMES: frame 1 shows the scene and route, frame 2 the price and period, frame 3 the CTA` is renamed to `… frame 2 the price, period and badge …` and also requires `.badge` in the offer frame.
- `test/layout.test.js` — `parseAttrs` now reads boolean attributes (no `="…"`) as `''`, as the browser does; before, `hidden`/`data-optional` were silently dropped.
- `test/main.test.js` — same `parseAttrs` change; the fake `el()` gains the `hidden` property.
- `test/bind.test.js` — the fake `el()` gains the `hidden` property.

Unchanged tests that keep passing and cover the rest: `FRAMES: every target exists in the 300x250 markup` (needs `.badge` in the markup), the about 5.6 s / under 15 s totals, "each selector in one frame only", "timeline ends on the CTA", `layout.test.js` "nothing the feed provides is hard-coded" (already excludes the Badge text), "binding attributes only name real offer keys" (`badge` is already listed), `bind.test.js` "an absent badge key binds an empty string".

## Acceptance criteria

- [ ] `npm test` passes (all 268 tests: 252 that pass today plus the 16 that fail now). Test files are not edited.
- [ ] Only these files change: `src/shared/bind.js`, `src/shared/animate.js`, `src/shared/banner.css`, `src/sizes/300x250/index.html`, `src/sizes/300x250/size.css`, and the status lines in this spec and the README.
- [ ] bind.js, animate.js stay ES5 classic scripts (no `let`/`const`/arrow functions/template strings, no modules).
- [ ] By eye, `npm run dev`, http://localhost:8080/300x250/ (EN, London → Rome): after the animation a brick-red "LAST SEATS" flag sits in the bottom-right corner of the scene, about 8 px above the scene's bottom edge and 10 px from the right; it does not touch the route pill, "Vela Air", the headline, price, travel period or "Book now". It appears in frame 2, sliding in from the right just after the price (~4.4–4.9 s), well before the CTA.
- [ ] By eye, http://localhost:8080/300x250/?row=de and http://localhost:8080/300x250/?row=hu: no badge, no empty box or outline anywhere; in the console, `document.querySelector('.badge')` has `hidden === true`, `getComputedStyle(…).display === 'none'` and `textContent === ''`. (DE's price/period 1–2 px overflow is known and out of scope.)
- [ ] By eye, the EN no-image fallback (e.g. in DevTools Network, block `rome.svg` and reload http://localhost:8080/300x250/): the badge is at the same position over the plain background, above the headline, still readable. (Without DevTools: the dev server serves images straight from `src/shared/images/`, so `mv src/shared/images/rome.svg /tmp/` makes it 404; reload, check, then `mv /tmp/rome.svg src/shared/images/` and confirm `git status` shows nothing for it.)
- [ ] In the console on EN after the animation: `document.querySelector('.badge').getBoundingClientRect()` is about `{left: 208.7, top: 114, right: 290, bottom: 132}` (left depends on the system font).
