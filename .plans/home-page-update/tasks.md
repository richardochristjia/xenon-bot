# Agents Home update tasks

## Frame and stage
- [x] Capture or record representative committed-base fixture evidence before modifying Home.
- [x] Scope viewport lock, split sizing and narrow/short page-scroll fallback to Home; preserve header, rail, banners and overlays.
- [x] Fit cells, nodes and sparks to the available canvas, scale content and center avatar glow; retain phone roster, keyboard focus and reduced motion.
- [x] Put legend/meter or read-only peek in the fixed desktop footer; keep existing action links and shortcuts.

## Tabbed ticket panel
- [x] Add accessible Plane tickets and Needs you tabs, live counts, session persistence, and active-panel scroll reset without losing draft/filter state.
- [x] Update Needs you summary; keep existing priority order, cards and action links.
- [x] Keep `n` advancing requests from either tab without changing its current guards or selecting an empty panel.

## Ticket rows
- [x] Rename filters while preserving membership, counts, keyboard use and one-line layout.
- [x] Move wrapped title and age to top, order metadata and footer, show owner name beside avatar and remove Home excerpts.
- [x] Preserve missing-date and empty/sync/blocked states, creation order, unseen tracking, links and draft actions.

## Verify and record
- [x] Update current fixture regressions and add desktop geometry, scroll isolation, tab keyboard/persistence, row and responsive coverage.
- [x] Capture approved width and height cases and run the app design gate; save results and report baseline differences or allowances.

## Verification
- [x] Verify 1440×900 70/30 split, fixed document/header/stage and independently scrolling tab; verify fully visible desktop flower at 840–1200 and fallback at short/narrow sizes, stationary cells when peek changes, and avatar-centered glow.
- [x] Verify Plane default, session reload persistence, scroll reset on switch, accessible keyboard tabs/filters/panel/`n`, and amber positive Needs you count across tabs.
- [x] Verify single filter line at 340px, untruncated title and no excerpt, named owner/avatar, retained creation/unseen/filter/action semantics and no Home session input.
- [x] Run lint, unit tests, build and production Playwright fixture. Capture at 1440, 1280, 1140, 1024, 820, 768, 390 and 320 widths. Run app-filtered consistency checks; report baseline and false positives, require no new app issues or clipping/overlap/overflow/accessibility regressions, and verify reduced motion.
- [x] Record Updates: review the complete implementation. If it matches the approved Record Updates in `plan.md`, write those exact entries in `.agents/RECORD.md`; if it diverges, do not write a wrong entry. Surface the divergence in the final report for the user to resolve.
