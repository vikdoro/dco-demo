# 300x250 layout and binding

Status: done

Milestone 1, feature 4. See [README](README.md#4-300x250-layout-and-binding) and [plan.md](../../plan.md).

## Goal

The first visible banner: the 300x250 HTML and CSS, with every EN field (route, headline, price, travel period, CTA, destination image, background colour) bound from the offer once Enabler startup completes. Until then the banner is hidden; the start callback reveals it, showing the final (end-frame) state statically. It also settles how the unbuilt source is viewed: a tiny zero-dependency dev server that serves a size folder overlaid on `src/shared/`, so the source uses exactly the relative paths the built folder will (`feed.js`, `images/rome.svg`), and the build in feature 5 only has to copy the two folders into one.

## Non-goals

- No click/exit handling (feature 6), no image preload or fallback (feature 7), no animation or GSAP (feature 8). The image is bound straight into `src`.
- No build script or `dist/` output (feature 5). No zips, weight check, `ad.size` meta tag, 1px border or backup image (milestone 4).
- No badge element, text fitting, feed validation or row selection (milestone 2). The binder handles a missing value (see Behavior) but nothing in this feature shows a badge.
- No other sizes or markets. No web fonts.
- No changes to `feed.js`, `offer.js`, `startup.js` or existing tests.

## Behavior

### How the source is viewed: `npm run dev`

`build/serve.js` is a Node HTTP server (built-in `node:http`, `node:fs`, `node:path` only) for local development. `npm run dev` runs `node build/serve.js`, which listens on `127.0.0.1`, port `process.env.PORT` or `8080`, and prints `http://localhost:<port>/300x250/`.

URL scheme, where `<size>` is a directory under `src/sizes/`:

| Request | Response |
|---|---|
| `GET /` | `200`, a small HTML page linking to `/<size>/` for each size folder |
| `GET /<size>` (no trailing slash) | `301`, `Location: /<size>/` (so relative URLs resolve) |
| `GET /<size>/` | `src/sizes/<size>/index.html` |
| `GET /<size>/<path>` | `src/sizes/<size>/<path>` if that file exists, else `src/shared/<path>` if that file exists, else `404` |
| anything else, unknown size, a directory, or a path escaping those two folders | `404` |
| a method other than `GET` / `HEAD` | `405` |

So `http://localhost:8080/300x250/images/rome.svg` serves `src/shared/images/rome.svg`, and the feed's `images/rome.svg` resolves the same way in the source as in `dist/300x250/`. **The overlay rule (size file wins over a shared file of the same path) is the rule the build in feature 5 uses when copying.**

- Paths are percent-decoded before resolving (an invalid encoding is a `404`). Then the first segment is taken as `<size>` (it must name an existing directory directly under `src/sizes/`; `..` or `.` never does) and only the rest is normalised, so `/300x250/../728x90/index.html` is a `404`, not another size's file. Any path that would leave `src/sizes/<size>/` or `src/shared/` (`..`, encoded `%2e%2e` or `%2F`, a NUL byte) is a `404`. Files elsewhere in the repo (`package.json`, `test/`) are never served.
- `Content-Type` by extension: `.html` `text/html; charset=utf-8`, `.js` `text/javascript; charset=utf-8`, `.css` `text/css; charset=utf-8`, `.svg` `image/svg+xml`, `.png` `image/png`, `.jpg`/`.jpeg` `image/jpeg`, `.gif` `image/gif`, `.json` `application/json; charset=utf-8`, `.woff2` `font/woff2`; anything else `application/octet-stream`.
- `Cache-Control: no-store` on every response (it is a dev server).
- `HEAD` returns the same status and headers with no body.

Module API (CommonJS, so the tests and feature 5 can require it):

```js
// build/serve.js
module.exports = { createServer, resolveFile };
createServer({ root })        // -> http.Server, not yet listening; root = repo root
resolveFile(root, pathname)   // -> absolute path of the file to serve, or null
if (require.main === module) { /* listen on PORT or 8080 and print the URL */ }
```

`resolveFile` covers only the `/<size>/<path>` rows (`/<size>/` → `index.html`); `/`, the redirect and the method check live in the request handler. It returns `null` for a non-file, an unknown size, or any escaping path.

Why a server and not `file://`: the source page needs the shared files at banner-root-relative paths, which a plain file can only reach with `../../shared/` paths the build would then have to rewrite; and the Google-hosted Enabler is meant to run from `http(s)`. A 60-line dev server keeps the source HTML identical to the built HTML.

### Enabler URL

`https://s0.2mdn.net/ads/studio/Enabler.js`, loaded with a plain `<script src>`. Confirmed on 2026-12-06: `200`, `text/javascript`, about 157 KB, and it defines `isInitialized`, `isPageLoaded`, `isVisible`, the `PAGE_LOADED` / `VISIBLE` events, `setDevDynamicContent` and `exitOverride`. In local mode it sets `window.dynamicContent` from the `setDevDynamicContent` data **when it initialises** (or at once if already initialised), so `dynamicContent` must be read only inside the start callback, never at script load.

### `src/sizes/300x250/index.html`

- `<!DOCTYPE html>`, `<meta charset="utf-8">`, a `<title>` (e.g. `Vela Air 300x250`).
- Stylesheets, in this order and no others: `<link rel="stylesheet" href="banner.css">` (shared), `<link rel="stylesheet" href="size.css">` (this size).
- One root element `<div id="banner" class="banner" data-bg="backgroundColor">` containing everything below.
- Bound elements (the offer keys are the ones `Banner.readOffer` returns):
  - `<img class="scene" data-src="imageUrl" alt="">`: no `src` in the markup; decorative (`alt=""`), the route text carries the meaning.
  - Route: `<p class="route"><span data-text="originCity"></span> <span class="arrow" aria-hidden="true">→</span> <span data-text="destinationCity"></span></p>`.
  - `<h1 class="headline" data-text="headline"></h1>`.
  - `<p class="price" data-text="priceText"></p>`, `<p class="period" data-text="travelPeriod"></p>`.
  - `<span class="cta" data-text="cta"></span>` (a `span`, not a link or button: the whole banner becomes the click target in feature 6).
  - A brand wordmark `<span class="logo">Vela Air</span>` is allowed; the brand is not a feed field.
- Bound elements are empty in the markup. **Nothing the feed provides appears in the HTML**: no EN copy, no `£`, no colour, no `rome.svg`, no exit URL.
- Every `data-text` / `data-src` / `data-bg` value is one of the offer keys (`originCity`, `destinationCity`, `headline`, `priceText`, `travelPeriod`, `cta`, `imageUrl`, `backgroundColor`, `exitUrl`, `badge`).
- Scripts at the end of `<body>`, in this order and no others, all with `src`, no inline scripts:
  1. `https://s0.2mdn.net/ads/studio/Enabler.js`
  2. `feed.js`
  3. `offer.js`
  4. `startup.js`
  5. `bind.js`
  6. `main.js`
- No inline `style` attributes, no `../` paths, no external URL other than the Enabler.

### `Banner.bindOffer(root, offer)` in `src/shared/bind.js`

Writes an offer into the DOM under `root`, driven by data attributes so every size reuses it with its own markup.

- Elements handled: `root` itself, plus every element `root.querySelectorAll(...)` returns for `[data-text]`, `[data-src]` and `[data-bg]` (one combined selector or three queries; treat the result as array-like: `length` and index only, no `forEach`).
- For a key `k`, the value is `offer[k]` if it is a string, otherwise `""` (a missing key such as an absent `badge` gives `""`).
- `data-text="k"`: `el.textContent = value`. Always set, so an empty value clears the element. Never `innerHTML` or any HTML parsing: feed text like `<b>x</b>` shows literally.
- `data-src="k"`: if the value is non-empty, `el.setAttribute('src', value)`; if empty, leave the element untouched (no request to the page's own URL).
- `data-bg="k"`: if the value is non-empty, `el.style.backgroundColor = value`; if empty, leave it (CSS default shows).
- One element may carry several of these attributes; each is applied.
- Uses only `root`: no global `document`, `window`, `Enabler` or `dynamicContent`.
- Returns `undefined`.
- Errors: `root` not an object with `querySelectorAll` and `getAttribute` functions → `TypeError` (message contains `root`); `offer` not a non-null object → `TypeError` (message contains `offer`). Checked before touching any element.

### `src/shared/main.js`: the start code

At load it calls `Banner.whenReady(callback)` once. The callback:

1. `var root = document.getElementById('banner')` (looked up inside the callback, not at load).
2. `Banner.bindOffer(root, Banner.readOffer(dynamicContent))`.
3. `root.classList.add('is-ready')`.

- Reads `dynamicContent` (set by Enabler at init), never `devDynamicContent`, and calls no `Enabler` method itself (startup.js owns the lifecycle).
- Before the callback, nothing is bound, `document` is not touched, and the feed content stays hidden (since the 2026-12-07 change in feature 7, behind the branded placeholder; before it the whole banner stayed hidden).
- Errors from `readOffer` (no feed row) are not caught: the feed content stays hidden (behind the branded placeholder since the 2026-12-07 change in feature 7) and the error shows in the console.
- Adds no globals besides properties on `Banner`.

### CSS

- `src/shared/banner.css`: everything not specific to a size. Box-sizing reset, `html, body { margin: 0 }`, system font stack `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`, text colours, the look of the route pill, logo, headline, price, period and CTA button (colour, weight, radius, padding), `.scene { object-fit: cover }`, a default `.banner` background (any dark colour; the feed overrides it), `.banner { position: relative; overflow: hidden; visibility: hidden }` and `.banner.is-ready { visibility: visible }`. No `300px` / `250px`, no `@import`, no `@font-face`, no `url(...)`.
- `src/sizes/300x250/size.css`: only this size's dimensions, positions and font sizes. `.banner { width: 300px; height: 250px }` plus layout rules.

Layout sketch for 300x250 (the final, CTA end-frame state, everything visible at once; adjust a few px by eye):

```
+--------------------------------------+  0
| [London → Rome]            Vela Air  |  route pill top/left 10px; logo top/right 10px, 11-12px bold
|                                      |
|        destination scene             |  .scene: top 0, left 0, 300x140, object-fit cover
+--------------------------------------+  140
| Rome is closer than you think        |  headline: 16-17px bold, max 2 lines, left 12px, top 150
|                                      |
| from £39                 [ Book now ]|  price 22px bold, left 12px; CTA button bottom/right 12px,
| Travel Jan to Mar 2027               |  12-13px bold, accent fill (e.g. #FFC845) with dark text
+--------------------------------------+  250   period 11px, left 12px, bottom 10px
```

White text on the feed background colour; the route pill is white text on a translucent dark fill (e.g. `rgba(0,0,0,0.45)`, 12px bold, radius 12px) so it reads over any scene. Text overflow handling is milestone 2; with the EN row nothing may clip or overlap.

## Design

- **Files added**: `build/serve.js`, `src/sizes/300x250/index.html`, `src/sizes/300x250/size.css`, `src/shared/banner.css`, `src/shared/bind.js`, `src/shared/main.js`. Delete `src/sizes/300x250/.gitkeep` (the folder now has files). Add `"dev": "node build/serve.js"` to `package.json` scripts; keep `"test": "node --test"` and everything else unchanged.
- **Dev server over source-relative paths** (see Behavior): source HTML equals built HTML, and feature 5's build is a two-folder copy with the same overlay rule. `build/serve.js` is the one CommonJS module in the repo; everything under `src/` stays classic browser scripts.
- **Data attributes, not ids per field**, so the binder is shared and each size only arranges elements. The attribute value is the offer key, so a typo is caught by the layout test, not in the browser.
- **`textContent`, never `innerHTML`**: feed text is untrusted sheet input.
- **`bind.js` and `main.js` are separate**: `bindOffer` is pure over its arguments and tested with a fake DOM; `main.js` is the thin glue tested by loading all shared scripts together in `node:vm` with a fake Enabler, `studio` and `document`. Features 6 to 8 extend `main.js`'s callback (exit, preload, timeline).
- **Hidden until ready** via `visibility` (keeps layout, so nothing jumps on reveal). Feature 7 will move the reveal to after the preload; feature 8 will replace the static end frame with the timeline.
- **Shared/size CSS split** follows the plan: a size's stylesheet holds only dimensions and positions.
- **Classic scripts, ES5 style** for `bind.js` and `main.js` (`var Banner = Banner || {};`, IIFE, no arrows/`let`/`const`/spread/`?.`), as in `offer.js` and `startup.js`. `build/serve.js` is Node code and may use modern syntax.

## Test plan

All written by the planner; do not edit. CommonJS, `node:test` + `node:assert/strict`.

- `test/bind.test.js`: loads `src/shared/bind.js` in `node:vm` with no browser globals and a fake element tree (fake `querySelectorAll` supports comma-separated `[attr]` selectors and returns an array-like without `forEach`). Covers: classic script, no `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`, defines only `Banner`, keeps existing `Banner` properties; the EN offer binds text, `src` and background (including on `root` itself); literal HTML in text; missing/non-string values give `""` text and leave `src`/background untouched; multiple attributes on one element; same key on several elements; no global `document` needed; returns `undefined`; `TypeError`s for bad `root`/`offer` before any write.
- `test/main.test.js`: builds a fake DOM from the **real** `src/sizes/300x250/index.html` (every tag with `id="banner"` or a `data-*` binding), then runs `feed.js`, `offer.js`, `startup.js`, `bind.js`, `main.js` in one vm context with a fake Enabler that, like the real one, sets `dynamicContent` only on init. Covers: nothing touched before the three conditions; after INIT, PAGE_LOADED and VISIBLE every EN field is in place, the scene `src` is `images/rome.svg`, the root background is the feed colour, and `is-ready` is added once; synchronous start when already ready; never revealed if not visible; `main.js` mentions neither `devDynamicContent` nor `Enabler`.
- `test/layout.test.js`: static checks on `index.html`, `banner.css`, `size.css`: script and stylesheet order, Enabler URL, no inline scripts or `style` attributes, the only external URL is the Enabler, every local reference resolves through the overlay, one `#banner` with `data-bg="backgroundColor"`, all six text keys and `data-src="imageUrl"` on an `<img alt="">`, binding values are valid offer keys, none of the EN feed values appear in the HTML, size dimensions only in `size.css`, reveal rule in `banner.css`, no web fonts.
- `test/serve.test.js`: `resolveFile` against a temporary fixture root (size wins, shared fallback, nested paths, `index.html` default, unknown size, directories, traversal in plain and encoded forms, files outside `src/`), and `createServer` on port 0 against the repo (`/`, redirect, `index.html`, `feed.js`, `size.css`, `rome.svg` with content types, `no-store`, `404`s including a raw `../` path, `405`, `HEAD`); `package.json` has `scripts.dev === "node build/serve.js"`.

## Acceptance criteria

- [ ] `npm test` exits 0 with every test passing, old and new (Node 20+; checked on v26.14.0).
- [ ] Test files are unchanged from the planner's version.
- [ ] Only the files listed under Design are added (plus `package.json`'s `dev` script, the deleted `.gitkeep`, and the `Status:` lines when checked); `feed.js`, `offer.js`, `startup.js` are untouched.
- [ ] `bind.js` and `main.js` use ES5-style syntax (eyeball: no `=>`, `let`/`const`, `...`, `?.`).
- [ ] **By eye, real Enabler.** Run `npm run dev`, open `http://localhost:8080/300x250/` in Chrome with DevTools open:
  - The banner shows the EN row: "London → Rome" pill, the Rome scene, "Rome is closer than you think", "from £39", "Travel Jan to Mar 2027", "Book now", on `#0B3D5C`. Nothing clipped or overlapping, the area is 300x250, the system font is used.
  - Console has no errors. Network shows `Enabler.js` from `s0.2mdn.net` (200) and every local file 200.
  - In the console, `[Enabler.isInitialized(), Enabler.isPageLoaded(), Enabler.isVisible()]` is `[true, true, true]`, `document.getElementById('banner').classList.contains('is-ready')` is `true`, and `dynamicContent.Vela_Air_Offers[0].Headline` is the feed headline. This is the real-browser check deferred from feature 3: the real Enabler fires init, page load and visible and the start callback runs (order itself is pinned by `test/startup.test.js`).
  - Change `Background_Color` in `feed.js` to another colour, reload, see it applied, then revert. Elements panel shows the bound elements were empty in the served HTML (View Source).
- [ ] `curl -s -o /dev/null -w '%{http_code}' 'http://localhost:8080/300x250/../../package.json' --path-as-is` prints `404`.
