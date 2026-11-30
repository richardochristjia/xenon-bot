# Dark theme contrast: lift surfaces and borders

Tier M. Approved after a canvas preview (xenon-bot UI handoff artifact, version 63).

## Problem

In dark mode the cards (`--surface #11151B`) blend into the page (`--bg #0E1116`), a 1.03:1 contrast, and borders are too faint to outline them. The fix was approved on the design canvas; the app still uses the old palette.

## Solution

- Apply the approved old→new hex map below to the 5 files, in ONE single pass per file (a regex alternation, case-insensitive, `#` + 6 hex + word boundary). Never chain: `3A4350` is both a key and a target, so a second pass would wrongly turn new `#3A4350` into `#4A5464`.
- Almost every dark colour is a CSS variable in `src/app/globals.css:1-13`; the rest are hard-coded hex in the files listed.
- The light theme is untouched. None of the map's keys appear in the light blocks (`globals.css` `:root[data-theme="light"]`, `home.css` `:root[data-theme="light"] .home-shell`), so the single pass leaves them byte-identical. Confirm with `git diff`.
- Accent, status and agent colours are not in the map and stay as they are (also `#4A1E1E` urgent badge, `#2C4566` electron, `#0F1B33`).

### The map (old → new, uppercase; match case-insensitively, keep `#`)

Surfaces:
`07090C→0D1015` `0A0D11→12161C` `0B0E12→12161D` `0E1116→161A21` `0F1318→141920` `11151B→1E242D` `12171F→1E242D` `131820→1E242D` `101828→1A2436` `151A21→262D38` `161C25→29313D` `171C24→29313D` `161B22→1C2129` `1B2230→2A3342`

Borders:
`1B2028→2B323D` `171C23→29303A` `1E242C→2F3742` `232A33→343C48` `262D37→3A4350` `2A313B→3A4350` `2C343F→3C4553` `343D49→465060` `3A4350→4A5464`

Muted text:
`7D8794→939DAA` `6F7986→9099A7` `4B5563→858F9D` `56657A→66758A` `8B95A3→9CA6B3` `9AA3AF→A8B1BC`

Tinted fills:
`17140E→2A2418` `171410→2A2418` `2A2110→352A14` `2A1515→3F2121` `221F0C→2E2814` `3A1818→442020` `152742→1D3354` `3B1C33→47223D` `2A2245→342B55`

Contrast (WCAG): muted text ≥4.6:1 on page, card, `--control` and selected fills; chip text ≥7:1 on the lifted fills.

## Files

- `src/app/globals.css` — dark token block (lines 1-13): `--bg`, `--rail`, `--surface`, `--surface2`, `--inset`, `--control`, `--border`, `--border-control`, `--muted`, `--faint`, `--amber-bg`, `--run-bg`, `--bad-bg`, `--warn-bg`, `--track-done`, `--track-future`; plus hard-coded hex in `.logo` (:37), `.chip` (:82), `.btn.strong` (:150), `.timeline li i` (:171), `.termwrap` (:185), `.termbar` (:186).
- `src/app/home.css` — dark home vars (lines 2-7: `--home-stage`, `--home-wait`, `--home-host`, `--home-peek`, `--home-accent`). Light overrides at :9-14 unchanged.
- `src/components/Terminal.tsx` — xterm `theme.background` `#07090C → #0D1015` (:15), matching `.termwrap`.
- `src/components/Avatar.tsx` — `TILE` (:23) `#0F1318 → #141920` (badge ring and Neon gap punch-out, matches new `--home-stage`); `zz` colour `#8B95A3` (:111).
- `src/components/ui.tsx` — project chip fills for NHCS_Frontend (`#2A2245`) and Athenix_Frontend (`#3B1C33`) (:6-7); `NEUTRAL` dot and bg (:11).

## Acceptance criteria

1. Every map key is replaced in the 5 files. Check: grep for the map's keys in the 5 files returns 0 hits, except `#3A4350`, which is also a new value.
2. Light theme unchanged. Check: `git diff` shows no change inside `:root[data-theme="light"]` in `globals.css` or inside the light block in `home.css`.
3. `npm run lint` passes.
4. `npm test` passes.
5. `npm run e2e` passes, including the axe WCAG 2 A/AA scans, which include `color-contrast`.
6. manual: on the real server in dark mode, open Agents, Queue, a ticket and a session; cards read as distinct from the page and borders are visible.

## Risks

- Chained replacement (two passes) turns `#3A4350` into `#4A5464` in places it shouldn't: use one pass; criterion 1 and a diff review catch it.
- Hard-coded dark hex used in both themes (`.logo`, `.chip`, `.termbar`, Avatar `TILE`, ui `NEUTRAL`) still leak dark colours into light mode, as today. Out of scope: only values change; converting them to tokens is a follow-up.
- axe could flag a new contrast pair the script didn't check: fix by picking the next lighter text shade from the map's family, not by disabling the rule.
- e2e may need the dev server and Playwright browsers; if it can't run in the environment, report it as not run, not as passed.

## Test plan

- No new tests: value-only change. Existing coverage:
  - `e2e/app.spec.ts` — axe `wcag2a`/`wcag2aa` scans on each page (catches contrast regressions). Run: `npm run e2e`.
  - `tests/*.test.ts` — unit tests, unaffected. Run: `npm test`.
  - Types: `npm run lint`.

## Divergences
- Fix round (review A1): `.chip` text in `globals.css` changed `#AEB7C2` -> `#C2CAD4`, a value outside the hex map, so chip text meets this plan's own >=7:1 target on the lifted `#2F3742` fill (5.93 -> 7.27:1). `.chip` is hard-coded in both themes (see Risks), so light-mode chips get the same change; the light token blocks stay byte-identical.
