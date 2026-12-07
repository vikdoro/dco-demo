# 8. Google HTML5 validator run

Status: done

Milestone 4, feature 8. See [README](README.md#8-google-html5-validator-run) and [plan.md](../../plan.md) (spec requirements: "a run through Google's HTML5 validator, with the result recorded"; cut line: this feature is cut first).

## Goal

Get the three zips in `dist/zips/` ready for Google's standalone HTML5 validator (https://h5validator.appspot.com/dcm/asset) and give its results a place in `docs/validator.md`.

Google's validator has no CLI or API: it is a web page you upload a zip to. Agents never upload builds to a third-party site, so **the user uploads the zips and records the results by hand**. This feature delivers the parts that can be done offline:

1. `npm run preflight`: builds, then runs a static check of each zip against rules we expect the validator to care about. The check is **our own approximation, not Google's rules**. Its job is to make the user's upload come back clean the first time.
2. `docs/validator.md`: a results template with one empty row per size, upload instructions, and the zip contents that we expect the validator to flag. It says `Status: not run yet` until the user fills every row.

**Done means** the preflight passes on the real build and the template is in place. The actual validator results are a user step, which the orchestrator lists as a by-hand step in the final report. Feature 9's README must say "not run" while `docs/validator.md` still says `Status: not run yet`.

## Decisions

1. **Static preflight, no browser, no network.** It reads the zips with a small zip reader in `build/preflight.js` (Node built-ins only). It does not import `test/read-zip.js`, because test helpers stay out of `build/`. It does not depend on `build/zip.js` either, so a writer bug cannot hide itself. The reader only has to handle what `build/zip.js` writes (stored or deflated entries, no zip64), and any zip it can't read counts as a problem.
2. **`npm run preflight` = `node build/build.js && node build/preflight.js`.** The build (with its budget check) runs first, so the preflight never checks stale zips. `build/preflight.js` on its own reads whatever is in `dist/zips/`.
3. **Rules we are reasonably sure of are marked `ours`; numbers and name rules we could not confirm against Google's documentation are marked `unverified`.** Both kinds fail the run. The tag only changes the wording of the doc and the CLI's closing line. We never say the preflight matches Google's validator.
4. **References are checked only where they are static:** `src`/`href` attributes in `index.html` and `url(...)` in `.css` files. Paths built inside JS (feed image URLs) are not checked. Two of them are deliberately missing (see Known flags) and are written up in `docs/validator.md` instead.
5. **`docs/validator.md` is a template, never filled in by an agent.** Tests check its structure only: three rows, and each row is either empty or fully filled with a date. A test cannot check that a result is true. An agent never types a date or verdict into it.

## Non-goals

- No upload, no browser automation of the validator page, no network calls in the preflight or its tests.
- No claim about what Google's validator actually checks. No Studio account upload.
- No change to `src/`, `demo/`, `build/build.js`, `build/zip.js` or the zips' contents. If the preflight finds a real problem in the build, stop and report it; don't fix the banner as part of this feature.
- No checks on JS-built paths, HTML validity, the animation length or CPU use.
- The README (feature 9).

## Behavior

### Rules (`RULES` in `build/preflight.js`)

`RULES` is a frozen array of `{ id, tag, text }`, where `tag` is `'ours'` or `'unverified'`, in this order, with these ids:

| id | tag | Problem when |
|---|---|---|
| `zip-readable` | ours | The buffer is not a readable zip: bad or missing end record, an entry with a method other than 0/8, a CRC mismatch, or an entry that runs past the end. One problem, and no other rule runs. |
| `one-html` | ours | The zip doesn't have exactly one entry ending in `.html` or `.htm` (case-insensitive), or that entry isn't named exactly `index.html` at the zip root. |
| `ad-size` | ours | `index.html` has no `<meta name="ad.size" content="width=W,height=H">` (attribute order and quotes as the build writes them; whitespace around `=` and `,` is allowed), or its W×H differs from the zip's size name (`300x250.zip` → 300, 250). |
| `file-count` | unverified | More than `MAX_FILES` (100) entries. |
| `zip-bytes` | unverified | The zip file is over `BUDGET_BYTES` (150 000, imported from `build/build.js`, not written again). |
| `file-names` | unverified | Any path segment doesn't match `/^[A-Za-z0-9._-]+$/` (spaces, non-ASCII and other symbols fail). Directory entries (names ending in `/`) also fail. |
| `no-junk` | ours | Any path segment is `__MACOSX` or `Thumbs.db`, or starts with `.` (covers `.DS_Store`). |
| `local-refs` | ours | A relative `src=` or `href=` value in `index.html`, or a relative `url(...)` value (quotes stripped) in any `.css` entry, doesn't resolve to an entry in the zip once any `?query`/`#fragment` is stripped. CSS `url()` values resolve relative to the CSS file's folder (`../` allowed). "Relative" means: no scheme (`/^[a-z][a-z0-9+.-]*:/i`, so `https:`, `http:`, `data:` and `file:` are all skipped here), not starting with `/`, and not empty or only a `#fragment`. |
| `no-local-paths` | ours | A `src=`/`href=`/`url()` value starts with `/`, `file:` or a drive letter (`C:`), or any `.html`/`.css`/`.js` entry contains `file://` or `/Users/`. Such a value counts under this rule only, not also under `local-refs`. |
| `https-only` | ours | Any `.html`, `.css` or `.js` entry contains `http://` (case-insensitive). SVG files are not scanned, because their `xmlns` is an `http://` URI. |
| `enabler` | ours | `index.html` has no `<script src="https://s0.2mdn.net/ads/studio/Enabler.js">`, or another `<script src=…>` comes before it. |
| `exits` | ours | Any `.html`/`.js` entry contains `window.open`, `clickTag` (case-insensitive) or `getURL`, **or** no `.js` entry contains `Enabler.exit` (which also matches `Enabler.exitOverride`). |

### `checkZip(size, buf)` (pure)

- The rules that read `index.html` (`ad-size`, the HTML part of `local-refs` and `no-local-paths`, and `enabler`) are skipped when `one-html` failed. Every other rule still runs.

- `size`: the size name, such as `'300x250'`. It must match `/^\d+x\d+$/`; if it doesn't, throw `TypeError`. `buf` must be a `Buffer`; if it isn't, throw `TypeError`.
- Returns an array of problems `{ rule, message }`, in `RULES` order (and in entry-name order within a rule). The array is empty when the zip is clean. `message` is one line that names the offending entry or value: the entry name for the content scans (`no-local-paths` strings, `https-only`, `exits`), the reference for `local-refs` and attribute `no-local-paths`, the entry count for `file-count`, the zip's bytes for `zip-bytes`, and the expected size (such as `300x250`) for `ad-size`.

### `main(options = {})` → exit code

Options, all optional: `root` (default: repo root), `zipsDir` (default `path.join(root, 'dist', 'zips')`), `log`, `error` (one line each; default `console.log` and `console.error`).

1. The sizes come from `listSizes(root)` (from `build/build.js`). If there are none: `error('No sizes under src/sizes/: nothing to check.')`, return 1.
2. For each size, in that order, read `zipsDir/<size>.zip`. If the zip is missing: `error('<size>.zip: missing in <zipsDir>. Run npm run build first.')`. That counts as a failure, and the remaining sizes are still checked.
3. A clean zip: `log('<size>.zip: ok (<n> files, <bytes> bytes)')`. A zip with problems: one `error('<size>.zip: [<rule>] <message>')` per problem.
4. A `.zip` in `zipsDir` that isn't one of the sizes: `error('<name>: not a size under src/sizes/.')`, failure.
5. At the end, on success: `log('Preflight passed for <k> zips.')`. On failure: `error('Preflight failed.')`. Always (via `log`) finish with the line `PREFLIGHT_NOTE`, exported, exactly:
   `This is our own approximation, not Google's validator. Upload each zip at https://h5validator.appspot.com/dcm/asset and record the result in docs/validator.md.`
6. Return 0 only if every size has a clean zip and there are no extra zips. Otherwise return 1.

Exports: `{ RULES, MAX_FILES, ENABLER_URL, VALIDATOR_URL, PREFLIGHT_NOTE, readZipEntries, checkZip, main }`.
- `MAX_FILES = 100`.
- `ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js'`.
- `VALIDATOR_URL = 'https://h5validator.appspot.com/dcm/asset'`.
- `readZipEntries(buf)` returns `[{ name, data }]` in central-directory order, and throws an `Error` on any structural problem.

The CLI is `if (require.main === module) process.exitCode = main();`.

### `package.json`

Add `"preflight": "node build/build.js && node build/preflight.js"`. Leave the other scripts unchanged. Still no dependencies.

Note: `test/deploy.test.js` (feature 7) pins the whole `scripts` object, so any feature that adds an npm script must add it to that test's expected object; for this feature it now also expects `preflight` (the one allowed edit to an existing test).

### `docs/validator.md` (template)

The file must contain all of the following. The wording around them is free, but keep it short.

- Title `# Google HTML5 validator`.
- Directly under the title, the line `Status: not run yet`. It stays until **every** result row has a date and a verdict. When the user fills the last row, they delete that line.
- This exact sentence: `This is Google's standalone HTML5 validator, not an upload to a Studio account.`
- The validator URL `https://h5validator.appspot.com/dcm/asset`.
- A **Before uploading** step: run `npm run preflight` and see it pass. Include the sentence `The preflight is our own approximation, not Google's validator.`
- **How to upload**, as numbered steps for the user: open the URL in a browser, choose or drop `dist/zips/300x250.zip`, wait for the report, then copy the overall verdict and each warning or error into the table and the warnings list. Repeat for `300x600` and `728x90`. Note that the page's wording and layout can change, so the user should copy what the page actually says.
- A `## Results` section with exactly this table header and three rows, in this order, every cell after the size empty:

  ```
  | Size | Zip bytes | Date | Verdict | Warnings | Run by |
  |---|---|---|---|---|---|
  | 300x250 |  |  |  |  |  |
  | 300x600 |  |  |  |  |  |
  | 728x90 |  |  |  |  |  |
  ```
  Filled-row rules (what the test enforces): either every cell after Size is empty, or Zip bytes is a whole number, Date is `YYYY-MM-DD`, and Verdict and Run by are non-empty (Warnings may be `none`). The `Status: not run yet` line is present if, and only if, at least one row is still empty.
- A `## Known flags` section naming what we expect the validator might mention and why it is fine for this demo:
  - The Enabler and GSAP load from Google's CDN (`s0.2mdn.net`), not from the zip.
  - `images/paris.svg` is referenced from `feed.js` but missing on purpose: it is the demo's broken row.
  - `images/simulated-failure.svg` is referenced from `row.js` but never exists: it is the failing-image option.
  - `feed.js` holds the local mock feed (`devDynamicContent`). In real Studio, the dynamic feed replaces it.

## Test plan

- `test/preflight.test.js` (new). Fake zips are made with `zipEntries` from `build/zip.js` in memory, starting from a minimal clean fixture (`index.html` with ad.size, Enabler script, one local script that calls `Enabler.exitOverride`, a CSS file with a `url()` to an image that is present). Then:
  - `RULES` ids, order and tags; the constants; `PREFLIGHT_NOTE` text.
  - The clean fixture → `[]`.
  - One failing case per rule, each checking `rule` and that `message` names the offender: unreadable bytes and a corrupted CRC (`zip-readable`); no HTML, two HTMLs, `Index.html`, `ad/index.html` (`one-html`); missing and mismatched ad.size (`ad-size`); 101 entries (`file-count`); a zip of more than 150 000 random bytes (`zip-bytes`); `my image.png`, `café.png` (`file-names`); `.DS_Store`, `__MACOSX/x`, `Thumbs.db` (`no-junk`); a missing script, a missing CSS `url()` image relative to a `css/` folder, and a query string that still resolves (`local-refs`); `src="/abs.js"` and a `/Users/` string (`no-local-paths`); `http://` in HTML and in JS but not in SVG (`https-only`); no Enabler, and Enabler after a local script (`enabler`); `window.open`, `clickTAG`, and no `Enabler.exit` (`exits`).
  - `checkZip` argument errors.
  - `main` with temp roots: all clean → 0 plus the exact log lines; one missing zip, one bad zip and one extra zip → 1, the remaining sizes still checked, the exact error lines, `PREFLIGHT_NOTE` last; no sizes → 1.
  - The real build: `build()` into a temp `outDir`, then `main({ root: ROOT, zipsDir })` → 0. This is the "preflight passes" acceptance check.
  - `package.json` has the `preflight` script and still has no dependencies. `build/preflight.js` requires only `node:` built-ins and `./build.js`.
- `test/validator-doc.test.js` (new): `docs/validator.md` exists, has the title, the standalone-validator sentence, the URL, the approximation sentence and `npm run preflight`, the results header and exactly three size rows in order, and the row/status consistency rule above. It also mentions `images/paris.svg`, `images/simulated-failure.svg`, `s0.2mdn.net` and `devDynamicContent`. A row-rule unit test runs the same parser on in-memory strings, so the "filled" rules are checked even though the real file is empty.

## Acceptance criteria

- [ ] `node --test test/preflight.test.js test/validator-doc.test.js` passes.
- [ ] `npm test` passes. The new tests are added to the previous 937, and none are skipped or edited.
- [ ] `npm run preflight` exits 0, prints three `ok` lines, `Preflight passed for 3 zips.` and the `PREFLIGHT_NOTE` line.
- [ ] `docs/validator.md` says `Status: not run yet` and every result row is empty. No agent typed a date or verdict.
- [ ] Nothing was uploaded to h5validator.appspot.com or anywhere else.
- [ ] **User step (not part of the executor's work):** upload the three zips at https://h5validator.appspot.com/dcm/asset, fill the rows, and remove `Status: not run yet`. Fix, or add to Known flags, anything the validator reports.
