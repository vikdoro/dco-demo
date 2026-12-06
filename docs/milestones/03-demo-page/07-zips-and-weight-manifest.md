# Zips and weight manifest

Status: done

Milestone 3, feature 7. See [README](README.md#7-zips-and-weight-manifest) and [plan.md](../../plan.md#3-demo-page).

## Goal

`npm run build` also writes one zip per size, `dist/zips/<size>.zip`, holding exactly the built folder `dist/<size>/` with `index.html` at the zip's root (what Studio takes as an upload). It records each zip's weight, the zip file's size in bytes, in the existing `dist/manifest.js`, and prints it. The zip writer uses Node built-ins only (`node:zlib` plus a CRC-32 table) and is deterministic: the same files always give byte-identical zips.

The demo page needs the weights and the zips (feature 8 shows them and links them), and milestone 4's 150 KB budget is measured on the same zips.

## Non-goals

- No budget check or failure (milestone 4). No backup image, no README disclaimer (milestone 4).
- No change to the demo page or its scripts. Feature 8 reads `bytes`/`zip`. `Demo.sizeNames` and `DevCheck.manifestSizes` already ignore extra fields (tested in `demo.test.js` and `overflow-check.test.js` with a `bytes` field). No change to `src/`, `demo/`, `dev/`.
- No zip64, no archive or file comments, no extra fields, no directory entries, no data descriptors, no encryption.
- No zips in dev. The dev server is unchanged (see "Dev contract").
- No KB formatting in the CLI: it prints exact bytes. Feature 8 owns the `21.4 KB`-style label.

## Measured (prototype of exactly this spec, 2026-12-06, Node 26.14, macOS)

```
$ npm run build
dist/300x250: 17 files, dist/zips/300x250.zip: 18927 bytes
dist/300x600: 17 files, dist/zips/300x600.zip: 18971 bytes
dist/728x90: 17 files, dist/zips/728x90.zip: 18981 bytes
$ ls -l dist/zips
-rw-r--r--  1 …  18927 … 300x250.zip
-rw-r--r--  1 …  18971 … 300x600.zip
-rw-r--r--  1 …  18981 … 728x90.zip
```

That is about 18.5 KiB per size (51,820 bytes of files before compression), about 12–13 % of the 150 KB budget whichever KB is meant. GSAP and Enabler are not in it: they load by URL from `s0.2mdn.net`. `unzip -t` reports "No errors detected", and `unzip -l`, `zipinfo` (`-rw-r--r--  2.0 unx … defN 80-Jan-01 00:00`) and `python3 -m zipfile -t/-l/-e` all read the zips. Extracting with `unzip` or `python3 -m zipfile -e` gives files identical to `dist/<size>/` (`diff -r`). Building into two folders gives zips with the same SHA-1. With the prototype in place, `node --test` passes everything except the git check-ignore test, which fails only because the scratch copy is not a git repo.

## Behavior

### `build/zip.js` (new): `module.exports = { crc32, zipEntries, zipDir }`

CommonJS, `'use strict'`, requires only `node:` built-ins (`node:fs`, `node:path`, `node:zlib`). Header comment: what it is, that it is deterministic, and the limits.

**`crc32(buf)`** → standard CRC-32 (IEEE 802.3, reflected polynomial `0xEDB88320`, init and final xor `0xFFFFFFFF`), as an unsigned integer in `0 … 0xFFFFFFFF`, computed with a 256-entry table built once at load. `crc32(Buffer.from('123456789')) === 0xCBF43926`, and the empty buffer gives `0`. Do not use `zlib.crc32`: it is missing on older Node 20 releases, and `engines` is `>=20`.

**`zipEntries(entries)`** → `Buffer`, a complete zip archive.
- `entries`: an array of `{ name, data }`. A non-array → `TypeError`. The input array and its buffers are never changed.
- Validation happens before any output is built, and each check throws an `Error`:
  - `name` must be a non-empty string. Split on `/`, every segment must be non-empty and neither `.` nor `..`. The name must not start with `/` and must not contain `\`, `:` or NUL. This refuses `''`, `/abs.txt`, `../up.txt`, `a/../b.txt`, `./a.txt`, `a/./b.txt`, `a//b.txt`, `dir/`, `a\b.txt`, `C:/x.txt`, `c:x.txt`, `a\0b.txt`, `..` and non-strings. The message includes `JSON.stringify(name)`. The UTF-8 name must also be at most 65535 bytes.
  - `data` must be a `Buffer`; the message names the entry.
  - Duplicate names → the message names the entry.
  - More than 65535 entries → `Error` whose message says zip64 is not supported (it must match `/65535|zip64/i`). The check runs first, before any per-entry work.
  - Any size or offset over `0xFFFFFFFF` (4 GiB) → `Error` saying the archive is too large for a zip without zip64. This is checked while writing; it is not tested, since it would need 4 GiB of memory.
- Output order: entries sorted by name with plain `<`/`>` string comparison (the same rule as `sizeFiles`), whatever the input order.
- For each entry, in order: a local file header, the name, the data. Then the central directory, then the end-of-central-directory record. No gaps, no trailing bytes, no archive comment.
- Method: `zlib.deflateRawSync(data, { level: 9 })`. If the result is shorter than `data`, use it (method 8); otherwise store the data (method 0). Empty files are always stored, with a compressed size of 0.
- Header fields (all little-endian). These fixed values make the output deterministic:
  - version needed `20`; general-purpose flags `0x0800` (UTF-8 names, set on every entry) and no other bits;
  - DOS time `0` and DOS date `0x0021` (1980-01-01 00:00:00, the earliest DOS date) on every entry. Extracted files show that date; that is the price of byte-identical zips;
  - CRC-32 of the uncompressed data; compressed and uncompressed sizes; extra field length `0`; in the local header the name length and extra length `0`;
  - central only: version made by `0x0314` (Unix, 2.0); file comment length `0`; disk `0`; internal attributes `0`; external attributes `0o100644 << 16` (regular file, `rw-r--r--`, so `unzip` on Unix extracts with mode 644; a Unix "made by" with attributes 0 would extract mode 000); the local header's offset.
  - End record: disk numbers `0`, entry counts (this disk and total) = n, central directory size and offset, comment length `0`.
- No directory entries: `unzip` and Python create the folders from the paths.
- `zipEntries([])` → a valid 22-byte empty zip.

**`zipDir(dir)`** → `zipEntries` of every regular file under `dir`, read from disk, named by their POSIX path relative to `dir` (`images/rome.svg`). It does not skip dotfiles: it zips exactly what is in the folder (the built folder has none). Empty folders add nothing. Uses `readdirSync(…, { withFileTypes: true })`, so a symlink is not followed: anything that is neither a directory nor a regular file (symlink, socket…) → `Error` naming its path. A missing `dir` → the `ENOENT` error from `fs`, which names the path.

### `build/build.js`

`module.exports = { listSizes, sizeFiles, buildSize, buildZip, buildDemo, manifestSource, build }`. It requires `./zip.js` (the only non-`node:` require allowed).

**Layout decision: `dist/zips/<size>.zip`.** The zips are kept outside the size folders, so a zip is never served as part of a banner and never ends up inside the next zip (a zip inside `dist/<size>/` would also be wiped by `buildSize`). One folder also gives the build a single place to clean, and the manifest path `zips/<size>.zip` is a relative link from `dist/index.html` that works at any base path. Rejected: `dist/<size>.zip` at the root, which mixes with the demo files and leaves stale zips with no clear owner.

**`buildZip({ outDir, size })`** → `{ size, path, zip, bytes }`:
- Zips `path.resolve(outDir, size)` with `zipDir`, reading the built folder back from disk so the zip equals the folder. It writes `<resolved outDir>/zips/<size>.zip`, creating `zips/` if needed. A missing size folder → the `ENOENT` error, with nothing written.
- `path`: absolute zip path. `zip`: `'zips/' + size + '.zip'` (relative, `/`-separated). `bytes`: `fs.statSync(path).size` (the size on disk, the same number as `ls -l`).

**`manifestSource(sizes)`**: each item may now be a size name (string) → `{ size }` as before, or an object → `{ size, bytes?, zip? }`, copying only those three keys in that order, and `bytes`/`zip` only when they are not `undefined`. `manifestSource(['a'])` gives the same text as `manifestSource([{ size: 'a' }])`. The comment line and `var DemoManifest = …;\n` format are unchanged. `buildDemo` passes its `sizes` straight through, so it accepts either form too.

**`build({ root, outDir, sizes })`**, in order:
1. `sizes` defaults to `listSizes(root)`. If it includes `'zips'` → throw `Error` (message contains `zips`, e.g. `Size name "zips" is reserved for dist/zips/`) **before anything is written**.
2. `buildSize` for every size, as today. A failing size stops the build: no zips are touched and no demo is written.
3. `fs.rmSync(<outDir>/zips, { recursive: true, force: true })`. This removes stale zips, including those of sizes no longer built. **The build deletes nothing else**: other files and folders in `outDir` stay. As before, a size folder is only replaced by its own `buildSize`.
4. `buildZip` for every size, in `sizes` order. Each result gains `zip` (absolute zip path, the same as `buildZip`'s `path`) and `bytes`, so a result is `{ size, dir, files, zip, bytes }`.
5. If `<root>/demo` is a directory: `buildDemo({ root, outDir, sizes: results.map((r) => ({ size: r.size, bytes: r.bytes, zip: 'zips/' + r.size + '.zip' })) })`.
6. Return the results (one per size, as before).

Zips are written whether or not `demo/` exists: they are a build product, not part of the demo.

`dist/` after `npm run build`: `300x250/ 300x600/ 728x90/ zips/{300x250,300x600,728x90}.zip demo.css demo.js index.html manifest.js`.

`dist/manifest.js` after a build:

```js
// Written by build/build.js: the sizes built into this folder.
var DemoManifest = {
  "sizes": [
    {
      "size": "300x250",
      "bytes": 18927,
      "zip": "zips/300x250.zip"
    },
    …
  ]
};
```

**Weight definition.** `bytes` is the size of the zip file itself, i.e. what Studio/CM360 measure for the upload. Milestone 4's 150 KB budget applies to this number. Google-hosted libraries (Enabler, GSAP) are referenced by URL in `index.html`, are not in the folder, and so are not counted.

**CLI.** One line per size, in build order. Paths are shown relative to the cwd when inside it, absolute otherwise, by the same rule as today's dir:

```
dist/300x250: 17 files, dist/zips/300x250.zip: 18927 bytes
```

The format is `<dir>: <n> files, <zip>: <bytes> bytes`, where `<bytes>` is the exact integer that `ls -l` shows (no KB, no separators). Exit codes and the error path (`console.error(message)`, exit 1) are unchanged. Update the header comment to mention zips and weights.

### Dev contract (`build/serve.js`: no change)

The dev server keeps generating `/manifest.js` as `manifestSource(listSizes(root))`, so **dev entries are `{ size }` only, with no `bytes` and no `zip`**. `/zips/…` returns 404 in dev. Zipping on every request would be slow, and serving from a possibly stale `dist/` would show wrong numbers. **The contract for the page (feature 8):** an entry may lack `bytes` and/or `zip`. Missing or invalid `bytes` → no weight label. Missing or invalid `zip` → no download link. Never show a broken label or link. The same applies when `window.DemoManifest` is missing altogether. Tests in `serve.test.js` pin both dev facts.

## Test plan

Run with `npm test` (`node --test`).

**`test/read-zip.js` (new helper, not a test file).** `node --test` loads it (it matches `test/**/*.js`) and it defines no tests. It is an independent reader: `readZip(buf)` parses the end record (which must be the last 22 bytes), then the central directory, and checks every local header against its central entry (flags, method, time, date, CRC, sizes, name). It inflates with `zlib.inflateRawSync`, checks the sizes and CRC with its own bitwise CRC-32, and checks that the entries are back to back with no gap, that the central directory follows them and ends at the end record, and that there are no comments, encryption or data descriptors. It returns the entries in order. It shares no code with `build/zip.js`.

**`test/zip.test.js` (new).**
- `crc32`, `zipEntries` and `zipDir` are exported; `zip.js` requires only `node:` modules, `node:zlib` included.
- `crc32` known vectors (`123456789` → `0xCBF43926`, empty → 0, the quick brown fox → `0x414FA339`), unsigned, equal to `zlib.crc32` when that exists.
- Round trip through `readZip`, UTF-8 name included; sorted order; no directory entries and no extra fields.
- Deflate-if-smaller at level 9, otherwise stored (empty and random files stored).
- The fixed 1980-01-01 00:00 time, flags exactly `0x0800`, made by Unix, mode `0o100644`.
- Byte-identical output for shuffled input and repeated calls; the input is not mutated; an empty zip is 22 bytes.
- Unsafe names are refused and named; duplicates and non-Buffer data are refused; more than 65535 entries are refused.
- `zipDir`: nested files, dotfiles kept, empty folders ignored, same bytes as `zipEntries`; refuses a symlink (skips only if the OS cannot create symlinks); a missing folder → `ENOENT` naming it.
- Standard tools: `unzip -t` (must say "No errors detected"), `unzip -Z1` listing, and extraction byte for byte; `python3 -I -m zipfile -t` and `-e` byte for byte. **Skip rule:** each tool test runs `spawnSync(tool, ['-v' | '--version'])` first. If that sets `error` (the program is not found), the test calls `t.skip('<tool> is not installed')` and returns; it never fails for a missing tool. If the tool exists, any failure fails the test. Apple's `unzip` prints names outside Latin-1 as `?` in listings while extracting them correctly, so the listing comparison uses ASCII names plus the count, and extraction checks every name.

**`test/build.test.js`: existing tests changed knowingly** (each has a comment saying why):
- `build.js uses only Node built-ins` → renamed `build.js uses only Node built-ins (and its own ./zip.js)`; `./zip.js` allowed.
- `CLI: node build/build.js <outDir> builds every size there and exits 0`: each line must end with `<size>: <n> files, <abs outDir>/zips/<size>.zip: <bytes> bytes` (was `<size>: <n> files`).
- `build: files in a top-level dev/ folder are never copied`: the top-level entries are `['a', 'b', 'zips']` (was `['a', 'b']`), and `zips/` holds `a.zip`, `b.zip`.
- `build: with a demo/ folder, …`: `rootDirs` is `['a', 'b', 'zips']`; the manifest entries are `{ size, bytes, zip }` from the zips on disk (helper `zipEntryOf`).
- `build: the manifest lists exactly the sizes built`: the entry is `{ size: 'b', bytes, zip: 'zips/b.zip' }`.
- `build: a size that fails to build stops the build before the demo is written`: also asserts that no `zips/` was created.
- `real build: dist/ root holds exactly the demo files and manifest.js next to the size folders`: `rootDirs` is the sizes plus `zips`; manifest entries as above.
- Unchanged but now also covering zips: `build: the real dist/ holds no dev file and no reference to the check` (walks `zips/` too and passes on the real zips).

**`test/build.test.js`: added.**
- `buildZip` is exported.
- `manifestSource` accepts objects (key order, other fields dropped, string = `{ size }`).
- `buildZip` reads the folder back from disk (a file changed after `buildSize` shows up in the zip) and returns `{ size, path, zip, bytes }`; a missing folder → `ENOENT`, nothing written.
- `build`: one zip per size holding exactly the folder, with `index.html` at the root and no folder prefix; results carry `zip`/`bytes` and keep `dir`/`files`; nothing zip-like inside size folders and a rebuild does not nest zips; byte-identical zips and manifest across two output folders; `zips/` rebuilt from scratch while other files in `outDir` survive; zips are written without `demo/`; a size named `zips` is refused with nothing written.
- Real build: each zip equals `dist/<size>/` and `sizeFiles`; no gsap/tween/enabler/2mdn file names; `index.html` still loads Enabler and GSAP by URL; `bytes` = the file size and less than the files' total. Each manifest `bytes` = `statSync(zip).size` and `zip` = `zips/<size>.zip`. System `unzip -t`/`-Z1`/extract against `dist/<size>/`, with the same skip rule. The CLI's printed bytes = `statSync` of the printed path.

**`test/serve.test.js` (added).** `server: the dev /manifest.js entries have a size only, no bytes or zip` and `server: /zips/<size>.zip is not served in dev`. Both pass today and pin the dev contract.

Current state: 38 tests fail (missing `build/zip.js`, `buildZip`, the zips, and the new manifest and CLI shape); all others pass. With the prototype of this spec, every test passes.

## Acceptance criteria

- [ ] `npm test` passes with no test file edited (`test/read-zip.js` included).
- [ ] `git diff --stat -- src/ demo/ dev/ build/serve.js` is empty. `package.json` is unchanged (no dependencies).
- [ ] `rm -rf dist && npm run build` prints exactly three lines in the form `dist/300x250: 17 files, dist/zips/300x250.zip: <bytes> bytes` (about 18,900 bytes each), and `ls -l dist/zips` shows the same byte counts. `ls dist` shows `300x250 300x600 728x90 demo.css demo.js index.html manifest.js zips`, and `cat dist/manifest.js` shows the same `bytes` and `zips/<size>.zip` per size.
- [ ] `cd dist/zips && unzip -t 300x250.zip` ends with `No errors detected`; `unzip -l` lists 17 files with `index.html` at the root and no gsap/Enabler file; `zipinfo 728x90.zip` shows `-rw-r--r--  2.0 unx … 80-Jan-01 00:00`; `python3 -I -m zipfile -t 300x600.zip` exits 0. For each size, extracting into a scratch folder with `unzip -q <zip> -d <tmp>` then `diff -r <tmp> dist/<size>` prints nothing.
- [ ] Determinism: `shasum dist/zips/*.zip`, then `npm run build` again (or build into another folder: `node build/build.js <scratch>/other`), gives the same hashes.
- [ ] Stale cleanup by hand: `touch dist/zips/old.zip dist/keep.txt && npm run build` → `old.zip` is gone and `keep.txt` is still there (then delete it).
- [ ] `npm run dev` still works: http://localhost:8080/ shows the banner, `curl -s localhost:8080/manifest.js` lists `{ "size": … }` entries only, `curl -s -o /dev/null -w '%{http_code}' localhost:8080/zips/300x250.zip` → `404`.
