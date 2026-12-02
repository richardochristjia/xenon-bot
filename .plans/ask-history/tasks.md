## Commit the sideways-scroll fix
- [x] Run lint and `npx vitest run tests/ask.test.ts tests/core.test.ts` on the uncommitted fix
- [x] Commit the 6 source/test files as `fix(ask): keep long step text and citations from scrolling sideways`

## Thread store and server
- [x] Append the `ask_threads` migration to `src/server/db.ts`
- [x] Add `src/server/ask-threads.ts`: listThreads, getThread, saveTurn (with prune), markGone, askThread wrapper
- [x] Change `Ask.ask` to take `resume`, drop the in-memory thread map and owner checks, yield `thread_gone` on "No conversation found"; on a non-success `result` remember it and throw after the loop instead of at once, so a thrown "No conversation found" from the iterator is still seen
- [x] `askRoute`: abort the agent on `res.on("close")`, not `req.on("close")` (req 'close' fires when the body is read, so Stop never reached the server); keep the audit-throw test's mock `res` working
- [x] Wire `askThread` into `POST /api/ask` and add `GET /api/ask/threads` and `GET /api/ask/threads/:id` in `server.ts`
- [x] Make `fixtureAsk(resume)` give each new thread a unique id and echo a resumed one
- [x] Unit tests in tests/ask.test.ts: migration (file DB at user_version 6 gains `ask_threads`, user_version 7; `MIGRATIONS` is not exported), store, wrapper (save, append, stop, 404, 410, gone, 429 before any event), Ask resume (switch the `threadId: "s1"` calls to `resume`; trim the owners test to input checks) and gone detection (result text and thrown text), askRoute stop aborts the agent; viewerBlock GETs in tests/core.test.ts

## Widget: scrolling, chevron, thinking card, steps pill
- [x] Add helpers `stepSummary`, `stepLine`, `nearBottom` with unit tests
- [x] Add steps to `Turn`, the thinking card, trailing dots and the steps pill; remove the old `.ask-status` line; `reset()` also clears the open-steps set and `jump` and sets `follow.current = true`
- [x] Wrap `.ask-body` in a non-scrolling `position: relative` wrapper (flex 1, min-height 0) so the Jump pill stays put; follow-at-bottom scrolling with the Jump to latest pill; thin scrollbar and overscroll contain on `.ask-body`
- [x] Custom select chevron per theme for every `select`; keep `.search` unchanged
- [x] e2e: steps pill and select style on the real fixture; thinking card and jump pill with a stubbed `window.fetch` for `/api/ask` (test-controlled ReadableStream, since the fixture answers instantly); no fixture change

## Widget: History view and can't-continue
- [x] Add helpers `historyGroup`, `historyTime` with unit tests (local-date `now` so the test is timezone-proof)
- [x] Add History, Back and clock icon paths and an `.ask-ib:disabled` rule
- [x] History button (disabled while busy), History header, History list in its own scroller (not `.ask-body`/`log`) with groups, current-row outline `var(--link)`, empty state, error and Retry; hide the composer; CSS for full-screen centring and mobile 44px
- [x] Reopen a thread (turns, steps, project, gone notice, `follow = true`, `setJump(false)`, clear open steps); 404 shows the error and refreshes the list
- [x] Back to chat sets `follow.current = true` and scrolls on `view` change (add `view` to the scroll effect); `reset()` sets `view` to chat
- [x] Gone notice replaces the expired notice (rename kind); `drop` can skip restoring the question; handle 404, 410 and the `thread_gone` stream error; asking off when gone
- [x] e2e: ask, open History, reopen, follow-up appends (assert the row by its title)
- [x] e2e with stubbed routes: empty state, groups and current row, gone thread opens with the notice and asking off, History disabled while an answer runs

## Verification
- [x] AC1: the sideways-scroll fix is committed on its own and its tests pass
- [x] AC2: the `ask_threads` migration applies on a fresh DB and on a previous-version DB
- [x] AC3: a finished answer saves owner, project, title, masked answer, steps and session; a follow-up appends to the same thread
- [x] AC4: a stopped answer saves `stopped: true`; a failure before any thread event saves nothing
- [x] AC5: GET /api/ask/threads lists only the caller's threads, newest first, at most 50, none older than 30 days, without turns
- [x] AC6: GET /api/ask/threads/:id returns the caller's thread; 404 for another user's, unknown or expired
- [x] AC7: POST /api/ask with another user's or an unknown threadId gives 404 and saves nothing; a gone thread gives 410 thread_gone
- [x] AC8: a resume that fails with "No conversation found" streams thread_gone and marks the thread gone without saving a turn
- [x] AC9: saving prunes rows older than 30 days and the user's rows beyond the newest 50
- [x] AC10: a viewer can list and open their own threads and still can't call non-ask write routes
- [x] AC11: Ask keeps no in-memory thread map; resume uses the saved session
- [x] AC12: the thinking card shows the agent, dots and current step on one line; a long step never scrolls the chat sideways
- [x] AC13: after the answer, a collapsed steps pill opens to list each step without sideways scroll
- [x] AC14: scrolling up while streaming keeps the view and shows Jump to latest; clicking it scrolls down and hides it; at the bottom the view follows
- [x] AC15: `.ask-body` has a thin scrollbar and overscroll-behavior contain
- [x] AC16: every select has appearance none, the custom chevron and 28px right padding; `.search` unchanged
- [x] AC17: History groups Today / This week / Older, shows the 2-line title and project · time, outlines the open thread, and shows the empty state
- [x] AC18: reopening a thread from History shows its turns and steps, and a follow-up continues it
- [x] AC19: a gone thread opens to read with the can't-continue notice and asking off; New thread works
- [x] AC20: the History button is disabled while an answer is running
- [x] AC21: lint, typecheck, vitest and the e2e suite (scratch copy on port 4611) pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record Updates in plan.md, write those exact entries (the amended entry and the 4 new ones) into `.agents/RECORD.md`; (2b) if the implementation diverged, do not write a wrong entry: surface the divergence in the final summary

## Manual checks
- [ ] manual: ask, restart Xenon, reopen the thread from History, ask a follow-up; it continues with context
- [ ] manual: delete the session transcript under `~/.claude/projects/<cwd-slug>/`, reopen and ask; the can't-continue notice shows and the thread is gone afterwards
- [ ] manual: a viewer and the owner in two browsers each see only their own threads
- [ ] manual: on a phone (<600px) the History view and thinking card fit the sheet with no sideways scroll
- [ ] manual: the select chevron in light and dark theme, in Chrome, Safari and Firefox
