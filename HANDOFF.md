# SF Move HQ — handoff

**Status: v121 · Dec 11 · previous main head a97975b. TRIP COMPLETE AND CLOSED OUT (arrived Sept 11 9:11 AM); Spend has no planned rows; Move close-out applied.** Single-file PWA, `index.html`, no build, no CDN. localStorage key `sfMoveApp_v1`. Sync (Gist + token) lives in `sfMoveSync` only — never in app state or the repo. Exports are never committed (public repo); the canonical final export lives in iCloud. `data/` is ignored.

## This session (v121) — run from a BOARD-REVIEWED prompt (board of Dec 11)
- **Home-type stops are city-level.** A stop with no hotel has no address line, no note and no maps link; its coordinates have at most two decimals and its waypoint sits on the same point (the three points Mile Marker carries). A stop with no maps link draws no maps button; where it has a charger search it draws the plain "Supercharger" button.
- **Hotels draws no confirmation line.** Migration `tripConfRetiredV1` (last in the run) removes the stored leaf that line read. Runs once; a second load is asserted to change no byte.
- **Reference card** holds the Garage code field (typed on device, store-only) and nothing else above the facts.
- **Move checklist copy** revised on six items: `mail`, `jh-key`, `car-insurance`, `car-license`, `car-reg`, `utilities`. The Coalinga stop's note reads its check-in window and "non-refundable".
- **`design/verify/` is ignored, not tracked.** Shots are looked at, never published. Tests still write there with `SHOTS=1`; nothing about where they write changed.
- Footer and Move subtitle read `v121 · Dec 11`. `greek-night.html` was not touched.

## Where things are (index.html, by name)
- Migrations run top to bottom; **new ones go at the END, behind a NEW flag** (`tripConfRetiredV1` is last).
- `PHASES`, `EXTRA` (Reference card), `STOPS`, `WAYPTS`, `CHARGES`, `renderTripStops`, `renderHotelsSec`, `renderMove`, `spendTotals`, `nearestStop`, `locate`.

## Tests
- `test/move-seeds.test.js`, `test/spend.test.js`, `test/trip-time.test.js`, `test/trip-map.test.js` — 72 · 72 · 48 · 176, all green at v121. On the Mac set `NODE_PATH` to a folder with playwright and `CHROMIUM_PATH` to its Chromium; the default path is the cloud box's.
- New at v121: trip-map's "home-type stops" block (the data rule; no long digit run in any seed note; the links drawn on every Trip sub-tab with every night opened; the stored leaf removed) and move-seeds' street-shaped scan of the Reference card and checklist. Markers are letters.
- Retired by the board ruling: the two assertions that expected an address on the Reference card, the typed value's not-in-source check, and a version literal (now the footer's own version). Six mutations were shown red on scratch copies.
- **HARNESS RULE:** never retype a number that also lives in index.html — derive, assert the delta, or assert structure. Locate pins **by id**. `.sec-head .m` also holds the ▼ chevron.

## Rough
- chg-022 now sits on the leg into Mom's (accepted by Chad, as in Mile Marker). `nearestStop` is unchanged for every charge; four mile marks moved by a mile or so; no rendered number changed.
- trip-map's "frames the full route, identical to Reset" failed twice when six test processes ran at once and passes when run alone: timing under load.
- Unverified on device: the page update on the phone, the Garage code field, a sync pull.

## Next
The Pack and Sort catalogue, in its own build. This repo's end state is decided in its own session.
