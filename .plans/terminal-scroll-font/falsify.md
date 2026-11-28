# Falsify: terminal-scroll-font (review-correctness.md)

Repro: copy of the repo (src identical to branch HEAD 57f0d8e) in the session scratchpad, fixture server on port 4778, Playwright probes at 1440x900, 1366x768, 1280x720 (and 1600x1000, 1536x864 for the clip). Port 4600 untouched. Candidate fixes were tried in the copy only; the repo is unchanged.

## Rulings (worst harm first)

1. fix: page still scrolls when `.tside` is taller than `.panes` (correctness review, finding 1). Reproduced: S10 at 1440x900 FRONTENDWO-17 scrollHeight 1018 vs 900 (aside 172-986, panes 172-868); 1366x768 and 1280x720 scroll for -13 and -17 too (862 / 1018). Who hits it: every session with a review card or PR rows (the "waiting on you" ones) at 1440x900, every session at 1366x768 and smaller. Harm: looks/usability (page scrolls although the terminal fits), not data. It contradicts plan.md Solution line 17 ("does not scroll at 1440x900"), and the shipped e2e only covers -13, the one ticket without a review card. Smallest fix: one declaration group on the existing rule `src/app/globals.css:207`: `.sessgrid .tside { flex: 0 0 340px; max-height: calc(100dvh - 204px); overflow-y: auto; }`. Tried in the copy: scrollHeight == innerHeight for -13 and -17 at all three sizes; aside bottom == panes bottom. Test that fails without it: in `e2e/app.spec.ts` "Sessions page fits", after the -13 checks, `await page.goto("/sessions/FRONTENDWO-17")`, wait for `.tside`, assert `noScroll()` (fails now, +118px). Tradeoff, say it in the PR: the sidebar becomes its own scroll area when it does not fit, so PR and write-back rows can sit below its fold on windows <= 768px high; and the 204px now appears twice (drift risk).
2. leave open: last terminal row clipped by up to ~4px at some heights (review finding 2). Reproduced: `.xterm-screen` bottom minus `.termwrap` inner bottom = +4.3px at 1366x768, +0.3px at 1440x900/1600x1000, -3.7px at 1536x864; 1280x720 varied between runs (0.3 and +3px, depends on when the fit ran). Cause confirmed: `.term` is border-box with `padding: 8px 12px`, FitAddon subtracts only the xterm element's own padding, so rows come from the full `.term` height. Pre-existing (padding rule not touched by this commit). Harm: looks, at most half a row of the footer line. A one-line CSS move works (`.term {flex:1;min-height:0}` and `.term .xterm {height:100%;padding:8px 12px}`; in the copy overflow went to -11.7px or less at all five sizes) but it moves the scrollbar and was not checked visually. Not worth a change in this round.
3. leave open: failed-session / S4 / S7 / S8 banners push the page +40..+53px (review finding 3). Already accepted in plan.md Risks and risks.md; the fix for ruling 1 does not touch it. Not re-measured.

## For the fixer
- Ruling 1 (CSS declaration + e2e assertion above). Nothing else.

## For the user's call
- None required. Optional: if a nested scroll in the sidebar is not wanted, the alternative is to accept page scroll and reword plan AC2 to "no page scroll when the sidebar fits"; ruling 1 picks the fix because plan.md Solution states the goal without that condition.

## For the PR's open findings
- Last terminal row can be clipped by up to ~4px at some window heights (FitAddon ignores `.term` padding; pre-existing).
- Banner states (failed session, S4/S7/S8) still add 40-53px of page scroll at 1440x900 (accepted risk).

## Dismissed
- None.

## Not checked
- Streaming inline-renderer behavior and resize redraw (unproven in the review, manual checks remain open); axe on the new scrollable sidebar (it contains focusable links/buttons, so the scrollable-region rule should pass, not run).
