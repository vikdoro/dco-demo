# 4. Build hardening

Status: done

Milestone 4, feature 4. See [README](README.md#4-build-hardening), [plan.md](../../plan.md#4-package-and-publish) and the backlog item "Multi-size build stops at the first bad size" ([backlog.md](../../backlog.md)).

## Goal

Close five weak spots in `build/build.js` and `build/zip.js` found by earlier checks, so `npm run build` either writes a complete, correct `dist/` or changes nothing and says exactly what is wrong:

1. Symlinked size folders under `src/sizes/` are skipped, as milestone 1's build spec (`01-core-template/05-minimal-build.md`) already says ("Symlinks are not followed").
2. A multi-size build checks and builds **every** size, reports **every** bad size, exits non-zero and leaves `outDir` exactly as it was: no partly written size folders, zips or manifest.
3. Names that differ only by case (`same.js` / `Same.js`) are refused, both in a size's file set and in a zip, because they collide on case-insensitive file systems (macOS, Windows).
4. A build with no sizes at all fails with a clear message instead of passing the budget with an empty table.
5. `weightTable` does not throw on a size name that is not text; `main` rejects such a result through its normal error path.

## Non-goals

- No change to over-budget behaviour (feature 3): an over-budget build still writes everything, prints the table and only the exit code fails. No feature-3 test changes.
- No change to the zip format, entry order, determinism, manifest shape, `BUDGET_BYTES`, the table format or the success output.
- No rollback if the final move into `outDir` itself fails (a `rename` error after every size built fine). That window is a few renames; it is documented, not handled.
- No Unicode normalisation (NFC vs NFD) collision check; only case. `toLowerCase()` (locale-free) is the fold.
- `src/sizes/` or `src/shared/` being a symlink themselves: unchanged (not in the backlog item).
- No change to `buildSize`, `buildZip` or `buildDemo` as standalone functions beyond what is listed below (their existing tests stay as they are).
- No change to `src/`, `demo/`, `dev/`, `build/serve.js`, `package.json`.

## Behavior

### 1. Symlinked size folders are skipped

**`listSizes(root)`**: a size is an entry directly under `<root>/src/sizes/` that is itself a directory, judged by the `Dirent` (`entry.isDirectory()`), so a symlink, even one pointing at a directory, is not listed. Dot-names stay excluded, the list stays sorted, a missing `src/sizes/` still gives `[]`.

**`sizeFiles(root, size)`**: the size folder is checked with `fs.lstatSync`; a symlink (or anything that is not a real directory) → `Error` whose message contains the size name in quotes, e.g. `Unknown size "link": src/sizes/link is not a directory (symlinks are not followed)`. A folder that `lstat` cannot read (missing, or any other `lstat` error such as a permission problem) keeps today's message (`Unknown size "c": no directory src/sizes/c`), as the old `stat`-based check did.

So `build({ root })` never builds a symlinked size, and `build({ root, sizes: ['link'] })` fails naming it.

### 2. Case-only name clashes

**`sizeFiles(root, size)`**: after the overlay, if two keys are equal under `toLowerCase()` but differ (e.g. shared `Same.js` and size `same.js`, or `images/Scene.svg` and `images/scene.svg`), throw `Error` whose message contains `"<size>"` and both names, e.g. `Size "a": "Same.js" and "same.js" differ only by case`. The overlay rule (size file wins) applies only to exact same paths.

**`zipEntries(entries)`** (`build/zip.js`): after the existing per-entry checks, if two names are equal under `toLowerCase()` but not identical, throw `Error` naming both with `JSON.stringify` quoting, e.g. `Zip entry "A.txt" and "a.txt" differ only by case`. Exact duplicates keep today's `Duplicate zip entry "a.txt"` message. Names that differ in more than case are unaffected (`a.txt` and `b.TXT` are fine). Only full entry names are compared (`Images/a.svg` + `images/b.svg` is allowed: they merge into one folder, no file is lost).

### 3. No sizes is a failure

**`build(options)`**: when the size list is empty (no size folders found, or `sizes: []` given) → `Error('No sizes to build: no size folders under ' + path.join(root, 'src', 'sizes'))` (the message must match `/no sizes/i`), thrown before anything is written (`outDir` is not created).

**`main(options)`**: after `build` returns, `results` must be a non-empty array, else `error('No sizes were built: nothing to check against the budget.')` and return `1`; nothing is logged. This also covers a fake build returning `[]`.

### 4. Size names in results

**`weightTable(results)`**: the size column is `String(r.size)`, so a number or `undefined` never throws. Output for string sizes is unchanged.

**`main`**: before `overBudget`, every result must have a `size` that is a non-empty string; otherwise `error(...)` with a message containing `String(size)` (e.g. `Build result 2 has no size name: 300`), return `1`, nothing logged. Checks run in this order inside the existing `try`: non-empty array → size names → `overBudget` (bytes).

### 5. All-or-nothing multi-size build

`build({ root, outDir, sizes, budget })`:

1. Resolve `sizes` (given or `listSizes(root)`). Empty → error above. A size named `zips` → today's reserved-name error. Both before anything is written.
2. Note whether `outDir` exists. Create it (`recursive`), then create a staging folder inside it: `fs.mkdtempSync(path.join(outDir, '.build-'))`. Staging is inside `outDir` so the final move is a same-device `rename`.
3. If `<root>/demo/` exists, check it (same rules as `buildDemo`: flat, has `index.html`, no `manifest.js`). A problem → its message is the first problem line. Extract this check into a helper used by `buildDemo` too, so the rules live once.
4. For **every** size, in order: `buildSize({ root, size, outDir: staging })` then `buildZip({ outDir: staging, size })`, each in a `try`. A throw adds one problem line: `err.message` if it already contains `"<size>"` (all `sizeFiles` errors do), else `'Size "' + size + '": ' + err.message`. A failing size is not zipped; the loop carries on with the next size.
5. If there is any problem: remove the staging folder; if `outDir` did not exist before step 2, remove `outDir` too; throw an `Error` whose `message` is the problem lines joined with `'\n'` (one line per bad size, in size order, demo first) and whose `problems` property is that array of lines. `outDir` is then byte-for-byte what it was before the call (same files, same contents, no `.build-*` folder).
6. Otherwise commit: for each size, `rmSync(outDir/<size>)` then `renameSync(staging/<size>, outDir/<size>)`; `rmSync(outDir/zips)` then `renameSync(staging/zips, outDir/zips)`; then `buildDemo({ root, outDir, sizes: …, budget })` as today; then remove staging (also in a `finally`, so an unexpected throw never leaves it behind).
7. Results as today: `{ size, dir, files, zip, bytes }`, with `dir = path.resolve(outDir, size)` and `zip = path.join(path.resolve(outDir), 'zips', size + '.zip')` (final locations, not staging), `bytes` = that zip's size.

Everything else in `outDir` (other folders, unrelated files) is untouched, as today. `dist/` stays deterministic: zips are built from the staged folder, which has exactly the same files.

**`main`**: when the build throws, call `error(line)` once per line of `err.message.split('\n')` (a one-line message behaves as today), nothing logged, return `1`.

Example, two bad sizes:

```
$ npm run build; echo $?
Size "300x600" has no index.html in src/sizes/300x600
Size "728x90": "Same.js" and "same.js" differ only by case
1
```

Header comments of `build/build.js` and `build/zip.js` mention: symlinked sizes skipped, case-only clashes refused, the staging folder and all-or-nothing writes, no-sizes failure.

## Design

| File | Change |
| --- | --- |
| `build/build.js` | `listSizes` via `Dirent.isDirectory()`; `sizeFiles` uses `lstat` and the case check; `demoNames(root)` helper (or similar, internal) shared by `buildDemo` and `build`; `build` rewritten as steps 1-7; `weightTable` uses `String(r.size)`; `main` result checks and multi-line errors. Exports unchanged. |
| `build/zip.js` | case-only clash check in `zipEntries`. |

Decisions:
- **Staging and move, not clean-on-failure.** Clean-on-failure would delete the previous good `dist/<size>` (buildSize removes it first); staging leaves the old `dist/` intact on failure, which is what you want when a build fails right before publishing. Inside `outDir` (dot-named) so `rename` works and a crash leftover is hidden and named `.build-*`.
- **Build every size into staging instead of a separate validation pass.** One loop finds both rule errors (no `index.html`, case clash) and I/O errors (unreadable file), so every bad size is reported without duplicating checks.
- **One `Error` with `\n`-joined lines plus `problems`.** `build` keeps throwing (existing callers and tests); `main` stays one line per `error` call.
- **Case fold with `toLowerCase()`**: covers the macOS/Windows default for ASCII and common accented names; full Unicode case folding is not needed for our file names.

## Test plan

New file `test/build-hardening.test.js` (temp folders only, never the real `src/` or `dist/`):

- `listSizes` skips a symlinked folder (to an outside folder and to a sibling size); `build` with default sizes does not build it; `sizeFiles` / `build({ sizes: ['link'] })` throw naming it. Skipped when symlinks cannot be created.
- `sizeFiles` refuses a case-only clash across shared/size (top level and nested), naming the size and both names; `build` writes nothing.
- `zipEntries` refuses case-only clashes (ASCII, nested path, accented), naming both; exact duplicates keep the duplicate message; different names still zip.
- `build` with no sizes (empty `src/sizes/`, missing `src/sizes/`, `sizes: []`) throws `/no sizes/i` and does not create `outDir`.
- `main` with a fake build returning `[]` → 1, error matches `/no sizes/i`, nothing logged; with the real build over an empty root → same.
- `weightTable` with a number / `undefined` size does not throw; `main` with such a result → 1, error names it, nothing logged.
- Two bad sizes (no `index.html`, case clash) + one good: `build` throws once with `problems` naming both bad sizes in order, message = lines joined; `outDir` (fresh) not created; an existing `outDir` with a previous good build is byte-for-byte unchanged, no `.build-*` left.
- A write-phase failure (an unreadable file in one size, `chmod 000`; skipped as root or on Windows) together with a rule failure in another: both reported; previous `outDir` unchanged.
- A bad `demo/` with a bad size: both reported, demo first; nothing written.
- `main` over the real build with two bad sizes: 1, one `error` call per bad size, nothing logged.
- Success path: no `.build-*` folder left in `outDir`; results point at final paths; rebuild is byte-identical.

Existing `test/build.test.js`, `test/budget.test.js` and `test/zip.test.js` pass unchanged.

## Acceptance criteria

- [ ] `npm test` passes (835 existing + the new tests) with no test file edited.
- [ ] `git diff --stat -- src/ demo/ dev/ build/serve.js package.json test/` is empty after implementation (tests are already written).
- [ ] `rm -rf dist && npm run build; echo $?` prints the same six lines as feature 3 and `0`; `ls -a dist` shows no `.build-*`.
- [ ] Determinism: `shasum dist/manifest.js dist/zips/*.zip`, `npm run build` again, same hashes.
- [ ] Failure by hand, on a throwaway copy (never the real `src/`): `rm -rf /tmp/dco-hard && cp -R . /tmp/dco-hard && cd /tmp/dco-hard && npm run build && shasum dist/zips/*.zip`, then `rm src/sizes/300x600/index.html && echo x > src/sizes/728x90/Feed.js && npm run build; echo $?` prints two stderr lines, one naming `300x600` (no `index.html`), one naming `728x90` with `"Feed.js"` and `"feed.js"`, then `1`; `shasum dist/zips/*.zip` is unchanged and `ls -a dist` has no `.build-*`. (`Feed.js` in the size folder clashes with the shared `feed.js`; they are in different folders, so this works on macOS's case-insensitive disk.)
- [ ] Over budget unchanged: `node -e "process.exitCode = require('./build/build.js').main({ limit: 18950 })"; echo $?` behaves as in feature 3 (table, over-budget lines, `1`, `dist/` written).
