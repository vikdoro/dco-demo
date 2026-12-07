# 6. Static backup images

Status: done

Milestone 4, feature 6. See [README](README.md#6-static-backup-images) and [plan.md](../../plan.md#4-package-and-publish) ("A static backup image per size").

## Goal

Studio / DV360 takes a static backup image for each HTML5 creative, uploaded **next to** the zip, not inside it. This feature adds one PNG per size, showing the banner's CTA end frame for the London (en) row with its destination scene (Rome) and the 1px border, and publishes them with the site:

- `npm run backup` (a dev script) renders the images from the real banner in headless Chrome and writes them to `backup/<size>.png` in the repo. The images are **committed**.
- `npm run build` copies them, unchanged, into `dist/backup/<size>.png` and fails, all-or-nothing, if one is missing or wrong.
- The demo page links each image in its Download group, right after the size's zip.

The zips, their weights and the budget check stay exactly as they are.

## Non-goals

- No image inside any zip, and no change to `build/zip.js`, the weight table, `BUDGET_BYTES` or `overBudget`.
- The build never starts Chrome and never renders anything. It stays dependency-free and deterministic.
- No JPG or GIF output, no image optimiser, no npm package (no Puppeteer, Playwright or `ws`).
- No backup image for any row except `en` (London → Rome), and no per-market images.
- No change to `src/` (the banner), to `build/serve.js`, to `demo/index.html` or to `demo/demo.css`.
- The dev server's `/manifest.js` does not change: it stays sizes-only, so the dev page shows no download or image links (as today).
- No weight shown for the images on the page.

## Decisions

1. **Committed images, copied by the build.** Headless Chrome is not on every machine, rendering takes about 11 s per size and needs the network (the Enabler and GSAP load from Google), and font rendering differs by OS. So rendering is a dev step (`npm run backup`), its output is committed under `backup/`, and the build only checks and copies. `.gitignore` does not ignore `backup/` (checked; a test keeps it that way).
2. **Required only when `<root>/backup/` exists**, the same rule as `demo/`. The real repo has the folder, so a missing image fails the real build. The many fixture roots in the existing tests have no `backup/` folder and build as before.
3. **Checked twice with one set of rules.** `build/backup.js` holds the naming, the PNG header reader and the 40 KB check. The render script checks every image before writing it, and the build checks every image before copying it. `BACKUP_LIMIT_BYTES = 40000` is written once (a KB is 1000 bytes, as everywhere in this milestone).
4. **PNG at 1x is enough.** Measured on 2026-12-07 (headless Chrome, `--headless=new`, macOS, `deviceScaleFactor: 1`, `?row=en`, about 11.2–11.6 s after navigation), `Page.captureScreenshot` gave 8-bit RGB PNGs of **18 972 bytes (300x250), 17 767 bytes (728x90) and 26 956 bytes (300x600)**, all well under 40 000. No optimiser is needed. If a later change pushes one over, the script refuses to write it and says by how much (no silent pass); the fix is then a design question, not a script change (see Open questions).
5. **The images show the banner as served, border included.** The 1px `#b2b2b2` overlay (`.banner::after`, feature 5) is part of the banner, so it is in the screenshot. The measured images show it on all four edges.
6. **Rendered from the dev server, which serves the built bytes.** The script cannot render from `build()` output, because the real build already requires the images it is about to make. It starts `build/serve.js`'s `createServer({ root })` on port 0 (an OS-chosen ephemeral port on 127.0.0.1, never 8000 or 8081). The dev server serves exactly the files `buildSize` copies (same overlay rule, already proved file by file by `build.test.js` "the overlay agrees with the dev server for every file").
7. **Demo links: zip, then image, per size.** One `a.download-link` for `backup/<size>.png` straight after that size's zip link, text `<size>.png`, `aria-label="<size>.png, static backup image"`, `download` attribute. The image link is only made when the size's zip link is made, so the pair stays together. Same class, so the existing CSS (and the 44 px phone target) applies with no CSS change.

## Behavior

### `build/backup.js` (new, CommonJS, `node:` built-ins only, or none)

```js
const BACKUP_LIMIT_BYTES = 40000; // the one place the limit is written
const BACKUP_DIR = 'backup';      // <root>/backup/ (source) and <outDir>/backup/ (published)

sizeDimensions(size)        // { width, height } for /^[1-9]\d*x[1-9]\d*$/, else null (never throws)
backupPath(size)            // 'backup/<size>.png' (POSIX, relative); throws an Error whose message contains String(size)
                            //  for anything sizeDimensions rejects
pngDimensions(data)         // { width, height } from the IHDR chunk, else null (never throws)
backupProblems(size, data, limit = BACKUP_LIMIT_BYTES)   // string[]; [] means the image is fine
```

- `pngDimensions(data)`: `data` must be a `Uint8Array` (a `Buffer` is one) of at least 24 bytes with the 8-byte PNG signature `89 50 4E 47 0D 0A 1A 0A`, then a first chunk of length 13 (big-endian at offset 8) and type `IHDR` (offset 12); width and height are the big-endian uint32s at offsets 16 and 20 and must both be above 0. Anything else (wrong signature, JPEG, GIF, text, truncated, non-bytes) gives `null`. Only the header is read.
- `backupProblems(size, data, limit)`:
  - `backupPath(size)` first, so a bad size throws (message contains the size).
  - `data` not a `Uint8Array` → `TypeError`. `limit` not a safe integer ≥ 1 → `TypeError`.
  - Then, in this order, at most one of the first two lines, plus the third if it applies:
    - not a PNG: `backup/<size>.png is not a PNG file`
    - wrong dimensions: `backup/<size>.png is <w>x<h>, not <size>`
    - over the limit: `backup/<size>.png is <n> bytes, <over> bytes over the <limit>-byte limit` (`1 byte` when over by one)
  - Exactly `limit` bytes passes.

### The build (`build/build.js`)

- `require('./backup.js')` (allowed next to `./zip.js`).
- `'backup'` is a reserved size name, checked next to `'zips'` with the same wording: `Size name "backup" is reserved for <outDir>/backup/`.
- When `<root>/backup/` is a directory, for **every** size being built (whether or not the size itself built cleanly), in the staging step:
  - The source is `<root>/backup/<size>.png` (`path.join(root, ...backupPath(size).split('/'))`).
  - Missing → problem `Size "<size>": no backup image backup/<size>.png (render it with npm run backup)`.
  - Exists but is not a regular file (checked with `lstat`: a symlink or folder) → `Size "<size>": backup/<size>.png is not a regular file`. Symlinks are not followed, like size folders.
  - Otherwise each line of `backupProblems(size, bytes)` → `Size "<size>": <line>`.
  - A clean image is copied byte for byte to `<staging>/backup/<size>.png`.
  - A size name `backupPath` rejects (fixture names like `a`) → `Size "<size>": <its message>`.
- All problems (sizes, demo and images) are collected and thrown together, exactly as today (`err.problems`, `err.message = problems.join('\n')`), staging removed, an outDir the build created removed, an existing outDir left byte-for-byte as it was. Nothing in `dist/` is touched before every check has passed.
- Other files in `<root>/backup/` (images of sizes not being built, notes) are ignored and not copied.
- On success, `<outDir>/backup/` is the build's own folder, like `zips/`: it is always removed, then replaced by the staged one when there is one. So no stale image survives, and a root without `backup/` leaves no `<outDir>/backup/`.
- Each result gains `backup: <absolute path of <outDir>/backup/<size>.png>` only when the image was copied. `size`, `dir`, `files`, `zip` and `bytes` are unchanged.
- `manifestSource` writes an item's `backup` after `zip`, only when it is not `undefined`. `build` passes `backup: 'backup/<size>.png'` for each copied image. The manifest then reads `{ size, bytes, zip, backup }` per size and still ends with `budget`.
- `main()` is unchanged: a bad image is a build error (one error line each, exit 1, no table), and the weight table and budget line are the same as before.

### The render script (`dev/render-backup.js`, `npm run backup`)

`package.json` gets `"backup": "node dev/render-backup.js"`. CommonJS; requires only `node:` built-ins and `../build/backup.js`, `../build/build.js` (for `listSizes`) and `../build/serve.js` (for `createServer`). It uses Node's global `WebSocket` for CDP (Node ≥ 22; the repo runs 26). The run is guarded by `if (require.main === module)`. Requiring the file starts nothing.

Exports **exactly** (pure, tested):

```js
ROW                         // 'en': the London row
bannerUrl(origin, size)     // origin without trailing slash + '/<size>/?row=en'; throws (message contains the size) for a bad size
captureClip(size)           // { x: 0, y: 0, width, height, scale: 1 }; throws (message contains the size) for a bad size
pickSizes(args, available)  // [] args → every available size, in that order; else the named ones in the given order, each once;
                            // unknown → Error 'Unknown size "<name>": the sizes are <available joined with ", ">';
                            // no available sizes → Error starting 'No sizes'
findChrome(env, isFile)     // env.CHROME_PATH when non-empty (Error naming CHROME_PATH and the path when !isFile(it));
                            // else the macOS Chrome '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' when isFile;
                            // else Error 'No Chrome found: set CHROME_PATH to the Chrome binary'
```

The run (`node dev/render-backup.js [size ...]`, by hand, not tested):

1. `sizes = pickSizes(process.argv.slice(2), listSizes(root))`. `chrome = findChrome(process.env, isRegularFile)`.
2. Start `createServer({ root })` on `listen(0, '127.0.0.1')`.
3. Launch Chrome with `--headless=new --remote-debugging-port=0 --user-data-dir=<fresh mkdtemp> --hide-scrollbars --no-first-run --no-default-browser-check about:blank`. Read the browser WebSocket URL from stderr (`DevTools listening on ws://…`).
4. Over one WebSocket: `Target.createTarget({ url: 'about:blank' })`, then `Target.attachToTarget({ targetId, flatten: true })`, and send page commands with that `sessionId`. **One tab, one size at a time.**
5. For each size:
   - `Emulation.setDeviceMetricsOverride({ width, height, deviceScaleFactor: 1, mobile: false })`.
   - `Page.navigate({ url: bannerUrl(origin, size) })`.
   - Poll `Runtime.evaluate` every 100 ms until `#banner` has `is-ready` (give up after 20 s: failure "never became ready"). It took about 2.6–2.9 s in the measured run.
   - Wait `Banner.timelineDuration(Banner.FRAMES) * 1000 + 500` ms, read from the page (5.6 s today; the same wait as `DevCheck.runAll`).
   - Check before capturing (each failure is a problem for that size): `#banner` does not have `no-image` (the destination scene loaded); `Banner.fitProblems` is an empty array; `.cta`'s computed opacity is `'1'`.
   - `Page.captureScreenshot({ format: 'png', clip: captureClip(size) })`, decode the base64.
   - `backupProblems(size, bytes)`. If the size has no problems, write `backup/<size>.png` (create `backup/` if needed). If it has any, do **not** write into `backup/`: write the bytes to a fresh `os.tmpdir()` file and print its path with the problems.
6. Print one line per size (`<size>  <bytes> bytes  backup/<size>.png`, or `<size>  FAILED: <problem>` for each problem). Exit code 0 when every size was written, else 1.
7. Always clean up: close the WebSocket, kill Chrome **and wait for its `exit`** before removing the profile folder (removing it earlier fails with `ENOTEMPTY`, as seen in the prototype), and close the server.

`dev/` is served flat by the dev server at `/dev/<name>`, so `/dev/render-backup.js` becomes fetchable on the dev server. That is harmless (dev only, never built). Nothing loads it in a page.

### The images (`backup/`)

- `backup/300x250.png`, `backup/728x90.png`, `backup/300x600.png`, made by `npm run backup` and committed by the user. Nothing else is in `backup/`.
- Each is a PNG of exactly its size (from the header), at most 40 000 bytes, a regular file, not git-ignored.
- By eye: the CTA end frame of the London row: route pill "London → Rome", "Vela Air", the Rome scene, the "LAST SEATS" badge, the headline "Rome is closer than you think", "Travel Jan to Mar 2027", "from £39", the yellow "Book now" button, and the grey 1px border on all four edges.

### The demo page (`demo/demo.js`, ES5)

- `Demo.backupHref(entry)`: `entry.backup` when `entry` is an object whose `size` is a `<digits>x<digits>` string and `backup === 'backup/' + size + '.png'` exactly, else `''`. Like `Demo.zipHref`. Pure.
- `Demo.sizeInfo(manifest)` items gain a fifth key: `{ size, bytes, label, href, backup }`, where `backup` is `Demo.backupHref(entry)` of the first entry of the size (`''` for the dev manifest, older manifests and bad paths).
- `Demo.createDownloads(env)`: for each size it links (the existing rules: first entry wins, zip link checked by `zipHref`), right after the zip `<a>`, when `Demo.backupHref({ size: entry.size, backup: entry.backup })` is not `''`, it adds one more `<a>` with `class="download-link"`, `href` = that path, `download=""`, text `<size>.png`, `aria-label="<size>.png, static backup image"` and no `target`. It returns the **number of links made** (zip plus image links; with no images, that is the same number as before). `#downloads` is shown when at least one link was made.
- Update the header comment block ("Weights and downloads") to name `Demo.backupHref` and the new `sizeInfo` key.
- No other change. `demo/index.html` and `demo/demo.css` are untouched. The page names no image, since the links come from the manifest.

## Design: files

| File | Change |
|---|---|
| `build/backup.js` | new: the helpers above |
| `build/build.js` | reserve `backup`; check and stage images when `<root>/backup/` exists; move `backup/` in with `zips/`; `backup` in results and the manifest; update the header comment |
| `dev/render-backup.js` | new: the render script |
| `package.json` | `"backup": "node dev/render-backup.js"` |
| `backup/300x250.png`, `backup/728x90.png`, `backup/300x600.png` | new, from `npm run backup` |
| `demo/demo.js` | `Demo.backupHref`, the `backup` key in `sizeInfo`, the image link in `createDownloads`, the comment |

Sketch of the build's staging step (it fits the existing loop; write it in the file's style):

```js
const backupSource = path.join(root, BACKUP_DIR);
const hasBackups = isDirectory(backupSource);
// ... after the per-size build/zip loop, still before the problems check:
if (hasBackups) {
  for (const size of sizes) {
    try { /* backupPath, lstat, read, backupProblems, copy to staging/backup/ */ }
    catch (err) { problems.push(/* 'Size "<size>": ' prefix unless the message already names it */); }
  }
}
// ... after zips/ is moved in:
fs.rmSync(path.resolve(outDir, BACKUP_DIR), { recursive: true, force: true });
if (fs.existsSync(path.join(staging, BACKUP_DIR))) fs.renameSync(path.join(staging, BACKUP_DIR), path.resolve(outDir, BACKUP_DIR));
```

## Test plan

New: `test/backup.test.js`

- `build/backup.js`: exports, built-ins only, `40000` written once in `build/ demo/ dev/ src/` (only in `build/backup.js`; the check needs `dev/render-backup.js` to exist).
- `backupPath`, `sizeDimensions`, `pngDimensions` against real PNGs encoded in the test (signature, IHDR, zlib IDAT, IEND, real CRCs; padded to exact byte counts with a `tEXt` chunk), plus JPEG, GIF, truncated, bad-signature, non-IHDR and non-byte inputs.
- `backupProblems`: clean, exactly 40 000 bytes, 40 001, wrong dimensions, not a PNG, two problems at once, a custom limit, type errors.
- The committed images: exist, regular files, exact dimensions from the header, ≤ 40 000 bytes, not git-ignored. `backup/` holds exactly the three.
- Build with fixture roots: byte-for-byte copy, only built sizes copied, `result.backup`, manifest key order `size, bytes, zip, backup`, zips **byte-identical** with and without `backup/`, no PNG in any zip, same weights. Without `backup/`, no folder and no key. Stale `<outDir>/backup/` replaced or removed. A missing image fails with the exact line and leaves outDir unchanged with no staging left. Bad images and a bad size are reported together and an outDir the build created is removed. Symlink and folder are refused. `backup` is reserved. `manifestSource` writes `backup`. CLI: exit 1, the line, no table.
- Real build: `dist/backup/` = the committed images, manifest entries carry `backup`, each zip holds exactly `sizeFiles`.
- Dev server `/manifest.js`: sizes only (passes today and must keep passing).
- `package.json` `backup` script. Render script: its requires, no port 8000/8081, no npm packages, nothing runs on require, exact export list. `ROW`, `bannerUrl`, `captureClip`, `pickSizes`, `findChrome`.

Added to `test/demo.test.js` (section "backup image links"): `Demo.backupHref` rules; `sizeInfo().backup`; `createDownloads` order zip, png, zip, png…, attributes, aria-label and return count; no image link without its zip, for bad paths or twice; `Demo.start` with a built manifest and with the dev manifest; real build links to real PNGs; `demo/index.html` names no image.

Existing tests changed by this spec (already done by the planner):

- `test/repo.test.js` "dev/ holds only…": now also lists `render-backup.js`.
- `test/build.test.js` "build.js uses only Node built-ins": also allows `./backup.js`. "real build: dist/ root holds exactly…": `backup` among the root folders, and `backup` in each manifest entry.
- `test/demo.test.js` "Demo.sizeInfo: href is the checked zip link…": the exact objects now carry `backup: ''`. "real build: every download link…": `SIZES.length * 2` links (each still a real file named like its text).

The Chrome run itself is not unit-tested; it is the by-eye acceptance step below.

Run: `npm test`. Before this feature: 875 tests pass. With the planner's tests added: 913 tests, **39 fail** (all because the feature is missing: no `build/backup.js`, no `dev/render-backup.js`, no `backup/` images, no `Demo.backupHref`, the build not copying or requiring images, no `backup` script), 874 pass.

## Acceptance criteria

- [ ] `npm test` passes, all tests (913 at spec time), with no test edited.
- [ ] `npm run backup` (headless Chrome on this Mac, network on, one tab) prints three lines, writes `backup/300x250.png`, `backup/728x90.png`, `backup/300x600.png`, and exits 0. Record each byte count in the report (expected near 19.0 / 17.8 / 27.0 KB). `npm run backup -- 300x250` renders only that size. `npm run backup -- 160x600` exits non-zero with the "Unknown size" line.
- [ ] By eye, open each of the three PNGs. Each shows the CTA end frame of the London row: "London → Rome", the Rome scene (not a plain background, so the image loaded), "LAST SEATS", the headline, "Travel Jan to Mar 2027", "from £39", the yellow "Book now" button fully visible, and the 1px grey border on all four edges. Nothing is cut off and there are no scrollbars.
- [ ] `npm run build` exits 0 and prints the same three weights as before this feature (the zips are byte-identical: compare `shasum dist/zips/*.zip` before and after). `dist/backup/` holds the three PNGs, and `dist/manifest.js` has a `backup` per size.
- [ ] Move `backup/728x90.png` away and run `npm run build`: it exits 1 with `Size "728x90": no backup image backup/728x90.png (render it with npm run backup)` and `dist/` is unchanged. Move the file back.
- [ ] `git check-ignore backup/300x250.png` prints nothing (exit 1). `git status` shows `backup/` as new files to be committed by the user.
- [ ] Built site by eye: serve `dist/` with a static server on a free port (not 8000, 8080 or 8081; e.g. `python3 -m http.server 8913 -d dist`), open `http://localhost:8913/`. The Download group reads `300x250.zip 300x250.png 300x600.zip 300x600.png 728x90.zip 728x90.png`, and clicking a `.png` link downloads the image. With `npm run dev` the Download group stays hidden, as before.
- [ ] `/dev/check.html` on the dev server still reports "Done: 12 combinations, 0 with problems." (the banner is unchanged; a quick confidence check).

## Open questions

1. If a later design change pushes an image over 40 KB (most likely 300x600), the plan is to drop to an 8-bit palette by hand or render a JPG. Neither is in scope. Default: the script fails loudly and we decide then.
2. Fonts: the images are rendered with this Mac's system font (the banner uses the system stack). On another OS a re-render will differ slightly. Default: images are rendered on the user's Mac and committed. Re-render only when the banner changes. Even on the same Mac a re-render is not byte-stable: four runs of `npm run backup -- 300x250` alternated between two files (18 972 and 18 987 bytes) that differ only in the anti-aliasing of the "Book now" label (302 pixels in a 62x11 box), the same by eye. So `git status` showing a changed image after a re-render is not by itself a banner change.
