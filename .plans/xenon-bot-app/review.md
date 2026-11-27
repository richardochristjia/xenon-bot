# Review: xenon-bot-app (00cd71e...HEAD)

Interrogate, four angles (correctness, security, structure, tests), same model. Context pack was used by all four. Proof scripts live under /private/tmp/claude-501/-Users-167560-KEVIN-Development-Richardo/a1910fb7-ff72-466a-ac0f-ac62f84cfd4f/scratchpad/{correctness,security,structure,tests}. Baseline: npm test 47/47 pass, npm run lint clean, e2e not run by the reviewers.

## Act on (proven)
- A1 Rate limit is one global bucket behind nginx. server.ts:78 keys on req.socket.remoteAddress (always 127.0.0.1 behind nginx); auth.ts:18-22,42. Anyone can lock the owner out for 60s, repeatably. Proof: curl, 5 bad logins with varying X-Forwarded-For then the real login returns 429. Raised by: security, correctness (unproven there). Fix: key on X-Real-IP/XFF trusted only from loopback; prune the map.
- A2 maxConcurrent can be exceeded. sessions.ts:66-97 reads running() before awaits, row inserted in launch (:99-106); same race in startNext (:136). Proof: /private/tmp/claude-501/-Users-167560-KEVIN-Development-Richardo/a1910fb7-ff72-466a-ac0f-ac62f84cfd4f/scratchpad/correctness/p.mts, maxConcurrent=1, two tickets approved together gives 2 running rows, slots 1 and 2. Fix: reserve capacity synchronously (insert row or in-flight counter).
- A3 Double approve of one ref collides in git. sessions.ts:66-86. Proof: same script; second call rejects with "git worktree add ... index.lock: File exists" (non-Blocked error, surfaces as 500). Fix: per-ref in-flight set; covered by A2 if reservation is keyed by ref.
- A4 Sync un-skips skipped tickets. sync.ts:55-62 overwrites archived from Plane state; tickets.ts:47 skip only sets archived=1. Proof: p.mts, archived is 0 after the next sync (expected 1). Fix: separate skipped flag or keep archived when already 1.
- A5 No Origin check on WS upgrade or mutating routes. server.ts:136-143, readBody ignores Content-Type. Proof: ws client with Origin https://evil.example and a valid cookie gets OPEN on /ws/events; same gate guards /ws/terminal (pty keystrokes). lavish.publicUrl is a sibling subdomain, so SameSite=Lax does not cover it. Fix: reject Origin not equal to cfg.publicUrl on upgrade and non-GET; require application/json.
- A6 Unauthenticated Next HMR socket when NODE_ENV is not production. server.ts:32,144. Proof: curl upgrade to /_next/webpack-hmr with no cookie returns 101. systemd unit sets production, so it bites only on direct tsx runs or env overrides. Fix: run auth.session before upgradeNext, or refuse non-loopback bind in dev.
- A7 AC17 WebSocket auth is untested. server.ts:136-141. Proof (mutation): replacing the session check with if (false) leaves npm test at 47 passed. Fix: extract the guard or start the server and open /ws/events and /ws/terminal/x without a cookie, expect 401.

## Consider
- C1 Test gaps proven by mutation (tests angle): equal-length wrong hook token untested (hooks.ts:34; removing timingSafeEqual still passes 8/8); gate tests do not cover another /internal/* path blocked or expired/valid cookies (auth.ts ~84, ~38; widening to startsWith("/internal/") and expires check to true both pass 11/11). Cheap to add.
- C2 Silent catches (structure, grep proof): server.ts:49, sessions.ts:127, gitea.ts:57 and :98 (comments say "logged in audit" but audit is only called in the HTTP wrapper at gitea.ts:34); readBody turns bad JSON into {} and has no 413 (server.ts:67-72).
- C3 Route ownership split across server.ts, api.ts, sessions.ts, tickets.ts (api.ts:86,88 vs sessions.ts:178, tickets.ts:25); the bodies WeakMap is the symptom. Refactor, no behaviour bug proven.
- C4 xenon.config.example.json holds real internal hosts, a user UUID and repo paths, and loadConfig falls back to it in fixture mode (config.ts). Proof: cat. Tradeoff: fixture convenience vs leaking and acting on real endpoints.
- C5 Fixture flag read two ways (server.ts:31 strict, config.ts:80,88 truthy) and fixture login is not refused on a non-loopback bind. Unproven beyond code reading; one-line guard.

## Noted
- Login rate-limit check is before the await, so parallel logins can pass it (auth.ts:42-56). Unproven; low impact (high-entropy token).
- Secure cookie flag via publicUrl.includes("//localhost") (auth.ts:27) matches localhost.evil.com; needs a misconfigured publicUrl. Unproven.
- Hook token appears in curl argv (hooks.ts:12). Unproven.
- hooks.ts SessionEnd sets ended without ended_at, freeing the slot before onExit runs. Unproven.
- AC15 "session keeps running after write-back failure" not asserted (draft.test.ts:108-128); AC6(d) does not check the local development ref. Unproven.
- PLANE_BIN and CLAUDE_BIN undocumented in README; unused exports (draftEnv, ptyEnv, DRAFT_TOOLS and others); ptyEnv/draftEnv are not unit-tested directly.
- A prompt beginning with "-" is passed positionally to claude (runner.ts:42); not traced. ref sanitisation and nginx _auth block not reviewed.
- Not checked by any reviewer: plane.ts, gitea.ts, detectors.ts, thumbnail.ts, UI components, e2e/axe (AC25).

## Dismissed
- Gate bypass via /login/../api, /internal/x, //api/state, %2e%2e, /API: all returned 302/401 in a real run.
- Hook handler, env allowlists, bind guard (empty/0.0.0.0/::), cookie signing, thumbnail path, spawn args, write-back retry logic: no defect found; tests kill the mutations (ANTHROPIC_API_KEY in allowlist, bindGuard, retry removal, owner check, HttpOnly).
- Circular imports, unused locals/params, unused dependencies: madge and tsc clean.

## Agreement map
Rate-limit keying was raised independently by correctness and security (strongest signal). The WS-auth gap links security (A5/A6 on the same code) and tests (A7). Structure and tests both noted ptyEnv/draftEnv exports. No reviewer contradicted another.

## Blast radius
Method: check-impact on 00cd71e...HEAD, cited against context-pack.md (module map, trust boundaries). Proof scripts: /private/tmp/claude-501/br/p.mts (real git: temp bare origin + clones, real ensureWorktree/syncWorktree/writeWorkflow) and /private/tmp/claude-501/br/g.mts (real Gitea.syncMerged, stub fetch). No source edited; nothing outside temp dirs touched. Does not repeat A1-A7.

### Confirmed
- B1 workflow.json overwrites a tracked file and blocks every later start. sessions.ts:36-38 writes `.agents/workflow.json` unconditionally; info/exclude (:41-44) hides only untracked files. The user's NHCS_Frontend already tracks `.agents/RECORD.md`, so repos with a tracked `.agents/` exist. Proof (p.mts, tracked=true): after first start worktree status is ` M .agents/workflow.json`; second `syncWorktree` throws `Blocked: worktree has uncommitted changes` (409 on every re-approve, queue start and restart of that ref). Untracked case: second start OK. Fix: skip the write when the file is tracked (`git ls-files --error-unmatch`), or write to a path outside the repo.
- B2 info/exclude is the shared one of the user's real checkout. sessions.ts:39 uses `--git-common-dir`, so the append lands in `<repoPath>/.git/info/exclude`, not a worktree-private file. Proof (p.mts): main clone's exclude gains `.agents/workflow.json` after one approve; also `git worktree list` in the main repo grows to 2 entries (ensureWorktree, expected). Main checkout `status --porcelain` unchanged (empty before and after, both cases). Impact: hides a same-named file the user later creates in the main checkout; benign otherwise. Cheap fix: use `core.excludesFile` or `$GIT_DIR/info/exclude` of the worktree (`git rev-parse --git-path info/exclude` returns the common one too, so write the file to a worktree-local `.git`-adjacent path or accept and document).
- B3 Plane gets "Done" for a PR merged into the wrong base. gitea.ts:90-96: any merged PR moves the ticket to done and writes Plane Done, regardless of `pr.target` vs `baseBranch`; wrong_base is only a flag. Proof (g.mts): PR merged with base `master` (project base `development`) gives `plane writes: [["T-1","state",{"state":"Done"}]]`, milestone done. Fix: in syncMerged require `pr.target === p.baseBranch`, else leave pr_open and notify.

### Unconfirmed (checked, no defect shown or not provable here)
- U1 Plane writes before Gate 1: grep of `wb.write`/`plane.state|comment` shows only sessions.ts:92-93 (after approve, after worktree+sync), gitea.ts:55 and :96 (after a session/PR exists), tickets.ts:53 (explicit owner click). Draft and Sync have no write path. Cleared (level 3).
- U2 Gitea retarget: PATCH only `{base}` to `/pulls/:n` (gitea.ts:70-80); on a merged/closed PR Gitea refuses and the code returns 502 without DB change. Not exercised against a live Gitea.
- U3 Hooks settings file: data/sessions/<sid>.settings.json, mode 0600, never deleted (hooks.ts:14); token dead for state changes after end (handler returns 200 and ignores when ended). Files accumulate. Low.
- U4 data/ is `process.cwd()/data` (server.ts:34,42): starting from another cwd silently creates a second empty DB. systemd sets WorkingDirectory, so only manual runs. Not run.
- U5 systemd unit: `User=xenon` gets systemd's minimal PATH; `claude`, `plane`, `git` must be on it (ptyEnv passes PATH through, runner.ts:26). Cannot run systemd on this host; doctor likely catches it.
- U6 nginx lavish `_auth` cookie-Domain gap is already in risks.md; not re-proven.
- U7 syncWorktree never discards work: dirty status, or commits not on origin, throw Blocked before `checkout --detach` (sessions.ts:28-31). Proven only for the dirty case via B1; ahead-commit path read, not run.
- U8 Real klip-frontend: `origin/development` exists (checked read-only), so the example baseBranch resolves; default branch there is master.
