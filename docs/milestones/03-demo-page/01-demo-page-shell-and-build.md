# Demo page shell and build

Status: done

Milestone 3, feature 1. See [README](README.md#1-demo-page-shell-and-build) and [plan.md](../../plan.md#3-demo-page).

## Goal

1. A new top-level `demo/` folder holds the landing page: `index.html`, `demo.js`, `demo.css`. It holds no banner code and shows the default banner (London = `?row=en`, 300x250) in an iframe with a relative URL.
2. `npm run build` copies `demo/` to the root of `dist/`, next to `dist/<size>/`, and writes `dist/manifest.js`: the list of sizes built. A static server pointed at `dist/` (at any base path) shows the page.
3. `npm run dev` serves the same page at `/`, replacing today's plain size listing, plus a generated `/manifest.js`. Size routes, their redirects and `/dev/` keep working.
4. The dev-only combination check (`/dev/check.html`) used to read its size list from the `/` listing; it now reads `/manifest.js`.

## Non-goals

- No switches, replay, feed table, problems list, weights, zips, landing copy or phone layout (features 2–9). The page is a decent-looking shell only.
- No change to `src/` (banner code) at all.
- No link from the page to `/dev/check.html` (the page is the same file in dev and in `dist/`, and `dist/` must never mention the dev check). The check stays reachable by its URL, http://localhost:8080/dev/check.html, as documented in milestone 2's spec 08.
- No change to the CLI's stdout (still one `<dir>: <n> files` line per size). Feature 7 reworks the output when it adds weights.
- No cleaning of stale files at the root of `dist/` (a renamed demo file leaves its old copy behind until `dist/` is deleted). Size folders are still cleaned per size as today.
- No favicon (the browser's `/favicon.ico` 404 in the console is expected and harmless).

## Key decision: the size list is a build manifest, written now

The page will need the list of built sizes (feature 3's size switch, feature 2 takes it as an argument), feature 7 adds each size's zipped weight to "a small manifest", and the dev check loses its size list the moment `/` stops being a listing. So this feature writes the manifest now, in its final shape, and feature 7 only adds fields to each entry:

```js
// Written by build/build.js: the sizes built into this folder.
var DemoManifest = {
  "sizes": [
    {
      "size": "300x250"
    },
    ...
  ]
};
```

- **A classic script, not JSON**, so the page reads it synchronously as a global like every other script in this repo (ES5, no XHR, no async start-up, no fetch failure path), and the dev check loads it the same way it already loads `row.js`. Feature 8's "falls back if the manifest is missing" becomes "`window.DemoManifest` is undefined", which `Demo.sizeNames` already handles.
- **Entries are objects** (`{ size }`) so feature 7 adds `bytes` / `zip` without changing the shape.
- **Order** is `listSizes` order (sorted: `300x250`, `300x600`, `728x90`). The page decides its display order later.
- **Lists exactly the sizes built** (the `sizes` passed to `build`). In dev it is generated per request from `listSizes(root)` (no weights in dev; feature 8's "no label" fallback covers that).
- **Rejected**: a hard-coded iframe default plus "feature 2 takes the list as an argument" without a manifest: it leaves the dev check broken now and makes feature 3 or 7 invent the list source later.

## Behavior

### `demo/` (new folder, exactly three files)

`demo/index.html`, exactly this structure (copy may be reworded later, ids/classes/attributes are fixed):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Vela Air dynamic banner demo</title>
  <link rel="stylesheet" href="demo.css">
</head>
<body>
  <header class="page-header">
    <h1>Vela Air dynamic banner</h1>
    <p>One feed-driven HTML5 template, built to Google Studio conventions.</p>
  </header>
  <main class="page-main">
    <section class="stage" aria-label="Banner preview">
      <iframe id="banner-frame" class="banner-frame" title="Vela Air banner preview" src="300x250/?row=en" width="300" height="250"></iframe>
    </section>
  </main>
  <script src="manifest.js"></script>
  <script src="demo.js"></script>
</body>
</html>
```

Rules the tests pin: `lang="en"`, `<meta charset="utf-8">`, the viewport meta exactly as above, a non-empty `<title>`, a `<header>` with an `<h1>`, the iframe inside `<main>`, the iframe has `id="banner-frame"`, a `title` that contains "banner", `src="300x250/?row=en"`, `width="300"`, `height="250"`, and nothing between `<iframe …>` and `</iframe>`. Exactly one stylesheet `<link rel="stylesheet" href="demo.css">` in `<head>`, no `<style>`. Exactly two scripts, `manifest.js` then `demo.js`, right before `</body>`, no inline script. Every reference is relative (no scheme, no leading `/`, no `//`), has valid percent-encoding, and is not a `src/shared` file. Nothing mentions `/dev/`, `check.html`, `DevCheck` or `overflow-check`.

`demo/demo.css`: page styles only, light and plain. No `@import`, no external or root-absolute `url()`. It must style the frame (`.banner-frame`). The verified prototype:

```css
:root {
  --ink: #1d2433;
  --muted: #5b6475;
  --paper: #f5f6f8;
  --stage: #ffffff;
  --line: #dde1e7;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
}

.page-header,
.page-main {
  max-width: 960px;
  margin: 0 auto;
  padding: 0 16px;
}

.page-header {
  padding-top: 32px;
  padding-bottom: 16px;
}

.page-header h1 {
  margin: 0 0 4px;
  font-size: 1.5rem;
  line-height: 1.2;
}

.page-header p {
  margin: 0;
  color: var(--muted);
}

.stage {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 32px 16px;
  background: var(--stage);
  border: 1px solid var(--line);
  border-radius: 8px;
}

.banner-frame {
  display: block;
  border: 0;
  max-width: none;
}
```

`demo/demo.js`: classic ES5 script (no `let`/`const`/`class`/arrows/template literals/spread/`?.`, no module syntax, no `require`), like `src/shared/*.js`. Loading it defines exactly one global, `Demo` (`var Demo = Demo || {};`, keeping an existing object), and touches no browser global at load time. It never defines or assigns `Banner`, never mentions `Enabler.js`, `2mdn.net`, GSAP/Tween, `devDynamicContent`/`setDevDynamicContent`.

**`Demo.sizeNames(manifest)`** → array of size names. Pure: reads only its argument (never `window.DemoManifest`), never changes it.
- `manifest` not a non-null object, or `manifest.sizes` not an array → `[]`.
- Each entry counts when it is a non-null object whose `size` is a string matching `/^\d+x\d+$/` (`'300x250 '`, `'a'`, `'../x'`, `300`, `''` are skipped). Duplicates are kept once, at their first position. Extra fields (`bytes`) are ignored.
- On the real manifest: `['300x250', '300x600', '728x90']`.

The page itself does not call it yet (feature 2/3 will, as `Demo.sizeNames(window.DemoManifest)` at call time).

### `build/build.js`

New exports, existing ones unchanged: `module.exports = { listSizes, sizeFiles, buildSize, buildDemo, manifestSource, build }`.

**`manifestSource(sizes)`** → string: the comment line `// Written by build/build.js: the sizes built into this folder.`, then `var DemoManifest = ` + `JSON.stringify({ sizes: sizes.map((size) => ({ size })) }, null, 2)` + `;\n`. Run as a classic script in a bare context it defines only `DemoManifest`.

**`buildDemo({ root, outDir, sizes })`** → `{ dir, files }`:
- `outDir` defaults to `<root>/dist`; `dir` is `path.resolve(outDir)`.
- Reads the entries directly in `<root>/demo/`. Dot-names are skipped. Checks everything **before writing anything**, throwing an `Error`:
  - an entry that is not a regular file (a subfolder) → message contains its name;
  - a `demo/manifest.js` → message contains `manifest.js` (the build writes that file);
  - no `demo/index.html` → message contains `index.html`.
- Creates `dir` if needed, copies each file byte for byte to `<dir>/<name>`, writes `<dir>/manifest.js` = `manifestSource(sizes)`.
- `files`: the written names, sorted (`['demo.css', 'demo.js', 'index.html', 'manifest.js']` for the real repo).
- Never touches the size folders.

**`build({ root, outDir, sizes })`**: unchanged for the sizes and its return value (one `buildSize` result per size, nothing else). After every size is built, if `<root>/demo` is a directory, it calls `buildDemo({ root, outDir, sizes })` with the same `sizes`. No `demo/` folder → nothing at the root of `outDir` (this keeps every existing fixture-based build test valid). A size that throws stops the build before the demo is written.

The CLI is unchanged (same stdout lines, same exit codes); it builds the demo through `build()`.

Update the header comment to mention the demo and the manifest.

### `build/serve.js`

- Requires `listSizes` and `manifestSource` from `./build.js` (so dev and build use one manifest writer).
- Remove `listing(root)` and the `/` listing route.
- **`GET|HEAD /manifest.js`** (path only, query ignored) → 200, `text/javascript; charset=utf-8`, body `manifestSource(listSizes(root))`, generated per request; served even when there is no `demo/` folder, and wins over any `demo/manifest.js`.
- **`resolveDemoFile(root, pathname)`** (new export) → absolute path or `null`: `/` means `/index.html`; otherwise `pathname` must start with `/`, its rest is percent-decoded (malformed → `null`) and must match `/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/` (flat, no dotfiles, no slashes, no NUL), and `<root>/demo/<name>` must be a regular file. Same shape as `resolveDevFile`.
- Routing order in `createServer`: method check (405 as today) → `/manifest.js` → the existing `/dev` / size-redirect logic unchanged → `file = isDev ? resolveDevFile(...) : (resolveFile(...) || resolveDemoFile(...))` → 404 / serve as today (same headers, `Cache-Control: no-store`, image delay applies only to image types, so none of the demo files).
  - So `/` and `/?anything` serve `demo/index.html` byte for byte; `/demo.js`, `/demo.css`, `/index.html` serve those files; `/300x250` still 301s to `/300x250/`; size files still come from the overlay; `/dev/check.html` still works; `/dev`, `/dev/`, `/package.json`, `/demo/demo.js`, nested or dot names in `demo/` → 404. A root without `demo/` → `/` is 404.
- The startup line prints `http://localhost:<port>/` (was `/300x250/`).
- Update the header comment: it serves the demo page at `/` from `demo/`, `/manifest.js` generated, sizes, `/dev/`.

### `dev/overflow-check.js`

- Remove `DevCheck.parseSizes` and the now-unused `request` (XHR) helper.
- Add **`DevCheck.manifestSizes(manifest)`**: same rules as `Demo.sizeNames` (the dev check stays self-contained; it never loads `demo.js`). Comment it as such.
- `runAll` loads `/manifest.js` as a `<script>` (same pattern as the existing `row.js` load), then `sizes = DevCheck.manifestSizes(window.DemoManifest)`; empty → `Could not load the size list.`; then loads `/<sizes[0]>/row.js` as today and runs. A failed script load → `Could not load the size list.` / `Could not load the rows.` as today. Everything else (timing, table, status, `data-done`) unchanged. Order of the run becomes manifest order (`300x250`, `300x600`, `728x90`), the same as before.
- In milestone 2's spec `docs/milestones/02-sizes-and-markets/08-combination-check.md`, add one line under the `parseSizes` paragraph: `(Milestone 3 feature 1 replaced parseSizes with DevCheck.manifestSizes, reading /manifest.js, when / became the demo page.)` and the same note where `runAll` step 2 says "GET `/`". Do not rewrite the rest.

## Test plan

Run with `npm test` (`node --test`). New and changed tests:

**`test/demo.test.js` (new)** — the demo files themselves: semantic page structure; stylesheet in head, `manifest.js` then `demo.js` at the end of body; the iframe's id/title/src/width/height; no dev-check mention in any demo file; CSS has no `@import`/external/absolute `url()` and styles the frame; `demo.js` is ES5 classic, defines only `Demo`, keeps an existing `Demo`; `Demo.sizeNames` order/dedupe, malformed entries and manifests, reads only its argument, works on the real `manifestSource(listSizes(ROOT))`.

**`test/build.test.js` (added at the end)** — `buildDemo`/`manifestSource` exported; `manifestSource` is ES5 and evaluates to `{ sizes: [{ size }] }` in order, `[]` for none; `buildDemo` copies flat, byte for byte, skips dotfiles, writes the manifest, returns `{ dir, files }`; leaves size folders alone; throws and writes nothing for no index / `demo/manifest.js` / a subfolder; `build` with `demo/` puts the demo next to the size folders and still returns one result per size; the manifest lists exactly the sizes built; no `demo/` → nothing at the root; a failing size stops before the demo; real build root = exactly `demo.css, demo.js, index.html, manifest.js` + the three size folders, demo files byte-identical to `demo/`; no root file is a copy (by bytes) or namesake of any `src/` or `dev/` file; the page holds no banner code (scripts exactly `manifest.js`, `demo.js`; stylesheet exactly `demo.css`; no inline style; every reference relative, valid encoding, not a shared banner file; no `Enabler.js`/`2mdn.net`/GSAP/Tween/`devDynamicContent` text; never defines `Banner`); the iframe is `300x250/?row=en`, 300×250, titled, and `dist/300x250/index.html` exists. The existing test `build: the real dist/ holds no dev file and no reference to the check` now also covers the demo files (unchanged code).

Existing build tests: **none change.** They stay valid because fixture roots have no `demo/` folder and `build()`'s return value and CLI stdout are unchanged.

**`test/serve.test.js`** — changed (these asserted the old listing):
- `server: / lists the sizes` → **replaced by** `server: / serves demo/index.html byte for byte`.
- The two loop tests `server: / lists every size, ${size} included` → **replaced by** `server: /manifest.js lists every size, ${size} included`.
- `server: / links to the combination check page` → **replaced by** `server: / does not link to the dev check, which is still served at /dev/check.html`.
- `server: imageDelayMs delays successful image responses only, bytes unchanged`: its undelayed-URL row `['/', 200]` → `['/manifest.js', 200]` (its fixture has no `demo/`, so `/` is 404 now).

Added: `resolveDemoFile` exported; resolves `/`, `/index.html`, `/demo.js`, `/demo.css` to absolute `demo/` paths; `null` for nested, hidden, missing, escaping, malformed, no-leading-slash and no-`demo/` cases; real demo files served with their types and a query on `/` still serves the page; `/manifest.js` equals `manifestSource(listSizes(ROOT))` as JavaScript; `/manifest.js` generated without `demo/` (and `/` 404 there) and wins over a stale `demo/manifest.js`; demo-route 404s; size routes and redirects still work beside `demo/`; `HEAD /` and `POST /`.

**`test/overflow-check.test.js`** — changed: the exports list has `manifestSizes` instead of `parseSizes`; the `parseSizes` test → **replaced by** `manifestSizes: …` and `runAll reads the size list from /manifest.js, not from the / page` (source check: loads `'/manifest.js'`, calls `DevCheck.manifestSizes(window.DemoManifest)`, no `request('/'`, no `parseSizes`); `combinations: the real sizes and Banner.ROW_KEYS give the twelve combinations` builds its size list from `manifestSource` instead of a fake listing.

**`test/repo.test.js`** — `demo` added to `repo layout folders exist`; new `demo/ holds only the demo page, its script and its stylesheet`.

Current state: these tests fail until the feature is built (missing `demo/`, `buildDemo`, `manifestSource`, `resolveDemoFile`, `manifestSizes`); all other tests pass. A scratch prototype of exactly this spec passed the full suite (548 tests).

## Acceptance criteria

- [ ] `npm test` passes with no test file edited.
- [ ] `npm run build` then `ls dist` shows `300x250 300x600 728x90 demo.css demo.js index.html manifest.js` and nothing else; stdout is the same three `dist/<size>: 17 files` lines as before.
- [ ] `git diff --stat -- src/` is empty, and the test files are exactly as the spec left them.
- [ ] By eye, `npm run dev`, headless or normal Chrome, one tab at a time, real time:
  - http://localhost:8080/ shows the header ("Vela Air dynamic banner") and the 300x250 London banner centred in a white panel; after ~13 s the end frame shows "London → Rome", "Rome is closer than you think", "from £39", "Book now", and in the console of the iframe `Banner.fitProblems` and `Banner.offerProblems` are `[]`. On the page, `Object.keys(window)` includes `Demo` and `DemoManifest` but not `Banner`, `Enabler`, `gsap`, `dynamicContent`; `Demo.sizeNames(DemoManifest)` is `['300x250','300x600','728x90']`.
  - `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n'` gives 200 for `/`, `/index.html`, `/demo.js`, `/demo.css`, `/manifest.js`, `/300x250/`, `/728x90/?row=de`, `/300x600/?row=broken`, `/dev/check.html`, `/dev/overflow-check.js`; 301 to `/<size>/` for `/300x250`, `/728x90`, `/300x600`; 404 for `/dev/` and `/nope`.
  - http://localhost:8080/dev/check.html runs to `Done: 12 combinations, 0 with problems.` (~2.3 min, foreground tab), in the order 300x250, 300x600, 728x90 × en, de, hu, broken.
- [ ] By eye, the built site at a sub-path: `node build/build.js /tmp/site/some/base`, `cd /tmp/site && python3 -m http.server 8094`, open http://127.0.0.1:8094/some/base/ : the same page, styled, with the banner playing from `/some/base/300x250/?row=en`. (Clarification: `/tmp/site` stands for any writable scratch folder; an agent session uses its scratchpad, and any free port works.)

Verified on the prototype (2026-12-06, headless Chrome via CDP, real time, one tab): all of the above, including the 12/12 clean dev check (results in 300x250 → 300x600 → 728x90 order) and the sub-path static run. Expected console noise: Enabler's "Permissions policy violation: unload" and a `/favicon.ico` 404.
