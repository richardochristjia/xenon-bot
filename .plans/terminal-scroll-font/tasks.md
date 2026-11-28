## Inline renderer
- [x] Add `tui: "default"` to the settings JSON written by `writeSettings` in `src/server/hooks.ts`

## Terminal options
- [x] Set xterm `fontSize: 12`, `lineHeight: 1.2`, `scrollback: 10000` in `src/components/Terminal.tsx`

## Layout
- [x] Replace `.termwrap` `min-height: 760px` in `src/app/globals.css` with a viewport-based height (floor ~360px) so the Sessions page does not scroll at 1440×900

## Tests
- [x] Unit test: `writeSettings` output has `tui: "default"` and unchanged hooks
- [x] e2e: Sessions page at 1440×900 has no page scroll and terminal row height ≤ 15px; split-view check if the fixture has 2+ sessions

## Verification
- [x] AC1: settings file has `tui === "default"` and hooks unchanged (unit test passes)
- [x] AC2: Sessions page at 1440×900 has `scrollHeight <= innerHeight` (e2e)
- [x] AC3: a terminal row is ≤ 15px tall (e2e)
- [x] AC4: split view at 1440×900 shows both panes with no page scroll (e2e, or note skipped if the fixture has <2 sessions)
- [x] AC5: existing `.xterm` visible e2e check still passes
- [x] AC6: `npm run lint`, `npm test`, `npm run e2e` pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned entry, append exactly this line to `.agents/RECORD.md`: `- (sessions) Sessions run Claude with its inline terminal renderer, never fullscreen, so the browser terminal keeps its own scrollback.`; (2b) if the implementation diverged, do not write a wrong entry — surface the divergence in the final summary

## Manual checks
- [ ] manual: new session scrolls immediately with trackpad and wheel, no lag
- [ ] manual: after a long tool run, scrollback has no blank/duplicated blocks and no heavy flicker
- [ ] manual: page refresh mid-session restores scrollable history
- [ ] manual: new session still shows `/forge` + brief typed but not sent
- [ ] manual: restart/resume of a pre-change session runs inline
