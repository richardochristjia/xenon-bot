- Fixture login accepts the literal token "fixture" (src/server/auth.ts); only active with XENON_FIXTURE=1. Check: never set that env on the server.
- `/_next/*` is served without a cookie so /login can render (src/server/auth.ts gate); AC17 treats it as static assets. Check: confirm no sensitive data under /_next in production build.
- node:sqlite prints ExperimentalWarning on Node 22.22 and its API may shift. Check: re-run tests on the server's Node version.
- `/ws/terminal/:id` currently destroys the socket after the cookie check (sessions phase wires it). Check in the Sessions phase.
- Cookie Secure flag is omitted only for http loopback publicUrl; a laptop run with a non-loopback http publicUrl gets a Secure cookie the browser drops. Check: laptop login over http://localhost.
- `plane` CLI flag order/`--all` output unverified against the real binary (src/server/plane.ts appends --project/--workspace after the subcommand). Check: run Sync against real Plane.
- Whether `issues list --all` includes Done/Cancelled tickets is unknown; archive only triggers if it does (src/server/sync.ts). Check: Sync after closing a test ticket.
- Wait-start for "oldest wait first" falls back to updated_at (src/lib/domain.ts); no waiting_since column. Check in the UI phase.
- Plane check before the first Sync is unknown and does not block drafting (src/server/sync.ts draftBlockReason). Check: approve flow phase must also call it.
- Sync's PR/merged check (plan step 5) is deferred to the gitea phase.
- Draft SDK option names (`tools`, `permissionMode: "dontAsk"`, `outputFormat`, `settingSources: []`) come from sdk.d.ts and were never run against the real SDK (src/server/draft.ts). Check: Draft prompt on a real ticket; confirm only Read/Grep/Glob run and a structured result returns.
- Draft agent cannot run `plane issues view`; the ticket text is inlined from Sync data (body_html is raw HTML). Check: a ticket with a rich description.
- Draft reuses an existing worktree without re-fetching; Approve (sessions phase) must sync 1 before use (src/server/worktree.ts).
- `plane issues state/comment` argv (`--state`, `--body-file`, trailing --project) is unverified against the real binary (src/server/plane.ts). Check: Post to Plane on a test ticket.
- Writeback retry waits 5 s inside the request for POST /comment, so the owner's click can take ~5 s on failure (src/server/writeback.ts).
- Skip only sets archived=1 locally; no milestone value for it. Check in the UI phase.
- node-pty's prebuilt `spawn-helper` lost its exec bit after install (posix_spawnp failed); package.json postinstall chmods it. Check: `npm ci` on the server, then start one session.
- `claude` argv (`--session-id`, `--settings`, `-n`, positional first prompt) and hooks via `--settings` are only asserted against a fake pty (src/server/runner.ts). Check: approve a test ticket and see forge start with status updates.
- Concurrent double-approve can pass the cap check twice because worktree prep is async (src/server/sessions.ts approve). Check: click Approve on 3 tickets quickly with maxConcurrent 2.
- A queued ticket whose sync 1 is refused on dequeue is dropped from the queue and only emits `session.blocked` (src/server/sessions.ts startNext); no UI or notification yet. Check in the UI phase.
- Terminal WS accepts any text frame as keystrokes unless it parses as a resize JSON object (src/server/sessions.ts attachTerminal). Check: paste JSON with a `type` key into a real terminal.
- Hook command needs `curl` in the session env and the server reachable on 127.0.0.1:<port> (src/server/hooks.ts). Check on the server behind the reverse proxy.
- Fixture mode has no approve path (FakePty exists in src/server/fixture.ts but is not wired). Check in the UI/e2e phase.
- Plane writes on approve are fire-and-forget; ticket state in Plane may lag the app by the 5 s retry (src/server/sessions.ts start).
- Playwright's Chromium may not be installed for the installed `playwright` version (src/server/thumbnail.ts); a failed shot yields `thumbnailUrl: null`. Check: `npx playwright install chromium`, open a Lavish URL in a session.
- Gitea API shape (`/pulls?state=open`, `head.ref`, `base.ref`, PATCH `{base}`) and `Authorization: token` are asserted only against a stub fetch (src/server/gitea.ts). Check: open a PR from an `xenon/<ref>/` branch and Sync.
- Gitea polling runs every 15 s for planning/plan_ready/shipping/pr_open tickets; a PR opened and the pty exited within the same window is covered only by `beforeEnd` (src/server/sessions.ts). Check: ship a trivial ticket end to end.
- Lavish URL regex matches `lavish.localUrl` prefix in pty text; line-wrapped URLs split by the terminal width may be cut (src/server/detectors.ts). Check: a real forge session with a long Lavish URL.
- `tickets.review` is never cleared after a session ends, and `review.waiting` is derived (session waiting_on_you + review) (src/server/api.ts state). Check in the UI phase.
- Projects CRUD and settings edits beyond UI prefs are not implemented (src/server/api.ts). Check in the UI phase if Settings needs editing.
- Notification kind `writeback_failed` (writeback.ts) differs from HANDOFF kinds waiting/error/success. Check in the UI phase mapping.
- "Latest from Plane" sorts by updatedAt, not first-seen (state omits first_seen_at; src/app/page.tsx). Check: add firstSeenAt to GET /api/state in Part B or accept.
- Light theme and Avatar were not checked visually in a browser, only SSR-rendered and type-checked (src/app/globals.css). Check: open / and /queue in both themes in fixture mode.
- Ticket "Reset to draft" restores the text loaded when the page opened; autosave overwrites drafts.prompt so the original is lost after a reload (src/app/tickets/[ref]/page.tsx). Check: edit, reload, Reset.
- Milestone timeline has no timestamps (no history stored) and ticket description is Plane HTML reduced to plain text (src/components/parts.tsx). Check: a ticket with lists and links.
- Terminal, split view, shortcuts and light theme were only smoke-tested in system Chrome against the fixture (Playwright's Chromium is not installed). Check: e2e phase, plus a real session in the browser.
- Global `n` and Agents peek y/n share a key; `n` defers while `.peek[data-reply]` exists (src/components/Shell.tsx). Check: select a waiting agent and press n.
- Terminal reconnect shows "lines restored" from newline count of the first 500 ms of replay (src/components/Terminal.tsx). Check: reload a long real session.
- `/api/checks` runs `claude --version` on each call (src/server/api.ts); Settings calls it on every page load. Check: slow CLI start.
- Queued ticket dropped by a refused sync 1 still has no UI; Skip still has no milestone (earlier risks unchanged).
- deploy/nginx.example.conf: the login cookie has no Domain (src/server/auth.ts:28), so the lavish.<domain> host cannot see it and auth_request will always 401. Check: log in, open Open review on the server; fix by adding Domain=<parent> to the cookie or serving Lavish under the app host.
- `xenon doctor` matches the owner id by substring in `plane --json auth status` output and checks Gitea via GET /api/v1/repos/<owner>/<repo>; both shapes unverified (src/server/doctor.ts). Check: run `npm run doctor` on the server.
- axe scan and e2e run only in dark theme against fixture data on Chromium (e2e/app.spec.ts); light theme contrast, S-state banners and real terminal output are unchecked. Check: repeat the axe scan with data-theme=light.

## Risks from review
- Terminal WS and session input accept any Origin (A5); HMR socket unauthenticated outside production (A6); skipped tickets reappear after sync (A4); concurrency cap raceable (A2, A3). Scratch server on 127.0.0.1:4777 from the security proof was targeted for kill.

- Blast radius (review step): B1 tracked .agents/workflow.json blocks restarts (sessions.ts:38); B2 info/exclude is the user main checkout shared one (sessions.ts:39); B3 merged-to-wrong-base PR still sets Plane Done (gitea.ts:96). Details in review.md "Blast radius".

## Risks from falsify
- A6 HMR socket unauthenticated in non-production runs (left open); B1 tracked workflow.json blocks restarts, none of the configured repos track it (left open); B3 wrong-base merge sets Plane Done per spec (left open).
- A4 fix: a skipped ticket that later goes to Done/Cancelled in Plane and is then reopened comes back (its skip is lost once it passes through Done) (src/server/sync.ts).
- A5 fix: opening the app on any origin other than publicUrl (e.g. 127.0.0.1 when publicUrl says localhost, or a second hostname behind nginx) gets 403 on login, every POST and both WebSockets (server.ts). Check: open the server URL exactly as configured.
- A1 fix: the login rate limit trusts X-Real-IP from any loopback peer; another local process can spoof it (single-owner host, low). Needs `proxy_set_header X-Real-IP` in the real nginx config, not only the example.
- The fixture-server test (tests/ac-server.test.ts) starts `next dev` in this checkout; a concurrent `npm run dev` may clash on the .next/dev lock. It sets NODE_ENV=development, because under vitest's NODE_ENV=test Next appended `.next/dev/dev/types/**/*.ts` to tsconfig.json.

- `next build` does not type check (TS 7 vs Next 16.2 JS API); `npm run lint` is the only type gate. Revisit when Next supports TS 7.
