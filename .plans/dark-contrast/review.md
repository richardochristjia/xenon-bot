# Correctness review: dark-contrast (HEAD 3852437, base d80a943)

Sources: `context-pack.md` (diff, files, "do not re-derive"), `plan.md` (map, criteria). Scripts and outputs in the scratchpad: `chk.js`, `contrast.js`, `c2.js` to `c6.js` under `/private/tmp/claude-501/-Users-167560-KEVIN-Development-CLI-xenon-bot/e922fab0-3be2-46f5-85f3-235c404ed399/scratchpad/`. `npm run e2e` was not run (port 4600 held).

## Act on

### A1. `.chip` default text misses the plan's "chip text >= 7:1 on the lifted fills" (low severity, still WCAG AA)
- `globals.css:82` lifted the `.chip` fill `#1E242C -> #2F3742` but the text stays `#AEB7C2` (plan/context-pack list it as "not in the map, left as is").
- Proof (`c4.js`): `#AEB7C2` on `#2F3742` = **5.93:1**, was 7.70:1. Used by `.chip idle` (ui.tsx:74), the generic chip. Every other chip variant stays >= 7 (working 7.00, waiting 8.75, failed 8.56, project chips 7.26 / 7.40, NEUTRAL 7.27).
- Fix: `.chip { color: #C2CAD4 }` (the existing `--text2` value) gives 7.27:1 on `#2F3742`. One value, one line. (`.chip` is also used in light mode with the same dark fill, so no light regression either way.)
- Not critical: AA (4.5) still passes, no axe failure expected.

## Consider

### C1. Unmapped tinted borders and the gate ring now have LOWER contrast against the lifted fills (goal was "borders visible")
Proof (`c5.js`, old -> new):
- `--gate-ring #6B5423` on `--track-future`: 1.93 -> **1.39** (the review-gate marker, `.track i.future.gate`, globals.css:79, is nearly flat).
- `--bad-border` vs `--bad-bg`: 1.43 -> 1.20; vs surface 1.52 -> 1.29.
- `--amber-border` vs `--amber-bg`: 1.85 -> 1.64; vs surface 2.14 -> 1.82.
- `--warn-border` vs `--warn-bg`: 1.72 -> 1.52; vs surface 1.90 -> 1.62.
Cause: those border tokens are not in the approved map, but the fills and the surfaces they sit on were lifted. The map was approved on a canvas, so this is a design call. If wanted, lift each by roughly the same step (e.g. gate-ring toward `#8A6E30`) or accept.

### C2. `zz` colour edit lowers light-mode contrast (decorative)
`Avatar.tsx:111` is inline and applies in both themes. On the light stage `#F9F8F5`: `#8B95A3` 2.86:1 -> `#9CA6B3` **2.32:1** (`c6.js`). The element is `aria-hidden` (Avatar.tsx:94) and animated, so it is decorative and axe will not scan it; e2e has no theme switch. Same family: `NEUTRAL` dot on a white surface 3.03 -> 2.47. Fix, if wanted: read the colour from a token or set it per theme.

## Noted

- N1. Map applied exactly. Re-applying the plan's map in ONE pass to the base version of each of the 5 files reproduces HEAD byte for byte (hex case-insensitive) in all 5 files (`chk.js`: "MATCH single-pass expected" x5). No hex outside the map was touched; `#3A4350` is the only key that is also a target, and the remaining `#3A4350` hits only the new `--track-future` (globals.css:10); `.timeline li i` correctly became `#4A5464`. Grep for all other keys over `src/`: 0 hits. Also 0 hits outside `src/` in code, except `docs/design/design-reference/*.dc.html` and `.lavish/*` (design reference and plan artefacts, out of scope).
- N2. Light theme token blocks unchanged: `git diff d80a943 HEAD` has no change inside `:root[data-theme="light"]` (globals.css:14-22; the only `data-theme` hit in the diff is the dark selector's context line) or inside the light `.home-shell` block (home.css:9-15, all five vars still overridden). Caveat, pre-existing leak: hard-coded dark hex (`.logo`, `.chip`, `.termwrap`, `.termbar`, Avatar `TILE`, `NEUTRAL`, `.timeline li i`, xterm) render in light mode too, so their new values do change light-mode pixels (see C2). Plan marks this out of scope.
- N3. Surfaces and borders improve everywhere, but modestly (`contrast.js`): bg/surface 1.03 -> 1.12, bg/surface2 1.08 -> 1.26, surface/border 1.17 -> 1.30, bg/border 1.21 -> 1.45, surface/control 1.15 -> 1.23, termwrap vs surface 1.22. Card to page is still only 1.12:1 (outlined by the 1.45 border); no value regressed except as in C1, and the plan has no numeric target for card-to-page.
- N4. Text AA: nothing that passed AA before drops below 4.5 (`contrast.js` flagged none "DROPS BELOW AA"). Lowest new pairs: `--muted` on `--control` 5.16, on `.chip`/`--border` 4.88 (>= plan's 4.6); `--faint` on `--control` 4.63, on `.chip` 4.38 (was 4.29, improved; `--faint` is only used in `.timeline li`, globals.css:170, on page/card, never on a chip). `--faint` on `--ok-bg` 4.47 (was 3.37, improved, unused combo). Home fills (`wait/host/peek/stage/off`) and selected fills: muted >= 6.06, faint >= 5.44 (`c3.js`). Termbar `#939DAA` on `#0D1015` 6.94; xterm fg 12.36; `.btn.strong` text 14.45.
- N5. Some contrast drops with a lifted background, all far above thresholds: `--run-text` on `--run-bg` 8.26 -> 7.00, link on `.chip` 8.61 -> 6.63, `.chip` text on `--surface2` 8.62 -> 6.83.
- N6. `--home-stage #141920` is now slightly DARKER than page `--bg #161A21` (1.01:1, was 1.01 with stage lighter). The stage is defined by its border (`--border` 1.45 vs bg) and by the lighter card fills inside it (stage vs surface 1.13, was 1.02). Looks intentional (TILE matches stage). Off-hex (`--inset`) vs stage 1.03, was 1.04.
- N7. `--track-done` vs `--track-future` separation dipped 2.34 -> 2.13 while each versus the card improved (done 3.33, future 1.56 vs 1.32). Not an AA matter.
- N8. `.chip` fill `#2F3742` equals `--border`, so a chip on a `--control`-filled selected row (1.1:1) loses its pill shape. Same as before; not a regression.
- N9. Unverified here: `npm run e2e` (axe `color-contrast`) was not run (port 4600 held); the contrast numbers above predict no new axe failure, but that is a computation, not an axe run. Manual criterion 6 not done.

## Dismissed

- D1. "Chained replacement hit a new value": checked, none. The only key-equals-target is `#3A4350`, and the single-pass re-application (N1) matches HEAD exactly.
- D2. "A map key also appears in a light block": none. Light blocks contain no map key (diff shows no light lines changed).
- D3. "Map keys unused in the files": `161C25`, `171C24`, `161B22`, `1B2028`, `171C23`, `232A33`, `2A313B`, `343D49`, `6F7986`, `4B5563`, `9AA3AF`, `171410`, `3A1818` have no hit in these 5 files at base; harmless, no action.

Counts: Act on 1 (low, none critical), Consider 2, Noted 9, Dismissed 3.

## Falsify

Rerun (node, WCAG relative luminance): `#AEB7C2` on `#2F3742` = 5.93:1; `#C2CAD4` on `#2F3742` = 7.27:1. Plan.md:30 says "chip text >=7:1 on the lifted fills". Gate ring `#6B5423` on `#3A4350` = 1.39:1. `zz` on light stage `#F9F8F5`: 2.86 -> 2.32.

fix: A1 `.chip` default text is 5.93:1, below the plan's >=7:1 chip target (review A1). Reproduced. Hit by every `Idle` session chip (ui.tsx:74, `.chip idle` has no override, globals.css:82-87); `ended` is transparent so it sits on page/card and is unaffected. Harm is looks only (still passes AA 4.5), but it breaks a written plan criterion and the cost is one value in an existing declaration, no new rule. Proof test: contrast of the declared pair, 5.93 now, 7.27 after (the `contrast.js`/`c4.js` check in the scratchpad; no unit test covers CSS).
leave open: C1 tinted borders and `--gate-ring` lost contrast against the lifted fills (review C1). Reproduced (gate ring 1.93 -> 1.39), but it is looks only, the tokens are outside the approved map, and any fix means picking new design values (a new decision, not a mechanical one). One line in the PR.
leave open: C2 `zz` and `NEUTRAL` dot lose contrast on the light theme (review C2). Reproduced (2.86 -> 2.32), but `zz` is aria-hidden and decorative, axe does not scan it, and the cause is the pre-existing dark-hex-in-both-themes leak that the plan marks out of scope. Token conversion is the follow-up. One line in the PR.

### For the fixer
- `src/app/globals.css:82`, `.chip` rule: `color: #AEB7C2` -> `color: #C2CAD4`.
  - Applied. Note: `.chip` is unscoped and the light block sets no chip colour, so light mode draws the same dark pill (`#2F3742`, hard-coded, changed for both themes in 3852437). The fix therefore lands in both themes and lifts both from 5.93:1 to 7.27:1.
  - Not made: dark-only scoping (`:root[data-theme="dark"] .chip`) needs a new rule. `var(--text2)` rejected: light `--text2` `#3A3D44` on `#2F3742` is 1.11:1. Token conversion stays in the existing hard-coded-hex follow-up.

### For the user
- None.

### For the PR's open findings
- Tinted borders (`--bad-border`, `--amber-border`, `--warn-border`) and `--gate-ring` have lower contrast against the lifted fills (gate ring 1.39:1); not in the approved map, needs design values.
- `zz` colour (Avatar.tsx:111) and `NEUTRAL` dot are slightly lower contrast on the light theme (2.32:1 for `zz`); decorative, part of the hard-coded-hex follow-up.

### Dismissed
- None.
