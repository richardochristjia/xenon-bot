# Session workflow view

Tier L: a new server endpoint reads files from the owner's Claude folder, and a new view people can see.
Design canvas (light and dark boards, interactive): https://claude.ai/artifact/4WsLbA9VW43kWsQtfUT8La

## Problem

The Session page (`src/app/sessions/[ref]/page.tsx`) shows only the terminal. To see which skills a run went through, the owner scrolls back through terminal output. Those skills are `/forge`, their answers, `/approve-plan`, the tier, and each ship-plan helper and what it reported. Helper reports never reach the terminal at all.

## Solution

Add a **Workflow** tab beside Terminal on the Session page. It draws the session's run as four swimlanes with one step per column, plus a handoff table under them, following the design canvas:

- **You:** start, your replies and approvals as diamonds, end.
- **Session:** slash commands and skills on the main Claude thread.
- **Runner:** the ship-plan orchestrator.
- **Helpers:** one subagent per step.

The server builds the view on request from data that already exists:

- Claude's transcript `~/.claude/projects/*/<sid>.jsonl` gives slash commands, Skill calls, AskUserQuestion, your prompts and Agent spawns.
- Subagent files `~/.claude/projects/*/<sid>/subagents/agent-<id>.jsonl` and `agent-<id>.meta.json` give each helper's description, model, times, and parent (through `toolUseId`).
- The run's plan folder `<worktree>/.plans/<task>/tier.md` gives TIER, LOOP and the planned steps. `run-state.md` gives each step's `status: done|failed|skipped` and its `outcome:` line.

Nothing is stored. The view is read-only.

## Dialectical outcomes (why)

- **Transcripts over hook capture.** Hook capture to SQLite only covers sessions started after it ships, and needs new hook events and a table. Transcripts cover every past session, and probes proved they hold the full tree. Accepted cost: the format is Claude Code's internal format. Unknown lines are skipped, and an empty result shows a note.
- **`tier.md` and `run-state.md` are read too.** The user asked for the view to follow their skill workflow and show tiers. `tier.md` gives the tier, loop and planned steps. `run-state.md` gives each step's outcome in one readable line.
- **Role lanes, not one lane per agent.** A real run had 17 subagents, and per-agent lanes would be tall and mostly empty. Helpers nested deeper than depth 2 are folded into their parent step, which shows a count.
- **The card shows a 200-character masked handoff excerpt.** The user picked this over metadata only. Read-only viewers can open the page, and helper reports never appear in the terminal. Excerpts are therefore capped and passed through `maskSecrets`, and they are never stored.
- **Read-only.** The reference design has Approve, Reject and Stop. Xenon's record says the human types only in the terminal and Xenon never stops a session on its own (owners end sessions through the existing End session button). No actions here.
- **Separate from the Agent graph plan** (`.lavish/agent-graph/plan.html`, not built). That plan shows live tool activity. This view shows the workflow. Both can share the switch later.
- **Styling follows affectUI's agent-handoffs screen.** Values were measured from its live demo and rebuilt in our own CSS. No affectUI code is copied, and no dependency is added.

## Relevant files (where)

| File | Change |
|---|---|
| `src/server/workflow.ts` | **new**: parser, `readWorkflow(db, sid, opts)` |
| `src/server/api.ts` | route `GET /api/sessions/:id/workflow` beside the detail route |
| `src/server/fixture.ts` | canned workflow for fixture sessions plus route in `fixtureApi` |
| `src/lib/workflow-layout.ts` | **new**: shared `Workflow`, `WStep`, `WHandoff` types (the server imports them as `../lib/workflow-layout.ts`, as `api.ts` already does for `../lib/domain.ts`) plus the pure layout (columns, boxes, edge paths and states) |
| `src/components/Workflow.tsx` | **new**: the view |
| `src/app/globals.css` | `.wf` styles and tokens, dark default plus `:root[data-theme="light"]` |
| `src/app/sessions/[ref]/page.tsx` | Terminal / Workflow switch, polling |
| `tests/workflow.test.ts` | **new**: parser tests with a synthetic transcript in a temp dir |
| `tests/workflow-layout.test.ts` | **new**: layout tests |
| `tests/core.test.ts` | endpoint auth case |
| `e2e/app.spec.ts` | walkthrough cases in fixture mode |
| `.agents/RECORD.md` | entries at the end (see Record updates) |

## Key code context (what)

Session detail route and lookup (`src/server/api.ts:78-99`):

```ts
session(id: string) {
  const s = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as any;
  if (!s) return null;
  ...
}
async handle(method: string, path: string, body: any): Promise<Res | null> {
  ...
  const s = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (s && method === "GET") { const r = this.session(s[1]); return r ? ok(r) : { status: 404, body: { error: "not_found" } }; }
```

Sessions table (relevant columns): `id TEXT PRIMARY KEY, ref, status ('working'|'waiting_on_you'|'idle'|'ended'|'failed'|'interrupted'), worktree TEXT, started_at, ended_at`.

Sessions launch Claude with `--session-id <sid>` (`src/server/runner.ts:45-47`) in `cwd: worktree`, and pass `HOME` through `ptyEnv`. So the transcript is `$HOME/.claude/projects/<slug of worktree>/<sid>.jsonl`. **Find it by glob on the sid**, `<projectsDir>/*/<sid>.jsonl`, and never rebuild the slug. `--resume` appends to the same file.

Masking (`src/server/ask.ts:74`): `export function maskSecrets(line: string): string`. It masks PEM, JWT, AKIA, `sk-…` and `key|token|secret|password=…`.

Fixture API (`src/server/fixture.ts:140`): `export function fixtureApi(f: Fixture, method: string, path: string): Res | null`. Fixture sessions have ids `s-13` (working, FRONTENDWO-13) and `s-17` (waiting_on_you, FRONTENDWO-17). In fixture mode `server.ts` answers every `/api/*` from `fixtureApi` and gives 404 for the rest, so the new route must exist there too.

Per-browser tab memory pattern: `src/components/home/HomeTabs.tsx:6` `export const HOME_TAB_STORAGE_KEY = "xenon:home:ticket-tab";` (sessionStorage).

Session page today (`src/app/sessions/[ref]/page.tsx`):
- It fetches `/api/sessions/${sid}` into `d`.
- `<main className="sessgrid">` holds `<div className="panes">`. Each live tab renders `<Terminal sid live visible focusKey/>` in a `.pane` hidden unless shown.
- The `<aside className="tside">` holds the cards.
- `LIVE` (from `@/lib/store`) lists the live statuses.

Transcript line shapes (verified on Claude Code 2.1.325):

```jsonc
// slash command typed by the human (main file)
{"type":"user","timestamp":"…","message":{"content":"<command-message>forge</command-message>\n<command-name>/forge</command-name>\n<command-args>…</command-args>"}}
// human prompt: content is a string, or an array of {type:"text"}; skip when isMeta, when any block is tool_result,
// or when the text starts with "<" or contains "<agent-message" / "<task-notification" / "<system-reminder"
{"type":"user","timestamp":"…","message":{"content":"1A, 2A. spin up lavish for preview"}}
// tool calls
{"type":"assistant","timestamp":"…","message":{"content":[{"type":"tool_use","id":"toolu_…","name":"Skill","input":{"skill":"ship-plan","args":"…"}}]}}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_01Sg…","name":"Agent","input":{"description":"Ship FRONTENDWO-3 plan","prompt":"Run the `ship-plan` skill with arguments `/abs/.plans/x simple` …","model":"sonnet","run_in_background":true}}]}}
{"type":"assistant","message":{"content":[{"type":"tool_use","name":"AskUserQuestion","input":{"questions":[{"question":"…"}]}}]}}
```

Subagent meta (`agent-<id>.meta.json`):

```json
{"agentType":"general-purpose","description":"Ship FRONTENDWO-3 plan","toolUseId":"toolu_01Sg2pSsirHX5LES1jv79j7W","spawnDepth":1,"requestShape":"background","pickedEffortModel":"claude-sonnet-5-5","finished":true}
```

In a subagent file, the first line is the prompt (a `user` line). Lines carry `agentId`, `isSidechain: true` and `timestamp`. A helper's `toolUseId` equals the `tool_use.id` of the Agent call that started it, whether that call is in the main file or in another subagent file.

`run-state.md` (written by ship-plan after each step):

```markdown
## Context pack
status: done
outcome: context-pack.md written (base 5cd04d0, 6 files +89/-12)
```

`tier.md`: lines `TIER: L`, `LOOP: phased`, then `## Steps` with `1. Build — sonnet` …, and `## Skipped` with `- browser walkthrough` …

## Phases

1. **Parser.** `src/server/workflow.ts` exports `readWorkflow(db, sid, { projectsDir = join(homedir(), ".claude/projects"), now = Date.now() })`, which returns `Workflow | null` (null for an unknown sid).
2. **Endpoint.** `GET /api/sessions/:id/workflow` in `api.ts` (owner and viewer, behind the existing auth gate). It answers `{ gone: true, steps: [], handoffs: [] }` when the transcript is missing. The fixture gets a canned Tier L run.
3. **Layout.** `src/lib/workflow-layout.ts` exports `layout(steps)`, which returns boxes, edges and canvas size.
4. **Component.** `src/components/Workflow.tsx` and `.wf` CSS, matching the canvas.
5. **Session page.** The switch, the polling and the empty states.
6. **Update the Record** (in Verification).

## Implementation algorithm (how)

### Types (shared)

```ts
type Lane = "you" | "session" | "runner" | "helpers";
type WStatus = "done" | "active" | "waiting" | "failed" | "skipped" | "queued";
interface WStep { id: string; lane: Lane; kind: "task" | "gate" | "start" | "end"; label: string; status: WStatus;
  model?: string; at?: string; durMs?: number; output?: string; nested?: number }
interface WHandoff { step: string; from: Lane; to: Lane; toName: string; what: string;
  state: "handed" | "answered" | "approved" | "active" | "failed"; at?: string; gave?: string; took?: string }
interface Workflow { gone?: boolean; live: boolean; tier?: "S" | "M" | "L"; loop?: string;
  planned?: number; finished?: number; steps: WStep[]; handoffs: WHandoff[] }
```

### readWorkflow

1. `SELECT id, status, worktree, started_at FROM sessions WHERE id = ?`. No row means return null. **Only touch the filesystem after this lookup**, and only when the id matches `/^[0-9a-f-]{36}$/i`. The fixture ids `s-13` and `s-17` never reach here.
2. Find the main file: the first `<projectsDir>/<dir>/<sid>.jsonl` found with `readdirSync(projectsDir)`. None means `{ gone: true, live, steps: [], handoffs: [] }`. `live = ["working","waiting_on_you","idle"].includes(status)`.
3. Parse lines with `JSON.parse` in try/catch, and skip bad lines. Keep main events in file order:
   - **slash**: user content matches `<command-name>/(\S+)</command-name>`. Gives a Session step labelled `/<name>`, with output taken from `<command-args>`. Handoff You→Session, what = the args, state handed.
   - **prompt**: a real human prompt, using the skip rules above. Gives a You **gate** labelled `Your reply`, status done, output = the prompt text. Handoff You→Session.
   - **Skill** tool_use on the main thread: a Session step labelled the skill name. Skip it when it repeats the slash command just before it.
   - **AskUserQuestion**: a You gate labelled `Answer N questions`, with output taken from the questions. It is `waiting` when it is the last main event and the session status is `waiting_on_you`, else done. Handoff Session→You, state answered.
   - **Agent** tool_use: remember it by `tool_use.id` with its description, model, prompt and timestamp.
4. **Special case:** a `/approve-plan` slash command is preceded by a You gate `Approve plan` (handoff state approved). This is the one approval gate in the workflow. Keep the rule in a small `GATES` map.
5. Subagents: read every `<sid>/subagents/agent-*.meta.json` and its `.jsonl`.
   - Each gives `{ agentId, parentToolUseId: meta.toolUseId, depth: meta.spawnDepth, description, model: meta.pickedEffortModel, finished: meta.finished, first, last }`. `first` and `last` are the first and last line timestamps.
   - It also gives `skills`: the Skill tool_use names in the file. Its own Agent tool_use ids give its children.
   - The final text is the last assistant text block.
   - No meta: model from the Agent call. Treat it as finished unless the session is live and the last line is under 60 s old.
6. Map each helper to its parent: an Agent call in the main file has depth 1, and one in a subagent has depth 2+.
   - **Depth 1 whose skills include `ship-plan`**: a Runner step labelled `Run ship-plan`. Handoff Session→Runner, what = the plan folder.
   - **Other depth-1 helpers** (for example web research during forge): Helpers steps, handoff Session→Helpers.
   - **Depth-2 children of the runner**: Helpers steps in start order, handoff Runner→Helpers.
   - **Depth ≥3**: not steps. Each one adds 1 to its depth-2 ancestor's `nested`.
7. Plan folder: match ``/\.plans\/([^\s`'"]+)/`` in the runner's Agent prompt, then strip trailing `/` and the loop word. Resolve it against the worktree. If it is not found, use the newest `<worktree>/.plans/*/tier.md` with mtime ≥ `started_at`. Read `tier.md` for `TIER:`, `LOOP:` and the `## Steps` names, and `run-state.md` for the `## name` / `status:` / `outcome:` blocks.
8. Merge helpers with run-state in order. Walk the run-state entries in file order; ignore an entry named `Report back`.
   - **skipped**: a Helpers step with status skipped, labelled the entry name, output = outcome, and no helper consumed.
   - **done or failed**: take the next unconsumed runner helper. It is labelled the entry name, with status done or failed and output = outcome.
   - **Leftover helpers** (still running, or not yet checkpointed) keep their description as the label. Status is active when not finished and the session is live, else done. Output = the first line of their final text.
   - Then add `queued` steps for each `tier.md` step not yet named in run-state, minus the one matched to an active helper.
   - `planned` = the number of tier steps. `finished` = run-state entries done, failed or skipped.
9. Status of Session and Runner steps: the Runner is active while live and any helper is active or queued steps remain, else done. The last Session step is `active` when the session is `working` and no runner exists.
10. Add a `start` You step first. Add an `end` You step last, `done` when the session is not live and nothing is queued, else `queued`.
11. Every `output`, `what`, `gave` and `took` goes through `clip = (s) => maskSecrets(s.replace(/\s+/g, " ").trim()).slice(0, 200)`. Never return prompts, args or text longer than that, and never return tool inputs or outputs other than these excerpts.
12. `durMs = last - first` for helpers. For Session steps, it runs to the next main event.

### Layout (`src/lib/workflow-layout.ts`)

- Constants: `COL = 124`, `NW = 100`, `NH = 40`, `LH = 50`, `X0 = 14`. The lane order is `you`, `session`, `runner`, `helpers`. The column is the step index.
- Box per kind:
  - task: `{x: X0+col*COL, w: NW}`.
  - gate: `{x: X0+col*COL+6, w: 26}`.
  - start and end: `{x: X0+col*COL+10, w: 18}`.
  - `cy = laneIndex*LH + LH/2`.
- An edge links each consecutive pair of steps, from `a.r` to `b.l - 1.5`. In the same lane: `M sx sy H tx`. Otherwise: `M sx sy H xm-3 Q xm+1 sy xm+1 sy±4 V ty∓4 Q xm+1 ty xm+5 ty H tx` with `xm = sx+5` (4px rounded corners). The head is the triangle `M tx-5.5 ty-3.5 L tx ty L tx-5.5 ty+3.5 Z`.
- Edge state comes from the target: queued is `next`, active or waiting is `live`, else `done`.
- Returns `{ width: X0*2 + n*COL, height: 4*LH, boxes, edges }`.

### Component (`src/components/Workflow.tsx`): follow `project/Main.dc.html` on the canvas

The canvas is the visual source of truth (read it with the Artifact tool if needed). The values to match:

- **Container:** font 13px/20px Inter, letter-spacing -0.15px.
- **Header line:** `Tier L · phased loop · finished of planned steps · duration`. Use the ticket's PR link from the page when there is one. Add a Replay button.
- **Lanes:** 50px rows split by a `.5px` hairline (none above the first). Sticky 120px label column with a 16px dot-grid mark (3px cells, 1.5px gap, per-lane pattern), the name (13/20, weight 500) and the role (12/16, muted). The Helpers mark twinkles while a helper is active.
- **Task box:**
  - 100×40px with 8px radius, `padding: 0 10px`, 12/15 text clamped to 2 lines.
  - Shadow `0 0 0 .5px line, 0 1px 1px -1px rgba(0,0,0,.1), 0 1px 2px rgba(0,0,0,.05)`.
  - **done:** two radial washes of the lane color (13% and 8%), a ✓ in the lane color and the text color.
  - **active:** a stronger wash (18%), a ring `0 0 0 1px lane 55%` with a glow, a sheen sweep every 1.8s and strong text.
  - **failed:** a red tint and an ✕. **skipped:** muted with a line-through. **queued:** muted.
- **Gate:** an 18px square rotated 45° with radius 3, a check glyph, and an 11px tag below with radius 5. Waiting gates are amber and pulse.
- **Start and end:** an 18px circle with an inset ring (1.5px for start, 3px for end).
- **Edges:**
  - SVG paths at 1.5px with round caps.
  - **done:** `--edge`. **next:** `--edge-next`, dotted.
  - **live:** the lane color at 70%, with a comet of 6 stacked paths (`pathLength=100`, dash k·4 of 1000, stroke-opacity .24, dashoffset animated from k·4 to k·4−130 over 1.7s).
  - A port circle (r=3) at the source and a filled head with a panel-colored knock-out.
  - Edges draw in on mount, staggered by index ×70ms.
- **Card:** click a box to open it, click again or press Esc to close. A 280px popover with radius 8 and a pop shadow, below the box for the You and Session lanes and above it for the others. It shows the lane mark and name, the time, a close button, the title, the output clamped to 4 lines, and chips for state, model and duration (`nested` shows as `+N sub-helpers`).
- **Divider:** a 9px invisible grip whose 1px line shows on hover.
  - Drag it with pointer events.
  - Up and Down move it 16px, or 64px with Shift. Home and End go to the minimum and maximum (120–560px).
  - Double-click resets it to 230px.
- **Table:**
  - Columns `minmax(110px,1fr) minmax(130px,1.1fr) minmax(140px,1.6fr) 128px 72px` with a 16px gap. The header row is 32px at 12px muted. Rows are 44px, newest first, separated by an inset .5px line.
  - Each row shows From (mark and name), `›` To (mark and name), what changed hands (muted), a state badge (20px, radius 10) and the time plus a chevron.
  - Enter or click opens the row, showing two lines: who gave what and who took what, each with a state and time. Up and Down move between rows.
  - A box click opens and highlights its row.
- **Replay:** steps appear one by one every 420ms, and the newest row grows in.
- **Responsive and reduced motion:**
  - ≤1000px drops the State column. ≤600px drops "what changed hands" and lane text.
  - `prefers-reduced-motion` stops every animation and hides the comets.
- Tokens are scoped under `.wf` in `globals.css`. Use the dark values by default, matching the app's dark `:root`, and the light values under `:root[data-theme="light"] .wf`. Values are in the canvas file's `<style>`.

### Session page

- A segmented `Terminal | Workflow` switch in the `PageHeader` children, next to Split view. It is stored in sessionStorage `xenon:session:view`, read and written in try/catch.
- When Workflow is on, `.panes` stays mounted but hidden, so terminals keep their sockets, and `<Workflow sid={cur.id} pr={pr} live={LIVE.includes(status)}/>` renders in its place. The aside stays.
- Fetch `/api/sessions/${sid}/workflow` when the view opens and when `sid` or `status` changes. Refetch every 5000ms while live, Workflow is shown and `document.visibilityState === "visible"`. Clear the interval on cleanup.
- Empty states:
  - `gone`: "Claude no longer keeps this session's transcript (older than 30 days)."
  - No steps: "No steps yet. Submit the brief to start planning."
  - Fetch error: a muted retry line.

### Fixture

- `fixtureApi` answers `GET /api/sessions/:id/workflow` from a canned `Workflow`:
  - `s-13`: a Tier L run through `/forge`, the reply, approve, ship-plan and 9 done helpers, then walkthrough active and CI queued, plus the matching handoffs.
  - `s-17`: `/forge` with a waiting AskUserQuestion gate.
  - Any other id: `{ gone: true, ... }`.
- It uses synthetic content only, never real company code.

## Anti-goals (out of scope)

- No Approve, Reject or Stop actions, and no input of any kind from this view.
- No storing of workflows (no table, no snapshot at SessionEnd). Transcripts older than Claude's 30-day cleanup show as gone.
- No runs from before a "Start over" (older session rows of the ticket).
- No per-tool activity (that is the Agent graph plan), no cost per step, and no pan or zoom.
- No new dependencies, and no affectUI code or branding.

## Edge cases and gotchas

- **Injected user lines.** Lines like `<agent-message …>` from SendMessage, task notifications, system reminders, `isMeta` lines and tool_result arrays must not become You steps. The FRONTENDWO-3 probe showed an `<agent-message` line that was not human.
- **Background ship-plan.** Its Agent tool_result comes back right away. Use the subagent file times, not the tool_result, for duration and state.
- **`--resume`** appends to the same file. A session can have several `/forge` runs, and each shows as a step.
- **Running helper detection is unconfirmed.** `.meta.json` may not exist, or `finished` may be absent, while a helper runs. Fallback: active when the session is live and the last line is under 60 s old.
- **Helper-to-step matching is by order.** A retried step shifts the match. The run-state entry name wins as the label, so the worst case is a wrong outcome on a neighbour. Accepted.
- **Large files.** The biggest real run (17 files, about 10 MB) parsed in 87 ms. Read synchronously per request, with no cache. `shortcut: re-parses on every 5 s poll, cache by mtime if a session grows past ~50 MB`.
- **Path safety.** The sid comes from the DB and must match the UUID regex. Plan folder paths must resolve inside the session's worktree (`resolve(wt, p).startsWith(wt + sep)`), or they are ignored.
- **The fixture route** must exist, or fixture mode answers 404.
- **`color-mix` and SVG `pathLength`** need current browsers (Chrome 111+, Safari 16.2+, Firefox 113+). Older browsers lose the washes and the comet only.

## Navigation anchors

- `readWorkflow` in `src/server/workflow.ts` is the server entry.
- `Api.handle` in `src/server/api.ts:91` adds the route.
- `fixtureApi` in `src/server/fixture.ts:140` adds the canned route.
- `layout` in `src/lib/workflow-layout.ts` is the geometry.
- `Workflow` in `src/components/Workflow.tsx` is the view.
- `SessionPage` in `src/app/sessions/[ref]/page.tsx` holds the switch.

## Dependency mappings

- No new packages.
- Server: `node:fs` (`readdirSync`, `readFileSync`, `existsSync`, `statSync`), `node:path`, `node:os` `homedir`, `maskSecrets` from `./ask.ts`, and `DB` from `./db.ts`.
- Client: React, `@/lib/store` (`LIVE`, `useXenon`), the new layout module and the shared types.

## Acceptance criteria

Automated:

1. A synthetic transcript fixture parses to the right steps (`tests/workflow.test.ts`). The fixture is a main file, 3 subagents with meta (runner plus 2 helpers, one nested depth 3), a `tier.md` and a `run-state.md`.
   - Lanes, labels, states and models are correct.
   - Parents come from `toolUseId`.
   - `<agent-message` and tool_result lines create no You step.
2. Corrupt lines are skipped, a missing transcript returns `gone`, no output field exceeds 200 characters, and a planted secret comes back masked (`tests/workflow.test.ts`).
3. `GET /api/sessions/:id/workflow` answers 200 for owner and viewer, 401 when signed out, and 404 for an unknown id (`tests/core.test.ts`).
4. The layout gives one column per step and rounded edge paths. The edge into an active step is `live`, and edges into queued steps are `next` (`tests/workflow-layout.test.ts`).
5. In the fixture walkthrough (`e2e/app.spec.ts`, XENON_FIXTURE):
   - The Workflow switch shows the four lanes, the Tier L line and the handoff rows.
   - Clicking a box opens its card, and Esc closes it.
   - Enter opens a row.
   - The divider resizes and resets on double-click.
   - Switching back shows the same terminal with no reconnect.
   - axe finds no violations.
6. `npm run lint`, `npm test` and `npm run e2e` pass.

Manual:

- `manual:` On the company server, open the ended FRONTENDWO-3 session (`/sessions/FRONTENDWO-3`) and press Workflow. It should show `/forge`, your reply, Approve plan, `/approve-plan`, Run ship-plan and the 6 helpers, labelled and with outcomes from that worktree's `run-state.md`.
- `manual:` Start a session, run it through `/approve-plan`, and keep the Workflow tab open. The current helper's edge should show the comet and move on as steps finish.

## Test strategies

- **Parser:** build the synthetic files in `mkdtempSync` and pass `projectsDir`. Use `openDb(":memory:")` from `src/server/db.ts`, as `tests/milestones.test.ts:21` does, with one session row whose worktree is a temp dir holding `.plans/demo/{tier.md,run-state.md}`. The cases are numbered 1–8 below.
- **Endpoint:** call `api.handle("GET", "/api/sessions/<id>/workflow")` for 200 and 404. Use `gateStatus(auth, req, path)` (already in `core.test.ts`) for the 401 when signed out.
- **Layout:** pure input and output, with snapshot-free assertions on columns, the `Q` in elbow paths, and states.
- **e2e:** extend `e2e/app.spec.ts`. Visit `/sessions/FRONTENDWO-13`, click Workflow, and run the assertions in criterion 5 with `@axe-core/playwright`.

| # | Case | Where | Expect |
|---|---|---|---|
| 1 | Slash commands and Skill calls | workflow.test | `/forge` and `/approve-plan` in the Session lane, no duplicate Skill step |
| 2 | Human vs injected | workflow.test | A real prompt is a You gate. `<agent-message`, tool_result and isMeta lines are not |
| 3 | AskUserQuestion | workflow.test | A You gate `Answer N questions`, waiting when last and the session is waiting_on_you |
| 4 | Nesting | workflow.test | Runner from the main Agent call, depth-2 helpers under it, depth 3 counted in `nested` |
| 5 | Tier and checkpoints | workflow.test | TIER and LOOP read, run-state matched to helpers in order, skipped shown, rest of tier queued |
| 6 | Corrupt and missing | workflow.test | Bad lines skipped, no transcript gives `gone`, no meta gives the 60 s rule |
| 7 | Masking and cap | workflow.test | Every excerpt at most 200 characters, a planted `sk-…` token masked |
| 8 | Path safety | workflow.test | A non-UUID or unknown id returns null with no fs access, and a plan path outside the worktree is ignored |
| 9 | Endpoint auth | core.test | Owner 200, viewer 200, signed out 401, unknown 404 |
| 10 | Layout | workflow-layout.test | Columns, rounded elbows, live and next states |
| 11 | Switch and terminal | e2e | Workflow shows, Terminal returns with no reconnect, choice kept on reload |
| 12 | Keyboard and axe | e2e | Card Enter and Esc, row Enter and Up/Down, divider keys, no axe violations |

Run: `npm test` (vitest), `npm run e2e` (Playwright in fixture mode), `npm run lint` (tsc).

## Record updates

To write into `.agents/RECORD.md` at the end, only if the implementation matches:

- (workflow) The Session page shows each session's run as swimlanes of skills, questions and helper steps behind a Terminal | Workflow switch.
- (workflow) The session workflow is built on request from the session's Claude transcript, its subagent files and the run's tier.md and run-state.md, and is never stored.
- (workflow) The session workflow sends the browser step names, models, times, states and at most 200 masked characters of each handoff, never full prompts or tool output.
- (workflow) The session workflow is read-only and offers no approve, reject or stop actions.
- (workflow) A session whose transcript Claude has deleted shows its workflow as gone.

## Divergence note (AC6)

AC6 says `npm run e2e` passes. It does not on a plain run: five existing cases (Queue screen, Home phone roster, Floating chat launcher, history reopens, history empty) fail on the base commit 79e082d too, and serial mode skips the cases after them. Done instead: only those pre-existing failures remain; all other cases, including the new Session workflow cases, pass when the five are excluded with `--grep-invert` (38 passed). `npm run lint` and `npm test` pass.

## Divergence note (component props)

`Workflow` takes `{ data, err, pr, live }` and the Session page does the fetching and polling. The plan's prose showed `<Workflow sid=... />`. Same behaviour; the page owns the `/workflow` fetch so the tab switch and the interval share one effect.

## Divergence note (review)
Review found a real-transcript run is possible locally (~/.claude/projects), so the "no real-file run" risk is partly closed: `readWorkflow` parsed 123 MB and 92 MB real transcripts without error (108 and 38 steps) but at 596 ms and 379 ms. See review.md W1-W5 for the must-fix list. Acceptance criterion 2 ("no output field exceeds 200 characters") does not hold for `model` and `loop`.

## Divergence note (falsify)
Falsify kept W1, W2, W3 as fixes, narrowed W4 to one recursive masking/cap test, and left W5 open (slowness on about 3% of sessions: median transcript 1.4 MB, 8 of 279 over 20 MB). So the fix round does not add a cache or incremental parse; the plan's "nothing stored" stays true. See review.md "Falsify".

## Divergence note (fix round)
W2, W1, W3 fixed and W4 added as ruled (commits 49b7999, 492da21, 117b712). Beyond the ruling: W1 also got per-pattern assertions in `tests/ask.test.ts` so each new pattern has its own failing-before test; the W4 test landed in the W3 commit since it is W3's proof (it also fails with W1 reverted, checked). The W4 test does not plant into the runner's `.plans/<dir>` path, which must name an existing directory inside the worktree. No fix needed a new rule or setting, so nothing went to "needs your call". W5 left open.

## Divergence note (simplify and deslop)
Simplify and deslop ran inline (no review agents) and kept behaviour: dropped the duplicated status class on workflow nodes (`wf-node` plus the per-kind class already carry it) and a stray bracket in the fixture. Deslop found nothing else: the `any` casts parse untrusted JSON, the try/catch blocks guard disk reads, comments state the why. The server `LIVE` list stays local because the only shared one lives in a client file (`store.tsx`).

## Divergence note (gap analysis)
The fixture's `s-13` run is smaller than the plan prose: no "Your reply" gate, 3 helper steps (done, active, queued) instead of 9 done ones plus walkthrough and CI. It still shows the four lanes, a Tier L header, a runner with a live edge, a queued step and two handoff rows, which is all the e2e case and AC5 need. Left as built; richer canned data would only be decoration. The Record entries match what was built, and no existing entry went stale.

Verify note: the repo has no formatter, so only `tsc` lint applies. `npm run e2e` stops at the first failure (serial); with the five known cases excluded 38 pass, and each of the five fails alone. Four fail on axe color-contrast; Home phone roster fails a title-link layout check.
