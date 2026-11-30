## Server
- [x] Add the shared finished-ticket predicate (PR or Plane state Done/Cancelled) in `src/server/sessions.ts`
- [x] Use the predicate in `end()` in place of the PR-only check
- [x] Use the predicate in `onExit` so Done/Cancelled tickets end as `ended`, not `failed`

## Detail route
- [x] Return `endable` from the session detail response in `src/server/api.ts`
- [x] Mirror `endable` in the fake detail response in `src/server/fixture.ts`

## Page
- [x] Add `endable` to `Detail` and gate the End button on `d?.endable` in `src/app/sessions/[ref]/page.tsx`
- [x] Add the slim bar for archived tickets with End (when endable) and Resume (when ended), owner only

## Tests
- [x] Let the `ticket()` helper in `tests/sessions.test.ts` set `state`, `archived` and `pr`
- [x] Add test cases 1-6 from the spec's test plan

## Verification
- [x] AC1: End on archived Done ticket with no PR ends the row as `ended`, milestone unchanged, audited, slot freed (test 1)
- [x] AC2: End on archived Cancelled ticket with no PR returns 200 and row `ended` (test 2)
- [x] AC3: End on archived open (skipped) ticket with no PR returns 409, pty alive (test 3)
- [x] AC4: Existing end-session tests 1-8 pass unchanged
- [x] AC5: Natural exit on Done ticket with no PR leaves row `ended`, milestone not `failed` (test 4)
- [x] AC6: Resume on ended row of archived ticket relaunches with `--resume <sid>` (test 5)
- [x] AC7: Detail `endable` matches true/true/false/false cases (test 6)
- [x] AC8: End shows only for owner when `d?.endable`; slim bar renders for archived tickets with Resume on ended; `npm run build` and typecheck pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record Updates in `plan.md`, write those exact entries into `.agents/RECORD.md` (amend the existing "owner can end a live session" entry, add the new entry); (2b) if the implementation diverged, do not write a wrong entry — surface the divergence in the final summary

## Manual checks
- [ ] manual: With a real `claude` session, set its ticket to Done in Plane and press Sync. Open `/sessions/<ref>`: the slim bar shows End session. Click and confirm: terminal shows "Session ended." and the tab leaves the strip. Click Resume: Claude reopens with the earlier conversation.
