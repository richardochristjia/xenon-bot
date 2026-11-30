# End a session on a done ticket

Tier M (see `tier.md`): 4 source files + 1 test file, existing owner-only POST route, one new response field, visible button.

## Problem

When a ticket turns Done or Cancelled in Plane, Sync archives it (`src/server/sync.ts:69`, `archived = 1`). `/api/state` drops archived tickets (`src/server/api.ts:34`, `WHERE t.archived = 0`), so on the Sessions page `ticketOf(state, ref)` returns nothing and the ticket bar holding the End session button never renders (`src/app/sessions/[ref]/page.tsx:75`). The live terminal tab stays in the strip with no way to end it. The server also refuses End without a PR (`src/server/sessions.ts:183-192`), and Gitea polling skips archived tickets (`src/server/gitea.ts:62`), so a ticket closed in Plane before its PR was seen never gets one. Even a forced end would be labelled wrong: `onExit` marks the row `failed` when `!t.pr && t.milestone !== "done"` (`src/server/sessions.ts:138`), and milestone `done` means the PR merged, not that Plane says Done.

## Solution

- **One shared predicate, "finished ticket":** the ticket has a PR (`tickets.pr IS NOT NULL`) OR its Plane state is `'Done'` or `'Cancelled'` (`tickets.state`, same literals as `sync.ts:69`). Implement once in `src/server/sessions.ts` (e.g. a module-level function taking `db, ref`, or a public method on `Sessions`) and use it in three places:
  - `end(sid)`: allow when the session has a live handle, status is in RUNNING, and the predicate holds; otherwise 409 `not endable` (404 for unknown sid stays).
  - `onExit`: `failed` only when the predicate is false AND `milestone !== "done"`. Decision: a Done/Cancelled ticket whose Claude exits by itself also ends as `ended`, not `failed`, and its milestone is left unchanged.
  - Detail route `endable` (below).
- **Server tells the page when End is allowed.** The session detail response (`src/server/api.ts:77`, `GET /api/sessions/:sid`) gains `endable: boolean` = session status in RUNNING AND predicate holds. (The live-handle check stays in `end()` only.) Mirror the field in the fixture's fake detail response (`src/server/fixture.ts:178`) so the walkthrough fixture stays in shape: `endable` true when the fixture session is live and its ticket has a PR.
- **Page (`src/app/sessions/[ref]/page.tsx`):**
  - Add `endable?: boolean` to the `Detail` interface.
  - Existing ticket bar: End button condition becomes `!viewer && LIVE.includes(cur.status) && d?.endable`. Same confirm text and `post(`/api/sessions/${cur.id}/end`)`.
  - New slim bar when `cur && !t` (ticket archived): `Avatar`, agent name, `cur.ticketRef` as plain mono text (no link: the ticket page may not exist), `StatusChip`, "started … ago", the End button under the same condition, and when `status === "ended"` a **Resume** button (owner only) posting to `/api/sessions/${cur.id}/resume`. Viewers see the bar without buttons. Reuse existing classes (`ticketbar`, `btn`, `btn strong`); no new CSS unless needed.
  - Tab behaviour unchanged: an ended session leaves the live strip and still renders while the URL names its ticket (`page.tsx:28`).
- No change to `relaunchable` / `resume`: they have no archived check, so Resume of an ended archived row already works.
- Viewers are already blocked from all non-GET requests by `viewerBlock`; no auth change.

Out of scope: a ticket the owner skipped (archived, Plane state still open) keeps an un-endable live session; Start over for archived tickets; auto-ending a session when its ticket becomes Done; the Sessions list page (`src/app/sessions/page.tsx`).

## Files

- `src/server/sessions.ts` — shared finished-ticket predicate; used by `end()` and `onExit`; exported for the detail route.
- `src/server/api.ts` — `endable` on the session detail response (line ~77).
- `src/server/fixture.ts` — `endable` on the fake detail response (line ~178).
- `src/app/sessions/[ref]/page.tsx` — End button reads `d?.endable`; slim bar with End/Resume for archived tickets.
- `tests/sessions.test.ts` — `ticket()` helper (line ~49) accepts `state`, `archived`, `pr` overrides; new cases below.
- `.agents/RECORD.md` — Record updates at the end.

## Acceptance criteria

1. Owner ends a live session on an archived ticket with state `Done` and no PR: pty killed, row `ended` with `ended_at`, ticket milestone unchanged (not `failed`), `session.end` audited with actor `owner`, slot freed. Check: test 1.
2. Same with state `Cancelled`. Check: test 2.
3. End on an archived ticket whose state is open (skipped) and no PR returns 409 and the pty stays alive. Check: test 3.
4. Existing End behaviour holds: 200 with a PR, 409 with no PR on an open ticket, 409 on a non-live row, 404 for unknown sid, viewers blocked. Check: existing `describe("end session")` tests 1-8 pass unchanged.
5. Claude exiting on its own on a `Done` ticket with no PR leaves the row `ended` and the milestone not `failed`. Check: test 4.
6. Resume on an `ended` row of an archived ticket relaunches with `--resume <sid>`. Check: test 5.
7. Detail `endable` is true for a live session with a PR and for a live session on a Done ticket; false for a live session on an open ticket with no PR and for an ended session. Check: test 6.
8. Page shows End only for the owner when `d?.endable`; the slim bar renders when the ticket is archived and offers Resume on an ended session. Check: code review of `page.tsx` plus `npm run build` and typecheck pass.
9. `manual:` with a real `claude` session, set its ticket to Done in Plane and press Sync. Open `/sessions/<ref>`: the slim bar shows End session. Click it and confirm: the terminal shows "Session ended." and the tab leaves the strip. Click Resume: Claude reopens with the earlier conversation.

## Risks

- `onExit` change also affects natural exits on Done/Cancelled tickets without a PR: they become `ended` instead of `failed`. Intended (test 4); a Cancelled ticket losing its Failed banner is acceptable since the ticket is closed.
- Killing Claude mid-tool can leave a half-written edit in the worktree; Resume continues from it. Mitigated by the confirm dialog.
- `endable` is fetched once per detail refresh (effect deps at `page.tsx:39`); if Plane state changes while the page is open the button may lag until the next refresh. Server still decides on POST.
- If the fixture's detail lacks `endable`, the End button vanishes in walkthroughs; covered by the `fixture.ts` change.

## Test plan

`tests/sessions.test.ts`, run `npx vitest run tests/sessions.test.ts`, then full `npm test` and `npm run build`.

| # | Case | Expect |
|---|------|--------|
| 1 | End, archived, state `Done`, no PR | 200, row `ended`, milestone unchanged, audit row |
| 2 | End, archived, state `Cancelled`, no PR | 200, row `ended` |
| 3 | End, archived, open state, no PR | 409, pty alive |
| 4 | Natural exit, state `Done`, no PR | row `ended`, milestone not `failed` |
| 5 | Resume `ended` row on archived ticket | spawns `--resume <sid>` |
| 6 | Detail `endable`: live+PR / live+Done / live+open no PR / ended | true / true / false / false |
| 7 | Existing end-session tests 1-8 | pass |

## Record updates

Amend:
- (sessions) The owner can end a live session from the Sessions page once its ticket has a pull request or is Done or Cancelled in Plane, which stops Claude and frees its slot.

Add:
- (sessions) A session on a ticket that is Done or Cancelled in Plane ends as ended, never failed, even without a pull request.
