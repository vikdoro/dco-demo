# Milestone 1: Core template

One size (300x250) and one feed row (EN, London to Rome), working end to end. See [plan.md](../../plan.md#1-core-template).

**Milestone done when:** the built 300x250 renders the EN row from the feed, animates after the image loads, and a click logs the exit in Enabler's local mode.

## 1. Mock feed and test setup
Status: done

Sets up the repo layout (`src/shared/`, `src/sizes/300x250/`, `build/`, `test/`), `npm test` running `node --test`, and a mock feed in Studio's generated shape holding the EN row, with its Rome SVG scene.

Done when:
- `npm test` runs and passes, and `dist/` is git-ignored.
- A test confirms the feed sits at `devDynamicContent.<Feed_Name>[0]`, has every field from the plan, and holds URL fields (`Destination_Image`, `Exit_URL`) as objects with `Url`.
- The Rome scene SVG exists and its path matches the feed's `Destination_Image.Url`.

Depends on: none.

## 2. Offer reader
Status: done

A pure function that takes `dynamicContent` and returns a flat offer object (plain strings for URL fields, `Badge` absent when empty) for the DOM code to use.

Done when:
- Tests show the EN row maps to the expected offer object.
- The function reads only what it is passed, never the mock feed directly.

Depends on: 1.

## 3. Enabler startup
Status: done

A startup module that waits for Enabler init, then page load (polite loading), then visibility, and only then calls a start callback.

Done when:
- Tests with a fake Enabler show the callback runs once, only after all three conditions, whether they were already true or arrive later as events.
- The callback does not run if one condition never arrives.

Depends on: 1.

## 4. 300x250 layout and binding
Status: todo

The 300x250 HTML and CSS, with route, headline, price, travel period, CTA, destination image and background colour bound from the offer once startup completes.

Done when:
- Opening the 300x250 source in a browser with the real Enabler in local mode shows every EN field in place, with the feed's background colour.
- Nothing is hard-coded in the markup that the feed provides.

Depends on: 2, 3.

## 5. Minimal build
Status: todo

A Node build script that writes a self-contained `dist/300x250/` folder from the shared files and the size's own files.

Done when:
- After `npm run build`, `dist/300x250/index.html` renders the same as the source version.
- A test confirms every local file the built `index.html` references exists inside `dist/300x250/`, and nothing points outside it (Google-hosted Enabler and GSAP excepted).

Depends on: 4.

## 6. Dynamic exit
Status: todo

A click anywhere on the banner calls `Enabler.exitOverride` with the feed's `Exit_URL`.

Done when:
- A test with a fake Enabler shows the click handler calls `exitOverride` once with the exit name and the offer's URL.
- In the built 300x250, a click logs the exit in Enabler's local mode.

Depends on: 5.

## 7. Image preload with fallback
Status: todo

Loads the destination image before the banner is revealed, giving up after a timeout and switching to a fallback (the background colour alone) on error or timeout.

Done when:
- Tests with a fake image loader and fake timers cover load, error and timeout, each resolving exactly once.
- In the built banner with network throttling, nothing is revealed until the image is ready or the timeout passes.

Depends on: 5.

## 8. Three-frame animation
Status: todo

A GSAP timeline in three frames (destination and route, price and travel period, CTA end frame) that starts only after the preload finishes and runs under 15 seconds.

Done when:
- The Google-hosted GSAP URL is confirmed to load and is the one used.
- A test on the timeline's frame timings confirms the total is under 15 seconds.
- In the built 300x250, the animation starts after the image appears and ends on the CTA frame.

Depends on: 7.
