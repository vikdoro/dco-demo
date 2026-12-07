# Backlog

Ideas that came up while planning, parked for a later milestone.

- **No-image fallback look** (any milestone, optional). With no scene the top part of the banner is plain colour behind the route pill and logo. Presentable, but empty; could be restyled under `.no-image`.
- **Image URLs in real Studio** (milestone 4, README). Studio feeds usually hold absolute hosted image URLs that are not in the uploaded zip; here the scene ships inside the banner folder and counts toward the 150 KB budget. Say so in the README.
- **Multi-size build stops at the first bad size** (milestone 4). It leaves earlier sizes written; the zip and weight step should know. Also `build/build.js` follows symlinked folders under `src/sizes/`, although its spec says symlinks are skipped.
- **Animation differences per size** (milestone 2 cut line). Frames build up and nothing leaves the screen; replacing frames would need per-frame layouts.
- **Budget check on top of the zips** (milestone 4). Milestone 3 writes the zips and the weight manifest; milestone 4 only adds the 150 KB failure, the static backup images and the rest.
- **Demo page automation** (later). A headless-browser script that loads every combination and fails on any problem would replace the by-hand runs; out of scope for the demo.
- **Slow image simulation** (later). Milestone 3 feature 6 dropped it: an unroutable address (TEST-NET-1) hangs only on some networks, and a service worker that delays one URL is too much for a 3 s delay. If it comes back, it's one entry in `Banner.SIMULATED_IMAGES` and one in `Demo.IMAGE_MODES`.
- **Wrangler 404s** (milestone 4). The demo's failing-image option relies on a missing asset returning 404. Leave `not_found_handling` at its default; never `single-page-application`.
- **Buttons 36 px tall between 600 and 900 px; 728x90 text tiny on phones** (later, optional). Found in milestone 3's checks; not blocking.
- **Hostile-getter and `__proto__` edge cases** (later). `demo/demo.js` `rowTable` and `src/shared/row.js` mishandle them; the feed is our own mock.
- **Feed note repeats the header sentence** (later, copy). `demo/index.html:51`.
