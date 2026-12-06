# Mock feed and test setup

Status: done

Milestone 1, feature 1. See [README](README.md#1-mock-feed-and-test-setup) and [plan.md](../../plan.md).

## Goal

Lay down the repo skeleton every later feature builds on: the folder layout, `npm test` running `node --test`, a git-ignored `dist/`, and the mock feed in the exact shape Google Studio generates, holding the EN row (London to Rome) and its self-made Rome SVG scene. Later features read the feed only through `dynamicContent`; this feature only provides the data.

## Non-goals

- No offer reader, Enabler startup, HTML, CSS, build script or animation (features 2 to 8).
- No DE or HU rows, no `?row=` selection (milestone 2).
- No `npm run build` script yet (feature 5).
- No runtime npm dependencies and no dev dependencies: `node --test` and `node:assert` only.

## Behavior

### Repo layout

```
.gitignore
package.json
build/.gitkeep
src/shared/feed.js
src/shared/images/rome.svg
src/sizes/300x250/.gitkeep
test/feed.test.js          (written by the planner, do not edit)
test/repo.test.js          (written by the planner, do not edit)
```

`.gitkeep` files are empty and exist only so git tracks the empty folders; later features may delete them once the folders have real files.

### `package.json`

- `"name": "dco-demo"`, `"private": true`, `"version": "0.0.0"`.
- `"scripts": { "test": "node --test" }` exactly. No `"type"` field (CommonJS default; the tests use `require`).
- No `dependencies` or `devDependencies` keys (or empty objects).
- `"engines": { "node": ">=20" }`.

### `.gitignore`

Contains at least `dist/` and `node_modules/`, one per line. `git check-ignore dist/300x250/index.html` must report it ignored.

### `src/shared/feed.js`: the mock feed

A **classic browser script** (no `import`/`export`, no `module.exports`, no `require`) that copies the shape of the code Studio's Dynamic tab generates. It runs after the Enabler script has loaded and relies on the global `Enabler`. Exactly this pattern, field by field, top-level statements only:

```js
// Mock of the dynamic content Studio generates for the Vela_Air_Offers feed.
// In Studio the ad server picks the row; locally Enabler serves this one.
var devDynamicContent = {};

devDynamicContent.Vela_Air_Offers = [{}];
devDynamicContent.Vela_Air_Offers[0]._id = 0;
devDynamicContent.Vela_Air_Offers[0].Origin_City = "London";
devDynamicContent.Vela_Air_Offers[0].Destination_City = "Rome";
devDynamicContent.Vela_Air_Offers[0].Headline = "Rome is closer than you think";
devDynamicContent.Vela_Air_Offers[0].Price_Text = "from £39";
devDynamicContent.Vela_Air_Offers[0].Travel_Period = "Travel Jan to Mar 2027";
devDynamicContent.Vela_Air_Offers[0].CTA = "Book now";
devDynamicContent.Vela_Air_Offers[0].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[0].Destination_Image.Url = "images/rome.svg";
devDynamicContent.Vela_Air_Offers[0].Background_Color = "#0B3D5C";
devDynamicContent.Vela_Air_Offers[0].Exit_URL = {};
devDynamicContent.Vela_Air_Offers[0].Exit_URL.Url = "https://www.example.com/vela-air/offers/london-rome";
devDynamicContent.Vela_Air_Offers[0].Badge = "";

Enabler.setDevDynamicContent(devDynamicContent);
```

Copy values may be adjusted for tone, but the following are pinned by tests:

- Feed name `Vela_Air_Offers`; `devDynamicContent` has no other keys.
- The array has exactly 1 row (milestone 1 is EN only).
- Row keys are exactly: `_id`, `Origin_City`, `Destination_City`, `Headline`, `Price_Text`, `Travel_Period`, `CTA`, `Destination_Image`, `Background_Color`, `Exit_URL`, `Badge`. (`_id` is the row index Studio adds; it is `0`.)
- `Origin_City` is `"London"`, `Destination_City` is `"Rome"`.
- Every text field other than `Badge` is a non-empty, trimmed string. `Price_Text` contains `£` (already formatted; the template never formats currency).
- `Badge` is a string, `""` for this row (Studio sends an empty string for an empty sheet cell; feature 2 turns it into "absent").
- `Destination_Image` and `Exit_URL` are plain objects whose only key is `Url`, a non-empty string.
- `Destination_Image.Url` is `"images/rome.svg"`: a relative path, resolved against the banner's root folder (see Design).
- `Exit_URL.Url` starts with `https://` and uses the reserved `example.com` domain (fictional brand, no real site).
- `Background_Color` matches `/^#[0-9A-Fa-f]{6}$/` and is dark enough for white text (the designer's call; not tested).
- `Enabler.setDevDynamicContent` is called exactly once, with the `devDynamicContent` object itself.
- The script calls no other `Enabler` method (no `setProfileId`: the demo runs in local mode only and has no Studio profile).

### `src/shared/images/rome.svg`: the Rome scene

A self-made, flat-illustration SVG of Rome (e.g. Colosseum silhouette against a warm evening sky, a couple of cypress trees). No traced or licensed artwork.

- Root `<svg>` with `xmlns="http://www.w3.org/2000/svg"` and `viewBox="0 0 600 600"` (square; every size crops it with `object-fit: cover`). No fixed `width`/`height` attributes required.
- Keep the subject (Colosseum) inside the central horizontal band, roughly y 200 to 420, and horizontally centred, so a 728x90 crop (a thin centred strip) and a 300x600 crop (a centred column) both still read as Rome.
- Self-contained: no `<script>`, no `<image>`, no `<foreignObject>`, no `@import`, no external `href`/`xlink:href` (`#id` fragment references are fine), no embedded raster `data:` URIs, no web fonts or `<text>` (the copy lives in HTML).
- Under 20 KB (`20 * 1024` bytes) on disk. Prefer simple paths and a few gradients.

## Design

- **Classic script, not a module.** Studio's generated feed code is a plain script that sets a global and calls `Enabler.setDevDynamicContent`; banners ship as classic `<script>` tags. Tests load it with `node:vm` in a fresh context holding a fake `Enabler` that records calls, which proves it works as a browser script without a DOM.
- **Feed lives in `src/shared/`.** It is shared by all sizes; the build (feature 5) copies `src/shared/` into each `dist/<size>/` folder.
- **Asset URLs are relative to the banner root.** A built banner is `dist/<size>/index.html` with shared files copied beside it, so `images/rome.svg` resolves to `dist/<size>/images/rome.svg`. In the source tree the same file is `src/shared/images/rome.svg`; the test resolves the feed URL against `src/shared/`. How the unbuilt source page reaches the image is feature 4/5's concern (see open questions in the reply).
- **No `setProfileId`.** Studio's generated snippet includes it, but there is no real profile; Enabler's local mode works without it. A comment in the file says so.
- **CommonJS tests with `node:test` + `node:assert/strict`**, files named `test/*.test.js`, which `node --test` discovers by default. Later features add their own `test/<feature>.test.js` files in the same style.

## Test plan

- `test/feed.test.js`: loads `src/shared/feed.js` in a `vm` context with a fake `Enabler`, then checks the Studio shape, the field set, value rules above, the single `setDevDynamicContent` call, no other Enabler calls, that the file has no `import`/`export`/`require`/`module.exports`; and that `Destination_Image.Url` resolves to an existing file under `src/shared/` which meets the SVG rules (root, viewBox, self-contained, size).
- `test/repo.test.js`: `package.json` fields and `scripts.test === "node --test"`, no dependencies, required folders exist (`src/shared`, `src/sizes/300x250`, `build`, `test`), and `git check-ignore` reports `dist/300x250/index.html` and `node_modules/x` as ignored.

## Acceptance criteria

- [ ] `npm test` exits 0 and reports all tests in `test/feed.test.js` and `test/repo.test.js` passing (Node 20+; checked on v26).
- [ ] Test files are unchanged from the planner's version.
- [ ] `git status --porcelain --ignored` after `mkdir -p dist && touch dist/x` lists `dist/` as ignored (`!! dist/`); remove `dist/` afterwards.
- [ ] Open `src/shared/images/rome.svg` directly in a browser: it shows a recognisable Rome scene, and the Colosseum sits in the centre band (y 200 to 420 of 600, horizontally centred), so later `object-fit: cover` crops to 728x90 and 300x600 keep it. This is an eyeball check of the composition.
- [ ] No files beyond the layout above were added (no README yet; that is milestone 4).
