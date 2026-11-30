# Context pack

BASE: 04d8ece (merge base of `main` and `queue-all-tickets`)
CHANGED: 7 source/test files, +80/-17 (plus plan files and `.agents/RECORD.md`, not reviewed code)

## What this change does
`Api.state()` now also returns `closedTickets` (every `archived = 1` row, newest `updatedAt` first, each with `closed: "Done" | "Cancelled" | "Skipped"`). `state.tickets` stays open-only. The Queue shows them in a dimmed read-only "Closed" group; the ticket page for a closed ticket drops all action controls.

## Files
- `src/server/api.ts:31-56` — `Api.state()`; `rows(archived)` and `item` mapper shared by `tickets` and `closedTickets`; `closed` computed at `:51`
- `src/lib/store.tsx:11,26,34,172` — `Ticket.closed`, `XState.closedTickets`, `EMPTY` default, `ticketOf` falls back to `closedTickets`
- `src/app/queue/page.tsx:11,20-28,38,65,101,108,121` — `href`, shared `match` filter, `closedRows`, Closed group, header count, dim class, chip, empty-state text
- `src/app/tickets/[ref]/page.tsx:45-46,102,121-122` — `ms` is `undefined` when `t.closed`; key hint hidden; "Closed in Plane (X)" or "Skipped" callout
- `src/server/fixture.ts:29,149` — fixture `BASE.closedTickets` (FRONTENDWO-1, Done); `/api/tickets/:ref` searches both lists
- `tests/sync.test.ts:81-96` — open/closed split plus reopen test (AC1, AC2)
- `tests/home.test.ts:12,31-37` — `homeFeed` ignores closed tickets (AC3); `state()` helper gets `closedTickets: []`
- `.agents/RECORD.md:44,~84` — `(queue)` line replaced, `(home)` open-only line added (docs, not code)

## API contracts
- `GET` state (the `Api.state()` payload) gains `closedTickets: Ticket[]`; each item is the `tickets` item shape plus `closed`. Declared client-side at `src/lib/store.tsx:11` and `:26`; the server item type is `QueueItem` at `src/lib/domain.ts:6` (`closed` is not on it, the server builds `QueueItem & Record<string, unknown>` at `src/server/api.ts:37`).
- `/api/tickets/:ref` detail: no server change; the server still serves archived rows (the plan says the API stays owner-only and only the UI hides actions). Fixture handler at `src/server/fixture.ts:147-149`.
- Archive sources: `src/server/sync.ts:69` (Done/Cancelled to `archived = 1`), `src/server/tickets.ts:56` (Skip). Reopen: `src/server/sync.ts:59`.

## Test entry points
- `tests/sync.test.ts` — `npx vitest run tests/sync.test.ts`
- `tests/home.test.ts` — `npx vitest run tests/home.test.ts`
- `tests/core.test.ts:184` asserts every fixture scenario differs — `npx vitest run tests/core.test.ts`
- Full: `npm run lint && npm test` (`lint` is `tsc --noEmit`). `tests/ac-server.test.ts` fails at startup if a developer `tsx server.ts` holds the Next dev lock; unrelated.

## Acceptance criteria
1. `Api.state()` with 1 open, 1 Done, 1 Cancelled and 1 skipped ticket returns `tickets` of length 1 and `closedTickets` of length 3 with `closed` = Done, Cancelled, Skipped. Check: vitest.
2. A ticket reopened in Plane (Done to Backlog, then sync) leaves `closedTickets` and is in `tickets`. Check: vitest.
3. `state.tickets`, `homeFeed`, the Plane tab count, next-waiting and capacity are unchanged by closed tickets. Check: vitest on `homeFeed` and capacity, plus code read that Home and Shell read only `state.tickets`.
4. A payload without `closedTickets` (fixture or older server) renders the Queue with no Closed group. Check: vitest on `normalize`, or the fixture renders.
5. The Queue shows closed tickets in a dimmed "Closed" group with a state chip, filtered by search, project and milestone. Check: `npm run lint` plus a code read (no browser fixture in this repo).
6. `/tickets/<closed ref>` renders the detail with no Draft, Approve or Skip controls. Check: code read plus lint.
7. `npm run lint` and `npm test` pass.
8. manual: after a real Sync, a ticket set to Done in Plane appears under "Closed" in the Queue (restart server on the new build, mark a test ticket Done, click Sync, open /queue). Outside automated verification.
9. manual: `/sessions/FRONTENDWO-1` shows its title bar (needs a real live session on a Done ticket). Outside automated verification.

## Do not re-derive
- `closed` is the Plane `state` when Done or Cancelled, else `"Skipped"` (`src/server/api.ts:51`); `milestone` is not used for it.
- Ticket-page gating uses `t.closed`, not milestone: a Done ticket can still have milestone `prompt_ready` (`src/app/tickets/[ref]/page.tsx:46`).
- `normalize` has no explicit `closedTickets` line; the default comes from `{ ...EMPTY, ...raw }` (`src/lib/store.tsx:38`). Fixture closed tickets are not run through `normalize`'s per-ticket mapping (only `s.tickets` is), so they carry no `sessionId`/`waitingOnYou`.
- Closed rows always link to `/tickets/<ref>`, even if a session exists (`src/app/queue/page.tsx:11`). Known and accepted (plan Risks).
- The "Waiting on me only" filter empties the Closed group by design (`src/app/queue/page.tsx:26`).
- `ticketOf` is also used by `src/app/sessions/[ref]/page.tsx:30` and `src/app/sessions/page.tsx:35`; they gain closed tickets with no edit (this is the FRONTENDWO-1 title-bar fix). Direct `state.tickets.find` callers are unchanged.
- The two `eslint-disable-line react-hooks/exhaustive-deps` comments at `src/app/queue/page.tsx:26,28` are deliberate (the `match` closure).
- Server keeps allowing actions on archived rows; only the UI hides them. No un-skip button. Closed list has no cap (`shortcut:` comment at `src/server/api.ts:50`).
- Known unrelated: `tests/ac-server.test.ts` startup failure with a dev server running.

## Diff
Not inline (the diff alone is over the word budget). Print it with:
- Server: `git diff 04d8ece...HEAD -- src/server`
- Client: `git diff 04d8ece...HEAD -- src/lib src/app`
- Tests: `git diff 04d8ece...HEAD -- tests`
- Docs (record, plan): `git diff 04d8ece...HEAD -- .agents .plans`
