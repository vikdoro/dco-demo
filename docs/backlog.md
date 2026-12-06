# Backlog

Ideas that came up while planning, parked for a later milestone.

- **No-image fallback look** (any milestone, optional). With no scene the top part of the banner is plain colour behind the route pill and logo. Presentable, but empty; could be restyled under `.no-image`.
- **Image URLs in real Studio** (milestone 4, README). Studio feeds usually hold absolute hosted image URLs that are not in the uploaded zip; here the scene ships inside the banner folder and counts toward the 150 KB budget. Say so in the README.
- **Multi-size build stops at the first bad size** (milestone 4). It leaves earlier sizes written; the zip and weight step should know. Also `build/build.js` follows symlinked folders under `src/sizes/`, although its spec says symlinks are skipped.
- **Animation differences per size** (milestone 2 cut line). Frames build up and nothing leaves the screen; replacing frames would need per-frame layouts.
- **Budget check on top of the zips** (milestone 4). Milestone 3 writes the zips and the weight manifest; milestone 4 only adds the 150 KB failure, the static backup images and the rest.
- **Demo page automation** (later). A headless-browser script that loads every combination and fails on any problem would replace the by-hand runs; out of scope for the demo.
