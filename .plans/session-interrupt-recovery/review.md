# Interrogate review: session-interrupt-recovery (base 1f22d50)

## Intent
> Failed/interrupted sessions can be resumed. A `sessions.prompted` flag picks `claude --resume <sid>` vs a fresh `/forge` restart. At boot `recover()` resumes interrupted rows oldest first up to `maxConcurrent`, runs `startNext()`, and emits one `session.recovered` notification per row. The session page banner offers Resume / Start over. (Source: context-pack.md, commits.)

## Reviewers (all sonnet, read-only, context-pack.md read first; e2e not run)
- A Correctness: 2 findings, both proven by failing tests (scratchpad rev.test.ts)
- B Security: 1 finding (proven), authn/CSRF/arg-injection/SQL/notification text clean
- C Structure: 4 findings (1 proven warning, 3 nits)
- D Tests: 8 findings (17 mutations run in a scratchpad copy; baseline 44 tests + tsc green)
Single-pack caveat: pack "Do not re-derive" items were respected.

## Act on
1. **Failed relaunch strands state** (A#2, B#1, C#1; three independent proofs).
   `src/server/sessions.ts:183-189` `restart()` marks the old row `ended` before `launch()`; `launch()` (104-130) writes the DB before `runner.start`. If spawn/worktree/writeSettings throws: unprompted row becomes `ended` (no banner, session lost); prompted row stays `waiting_on_you` with no pty and holds a `maxConcurrent` slot until next boot; the comment at :169 ("row stays interrupted") and the pack's claim are wrong; over HTTP it is a 500 with the same corruption.
   Proof: scratchpad `rev.test.ts`, `zz-review-b.test.ts`, `zz-review-c.test.ts` fail with "Expected interrupted, Received ended" / "waiting_on_you". Fix: end old row only after `launch` returns; in `launch` call `runner.start` first or restore prior status on throw. Tests pass as written after that.
2. **Unprompted row at boot yields two notifications** (A#1). `sessions.ts:167,194` + `notifications.ts:14-18`: suppression is keyed on the old sid, but the unprompted path (`resume` -> `restart`) creates a new sid, so its `waiting_on_you` event adds a second row. Violates AC5 ("exactly one"). Proof: `rev.test.ts` "unprompted recovered row yields exactly one notification" fails, `expected length 1 got 2`. The existing milestones test hand-emits one sid so misses it. Fix: emit `session.recovered` after `resume()` returns and suppress by `res.body.sessionId` (also fixes the "resumed" text being emitted for a failed resume).

## Consider
- D#1 `prompted` backfill (`db.ts:34`) untested: deleting the UPDATE leaves 44/44 green. If it broke, all pre-existing interrupted rows silently lose their conversation. Cheap test worth adding.
- D#2 `hooks.ts:43` `prompted OR ?` guard untested: changing to `prompted = ?` stays green; real effect would be every Stop zeroing the flag. Extend test 8 to send Stop after UserPromptSubmit.
- D#3 `recover()` try/catch swallow (`sessions.ts:169`) untested: removing it stays green. Add test with a throwing start (overlaps Act-on 1).
- D#7 `server.ts:50` boot ordering and AC6/AC7 (S7/S11 banner buttons, `npm run e2e`) unverified: e2e unrun (port 4600 occupied). Must run before merge. UNPROVEN as a defect.
- C#2 `launch()` leftovers: dead `const status` (:112), `resumeSid` tested 7 times, milestone rule hidden in a `CASE WHEN ? = 0` numeric flag (:116). Proven by grep; cleanup only.

## Noted
- D#4 `ORDER BY started_at` not pinned (rows inserted in order); D#5 notification `type` unasserted; D#6 409 body `not resumable` and 404 unasserted; D#8 `started_at=ref` test helper.
- C#3 failed/interrupted predicate repeated 3x in `page.tsx:82,97` (local const would do).
- C#4 `relaunchable` returns `{s?: any; err?: Res}` (unproven typing nit; leave until a third caller).

## Dismissed
- Nothing dismissed outright. B's security checks (argv spawn without shell, `/api/` auth gate and Origin check cover the new route, static migration SQL, fixed notification text, double-POST gets 409) found no issues.

## Agreement map
Act-on 1 raised independently by A, B and C with three separate failing tests: strongest signal. Act-on 2 (A only) is proven and is a direct consequence of the pack's accepted "fallback is a new row" design, which the pack's "do not re-derive" did not cover (the suppression key). D's findings are coverage gaps, no overlap with defects except the swallow test. B found no security issues.

## Open
e2e and AC6/AC7 unverified; manual criteria (real restart resume, Ctrl-C) not probed; real `claude --resume` not exercised.

## Blast radius
Source: context-pack.md (files, API contracts, "do not re-derive" respected). Interrogate findings not repeated.
- Migration on existing data: CLEARED, run. Copy of the real `data/xenon.db` (user_version 2, one `interrupted` row, last_event `Stop`) opened through `openDb` in a scratch vitest: migrated to user_version 3, row got `prompted=1`. Live DB untouched. That row is already `interrupted`, so boot recover() does not touch it; only a Resume click would.
- Status `interrupted` consumers: CLEARED by grep. `RUNNING` (sessions.ts:21), detectors `ACTIVE` (detectors.ts:9), page `LIVE` (page.tsx:14) all exclude it; store.tsx:14 type and ui.tsx:76 chip already handle it; api.ts:30,49 passes status through. No other filter or enum found in src, e2e, tests.
- Callers of restart/resume/recover: only sessions.ts HTTP routing (:210-211), page.tsx buttons (:85-86), server.ts:50. `restart` 409 body text changed `not restartable` -> `not resumable`; no other reader in repo (grep).
- Fixture consumers: CLEARED, `S11` added; only core.test.ts:118-120 enumerates SCENARIOS (updated). Docs lag: README.md:20 says `S1..S10` (cosmetic).
- UNCONFIRMED: backfill (db.ts:34) trusts `last_event IS NOT NULL`; an idle `Notification` hook before the first prompt would set last_event without a conversation, so old unsent-brief rows would get `--resume` and fail. Needs real claude to confirm.
- Proof: `npx vitest run tests/sessions.test.ts tests/milestones.test.ts tests/core.test.ts` 44/44 pass on HEAD. No confirmed new risk beyond interrogate's.
- Open: e2e still unrun (port 4600 held by pid 88395, left alone); real `claude --resume` unprobed.
