# Context pack

BASE: 40265d3419c1ba134de8a0feccd9663b70c496c1 (merge-base of codebase-chat and ask-history; branch commits 5430355..176ac5f)
CHANGED: 11 source/test/e2e/css files, +631/-64 (plus .agents/RECORD.md +6/-2 and plan-folder docs)

## What this change does
Persists Ask chat threads in SQLite (`ask_threads`, 30 days, 50 per user) and lets a thread be reopened and continued via the saved agent session. Adds `GET /api/ask/threads` and `/:id`. In AskWidget: a History view, a can't-continue (gone) notice, a thinking card, a steps pill, a Jump to latest pill, and a custom select chevron. Commit 5430355 is the standalone sideways-scroll fix.

## Files
- `server.ts:92-106` — routes: POST /api/ask now goes through `askThread`; new thread list and get routes; `session` is stripped from the get response
- `src/server/ask-threads.ts` (new) — store (listThreads, getThread, saveTurn with prune, markGone) and `askThread` wrapper that checks the thread, resumes, forwards events and saves the turn in `finally`
- `src/server/ask.ts:133,150,194` — `Ask.ask` takes `resume` (no in-memory thread map, no owner checks); non-success `result` is thrown after the loop; `GONE` regex yields error `thread_gone`; `askRoute` aborts on `res` close
- `src/server/db.ts:55` — appends migration 7, `ask_threads` table plus owner index
- `src/server/fixture.ts:201` — `fixtureAsk(resume)`: unique thread id per new thread, echoes a resumed one, adds a Grep step and a long-path line
- `src/lib/ask-place.ts` — pure helpers: stepLabel, stepSummary, stepLine, nearBottom, historyGroup, historyTime
- `src/components/AskWidget.tsx` — widget state `view` (:71), loadHistory (:120), reopen (:130), backToChat (:129), `drop` (:148), follow-at-bottom and Jump (:90, :191, :275)
- `src/app/globals.css` — select chevron (:127), `.ask-bodywrap`/`.ask-body` (:271), `.ask-hist` (:275), `.ask-jump` (:308), thinking card and steps pill, mobile 44px
- `tests/ask.test.ts` (+195) — migration, store, wrapper, Ask resume and gone, askRoute stop, helpers
- `tests/core.test.ts` (+1) — viewer GETs for the new routes
- `e2e/app.spec.ts` (+133, tests at :868, :916, :946) — thinking card and jump pill (stubbed `window.fetch`), history reopen, empty/groups/gone/disabled (stubbed routes)

## API contracts
- `POST /api/ask` body `{project, question, threadId?}` → NDJSON stream of `AskEvent` (`src/server/ask.ts:119-121`): thread{id}, text, tool{name,path}, blocked, done, error{code,message}. 404 `thread_not_found` for an unknown or foreign threadId, 410 `thread_gone`, 429 `busy`, 400 `bad_question` (`ask-threads.ts:44-45`, `ask.ts:137-139`). Stream error `thread_gone` is sent on "No conversation found".
- `GET /api/ask/threads` → `{threads: [{id, project, title, updatedAt}]}`, owner only, newest first, max 50, 30 days, no turns (`ask-threads.ts:11`)
- `GET /api/ask/threads/:id` → `{id, project, title, turns: SavedTurn[], gone, updatedAt}`, 404 `not_found` (`ask-threads.ts:16`, `server.ts:100`). `SavedTurn` = `{q, a, blocked, steps, stopped?}` (`ask-threads.ts:5`).
- Viewer role may GET anything and POST /api/ask only (`src/server/auth.ts:25-29`).

## Test entry points
- `npx vitest run tests/ask.test.ts tests/core.test.ts` — server, store, helpers, viewerBlock
- `npx vitest run` and `npm run lint` (this is `tsc --noEmit`)
- e2e: `npx playwright test` boots the fixture on port 4600 (`playwright.config.ts:5-11`); the port is also hardcoded in `e2e/app.spec.ts`. The run uses a scratch copy of the repo on port 4611: sed 4600 to 4611 in `playwright.config.ts` and `e2e/`. Production mode (`npm run build`, `XENON_E2E_PRODUCTION=1`) passes 38/38. `next dev` is flaky on first compile (5s timeouts in unrelated tests). Do not run e2e in the main checkout.
- No `.harness/` fixture exists in the checkout; the app's own `XENON_FIXTURE=1` mode is the fixture.

## Acceptance criteria (plan.md:410-442, verbatim)
1. The sideways-scroll fix is committed on its own, and its tests pass.
2. A new `ask_threads` migration applies on a fresh DB and on a DB at the previous version.
3. After an answer finishes, the thread is saved with the owner, project, title (the first question), the masked answer, its steps and the session. A follow-up appends a turn to the same thread id.
4. A stopped answer is saved with `stopped: true`. An answer that fails before any thread event saves nothing.
5. `GET /api/ask/threads` lists only the caller's threads, newest first, at most 50, none older than 30 days, without turns.
6. `GET /api/ask/threads/:id` returns the caller's thread with turns. It returns 404 for another user's thread, an unknown id or one older than 30 days.
7. `POST /api/ask` with another user's or an unknown `threadId` returns 404 and saves nothing. With a thread marked gone, it returns 410 `thread_gone`.
8. A resume that fails with "No conversation found" streams an `error` with code `thread_gone` and marks the thread gone, without saving a turn.
9. Saving prunes rows older than 30 days, and this user's rows beyond the newest 50.
10. A viewer can list and open their own threads, and still can't call any non-ask write route.
11. `Ask` no longer keeps an in-memory thread map. Resume uses the saved session.
12. While waiting, the thinking card shows the agent, dots and the current step on one line. A long step never makes the chat scroll sideways.
13. After the answer, a collapsed pill reads "Looked at N files · searched M times". Opening it lists each step, and the list doesn't scroll sideways.
14. If you scroll up while an answer streams, the view stays put and "Jump to latest" appears. Clicking it scrolls to the bottom and hides it. At the bottom, the view follows the stream.
15. `.ask-body` has a thin scrollbar and `overscroll-behavior: contain`.
16. Every `select` has `appearance: none`, the custom chevron and 28px right padding. `.search` is unchanged.
17. History groups threads into Today / This week / Older, shows the title (2 lines max) and project · time, and outlines the open thread. The empty state shows "No past threads yet".
18. Reopening a thread from History shows its turns and steps, and asking a follow-up continues it.
19. A thread marked gone opens to read, shows "This conversation can't be continued. Start a new thread to keep asking.", and has asking off. New thread works from there.
20. The History button is disabled while an answer is running.
21. Lint, typecheck, `npx vitest run` and the e2e suite all pass.
- manual: resume a real thread after restarting Xenon; it continues with context (needs the real agent).
- manual: delete a session transcript under `~/.claude/projects/<cwd-slug>/`, reopen and ask; can't-continue notice, thread gone afterwards.
- manual: viewer and owner in two browsers each see only their own threads.
- manual: on a phone (<600px) History and the thinking card fit with no sideways scroll.
- manual: select chevron in light and dark, Chrome, Safari and Firefox.

## Do not re-derive
- The thread id is the first SDK session id; `session` holds the latest and is what `resume` uses (`ask-threads.ts:47-51`). It never leaves the server (`server.ts:103`).
- The turn is saved in `askThread`'s `finally`: stopped means no `done` or `error` seen (`ask-threads.ts:62-66`). A run with no `thread` event saves nothing.
- Gone detection has two paths: a thrown "No conversation found" and a non-success `result` (thrown after the loop). Whether the real CLI uses the result or the throw is unverified (risks.md).
- `req.on("close")` fires when the body is read, so Stop never aborted; `res.on("close")` is the fix (`ask.ts` askRoute). The fixture ignores the abort signal, so e2e cannot cover Stop.
- The audit row's project is the one the client sent; a resumed agent uses the saved project (`server.ts:94-96`).
- Known and accepted (risks.md): a reopened thread whose project is no longer configured shows the first project in the select; History error and 404-on-reopen paths and `thread_gone` in the browser have no e2e; real streaming-with-scroll is only checked by hand.
- Do not flag as new: `.plans/*` and `.agents/RECORD.md` edits are docs; Record updates are task-list item "Record Updates".

## Diff
The diff is not inline (631 changed lines in source, tests and e2e). Print a group with `git diff 40265d3419c1ba134de8a0feccd9663b70c496c1..ask-history -- <paths>`:
- server: `server.ts src/server`
- lib and widget: `src/lib/ask-place.ts src/components/AskWidget.tsx src/app/globals.css`
- tests: `tests e2e`
- docs: `.agents/RECORD.md`
