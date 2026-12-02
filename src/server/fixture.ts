// Fixture mode (XENON_FIXTURE=1): in-memory screen scenarios without Plane, Gitea or Claude.
import type { Ticket, Note } from "../lib/store.tsx";
import type { EventBus } from "./events.ts";
import type { GCall, GEvent, GNode, Graph } from "../lib/graph-layout.ts";
import type { Lane, WStatus, WStep, Workflow } from "../lib/workflow-layout.ts";
export const SCENARIOS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12", "S13"] as const;
export type Scenario = (typeof SCENARIOS)[number];

const NOW = "2026-11-27T08:00:00Z";
const T = (ref: string, title: string, milestone: Ticket["milestone"], priority: Ticket["priority"] = "none", labels = ["klip-frontend"]): Ticket => ({
  ref, title, milestone, priority, labels, planeState: "Todo", updatedAt: NOW, seen: true,
});
type FixtureSession = {
  id: string; ticketRef: string; slot: number; status: string; slotGeneration?: number;
  currentTool?: string; lastOutputLine?: string; worktreePath?: string; startedAt?: string; waitStartedAt?: string; exitCode?: number;
};
const BASE = {
  tickets: [
    { ...T("FRONTENDWO-12", "Leave form: end date validation", "prompt_ready", "high"), createdAt: "2026-11-20T12:20:00Z",
      excerpt: "When creating a leave request, the form lets employees pick an end date earlier than the start date. Half-day requests still need to work." },
    { ...T("FRONTENDWO-13", "[Bug] Payslip PDF cut off", "planning", "urgent"), createdAt: "2026-11-16T09:15:00Z",
      excerpt: "Landscape payslips lose the last column when printed. Please check multipage reports as well." },
    { ...T("FRONTENDWO-14", "Dark mode for dashboard", "needs_info", "medium", []), createdAt: null,
      draftComment: "Could you add the affected screens and the expected behaviour?" },
    { ...T("FRONTENDWO-15", "Update footer links", "new", "low"), createdAt: "2026-11-27T07:00:00Z", seen: false,
      excerpt: "Replace the legacy help links. Inert examples: <img src=x onerror=alert(1)> and <em>plain text</em>." },
    { ...T("FRONTENDWO-17", "Course progress bar stuck at 99%", "plan_ready", "urgent", ["Athenix_Frontend"]), createdAt: "2026-11-23T08:00:00Z",
      waitStartedAt: "2026-11-27T07:10:00Z", excerpt: "Completing the final lesson leaves the course progress at 99%; expected 100% without needing to refresh.",
      review: { kind: "plan", url: "https://lavish.example.test/plan/17", waiting: true, sessionId: "s-17", slotGeneration: 2, openedAt: NOW } },
  ] as Ticket[],
  closedTickets: [
    { ...T("FRONTENDWO-1", "Fix timesheet rounding", "done", "medium"), planeState: "Done", closed: "Done", createdAt: "2026-11-10T09:00:00Z", excerpt: "Totals were rounded per row instead of per day." },
  ] as Ticket[],
  sessions: [
    { id: "s-13", ticketRef: "FRONTENDWO-13", slot: 1, status: "working", currentTool: "Bash: bun test", lastOutputLine: "✓ 11 passed", worktreePath: "~/worktrees/xenon/FRONTENDWO-13", startedAt: NOW, slotGeneration: 1 },
    { id: "s-17", ticketRef: "FRONTENDWO-17", slot: 3, status: "waiting_on_you", lastOutputLine: "Review the plan in Lavish, then reply approve", worktreePath: "~/worktrees/xenon/FRONTENDWO-17", startedAt: NOW, waitStartedAt: NOW, slotGeneration: 2 },
  ] as FixtureSession[],
  notifications: [] as Note[],
  projects: ["NHCS_ESS_MSS", "NHCS_Frontend", "Athenix_Frontend", "klip-frontend", "HCPlus Mobile"].map((planeLabel) => ({
    planeLabel, repoPath: `~/code/${planeLabel}`, giteaRepo: `hc/${planeLabel}`, baseBranch: "development", health: { repoFound: true, labelInPlane: true } })),
  maxConcurrent: 3,
  lastSync: "2026-11-27T07:50:00Z" as string | null,
  banner: null as null | { kind: string },
  syncing: false,
  planeCheck: { missingLabels: [] as string[], members: [] as { id: string; display_name: string }[] },
};
export type FixtureState = typeof BASE & { scenario: Scenario };

export function fixtureState(id: Scenario): FixtureState {
  const s: FixtureState = structuredClone({ ...BASE, scenario: id });
  switch (id) {
    case "S1": s.tickets = []; s.sessions = []; s.lastSync = null; break;
    case "S2": s.tickets = []; s.sessions = []; break;
    case "S3": s.syncing = true; break;
    case "S4": s.banner = { kind: "network" }; break;
    case "S5": s.planeCheck.missingLabels = ["Athenix_Frontend"]; s.projects[2].health.labelInPlane = false; break;
    case "S6": s.tickets[0].milestone = "drafting"; break;
    case "S7": s.sessions[0].status = "failed"; s.sessions[0].exitCode = 1; s.tickets[1].milestone = "failed"; break;
    case "S11": s.sessions[0].status = "interrupted"; break;
    case "S8": s.banner = { kind: "writeback_failed" }; break;
    case "S9": s.banner = { kind: "reconnecting" }; break;
    case "S10":
      s.sessions.push({ id: "s-16", ticketRef: "FRONTENDWO-16", slot: 2, status: "working", currentTool: "Edit: Form.tsx", slotGeneration: 3 });
      s.tickets.push({ ...T("FRONTENDWO-16", "Add holiday calendar", "planning", "medium"), createdAt: "2026-11-24T09:00:00Z" });
      s.tickets[0].queuePosition = 1;
      break;
    case "S12":
      s.maxConcurrent = 5;
      s.sessions[0].slot = 3;
      s.sessions[1].slot = 1;
      s.sessions.push({ id: "s-16", ticketRef: "FRONTENDWO-16", slot: 2, status: "waiting_on_you", slotGeneration: 3,
        waitStartedAt: NOW, lastOutputLine: "Continue with Active only? [y/n] " + "long-unbroken-output-".repeat(12) });
      s.tickets.push({ ...T("FRONTENDWO-16", "Add holiday calendar with year-end totals", "planning", "high", ["NHCS_Frontend"]),
        createdAt: "2026-11-24T09:00:00Z", excerpt: "Show holiday dates on the leave page. Test long text: " + "long-label-".repeat(12) });
      s.notifications = [
        { id: 4, kind: "waiting", ref: "FRONTENDWO-16", message: "Neon is waiting on you", read: false, createdAt: NOW },
        { id: 3, kind: "waiting", ref: "FRONTENDWO-17", message: "Helium is waiting on you", read: false, createdAt: NOW },
        { id: 2, kind: "success", ref: "FRONTENDWO-8", message: "FRONTENDWO-8 PR opened", read: false, createdAt: NOW },
        { id: 1, kind: "error", ref: "FRONTENDWO-15", message: "Draft could not start. Try again.", read: false, createdAt: NOW },
      ];
      break;
    case "S13": s.banner = { kind: "auth" }; break;
  }
  return s;
}

export class Fixture {
  private current = fixtureState("S1");
  constructor(private bus?: EventBus) {}
  get scenario() { return this.current.scenario; }
  state() { return { ...this.current, unread: this.current.notifications.filter((n) => !n.read).length }; }
  set(id: string) {
    if (!(SCENARIOS as readonly string[]).includes(id)) return false;
    this.current = fixtureState(id as Scenario);
    this.bus?.emit({ type: "fixture.state", id });
    return true;
  }
  markSeen(ticket: Ticket) {
    if (ticket.seen) return;
    ticket.seen = true;
    this.bus?.emit({ type: "ticket.seen", ref: ticket.ref });
  }
  startDraft(ticket: Ticket) {
    this.markSeen(ticket);
    ticket.milestone = "drafting";
    this.bus?.emit({ type: "draft.progress", ref: ticket.ref });
  }
  markRead(id?: number) {
    for (const n of this.current.notifications) if (id == null || n.id === id) n.read = true;
    this.bus?.emit({ type: "notification.read", id });
  }
  private replaying = false;
  /** Scripted live graph for s-13: a reviewer spawns, one Bash call succeeds, one Read fails, then it stops. One replay at a time. */
  replayGraph(sid: string) {
    if (sid !== "s-13" || this.replaying || !this.bus) return;
    this.replaying = true;
    const bus = this.bus, at = () => new Date().toISOString();
    const c = (id: string, tool: string, label: string): GCall => ({ id, from: "rev-tests", tool, label, at: at() });
    const steps: (() => GEvent)[] = [
      () => ({ k: "spawn", at: at(), node: { id: "rev-tests", kind: "agent", parent: "review", label: "Review · tests", agentType: "reviewer", model: "Sonnet", state: "working", calls: 0, failed: 0, first: at() } }),
      () => ({ k: "call", call: c("rp1", "Bash", "Bash: npm test") }),
      () => ({ k: "done", id: "rp1", ok: true, at: at() }),
      () => ({ k: "call", call: c("rp2", "Read", "Read: missing.ts") }),
      () => ({ k: "done", id: "rp2", ok: false, at: at() }),
      () => ({ k: "stop", id: "rev-tests", at: at() }),
    ];
    steps.forEach((mk, i) => setTimeout(() => { bus.emit({ type: "session.graph", id: sid, e: mk() }); if (i === steps.length - 1) this.replaying = false; }, 300 * (i + 1)).unref?.());
  }
  sync() {
    this.current.lastSync = new Date().toISOString();
    this.current.banner = null;
    this.current.syncing = false;
    this.bus?.emit({ type: "sync.finished" });
  }
}

/** Fake pty: echoes what is written; `emit`/`exit` let a test or scenario script the output. */
export class FakePty {
  written: string[] = [];
  size = [0, 0];
  killed = false;
  private d: ((s: string) => void)[] = [];
  private x: ((e: { exitCode: number }) => void)[] = [];
  write(s: string) { this.written.push(s); this.emit(s); }
  resize(c: number, r: number) { this.size = [c, r]; }
  kill() { this.killed = true; this.exit(0); }
  onData(cb: (s: string) => void) { this.d.push(cb); }
  onExit(cb: (e: { exitCode: number }) => void) { this.x.push(cb); }
  emit(s: string) { for (const f of this.d) f(s); }
  exit(exitCode: number) { for (const f of this.x) f({ exitCode }); }
}

// ---- detail routes and a scripted terminal, so ticket, session and settings screens work in fixture mode ----
type Res = { status: number; body: unknown };
const ok = (body: unknown = {}): Res => ({ status: 200, body });
const FIXTURE_LINES = ["✻ Session fixture · model opus", "", "● Read(src/components/ProgressBar.tsx)", "  ⎿ 142 lines", "● Bash(bun test)", "  ⎿ ✓ 11 passed", "", "Review the plan in Lavish, then reply approve."];

const S = (id: string, lane: Lane, label: string, status: WStatus, o: Partial<WStep> = {}): WStep => ({ id, lane, kind: "task", label, status, ...o });
const FIXTURE_WORKFLOWS: Record<string, Workflow> = {
  "s-13": { live: true, tier: "L", loop: "phased-loop", planned: 5, finished: 2, handoffs: [
    { step: "h1", from: "runner", to: "helpers", toName: "build", what: "Build the fix", state: "handed", at: NOW, gave: "Fix the payslip PDF cut-off", took: "Patched the print layout" },
    { step: "h2", from: "runner", to: "helpers", toName: "review", what: "Review the diff", state: "active", at: NOW }],
    steps: [
    { id: "start", lane: "you", kind: "start", label: "Start", status: "done", at: NOW },
    S("c1", "session", "/forge", "done", { at: NOW }), S("a1", "you", "Approve plan", "done", { kind: "gate", at: NOW }), S("c2", "session", "/approve-plan", "done", { at: NOW }),
    S("r1", "runner", "ship-plan", "active", { at: NOW }), S("h1", "helpers", "build", "done", { model: "sonnet", durMs: 240000 }),
    S("h2", "helpers", "review", "active", { model: "opus" }), S("h3", "helpers", "open PR", "queued"),
  ] },
  "s-17": { live: true, tier: "M", loop: "simple-loop", planned: 3, finished: 1, handoffs: [], steps: [
    { id: "start", lane: "you", kind: "start", label: "Start", status: "done", at: NOW },
    S("c1", "session", "/forge", "done", { at: NOW }), S("q1", "you", "Answer 2 questions", "waiting", { kind: "gate", at: NOW }),
  ] },
};

const GN = (id: string, o: Partial<GNode> & Pick<GNode, "kind" | "label">): GNode => ({ state: "idle", calls: 0, failed: 0, ...o, id });
const GT = (id: string, calls: number, caller: string): GNode => GN(id, { kind: "tool", label: id, calls, caller, last: NOW });
const gc = (i: number, from: string, tool: string, label: string): GCall => ({ id: `c${i}`, from, tool, label, at: NOW, endAt: NOW, ok: true });
const FIXTURE_GRAPHS: Record<string, Graph> = {
  "s-13": { live: true, nodes: [
    GN("lead", { kind: "lead", label: "lead", state: "working", calls: 3 }), GN("you", { kind: "you", label: "You" }),
    GN("runner", { kind: "agent", label: "Ship plan", parent: "lead", agentType: "general-purpose", model: "Sonnet", skill: "ship-plan", state: "working", calls: 2, first: NOW }),
    GN("build", { kind: "agent", label: "Build", parent: "runner", model: "Sonnet", state: "done", calls: 4, first: NOW, stoppedAt: NOW }),
    GN("review", { kind: "agent", label: "Review", parent: "runner", model: "Opus", state: "working", calls: 1, first: NOW }),
    GN("rev-a", { kind: "agent", label: "Review · types", parent: "review", model: "Sonnet", state: "working", calls: 2, first: NOW }),
    GN("rev-b", { kind: "agent", label: "Review · security", parent: "review", model: "Sonnet", state: "working", calls: 1, first: NOW }),
    GT("Bash", 12, "build"), GT("Read", 5, "rev-a"), GT("Edit", 2, "build"), GT("Grep", 3, "runner"),
  ], calls: [gc(1, "lead", "Read", "Read: plan.md"), gc(2, "runner", "Grep", "Grep: toolKey"), gc(3, "build", "Edit", "Edit: page.tsx"), gc(4, "build", "Bash", "Bash: npm test"),
    gc(5, "build", "Bash", "Bash: npm run lint"), gc(6, "rev-a", "Read", "Read: graph.ts"), gc(7, "rev-a", "Read", "Read: api.ts"), gc(8, "rev-b", "Grep", "Grep: token"), gc(9, "build", "Edit", "Edit: globals.css"), gc(10, "runner", "Bash", "Bash: git status")] },
};

/** GET detail and POST action stubs for the Ticket, Session and Settings screens. Returns null for other paths. */
export function fixtureApi(f: Fixture, method: string, path: string): Res | null {
  const st = f.state();
  if (path === "/api/sync" && method === "POST") return (f.sync(), ok({ ok: true }));
  if (path === "/api/notifications" && method === "GET") return ok({ notifications: st.notifications, unread: st.unread });
  if (path === "/api/notifications/read-all" && method === "POST") return (f.markRead(), ok());
  const note = path.match(/^\/api\/notifications\/(\d+)\/read$/);
  if (note && method === "POST") return (f.markRead(Number(note[1])), ok());
  const t = path.match(/^\/api\/tickets\/([^/]+)(?:\/(\w+))?$/);
  if (t) {
    const item = [...st.tickets, ...st.closedTickets].find((x) => x.ref === t[1]) as Record<string, any> | undefined;
    if (!item) return { status: 404, body: { error: "not_found" } };
    if (t[2] === "seen" && method === "POST") return (f.markSeen(item as Ticket), ok());
    if (["draft", "redraft"].includes(t[2]) && method === "POST") {
      if (item.milestone === "drafting") return { status: 409, body: { error: "already drafting" } };
      f.startDraft(item as Ticket);
      return ok({ milestone: "drafting" });
    }
    if (t[2]) return ok(t[2] === "approve" ? { queuePosition: item.queuePosition ?? undefined, sessionId: item.queuePosition ? undefined : "s-13" } : {});
    const needs = item.milestone === "needs_info";
    const sess = (st.sessions as any[]).find((x) => x.ticketRef === item.ref) ?? null;
    return ok({
      ticket: { ref: item.ref, title: item.title, state: item.planeState, priority: item.priority, labels: JSON.stringify(item.labels), assignees: JSON.stringify([{ display_name: "Rina D" }]),
        body_html: needs ? "" : "<p>When creating a leave request, the form lets employees pick an end date earlier than the start date.</p><p>Half-day requests (start = end) must still work.</p>",
        url: "https://plane.example.test/frontendwo/" + item.ref, updated_at: item.updatedAt, first_seen_at: item.updatedAt, milestone: item.milestone },
      draft: item.milestone === "new" || item.milestone === "drafting" ? null : {
        ref: item.ref, kind: needs ? "needs_info" : "prompt", model: "sonnet", confidence: "high",
        open_questions: "[]", files_looked_at: JSON.stringify(["src/pages/leave/LeaveForm.tsx", "src/components/DateRange.tsx"]),
        prompt: needs ? "" : "Repo: klip-frontend. Base branch: development.\n1. Add a cross-field rule: endDate >= startDate.\n2. Keep half-day logic unchanged.\n3. Run tests and lint before opening the PR.",
        plane_comment: needs ? "Could you add steps to reproduce and the expected behaviour?" : "", block_kind: item.labels.length ? "unclear" : "no_label", created_at: item.updatedAt },
      session: sess && { id: sess.id, status: sess.status, slot: sess.slot }, blockReason: st.planeCheck.missingLabels.length ? "label missing in Plane" : null,
    });
  }
  const s = path.match(/^\/api\/sessions\/([^/]+)(?:\/(\w+))?$/);
  if (s) {
    const sess = (st.sessions as any[]).find((x) => x.id === s[1]);
    if (!sess) return { status: 404, body: { error: "not_found" } };
    if (s[2] === "graph" && method === "GET") { f.replayGraph(sess.id); return ok(FIXTURE_GRAPHS[sess.id] ?? { gone: true, live: false, nodes: [], calls: [] }); }
    if (s[2] === "workflow" && method === "GET") return ok(FIXTURE_WORKFLOWS[sess.id] ?? { gone: true, live: false, steps: [], handoffs: [] });
    if (s[2]) return ["resume", "restart"].includes(s[2]) ? ok({ sessionId: sess.id }) : null;
    const tk = st.tickets.find((x) => x.ref === sess.ticketRef) as Record<string, any>;
    const failedWb = st.banner?.kind === "writeback_failed";
    return ok({
      session: { id: sess.id, ref: sess.ticketRef, slot: sess.slot, status: sess.status, worktree: sess.worktreePath, started_at: sess.startedAt, ended_at: sess.status === "failed" ? NOW : null, current_tool: sess.currentTool ?? null },
      pr: tk.milestone === "pr_open" ? { number: 214, title: "Fix leave form", url: "https://gitea.example.test/pr/214", target: "development", state: "open" } : null, wrongBase: false, review: tk.review ?? null, endable: ["working", "waiting_on_you", "idle"].includes(sess.status) && tk.milestone === "pr_open",
      writebacks: [{ id: 2, kind: "comment", payload: '{"text":"plan ready"}', ok: failedWb ? 0 : 1, error: failedWb ? "502" : null, at: NOW }, { id: 1, kind: "state", payload: '{"state":"In Progress"}', ok: 1, error: null, at: NOW }],
    });
  }
  if (path === "/api/writebacks/2/retry") return ok({ id: 3 });
  if (path === "/api/settings" && method === "GET") return ok({ maxConcurrent: st.maxConcurrent, autoSync: false, lavish: { localUrl: "http://localhost:7777", publicUrl: "https://lavish.example.test" }, ui: {} });
  if (path === "/api/audit") return ok({ audit: [{ at: NOW, actor: "Fixture Owner", action: "login", target: "", ok: 1 }, { at: NOW, actor: "owner", action: "approve", target: "FRONTENDWO-13", ok: 1 }] });
  if (path === "/api/checks") return ok({ projects: [], giteaReachable: true, planeCheck: st.planeCheck, claude: { tokenSet: true, version: "fixture 2.x" } });
  return null;
}

/** Scripted terminal for fixture sessions: prints a few lines, then echoes typed input. */
export function fixtureTerminal(wss: import("ws").WebSocketServer, req: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer, readOnly: boolean) {
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.send(FIXTURE_LINES.join("\r\n") + "\r\n> ");
    ws.on("message", (raw) => {
      const s = raw.toString();
      if (readOnly || s.startsWith("{")) return; // resize
      ws.send(s === "\r" ? "\r\n> " : s);
    });
  });
}

let fxThreads = 0;
/** Canned /api/ask answer for fixture mode: each new thread gets a unique id; a resumed one is echoed and gets one more line. */
export async function* fixtureAsk(resume?: string): AsyncGenerator<import("./ask.ts").AskEvent> {
  yield { type: "thread", id: resume ?? `fx-${++fxThreads}` };
  if (resume) yield { type: "text", text: "Following up: the form posts to /auth/login (src/pages/Login/LoginForm.tsx:72).\n" };
  else {
    yield { type: "text", text: "Login is handled in src/pages/Login/LoginForm.tsx:58.\n" };
    yield { type: "tool", name: "Read", path: "src/pages/Login/LoginForm.tsx" };
    yield { type: "text", text: "It validates the form, then calls the auth API.\n" };
    yield { type: "tool", name: "Grep", path: "(useAuthSession|refreshAccessTokenWithRetryAndBackoff|persistSessionTokenToSecureStorage)" };
    yield { type: "text", text: "Tokens are refreshed in src/features/authentication/session-management/hooks/useAuthSessionRefreshWithRetryAndBackoff.ts:41.\n" };
  }
  yield { type: "done" };
}
