# Milestone 4: Package and publish

Weight budget, spec requirements, backup images, README and a live link. See [plan.md](../../plan.md#4-package-and-publish).

**Milestone done when:** the public link works in a private window, the build passes its weight check, and the README states the test coverage honestly.

**Cut line (from the plan):** drop the validator run (feature 8) first, then the backup images for all but 300x250 (feature 6). Publishing (features 7 and 10) is never cut.

Notes for every feature:
- Milestone 3 already writes the zips and `dist/manifest.js`. This milestone adds the budget failure on top; it does not rebuild the zip step.
- A KB is 1000 bytes everywhere (the demo page shows `19.0 KB`). The budget is 150 KB, so 150 000 bytes. The build and the page must use the same constant.
- The failing-image option adds about 0.6 KB compressed to every zip. The README says so.
- Wrangler's `not_found_handling` stays at its default. Missing files must return 404, or the demo's failing-image option stops failing.
- I never run `wrangler deploy` or push. Feature 10 is by hand, by the user.
- By-eye checks keep the headless-Chrome recipe: one tab at a time, about 13 s per banner.

## 1. Phone layout: banner first
Status: done

On phones (600 px and narrower) the banner shows above the controls, so a tap on a city or size changes something already on screen. Carried over from milestone 3's check.

Done when:
- A CSS test shows that, inside the phone media query, the stage comes before the controls and desktop order is unchanged.
- On the built site at 375x800, the banner's top is within the first screen (the check measured 884 px before; the proposed fix gave 243 px).
- Existing tests, including tab order, still pass.

Depends on: none.

## 2. Reachability check at every click
Status: done

The reachability tests check every control after each click, not only the final state, so a city click that no longer clears the broken row, or Replay changing state, fails a test.

Done when:
- A test fails when a city click stops clearing the broken row.
- A test fails when Replay changes the state.
- The existing reachability tests still pass.

Depends on: none.

## 3. Weight budget check
Status: done

The build reads each zip's size, prints a table of size and bytes, and exits non-zero when any size is over 150 000 bytes.

Done when:
- Tests with a fake over-budget zip show a non-zero exit and a message naming the size and the overage; exactly 150 000 bytes passes.
- Tests show the printed weights match the manifest, and the limit is one shared constant used by the build and the page.
- A real `npm run build` passes and prints three weights.

Depends on: none (builds on milestone 3's zips).

## 4. Build hardening
Status: done

The multi-size build no longer leaves a half-written `dist/` when one size is bad, and skips symlinked size folders as its spec says. Both come from earlier checks.

Done when:
- A test with one bad size shows the build reports every bad size, exits non-zero and leaves no partly written size folders or zips.
- A test shows a symlinked folder under `src/sizes/` is skipped.
- A test shows zip names that differ only by case are rejected.

Depends on: 3.

## 5. Spec metadata: ad.size and 1px border
Status: done

Every size's page has an `ad.size` meta tag matching its dimensions and a 1px border drawn inside the banner's box.

Done when:
- A test shows each built `index.html` has `<meta name="ad.size" content="width=W,height=H">` matching its folder name.
- A test shows the shared stylesheet draws a 1px border without growing the box, so overflow checks still pass.
- The combination check at `/dev/check.html` still reports 12 combinations and 0 problems.

Depends on: none.

## 6. Static backup images
Status: done

A script renders a static backup image per size (the CTA end frame, London row) in headless Chrome, as Studio asks for a separate backup upload. 300x250 comes first; the other two follow if time allows.

Done when:
- A test shows each image exists, has the size's exact dimensions (read from the PNG header) and is under 40 KB.
- The images are not inside the zips and are published with the site, with links from the demo's downloads group.
- By eye, each image shows the CTA frame with the destination scene.

Depends on: 5.

## 7. Wrangler config and one-command publish
Status: done

A `wrangler.jsonc` points static assets at `dist/` with no Worker script, and `npm run deploy` runs the build (with its budget check) and then `wrangler deploy` (`npm run deploy -- --dry-run` checks without uploading). The script is `deploy`, not `publish`, so it is never confused with npm's built-in `npm publish`. Nothing is deployed in this feature.

Done when:
- A test confirms the config names `dist/`, has no `main`, and does not set `not_found_handling` to `single-page-application`.
- A test confirms the deploy script runs the build first and stops if it fails, using a fake runner.
- Wrangler is a dev tool run with `npx`, not added to `dependencies`.

Depends on: 3.

## 8. Google HTML5 validator run
Status: done

Each size's zip is run through Google's HTML5 validator and the result is recorded in the docs. This is the first cut-line item.

Done when:
- The result for each size, with the date and any warnings, is saved in `docs/validator.md`.
- Anything the validator flags that the banner can fix is fixed or written up as known.
- The doc states plainly that this is the standalone validator, not an upload to a Studio account.

Depends on: 5.

## 9. README
Status: done

A root `README.md` maps what the demo shows to the plan's requirements table, and says how to run it and what was and was not tested.

Done when:
- A test shows the README exists and has sections for what it shows, how to run, what was tested, what was not tested and a cross-browser check list.
- The README says: Enabler local mode only, no Studio upload, the real Enabler and GSAP load from Google, the 150 KB budget and the 1000-byte KB, the failing-image option's 0.6 KB, and that image URLs in real Studio would be hosted.
- Every command and link in the README works as written (a test runs the documented `npm` scripts' names against `package.json`).

Depends on: 3, 6, 7, 8 (the validator line may say "not run" if feature 8 is cut).

## 10. Live link check
Status: todo

After you deploy, a headless run against the public URL confirms the page and all three banners work from a clean browser, with the real Enabler.

Done when:
- A script, given a URL, loads the landing page, each of the 9 combinations and the broken row, and reports any console error, 404 or overflow.
- Run against the public link, it reports 0 problems; the result is added to the README.
- You check the link yourself in a private window and on a phone.

Depends on: 7, 9. Needs you to deploy first.
