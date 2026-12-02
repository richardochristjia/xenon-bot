# Review: ask-history (interrogate, tier L, 40265d3..ask-history)

Intent: persist Ask threads in SQLite (30 days, 50 per user), reopen and continue through the saved agent session, plus History view, gone notice, thinking card, steps pill, jump pill, select chevron (plan.md, commits 5430355..176ac5f).
Reviewers (sonnet, one per angle, read context-pack.md first): A correctness 1 proven + 2 unproven; B security 4 proven; C structure 5 nits (1 to 3 proven) + unproven; D tests 9 (7 proven by mutation).
Repo-own review skill or agent: none (no .claude/, .agents/ holds only RECORD.md). Baseline from D: `npm run lint` clean; `npx vitest run` 158 passed, 0 failures (tests/ac-server.test.ts could not boot in the scratch copy because of the node_modules symlink, not a branch fault). e2e not run (reviewers read only).
Proof files live under /private/tmp/claude-501/-Users-167560-KEVIN-Development-CLI-xenon-bot/7fea0ddd-4e16-4f21-8e02-59e977421f77/scratchpad/<angle>/x (correctness/x/tests/proof.test.ts, security/x/tests/sec.test.ts, structure/x/tests/structure.test.ts, tests/mut.mjs).

## Act on

1. **A failed run after the thread event is saved as a normal empty turn.** src/server/ask-threads.ts:55-66 (error sets `ended = true`, finally saves). A first question that hits usage_limit or "failed" becomes a History row with an empty answer and no error mark; a failed follow-up appends an empty turn and overwrites `session`. Raised by correctness (1), tests (7, untested). Proof: correctness/x/tests/proof.test.ts, `npx vitest run tests/proof.test.ts` -> `SAVED [{"q":"why?","a":"","blocked":0,"steps":[]}]`, AssertionError expected thread to be null. Fix: on a non-gone error with an empty answer, skip the save (and keep the old session on a resume), or mark the turn `failed`; add the test.
2. **Audit row names the client-sent project, not the thread's project.** server.ts:94-96 passes b.project to askRoute while askThread resumes row.project; the string is unvalidated on that path. Security (1). Proof: security/x/tests/sec.test.ts -> `AUDIT target: NHCS_Frontend | agent ran on: [ 'NHCS_ESS_MSS' ]`, AssertionError. Known in risks.md as "may name a different project", but the audit trail is forgeable, so it is raised to a defect. Fix: audit the project askThread resolved (or reject a mismatch).
3. **The new thread routes have no HTTP-level test; a session-id leak or cross-user read would pass the suite.** server.ts:98-105. Tests (5). Proof: in a scratch copy, `const pub = t` (leaks session), `listThreads(db,"x")` and `getThread(db,"x",...)` -> `npx vitest run` identical to baseline (158 passed). Fix: GET /api/ask/threads and /:id for own, foreign and missing rows in tests/ac-server.test.ts, asserting no `session` in the body.

## Consider

- **Thread has no turn or size cap; every save rewrites the whole JSON** (ask-threads.ts:28-30). Security (2). Proof: 300 saves of 20 KB answers -> 6.6 MB in one row, 3.4 s synchronous on the event loop, a test expecting <=100 turns fails. Cost lands on the shared process; cap turns or trim old ones.
- **Stop is not really tested.** tests/ask.test.ts askRoute stop test ignores the event name; `res.on("close"` -> `"finish"` stays 35/35 green. Deleting `if (ac.signal.aborted) return;` (ask.ts:94) also stays green, so the stopped:true path through Ask plus askThread is unproven. Tests (1, 2). A real-server test that aborts the fetch and checks the queryFn signal would pin the bug this branch fixed.
- **Prune and list filters lack assertions** (criteria 5 and 9). Removing the age DELETE (ask-threads.ts:29), the `updated_at >=` in listThreads, or lifting the list LIMIT all stay 35/35 green; the age test is masked by the per-user prune. Tests (3, 4). Cheap to fix: one old row with no overflow, one aged u2 row, one 51-row list.
- **Persisted tool steps are unmasked and can hold out-of-project paths or a pasted Grep pattern** (ask.ts ~158, ask-threads.ts:55). Security (3, nit). Proof: saved steps contained `password=hunter2hunter2` and `../etc/passwd`. Owner-only exposure, but now stored 30 days. Run maskSecrets over step.path.
- **Gone detection matches the whole stringified result** (ask.ts `failed = JSON.stringify(m)`). Security (4, nit). Proof: a result with permission_denials pattern "No conversation found" marks the thread gone (`expected true to be false`). Own thread only; match m.errors only.
- UNPROVEN, correctness: reopen race (AskWidget.tsx:130-141) where a slow History fetch aborts a live send and marks the reopened thread's last turn stopped, and overrides a "New thread" click. Traced by reading only, no component harness. Worth a request counter if cheap.
- UNPROVEN, correctness: a 404 `thread_not_found` on a follow-up (thread pruned while panel open) shows a fail notice with no New thread button; resend 404s again.

## Noted

- askThread derives project and question twice and trusts Ask.ask to validate (ask-threads.ts:46,50,65); under fixture mode it stores the string "undefined" (structure 1, proof run).
- The gone text exists three times; Ask's own copy (ask.ts:195) is overwritten by askThread and never sent; the tests match only `/can't be continued/` (structure 2, proof run).
- Four `as any` rows and duplicated row mapping; a column typo (`updatd_at`) passes tsc and only a test catches it (structure 3, proof run).
- getThread returns `session` and the route strips it with `_s` (structure 4; combined with Act on 3).
- ask-place.ts now mixes launcher, step and history helpers; stepSummary and stepLabel treat other tool names differently (unreachable under DRAFT_TOOLS) (structure 5).
- Tests nits: `stopped` never asserted absent on a finished answer; saveTurn owner filter, migration index, criteria 12/16/17 layout claims untested; e2e "just now" timing and module-level `fxThreads` order dependence (unproven, accepted in risks.md for the flaky-dev part).
- historyTime shows a weekday label such as "Wed" for an item 7 days minus a minute old (correctness, nit).
- Jump pill after History then Back may stay up; self-corrects on the first scroll event (unproven, structure and correctness).

## Dismissed

- Cross-owner thread id collision: needs a UUID clash; the PK error is caught and logged (correctness, security).
- Concurrent POSTs on one thread: Ask MAX_USER=1 returns 429 before any thread event, nothing saved (correctness).
- session leaking through list, get, thread event or errors: checked, none (security). Owner isolation, SQL injection, route regex, viewer and origin checks, XSS: no finding (security).
- JSON.stringify(result) reaching the client or logs: not reproduced (security).
- Dead exports (KEEP_DAYS, SavedTurn, Step, HistoryGroup) and duplicated Step/Row types: harmless.
- AskWidget split, plan vs code (ThreadGoneError not built): no mismatch found.
- Date helpers are TZ and locale stable (30 mutations, 3 TZs); midnight grouping correct.

## Agreement map
Correctness and tests independently flagged the empty saved turn after an error (strongest signal, Act on 1). Security and tests both showed the project/session surface is not covered by the suite. Structure produced only nits, consistent with the small server diff. Reviewers did not disagree.

## Blast radius

Method: check-impact on 40265d3..ask-history, reading context-pack.md first. Every item below was run, not read. Scratch scripts live under /private/tmp/claude-501/-Users-167560-KEVIN-Development-CLI-xenon-bot/7fea0ddd-4e16-4f21-8e02-59e977421f77/scratchpad/blast/ (mig.ts, stop.mts, gone.mts, real.mts, sel2.mts, shot.mts); nothing was added to the repo. Run with `npx tsx <file>` (mig.ts needs `node --experimental-transform-types` and a copy of the base db.ts).

The one fact the change is safe because of: `askThread` is the only caller of `Ask.ask`, and it hands the agent the saved `session`, so dropping the in-memory map and owner checks loses nothing. Level 4 (ran it): grep finds one prod caller (server.ts:96); a real-SDK run (gone.mts, real Ask and the installed @anthropic-ai/claude-agent-sdk 0.3.332) resumed a nonexistent session and streamed `thread, error thread_gone`, which settles the first risks.md item (the CLI reports the missing session as a throw the code catches).

### Confirmed
1. **A failed follow-up appends an empty turn (review Act on 1), now reproduced with the real SDK.** src/server/ask-threads.ts:55-66. Proof (real.mts, real `Ask`, real SDK, resume of an existing session, auth failing): `run 1 thread,error:failed`, `run 2 thread,error:failed`, then `turns = [{q:first,a:"real answer"},{q:"follow-up 1",a:""},{q:"follow-up 2",a:""}]`. Each retry after any non-gone failure (usage limit, auth, network) adds a blank turn to the reopened thread and overwrites `session`.

No other confirmed break found.

### Cleared (ran it)
- Migration 7 on an existing DB (mig.ts, base db.ts then new): version 6 to 7, `auth_sessions` row kept, `ask_threads` created, reopening is idempotent, and the base code opens a v7 DB without error (rollback by redeploying the old build works; the table is just ignored).
- viewerBlock (mig.ts): viewer GET /api/ask/threads and /:id pass (null), POST and DELETE on those paths give 403, POST /api/ask still null. The thread routes (server.ts:99-105) sit before the fixture `/api/` catch-all at server.ts:113, so fixture mode serves them too.
- askRoute abort on `res` close (stop.mts, real http server, askThread, Ask, a queryFn that throws on abort like the real SDK; gone.mts abort mode shows the real SDK emits `thread` and no `done` or `error` on abort): client abort mid-stream gives `agent saw abort: 1`, saved `{"a":"partial line\n","stopped":true}`, and the next follow-up returns 200 (the per-user slot is freed; before this change a Stop held it). Normal completion followed by the close event does nothing further.
- Old owner checks: `thread_expired` and `not_your_thread` are referenced nowhere outside ask.ts and tests (grep over src, e2e, docs, .agents); AskWidget handles 404/410/429 on its own. Ownership now comes from `getThread(db, owner, id)`.
- fixtureAsk counter (`fx-N` restarts at 1): the fixture DB is `:memory:` (server.ts:38), so no collision with stored rows.
- Global `select` chevron: only two selects exist (queue Milestone `src/app/queue/page.tsx:74`, Ask Project `AskWidget.tsx:231`), no `multiple`. sel2.mts in Chromium: Milestone content width 147px, no clipping; compact Ask select (max-width 120px) now has 82px of text room against 102px before, but screenshots show the longest label clipped as "Athenix_Fror" both before and after (the native arrow took the space before), so no new clipping. Chevron variable resolves in dark and light.

### Unconfirmed (5)
1. A successful resume may return a new session id; `session` tracks it, the thread id stays the first. Needs an authenticated real two-turn run (the scratch run had no valid token).
2. Stop before the first assistant message saves a thread whose session exists (22 KB transcript on disk, user message present) but a resume of it was not reachable without auth; it may open as can't-continue.
3. Any client disconnect (proxy idle timeout, phone sleep, reload) now aborts the answer and saves it stopped; before, it ran to the end unsaved. Needs the real nginx timeout to size it.
4. Migration number 7 is taken by this branch; every other local branch is at 6, so the first one that adds a migration will clash after merge (it would skip, not run). Needs a merge of two such branches.
5. Chevron look in Safari and Firefox (already in risks.md).

## Falsify

Read-only run over the 3 Act on items plus the blast-radius risk (a duplicate of 1). Code re-read: ask-threads.ts:42-67, server.ts:92-105, ask.ts askRoute (the audit call is after the first event, `audit(db, actor, "ask", String(project))`). Proofs cited from review.md and context-pack.md ("Do not re-derive"), not re-run.

fix: failed run after the thread event is saved as a blank turn (correctness, tests, blast radius). Reproduced twice: proof.test.ts and the real-SDK real.mts (`turns = [..., {a:""}, {a:""}]` after two failed follow-ups). Every user who hits a usage limit, an auth or a network error and retries gets a blank turn per retry; a failed first question becomes a History row with no answer. Harm: wrong state in saved data. Cheapest fix: in askThread, remember a non-gone error and skip the save when the answer is empty (this is criterion 4 extended from "fails before the thread event" to "fails with nothing to show"; not a new rule). The old session then stays, and a first question that failed saves nothing. A partial answer followed by an error is still saved, as today. The "overwrites session" half is unproven (the real run did not show the id changing); the blank turn is what is proven.
fix: audit row names the client project, not the thread's (security). Reproduced (sec.test.ts: `AUDIT target: NHCS_Frontend | agent ran on: NHCS_ESS_MSS`). Path: any signed-in user, including a viewer, posts a saved threadId with another project string; also an honest user who switches the select mid-thread (risks.md says it is allowed). Harm: wrong entry in the owner-only audit trail; the actor is still correct. One-line change, no new rule: resolve the project once and pass the same value to askThread and askRoute. Test gap: the fixture server serves a static /api/audit, so the HTTP suite cannot read the real row; put the resolution in one exported helper in ask-threads.ts and unit test it.
fix: no HTTP-level test of the thread routes (tests). Proven by mutation (`const pub = t`, wrong owner passed: 158 passed). This is a test, not a defensive check. One `it` in tests/ac-server.test.ts against the fixture server, which already serves these routes before the `/api/` catch-all.

### For the fixer
1. src/server/ask-threads.ts: add `failed = false` to the `let` line (:47); in the error branch (:56-59), after the thread_gone `continue`, set `failed = true`; change the save condition at :65 to `else if (seen && id && session && !(failed && !a))`. Test in tests/ask.test.ts: askThread with a run that yields `thread` then `error failed`. (a) New thread: `getThread` is null and `listThreads` is empty. (b) Existing thread with one turn: turns length stays 1 and `session` is unchanged. Both fail on the current code.
2. In ask-threads.ts export `threadProject(db, owner, threadId, requested)` that returns `getThread(...)?.project ?? String(requested)`, and use it for `project` at :46. In server.ts:94-96 call it once before `askThread` and pass the result to both `askThread` (as requestedProject) and `askRoute`. Test in tests/ask.test.ts: save a thread for project A, `threadProject(db, owner, id, "B")` returns "A", and a missing or foreign id returns "B".
3. tests/ac-server.test.ts, inside the fixture-server describe: POST /api/ask as owner (fresh login, as the neighbouring test does for the viewer) to create `fx-N`; GET /api/ask/threads lists it and has no `session` key anywhere in the JSON; GET /api/ask/threads/fx-N returns turns and no `session`; GET with a fresh viewer cookie returns 404 for that id; GET /api/ask/threads/nope returns 404. Prove it by temporarily setting `const pub = t` in the scratch copy: the test must fail. Note: ac-server.test.ts cannot boot in the scratch copy (node_modules symlink), so run it in the main checkout.

### For the user
None. No fix needs a new rule.

### For the PR's open findings
None from these three.

### Dismissed
None. The Consider and Noted items were not in scope for this step.

## Fix

- 746b09a fix(ask): a run that errors (non-gone) with no answer text saves nothing; an existing thread keeps its turns and session. Test fails without it (`expected {id:'s2',...} to be null`).
- 7bc0e55 fix(ask): `threadProject` in ask-threads.ts; server.ts resolves the project once and passes it to `askThread` and `askRoute`. Unit test fails without it (`expected 'B' to be 'A'`).
- ecded19 test(ask): HTTP test of the thread routes in tests/ac-server.test.ts. Fails with `const pub = t` (`to not have property "session"`).
- `npm run lint` passes; `npx vitest run` 166/166.

### Needs your call
None. No fix needed a new rule or setting.
