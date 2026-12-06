# Minimal build

Status: done

Milestone 1, feature 5. See [README](README.md#5-minimal-build) and [plan.md](../../plan.md).

## Goal

`npm run build` writes `dist/300x250/`: one flat, self-contained folder that could be zipped and uploaded as the banner. It holds `src/shared/` overlaid by `src/sizes/300x250/` (a size file wins over a shared file of the same relative path), the exact rule the dev server (`build/serve.js`, feature 4) uses, so the built `index.html` is byte-identical to the source one and renders the same. The build is a small reusable module, so milestone 3 (demo page into `dist/`) and milestone 4 (zips, weight check) can call it rather than rewrite it.

## Non-goals

- No zipping, weight report or budget check, backup image, `ad.size` meta tag or border (milestone 4).
- No demo page in `dist/` (milestone 3), no Wrangler config.
- No minifying, bundling, inlining, hashing or rewriting of any file. Files are copied byte for byte.
- No watch mode. No GSAP (feature 8): the reference test only allows for it.
- No changes to `src/`, `build/serve.js` or existing tests.

## Behavior

### `npm run build`

`package.json` gets `"build": "node build/build.js"`; other scripts and fields are unchanged.

`node build/build.js [outDir]` builds **every size** (each directory directly under `src/sizes/`, today only `300x250`) into `<outDir>/<size>/`. `outDir` defaults to `<repo>/dist`; a relative `outDir` resolves against `process.cwd()`. For each size it prints one line `dist/300x250: 9 files` style (the out folder, relative to cwd when inside it, and the file count). Exit code `0` on success; on any error it prints the message to stderr and exits `1`.

### What a size folder contains

For size `<size>`, the output `<outDir>/<size>/` contains exactly:

- every regular file under `src/shared/` (recursively, keeping relative paths, e.g. `images/rome.svg`), then
- every regular file under `src/sizes/<size>/`, overwriting a shared file of the same relative path.

Rules:

- **Dotfiles and dot-directories are skipped** at any depth (`.DS_Store`, `.gitkeep`, `.git/`): they would otherwise end up in the zip.
- Anything that is not a regular file or directory (symlinks, sockets) is skipped. Symlinks are not followed.
- Contents are copied byte for byte.
- **Clean output**: `<outDir>/<size>/` is removed first, so a file deleted from `src/` disappears from the build. Nothing else in `<outDir>` is touched (other sizes, the future demo page and zips).
- Empty directories are not created (only parents of copied files exist).
- The size folder must contain `index.html` directly; otherwise `Error` whose message contains the size name and `index.html`, and nothing is written for that size.
- An unknown size (no directory `src/sizes/<size>/`, or a name that is empty, `.`, `..`, or contains `/` or `\`) → `Error` whose message contains the size name.
- Missing `src/shared/` is not an error (the size files alone are copied).

### Module API

`build/build.js`, CommonJS, Node built-ins only (`node:fs`, `node:path`). Like `serve.js` it does nothing when required.

```js
module.exports = { listSizes, sizeFiles, buildSize, build };

listSizes(root)
// -> string[]: names of directories directly under <root>/src/sizes/, sorted, dot-names excluded.
//    [] if src/sizes/ is missing.

sizeFiles(root, size)
// -> Map<string, string>: relative POSIX path in the built folder -> absolute source path,
//    the overlay result (size beats shared), keys sorted. Throws as described above
//    (unknown size, no index.html). Pure read: writes nothing.

buildSize({ root, size, outDir })
// Writes <outDir>/<size>/ from sizeFiles(root, size), removing it first.
// -> { size, dir, files }: dir = absolute output folder, files = sorted relative POSIX paths.

build({ root, outDir, sizes })
// outDir defaults to <root>/dist, sizes defaults to listSizes(root).
// Calls buildSize for each, in order. -> array of buildSize results.
```

`root` is the repo root (absolute). `sizeFiles` is the single source of the overlay so milestone 4 can zip from it or from the written folder, and so a test can check it agrees with the dev server's `resolveFile` for every file.

## Design

- **Files added**: `build/build.js`, `test/build.test.js`. `package.json`: add the `build` script. Delete `build/.gitkeep` only if you like; it is harmless (the build ignores `build/`).
- **Copy, don't transform**: the source HTML already uses folder-relative paths (feature 4), so the build needs no rewriting and the built page renders exactly as the dev server shows it.
- **Own small walker** (`fs.readdirSync(dir, { withFileTypes: true })`, `fs.mkdirSync(..., { recursive: true })`, `fs.copyFileSync`), not `fs.cpSync`: we need dotfile skipping, size-over-shared overlay and a file list in one pass, and it avoids relying on `cpSync`'s behaviour across Node 20 to 26.
- **Remove with `fs.rmSync(dir, { recursive: true, force: true })`** only the size folder, never `outDir` itself, because later milestones write other things into `dist/`.
- **`outDir` as a parameter and CLI argument** so tests build into a temp folder; `dist/` is git-ignored and never assumed to exist.
- **No shared code with `serve.js`** for now: the two overlay implementations are pinned to agree by a test, which is cheaper than refactoring a done feature. Modern Node syntax is fine (it is build code, not banner code).

## Test plan

`test/build.test.js` (planner-written; do not edit). CommonJS, `node:test` + `node:assert/strict`, temp folders from `fs.mkdtempSync(os.tmpdir())`.

- **Script and module**: `package.json` `scripts.build === "node build/build.js"`, `scripts.dev` and `scripts.test` unchanged; module exports the four functions; requiring it writes nothing.
- **Fixture root** (sizes `a`, `b`, a `.hidden` size dir, shared with nested `images/`, a shared `same.js` overridden by `a`, dotfiles in both, a file outside `src/`):
  - `listSizes` → `['a', 'b', 'noindex']` (the `.hidden` size dir is excluded); `[]` for a root with no `src/sizes/`.
  - `sizeFiles(root, 'a')`: exact key set, size wins for `same.js`, nested shared path kept, dotfiles absent, keys sorted, absolute values; `b` gets shared `same.js`.
  - Unknown, `..`, `a/../b` and empty sizes throw with the name; a size without `index.html` throws mentioning `index.html`.
  - `buildSize` writes exactly those files with identical bytes, returns `{ size, dir, files }`; stale files from a previous build are removed; another size folder and an unrelated file in `outDir` survive.
  - `build` with explicit `sizes` builds them in order into `outDir`; without `outDir` it writes `<root>/dist/<size>/`; without `sizes` it builds every size folder (and throws on the `noindex` one until it is removed).
- **Real repo** (built into a temp dir):
  - `dist/300x250/index.html` is byte-identical to `src/sizes/300x250/index.html`; every file of `src/shared/` and of the size folder is present and identical (size wins); no dotfiles.
  - `sizeFiles` agrees with `serve.resolveFile` for every entry.
  - **Self-contained references**: every `src` / `href` attribute in the built `index.html`, every `url(...)` in every built `.css` file, and the feed's `Destination_Image.Url` from the built `feed.js` (run in `node:vm`) is either an allowed external URL or a relative path that resolves to a file inside the built folder. Allowed external: the exact Enabler URL `https://s0.2mdn.net/ads/studio/Enabler.js`, and any `https://s0.2mdn.net/` URL ending in `.js` (room for Google-hosted GSAP in feature 8). `data:` URIs and pure `#fragment`s are allowed. Anything else fails: other `http(s):` or protocol-relative `//` URLs, root-absolute `/x`, `../` or any path escaping the folder, or a missing file. The checker's own rules are tested on a small fixture with bad references so a broken checker can't pass silently.
- **CLI** (real repo, temp out dir): `node build/build.js <tmpOut>` exits 0, prints a line mentioning `300x250`, and `<tmpOut>/300x250/` holds exactly the `sizeFiles` list.
- **Built-ins only**: every `require()` in `build/build.js` is a `node:` module.

## Acceptance criteria

- [ ] `npm test` exits 0 with every test passing, old and new (Node 20+; checked on v26.14.0).
- [ ] `test/build.test.js` is unchanged from the planner's version; no other test file changed.
- [ ] Only `build/build.js` added and `package.json` gained `"build": "node build/build.js"` (plus the `Status:` lines); `src/` and `build/serve.js` untouched.
- [ ] `npm run build` exits 0 and `ls -A dist/300x250` shows `banner.css bind.js feed.js images index.html main.js offer.js size.css startup.js` (no dotfiles), and `ls dist/300x250/images` shows `rome.svg`.
- [ ] `touch dist/300x250/stale.txt && npm run build && ls dist/300x250/stale.txt` reports the file is gone; `git status --short` shows nothing under `dist/`.
- [ ] **By eye.** Serve the built folder with any static server that does not overlay, e.g. `cd dist && python3 -m http.server 8081`, open `http://localhost:8081/300x250/` in Chrome with DevTools open, and compare with `npm run dev` at `http://localhost:8080/300x250/`: same EN banner ("London → Rome" pill, Rome scene, "Rome is closer than you think", "from £39", "Travel Jan to Mar 2027", "Book now", on `#0B3D5C`), no console errors, Network shows `Enabler.js` from `s0.2mdn.net` and every other request 200 from `localhost:8081/300x250/`.
