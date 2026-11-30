# Correctness review: queue-all-tickets

Source: `.plans/queue-all-tickets/context-pack.md` and the diff `git diff 04d8ece...HEAD -- src tests`.
Verified: `npm run lint` clean; `npx vitest run --exclude tests/ac-server.test.ts` 7 files, 124 tests pass.

Result: 0 must-fix, 3 consider, 2 noted, 2 unproven. Nothing critical.

## Must-fix
None.

## Consider

### C1 (medium) Closed tickets keep their stale `milestone`, `waitingOnYou` and `review`
Sync only archives on Plane Done/Cancelled (`src/server/sync.ts:59,69`); it never moves `milestone` to `done`. `Api.state()` then builds closed items with the same mapper, so `waitingOnYou` is computed from the stale milestone.
Proof (throwaway script, real `Sync` + `Api.state()` with the stub plane binary): A at `plan_ready` and B at `prompt_ready`, then Plane sets A Done and B Cancelled and Sync runs. Output:
`OPEN 0 CLOSED [["B","prompt_ready","Cancelled",true,...],["A","plan_ready","Done",true,...]]`
(fields: ref, milestone, closed, waitingOnYou).
Effects, all by code read of the same payload:
- Queue inspector (`src/app/queue/page.tsx` aside) shows the "Gate 1/2 · Review ..." callout, `MilestoneLabel` ("Plan ready") and the "Open review" button (key `o`) for a closed ticket.
- The Milestone filter matches stored milestone, so a Plane-Done ticket is found under "Plan ready" but not under "Done" (AC5 says filtered by milestone; this is literally met but is misleading).
- Ticket page header chip (`MILESTONE[t.milestone].label`) and the Milestones timeline still show the stale milestone next to the "Closed in Plane" callout.
AC3 is not hurt: the Shell `n` key, `waitingN` and Home read only `state.tickets`.
Cheapest fix if wanted: in the closed mapper set `waitingOnYou: false` and drop `review`; the client can skip the milestone label when `t.closed`. Not an AC break, so not must-fix.

### C2 (low) `normalize` throws on `closedTickets: null` or `undefined`
Proof (extracted `EMPTY` and `normalize` from `src/lib/store.tsx:34-49`, ran under tsx):
- omitted key: `closedTickets` length 0 (AC4 holds)
- `closedTickets: null` and explicit `undefined`: `THROWS: Cannot read properties of null/undefined (reading 'filter')` (the Queue calls `state.closedTickets.filter`)
Today's server always sends an array and JSON cannot carry `undefined`, so no current producer hits it. `tickets` has the same fragility. Fix would be `s.closedTickets = raw.closedTickets ?? []`. There is no test for `normalize` (AC4 offered "vitest on normalize or the fixture renders"; the fixture path was used).

### C3 (low) Fixture closed tickets skip per-ticket mapping
`normalize` maps only `s.tickets`, so fixture closed tickets have no `sessionId`/`waitingOnYou`/`session`. Harmless now (href and the closed chip do not need them). The real server does set them (see C1). Fixture and server payload shapes differ slightly.

## Noted
- N1: `closedTickets` sort in `src/server/api.ts` uses `String.localeCompare` on `updatedAt`. Proven wrong for mixed fractional seconds: in the probe, A `...00.5Z` (newer) sorted after B `...00Z`. Plane timestamps appear to be uniform, and `first_seen_at` (the fallback) is `toISOString()` with ms, so a real mix is rare. `Date.parse` would be exact.
- N2: `ticketOf` now resolves closed tickets on the session pages, so a closed ticket with a PR and `wrongBase` shows the Retarget button (`src/app/sessions/[ref]/page.tsx:140-141`). This follows from the intended title-bar fix; the owner-only API still allows it.

## Checked and fine
- AC1/AC2: `tests/sync.test.ts` passes (open/closed split, reopen). Reopen logic in `sync.ts:59` uses the old `state`, so a Done to Backlog row is un-archived; a skipped row stays archived.
- AC3: `homeFeed`, Shell, Home, `AgentStage` and `home.ts` read only `state.tickets`; closed tickets never enter them.
- AC6: with `t.closed`, `ms` is `undefined`, so `isGate`, `isNeeds`, `drafting` and `ms === "new"` are false. The Draft, Approve, Post, Redraft and Skip controls, the editor and autosave are not rendered, and the `a`, `r`, `x` and Cmd+Enter handlers are inert. The key hint is hidden. Only "Go to session" and PR links remain (navigation, not mutation). `useMarkTicketSeen` still POSTs `/seen`; that is unchanged behaviour.
- j/k and Enter: `flat` includes the Closed group; Enter goes to `href(cur)`, which is `/tickets/<ref>` for closed rows. No approve key exists on the Queue page, so a closed row cannot be approved from there.
- `closed` is absent from the server `QueueItem` type, but the server builds `QueueItem & Record<string, unknown>` and `tsc` passes. No missed `XState` constructors: lint is clean.

## Unproven
- U1: Queue inspector shows the label "Go to session" for a closed ticket that has a session (`{cur.sessionId ? "Go to session" : "Open ticket"}`), while `href(cur)` sends closed rows to `/tickets/<ref>`. Read from code only; no render run (no browser fixture here).
- U2: Queue "all clear" empty state (`!state.tickets.length`) renders above the Closed group when only closed tickets exist, with a "Sync again" button. Reasonable but not seen in a render.
