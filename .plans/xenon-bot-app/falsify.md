# Falsify: xenon-bot-app (00cd71e...HEAD)

Method: traced each finding in the current source (server.ts, auth.ts, sessions.ts, sync.ts, gitea.ts, deploy/nginx.example.conf) and checked the real repos read-only. Reviewers' proofs were taken as run evidence where they hit the claimed behaviour. Single-owner app behind nginx.

## Rulings (worst harm first)

- fix: A2 maxConcurrent exceeded by parallel approvals (correctness). Trace: approve() checks running() synchronously, but the sessions row only appears in launch() after `await prepare` and `await syncWorktree`; startNext has the same gap. Owner approving two tickets together is the normal "approve a batch" use. Harm: AC8 cap broken, an extra claude session on the plan.
- fix: A3 double approve of one ref collides in git (correctness). Same trace; second call dies in `git worktree add` and surfaces as 500. Folded into the A2 fix.
- fix: A4 Sync un-skips skipped tickets (correctness). sync.ts upsert sets `archived` from Plane state on every sync; skip sets only archived=1. Wrong state, shown to the owner after every Sync. Real, reproduced by the reviewer.
- fix: A1 rate limit is one global bucket behind nginx (security, correctness). server.ts:78 keys on socket address, always 127.0.0.1 behind nginx; deploy/nginx.example.conf sets no X-Real-IP. Attacker path is plain: 5 bad logins locks the owner out for 60 s, repeatable. AC18 says "from one IP", so the code does not meet its own criterion.
- narrow: A5 no Origin check (security). Plausible path: a page on the sibling `lavish.<domain>` host (agent-produced content) is same-site, so the Lax cookie is sent on a WebSocket to /ws/terminal (pty keystrokes) or a form POST to /api/*. Narrow to: reject when an `Origin` header is present and differs from the publicUrl origin, on upgrade and on non-GET/HEAD. No Origin (curl, hooks) passes. Do not add the Content-Type rule (the Origin check closes the form-POST path).
- fix: A7 AC17 WebSocket auth untested (tests). Mutation (`if (false)` on the session check) keeps 47/47 green; the criterion names WebSockets explicitly. Test-only change.
- leave open: A6 unauthenticated Next HMR socket outside production (security). Path exists only on a direct tsx run with NODE_ENV not production; the systemd unit sets production and the bind guard needs an owner for non-loopback. Fix would break HMR on /login in dev or need a flag. One line in the PR.
- leave open: B1 tracked `.agents/workflow.json` blocks restarts (blast radius). Proven for a repo that tracks that file. Checked the four configured repos: klip-frontend tracks no `.agents/`; the other three track only `.agents/RECORD.md`. Nobody hits it today; a fix is a tracked-file special case. Recoverable by `git checkout` in the worktree.
- leave open: B3 merge into the wrong base sets Plane Done (blast radius). Proven mechanically, but plan.md says done = "That PR is merged" and AC13 has no base clause; the owner is shown wrongBase and a Retarget button first. Whether a deliberate merge elsewhere counts as Done is the owner's intent, not a bug in the code. One line in the PR.
- dismiss: B2 info/exclude is the shared one (blast radius). AC6(c) of plan.md prescribes exactly "the shared info/exclude". Main checkout `status` unchanged (reviewer's proof); worst case is a same-named file hidden in the main checkout.

## For the fixer

1. A2+A3, src/server/sessions.ts: add `private starting = new Set<string>()`. At the top of `start(ref)`: `if (this.starting.has(ref)) throw new Blocked("already starting"); this.starting.add(ref);` and wrap the body in try/finally that deletes it (the row is inserted inside launch() before finally runs, so nothing is double counted). Change `running()` to `COUNT(*) + this.starting.size` (it is used by approve and startNext). Test (tests/sessions.test.ts): maxConcurrent=1, two tickets, `Promise.all([approve(a), approve(b)])` with a stub `prepare` that awaits a tick: expect one session row and one queue position (fails today: two rows). Second test: `Promise.all([approve(a), approve(a)])` returns one 200 sessionId and one 409, not a thrown error.
2. A4, src/server/sync.ts `upd`: set `archived = CASE WHEN ? = 1 THEN 1 ELSE archived END` (binding the computed value) instead of `archived=?`. Known trade-off: a ticket reopened in Plane after Done stays archived locally; accepted, listed as a risk. Test (tests/sync.test.ts): skip a ticket via tickets.handle then run sync again with the same Plane state; expect archived 1 (fails today: 0).
3. A1, server.ts + deploy/nginx.example.conf: in the login branch use `const ip = LOOPBACK.includes(req.socket.remoteAddress ?? "") ? String(req.headers["x-real-ip"] ?? req.socket.remoteAddress) : (req.socket.remoteAddress ?? "unknown")` (reuse the LOOPBACK constant from config.ts; note it may hold hostnames, so compare against 127.0.0.1, ::1, ::ffff:127.0.0.1 if so). Add `proxy_set_header X-Real-IP $remote_addr;` to the xenon server block. Skip pruning the map. Test: extract the key into a small exported `clientIp(req)` in auth.ts and unit test it: loopback socket plus X-Real-IP 1.2.3.4 gives 1.2.3.4; non-loopback socket ignores the header. Fails today (no function, and login always keys on 127.0.0.1).
4. A5, server.ts: add `const sameOrigin = (req) => { const o = req.headers.origin; return !o || o === new URL(cfg.publicUrl).origin; }`. In the request handler, after the gate and before the routes: for methods other than GET/HEAD/OPTIONS on paths not starting `/internal/hooks/`, respond 403 `{"error":"bad_origin"}` when `!sameOrigin(req)`. In `upgrade`, destroy with 403 when `!sameOrigin(req)` (before the session check). Test: see 5.
5. A7 + A5 test: new case in tests/ac-server.test.ts that starts `tsx server.ts` in fixture mode (XENON_FIXTURE=1, port from a temp config, loopback) and uses `ws`: (a) /ws/events and /ws/terminal/x without cookie are rejected with 401; (b) with the fixture login cookie and `Origin: https://evil.example` the upgrade is rejected 403, with the matching Origin it opens; (c) POST /api/sync with the bad Origin gives 403. Fails today for (b), (c); (a) fails under the `if (false)` mutation.

## For the user

None. Every fix above uses existing structure (a set, one SQL expression, one header read, one Origin compare).

## For the PR's open findings

- A6: Next HMR socket (`/_next/webpack-hmr`) accepts upgrades without a cookie when NODE_ENV is not production; production unit sets it, so only manual dev runs are exposed.
- B1: a project repo that tracks `.agents/workflow.json` gets it modified on first start and re-approve is then blocked ("worktree has uncommitted changes") until the worktree is reset; none of the four configured repos track it today.
- B3: a PR merged into a base other than the project's baseBranch still sets the ticket and Plane to Done (spec says merged = Done); wrongBase is flagged before merge.
- A4 side effect (as fixed, narrower than ruled): a skipped ticket stays archived; a ticket reopened in Plane after Done/Cancelled comes back, but a skipped ticket that passed through Done and was reopened loses its skip.

## Dismissed

- B2: prescribed by AC6(c); main checkout status unchanged.

## Fix round outcome
- Fixed: A1 (tests/core.test.ts "rate-limit key is X-Real-IP only from the loopback proxy"), A2+A3 (tests/sessions.test.ts "parallel approvals (AC8)"), A4 narrowed to skipped rows only (tests/sync.test.ts "keeps a skipped ticket archived; a Done ticket reopened in Plane comes back"), A5 (tests/ac-server.test.ts "refuses a foreign Origin on WebSockets and mutating requests"), A7 (tests/ac-server.test.ts "WebSockets need the session cookie (AC17)", killed by the if (false) mutation).
- Needs user call: none.
- Still open: A6, B1, B3; B2 dismissed.
