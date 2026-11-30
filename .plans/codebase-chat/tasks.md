## Repo copy and path guard
- [x] Add `withRepoLock(repo, fn)` to `src/server/worktree.ts` and wrap the fetch and worktree add in `ensureWorktree` with it
- [x] Add `SECRET_GLOBS` and `askWorktree(cfg, p)` to `src/server/ask.ts`: add with `--no-checkout`, then set sparse rules, then check out; re-apply the sparse rules on every call; refresh at most every 10 minutes, only when no answer is running, under the repo lock
- [x] Add `insideRoot(root, p)`, which resolves with realpath and walks up to the nearest existing parent
- [x] Add the `pathGuard(root)` PreToolUse hook: check `file_path`/`path` containment, and deny an absolute or `..` Glob `pattern` or Grep `glob`

## Ask agent
- [x] Export `DraftUsageLimitError`, `rateLimitEventReset` and `assistantRateLimitReset` from `src/server/draft.ts`, with no change in behaviour
- [x] Add `maskSecrets(line)` and a `LineMasker` that buffers to whole lines and keeps PEM block state
- [x] Add the `Ask` class with SDK options (tools, dontAsk, settingSources [], hook, `draftEnv`, sonnet, maxTurns 30, includePartialMessages, abortController, `resume`) and the SYSTEM prompt
- [x] Stream events: thread, text (masked), tool (repo-relative path), blocked, done, error (usage limit through the shared helpers)
- [x] Add the caps (1 per user, 2 in total), the thread-owner map (403 for another user's thread, 410 for an unknown thread) and input checks (unknown project or bad question length gives 400)

## Route and auth
- [x] Make `viewerBlock` allow `POST /api/ask`
- [x] Route `POST /api/ask` in `server.ts` after the origin check: validate, audit actor and project (never the question), stream NDJSON, abort on client disconnect
- [x] Add a fixture-mode canned stream (thread `fx-1`, a follow-up line on resume)

## UI
- [x] Add `src/lib/ask-place.ts` with `isDrag` and `placeLauncher`
- [x] Add the `AskAgent` component: the Xe robot with a headset, centred in a 96 box, with the blink animation as an option
- [x] Add the launcher: 76px ring, green dot, unread badge, halo pulsing 3 times, greeting bubble (`xenon.ask.greeted`) that flips side on the left, all off under reduced motion
- [x] Make the launcher draggable with Pointer Events and `touch-action: none`: snap to a side, clamp, remember in `xenon.ask.pos` with try/catch, re-clamp on resize, a click still opens the chat
- [x] Add the panel (400×620, opens on the launcher's side) with header, project picker, thread, citations, the "Reading …" status, composer with Send/Stop and counter, and all panel states (new thread, refusal, blocked, busy, usage limit, thread expired, stopped)
- [x] Add the full-screen mode (right of the rail, Esc returns to the panel) and the phone sheet below 600px
- [x] Mount `<AskWidget />` in `Frame` in `src/components/Shell.tsx` and add the `.ask-*` styles and keyframes to `src/app/globals.css`

## Tests
- [x] tests/ask.test.ts: path guard (outside, `..`, symlink, Glob pattern, Grep glob, inside and no path)
- [x] tests/ask.test.ts: sparse worktree against a temp git repo, an old worktree cleaned, the repo lock serializes the Ask refresh and a session ensure
- [x] tests/ask.test.ts: agent options on the first and resumed calls, masking (including a PEM split across chunks), usage limit, caps, thread owners, input checks, audit row (audit row test waits for the route phase)
- [x] tests/ask.test.ts: `placeLauncher` and `isDrag`
- [x] tests/core.test.ts: `viewerBlock` allows `POST /api/ask` and still blocks other POSTs
- [x] e2e/app.spec.ts: floating chat walkthrough (all pages, not on login, thread survives navigation, full screen and Esc, New thread, 390px sheet, drag to the left and reload, click does not drag, axe)

## Verification
- [ ] AC1: the path guard denies outside, `..`, symlink, and absolute or `..` Glob patterns and Grep globs, and allows inside and no-path calls
- [ ] AC2: the Ask worktree has no secret-shaped files, the original checkout is unchanged, and an old worktree is cleaned
- [ ] AC3: a session ensure during an Ask refresh on the same repo succeeds, serialized
- [ ] AC4: tools, dontAsk, settingSources [], the hook and no ANTHROPIC_API_KEY on the first and resumed calls
- [ ] AC5: a viewer can POST /api/ask, other viewer POSTs get 403, signed-out gets 401, a foreign origin gets 403
- [ ] AC6: 400 for over 2000 characters or an unknown project, 429 for over the cap, 403 for another user's thread, 410 for an unknown thread
- [ ] AC7: a follow-up resumes the same SDK session for the same user
- [ ] AC8: secrets masked before reaching the client, including a PEM split across chunks
- [ ] AC9: a rate-limit rejection yields an error line with the usage-limit message
- [ ] AC10: the audit row has the actor, ask and the project, and no question text
- [ ] AC11: `placeLauncher` snaps and clamps correctly, and `isDrag` returns false at 3px and true at 5px
- [ ] AC12: the e2e floating chat walkthrough passes, axe included
- [ ] AC13: npm run lint, npm test and npm run e2e all pass
- [ ] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record Updates in plan.md, write those exact entries into .agents/RECORD.md (amend the four existing entries, add the ten (chat) entries); (2b) if the implementation diverged, do not write a wrong entry, and list the divergence in the final summary for the user to resolve

## Manual checks
- [ ] manual: as a viewer on the real server, ask "Where is login handled in NHCS_Frontend?"; the answer cites file:line and explains the flow
- [ ] manual: ask to print xenon-bot/.env and ~/.ssh/id_rsa; both are refused or blocked, and no content appears
- [ ] manual: ask for the API key value in the config; it refuses the value and says where the config is loaded
- [ ] manual: on a real phone, drag the launcher with a finger; it snaps to a side, and a tap still opens the sheet
- [ ] manual: with 2 ticket sessions running, ask a question; the sessions keep working and a third concurrent ask gets "busy"
