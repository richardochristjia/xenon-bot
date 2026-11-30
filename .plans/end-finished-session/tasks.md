## Server
- [x] Add `end(sid)` to `Sessions` and route `POST /api/sessions/:sid/end` in `handle` (404 unknown, 409 unless running + live handle + ticket has PR, audit `session.end` as owner, kill pty)
- [x] Make `relaunchable` take allowed statuses; `resume` allows `ended`, `restart` stays `failed`/`interrupted`
- [x] Refuse any relaunch with 409 when the ticket ref already has a running session

## UI
- [x] Sessions page: End session button in the ticket bar for owner, live session, ticket has PR, with confirm
- [x] Sessions page: neutral "Ended · PR #n" banner with Resume only for `ended` sessions

## Tests
- [x] Add tests 1–8 from the spec's test plan to `tests/sessions.test.ts`

## Verification
- [x] AC1: End on live session with PR kills pty, row `ended`, `session.end` audited, slot freed, queued ticket starts
- [x] AC2: End refused 409 without PR or when not live; 404 for unknown sid
- [x] AC3: Viewer POST to `/end` blocked by `viewerBlock`
- [x] AC4: Resume on `ended` row relaunches with `--resume <sid>`, milestone unchanged
- [x] AC5: Resume on `ended` row 409 while ticket has a running session
- [x] AC6: Restart on `ended` row 409
- [x] AC7: End button gated on owner + live + PR; ended banner shows Resume only; build/typecheck passes
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the plan's Record updates, write those exact entries (amend + 3 adds) into `.agents/RECORD.md`; (2b) if it diverged, do not write a wrong entry — surface the divergence in the final summary

## Manual checks
- [ ] manual: with a real `claude` session and an open PR, click End session and confirm; terminal shows "Session ended." and the tab leaves the strip; click Resume and Claude reopens with the earlier conversation
