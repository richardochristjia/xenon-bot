# Context pack

BASE: 1f22d50 (merge base with main)
CHANGED: 12 source/test files (+169/-34 excluding .plans and RECORD); 17 files with plan docs, +569/-34

## What this change does
Sessions that are `failed` or `interrupted` can be resumed. A new `sessions.prompted` flag (set by the first `UserPromptSubmit`) decides whether `claude --resume <sid>` is used or a fresh restart with the `/forge` prefill. At boot, `recover()` resumes interrupted rows oldest first up to `maxConcurrent`, then runs `startNext()`, and emits one `session.recovered` notification per row. The session page banner offers Resume and Start over.

## Files
- `src/server/sessions.ts` — `Sessions`; `launch` (104), `recover` (161), `relaunchable` (175, new shared guard), `restart` (183), `resume` (191), HTTP routing (206-211)
- `src/server/db.ts` — appended migration: `prompted` column, backfilled from `last_event`
- `src/server/hooks.ts:43` — sets `prompted` on `UserPromptSubmit`
- `src/server/notifications.ts:14` — handles `session.recovered`, one row each, suppresses the resume's own waiting row
- `server.ts:50` — `sessions.recover()` moved after Notifications and exit hooks are built
- `src/app/sessions/[ref]/page.tsx:82` — banner for failed and interrupted; terminal end line
- `src/components/ui.tsx:76` — `StatusChip` "Interrupted"
- `src/server/fixture.ts` — scenario `S11` (interrupted)
- `e2e/app.spec.ts:153,162` — S1-S11 loop; Resume/Start over button test
- `tests/sessions.test.ts` — recovery and resume cases 1-10
- `tests/milestones.test.ts:117` — `session.recovered` notification case
- `tests/core.test.ts` — fixture count 10 to 11
- `.agents/RECORD.md` — three (sessions) entries (documentation of behaviour)

## API contracts
- `POST /api/sessions/:id/resume` → 200 `{sessionId}`; 404 not_found; 409 `not resumable` (not failed/interrupted, or no free slot). Routed at `src/server/sessions.ts:206`.
- `POST /api/sessions/:id/restart` → same codes, 409 body now `not resumable` (was `not restartable`) (`sessions.ts:175-181`). Restart now accepts `interrupted` too and sets the old row `ended`.
- Bus event `session.recovered {id, resumed}` emitted by `sessions.ts:167`, consumed at `notifications.ts:14`.
- No shared type file changed.

## Test entry points
- `tests/sessions.test.ts` — `npx vitest run tests/sessions.test.ts`
- `tests/milestones.test.ts` — `npx vitest run tests/milestones.test.ts`
- `tests/core.test.ts` — `npx vitest run tests/core.test.ts`
- e2e `e2e/app.spec.ts` — `npm run e2e` (fixture server on port 4600)
- All: `npm test`, `npm run lint` (tsc --noEmit), `npm run build`

## Acceptance criteria
1. After `recover()`, prompted interrupted rows respawn with `--resume <sid>`, up to `maxConcurrent`. Queued tickets then fill the remaining slots.
2. Resuming a row that was never prompted spawns `--session-id <new uuid>` with the `/forge` prefill and never spawns `--resume`. The old row ends up `ended`.
3. `POST /api/sessions/:id/resume` returns 200 on `failed` and `interrupted`, and 409 on a live (`working|waiting_on_you|idle`) or `ended` row. It also returns 409 when no slot is free.
4. A resumed session's status is `waiting_on_you`, and a `shipping` milestone stays `shipping`. A `failed` milestone becomes `planning`.
5. Exactly one notification is written per interrupted session at boot, with the text "resumed after server restart" or "interrupted by server restart".
6. In the fixture e2e, `S7` (failed) and `S11` (interrupted) show the "Resume" and "Start over" buttons on the session page.
7. `npm test`, `npm run lint`, `npm run e2e` and `npm run build` all pass.
- manual: a real restart resumes the conversation (same ticket tab shows the earlier conversation, status "Waiting on you").
- manual: an unsent brief survives a restart (fresh `/forge` prefill, not Failed).
- manual: Ctrl-C twice then Resume continues the conversation.
- manual: a resumed interactive `claude` idles at its prompt (not probed, needs a paid model call).

## Do not re-derive
- `prompted` alone decides resume vs fresh; `last_event` is used only in the one-time backfill (`db.ts` migration).
- Fallback for unprompted rows is a new row via `restart`, not `--session-id` with the same sid (`sessions.ts:194`).
- `resume()` falls into `restart()`, which re-runs `relaunchable` (so a slot check happens twice; harmless).
- Resume status is `waiting_on_you` because no hook fires until the user types (`sessions.ts:110`).
- `recover()` emits `session.recovered` before resuming so Notifications can suppress the duplicate waiting row (`notifications.ts:16`); a `launch` throw is swallowed and leaves the row interrupted (`sessions.ts:169`).
- Known, not part of this change (`risks.md`): e2e and `tests/ac-server.test.ts` fail locally when a non-fixture server holds port 4600; e2e is unrun for the new test.
- `server.ts` recover move is a deliberate divergence from the plan's wording ("Notifications before recover"); intent same.

## Diff
Diff is not inline (word budget). Print per group:
- Server: `git diff 1f22d50...HEAD -- src/server server.ts`
- UI and e2e: `git diff 1f22d50...HEAD -- src/app src/components e2e`
- Tests: `git diff 1f22d50...HEAD -- tests`
- Record: `git diff 1f22d50...HEAD -- .agents/RECORD.md`
