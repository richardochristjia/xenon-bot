# Queue: show every Frontend Work ticket

Tier M (see `tier.md`).

## Problem

The Queue (`src/app/queue/page.tsx`) shows only open tickets. Sync already stores every ticket of Plane project Frontend Work in SQLite, but marks Done and Cancelled tickets `archived = 1` (`src/server/sync.ts:69`), and the owner's Skip action does the same (`src/server/tickets.ts:56`). `Api.state()` returns only `WHERE t.archived = 0` (`src/server/api.ts:35`), so these tickets never reach the client. Opening a closed ticket by URL shows a skeleton forever, because `ticketOf(state, ref)` returns undefined (`src/app/tickets/[ref]/page.tsx:24`, `:87`). The session page shows a bare bar with no title for a session on a Done ticket (`src/app/sessions/[ref]/page.tsx:72`).

## Solution

- `Api.state()` also returns `closedTickets`: every row with `archived = 1`, the same item shape as `tickets`, sorted by most recent `updatedAt` first, and each carrying `closed: "Done" | "Cancelled" | "Skipped"`. `closed` is the Plane state when that is `Done` or `Cancelled`, otherwise `"Skipped"` (the owner archived an open ticket).
- `state.tickets` stays open-only, so Home, the Plane tab count, Shell next-waiting (`n`), capacity and `homeFeed` do not change.
- The store's `normalize` defaults `closedTickets` to `[]`, so the fixture and older servers still render. `ticketOf` searches `tickets`, then `closedTickets`.
- The Queue adds a last group, "Closed", after "Everything else". The rows are dimmed (the existing `dim` class), each has a Done, Cancelled or Skipped chip, and there are no row actions. The existing search, project and milestone filters apply to it. It is part of the j/k list. The "Waiting on me only" filter hides it, because no closed ticket is waiting on you. The header subtitle reads `N open · M closed`.
- Ticket page: when the ticket is in `closedTickets`, hide Draft, Redraft, Approve, Skip, Post-to-Plane and the prompt editor. Show a short note: "Closed in Plane (Done)", "Closed in Plane (Cancelled)" or "Skipped".
- Decided: skipped tickets show with a "Skipped" chip, and there is no un-skip button. The server keeps allowing ticket actions on archived rows (the API is owner-only, and only the UI hides them). Issues that Plane itself auto-archives are not shown, because `plane issues list` does not return them.

## Files

- `src/server/api.ts`: `state()` builds `closedTickets` from archived rows with the same mapper as `tickets`, plus the `closed` field.
- `src/lib/store.tsx`: `XState.closedTickets: Ticket[]`, `Ticket.closed?`, `EMPTY`/`normalize` default `[]`, and `ticketOf` falls back to `closedTickets`.
- `src/lib/domain.ts`: add the optional `closed` field to the shared ticket type only if the `Ticket` type lives there (follow the existing type location).
- `src/app/queue/page.tsx`: the Closed group, the chip, the header count, and filters applied to closed rows.
- `src/app/tickets/[ref]/page.tsx`: the read-only mode for closed tickets.
- `src/server/fixture.ts`: add one Done ticket to `BASE.closedTickets`. The fixture's `/api/tickets/:ref` answers for it.
- `tests/core.test.ts` or `tests/sync.test.ts`: server test for `closedTickets` (follow wherever `Api.state()` is already tested).
- `tests/home.test.ts`: `homeFeed` is unchanged with closed tickets present.

## Acceptance criteria

1. `Api.state()` with 1 open, 1 Done, 1 Cancelled and 1 skipped ticket returns `tickets` of length 1 and `closedTickets` of length 3 with `closed` = Done, Cancelled, Skipped. Check: vitest.
2. A ticket reopened in Plane (Done to Backlog, then sync) leaves `closedTickets` and is in `tickets`. Check: vitest.
3. `state.tickets`, `homeFeed`, the Plane tab count, next-waiting and capacity are unchanged by closed tickets. Check: vitest on `homeFeed` and capacity, plus code read that Home and Shell read only `state.tickets`.
4. A payload without `closedTickets` (fixture or older server) renders the Queue with no Closed group. Check: vitest on `normalize`, or the fixture renders.
5. The Queue shows closed tickets in a dimmed "Closed" group with a state chip, filtered by search, project and milestone. Check: `npm run lint` plus a code read (no browser fixture in this repo).
6. `/tickets/<closed ref>` renders the detail with no Draft, Approve or Skip controls. Check: code read plus lint.
7. `npm run lint` and `npm test` pass.

Manual:
- manual: after a real Sync, a ticket set to Done in Plane appears under "Closed" in the Queue. Steps: restart the server on the new build, mark a test ticket Done in Plane, click Sync, open /queue.
- manual: the session page for FRONTENDWO-1 (a live session on a Done ticket) shows its title bar. Steps: open /sessions/FRONTENDWO-1 after the restart.

## Risks

- A consumer reads `state.tickets` expecting a ticket that is now only in `closedTickets`. Mitigated by `ticketOf` falling back to both lists. Direct `state.tickets.find` callers are unchanged, which is the same behavior as today.
- Ticket-page action buttons are driven by `milestone`, and a Done ticket can still have milestone `prompt_ready`. They must be gated on `closed`, not milestone, or Approve shows on a Done ticket.
- `closedTickets` grows without limit as Done tickets pile up. Acceptable at the current volume. Leave a `shortcut:` comment noting there is no limit.
- `core.test.ts:184` asserts every fixture scenario differs. Adding `closedTickets` to `BASE` keeps that true.

## Test plan

- Server: extend the existing `Api.state()` test file (grep `tests/` for `new Api(`) with cases 1 and 2.
- Client logic: `tests/home.test.ts` for case 3 (`homeFeed` ignores closed tickets). Add a `normalize`/`ticketOf` case if the store is already tested, otherwise rely on lint.
- Run: `npm run lint && npm test`.
