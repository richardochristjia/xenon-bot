# Falsify: session-interrupt-recovery

Both "Act on" findings reproduced by re-running the reviewer's scratch test (rev.test.ts) against a copy of HEAD in the scratchpad (repo untouched).

fix: failed relaunch strands state (A, B, C). Reproduced: `expected 'ended' to be 'interrupted'`. Who: any boot/Resume/Start-over where worktree is gone or the pty spawn throws (restart() ends the old row before launch(); launch() writes DB before runner.start). Harm: wrong state, lost session (unprompted row ended, no banner) or a ghost waiting_on_you row holding a maxConcurrent slot (prompted). Cheapest fix: in restart(), call launch first and mark the old row ended after it returns; in launch(), move the DB write (UPDATE/INSERT, tickets milestone) to after runner.start so a throw leaves nothing written. No new rule or guard, just reordering. Test: rev.test.ts "failed relaunch leaves row interrupted" fails now, passes after; add a prompted-row variant (zz-review-b/c).

fix: unprompted row at boot yields two notifications (A). Reproduced: `expected length 1 got 2`. Who: every boot with an unprompted waiting row (resume -> restart -> new sid, suppression keyed on the old sid). Harm: duplicate notification, violates AC5; mild but deterministic. Cheapest fix: in recover(), call resume() first, then emit session.recovered with resumed = (res.status === 200) and id = res.body.sessionId (suppress key) ; the old id is still used for the message ref. Also fixes "resumed" text on a failed resume. Test: rev.test.ts "exactly one notification".

## For the fixer
Both fixes in src/server/sessions.ts (restart, launch, recover); possibly a tiny tweak in notifications.ts to suppress by the new sid. Do them together: fix 2 depends on resume() return value that fix 1 makes trustworthy.

## For the user
Nothing.

## Open (for the PR)
- e2e (AC6/AC7 banner buttons) unrun, port 4600 held by an unrelated server.
- Real `claude --resume` and the db.ts:34 backfill assumption (idle Notification hook sets last_event without a conversation) unproven.

## Needs your call
- To get the "resumed" text right when a resume throws at boot, Notifications has to hear the real outcome before `launch()` emits `waiting_on_you`, and the bus is synchronous. Doing that needs either a new pre-announce event or a way to take back a row already written. Both add a new rule, so neither is made. Now: a resume that fails at boot (worktree gone) leaves its row `interrupted`, but the notification says "resumed after server restart". The fix round did fix the duplicate notification, by keying on the ticket ref (plan.md, Divergences).
