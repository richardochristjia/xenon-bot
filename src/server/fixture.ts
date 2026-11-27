// Fixture mode (XENON_FIXTURE=1): in-memory fakes so every screen state S1-S10 is reachable
// without Plane, Gitea or Claude. Sample data follows HANDOFF §14; the UI phase extends it.
export const SCENARIOS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"] as const;
export type Scenario = (typeof SCENARIOS)[number];

const T = (ref: string, title: string, milestone: string, priority = "none", labels = ["klip-frontend"]) => ({
  ref, title, milestone, priority, labels, planeState: "Todo", updatedAt: "2026-11-27T08:00:00Z",
});

const NOW = "2026-11-27T08:00:00Z";
const BASE = {
  tickets: [
    T("FRONTENDWO-12", "Leave form: end date validation", "prompt_ready", "high"),
    T("FRONTENDWO-13", "[Bug] Payslip PDF cut off", "planning", "urgent"),
    T("FRONTENDWO-14", "Dark mode for dashboard", "needs_info", "medium", []),
    T("FRONTENDWO-15", "Update footer links", "new", "low"),
    { ...T("FRONTENDWO-17", "Course progress bar stuck at 99%", "plan_ready", "urgent", ["Athenix_Frontend"]),
      review: { kind: "plan", url: "https://lavish.example.test/plan/17", waiting: true } } as ReturnType<typeof T>,
  ],
  sessions: [
    { id: "s-13", ticketRef: "FRONTENDWO-13", slot: 1, status: "working", currentTool: "Bash: bun test", lastOutputLine: "✓ 11 passed", worktreePath: "~/worktrees/xenon/FRONTENDWO-13", startedAt: NOW },
    { id: "s-17", ticketRef: "FRONTENDWO-17", slot: 3, status: "waiting_on_you", lastOutputLine: "Review the plan in Lavish, then reply approve", worktreePath: "~/worktrees/xenon/FRONTENDWO-17", startedAt: NOW },
  ] as Record<string, unknown>[] & { status: string }[],
  projects: ["NHCS_ESS_MSS", "NHCS_Frontend", "Athenix_Frontend", "klip-frontend", "HCPlus Mobile"].map((planeLabel) => ({
    planeLabel, repoPath: `~/code/${planeLabel}`, giteaRepo: `hc/${planeLabel}`, baseBranch: "development", health: { repoFound: true, labelInPlane: true } })),
  maxConcurrent: 2,
  lastSync: "2026-11-27T07:50:00Z" as string | null,
  banner: null as null | { kind: string },
  syncing: false,
  planeCheck: { missingLabels: [] as string[], foreignMembers: [] as string[] },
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
    case "S7": s.sessions[0].status = "failed"; s.tickets[1].milestone = "failed"; break;
    case "S8": s.banner = { kind: "writeback_failed" }; break;
    case "S9": s.banner = { kind: "reconnecting" }; break;
    case "S10":
      s.maxConcurrent = 2;
      s.sessions.push({ id: "s-16", ticketRef: "FRONTENDWO-16", slot: 2, status: "working", currentTool: "Edit: Form.tsx" });
      s.tickets.push(T("FRONTENDWO-16", "Add holiday calendar", "planning", "medium"));
      s.tickets[0].milestone = "prompt_ready";
      (s.tickets[0] as Record<string, unknown>).queuePosition = 1;
      break;
  }
  return s;
}

export class Fixture {
  scenario: Scenario = "S1";
  state() { return fixtureState(this.scenario); }
  set(id: string) {
    if (!(SCENARIOS as readonly string[]).includes(id)) return false;
    this.scenario = id as Scenario;
    return true;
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
const FIXTURE_LINES = ["✻ Session fixture · skill diagnose-bug · model opus", "", "● Read(src/components/ProgressBar.tsx)", "  ⎿ 142 lines", "● Bash(bun test)", "  ⎿ ✓ 11 passed", "", "Review the plan in Lavish, then reply approve."];

/** GET detail and POST action stubs for the Ticket, Session and Settings screens. Returns null for other paths. */
export function fixtureApi(f: Fixture, method: string, path: string): Res | null {
  const st = f.state();
  const t = path.match(/^\/api\/tickets\/([^/]+)(?:\/(\w+))?$/);
  if (t) {
    const item = st.tickets.find((x) => x.ref === t[1]) as Record<string, any> | undefined;
    if (!item) return { status: 404, body: { error: "not_found" } };
    if (t[2]) return ok(t[2] === "approve" ? { queuePosition: item.queuePosition ?? undefined, sessionId: item.queuePosition ? undefined : "s-13" } : {});
    const needs = item.milestone === "needs_info";
    const sess = (st.sessions as any[]).find((x) => x.ticketRef === item.ref) ?? null;
    return ok({
      ticket: { ref: item.ref, title: item.title, state: item.planeState, priority: item.priority, labels: JSON.stringify(item.labels), assignees: JSON.stringify([{ display_name: "Rina D" }]),
        body_html: needs ? "" : "<p>When creating a leave request, the form lets employees pick an end date earlier than the start date.</p><p>Half-day requests (start = end) must still work.</p>",
        url: "https://plane.example.test/frontendwo/" + item.ref, updated_at: item.updatedAt, first_seen_at: item.updatedAt, milestone: item.milestone },
      draft: item.milestone === "new" || item.milestone === "drafting" ? null : {
        ref: item.ref, kind: needs ? "needs_info" : "prompt", skill: item.title.startsWith("[Bug]") ? "diagnose-bug" : "forge", model: "sonnet", confidence: "high",
        open_questions: JSON.stringify(["Should same-day leave stay valid for full days, or only half days?"]), files_looked_at: JSON.stringify(["src/pages/leave/LeaveForm.tsx", "src/components/DateRange.tsx"]),
        prompt: needs ? "" : "Repo: klip-frontend. Base branch: development.\n1. Add a cross-field rule: endDate >= startDate.\n2. Keep half-day logic unchanged.\n3. Run tests and lint before opening the PR.",
        plane_comment: needs ? "Could you add steps to reproduce and the expected behaviour?" : "", block_kind: item.labels.length ? "unclear" : "no_label", created_at: item.updatedAt },
      session: sess && { id: sess.id, status: sess.status, slot: sess.slot }, blockReason: st.planeCheck.missingLabels.length ? "label missing in Plane" : null,
    });
  }
  const s = path.match(/^\/api\/sessions\/([^/]+)(?:\/(\w+))?$/);
  if (s) {
    const sess = (st.sessions as any[]).find((x) => x.id === s[1]);
    if (!sess) return { status: 404, body: { error: "not_found" } };
    if (s[2]) return ok({ sessionId: sess.id });
    const tk = st.tickets.find((x) => x.ref === sess.ticketRef) as Record<string, any>;
    const failedWb = st.banner?.kind === "writeback_failed";
    return ok({
      session: { id: sess.id, ref: sess.ticketRef, slot: sess.slot, status: sess.status, worktree: sess.worktreePath, started_at: sess.startedAt, ended_at: sess.status === "failed" ? NOW : null, current_tool: sess.currentTool ?? null },
      pr: tk.milestone === "pr_open" ? { number: 214, title: "Fix leave form", url: "https://gitea.example.test/pr/214", target: "development", state: "open" } : null, wrongBase: false, review: tk.review ?? null,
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
export function fixtureTerminal(wss: import("ws").WebSocketServer, req: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) {
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.send(FIXTURE_LINES.join("\r\n") + "\r\n> ");
    ws.on("message", (raw) => {
      const s = raw.toString();
      if (s.startsWith("{")) return; // resize
      ws.send(s === "\r" ? "\r\n> " : s);
    });
  });
}
