# 2. Reachability check at every click

Status: done

## Goal

Milestone 3 feature 10's reachability tests search for every state with a breadth-first walk over the real buttons, but they check the page only after the shortest click path to each state. A click that does the wrong thing along the way goes unseen, as long as some other path still reaches every state. This feature makes the walk check the page after every click of every control from every reachable state, so a city click that no longer clears the broken row, or a Replay that changes the state, fails the reachability tests themselves.

What gets through today (checked on 2026-12-07 by applying each mutant below to `demo/demo.js` and running the suite):

| Mutant | 4 reachability tests | Whole suite (799) |
|---|---|---|
| A city click no longer clears the broken row | pass | 5 fail (other controller tests) |
| Replay resets the image option (via `setState`) | pass | **pass** |
| Replay silently turns the broken row off | pass | **pass** |
| A replay in place resets the image option | pass | **pass** |
| A city click also resets the image option (feature 10's own example) | pass | 2 fail |

Feature 10's spec says its own mutant made two of its tests fail. That is wrong: it fails two *other* tests in `test/demo.test.js`, and all four reachability tests pass on it.

## Non-goals

- Any change to `demo/`, `src/`, `build/`, `dev/`. If the walk finds a real defect in today's controller, stop and report it.
- New states or controls, or changing what a click means. The walk checks the current behaviour, which is written down in "Click meanings" below.
- The HTTP and banner-URL reachability tests (tests 3 and 4 of feature 10) don't change.
- A browser driver. Everything stays on the fake page in `test/demo.test.js`.

## Behavior

### Click meanings (the oracle)

For a page in state `S` and a click on one rendered control, the expected next state `N` is:

| Control | `N` |
|---|---|
| a button in `#location-switch` labelled `L` | `S` with `location` = the key of the `Demo.LOCATIONS` entry labelled `L`, and `broken: false` |
| the `#row-switch` button (`Demo.BROKEN_LABEL`) | `S` with `broken` flipped |
| a button in `#image-switch` labelled `L` | `S` with `image` = the key of the `Demo.IMAGE_MODES` entry labelled `L` |
| a button in `#size-switch` labelled `L` | `S` with `size: L` (`L` must be one of `sizes`) |
| `#replay-button` | `S`, unchanged |

Any other control, or a label not in those tables, fails the walk. The tables are read from the page's own `Demo` (the one the page was opened with).

"The URL changed" means `Demo.bannerUrl(N, sizes) !== Demo.bannerUrl(S, sizes)`.

### The walk: `walkEveryClick({ open, sizes, ready })`

A new CommonJS module, `test/reachability-walk.js`, exports `walkEveryClick`. It uses only `node:assert/strict` and the page object `open` returns.

Inputs:
- `open(search)`: returns a fresh page opened at `PAGE_URL + search` with a started controller, shaped like `start()` in `test/demo.test.js`: `{ Demo, controller, sizes, doc, location, history, loads }`. The walk calls it only with `''` (the landing page).
- `sizes`: the built size names.
- `ready` (default `false`): `false` means banner iframes have no window, so every replay reloads in a fresh iframe. `true` means every loaded banner is a same-origin window from `bannerWindow(true)` (its `Banner.replay()` returns `true` and counts `replays`), so a replay happens in place.

Walk:
1. Open the landing page. Its `controller.getState()` is the first state, with path `[]`.
2. Take states in the order they were found (breadth first). For each state `S` with path `P`, list its controls on a page reached by `P`: every `BUTTON` child of `#location-switch`, `#row-switch`, `#image-switch` and `#size-switch` in that order, as `[id, trimmed textContent]`, then `['replay-button', null]`. This is the same shape and order as the existing `clickTargets`.
3. For each control `T`, in that order: open a fresh landing page, click `P` in order, snapshot the page, click `T` once (`element.click()`), then run the checks below. If the state after the click is new, record it with path `P + [T]` and queue it.
4. Return `{ states, clicks }`. `states` is a `Map` from `JSON.stringify([location, size, broken, image])` to `{ state, path }` (states as plain objects, path as `[id, label]` steps). `clicks` is the number of checked clicks (36 × 10 = 360 today).

Checks after every click, in this order:
1. **State:** `controller.getState()` deep-equals `N`. The failure message contains `the state after the click`.
2. **The banner iframe:** exactly one `IFRAME` in the page. Its `src` attribute is `Demo.bannerUrl(N, sizes)`, its width and height are `Demo.sizeDimensions(N.size)`, its class is `banner-frame`, its parent is `.banner-fit` and its grandparent is `.stage`.
3. **Loads:**
   - URL changed: exactly one new entry in `loads`, which is the new URL, in a new iframe (not the one before the click).
   - URL unchanged, `ready: false`: exactly one new load of the same URL, in a new iframe.
   - URL unchanged, `ready: true`: no new load, the same iframe, and the `replays` count of its window went up by exactly 1.
4. **Address:** `location.search === Demo.stateToSearch(N, sizes)`, and `Demo.parseState(location.search, sizes)` gives `N` back. If the URL changed, there is exactly one new `history.calls` entry, `{ method: 'replaceState', state: null, title: '', url: location.pathname + stateToSearch }`. If not, there are none. `history.length` stays 1.
5. **Pressed buttons:** exactly these have `aria-pressed="true"` and all other switch buttons have `"false"`: the city of `N` (none when `N.broken`), the Broken row button only when `N.broken`, the image mode of `N`, and the size of `N`.
6. **Status:** `#demo-status` text is `Showing <describeState(N)>` if the URL changed, `Replaying <describeState(N)>` if not.
7. **Controls:** the list of controls (step 2's shape) is the same after the click as before it.

Failure: the walk stops at the first failed check and throws a `node:assert` `AssertionError` (`err.code === 'ERR_ASSERTION'`). Its message starts with `from <stateKey(S)>, click "<label>": `, where `<label>` is the control's trimmed text (`Replay` for the replay button). Errors that aren't assertions, such as a click that throws, propagate unchanged.

### The existing tests

`reachableStates(sizes)` in `test/demo.test.js` now returns `walkEveryClick({ open: (search) => start(search, { sizes }), sizes }).states`. Feature 10's first two reachability tests therefore run the every-click walk (no-window mode) and keep their own assertions unchanged.

## Design

- **`test/reachability-walk.js`** (new; the executor writes it). It is a support module like `test/read-zip.js`, and `node --test` also loads it as a test file, so it must define no tests and have no side effects at load. It finds elements with the page's DOM shape (`getElementById`, `children`, `childNodes`, `tagName`, `textContent`, `getAttribute`, `parentNode`, `click()`, `contentWindow`) and keeps its own small helpers. It does not import `test/demo.test.js`. Reason: one place holds the check, and the tests can run it against mutated controllers.
- **Already changed in `test/demo.test.js`** by the spec step (the executor doesn't edit these):
  - `load(globals, source)` takes an optional source text.
  - `start(search, { sizes, source, ready })` passes `source` to `load` and `ready` to `fakePage`.
  - `fakePage(url, { ready })` sets `doc.readyBanners`, and `FakeFrame.load()` then gives each loaded frame a fresh `bannerWindow(true)`, because each load is a new document.
  - `walker()` requires the module lazily, so that until it exists only the reachability tests fail.
  - `reachableStates` delegates to the walk.
  - New: `mutantSource`, `MUTANTS`, `walkWith`, `CONTROLS_PER_STATE`, and three tests.
- **The oracle is hand-written on purpose.** Feature 10 avoided a click model, and that gap is why bugs got through. The model is five rows, read from `Demo`'s own tables.
- **Two modes.** With no window, every replay reloads, so a bug only on the replay-in-place branch (mutant 4) can't be seen. With `ready: true` it can. Both modes must find the same states and paths.
- **Speed:** each checked click replays its path on a fresh fake page: 2 modes × 360 clicks, plus the mutant runs, which stop early. The reference run took under 1 s for the whole file.

## Test plan

All tests are in `test/demo.test.js`, in the section "reachability at every click (milestone 4, feature 2)", plus the two existing reachability tests that now go through the walk.

| Behavior | Test |
|---|---|
| 36 states, 360 checked clicks, shortest paths, same result in both modes | `reachability: every control is clicked from every state and the page is checked after each click` |
| Each mutant in `MUTANTS` makes the walk throw an `AssertionError` naming the from-state and the click, in the modes listed in its `caughtBy`. Mutant 4 does **not** throw with `ready: false` | `reachability: the walk fails on each mutant the shortest-path check let through, naming the state and the click` |
| The state check runs first and says `the state after the click` | `reachability: the walk reports which check failed after the click` |
| Existing walk tests, now with every-click checks | `reachability: real clicks from the landing page reach all 36 states, …` and `reachability: after the shortest clicks to each state, …` |

The mutants are exact one-place text replacements in `demo/demo.js`. `mutantSource` asserts each one's text occurs exactly once, so a change to `demo.js` that makes a mutant stale fails loudly.

Today, 5 tests fail with `Cannot find module './reachability-walk.js'`. The other 797 pass (802 in all). Once the module exists the count is 803, because `node --test` also loads `test/reachability-walk.js` as a test file with no tests and counts it as one passing test (as it does for `test/read-zip.js`).

## Acceptance criteria

- [ ] `npm test` passes: 803 tests, 0 failures, with no test edited.
- [ ] `git diff --stat` shows a new `test/reachability-walk.js` only, plus this spec, the README status line and `test/demo.test.js` from the spec step. No change to `demo/`, `src/`, `build/` or `dev/`.
- [ ] Each mutant applied by hand to `demo/demo.js` makes `node --test --test-name-pattern='^reachability' test/demo.test.js` fail (for mutants 1, 2, 3 and 5 the first two reachability tests also fail with an every-click message; mutant 4 is caught only by the two new walk tests, because the first two run the no-window mode, where a replay in place never happens). Revert `demo/demo.js` afterwards and check `git status` shows it clean.
- [ ] `test/reachability-walk.js` defines no tests and needs nothing beyond `node:assert/strict`.

## Open questions

1. **Whether Replay should keep the address as it is.** Today Replay and a click on an already-pressed button never write the address or the history. The walk pins that down. If a later feature wants Replay to also re-sync the address, check 4 changes.
2. **Feature 10's spec has a wrong statement** (that its mutant failed two reachability tests). This feature doesn't edit that spec. Recommendation: add a one-line correction note there when this feature is checked.
