# Check 4: Sessions

Read: plan.md (Approve, HostRunner, Hooks, Milestones, AC6/8-12), HANDOFF §4.2/§8.1/§10, src/server/{db,worktree,writeback,tickets,events,sync,auth,config}.ts, server.ts, node_modules/node-pty (lib/index.js, prebuilds).
- Plan says node-pty is built per platform; network works and 1.1.0 installed, but the macOS prebuilt `spawn-helper` lacks the exec bit (posix_spawnp failed). Added a `postinstall` chmod to package.json and a risk line.
- Plan says the approve flow ends at `HostRunner.start`; the `sessions` table already has hook_token, slot, scrollback_tail (db.ts:14), so no migration. Queue state is `tickets.queue_position`; queued tickets keep milestone prompt_ready.
- Plan says ensureWorktree creates the tree and approve sync 1 fetches; ensureWorktree returns early when the worktree exists (worktree.ts:13), so sync 1 always does its own fetch + clean/commit-free check + `checkout --detach origin/<base>`. Base comes from the project, not hardcoded `development`.
- Plan puts approve in `sessions.ts`, the route in HANDOFF §10 is `/api/tickets/:ref/approve`; Tickets (tickets.ts:17) gets an `approve` action that delegates to Sessions. Session routes (restart, input, resume) live in `Sessions.handle`.
- Plan says Write-back during approve; Writeback.write retries after 5 s (writeback.ts:14), which would delay the pty start on failure. Approve fires the state+comment chain without awaiting it so a Plane failure never delays or fails the session (AC15).
- Plan's HostRunner opens a pty per session; node-pty is loaded lazily in server.ts and passed as an injectable `spawn` so tests use a fake pty.
- Terminal WS currently destroys the socket (server.ts upgrade). Wired `Sessions.attachTerminal`: replay scrollback as one text frame, text frames in = input, JSON `{type:"resize",cols,rows}` = resize.
- Plan lists Resume after restart; added `Sessions.recover()` (stale running rows become `interrupted` at boot) and `POST /api/sessions/:id/resume` (`claude --resume <sid>`).
- Plan's Skip milestone question (risks.md): Skip stays archived=1 only; unchanged.
- Hook route is already exempt from the cookie gate (auth.ts:85); it is authenticated by the per-session token only; bad token and unknown session both answer 401.
- Fixture mode has no real worktrees, so approve is not wired to a fake pty there; fakePty is exported from fixture.ts for tests and the UI/e2e phase.
