# Context pack

BASE: origin/main
CHANGED: 8 source/test files (src, tests, e2e), +175/-22 (plus RECORD.md and .plans)

## What this change does
Gives the rail's Sessions and Projects tabs their own pages (`/sessions`, `/projects`) with loading, empty and failed states, retitles Settings, and adds a static favicon `/icon.svg` that the auth gate lets through by exact path. No server API change.

## Files
- `src/components/Shell.tsx` — rail; Sessions href `/sessions`, Projects href `/projects` (Rail at ~:20-29)
- `src/app/sessions/page.tsx` — new list page: newest session per ticket, live first, rows link to `/sessions/<ref>`
- `src/app/projects/page.tsx` — new page: Registered projects table, `Health`, missing-label banner moved from Settings
- `src/app/settings/page.tsx` — projects section/banner/`Health` removed; title "Settings", sub "Local only"
- `src/app/icon.svg` — favicon, Xe head, no tile (user choice A; do not substitute)
- `src/server/auth.ts:94` — `Auth.gate` allowlist gains `path === "/icon.svg"` (exact match only)
- `tests/core.test.ts:104-105` — gate unit test: icon allowed, `/icon.svg.map`, `/settings`, `/sessions` give 302
- `e2e/app.spec.ts:165-216` — new e2e for sessions, projects, failed load, favicon; Settings heading assertion updated
- `.agents/RECORD.md` — one auth entry for the public icon

## API contracts
- `GET /api/state` → `{tickets, sessions, projects, connections, notifications, unread, capacity, lastSync}`; declared as `XState` / `EMPTY` in `src/lib/store.tsx:32`; sessions come ordered `started_at DESC`, no status filter (`src/server/api.ts:29-32`)
- Store flags `loaded` and `error` (`src/lib/store.tsx:50,61`) gate the skeleton / empty / failed branches
- Gate: `GET /icon.svg` unauthenticated → 200 `image/svg+xml`; other pages 302 (`src/server/auth.ts:93-94`)

## Test entry points
- `tests/core.test.ts` — `npx vitest run tests/core.test.ts` (all: `npm test`)
- `e2e/app.spec.ts` — `npx playwright test e2e/app.spec.ts` (all: `npm run e2e`)
- Types/lint: `npm run lint` (`tsc --noEmit`)

## Acceptance criteria
1. In S1 (no data), clicking Sessions in the rail opens `/sessions`. The link carries `aria-current="page"`, and the page shows "No sessions yet" with a link to the queue.
2. In S10, `/sessions` lists three sessions with live ones first. Clicking a row opens `/sessions/<ref>`.
3. In S7 and S11, `/sessions` shows the FRONTENDWO-13 row with status "failed" or "interrupted".
4. Clicking Projects in the rail opens `/projects`. The link carries `aria-current="page"`, and five project rows show. In S5 the missing-label banner naming Athenix_Frontend shows on `/projects`.
5. Before state loads, both pages show skeleton rows and never an empty state. When `/api/state` fails with no data loaded, both pages show "didn't load" with a Retry button.
6. `/settings` has the h1 "Settings" and no Registered projects table.
7. Signed out, `GET /icon.svg` returns 200 `image/svg+xml`, and `/settings` and `/sessions` still return 302. The login page and app pages carry `<link rel="icon" href="/icon.svg?…">`.
8. axe finds no wcag2a/wcag2aa violations on `/sessions` and `/projects`. `npm run lint`, `npm test` and `npm run e2e` pass.
9. manual: On the company server behind the HTTPS reverse proxy, the Xe icon shows in the browser tab signed out and signed in, in light and dark browser themes (outside automated verification).

## Do not re-derive
- Projects empty state covers loading/failure only: `src/server/config.ts:43` throws on zero projects, so no "no projects configured" screen.
- Gate exception is exact-path on purpose; a prefix match widens the unauthenticated surface. Next's `?hash` query is stripped in `server.ts` before `gate`.
- Rail Sessions tab stays lit on `/sessions/<ref>` via `path.startsWith("/sessions")`; Settings `on` is `path === "/settings"`.
- Known gap: no e2e asserts the skeleton frame (AC5 covered by code only), see `risks.md`.
- Old `/settings#projects` links now just land on Settings (accepted cost).

## Diff
Diff is not inline (word budget). Print it with:
- Rail and settings: `git diff origin/main...HEAD -- src/components/Shell.tsx src/app/settings/page.tsx`
- New pages and icon: `git diff origin/main...HEAD -- src/app/sessions/page.tsx src/app/projects/page.tsx src/app/icon.svg`
- Gate: `git diff origin/main...HEAD -- src/server/auth.ts`
- Tests: `git diff origin/main...HEAD -- tests/core.test.ts e2e/app.spec.ts`
