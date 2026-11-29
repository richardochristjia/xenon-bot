# Context pack

BASE: origin/main (merge base 8c96026), HEAD 47a6f15, branch plane-auth-roles
CHANGED: 30 source/test/doc files outside `.plans/`, +522/-147 (41 files with `.plans/`, +1044/-147)

## What this change does
Plane Frontend Work members can sign in with their own Plane token as read-only `viewer`; the owner stays `owner`. The role is re-derived on every request. The server rejects viewer writes and feeds terminals to viewers read-only. The draft membership guard and `allowedPlaneUserIds` are gone. The login page and logo were redesigned (atom-o). Spec: `.plans/plane-auth-roles/plan.md`.

## Files
- `src/server/auth.ts` — `Auth`: `roleOf`:36 (owner first, then member list), `lookup`:56, `session`:66, `login` (fixture tokens :80-83, real path :94), `start`, `gate`:122; `viewerBlock`:25 is the viewer route policy
- `server.ts` — wires `Auth` with a member-list closure :37; viewer block :84-87 before the fixture `/api/*` branch; `/api/state` adds `me`, `role` :95; WS upgrade passes `readOnly` :150-154
- `src/server/sync.ts` — `PlaneCheck.members` :8, stored in `planeCheck` :75; `members()` :90; `draftBlockReason()` :95 now always null
- `src/server/sessions.ts` — `attachTerminal(..., readOnly)` :207, ignores viewer input and resize :215
- `src/server/fixture.ts` — `planeCheck.members` in BASE; `fixtureTerminal(readOnly)` :190
- `src/server/db.ts` — migration adds `auth_sessions.plane_user_id` :54
- `src/server/config.ts`, `xenon.config.example.json` — `allowedPlaneUserIds` removed
- `src/lib/store.tsx` — `XState.role`, `PlaneCheck.members`, `useViewer()` :60; `useMarkTicketSeen` skips viewers
- `src/components/Shell.tsx`, `ui.tsx`, `home/HomeFeed.tsx`, `home/useHomeShortcuts.ts`, `src/app/{page,queue,settings}`, `tickets/[ref]`, `sessions/[ref]` — hide action controls, Viewer badge, atom-o logo
- `src/app/login/page.tsx`, `globals.css`, `layout.tsx`, `icon.svg` — redesigned login (error messages by code :7-8, `?reason=removed` notice :53/:94), logo, favicon
- `tests/{core,sync,sessions,ac-server,draft}.test.ts`, `e2e/app.spec.ts` — new and updated tests
- `README.md` — viewers documented

## API contracts
- `POST /auth/login {token}` → 200 `{displayName, role}` + cookie; 401 `invalid_token`; 403 `not_allowed`. Declared in `src/server/auth.ts:80-99`. Fixture tokens: `fixture` owner, `fixture-viewer`, `fixture-outsider` (403).
- `POST /auth/logout` → 200, allowed for viewers (`auth.ts:28`).
- `GET /api/state` → existing state plus `me`, `role: "owner"|"viewer"` (`server.ts:95`, type `src/lib/store.tsx:29`). A missing `role` is treated as owner in the UI.
- Viewer policy, `viewerBlock` `auth.ts:25`: `/settings` → 302 `/`; `/api/settings`, `/api/audit`, `/api/checks`, `/api/fixture/state` → 403; any non-GET/HEAD/OPTIONS except `/auth/logout` → 403 `{error:"forbidden"}`.
- Removed member: API → 401; page → 302 `/login?reason=removed` and row deleted (`auth.ts:122-129`). Session row without `plane_user_id` → 401.
- `GET /ws/terminal/:id` upgrade → 401 without a session (`server.ts:150`); viewers get output only.

## Test entry points
- `tests/core.test.ts` (Auth :87-117, `viewerBlock` :162) — `npx vitest run tests/core.test.ts`
- `tests/sync.test.ts` (extra members do not block drafting) — `npx vitest run tests/sync.test.ts`
- `tests/sessions.test.ts` (viewer terminal) — `npx vitest run tests/sessions.test.ts`
- `tests/ac-server.test.ts` (fixture server, viewer 403s) — `npx vitest run tests/ac-server.test.ts`; needs :4600 and the Next lock free
- `tests/draft.test.ts` — `npx vitest run tests/draft.test.ts`
- `e2e/app.spec.ts` (viewer :50, owner :79, login layout :86, errors :101, removed :130) — `npm run e2e`
- All: `npm run lint` (tsc), `npm test`, `npm run e2e`. `tests/doctor.test.ts` "worktree root trusted" already times out on main.

## Acceptance criteria (plan.md:276-297)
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
- manual: a real teammate token signs in, watches a terminal and cannot act (needs real Plane).
- manual: a Plane user outside Frontend Work is refused with the not-allowed message.
- manual: removing a teammate from Frontend Work then pressing Sync signs out their open tab with the removed notice.

## Do not re-derive
- Role comes from `roleOf` (`auth.ts:36`): owner id wins over membership. Members come from the last Sync's stored `planeCheck.members` (`sync.ts:90`), not from a live Plane call. Before the first Sync after deploy, old stored checks have no `members`, so viewers get `not_allowed` and the owner is unaffected.
- The viewer block runs before the fixture `/api/*` branch (`server.ts:84` vs `:99`) so the fixture cannot accept viewer writes.
- `/auth/login` has no session for first-time users, so the viewer block never applies to it. A signed-in viewer who POSTs `/auth/login` gets 403 (expected, not part of the plan).
- `allowedPlaneUserIds` now remains only in `.taste-skill/` and `.lavish/` tooling copies, not in `src/`.
- Known not part of this change: `tests/doctor.test.ts` "worktree root trusted" timeout; one flaky e2e `Shortcuts: ?, S, n, cmd+1 and escape` (timing, unconfirmed).
- Unverified, from `risks.md`: the pixel match to canvas 09 (not reachable offline); the stock :4600 runs (the user's dev server holds the port, so tests ran on :4601); the viewer UI was not walked in a real browser beyond e2e.
- Plan anti-goals: no OAuth, no stored Plane tokens, no more than two roles, and no change to the cookie lifetime or rate limit.

## Diff
Diff not inline (about 11,600 words in source files). Print by group:
- Server: `git diff origin/main...HEAD -- server.ts src/server xenon.config.example.json`
- Client and UI: `git diff origin/main...HEAD -- src/lib src/components src/app`
- Tests: `git diff origin/main...HEAD -- tests e2e`
- Docs: `git diff origin/main...HEAD -- README.md`
- Everything but plan files: `git diff origin/main...HEAD -- . ':!.plans'`
