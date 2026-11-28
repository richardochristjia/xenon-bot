- e2e not run: port 4600 is held by a non-fixture `server.ts` (pid 88395, started before this run), so `npm run e2e` reused it and the fixture login failed; `tests/ac-server.test.ts` fails the same way ("Another next dev server is already running"), also without these changes. Check: stop that server, run `npm run e2e` and `npm test`; the new e2e test "S7 failed and S11 interrupted sessions offer Resume and Start over" is unrun.
- Fallback (unprompted) resume at boot creates a new sid, so its own waiting_on_you adds a second notification row besides "resumed after server restart" (src/server/notifications.ts). Check: restart with an unsent brief and look at Notifications.
- If `launch` throws for a prompted row during `recover()` (missing worktree), the row stays interrupted but the notification already said "resumed after server restart" (src/server/sessions.ts recover). Check: delete a worktree, restart.
- `recover()` now runs after Notifications and the exit hooks are built, later in server.ts than before the plan's wording ("Notifications before recover"); intent is unchanged.

## Interrogate additions
- Launch/restart failure path can strand a row as `ended` or hold a slot with no pty (review.md Act on 1).
- Unprompted recovered rows produce two notifications (review.md Act on 2).
- e2e still unrun for the new tests; backfill migration has no test.

## Blast radius additions
- Backfill `prompted=1 WHERE last_event IS NOT NULL` (src/server/db.ts:34) could mark an unsent-brief row prompted if a `Notification` hook (idle) fires before any prompt (hooks.ts:36 sets last_event for it); `--resume` then has no conversation. UNCONFIRMED: needs a real claude run. Check: let a prefilled session idle, restart, resume.
- README.md:20 still says `S1..S10`; docs only.

## Fix round
- Resolved: a failed relaunch no longer strands rows (`launch` writes the DB only after `runner.start`, and `restart` ends the old row only after `launch`). Also resolved: an unprompted row at boot gives exactly one notification. Tests: sessions.test.ts 11, 12 and 13.
- Still open: if `launch` throws for a row during `recover()`, the notification already says "resumed after server restart" (see falsify.md, Needs your call).
- New: Notifications now tracks waiting state per ticket ref. Start over after a session that exited while `waiting_on_you` no longer adds an "is waiting on you" row for the new session, which is the same as Resume already behaved. Check: let a session stop, Ctrl-C it, press Start over, then look at Notifications.
- ac-server.test.ts still fails (port 4600 held by pid 88395); e2e not run.

## Gap analysis
- AC6/AC7 (e2e) stay unticked: `playwright.config.ts` hardcodes port 4600 in `url` and `baseURL` (no env override), and a second Next dev server in this directory is refused while pid 88395 runs, so no free-port route exists without editing committed config or killing it.
- Untested (review.md "Consider"): the `prompted` backfill, the `prompted OR ?` guard against Stop, and the swallow in `recover()`.

## Gap analysis
- AC6/AC7 (e2e) stay unticked: `playwright.config.ts` hardcodes port 4600 in `url` and `baseURL` (no env override), and a second Next dev server in this directory is refused while pid 88395 runs, so no free-port route exists without editing committed config or killing it. `tests/ac-server.test.ts` already uses a free port and fails only on that Next dev lock.
- Untested (review.md "Consider"): the `prompted` backfill, the `prompted OR ?` guard against Stop, and the swallow in `recover()`.

- Final verify: in-repo `tests/ac-server.test.ts` and e2e could not run (another Next dev server holds the directory lock and port 4600). Run in a scratch export of HEAD on port 4611 with the fixture backend: e2e 12/12 and ac-server 3/3 passed. Rerun `npm test` and `npm run e2e` in the repo once that server is gone.
