# Google HTML5 validator

Status: not run yet

This is Google's standalone HTML5 validator, not an upload to a Studio account. It is a web page at https://h5validator.appspot.com/dcm/asset: you upload a zip and read its report. It has no CLI or API, so the upload and the results below are filled in by hand.

## Before uploading

1. Run `npm run preflight`. It builds the site, then checks each zip in `dist/zips/` against the rules we expect the validator to care about. Wait for it to pass (exit 0, "Preflight passed for 3 zips.").
2. The preflight is our own approximation, not Google's validator. A pass does not mean the validator will agree.

## How to upload

1. Open https://h5validator.appspot.com/dcm/asset in a browser.
2. Choose or drop `dist/zips/300x250.zip`.
3. Wait for the report.
4. Copy the overall verdict and each warning or error into the table below, and note the zip's size in bytes, today's date and who ran it.
5. Repeat for `dist/zips/300x600.zip` and `dist/zips/728x90.zip`.

The page's wording and layout can change, so copy what the page actually says. When the last row is filled, delete the `Status: not run yet` line at the top.

## Results

| Size | Zip bytes | Date | Verdict | Warnings | Run by |
|---|---|---|---|---|---|
| 300x250 |  |  |  |  |  |
| 300x600 |  |  |  |  |  |
| 728x90 |  |  |  |  |  |

## Known flags

What the validator might mention, and why it is fine for this demo:

- The Enabler and GSAP load from Google's CDN (`s0.2mdn.net`), not from the zip.
- `images/paris.svg` is referenced from `feed.js` but missing on purpose: it is the demo's broken row.
- `images/simulated-failure.svg` is referenced from `row.js` but never exists: it is the failing-image option.
- `feed.js` holds the local mock feed (`devDynamicContent`). In real Studio, the dynamic feed replaces it.
