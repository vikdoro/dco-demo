# Milestone 2: Sizes and markets

The same template in three sizes and three markets. See [plan.md](../../plan.md#2-sizes-and-markets).

**Milestone done when:** all nine size and market combinations render with no overflow, and a deliberately broken row still produces a presentable banner.

**Cut line (from the plan):** drop 300x600 first (feature 7), then animation differences between sizes.

Notes for every feature:
- Feed rows, image paths and fakes keep the shapes Studio and the browser really have. Milestone 1's bugs came from fakes that were friendlier than the real thing.
- Shared code stays one set of scripts and one stylesheet. A size differs only in its own `index.html` and `size.css`.
- Whatever can be tested without a browser is a pure function with node tests. Layout and overflow are checked in a real browser.

## 1. Three-market feed and scenes
Status: done

The mock feed gains the DE (Berlin to Barcelona) and HU (Budapest to Lisbon) rows beside EN, each with its own SVG scene, in Studio's generated shape.

Done when:
- A test confirms the feed holds three rows with every plan field, URL fields as objects with `Url`, and each row's `Destination_Image.Url` pointing at an existing scene file.
- DE has the longest copy of the three, HU uses `ő` and `ű` and a Ft price in the plan's format, and exactly one row carries a `Badge` ("Last seats").
- The Barcelona and Lisbon scenes follow the Rome scene's rules (flat, self-contained, 600x600 viewBox, under 20 KB, subject centred in the y 200–420 band).

Depends on: none (builds on milestone 1's feed).

## 2. Row selection
Status: done

A pure function picks which feed row the banner shows, from a `?row=` query parameter in the demo only; the mock feed hands that row to Enabler as row 0.

Done when:
- Tests show `en`, `de` and `hu` pick their rows, and a missing or unknown value falls back to EN.
- The function reads only what it is passed (the query string and the rows), never `window` directly.
- The mock feed still has the Studio shape, and a comment says the parameter replaces the ad server's choice and is demo-only.

Depends on: 1.

## 3. Badge
Status: done

The 300x250 shows the optional `Badge` in its own element only when the row has one, and nothing (no empty box) otherwise.

Done when:
- Tests with a fake DOM show the badge element is filled for a row with a `Badge` and hidden or absent for one without.
- In a browser, the badged row shows "Last seats" without covering the route, price or CTA, and the other rows show no trace of it.

Depends on: 2.

## 4. Feed validation
Status: done

A pure validation step turns whatever the feed holds into a presentable offer: a missing or empty field takes a safe default, and a bad row never throws.

Done when:
- Tests cover a missing row, a missing field, a blank `Exit_URL` (default exit URL, so a click still exits), an unusable `Background_Color` (default colour), and a blank or malformed image URL (the banner takes the existing no-image fallback).
- A deliberately broken fourth row exists in the mock feed, reachable by `?row=broken`, and its offer from the reader plus validator is complete and valid.
- The decision whether `readOffer` still throws on a missing row is written into the spec.

Depends on: 2.

## 5. Text fitting
Status: todo

A pure fitting function shrinks a text element's font size in steps, within a minimum and maximum, until the text fits its box; it replaces the 300x250 headline's two-line `overflow: hidden` clamp.

Done when:
- Tests with a fake measurer show: text that fits keeps its maximum size, long text shrinks, and text that cannot fit at the minimum is reported rather than clipped silently.
- The fit runs on headline and price before the reveal, and the DE and HU rows in the 300x250 show no clipped or overflowing text in a browser.
- The fitting reads sizes from the element's own limits (CSS or data attributes), nothing hard-coded for 300x250 in the shared script.

Depends on: 3, 4.

## 6. 728x90 layout
Status: todo

A 728x90 size is added as its own `index.html` and `size.css` using the same shared scripts and stylesheet.

Done when:
- `npm run build` writes `dist/728x90/` as a self-contained folder, and the existing build test covers it with no change to the shared scripts.
- In a browser all three rows render in 728x90 with no overflow, with the badge, the preload fallback and the three-frame animation working, and a click logs the exit.
- `npm run dev` serves `/728x90/` the same way it serves 300x250.

Depends on: 5.

## 7. 300x600 layout
Status: todo

A 300x600 size is added the same way as 728x90. This is the first thing to cut if the time box runs out.

Done when:
- `npm run build` writes `dist/300x600/` as a self-contained folder.
- In a browser all three rows render in 300x600 with no overflow, with the badge, fallback, animation and exit working.

Depends on: 6.

## 8. Combination check
Status: todo

A small dev-only overflow check, run by hand in the browser console, reports any text or element that overflows its box or the banner; used to go through every size and market and the broken row.

Done when:
- A test on the check's logic with a fake DOM shows it reports an overflowing element and stays quiet for a clean one.
- All nine size and market combinations (or all built sizes, if 300x600 was cut) run clean, and the broken row is presentable in each size.
- The results are written into the spec.

Depends on: 7 (or 6 if 7 is cut).
