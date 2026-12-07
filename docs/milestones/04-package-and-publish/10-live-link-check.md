# 10. Live link check

Status: done

Milestone 4, feature 10. See [README](README.md#10-live-link-check), [plan.md](../../plan.md#4-package-and-publish), the deploy in [07-wrangler-config-and-publish.md](07-wrangler-config-and-publish.md) and the root [README.md](../../../README.md).

## Goal

After the user runs `npm run deploy`, one command checks the public site from a clean headless Chrome with the real Enabler:

```
npm run live-check -- https://dco-demo.<account>.workers.dev
```

It loads the landing page, the 9 location x size banners, the broken row, the failing image and the phone layout, fetches the 6 downloads, and reports every console error, uncaught exception, failed request or unexpected 404, banner that never reaches `is-ready`, overflow or box-size mismatch, and bad download. It prints one summary line and exits 0 only with 0 problems. On a clean https run it also prints a ready-to-paste README line; the user adds it by hand.

## Who runs what

- **The user, by hand, after `npm run deploy`:** runs the check against the public URL Wrangler printed, adds the printed line to the README, sets the `Live demo:` line, and checks the link in a private window and on a phone. This closes the feature's "Done when".
- **The executor (an agent):** cannot deploy. It builds the script, makes the tests pass, and verifies the script against a locally served `dist/` (0 problems, exit 0) and against a copy with injected faults (the expected problems, exit 1). That is the acceptance for this run.

## Non-goals

- No deploy, no `wrangler` call, no Cloudflare login, nothing pushed.
- The script never edits `README.md` or any other file in the repo. It writes only its temporary Chrome profile, which it deletes.
- No change to `src/`, `demo/`, `build/`, `dev/render-backup.js`, `dev/overflow-check.js`, `wrangler.jsonc`, `docs/validator.md`.
- No favicon is added to the site (see Decision 6).
- No npm packages (no Puppeteer, Playwright, `ws`). No retries, no parallel tabs, no screenshots.
- Other browsers and real phones stay the user's by-hand check.

## Decisions

1. **URL argument.** `npm run live-check -- <url>`, exactly one argument. https for any host; http only for `127.0.0.1` and `localhost`, so a locally served `dist/` can be checked. A path prefix is kept (`https://host/demo/` → base `https://host/demo`). Credentials, a query, a fragment (even an empty `?` or `#`) and malformed percent-encoding are refused: the banner URLs are built by appending to the base, and Enabler.js breaks on malformed `%`. Usage text: `Usage: npm run live-check -- <url>` (`<url>` because http://127.0.0.1 is allowed too).
2. **Banners are loaded directly, the demo page for the rest.** The 9 combinations load `<base>/<size>/?row=<row>` as the top-level page at the banner's exact viewport. That is the same recipe as `dev/check.html` and `npm run backup`: the overflow check runs on the top window, and a box or scroll mismatch is visible. The demo page itself is checked 4 times: landing, `?broken=1`, `?image=fail`, phone. Loading 9 combinations through the demo page instead would test the same banner bytes inside a scaled iframe and add nothing.
3. **13 pages, 6 downloads, about 2 minutes.** The 9 banners plus the broken row and the failing image wait for the whole timeline (`Banner.timelineDuration(Banner.FRAMES) * 1000 + 500`, as `render-backup.js` does): about 10 s each, 11 x 10 s ≈ 110 s. The landing page and the phone page wait only for `is-ready` and the feed table (about 3–5 s each). Downloads take a second or two. **Total about 2 minutes** (measured 2026-12-07: about 1¾ minutes). The worst case, every page timing out, is about 13 x (20 s + 15 s) ≈ 7.5 minutes.
4. **Real Chrome over CDP, one tab, Node 22+.** Same conventions as `dev/render-backup.js`: `findChrome` is required from `./render-backup.js` (already exported; its exports are pinned by `backup.test.js`, so render-backup.js is **not** changed). `launchChrome` and `connect` are copied into `live-check.js`, not extracted (~70 lines; extracting would change render-backup.js and its pinned exports). Copied launch flags plus these, so headless Chrome talks to nothing but the site and what the site loads: `--disable-background-networking`, `--disable-component-update`, `--disable-sync`, `--disable-domain-reliability`, `--no-pings`. Fresh temp profile (`fs.mkdtempSync(path.join(os.tmpdir(), 'dco-live-check-chrome-'))`), deleted after Chrome has exited (`await browser.exited`, then `fs.rmSync`). `Network.setCacheDisabled({ cacheDisabled: true })`, so every page is fetched fresh.
5. **Timeouts.** Every CDP `send` rejects after 15 s (`<method> timed out after 15 s`); `Runtime.evaluate` also passes `timeout: 15000`. Each page waits up to 20 s for `is-ready` (`READY_TIMEOUT_MS = 20000`, as render-backup). A timeout or a CDP error on one page becomes a problem for that page and the run goes on. If Chrome itself dies (the socket closes), the run stops with exit 3.
6. **Expected 404s are an exact, per-page list.** URLs are compared exactly, after dropping a `#fragment`, query included:
   - every page: `<origin>/favicon.ico`. The site has no favicon (none in `dist/`, and adding one is out of scope). If Chrome asks for it, the 404 is the browser's own request, not something the page uses or a visitor sees. The test pins that no `favicon.ico` exists in `demo/` or `src/shared/` (`dist/` has none today); if one is ever added, drop the allowlist entry so its 404 fails.
   - `broken` page only: `<base>/300x250/images/paris.svg` (row 3's `Destination_Image.Url` in `src/shared/feed.js`, a missing image by design).
   - `image-fail` page only: `<base>/300x250/images/simulated-failure.svg` (`Banner.SIMULATED_IMAGES.fail` in `src/shared/row.js`, never exists by design).
   - Any other 4xx/5xx, or an expected URL with another error status (e.g. 500), or an expected 404 on another page, is a problem. An expected 404 is allowed, not required. The broken and failing-image pages instead require the banner's `no-image` class, which proves the image really failed (a Wrangler SPA fallback would serve 200 and break it).
7. **Console filter.** Only `error` level counts: `Runtime.consoleAPICalled` with type `error` or `assert`, and `Log.entryAdded` with level `error`. Warnings are by design (the banner `console.warn`s its feed and fit problems on the broken row). `Log.entryAdded` entries with source `network` ("Failed to load resource: … 404") are skipped: the network events report each failed request once, with the allowlist applied. Every `Runtime.exceptionThrown` is a problem.

   **One expected console entry (amendment after the first build).** Chrome 158 logs, on every page that loads the banner, this `Log.entryAdded` from Google's own Enabler.js (its `unload` listener, Enabler.js line 157). Real shape, captured from Chrome 158.0.8127.108 against a locally served `dist/`:
   ```
   { "source": "violation", "level": "error",
     "text": "Permissions policy violation: unload is not allowed in this document.",
     "url": "https://s0.2mdn.net/ads/studio/Enabler.js", "lineNumber": 157, "stackTrace": { … } }
   ```
   Without an exception a clean run can never reach 0 problems (the first build's clean local run had 13, all this entry). Enabler.js is Google's library, loaded from Google's URL as Studio requires; we cannot change it, and a visitor sees nothing. So exactly this entry is ignored, and nothing wider:
   - `source === 'violation'`, **and**
   - `text` contains `unload is not allowed in this document` (case-sensitive substring), **and**
   - `url` is exactly `https://s0.2mdn.net/ads/studio/Enabler.js` (the URL every `src/sizes/*/index.html` loads and `build/preflight.js` pins as `ENABLER_URL`), or the entry has no url (`url` missing, `undefined`, `null` or `''`): then the text match alone suffices.

   Everything else at error level stays a problem: any other `violation` (e.g. a camera policy violation), any other message from Enabler.js (any other source or text), the same text from any other url (including other `s0.2mdn.net` files, or the Enabler URL with a `#fragment` or query, compared exactly), the same text with source `javascript` or `console-api`. Ignored entries are silent, like the expected 404s: they are not printed, not counted, and do not appear in the summary or in the problem list. The allowlist is an exported constant `EXPECTED_CONSOLE` (see Exports) so a test can pin it to exactly one entry. It is recorded here and in the script's header comment; `docs/validator.md` is not changed (this is a Chrome console message, not a validator flag).
8. **Aborted requests are not problems.** `Network.loadingFailed` with `canceled: true` or `errorText === 'net::ERR_ABORTED'` is skipped: the demo controller replaces the initial iframe, and navigation cancels requests; a visitor sees neither. Every other `loadingFailed` (DNS, TLS, CORS, connection) is a problem. Requests to Google (`s0.2mdn.net`) are checked like any other: a missing Enabler is a real failure.
9. **Downloads are fetched from Node** with the global `fetch`, GET, redirects followed, one at a time: status must be 200, the media type (before any `;`, trimmed, case-insensitive) `application/zip` or `image/png`, and the first bytes `PK\x03\x04` or the 8-byte PNG signature. The landing page must link exactly these 6 URLs in this order.
10. **Privacy.** The script prints the base URL it was given (normalised) and the URLs the site itself requested, to stdout only. It sends nothing anywhere except: the pages and downloads at the given URL, and whatever those pages load themselves inside Chrome (the Enabler and GSAP from Google). No telemetry, no log files, no hard-coded host in the source (a test pins this: the only `scheme://` literals allowed are `http://127.0.0.1`, `http://localhost` and the exact Enabler URL `https://s0.2mdn.net/ads/studio/Enabler.js`, which appears only as the comparison string in `EXPECTED_CONSOLE` and is never fetched by the script). Error messages for a bad URL never echo the input, so credentials typed by mistake are not printed.
11. **README line only for https.** On 0 problems against an https base the script prints the README line. Against a local http base it prints `(No README line for a local URL.)` instead.
12. **Local serving for the executor's check:** `python3 -m http.server <port> --bind 127.0.0.1 -d <dir>`. It serves directory `index.html`, real 404s for missing files, and `application/zip` / `image/png` for the downloads (checked: Python's `mimetypes` maps `.zip` and `.png` to those), like Cloudflare. The port is chosen free by the OS, never 8000 or 8081.

## Behavior

### `package.json`

Add `"live-check": "node dev/live-check.js"` to `scripts`. Nothing else changes. `test/deploy.test.js` pins the whole `scripts` object; the planner already added the one line there.

### `README.md`

Add **one row** to the "How to run" table, right after the `npm run backup` row, and change nothing else (the `Live demo:` line and the "What was not tested" live-site bullet stay for the user):

```
| `npm run live-check -- <url>` | After a deploy, checks the live site in headless Chrome: every page, banner and download, with the real Enabler. Prints a line to paste into this README. Needs Node 22 or later, Chrome (`CHROME_PATH` or the macOS app) and the network. About 2 minutes. |
```

### `dev/live-check.js` (new; CommonJS; `node:` built-ins and `./render-backup.js` only)

Header comment in the style of render-backup.js: what it does, needs (Node 22+, Chrome, network), about 2 minutes, never edits the README, privacy (Decision 10), and the one expected console entry (Decision 7): it must quote `unload is not allowed in this document` and say it comes from Google's Enabler.js and is ignored only from that URL (or with no url). A test checks the header (the text before the first top-level `const`) contains that quote and the word `Enabler`.

**Exports** (at least these; the tests check presence):

```js
EXIT = { OK: 0, PROBLEMS: 1, USAGE: 2, ERROR: 3 }
SIZES = ['300x250', '300x600', '728x90']                     // manifest order
LOCATIONS = [{ key: 'london', row: 'en' }, { key: 'berlin', row: 'de' }, { key: 'budapest', row: 'hu' }]
DESKTOP = { width: 1280, height: 900, mobile: false }
PHONE = { width: 375, height: 800, mobile: true }
TEXTS = { noProblems, simulatedImage, budget }             // copies of Demo.NO_PROBLEMS_TEXT, Demo.SIMULATED_IMAGE_TEXT,
                                                            // and 'Budget: 150.0 KB per zip.' (exact strings below)
EXPECTED_CONSOLE = [{ source: 'violation', text: 'unload is not allowed in this document',
                      url: <the Enabler URL> }]           // Decision 7; exactly this one entry
parseBaseUrl(input) -> string                               // throws Error
parseArgs(argv) -> string                                   // the base; throws Error
pagePlan(base) -> Page[]                                    // a new array each call
downloadPlan(base) -> { url, type }[]
classifyEvents(events, page) -> Problem[]
stateProblems(page, snapshot) -> Problem[]
downloadProblems(results) -> Problem[]
formatProblem(problem) -> string                            // '<page>: <text>'
formatSummary({ base, pages, downloads, problems }) -> string
readmeLine({ base, date, pages, downloads }) -> string | null
exitCodeFor(problems) -> 0 | 1
```

`Problem = { page: string, text: string }`, where `page` is the page's `label` (or `'downloads'`).

`TEXTS` must equal `demo/demo.js` exactly (a test compares them):
- `noProblems` = `Demo.NO_PROBLEMS_TEXT` = `No problems: the row is complete, the image loaded and every text fits.`
- `simulatedImage` = `Demo.SIMULATED_IMAGE_TEXT` = `The image did not load because the demo made it fail on purpose (simulated), so the banner is shown without it.`
- `budget` = `'Budget: ' + Demo.formatWeight(150000) + ' per zip.'` = `Budget: 150.0 KB per zip.`

#### `parseBaseUrl(input)`

In order; each failure throws an `Error` whose message does **not** contain the input:
1. Not a string, or empty after trim → `Give the site's URL.` (No message may contain a `scheme://` literal: the source test of Decision 10 would fail. Say "an https URL", not "https://…".)
2. A `%` not followed by two hex digits anywhere in the input → message containing `percent-encoding`.
3. `new URL(input)` throws → `Not a URL.`
4. `username` or `password` set → message containing `credentials`.
5. Input contains `?` or `#` (or `search`/`hash` non-empty) → message containing `query` / `fragment`.
6. Protocol: `https:` → fine. `http:` → fine only when `hostname` is `127.0.0.1` or `localhost`, else a message containing `https`. Any other protocol → a message containing `https`.
7. Return `url.origin + url.pathname` with all trailing `/` removed (`https://x.dev/` → `https://x.dev`). The URL parser lowercases the scheme and host and drops a default port.

#### `parseArgs(argv)`

Exactly one item, not starting with `-` → `parseBaseUrl(item)`. Otherwise throw `Error('Usage: npm run live-check -- <url>')`.

#### `pagePlan(base)`

13 `Page` objects `{ id, kind, label, url, viewport, expected404, size?, location?, row? }`, in this order:

| id | kind | label | url | viewport |
|---|---|---|---|---|
| `landing` | `landing` | `landing page` | `<base>/` | DESKTOP |
| `<size>-<location>` x 9 | `banner` | `<size> <location>` | `<base>/<size>/?row=<row>` | `{ width, height, mobile: false }` of the size |
| `broken` | `broken` | `broken row` | `<base>/?broken=1` | DESKTOP |
| `image-fail` | `image-fail` | `failing image` | `<base>/?image=fail` | DESKTOP |
| `phone` | `phone` | `phone 375x800` | `<base>/` | PHONE |

Banners: sizes outer, locations inner (SIZES order, LOCATIONS order), with `size`, `location` (key) and `row`. `expected404` is Decision 6's list: `[origin + '/favicon.ico']`, plus the page's own image URL for `broken` and `image-fail` (`origin` = `new URL(base).origin`).

#### `downloadPlan(base)`

Per size in SIZES order: `{ url: <base>/zips/<size>.zip, type: 'application/zip' }`, then `{ url: <base>/backup/<size>.png, type: 'image/png' }`.

#### `classifyEvents(events, page)`

Events are normalised by the CDP part:

```
{ type: 'response',  url, status }                       // Network.responseReceived
{ type: 'failed',    url, errorText, canceled }          // Network.loadingFailed (url from requestWillBeSent)
{ type: 'console',   level, source, text, url? }         // Runtime.consoleAPICalled (source 'console-api'; type error|assert -> level 'error'), Log.entryAdded (url = entry.url)
{ type: 'exception', text }                              // Runtime.exceptionThrown (exceptionDetails.exception.description || text)
```

Problems, in event order:
- `response`: URL not `http:`/`https:` → skip. `status < 400` → skip. `status === 404` and URL (fragment dropped) in `page.expected404` → skip. Else `HTTP <status> <url>`.
- `failed`: `canceled` or `errorText === 'net::ERR_ABORTED'` → skip. Else `request failed (<errorText>) <url>`.
- `console`: `level !== 'error'` → skip; `source === 'network'` → skip; the entry matches an `EXPECTED_CONSOLE` item (same `source`, `text` contains the item's `text` case-sensitively, and `url` equals the item's `url` exactly or the entry's `url` is missing/`null`/`''`) → skip. Else `console error: <text>`. The signature `classifyEvents(events, page)` is unchanged; the `console` event already carries `url` from `Log.entryAdded` (`normaliseEvent` passes `entry.url`; `Runtime.consoleAPICalled` events have none).
- `exception`: `uncaught exception: <text>`.

#### `stateProblems(page, snapshot)`

The CDP part takes one JSON snapshot per page after the waits (see Run). `snapshot === null` (the page could not be evaluated) → `the page could not be read`. Otherwise, by kind:

- **banner**, snapshot `{ ready, box: {width,height}, scroll: {width,height}, overflow, fitProblems, noImage }`:
  - `!ready` → only `the banner never reached is-ready`.
  - box ≠ the size → `the banner box is <w>x<h>, not <size>`.
  - scroll larger than the size in either direction → `the page scrolls: <w>x<h> content in a <size> viewport`.
  - `overflow` non-empty → `overflow: ` + JSON of `overflow`.
  - `fitProblems` null → `fit problems: Banner.fitProblems is missing`; non-empty → `fit problems: ` + JSON.
  - `noImage` → `the destination scene did not load`.
  One problem per failed check, in this order.
- **broken** and **image-fail**: the same fields measured inside the demo page's banner iframe (box/scroll compared with `300x250`), plus `problemLines` (texts of `#problems-list li`). Same checks as banner except `noImage`:
  - `!noImage` → `the image did not fail (expected a 404 for <its expected404 image URL>)`.
  - broken: `problemLines` empty or exactly `[TEXTS.noProblems]` → `the problem list does not list the broken row's problems`.
  - image-fail: `problemLines` without `TEXTS.simulatedImage` → `the problem list does not show the simulated-image line`.
- **landing**, snapshot `{ ready, controlsShown, feedCells, downloads, budget }`:
  - `!ready` → `the banner never reached is-ready` (then skip `controlsShown` and `feedCells`, still check downloads and budget).
  - `!controlsShown` → `the controls are hidden`.
  - `feedCells !== 10` → `the feed row table has <n> cells, not 10`.
  - `downloads` (absolute `a.href`s of `#download-links a.download-link`) not exactly `downloadPlan(base)` URLs in order → `the download links are <JSON>, not <JSON>`.
  - `budget` (`#size-budget` text, trimmed) `!== TEXTS.budget` → `the budget line is "<text>", not "Budget: 150.0 KB per zip."`.
- **phone**, snapshot `{ ready, frameTop, viewportHeight, scrollWidth, clientWidth }`:
  - `!ready` → only `the banner never reached is-ready`.
  - `frameTop < 0 || frameTop >= viewportHeight` → `the banner starts at <frameTop> px, below the first screen (<viewportHeight> px)` (round `frameTop` to whole px).
  - `scrollWidth > clientWidth` → `the page scrolls sideways (<scrollWidth> px content in <clientWidth> px)`.

#### `downloadProblems(results)`

`results` in `downloadPlan` order, each `{ url, status, contentType, head }` (`head` = the first 8 bytes as a Buffer) or `{ url, error }`; the expected type comes from the URL's extension (`.zip` / `.png`). Per result, the first that applies:
- `error` → `<url> could not be fetched (<error>)`.
- `status !== 200` → `HTTP <status> <url>`.
- media type ≠ expected → `<url> is served as "<media type, lowercased, '' when missing>", not <type>`.
- `head` does not start with the signature → `<url> is not a zip file` / `<url> is not a PNG file`.
`page` is `'downloads'`.

#### Output

- `formatProblem(p)` → `<page>: <text>`.
- `formatSummary(...)` → `Live check of <base>: <pages> pages, <downloads> downloads, <n> problem(s).` (`1 problem`, otherwise `problems`).
- `readmeLine({ base, date, pages, downloads })` → for an `https://` base: ``- Live check, <date>: `npm run live-check` against <<base>> loaded <pages> pages and <downloads> downloads in headless Chrome with the real Enabler: 0 problems.``; for anything else `null`. `date` is `YYYY-MM-DD`, the local date of the run.
- `exitCodeFor(problems)` → 0 when empty, else 1.

### The run (by hand; not unit-tested)

`if (require.main === module)`:
1. `parseArgs(process.argv.slice(2))`; on error print the message (and the usage line) to stderr, exit **2**.
2. `typeof WebSocket !== 'function'` → stderr `Needs Node 22 or later (global WebSocket).`, exit **3**. `findChrome(process.env, isRegularFile)` throws → its message, exit 3.
3. Read `dev/overflow-check.js` as text (from `__dirname`). Make a temp profile, launch Chrome, connect, create one target, attach (`flatten: true`), enable `Page`, `Runtime`, `Log`, `Network`; `Network.setCacheDisabled`.
4. Print `Checking <base> (13 pages, 6 downloads, about 2 minutes)`.
5. For each page of `pagePlan(base)`, one at a time:
   - Navigate to `about:blank`, wait until it is there, then clear the event list (so a page gets no events of the one before).
   - `Emulation.setDeviceMetricsOverride` with the page's viewport (`deviceScaleFactor: 1`).
   - `Page.navigate` to the page URL. A `errorText` in the result → problem `navigation failed (<errorText>)`.
   - Poll every 100 ms, up to 20 s, until the banner window's `#banner` has `is-ready` (for demo pages: `Demo.controller.getFrame().contentWindow`, same origin). On the landing page **and the phone page** also wait until `#feed-row-cells` has 10 `td` (same 20 s, one combined wait), so both snapshots are taken on a fully rendered page.
   - banner, broken, image-fail: wait the timeline (`Banner.timelineDuration(Banner.FRAMES) * 1000 + 500` from the banner window), then evaluate the overflow-check source in the banner window (top-level: `Runtime.evaluate` of the source; iframe: `frame.contentWindow.eval(<source as JSON string>)`) and take the snapshot with `DevCheck.checkBanner(win)` for `ready`, `overflow`, `fitProblems`; `box` from `#banner.getBoundingClientRect()` (rounded), `scroll` from `documentElement.scrollWidth/scrollHeight`, `noImage` from the `no-image` class.
   - landing and phone: take the snapshot as soon as the waits end. `frameTop` = `getFrame().getBoundingClientRect().top`, `viewportHeight` = `innerHeight`, `scrollWidth`/`clientWidth` of `documentElement`.
   - Problems for the page = `classifyEvents(events, page)` then `stateProblems(page, snapshot)`. A thrown CDP error/timeout → one problem with its message instead of the snapshot problems.
   - Print `[i/13] <label>  ok` or `[i/13] <label>  <n> problem(s)` with the seconds taken.
6. Downloads: `downloadPlan(base)`, one `fetch` each (15 s `AbortSignal.timeout`), read the first 8 bytes, `downloadProblems`. Print `downloads  ok` or the count.
7. In `finally`: close the socket, kill Chrome, `await browser.exited`, remove the profile.
8. Print every problem (`formatProblem`), then `formatSummary`. With 0 problems: the `readmeLine` (date from local time) under `Paste this into README.md ("What was tested"):`, or `(No README line for a local URL.)`. Exit `exitCodeFor(problems)` (0/1); a crash of the run itself → message to stderr, exit 3.

## Test plan

`test/live-check.test.js` (new, 44 tests; no Chrome, no network, no sockets):
- package.json script; module requires only `node:*` and `./render-backup.js`, guarded by `require.main`, exports present, no ports 8000/8081, no npm packages, no hard-coded host.
- README "How to run" row: `npm run live-check -- <url>` with Node 22, Chrome, network.
- Exit codes; `parseBaseUrl` (normalising, http only for 127.0.0.1/localhost, schemes, credentials, query/fragment, malformed percent-encoding, no echo of credentials); `parseArgs`.
- Plan: SIZES/LOCATIONS match `src/sizes/` and `Demo.LOCATIONS`; 13 pages with ids, kinds, labels, URLs and viewports; the demo URLs map to the right banner URLs through `Demo.parseState`/`Demo.bannerUrl`; the exact per-page expected-404 lists; those paths really are what `feed.js` and `row.js` ask for and do not exist; downloads; TEXTS equal the demo page's strings.
- `classifyEvents`, `stateProblems` (each kind), `downloadProblems`, `formatProblem`, `formatSummary`, `readmeLine` (and that it passes the README "no test count" rule).
- Amendment (5 tests, plus `EXPECTED_CONSOLE` in the exports list and the Enabler-URL exception in the no-host test): `EXPECTED_CONSOLE` is exactly the one entry and its url is the Enabler URL in every `src/sizes/*/index.html` and `build/preflight.js`; the header quotes the message; `classifyEvents` ignores the real entry with the Enabler url, with no url and with `url: ''` on all 13 pages; it still reports a different violation, other Enabler errors, the same text from another url (a page script, GSAP on `s0.2mdn.net`, the Enabler URL plus `#x`), the same text with source `javascript` or `console-api`, and a case-changed text; 13 pages of only expected entries plus the favicon 404 give 0 problems, exit 0, a `0 problems` summary and a README line.

`test/repo.test.js`: the pinned `dev/` file list gains `live-check.js` (the planner's edit; the only other existing-test edit).

`test/deploy.test.js`: the pinned `scripts` object gains `'live-check': 'node dev/live-check.js'` (one line, done by the planner).

The CDP part is covered by the by-hand acceptance below.

## Acceptance criteria

- [ ] `npm test` passes with no test edited: the 992 earlier tests (two of them have planner edits: the deploy `scripts` test and the repo `dev/` file list) plus 44 in `test/live-check.test.js`, 1036 in all.
- [ ] `git diff --stat` touches only `dev/live-check.js` (new), `package.json` (one script), `README.md` (one table row), plus the planner's test and doc files (`test/live-check.test.js`, `test/deploy.test.js`, `test/repo.test.js`, this spec, the milestone README). `dev/render-backup.js` and `dev/overflow-check.js` unchanged.
- [ ] `npm run live-check` (no argument) → usage on stderr, exit 2. `npm run live-check -- http://dco-demo.vela.workers.dev` → https message, exit 2. Neither starts Chrome.
- [ ] **Clean local run** (Node 22+, Chrome, network). From the repo root:
      ```
      npm run build
      PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
      python3 -m http.server "$PORT" --bind 127.0.0.1 -d dist >/dev/null 2>&1 & SERVER=$!
      npm run live-check -- "http://127.0.0.1:$PORT/"; echo "exit=$?"
      kill $SERVER
      ```
      Expect 13 `ok` page lines (Chrome's Enabler `unload` violation appears on every page and is ignored by Decision 7), `downloads  ok`, `Live check of http://127.0.0.1:<port>: 13 pages, 6 downloads, 0 problems.`, `(No README line for a local URL.)`, `exit=0`, and about 2 minutes. This run sees the paris.svg and simulated-failure.svg 404s and must still report 0: that proves the allowlist. Record the time taken and the output in the report.
- [ ] **Injected-fault run.** Copy to the scratchpad and break it:
      ```
      BAD=<scratchpad>/dist-bad; rm -rf "$BAD"; cp -R dist "$BAD"
      rm "$BAD/300x600/size.css" "$BAD/zips/728x90.zip"
      printf '\nconsole.error("live-check injected error");\n' >> "$BAD/demo.js"
      ```
      Serve `$BAD` the same way on a new free port and run the check. Expect at least: `HTTP 404 …/300x600/size.css` on `300x600 london`, `300x600 berlin`, `300x600 budapest` (box/overflow problems there too are fine); `console error: live-check injected error` on `landing page`, `broken row`, `failing image`, `phone 375x800`; `downloads: HTTP 404 …/zips/728x90.zip`; no problems on the other 300x250 and 728x90 banner pages (and no `unload is not allowed` line anywhere); no README line; `exit=1`. Record the problem list. Then delete `$BAD` and stop both servers.
- [ ] After both runs, no Chrome process from the script is left (`pgrep -fl dco-live-check-chrome-` shows nothing) and the temp profile folders are gone.
- [ ] The repo's `README.md` has only the new "How to run" row; the script wrote nothing into the repo.
- [ ] Not done by the executor (the user's by-hand step after `npm run deploy`): run against the public `https://…workers.dev` URL, expect 0 problems, paste the printed line into "What was tested", set the `Live demo:` line, update the "What was not tested" live-site bullet, check the link in a private window and on a phone.
