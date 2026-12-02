## Shared transcript reader
- [x] Export `parse`, `blocks`, `stamp` and add `findTranscriptDir` and `loadSubagents` in `src/server/workflow.ts`
- [x] Rewrite `readWorkflow` on top of them with no behaviour change, and confirm `tests/workflow.test.ts` passes untouched

## Snapshot endpoint
- [x] Add the shared graph types and `toolKey` to `src/lib/graph-layout.ts`
- [x] Add `readGraph` to the new `src/server/graph.ts` (nodes, parents from `toolUseId`, counts, failures, handback skipped, masked labels, newest 200 calls, gone or null)
- [x] Add the `GET /api/sessions/:id/graph` route beside `/workflow` in `src/server/api.ts`
- [x] Add snapshot tests (cases 1 to 4 and the snapshot half of 9) to `tests/graph.test.ts`
- [x] Add the graph endpoint auth case to `tests/core.test.ts`

## Live hook events
- [x] Add `PostToolUseFailure`, `SubagentStart` and `SubagentStop` to `EVENTS` in `src/server/hooks.ts`
- [x] Extend `toolLabel` with Read, Grep and Glob, and mask every label with `maskSecrets`
- [x] Add `LiveGraph` to `src/server/graph.ts` (pending FIFO by type, owners map, call, done, spawn, stop, confirm via meta file with validated `agent_id`, SessionEnd cleanup)
- [x] Wire `LiveGraph` into `Hooks` (optional `projectsDir` option, try/catch, status switch unchanged)
- [x] Add live tests (cases 5 to 8 and the live half of 9) to `tests/graph.test.ts`, and the status case 10 to `tests/milestones.test.ts`
- [x] Fix any existing test that asserts a raw `current_tool` label

## Graph layout and component
- [x] Add `applyEvent`, `visible` (idle, re-homing and ended folding), `layout` and `route` to `src/lib/graph-layout.ts`, ported from `design/Agent-Graph.dc.html`
- [x] Add layout tests (cases 12 to 14) to `tests/graph-layout.test.ts`
- [x] Make `session.graph` socket messages dispatch a `xenon:graph` window event and skip `refresh()` in `src/lib/store.tsx`
- [x] Build `src/components/AgentGraph.tsx` (subscribe, then fetch, then fold the buffer, plus the ticker, SVG links, HTML node buttons, card, hidden list and the gone, error and empty states)
- [x] Add all motion from `design/graphspec.md` (pop, shrink, draw, streaks, ripple, badge spring, link weight, breathing, arc, shimmer, failure flash)
- [x] Add `.ag` styles to `src/app/globals.css` with tokens, light theme overrides, the narrow pane (under 640 px) and reduced motion

## Session page
- [x] Extend `view` to terminal, workflow or graph under `xenon:session:view`, and add the Graph button to the `.seg`
- [x] Render the graph pane in `.wfpane` for the active session, and keep the terminals mounted and hidden

## Fixture
- [x] Add the canned `FIXTURE_GRAPHS["s-13"]` and the `graph` route in `fixtureApi` (gone for the other sessions)
- [x] Add `Fixture.replayGraph(sid)`: spawn "Review · tests", then a Bash call that succeeds, a Read call that fails, and a stop, 300 ms apart, with no overlapping replays
- [x] Add the fixture case to `tests/core.test.ts`
- [x] Add e2e cases 16 to 18 to `e2e/app.spec.ts`

## Verification
- [x] AC1: `readGraph` returns the right nodes, parents, labels, models, counts and failure for the synthetic transcript, `gone` for a missing file and null for an unknown sid
- [x] AC2: hook payloads emit the right `session.graph` events, a wrong parent is corrected once at the first tool call, and `SubagentStart` and `SubagentStop` leave status unchanged
- [x] AC3: a Bash label with a bearer token is masked in the snapshot and in every bus event
- [x] AC4: the graph endpoint gives owner 200, viewer 200, signed out 401 and unknown 404, and the fixture serves `s-13` and `gone` for the others
- [x] AC5: the Workflow tab is unchanged, and the existing workflow tests and e2e pass
- [x] AC6: the layout never overlaps boxes for the 3 canvas frames at 986×760 and 520×680
- [x] AC7: the fixture walkthrough shows three options, the snapshot, a subagent appearing, a count rising and "1 failed", Terminal back with no reconnect, and the choice surviving a reload
- [x] AC8: nodes are buttons, Enter opens the card, Esc closes it and returns focus, and axe finds no violations
- [x] AC9: under reduced motion no animations run, and nodes still appear and disappear
- [ ] AC10: `npm run lint`, `npm test` and `npm run e2e` pass
  - e2e: 5 pre-existing failures (identical at 8ae9d2b and here, all specs run non-serially): Queue screen j/k selection and search; Home phone roster; Floating chat launcher; Floating chat history reopens; Floating chat history empty state. Lint and unit tests pass.
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record updates in plan.md, write those exact entries into `.agents/RECORD.md` (amend the workflow line, add the graph and status lines); (2b) if it diverged, do not write a wrong entry, and surface the divergence in the final summary instead

## Manual checks
- [ ] manual: on the company server, resume a real session and run `/forge` through approve-plan. The Graph tab shows the runner, its steps and the 4 reviewers appearing beside their parents and leaving, with counts matching the terminal. An ended session from before the deploy opens to its final graph.
