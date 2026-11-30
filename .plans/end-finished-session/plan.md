# End a finished session by hand

Tier M (see `tier.md`): 2 source files + 1 test file, owner-only POST route, visible button.

## Problem

Xenon never stops a Claude session itself: no code path calls `RunHandle.kill()`. A live session whose ticket already has a PR (open or merged) keeps holding a slot until Claude exits on its own, and `running()` (`src/server/sessions.ts:58`) counts it against `maxConcurrent`, so queued tickets wait. Ending such sessions automatically is unwanted, because the owner often asks for follow-up changes after manual testing. And once a session is `ended`, it cannot be resumed: `relaunchable` (`src/server/sessions.ts:174`) only accepts `failed` and `interrupted`.

## Solution

- New owner action **End session**, shown only while the session is live and its ticket has a PR (`tickets.pr IS NOT NULL`, i.e. milestone `pr_open` or `done`).
- `POST /api/sessions/:sid/end` in `Sessions.handle`: 404 unknown sid; 409 unless the row is in `RUNNING` and has a live handle in `this.live` and the ticket has a PR; otherwise `audit(db, "owner", "session.end", sid)` then `handle.kill()`, return `{ status: 200, body: { ok: true } }`. Do not update the row here: the existing `onExit` (`sessions.ts:132`) marks it `ended` (not `failed`, because a PR exists), saves the scrollback tail, emits `session.ended` and calls `startNext()`.
- Viewers are already blocked from every non-GET request by `viewerBlock` (`server.ts:85`); no new auth code.
- **Resume after End:** `resume(sid)` also accepts `ended` rows. `restart(sid)` (Start over) still accepts only `failed`/`interrupted`, because `launch` without `resumeSid` resets the milestone to `planning` (`sessions.ts:120`). Implement by giving `relaunchable` the allowed status list (e.g. `relaunchable(sid, statuses)`), resume passing `["failed","interrupted","ended"]`.
- Any relaunch (resume or restart) refuses with 409 when the same ticket ref already has a session row in `RUNNING`, so an old `ended` row cannot start a second session for one ticket.
- A resumed `ended` row with `prompted = 0` would fall through to `restart`, which refuses `ended` → 409. Acceptable: a row with a PR was prompted in practice.
- Resume keeps the milestone (`pr_open`/`done`) — existing `CASE` at `sessions.ts:120` already does this.
- UI, Sessions page (`src/app/sessions/[ref]/page.tsx`):
  - In the ticket bar (after `StatusChip`), for `!viewer && LIVE.includes(status) && t.pr`: button **End session**, `window.confirm("End this session? Claude stops; you can resume it later.")`, then `post(`/api/sessions/${cur.id}/end`)`.
  - For `status === "ended"` on the named session: a neutral banner (not `bad`) "Ended · PR #<n>" with **Resume** (owner only) posting to `/resume`, and no Start over. The existing failed/interrupted banner is unchanged.
  - The tab drops from the live strip as today; it still renders while the URL names the ticket (`page.tsx:27`).

Out of scope: bulk "End all finished" on Queue, worktree deletion on End, auto-end on PR merge, Resume for archived tickets (ticket bar does not render when `ticketOf` finds no unarchived ticket, `page.tsx:76`).

## Files

- `src/server/sessions.ts` — `end(sid)` method, `/end` in the `handle` route regex, `relaunchable` takes allowed statuses and refuses when the ref already has a running session.
- `src/app/sessions/[ref]/page.tsx` — End session button in the ticket bar, ended-session banner with Resume.
- `tests/sessions.test.ts` — cases below, reusing the existing `setup()` / fake runner (`src/server/fixture.ts` `kill()` triggers exit) and the `post` helper at line 262.
- `.agents/RECORD.md` — Record updates at the end.

## Acceptance criteria

1. Owner ends a live session whose ticket has a PR: pty killed, row becomes `ended` with `ended_at`, `session.end` audited with actor `owner`, slot freed and next queued ticket starts. Check: tests 1, 4.
2. End is refused with 409 when the ticket has no PR or the session is not live; 404 for unknown sid. Check: tests 2, 3.
3. A viewer's POST to `/api/sessions/:sid/end` is blocked by `viewerBlock`. Check: test 8 (call `viewerBlock("POST", "/api/sessions/x/end")` and expect a block).
4. Resume on an `ended` row relaunches with `--resume <sid>` and keeps the ticket milestone. Check: test 5.
5. Resume on an `ended` row returns 409 while the ticket already has a running session. Check: test 6.
6. Start over (`/restart`) on an `ended` row returns 409. Check: test 7.
7. The End button renders only for the owner, on a live session whose ticket has a PR; the ended banner offers Resume and no Start over. Check: code review of `page.tsx` plus `npm run build` / typecheck passes.
8. `manual:` with a real `claude` session and an open PR: open the Sessions page, click End session, confirm; the terminal shows "Session ended." and the tab leaves the strip. Click Resume; Claude reopens with the earlier conversation in context.

## Risks

- Killing Claude mid-tool can leave a half-written edit in the worktree; Resume continues from it as-is. Mitigated by the confirm dialog.
- `onExit` runs `beforeEnd` (PR lookup) before judging; End relies on the ticket already having a PR, so the row is `ended`, never `failed`.
- If `pty.kill()` fails to terminate Claude, the row stays running; End can be pressed again.
- Widening `relaunchable` to `ended` must not let `recover()` or Start over touch `ended` rows; only `resume` passes `ended`.

## Test plan

`tests/sessions.test.ts`, run with `npx vitest run tests/sessions.test.ts`, then the full `npm test`.

| # | Case | Expect |
|---|------|--------|
| 1 | End live session, ticket has PR | 200, pty killed, row `ended`, `session.end` audit row |
| 2 | End live session, ticket has no PR | 409, pty alive, row still running |
| 3 | End an `ended` row / unknown sid | 409 / 404 |
| 4 | End with cap full and a ticket queued | queued ticket starts after exit |
| 5 | Resume `ended` row | spawns `--resume <sid>`, milestone unchanged |
| 6 | Resume `ended` row while ref has a running session | 409 |
| 7 | Restart on `ended` row | 409 |
| 8 | `viewerBlock("POST", "/api/sessions/x/end")` | blocked |

## Record updates

Amend:
- (sessions) A session that ended without a PR or was interrupted by a server restart offers Resume, which continues the same Claude conversation, and Start over, which begins a new one with the brief.

Add:
- (sessions) Xenon never stops a session on its own, and a session ends only when Claude exits or the owner ends it.
- (sessions) The owner can end a live session from the Sessions page once its ticket has a pull request, which stops Claude and frees its slot.
- (sessions) A session the owner ended offers Resume, which continues the same Claude conversation in the same worktree.
