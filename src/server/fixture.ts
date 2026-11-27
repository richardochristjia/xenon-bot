// Fixture mode (XENON_FIXTURE=1): in-memory fakes so every screen state S1-S10 is reachable
// without Plane, Gitea or Claude. Sample data follows HANDOFF §14; the UI phase extends it.
export const SCENARIOS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"] as const;
export type Scenario = (typeof SCENARIOS)[number];

const T = (ref: string, title: string, milestone: string, priority = "none", labels = ["klip-frontend"]) => ({
  ref, title, milestone, priority, labels, planeState: "Todo", updatedAt: "2026-11-27T08:00:00Z",
});

const BASE = {
  tickets: [
    T("FRONTENDWO-12", "Leave form: end date validation", "prompt_ready", "high"),
    T("FRONTENDWO-13", "[Bug] Payslip PDF cut off", "planning", "urgent"),
    T("FRONTENDWO-14", "Dark mode for dashboard", "needs_info", "medium", []),
    T("FRONTENDWO-15", "Update footer links", "new", "low"),
  ],
  sessions: [{ id: "s-13", ticketRef: "FRONTENDWO-13", slot: 1, status: "working", currentTool: "Bash: bun test" }],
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
    case "S5": s.planeCheck.missingLabels = ["Athenix_Frontend"]; break;
    case "S6": s.tickets[0].milestone = "drafting"; break;
    case "S7": s.sessions[0].status = "ended"; s.tickets[1].milestone = "failed"; break;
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
