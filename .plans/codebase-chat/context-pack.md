# Context pack

BASE: main (merge base 04d8ece; branch commits 5d4f928..70dd295)
CHANGED: 23 files, +1382/-11 (15 source/test files, +879/-11; the rest is .plans and .agents/RECORD.md)

## What this change does
Adds a read-only "Ask Xenon" codebase chat. Viewers and owners ask questions about a project repo through `POST /api/ask`. A Claude agent answers from a sparse worktree of origin/<base> with only Read/Grep/Glob. A floating, draggable chat widget streams the NDJSON answer. Spec: `.plans/codebase-chat/plan.md` (Acceptance Criteria at :258).

## Files
- `src/server/ask.ts` (new) — `SECRET_GLOBS`, `askWorktree` (:25), `insideRoot` (:51), `pathGuard` PreToolUse hook (:63), `maskSecrets`/`LineMasker`, `Ask` class (caps, thread owners, SDK call), `AskError`, `askRoute` (streams NDJSON, audits)
- `src/server/worktree.ts` — adds `withRepoLock` (per-repo promise chain); `ensureWorktree` now runs under it
- `src/server/draft.ts` — only adds `export` to `DraftUsageLimitError`, `rateLimitEventReset`, `assistantRateLimitReset`. No behaviour change.
- `src/server/auth.ts:28` — `viewerBlock` lets `POST /api/ask` through for viewers
- `server.ts:92` — route `POST /api/ask` (before Next), `new Ask(cfg, env)`, fixture mode uses `fixtureAsk`
- `src/server/fixture.ts` — `fixtureAsk` canned stream (thread `fx-1`)
- `src/lib/ask-place.ts` (new) — `placeLauncher`, `isDrag` (pure drag math)
- `src/components/AskWidget.tsx` (new) — launcher, greeting, drag, panel, full screen, mobile sheet, `AskAgent` mascot
- `src/components/Shell.tsx` — mounts `AskWidget`; `src/app/globals.css` — widget styles
- `tests/ask.test.ts` (new), `tests/ac-server.test.ts`, `tests/core.test.ts`, `e2e/app.spec.ts` (+76) — tests
- `.agents/RECORD.md` — record update

## API contracts
- `POST /api/ask` body `{project: planeLabel, question: string<=2000, threadId?: string}`; declared at `server.ts:92`, validated in `Ask.ask` (`ask.ts:135`).
  - 200 `application/x-ndjson`, one JSON per line, type `AskEvent` (`ask.ts:128`): `thread{id}`, `text{text}`, `tool{name,path}`, `blocked`, `done`, `error{code,message}`.
  - Errors before the stream, as JSON `{error,message}`: 400 `bad_project`/`bad_question`, 403 `not_your_thread`, 410 `thread_expired`, 429 `busy`.
  - Auth: signed-out 401, foreign Origin 403 (existing middleware). Audit row: actor, `ask`, project, never the question (`askRoute`).
- Caps `MAX_USER=1`, `MAX_TOTAL=2` (`ask.ts:131`). Threads live in memory only (lost on restart, 410).
- SDK options (`run`, `ask.ts:~165`): tools `DRAFT_TOOLS` (`draft.ts:40`) = Read/Grep/Glob, `dontAsk`, `settingSources: []`, `env: draftEnv(...)` (`draft.ts:43`, no API key), `resume: threadId`.

## Test entry points
- `npx vitest run tests/ask.test.ts` — path guard, repo lock, worktree sparse rules, masking, Ask options/caps/owners, askRoute audit, launcher math
- `npx vitest run tests/core.test.ts` — `viewerBlock` cases (:166)
- `npx vitest run tests/ac-server.test.ts` — POST /api/ask auth (:74); fails here when a dev server holds `.next/dev`
- `npm run e2e` (Playwright, fixture mode, `e2e/app.spec.ts:~780`), `npm run lint` (`tsc --noEmit`), `npm test`

## Acceptance criteria
Verbatim in `.plans/codebase-chat/plan.md:258-286` (13 automated, 5 manual). Summary:
1. Path guard denies absolute, `../`, symlink escape, absolute/`..` Glob/Grep patterns.
2. Ask worktree has no secret-shaped files; the original checkout is untouched; an old `_ask` worktree is cleaned.
3. `ensureWorktree` and an Ask refresh on one repo serialize and both succeed.
4. Agent tools are exactly Read/Grep/Glob, `dontAsk`, `settingSources: []`, the hook, no `ANTHROPIC_API_KEY`, on first and resumed calls.
5. Viewer can POST `/api/ask`; other viewer POSTs 403; signed-out 401; foreign Origin 403.
6. 400 for over 2000 chars or unknown project; 429 for a 2nd ask by one user or a 3rd overall; 403 for another user's thread; 410 for an unknown thread.
7. A follow-up resumes the same SDK session. 8. Secrets masked, including a split PEM block. 9. Rate limit yields the "Claude usage limit reached" error line. 10. Audit row has no question text.
11. `placeLauncher`/`isDrag` snap, clamp and threshold values. 12. e2e flows and axe. 13. lint, test and e2e pass.
- manual: viewer asks where login is handled and the answer cites `file:line`
- manual: asks to read `.env` and `~/.ssh/id_rsa` are refused or blocked
- manual: asking for an API key value refuses the value but names where it is loaded
- manual: finger drag on a real phone snaps, and a tap opens the sheet
- manual: with 2 ticket sessions running, an ask works and a third concurrent ask gets "busy"

## Do not re-derive
- Secrecy comes from the sparse worktree (`SECRET_GLOBS`). `pathGuard` only does containment (`ask.ts:63`).
- `draft.ts` read-outside-repo gap is deliberately out of scope (plan Anti-Goals :296).
- Fixture mode (`server.ts:93`) never calls the SDK; e2e uses `fixtureAsk`.
- `blocked` events can lag one SDK message (denials counted in the hook, emitted in the loop).
- Known, not part of this change (risks.md): `tests/ac-server.test.ts` and e2e on port 4600 fail while a dev server runs, so they ran in a repo copy on 4611 (38/38 passed). The "Shortcuts" e2e flaked once (`app.spec.ts:391`). Touch drag is untested by e2e. `maskSecrets` can over-mask prose like "token: handling".
- Read-only review: do not run `npm run e2e` or the ac-server test against this checkout while the dev server is up.

## Diff
Diff is not inline (over budget). Print per group, with `BASE=04d8ece`:
- Server: `git diff $BASE...HEAD -- server.ts src/server`
- UI: `git diff $BASE...HEAD -- src/components src/lib src/app/globals.css`
- Tests: `git diff $BASE...HEAD -- tests e2e`
- Record and plan: `git diff $BASE...HEAD -- .agents .plans`
