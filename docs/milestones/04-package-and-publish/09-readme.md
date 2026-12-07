# 9. README

Status: done

Milestone 4, feature 9. See [README](README.md#9-readme) and [plan.md](../../plan.md) ("What the demo has to show"; milestone 4: "README: what the demo shows, mapped to the requirements table above; how to run it; what was and was not tested; a short cross-browser check list").

## Goal

Write a root `README.md` that a reviewer reads in two minutes: what the demo shows, mapped row by row to the plan's requirements table with links to the files that prove each row; how to run it; and an honest account of what was and was not tested, including a cross-browser check list. Every command and relative link in it must work as written, which `test/readme.test.js` checks.

## Non-goals

- No code changes: nothing in `src/`, `demo/`, `build/`, `dev/`, `package.json`, `wrangler.jsonc` or `docs/validator.md` changes.
- No live link check or its result (feature 10). No deploy.
- No filling of `docs/validator.md` and no claim about its result.
- No claim that any browser other than headless Chrome was tested.
- No company or role name, no application wording: the README is a general portfolio piece (user-approved default, plan open question 2).

## Decisions

1. **Fixed section headings**, so a test can find them. In this order (other `##` sections may sit between them only if they keep the file under 200 lines; none are needed):
   `# <title>` (first line), then `## What it shows`, `## How to run`, `## What was tested`, `## What was not tested`, `## Cross-browser check list`, `## Layout of the repo`.
   "How it is built" is not a separate section: the `What it shows` table has a third column with the files that prove each row, which is the "how it is built" mapping. This keeps the README short and avoids saying everything twice.
2. **Requirements table.** Under `## What it shows`, the first table has a header `| Requirement | How the demo shows it | Where |` and exactly seven rows, whose first cells are the plan's requirement names **verbatim and in plan order** (the test reads them from `docs/plan.md`):
   `Banners across sizes, formats and variations`, `Dynamic feed integration and validation`, `Multiple brands and markets`, `Reusable code and templates`, `Google Studio practice`, `Banner specs and platform requirements`, `Layout and animation skill`.
   Every cell is non-empty, and each row has at least one relative link to a committed file or folder. Suggested links (all exist; pick what fits, one to three per row):
   - Sizes: `src/sizes/`, `src/sizes/300x250/size.css`, `build/build.js`.
   - Feed + validation: `src/shared/feed.js`, `src/shared/validate.js`, `src/shared/offer.js`, `src/shared/row.js` (`?row=broken`).
   - Markets: `src/shared/feed.js`, `src/shared/fit.js`, `src/shared/images/`.
   - Reusable code: `src/shared/`, `src/sizes/300x250/index.html`.
   - Studio practice: `src/shared/startup.js`, `src/shared/exit.js`, `src/shared/preload.js`.
   - Specs and platform: `build/build.js` (budget), `build/zip.js`, `build/preflight.js`, `backup/`, `docs/validator.md`.
   - Layout and animation: `src/shared/animate.js`, `src/shared/banner.css`, `dev/check.html`.
3. **Live link: one line, honest if never edited.** Within the first 15 lines there is exactly one line starting `Live demo:`, and it is exactly `Live demo: not deployed yet.` The user replaces it after deploying with either `Live demo: <https://…>` or `Live demo: [text](https://…)`; the test allows exactly those three forms. A forgotten placeholder still publishes a true sentence, not a "(add link)" stub. Feature 10 adds the live-check result later. No `example.com` URLs anywhere.
4. **Validator honesty, tied to `docs/validator.md`.** While that file has the line `Status: not run yet`, the README has a line that mentions the validator and says it has not been run (for example: "Google's HTML5 validator has not been run yet; our own offline `npm run preflight` approximation passes. See [docs/validator.md](docs/validator.md)."), and no line mentioning the validator claims a pass (`pass`, `passes`, `passed`, `clean`, `no errors`, `no warnings`), except a line that also names the preflight. When the user fills `docs/validator.md` and deletes its status line, the test fails until the README's validator line is updated **by hand** (the not-run sentence must go; write the actual verdicts). This is intentional: the README can't drift from the record.
5. **Cross-browser check list.** Under `## Cross-browser check list`: one or two lines saying what to look at (the banner reveals and animates after the scene loads; the click calls the exit, which Enabler's local mode logs in the console; no text is clipped; on phones, the phone layout puts the banner above the controls). Then a table with header exactly `| Browser | What to look at | Tested |` and rows, in this order: `Chrome (desktop)`, `Firefox`, `Safari (macOS)`, `Edge`, `Safari (iPhone)`, `Chrome (Android)`.
   - Chrome's Tested cell starts with `Yes` and says headless (e.g. `Yes: headless, via DevTools, by the build agents`).
   - Every other Tested cell is exactly `Not tested`. The test also accepts `Yes, by hand, YYYY-MM-DD…` so the user can record their own checks later; an agent never writes that.
6. **Test-count honesty.** The README does not state a test count (it changes). `## What was tested` says the suite runs with `node --test` and has no dependencies, and what it covers: pure logic (feed validation, row selection, text fitting, offer reading, weight budget), the build (folders, zips, manifest, budget failure, hardening, preflight), the demo page controller with fakes (no browser), and the reachability walk. Layout and animation were checked by eye in headless Chrome (one tab at a time); the dev-only `/dev/check.html` runs all 12 size × row combinations for overflow and problems.
7. **What was not tested** says plainly: not uploaded to a Studio account or trafficked through Campaign Manager 360 (Enabler's local mode only); Google's HTML5 validator (see decision 4); browsers other than headless Chrome (see the check list); real devices; the live site (until feature 10).
8. **How to run** (all under `## How to run`; commands in backticks):
   - Node 20 or later (`engines`), no dependencies: `npm install` is not needed (if the phrase `npm install` appears, the same line says "not needed"). `npm run backup` needs Node 22+ (global `WebSocket`) and Chrome (`CHROME_PATH` or the macOS app) plus the network.
   - `npm test`; `npm run dev` (serves the built site at `http://localhost:8080/`; `PORT` overrides); `npm run build` (writes `dist/`, prints each zip's weight, fails over budget); `npm run preflight` (build, then our offline zip checks before the validator upload); `npm run backup` (re-renders `backup/<size>.png`); `npm run deploy` (build, then `npx wrangler deploy`) and `npm run deploy -- --dry-run` (checks without uploading). Say deploying needs a Cloudflare login and is done by hand.
   - Banner query parameters, **demo-only** (in Studio the ad server picks the row): `?row=en|de|hu|broken` on a size folder (e.g. `/300x250/?row=de`) and `?image=fail` (simulated failing image). Write them so the literal strings `?row=en`, `row=de`, `row=hu`, `row=broken` and `?image=fail` appear.
   - Demo page query keys (from `demo/demo.js`): `loc=london|berlin|budapest`, `size=300x250|300x600|728x90`, `broken=1`, `image=fail`, e.g. `/?loc=budapest&size=728x90`.
   - Dev-only combination check: `http://localhost:8080/dev/check.html` (not deployed: `dev/` is not in `dist/`, about 2–3 minutes, keep the tab in front).
   - Never mention ports 8000 or 8081.
9. **Facts the README must state** (anywhere; the test matches these patterns, so use the wording):
   - Tested in Enabler's **local mode** only; the banner was **not uploaded to a Studio** account.
   - The real Enabler and GSAP load from Google: `https://s0.2mdn.net/ads/studio/Enabler.js` and `https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js` (copy them from `src/sizes/*/index.html`). They don't count toward the budget.
   - Budget: **150 KB** per zip, i.e. **150 000 bytes**; a KB is **1000 bytes** everywhere (build and page share the constant).
   - The failing-image option (and `?row=`) is demo-only code that ships in every zip; the failing-image option adds **about 0.6 KB** compressed to every banner zip.
   - In real Studio, the feed's image fields hold **absolute hosted URLs** that are not in the zip; here the scenes ship in the banner folder and **count toward the budget**.
   - Tests: `node --test`, **no dependencies**; layout and animation checked **by eye** in **headless Chrome**.
   - Node **20** or later; `npm run backup` needs Node **22**.
10. **Links.** Inline links only (`[text](target)`), no reference-style links. Every relative target exists in the repo, is not root-absolute, stays inside the repo and is not under `dist/`, `node_modules/`, `.wrangler/` or `.git/` (anchors like `docs/plan.md#…` are fine; the part before `#` must exist). At least seven relative links; must include `docs/plan.md` and `docs/validator.md`. External links only where useful (validator URL, the two Google script URLs as plain text or links).
11. **Layout of the repo**: a short list or table: `src/shared/` (the one template: script and stylesheet), `src/sizes/<size>/` (per-size HTML and layout CSS), `build/` (build, zip, budget, preflight, deploy, dev server), `demo/` (the demo page, no banner code), `dev/` (dev-only checks and the backup renderer, not deployed), `backup/` (committed static backup images), `test/`, `docs/` (plan, milestone specs, validator record). Mention `dist/` is generated and not committed (as code text, not a link).
12. **Tone and size:** plain, concrete, no hype, no emojis, at most 200 lines. No `TODO`/`TBD`/`FIXME`/`XXX`. No words `freelance`, `job`, `hiring`, `recruit…`, `applicant`, `applying`, `application for`.

## Behavior (what the tests check)

`test/readme.test.js` (12 tests):

1. `README.md` exists; first line is `# …`; the six headings of decision 1 each appear once, in order.
2. ≤ 200 lines; no emoji (`\p{Extended_Pictographic}`); no hiring words; no placeholder words.
3. `## What it shows` table: first-column names equal `docs/plan.md`'s requirement names in order (7); ≥ 3 columns; no empty cells; ≥ 1 relative link per row.
4. The facts of decision 9 (regexes in the test).
5. `## How to run` mentions each command, `localhost:8080`, `/dev/check.html`, the parameter strings of decision 8 and "demo-only".
6. Every `npm run <name>` anywhere in the README is a key of `package.json` `scripts`.
7. `npm install|i|ci` only on a line saying "not needed"; no `8000`/`8081`.
8. Relative links: decision 10.
9. Validator line vs `docs/validator.md`: decision 4.
10. Live link: decision 3.
11. Cross-browser table: decision 5, and the section mentions reveal/animate, exit/click, clip and phone.
12. No test count; `## What was tested` names `node --test`, fakes and the build; `## What was not tested` names Studio/Campaign Manager and other browsers.

## Design

- Add `README.md` at the repo root. No other file changes except the Status line below.
- `docs/milestones/04-package-and-publish/README.md`: set feature 9's `Status:` to `built` when done. Change nothing else in that file.

## Test plan

- `test/readme.test.js` (added with this spec; plain CommonJS `node:test`, no dependencies). It fails now with "README.md exists at the repo root" for all 12 tests. A throwaway draft README was used to confirm all 12 can pass together.
- Full suite: `npm test` (980 before this feature, 992 after).

## Acceptance criteria

- [ ] `node --test test/readme.test.js` passes (12/12).
- [ ] `npm test` passes, 992 tests, 0 failing; no existing test edited.
- [ ] `git status` shows only `README.md` added and feature 9's Status line changed (plus this spec and the test, from the spec step).
- [ ] Every command in "How to run" that runs offline works as written: `npm test`, `npm run build`, `npm run preflight` (exit 0), `npm run deploy -- --dry-run` only if Wrangler is already available (it calls `npx`; skip and say so if it would download). Do not run `npm run deploy` without `--dry-run`, and do not run `npm run backup` (it rewrites committed images).
- [ ] By eye (rendered Markdown, e.g. `open README.md` in an editor preview): tables render, links resolve, no claim that the validator passed or that any browser but headless Chrome was tested, the live line reads `Live demo: not deployed yet.`
