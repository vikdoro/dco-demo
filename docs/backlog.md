# Backlog

Ideas that came up while planning, parked for a later milestone.

- **Simulated slow image loading** (milestone 3). A demo-only delay option so a reviewer can see the preload and fallback, since the SVG scenes load too fast to notice. The dev server's `IMAGE_DELAY_MS` does not exist on the deployed static site, so this needs a demo-page switch (for example a query parameter that points the banner at a deliberately dead image URL).
- **No-image fallback look** (milestone 2 or 3). With no scene the top part of the banner is plain colour behind the route pill and logo. Presentable, but empty; could be restyled under `.no-image`.
- **Image URLs in real Studio** (milestone 4, README). Studio feeds usually hold absolute hosted image URLs that are not in the uploaded zip; here the scene ships inside the banner folder and counts toward the 150 KB budget. Say so in the README.
- **Multi-size build stops at the first bad size** (milestone 4). It leaves earlier sizes written; the zip and weight step should know. Also `build/build.js` follows symlinked folders under `src/sizes/`, although its spec says symlinks are skipped.
- **Animation differences per size** (milestone 2 cut line). Frames build up and nothing leaves the screen; replacing frames would need per-frame layouts.
