## Parser
- [x] Add shared types `Lane`, `WStatus`, `WStep`, `WHandoff`, `Workflow` to `src/lib/workflow-layout.ts`
- [x] Add `readWorkflow(db, sid, opts)` in `src/server/workflow.ts`: DB lookup and UUID check first, transcript glob, `gone` result
- [x] Parse main-file events: slash commands, human prompts (skip injected lines), Skill, AskUserQuestion, Agent calls, plus the `/approve-plan` approval gate. Consume only lines with `type` user or assistant (api-request-blob repeats tool_use blocks)
- [x] Parse subagent meta and jsonl files, link parents through `toolUseId` (use `parentAgentId` to walk depth ≥3 up to its depth-2 ancestor), and assign runner, helper and nested (depth ≥3) steps
- [x] Read the plan folder's `tier.md` and `run-state.md`, merge helpers with checkpoints in order, add skipped steps, and queue the tier steps by position (`tier steps.slice(run-state entries excluding Report back)`, minus one for an active helper), never by name, since run-state names differ from tier.md names; strip the " — model" suffix
- [x] Set statuses, durations, start and end steps (first/last time from lines that carry a `timestamp` only, also for the 60 s rule), and clip plus mask every excerpt to 200 characters
- [x] Write `tests/workflow.test.ts` cases 1–8 with synthetic files in a temp dir. Use UUID session ids and insert a `tickets` row before the `sessions` row (foreign key on)

## Endpoint
- [x] Add `GET /api/sessions/:id/workflow` in `src/server/api.ts` (404 when unknown)
- [x] Add canned workflows for `s-13` and `s-17`, plus `gone` for other ids, to `fixtureApi` in `src/server/fixture.ts`
- [x] Add the endpoint auth case to `tests/core.test.ts` (owner 200, viewer 200, signed out 401, unknown 404)

## Layout
- [x] Add `layout(steps)` in `src/lib/workflow-layout.ts`: columns, boxes per kind, rounded elbow edges and heads, edge states
- [x] Write `tests/workflow-layout.test.ts`

## Component
Note: the component takes `data: Workflow | null`, `err`, `pr`, `live` (no `sid`); the Session page fetches (phase 5) and the component renders the empty states.
- [x] Add the `.wf` tokens (dark default, light under `:root[data-theme="light"]`) and the styles and animations to `src/app/globals.css`
- [x] Build `src/components/Workflow.tsx`: header line, lanes with marks, task, gate and event boxes, SVG edges with draw-in and the live comet, card with Esc
- [x] Add the divider (drag, keys, double-click reset), the handoff table (newest first, expandable rows, Up/Down) and Replay
- [x] Add the responsive breakpoints and reduced motion

## Session page
- [x] Add the Terminal | Workflow switch with sessionStorage `xenon:session:view`. Keep the terminals mounted while hidden
- [x] Fetch the workflow on open and on sid or status change, and poll every 5 s while live, shown and the page is visible
- [x] Add the empty states: gone, no steps, fetch error
- [x] Add the e2e cases to `e2e/app.spec.ts`: switch, card, row, divider, terminal still connected, axe

## Verification
- [x] AC1: a synthetic transcript parses to the right lanes, labels, states, models and parents, and injected lines create no You step
- [x] AC2: corrupt lines are skipped, a missing transcript returns `gone`, excerpts are at most 200 characters, and secrets are masked
- [x] AC3: the endpoint answers owner 200, viewer 200, signed out 401 and unknown 404
- [x] AC4: the layout gives one column per step with rounded edges, live into an active step and next into queued steps
- [x] AC5: the fixture walkthrough covers the lanes, the Tier L line, rows, card Esc, row Enter, divider resize and reset, the terminal with no reconnect, and no axe violations
- [x] AC6: `npm run lint`, `npm test` and `npm run e2e` pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record updates in plan.md, write those exact entries into `.agents/RECORD.md`; (2b) if it diverged, do not write a wrong entry, and instead report the divergence in the final summary

## Manual checks
- [ ] manual: on the company server, open the ended FRONTENDWO-3 session and press Workflow. Expect `/forge`, the reply, Approve plan, `/approve-plan`, Run ship-plan and 6 helpers with run-state outcomes
- [ ] manual: start a session, run it through `/approve-plan` and keep Workflow open. The current helper's edge shows the comet and moves on as steps finish
