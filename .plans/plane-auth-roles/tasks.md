## Phase 1: The member list replaces the draft guard
- [x] `PlaneCheck` stores `members` instead of `foreignMembers`. Add `Sync.members()`, which returns `[]` for old stored checks
- [x] `draftBlockReason()` no longer blocks on membership. Update `tests/sync.test.ts:161`
- [x] Flip the 409-on-stranger case in `tests/draft.test.ts:226` to "not blocked"
- [x] Remove `allowedPlaneUserIds` from `Config`, `validateConfig` and `xenon.config.example.json` (old configs still parse)
- [x] Drop the foreign-member rows from the Settings Plane card, the Shell issues list, the store `PlaneCheck` type and the fixture state

## Phase 2: Roles at login and per request
- [x] Append the migration `ALTER TABLE auth_sessions ADD COLUMN plane_user_id TEXT;`
- [x] Inject `members()` into `Auth` (fixture: `["fixture-viewer"]`). Add `roleOf(id)` with the owner checked first
- [x] `login` accepts the owner or a member and rejects others with 403 `not_allowed`. Fixture tokens: `fixture`, `fixture-viewer`, `fixture-outsider`
- [x] `start()` stores `plane_user_id` and audits `display_name (id)`. Return `{ displayName, role }`
- [x] Add `lookup(req)`. `session()` returns `{ displayName, userId, role }`. Rows without an id or a role count as signed out
- [x] `gate()` deletes a removed member's row, clears the cookie, sends pages to `/login?reason=removed` and gives the API 401
- [x] Unit tests in `tests/core.test.ts`: owner, viewer, unknown, before first Sync, removed member, legacy row

## Phase 3: Server enforcement
- [x] Viewer gate in `server.ts`, after `auth.gate` and before the origin check and the fixture branch: 403 on non-GET except `/auth/logout`
- [x] Owner-only routes for viewers: `/settings` gives 302 `/`; `/api/settings`, `/api/audit` and `/api/checks` give 403
- [x] `/api/state` returns `role` (fixture too)
- [x] `attachTerminal(..., readOnly)` and `fixtureTerminal(..., readOnly)` drop input and resize for viewers
- [x] Confirm no GET route in `api.handle`, `tickets.handle` or `sessions.handle` changes state
- [x] Tests: viewer 403s, logout 200, owner-only routes (`tests/ac-server.test.ts`). Read-only terminal (`tests/sessions.test.ts`)

## Phase 4: The UI follows the role
- [x] `XState.role`. `useMarkTicketSeen` does nothing for viewers
- [x] Shell: hide Sync (button, `S` shortcut, banner Retry), the Settings link and Reconnect, and mark-read (note rows, Mark all read) for viewers. Add a Viewer badge
- [x] Home: hide Sync now (`HomeFeed.tsx:48`) and Draft (`page.tsx:76`). Skip the `s` shortcut and the action-triggering Enter for viewers
- [x] Ticket page: hide Draft, Redraft, Skip, Comment, Approve and Reset; editor read-only; no autosave; keyboard handler skips actions for viewers
- [x] Session page: hide Resume, Start over, Retarget and writeback Retry for viewers
- [x] Queue page: hide Sync now / Sync again for viewers

## Phase 5: Login page redesign + logo D
- [x] Rebuild `src/app/login/page.tsx` + `globals.css` as two panels from canvas 09, stacking at phone width
- [x] Left panel: logo D wordmark, AGENT CONSOLE, 80px gap, title, subcopy, crew row, "Who gets in" box, footer line
- [x] Right panel: dot grid, orbit rings with the Xe nucleus and upright riding agents, reduced-motion stop
- [x] Form: token field + Show/Hide, help line, four error messages with `aria-invalid`, busy state, "Where do I get a token?" disclosure, outsider line
- [x] `?reason=removed` notice
- [x] Atom-o icon in the sidebar logo slot (`Shell.tsx:34`) and `src/app/icon.svg`
- [x] Add Space Grotesk 700 to the Google Fonts link in `src/app/layout.tsx`

## Phase 6: Tests, README, record
- [x] e2e: the viewer walkthrough (no actions, Viewer badge, axe), owner flows unchanged
- [x] e2e: login at 1440px and 390px (no horizontal scroll, axe), error messages and `aria-invalid`, removed notice, reduced motion
- [x] README: config table without `allowedPlaneUserIds`, viewers explained, `fixture-viewer` token

## Verification
- [x] AC1: the owner's token signs in as `owner`, and existing owner flows pass
- [x] AC2: a Frontend Work member signs in as `viewer`, and a non-member gets 403 `not_allowed`
- [x] AC3: a viewer gets 403 on every POST/PUT route, and `POST /auth/logout` returns 200
- [x] AC4: a viewer can't reach `/settings`, `/api/settings`, `/api/audit` or `/api/checks`
- [x] AC5: viewer terminal input and resize never reach the pty, and output still streams
- [x] AC6: after a Sync drops a viewer, their next request is 401 / 302 `/login?reason=removed`
- [x] AC7: session rows without a Plane user id get 401
- [x] AC8: drafting is not blocked when Frontend Work has extra members
- [x] AC9: the viewer UI shows no action controls and has a Viewer badge
- [ ] AC10: the login page matches canvas 09: two panels at 1440px, stacked at 390px, no horizontal scroll, axe clean (not ticked: layout, stacking, no horizontal scroll and axe verified in e2e at 1440/390, but pixel match to canvas 09 was not checked, it was unreachable offline)
- [x] AC11: each login error shows its own message, and token errors set `aria-invalid`
- [x] AC12: a removed viewer lands on `/login?reason=removed` and sees the notice
- [x] AC13: the orbit animation stops under `prefers-reduced-motion`
- [x] AC14: the sidebar logo and favicon show the atom-o icon, and the login page shows the "xenon" wordmark
- [x] Record Updates: (1) review the complete implementation. (2a) If it matches the plan's Record Updates, write those exact entries into `.agents/RECORD.md`, replacing the two amended entries. (2b) If it diverged, write no wrong entry and surface the divergence in the final summary instead (matched; entries written)

## Manual checks
- [ ] manual: a teammate in Frontend Work creates a Plane token, signs in, watches a running session's terminal and finds no way to act
- [ ] manual: a Plane user outside Frontend Work is refused with the not-allowed message
- [ ] manual: after removing that teammate from Frontend Work and pressing Sync, their open tab is signed out and shows the removed notice
