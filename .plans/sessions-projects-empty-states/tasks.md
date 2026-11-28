## Rail
- [x] Point the Sessions rail item at `/sessions`, lit on `path.startsWith("/sessions")`, in `src/components/Shell.tsx`
- [x] Point the Projects rail item at `/projects`, lit on `path === "/projects"`

## Sessions page
- [x] Create `src/app/sessions/page.tsx`: newest session per ticket, live first, each row linking to `/sessions/<ref>`
- [x] Add the loading (skeleton), empty ("No sessions yet" + Open queue) and failed ("Sessions didn't load" + Retry) states, gated on `loaded`
- [x] Handle a session whose ticket is missing from `state.tickets` (show the ref only)

## Projects page
- [x] Create `src/app/projects/page.tsx` with the Registered projects table, `Health` helper and missing-labels banner moved from Settings
- [x] Add the loading (skeleton) and failed ("Projects didn't load" + Retry) states
- [x] Remove the projects section from `src/app/settings/page.tsx`, retitle it "Settings" with sub "Local only", drop unused imports

## Favicon
- [x] Add `src/app/icon.svg` with the exact SVG from the spec
- [x] Allow exactly `/icon.svg` in `Auth.gate` (`src/server/auth.ts`)

## Tests
- [x] Extend the gate unit test in `tests/core.test.ts` (`/icon.svg` open; `/icon.svg.map`, `/settings`, `/sessions` 302)
- [x] Add the e2e tests from the spec's Test Strategies to `e2e/app.spec.ts`
- [x] Update the "Settings screen" e2e heading assertion to "Settings"

## Verification
- [x] AC1: in S1, clicking Sessions opens `/sessions`, the link has `aria-current="page"`, and "No sessions yet" with a queue link shows
- [x] AC2: in S10, `/sessions` lists three sessions with live ones first, and a row opens `/sessions/<ref>`
- [x] AC3: in S7 and S11, `/sessions` shows the FRONTENDWO-13 row as "failed" or "interrupted"
- [x] AC4: clicking Projects opens `/projects` with `aria-current="page"` and five rows; in S5 the Athenix_Frontend banner shows there
- [x] AC5: before load both pages show skeletons, never an empty state; when `/api/state` fails with no data, both show "didn't load" with Retry
- [x] AC6: `/settings` has the h1 "Settings" and no Registered projects table
- [x] AC7: signed out, `/icon.svg` returns 200 `image/svg+xml`, `/settings` and `/sessions` return 302, and pages carry `<link rel="icon" href="/icon.svg?…">`
- [x] AC8: axe passes on `/sessions` and `/projects`; `npm run lint`, `npm test` and `npm run e2e` pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned entry in plan.md's "Record Updates", append that exact entry to `.agents/RECORD.md`; (2b) if the implementation diverged, do not write a wrong entry, and surface the divergence in the final summary instead

## Manual checks
- [ ] manual: on the company server behind the HTTPS reverse proxy, open the login page signed out, then the app signed in, and confirm the Xe icon shows in the browser tab in light and dark browser themes
