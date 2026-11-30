## Server
- [x] `Api.state()` returns `closedTickets` (archived rows, same mapper, newest `updatedAt` first, `closed` = Done | Cancelled | Skipped)
- [x] Fixture `BASE` gets one Done ticket in `closedTickets`, and the fixture ticket detail answers for it

## Store
- [x] `XState.closedTickets`, `Ticket.closed?`, default `[]` in `EMPTY`/`normalize`
- [x] `ticketOf` falls back to `closedTickets`

## Queue
- [x] Closed group after "Everything else": dimmed, state chip, no actions, filtered by search, project and milestone, included in j/k
- [x] Header subtitle `N open · M closed`

## Ticket page
- [x] Closed tickets render read-only: hide Draft, Redraft, Approve, Skip, Post-to-Plane and the prompt editor, and show the Closed or Skipped note

## Tests
- [x] Server test: 1 open + Done + Cancelled + skipped gives the split and `closed` values
- [x] Server test: a reopened ticket moves back to `tickets`
- [x] `homeFeed` unchanged with closed tickets present

## Verification
- [x] AC1: `state()` split 1 open / 3 closed with the correct `closed` values (vitest)
- [x] AC2: a reopened ticket returns to `tickets` (vitest)
- [x] AC3: Home, Plane tab count, next-waiting and capacity unchanged by closed tickets
- [x] AC4: a payload without `closedTickets` renders the Queue with no Closed group
- [x] AC5: the Queue shows a dimmed Closed group with a chip, filtered by search, project and milestone
- [x] AC6: `/tickets/<closed ref>` renders with no Draft, Approve or Skip controls
- [x] AC7: `npm run lint` and `npm test` pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned entries below, write them exactly into `.agents/RECORD.md`, replacing the old `(queue) The ticket queue is the open tickets...` line; (2b) if the implementation diverged, do not write a wrong entry, and report the divergence in the final summary instead. Planned entries:
  - `- (queue) The ticket queue lists every ticket of Plane project Frontend Work, read through the `plane` CLI on Sync, with Done, Cancelled and skipped tickets in a read-only Closed group.`
  - `- (home) Agents Home and its Plane ticket count show only open tickets.`

## Manual checks
- [ ] After restarting the server on the new build and a real Sync, a ticket set to Done in Plane appears under "Closed" in /queue
- [ ] /sessions/FRONTENDWO-1 (live session on a Done ticket) shows its ticket title bar
