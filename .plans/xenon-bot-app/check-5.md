# Check 5: Milestones, Lavish, PRs and notifications

Read: plan.md (Milestones table, AC13-16, AC22), HANDOFF §3/§10, src/server/{sessions,hooks,tickets,writeback,sync,db,events,config}.ts, server.ts, tests/sessions.test.ts, node_modules/playwright.
- Plan says Gitea `{owner}/{repo}`; config holds `gitea.owner` plus a bare `giteaRepo` name (xenon.config.example.json), so the API path is built as `/repos/<gitea.owner>/<giteaRepo>/pulls/<n>`.
- Plan says plan_ready needs "last hook event Stop"; `sessions.last_event` already stores it (hooks.ts:43), so detectors read it from the DB. No migration needed; `tickets.review`, `pr`, `wrong_base` columns exist (db.ts:9).
- Plan wants Lavish detection in pty output; Sessions only emitted previews (sessions.ts h.onData). Added `Sessions.onOutput` listeners rather than touching the runner.
- onExit marks the ticket failed when `tickets.pr` is empty (sessions.ts:onExit) and a 15 s poll could miss a PR made just before exit. Added `Sessions.beforeEnd` awaited (only when set) so Gitea checks once before the verdict.
- Plan says `playwright` runtime; only `@playwright/test` was a devDependency. `playwright` was already in node_modules; added it to dependencies. Browser binary is not verified here (risk line).
- Plan says merged → done "on Sync"; `/api/sync` in server.ts now awaits `Gitea.syncMerged()` after the Plane sync.
- Plan says GET /api/state returns state; it returned `{tickets:[],sessions:[]}` outside fixture mode. Replaced with a real queue/sessions/projects/notifications/capacity/lastSync payload (HANDOFF §10), sorted by `sortQueue`.
- HANDOFF §10 lists projects CRUD and PUT settings; projects live in the config file, so Api exposes GET projects, POST checks and a UI-prefs-only settings PUT (divergence note added).
- Writeback already inserts `writeback_failed` notifications (writeback.ts:fail); Notifications only adds waiting, error and success kinds, and dedupes repeated waiting_on_you.
- Existing handlers each call `readJson` and the body stream can be read once; made `readJson` cache per request so the new Api handler can run first.
