# DCO banner demo: project plan

A portfolio demo for a freelance HTML5 / DCO banner production role. It shows one feed-driven banner template, built to Google Studio conventions, rendering in several sizes and markets from the same code.

**Deadline:** published and linked in an application on Monday 7 December 2026, in the morning. The total build budget is about seven hours, so every milestone has a time box and a cut line.

## What the demo has to show

These come from the role's requirements. Each one should be visible in the finished demo without reading the code.

| Requirement | How the demo shows it |
|---|---|
| Banners across sizes, formats and variations | Three sizes (300x250, 728x90, 300x600) from one template |
| Dynamic feed integration and validation | Content comes from a mock feed in the shape Studio generates; bad rows are handled, not rendered broken |
| Multiple brands and markets | Three market rows (EN, DE, HU) with different copy length, currency and characters |
| Reusable code and templates | One shared script and stylesheet; a size differs only in its dimensions and layout rules |
| Google Studio practice | Enabler lifecycle, polite loading, `Enabler.exitOverride` for the dynamic exit |
| Banner specs and platform requirements | A build that zips each size, reports its weight and fails over budget |
| Layout and animation skill | A short GSAP timeline that starts only when the dynamic image is ready |

## Decisions

- **No framework, no bundler, no runtime npm dependencies.** Plain HTML, CSS and JavaScript, as a banner would ship. Node is used only for the build script and tests (`node --test`), and Wrangler only for deploying.
- **Enabler and GSAP load from Google's hosted copies.** They do not count toward the weight budget. The exact GSAP URL must be confirmed to load before it is used.
- **The feed mirrors Studio's generated code**: `devDynamicContent.<Feed_Name>[0].<Field>`, with URL fields as objects holding `Url`, passed to `Enabler.setDevDynamicContent`. The banner reads `dynamicContent`, never the mock directly.
- **A query parameter picks the feed row in the demo only.** In Studio the ad server picks the row; the parameter stands in for that and is documented as such.
- **The banner and the demo page are separate.** Each size builds to a self-contained folder that could be zipped and uploaded. The demo page loads those folders in an iframe and holds no banner code.
- **Logic that can be tested without a browser is kept apart from DOM code**: feed validation, row selection, the weight check. Layout and animation are checked by eye.
- **The brand is a fictional airline, "Vela Air", advertising fares.** Each feed row is an offer for one audience: an origin city, a destination, a price in that market's language and currency. It stands for the personalised-offer case, where the ad server picks the row from the viewer's location.
- **Feed fields:** `Origin_City`, `Destination_City`, `Headline`, `Price_Text`, `Travel_Period`, `CTA`, `Destination_Image`, `Background_Color`, `Exit_URL`, and an optional `Badge`. `Price_Text` arrives already formatted ("19 990 Ft-tól", "ab 49 €"), as a sheet owner would write it; the template does not format currency.
- **Destination images are self-made SVG scenes**, one per destination. No licensed photos. They are small enough that slow loading has to be simulated to show the preload behaviour.
- **Hungarian needs `ő` and `ű`.** Whatever font is used must include them, and a font file counts toward the weight budget.
- **Hosted on Cloudflare as a static-assets Worker, deployed with Wrangler.** The build writes the whole site (demo page, one folder per size, the zips) to `dist/`, and `wrangler deploy` uploads that folder. There is no Worker script and no CI; `dist/` is not committed.
- **Weight budget: 150 KB per size**, zipped, excluding the Google-hosted libraries.

## Out of scope

- Uploading to a real Studio account or trafficking through Campaign Manager 360. The README says the demo was tested against Enabler's local mode only.
- A Figma or PSD source file.
- Other ad servers, video, rich media expansion, analytics.
- More than three sizes or three markets.

## Milestones

### 1. Core template

One size (300x250) and one feed row (EN), working end to end.

- Enabler lifecycle: wait for init, page load and visibility before starting.
- Mock feed in Studio's shape; route, headline, price, travel period, CTA, destination image, background colour and exit URL bound into the DOM.
- Whole-banner click calls `Enabler.exitOverride` with the feed's exit URL.
- Image preload with a timeout and a fallback, then a three-frame GSAP timeline under 15 seconds.
- A minimal build that produces the self-contained 300x250 folder.

**Done when:** the built 300x250 renders the EN row from the feed, animates after the image loads, and a click logs the exit in Enabler's local mode.
**Time box:** 2 hours.

### 2. Sizes and markets

The same template in three sizes and three markets.

- 728x90 and 300x600 layouts added without forking the script.
- Three offers, each with its own destination scene: London to Rome (EN), Berlin to Barcelona (DE), Budapest to Lisbon (HU). DE is the long-copy case; HU covers accented characters and a different price format.
- The optional `Badge` ("Last seats") is shown only when the row has one.
- Text fitting so long copy shrinks within limits and never overflows or clips.
- Feed validation: a row with a missing field or a failing image URL falls back to safe defaults.

**Done when:** all nine size and market combinations render with no overflow, and a deliberately broken row still produces a presentable banner.
**Time box:** 2 hours.
**Cut line:** drop 300x600 first, then animation differences between sizes.

### 3. Demo page

The page a reviewer opens. It has to make the point in ten seconds.

- A "viewer location" switch (London, Berlin, Budapest) and a size switch that reload the banner in its iframe, plus a replay button. Labelling the switch by location, not language, is what makes the personalisation visible.
- The current feed row shown beside the banner as a table, as it would look in a sheet.
- A "broken row" option that shows the fallback behaviour.
- Each size's zipped weight and a download link for its zip.

**Done when:** every combination is reachable in two clicks from the landing page, on desktop and on a phone.
**Time box:** 1.5 hours.
**Cut line:** drop the download links, then the phone layout.

### 4. Package and publish

- Build script zips each size, prints its weight and exits non-zero over 150 KB.
- A static backup image per size.
- `ad.size` meta tag and a 1px border on every size; a run through Google's HTML5 validator, with the result recorded.
- README: what the demo shows, mapped to the requirements table above; how to run it; what was and was not tested; a short cross-browser check list.
- A Wrangler config pointing at `dist/`, one command that builds and deploys, and the public link checked from a clean browser.

**Done when:** the public link works in a private window, the build passes its weight check, and the README states the test coverage honestly.
**Time box:** 1.5 hours.
**Cut line:** drop the validator run, then the backup images for all but 300x250. Publishing is never cut: a live link with two sizes beats three sizes that nobody can open.

## Open questions

1. The font. Default: the system font stack, which costs no weight and covers Hungarian.
2. Whether the README names the company and role, or stays a general portfolio piece. Default: general, with the role named in the application message instead.
