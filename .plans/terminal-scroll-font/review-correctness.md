# Correctness review: terminal-scroll-font (commit 57f0d8e vs 1f22d50)

Source: `.plans/terminal-scroll-font/context-pack.md` (diff, acceptance criteria, "do not re-derive"), plan.md (incl. Divergence notes), risks.md.

Method: copy of the repo in the session scratchpad, port 4778 (the real dev server on 4600 was not touched), fixture server, Playwright probes at 4 viewports x scenarios S4/S7/S8/S9/S10 x tickets FRONTENDWO-13 and -17, plus a real `claude` 2.1.325 pty probe. No source edited in the repo, nothing committed.

## Verified OK (real runs)

- `tui: "default"` works: real `claude --settings {"tui":"default"}` in a pty emits 0x `?1049h`/`?1000h`/`?1003h`/`\x1b[2J` and still emits `?2004h`; control with `{}` emits all of them. So the runner prefill (`?2004h`) is unaffected. This matches plan.md.
- All 12 e2e tests pass in the copy (incl. the new "Sessions page fits" test); `tsc --noEmit` clean; vitest passes except `core.test.ts "accepts the example"`, which only fails because my copy changed the port to 4778 (artifact of the copy, not the repo).
- 204px offset is exact where the chrome is plain: at 1440x900 S10 -13 panes are 172-868, page bottom padding 32 => scrollHeight 900 = innerHeight.
- Split view at 1440x900: two panes 63x39 each, panes 172-868, no page scroll. At 1280x720 split fits too (28 rows).
- Callers: `writeSettings` has one caller (`src/server/sessions.ts:115`); `--settings` used for both resume and fresh start (`runner.ts:46-47`). No regression found.

## Findings

### 1. [major, spec miss, not a written-rule break] Page still scrolls whenever the sidebar is taller than the terminal

The sidebar (`.tside`, 340px column in `.sessgrid`) is not bounded by the new `.panes` height, so `.sessgrid` is as tall as the sidebar and the document scrolls. Plan Solution says "The Sessions page then does not scroll at 1440x900"; the e2e only checks FRONTENDWO-13, the one ticket with no review card or PR.

Proof (real run, fixture, probe measuring `document.documentElement.scrollHeight` vs `innerHeight`; `.tside` bottom vs `.panes` bottom):

| viewport | ticket | scenario | result |
|---|---|---|---|
| 1440x900 | FRONTENDWO-13 | S10 | ok (900/900), aside 172-830, panes 172-868 |
| 1440x900 | FRONTENDWO-17 (has review card) | S10 | SCROLL +118 (sh 1018), aside 172-986, panes 172-868 |
| 1366x768 | FRONTENDWO-13 | S10 | SCROLL +94, aside 172-830 vs panes 172-736 |
| 1280x720 | FRONTENDWO-13 | S10 | SCROLL +142 |
| 1920x1080 | FRONTENDWO-13 / -17 | S10 | ok |

So on the most common laptop windows (1366x768, 1280x720) the page scrolls with the plain sidebar, and at 1440x900 it scrolls as soon as a review card or PR/write-back rows show (those are exactly the "waiting on you" sessions). Not a regression versus before (the page always scrolled), but the stated goal is met only for one ticket at one size. risks.md only accepts the failed-banner case, not the sidebar.

Fix direction (not applied): bound `.tside` to the `.panes` height with `overflow-y: auto` (for example `max-height: calc(100dvh - 204px)`), or add the sidebar case to the accepted risks. Suggested failing test: in the new e2e, also open `/sessions/FRONTENDWO-17` and assert `noScroll()`; it fails now (+118).

### 2. [minor, pre-existing mechanism exposed by new height] Last terminal row clipped at some heights

`FitAddon` ignores the padding on `.term` (`padding: 8px 12px`), so rows are computed from the border-box height. Real measurement, 1280x720 single view: `.term` 203-687, `.xterm-screen` 211-691 (30 rows x 16px) while `.termwrap` (overflow hidden) ends at 688 => about 4px of the last row clipped. At 1440x900 the screen ends exactly at 867 (fits by luck); in split view it fits. Padding rule is unchanged by this commit, so it is not new, but the new viewport-driven height now decides whether it shows. Minor: 4px of a 16px row, mostly descender space.

### 3. [minor, already accepted in risks.md] Banner cases scroll

S4/S7/S8 banners push the page +40..+53 at 1440x900 (measured). Accepted in plan Risks; listed for completeness only.

## Unproven (no proof, do not treat as must-fix)

- Inline renderer under long streaming output (flicker, blank or duplicated scrollback) and replay of up to 2 MB raw output after `t.reset()` rebuilding scrollback correctly: not probed (needs a real prompt; plan and risks.md already flag it). The manual checks in tasks.md remain open.
- Behavior of Claude's inline redraw on resize (plan states no `\x1b[2J`): not re-probed here; only the startup sequence was checked.
- The 17px row limit in the e2e depends on the installed font (already in risks.md); here 16px was measured on every run.

## Written-rule check

No broken written rule found. The RECORD.md line added is a single-concept, scoped `(sessions)` entry in the file's format. The CLAUDE.md commit/attribution rules were not in scope for this review (commit message in 57f0d8e follows Conventional Commits).

## Severity summary

Critical: none. Major: 1 (finding 1, spec miss). Minor: 2.
