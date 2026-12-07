# Vela Air dynamic banner

A feed-driven HTML5 banner for a fictional airline, Vela Air, built the way Google Studio dynamic banners are built. One shared script and stylesheet render three sizes (300x250, 300x600, 728x90) and three markets (London, Berlin, Budapest). A demo page lets you switch between them.

Live demo: [https://dco-demo.mydoremi.workers.dev](https://dco-demo.mydoremi.workers.dev)

The plan is in [docs/plan.md](docs/plan.md). This file maps it to the code, says how to run it, and says what was and was not tested.

## What it shows

| Requirement | How the demo shows it | Where |
|---|---|---|
| Banners across sizes, formats and variations | Three sizes from one template. A size folder holds only its dimensions and layout rules. The build zips each size. | [src/sizes/](src/sizes/), [size.css](src/sizes/300x250/size.css), [build/build.js](build/build.js) |
| Dynamic feed integration and validation | The content comes from a mock feed in the shape Studio generates, read through `dynamicContent`. A row with a missing field or a failing image gets safe defaults instead of a broken banner. Try `?row=broken`. | [feed.js](src/shared/feed.js), [validate.js](src/shared/validate.js), [offer.js](src/shared/offer.js), [row.js](src/shared/row.js) |
| Multiple brands and markets | Three rows (EN, DE, HU) with different copy length, currency format and accented characters. Text fitting shrinks long copy so it does not clip. Each destination has its own SVG scene. | [feed.js](src/shared/feed.js), [fit.js](src/shared/fit.js), [images/](src/shared/images/) |
| Reusable code and templates | One shared script and one shared stylesheet. Each size's `index.html` only loads them. | [src/shared/](src/shared/), [300x250/index.html](src/sizes/300x250/index.html) |
| Google Studio practice | Enabler lifecycle (init, page load, visibility), polite image loading with a timeout, and `Enabler.exitOverride` for the dynamic exit. | [startup.js](src/shared/startup.js), [exit.js](src/shared/exit.js), [preload.js](src/shared/preload.js) |
| Banner specs and platform requirements | A build that writes one zip per size, prints its weight and fails over 150 KB. A preflight checks each zip offline. Static backup images are committed. | [build.js](build/build.js), [zip.js](build/zip.js), [preflight.js](build/preflight.js), [backup/](backup/), [docs/validator.md](docs/validator.md) |
| Layout and animation skill | A short GSAP timeline that starts only when the destination image is ready (or has failed). Layouts per size, with a phone layout on the demo page. | [animate.js](src/shared/animate.js), [banner.css](src/shared/banner.css), [dev/check.html](dev/check.html) |

Facts that matter when reading the table:

- The banner was tested in Enabler's local mode only. It was not uploaded to a Studio account.
- The real Enabler and GSAP load from Google, so the banner needs the network:
  - `https://s0.2mdn.net/ads/studio/Enabler.js`
  - `https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js`
- These two files do not count toward the weight budget.
- The budget is 150 KB per zip, which is 150 000 bytes. A KB is 1000 bytes everywhere. The budget is written once, in the build, and the demo page reads it from the build's manifest.
- In real Studio, the feed's image fields hold absolute, hosted URLs that are not in the zip. Here the scenes ship in the banner folder and count toward the budget.
- The `?row=` parameter and the failing-image option are demo-only code, but they ship in every zip. The failing-image option adds about 0.6 KB compressed to every banner zip.

Google's HTML5 validator has not been run yet. Our own offline `npm run preflight` approximation passes. See [docs/validator.md](docs/validator.md).

## How to run

Node 20 or later (`engines` in `package.json`). There are no dependencies, so `npm install` is not needed.

| Command | What it does |
|---|---|
| `npm test` | Runs the suite with `node --test`. |
| `npm run dev` | Serves the built site at `http://localhost:8080/`. `PORT` overrides the port. |
| `npm run build` | Writes `dist/`: the demo page, one folder and one zip per size, a manifest. Prints each zip's weight and fails over budget. |
| `npm run preflight` | Builds, then runs our offline zip checks. Run it before uploading a zip to Google's validator. |
| `npm run backup` | Re-renders `backup/<size>.png` in headless Chrome. Needs Node 22 or later (global `WebSocket`), Chrome (`CHROME_PATH` or the macOS app) and the network. It rewrites committed images. |
| `npm run live-check -- <url>` | After a deploy, checks the live site in headless Chrome: every page, banner and download, with the real Enabler. Prints a line to paste into this README. Needs Node 22 or later, Chrome (`CHROME_PATH` or the macOS app) and the network. About 2 minutes. |
| `npm run deploy` | Builds, then runs `npx wrangler deploy`. |
| `npm run deploy -- --dry-run` | Same, but checks without uploading. |

Deploying needs a Cloudflare login and is done by hand by the repo owner.

Banner query parameters. These are demo-only: in Studio the ad server picks the row.

- `?row=en`, `?row=de`, `?row=hu` or `?row=broken` on a size folder, for example `/300x250/?row=de`.
- `?image=fail` on a size folder simulates an image that fails to load.

Demo page query keys, for example `/?loc=budapest&size=728x90`:

- `loc=london`, `loc=berlin` or `loc=budapest`
- `size=300x250`, `size=300x600` or `size=728x90`
- `broken=1` shows the broken row
- `image=fail` simulates a failing image

Dev-only combination check: `http://localhost:8080/dev/check.html`. It runs all 12 size and row combinations and reports overflow and other problems. It takes about 2 minutes, and the tab must stay in front. It is not deployed, because `dev/` is not in `dist/`.

## What was tested

- The suite runs with `node --test` and has no dependencies.
- Pure logic: feed validation, row selection, text fitting, offer reading, the weight budget.
- The build: output folders, zips, manifest, the budget failure, hardening, and the preflight.
- The demo page controller, with fakes instead of a browser, and a walk that checks every control is reachable after each click.
- Layout and animation were checked by eye in headless Chrome, one tab at a time, on the built site.
- `dev/check.html` checks all 12 size and row combinations for overflow and problems.
- Live check, 2026-12-07: `npm run live-check` against <https://dco-demo.mydoremi.workers.dev> loaded 13 pages and 6 downloads in headless Chrome with the real Enabler: 0 problems.

## What was not tested

- Upload to a Studio account, or trafficking through Campaign Manager 360. Only Enabler's local mode was used.
- Google's HTML5 validator. The record is [docs/validator.md](docs/validator.md), and it is empty for now.
- Browsers other than headless Chrome: Firefox, Safari, Edge, and the phone browsers. See the check list below.
- Real devices.

## Cross-browser check list

Open the demo page, then each size. Check that the banner reveals and animates after the scene loads, that a click calls the exit (Enabler's local mode logs it in the console), and that no text is clipped. On phones, the phone layout puts the banner above the controls.

| Browser | What to look at | Tested |
|---|---|---|
| Chrome (desktop) | All three sizes, all three markets, the broken row, `?image=fail`. | Yes: headless, via DevTools, by the build agents |
| Firefox | Reveal and animation, text clipping, exit click in the console. | Not tested |
| Safari (macOS) | Reveal and animation, accented characters (ő, ű), exit click. | Not tested |
| Edge | Reveal and animation, text clipping, exit click. | Not tested |
| Safari (iPhone) | Phone layout order, banner reveal, tap on a city and a size. | Not tested |
| Chrome (Android) | Phone layout order, banner reveal, tap on a city and a size. | Not tested |

## Layout of the repo

- `src/shared/`: the one template, script and stylesheet.
- `src/sizes/<size>/`: per-size HTML and layout CSS.
- `build/`: build, zip, budget, preflight, deploy and the dev server.
- `demo/`: the demo page. It holds no banner code.
- `dev/`: dev-only checks and the backup renderer. Not deployed.
- `backup/`: committed static backup images.
- `test/`: the suite.
- `docs/`: the plan, milestone specs and the validator record.
- `dist/`: generated by `npm run build`. Not committed.
