# Agent graph on the Session page

Tier L: new hook events, a new server endpoint, a change to a recorded fact (the Session view switch), and a new view people can see.

Design source of truth:
- `.plans/agent-graph/design/` holds canvas boards 16 and 17 plus the component file. They were copied from https://claude.ai/artifact/9fJaxK2B9DwHb75gyymhq1.
- `graphspec.md` is the full design note.
- `Agent-Graph.dc.html` is a working reference engine: layout, routes, animations, idle sweep and replay script.

Where this spec differs from the design note, this spec wins. It differs in two places: the switch, and the data source.

## Problem

The Session page (`src/app/sessions/[ref]/page.tsx`) shows three things today:
- the terminal;
- a one-line "current tool" (`hooks.ts:43` keeps only the latest tool);
- since 2 Dec, the Workflow swimlanes of skills and steps.

Nothing shows live tool activity: which agent is calling which tool right now, how often, and what failed. A real forge to ship-plan run (session `a891e24d`, 25 min) had 17 subagents up to 3 levels deep and about 240 calls, about 70% of them Bash. None of it is visible as it happens.

## Solution

- **The switch.** Graph becomes the third option in the existing header switch: Terminal | Workflow | Graph. It uses the same `sessionStorage` key, `xenon:session:view`, and the graph shows the active session.
- **The graph.** It behaves as the design shows:
  - **Layout.** No fixed slots. Children fan out beside their parent, everything slides when nodes come and go, and the graph re-fits the pane.
  - **Lines.** Right-angle links with one rounded bend. A blue streak runs out and a green streak runs back for each call.
  - **Nodes.** They pop in, ripple when a call reaches them, and shrink out when idle.
  - **Status.** An amber "Needs you" shows when the session waits on you. A failed call flashes its link red.
- **On open.** `GET /api/sessions/:id/graph` reads the session's Claude transcript and subagent files with the reader that `workflow.ts` already has. It returns the snapshot:
  - agents, each with its parent taken from the meta file's `toolUseId`;
  - tools with call and failure counts;
  - the newest 200 calls.
- **After open.** Hook events become `session.graph` events on the existing `/ws/events` socket. The browser applies them on top of the snapshot.
- **Nothing new is stored.** There are no new tables.
- **Labels are masked.** Every tool label goes through `maskSecrets` before it leaves the server.
- **Hand-built.** SVG links and HTML node buttons, styled with the app's CSS tokens. No new dependency and no affectUI code.

## Dialectical outcomes (why)

- **Transcript snapshot plus live hooks, with no tables.** This was 2C, chosen over A (hooks plus SQLite, the earlier approved plan) and B (transcript only, polled).
  - Against A: it gives a graph only for sessions started after the deploy, needs a migration, and the parent stays a guess.
  - Against B: polling every 5 s makes the spawn and remove animations arrive in bursts.
  - Cost of 2C: it relies on Claude Code's internal transcript format, which the Workflow tab already accepts.
- **The switch has three options.** This was 1A, chosen over B (Graph as a mode inside the Workflow tab).
  - It keeps one control, the existing `.seg` in `PageHeader`.
  - There is no switch per pane in split view, unlike the design note. The workflow view already replaces `.panes` as a whole, and the graph does the same.
- **The parent is guessed, then confirmed.** The 2 Dec probe showed when `subagents/agent-<id>.meta.json` exists:
  - not at `SubagentStart`;
  - at the subagent's first `PreToolUse`;
  - at `SubagentStop`.

  Its `toolUseId` equals the `tool_use_id` of the Agent call that started the subagent. So a spawn first takes the **oldest unmatched Agent call with the same `subagent_type`** (FIFO). On the subagent's first hook event that finds the meta file, the server confirms the parent and sends a re-parent event if the guess was wrong.

  The approved plan's Record entry said "most recent unmatched". FIFO is what makes 4 parallel spawns each get their own description, because 4 `PreToolUse(Agent)` events fire and then 4 `SubagentStart` events in the same order. The Record entry below says "oldest".
- **Masking.** A Bash label is 40 characters of the command, and a command can carry a token (`curl -H "Authorization: Bearer …"`). Every client socket receives the bus events, including read-only viewers. So every label goes through `maskSecrets` (`src/server/ask.ts`).

  This also masks `current_tool` in the existing `session.status` event, which is a deliberate improvement.
- **One shared node per tool name.** This follows the design. A tool sits beside its latest caller and slides to a new caller once the previous one has been quiet for 3 s or has left. MCP tools group per server (`mcp__<server>__*`).
- **No cost per node, no drag, pan or zoom.** Sessions run on the subscription, and hooks report no cost.

## Relevant files (where)

| File | Change |
|---|---|
| `src/server/workflow.ts` | Export the transcript helpers `parse`, `blocks`, `stamp`, plus the new `findTranscriptDir(projectsDir, sid)` and `loadSubagents(dir, sid)`. `readWorkflow` uses them. No behaviour change. |
| `src/server/graph.ts` | **New.** `readGraph(db, sid, opts)` builds the snapshot. `class LiveGraph` turns hook payloads into `session.graph` bus events. |
| `src/server/hooks.ts` | 3 more hook events. `toolLabel` names Read, Grep and Glob targets and masks its output. `Hooks` forwards every payload to `LiveGraph`. |
| `src/server/api.ts` | Route `GET /api/sessions/:id/graph` beside `/workflow`. |
| `src/server/fixture.ts` | Canned graph for `s-13`, the route in `fixtureApi`, and `Fixture.replayGraph(sid)`. |
| `src/lib/graph-layout.ts` | **New.** Shared types (`GNode`, `GCall`, `Graph`, `GEvent`), `applyEvent`, `sweep`, `layout`, `route`. Pure. |
| `src/lib/store.tsx` | `session.graph` socket messages go out as a `xenon:graph` window event and **do not** trigger `refresh()`. |
| `src/components/AgentGraph.tsx` | **New.** The view. |
| `src/app/globals.css` | `.ag` styles and tokens, dark by default plus `:root[data-theme="light"]`, and reduced motion. |
| `src/app/sessions/[ref]/page.tsx` | The three-way switch and the graph pane. |
| `tests/graph.test.ts` | **New.** Snapshot and live tests. |
| `tests/graph-layout.test.ts` | **New.** Layout, route, apply and sweep tests. |
| `tests/core.test.ts` | Graph endpoint auth case and fixture case. |
| `tests/milestones.test.ts` | Subagent events leave status alone. |
| `tests/workflow.test.ts` | Unchanged. It must stay green after the helpers move. |
| `e2e/app.spec.ts` | Graph walkthrough cases. |
| `.agents/RECORD.md` | Entries at the end (see Record updates). |

`server.ts` needs no change. `new Hooks(db, bus)` keeps working, because the new third parameter is optional.

## Key code context (what)

The hooks today (`src/server/hooks.ts`):

```ts
const EVENTS = ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "Notification", "SessionEnd"];

export function toolLabel(p: any): string | null {
  const t = p.tool_name;
  if (!t) return null;
  const i = p.tool_input ?? {};
  if (t === "Bash" && typeof i.command === "string") return `Bash: ${i.command.slice(0, 40)}`;
  if ((t === "Edit" || t === "Write") && typeof i.file_path === "string") return `Edit: ${basename(i.file_path)}`;
  return t;
}

export class Hooks {
  constructor(private db: DB, private bus: EventBus) {}
  handle(sid: string, token: string | undefined, p: any): number {
    const s = this.db.prepare("SELECT hook_token, ended_at, status FROM sessions WHERE id = ?").get(sid) as any;
    const a = Buffer.from(String(token ?? "")), b = Buffer.from(s?.hook_token ?? "");
    if (!s || a.length !== b.length || !timingSafeEqual(a, b)) return 401;
    if (s.ended_at) return 200; // late hook after the pty exited
    const ev = String(p?.hook_event_name ?? "");
    let status: string | null = null, tool: string | null = null;
    if (ev === "UserPromptSubmit") status = "working";
    else if (ev === "PreToolUse" || ev === "PostToolUse") { status = "working"; tool = toolLabel(p); }
    else if (ev === "Stop" || ev === "Notification") status = "waiting_on_you";
    else if (ev === "SessionEnd") status = "ended";
    if (!status) return 200;
    this.db.prepare("UPDATE sessions SET status = ?, current_tool = ?, last_event = ?, prompted = prompted OR ? WHERE id = ?").run(status, tool, ev, ev === "UserPromptSubmit" ? 1 : 0, sid);
    this.bus.emit({ type: "session.status", id: sid, status, currentTool: tool });
    return 200;
  }
}
```

`writeSettings` writes one curl command hook per event name in `EVENTS`. It runs on every launch and resume (`src/server/sessions.ts:115`).

Hook payloads, from the probe on Claude Code 2.1.325:

```jsonc
// PreToolUse from the lead (no agent_id); from a subagent it also carries agent_id and agent_type
{"hook_event_name":"PreToolUse","session_id":"…","transcript_path":"…","tool_name":"Agent","tool_use_id":"toolu_01VV…",
 "tool_input":{"description":"probe child","subagent_type":"general-purpose","prompt":"…","model":"sonnet"}}
{"hook_event_name":"SubagentStart","agent_id":"a8904efccefbc6488","agent_type":"general-purpose","session_id":"…","transcript_path":"…"}
{"hook_event_name":"SubagentStop","agent_id":"a8904efccefbc6488","agent_type":"…","agent_transcript_path":"…/subagents/agent-a8904efccefbc6488.jsonl"}
{"hook_event_name":"PostToolUseFailure","tool_name":"Bash","tool_use_id":"…","error":"…","is_interrupt":false}
// every subagent makes one internal call: PreToolUse tool_name "SubagentHandback" (skip it)
```

The meta file, `<projectsDir>/<proj>/<sid>/subagents/agent-<agent_id>.meta.json`:

```json
{"agentType":"general-purpose","isBuiltIn":true,"description":"probe child","toolUseId":"toolu_01VVQeJXDEmSaoNNjmirjUge","spawnDepth":1,"requestShape":"foreground","pickedEffortModel":"claude-sonnet-5-5","finished":true}
```

The transcript reader in `src/server/workflow.ts`, to be shared:

```ts
const parse = (p: string): any[] => { /* read file, JSON.parse each line, drop bad lines */ };
const blocks = (o: any): any[] => { /* o.message.content as an array of blocks */ };
const stamp = (o: any): string | undefined => /* o.timestamp when valid */;
// inside readWorkflow:
let dirs: string[] = [];
try { dirs = readdirSync(projectsDir); } catch {}
const dir = dirs.map((d) => join(projectsDir, d)).find((d) => existsSync(join(d, `${sid}.jsonl`)));
if (!dir) return { gone: true, live, steps: [], handoffs: [] };
const sub = join(dir, sid, "subagents");
let files: string[] = [];
try { files = readdirSync(sub).filter((f) => /^agent-.+\.jsonl$/.test(f)); } catch {}
const loaded = files.map((f) => {
  const id = f.slice(0, -".jsonl".length), lines = parse(join(sub, f));
  let meta: any = {};
  try { meta = JSON.parse(readFileSync(join(sub, `${id}.meta.json`), "utf8")) ?? {}; } catch {}
  return { id, lines, meta, ... };
});
```

Note that the workflow ids are `agent-<hex>`, while the hook `agent_id` is the bare `<hex>`. The graph uses the bare hex everywhere.

`readWorkflow` validates the sid with `/^[0-9a-f-]{36}$/i` and returns null for an unknown session. `readGraph` does the same.

The API route next to it (`src/server/api.ts`):

```ts
const wf = path.match(/^\/api\/sessions\/([^/]+)\/workflow$/);
if (wf && method === "GET") { const r = readWorkflow(this.db, wf[1]); return r ? ok(r) : { status: 404, body: { error: "not_found" } }; }
```

The fixture route (`src/server/fixture.ts`, inside `fixtureApi`, where `s` matches `/api/sessions/:id(/:action)?`):

```ts
if (s[2] === "workflow" && method === "GET") return ok(FIXTURE_WORKFLOWS[sess.id] ?? { gone: true, live: false, steps: [], handoffs: [] });
```

`class Fixture { constructor(private bus?: EventBus) {} … }` emits on `this.bus`. Fixture sessions are `s-13` (working, FRONTENDWO-13) and `s-17` (waiting_on_you).

The client socket (`src/lib/store.tsx:137`). Every message except `session.preview` schedules a full `refresh()`:

```ts
ws.onmessage = (m) => {
  let e: any; try { e = JSON.parse(m.data); } catch { return; }
  if (e.type === "session.preview") { setState(...); return; }
  if (e.type === "notification.created") { ... }
  clearTimeout(timer.current); timer.current = setTimeout(() => void refresh(), 150);
};
```

The Session page switch today (`src/app/sessions/[ref]/page.tsx`):

```tsx
const [view, setView] = useState<"terminal" | "workflow">("terminal");
useEffect(() => { try { if (sessionStorage.getItem("xenon:session:view") === "workflow") setView("workflow"); } catch {} }, []);
const pickView = (v: "terminal" | "workflow") => { setView(v); try { sessionStorage.setItem("xenon:session:view", v); } catch {} };
const wfOn = view === "workflow";
…
<span className="seg" role="group" aria-label="Session view">
  <button type="button" aria-pressed={!wfOn} onClick={() => pickView("terminal")}>Terminal</button>
  <button type="button" aria-pressed={wfOn} onClick={() => pickView("workflow")}>Workflow</button>
</span>
…
{wfOn && <div className="wfpane">{cur ? <Workflow data={wf} err={wfErr && !wf} pr={pr} live={live} /> : <p className="muted pad">No session selected.</p>}</div>}
<div className={`panes${split ? " split" : ""}`} style={wfOn ? { display: "none" } : undefined}>
  …<Terminal sid={s.id} live={LIVE.includes(s.status)} visible={!wfOn && shown.has(s.ticketRef)} focusKey={split} />
```

`.wfpane` (globals.css:187): `flex: 1; min-width: 0; height: calc(100dvh - 204px); min-height: 360px; display: flex; flex-direction: column;`.

The masking function: `export function maskSecrets(line: string): string` in `src/server/ask.ts`. It masks PEM, JWT, AKIA, `sk-…`, bearer, GitHub, GitLab, Slack and URL credentials, and `key|token|secret|password=…`.

The agent name for the lead comes from `AGENTS[agentOf(session)].name` (`@/components/Avatar`, `@/lib/store`).

## Phases and implementation algorithm (how)

### Shared types (`src/lib/graph-layout.ts`)

```ts
export type GKind = "lead" | "agent" | "tool" | "you";
export type GState = "working" | "done" | "failed" | "waiting" | "idle";
export interface GNode {
  id: string;            // "lead", "you", bare agent hex, or tool key ("Bash", "mcp__plane")
  kind: GKind; label: string; parent?: string;   // agents: parent agent id ("lead" for top level)
  agentType?: string; model?: string; skill?: string;  // agents
  caller?: string;       // tools: latest caller id
  state: GState; calls: number; failed: number;
  first?: string; last?: string; stoppedAt?: string; // ISO times
  home?: string;         // client only: the agent a tool is drawn beside (re-homes to `caller` after the old home is quiet 3 s or out)
  nested?: number; nestedCalls?: number; // client only: ended view folding
}
export interface GCall { id: string; from: string; tool: string; label: string; at: string; endAt?: string; ok?: boolean }
export interface Graph { gone?: boolean; live: boolean; nodes: GNode[]; calls: GCall[] } // calls: newest 200, oldest first
export type GEvent =
  | { k: "call"; call: GCall }                         // PreToolUse (not Agent, Task or SubagentHandback)
  | { k: "done"; id: string; ok: boolean; at: string } // PostToolUse (ok) / PostToolUseFailure (not ok)
  | { k: "spawn"; node: GNode; at: string }            // SubagentStart
  | { k: "stop"; id: string; at: string }              // SubagentStop
  | { k: "parent"; id: string; parent: string };       // confirmed parent differs from the guess
// bus message: { type: "session.graph", id: sid, e: GEvent }
```

`toolKey(name)`: `mcp__<server>__<tool>` becomes `mcp__<server>`, with the label `<server>`. Any other name is the key and the label. The tool *name* is the node, and the masked *label* belongs to the call.

### Phase 1: shared transcript reader

- In `workflow.ts`, export `parse`, `blocks` and `stamp`.
- Add `export function findTranscriptDir(projectsDir: string, sid: string): string | undefined`, which globs the projects dir as above.
- Add `export function loadSubagents(dir: string, sid: string): { id: string; lines: any[]; meta: any }[]`. Here `id` keeps the `agent-` prefix, exactly as today.
- Rewrite `readWorkflow` to call them. No other change.
- Run `tests/workflow.test.ts`. It must pass untouched.

### Phase 2: snapshot (`readGraph`)

`export function readGraph(db, sid, { projectsDir = join(homedir(), ".claude/projects"), now = Date.now() } = {}): Graph | null`. It builds the snapshot in these steps.

1. Look up the session row. If it is missing, or the sid fails the uuid regex, return null. Set `live = LIVE.includes(status)`.
2. Find the directory with `findTranscriptDir`. If it is missing, return `{ gone: true, live, nodes: [], calls: [] }`.
3. Create the nodes `lead` (kind lead, label "lead"; the client replaces the label with the agent name) and `you` (kind you). Set `lead.state` as follows:
   - `waiting` when the session status is `waiting_on_you`;
   - `working` when the session is live;
   - `done` otherwise.
4. Scan the main file with owner `lead`, and each subagent file with owner `<hex>`, where `<hex>` is `id` without the `agent-` prefix. Only `type` `user` and `assistant` lines count. Dedupe tool_use blocks by `id`.
   - **Assistant `tool_use`:**
     - For `Agent` or `Task`: record `agentCalls.set(id, { owner, desc: input.description, type: input.subagent_type, model: input.model })`. Add no tool node and no call.
     - Skip `SubagentHandback`.
     - For anything else, add `GCall { id, from: owner, tool: toolKey(name), label: maskSecrets(toolLabel({ tool_name: name, tool_input: input }) ?? name), at }`.
     - Upsert the tool node: `calls++`, `last = at`, `caller = owner`.
     - A Skill call (`name === "Skill"`) also sets the owner agent's `skill = input.skill`.
   - **User `tool_result`:** find the call by `tool_use_id` and set `endAt`. When `is_error === true`, set `ok = false` and add one to the tool's `failed`. Otherwise set `ok = true`.
5. Build an agent node for each subagent:
   - **id:** the hex.
   - **parent:** `agentCalls.get(meta.toolUseId)?.owner ?? "lead"`.
   - **label:** `meta.description ?? call.desc ?? "Helper"`, clipped to 60 characters.
   - **agentType:** `meta.agentType`.
   - **model:** short name ("Opus", "Sonnet", "Haiku") from `meta.pickedEffortModel ?? call.model`.
   - **first and last:** timestamps of the file's first and last line.
   - **state:** `done` when `meta.finished === true`, or when the session is not live, or when the last line is 60 s or more old. Otherwise `working`.
   - **stoppedAt:** `last` when the state is done.
   - **calls:** the number of tool calls it made.
6. Set a tool's `state` to `failed` when its newest call failed, otherwise `idle`.
7. Return the nodes and the newest 200 calls, sorted by `at`.

Route: in `api.ts`, `/^\/api\/sessions\/([^/]+)\/graph$/` with GET calls `readGraph`. Null gives the same 404 shape as `/workflow`. It sits behind the same auth gate, so owner and viewer both get 200.

Shortcut: this re-parses on every open. Real 90 MB transcripts take about 0.5 s. That is acceptable only because it runs once per open, never on a timer.

### Phase 3: live hook events (`LiveGraph`)

- **`hooks.ts`:**
  - Set `EVENTS = ["UserPromptSubmit","PreToolUse","PostToolUse","PostToolUseFailure","Stop","Notification","SubagentStart","SubagentStop","SessionEnd"]`.
  - `toolLabel` adds `Read: <basename>`, `Grep: <pattern clipped to 40>` and `Glob: <pattern clipped to 40>`. Every return value passes through `maskSecrets`.
  - The constructor becomes `constructor(private db: DB, private bus: EventBus, opts: { projectsDir?: string } = {})` and creates `this.graph = new LiveGraph(bus, opts)`.
  - In `handle`, after the auth and `ended_at` checks and before the status switch, run `try { this.graph.hook(sid, p); } catch { /* graph must never break status */ }`.
  - The status switch is unchanged. `PostToolUseFailure`, `SubagentStart` and `SubagentStop` set no status, so they return 200 at `if (!status)`.
- **`LiveGraph` (`graph.ts`):** keeps per-sid in-memory state `{ pending: Pending[], owners: Map<toolUseId, owner>, agents: Map<hex, { parent, confirmed, tries }>, dir?: string }`.
  - **`PreToolUse` with `tool_name` Agent or Task:**
    - Push `{ toolUseId, owner: p.agent_id ?? "lead", desc, type: tool_input.subagent_type, model }` onto `pending`.
    - Set `owners.set(toolUseId, owner)`. Cap `owners` at 500 by deleting the oldest entries.
    - Emit nothing.
  - **`PreToolUse` with `SubagentHandback`:** ignore.
  - **Any other `PreToolUse`:** emit `call` with `{ id: tool_use_id, from: p.agent_id ?? "lead", tool: toolKey(tool_name), label: toolLabel(p) ?? tool_name, at: now }`.
  - **`PostToolUse` or `PostToolUseFailure`:** emit `done` with `ok` true or false. Skip it when `tool_use_id` is missing. Skip Agent, Task and SubagentHandback tool names.
  - **`SubagentStart`:** take the oldest `pending` entry with `type === p.agent_type`, or else the oldest entry, and remove it.
    - Emit `spawn` with node `{ id: agent_id, kind: "agent", parent: entry?.owner ?? "lead", label: entry?.desc || agent_type, agentType, model: short(entry?.model), state: "working", calls: 0, failed: 0, first: now }`.
    - Record the agent as `confirmed: false`.
  - **`SubagentStop`:** emit `stop`. Then try to confirm, because the meta file exists by then.
  - **Confirm:** runs on any event whose `agent_id` belongs to an unconfirmed agent with `tries < 5`.
    - Validate `agent_id` against `/^[a-z0-9]+$/i`. Anything else is never read.
    - Find `dir` once per sid with `findTranscriptDir(projectsDir, sid)`. **Never** use `transcript_path` from the payload.
    - Read `join(dir, sid, "subagents", "agent-" + agent_id + ".meta.json")`. If the file exists and `owners.get(meta.toolUseId)` is known and differs from the stored parent, emit `parent`. Mark the agent confirmed.
    - If the file is missing, add one to `tries`.
  - **`SessionEnd`:** delete the sid's state.
  - **Emit:** `bus.emit({ type: "session.graph", id: sid, e })`. Times are `new Date().toISOString()`.

### Phase 4: layout and component

**`src/lib/graph-layout.ts`** is pure and has no DOM. It ports `layout()`, `route()`, `node()` and `Engine.sweep` from `design/Agent-Graph.dc.html`.

- **`applyEvent(g: Graph, e: GEvent, now): Graph`.** Returns a new graph.
  - `call`: drop it when its id is already in `g.calls`, which is the snapshot dedupe. Otherwise append it (keep 200), upsert the tool node (`calls++`, `caller`, `last`), and set `state: "working"` on the tool and on the caller agent.
  - `done`: set `endAt` and `ok`. A failure adds one to `failed` and sets `state: "failed"`.
  - `spawn`: ignore it when the id exists. Otherwise add the node.
  - `stop`: set `state: "done"` and `stoppedAt`.
  - `parent`: set `parent`.
- **`visible(g, now, live): GNode[]`.** This is the idle rule.
  - A tool is out after 60 s without calls.
  - A tool is out together with its last caller when that caller is an agent that is out.
  - A finished subagent is out 30 s after `stoppedAt`.
  - When `live === false` (ended): show the lead, its direct subagents and every tool. Fold deeper agents into their nearest direct subagent, which gets `nested` count and `nestedCalls` ("13 steps · 186 calls").
- **`layout(nodes, W, H, { narrow })`.** Returns `{ boxes: Record<id, {x,y,w,h}>, scale }`.
  - Tree fan-out: the lead is in the middle, and its children spread over 360°. Any other node's children spread over a sector of up to 170° that faces away from its own parent.
  - Radii: agent 190, tool 130, you 140. Narrow panes (under 640 px) multiply them by about 0.75.
  - Tools hang off `caller`. The caller re-homes after 3 s quiet, as `sweep` does in the design.
  - Box collision settles over 80 iterations, label boxes included, with a pull back toward each target.
  - Fit to pane with scale clamped to [0.6, 1].
- **`route(a, b)`.** Returns an SVG path string in the fixed shape `M L Q L`, so CSS `d` transitions morph. It has one rounded bend of up to 8 px. It goes horizontal first when |dx| ≥ |dy|.

**`src/components/AgentGraph.tsx`** has the props `{ sid: string; live: boolean; waiting: boolean; leadName: string }`.

- **Data:**
  1. On mount, and whenever `sid` changes, subscribe first: `window.addEventListener("xenon:graph", h)` buffers events whose `detail.id === sid`.
  2. Then fetch `/api/sessions/${sid}/graph`.
  3. When the snapshot arrives, fold the buffered events in with `applyEvent`, then apply new events as they come.
  4. If the fetch fails, show an error line with a Retry button. For `gone`, show "This session's transcript is gone, so there is no graph."
  5. With no nodes besides the lead, show the design's empty state, "No calls yet".
- **A 1 s ticker** recomputes `visible` while `live`. Nodes that leave play the shrink-out animation (420 ms) and are then removed. A `left` list keeps them for the card and the hidden list.
- **Rendering:**
  - An SVG layer holds the links, a route per visible (caller, tool) pair and per (parent, agent) pair.
  - An HTML layer holds the nodes: `<button>` elements absolutely positioned with `left`/`top` transitions of 600 ms.
  - The lead uses the session's agent avatar (`Avatar`) and name.
  - Agents show their label, plus model and skill underneath. Opus shows in violet.
  - Tools show the name and a count badge.
  - A `you` node appears only while `waiting`, with a dashed amber link and the text "Needs you".
- **Motion (all from `graphspec.md`):**
  - Pop-in: 40% to 100% scale with a fade, over 560 ms, while the link draws in through `stroke-dashoffset`.
  - Per call: a blue gradient streak out (`offset-path` along the route) and a green streak back on `done`. A failure gets a red streak back, the link flashes 3 times, and the tool turns red with a "1 failed" chip in the bar.
  - When a streak reaches a node, an outline ripples from scale 1 to 1.45 over 600 ms. The count badge springs to 1.4× over 360 ms. Restart animations by alternating two classes.
  - Link weight follows calls in the last 20 s, from 1.25 px to 4 px.
  - A working agent breathes and gets a spinning arc (1.2 s per turn).
  - While waiting, a shimmer sweeps across the lead ring and `you` every 2.4 s.
  - On first open, every node pops in and every link draws in.
  - Ended: everything dims and nothing moves.
- **Card:** click or Enter on a node opens it.
  - It shows the status, call count, what a subagent was asked (its description, never the prompt), and the last 4 calls with label, time and age.
  - Its parent, children and tools stay lit while the rest dims. Esc or × closes it and returns focus to the node.
  - In panes under 640 px, the card docks to the bottom and the legend hides. Otherwise the card opens at the top right.
- **Accessibility:**
  - Nodes are buttons with an `aria-label` such as "Bash, tool, 42 calls, 1 failed".
  - A visually hidden `<ul>` (add `.ag-vh` in the CSS) mirrors every node, including the ones that left.
  - "Needs you" and failures carry text, not colour alone.
- **Reduced motion:** under `@media (prefers-reduced-motion: reduce)`, there are no streaks, breathing, pops, ripples, arcs, shimmer or slides. Nodes simply appear and disappear.
- **CSS:** `.ag…` classes in `globals.css`, using the app's tokens, dark by default plus `:root[data-theme="light"]` overrides. Port the measured values from `design/Agent-Graph.dc.html`.

### Phase 5: Session page

- Change `view` to `"terminal" | "workflow" | "graph"`. The restore effect accepts `"workflow"` or `"graph"` from `sessionStorage` under `xenon:session:view`, and `pickView` writes it.
- Set `const gOn = view === "graph"` and `const off = view !== "terminal"`.
- Add a third button `<button type="button" aria-pressed={gOn} onClick={() => pickView("graph")}>Graph</button>` to the `.seg`. Terminal's `aria-pressed` becomes `view === "terminal"`.
- Render `{gOn && <div className="wfpane">{cur ? <AgentGraph sid={cur.id} live={live} waiting={status === "waiting_on_you"} leadName={AGENTS[agentOf(cur)].name} /> : <p className="muted pad">No session selected.</p>}</div>}`.
- The panes `style` becomes `off ? { display: "none" } : undefined`, and the Terminal `visible` becomes `!off && shown.has(...)`.
- The workflow fetch effect stays keyed on `wfOn`.

### Phase 6: fixture

- Add `FIXTURE_GRAPHS["s-13"]`:
  - the lead;
  - a "Ship plan" runner (Sonnet, skill ship-plan, parent lead);
  - "Build" (done) and "Review" (working), both under the runner;
  - 2 reviewers under Review;
  - tools Bash (12 calls), Read (5), Edit (2) and Grep (3);
  - about 10 calls.
- Other sessions get `{ gone: true, live: false, nodes: [], calls: [] }`.
- In `fixtureApi`, `s[2] === "graph" && method === "GET"` calls `f.replayGraph(sess.id)` and returns the snapshot.
- `Fixture.replayGraph(sid)` runs only for `s-13`, and not while a replay is already running. It emits on the bus, 300 ms apart, starting 300 ms after the call:
  1. a `spawn` of "Review · tests" under Review;
  2. a `call` of Bash from it, then a `done` that succeeds;
  3. a `call` of Read, then a `done` that fails;
  4. a `stop`.

### Phase 7: Update the Record

This happens in Verification.

## Acceptance criteria

1. **Snapshot.** A synthetic transcript in a temp dir has a lead, a runner, a nested reviewer, a failed call and a handback. `readGraph` returns the right nodes, the parents from `toolUseId`, and the right labels, models, counts and failure. It returns `gone` when the file is missing and null for an unknown sid.
2. **Live events.** A posted sequence of hook payloads (a call pair, an Agent spawn, a nested spawn, a failure, a handback) emits the right `session.graph` events.
   - A wrong guessed parent is corrected with one `parent` event at the subagent's first tool call once its meta file exists.
   - `SubagentStart` and `SubagentStop` leave the session status unchanged.
3. **Masking.** A Bash label that contains a bearer token reaches neither the snapshot nor any bus event unmasked.
4. **Endpoint.** `GET /api/sessions/:id/graph` returns the snapshot for owner and viewer, 401 when signed out, and 404 for an unknown id. The fixture serves the canned graph for `s-13` and `gone` for the others.
5. **Workflow unchanged.** The Workflow tab behaves as before, and the existing workflow tests and e2e pass unchanged.
6. **Layout.** The layout function never returns overlapping boxes for the canvas frames (lead alone; a fan-out of 4 reviewers; 10 tools) at 986×760 and 520×680.
7. **Fixture walkthrough:**
   - The switch shows Terminal, Workflow and Graph.
   - Graph shows the snapshot.
   - A subagent node appears with its label, a tool count goes up as calls land, and a failed call shows "1 failed".
   - Switching back to Terminal shows the same terminal with no reconnect.
   - The choice survives a reload in the same tab.
8. **Keyboard and axe.** Nodes are buttons. Enter opens the card, and Esc closes it and returns focus to the node. axe (wcag2a and wcag2aa) finds no violations on the graph view.
9. **Reduced motion.** Under `prefers-reduced-motion`, no animations run, and nodes and links still appear and disappear.
10. **Build gates.** `npm run lint`, `npm test` and `npm run e2e` pass.

manual: on the company server, resume a real session and run `/forge` through approve-plan. Watch the Graph tab:
- the ship-plan runner, its steps and the 4 reviewers appear beside their parents and leave;
- the counts match the terminal.

Then open Graph on an ended session from before the deploy: it shows the final graph. A session already running before the deploy sends the new hook events only after a resume or a server restart, because `--settings` is rewritten at launch (`sessions.ts:115`). Its snapshot works at once.

## Test strategies

| # | Case | File | Expect |
|---|---|---|---|
| 1 | Snapshot: lead calls | graph.test | Tool nodes per name with the right call counts and caller |
| 2 | Snapshot: nesting | graph.test | A reviewer's parent is the runner, taken from `toolUseId` |
| 3 | Snapshot: failure and handback | graph.test | An `is_error` result counts as failed, and `SubagentHandback` makes no node and no call |
| 4 | Snapshot: gone | graph.test | A missing transcript gives `{ gone: true }`, and an unknown sid gives null |
| 5 | Live: call pair and failure | graph.test | A `call` event, then a `done` event, or `done ok:false` on `PostToolUseFailure` |
| 6 | Live: spawn guess | graph.test | 4 Agent calls then 4 starts: each gets its own description in order, with the right parent |
| 7 | Live: re-parent | graph.test | A wrong guess (via a fake meta file in temp `projectsDir`) gives exactly one `parent` event at the first tool call |
| 8 | Live: bad agent id | graph.test | `agent_id: "../x"` reads no file and emits no `parent` |
| 9 | Masking | graph.test | `curl -H "Authorization: Bearer abc…"` is masked in the snapshot and in live events |
| 10 | Status untouched | milestones.test | `SubagentStart` and `SubagentStop` leave status `working`, while `Stop` still sets waiting |
| 11 | Workflow unchanged | workflow.test | The existing cases pass after the helpers move |
| 12 | Layout: no overlap | graph-layout.test | Box separation holds for the 3 frames at both sizes |
| 13 | Idle and re-homing | graph-layout.test | A tool re-homes after 3 s quiet. It leaves at 60 s idle or with its caller, and a finished subagent leaves at 30 s. |
| 14 | Snapshot dedupe | graph-layout.test | A `call` whose id is in the snapshot is not counted twice |
| 15 | Graph API auth | core.test | Owner 200, viewer 200, signed out 401, unknown 404, plus the fixture case |
| 16 | Three-way switch | e2e | Graph shows, the terminal is still connected, and the choice survives a reload |
| 17 | Live replay | e2e (fixture) | "Review · tests" appears, the Bash count goes up, and "1 failed" shows |
| 18 | Accessibility | e2e + axe | Keyboard opens and closes the card, and there are no axe violations |

Graph tests reuse the `setup()` shape from `tests/workflow.test.ts` (temp `projectsDir`, a session row with hook token `tok`). They capture events with `bus.on`.

Commands: `npm run lint`, `npm test`, `npm run e2e`.

## Anti-goals (out of scope)

- No new table, migration or stored graph data.
- No cost per node, no drag, pan or zoom, and no Home-page graph.
- No graph per pane in split view.
- No subagent prompts, tool inputs or tool outputs in the browser. Only masked short labels and descriptions go there.
- No polling. Live updates come only from hooks.
- No change to how the Workflow tab reads or renders.
- No affectUI code and no new dependency.

## Edge cases and gotchas

- **`refresh()` storm.** `store.tsx` refetches all state on every non-preview socket message. `session.graph` must `return` before that line, or each tool call refetches everything.
- **Two id forms.** Workflow uses `agent-<hex>` and hooks use `<hex>`. Strip the prefix in `readGraph`.
- **Agent tool name.** It is `Agent` in 2.1.325. Older builds used `Task`, so accept both.
- **Handback.** `SubagentHandback` shows up as a `PreToolUse` and in transcripts. Skip it everywhere.
- **Background agents.** `PostToolUse(Agent)` fires at once for background agents. It must not mark anything done; ignore Agent and Task results.
- **Hook order.** The transcript line for a call may be written after its hook fires. The client subscribes before fetching and dedupes by call id, so neither path double-counts.
- **Server restart.** The `pending` and `owners` maps are lost. A spawn with no pending entry gets parent "lead" and is corrected at confirm time only if `owners` knows the toolUseId. Otherwise it stays under the lead until the graph is reopened, when the snapshot is exact.
- **Path safety.** Never read `transcript_path` or `agent_transcript_path` from the payload. Validate `agent_id`.
- **Graph errors.** An exception in `LiveGraph.hook` must not break `Hooks.handle`'s status update. Wrap it in try/catch.
- **Viewers.** They receive `session.graph` for every session, like `session.status` today. That is why labels are masked server-side.
- **Safari.** It has no CSS `d` transition, so links snap instead of morphing. That is accepted.
- **Ended sessions.** `live === false` gives the folded final view with no ticker and no motion.
- **`current_tool` masking.** The `session.status` event's `currentTool` is now masked and names Read, Grep and Glob targets. Check any existing test that asserts a raw label.

## Navigation anchors

- `Hooks.handle` (`src/server/hooks.ts`) is the live entry.
- `readWorkflow` (`src/server/workflow.ts:64`) is the reader to share.
- `Api.handle` (`src/server/api.ts`, the `/workflow` route) is where the graph route goes.
- `fixtureApi` and `class Fixture` are in `src/server/fixture.ts`.
- `ws.onmessage` (`src/lib/store.tsx:137`) gets the `session.graph` bypass.
- `SessionPage` (`src/app/sessions/[ref]/page.tsx`): the `view` state, the `.seg` and `.wfpane`.
- In `design/Agent-Graph.dc.html`, the reference is `Engine` (`call`, `spawn`, `finish`, `leave`, `sweep`), `layout()` at about line 311 and `route()` at about line 480.

## Dependency mappings

- No new external libraries.
- Internal:
  - `graph.ts` uses `workflow.ts` (the shared reader), `ask.ts` (`maskSecrets`), `hooks.ts` (`toolLabel`), `db.ts` and `events.ts`.
  - `graph.ts` imports types from `../lib/graph-layout.ts`, which mirrors how `workflow.ts` imports from `../lib/workflow-layout.ts`.
  - `hooks.ts` imports `LiveGraph` from `graph.ts`. To avoid a cycle, `toolLabel` stays in `hooks.ts`, and `graph.ts` must not import `Hooks`. Alternatively, move `toolLabel` into `graph.ts` and re-export it from `hooks.ts`.
  - `AgentGraph.tsx` uses `@/lib/graph-layout` and `@/components/Avatar`.
  - Tests use vitest and `@axe-core/playwright`, both already installed.

## Record updates

Amend this line in `.agents/RECORD.md`:

- (workflow) The Session page shows each session's run as swimlanes of skills, questions and helper steps behind a Terminal | Workflow switch.

to:

- (workflow) The Session page shows each session's run as swimlanes of skills, questions and helper steps behind a Terminal | Workflow | Graph switch.

Add:

- (graph) The Session page shows each session as a live agent graph of its agents and tools behind a Terminal | Workflow | Graph switch.
- (graph) The agent graph opens from the session's Claude transcript and subagent files, then updates live from the session's Claude Code hooks.
- (graph) The agent graph is never stored.
- (graph) The agent graph sends the browser masked short tool labels, call counts, models and times, never tool inputs or outputs.
- (graph) A live subagent's parent is the oldest unmatched Agent call of its type until its first tool call, when the subagent's meta file confirms it.
- (graph) Tools leave the graph after 60 seconds without calls or with their last caller, and finished subagents leave after 30 seconds.
- (status) Subagent hook events never change a session's status.

## Review divergences (interrogate)
- Review found the pack's AC3 ("never unmasked") not met: mask after 40-char slice, and description/agentType/skill unmasked. AC6 (no overlap) holds only for the 10-tool frames. See review.md. No source edited by the review.

## Blast radius divergences (check-impact)
- Read-only run: nothing in src/ changed. Proof scripts live in the session scratchpad, not the repo. A temporary fixture server on port 4600 was started and stopped by PID.
- Proxy used for AC "how often is a hook body over 64 KiB": transcript tool_result sizes, not real hook bodies.

## Falsify divergences
- Review item 5 (layout overlaps) dismissed: the reviewer's counter treated touching boxes as overlaps; AC6 stands as written. Item 3 narrowed to labels, item 7 narrowed to two tests. See review.md "Falsify". No source edited.

## Fix round divergences
- Item 1 test: the Grep straddle input puts a space before the token, because `maskSecrets` needs a word boundary before `ghp_` (a token glued to other letters is not masked even unclipped). Changing that regex would be a new rule, so it was not touched.
- Old AC3 tests ("9:") still pass with masking deleted because the Bearer token sits past column 40; the new "9b" tests are the ones that fail without masking. "9:" was left as is.
- `tests/ac-server.test.ts` "real server in fixture mode" fails in this checkout only because another `next dev` (PID 60286, port 4600, this directory) is already running and Next refuses a second one; it was not killed. The other 217 unit tests pass.

## Simplify and deslop pass (3423b5e)
- Reused `LIVE` from workflow.ts in graph.ts; shared `parentOf` (graph-layout.ts) between layout and AgentGraph; dropped unused `_now` arg of `applyEvent` (tests updated); simplified `nodeText` kind ternary; trimmed the stale class-contract header in AgentGraph.tsx.
- Divergence: `tests/ac-server.test.ts` fails with "server exited 1" (environment, user's `next dev` on 4600). A throwaway worktree run also failed identically, so the cause is unconfirmed there (port 4600 or the symlinked node_modules); all other tests pass (218 passed, 6 skipped in that file).

## Gap analysis (final)
- All 10 ACs and the Record updates match the code and `.agents/RECORD.md` (7 entries written verbatim). AC10 stays unticked only for the 5 e2e specs that also fail at 8ae9d2b.
- One gap fixed: test title said "(6 hooks)" while the settings now list 9 events (`tests/sessions.test.ts:94`).
- Review items 1-4 and 7 (narrowed) are fixed and tested; 5 dismissed, 6 and the 64 KiB `done` loss left open, per review.md. Not gaps.
- ac-server: `tests/ac-server.test.ts` fails because Next refuses a second dev server in this directory ("Another next dev server is already running ... PID 60286"), not because of this branch. Nothing killed.
