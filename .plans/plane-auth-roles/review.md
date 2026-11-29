# Review: plane-auth-roles (interrogate, 4 angles)

Base origin/main (merge base 8c96026), HEAD 47a6f15. Context pack: context-pack.md (read first by all four reviewers).
Reviewers (sonnet, read-only, proof scripts in the session scratchpad, never :4600):
- A correctness: 6 findings. B security: 5 findings plus a clean list. C structure: 6 findings. D tests: 5 findings, 29 mutations.
Limit: no live Next server could run (the dev server on :4600 holds the Next lock), so security checks were unit level. Next path handling and e2e were not run.

## Act on (proven)

1. Open WebSockets outlive member removal and logout. server.ts:147-155, src/server/events.ts:26-31, src/server/sessions.ts:207-224. Raised by security (proven) and correctness (same finding, unproven). Session is checked once at upgrade, so a removed viewer keeps watching live terminal output until the tab closes. Proof: security/ws.mts with real Auth and EventBus: `session() after removal: null`, `events received AFTER removal: ['{"type":"sync.finished"}']`, `new upgrade after removal: 401`. Fix: close sockets whose session is null after Sync, removal or logout.
2. A removed member's open tab never sees the removed notice (AC6/AC12 hold only on paper). src/server/auth.ts:122-129 with src/lib/store.tsx:84. The first API call gets 401 and deletes the row, `refresh()` sends the tab to plain `/login`, and later page requests get a plain 302. Proof: correctness/p.mts: `1a API after removal: 401`, `1b next page nav: 302 {"location":"/login"} (row already deleted)`, `rows left: 0`. e2e/app.spec.ts:130 loads `/login?reason=removed` directly, so it never exercises removal. Fix: 401 body carries `reason:"removed"` and the client redirects to `/login?reason=removed`.
3. AC5 "output still streams to a viewer" is not asserted. tests/sessions.test.ts:249-251 (`wait` never throws, the `expect` on live output was removed). Proof: mutation `h.onData((d) => !readOnly && ...)` at src/server/sessions.ts:213 SURVIVED (27 passed). Fix: `expect(got).toContain("more")` and restore `ls\r` for the owner case.
4. Real-terminal viewer wiring has no test. server.ts:130-131 passes `me.role === "viewer"` to the real `attachTerminal`; every ac-server run is fixture mode. Proof: mutation S3 (pass `false`) SURVIVED all 5 tests in tests/ac-server.test.ts, while the fixture-side mutations were caught. A viewer could type into a real shell with all tests green. Fix: extract a `terminalReadOnly(session)` helper and unit-test it, or test the path through Sessions.

## Consider

- Dead draft-block chain. `draftBlockReason()` is constant null (src/server/sync.ts:95) but 6 production callers, the "Drafting blocked" UI and a mock-only 409 test (tests/sessions.test.ts:87) remain. Proven: deleting the chain in a scratch copy is +10/-22, tsc clean, only the mock test fails. Structure. Cost is a wider diff now.
- Policy split and double lookup. server.ts:83-87 calls `auth.session()` after `gate()`; `members()` runs twice per viewer request (proven count 2 vs 1). `me.role === "viewer"` repeated at server.ts:85,154,155. Fold viewerBlock into `gate()` and return the session. Structure.
- `readOnly = false` default fails open. src/server/sessions.ts:207. Proven that false echoes input and true drops text, resize, binary. Only a future call site is at risk. Security.
- Fixture identity in two files. src/server/auth.ts:80-84 and server.ts:37. Proven: if the members closure omits `fixture-viewer`, login returns 200 `viewer` and the next request is unauthenticated. Fixture mode only. Structure.
- Fixture owner with empty `planeUserId` logs in then gets 401 on every request. src/server/auth.ts:61,81. Proven (200 then session null). Fixture only, was working on main. Correctness.
- `display_name ?? "owner"` labels a viewer as owner in session and audit. src/server/auth.ts:102. Proven with a stub; whether Plane omits display_name is unconfirmed. Structure.
- viewerBlock and gate match exact path strings (src/server/auth.ts:25-27,121): `/settings/`, `//settings`, `/%73ettings`, `/Settings` return null from viewerBlock. UNPROVEN end to end (Next lock). Only the page shell could show; data routes stay blocked. Security.
- An empty or missing `members` from Plane is stored as `[]` and signs every viewer out (src/server/plane.ts:52, sync.ts:75-78). UNPROVEN. Correctness.
- UI gating repeats across 23 sites and `HomeFeed` takes `viewer` as a prop while others use the hook; `Role` is declared twice and optional on the client (src/lib/store.tsx:29). Cosmetic, server 403s cover it. Structure.

## Noted

- `Secure` cookie check is `publicUrl.includes("//localhost")` (src/server/auth.ts:51), operator config only, may predate the branch. UNPROVEN.
- `display_name` stored unbounded (src/server/auth.ts:102-105); React escapes it, no XSS.
- A viewer fires one 403 seen-POST before state loads (src/lib/store.tsx:63-70). UNPROVEN, harmless.
- Per-request double session lookup is small cost (see Consider).
- AC3 route list in ac-server covers 5 routes; the rest rely on the generic viewerBlock unit test. AC7 migration at db.ts:54 has no pre-existing-row test. AC6 closure wiring (server.ts:13/37) is unit level only. Viewer terminal waits (100/300 ms) may race on slow CI, UNPROVEN.
- Context pack error: tests/ac-server.test.ts does NOT need :4600; it listens on a random port (tests/ac-server.test.ts:22-26). The Next lock may still block it (unproven).
- Mutation score: 27 of 29 mutations caught (survivors are findings 3 and 4).
- Unverified, carried from risks.md: canvas 09 pixel match, viewer UI in a real browser, e2e not rerun by this review.

## Dismissed

- Fixture tokens accepted in production mode: security ran it, they fall through to Plane and return 502.
- Rate limit bypass, session fixation, token or cookie logging: checked clean (limit 5/60s still applies, fresh 32-byte id, HttpOnly SameSite=Lax, errors return codes only).
- Method bypass (PUT, PATCH, DELETE, lowercase, TRACE, CONNECT on /api/sync all 403; HEAD and OPTIONS reach only read handlers) and origin check on writes and WS upgrade: clean.
- Open redirect or XSS from `/login` params: `reason` compared with `=== "removed"`, errors via fixed table.
- Viewer-readable data: no tokens in /api/state; scrollback visibility is the stated intent.
- Trailing-slash and encoded paths on /api/*: handlers match exact, return 404.
- File size: no file near 1000 lines. Migration is idempotent. Lazy members closure has no TDZ problem.

## Blast radius (check-impact)

Method: read the diff against context-pack.md ("Do not re-derive", API contracts), then ran real code. Proof scripts are in the session scratchpad (`ci/migrate.mts`, `ci/probe.mts`), not in the repo. Two runs: (1) branch `openDb`/`Auth`/`Sync` on a DB written by main's `db.ts` and on a `.backup` copy of the live `data/xenon.db` (live file untouched); (2) a real `server.ts` in fixture mode from `git archive HEAD` in a scratch dir (own `.next`, port 4677, so the :4600 dev server and its Next lock were not touched; this also removes the "no live Next server" limit stated above for the fixture routes). `npx tsc --noEmit` is clean; `core, sync, sessions, draft, milestones` tests pass (88).

### The one fact it is safe because of (proven, level 4)
The owner keeps working through every contract change, and removing `allowedPlaneUserIds` / `foreignMembers` breaks no stored data. `roleOf` checks the owner id before touching the member list (`auth.ts:36`), and `Sync.members()` returns `[]` for an old-shape check (`sync.ts:90`). Run on a v5 DB made by main's code with one live session and a stored `{"missingLabels":[],"foreignMembers":[]}`:
```
main-era user_version: 5      branch user_version: 6
sync.members() on old-shape check: []
owner login: {"displayName":"N","role":"owner"}
viewer login before first Sync: {"error":"not_allowed"}
viewer login after Sync: {"displayName":"N","role":"viewer"}
validateConfig on the real xenon.config.json (still has allowedPlaneUserIds): OK, key ignored
```
Also: main already required `me.id === owner.planeUserId` to log in, so an empty `owner.planeUserId` never worked; no regression there.

### Confirmed risks
1. **A signed-in viewer cannot sign in again, and sees a generic message.** `server.ts:84-87` runs `viewerBlock` before the `/auth/login` branch, and `auth.ts:27` blocks every POST except `/auth/logout`. Proof (live fixture server, viewer cookie held): `POST /auth/login` with `fixture` (owner), `fixture-viewer` and `nope` all return `403 {"error":"forbidden"}`; without the cookie, `nope` returns `401 invalid_token`. `src/app/login/page.tsx:7-8` has no `forbidden` entry, so the page shows "Sign in failed. Try again." and `/login` does not redirect signed-in users. Likelihood: any viewer who opens `/login` while signed in, or an owner who wants to switch accounts in a browser holding a viewer cookie (up to 7 days). Cost: confusing dead end until they find Log out. Already listed in plan.md and risks.md; this run confirms it end to end. Cheapest fix: allow `/auth/login` in `viewerBlock`, or add `forbidden` to the login messages.
2. **Every existing session is signed out once at deploy.** `db.ts:54` adds `plane_user_id` as NULL for old rows and `auth.ts:61` treats NULL as no session. Proof on the real DB copy: user_version 5 to 6, 3 sessions, all `plane_user_id IS NULL`; the old cookie gives `session()` null, API `401 unauthorized`, page `302 /login` (plain, no removed notice), and the row is not deleted (it lingers until expiry; harmless). Likelihood: certain on deploy. Cost: the owner signs in again once. This is AC7 working as designed, but it is not in the README or plan as a deploy note. Add a line to the deploy notes.
3. **Viewer access is empty until the first Sync after deploy.** Proven above (`not_allowed` before Sync, `viewer` after). Already in the context pack; the cost is a viewer being told "not allowed" with the message "sign in again after the next Sync" (`login/page.tsx:8`), which is accurate. Run Sync once after deploy.

### Unconfirmed (not reproduced)
- A browser tab left open across the deploy still runs the old client. Old `settings/page.tsx` does `check?.foreignMembers.length`, which throws when the server sends a check with no `foreignMembers`. Reasoned from the old source, not run in a browser. Low: a reload fixes it.
- `sync.finished` and `/api/state` now carry the full member list (ids and display names) to viewers, where before only foreign members were stored. Fixture mode returned `members: []` so the real payload was not seen. Viewers are members themselves, so the exposure is teammates' names and Plane ids. Decide whether that is acceptable.
- A corrupt `plane_check` JSON would make `members()` throw inside `roleOf` for viewers only (the owner returns before it). Not run; very unlikely.

### Cleared (ran or traced)
- `Auth.session()` return shape (`{displayName,userId,role}`, was `{displayName}`): the only callers are `server.ts:84,150` and tests (grep over server.ts, src, bin, tests, e2e). tsc is clean.
- `new Auth(db,cfg,secret,fixtureMode)` old 4-arg call: no other caller in src, bin or tests; tsc rejects it. A stale boolean in the `members` slot would only throw on `roleOf`; not reachable.
- `/api/state` shape: live run shows the old keys plus `me` and `role` for both roles; `planeCheck` is `{missingLabels, members}`. `src/lib/store.tsx:60` and `Shell.tsx:83-84` read only `missingLabels`, so old stored data is safe in the current client.
- `login()` return shape: unchanged `{status, body, cookie}`; body adds `role`.
- Gate order (live): viewer write with a foreign origin gets `403 forbidden`, with the right origin `403 forbidden`; owner write with a foreign origin gets `403 bad_origin`. So the viewer block comes first and the origin check still guards the owner. Viewer `GET /settings` and `HEAD /settings` give 302; `/api/settings`, `/api/audit`, `/api/checks` give 403; `/api/notifications` gives 200. Viewer logout 200, and the cookie is dead afterwards (401).
- `/internal/hooks/*` is exempt from `gate`, and hooks carry a token, not a cookie: no cookie gives 401 from the hook handler, as before. A viewer cookie on a hook gets 403 (irrelevant; real hooks send no cookie).
- GET handlers that could mutate: `api.ts`, `tickets.ts:28` and `sessions.ts:201` return 405 or 404 for non-POST on write paths, and GET paths are reads. So allowing GET for viewers does not open a write.
- `attachTerminal` and `fixtureTerminal` new optional `readOnly` parameter: the only callers are `server.ts:154-155` and `tests/sessions.test.ts:235`; the default `false` fails open for any future caller (already in Consider).
- Migration is `PRAGMA user_version` driven and idempotent (`db.ts:62-70`); ran on the live DB copy with no error.

### Before you merge
Run `ci/migrate.mts` against a fresh `.backup` of the production DB, then Sync once and sign in with one viewer token. Add `forbidden` to the login messages or exempt `/auth/login` from `viewerBlock`. Add a deploy note: all sessions end once, run Sync after deploy.
