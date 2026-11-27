## Scaffold and core
- [x] Scaffold Next.js 16 + TypeScript app with vitest, Playwright, tsx and scripts `dev`, `build`, `start`, `lint`, `test`, `e2e`
- [x] `server.ts` custom server: config load, bind guard, Next handler, WS upgrade routing (events, terminal, Next HMR in dev)
- [x] `src/server/config.ts` with `xenon.config.example.json` and `.env.example`, validation errors naming the key
- [x] `src/server/db.ts` on `node:sqlite` with migrations for tickets, drafts, sessions, writebacks, notifications, audit, auth_sessions, settings
- [x] `src/server/auth.ts`: Plane-token login, hashed cookie sessions (7 days), rate limit, middleware for pages/API/WS; logout
- [x] `src/server/audit.ts` and `src/server/events.ts` (bus + `/ws/events`, preview throttle)
- [x] `src/server/fixture.ts`: fixture mode with HANDOFF sample data and S1–S10 toggle

## Plane sync and queue model
- [x] `src/server/plane.ts`: `plane` CLI wrapper with `PLANE_CLI_PROFILE`, JSON parsing, error envelope mapping
- [x] `src/server/sync.ts`: Sync (issues, labels, members), upsert with first_seen_at, changed_since_draft, archive Done/Cancelled, sync events
- [x] Plane check: missing labels and foreign Frontend Work members; block drafting while a foreign member exists
- [x] Default sort and waiting-on-you derivation (HANDOFF §3) in `src/lib/domain.ts`
- [x] Auto-sync timer (off by default) that never drafts

## Draft agent and gate 1
- [x] `src/server/worktree.ts`: create detached worktree from fetched `origin/<base>` under `worktreeRoot`
- [x] `src/server/draft.ts`: label rule before any SDK call, SDK query with read-only tools/structured output/allowlisted env, `[Bug]` rule, draft events
- [x] Ticket API: get, prompt autosave, draft, redraft, skip, comment (Post to Plane via `--body-file`)
- [x] `src/server/writeback.ts`: Plane state/comment with log rows, one auto-retry, manual retry endpoint

## Sessions
- [x] Approve flow: Plane check gate, cap/queue with positions, sync 1 (fetch, clean/commit-free check, checkout origin/development), workflow.json + info/exclude, write-back, slot pick
- [x] `src/server/runner.ts`: `SessionRunner` interface and `HostRunner` (node-pty, argv, exact env allowlist, scrollback ring buffer)
- [x] `src/server/hooks.ts`: per-session settings file + token, `/internal/hooks/:sid` mapping to status and current tool
- [x] `src/server/sessions.ts`: start next on exit, failed on exit without PR, restart, resume after server restart, quick reply input
- [x] `/ws/terminal/:id`: scrollback replay on connect, input, resize

## Milestones, Lavish, PRs and notifications
- [x] `src/server/detectors.ts`: plan_ready, shipping, Lavish URL detection, 3 s tick
- [x] `src/server/thumbnail.ts`: Playwright screenshot to `data/thumbs/<sid>.png`, public URL rewrite
- [x] `src/server/gitea.ts`: PR lookup by head prefix, wrongBase, Retarget PATCH, merged → done on Sync, PR link write-back
- [x] `src/server/notifications.ts` and `src/server/api.ts` routes from HANDOFF §10 plus audit log and checks

## UI
- [x] App shell: rail, header, capacity meter, Sync button, Plane check pill, notification bell, toasts, theme (dark/light/system), fonts
- [x] `Avatar` component ported 1:1 from `Avatar.dc.html` with working/waiting/idle/static and reduced motion
- [x] Agents screen (`/`) per `Monitor.dc.html`: agent tiles, PeekBar with quick reply, Needs you list, Latest from Plane
- [x] Queue screen (`/queue`) per `Main.dc.html`: filters, groups, rows, inspector, search
- [x] Ticket screens (`/tickets/[ref]`) per `Ticket-Gate1.dc.html` and `Ticket-NeedsInfo.dc.html`, including queued and drafting states
- [x] Session screen (`/sessions/[ref]`) per `A-Session.dc.html`: tabs, xterm terminals kept mounted, sidebar cards (review, timeline, worktree, PR with Wrong base + Retarget, write-back log), split view
- [x] Settings (`/settings`) per `Settings.dc.html` plus audit log table and Claude token check; Login screen per Design deltas
- [x] States S1–S10 per `States.dc.html` and keyboard shortcuts per HANDOFF §9

## Server readiness
- [x] `src/server/doctor.ts` + `bin/xenon.ts` (`xenon doctor`) with OK/FAIL lines and fix hints
- [x] `deploy/xenon.service` and `deploy/nginx.example.conf` (app + `lavish.<domain>`, WebSocket upgrade, behind the login)
- [x] `README.md`: laptop run, server setup steps, config and `.env` reference

## Verification
- [ ] AC1: Sync ordering (waiting, running, priority, updated_at)
- [ ] AC2: Sync never drafts; Draft prompt does; changed-since-draft flag without SDK call
- [ ] AC3: 0 or 2+ registered labels → needs_info without SDK call; split comment for 2+
- [ ] AC4: `[Bug]` title forces diagnose-bug
- [ ] AC5: draft SDK options (Read/Grep/Glob only, worktree cwd, no ANTHROPIC_API_KEY)
- [ ] AC6: approve sync 1 (fresh origin tip, refusal on changes/commits, workflow.json hidden by exclude, main checkout untouched)
- [ ] AC7: no Plane write before Gate 1
- [ ] AC8: approvals beyond maxConcurrent (default 2) queue and start in order
- [ ] AC9: pty argv (session id, settings with 6 hooks, model, first prompt) and exact env allowlist
- [ ] AC10: hook payloads drive status and current tool; wrong token rejected
- [ ] AC11: terminal WS replays scrollback, forwards input and resize
- [ ] AC12: quick reply writes exactly `y\n`
- [ ] AC13: each milestone detector fires on its signal; plan page without Acceptance Criteria stays planning
- [ ] AC14: wrongBase flag and Retarget PATCH body
- [ ] AC15: failed write-back logged, retried once, Retry offered, session unaffected
- [ ] AC16: Lavish URL → review.opened, thumbnail, public URL rewrite
- [ ] AC17: 401/redirect without cookie on every route class except login and token-guarded hooks
- [ ] AC18: login accepts only the owner's token, cookie flags, token not persisted, 6th failure in 60 s refused without calling Plane
- [ ] AC19: non-loopback bind without owner config exits non-zero naming the missing config
- [ ] AC20: audit rows for login, approval, Plane write, Gitea call, session start/stop
- [ ] AC21: auto-sync off by default and never drafts
- [ ] AC22: waiting_on_you creates one notification; Mark all read clears unread
- [ ] AC23: Plane check reports missing labels and foreign members; drafting blocked with reason
- [ ] AC24: fixture mode reaches S1–S10 without Plane, Gitea or Claude
- [ ] AC25: Playwright e2e of every screen, shortcuts, axe scan clean
- [ ] AC26: `npm run lint`, `npm test`, `npm run e2e` pass
- [ ] AC27: `xenon doctor` reports OK/FAIL with hints against stubs
- [ ] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record Updates in plan.md, create `.agents/RECORD.md` from `~/.claude/skills/forge/record-preamble.md` copied verbatim followed by those exact entries; (2b) if the implementation diverged from the planned entries, do not write a wrong entry and instead surface the divergence in the final summary

## Manual checks
- [ ] manual: create the 5 labels and a `klip-frontend` test ticket in Frontend Work; Sync shows it with priority and no missing-label warning
- [ ] manual: Draft prompt names forge (or diagnose-bug for `[Bug]`) and `FRONTENDWO-<n>`
- [ ] manual: Approve moves the Plane ticket to In Progress with a comment; the page terminal runs forge and accepts typing
- [ ] manual: forge's plan shows Gate 2, Review waiting and a thumbnail; Open review opens `lavish.<domain>` behind the login
- [ ] manual: approving the plan leads to Shipping then PR open; the Gitea PR targets `development`, contains the latest `origin/development`, and its link is commented in Plane
- [ ] manual: browser reload mid-session reattaches the terminal with history
- [ ] manual: merging the PR then Sync marks the ticket Done in the app and in Plane
- [ ] manual: on the server, `xenon doctor` is all OK; HTTPS domain shows Login; owner's Plane token works, a teammate's is refused; usage shows on the Claude plan, none in the Console
- [ ] manual: a plain `claude` session in klip-frontend branches from `origin/development` and targets `development` (CLAUDE.md rule)
