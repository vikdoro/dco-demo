# 3. Weight budget check

Status: done

Milestone 4, feature 3. See [README](README.md#3-weight-budget-check) and [plan.md](../../plan.md#4-package-and-publish).

## Goal

`npm run build` prints a table of each size's zip weight in bytes and exits non-zero when any zip is over the 150 KB budget (150 000 bytes, KB = 1000 bytes; exactly 150 000 passes). The failure message names the size and how many bytes it is over. The limit is written once, in `build/build.js`, and reaches the demo page through the generated `dist/manifest.js`, so the build and the page use the same number. Feature 7's `npm run publish` relies on the exit code to stop before deploying.

Milestone 3 feature 7 already writes the zips and the manifest weights (`docs/milestones/03-demo-page/07-zips-and-weight-manifest.md`); this feature only adds the check, the table and the budget line.

## Non-goals

- No change to the zip writer (`build/zip.js`), the zip layout, the manifest's size entries, or what counts as weight (the zip file's size on disk).
- No rollback of `dist/` on failure: an over-budget build still writes everything (zips, manifest, demo) so the heavy zip can be inspected; only the exit code says it failed. Half-written `dist/` on a bad size is feature 4.
- No budget in dev: `build/serve.js` is unchanged and its `/manifest.js` has no `budget` (it has no weights either).
- No over-budget marking on the page. A dist with an over-budget size never passes the build, so the page only states the budget.
- No KB in the CLI output: it prints exact bytes. KB formatting stays in the page (`Demo.formatWeight`).
- No env var or flag to change the limit. Tests inject it through `main({ limit })`.
- No change to `src/`, `dev/`, `demo/demo.css`, `package.json`.

## Behavior

### Where the limit lives (decision)

`BUDGET_BYTES = 150000` in `build/build.js`, exported. It is the only place the number is written in `build/`, `demo/`, `dev/` or `src/` code (comments do not count). The build passes it into `manifest.js` as a top-level `budget` key; the page reads `DemoManifest.budget` and formats it with the existing `Demo.formatWeight` (which uses `Demo.KB`, the one 1000-byte KB).

Why: the page is a plain ES5 browser script and the build is Node; the manifest is already the generated bridge between them (sizes, weights, zip links). Rejected: a shared `demo/budget.js` that both `require` and `<script>` load (couples the build to `demo/`, adds a UMD shim and a file to dist); a second copy in `demo.js` (two numbers to keep in step).

### `build/build.js`

`module.exports = { listSizes, sizeFiles, buildSize, buildZip, buildDemo, manifestSource, build, BUDGET_BYTES, overBudget, weightTable, main }`.

**`BUDGET_BYTES`**: `150000`. Comment: 150 KB of 1000 bytes per size's zip, Google-hosted libraries not counted.

**`overBudget(results, limit = BUDGET_BYTES)`** → a new array of `{ size, bytes, over }` (keys in that order), one per result whose `bytes > limit`, in the results' order, `over = bytes - limit`. Pure; the input is not changed.
- `bytes === limit` passes. `[]` → `[]`.
- `limit` must be a safe integer ≥ 1, else `TypeError` (`0`, `-1`, `1.5`, `NaN`, `Infinity`, `'150000'`, `null`, `2 ** 53`).
- Each result's `bytes` must be a safe integer ≥ 0, else `Error` whose message contains the result's `size`. A missing weight never passes silently.

**`weightTable(results)`** → an array of lines (no newlines in them): a header `size` / `bytes`, then one row per result in the given order. Column 1 is left-aligned and padded to `max(4, longest size name)`; then two spaces; column 2 (`String(bytes)`) is right-aligned to `max(5, longest number)`. No trailing spaces. Pure.

```
size     bytes
300x250  18927
300x600  18971
728x90   18981
```

`weightTable([])` → `['size  bytes']`.

**`manifestSource(sizes, budget)`**: new optional second argument. When `budget !== undefined`, the manifest object is `{ sizes, budget }` (key order: `sizes` then `budget`); otherwise the text is exactly what it is today (`manifestSource(x, undefined) === manifestSource(x)`). No validation here. Still an ES5 classic script defining only `DemoManifest`.

**`buildDemo({ root, outDir, sizes, budget })`**: passes `budget` through to `manifestSource`.

**`build({ root, outDir, sizes, budget })`**: `budget` defaults to `BUDGET_BYTES` and is passed to `buildDemo`, so `dist/manifest.js` gets `"budget": 150000` after `"sizes"`. `build` itself does **not** check the budget: it returns the results as before (tests build fixtures with any weights). Without `demo/` there is no manifest, as before.

**`main(options)`** → exit code `0` or `1`; the CLI's whole body, injectable. Options, all optional:
- `root` (default `path.join(__dirname, '..')`), `outDir` (default `<root>/dist`), `cwd` (default `process.cwd()`), `limit` (default `BUDGET_BYTES`), `build` (default this module's `build`), `log` (default `console.log`), `error` (default `console.error`). `log`/`error` take one line each, with no newline.

In order:
1. Validate `limit` (same rule as `overBudget`); invalid → `error(message)`, return `1`, `build` not called.
2. `results = build({ root, outDir, budget: limit })` — exactly these three keys, called once. A throw → `error(err.message)`, nothing logged, return `1` (today's error path).
3. `over = overBudget(results, limit)`; a throw (bad `bytes`) → `error(message)` (it names the size), return `1`.
4. `log('Built into ' + shown)`, where `shown` is `outDir` relative to `cwd` when inside it and not equal to it, else `path.resolve(outDir)` (today's rule for paths).
5. `log` each line of `weightTable(results)`.
6. No size over → `log('All within the ' + limit + '-byte budget.')`, return `0`.
7. Otherwise, for each item of `over`, in order: `error('Over budget: <size> is <bytes> bytes, <over> byte[s] over the <limit>-byte budget.')` — `byte` when `over === 1`, else `bytes` — and return `1`. No "All within" line.

**CLI** (`require.main === module`): `process.exitCode = main({ outDir: process.argv[2] ? path.resolve(process.argv[2]) : undefined })`. The old per-size line (`dist/300x250: 17 files, dist/zips/300x250.zip: 18927 bytes`) is replaced by the table. Update the file's header comment (budget, table, `main`).

`npm run build` today:

```
Built into dist
size     bytes
300x250  18927
300x600  18971
728x90   18981
All within the 150000-byte budget.
```

Over budget (example, stderr):

```
Over budget: 300x600 is 150001 bytes, 1 byte over the 150000-byte budget.
```

### Demo page

**`demo/index.html`**: right after `#size-note`, an empty hidden line: `<p id="size-budget" class="size-note" hidden></p>`. No number in the HTML. It reuses `.size-note`'s style; no CSS change.

**`demo/demo.js`** (ES5, inside the existing IIFE, near `formatWeight`/`sizeInfo`):
- **`Demo.manifestBudget(manifest)`** → `manifest.budget` when `manifest` is a non-null object and `budget` is a number that is a whole number from 1 to 2^53 − 1; else `null`. Pure; works for an object from another realm.
- **`Demo.showBudget(env)`**, `env = { document, budget, sizeInfo }` → `true` when shown. Reads only `env`.
  - `#size-budget` missing → return `false`, no throw (older pages and fakes stay valid).
  - Shown when `budget` passes the same rule as `manifestBudget` **and** `sizeInfo` is array-like with at least one non-null object item whose `label` is a non-empty string (i.e. at least one weight is on the page): `textContent = 'Budget: ' + Demo.formatWeight(budget) + ' per zip.'` (→ `Budget: 150.0 KB per zip.`), `hidden = false`.
  - Otherwise `textContent = ''`, `hidden = true`, return `false`.
- **`Demo.start`**: after `Demo.createDownloads(...)`, call `Demo.showBudget({ document, budget: Demo.manifestBudget(manifest), sizeInfo: info })`.
- Header comment: list `manifestBudget` and `showBudget` under "Weights and downloads"; change the `Demo.KB` comments so they no longer claim the budget is `150 * KB` in the page (the budget now comes from the manifest; KB is only for labels).

Results: built page → `Budget: 150.0 KB per zip.` under the weight note; dev server (no weights, no budget) and a missing manifest → hidden.

## Test plan

Run with `npm test` (`node --test`).

**`test/budget.test.js` (new)**, build side, no real 150 KB file (fake `build` results or a small `limit`):
- Exports and `BUDGET_BYTES === 150000`.
- The limit is written once: exactly one `150000`-style literal in `build/build.js` code, none in other `build/`, `demo/`, `dev/`, `src/` code; `demo/index.html` has no `150`.
- `overBudget`: boundary (150 000 passes, 150 001 over by 1), order and key order, input unchanged, custom limit, bad limit → `TypeError`, bad `bytes` → `Error` naming the size.
- `weightTable`: exact lines for the real sizes, widening columns, empty input, no trailing spaces.
- `main` with a fake `build`: exact stdout lines within budget; build called once with `{ root, outDir, budget }`; exactly 150 000 passes; one byte over → 1 with the exact message and the table still printed; several over → one line each, plural; custom limit in check and messages; bad limit → nothing built; build throws → message only; bad `bytes` → 1 naming the size; `shown` path rule.
- `main` over a small fixture repo with the real `build` and `limit` = heavier zip − 1 → fails by 1 byte; the manifest still has the weights and `budget` = that limit.
- `manifestSource(sizes, budget)` key order, and unchanged text without a budget; `build` writes `BUDGET_BYTES` by default or the given budget; `build` does not throw over budget.
- Real CLI into a tmp folder: exit 0, empty stderr, exact header/footer, three rows whose bytes equal the manifest and the zip files; manifest `budget === BUDGET_BYTES`. Two CLI builds give byte-identical zips and manifest.

**`test/demo.test.js` (appended section)**: `Demo.manifestBudget` valid/invalid; `index.html` markup; `Demo.showBudget` shown text for 150 000 and 2000 (proves the number comes from the budget), hidden cases, missing element; `Demo.start` with built/other/no-budget/dev/missing manifests; real build page shows `Budget: 150.0 KB per zip.` from `dist/manifest.js`.

**`test/build.test.js`: existing tests changed knowingly** (each has a comment):
- `CLI: node build/build.js <outDir> builds every size there and exits 0`: checks one `<size>  <bytes>` row per size instead of the old line format.
- `CLI: the printed weights are the zip sizes on disk`: parses table rows.
- `build: with a demo/ folder …`, `build: the manifest lists exactly the sizes built`, `build: zips/ is rebuilt from scratch …`, `real build: dist/ root holds exactly …`: the expected manifest gains `budget: 150000`.

Current state: 835 tests, 35 fail (missing exports `BUDGET_BYTES`/`overBudget`/`weightTable`/`main`, the `budget` in the manifest, the new CLI output, `#size-budget`, `Demo.manifestBudget`/`showBudget`); 800 pass. A throwaway prototype of exactly this spec (2026-12-07) passed all 835 and `npm run build` printed the table above and exited 0.

## Acceptance criteria

- [ ] `npm test` passes with no test file edited.
- [ ] `git diff --stat -- src/ dev/ build/serve.js build/zip.js demo/demo.css package.json` is empty.
- [ ] `rm -rf dist && npm run build; echo $?` prints exactly the six lines in "Behavior" (three weights, about 18 900 bytes each) and `0`; `cat dist/manifest.js` shows the same bytes per size and `"budget": 150000` after `"sizes"`.
- [ ] Determinism: `shasum dist/manifest.js dist/zips/*.zip`, `npm run build` again, same hashes.
- [ ] Over-budget by hand: `node -e "process.exitCode = require('./build/build.js').main({ limit: 18950 })"; echo $?` prints the table, `Over budget: 300x600 is 18971 bytes, 21 bytes over the 18950-byte budget.` and `Over budget: 728x90 is 18981 bytes, 31 bytes over the 18950-byte budget.` on stderr, and `1` (then rebuild with `npm run build`). Byte counts may differ slightly if the source changed; the message shape must not.
- [ ] Built page: `python3 -m http.server 8090 -d dist` (any port but 8000/8081), open http://localhost:8090/ → under the weight note, `Budget: 150.0 KB per zip.`; `npm run dev` (port 8080) → no budget line.
