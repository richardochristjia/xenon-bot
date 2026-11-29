# Plane login for teammates, read-only viewer role, login redesign

Tier L (auth, permissions, DB migration, visible change). Design source of truth: the
"xenon-bot UI · handoff" canvas, artboards **09 · Sign in** (`project/Login.dc.html`,
https://claude.ai/artifact/9fJaxK2B9DwHb75gyymhq1#artboard-Login) and **Logo options, D**
(`project/Logo-Options.dc.html`, #artboard-Logo-Options). Plan page:
`.lavish/plane-auth-roles/plan.html`.

## Problem

- Login accepts only the single owner: the Plane user behind the pasted token must equal
  `owner.planeUserId` (`src/server/auth.ts:69`).
- Anyone signed in can do everything: Sync, Draft, Approve, Resume, type into terminals.
- Drafting is blocked while Plane project Frontend Work has any member outside
  `allowedPlaneUserIds` (`src/server/sync.ts:78`, `:90-94`), so teammates can't even be added to
  the project.
- The login page is a bare token card that says "Only the owner can sign in".

## Solution

- Login stays a personal Plane API token, checked once against `/api/v1/users/me/` and never
  stored. Xenon keeps its own 7-day cookie.
- Each session carries the Plane user id. Its role is derived **on every request**:
  `owner.planeUserId` gives `owner`; an id in the Frontend Work member list stored by the last
  Sync gives `viewer`; anything else is signed out.
- Viewers can read every page except Settings and take no action. The server rejects every
  non-GET request from a viewer except logout. Terminals stream to them read-only.
- The membership draft guard and `allowedPlaneUserIds` are removed.
- The login page is rebuilt from canvas 09 with the new logo D (the "xenon" wordmark with an
  atom o). The atom-o icon replaces the Xe avatar in the sidebar and the favicon.

## Dialectical Outcomes (Why)

- **"Share the Plane session" is impossible here, so login stays a token.** `plane login` only
  writes `{token, default_workspace}` to `~/.config/plane-cli/<profile>.json`, and the CLI sends
  it as `X-API-Key`. There is no browser session behind it. The server's profile holds the
  owner's token, so reusing it would sign everyone in as the owner.
- **Probes on company Plane:**
  - `GET /auth/o/authorize-app/` and `POST /auth/o/token/` return 404, so "Sign in with Plane"
    (OAuth) is out. Plane OAuth apps exist on Plane Cloud only (makeplane/plane#8782).
  - Plane serves on a bare IP:port with email+password login only, so Plane's web cookie can
    never reach xenon.
  - Relaying Plane passwords through xenon was rejected: xenon would see passwords, and it
    depends on an undocumented endpoint.
- **Viewer list = Frontend Work project members (user choice 2B), not a config list.**
- **Draft guard dropped (user choice B).** Keeping the guard would force every viewer into
  `allowedPlaneUserIds`, which collapses back into a config list and marks viewers as trusted
  ticket authors. What remains after dropping it:
  - the draft agent runs with read-only tools;
  - nothing runs until the owner approves the prompt.
  The accepted risk is that any member's ticket text reaches the draft agent.
- **Terminals visible read-only (user choice 3A).** The terminal *is* the agent activity.
  Resize counts as an action because it changes the owner's pty size.
- **Role derived per request, not stored.** Removing someone from Frontend Work revokes them at
  the next Sync without touching cookies. Session rows from before the migration have no id and
  count as signed out, so everyone signs in once more.
- **Record contradictions approved by the user:** the single-user `(deploy)` entry and the
  single-user `(auth)` login entry are amended (see Record Updates).
- **Logo D chosen over the tile, orbit, notation and mascot options.** Its atom-o icon becomes
  the app icon.

## Relevant Files (Where)

| File | Change |
|---|---|
| `src/server/sync.ts` | `PlaneCheck` stores `members` instead of `foreignMembers`. Delete the membership rule in `draftBlockReason` and add a `members()` reader. |
| `src/server/config.ts` | Stop requiring `allowedPlaneUserIds` and drop it from `Config` (old configs with the key still parse). |
| `xenon.config.example.json` | Remove `allowedPlaneUserIds`. |
| `src/server/db.ts` | New migration: `ALTER TABLE auth_sessions ADD COLUMN plane_user_id TEXT;`. |
| `src/server/auth.ts` | Owner-or-member login, `session()` returns `{displayName, role, userId}`, a removed-member check, the fixture viewer token, audit actor. |
| `server.ts` | Viewer gate after `auth.gate`, owner-only routes, role in `/api/state`, read-only terminal flag. |
| `src/server/sessions.ts` | `attachTerminal(..., readOnly)` drops input and resize when true. |
| `src/server/fixture.ts` | `fixtureTerminal(..., readOnly)` likewise. Fixture state carries no foreign members. |
| `src/lib/store.tsx` | `XState.role`. `useMarkTicketSeen` skips the POST for viewers. `PlaneCheck` type updated. |
| `src/components/Shell.tsx` | Atom-o logo at :34. Hide Sync, the Settings link and mark-read for viewers. Viewer badge. Plane-check issue text without foreign members. |
| `src/app/page.tsx`, `src/components/home/HomeFeed.tsx`, `src/components/home/useHomeShortcuts.ts` | Hide or skip Sync now, Draft and the `s` shortcut for viewers. |
| `src/app/tickets/[ref]/page.tsx`, `src/app/sessions/[ref]/page.tsx`, `src/app/queue/page.tsx` | Hide prompt edit, Draft, Redraft, Skip, Comment, Approve, Resume, Start over, retarget and retry for viewers. |
| `src/app/settings/page.tsx` | Plane card without foreign members. The page is owner-only via the gate. |
| `src/app/login/page.tsx`, `src/app/globals.css` | Rebuild from canvas 09: two panels, orbits, crew, errors, help, removed notice. |
| `src/app/layout.tsx` | Add `Space+Grotesk:wght@700` to the Google Fonts link at :12. |
| `src/app/icon.svg` | Atom-o icon: a blue ring with an amber electron on a dark tile. |
| `tests/core.test.ts` (auth), `tests/sync.test.ts`, `tests/sessions.test.ts`, `tests/ac-server.test.ts`, `e2e/app.spec.ts` | Tests below. |
| `README.md` | Config table: drop `allowedPlaneUserIds`, describe viewers and the `fixture-viewer` token. |
| `.agents/RECORD.md` | Record Updates, written at the end. |

## Key Code Context (What)

`src/server/auth.ts` (current, condensed):
```ts
session(req: IncomingMessage): { displayName: string } | null {
  const id = cookieId(req);
  if (!id) return null;
  const row = this.db.prepare("SELECT display_name, expires_at FROM auth_sessions WHERE id_hash = ?")
    .get(this.hash(id)) as { display_name: string; expires_at: number } | undefined;
  return row && row.expires_at > Date.now() ? { displayName: row.display_name } : null;
}
async login(ip: string, token: unknown) {
  ...
  if (this.fixture) return token === "fixture" ? this.start({ display_name: "Fixture Owner" }) : fail(401, "invalid_token");
  res = await fetch(new URL("/api/v1/users/me/", this.cfg.plane.host), { headers: { "X-API-Key": token } });
  ...
  const me = (await res.json()) as { id?: string; display_name?: string };
  if (!me.id || me.id !== this.cfg.owner.planeUserId) return fail(403, "not_allowed");
  return this.start(me);
}
private start(me: { display_name?: string }) {
  ... INSERT INTO auth_sessions (id_hash, created_at, expires_at, display_name) VALUES (?,?,?,?)
  audit(this.db, me.display_name ?? "owner", "login", "");
  return { status: 200, body: { displayName: ... }, cookie: this.cookie(id, MAX_AGE) };
}
gate(req, res, path): boolean {
  if (path === "/auth/login" || path.startsWith("/_next/") || path.startsWith("/internal/hooks/") || path === "/login" || path === "/icon.svg") return true;
  if (this.session(req)) return true;
  if (path.startsWith("/api/") || path.startsWith("/auth/")) res.writeHead(401, ...).end('{"error":"unauthorized"}');
  else res.writeHead(302, { location: "/login" }).end();
  return false;
}
```

`src/server/sync.ts`:
```ts
export interface PlaneCheck { missingLabels: string[]; foreignMembers: { id: string; display_name: string }[]; }
planeCheck(labels, members) {
  const check = { missingLabels: ..., foreignMembers: members.filter((m) => !this.cfg.allowedPlaneUserIds.includes(m.id)) };
  this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('plane_check', ?)").run(JSON.stringify(check));
  return check;
}
lastCheck(): PlaneCheck | null { /* reads settings.plane_check */ }
draftBlockReason(): string | null {
  const c = this.lastCheck();
  return c?.foreignMembers.length ? `Frontend Work has members outside the allowed list: ...` : null;
}
```
`plane.members()` returns `{ id, display_name }[]` from `plane projects members`.

`server.ts` request order (condensed):
```ts
if (!auth.gate(req, res, path)) return;
if (non-GET && !path.startsWith("/internal/hooks/") && foreignOrigin(req)) return json(res, 403, { error: "bad_origin" });
if (path === "/auth/login" && POST) ...
if (path === "/auth/logout" && POST) ...
if (path === "/api/state") return json(res, 200, { ...(fixture?.state() ?? api.state()), me: auth.session(req)?.displayName });
if (fixture && path.startsWith("/api/")) { ... fixtureApi(...) }   // fixture handles POSTs too
... /api/sync, thumbs, api.handle, plane-check, tickets.handle, writebacks retry, hooks, sessions.handle
// upgrade:
if (!auth.session(req)) 401; if (foreignOrigin(req)) 403;
if (fixture) return fixtureTerminal(wss, req, socket, head);
return sessions.attachTerminal(wss, req, socket, head, sid);
```

`src/server/sessions.ts` `attachTerminal` message handler:
```ts
ws.on("message", (raw) => {
  const s = raw.toString();
  try { const j = JSON.parse(s); if (j?.type === "resize" && j.cols > 0 && j.rows > 0) return h.resize(j.cols | 0, j.rows | 0); } catch {}
  h.write(s);
});
```
`fixtureTerminal` echoes non-`{` messages back.

`src/server/db.ts`: `MIGRATIONS` is an array of SQL strings applied by `PRAGMA user_version`. Append exactly one entry, never edit old ones.
```sql
CREATE TABLE auth_sessions (id_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, display_name TEXT);
```

Client: `XState` in `src/lib/store.tsx` has `me?: string`. `useMarkTicketSeen(ref)` POSTs `/api/tickets/:ref/seen`. Mutations go through the store's `post()` (:96) and `sync()` (:106). `Shell` returns bare children on `/login` (`Shell.tsx:229`), so the login page draws no sidebar.

Logo D markup reference (from the canvas):
```html
<div role="img" aria-label="Xenon" style="font-family:'Space Grotesk';font-weight:700;font-size:40px;line-height:1;letter-spacing:-0.04em">
  <span aria-hidden="true">xen</span><span aria-hidden="true" style="position:relative;display:inline-block;width:.56em;height:.56em;margin:0 .03em 0 .02em;box-sizing:border-box;border-radius:50%;border:.1em solid #60A5FA"><span style="position:absolute;right:-.14em;top:-.14em;width:.2em;height:.2em;border-radius:50%;background:#F5A524;box-shadow:0 0 0 .05em var(--panel-bg)"></span></span><span aria-hidden="true">n</span>
</div>
```

## Implementation Algorithm (How)

### Phase 1 — The member list replaces the draft guard
1. `PlaneCheck = { missingLabels: string[]; members: { id: string; display_name: string }[] }`. `planeCheck()` stores all members.
2. `Sync.members(): string[]` returns `lastCheck()?.members?.map(m => m.id) ?? []`. Old stored checks have no `members`, which gives `[]`.
3. `draftBlockReason()` returns `null` (keep the method; callers stay). Delete the foreign-member text.
4. Remove `allowedPlaneUserIds` from `Config`, `validateConfig` and the example config. Unknown keys are already ignored, so old configs parse.
5. Settings Plane card and Shell issues list: drop the foreign-member rows. Keep the label check.

### Phase 2 — Roles at login and per request
1. Migration: `ALTER TABLE auth_sessions ADD COLUMN plane_user_id TEXT;`.
2. `Auth` constructor gains `members: () => string[]`. `server.ts` passes `() => fixtureMode ? ["fixture-viewer"] : sync.members()`.
3. `roleOf(userId)`: `userId === cfg.owner.planeUserId` gives `"owner"`; `members().includes(userId)` gives `"viewer"`; otherwise `null`. Fixture: the owner id is `cfg.owner.planeUserId` (example config value) and the viewer id is `"fixture-viewer"`.
4. `login`:
   - Fixture:
     - `"fixture"` starts the owner session;
     - `"fixture-viewer"` starts a viewer session;
     - `"fixture-outsider"` gives `fail(403, "not_allowed")`;
     - anything else stays `invalid_token`.
   - Real: after `/users/me/`, `roleOf(me.id)`. `null` gives `fail(403, "not_allowed")`.
   - `start(me)` stores `plane_user_id`, audits the actor as `` `${display_name} (${id})` `` and returns `{ displayName, role }`.
5. Add a private `lookup(req)` that returns `{ row, role } | null`. It returns `null` when there is no cookie, no row, the row is expired, or `plane_user_id` is null. Otherwise `role = roleOf(row.plane_user_id)`, which may be null.
   - `session(req)` returns `{ displayName, userId, role }` only when `lookup` gives a non-null role, else `null`. Every existing caller keeps working, because `.displayName` is unchanged.
6. `gate()`: when `lookup` returns a row whose `role` is null (a removed member), delete that row and answer:
   - pages: 302 to `/login?reason=removed` with `set-cookie` clearing `xenon_session`;
   - API: 401.

   Everything else is unchanged.
7. Login page copy for `not_allowed`: "This account isn't in Frontend Work." / "Ask the owner to add you to the Frontend Work project in Plane, then sign in again after the next Sync."

### Phase 3 — Server enforcement
1. Right after `auth.gate` in `server.ts`, and before the origin check and the fixture branch, read `const s = auth.session(req)`. If `s?.role === "viewer"`:
   - Methods other than GET, HEAD and OPTIONS, unless the path is `/auth/logout`: return 403 `{"error":"forbidden"}`. The fixture API sits behind this too.
   - Paths `/settings` (page): 302 to `/`. `/api/settings`, `/api/audit` and `/api/checks`: 403.
2. `/api/state` adds `role: s?.role`.
3. Upgrade: `const s = auth.session(req)`, then pass `readOnly = s.role === "viewer"` to `sessions.attachTerminal(..., readOnly)` and `fixtureTerminal(..., readOnly)`. When read-only, the message handler returns immediately and the output still streams.
4. Audit every GET route in `api.handle`, `tickets.handle` and `sessions.handle` to confirm none changes state. Known: `seen`, `read`, `read-all` and `retry` are POSTs.

### Phase 4 — The UI follows the role
1. `XState.role?: "owner" | "viewer"`. Add `const canAct = state.role !== "viewer"` in the components that render actions.
2. Hide for viewers:
   - Sync (Shell button, Home "Sync now" at `HomeFeed.tsx:48`, the `s` shortcut at `useHomeShortcuts.ts:26`);
   - Draft and Redraft (`page.tsx:76`, ticket page);
   - Skip, Comment, prompt edit and Approve;
   - Resume and Start over;
   - retarget and writeback retry;
   - notifications mark-read and read-all;
   - the Settings rail link;
   - the Home Enter shortcut, only where it triggers an action (navigation stays).
3. `useMarkTicketSeen` does nothing for viewers.
4. Shell shows a "Viewer" badge (run-bg/run-text tokens) next to the display name.

### Phase 5 — Login page redesign + logo D (canvas 09)
1. Layout: a flex-wrap row of two panels, each `flex: 1 1 420px`. They stack at phone width with no horizontal scroll and 16px gutters.
2. Left panel (background `--rail`, right border):
   - logo D wordmark at 40px, "AGENT CONSOLE" in small mono caps;
   - **80px** gap, then the h1 "Watch the crew work through Frontend Work.";
   - the subcopy "Every agent session, its live terminal and each ticket's status, in one place. Sign in with the Plane account you already use.";
   - the crew row: `Avatar` he/ne/ar/kr/rn in 64px cards with names, decorative;
   - a "Who gets in" box: an Owner chip with "Drafts prompts, approves tickets and runs sessions.", and a Viewer chip with "Any member of the Frontend Work project in Plane. Sees agents, terminals and task status. Read-only.";
   - the footer line "Access follows Frontend Work membership and updates on each Sync."
3. Right panel: a dot-grid background (radial-gradient 1px dots, 24px), `position: relative; overflow: hidden`.
   - **Orbits** (decorative, `aria-hidden`):
     - a 1260px box centred at (80%, 18%) of the panel;
     - five rings with radii 120/210/320/450/600, electrons 2/8/18/18/8, spin durations 60/90/130/175/230s, alternating direction;
     - 5px dim electrons (`#2C4566`); one 7px lit electron per ring, blue on rings 0–3 and amber on ring 4;
     - the Xe `Avatar` (64px, working) as the nucleus;
     - agents riding rings, each counter-rotated with the ring's duration so it stays upright: he on ring 1 at 60°, ne on ring 2 at 75° and ar on ring 2 at 185°, kr on ring 3 at 82°, rn on ring 4 at 150°; statuses working/working/idle/working/idle;
     - `@media (prefers-reduced-motion: reduce)` stops every rotation.
   - Form card (z-index above the orbits, max-width 400):
     - the h2 "Sign in", "Paste your personal Plane API token.";
     - the label "Plane API token", a password input with a Show/Hide toggle (`aria-pressed`);
     - the help line "Checked once with Plane, never stored. You stay signed in for 7 days.";
     - the error alert (title + body, `role="alert"`), and `aria-invalid` on the input for `invalid_token` and `not_allowed`;
     - a primary amber button "Sign in" / "Checking with Plane…" with a spinner and `aria-busy`;
     - a `<details>` "Where do I get a token?" with three steps: Plane → Profile settings → API tokens; add a token named `xenon` and copy it; paste it here.
   - Below the card: "Not in Frontend Work? Ask the owner to add you to the project in Plane."
   - `?reason=removed`: a warn notice above the card, "You were signed out because your Plane account is no longer in Frontend Work."
4. Error copy:
   - `invalid_token`: "Plane rejected that token." / "Check that you copied all of it, or create a new one."
   - `not_allowed`: see Phase 2 step 7.
   - `rate_limited`: "Too many attempts." / "Wait a minute and try again." (button disabled).
   - `plane_unreachable`: "Couldn't reach Plane." / "Check that Plane is up, then try again."
5. On success, redirect to `/` as today. The canvas "Signed in" screen and its `state` tweak are not built.
6. Use existing CSS tokens (`--bg`, `--rail`, `--surface`, `--border`, `--amber`, `--run-*`, `--bad-*`, `--warn-*`) so the light theme works. Orbit and logo colours: `--link`/`#60A5FA`, `--amber`.
7. Logo D on the login page. Atom-o icon:
   - the sidebar logo slot at `Shell.tsx:34`, with `title="xenon"`, `aria-label="Xenon"`;
   - `src/app/icon.svg` (32×32: dark tile `#0F1B33` rx 7, ring r≈7 stroke 3 `#60A5FA`, amber electron r≈2.5 at the top right).
8. Add Space Grotesk 700 to `layout.tsx:12`.

### Phase 6 — Tests, README, record
The tests are listed under Test Strategies. Update the README config table and the fixture note. Record updates come last (see the Verification task).

## Phases (from the approved plan)
1. The member list replaces the draft guard.
2. Roles at login and per request.
3. Server enforcement.
4. The UI follows the role.
5. Login page redesign + logo D.
6. Tests, README, record.

## Acceptance Criteria

Automated (vitest + Playwright on the fixture):
1. The owner's token signs in as `owner`, and existing owner flows pass.
2. A Frontend Work member's token signs in as `viewer`. A non-member gets 403 `not_allowed`.
3. A viewer gets 403 on every POST/PUT route: sync, draft, redraft, skip, comment, prompt, approve, session restart/resume, retarget, retry, notifications read/read-all, seen, checks. `POST /auth/logout` returns 200.
4. A viewer can't reach `/settings` (302 to `/`), `/api/settings`, `/api/audit` or `/api/checks` (403).
5. Viewer terminal input and resize never reach the pty, and output still streams.
6. After a Sync drops a viewer from the member list, their next request is 401, or a 302 to `/login?reason=removed` for pages.
7. Session rows without a Plane user id get 401.
8. Drafting is not blocked when Frontend Work has members besides the owner.
9. The viewer UI shows no action controls and has a Viewer badge.
10. The login page matches canvas 09: two panels at 1440px, stacked at 390px with no horizontal scroll, axe clean.
11. Each login error shows its own message, and token errors set `aria-invalid` on the field.
12. A removed viewer lands on `/login?reason=removed` and sees the removed notice.
13. The orbit animation stops under `prefers-reduced-motion`.
14. The sidebar logo and favicon show the atom-o icon, and the login page shows the "xenon" wordmark with the atom o.

Manual (real Plane):
- manual: A teammate in Frontend Work creates a token (Plane → Profile settings → API tokens), signs in, watches a running session's terminal and finds no way to act.
- manual: A Plane user outside Frontend Work is refused with the not-allowed message.
- manual: After removing that teammate from Frontend Work and pressing Sync, their open tab is signed out and shows the removed notice.

## Test Strategies

| # | Case | Expected | Where |
|---|---|---|---|
| 1 | Login with the owner id | 200, role owner | `tests/core.test.ts` (Auth) |
| 2 | Login with an id in stored members | 200, role viewer | `tests/core.test.ts` |
| 3 | Login with an unknown id | 403 not_allowed, audited | `tests/core.test.ts` |
| 4 | Login before any Sync (no members) | owner OK, viewer 403 | `tests/core.test.ts` |
| 5 | Viewer session, member later removed | next request 401 / 302 `?reason=removed`, row deleted | `tests/core.test.ts` |
| 6 | Legacy session row without `plane_user_id` | 401 | `tests/core.test.ts` |
| 7 | Viewer POST approve, sync, session resume | 403, no state change | `tests/ac-server.test.ts` (fixture server) |
| 8 | Viewer POST `/auth/logout` | 200, cookie cleared | `tests/ac-server.test.ts` |
| 9 | Viewer GET `/settings`, `/api/audit` | 302 `/`, 403 | `tests/ac-server.test.ts` |
| 10 | Viewer terminal sends keys + resize | pty `write`/`resize` never called, output received | `tests/sessions.test.ts` |
| 11 | Frontend Work has extra members | `draftBlockReason()` null, check stores members | `tests/sync.test.ts` (replace the foreign-member test at :161) |
| 12 | Fixture sign-in with `fixture-viewer` | Agents and session pages render, no action buttons, Viewer badge, axe passes | `e2e/app.spec.ts` |
| 13 | Fixture sign-in with `fixture` | owner flows unchanged | `e2e/app.spec.ts` |
| 14 | Login page at 1440px and 390px | two panels, then stacked, no horizontal scroll, axe clean | `e2e/app.spec.ts` |
| 15 | Wrong token, then a non-member token | each message, field `aria-invalid` | `e2e/app.spec.ts` (fixture: any other token is invalid; add a fixture `not_allowed` token if needed) |
| 16 | Removed viewer cookie opens `/` | 302 `/login?reason=removed`, notice shown | `tests/core.test.ts` + `e2e/app.spec.ts` |
| 17 | Reduced-motion emulation on `/login` | orbit `animation-name: none` | `e2e/app.spec.ts` |

Commands: `npm run lint`, `npm test`, `npm run e2e`. Running a dev server (`next dev` on :4600)
blocks `tests/ac-server.test.ts` and e2e with "Another next dev server is already running", so
stop it first. `tests/doctor.test.ts` "worktree root trusted" already times out on main (cause
unconfirmed). Don't count it as a regression.

## Anti-Goals (Out of Scope)
- OAuth / "Sign in with Plane", sharing Plane's web cookie, relaying Plane passwords.
- Per-viewer notification read state, viewer-specific pages, more roles than owner/viewer.
- Narrowing viewers by Plane project role (guest/member/admin).
- Storing Plane tokens. Changing the 7-day cookie lifetime or the rate limit.
- The canvas "Signed in" screen, the `state` tweak, the logo options board.
- Restyling other pages beyond hiding actions and the sidebar logo swap.

## Edge Cases & Gotchas
- **Order in `server.ts`:** the viewer check must run before the fixture `/api/*` branch, or the fixture accepts viewer POSTs.
- **The owner wins:** the owner may also be a project member, so check the owner id first.
- **Before the first Sync after deploy:** old `plane_check` rows have no `members`, so viewers get `not_allowed` until a Sync runs. The owner is unaffected.
- **Seen markers:** the `seen` POST must be skipped client-side for viewers, or every viewer page load logs 403s. The server still rejects it.
- **Resize:** dropping viewer resize means a viewer's xterm may be a different size than the pty. That is acceptable; the output still renders.
- **Electron ring mask:** the atom-o electron's `box-shadow` colour must equal the panel background in both themes. Use the panel's token.
- **Space Grotesk loads from Google Fonts on a signed-out page.** The gate already allows external URLs (browser-side), and the font falls back to Inter.
- **Fixture `/api/state`** must still merge `role`.
- **Audit actor:** `display_name (id)` avoids collisions between users with the same name.

## Navigation Anchors
- `Auth.login`, `Auth.session`, `Auth.gate`, `Auth.start` in `src/server/auth.ts`
- `createServer` handler and `server.on("upgrade")` in `server.ts`
- `Sessions.attachTerminal` in `src/server/sessions.ts`, `fixtureTerminal` in `src/server/fixture.ts`
- `Sync.planeCheck`, `Sync.draftBlockReason`, `Sync.lastCheck` in `src/server/sync.ts`
- `MIGRATIONS` in `src/server/db.ts`
- `XenonProvider`, `useMarkTicketSeen` in `src/lib/store.tsx`; `Shell` in `src/components/Shell.tsx`
- `Login` in `src/app/login/page.tsx`

## Dependency Mappings
- No new npm packages.
- New Google Font family: Space Grotesk 700 (existing `<link>`).
- Internal: `Auth` depends on `Sync.members()` (an injected function); the login page uses `@/components/Avatar`.

## Record Updates
Amend:
- (auth) Login is handled by verifying a Plane API token against Plane's current-user endpoint, which must match the configured owner or a member of Plane project Frontend Work.
- (deploy) The app runs on a company server for one owner, with read-only viewers drawn from Plane project Frontend Work.

(These replace `(auth) Login is handled by verifying a Plane API token against Plane's current-user endpoint, which must match the single configured user.` and `(deploy) The app runs on a company server for a single user, and multi-user access is out of scope.`)

Add:
- (auth) Members of Plane project Frontend Work sign in as viewers, who can read every page except Settings and take no action.
- (auth) A session's role is derived on every request from the configured owner and the Frontend Work member list stored by the last Sync.
- (auth) Viewers watch session terminals read-only, and their keystrokes and resizes never reach the session.
- (draft) Drafting is never blocked by who belongs to Plane project Frontend Work.

## Divergences noted by context pack (unattended run)
- `viewerBlock` (`src/server/auth.ts:25`) also returns 403 for `/api/fixture/state`, which AC4 does not list.
- A signed-in viewer that POSTs `/auth/login` gets 403 from the viewer block (`server.ts:84`), so a viewer cannot switch accounts without logging out first. The plan does not mention this.

## Review divergences (interrogate)
- Context pack said tests/ac-server.test.ts needs :4600; it uses a random port (tests/ac-server.test.ts:22-26). Pack not edited.
- Review found AC6/AC12 hold only for a direct page request, not for an open tab (review.md Act on 2); the plan's manual check "signs out their open tab with the removed notice" is expected to fail until fixed.

## Blast radius divergences (check-impact)
- The viewer re-login 403 is now confirmed on a live fixture server (review.md Blast radius, risk 1). The login page shows the generic "Sign in failed" for it.
- Deploy side effect not in the plan: the `auth_sessions` migration signs out every existing session once (AC7 by design).

## Falsify divergences (unattended run)
- Two interrogate "Act on" items are not being fixed: open sockets outliving removal (leave open, scripted client only; browser tabs close on `sync.finished`) and the real-terminal wiring test (narrowed to dropping the `readOnly = false` defaults so tsc catches an omitted flag). Plan AC5/AC6 still hold for browsers.
- Fixing: viewer output assertion (`tests/sessions.test.ts`) and the removed notice for an open tab (401 body `reason:"removed"`, client redirect). This adds a `reason` field to the 401 body, which the plan did not list.
- Viewer `/auth/login` 403 and the one-time sign-out at deploy stay as is; both go in the PR description. See falsify.md.

## Fix round divergences (unattended run)
- Done as falsify ruled; no extra rule or flag added. The 401 body carries `reason:"removed"` only when a session row existed but its role is gone (the same `l` branch that already chose the page redirect).
- e2e and `tests/ac-server.test.ts` again ran under a temporary port 4601 config and `distDir: ".next-e2e"` override (user dev server holds :4600 and the Next lock); reverted, plus Next's auto-edit to `tsconfig.json`.

## Divergence: simplify pass
`Auth.lookup` now returns `userId` (no non-null assertion); `AtomO` comment and the duplicate `aria-label` on the sidebar logo removed. No behaviour change.

## Spec check (gap-analysis, unattended run)
- AC1-9 and AC11-14 met with test evidence (`tests/core.test.ts`, `tests/ac-server.test.ts`, `tests/sessions.test.ts`, `tests/sync.test.ts`, `e2e/app.spec.ts`). `.agents/RECORD.md` holds exactly the plan's two amended and four added entries and matches the code; the removed-member 401 `reason` field is an implementation detail, not Record material.
- AC10 stays open: canvas 09 is not in the repo or plan folder (`docs/design/HANDOFF.md` only lists login screens as out of scope), so the pixel match cannot be compared. Layout, stacking, no horizontal scroll and axe are covered by e2e.
- Manual checks (real Plane and a teammate) stay unchecked.
- `docs/design/HANDOFF.md:565` still lists "Login screens (it runs locally for a single user)" as out of scope. It is a design handoff, not the Record, so it was left as is; the user may want to amend it.
- `npm test` ran green except `tests/ac-server.test.ts`, which cannot boot while the user's dev server holds the Next lock; it passed (5/5) under a temporary `distDir: ".next-e2e"` override, reverted and the build dir removed.
