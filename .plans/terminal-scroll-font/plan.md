# Spec: smooth live-terminal scrolling and smaller terminal font (Tier M)

## Problem

Scrolling the live terminals on the Sessions page is sluggish, and the terminal text looks too big.

- Claude Code 2.1.325 starts in its fullscreen renderer through a feature gate. The user's settings do not turn it on. In this mode Claude enables the alternate screen (`?1049h`) and full mouse tracking (`?1000h ?1002h ?1003h ?1006h`). xterm keeps no scrollback of its own. Each wheel tick is encoded as a mouse sequence and sent over the WebSocket to the pty. Claude redraws and the screen comes back, so every scroll step is a network round trip. `?1003h` also sends every mouse move upstream.
- In xterm 6.0.0 (`consumeWheelEvent`), small trackpad pixel deltas are multiplied by 0.3 while mouse tracking is on, so trackpad scrolling needs more finger travel.
- `.termwrap` has `min-height: 760px` (`src/app/globals.css:199`). With the page header, tabs and ticket bar above it, the page is taller than a laptop window, so the page scrolls as well as the terminal.
- `src/components/Terminal.tsx:15` uses `fontSize: 13, lineHeight: 1.6`. Rows are about 21px tall, which looks big and fits few rows.

## Solution

- Run every session's Claude in its inline renderer. Add `"tui": "default"` to the per-session settings file that `writeSettings` writes. Fresh, resumed and restarted sessions all pass `--settings`. The user's own `~/.claude` settings are untouched. `--settings` takes precedence over user settings.
- The browser terminal then keeps its own history and scrolls locally. Raise xterm `scrollback` from the default 1000 to `10000`.
- Terminal font only: `fontSize: 12`, `lineHeight: 1.2`. App-wide fonts stay as they are.
- Make the terminal fit the window. Replace `.termwrap`'s `min-height: 760px` with a height that follows the viewport (`100dvh` minus the header, tabs, ticket bar and grid padding), with a floor of about 360px. The Sessions page then does not scroll at 1440×900. Split view keeps working, because both panes share that height.
- Rejected: keeping fullscreen and adding a custom wheel handler that skips the 0.3 damping. Every step would still pay the round trip.

## Files

- `src/server/hooks.ts`: `writeSettings` adds `tui: "default"` next to `hooks` in the JSON it writes. File mode `0o600` is unchanged.
- `src/components/Terminal.tsx`: xterm options `fontSize: 12`, `lineHeight: 1.2`, `scrollback: 10000`.
- `src/app/globals.css`: in the `.termwrap` rule, replace `min-height: 760px` with a viewport-based height and a floor of about 360px. The `.term .xterm { height: 100% }` chain must still fill the box, so FitAddon computes rows from the new height.
- `tests/sessions.test.ts` (or `tests/milestones.test.ts`, whichever already imports from `hooks.ts`; pick one): a unit test for the `writeSettings` output.
- `e2e/app.spec.ts`: Sessions page checks at a 1440×900 viewport.

## Acceptance criteria

1. The file `writeSettings` writes parses as JSON with `tui === "default"`, and its `hooks` object is unchanged. Check: unit test.
2. At a 1440×900 viewport the Sessions page has no page scroll: `document.documentElement.scrollHeight <= innerHeight`. Check: e2e.
3. A rendered terminal row is at most 15px tall (12px × 1.2 = 14.4px). Check: e2e measures a row inside `.xterm-rows`.
4. In split view at 1440×900, both panes are visible and the page does not scroll. Check: e2e, only if the e2e fixture has two or more sessions. Otherwise skip it and say so.
5. The existing e2e check that `.xterm` is visible still passes.
6. `npm run lint`, `npm test` and `npm run e2e` pass.

Manual checks (need a real Claude session on the server):

- manual: Start a new session. Trackpad and mouse-wheel scrolling move through history immediately, with no lag. Steps: approve a ticket, open its Sessions tab, scroll up and down.
- manual: Run a long tool call, such as a big file read or a long command, then scroll back. History has no blank or duplicated blocks, and no heavy flicker while output streams.
- manual: Refresh the page during a running session. History comes back and can be scrolled.
- manual: A new session still shows `/forge` and the brief typed in the input, not sent.
- manual: Restart or resume a session that started before this change. It now runs inline, with no alternate screen.

## Risks

- **Inline renderer during long streaming output (not probed; a real prompt costs subscription usage).** It may flicker, or clear and redraw in a way that blanks or duplicates xterm scrollback. Detection: the second manual check. Fallback, a follow-up and not this run: revert to fullscreen and add a custom wheel handler that removes the 0.3 damping.
- **Sessions already running keep fullscreen** until they restart or resume, because `tui` is read only when Claude starts. Expected, and covered by a manual check.
- **The fixed height offset** assumes the page header, tabs and ticket bar. When the failed-session banner shows, the page may scroll slightly. Accepted.
- **Replay on reconnect** sends up to 2 MB of raw output. With inline mode this rebuilds real scrollback, capped by the 10000-line `scrollback`. Older lines are dropped, which is expected.
- Probe facts this spec relies on (Claude 2.1.325 in a pty): `--settings {"tui":"default"}` produces no `?1049h` and no `?100xh`, and a resize sends no `\x1b[2J`. `?2004h` is still sent, so the prefill in `src/server/runner.ts`, which waits for `?2004h`, keeps working.

## Test plan

- Unit (`npm test`, vitest): call `writeSettings` into a temp dir, read the file and assert `tui: "default"` plus the hook events.
- e2e (`npm run e2e`, Playwright, `e2e/app.spec.ts`): set the viewport to 1440×900, open the Sessions page from the existing fixture flow, then assert no page scroll and a row height ≤ 15px. Add the split-view check if the fixture has two or more sessions.
- Lint: `npm run lint` (`tsc --noEmit`).

## Divergence notes

- Row height (AC3, Solution): the plan assumed a row is `fontSize * lineHeight`. xterm instead rounds up the font's measured glyph height, which is 16px at `fontSize: 12`. With `lineHeight: 1.2` rows were 19px (1.1 gave 17px, 1.0 gave 16px), so a row of 15px or less cannot be reached at 12px. Implemented `fontSize: 12`, `lineHeight: 1.0` (16px rows, down from about 21px+) and the e2e asserts rows of at most 17px instead of 15px.
- Layout: instead of a height on `.termwrap`, `.panes` gets `height: calc(100dvh - 204px)` with `min-height: 360px`, and `.termwrap` fills its pane (`flex: 1; min-height: 0`). This keeps split view (pane header plus terminal) within the same height.
- Sidebar (falsify ruling 1): `.sessgrid .tside` gets `max-height: calc(100dvh - 204px); overflow-y: auto` so a sidebar taller than the terminal scrolls itself, not the page. Kept the 204px literal instead of a shared custom property, because that would also edit `.panes`. Falsify expected axe to pass on the new scroll area, but on FRONTENDWO-13 at 1280x720 the overflowing sidebar holds nothing focusable and axe 4.14.1 reported `scrollable-region-focusable`; the `<aside>` in `src/app/sessions/[ref]/page.tsx` now has `tabIndex={0}` and `aria-label="Ticket details"`, the documented remedy (https://dequeuniversity.com/rules/axe/4.14/scrollable-region-focusable).
