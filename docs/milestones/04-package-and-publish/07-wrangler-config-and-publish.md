# 7. Wrangler config and one-command deploy

Status: done

Milestone 4, feature 7. See [README](README.md#7-wrangler-config-and-one-command-publish) and [plan.md](../../plan.md) (Decisions: hosted on Cloudflare as a static-assets Worker, deployed with Wrangler; no Worker script, no CI; `dist/` not committed) and the backlog item "Wrangler 404s" ([backlog.md](../../backlog.md)).

## Goal

One command, `npm run deploy`, builds the site (with its weight-budget check) and, only if the build passes, uploads `dist/` to Cloudflare as a static-assets Worker with `npx wrangler@4 deploy`. `npm run deploy -- --dry-run` does the same without uploading anything and without a Cloudflare login, so the config can be checked safely. A `wrangler.jsonc` at the repo root points the assets at `./dist`, with no Worker script and the default 404 handling. Nothing is deployed in this feature: the user runs `wrangler login` and `npm run deploy` themselves.

## Decisions (record these in the final report)

1. **The script is `deploy`, not `publish`.** `npm publish` is npm's built-in command for pushing a package to the npm registry. `private: true` makes it refuse, but a script with the same name invites a one-word slip (`npm publish` instead of `npm run publish`) and reads as "release to npm". `npm run deploy` says what it does. The README's feature 7 text now says `npm run deploy`.
2. **Wrangler runs as `npx --yes wrangler@4`**, not as a dependency. `package.json` keeps zero `dependencies` and `devDependencies` (repo.test.js already checks this). The major version is pinned so a Wrangler 5 cannot change the behaviour without a code change; `--yes` stops npx asking to install. Checked on 2026-12-07: `npm view wrangler version` → `4.171.0` (dist-tag `latest`), and `wrangler@4` resolves to 4.171.0.
3. **Worker name `dco-demo`.** With `workers_dev` at its default (on), the public URL will be `https://dco-demo.<account-subdomain>.workers.dev`. The account subdomain is unknown until the user deploys; Wrangler prints the URL at the end of a real deploy. Feature 10 takes that URL as an argument; nothing in the repo hard-codes it.
4. **404s stay real.** `assets.not_found_handling` is not set. Wrangler's default is `none`: a missing file gets a plain 404, which the demo's failing-image option needs. `single-page-application` would answer every missing path with `index.html` (200) and break it. The built `dist/` must also hold no file that changes 404s or routing: no `404.html` (with `404-page` handling it would be served), no `_redirects`, no `_headers`, no `_worker.js`, no `_routes.json`.
5. **Nothing unwanted is uploaded.** Wrangler 4.171 uploads every file under the assets folder, dotfiles included. By default it skips only `.assetsignore`, `_redirects` and `_headers`. A dry run with `WRANGLER_LOG=debug` on a copy of `dist/` listed `/.DS_Store` and `/.build-stale/a.txt` as assets. With a `dist/.assetsignore` holding `.*`, the same run logged `Ignoring asset: .DS_Store` and `Ignoring asset: .build-stale/a.txt`. There are two guards:
   - **`build()` removes stale `.build-*` entries** directly inside `outDir` before it creates its own staging folder. A crash, or a kill between `mkdtemp` and the `finally`, can leave one behind. Removing them keeps `dist/` clean for anything that reads it, not just Wrangler.
   - **`npm run deploy` writes `dist/.assetsignore` with the single line `.*`** after a successful build and before Wrangler runs. Every dot-name at any depth (`.DS_Store`, `.build-*`, editor files) is then never uploaded. The build only ever writes dot-free names (`collect` skips dot-names), so nothing real is lost. The deploy step writes this file, not `build()`: it only matters to Wrangler, and many existing build tests check the exact list of root files in `outDir`.
6. **Dry run.** `npx --yes wrangler@4 deploy --dry-run` was run on 2026-12-07 in a throwaway copy, using a copy of `dist/` and this config, with `HOME` pointed at an empty folder and no `CLOUDFLARE_*` variables set. It exited 0 and printed `Read 73 files from the assets directory …`, `--dry-run: exiting now.` The count depends on the tree (a later run on the same day, after backup images were added, read 70), so no test pins it. It needs no login and uploads no assets. It is not fully offline: npx fetches Wrangler, and Wrangler posts its anonymous usage telemetry. Around Wrangler's lines, npx also prints npm's own notices (for example a `npm warn deprecated` line and a `New major version of npm available!` notice) and Wrangler prints its telemetry notice; all of this is expected. It writes only a `.wrangler/` cache folder in the project, which is already git-ignored. `--outdir` is optional.
7. **Unix only.** `npx` is spawned directly, without a shell. Windows (`npx.cmd`) is out of scope, like the rest of the dev tooling.

## Non-goals

- No real deploy, no `wrangler login`, no network call in tests. Tests never spawn `npx` or `wrangler`.
- No Worker script (`main`), no custom domain or `routes`, no `_headers` or caching rules, no CI.
- No change to what the build writes into `dist/` other than removing stale `.build-*` entries. `build()` does not write `.assetsignore`.
- No change to `src/`, `demo/`, `dev/`, `backup/`, `build/zip.js`, `build/backup.js` or `build/serve.js`.
- No login check of our own: when the user isn't logged in, Wrangler's own message and exit code are passed through.
- Feature 10's URL argument, the README (feature 9).

## Behavior

### `wrangler.jsonc` (repo root, committed)

The content is exactly these keys, JSON with `//` comments allowed and **no trailing commas** (tests strip comments and use `JSON.parse`):

```jsonc
// Cloudflare static-assets Worker for the demo: uploads dist/ (written by npm run build).
// Deploy with `npm run deploy` (`npm run deploy -- --dry-run` checks without uploading).
// No "main": there is no Worker script. Leave assets.not_found_handling unset (default "none"):
// missing files must return 404 or the demo's failing-image option stops failing.
{
  "name": "dco-demo",
  "compatibility_date": "2026-12-01",
  "assets": {
    "directory": "./dist"
  }
}
```

- Top-level keys are exactly `name`, `compatibility_date` and `assets`. `assets` has exactly one key, `directory`, set to `"./dist"`.
- `compatibility_date` is a real `YYYY-MM-DD` date, not in the future and not before 2025-01-01.

### `package.json`

- Add `"deploy": "node build/deploy.js"` to `scripts`. The other scripts stay unchanged (`test`, `dev`, `build`, `backup`). No `publish`, `prepublish`, `prepublishOnly` or `predeploy` script.
- Still no `dependencies` or `devDependencies`.

### `build/deploy.js` (new; Node built-ins only)

Exports `{ WRANGLER, ASSETS_IGNORE, wranglerArgs, main }`.

- `WRANGLER = 'wrangler@4'`.
- `ASSETS_IGNORE = '.*\n'`, the exact content of `dist/.assetsignore`.
- `wranglerArgs(dryRun)` returns `['--yes', 'wrangler@4', 'deploy']`, plus `'--dry-run'` when `dryRun` is true. It returns a new array on every call.
- `main(options = {})` is synchronous and returns the exit code. Its options, all optional:
  - `argv`: the CLI arguments after the script name; default `[]`.
  - `root`: the repo root; default `path.join(__dirname, '..')`.
  - `build`: default `require('./build.js').main`. It is called once as `build({ root, outDir: path.join(root, 'dist'), log, error })` and returns an exit code.
  - `run`: the process runner; default `require('node:child_process').spawnSync`. It is called once as `run('npx', wranglerArgs(dryRun), { cwd: root, stdio: 'inherit' })` and returns a `spawnSync`-shaped result `{ pid, output, stdout, stderr, status, signal, error? }`.
  - `log`, `error`: one line each; default `console.log` and `console.error`.

`main` steps, in order:

1. **Arguments.** Each item of `argv` must be `'--dry-run'` (repeats are allowed). Any other item → `error('Unknown option "' + arg + '": the only option is --dry-run.')`, return `1`. Neither `build` nor `run` is called.
2. **Build.** Call `build(...)`. If it throws → `error` one line per line of the message, then `error('Build failed: nothing deployed.')`, return `1`. If it returns anything other than `0` → `error('Build failed: nothing deployed.')`, return that value if it is an integer from 1 to 255, else `1`. In both cases `run` is never called and `.assetsignore` is not written.
3. **Ignore file.** Write `path.join(root, 'dist', '.assetsignore')` with exactly `ASSETS_IGNORE`, replacing any existing file. If `root/dist` is not a directory at this point → `error('Build wrote no dist/ folder: nothing deployed.')`, return `1`, `run` not called.
4. **Wrangler.** Before running, `log('Deploying dist/ with npx wrangler@4 deploy')` (dry run: `log('Dry run: npx wrangler@4 deploy --dry-run (nothing is uploaded)')`). Then call `run(...)` once.
5. **Result.**
   - `result.error` is set (e.g. `ENOENT`, npx missing) → `error('Could not run npx: ' + result.error.message)`, return `1`.
   - `result.status === 0` → return `0`.
   - `result.status` is another integer → `error('wrangler deploy failed (exit ' + status + ').')`, return `status`.
   - `status` is `null` with a `signal` → `error('wrangler deploy was stopped by ' + signal + '.')`, return `1`.

CLI: `if (require.main === module) process.exitCode = main({ argv: process.argv.slice(2) });`. Requiring the module runs nothing. `npm run deploy -- --dry-run` passes `--dry-run` through.

### `build()` sweeps stale staging folders (`build/build.js`)

Immediately before `fs.mkdtempSync(path.join(outDir, '.build-'))` (after the no-sizes and reserved-name checks, and after `outDir` is created), remove every entry directly in `outDir` whose name starts with `.build-`, whether a folder, file or symlink (`fs.rmSync(…, { recursive: true, force: true })`; a symlink is removed, never followed). Nothing else is touched. The sweep happens whether the build then succeeds or fails, so the feature-4 rule "a failed build leaves `outDir` as it was" now reads "…as it was, minus stale `.build-*` entries". Add this to the header comment. Running two builds into the same `outDir` at once is not supported (each would remove the other's staging folder); say so in the comment.

## Design

| File | Change |
|---|---|
| `wrangler.jsonc` | new, as above |
| `package.json` | `scripts.deploy` |
| `build/deploy.js` | new, as above (~80 lines) |
| `build/build.js` | stale `.build-*` sweep in `build()`, header comment |
| `test/deploy.test.js` | new (written by the planner) |
| `docs/milestones/04-package-and-publish/README.md` | feature 7 text says `npm run deploy` (done by the planner) |

`.gitignore` already lists `.wrangler/` and `dist/`; no change.

## Test plan (`test/deploy.test.js`)

- **Config:** the file exists and parses (comments stripped). Its keys are exactly as specced, the name is `dco-demo`, `assets.directory` is `./dist`, there is no `main` and no `not_found_handling`, and the date is valid.
- **package.json:** `scripts.deploy === 'node build/deploy.js'`, the other scripts are unchanged, there is no `publish`/`prepublish*`/`predeploy` script, and there are no deps.
- **.gitignore:** `.wrangler/` and `dist/.assetsignore` are ignored.
- **deploy.js:** the module is guarded by `require.main` (checked in the source before it is required, so a missing guard never runs a real deploy). It exports `WRANGLER`, `ASSETS_IGNORE` and `wranglerArgs`. The fake build is shaped like `build.main` and the fake runner returns `spawnSync`-shaped results:
  - The build runs first with `{ root, outDir: root/dist, log, error }`, then the runner runs once with `('npx', ['--yes','wrangler@4','deploy'], { cwd: root, stdio: 'inherit' })`. `.assetsignore` exists with `.*\n` by the time the runner runs. Returns 0.
  - `--dry-run` reaches Wrangler. Unknown options run nothing.
  - A failing build (exit 1, an exit code of 3, or a throw) stops before the runner, writes no `.assetsignore`, prints `Build failed: nothing deployed.` and returns the code (1 for a throw).
  - A build that leaves no `dist/` returns 1 without running Wrangler.
  - The runner's exit code is passed through (0, 1, 7), and a spawn `error` and a signal both return 1 with a clear message.
- **build sweep:** stale `.build-*` folders, files and symlinks in `outDir` are removed by a successful build and by a failed one. Other dot-names (e.g. `.keep`) are not touched.
- **404s:** a real build (repo root, temp `outDir`) has no `404.html` anywhere and no `_redirects`, `_headers`, `_worker.js` or `_routes.json` anywhere. This already passes; it guards against regressions.

## Acceptance criteria

- [ ] `npm test` passes, with no test edited. The 913 earlier tests plus the new ones in `test/deploy.test.js`.
- [ ] `package.json` has no `dependencies`/`devDependencies`. `git diff package.json` shows only the `deploy` script.
- [ ] Dry run, by the executor, in a **throwaway copy** so the repo's `dist/` and `.wrangler/` aren't touched:
      `S=$(mktemp -d) && cp -R . "$S/proj" && cd "$S/proj" && rm -rf .git && env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID HOME="$S/home" npm run deploy -- --dry-run; echo "exit=$?"`.
      It must print the weight table, then Wrangler's `Read N files from the assets directory …/dist` and `--dry-run: exiting now.`, then `exit=0`. Without `HOME` override it may reuse a real login; the override proves no login is needed. Optional: re-run with `WRANGLER_LOG=debug` and check `Ignoring asset: .assetsignore` appears and no `/.DS_Store` or `/.build-` path is uploaded.
- [ ] Failing build stops the deploy, in the same throwaway copy: `head -c 200000 /dev/urandom > src/shared/pad.bin && npm run deploy -- --dry-run; echo "exit=$?"`. Random bytes don't compress, so every zip goes over budget. Expect `Over budget:` lines, `Build failed: nothing deployed.`, `exit=1`, and no Wrangler banner. Then delete the throwaway copy.
- [ ] No real `wrangler deploy` and no `wrangler login` were run.
